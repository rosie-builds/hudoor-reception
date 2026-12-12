'use strict';
/**
 * Headless check of the whole data layer — no Electron needed.
 *   npm run test:db
 * It opens a throw-away database, seeds the demo day and exercises every
 * RPC method the interface uses, then checks the numbers add up.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const dbModule = require('../electron/db.cjs');
const { createRpc } = require('../electron/rpc.cjs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hudoor-test-'));
const db = dbModule.open(path.join(dir, 'hudoor.db'));
const call = createRpc(db);

let checks = 0;
const failures = [];
function check(label, cond, extra) {
  checks++;
  if (!cond) failures.push(`${label}${extra ? ' — ' + JSON.stringify(extra) : ''}`);
}

const today = dbModule.localDateKey();

/* settings + info */
const info = call('app.info', {});
check('app.info returns settings', info.settings.orgName.length > 0, info.settings);
call('settings.update', { orgName: 'برج النيل — الاستقبال', deskLabel: 'مكتب الاستقبال الرئيسي', workStart: '08:00', workEnd: '20:00', badgePrefix: 'V' });

/* seed */
call('demo.seed', {});
const staff = call('staff.list', {});
const rooms = call('rooms.list', {});
check('6 staff seeded', staff.length === 6, staff.length);
check('6 rooms seeded', rooms.length === 6, rooms.length);

/* dashboard */
const dash = call('dashboard.summary', { date: today });
check('dashboard has visitors today', dash.kpi.visitorsToday >= 6, dash.kpi);
check('dashboard inside count matches visitor list', dash.kpi.insideNow === call('visitors.list', { scope: 'inside' }).length);
check('dashboard hourly covers working hours', dash.hourly.length === 12, dash.hourly.length);
check('dashboard rooms carry bookings', dash.rooms.some((r) => r.bookings_today > 0));
check('dashboard flags something', Array.isArray(dash.alerts));

/* visitors: check in and out */
const before = call('visitors.list', { scope: 'inside' }).length;
const inRes = call('visitors.checkIn', { name: 'زائر اختبار', phone: '01000000000', company: 'شركة اختبار', purpose: 'اجتماع عمل', hostStaffId: staff[0].id, roomId: rooms[0].id });
check('check-in returns a badge', inRes.badge_no >= 1, inRes);
check('badge is not already in the building', !call('visitors.list', { scope: 'inside' }).filter((v) => v.id !== inRes.id).some((v) => v.badge_no === inRes.badge_no));
check('inside grew by one', call('visitors.list', { scope: 'inside' }).length === before + 1);
const outRes = call('visitors.checkOut', { id: inRes.id });
check('check-out stamps a time', !!outRes.check_out, outRes);
check('check-out is idempotent', call('visitors.checkOut', { id: inRes.id }).check_out === outRes.check_out);

/* validation */
let rejected = false;
try { call('visitors.checkIn', { name: '   ' }); } catch (_) { rejected = true; }
check('blank visitor name is rejected', rejected);

/* appointments */
const appts = call('appointments.list', { date: today });
check('appointments seeded', appts.length === 7, appts.length);
const created = call('appointments.create', { title: 'ميعاد اختبار', visitorName: 'مريم سامي', phone: '01100000000', hostStaffId: staff[1].id, roomId: rooms[4].id, date: today, startTime: '18:00', duration: 45, note: '' });
check('appointment created', created.id > 0, created);
check('appointment end time computed', created.ends_at.slice(11, 16) === '18:45', created.ends_at);
check('appointment shows in the day list', call('appointments.list', { date: today }).length === 8);

/* room conflict is refused */
let conflict = false;
try {
  call('bookings.create', { roomId: rooms[4].id, title: 'حجز متعارض', date: today, startTime: '18:15', endTime: '19:00' });
} catch (err) { conflict = /تعارض/.test(err.userMessage || err.message); }
check('overlapping booking is refused with a clear message', conflict);

const booking = call('bookings.create', { roomId: rooms[4].id, title: 'حجز اختبار', date: today, startTime: '19:00', endTime: '19:30' });
check('back-to-back booking is allowed', booking.id > 0);

/* appointment check-in closes the loop */
call('visitors.checkIn', { name: 'مريم سامي', appointmentId: created.id });
check('checking in an appointment marks it arrived', call('appointments.list', { date: today }).find((a) => a.id === created.id).status === 'arrived');
call('appointments.setStatus', { id: created.id, status: 'done' });
check('appointment status update persists', call('appointments.list', { date: today }).find((a) => a.id === created.id).status === 'done');

