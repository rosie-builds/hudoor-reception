'use strict';
/**
 * حضور — appointments, the day/week calendar, rooms and bookings.
 */
const U = require('./rpc-util.cjs');

module.exports = function scheduleHandlers(ctx) {
  const { db, q } = ctx;
  const { APPT_SELECT, BOOKING_SELECT, VISITOR_SELECT } = U;

  const roomList = q('SELECT id, name, floor, capacity, status, note FROM rooms ORDER BY floor, name');
  const staffList = q('SELECT id, name, role, department, phone, active FROM staff ORDER BY active DESC, name');

  function endOf(day, from, mins) {
    const [h, m] = from.split(':').map(Number);
    const total = h * 60 + m + mins;
    if (total > 24 * 60) U.fail('الميعاد بيخلص بعد نص الليل');
    return U.hhmm(total);
  }

  function roomOrFail(roomId) {
    const room = q('SELECT * FROM rooms WHERE id = ?').get(roomId);
    if (!room) U.fail('القاعة غير موجودة');
    if (room.status === 'maintenance') U.fail(`«${room.name}» تحت الصيانة ومش متاحة للحجز`);
    return room;
  }

  function createAppointment(p) {
    const day = U.date(p.date, 'التاريخ');
    const from = U.time(p.startTime, 'وقت البداية');
    const mins = U.int(p.duration, 'المدة', { min: 15, max: 480, fallback: 30 });
    const to = endOf(day, from, mins);
    const roomId = U.maybeId(p.roomId, 'القاعة');
    if (roomId) roomOrFail(roomId);
    const hostId = U.maybeId(p.hostStaffId, 'المضيف');
    const title = U.str(p.title, 'عنوان الميعاد', { max: 160 });

    return U.guard(() => {
      const tx = db.transaction(() => {
        let bookingId = null;
        if (roomId) {
          const info = q(`INSERT INTO bookings (room_id, title, host_staff_id, starts_at, ends_at, status, note, created_at)
            VALUES (?,?,?,?,?, 'booked', '', ?)`).run(roomId, title, hostId, U.stamp(day, from), U.stamp(day, to), U.localStamp());
          bookingId = Number(info.lastInsertRowid);
        }
        const info = q(`INSERT INTO appointments
          (title, visitor_name, phone, company, host_staff_id, room_id, booking_id, starts_at, ends_at, status, note, created_at)
          VALUES (?,?,?,?,?,?,?,?,?, 'pending', ?, ?)`).run(
          title,
          U.str(p.visitorName, 'اسم الزائر', { max: 120 }),
          U.str(p.phone, 'الموبايل', { required: false, max: 30 }),
          U.str(p.company, 'الجهة', { required: false, max: 120 }),
          hostId,
          roomId,
          bookingId,
          U.stamp(day, from),
          U.stamp(day, to),
          U.str(p.note, 'ملاحظات', { required: false, max: 400 }),
          U.localStamp()
        );
        return { id: Number(info.lastInsertRowid), starts_at: U.stamp(day, from), ends_at: U.stamp(day, to), booking_id: bookingId };
      });
      return tx();
    });
  }

  function reschedule(p) {
    const aid = U.id(p.id, 'الميعاد');
    const appt = q('SELECT * FROM appointments WHERE id = ?').get(aid);
    if (!appt) U.fail('الميعاد غير موجود');
    const day = U.date(p.date || appt.starts_at.slice(0, 10), 'التاريخ');
    const from = U.time(p.startTime, 'وقت البداية');
    const mins = U.minutesBetween(appt.starts_at, appt.ends_at);
    const to = endOf(day, from, mins);

    return U.guard(() => {
      const tx = db.transaction(() => {
        if (appt.booking_id) {
          q('UPDATE bookings SET starts_at = ?, ends_at = ? WHERE id = ?').run(U.stamp(day, from), U.stamp(day, to), appt.booking_id);
        }
        q('UPDATE appointments SET starts_at = ?, ends_at = ? WHERE id = ?').run(U.stamp(day, from), U.stamp(day, to), aid);
        return { id: aid, starts_at: U.stamp(day, from), ends_at: U.stamp(day, to), moved_minutes: mins };
      });
      return tx();
    });
  }

  return {
    /* ---------------------------- appointments --------------------- */
    'appointments.list'(p = {}) {
      const day = p.date ? U.date(p.date, 'التاريخ') : U.localDateKey();
      const params = [day];
      let where = 'WHERE substr(a.starts_at,1,10) = ?';
      if (p.status && p.status !== 'all') {
        where += ' AND a.status = ?';
        params.push(U.str(p.status, 'الحالة', { max: 20 }));
      }
      if (p.q) {
        where += ' AND (a.title LIKE ? OR a.visitor_name LIKE ? OR a.company LIKE ?)';
        const like = `%${String(p.q).trim()}%`;
        params.push(like, like, like);
      }
      return q(`${APPT_SELECT} ${where} ORDER BY a.starts_at`).all(...params);
    },

    'appointments.create'(p = {}) {
      return createAppointment(p);
    },

    'appointments.reschedule'(p = {}) {
      return reschedule(p);
    },

    'appointments.setStatus'(p = {}) {
      const aid = U.id(p.id, 'الميعاد');
      const status = U.str(p.status, 'الحالة', { max: 20 });
      if (!U.APPT_STATUSES.includes(status)) U.fail('حالة غير معروفة');
      const appt = q('SELECT * FROM appointments WHERE id = ?').get(aid);
      if (!appt) U.fail('الميعاد غير موجود');
      return U.guard(() => {
        const tx = db.transaction(() => {
          q('UPDATE appointments SET status = ? WHERE id = ?').run(status, aid);
          // a canceled or missed appointment gives the room back
          if (appt.booking_id && (status === 'canceled' || status === 'no_show')) {
            q(`UPDATE bookings SET status = 'canceled' WHERE id = ?`).run(appt.booking_id);
          }
          if (appt.booking_id && (status === 'pending' || status === 'arrived') && appt.status !== status) {
            q(`UPDATE bookings SET status = 'booked' WHERE id = ? AND status = 'canceled'`).run(appt.booking_id);
          }
          return { ok: true, status };
        });
        return tx();
      });
    },

    'appointments.remove'(p = {}) {
      const aid = U.id(p.id, 'الميعاد');
      const appt = q('SELECT * FROM appointments WHERE id = ?').get(aid);
      if (!appt) U.fail('الميعاد غير موجود');
      const tx = db.transaction(() => {
        q('UPDATE visitors SET appointment_id = NULL WHERE appointment_id = ?').run(aid);
        q('DELETE FROM appointments WHERE id = ?').run(aid);
        if (appt.booking_id) q('DELETE FROM bookings WHERE id = ?').run(appt.booking_id);
        return { ok: true };
      });
      return tx();
    },

    /**
     * The grid behind the day and week views: one row per host or per room,
     * every appointment (plus room-only bookings) that falls inside the window.
     */
    'appointments.calendar'(p = {}) {
      const start = p.startDate ? U.date(p.startDate, 'بداية العرض') : U.localDateKey();
      const days = U.int(p.days, 'عدد الأيام', { min: 1, max: 14, fallback: 1 });
      const by = p.by === 'room' ? 'room' : 'host';
      const dayKeys = Array.from({ length: days }, (_, i) => U.addDays(start, i));
      const from = U.stamp(dayKeys[0], '00:00');
      const to = U.stamp(dayKeys[dayKeys.length - 1], '23:59');
      const settings = ctx.settings();

      const appts = q(`${APPT_SELECT} WHERE a.starts_at <= ? AND a.ends_at >= ? AND a.status <> 'canceled' ORDER BY a.starts_at`)
        .all(to, from)
        .map((a) => ({ ...a, source: 'appointment', resource_id: by === 'room' ? a.room_id : a.host_staff_id }));

      const bookings = q(`${BOOKING_SELECT} WHERE b.status = 'booked' AND b.starts_at <= ? AND b.ends_at >= ?
                          AND b.id NOT IN (SELECT booking_id FROM appointments WHERE booking_id IS NOT NULL)
                          ORDER BY b.starts_at`).all(to, from)
        .map((b) => ({ ...b, visitor_name: b.title, source: 'booking', resource_id: by === 'room' ? b.room_id : b.host_staff_id, id: -b.id, booking_id: b.id }));

      const resources = by === 'room'
        ? roomList.all().map((r) => ({ id: r.id, name: r.name, sub: `${r.floor || '—'} · ${r.capacity} فرد`, capacity: r.capacity, status: r.status }))
        : staffList.all().filter((s) => s.active).map((s) => ({ id: s.id, name: s.name, sub: s.role }));

      return {
        startDate: dayKeys[0],
        days: dayKeys,
        by,
        resources,
        items: [...appts, ...bookings].filter((i) => i.resource_id),
        workStart: settings.workStart,
        workEnd: settings.workEnd,
      };
    },

    /* ------------------------------- rooms -------------------------- */
    'rooms.list'(p = {}) {
      const now = U.localStamp();
      const day = p.date ? U.date(p.date, 'التاريخ') : U.localDateKey();
      const from = U.stamp(day, '00:00');
      const to = U.stamp(day, '23:59');
      const bookings = q(`${BOOKING_SELECT}
        WHERE b.status = 'booked' AND b.starts_at <= ? AND b.ends_at >= ? ORDER BY b.starts_at`).all(to, from);
      const occupancy = q(`SELECT room_id, count(*) AS c FROM visitors WHERE check_out IS NULL AND room_id IS NOT NULL GROUP BY room_id`).all();
      const occMap = new Map(occupancy.map((r) => [r.room_id, r.c]));
      const byRoom = new Map();
      for (const b of bookings) {
        if (!byRoom.has(b.room_id)) byRoom.set(b.room_id, []);
        byRoom.get(b.room_id).push(b);
      }
      return roomList.all().map((r) => {
        const list = byRoom.get(r.id) || [];
        const current = list.find((b) => b.starts_at <= now && b.ends_at > now) || null;
        return {
          ...r,
          bookings: list,
          current_booking: current,
          bookings_today: list.length,
          occupancy: occMap.get(r.id) || 0,
          free_seats: Math.max(0, r.capacity - (occMap.get(r.id) || 0)),
        };
      });
    },

    'rooms.create'(p = {}) {
      const info = q('INSERT INTO rooms (name, floor, capacity, status, note, created_at) VALUES (?,?,?,?,?,?)').run(
        U.str(p.name, 'اسم القاعة', { max: 120 }),
        U.str(p.floor, 'الدور', { required: false, max: 40 }),
        U.int(p.capacity, 'السعة', { min: 1, max: 1000, fallback: 1 }),
        'available',
        U.str(p.note, 'ملاحظات', { required: false, max: 300 }),
        U.localStamp()
      );
      return { id: Number(info.lastInsertRowid) };
    },

    'rooms.setStatus'(p = {}) {
      const status = U.str(p.status, 'الحالة', { max: 20 });
      if (!['available', 'busy', 'maintenance'].includes(status)) U.fail('حالة غير معروفة');
      q('UPDATE rooms SET status = ? WHERE id = ?').run(status, U.id(p.id, 'القاعة'));
      return { ok: true };
    },

    'rooms.remove'(p = {}) {
      q('DELETE FROM rooms WHERE id = ?').run(U.id(p.id, 'القاعة'));
      return { ok: true };
    },

    /* ------------------------------ bookings ------------------------ */
    'bookings.create'(p = {}) {
      const rid = U.id(p.roomId, 'القاعة');
      const day = U.date(p.date, 'التاريخ');
      const from = U.time(p.startTime, 'من');
      const to = U.time(p.endTime, 'إلى');
      if (to <= from) U.fail('وقت النهاية لازم يكون بعد البداية');
      const room = roomOrFail(rid);
      return U.guard(() => {
        const info = q(`INSERT INTO bookings (room_id, title, host_staff_id, starts_at, ends_at, status, note, created_at)
          VALUES (?,?,?,?,?, 'booked', ?, ?)`).run(
          rid,
          U.str(p.title, 'عنوان الحجز', { max: 160 }),
          U.maybeId(p.hostStaffId, 'المسؤول'),
          U.stamp(day, from),
          U.stamp(day, to),
          U.str(p.note, 'ملاحظات', { required: false, max: 300 }),
          U.localStamp()
        );
        return { id: Number(info.lastInsertRowid), room_name: room.name };
      });
    },

    'bookings.cancel'(p = {}) {
      q(`UPDATE bookings SET status = 'canceled' WHERE id = ?`).run(U.id(p.id, 'الحجز'));
      return { ok: true };
    },

    /* ------------------------------ staff --------------------------- */
    'staff.list'() {
      const today = U.localDateKey();
      const shifts = q('SELECT staff_id, kind FROM shifts WHERE day = ?').all(today);
      const byStaff = new Map(shifts.map((s) => [s.staff_id, s.kind]));
      const kindNow = U.shiftKindAt(U.localStamp().slice(11, 16));
      return staffList.all().map((s) => ({
        ...s,
        today_shift: byStaff.get(s.id) || null,
        on_shift_now: byStaff.get(s.id) === kindNow,
      }));
    },

    'staff.create'(p = {}) {
      const info = q('INSERT INTO staff (name, role, department, phone, active, created_at) VALUES (?,?,?,?,1,?)').run(
        U.str(p.name, 'اسم الموظف', { max: 120 }),
        U.str(p.role, 'الوظيفة', { required: false, max: 80 }) || 'استقبال',
        U.str(p.department, 'الإدارة', { required: false, max: 80 }),
        U.str(p.phone, 'الموبايل', { required: false, max: 30 }),
        U.localStamp()
      );
      return { id: Number(info.lastInsertRowid) };
    },

    'staff.update'(p = {}) {
      q('UPDATE staff SET name = ?, role = ?, department = ?, phone = ?, active = ? WHERE id = ?').run(
        U.str(p.name, 'اسم الموظف', { max: 120 }),
        U.str(p.role, 'الوظيفة', { required: false, max: 80 }) || 'استقبال',
        U.str(p.department, 'الإدارة', { required: false, max: 80 }),
        U.str(p.phone, 'الموبايل', { required: false, max: 30 }),
        p.active ? 1 : 0,
        U.id(p.id, 'الموظف')
      );
      return { ok: true };
    },
  };
};
