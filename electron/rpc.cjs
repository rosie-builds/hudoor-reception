'use strict';
/**
 * حضور — RPC surface.
 * The renderer talks to the main process through a single channel:
 *   window.hudoor.call(method, payload) -> { ok, data } | throws
 * Every method below is a plain function over the SQLite database.
 */
const dbModule = require('./db.cjs');
const U = require('./rpc-util.cjs');
const visitorHandlers = require('./rpc-visitors.cjs');
const scheduleHandlers = require('./rpc-schedule.cjs');
const opsHandlers = require('./rpc-ops.cjs');

const { VISITOR_SELECT, APPT_SELECT } = U;

function createRpc(db) {
  const q = (sql) => db.prepare(sql);
  const settings = () => dbModule.getSettings(db);
  const ctx = { db, q, settings };

  const roomList = q('SELECT id, name, floor, capacity, status, note FROM rooms ORDER BY floor, name');

  const core = {
    'app.info'() {
      const s = settings();
      const count = (table, where = '') => q(`SELECT count(*) AS c FROM ${table} ${where}`).get().c;
      return {
        name: 'حضور',
        subtitle: 'إدارة الاستقبال',
        version: '2.0.0',
        settings: s,
        sqlite: q('SELECT sqlite_version() AS v').get().v,
        now: U.localStamp(),
        counts: {
          staff: count('staff'),
          rooms: count('rooms'),
          visitors: count('visitors'),
          appointments: count('appointments'),
          bookings: count('bookings'),
          parcels: count('parcels', 'WHERE collected_at IS NULL'),
          prereg: count('pre_registrations', `WHERE status = 'pending'`),
          notifications: count('notifications', 'WHERE read_at IS NULL'),
        },
      };
    },

    'settings.update'(p) {
      const next = {
        orgName: U.str(p.orgName, 'اسم الجهة', { max: 120 }),
        deskLabel: U.str(p.deskLabel, 'اسم المكتب', { max: 120 }),
        workStart: U.time(p.workStart, 'بداية العمل'),
        workEnd: U.time(p.workEnd, 'نهاية العمل'),
        badgePrefix: U.str(p.badgePrefix, 'بادئة الشارة', { max: 4 }),
        badgeNote: U.str(p.badgeNote, 'ملاحظة الشارة', { required: false, max: 200 }),
      };
      const up = q('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
      db.transaction(() => {
        for (const [k, v] of Object.entries(next)) up.run(k, v);
      })();
      return settings();
    },

    /* ------------------------------ dashboard ----------------------- */
    'dashboard.summary'(p = {}) {
      const day = p.date ? U.date(p.date, 'التاريخ') : U.localDateKey();
      const now = U.localStamp();
      const nowHM = now.slice(11, 16);
      const s = settings();

      const visitorsToday = q('SELECT count(*) AS c FROM visitors WHERE substr(check_in,1,10) = ?').get(day).c;
      const insideNow = q('SELECT count(*) AS c FROM visitors WHERE check_out IS NULL').get().c;
      const appts = q(`SELECT count(*) AS total,
          sum(status = 'pending') AS pending, sum(status = 'arrived') AS arrived,
          sum(status = 'done') AS done, sum(status = 'canceled') AS canceled, sum(status = 'no_show') AS no_show
        FROM appointments WHERE substr(starts_at,1,10) = ?`).get(day);

      const rooms = roomList.all();
      const currentBooking = q(`${U.BOOKING_SELECT}
        WHERE b.room_id = ? AND b.status = 'booked' AND b.starts_at <= ? AND b.ends_at > ?
        ORDER BY b.starts_at LIMIT 1`);
      const occupancy = new Map(q(`SELECT room_id, count(*) AS c FROM visitors WHERE check_out IS NULL AND room_id IS NOT NULL GROUP BY room_id`).all().map((r) => [r.room_id, r.c]));
      const bookingCounts = new Map(
        q(`SELECT room_id, count(*) AS c FROM bookings WHERE status = 'booked' AND substr(starts_at,1,10) = ? GROUP BY room_id`)
          .all(day).map((r) => [r.room_id, r.c])
      );
      const roomsWithState = rooms.map((r) => {
        const booking = currentBooking.get(r.id, now, now) || null;
        const occ = occupancy.get(r.id) || 0;
        return {
          ...r,
          current_booking: booking,
          bookings_today: bookingCounts.get(r.id) || 0,
          occupancy: occ,
          free_seats: Math.max(0, r.capacity - occ),
        };
      });
      const roomsBusy = roomsWithState.filter((r) => r.current_booking || r.occupancy > 0).length;

      const kindNow = U.shiftKindAt(nowHM);
      const onDuty = q(`SELECT s.id, s.name, s.role, s.department, s.phone, sh.kind
        FROM shifts sh JOIN staff s ON s.id = sh.staff_id
        WHERE sh.day = ? AND sh.kind = ? AND s.active = 1 ORDER BY s.name`).all(day, kindNow);

      const activeVisitors = q(`${VISITOR_SELECT} WHERE v.check_out IS NULL ORDER BY v.check_in DESC LIMIT 8`).all();
      const nextAppointments = q(`${APPT_SELECT}
        WHERE substr(a.starts_at,1,10) = ? AND a.status IN ('pending','arrived') AND a.starts_at >= ?
        ORDER BY a.starts_at LIMIT 6`).all(day, now);

      const lateCut = U.localStamp(new Date(Date.now() - 10 * 60000));
      const lateAppointments = q(`${APPT_SELECT}
        WHERE substr(a.starts_at,1,10) = ? AND a.status = 'pending' AND a.starts_at < ?
        ORDER BY a.starts_at`).all(day, lateCut);

      const parcelsWaiting = q(`${U.PARCEL_SELECT} WHERE p.collected_at IS NULL ORDER BY p.received_at DESC LIMIT 5`).all();
      const parcelsWaitingCount = q('SELECT count(*) AS c FROM parcels WHERE collected_at IS NULL').get().c;

      const preRegs = q(`${U.PREREG_SELECT}
        WHERE p.status = 'pending' AND substr(p.expected_at,1,10) = ? ORDER BY p.expected_at LIMIT 6`).all(day);
      const preRegCount = q(`SELECT count(*) AS c FROM pre_registrations WHERE status = 'pending' AND substr(expected_at,1,10) = ?`).get(day).c;

      const hourlyRows = q(`SELECT CAST(substr(check_in,12,2) AS INTEGER) AS hour, count(*) AS c
        FROM visitors WHERE substr(check_in,1,10) = ? GROUP BY 1`).all(day);
      const hourlyMap = new Map(hourlyRows.map((r) => [r.hour, r.c]));
      const fromH = Number(s.workStart.slice(0, 2));
      const toH = Number(s.workEnd.slice(0, 2));
      const hourly = [];
      for (let h = fromH; h < toH; h++) hourly.push({ hour: h, count: hourlyMap.get(h) || 0 });

      const alerts = [];
      const overdue = q(`${VISITOR_SELECT} WHERE v.check_out IS NULL AND v.check_in < ?`).all(
        U.localStamp(new Date(Date.now() - 4 * 3600 * 1000))
      );
      if (overdue.length) alerts.push({ kind: 'overdue', text: `${overdue.length} زائر داخل المبنى أكتر من ٤ ساعات`, ids: overdue.map((v) => v.id) });
      if (lateAppointments.length) alerts.push({ kind: 'late', text: `${lateAppointments.length} ميعاد فات وقته ومحدش سجّل حضور`, ids: lateAppointments.map((a) => a.id) });
      if (parcelsWaitingCount) alerts.push({ kind: 'parcels', text: `${parcelsWaitingCount} طرد مستني في الأمانة`, ids: parcelsWaiting.map((x) => x.id) });
      const maint = roomsWithState.filter((r) => r.status === 'maintenance');
      if (maint.length) alerts.push({ kind: 'maintenance', text: `${maint.length} قاعة تحت الصيانة`, ids: maint.map((r) => r.id) });

      const unreadNotifications = q('SELECT count(*) AS c FROM notifications WHERE read_at IS NULL').get().c;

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
          apptsNoShow: appts.no_show || 0,
          roomsTotal: rooms.length,
          roomsBusy,
          staffOnShift: onDuty.length,
          shiftKind: kindNow,
          parcelsWaiting: parcelsWaitingCount,
          expectedToday: preRegCount,
          lateArrivals: lateAppointments.length,
          unreadNotifications,
          capacity: rooms.reduce((a, r) => a + r.capacity, 0),
        },
        activeVisitors,
        nextAppointments,
        lateAppointments,
        rooms: roomsWithState,
        hourly,
        alerts,
        parcels: parcelsWaiting,
        preRegs,
        onDuty,
        settings: s,
      };
    },

    /* ------------------------------- board -------------------------- */
    'board.live'() {
      const now = U.localStamp();
      const inside = q(`${VISITOR_SELECT} WHERE v.check_out IS NULL ORDER BY v.check_in`).all();
      const rooms = roomList.all().map((r) => {
        const current = q(`${U.BOOKING_SELECT}
          WHERE b.room_id = ? AND b.status = 'booked' AND b.starts_at <= ? AND b.ends_at > ?
          ORDER BY b.starts_at LIMIT 1`).get(r.id, now, now) || null;
        const guests = inside.filter((v) => v.room_id === r.id);
        return { ...r, current_booking: current, occupancy: guests.length, guests: guests.map((g) => g.name) };
      });
      const s = settings();
      const today = U.localDateKey();
      return {
        now,
        inside,
        rooms,
        settings: s,
        totals: {
          inside: inside.length,
          capacity: rooms.reduce((a, r) => a + r.capacity, 0),
          roomsBusy: rooms.filter((r) => r.current_booking || r.occupancy > 0).length,
          visitorsToday: q('SELECT count(*) AS c FROM visitors WHERE substr(check_in,1,10) = ?').get(today).c,
          expectedToday: q(`SELECT count(*) AS c FROM pre_registrations WHERE status = 'pending' AND substr(expected_at,1,10) = ?`).get(today).c,
        },
      };
    },

    /* ------------------------------ backup -------------------------- */
    'backup.export'() {
      const tables = ['staff', 'rooms', 'bookings', 'appointments', 'pre_registrations', 'visitors', 'parcels', 'handovers', 'shift_notes', 'notifications', 'shifts'];
      const payload = { app: 'hudoor', format: 2, exported_at: U.localStamp(), settings: settings() };
      for (const t of tables) payload[t] = q(`SELECT * FROM ${t}`).all();
      return payload;
    },

    'backup.apply'(p) {
      const payload = p.payload;
      if (!payload || payload.app !== 'hudoor' || !payload.staff || !payload.rooms) {
        U.fail('الملف مش نسخة حضور صالحة');
      }
      const required = ['visitors', 'appointments', 'bookings', 'shifts', 'staff', 'rooms'];
      for (const t of required) if (!Array.isArray(payload[t])) U.fail(`الملف ناقص: ${t}`);
      const list = (k) => (Array.isArray(payload[k]) ? payload[k] : []);

      db.transaction(() => {
        db.exec(`DELETE FROM notifications; DELETE FROM shift_notes; DELETE FROM handovers;
                 DELETE FROM parcels; DELETE FROM pre_registrations; DELETE FROM shifts;
                 DELETE FROM bookings; DELETE FROM visitors; DELETE FROM appointments;
                 DELETE FROM rooms; DELETE FROM staff;`);

        const insStaff = q('INSERT INTO staff (id, name, role, department, phone, active, created_at) VALUES (?,?,?,?,?,?,?)');
        for (const s of list('staff')) insStaff.run(s.id, s.name, s.role, s.department, s.phone, s.active ?? 1, s.created_at || U.localStamp());
        const insRoom = q('INSERT INTO rooms (id, name, floor, capacity, status, note, created_at) VALUES (?,?,?,?,?,?,?)');
        for (const r of list('rooms')) insRoom.run(r.id, r.name, r.floor, r.capacity, r.status, r.note, r.created_at || U.localStamp());
        const insBooking = q(`INSERT INTO bookings (id, room_id, title, host_staff_id, starts_at, ends_at, status, note, created_at)
          VALUES (?,?,?,?,?,?,?,?,?)`);
        for (const b of list('bookings')) insBooking.run(b.id, b.room_id, b.title, b.host_staff_id, b.starts_at, b.ends_at, b.status, b.note, b.created_at);
        const insAppt = q(`INSERT INTO appointments (id, title, visitor_name, phone, company, host_staff_id, room_id, booking_id, starts_at, ends_at, status, note, created_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
        for (const a of list('appointments')) insAppt.run(a.id, a.title, a.visitor_name, a.phone, a.company, a.host_staff_id, a.room_id, a.booking_id ?? null, a.starts_at, a.ends_at, a.status, a.note, a.created_at);
        const insPre = q(`INSERT INTO pre_registrations (id, code, visitor_name, phone, company, purpose, host_staff_id, room_id, expected_at, status, note, visitor_id, created_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
        for (const r of list('pre_registrations')) insPre.run(r.id, r.code, r.visitor_name, r.phone, r.company, r.purpose, r.host_staff_id, r.room_id, r.expected_at, r.status, r.note, r.visitor_id ?? null, r.created_at);
        const insVisitor = q(`INSERT INTO visitors (id, name, phone, company, purpose, host_staff_id, room_id, appointment_id, pre_reg_id, badge_no, check_in, check_out, badge_printed_at, notified_at, note)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
        for (const v of list('visitors')) insVisitor.run(v.id, v.name, v.phone, v.company, v.purpose, v.host_staff_id, v.room_id, v.appointment_id, v.pre_reg_id ?? null, v.badge_no, v.check_in, v.check_out, v.badge_printed_at ?? null, v.notified_at ?? null, v.note);
        const insParcel = q(`INSERT INTO parcels (id, ref, courier, company, recipient_name, recipient_staff_id, description, received_at, received_by_staff_id, collected_at, collected_by, collected_phone, note)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
        for (const r of list('parcels')) insParcel.run(r.id, r.ref, r.courier, r.company, r.recipient_name, r.recipient_staff_id, r.description, r.received_at, r.received_by_staff_id, r.collected_at, r.collected_by, r.collected_phone, r.note);
        const insHandover = q(`INSERT INTO handovers (id, day, shift_kind, from_staff_id, to_staff_id, body, created_at, ack_at, ack_staff_id)
          VALUES (?,?,?,?,?,?,?,?,?)`);
        for (const h of list('handovers')) insHandover.run(h.id, h.day, h.shift_kind, h.from_staff_id, h.to_staff_id, h.body, h.created_at, h.ack_at, h.ack_staff_id);
        const insNote = q('INSERT INTO shift_notes (id, day, at, staff_id, kind, body) VALUES (?,?,?,?,?,?)');
        for (const n of list('shift_notes')) insNote.run(n.id, n.day, n.at, n.staff_id, n.kind, n.body);
        const insNotif = q(`INSERT INTO notifications (id, kind, staff_id, visitor_id, parcel_id, title, body, created_at, read_at)
          VALUES (?,?,?,?,?,?,?,?,?)`);
        for (const n of list('notifications')) insNotif.run(n.id, n.kind, n.staff_id, n.visitor_id, n.parcel_id, n.title, n.body, n.created_at, n.read_at);
        const insShift = q('INSERT INTO shifts (id, staff_id, day, kind) VALUES (?,?,?,?)');
        for (const s of list('shifts')) insShift.run(s.id, s.staff_id, s.day, s.kind);

        const up = q('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
        for (const [k, v] of Object.entries(payload.settings || {})) up.run(k, String(v));
      })();
      return { ok: true, counts: { staff: list('staff').length, rooms: list('rooms').length, visitors: list('visitors').length, parcels: list('parcels').length } };
    },

    'demo.seed'() {
      return dbModule.seedDemo(db);
    },

    'demo.reset'() {
      return dbModule.resetDemo(db);
    },
  };

  const handlers = {
    ...core,
    ...visitorHandlers(ctx),
    ...scheduleHandlers(ctx),
    ...opsHandlers(ctx),
  };

  return function call(method, payload) {
    const handler = handlers[method];
    if (!handler) throw new Error(`طريقة غير معروفة: ${method}`);
    return handler(payload || {});
  };
}

module.exports = { createRpc };
