'use strict';
/**
 * حضور — shared validation and SQL fragments for the RPC modules.
 */
const { localDateKey, localStamp, addDays, addMinutes, pad } = require('./db.cjs');

const SHIFT_WINDOWS = {
  morning: ['08:00', '16:00'],
  evening: ['16:00', '24:00'],
  night: ['00:00', '08:00'],
};

const SHIFT_KINDS = ['morning', 'evening', 'night'];
const APPT_STATUSES = ['pending', 'arrived', 'done', 'canceled', 'no_show'];

function fail(message) {
  const err = new Error(message);
  err.userMessage = message;
  throw err;
}

function str(value, label, { required = true, max = 200 } = {}) {
  const v = value == null ? '' : String(value).trim();
  if (required && !v) fail(`${label} مطلوب`);
  return v.slice(0, max);
}

function int(value, label, { min = null, max = null, fallback = null } = {}) {
  if (value === '' || value === null || value === undefined) {
    if (fallback !== null) return fallback;
    fail(`${label} مطلوب`);
  }
  const n = Number(value);
  if (!Number.isFinite(n)) fail(`${label} غير صحيح`);
  const r = Math.round(n);
  if (min !== null && r < min) fail(`${label} لازم يكون ${min} أو أكثر`);
  if (max !== null && r > max) fail(`${label} لازم يكون ${max} أو أقل`);
  return r;
}

function id(value, label) {
  return int(value, label, { min: 1 });
}

function maybeId(value, label) {
  if (value === '' || value === null || value === undefined) return null;
  return id(value, label);
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function time(value, label) {
  const v = str(value, label, { max: 5 });
  if (!TIME_RE.test(v)) fail(`${label} غير صحيح (HH:MM)`);
  return v;
}

function date(value, label) {
  const v = str(value, label, { max: 10 });
  if (!DATE_RE.test(v)) fail(`${label} غير صحيح`);
  return v;
}

function stamp(day, hm) {
  return `${day}T${hm}:00`;
}

function hhmm(totalMinutes) {
  const m = Math.max(0, Math.min(24 * 60, Math.round(totalMinutes)));
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

function minutesOfDay(stampText) {
  const t = stampText.slice(11, 16);
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

function minutesBetween(a, b) {
  return Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000);
}

function shiftKindAt(nowHM) {
  for (const [kind, [from, to]] of Object.entries(SHIFT_WINDOWS)) {
    if (nowHM >= from && nowHM < to) return kind;
  }
  return 'night';
}

/* SQL fragments shared by the handlers */
const VISITOR_SELECT = `
  SELECT v.id, v.name, v.phone, v.company, v.purpose, v.badge_no,
         v.check_in, v.check_out, v.note, v.appointment_id, v.pre_reg_id,
         v.badge_printed_at, v.notified_at,
         v.host_staff_id, v.room_id,
         s.name AS host_name, r.name AS room_name, r.floor AS room_floor
  FROM visitors v
  LEFT JOIN staff s ON s.id = v.host_staff_id
  LEFT JOIN rooms r ON r.id = v.room_id`;

const APPT_SELECT = `
  SELECT a.id, a.title, a.visitor_name, a.phone, a.company, a.starts_at, a.ends_at,
         a.status, a.note, a.host_staff_id, a.room_id, a.booking_id,
         s.name AS host_name, r.name AS room_name, r.floor AS room_floor,
         (SELECT v.id FROM visitors v WHERE v.appointment_id = a.id ORDER BY v.id DESC LIMIT 1) AS visitor_id
  FROM appointments a
  LEFT JOIN staff s ON s.id = a.host_staff_id
  LEFT JOIN rooms r ON r.id = a.room_id`;

const BOOKING_SELECT = `
  SELECT b.id, b.room_id, b.title, b.starts_at, b.ends_at, b.status, b.note,
         b.host_staff_id, s.name AS host_name, r.name AS room_name
  FROM bookings b
  LEFT JOIN staff s ON s.id = b.host_staff_id
  LEFT JOIN rooms r ON r.id = b.room_id`;

const PARCEL_SELECT = `
  SELECT p.id, p.ref, p.courier, p.company, p.recipient_name, p.recipient_staff_id,
         p.description, p.received_at, p.received_by_staff_id, p.collected_at,
         p.collected_by, p.collected_phone, p.note,
         s.name AS recipient_staff_name, rb.name AS received_by_name
  FROM parcels p
  LEFT JOIN staff s ON s.id = p.recipient_staff_id
  LEFT JOIN staff rb ON rb.id = p.received_by_staff_id`;

const PREREG_SELECT = `
  SELECT p.id, p.code, p.visitor_name, p.phone, p.company, p.purpose,
         p.host_staff_id, p.room_id, p.expected_at, p.status, p.note, p.visitor_id, p.created_at,
         s.name AS host_name, r.name AS room_name, r.floor AS room_floor
  FROM pre_registrations p
  LEFT JOIN staff s ON s.id = p.host_staff_id
  LEFT JOIN rooms r ON r.id = p.room_id`;

/**
 * Turns the schema triggers' abort messages into Arabic messages the desk
 * understands. Any other error is rethrown untouched.
 */
function guard(fn) {
  try {
    return fn();
  } catch (err) {
    const msg = String(err && err.message ? err.message : err);
    if (msg.includes('ROOM_CONFLICT')) {
      const e = new Error('القاعة محجوزة في نفس الوقت — التعارض مرفوض من قاعدة البيانات');
      e.userMessage = e.message;
      e.conflict = 'room';
      throw e;
    }
    if (msg.includes('HOST_CONFLICT')) {
      const e = new Error('المضيف عنده ميعاد تاني في نفس الوقت — التعارض مرفوض من قاعدة البيانات');
      e.userMessage = e.message;
      e.conflict = 'host';
      throw e;
    }
    if (msg.includes('UNIQUE constraint failed: visitors.badge_no')) {
      const e = new Error('رقم الشارة مستخدم بالفعل لزائر لسه جوه المبنى');
      e.userMessage = e.message;
      throw e;
    }
    throw err;
  }
}

module.exports = {
  SHIFT_WINDOWS,
  SHIFT_KINDS,
  APPT_STATUSES,
  fail,
  str,
  int,
  id,
  maybeId,
  time,
  date,
  stamp,
  hhmm,
  minutesOfDay,
  minutesBetween,
  shiftKindAt,
  VISITOR_SELECT,
  APPT_SELECT,
  BOOKING_SELECT,
  PARCEL_SELECT,
  PREREG_SELECT,
  guard,
  localDateKey,
  localStamp,
  addDays,
  addMinutes,
  pad,
};
