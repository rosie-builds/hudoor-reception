'use strict';
/**
 * حضور — data layer.
 * Plain SQLite through better-sqlite3. No network, no ORM, one file on disk.
 * Timestamps are stored as local wall-clock strings ("YYYY-MM-DDTHH:mm:ss")
 * because a front desk works in the building's local time, not UTC.
 *
 * Schema-level rules that the app cannot bypass (they are triggers, so even a
 * raw INSERT is refused): a room cannot be booked twice at the same time, a
 * host cannot have two overlapping appointments, and a badge number cannot be
 * open twice at once.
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

CREATE TABLE IF NOT EXISTS appointments (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  title         TEXT NOT NULL,
  visitor_name  TEXT NOT NULL,
  phone         TEXT,
  company       TEXT,
  host_staff_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  room_id       INTEGER REFERENCES rooms(id) ON DELETE SET NULL,
  booking_id    INTEGER REFERENCES bookings(id) ON DELETE SET NULL,
  starts_at     TEXT NOT NULL,
  ends_at       TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending','arrived','done','canceled','no_show')),
  note          TEXT,
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pre_registrations (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  code          TEXT NOT NULL UNIQUE,
  visitor_name  TEXT NOT NULL,
  phone         TEXT,
  company       TEXT,
  purpose       TEXT NOT NULL DEFAULT 'زيارة',
  host_staff_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  room_id       INTEGER REFERENCES rooms(id) ON DELETE SET NULL,
  expected_at   TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending','used','canceled','expired')),
  note          TEXT,
  visitor_id    INTEGER,
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS visitors (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  name             TEXT NOT NULL,
  phone            TEXT,
  company          TEXT,
  purpose          TEXT NOT NULL DEFAULT 'زيارة',
  host_staff_id    INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  room_id          INTEGER REFERENCES rooms(id) ON DELETE SET NULL,
  appointment_id   INTEGER REFERENCES appointments(id) ON DELETE SET NULL,
  pre_reg_id       INTEGER REFERENCES pre_registrations(id) ON DELETE SET NULL,
  badge_no         INTEGER NOT NULL,
  check_in         TEXT NOT NULL,
  check_out        TEXT,
  badge_printed_at TEXT,
  notified_at      TEXT,
  note             TEXT
);

CREATE TABLE IF NOT EXISTS notifications (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  kind       TEXT NOT NULL,
  staff_id   INTEGER REFERENCES staff(id) ON DELETE CASCADE,
  visitor_id INTEGER REFERENCES visitors(id) ON DELETE CASCADE,
  parcel_id  INTEGER,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  read_at    TEXT
);

CREATE TABLE IF NOT EXISTS parcels (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  ref                 TEXT NOT NULL UNIQUE,
  courier             TEXT,
  company             TEXT,
  recipient_name      TEXT NOT NULL,
  recipient_staff_id  INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  description         TEXT,
  received_at         TEXT NOT NULL,
  received_by_staff_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  collected_at        TEXT,
  collected_by        TEXT,
  collected_phone     TEXT,
  note                TEXT
);

CREATE TABLE IF NOT EXISTS handovers (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  day           TEXT NOT NULL,
  shift_kind    TEXT NOT NULL CHECK (shift_kind IN ('morning','evening','night')),
  from_staff_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  to_staff_id   INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  body          TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  ack_at        TEXT,
  ack_staff_id  INTEGER REFERENCES staff(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS shift_notes (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  day      TEXT NOT NULL,
  at       TEXT NOT NULL,
  staff_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  kind     TEXT NOT NULL DEFAULT 'note' CHECK (kind IN ('note','incident','maintenance','other')),
  body     TEXT NOT NULL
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
CREATE INDEX IF NOT EXISTS idx_prereg_expected ON pre_registrations (expected_at);
CREATE INDEX IF NOT EXISTS idx_parcels_open ON parcels (collected_at) WHERE collected_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_notifications_open ON notifications (read_at) WHERE read_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_handovers_day ON handovers (day);

/* one badge number cannot be in the building twice */
CREATE UNIQUE INDEX IF NOT EXISTS idx_visitors_badge_open ON visitors (badge_no) WHERE check_out IS NULL;

