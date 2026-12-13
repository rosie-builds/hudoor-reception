'use strict';
/**
 * The click-through verification: real clicks on the running window, then a
 * check that both the screen and the database moved the way the desk expects.
 */

function hhmmAdd(stamp, minutes) {
  const [datePart, timePart] = stamp.split('T');
  const [y, m, d] = datePart.split('-').map(Number);
  const [hh, mm] = timePart.split(':').map(Number);
  const dt = new Date(y, m - 1, d, hh, mm + minutes);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(dt.getHours())}:${p(dt.getMinutes())}`;
}

async function closeDialog(h) {
  await h.js(`(() => {
    const btn = document.querySelector('.modal-foot button:last-child');
    if (btn) btn.click();
  })()`);
  await h.wait(420);
}

exports.runFlow = async function runFlow(h) {
  const info = await h.call('app.info');
  const today = info.now.slice(0, 10);
  const staff = await h.call('staff.list');
  const hostId = staff[0].id;

  /* 1 — a walk-in visitor is checked in, gets a badge, and shows on the board */
  await h.step('تسجيل زائر جديد', async () => {
    await h.go('#/visitors');
    await h.click('[data-testid="visitors-new"]');
    await h.waitFor('[data-testid="visitor-name"]');
    await h.type('[data-testid="visitor-name"]', 'أحمد فتحي');
    await h.type('[data-testid="visitor-company"]', 'شركة الأمل للاستيراد');
    await h.select('[data-testid="visitor-host"]', hostId);
    await h.click('[data-testid="visitor-submit"]');

    const shown = await h.waitFor('[data-testid="visitor-badge"]');
    const badgeText = shown ? await h.text('[data-testid="visitor-badge"]') : '';
    h.check('تسجيل زائر جديد بيفتح شارة مطبوعة باسمه', shown && badgeText.includes('أحمد فتحي'), badgeText.replace(/\n/g, ' ').slice(0, 70));
    await h.shoot('13-checkin-badge');
    await closeDialog(h);

    const rowVisible = await h.waitForText('table.data', 'أحمد فتحي');
    h.check('الزائر ظهر في قايمة «داخل المبنى»', rowVisible);
    const inside = await h.call('visitors.list', { scope: 'inside' });
    const me = inside.find((v) => v.name === 'أحمد فتحي');
    h.check('سجل الزيارة اتكتب في قاعدة البيانات (لسه من غير خروج)', !!me && !me.check_out, me ? `#${me.id} · شارة ${me.badge_no}` : 'مش موجود');
    h.check('إشعار المضيف اتسجل وقت الدخول', !!me && !!me.notified_at, me && me.notified_at);
    const notifs = await h.call('notifications.list', { limit: 5 });
    h.check('الإشعار ظهر في جرس الإشعارات', notifs.some((n) => n.title.includes('أحمد فتحي')), notifs[0] && notifs[0].title);
    await h.shoot('14-visitors-inside');
  });

  /* 2 — and checked out again */
  await h.step('تسجيل خروج الزائر', async () => {
    const clicked = await h.js(`(() => {
      const rows = [...document.querySelectorAll('table.data tbody tr')];
      const row = rows.find((r) => r.innerText.includes('أحمد فتحي'));
      if (!row) return 'norow';
      const btn = [...row.querySelectorAll('button')].find((b) => b.innerText.includes('تسجيل خروج'));
      if (!btn) return 'nobtn';
      btn.click();
      return 'ok';
    })()`);
    await h.wait(1100);
    h.check('زر تسجيل الخروج موجود في صف الزائر', clicked === 'ok', clicked);
    const stillInside = await h.js(`[...document.querySelectorAll('table.data tbody tr')].some((r) => r.innerText.includes('أحمد فتحي'))`);
    h.check('الزائر خرج من قايمة الداخلين بعد تسجيل الخروج', !stillInside);
    const all = await h.call('visitors.list', { scope: 'all' });
    const me = all.find((v) => v.name === 'أحمد فتحي');
    h.check('وقت الخروج اتسجل في قاعدة البيانات', !!me && !!me.check_out, me && me.check_out);
    await h.shoot('15-visitors-checked-out');
  });

  /* 3 — a pre-registered visitor arrives with a code */
  await h.step('تسجيل وصول بكود التسجيل المسبق', async () => {
    await h.type('[data-testid="code-input"]', 'hr-7k2m');
    await h.click('[data-testid="code-submit"]');
    const shown = await h.waitFor('[data-testid="visitor-badge"]');
    const badgeText = shown ? await h.text('[data-testid="visitor-badge"]') : '';
    h.check('الكود سجّل وصول الزائر المسبق', shown && badgeText.includes('خالد مصطفى'), badgeText.replace(/\n/g, ' ').slice(0, 70));
    await h.shoot('16-code-checkin');
    await closeDialog(h);
    const pre = (await h.call('prereg.list', { scope: 'all' })).find((p) => p.code === 'HR-7K2M');
    h.check('التسجيل المسبق بقى «مستخدم» ومربوط بالزيارة', pre && pre.status === 'used' && !!pre.visitor_id, pre && pre.status);
  });

  /* 4 — the room refuses a double booking */
  await h.step('محاولة حجز قاعة متعارض', async () => {
    await h.go('#/rooms');
    const rooms = await h.call('rooms.list', { date: today });
    const room = rooms.find((r) => (r.bookings || []).some((b) => b.status === 'booked'));
    const booking = room.bookings.find((b) => b.status === 'booked');

    await h.click('[data-testid="room-book"]');
    await h.select('[data-testid="booking-room"]', room.id);
    await h.type('[data-testid="booking-title"]', 'محاولة حجز متعارض');
    await h.type('[data-testid="booking-from"]', hhmmAdd(booking.starts_at, 5));
    await h.type('[data-testid="booking-to"]', hhmmAdd(booking.starts_at, 25));
    await h.click('[data-testid="booking-submit"]');

    const shown = await h.waitFor('[data-testid="booking-error"]');
    const text = shown ? await h.text('[data-testid="booking-error"]') : '';
    h.check('حجز متعارض في نفس القاعة مرفوض', shown && /تعارض|محجوز/.test(text), text);
    await h.shoot('17-double-book-refused');
    await closeDialog(h);

    const after = await h.call('rooms.list', { date: today });
    const clash = after.flatMap((r) => r.bookings).filter((b) => b.title === 'محاولة حجز متعارض');
    h.check('مفيش حجز متعارض اتسجل في قاعدة البيانات', clash.length === 0, `${clash.length} حجز`);
  });

  /* 5 — a free slot still books fine */
  await h.step('حجز قاعة في وقت فاضي', async () => {
    const rooms = await h.call('rooms.list', { date: today });
    const free = rooms.find((r) => !(r.bookings || []).some((b) => b.status === 'booked' && b.starts_at < `${today}T19:30:00` && b.ends_at > `${today}T19:00:00`));
    await h.click('[data-testid="room-book"]');
    await h.select('[data-testid="booking-room"]', free.id);
    await h.type('[data-testid="booking-title"]', 'اجتماع فريق المبيعات');
    await h.type('[data-testid="booking-from"]', '19:00');
    await h.type('[data-testid="booking-to"]', '19:30');
    await h.click('[data-testid="booking-submit"]');
    await h.wait(900);
    const after = await h.call('rooms.list', { date: today });
    const made = after.flatMap((r) => r.bookings).find((b) => b.title === 'اجتماع فريق المبيعات');
    h.check('الحجز في وقت فاضي بينجح', !!made, made ? `${made.room_name} ${made.starts_at.slice(11, 16)}` : 'مفيش حجز');
    await h.shoot('18-booking-added');
  });

  /* 6 — drag an appointment to another time */
  await h.step('نقل ميعاد بالسحب', async () => {
    await h.go('#/appointments');
    await h.waitFor('[data-testid="cal-day"]');
    const picked = await h.js(`(() => {
      const row = document.querySelector('.cal-row');
      if (!row) return null;
      const blocks = [...row.querySelectorAll('.cal-block:not(.is-booking)')];
      const block = blocks[blocks.length - 1];
      if (!block) return null;
      const track = block.closest('.cal-track');
      const slot = [...track.querySelectorAll('.cal-slot')].find((s) => s.dataset.time === '19:30');
      if (!slot) return null;
      const dt = new DataTransfer();
      block.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
      window.__drag = { slot, block };
      return block.dataset.testid;
    })()`);
    h.check('في ميعاد على الشاشة يقدر يتسحب', !!picked, picked || '');
    await h.wait(300);
    await h.js(`(() => {
      const { slot, block } = window.__drag || {};
      if (!slot || !block) return false;
      const dt = new DataTransfer();
      slot.dispatchEvent(new DragEvent('dragover', { bubbles: true, dataTransfer: dt }));
      slot.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: dt }));
      block.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
      return true;
    })()`);
    await h.wait(1400);

    const id = Number(String(picked).replace('appt-block-', ''));
    const appts = await h.call('appointments.list', { date: today });
    const moved = appts.find((a) => a.id === id);
    h.check('الميعاد اتنقل بالسحب لـ 7:30م', !!moved && moved.starts_at.slice(11, 16) === '19:30', moved ? `${moved.starts_at.slice(11, 16)} — ${moved.ends_at.slice(11, 16)}` : 'مش موجود');
    const onScreen = await h.waitForText(`[data-testid="${picked}"]`, '19:30', 4000);
    h.check('الميعاد اترسم في مكانه الجديد على الشاشة', onScreen);
    await h.shoot('19-appointment-dragged');
  });

  /* 7 — moving an appointment onto a busy host is refused */
  await h.step('نقل ميعاد لوقت متعارض', async () => {
    await h.click('[data-testid="seg-list"]');
    await h.wait(800);
    const appts = await h.call('appointments.list', { date: today });
    const active = appts.filter((a) => ['pending', 'arrived', 'done'].includes(a.status) && a.host_staff_id);
    let pair = null;
    for (const a1 of active) {
      for (const a2 of active) {
        if (a1.id !== a2.id && a1.host_staff_id === a2.host_staff_id && a1.room_id !== a2.room_id && a1.starts_at < a2.starts_at) {
          pair = [a1, a2];
          break;
        }
      }
      if (pair) break;
    }
    h.check('في ميعادين لنفس المضيف في أوقات مختلفة', !!pair);
    if (!pair) return;
    const [early, late] = pair;

    const opened = await h.js(`(() => {
      const rows = [...document.querySelectorAll('table.data tbody tr')];
      const row = rows.find((r) => r.innerText.includes(${JSON.stringify(late.title)}));
      if (!row) return false;
      const btn = row.querySelector('button[title="نقل الميعاد"]');
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    await h.waitFor('[data-testid="resched-time"]');
    h.check('نافذة نقل الميعاد بتفتح', !!opened);
    await h.type('[data-testid="resched-time"]', early.starts_at.slice(11, 16));
    await h.click('[data-testid="resched-submit"]');
    const shown = await h.waitFor('[data-testid="resched-error"]');
    const text = shown ? await h.text('[data-testid="resched-error"]') : '';
    h.check('النقل لوقت مشغول للمضيف مرفوض', shown && /المضيف|تعارض|محجوز/.test(text), text);
    await h.shoot('20-reschedule-refused');
    await closeDialog(h);
    const still = (await h.call('appointments.list', { date: today })).find((a) => a.id === late.id);
    h.check('الميعاد فضل في وقته القديم', still && still.starts_at === late.starts_at, still && still.starts_at);
  });

  /* 8 — parcels in and out */
  await h.step('تسجيل طرد وتسليمه', async () => {
    await h.go('#/parcels');
    await h.click('[data-testid="parcel-new"]');
    await h.type('[data-testid="parcel-desc"]', 'ظرف مستندات — شركة دلتا');
    await h.select('[data-testid="parcel-recipient"]', hostId);
    await h.click('[data-testid="parcel-submit"]');
    await h.wait(1000);
    const table = await h.text('table.data');
    h.check('الطرد الجديد ظهر بكود مرجعي', /P-10\d\d/.test(table || ''), (table || '').slice(0, 40));
    await h.shoot('21-parcel-logged');

    await h.click('[data-testid^="collect-"]');
    await h.waitFor('[data-testid="collect-name"]');
    await h.type('[data-testid="collect-name"]', 'منى عبد الله');
    await h.click('[data-testid="collect-submit"]');
    await h.wait(1100);
    const waiting = await h.call('parcels.list', { scope: 'waiting' });
    const mine = waiting.find((p) => p.description && p.description.includes('شركة دلتا'));
    h.check('الطرد اللي اتسلّم خرج من قايمة الأمانة', !mine);
    await h.click('[data-testid="seg-today"]');
    await h.wait(900);
    const collected = await h.text('table.data');
    h.check('تسليم الطرد اتسجل باسم اللي استلم', (collected || '').includes('منى عبد الله'), (collected || '').replace(/\s+/g, ' ').slice(0, 60));
    await h.shoot('22-parcel-collected');
  });

  /* 9 — a no-show mark */
  await h.step('علامة لم يحضر', async () => {
    await h.go('#/appointments');
    await h.click('[data-testid="seg-list"]');
    await h.wait(800);
    const nowStamp = (await h.call('app.info')).now;
    const pendingAppts = await h.call('appointments.list', { date: today, status: 'pending' });
    const target = pendingAppts.filter((a) => a.starts_at > nowStamp).pop() || pendingAppts.pop();
    const marked = await h.js(`(() => {
      const rows = [...document.querySelectorAll('table.data tbody tr')];
      const row = rows.find((r) => r.innerText.includes(${JSON.stringify(target ? target.title : '')}));
      if (!row) return false;
      const b = [...row.querySelectorAll('button')].find((x) => x.innerText.includes('لم يحضر'));
      if (!b) return false;
      b.click();
      return true;
    })()`);
    await h.wait(1000);
    h.check('علامة «لم يحضر» اتسجلت من القايمة', marked);
    const afterMark = await h.call('appointments.list', { date: today, status: 'all' });
    h.check('في ميعاد بقى «لم يحضر» في قاعدة البيانات', afterMark.some((a) => a.status === 'no_show'));
  });

  /* 10 — the dashboard and the report follow the day's work */
  await h.step('لوحة اليوم بعد الحركة', async () => {
    await h.go('#/dashboard');
    await h.waitFor('[data-testid="kpi-inside"]');
    await h.wait(700);
    const insideShown = Number(await h.text('[data-testid="kpi-inside"]'));
    const parcelsShown = Number(await h.text('[data-testid="kpi-parcels"]'));
    const visitorsShown = Number(await h.text('[data-testid="kpi-visitors"]'));
    const insideReal = (await h.call('visitors.list', { scope: 'inside' })).length;
    const parcelsReal = (await h.call('parcels.list', { scope: 'waiting' })).length;
    const visitorsReal = (await h.call('visitors.list', { scope: 'day' })).length;
    h.check('عدد الداخلين على اللوحة مطابق للواقع', insideShown === insideReal, `${insideShown} / ${insideReal}`);
    h.check('عدد الطرود المستنية على اللوحة مطابق', parcelsShown === parcelsReal, `${parcelsShown} / ${parcelsReal}`);
    h.check('عدد زوار اليوم على اللوحة مطابق', visitorsShown === visitorsReal, `${visitorsShown} / ${visitorsReal}`);
    const lateCard = await h.js(`[...document.querySelectorAll('[data-testid^="late-"]')].length`);
    h.check('اللوحة فيها قسم وصول متأخر', lateCard > 0, `${lateCard} ميعاد متأخر`);
    await h.shoot('23-dashboard-after');
  });

  await h.step('التقرير بعد الحركة', async () => {
    await h.go('#/reports');
    await h.waitFor('[data-testid="rep-visitors"]');
    await h.wait(700);
    const shownVisitors = Number(await h.text('[data-testid="rep-visitors"]'));
    const shownNoShow = await h.text('[data-testid="rep-noshow"]');
    const shownAvg = await h.text('[data-testid="rep-avg"]');
    const report = await h.call('reports.range', { from: today, to: today });
    h.check('عدد زوار التقرير مطابق للي حصل', shownVisitors === report.totals.visitors && shownVisitors >= 9, `${shownVisitors}`);
    h.check('نسبة عدم الحضور ظهرت بعد علامة «لم يحضر»', !!shownNoShow && !shownNoShow.startsWith('0') && shownNoShow.includes('%'), shownNoShow);
    h.check('متوسط مدة الزيارة محسوب', !!shownAvg && shownAvg !== '—', shownAvg);
    const csv = await h.call('reports.csv', { from: today, to: today });
    h.check('ملف CSV فيه صف لكل يوم + صف إجمالي', !!csv && csv.content.split('\r\n').filter(Boolean).length >= 3, csv && `${csv.content.split('\r\n').filter(Boolean).length} سطر`);
    await h.shoot('24-report-after');
  });

  await h.step('شاشة الداخلين', async () => {
    await h.go('#/board');
    await h.waitFor('[data-testid="board-inside"]');
    await h.wait(700);
    const shown = Number(await h.text('[data-testid="board-inside"]'));
    const real = (await h.call('visitors.list', { scope: 'inside' })).length;
    h.check('شاشة الداخلين مطابقة لقاعدة البيانات', shown === real, `${shown} / ${real}`);
    const cards = await h.js(`document.querySelectorAll('[data-testid^="board-card-"]').length`);
    h.check('كل زائر جوه ليه كارت على الشاشة', cards === real, `${cards} كارت`);
    await h.shoot('25-board-live');
  });
};
