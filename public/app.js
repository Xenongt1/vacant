import campus from '/map.js';

const $ = (s, r = document) => r.querySelector(s);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter((k) => k != null));
  return n;
};
const app = $('#app');
const roomId = location.pathname.startsWith('/r/') ? decodeURIComponent(location.pathname.slice(3)) : null;
const token = new URLSearchParams(location.search).get('t');
let data, skew = 0, kind = 'all', minutes = 60;

const clock = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Accra' });
const ago = (t) => {
  const m = Math.max(0, Math.round((Date.now() + skew - t) / 60000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `at ${clock(t)}`;
};
const ORDER = { free: 0, shared: 1, unchecked: 2, busy: 3 };

function why(r) {
  const next = r.freeUntil ? `, ${r.nextTitle.toLowerCase()} at ${clock(r.freeUntil)}` : '';
  const coming = r.heading ? `, ${r.heading} heading there` : '';
  const text = {
    'seen-empty': () => `Seen empty ${ago(r.seenAt)}`,
    'seen-full': () => `Seen full ${ago(r.seenAt)}`,
    'checked-in': () => `${r.groups > 1 ? `${r.groups} groups` : 'Checked in'} until ${clock(r.until)}`,
    class: () => (r.approx ? `${r.title} on, end time not published` : `${r.title} until ${clock(r.until)}`),
    'no-evidence': () => (r.lastSeen ? `Last update ${ago(r.lastSeen)}` : 'No reports yet'),
  }[r.reason]();
  const says = { empty: 'quiet', some: 'some space', full: 'full' };
  const crowd = r.crowd ? `. Reported ${says[r.crowd.level]} by ${r.crowd.count} signed-in ${r.crowd.count === 1 ? 'person' : 'people'} ${ago(r.crowd.at)}` : '';
  return text + (r.state === 'busy' ? '' : next) + coming + crowd;
}
const where = (r) => [r.building, r.seats && `${r.seats} seats`].filter(Boolean).join(', ');

const STATES = { free: 'Vacant', shared: 'Space to join', unchecked: 'Unchecked', busy: 'In use' };
const pane = () => {
  const n = el('span', { className: 'window' }, el('i'), el('i'), el('i'), el('i'));
  n.setAttribute('aria-hidden', 'true');
  return n;
};
// Headings come from the room names themselves
const PREFIXES = ['Jackson', 'Nutor Hall', 'Apt Hall', 'Norton-Motulsky', 'Fab Lab'];
function place(r) {
  if (r.building.startsWith('STEM')) return ['STEM', r.name];
  if (r.building) return [r.building, r.name];
  const p = PREFIXES.find((x) => r.name.startsWith(x));
  return p ? [p, r.name.slice(p.length).trim()] : ['Other rooms', r.name];
}

const spot = (r) => campus.places.find((p) => r.building === p.name || r.name.startsWith(p.name));
const svg = (tag, attrs = {}, ...kids) => {
  const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  n.append(...kids);
  return n;
};
// The name stays in this browser. The server only ever keeps a scrambled id
const myName = {
  get: () => { try { return localStorage.getItem('name') || ''; } catch { return ''; } },
  set: (v) => { try { v ? localStorage.setItem('name', v) : localStorage.removeItem('name'); } catch { /* private mode */ } },
};

function toast(t) {
  const n = $('#toast');
  // Re-opening the popover keeps the message above an open sheet
  if (n.showPopover) { if (n.matches(':popover-open')) n.hidePopover(); n.showPopover(); }
  n.textContent = t;
  n.classList.add('on');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => n.classList.remove('on'), 3500);
}
async function send(room, type, extra = {}) {
  try {
    const r = await fetch('/api/event', { method: 'POST', body: JSON.stringify({ room, type, token, ...extra }) });
    const b = await r.json();
    if (!r.ok) throw new Error(b.error);
    refresh();
    return b;
  } catch (e) {
    toast(e instanceof TypeError ? 'No connection, try again' : e.message);
  }
}

function panel(...actions) {
  const n = el('section', { className: 'room' },
    el('div', { className: 'top' }, pane(), el('div', {}, el('h2'), el('p', { className: 'where' }), el('p', { className: 'state' }))),
    el('p', { className: 'why' }), ...actions);
  n.update = (r) => {
    n.dataset.s = r.state;
    $('h2', n).textContent = r.name;
    $('.where', n).textContent = where(r);
    $('.state', n).textContent = STATES[r.state];
    $('.why', n).textContent = why(r);
  };
  return n;
}
const headingThere = async (id) => {
  if (await send(id, 'heading')) toast('Others can see someone is on the way. This does not reserve the room');
};

// A sheet that slides up from the bottom. Close with the X, the backdrop, Escape or a swipe down on its header
function sheet(label, body) {
  const x = el('button', { className: 'x', type: 'button' }, svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d: 'M6 6l12 12M18 6L6 18' })));
  x.setAttribute('aria-label', 'Close');
  const top = $('.top', body);
  top.append(x);
  const d = el('dialog', {}, body);
  d.setAttribute('aria-label', label);
  x.onclick = () => d.close();
  d.onclick = (e) => { if (e.target === d) d.close(); };
  let from = null;
  top.onpointerdown = (e) => {
    if (e.target.closest('button')) return;
    from = e.clientY;
    top.setPointerCapture(e.pointerId);
    d.style.transition = 'none';
  };
  top.onpointermove = (e) => { if (from !== null) d.style.translate = `0 ${Math.max(0, e.clientY - from)}px`; };
  top.onpointerup = top.onpointercancel = (e) => {
    if (from === null) return;
    const far = e.type === 'pointerup' && e.clientY - from > 90;
    from = null;
    d.style.transition = '';
    d.style.translate = '';
    if (far) d.close();
  };
  return d;
}

