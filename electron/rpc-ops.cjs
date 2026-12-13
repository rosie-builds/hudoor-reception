'use strict';
/**
 * حضور — parcels, shifts, handover notes, the shift log and reports.
 */
const U = require('./rpc-util.cjs');

module.exports = function opsHandlers(ctx) {
  const { db, q } = ctx;
  const { PARCEL_SELECT, VISITOR_SELECT, BOOKING_SELECT } = U;

  function notifyStaff(staffId, parcel) {
    if (!staffId) return null;
    const info = q(`INSERT INTO notifications (kind, staff_id, parcel_id, title, body, created_at)
      VALUES ('parcel_arrived', ?, ?, ?, ?, ?)`).run(
      staffId, parcel.id, 'طرد جديد باسمك',
      `${parcel.ref} · ${parcel.courier || 'شحن'} — ${parcel.description || 'طرد'}`, U.localStamp()
    );
    return Number(info.lastInsertRowid);
  }

  function rangeBounds(p) {
    const to = p.to ? U.date(p.to, 'إلى تاريخ') : U.localDateKey();
    const from = p.from ? U.date(p.from, 'من تاريخ') : U.addDays(to, -6);
    if (from > to) U.fail('بداية الفترة بعد نهايتها');
    return { from, to };
  }

  function buildRange(p) {
    const { from, to } = rangeBounds(p);
    const settings = ctx.settings();
    const fromH = Number(settings.workStart.slice(0, 2));
    const toH = Number(settings.workEnd.slice(0, 2));
    const hours = [];
    for (let h = fromH; h < toH; h++) hours.push(h);

    const dayKeys = [];
    for (let d = from; d <= to; d = U.addDays(d, 1)) dayKeys.push(d);

    const visitorRows = q(`SELECT check_in, check_out FROM visitors WHERE substr(check_in,1,10) BETWEEN ? AND ?`).all(from, to);
    const apptRows = q(`SELECT substr(starts_at,1,10) AS day, status FROM appointments WHERE substr(starts_at,1,10) BETWEEN ? AND ?`).all(from, to);
    const parcelIn = q(`SELECT substr(received_at,1,10) AS day, count(*) AS c FROM parcels WHERE substr(received_at,1,10) BETWEEN ? AND ? GROUP BY 1`).all(from, to);
    const parcelOut = q(`SELECT substr(collected_at,1,10) AS day, count(*) AS c FROM parcels WHERE collected_at IS NOT NULL AND substr(collected_at,1,10) BETWEEN ? AND ? GROUP BY 1`).all(from, to);
    const bookings = q(`${BOOKING_SELECT} WHERE b.status = 'booked' AND substr(b.starts_at,1,10) BETWEEN ? AND ?`).all(from, to);

    const inMap = new Map(parcelIn.map((r) => [r.day, r.c]));
    const outMap = new Map(parcelOut.map((r) => [r.day, r.c]));

    const days = dayKeys.map((day) => {
      const vs = visitorRows.filter((v) => v.check_in.slice(0, 10) === day);
      const closed = vs.filter((v) => v.check_out);
      const durations = closed.map((v) => U.minutesBetween(v.check_in, v.check_out));
      const appts = apptRows.filter((a) => a.day === day);
      const count = (st) => appts.filter((a) => a.status === st).length;
      const done = count('done');
      const arrived = count('arrived');
      const noShow = count('no_show');
      const finished = done + noShow + arrived;
      const hourCounts = hours.map((h) => vs.filter((v) => Number(v.check_in.slice(11, 13)) === h).length);
      return {
        day,
        visitors: vs.length,
        closed: closed.length,
        inside: vs.length - closed.length,
        avgMinutes: durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : 0,
        appts: appts.length,
        arrived,
        done,
        canceled: count('canceled'),
        noShow,
        noShowRate: finished ? Math.round((noShow / finished) * 100) : 0,
        parcelsIn: inMap.get(day) || 0,
        parcelsOut: outMap.get(day) || 0,
        hours: hours.map((h, i) => ({ hour: h, count: hourCounts[i] })),
      };
    });

    const sum = (k) => days.reduce((a, d) => a + d[k], 0);
    const closedAll = days.reduce((a, d) => a + d.closed, 0);
    const weighted = days.reduce((a, d) => a + d.avgMinutes * d.closed, 0);
    const finishedAll = sum('done') + sum('noShow') + sum('arrived');

    const windowMinutes = Math.max(1, (toH - fromH) * 60) * dayKeys.length;
    const rooms = q('SELECT id, name, floor, capacity FROM rooms ORDER BY floor, name').all();
    const utilization = rooms.map((r) => {
      let used = 0;
      for (const b of bookings) {
        if (b.room_id !== r.id) continue;
        const day = b.starts_at.slice(0, 10);
        const winStart = U.stamp(day, settings.workStart);
        const winEnd = U.stamp(day, settings.workEnd);
        const s = b.starts_at < winStart ? winStart : b.starts_at;
        const e = b.ends_at > winEnd ? winEnd : b.ends_at;
        if (e > s) used += U.minutesBetween(s, e);
      }
      return { id: r.id, name: r.name, floor: r.floor, capacity: r.capacity, minutes: used, pct: Math.round((used / windowMinutes) * 100) };
    });

    const hourly = hours.map((h) => ({ hour: h, count: days.reduce((a, d) => a + (d.hours.find((x) => x.hour === h) || { count: 0 }).count, 0) }));

    const hosts = q(`SELECT COALESCE(s.name, 'بدون مضيف') AS name, count(*) AS c
      FROM visitors v LEFT JOIN staff s ON s.id = v.host_staff_id
      WHERE substr(v.check_in,1,10) BETWEEN ? AND ? GROUP BY 1 ORDER BY c DESC LIMIT 6`).all(from, to);
    const purposes = q(`SELECT purpose AS name, count(*) AS c FROM visitors
      WHERE substr(check_in,1,10) BETWEEN ? AND ? GROUP BY 1 ORDER BY c DESC`).all(from, to);
    const shiftRows = q(`SELECT kind, count(*) AS c FROM shifts WHERE day BETWEEN ? AND ? GROUP BY kind`).all(from, to);
    const shiftCounts = { morning: 0, evening: 0, night: 0, off: 0 };
    for (const r of shiftRows) shiftCounts[r.kind] = r.c;

    return {
      from,
      to,
      days,
      hours,
      hourly,
      utilization,
      hosts,
      purposes,
      shiftCounts,
      settings,
      totals: {
        visitors: sum('visitors'),
        closed: closedAll,
        avgMinutes: closedAll ? Math.round(weighted / closedAll) : 0,
        appts: sum('appts'),
        arrived: sum('arrived'),
        done: sum('done'),
        canceled: sum('canceled'),
        noShow: sum('noShow'),
        noShowRate: finishedAll ? Math.round((sum('noShow') / finishedAll) * 100) : 0,
        parcelsIn: sum('parcelsIn'),
        parcelsOut: sum('parcelsOut'),
        inside: sum('inside'),
      },
    };
  }

  return {
    /* ------------------------------ parcels ------------------------- */
    'parcels.list'(p = {}) {
      const scope = p.scope || 'waiting';
      let where = '';
      const params = [];
      if (scope === 'waiting') where = 'WHERE p.collected_at IS NULL';
      if (scope === 'today') {
        where = `WHERE substr(p.received_at,1,10) = ? OR (p.collected_at IS NOT NULL AND substr(p.collected_at,1,10) = ?)`;
        const day = p.date ? U.date(p.date, 'التاريخ') : U.localDateKey();
        params.push(day, day);
      }
      return q(`${PARCEL_SELECT} ${where} ORDER BY p.collected_at IS NOT NULL, p.received_at DESC LIMIT 200`).all(...params);
    },

    'parcels.create'(p = {}) {
      const maxNo = q('SELECT ref FROM parcels').all().reduce((a, r) => Math.max(a, Number(String(r.ref).replace(/\D/g, '')) || 0), 0);
      const ref = `P-${Math.max(1041, maxNo + 1)}`;
      const info = q(`INSERT INTO parcels
        (ref, courier, company, recipient_name, recipient_staff_id, description, received_at, received_by_staff_id, note)
        VALUES (?,?,?,?,?,?,?,?,?)`).run(
        ref,
        U.str(p.courier, 'شركة الشحن', { required: false, max: 80 }),
        U.str(p.company, 'الجهة المرسلة', { required: false, max: 120 }),
        U.str(p.recipientName, 'اسم المستلم', { max: 120 }),
        U.maybeId(p.recipientStaffId, 'الموظف المستلم'),
        U.str(p.description, 'وصف الطرد', { required: false, max: 200 }),
        U.localStamp(),
        U.maybeId(p.receivedByStaffId, 'المستلم بالمكتب'),
        U.str(p.note, 'ملاحظات', { required: false, max: 300 })
      );
      const row = q(`${PARCEL_SELECT} WHERE p.id = ?`).get(Number(info.lastInsertRowid));
      notifyStaff(row.recipient_staff_id, row);
      return row;
    },

    'parcels.collect'(p = {}) {
      const pid = U.id(p.id, 'الطرد');
      const row = q('SELECT * FROM parcels WHERE id = ?').get(pid);
      if (!row) U.fail('الطرد غير موجود');
      if (row.collected_at) U.fail('الطرد ده اتسلم قبل كده');
      const now = U.localStamp();
      q('UPDATE parcels SET collected_at = ?, collected_by = ?, collected_phone = ?, note = ? WHERE id = ?').run(
        now,
        U.str(p.collectedBy, 'اسم المستلم', { max: 120 }),
        U.str(p.collectedPhone, 'موبايل المستلم', { required: false, max: 30 }),
        U.str(p.note, 'ملاحظات', { required: false, max: 300 }) || row.note,
        pid
      );
      return { ok: true, collected_at: now, ref: row.ref };
    },

    'parcels.remove'(p = {}) {
      q('DELETE FROM parcels WHERE id = ?').run(U.id(p.id, 'الطرد'));
      return { ok: true };
    },

    /* ------------------------------ shifts -------------------------- */
    'shifts.week'(p = {}) {
      const start = p.startDate ? U.date(p.startDate, 'بداية الأسبوع') : U.localDateKey();
      const days = Array.from({ length: 7 }, (_, i) => U.addDays(start, i));
      const rows = q('SELECT staff_id, day, kind FROM shifts WHERE day >= ? AND day <= ?').all(days[0], days[6]);
      return {
        startDate: days[0],
        days,
        staff: q('SELECT id, name, role, department, phone, active FROM staff ORDER BY active DESC, name').all().filter((s) => s.active),
        shifts: rows,
      };
    },

    'shifts.set'(p = {}) {
      const sid = U.id(p.staffId, 'الموظف');
      const day = U.date(p.day, 'اليوم');
      const kind = U.str(p.kind, 'الشيفت', { max: 20 });
      if (!['morning', 'evening', 'night', 'off'].includes(kind)) U.fail('شيفت غير معروف');
      q(`INSERT INTO shifts (staff_id, day, kind) VALUES (?,?,?)
         ON CONFLICT(staff_id, day) DO UPDATE SET kind = excluded.kind`).run(sid, day, kind);
      return { ok: true };
    },

    'shifts.now'() {
      const day = U.localDateKey();
      const nowHM = U.localStamp().slice(11, 16);
      const kind = U.shiftKindAt(nowHM);
      const onDuty = q(`SELECT s.id, s.name, s.role, s.department, s.phone, sh.kind
        FROM shifts sh JOIN staff s ON s.id = sh.staff_id
        WHERE sh.day = ? AND sh.kind = ? AND s.active = 1 ORDER BY s.name`).all(day, kind);
      const pending = q('SELECT id, body, created_at FROM handovers WHERE ack_at IS NULL ORDER BY created_at DESC LIMIT 5').all();
      return { day, kind, window: U.SHIFT_WINDOWS[kind], onDuty, pendingHandovers: pending };
    },

    /* ---------------------------- handovers ------------------------- */
    'handovers.list'(p = {}) {
      const day = p.day ? U.date(p.day, 'اليوم') : U.localDateKey();
      const limit = p.limit ? U.int(p.limit, 'الحد', { min: 1, max: 60 }) : 12;
      return q(`SELECT h.id, h.day, h.shift_kind, h.from_staff_id, h.to_staff_id, h.body, h.created_at, h.ack_at, h.ack_staff_id,
                       f.name AS from_name, t.name AS to_name, a.name AS ack_name
                FROM handovers h
                LEFT JOIN staff f ON f.id = h.from_staff_id
                LEFT JOIN staff t ON t.id = h.to_staff_id
                LEFT JOIN staff a ON a.id = h.ack_staff_id
                WHERE h.day <= ? ORDER BY h.created_at DESC LIMIT ${limit}`).all(day);
    },

    'handovers.create'(p = {}) {
      const day = U.localDateKey();
      const kind = U.shiftKindAt(U.localStamp().slice(11, 16));
      const info = q(`INSERT INTO handovers (day, shift_kind, from_staff_id, to_staff_id, body, created_at)
        VALUES (?,?,?,?,?,?)`).run(
        day, kind,
        U.maybeId(p.fromStaffId, 'الموظف المسلّم'),
        U.maybeId(p.toStaffId, 'الموظف المستلم'),
        U.str(p.body, 'نص التسليم', { max: 1200 }),
        U.localStamp()
      );
      return { id: Number(info.lastInsertRowid) };
    },

    'handovers.ack'(p = {}) {
      const hid = U.id(p.id, 'التسليم');
      q('UPDATE handovers SET ack_at = ?, ack_staff_id = ? WHERE id = ? AND ack_at IS NULL').run(
        U.localStamp(), U.maybeId(p.staffId, 'الموظف'), hid
      );
      return { ok: true };
    },

    'shiftnotes.create'(p = {}) {
      const kind = U.str(p.kind, 'النوع', { required: false, max: 20 }) || 'note';
      if (!['note', 'incident', 'maintenance', 'other'].includes(kind)) U.fail('نوع غير معروف');
      const info = q('INSERT INTO shift_notes (day, at, staff_id, kind, body) VALUES (?,?,?,?,?)').run(
        U.localDateKey(), U.localStamp(), U.maybeId(p.staffId, 'الموظف'), kind,
        U.str(p.body, 'نص الملاحظة', { max: 600 })
      );
      return { id: Number(info.lastInsertRowid) };
    },

    /** Everything that happened on the desk today, newest first. */
    'shiftlog'(p = {}) {
      const day = p.day ? U.date(p.day, 'اليوم') : U.localDateKey();
      const entries = [];
      for (const h of q(`SELECT h.*, f.name AS from_name, t.name AS to_name FROM handovers h
                         LEFT JOIN staff f ON f.id = h.from_staff_id LEFT JOIN staff t ON t.id = h.to_staff_id
                         WHERE h.day = ?`).all(day)) {
        entries.push({
          at: h.created_at, kind: 'handover', icon: 'handover',
          text: `تسليم شيفت من ${h.from_name || '—'} إلى ${h.to_name || '—'}: ${h.body}`,
          acked: !!h.ack_at,
        });
      }
      for (const n of q(`SELECT n.*, s.name AS who FROM shift_notes n LEFT JOIN staff s ON s.id = n.staff_id WHERE n.day = ?`).all(day)) {
        entries.push({ at: n.at, kind: n.kind, icon: 'note', text: n.body, who: n.who });
      }
      for (const v of q(`${VISITOR_SELECT} WHERE substr(v.check_in,1,10) = ?`).all(day)) {
        entries.push({ at: v.check_in, kind: 'visitor_in', icon: 'visitors', text: `دخول ${v.name} — شارة ${v.badge_no}${v.host_name ? ` · ${v.host_name}` : ''}` });
        if (v.check_out) entries.push({ at: v.check_out, kind: 'visitor_out', icon: 'door', text: `خروج ${v.name} — شارة ${v.badge_no}` });
      }
      for (const p2 of q('SELECT * FROM parcels WHERE substr(received_at,1,10) = ?').all(day)) {
        entries.push({ at: p2.received_at, kind: 'parcel_in', icon: 'parcel', text: `طرد ${p2.ref} وصل — ${p2.recipient_name}` });
        if (p2.collected_at) entries.push({ at: p2.collected_at, kind: 'parcel_out', icon: 'parcel', text: `طرد ${p2.ref} اتسلّم لـ ${p2.collected_by}` });
      }
      entries.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
      return { day, entries: entries.slice(0, 80) };
    },

    /* ------------------------------ reports ------------------------- */
    'reports.range'(p = {}) {
      return buildRange(p);
    },

    'reports.csv'(p = {}) {
      const r = buildRange(p);
      const head = ['اليوم', 'الزوار', 'خلصوا الزيارة', 'متوسط المدة (دقيقة)', 'المواعيد', 'حضر', 'تم', 'لم يحضر', 'ملغي', 'نسبة عدم الحضور %', 'طرود واردة', 'طرود مستلمة', ...r.hours.map((h) => String(h).padStart(2, '0'))];
      const rows = r.days.map((d) => [
        d.day, d.visitors, d.closed, d.avgMinutes, d.appts, d.arrived, d.done, d.noShow, d.canceled, d.noShowRate, d.parcelsIn, d.parcelsOut,
        ...d.hours.map((h) => h.count),
      ]);
      const totalRow = ['الإجمالي', r.totals.visitors, r.totals.closed, r.totals.avgMinutes, r.totals.appts, r.totals.arrived, r.totals.done, r.totals.noShow, r.totals.canceled, r.totals.noShowRate, r.totals.parcelsIn, r.totals.parcelsOut, ...r.hourly.map((h) => h.count)];
      const esc = (v) => {
        const s = String(v ?? '');
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const lines = [head, ...rows, totalRow].map((row) => row.map(esc).join(','));
      const content = `\ufeff${lines.join('\r\n')}\r\n`;
      return { filename: `hudoor-report-${r.from}_${r.to}.csv`, content, from: r.from, to: r.to, rows: rows.length };
    },
  };
};
