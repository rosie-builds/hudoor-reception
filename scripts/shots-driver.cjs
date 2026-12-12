'use strict';
/**
 * Screenshot driver — runs only when HUDOOR_SHOTS=1.
 * It walks the running app through every screen, opens a couple of dialogs,
 * and saves a PNG of the real window through Chromium's capturePage.
 */
const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');

const OUT = path.join(__dirname, '..', 'screenshots');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const STEPS = [
  { name: '01-dashboard', hash: '#/dashboard' },
  { name: '02-visitors', hash: '#/visitors' },
  { name: '03-appointments', hash: '#/appointments' },
  { name: '04-rooms', hash: '#/rooms' },
  { name: '05-shifts', hash: '#/staff' },
  { name: '06-report', hash: '#/reports' },
  { name: '07-settings', hash: '#/settings' },
];

module.exports = async function drive(win, electronApp) {
  try {
    fs.mkdirSync(OUT, { recursive: true });
    win.show();
    await new Promise((resolve) => win.webContents.once('did-finish-load', resolve));
    await wait(2200);

    const shoot = async (name) => {
      const image = await win.webContents.capturePage();
      fs.writeFileSync(path.join(OUT, `${name}.png`), image.toPNG());
      console.log('shot', name, image.toPNG().length);
    };

    for (const step of STEPS) {
      await win.webContents.executeJavaScript(`window.location.hash = ${JSON.stringify(step.hash)}; true;`);
      await wait(1100);
      await shoot(step.name);
    }

    // dialog: visitor check-in
    await win.webContents.executeJavaScript(`window.location.hash = '#/visitors'; true;`);
    await wait(900);
    await win.webContents.executeJavaScript(`
      document.querySelector('[data-testid="visitors-new"]').click(); true;
    `);
    await wait(700);
    await win.webContents.executeJavaScript(`
      (() => {
        const el = document.querySelector('[data-testid="visitor-name"]');
        if (el) { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, 'أحمد فتحي'); el.dispatchEvent(new Event('input', { bubbles: true })); }
      })(); true;
    `);
    await wait(500);
    await shoot('08-checkin-dialog');
    await win.webContents.executeJavaScript(`
      (() => {
        const ov = document.querySelector('[data-testid="modal-overlay"]');
        if (ov) ov.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      })(); true;
    `);
    await wait(400);

    // dialog: new booking (shows the conflict guard context)
    await win.webContents.executeJavaScript(`window.location.hash = '#/rooms'; true;`);
    await wait(900);
    await win.webContents.executeJavaScript(`
      (async () => {
        for (let i = 0; i < 20 && !document.querySelector('[data-testid="room-book"]'); i++) await new Promise((r) => setTimeout(r, 150));
        const b = document.querySelector('[data-testid="room-book"]');
        if (b) b.click();
        return !!b;
      })()
    `);
    await wait(700);
    await win.webContents.executeJavaScript(`
      (() => {
        const el = document.querySelector('[data-testid="booking-title"]');
        if (el) { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, 'اجتماع فريق المبيعات'); el.dispatchEvent(new Event('input', { bubbles: true })); }
      })(); true;
    `);
    await wait(400);
    await shoot('09-booking-dialog');

    console.log('SHOTS DONE');
  } catch (err) {
    console.error('SHOTS FAILED', err);
  } finally {
    electronApp.quit();
  }
};
