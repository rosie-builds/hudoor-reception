'use strict';
/**
 * حضور — RPC surface.
 * The renderer talks to the main process through a single channel:
 *   window.hudoor.call(method, payload) -> { ok, data } | throws
 * Every method below is a plain function over the SQLite database.
 */
const path = require('node:path');
const dbModule = require('./db.cjs');

const { localDateKey, localStamp, addDays, pad } = dbModule;

const SHIFT_WINDOWS = {
  morning: ['08:00', '16:00'],
  evening: ['16:00', '24:00'],
  night: ['00:00', '08:00'],
};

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
  const n = int(value, label, { min: 1 });
  return n;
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

function minutesBetween(a, b) {
  return Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000);
}

function shiftKindAt(nowHM) {
  for (const [kind, [from, to]] of Object.entries(SHIFT_WINDOWS)) {
    if (nowHM >= from && nowHM < to) return kind;
  }
  return 'night';
}

function createRpc(db) {
  const q = (sql) => db.prepare(sql);

  const staffList = q(`SELECT id, name, role, department, phone, active FROM staff ORDER BY active DESC, name`);
  const roomList = q(`SELECT id, name, floor, capacity, status, note FROM rooms ORDER BY floor, name`);

  const VISITOR_SELECT = `
    SELECT v.id, v.name, v.phone, v.company, v.purpose, v.badge_no,
           v.check_in, v.check_out, v.note, v.appointment_id,
           v.host_staff_id, v.room_id,
           s.name AS host_name, r.name AS room_name
    FROM visitors v
    LEFT JOIN staff s ON s.id = v.host_staff_id
    LEFT JOIN rooms r ON r.id = v.room_id`;

  const APPT_SELECT = `
    SELECT a.id, a.title, a.visitor_name, a.phone, a.company, a.starts_at, a.ends_at,
           a.status, a.note, a.host_staff_id, a.room_id,
           s.name AS host_name, r.name AS room_name,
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

  const handlers = {
    /* ---------------------------------------------------------------- */
    'app.info'() {
      const settings = dbModule.getSettings(db);
      return {
        name: 'حضور',
        subtitle: 'إدارة الاستقبال',
        version: '1.0.0',
        settings,
        sqlite: db.prepare('SELECT sqlite_version() AS v').get().v,
        counts: {
          staff: q('SELECT count(*) AS c FROM staff').get().c,
          rooms: q('SELECT count(*) AS c FROM rooms').get().c,
          visitors: q('SELECT count(*) AS c FROM visitors').get().c,
          appointments: q('SELECT count(*) AS c FROM appointments').get().c,
          bookings: q('SELECT count(*) AS c FROM bookings').get().c,
        },
      };
    },

    'settings.update'(p) {
      const next = {
        orgName: str(p.orgName, 'اسم الجهة', { max: 120 }),
        deskLabel: str(p.deskLabel, 'اسم المكتب', { max: 120 }),
        workStart: time(p.workStart, 'بداية العمل'),
        workEnd: time(p.workEnd, 'نهاية العمل'),
        badgePrefix: str(p.badgePrefix, 'بادئة الشارة', { max: 4 }),
      };
      const up = q('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
      const tx = db.transaction(() => {
        for (const [k, v] of Object.entries(next)) up.run(k, v);
      });
      tx();
      return dbModule.getSettings(db);
    },

    /* ------------------------------ dashboard ----------------------- */
    'dashboard.summary'(p = {}) {
      const day = p.date ? date(p.date, 'التاريخ') : localDateKey();
      const now = localStamp();
      const nowHM = now.slice(11, 16);

      const visitorsToday = q('SELECT count(*) AS c FROM visitors WHERE substr(check_in,1,10) = ?').get(day).c;
      const insideNow = q('SELECT count(*) AS c FROM visitors WHERE check_out IS NULL').get().c;
      const appts = q(`SELECT
          count(*) AS total,
          sum(status = 'pending') AS pending,
          sum(status = 'arrived') AS arrived,
          sum(status = 'done') AS done,
          sum(status = 'canceled') AS canceled
        FROM appointments WHERE substr(starts_at,1,10) = ?`).get(day);

      const rooms = roomList.all();
      const currentBooking = q(`${BOOKING_SELECT}
        WHERE b.room_id = ? AND b.status = 'booked' AND b.starts_at <= ? AND b.ends_at > ?
        ORDER BY b.starts_at LIMIT 1`);
      const bookingCounts = new Map(
        q(`SELECT room_id, count(*) AS c FROM bookings WHERE status = 'booked' AND substr(starts_at,1,10) = ? GROUP BY room_id`)
          .all(day)
          .map((r) => [r.room_id, r.c])
      );
      const roomsWithState = rooms.map((r) => {
        const booking = currentBooking.get(r.id, now, now) || null;
        return { ...r, current_booking: booking, bookings_today: bookingCounts.get(r.id) || 0 };
      });
      const roomsBusy = roomsWithState.filter((r) => r.status === 'busy' || r.current_booking).length;

      const kindNow = shiftKindAt(nowHM);
      const staffOnShift = q(`SELECT s.id, s.name, s.role, sh.kind
        FROM shifts sh JOIN staff s ON s.id = sh.staff_id
        WHERE sh.day = ? AND sh.kind = ? ORDER BY s.name`).all(day, kindNow);

      const activeVisitors = q(`${VISITOR_SELECT}
        WHERE v.check_out IS NULL ORDER BY v.check_in DESC LIMIT 6`).all();

      const nextAppointments = q(`${APPT_SELECT}
        WHERE substr(a.starts_at,1,10) = ? AND a.status IN ('pending','arrived') AND a.starts_at >= ?
        ORDER BY a.starts_at LIMIT 6`).all(day, now);

      const hourlyRows = q(`SELECT CAST(substr(check_in,12,2) AS INTEGER) AS hour, count(*) AS c
        FROM visitors WHERE substr(check_in,1,10) = ? GROUP BY 1`).all(day);
      const hourlyMap = new Map(hourlyRows.map((r) => [r.hour, r.c]));
      const settings = dbModule.getSettings(db);
      const fromH = Number(settings.workStart.slice(0, 2));
      const toH = Number(settings.workEnd.slice(0, 2));
      const hourly = [];
      for (let h = fromH; h < toH; h++) hourly.push({ hour: h, count: hourlyMap.get(h) || 0 });

      const alerts = [];
      const overdue = q(`${VISITOR_SELECT} WHERE v.check_out IS NULL AND v.check_in < ?`).all(
        localStamp(new Date(Date.now() - 4 * 3600 * 1000))
      );
      if (overdue.length) alerts.push({ kind: 'overdue', text: `${overdue.length} زائر داخل المبنى أكتر من ٤ ساعات`, ids: overdue.map((v) => v.id) });
      const late = q(`${APPT_SELECT} WHERE substr(a.starts_at,1,10) = ? AND a.status = 'pending' AND a.starts_at < ? ORDER BY a.starts_at`).all(day, now);
      if (late.length) alerts.push({ kind: 'late', text: `${late.length} ميعاد فات وقته ومحدش سجّل حضور`, ids: late.map((a) => a.id) });
      const maint = roomsWithState.filter((r) => r.status === 'maintenance');
      if (maint.length) alerts.push({ kind: 'maintenance', text: `${maint.length} قاعة تحت الصيانة`, ids: maint.map((r) => r.id) });

      return {
        date: day,
        now,
        kpi: {
          visitorsToday,
          insideNow,
          apptsTotal: appts.total || 0,
          apptsPending: appts.pending || 0,
          apptsArrived: appts.arrived || 0,
          apptsDone: appts.done || 0,
          roomsTotal: rooms.length,
          roomsBusy,
          staffOnShift: staffOnShift.length,
          shiftKind: kindNow,
        },
        activeVisitors,
        nextAppointments,
        rooms: roomsWithState,
        hourly,
        alerts,
      };
    },

    /* ------------------------------ visitors ------------------------ */
    'visitors.list'(p = {}) {
      const scope = p.scope || 'inside';
      const params = [];
      let where = 'WHERE 1=1';
      if (scope === 'inside') where += ' AND v.check_out IS NULL';
      if (scope === 'day') {
        where += ' AND substr(v.check_in,1,10) = ?';
        params.push(p.date ? date(p.date, 'التاريخ') : localDateKey());
      }
      if (scope === 'all') {
        where += ' AND substr(v.check_in,1,10) >= ?';
        params.push(p.from ? date(p.from, 'من تاريخ') : addDays(localDateKey(), -30));
      }
      if (p.q) {
        where += ' AND (v.name LIKE ? OR v.company LIKE ? OR v.phone LIKE ? OR CAST(v.badge_no AS TEXT) LIKE ?)';
        const like = `%${String(p.q).trim()}%`;
        params.push(like, like, like, like);
      }
      const limit = p.limit ? int(p.limit, 'الحد', { min: 1, max: 500 }) : 200;
      return q(`${VISITOR_SELECT} ${where} ORDER BY v.check_in DESC LIMIT ${limit}`).all(...params);
    },

    'visitors.checkIn'(p) {
      const now = localStamp();
      const name = str(p.name, 'اسم الزائر', { max: 120 });
      const openBadges = new Set(q('SELECT badge_no FROM visitors WHERE check_out IS NULL').all().map((r) => r.badge_no));
      let badge = 1;
      while (openBadges.has(badge)) badge++;

      let appointmentId = null;
      if (p.appointmentId) {
        appointmentId = id(p.appointmentId, 'الميعاد');
        const appt = q('SELECT * FROM appointments WHERE id = ?').get(appointmentId);
        if (!appt) fail('الميعاد غير موجود');
      }

      const info = q(`INSERT INTO visitors
        (name, phone, company, purpose, host_staff_id, room_id, appointment_id, badge_no, check_in, check_out, note)
        VALUES (?,?,?,?,?,?,?,?,?,NULL,?)`).run(
        name,
        str(p.phone, 'الموبايل', { required: false, max: 30 }),
        str(p.company, 'الجهة', { required: false, max: 120 }),
        str(p.purpose, 'الغرض', { required: false, max: 60 }) || 'زيارة',
        p.hostStaffId ? id(p.hostStaffId, 'المضيف') : null,
        p.roomId ? id(p.roomId, 'القاعة') : null,
        appointmentId,
        badge,
        now,
        str(p.note, 'ملاحظات', { required: false, max: 400 })
      );
      if (appointmentId) {
        q(`UPDATE appointments SET status = 'arrived' WHERE id = ? AND status IN ('pending')`).run(appointmentId);
      }
      return { id: Number(info.lastInsertRowid), badge_no: badge, check_in: now };
    },

    'visitors.checkOut'(p) {
      const vid = id(p.id, 'الزائر');
      const row = q('SELECT * FROM visitors WHERE id = ?').get(vid);
      if (!row) fail('الزائر غير موجود');
      if (row.check_out) return { id: vid, check_out: row.check_out };
      const now = localStamp();
      q('UPDATE visitors SET check_out = ? WHERE id = ?').run(now, vid);
      if (row.appointment_id) q(`UPDATE appointments SET status = 'done' WHERE id = ?`).run(row.appointment_id);
      return { id: vid, check_out: now };
    },

    'visitors.update'(p) {
      const vid = id(p.id, 'الزائر');
      q(`UPDATE visitors SET name = ?, phone = ?, company = ?, purpose = ?, host_staff_id = ?, room_id = ?, note = ? WHERE id = ?`).run(
        str(p.name, 'اسم الزائر', { max: 120 }),
        str(p.phone, 'الموبايل', { required: false, max: 30 }),
        str(p.company, 'الجهة', { required: false, max: 120 }),
        str(p.purpose, 'الغرض', { required: false, max: 60 }) || 'زيارة',
        p.hostStaffId ? id(p.hostStaffId, 'المضيف') : null,
        p.roomId ? id(p.roomId, 'القاعة') : null,
        str(p.note, 'ملاحظات', { required: false, max: 400 }),
        vid
      );
      return { ok: true };
    },

    'visitors.remove'(p) {
      const vid = id(p.id, 'الزائر');
      q('DELETE FROM visitors WHERE id = ?').run(vid);
      return { ok: true };
    },

    /* ------------------------------ appointments -------------------- */
    'appointments.list'(p = {}) {
      const day = p.date ? date(p.date, 'التاريخ') : localDateKey();
      const params = [day];
      let where = 'WHERE substr(a.starts_at,1,10) = ?';
      if (p.status && p.status !== 'all') {
        where += ' AND a.status = ?';
        params.push(str(p.status, 'الحالة', { max: 20 }));
      }
      if (p.q) {
        where += ' AND (a.title LIKE ? OR a.visitor_name LIKE ? OR a.company LIKE ?)';
        const like = `%${String(p.q).trim()}%`;
        params.push(like, like, like);
      }
      return q(`${APPT_SELECT} ${where} ORDER BY a.starts_at`).all(...params);
    },

    'appointments.create'(p) {
      const day = date(p.date, 'التاريخ');
      const from = time(p.startTime, 'وقت البداية');
      const mins = int(p.duration, 'المدة', { min: 15, max: 480, fallback: 30 });
      const [h, m] = from.split(':').map(Number);
      const end = new Date(2000, 0, 1, h, m + mins);
      const to = `${pad(end.getHours())}:${pad(end.getMinutes())}`;

      if (p.roomId) {
        const clash = q(`${BOOKING_SELECT}
          WHERE b.room_id = ? AND b.status = 'booked' AND b.starts_at < ? AND b.ends_at > ?`).get(
          id(p.roomId, 'القاعة'), stamp(day, to), stamp(day, from)
        );
        if (clash) fail(`القاعة محجوزة في نفس الوقت: ${clash.title} (${clash.starts_at.slice(11, 16)}–${clash.ends_at.slice(11, 16)})`);
      }

      const info = q(`INSERT INTO appointments
        (title, visitor_name, phone, company, host_staff_id, room_id, starts_at, ends_at, status, note, created_at)
        VALUES (?,?,?,?,?,?,?,?, 'pending', ?, ?)`).run(
        str(p.title, 'عنوان الميعاد', { max: 160 }),
        str(p.visitorName, 'اسم الزائر', { max: 120 }),
        str(p.phone, 'الموبايل', { required: false, max: 30 }),
        str(p.company, 'الجهة', { required: false, max: 120 }),
        p.hostStaffId ? id(p.hostStaffId, 'المضيف') : null,
        p.roomId ? id(p.roomId, 'القاعة') : null,
        stamp(day, from),
        stamp(day, to),
        str(p.note, 'ملاحظات', { required: false, max: 400 }),
        localStamp()
      );
      const newId = Number(info.lastInsertRowid);

      // a booking keeps the room timeline honest
      if (p.roomId) {
        q(`INSERT INTO bookings (room_id, title, host_staff_id, starts_at, ends_at, status, note, created_at)
           VALUES (?,?,?,?,?, 'booked', '', ?)`).run(
          id(p.roomId, 'القاعة'), str(p.title, 'عنوان الميعاد', { max: 160 }),
          p.hostStaffId ? id(p.hostStaffId, 'المضيف') : null, stamp(day, from), stamp(day, to), localStamp()
        );
      }
      return { id: newId, starts_at: stamp(day, from), ends_at: stamp(day, to) };
    },

    'appointments.setStatus'(p) {
      const aid = id(p.id, 'الميعاد');
      const status = str(p.status, 'الحالة', { max: 20 });
      if (!['pending', 'arrived', 'done', 'canceled', 'no_show'].includes(status)) fail('حالة غير معروفة');
      q('UPDATE appointments SET status = ? WHERE id = ?').run(status, aid);
      return { ok: true };
    },

    'appointments.remove'(p) {
      const aid = id(p.id, 'الميعاد');
      const appt = q('SELECT * FROM appointments WHERE id = ?').get(aid);
      if (!appt) fail('الميعاد غير موجود');
      q('DELETE FROM appointments WHERE id = ?').run(aid);
      q(`DELETE FROM bookings WHERE room_id = ? AND starts_at = ? AND ends_at = ? AND status = 'booked'`).run(
        appt.room_id || -1, appt.starts_at, appt.ends_at
      );
      return { ok: true };
    },

    /* ------------------------------ rooms --------------------------- */
    'rooms.list'(p = {}) {
      const now = localStamp();
      const day = p.date ? date(p.date, 'التاريخ') : localDateKey();
      const from = stamp(day, '00:00');
      const to = stamp(day, '23:59');
      const bookings = q(`${BOOKING_SELECT}
        WHERE b.status = 'booked' AND b.starts_at <= ? AND b.ends_at >= ? ORDER BY b.starts_at`).all(to, from);
      const byRoom = new Map();
      for (const b of bookings) {
        if (!byRoom.has(b.room_id)) byRoom.set(b.room_id, []);
        byRoom.get(b.room_id).push(b);
      }
      return roomList.all().map((r) => {
        const list = byRoom.get(r.id) || [];
        return {
          ...r,
          bookings: list,
          current_booking: list.find((b) => b.starts_at <= now && b.ends_at > now) || null,
        };
      });
    },

    'rooms.create'(p) {
      const info = q('INSERT INTO rooms (name, floor, capacity, status, note, created_at) VALUES (?,?,?,?,?,?)').run(
        str(p.name, 'اسم القاعة', { max: 120 }),
        str(p.floor, 'الدور', { required: false, max: 40 }),
        int(p.capacity, 'السعة', { min: 1, max: 1000, fallback: 1 }),
        'available',
        str(p.note, 'ملاحظات', { required: false, max: 300 }),
        localStamp()
      );
      return { id: Number(info.lastInsertRowid) };
    },

    'rooms.setStatus'(p) {
      const rid = id(p.id, 'القاعة');
      const status = str(p.status, 'الحالة', { max: 20 });
      if (!['available', 'busy', 'maintenance'].includes(status)) fail('حالة غير معروفة');
      q('UPDATE rooms SET status = ? WHERE id = ?').run(status, rid);
      return { ok: true };
    },

    'rooms.remove'(p) {
      const rid = id(p.id, 'القاعة');
      q('DELETE FROM rooms WHERE id = ?').run(rid);
      return { ok: true };
    },

    'bookings.create'(p) {
      const rid = id(p.roomId, 'القاعة');
      const day = date(p.date, 'التاريخ');
      const from = time(p.startTime, 'من');
      const to = time(p.endTime, 'إلى');
      if (to <= from) fail('وقت النهاية لازم يكون بعد البداية');
      const room = q('SELECT * FROM rooms WHERE id = ?').get(rid);
      if (!room) fail('القاعة غير موجودة');
      if (room.status === 'maintenance') fail(`«${room.name}» تحت الصيانة ومش متاحة للحجز`);

      const clash = q(`${BOOKING_SELECT}
        WHERE b.room_id = ? AND b.status = 'booked' AND b.starts_at < ? AND b.ends_at > ?`).get(
        rid, stamp(day, to), stamp(day, from)
      );
      if (clash) fail(`في تعارض: «${clash.title}» محجوز من ${clash.starts_at.slice(11, 16)} لـ ${clash.ends_at.slice(11, 16)}`);

      const info = q(`INSERT INTO bookings (room_id, title, host_staff_id, starts_at, ends_at, status, note, created_at)
        VALUES (?,?,?,?,?, 'booked', ?, ?)`).run(
        rid,
        str(p.title, 'عنوان الحجز', { max: 160 }),
        p.hostStaffId ? id(p.hostStaffId, 'المسؤول') : null,
        stamp(day, from),
        stamp(day, to),
        str(p.note, 'ملاحظات', { required: false, max: 300 }),
        localStamp()
      );
      return { id: Number(info.lastInsertRowid) };
    },

    'bookings.cancel'(p) {
      const bid = id(p.id, 'الحجز');
      q(`UPDATE bookings SET status = 'canceled' WHERE id = ?`).run(bid);
      return { ok: true };
    },

    /* ------------------------------ staff & shifts ------------------ */
    'staff.list'() {
      const today = localDateKey();
      const shifts = q('SELECT staff_id, kind FROM shifts WHERE day = ?').all(today);
      const byStaff = new Map(shifts.map((s) => [s.staff_id, s.kind]));
      const nowHM = localStamp().slice(11, 16);
      const kindNow = shiftKindAt(nowHM);
      return staffList.all().map((s) => ({
        ...s,
        today_shift: byStaff.get(s.id) || null,
        on_shift_now: byStaff.get(s.id) === kindNow,
      }));
    },

    'staff.create'(p) {
      const info = q('INSERT INTO staff (name, role, department, phone, active, created_at) VALUES (?,?,?,?,1,?)').run(
        str(p.name, 'اسم الموظف', { max: 120 }),
        str(p.role, 'الوظيفة', { required: false, max: 80 }) || 'استقبال',
        str(p.department, 'الإدارة', { required: false, max: 80 }),
        str(p.phone, 'الموبايل', { required: false, max: 30 }),
        localStamp()
      );
      return { id: Number(info.lastInsertRowid) };
    },

    'staff.update'(p) {
      const sid = id(p.id, 'الموظف');
      q('UPDATE staff SET name = ?, role = ?, department = ?, phone = ?, active = ? WHERE id = ?').run(
        str(p.name, 'اسم الموظف', { max: 120 }),
        str(p.role, 'الوظيفة', { required: false, max: 80 }) || 'استقبال',
        str(p.department, 'الإدارة', { required: false, max: 80 }),
        str(p.phone, 'الموبايل', { required: false, max: 30 }),
        p.active ? 1 : 0,
        sid
      );
      return { ok: true };
    },

    'shifts.week'(p = {}) {
      const start = p.startDate ? date(p.startDate, 'بداية الأسبوع') : localDateKey();
      const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
      const rows = q('SELECT staff_id, day, kind FROM shifts WHERE day >= ? AND day <= ?').all(days[0], days[6]);
      return {
        startDate: days[0],
        days,
        staff: staffList.all().filter((s) => s.active),
        shifts: rows,
      };
    },

    'shifts.set'(p) {
      const sid = id(p.staffId, 'الموظف');
      const day = date(p.day, 'اليوم');
      const kind = str(p.kind, 'الشيفت', { max: 20 });
      if (!['morning', 'evening', 'night', 'off'].includes(kind)) fail('شيفت غير معروف');
      q(`INSERT INTO shifts (staff_id, day, kind) VALUES (?,?,?)
         ON CONFLICT(staff_id, day) DO UPDATE SET kind = excluded.kind`).run(sid, day, kind);
      return { ok: true };
    },

    /* ------------------------------ reports ------------------------- */
    'reports.daily'(p = {}) {
      const day = p.date ? date(p.date, 'التاريخ') : localDateKey();
      const visitors = q(`${VISITOR_SELECT} WHERE substr(v.check_in,1,10) = ? ORDER BY v.check_in`).all(day);
      const closed = visitors.filter((v) => v.check_out);
      const durations = closed.map((v) => minutesBetween(v.check_in, v.check_out));
      const avgMinutes = durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : 0;

      const appts = q(`SELECT status, count(*) AS c FROM appointments WHERE substr(starts_at,1,10) = ? GROUP BY status`).all(day);
      const apptByStatus = { pending: 0, arrived: 0, done: 0, canceled: 0, no_show: 0 };
      for (const r of appts) apptByStatus[r.status] = r.c;

      const settings = dbModule.getSettings(db);
      const fromH = Number(settings.workStart.slice(0, 2));
      const toH = Number(settings.workEnd.slice(0, 2));
      const windowStart = stamp(day, settings.workStart);
      const windowEnd = stamp(day, settings.workEnd);
      const windowMinutes = (toH - fromH) * 60;

      const rooms = roomList.all();
      const bookings = q(`${BOOKING_SELECT} WHERE b.status = 'booked' AND substr(b.starts_at,1,10) = ?`).all(day);
      const utilization = rooms.map((r) => {
        let used = 0;
        for (const b of bookings) {
          if (b.room_id !== r.id) continue;
          const s = b.starts_at < windowStart ? windowStart : b.starts_at;
          const e = b.ends_at > windowEnd ? windowEnd : b.ends_at;
          if (e > s) used += minutesBetween(s, e);
        }
        return { id: r.id, name: r.name, floor: r.floor, minutes: used, pct: windowMinutes ? Math.round((used / windowMinutes) * 100) : 0, status: r.status };
      });

      const hourlyRows = q(`SELECT CAST(substr(check_in,12,2) AS INTEGER) AS hour, count(*) AS c
        FROM visitors WHERE substr(check_in,1,10) = ? GROUP BY 1`).all(day);
      const hourlyMap = new Map(hourlyRows.map((r) => [r.hour, r.c]));
      const hourly = [];
      for (let h = fromH; h < toH; h++) hourly.push({ hour: h, count: hourlyMap.get(h) || 0 });

      const hosts = q(`SELECT COALESCE(s.name, 'بدون مضيف') AS name, count(*) AS c
        FROM visitors v LEFT JOIN staff s ON s.id = v.host_staff_id
        WHERE substr(v.check_in,1,10) = ? GROUP BY 1 ORDER BY c DESC LIMIT 6`).all(day);

      const shiftRows = q(`SELECT kind, count(*) AS c FROM shifts WHERE day = ? GROUP BY kind`).all(day);
      const shiftCounts = { morning: 0, evening: 0, night: 0, off: 0 };
      for (const r of shiftRows) shiftCounts[r.kind] = r.c;

      const purposes = q(`SELECT purpose AS name, count(*) AS c FROM visitors WHERE substr(check_in,1,10) = ? GROUP BY 1 ORDER BY c DESC`).all(day);

      return {
        date: day,
        visitorsTotal: visitors.length,
        insideNow: visitors.filter((v) => !v.check_out).length,
        closed: closed.length,
        avgMinutes,
        appointments: apptByStatus,
        utilization,
        hourly,
        hosts,
        purposes,
        shiftCounts,
        settings,
      };
    },

    /* ------------------------------ backup -------------------------- */
    'backup.export'() {
      const payload = {
        app: 'hudoor',
        format: 1,
        exported_at: localStamp(),
        settings: dbModule.getSettings(db),
        staff: q('SELECT * FROM staff').all(),
        rooms: q('SELECT * FROM rooms').all(),
        appointments: q('SELECT * FROM appointments').all(),
        visitors: q('SELECT * FROM visitors').all(),
        bookings: q('SELECT * FROM bookings').all(),
        shifts: q('SELECT * FROM shifts').all(),
      };
      return payload;
    },

    'backup.apply'(p) {
      const payload = p.payload;
      if (!payload || payload.app !== 'hudoor' || !payload.staff || !payload.rooms) {
        fail('الملف مش نسخة حضور صالحة');
      }
      const tables = ['visitors', 'appointments', 'bookings', 'shifts', 'staff', 'rooms'];
      for (const t of tables) if (!Array.isArray(payload[t])) fail(`الملف ناقص: ${t}`);

      const tx = db.transaction(() => {
        db.exec('DELETE FROM shifts; DELETE FROM bookings; DELETE FROM visitors; DELETE FROM appointments; DELETE FROM rooms; DELETE FROM staff;');
        const insStaff = q('INSERT INTO staff (id, name, role, department, phone, active, created_at) VALUES (?,?,?,?,?,?,?)');
        for (const s of payload.staff) insStaff.run(s.id, s.name, s.role, s.department, s.phone, s.active ?? 1, s.created_at || localStamp());
        const insRoom = q('INSERT INTO rooms (id, name, floor, capacity, status, note, created_at) VALUES (?,?,?,?,?,?,?)');
        for (const r of payload.rooms) insRoom.run(r.id, r.name, r.floor, r.capacity, r.status, r.note, r.created_at || localStamp());
        const insAppt = q(`INSERT INTO appointments (id, title, visitor_name, phone, company, host_staff_id, room_id, starts_at, ends_at, status, note, created_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
        for (const a of payload.appointments) insAppt.run(a.id, a.title, a.visitor_name, a.phone, a.company, a.host_staff_id, a.room_id, a.starts_at, a.ends_at, a.status, a.note, a.created_at);
        const insVisitor = q(`INSERT INTO visitors (id, name, phone, company, purpose, host_staff_id, room_id, appointment_id, badge_no, check_in, check_out, note)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
        for (const v of payload.visitors) insVisitor.run(v.id, v.name, v.phone, v.company, v.purpose, v.host_staff_id, v.room_id, v.appointment_id, v.badge_no, v.check_in, v.check_out, v.note);
        const insBooking = q(`INSERT INTO bookings (id, room_id, title, host_staff_id, starts_at, ends_at, status, note, created_at)
          VALUES (?,?,?,?,?,?,?,?,?)`);
        for (const b of payload.bookings) insBooking.run(b.id, b.room_id, b.title, b.host_staff_id, b.starts_at, b.ends_at, b.status, b.note, b.created_at);
        const insShift = q('INSERT INTO shifts (id, staff_id, day, kind) VALUES (?,?,?,?)');
        for (const s of payload.shifts) insShift.run(s.id, s.staff_id, s.day, s.kind);
        const up = q('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
        for (const [k, v] of Object.entries(payload.settings || {})) up.run(k, String(v));
      });
      tx();
      return { ok: true, counts: { staff: payload.staff.length, rooms: payload.rooms.length, visitors: payload.visitors.length } };
    },

    'demo.seed'() {
      return dbModule.seedDemo(db);
    },

    'demo.reset'() {
      return dbModule.resetDemo(db);
    },
  };

  return function call(method, payload) {
    const handler = handlers[method];
    if (!handler) throw new Error(`طريقة غير معروفة: ${method}`);
    return handler(payload || {});
  };
}

module.exports = { createRpc };
