'use strict';
/**
 * Headless check of the whole data layer — no Electron needed.
 *   npm run test:db
 * It opens a throw-away database, seeds the demo day, exercises every RPC
 * method the interface uses, and checks that the schema itself refuses the
 * things a front desk must not allow (double bookings, overlapping hosts).
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Database = require('better-sqlite3');
const dbModule = require('../electron/db.cjs');
const { createRpc } = require('../electron/rpc.cjs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hudoor-test-'));
const db = dbModule.open(path.join(dir, 'hudoor.db'));
const call = createRpc(db);

let checks = 0;
const failures = [];
function check(label, cond, extra) {
  checks++;
  if (!cond) failures.push(`${label}${extra !== undefined ? ` — ${JSON.stringify(extra)}` : ''}`);
}
function throws(label, fn, needle) {
  checks++;
  try {
    fn();
    failures.push(`${label} — ما رفضش`);
  } catch (err) {
    if (needle && !String(err.message).includes(needle)) failures.push(`${label} — رسالة مختلفة: ${err.message}`);
  }
}

const today = dbModule.localDateKey();
const tomorrow = dbModule.addDays(today, 1);
const now = dbModule.localStamp();
const hhmm = (stamp, mins) => dbModule.addMinutes(stamp, mins).slice(11, 16);

/* ------------------------------ settings ------------------------------ */
const info = call('app.info', {});
check('app.info بيرجّع الإعدادات', info.settings.orgName.length > 0);
check('نسخة البرنامج 2.0.0', info.version === '2.0.0', info.version);
call('settings.update', { orgName: 'برج النيل — الاستقبال', deskLabel: 'مكتب الاستقبال الرئيسي', workStart: '08:00', workEnd: '20:00', badgePrefix: 'V', badgeNote: 'الزيارة مصرح بها داخل المبنى فقط.' });
check('الإعدادات بتتحفظ', call('app.info', {}).settings.badgeNote.includes('مصرح'));

/* -------------------------------- seed -------------------------------- */
call('demo.seed', {});
const staff = call('staff.list', {});
const rooms = call('rooms.list', {});
const appts = call('appointments.list', { date: today, status: 'all' });
check('الموظفين التجريبيين 6', staff.length === 6, staff.length);
check('القاعات التجريبية 6', rooms.length === 6, rooms.length);
check('مواعيد النهاردة 8', appts.length === 8, appts.length);
check('في زوار جوه المبنى', call('visitors.list', { scope: 'inside' }).length === 3);
check('في طرود في الأمانة', call('parcels.list', { scope: 'waiting' }).length === 3);
check('في تسجيل مسبق متوقع', call('prereg.list', { scope: 'pending' }).length >= 2);
check('في تسليم شيفت مسجل', call('handovers.list', {}).length >= 2);

/* ------------------------------ dashboard ---------------------------- */
const dash = call('dashboard.summary', { date: today });
check('اللوحة فيها زوار اليوم', dash.kpi.visitorsToday >= 6, dash.kpi.visitorsToday);
check('عدد الداخلين على اللوحة = قايمة الداخلين', dash.kpi.insideNow === call('visitors.list', { scope: 'inside' }).length);
check('اللوحة فيها وصول متأخر', dash.kpi.lateArrivals >= 1, dash.kpi.lateArrivals);
check('اللوحة فيها طرود مستنية', dash.kpi.parcelsWaiting === 3, dash.kpi.parcelsWaiting);
check('اللوحة فيها متوقع وصولهم', dash.kpi.expectedToday >= 2, dash.kpi.expectedToday);
check('اللوحة فيها مناوبين', dash.onDuty.length > 0);
check('حركة الساعة بتغطي وقت العمل', dash.hourly.length === 12, dash.hourly.length);
check('اللوحة فيها تنبيهات', Array.isArray(dash.alerts) && dash.alerts.length > 0);

const board = call('board.live', {});
check('شاشة الداخلين مطابقة للداخلين', board.totals.inside === dash.kpi.insideNow);
check('شاشة الداخلين فيها إشغال القاعات', board.rooms.every((r) => typeof r.occupancy === 'number'));

