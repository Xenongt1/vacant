"""Build data/rooms.csv and data/timetable.csv.
Usage: python3 scripts/import_exams.py "Final Examination Schedule.xlsx"
Only date, time, room and a generic label are written. No course or faculty names."""
import csv, re, sys, datetime as dt
from collections import OrderedDict
import openpyxl

HOURS = 3  # the schedule has no end times; this is an assumption
ALIASES = {'Nana Apt Hall 216': 'Apt Hall 216', 'Databank F. Hall 218': 'Databank Foundation Hall 218', 'Jackons Lab 221': 'Jackson Lab 221'}
ROOM = re.compile(r'(Hall|Lab|Norton-Motulsky|Fab Lab) ?\d+[AB]?$|^STEM - |^E-Classroom$|^Radichel MPR$|^Bio Engineering Lab$')
slug = lambda s: re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')
rooms, slots, skipped = OrderedDict(), [], []

def add_room(name):
    name = ALIASES.get(name, name)
    if name.startswith('STEM - '):
        building, short = name[7:].split(': ')
        building = 'STEM ' + building
    else:
        building, short = '', name
    rooms[slug(name)] = [slug(name), short, building, 'lab' if 'Lab' in short else 'classroom', '', 'no']
    return slug(name)

for sheet in openpyxl.load_workbook(sys.argv[1], data_only=True):
    date = None
    for i, r in enumerate(sheet.iter_rows(min_col=2, max_col=8, values_only=True), 1):
        raw, course, _, kind, loc, start, _ = r
        if raw: date = re.sub(r'\s+', ' ', str(raw)).strip()
        names = [n.strip() for n in str(loc or '').split(',')]
        if not all(ROOM.search(ALIASES.get(n, n)) for n in names): continue
        ids = [add_room(n) for n in names]
        m = re.search(r'([A-Z][a-z]+ \d{1,2}, \d{4})$', date or '')
        t = str(start).strip()
        when = None
        for f in ('%I:%M %p', '%H:%M:%S'):
            try: when = dt.datetime.strptime(t, f)
            except ValueError: pass
        if not m or '&' in date or not when:
            skipped.append(f'{sheet.title} row {i}: {date} | {course} | {loc} | {t}')
            continue
        day = dt.datetime.strptime(m[1], '%B %d, %Y').date()
        label = 'Exam' if 'exam' in kind.lower() else 'Presentation'
        for rid in ids:
            slots.append([rid, day.isoformat(), when.strftime('%H:%M'), (when + dt.timedelta(hours=HOURS)).strftime('%H:%M'), label, 'yes'])

# Regular classes seen on CAMU for 30 Nov to 4 Dec 2026, repeated until the day before exams start.
n115, n216 = add_room('Nutor Hall 115'), add_room('Nutor Hall 216')
WEEK = [(0, n115, '13:15', '14:45'), (0, n216, '15:00', '16:30'), (1, n115, '08:00', '09:30'), (1, n115, '09:45', '11:15'),
        (2, n115, '08:00', '11:00'), (2, n216, '13:30', '16:30'), (3, n115, '08:00', '11:00'), (4, n115, '08:00', '11:00'), (4, n115, '12:15', '13:45')]
d = dt.date(2026, 11, 30)
while d <= dt.date(2026, 12, 10):
    slots += [[rid, d.isoformat(), a, b, 'Class', 'no'] for wd, rid, a, b in WEEK if wd == d.weekday()]
    d += dt.timedelta(days=1)

library = [['lib-301', '301 Dadzie Seminar Room', 'Warren Library', 'study', '', 'no'], ['lib-302', '302 Awuah Seminar Room', 'Warren Library', 'study', '', 'no']]
for f, head, rows in [('rooms', 'id,name,building,kind,seats,sample', library + sorted(rooms.values(), key=lambda r: (r[2], r[1]))),
                      ('timetable', 'room_id,day,start,end,title,approx', sorted(slots, key=lambda s: (s[1], s[2], s[0])))]:
    with open(f'data/{f}.csv', 'w', newline='') as h:
        h.write(head + '\n'); csv.writer(h, lineterminator='\n').writerows(rows)
print(len(library) + len(rooms), 'rooms,', len(slots), 'slots. Not loaded:', *skipped, sep='\n  ')