/* ---- the room cannot be double-booked (schema-level, not app-level) ---- */
CREATE TRIGGER IF NOT EXISTS bookings_no_overlap_ins
BEFORE INSERT ON bookings
WHEN NEW.status = 'booked' AND EXISTS (
  SELECT 1 FROM bookings b
  WHERE b.room_id = NEW.room_id AND b.status = 'booked'
    AND b.starts_at < NEW.ends_at AND b.ends_at > NEW.starts_at
)
BEGIN SELECT RAISE(ABORT, 'ROOM_CONFLICT'); END;

CREATE TRIGGER IF NOT EXISTS bookings_no_overlap_upd
BEFORE UPDATE OF room_id, starts_at, ends_at, status ON bookings
WHEN NEW.status = 'booked' AND EXISTS (
  SELECT 1 FROM bookings b
  WHERE b.room_id = NEW.room_id AND b.status = 'booked' AND b.id <> NEW.id
    AND b.starts_at < NEW.ends_at AND b.ends_at > NEW.starts_at
)
BEGIN SELECT RAISE(ABORT, 'ROOM_CONFLICT'); END;

/* ---- a host cannot be in two appointments at once ---- */
CREATE TRIGGER IF NOT EXISTS appts_host_overlap_ins
BEFORE INSERT ON appointments
WHEN NEW.host_staff_id IS NOT NULL
 AND NEW.status IN ('pending','arrived','done')
 AND EXISTS (
  SELECT 1 FROM appointments a
  WHERE a.host_staff_id = NEW.host_staff_id
    AND a.status IN ('pending','arrived','done')
    AND a.starts_at < NEW.ends_at AND a.ends_at > NEW.starts_at
 )
BEGIN SELECT RAISE(ABORT, 'HOST_CONFLICT'); END;

CREATE TRIGGER IF NOT EXISTS appts_host_overlap_upd
BEFORE UPDATE OF host_staff_id, starts_at, ends_at, status ON appointments
WHEN NEW.host_staff_id IS NOT NULL
 AND NEW.status IN ('pending','arrived','done')
 AND EXISTS (
  SELECT 1 FROM appointments a
  WHERE a.host_staff_id = NEW.host_staff_id AND a.id <> NEW.id
    AND a.status IN ('pending','arrived','done')
    AND a.starts_at < NEW.ends_at AND a.ends_at > NEW.starts_at
 )