// Home
let home;
const tiles = new Map();
function buildHome() {
  const q = el('input', { type: 'text', maxLength: 200, placeholder: 'A lab until 8pm', autocomplete: 'off' });
  q.setAttribute('aria-label', 'What do you need?');
  const find = el('button', { textContent: 'Find' });
  const ask = el('form', { className: 'ask' }, q, find);
  const note = el('p', { className: 'note' });
  note.setAttribute('role', 'status');
  ask.onsubmit = async (e) => {
    e.preventDefault();
    home.match = null;
    note.textContent = '';
    if (!q.value.trim()) return render();
    find.disabled = true;
    find.textContent = 'Finding';
    try {
      const r = await fetch('/api/ask', { method: 'POST', body: JSON.stringify({ q: q.value }) });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error);
      if (b.ids.length) home.match = b.ids;
      note.textContent = b.ids.length ? `Matched by Gemini: ${b.understood}` : 'Nothing fits that request, showing every room';
    } catch (err) {
      note.textContent = err instanceof TypeError ? 'No connection, try again' : err.message;
    }
    find.disabled = false;
    find.textContent = 'Find';
    render();
  };
  const filters = el('div', { className: 'filters' });
  for (const [k, t] of [['all', 'All'], ['study', 'Study rooms'], ['classroom', 'Classrooms'], ['lab', 'Labs']]) {
    const b = el('button', { textContent: t });
    b.setAttribute('aria-pressed', k === kind);
    b.onclick = () => {
      kind = k;
      home.match = null;
      note.textContent = '';
      for (const x of filters.children) x.setAttribute('aria-pressed', x === b);
      render();
    };
    filters.append(b);
  }
  const key = el('div', { className: 'key' }, ...Object.entries(STATES).map(([s, t]) => {
    const n = el('span', {}, pane(), t);
    n.dataset.s = s;
    return n;
  }));
  const goBtn = el('button', { className: 'primary', textContent: "I'm heading there" });
  goBtn.onclick = () => headingThere(home.best);
  const go = el('section', { className: 'go' }, pane(), el('div', {}, el('h2'), el('p')), goBtn);
  const on = el('button', { className: 'primary', textContent: "I'm heading there" });
  on.onclick = () => headingThere(home.open);
  const info = panel(el('p', { textContent: 'At the door? Scan the sign to check in or report this room' }));
  const levels = el('div', { className: 'levels' }, ...[['empty', 'Quiet'], ['some', 'Some space'], ['full', 'Full']].map(([k, t]) => {
    const b = el('button', { textContent: t });
    b.onclick = async () => { if (await send(home.open, `crowd-${k}`)) toast('Thanks, shown to others for 20 minutes'); };
    return b;
  }));
  const google = el('div');
  const report = el('div', { className: 'report' }, el('h3', { textContent: 'How full is it?' }), levels, google, el('p'));
  const dialog = sheet('Room details', info);
  dialog.onclose = () => { home.open = null; };
  const directions = el('a', { className: 'directions', textContent: 'Walking directions in Google Maps', target: '_blank', rel: 'noopener' });
  info.append(directions, report, on);
  const how = el('section', { className: 'how' },
    el('div', {}, el('h2', { textContent: 'The sign by the door keeps this honest' }), el('ol', {},
      el('li', { textContent: 'Scan it when you arrive and say how long you will stay' }),
      el('li', { textContent: 'Scan it again when you leave, and the window lights up for the next person' }),
      el('li', { textContent: 'Just passing? Scan and tap empty or full' }))),
    el('div', { className: 'sign' }, el('img', { src: '/qr.svg', alt: 'QR code that opens this site' }), 'Scan to open Vacant on your phone. Each room has its own sign'));
  home = { report, levels, google, directions, map: buildMap(), account: buildAccount(), ask, on, go, goBtn, dialog, info, title: el('h1'), groups: el('div') };
  app.append(
    el('section', { className: 'hero' }, el('div', { className: 'wrap' }, home.title, el('p', { textContent: 'Study rooms, classrooms and labs at Ashesi, right now' }), ask, note)),
    el('div', { className: 'wrap' }, go, filters, key, home.map, home.groups, how), dialog, home.account);
}
function buildMap() {
  const [w, h] = campus.size;
  const root = svg('svg', { viewBox: `0 0 ${w} ${h}`, role: 'group', 'aria-label': 'Campus map' },
    ...campus.paths.map((d) => svg('path', { d, class: 'path' })), ...campus.other.map((d) => svg('path', { d, class: 'other' })));
  for (const p of campus.places) {
    const words = p.name.replace('Foundation ', '').split(' ');
    const lines = words.length > 2 ? [words[0], words.slice(1).join(' ')] : words;
    const g = svg('g', { class: 'spot', tabindex: 0, role: 'button' }, svg('path', { d: p.d }),
      ...lines.map((t, i) => { const n = svg('text', { x: p.x, y: p.y + i * 6 - (lines.length - 1) * 3 + 2 }); n.textContent = t; return n; }));
    g.dataset.name = p.name;
    g.onclick = () => { home.building = home.building === p.name ? null : p.name; render(); };
    g.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); g.onclick(); } };
    root.append(g);
  }
  const all = el('button', { textContent: 'Show all buildings' });
  all.onclick = () => { home.building = null; render(); };
  const credit = el('p', { className: 'credit' }, el('span'), el('a', { href: 'https://www.openstreetmap.org/copyright', textContent: 'Map data © OpenStreetMap contributors' }));
  return el('section', { className: 'map' }, el('div', { className: 'maphead' }, el('h2', { textContent: 'Campus map' }), all), el('div', { className: 'scroll' }, root), credit);
}
function showMap(list) {
  for (const g of home.map.querySelectorAll('.spot')) {
    const rs = list.filter((r) => spot(r)?.name === g.dataset.name);
    const free = rs.filter((r) => r.state === 'free').length;
    g.dataset.s = !rs.length ? 'none' : rs.map((r) => r.state).sort((a, b) => ORDER[a] - ORDER[b])[0];
    g.setAttribute('aria-pressed', home.building === g.dataset.name);
    g.setAttribute('aria-label', `${g.dataset.name}, ${free} of ${rs.length} vacant`);
  }
  $('.maphead button', home.map).hidden = !home.building;
  const lost = list.filter((r) => !spot(r)).length;
  $('.credit span', home.map).textContent = lost ? `${lost} ${lost === 1 ? 'room is' : 'rooms are'} not on the map yet. ` : '';
}