/* ------------------------- visitors and badges ----------------------- */
const lastBadge = Math.max(...call('visitors.list', { scope: 'all' }).map((v) => v.badge_no));
const inRes = call('visitors.checkIn', { name: 'زائر اختبار', phone: '01000000000', company: 'شركة اختبار', purpose: 'اجتماع عمل', hostStaffId: staff[0].id, roomId: rooms[0].id });
check('تسجيل الدخول بيرجّع شارة', inRes.badge_no > 0, inRes.badge_no);
check('الشارة بتكمل الترقيم', inRes.badge_no === lastBadge + 1, `${inRes.badge_no} بعد ${lastBadge}`);
check('إشعار المضيف اتسجل', !!inRes.notified_at);
check('الإشعار ظهر في القايمة', call('notifications.list', { unreadOnly: true }).some((n) => n.visitor_id === inRes.id));
throws('اسم فاضي مرفوض', () => call('visitors.checkIn', { name: '   ' }), 'مطلوب');

const outRes = call('visitors.checkOut', { id: inRes.id });
check('الخروج بيسجل وقت', !!outRes.check_out);
check('الخروج مش بيتكرر', call('visitors.checkOut', { id: inRes.id }).already === true);
throws('الشارة المفتوحة مش بتتكرر (قيد على مستوى القاعدة)', () => {
  const open = call('visitors.list', { scope: 'inside' })[0];
  db.prepare('INSERT INTO visitors (name, purpose, badge_no, check_in) VALUES (?,?,?,?)').run('مكرر', 'زيارة', open.badge_no, now);
}, 'UNIQUE');

/* --------------------------- pre-registration ------------------------ */
const pre = call('prereg.create', { visitorName: 'مريم سمير', phone: '01100000000', company: 'شركة الرواد', purpose: 'اجتماع عمل', hostStaffId: staff[1].id, roomId: rooms[1].id, date: today, time: '17:00', note: 'اختبار' });
check('التسجيل المسبق بيرجّع كود', /^HR-[A-Z0-9]{4}$/.test(pre.code), pre.code);
check('الكود مربوط بالمضيف والقاعة', pre.host_name && pre.room_name);
const byCode = call('visitors.checkInByCode', { code: pre.code.toLowerCase() });
check('الوصول بالكود بيسجل الزائر', byCode.name === 'مريم سمير', byCode.name);
check('الكود بقى مستخدم', call('prereg.list', { scope: 'all' }).find((p) => p.id === pre.id).status === 'used');
throws('نفس الكود مش بيتستخدم مرتين', () => call('visitors.checkInByCode', { code: pre.code }), 'اتستخدم');
throws('كود غلط مرفوض', () => call('visitors.checkInByCode', { code: 'HR-ZZZZ' }), 'مفيش تسجيل مسبق');
const canceled = call('prereg.create', { visitorName: 'ملغي', date: today, time: '18:00' });
call('prereg.cancel', { id: canceled.id });
throws('تسجيل مسبق ملغي مش بيتسجل وصوله', () => call('prereg.checkIn', { id: canceled.id }), 'ملغي');

/* ------------------------- appointments and rooms -------------------- */
const freeRoom = rooms.find((r) => !(r.bookings || []).some((b) => b.status === 'booked' && b.starts_at < `${today}T19:30:00` && b.ends_at > `${today}T19:00:00`));
const made = call('appointments.create', { title: 'ميعاد اختبار', visitorName: 'هدى كمال', phone: '01200000000', hostStaffId: staff[2].id, roomId: freeRoom.id, date: today, startTime: '19:00', duration: 30 });
check('الميعاد اتضاف وبقى له حجز في القاعة', made.id > 0 && !!made.booking_id, made);
check('الميعاد بيظهر في اليوم', call('appointments.list', { date: today, status: 'all' }).length === appts.length + 1);

