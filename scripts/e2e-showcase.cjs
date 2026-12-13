'use strict';
/** Screenshots of the finished screens, taken from the running window. */

async function closeDialog(h) {
  const closed = await h.js(`(() => {
    const btn = document.querySelector('.print-modal .modal-foot button:last-child') ||
                document.querySelector('.modal-foot button:last-child');
    if (!btn) return false;
    btn.click();
    return true;
  })()`);
  await h.wait(450);
  return closed;
}

exports.showcase = async function showcase(h) {
  await h.step('صور الشاشات', async () => {
    await h.go('#/dashboard');
    await h.shoot('01-dashboard');

    await h.go('#/board');
    await h.shoot('02-board');

    await h.go('#/visitors');
    await h.waitFor('[data-testid="prereg-code"]', 2000).catch(() => {});
    await h.shoot('03-visitors');

    // pre-registration card with its QR
    const card = await h.js(`(() => {
      const rows = [...document.querySelectorAll('.prereg-row')];
      const row = rows.find((r) => r.innerText.includes('HR-7K2M'));
      if (!row) return false;
      const btn = [...row.querySelectorAll('button')].find((b) => b.innerText.includes('البطاقة'));
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    if (card) {
      await h.waitFor('[data-testid="prereg-card"]');
      await h.wait(700);
      await h.shoot('04-prereg-card');
      await closeDialog(h);
    }

    // printed badge of someone already inside
    const badge = await h.js(`(() => {
      const rows = [...document.querySelectorAll('table.data tbody tr')];
      const row = rows.find((r) => r.innerText.includes('هبة رمضان'));
      if (!row) return false;
      const btn = row.querySelector('button[title="طباعة الشارة"]');
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    if (badge) {
      await h.waitFor('[data-testid="visitor-badge"]');
      await h.wait(700);
      await h.shoot('05-visitor-badge');
      await closeDialog(h);
    }

    await h.go('#/appointments');
    await h.waitFor('[data-testid="cal-day"]');
    await h.shoot('06-appointments-day');

    await h.click('[data-testid="seg-week"]');
    await h.waitFor('[data-testid="cal-week"]');
    await h.shoot('07-appointments-week');

    await h.go('#/rooms');
    await h.shoot('08-rooms');

    await h.go('#/parcels');
    await h.shoot('09-parcels');

    await h.go('#/staff');
    await h.shoot('10-staff-handover');

    await h.go('#/reports');
    await h.shoot('11-report');

    await h.go('#/settings');
    await h.shoot('12-settings');
  });
};

exports.closeDialog = closeDialog;