function buildAccount() {
  const google = el('div');
  const out = el('button', { textContent: 'Sign out' });
  const d = sheet('Your account', el('section', { className: 'room' }, el('div', { className: 'top' }, el('h2')), el('p'), google, out));
  out.onclick = async () => {
    const r = await fetch('/api/signout', { method: 'POST' }).catch(() => null);
    if (!r?.ok) return toast('No connection, try again');
    myName.set('');
    d.close();
    refresh();
  };
  Object.assign(d, { google, out });
  $('#me').onclick = () => { d.showModal(); if (!data.signedIn) googleButton(google); };
  return d;
}
function showAccount() {
  const me = $('#me');
  me.hidden = !data.googleClient;
  const name = data.signedIn ? myName.get() : '';
  const label = data.signedIn ? name || 'Signed in' : 'Sign in';
  if (me.dataset.label !== label) {
    me.dataset.label = label;
    me.replaceChildren(...(data.signedIn ? [el('i', { textContent: (name || 'S')[0].toUpperCase() })] : []), label);
  }
  $('h2', home.account).textContent = data.signedIn ? (name ? `Signed in as ${name}` : 'You are signed in') : 'Sign in';
  $('p', home.account).textContent = data.signedIn
    ? 'Open any room to say how full it is. Your name stays in this browser'
    : 'Optional. Sign in to say how full a room is from anywhere. Our server keeps a scrambled id, not your name or email';
  home.account.google.hidden = data.signedIn;
  home.account.out.hidden = !data.signedIn;
}