BEGIN SELECT RAISE(ABORT, 'HOST_CONFLICT'); END;
`;

const DEFAULT_SETTINGS = {
  orgName: 'برج النيل — الاستقبال',
  deskLabel: 'مكتب الاستقبال الرئيسي',
  workStart: '08:00',
  workEnd: '20:00',
  badgePrefix: 'V',
  badgeNote: 'الزيارة مصرّح بها داخل المبنى فقط، ولازم إظهار الشارة طول الوقت.',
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

function addMinutes(stampText, minutes) {
  const [datePart, timePart] = stampText.split('T');
  const [y, m, d] = datePart.split('-').map(Number);
  const [hh, mm] = timePart.split(':').map(Number);
  const dt = new Date(y, m - 1, d, hh, mm + minutes);
  return localStamp(dt);
}

/* ------------------------------------------------------------------ */
/* migration: v1 databases get the v2 columns added in place          */
/* ------------------------------------------------------------------ */

function ensureColumn(db, table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function migrate(db) {
  const version = db.pragma('user_version', { simple: true });
  if (version < 2) {
    ensureColumn(db, 'visitors', 'pre_reg_id', 'INTEGER');
    ensureColumn(db, 'visitors', 'badge_printed_at', 'TEXT');
    ensureColumn(db, 'visitors', 'notified_at', 'TEXT');
    ensureColumn(db, 'appointments', 'booking_id', 'INTEGER');
    db.pragma('user_version = 2');
  }
  return db.pragma('user_version', { simple: true });
}

function open(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  migrate(db);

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
/* demo data: one plausible day at a business-centre front desk        */
/* ------------------------------------------------------------------ */

const DEMO_STAFF = [
  ['سلمى عبد الرحمن', 'استقبال', 'الاستقبال', '01001234567'],
  ['محمود الشريف', 'استقبال', 'الاستقبال', '01112345678'],
  ['نهى فتحي', 'خدمة عملاء', 'الاستقبال', '01223456789'],
  ['كريم منصور', 'أمن', 'الأمن', '01034567890'],
  ['دينا سمير', 'منسقة قاعات', 'التشغيل', '01145678901'],
  ['أحمد جمال', 'استقبال ليلي', 'الاستقبال', '01256789012'],
];

// name, floor, capacity, status
const DEMO_ROOMS = [
  ['قاعة النيل', 'الدور ٣', 24, 'available'],
  ['غرفة الاجتماعات أ', 'الدور ٢', 10, 'available'],
  ['غرفة الاجتماعات ب', 'الدور ٢', 8, 'available'],
  ['قاعة التدريب', 'الدور ١', 30, 'available'],
  ['غرفة المقابلات', 'الدور ٤', 4, 'available'],
  ['قاعة المؤتمرات', 'الدور ٣', 60, 'maintenance'],
];

/* Appointments are placed around the moment the demo is loaded, so the day
   always looks alive whenever it is seeded. Slots are chosen so no host and no
   room overlaps — the schema triggers would refuse the seed otherwise.
   [title, visitor, company, hostIdx, roomIdx, minutesFromRef, duration, status] */
const DEMO_APPOINTMENTS = [
  ['اجتماع لجنة المشتريات', 'عمر الجندي', 'شركة دلتا للبرمجيات', 1, 1, -95, 60, 'done'],
  ['توقيع عقد الإيجار', 'هبة رمضان', 'بنك القاهرة', 2, 2, -40, 45, 'arrived'],
  ['استلام شحنة مستلزمات', 'مصطفى كامل', 'مورد المكتب', 5, 0, -30, 30, 'pending'],
  ['مقابلة وظيفة محاسب', 'منى عبد الله', '—', 4, 4, 20, 30, 'pending'],
  ['عرض أنظمة الأمن', 'خالد مصطفى', 'شركة أوريكس', 5, 3, 55, 45, 'pending'],
  ['اجتماع فريق التشغيل', 'دينا سمير', 'داخلي', 2, 2, 95, 60, 'pending'],
  ['زيارة مورّد أنظمة التكييف', 'يوسف عادل', 'مورّد أنظمة التكييف', 1, 4, 150, 30, 'pending'],
  ['مراجعة ميزانية الربع', 'طارق حسني', 'مجموعة النور', 2, 1, 200, 60, 'pending'],
];

const DEMO_SHIFT_PATTERN = ['morning', 'morning', 'morning', 'night', 'morning', 'off'];

function hm(minutesFromMidnight) {
  const m = Math.max(0, Math.min(23 * 60 + 59, Math.round(minutesFromMidnight)));
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

function seedDemo(db) {
  const now = new Date();
  const today = localDateKey(now);
  const stamp = localStamp(now);

  const dayStart = 8 * 60; // the demo day runs 08:00 → 20:00
  const dayEnd = 20 * 60;
  const nowMin = now.getHours() * 60 + now.getMinutes();
  // reference point for the day's schedule: "now", kept inside working hours
  const ref = Math.max(dayStart + 120, Math.min(dayEnd - 180, nowMin));
  const clamp = (m, dur) => Math.max(dayStart + 15, Math.min(dayEnd - dur - 15, m));

  const tx = db.transaction(() => {
    db.exec(`DELETE FROM notifications; DELETE FROM shift_notes; DELETE FROM handovers;
             DELETE FROM parcels; DELETE FROM pre_registrations; DELETE FROM shifts;
             DELETE FROM bookings; DELETE FROM visitors; DELETE FROM appointments;
             DELETE FROM rooms; DELETE FROM staff;`);

    const insStaff = db.prepare('INSERT INTO staff (name, role, department, phone, active, created_at) VALUES (?,?,?,?,1,?)');
    const staffIds = DEMO_STAFF.map((s) => insStaff.run(s[0], s[1], s[2], s[3], stamp).lastInsertRowid);

    const insRoom = db.prepare('INSERT INTO rooms (name, floor, capacity, status, created_at) VALUES (?,?,?,?,?)');
    const roomIds = DEMO_ROOMS.map((r) => insRoom.run(r[0], r[1], r[2], r[3], stamp).lastInsertRowid);

    const insBooking = db.prepare(`INSERT INTO bookings (room_id, title, host_staff_id, starts_at, ends_at, status, note, created_at)
      VALUES (?,?,?,?,?, 'booked', '', ?)`);
    const insAppt = db.prepare(`INSERT INTO appointments
      (title, visitor_name, phone, company, host_staff_id, room_id, booking_id, starts_at, ends_at, status, note, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);

    const apptIds = [];
    DEMO_APPOINTMENTS.forEach((a, i) => {
      const [title, who, company, hostIdx, roomIdx, offset, mins, status] = a;
      const startMin = clamp(ref + offset, mins);
      const starts = `${today}T${hm(startMin)}:00`;
      const ends = `${today}T${hm(startMin + mins)}:00`;
      const bookingId = insBooking.run(roomIds[roomIdx], title, staffIds[hostIdx], starts, ends, stamp).lastInsertRowid;
      apptIds.push(insAppt.run(title, who, '0100000' + (1000 + i), company, staffIds[hostIdx], roomIds[roomIdx], bookingId, starts, ends, status, '', stamp).lastInsertRowid);
    });

    // two bookings that are not appointments
    const workshopStart = clamp(ref - 120, 90);
    insBooking.run(roomIds[3], 'ورشة تدريب الموظفين الجدد', staffIds[4], `${today}T${hm(workshopStart)}:00`, `${today}T${hm(workshopStart + 90)}:00`, stamp);
    const reviewStart = clamp(ref + 240, 60);
    insBooking.run(roomIds[3], 'مراجعة خطة التسويق', staffIds[2], `${today}T${hm(reviewStart)}:00`, `${today}T${hm(reviewStart + 60)}:00`, stamp);

    // a few appointments on the days around today, so the week view has a week
    const endOf = (hhmm, mins) => {
      const [h, m] = hhmm.split(':').map(Number);
      return hm(h * 60 + m + mins);
    };
    const OTHER_DAYS = [
      ['مراجعة عقود التوريد', 'أميرة فؤاد', 'شركة النور', 2, 1, -1, '10:00', 60, 'done'],
      ['اجتماع مجلس الإدارة', 'حسام الدين', 'مجموعة النيل', 1, 0, -1, '12:30', 90, 'done'],
      ['عرض حلول البرمجيات', 'كريم عادل', 'سوفت وير هاوس', 3, 3, 1, '09:30', 45, 'pending'],
      ['توقيع اتفاقية شراكة', 'ليلى مراد', 'بنك مصر', 4, 4, 1, '11:00', 60, 'pending'],
      ['ورشة السلامة والصحة المهنية', 'مصطفى شعبان', 'داخلي', 5, 2, 2, '13:00', 90, 'pending'],
    ];
    OTHER_DAYS.forEach((a, i) => {
      const [title, who, company, hostIdx, roomIdx, offset, startHM, mins, status] = a;
      const day = addDays(today, offset);
      const starts = `${day}T${startHM}:00`;
      const ends = `${day}T${endOf(startHM, mins)}:00`;
      const bookingId = insBooking.run(roomIds[roomIdx], title, staffIds[hostIdx], starts, ends, stamp).lastInsertRowid;
      insAppt.run(title, who, '0100000' + (2000 + i), company, staffIds[hostIdx], roomIds[roomIdx], bookingId, starts, ends, status, '', stamp);
    });

    const insVisitor = db.prepare(`INSERT INTO visitors
      (name, phone, company, purpose, host_staff_id, room_id, appointment_id, pre_reg_id, badge_no, check_in, check_out, badge_printed_at, notified_at, note)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);

    const at = (minsAgo) => localStamp(new Date(now.getTime() - minsAgo * 60000));

    // three people are inside the building right now
    insVisitor.run('هبة رمضان', '01000001001', 'بنك القاهرة', 'توقيع مستندات', staffIds[2], roomIds[2], apptIds[1], null, 1041, at(40), null, at(40), at(40), '');
    insVisitor.run('يوسف عادل', '01000001002', 'مورّد أنظمة التكييف', 'صيانة', staffIds[3], roomIds[4], null, null, 1042, at(12), null, at(12), null, 'فني تكييف — الدور ٤');
    insVisitor.run('سارة إبراهيم', '01000001003', 'مكتب المحاماة — أ. فؤاد', 'تسليم مستندات', staffIds[4], roomIds[0], null, null, 1043, at(6), null, null, null, '');

    // and four who already finished and left
    insVisitor.run('عمر الجندي', '01000001004', 'شركة دلتا للبرمجيات', 'اجتماع عمل', staffIds[1], roomIds[1], apptIds[0], null, 1038, at(100), at(30), at(100), at(100), 'معاد مع المهندس محمود');
    insVisitor.run('طارق حسني', '01000001005', 'مجموعة النور', 'زيارة', staffIds[1], roomIds[1], null, null, 1039, at(170), at(85), at(170), at(170), '');
    insVisitor.run('ريهام سامي', '01000001006', '—', 'استفسار', staffIds[2], null, null, null, 1040, at(210), at(145), at(210), at(210), '');
    insVisitor.run('منى عبد الله', '01000001007', '—', 'مقابلة عمل', staffIds[4], roomIds[4], null, null, 1037, at(260), at(175), at(260), at(260), 'متقدمة لوظيفة محاسب');

    // pre-registrations: the visitor gets a code before arriving
    const insPre = db.prepare(`INSERT INTO pre_registrations
      (code, visitor_name, phone, company, purpose, host_staff_id, room_id, expected_at, status, note, visitor_id, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
    insPre.run('HR-3X8N', 'هبة رمضان', '01000001001', 'بنك القاهرة', 'توقيع مستندات', staffIds[2], roomIds[2],
      `${today}T${hm(clamp(ref - 40, 45))}:00`, 'used', '', null, stamp);
    insPre.run('HR-7K2M', 'خالد مصطفى', '01000002002', 'شركة أوريكس', 'اجتماع عمل', staffIds[5], roomIds[3],
      `${today}T${hm(clamp(ref + 55, 45))}:00`, 'pending', 'عرض أنظمة الأمن', null, stamp);
    insPre.run('HR-9Q4P', 'منة الله رأفت', '01000002003', 'مكتب التوريدات', 'تسليم عروض', staffIds[1], roomIds[1],
      `${today}T${hm(clamp(ref + 150, 30))}:00`, 'pending', '', null, stamp);
    insPre.run('HR-5B7C', 'مؤمن سعد', '01000002004', 'شركة النيل للشحن', 'اجتماع عمل', staffIds[2], roomIds[2],
      `${addDays(today, 1)}T10:30:00`, 'pending', 'زيارة صباحية', null, stamp);

    // parcels: three still on the shelf, two already collected
    const insParcel = db.prepare(`INSERT INTO parcels
      (ref, courier, company, recipient_name, recipient_staff_id, description, received_at, received_by_staff_id, collected_at, collected_by, collected_phone, note)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
    insParcel.run('P-1041', 'أرامكس', 'Amazon', 'نهى فتحي', staffIds[2], 'كرتونة صغيرة — إكسسوارات', at(170), staffIds[0], null, null, null, '');
    insParcel.run('P-1042', 'DHL', 'بنك القاهرة', 'محمود الشريف', staffIds[1], 'مستندات — ظرف مقفول', at(90), staffIds[1], null, null, null, '');
    insParcel.run('P-1043', 'فيديكس', '—', 'سلمى عبد الرحمن', staffIds[0], 'شنطة لابتوب', at(15), staffIds[4], null, null, null, '');
    insParcel.run('P-1039', 'أرامكس', '—', 'سلمى عبد الرحمن', staffIds[0], 'مغلف', at(260), staffIds[0], at(190), 'سلمى عبد الرحمن', '01001234567', '');
    insParcel.run('P-1040', 'فيديكس', '—', 'دينا سمير', staffIds[4], 'كاتالوج قاعات', at(200), staffIds[1], at(120), 'دينا سمير', '01145678901', '');

    // shift handover + log
    const insHandover = db.prepare(`INSERT INTO handovers (day, shift_kind, from_staff_id, to_staff_id, body, created_at, ack_at, ack_staff_id)
      VALUES (?,?,?,?,?,?,?,?)`);
    insHandover.run(addDays(today, -1), 'evening', staffIds[1], staffIds[0],
      'الخزنة اتقفلت على ٧:٤٠م. زائر الدور الرابع خرج بعد الموعد، اتأكدت منه. باقي طرود في الأمانة: واحد لنهى.', `${addDays(today, -1)}T19:55:00`, `${addDays(today, -1)}T20:05:00`, staffIds[0]);
    insHandover.run(today, 'night', staffIds[3], staffIds[0],
      'تكييف غرفة المقابلات (الدور ٤) بايظ ومحتاج صيانة. باب الخدمة على الدور الأول اتقفل على ٢ص. مفيش زوار بعد ١٠م.', `${today}T07:55:00`, null, null);

    const insNote = db.prepare('INSERT INTO shift_notes (day, at, staff_id, kind, body) VALUES (?,?,?,?,?)');
    insNote.run(today, `${today}T10:15:00`, staffIds[3], 'maintenance', 'اتصلنا بالصيانة بخصوص تكييف غرفة المقابلات — جايين بعد الضهر.');
    insNote.run(today, `${today}T12:05:00`, staffIds[0], 'note', 'تسليم مفتاح قاعة التدريب لمشرف الورشة.');

    // host notifications
    const insNotif = db.prepare('INSERT INTO notifications (kind, staff_id, visitor_id, parcel_id, title, body, created_at, read_at) VALUES (?,?,?,?,?,?,?,?)');
    insNotif.run('visitor_arrived', staffIds[2], 1, null, 'وصلت هبة رمضان', 'بنك القاهرة — توقيع مستندات · غرفة الاجتماعات ب', at(40), null);
    insNotif.run('parcel_arrived', staffIds[1], null, 2, 'طرد جديد باسمك', 'P-1042 · DHL — مستندات من بنك القاهرة', at(90), at(80));

    // shifts: a full week, today's row hand-set so the demo always has a desk
    const todayRow = ['morning', 'morning', 'morning', 'night', 'morning', 'off'];
    const insShift = db.prepare('INSERT INTO shifts (staff_id, day, kind) VALUES (?,?,?)');
    for (let dayOffset = -1; dayOffset < 6; dayOffset++) {
      const day = addDays(today, dayOffset);
      staffIds.forEach((sid, i) => {
        const kind = dayOffset === 0 ? todayRow[i] : DEMO_SHIFT_PATTERN[(i + dayOffset + 12) % DEMO_SHIFT_PATTERN.length];
        insShift.run(sid, day, kind);
      });
    }
  });

  tx();
  return { ok: true };
}

function resetDemo(db) {
  const tx = db.transaction(() => {
    db.exec(`DELETE FROM notifications; DELETE FROM shift_notes; DELETE FROM handovers;
             DELETE FROM parcels; DELETE FROM pre_registrations; DELETE FROM shifts;
             DELETE FROM bookings; DELETE FROM visitors; DELETE FROM appointments;
             DELETE FROM rooms; DELETE FROM staff;`);
  });
  tx();
  return { ok: true };
}

module.exports = {
  open,
  migrate,
  getSettings,
  seedDemo,
  resetDemo,
  localDateKey,
  localStamp,
  addDays,
  addMinutes,
  pad,
  DEFAULT_SETTINGS,
};