const busy = call('appointments.list', { date: today, status: 'all' }).find((a) => a.room_id && a.status === 'pending');
throws('تعارض القاعة مرفوض من التطبيق', () => call('bookings.create', { roomId: busy.room_id, title: 'تعارض', date: today, startTime: hhmm(busy.starts_at, 5), endTime: hhmm(busy.starts_at, 25) }), 'محجوزة');
throws('تعارض القاعة مرفوض من القاعدة نفسها', () => {
  db.prepare(`INSERT INTO bookings (room_id, title, starts_at, ends_at, status, created_at) VALUES (?,?,?,?, 'booked', ?)`).run(
    busy.room_id, 'خام', dbModule.addMinutes(busy.starts_at, 10), dbModule.addMinutes(busy.starts_at, 20), now
  );
}, 'ROOM_CONFLICT');
throws('تعارض المضيف مرفوض من القاعدة', () => {
  db.prepare(`INSERT INTO appointments (title, visitor_name, host_staff_id, starts_at, ends_at, status, created_at) VALUES (?,?,?,?,?, 'pending', ?)`).run(
    'خام', 'س', busy.host_staff_id, dbModule.addMinutes(busy.starts_at, 5), dbModule.addMinutes(busy.starts_at, 35), now
  );
}, 'HOST_CONFLICT');

const made2 = call('appointments.create', { title: 'ميعاد تاني', visitorName: 'سامي', hostStaffId: staff[3].id, roomId: freeRoom.id, date: today, startTime: '18:00', duration: 30 });
check('ميعاد تاني في نفس القاعة في وقت تاني', made2.id > 0);
const moved = call('appointments.reschedule', { id: made.id, date: today, startTime: '19:15' });
check('النقل بيحفظ المدة', moved.starts_at.slice(11, 16) === '19:15' && moved.ends_at.slice(11, 16) === '19:45', moved);
throws('النقل لوقت مشغول في نفس القاعة مرفوض', () => call('appointments.reschedule', { id: made.id, date: today, startTime: '18:00' }), 'تعارض');

call('appointments.setStatus', { id: made.id, status: 'no_show' });
const afterNoShow = call('appointments.list', { date: today, status: 'all' }).find((a) => a.id === made.id);
check('علامة لم يحضر بتتسجل', afterNoShow.status === 'no_show');
const freedRoom = call('rooms.list', { date: today }).find((r) => r.id === freeRoom.id);
check('الميعاد الملغي بيرجّع القاعة', !freedRoom.bookings.some((b) => b.status === 'booked' && b.id === made.booking_id));

const calDay = call('appointments.calendar', { startDate: today, days: 1, by: 'host' });
const calWeek = call('appointments.calendar', { startDate: dbModule.addDays(today, -1), days: 7, by: 'room' });
check('تقويم اليوم بيرجّع كل المضيفين', calDay.resources.length === staff.filter((s) => s.active).length);
check('تقويم اليوم فيه مواعيد', calDay.items.length > 0);
check('تقويم الأسبوع فيه 7 أيام', calWeek.days.length === 7);
check('تقويم القاعات بيرجّع حجوزات كمان', calWeek.items.some((i) => i.source === 'booking'));
check('الحجوزات مش مربوطة بميعاد بتظهر لوحدها', calWeek.items.some((i) => i.source === 'booking' && i.title.includes('ورشة')));

const maintenanceRoom = call('rooms.list', { date: today }).find((r) => r.status === 'maintenance');
throws('قاعة الصيانة مش بتتحجز', () => call('bookings.create', { roomId: maintenanceRoom.id, title: 'صيانة', date: today, startTime: '19:00', endTime: '19:30' }), 'صيانة');
const roomOccupancy = call('rooms.list', { date: today }).find((r) => r.occupancy > 0);
check('إشغال القاعات بيتحسب من الداخلين', !!roomOccupancy && roomOccupancy.capacity >= roomOccupancy.occupancy);

