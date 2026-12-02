// Export every stored event as CSV for the busy-times model. No device or account ids leave the database.
// Usage: FIREBASE_DB_URL=... FIREBASE_SERVICE_ACCOUNT=... npm run export > events.csv
import { openStore } from '../store.js';

const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
console.log('time,weekday,hour,room,type,minutes,share');
for (const e of await (await openStore()).since(0)) {
  const d = new Date(e.at);
  console.log([d.toISOString(), days[d.getUTCDay()], d.getUTCHours(), e.room, e.type, e.until ? Math.round((e.until - e.at) / 60000) : '', e.share ? 1 : 0].join());
}
