'use strict';
/**
 * حضور — data layer.
 * Plain SQLite through better-sqlite3. No network, no ORM, one file on disk.
 * Timestamps are stored as local wall-clock strings ("YYYY-MM-DDTHH:mm:ss")
 * because a front desk works in the building's local time, not UTC.
 */
const path = require('node:path');
const fs = require('node:fs');
const Database = require('better-sqlite3');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS staff (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  role        TEXT NOT NULL DEFAULT 'استقبال',
  department  TEXT,
  phone       TEXT,
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rooms (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  floor      TEXT,
  capacity   INTEGER NOT NULL DEFAULT 1,
  status     TEXT NOT NULL DEFAULT 'available'
             CHECK (status IN ('available','busy','maintenance')),
  note       TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS appointments (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  title        TEXT NOT NULL,
  visitor_name TEXT NOT NULL,
  phone        TEXT,
  company      TEXT,
  host_staff_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  room_id      INTEGER REFERENCES rooms(id) ON DELETE SET NULL,
  starts_at    TEXT NOT NULL,
  ends_at      TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending','arrived','done','canceled','no_show')),
  note         TEXT,
  created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS visitors (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  name           TEXT NOT NULL,
  phone          TEXT,
  company        TEXT,
  purpose        TEXT NOT NULL DEFAULT 'زيارة',
  host_staff_id  INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  room_id        INTEGER REFERENCES rooms(id) ON DELETE SET NULL,
  appointment_id INTEGER REFERENCES appointments(id) ON DELETE SET NULL,
  badge_no       INTEGER NOT NULL,
  check_in       TEXT NOT NULL,
  check_out      TEXT,
  note           TEXT
);

CREATE TABLE IF NOT EXISTS bookings (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id       INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  title         TEXT NOT NULL,
  host_staff_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  starts_at     TEXT NOT NULL,
  ends_at       TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'booked'
                CHECK (status IN ('booked','canceled')),
  note          TEXT,
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS shifts (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  staff_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  day      TEXT NOT NULL,
  kind     TEXT NOT NULL CHECK (kind IN ('morning','evening','night','off')),
  UNIQUE (staff_id, day)
);

CREATE INDEX IF NOT EXISTS idx_visitors_checkin ON visitors (check_in);
CREATE INDEX IF NOT EXISTS idx_visitors_open ON visitors (check_out) WHERE check_out IS NULL;
CREATE INDEX IF NOT EXISTS idx_appts_start ON appointments (starts_at);
CREATE INDEX IF NOT EXISTS idx_bookings_room_start ON bookings (room_id, starts_at);
CREATE INDEX IF NOT EXISTS idx_bookings_start ON bookings (starts_at);
CREATE INDEX IF NOT EXISTS idx_shifts_day ON shifts (day);
`;

const DEFAULT_SETTINGS = {
  orgName: 'برج النيل — الاستقبال',
  deskLabel: 'مكتب الاستقبال الرئيسي',
  workStart: '08:00',
  workEnd: '20:00',
  badgePrefix: 'V',
};

function pad(n) {
  return String(n).padStart(2, '0');
}

function localDateKey(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function localStamp(d = new Date()) {
  return `${localDateKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function addDays(dateKey, delta) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d + delta);
  return localDateKey(dt);
}

function open(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);

  const version = db.pragma('user_version', { simple: true });
  if (version < 1) db.pragma('user_version = 1');

  const insert = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) insert.run(k, v);

  return db;
}

function getSettings(db) {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const out = { ...DEFAULT_SETTINGS };
  for (const r of rows) out[r.key] = r.value;
  return out;
}

/* ------------------------------------------------------------------ */
/* demo data: a plausible day at a business-centre front desk          */
/* ------------------------------------------------------------------ */

const DEMO_STAFF = [
  ['سلمى عبد الرحمن', 'استقبال', 'الاستقبال', '01001234567'],
  ['محمود الشريف', 'استقبال', 'الاستقبال', '01112345678'],
  ['نهى فتحي', 'خدمة عملاء', 'الاستقبال', '01223456789'],
  ['كريم منصور', 'أمن', 'الأمن', '01034567890'],
  ['دينا سمير', 'منسقة قاعات', 'التشغيل', '01145678901'],
  ['أحمد جمال', 'استقبال ليلي', 'الاستقبال', '01256789012'],
];

const DEMO_ROOMS = [
  ['قاعة النيل', 'الدور ٣', 24, 'available'],
  ['غرفة الاجتماعات أ', 'الدور ٢', 10, 'available'],
  ['غرفة الاجتماعات ب', 'الدور ٢', 8, 'busy'],
  ['قاعة التدريب', 'الدور ١', 30, 'available'],
  ['غرفة المقابلات', 'الدور ٤', 4, 'available'],
  ['قاعة المؤتمرات', 'الدور ٣', 60, 'maintenance'],
];

const DEMO_VISITORS = [
  ['عمر الجندي', 'شركة دلتا للبرمجيات', 'اجتماع عمل', 'صباح الخير، معاد مع المهندس محمود'],
  ['هبة رمضان', 'بنك القاهرة', 'توقيع مستندات', ''],
  ['يوسف عادل', 'مورّد أنظمة التكييف', 'صيانة', 'فني تكييف — الدور ٤'],
  ['منى عبد الله', '—', 'مقابلة عمل', 'متقدمة لوظيفة محاسب'],
  ['طارق حسني', 'مجموعة النور', 'زيارة', ''],
  ['سارة إبراهيم', 'مكتب المحاماة — أ. فؤاد', 'تسليم أوراق', ''],
  ['خالد مصطفى', 'شركة أوريكس', 'اجتماع عمل', ''],
  ['ريهام سامي', '—', 'استفسار', ''],
];

/* Appointments are placed around the moment the demo is loaded, so the day
   always looks alive whenever it is seeded: two already happened, one is in
   progress, the rest are still coming. */
const DEMO_APPOINTMENTS = [
  // title, visitor, company, hostIdx, roomIdx, minutesFromRef, duration, status
  ['اجتماع لجنة المشتريات', 'عمر الجندي', 'شركة دلتا للبرمجيات', 1, 1, -95, 60, 'done'],
  ['توقيع عقد الإيجار', 'هبة رمضان', 'بنك القاهرة', 2, 2, -40, 45, 'arrived'],
  ['مقابلة وظيفة محاسب', 'منى عبد الله', '—', 3, 5, 20, 30, 'pending'],
  ['عرض أنظمة الأمن', 'خالد مصطفى', 'شركة أوريكس', 4, 3, 55, 45, 'pending'],
  ['اجتماع فريق التشغيل', 'دينا سمير', 'داخلي', 5, 2, 95, 60, 'pending'],
  ['زيارة مورّد أنظمة التكييف', 'يوسف عادل', 'مورّد أنظمة التكييف', 1, 4, 150, 30, 'pending'],
  ['مراجعة ميزانية الربع', 'طارق حسني', 'مجموعة النور', 2, 1, 200, 60, 'pending'],
];

const DEMO_SHIFT_PATTERN = ['morning', 'morning', 'evening', 'night', 'morning', 'off'];

function hm(minutesFromMidnight) {
  const m = Math.max(0, Math.min(23 * 60 + 59, Math.round(minutesFromMidnight)));
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

function seedDemo(db) {
  const now = new Date();
  const today = localDateKey(now);
  const stamp = localStamp(now);

  const dayStart = 8 * 60;   // the demo day runs 08:00 → 20:00
  const dayEnd = 20 * 60;
  const nowMin = now.getHours() * 60 + now.getMinutes();
  // reference point for the day's schedule: "now", kept inside working hours
  const ref = Math.max(dayStart + 120, Math.min(dayEnd - 180, nowMin));
  const clamp = (m, dur) => Math.max(dayStart + 15, Math.min(dayEnd - dur - 15, m));

  const tx = db.transaction(() => {
    db.exec('DELETE FROM shifts; DELETE FROM bookings; DELETE FROM visitors; DELETE FROM appointments; DELETE FROM rooms; DELETE FROM staff;');

    const insStaff = db.prepare('INSERT INTO staff (name, role, department, phone, active, created_at) VALUES (?,?,?,?,1,?)');
    const staffIds = DEMO_STAFF.map((s) => insStaff.run(s[0], s[1], s[2], s[3], stamp).lastInsertRowid);

    const insRoom = db.prepare('INSERT INTO rooms (name, floor, capacity, status, created_at) VALUES (?,?,?,?,?)');
    const roomIds = DEMO_ROOMS.map((r) => insRoom.run(r[0], r[1], r[2], r[3], stamp).lastInsertRowid);

    const insAppt = db.prepare(`INSERT INTO appointments
      (title, visitor_name, phone, company, host_staff_id, room_id, starts_at, ends_at, status, note, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
    const insBooking = db.prepare(`INSERT INTO bookings (room_id, title, host_staff_id, starts_at, ends_at, status, note, created_at)
      VALUES (?,?,?,?,?, 'booked', '', ?)`);

    const apptIds = [];
    DEMO_APPOINTMENTS.forEach((a, i) => {
      const [title, who, company, hostIdx, roomIdx, offset, mins, status] = a;
      const startMin = clamp(ref + offset, mins);
      const starts = `${today}T${hm(startMin)}:00`;
      const ends = `${today}T${hm(startMin + mins)}:00`;
      apptIds.push(insAppt.run(title, who, '0100000' + (1000 + i), company, staffIds[hostIdx], roomIds[roomIdx], starts, ends, status, '', stamp).lastInsertRowid);
      insBooking.run(roomIds[roomIdx], title, staffIds[hostIdx], starts, ends, stamp);
    });

    const insVisitor = db.prepare(`INSERT INTO visitors
      (name, phone, company, purpose, host_staff_id, room_id, appointment_id, badge_no, check_in, check_out, note)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`);

    // three people are still inside the building right now
    const inside = [
      [0, 0, 0, 62],
      [1, 1, 1, 35],
      [6, 3, 3, 12],
    ];
    inside.forEach(([vIdx, hostIdx, roomIdx, minsAgo], i) => {
      const t = new Date(now.getTime() - Math.min(minsAgo, Math.max(0, nowMin - dayStart)) * 60000);
      insVisitor.run(DEMO_VISITORS[vIdx][0], '0100000' + i, DEMO_VISITORS[vIdx][1], DEMO_VISITORS[vIdx][2],
        staffIds[hostIdx], roomIds[roomIdx], apptIds[vIdx], 1041 + i, localStamp(t), null, DEMO_VISITORS[vIdx][3]);
    });

    // and four who already finished and left
    const left = [
      [2, 3, 240, 195, 4],
      [4, 0, 300, 250, 2],
      [5, 1, 200, 160, 1],
      [7, 2, 150, 120, 0],
    ];
    left.forEach(([vIdx, hostIdx, inAgo, outAgo, roomIdx], i) => {
      const tIn = new Date(now.getTime() - inAgo * 60000);
      const tOut = new Date(now.getTime() - outAgo * 60000);
      insVisitor.run(DEMO_VISITORS[vIdx][0], '0100001' + i, DEMO_VISITORS[vIdx][1], DEMO_VISITORS[vIdx][2],
        staffIds[hostIdx], roomIds[roomIdx], null, 1031 + i, localStamp(tIn), localStamp(tOut), DEMO_VISITORS[vIdx][3]);
    });

    // two more bookings that are not tied to appointments
    insBooking.run(roomIds[3], 'ورشة تدريب الموظفين الجدد', staffIds[4], `${today}T${hm(clamp(ref - 120, 180))}:00`, `${today}T${hm(clamp(ref - 120, 180) + 180)}:00`, stamp);
    insBooking.run(roomIds[1], 'مراجعة خطة التسويق', staffIds[2], `${today}T${hm(clamp(ref + 240, 60))}:00`, `${today}T${hm(clamp(ref + 240, 60) + 60)}:00`, stamp);

    const insShift = db.prepare('INSERT INTO shifts (staff_id, day, kind) VALUES (?,?,?)');
    for (let dayOffset = -1; dayOffset < 6; dayOffset++) {
      const day = addDays(today, dayOffset);
      staffIds.forEach((sid, i) => {
        const kind = DEMO_SHIFT_PATTERN[(i + dayOffset + 12) % DEMO_SHIFT_PATTERN.length];
        insShift.run(sid, day, kind);
      });
    }
  });

  tx();
  return { ok: true };
}

function resetDemo(db) {
  const tx = db.transaction(() => {
    db.exec('DELETE FROM shifts; DELETE FROM bookings; DELETE FROM visitors; DELETE FROM appointments; DELETE FROM rooms; DELETE FROM staff;');
  });
  tx();
  return { ok: true };
}

module.exports = {
  open,
  getSettings,
  seedDemo,
  resetDemo,
  localDateKey,
  localStamp,
  addDays,
  pad,
};