/* ------------------------------- parcels ----------------------------- */
const nuha = staff.find((s) => s.name === 'نهى فتحي');
const parcel = call('parcels.create', { courier: 'UPS', company: 'شركة اختبار', recipientName: nuha.name, recipientStaffId: nuha.id, description: 'ظرف اختبار' });
check('الطرد بياخد كود مرجعي', /^P-10\d\d$/.test(parcel.ref), parcel.ref);
check('الطرد بيرتبط بالموظف المستلم', parcel.recipient_staff_name === nuha.name, parcel.recipient_staff_name);
check('إشعار الطرد اتعمل للموظف', call('notifications.list', { limit: 5 }).some((n) => n.parcel_id === parcel.id));
const collected = call('parcels.collect', { id: parcel.id, collectedBy: nuha.name, collectedPhone: '0100' });
check('تسليم الطرد بيتسجل بالوقت', !!collected.collected_at);
throws('الطرد مش بيتسلم مرتين', () => call('parcels.collect', { id: parcel.id, collectedBy: 'حد تاني' }), 'اتسلم');
check('الطرد المسلّم خرج من الأمانة', !call('parcels.list', { scope: 'waiting' }).some((p) => p.id === parcel.id));

/* --------------------------- shifts and log -------------------------- */
const week = call('shifts.week', {});
check('جدول الأسبوع فيه 7 أيام', week.days.length === 7);
call('shifts.set', { staffId: staff[0].id, day: today, kind: 'evening' });
check('تغيير الشيفت بيتحفظ', call('shifts.week', {}).shifts.some((s) => s.staff_id === staff[0].id && s.day === today && s.kind === 'evening'));
const shiftNow = call('shifts.now', {});
check('المناوبين الآن بيرجّع شيفت', ['morning', 'evening', 'night'].includes(shiftNow.kind));
const handover = call('handovers.create', { fromStaffId: staff[0].id, toStaffId: staff[1].id, body: 'اختبار تسليم شيفت' });
check('تسليم الشيفت بيتسجل', handover.id > 0);
call('handovers.ack', { id: handover.id, staffId: staff[1].id });
check('تسليم الشيفت بيتأكد', !!call('handovers.list', {}).find((h) => h.id === handover.id).ack_at);
throws('تسليم فاضي مرفوض', () => call('handovers.create', { body: '  ' }), 'مطلوب');
call('shiftnotes.create', { body: 'ملاحظة اختبار', kind: 'note', staffId: staff[0].id });
const log = call('shiftlog', {});
check('سجل الشيفت بيجمع الحركة', log.entries.length > 5, log.entries.length);
check('السجل فيه دخول وخروج زوار', log.entries.some((e) => e.kind === 'visitor_in') && log.entries.some((e) => e.kind === 'visitor_out'));
check('السجل فيه طرود', log.entries.some((e) => e.kind === 'parcel_in'));

/* ------------------------------- reports ----------------------------- */
const report = call('reports.range', { from: dbModule.addDays(today, -6), to: today });
check('التقرير بيرجّع صف لكل يوم', report.days.length === 7, report.days.length);
check('إجمالي الزوار في التقرير = مجموع الأيام', report.totals.visitors === report.days.reduce((a, d) => a + d.visitors, 0));
check('نسبة عدم الحضور بين 0 و100', report.totals.noShowRate >= 0 && report.totals.noShowRate <= 100, report.totals.noShowRate);
check('التقرير فيه متوسط مدة الزيارة', report.totals.avgMinutes > 0, report.totals.avgMinutes);
check('التقرير فيه استغلال القاعات', report.utilization.length === 6);
check('التقرير فيه توزيع بالساعة', report.hourly.length === 12);
throws('فترة مقلوبة مرفوضة', () => call('reports.range', { from: today, to: dbModule.addDays(today, -3) }), 'بعد نهايتها');
const csv = call('reports.csv', { from: dbModule.addDays(today, -6), to: today });
check('CSV فيه صف رأس + صفوف الأيام + الإجمالي', csv.content.split('\r\n').filter(Boolean).length === 9, csv.content.split('\r\n').filter(Boolean).length);
check('CSV فيه أعمدة الساعات', csv.content.split('\r\n')[0].includes(',08,09'));
check('CSV بيبدأ بـ BOM عشان Excel', csv.content.charCodeAt(0) === 0xfeff);
check('اسم ملف CSV فيه الفترة', csv.filename.includes(report.from) && csv.filename.endsWith('.csv'));

