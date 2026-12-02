# Vacant

Shows which study rooms, classrooms and labs at Ashesi are free right now, and how sure we are.

Brief (GDG Ashesi): the week before exams, finding an empty room is guesswork. Build something that shows what is free, right now.

## Why it works this way

| What others do | What we took from it |
| --- | --- |
| [UNSW Freerooms](https://github.com/devsoc-unsw/freerooms) shows free rooms from class timetable data. Its roadmap still lists society and other bookings | A timetable cannot see students revising in an empty classroom, which is what the week before exams looks like. Here the timetable is only the base layer |
| [University of Liège](https://www.arxiv.org/pdf/2601.18230) uses a code and QR page for seat check-in and cancels after 30 minutes without one. Students checked in remotely, and long bookings sat unused while people were in class | Every status change needs the code on the door. Stays are capped at 2 hours and end by themselves |
| [Georgia Tech](https://www.library.gatech.edu/node/27301) cancels study room bookings after 10 minutes without check-in: "you have to physically show up and use it" | No advance booking at all. Presence counts |
| [A 2025 study in a Spanish university library](https://www.mdpi.com/1424-8220/25/22/7065) estimated headcount from anonymous WiFi data, with a mean error of about 8 people over a whole library | Not precise enough for one small room, and it needs campus IT. A possible later layer for large spaces |

## How a room gets its status

The newest evidence wins, and evidence expires.

- **Vacant**: someone at the door said it is empty, or the last group checked out, in the last 20 minutes
- **Shared**: checked in, and others can join
- **Unchecked**: nothing scheduled that we know of, and no fresh evidence. Never shown as vacant. An expired check-in lands here too
- **In use**: checked in, reported full in the last 45 minutes, or a class is on

"Seen empty" during a class means the class is not happening. "Heading there" lasts 8 minutes so people spread out; it reserves nothing. The 20, 45 and 8 minute limits are our starting guesses, not research findings. Tune them in `status.js` after a pilot.

## Run

Needs Node 22.13 or newer.

    npm install
    npm run demo        # seeded activity, in memory
    npm start           # real mode, saved in data/vacant.db
    npm test
    npm run qr -- https://your-public-url    # writes posters.html, one sign per door

Keep `data/secret` (or set `ROOM_SECRET`). Changing it breaks every printed sign. Keep `posters.html` private until the signs are up.

## Deploy

Hosted on Vercel, with events in Firebase Realtime Database (locked rules, only the server can read or write). Set `ROOM_SECRET` (the value in `data/secret`, so printed signs keep working), `GEMINI_API_KEY`, `FIREBASE_DB_URL` and `FIREBASE_SERVICE_ACCOUNT` (the service account JSON). Redis also works, through `KV_REST_API_URL` and `KV_REST_API_TOKEN`. Locally, with none of these, it uses SQLite.

## Room and exam data

    python3 scripts/import_exams.py "Final Examination Schedule.xlsx"    # needs openpyxl; then restart

25 rooms and 161 exam or presentation slots come from the September Term 2026-2027 exam schedule. 301 and 302 come from the [library page](https://ashesi.edu.gh/library/).

- The schedule has no end times, so each slot is held for 3 hours. That is an assumption, and the app says the end time is not published
- Entries timed as "Class time" are not loaded: Jackson Lab 221 on 7, 8, 9 and 10 December, Apt Hall 216 on 10 December
- Regular classes are only known for Nutor Hall 115 and 216, read from one student's CAMU week and repeated until 10 December. Every other room still needs its class timetable
- Course and faculty names are never published, only Class, Exam or Presentation

Rooms 301 and 302 can also be booked through the library. Those bookings are not connected yet.

## Gemini

Students can type a request such as "a lab until 3pm". Gemini (`gemini-3.5-flash-lite`, with `gemini-3.8-flash` and `gemini-3.6-flash` as fallbacks) returns matching room ids only. The server drops busy or unknown ids, and the status rules above still decide what each room shows. Put a key in `data/gemini_key` or `GEMINI_API_KEY`. Without one the search box is hidden and everything else works. The typed request and the room list are sent to Google, so nobody should type personal details.

## Optional Google sign-in

Signed-in people can report a room as quiet, some space or full from anywhere. Ashesi email runs on Microsoft, so a Google account does not prove someone is at Ashesi. These reports are therefore a hint for 20 minutes and never change the window. Only door scans do. We store a keyed hash of the Google account id, no name or email. Set `GOOGLE_CLIENT_ID`; the client secret is not used. Microsoft sign-in would let reports be limited to Ashesi accounts.

## Slides

[Vacant-slides.pptx](docs/Vacant-slides.pptx)

## Map

`public/map.js` is drawn from OpenStreetMap building outlines (ODbL, credited on the page). Rooms are matched to buildings by name. Norton-Motulsky, STEM, E-Classroom and Bio Engineering Lab were not found there, so those rooms are listed but not placed.

## Data for the busy-times model

Every check-in and report is stored and never deleted by the app. `npm run export` writes them as CSV without device or account ids. No model is trained yet.

## Future work

1. **Pilot and collect.** Every check-in, check-out and report is already stored with its room and time, under a random device id with no name. A pilot through the exam period gives the first real data
2. **Busy-times model.** After a few weeks, show how often each room was full by hour and weekday. Start with simple averages, and only move to a trained model if it beats them on weeks it has not seen. Exam weeks need their own data. Rooms with few scans must show "not enough data", because no scans does not mean empty
3. **Installable app (PWA) with reminders.** Let people add Vacant to their home screen and opt in to "Are you still in the room?" notifications, for example through Firebase Cloud Messaging. iPhones only allow web notifications from sites added to the home screen. Sign-in and phone reports are built (see below), the PWA and reminders are not. Students who opt in could get a short prompt, like "Still in Jackson 221? How full is it?", and report from their phone. Sign-up allows reminders and trust scores. It stays optional, because scanning without an account is quicker and collects less personal data
4. Full class timetable by room, from the registrar or CAMU
5. Firebase Authentication and Cloud Messaging for item 3
6. Rotating door codes, and library bookings for 301 and 302

## Known limits

- A door code can be photographed and used from elsewhere. Short expiry limits the damage; rotating codes on a screen would close it
- It depends on people scanning. With no scans, rooms show as unchecked
- Rate limit is 120 updates a minute per network address
- Some labs may not be open to students outside class. Check before putting up signs
- On Vercel the rate limit is counted per server instance, so it is approximate

## Two minute demo

1. Laptop shows the home page. Say: "timetable apps fail this week, because classes are over and the rooms are still full"
2. Open posters.html and scan the sign for 302 on a phone and check in. The bolt on the laptop slides to In use
3. Tap "I'm leaving". It slides back to Vacant
4. Point at Unchecked: "when we don't know, we say so"

## Brand

A lit window means a room is free. The idea, navy and lamp yellow come from a photo of Ashesi at dusk. Layout ideas: campus photo, search and building groups from [Freerooms](https://freerooms.devsoc.app/browse), status tiles from [Robin](https://robinpowered.com/), status in words from [Waitz](https://waitz.io/).

## Credit

Photo: [Archer Cornfield Courtyard](https://commons.wikimedia.org/wiki/File:Ashesi%27s_Archer_Cornfield_Courtyard.jpg) by Gwumah, CC BY-SA 4.0, resized, cropped and darkened.


Interface reviewed against [unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky, CC BY 4.0. Typeface: Instrument Sans, SIL Open Font License.
