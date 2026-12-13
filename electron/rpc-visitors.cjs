'use strict';
/**
 * حضور — visitors, pre-registration, host notifications.
 */
const U = require('./rpc-util.cjs');

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomCode() {
  let out = '';
  for (let i = 0; i < 4; i++) out += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  return `HR-${out}`;
}

module.exports = function visitorHandlers(ctx) {
  const { db, q } = ctx;
  const { VISITOR_SELECT, PREREG_SELECT } = U;

  const settings = () => ctx.settings();

  /* Badges run in one sequence like a badge book: the next number after the
     last one issued. Open-badge uniqueness is enforced by the schema. */
  function nextBadge() {
    const row = q('SELECT max(badge_no) AS m FROM visitors').get();
    return Math.max(1000, row && row.m ? row.m : 1000) + 1;
  }

  function notifyHost(visitor, hostId) {
    if (!hostId) return null;
    const host = q('SELECT name FROM staff WHERE id = ?').get(hostId);
    if (!host) return null;
    const title = `وصل ${visitor.name}`;
    const body = [visitor.company || 'زائر', visitor.purpose, visitor.room_name].filter(Boolean).join(' · ');
    const info = q(`INSERT INTO notifications (kind, staff_id, visitor_id, title, body, created_at)
      VALUES ('visitor_arrived', ?, ?, ?, ?, ?)`).run(hostId, visitor.id, title, body, U.localStamp());
    return { id: Number(info.lastInsertRowid), host_name: host.name, title, body };
  }

  function doCheckIn(p) {
    const now = U.localStamp();
    let preReg = null;
    if (p.preRegId) {
      preReg = q('SELECT * FROM pre_registrations WHERE id = ?').get(U.id(p.preRegId, 'التسجيل المسبق'));
      if (!preReg) U.fail('التسجيل المسبق غير موجود');
      if (preReg.status !== 'pending') U.fail('الكود ده مستخدم قبل كده أو ملغي');
    }

    const name = U.str(p.name || (preReg && preReg.visitor_name), 'اسم الزائر', { max: 120 });
    const hostStaffId = p.hostStaffId ? U.maybeId(p.hostStaffId, 'المضيف') : (preReg ? preReg.host_staff_id : null);
    const roomId = p.roomId ? U.maybeId(p.roomId, 'القاعة') : (preReg ? preReg.room_id : null);

    let appointmentId = null;
    if (p.appointmentId) {
      appointmentId = U.id(p.appointmentId, 'الميعاد');
      const appt = q('SELECT * FROM appointments WHERE id = ?').get(appointmentId);
      if (!appt) U.fail('الميعاد غير موجود');
      if (appt.status === 'canceled') U.fail('الميعاد ده ملغي');
    }

    const badge = nextBadge();
    const info = U.guard(() => q(`INSERT INTO visitors
      (name, phone, company, purpose, host_staff_id, room_id, appointment_id, pre_reg_id, badge_no, check_in, check_out, note)
      VALUES (?,?,?,?,?,?,?,?,?,?,NULL,?)`).run(
      name,
      U.str(p.phone || (preReg && preReg.phone), 'الموبايل', { required: false, max: 30 }),
      U.str(p.company || (preReg && preReg.company), 'الجهة', { required: false, max: 120 }),
      U.str(p.purpose || (preReg && preReg.purpose), 'الغرض', { required: false, max: 60 }) || 'زيارة',
      hostStaffId,
      roomId,
      appointmentId,
      preReg ? preReg.id : null,
      badge,
      now,
      U.str(p.note || (preReg && preReg.note), 'ملاحظات', { required: false, max: 400 })
    ));

    const visitorId = Number(info.lastInsertRowid);
    if (appointmentId) {
      q(`UPDATE appointments SET status = 'arrived' WHERE id = ? AND status = 'pending'`).run(appointmentId);
    }
    if (preReg) {
      q(`UPDATE pre_registrations SET status = 'used', visitor_id = ? WHERE id = ?`).run(visitorId, preReg.id);
    }
    const visitor = q(`${VISITOR_SELECT} WHERE v.id = ?`).get(visitorId);
    const notification = notifyHost(visitor, hostStaffId);
    if (notification) {
      q('UPDATE visitors SET notified_at = ? WHERE id = ?').run(now, visitorId);
      visitor.notified_at = now;
    }
    return { ...visitor, badge_no: badge, check_in: now, notification, pre_reg_code: preReg ? preReg.code : null };
  }

  return {
    'visitors.list'(p = {}) {
      const scope = p.scope || 'inside';
      const params = [];
      let where = 'WHERE 1=1';
      if (scope === 'inside') where += ' AND v.check_out IS NULL';
      if (scope === 'day') {
        where += ' AND substr(v.check_in,1,10) = ?';
        params.push(p.date ? U.date(p.date, 'التاريخ') : U.localDateKey());
      }
      if (scope === 'all') {
        where += ' AND substr(v.check_in,1,10) >= ?';
        params.push(p.from ? U.date(p.from, 'من تاريخ') : U.addDays(U.localDateKey(), -30));
      }
      if (p.q) {
        where += ' AND (v.name LIKE ? OR v.company LIKE ? OR v.phone LIKE ? OR CAST(v.badge_no AS TEXT) LIKE ?)';
        const like = `%${String(p.q).trim()}%`;
        params.push(like, like, like, like);
      }
      const limit = p.limit ? U.int(p.limit, 'الحد', { min: 1, max: 500 }) : 300;
      return q(`${VISITOR_SELECT} ${where} ORDER BY v.check_in DESC LIMIT ${limit}`).all(...params);
    },

    'visitors.checkIn'(p = {}) {
      return doCheckIn(p);
    },

    'visitors.checkInByCode'(p = {}) {
      const code = U.str(p.code, 'كود التسجيل المسبق', { max: 24 }).toUpperCase().replace(/\s+/g, '');
      const pre = q('SELECT * FROM pre_registrations WHERE upper(code) = ?').get(code);
      if (!pre) U.fail(`مفيش تسجيل مسبق بالكود ${code}`);
      if (pre.status === 'used') U.fail('الكود ده اتستخدم قبل كده');
      if (pre.status === 'canceled') U.fail('التسجيل المسبق ده ملغي');
      return doCheckIn({ preRegId: pre.id });
    },

    'visitors.checkOut'(p = {}) {
      const vid = U.id(p.id, 'الزائر');
      const row = q('SELECT * FROM visitors WHERE id = ?').get(vid);
      if (!row) U.fail('الزائر غير موجود');
      if (row.check_out) return { id: vid, check_out: row.check_out, already: true };
      const now = U.localStamp();
      q('UPDATE visitors SET check_out = ? WHERE id = ?').run(now, vid);
      if (row.appointment_id) q(`UPDATE appointments SET status = 'done' WHERE id = ? AND status IN ('arrived','pending')`).run(row.appointment_id);
      return { id: vid, check_out: now, already: false };
    },

    'visitors.update'(p = {}) {
      const vid = U.id(p.id, 'الزائر');
      q(`UPDATE visitors SET name = ?, phone = ?, company = ?, purpose = ?, host_staff_id = ?, room_id = ?, note = ? WHERE id = ?`).run(
        U.str(p.name, 'اسم الزائر', { max: 120 }),
        U.str(p.phone, 'الموبايل', { required: false, max: 30 }),
        U.str(p.company, 'الجهة', { required: false, max: 120 }),
        U.str(p.purpose, 'الغرض', { required: false, max: 60 }) || 'زيارة',
        U.maybeId(p.hostStaffId, 'المضيف'),
        U.maybeId(p.roomId, 'القاعة'),
        U.str(p.note, 'ملاحظات', { required: false, max: 400 }),
        vid
      );
      return { ok: true };
    },

    'visitors.remove'(p = {}) {
      q('DELETE FROM visitors WHERE id = ?').run(U.id(p.id, 'الزائر'));
      return { ok: true };
    },

    'visitors.markBadge'(p = {}) {
      const vid = U.id(p.id, 'الزائر');
      const now = U.localStamp();
      q('UPDATE visitors SET badge_printed_at = ? WHERE id = ?').run(now, vid);
      return { ok: true, badge_printed_at: now };
    },

    'visitors.notifyHost'(p = {}) {
      const vid = U.id(p.id, 'الزائر');
      const visitor = q(`${VISITOR_SELECT} WHERE v.id = ?`).get(vid);
      if (!visitor) U.fail('الزائر غير موجود');
      if (!visitor.host_staff_id) U.fail('الزائر مالوش مضيف مسجل');
      const notification = notifyHost(visitor, visitor.host_staff_id);
      const now = U.localStamp();
      q('UPDATE visitors SET notified_at = ? WHERE id = ?').run(now, vid);
      const s = settings();
      const message = [
        `أهلاً ${visitor.host_name}،`,
        `الزائر ${visitor.name}${visitor.company ? ` من ${visitor.company}` : ''} وصل ${s.deskLabel} الساعة ${visitor.check_in.slice(11, 16)}.`,
        visitor.room_name ? `الميعاد في ${visitor.room_name}.` : '',
        `شارة رقم ${visitor.badge_no}.`,
      ].filter(Boolean).join(' ');
      return { ...notification, message };
    },

    /* ------------------------- pre-registration ---------------------- */
    'prereg.list'(p = {}) {
      const scope = p.scope || 'pending';
      const params = [];
      let where = 'WHERE 1=1';
      if (scope === 'pending') {
        where += ` AND p.status = 'pending' AND substr(p.expected_at,1,10) >= ?`;
        params.push(p.from ? U.date(p.from, 'من تاريخ') : U.localDateKey());
      } else if (scope === 'day') {
        where += ' AND substr(p.expected_at,1,10) = ?';
        params.push(p.date ? U.date(p.date, 'التاريخ') : U.localDateKey());
      } else {
        where += ' AND substr(p.expected_at,1,10) >= ?';
        params.push(p.from ? U.date(p.from, 'من تاريخ') : U.addDays(U.localDateKey(), -7));
      }
      return q(`${PREREG_SELECT} ${where} ORDER BY p.expected_at LIMIT 200`).all(...params);
    },

    'prereg.create'(p = {}) {
      const day = U.date(p.date, 'تاريخ الزيارة');
      const at = U.time(p.time, 'وقت الزيارة');
      let code = randomCode();
      for (let i = 0; i < 40 && q('SELECT 1 FROM pre_registrations WHERE code = ?').get(code); i++) code = randomCode();
      const info = q(`INSERT INTO pre_registrations
        (code, visitor_name, phone, company, purpose, host_staff_id, room_id, expected_at, status, note, created_at)
        VALUES (?,?,?,?,?,?,?,?, 'pending', ?, ?)`).run(
        code,
        U.str(p.visitorName, 'اسم الزائر', { max: 120 }),
        U.str(p.phone, 'الموبايل', { required: false, max: 30 }),
        U.str(p.company, 'الجهة', { required: false, max: 120 }),
        U.str(p.purpose, 'الغرض', { required: false, max: 60 }) || 'زيارة',
        U.maybeId(p.hostStaffId, 'المضيف'),
        U.maybeId(p.roomId, 'القاعة'),
        U.stamp(day, at),
        U.str(p.note, 'ملاحظات', { required: false, max: 300 }),
        U.localStamp()
      );
      const row = q(`${PREREG_SELECT} WHERE p.id = ?`).get(Number(info.lastInsertRowid));
      return row;
    },

    'prereg.cancel'(p = {}) {
      const pid = U.id(p.id, 'التسجيل المسبق');
      q(`UPDATE pre_registrations SET status = 'canceled' WHERE id = ? AND status = 'pending'`).run(pid);
      return { ok: true };
    },

    'prereg.remove'(p = {}) {
      q('DELETE FROM pre_registrations WHERE id = ?').run(U.id(p.id, 'التسجيل المسبق'));
      return { ok: true };
    },

    'prereg.checkIn'(p = {}) {
      return doCheckIn({ preRegId: p.id });
    },

    /* -------------------------- notifications ------------------------ */
    'notifications.list'(p = {}) {
      const limit = p.limit ? U.int(p.limit, 'الحد', { min: 1, max: 100 }) : 30;
      const where = p.unreadOnly ? 'WHERE n.read_at IS NULL' : '';
      return q(`SELECT n.id, n.kind, n.staff_id, n.visitor_id, n.parcel_id, n.title, n.body, n.created_at, n.read_at,
                       s.name AS staff_name
                FROM notifications n LEFT JOIN staff s ON s.id = n.staff_id
                ${where} ORDER BY n.created_at DESC LIMIT ${limit}`).all();
    },

    'notifications.read'(p = {}) {
      q('UPDATE notifications SET read_at = ? WHERE id = ? AND read_at IS NULL').run(U.localStamp(), U.id(p.id, 'الإشعار'));
      return { ok: true };
    },

    'notifications.readAll'() {
      const info = q('UPDATE notifications SET read_at = ? WHERE read_at IS NULL').run(U.localStamp());
      return { ok: true, count: info.changes };
    },
  };
};