/* rooms */
call('rooms.setStatus', { id: rooms[5].id, status: 'maintenance' });
let maintRefused = false;
try { call('bookings.create', { roomId: rooms[5].id, title: 'حجز في الصيانة', date: today, startTime: '10:00', endTime: '11:00' }); }
catch (err) { maintRefused = /صيانة/.test(err.userMessage || err.message); }
check('booking a room under maintenance is refused', maintRefused);
call('rooms.setStatus', { id: rooms[5].id, status: 'available' });

/* shifts */
const week = call('shifts.week', { startDate: today });
check('week returns 7 days', week.days.length === 7, week.days);
check('week has shifts', week.shifts.length > 0, week.shifts.length);
call('shifts.set', { staffId: staff[0].id, day: today, kind: 'night' });
check('shift upsert works', call('shifts.week', { startDate: today }).shifts.find((s) => s.staff_id === staff[0].id && s.day === today).kind === 'night');
call('shifts.set', { staffId: staff[0].id, day: today, kind: 'morning' });

/* reports */
const report = call('reports.daily', { date: today });
check('report counts visitors', report.visitorsTotal >= 8, report.visitorsTotal);
check('report averages a duration', report.avgMinutes > 0, report.avgMinutes);
check('report has utilization per room', report.utilization.length === 6);
check('report utilization has a percentage', report.utilization.every((u) => u.pct >= 0 && u.pct <= 100), report.utilization);
check('report counts appointment statuses', Object.keys(report.appointments).length === 5, report.appointments);
check('report has purposes', report.purposes.length > 0);

/* backup round-trip */
const backup = call('backup.export', {});
check('backup carries every table', ['staff', 'rooms', 'appointments', 'visitors', 'bookings', 'shifts'].every((k) => Array.isArray(backup[k])), Object.keys(backup));
const countsBefore = call('app.info', {}).counts;
call('demo.reset', {});
check('reset empties the tables', call('app.info', {}).counts.visitors === 0);
call('backup.apply', { payload: backup });
const countsAfter = call('app.info', {}).counts;
check('restore brings back every row', JSON.stringify(countsBefore) === JSON.stringify(countsAfter), { countsBefore, countsAfter });

let badBackup = false;
try { call('backup.apply', { payload: { app: 'other' } }); } catch (_) { badBackup = true; }
check('a foreign file is rejected', badBackup);
check('data survives a rejected import', JSON.stringify(call('app.info', {}).counts) === JSON.stringify(countsBefore));

/* deleting a room keeps its visitors */
const roomToDrop = rooms[3].id;
call('rooms.remove', { id: roomToDrop });
check('removing a room does not delete visitors', call('visitors.list', { scope: 'all' }).length > 0);

/* stress: 5000 visitors, then read the day back */
const liveRooms = call('rooms.list', {});
const t0 = Date.now();
const bulk = db.transaction(() => {
  const ins = db.prepare(`INSERT INTO visitors (name, phone, company, purpose, host_staff_id, room_id, appointment_id, badge_no, check_in, check_out, note)
    VALUES (?,?,?,?,?,?,NULL,?,?,?,NULL)`);
  for (let i = 0; i < 5000; i++) {
    const d = dbModule.addDays(today, -(i % 60));
    ins.run('زائر ' + i, '0100000' + i, 'جهة ' + (i % 40), 'زيارة', staff[i % staff.length].id, liveRooms[i % liveRooms.length].id, (i % 900) + 1, `${d}T09:${String(i % 60).padStart(2, '0')}:00`, `${d}T10:${String(i % 60).padStart(2, '0')}:00`);
  }
});
bulk();
const seedMs = Date.now() - t0;

const t1 = Date.now();
call('visitors.list', { scope: 'all', from: dbModule.addDays(today, -30), limit: 200 });
const listMs = Date.now() - t1;
const t2 = Date.now();
call('dashboard.summary', { date: today });
const dashMs = Date.now() - t2;
const t3 = Date.now();
call('reports.daily', { date: today });
const reportMs = Date.now() - t3;
check('visitors page stays under 250 ms on a 5000-row log', listMs < 250, listMs);
check('dashboard stays under 250 ms on a 5000-row log', dashMs < 250, dashMs);
check('daily report stays under 250 ms on a 5000-row log', reportMs < 250, reportMs);

db.close();
fs.rmSync(dir, { recursive: true, force: true });

console.log(`\nحضور data layer — ${checks - failures.length}/${checks} checks passed`);
console.log(`timings: bulk insert 5000 visitors ${seedMs} ms · visitors page ${listMs} ms · dashboard ${dashMs} ms · report ${reportMs} ms`);
if (failures.length) {
  console.log('\nFAILED:');
  for (const f of failures) console.log(' - ' + f);
  process.exit(1);
}
console.log('all good');