/* ---------------------------- notifications -------------------------- */
const unread = call('notifications.list', { unreadOnly: true });
check('في إشعارات غير مقروءة', unread.length > 0, unread.length);
call('notifications.read', { id: unread[0].id });
check('الإشعار بيتقري', call('notifications.list', { unreadOnly: true }).length === unread.length - 1);
call('notifications.readAll', {});
check('الكل مقروء', call('notifications.list', { unreadOnly: true }).length === 0);

/* ------------------------------- backup ------------------------------ */
const before = call('app.info', {}).counts;
const payload = call('backup.export', {});
check('النسخة الاحتياطية فيها الجداول الجديدة', Array.isArray(payload.parcels) && Array.isArray(payload.handovers) && Array.isArray(payload.pre_registrations));
call('demo.reset', {});
check('المسح بيفضي الجداول', call('app.info', {}).counts.visitors === 0);
call('backup.apply', { payload });
const after = call('app.info', {}).counts;
check('الاستيراد بيرجّع كل البيانات', JSON.stringify(before) === JSON.stringify(after), { before, after });
throws('ملف غلط مرفوض', () => call('backup.apply', { payload: { app: 'other' } }), 'مش نسخة حضور');

/* --------------------------- legacy migration ------------------------ */
const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'hudoor-v1-'));
const v1 = new Database(path.join(dir2, 'v1.db'));
v1.exec(`CREATE TABLE visitors (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT, company TEXT,
          purpose TEXT NOT NULL DEFAULT 'زيارة', host_staff_id INTEGER, room_id INTEGER, appointment_id INTEGER,
          badge_no INTEGER NOT NULL, check_in TEXT NOT NULL, check_out TEXT, note TEXT);
         CREATE TABLE appointments (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, visitor_name TEXT NOT NULL,
          phone TEXT, company TEXT, host_staff_id INTEGER, room_id INTEGER, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending', note TEXT, created_at TEXT NOT NULL);
         INSERT INTO visitors (name, purpose, badge_no, check_in) VALUES ('قديم', 'زيارة', 1, '2026-12-01T09:00:00');
         PRAGMA user_version = 1;`);
v1.close();
const migrated = dbModule.open(path.join(dir2, 'v1.db'));
const cols = migrated.prepare('PRAGMA table_info(visitors)').all().map((c) => c.name);
check('قاعدة قديمة بتترقّى لنسخة 2', migrated.pragma('user_version', { simple: true }) === 2);
check('أعمدة v2 اتضافت للزوار', ['pre_reg_id', 'badge_printed_at', 'notified_at'].every((c) => cols.includes(c)));
check('البيانات القديمة فضلت', migrated.prepare('SELECT count(*) AS c FROM visitors').get().c === 1);
migrated.close();

/* ----------------------------- performance --------------------------- */
const big = dbModule.open(path.join(dir, 'big.db'));
const bigCall = createRpc(big);
bigCall('demo.seed', {});
const insert = big.prepare(`INSERT INTO visitors (name, purpose, badge_no, check_in, check_out) VALUES (?,?,?,?,?)`);
const bulk = big.transaction(() => {
  for (let i = 0; i < 5000; i++) {
    const day = dbModule.addDays(today, -(i % 30));
    insert.run(`زائر ${i}`, 'زيارة', 200000 + i, `${day}T09:${String(i % 60).padStart(2, '0')}:00`, `${day}T10:${String(i % 60).padStart(2, '0')}:00`);
  }
});
bulk();
const t0 = Date.now();
bigCall('visitors.list', { scope: 'all', limit: 200 });
bigCall('dashboard.summary', {});
bigCall('reports.range', { from: dbModule.addDays(today, -29), to: today });
const elapsed = Date.now() - t0;
check('الاستعلامات سريعة على 5000 سجل', elapsed < 400, `${elapsed}ms`);
big.close();

/* -------------------------------- report ----------------------------- */
console.log(`\n${checks - failures.length}/${checks} checks passed`);
if (failures.length) {
  console.log('\nFAILED:');
  for (const f of failures) console.log(' -', f);
  process.exit(1);
}
console.log('data layer OK');