// Google's script loads only when someone opens a room or the account box on the home page, never on door pages
let googleScript;
function googleButton(node) {
  if (node.dataset.ready) return;
  node.dataset.ready = '1';
  googleScript ??= new Promise((ok, fail) => {
    const s = el('script', { src: 'https://accounts.google.com/gsi/client', async: true });
    s.onload = () => {
      google.accounts.id.initialize({ client_id: data.googleClient, callback: signedIn });
      ok();
    };
    s.onerror = () => { s.remove(); googleScript = null; fail(); };
    document.head.append(s);
  });
  googleScript.then(() => google.accounts.id.renderButton(node, { theme: 'outline', size: 'large', text: 'signin_with' }), () => { delete node.dataset.ready; });
}
async function signedIn({ credential }) {
  const r = await fetch('/api/signin', { method: 'POST', body: JSON.stringify({ credential }) }).catch(() => null);
  if (!r?.ok) return toast('Google sign-in did not work, try again');
  try {
    const part = atob(credential.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'));
    const c = JSON.parse(new TextDecoder().decode(Uint8Array.from(part, (x) => x.charCodeAt(0))));
    myName.set(c.given_name || c.name || '');
  } catch { /* the name is only for show */ }
  home.account.close();
  toast('Signed in');
  refresh();
}
function showReport() {
  home.report.hidden = !data.googleClient;
  if (!data.googleClient) return;
  home.levels.hidden = !data.signedIn;
  home.google.hidden = data.signedIn;
  $('p', home.report).textContent = data.signedIn
    ? 'Your report is a hint. Only a scan at the door changes the window'
    : 'Sign in to report from your phone. We keep a scrambled id, not your name or email';
  if (!data.signedIn) googleButton(home.google);
}
function tile(r) {
  let n = tiles.get(r.id);
  if (!n) {
    n = el('button', { className: 'tile' }, pane(), el('span', {}, el('strong'), el('small')));
    n.onclick = () => { home.open = r.id; render(); home.dialog.showModal(); };
    tiles.set(r.id, n);
  }
  n.dataset.s = r.state;
  $('strong', n).textContent = place(r)[1];
  $('small', n).textContent = STATES[r.state] + (r.state === 'free' ? ` ${ago(r.seenAt)}` : r.until && !r.approx ? ` to ${clock(r.until)}` : '');
  return n;
}
function renderHome() {
  if (!home) buildHome();
  const list = data.rooms.filter((r) => (home.match ? home.match.includes(r.id) : kind === 'all' || r.kind === kind));
  const ranked = [...list].sort((a, b) => ORDER[a.state] - ORDER[b.state] || a.heading - b.heading || (b.seenAt ?? 0) - (a.seenAt ?? 0));
  const free = list.filter((r) => r.state === 'free').length;
  home.title.textContent = free ? `${free} ${free === 1 ? 'room is' : 'rooms are'} vacant` : 'Find a room before you walk';
  home.ask.hidden = !data.ai;

  const best = ranked[0];
  const usable = best && (best.state === 'free' || best.state === 'shared');
  home.best = best?.id;
  home.go.dataset.s = usable ? best.state : 'unchecked';
  $('h2', home.go).textContent = usable ? `Go to ${best.name}` : data.live ? 'No room confirmed empty yet' : 'Live check-ins are offline';
  $('p', home.go).textContent = usable ? [where(best), why(best)].filter(Boolean).join('. ') : data.live ? 'Scan the sign on any door to be the first to report one' : 'Showing scheduled exams and known classes only. Unchecked rooms may be in use';
  home.goBtn.hidden = !usable;

  showMap(list);
  showAccount();
  const shown = home.building ? list.filter((r) => spot(r)?.name === home.building) : list;
  const groups = Object.entries(Object.groupBy(shown, (r) => place(r)[0]))
    .map(([name, rs]) => ({ name, rs, free: rs.filter((r) => r.state === 'free').length }))
    .sort((a, b) => (a.name === 'Other rooms') - (b.name === 'Other rooms') || b.free - a.free);
  const focus = document.activeElement;
  home.groups.replaceChildren(...groups.map((g) => el('section', { className: 'group' },
    el('h2', {}, g.name, el('span', { textContent: `${g.free} of ${g.rs.length} vacant` })),
    el('div', { className: 'tiles' }, ...g.rs.sort((a, b) => place(a)[1].localeCompare(place(b)[1], 'en', { numeric: true })).map(tile)))));
  if (focus?.isConnected && focus !== document.activeElement) focus.focus({ preventScroll: true });
  const open = data.rooms.find((r) => r.id === home.open);
  if (open) {
    home.info.update(open);
    home.on.hidden = open.state === 'busy';
    const p = spot(open);
    home.directions.hidden = !p;
    if (p) home.directions.href = `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}&travelmode=walking`;
    showReport();
  }
}

// Door page, opened by the sign on the door
let door;
function buildDoor() {
  const act = (text, fn, cls = '') => {
    const b = el('button', { textContent: text, className: cls });
    b.onclick = async () => { b.disabled = true; await fn(); b.disabled = false; };
    return b;
  };
  if (token) {
    const stay = el('div', { className: 'stay' });
    for (const m of [30, 60, 120]) {
      const b = el('button', { textContent: m < 60 ? `${m} min` : `${m / 60} h` });
      b.setAttribute('aria-pressed', m === minutes);
      b.onclick = () => { minutes = m; for (const x of stay.children) x.setAttribute('aria-pressed', x === b); };
      stay.append(b);
    }
    const share = el('input', { type: 'checkbox' });
    door = panel(
      el('div', { className: 'actions' }, stay, el('label', {}, share, 'Others can join'),
        act("I'm using this room", async () => {
          const r = await send(roomId, 'in', { minutes, share: share.checked });
          if (r) toast(`Checked in until ${clock(r.until)}`);
        }, 'primary'),
        act("I'm leaving", async () => { if (await send(roomId, 'out')) toast('Thanks, you are checked out'); })),
      el('h3', { textContent: 'Just passing' }),
      el('div', { className: 'pair' },
        act("It's empty", async () => { if (await send(roomId, 'empty')) toast('Marked empty'); }),
        act("It's full", async () => { if (await send(roomId, 'full')) toast('Marked full'); })),
      el('p', { textContent: 'No account and no name. Your check-in ends by itself' }));
  } else {
    door = panel(el('p', { textContent: 'Scan the sign on the door to check in or report this room' }));
  }
  app.append(el('div', { className: 'doorpage' }, door));
}
function render() {
  $('#notice').textContent = `${data.demo ? 'Demo activity. ' : ''}Exam times are loaded. Most regular class times are not yet, so go by the latest report.`;
  if (!roomId) return renderHome();
  const r = data.rooms.find((x) => x.id === roomId);
  if (!r) return app.replaceChildren(el('div', { className: 'doorpage' }, el('section', { className: 'room' }, el('h2', { textContent: 'Room not found' }))));
  if (!door) buildDoor();
  door.update(r);
  if (!data.live) $('.why', door).textContent = 'Live check-ins are offline, so this sign cannot update the room right now';
}

async function refresh() {
  try {
    const r = await fetch('/api/rooms', { cache: 'no-store' });
    if (!r.ok) throw new Error();
    data = await r.json();
    skew = data.now - Date.now();
    $('#live').textContent = `Updated ${clock(data.now)}`;
    render();
  } catch {
    $('#live').textContent = data ? `Offline, last update ${clock(data.now)}` : 'No connection, retrying';
  }
}
refresh();
setInterval(() => document.hidden || refresh(), 3000);
document.addEventListener('visibilitychange', () => document.hidden || refresh());
