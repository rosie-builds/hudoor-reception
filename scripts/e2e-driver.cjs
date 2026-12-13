'use strict';
/**
 * End-to-end click-through — runs only when HUDOOR_E2E=1.
 *
 * It drives the real window (real DOM clicks, real input events, real drag and
 * drop) against a freshly seeded database, asserts on what the screen shows,
 * and writes the screenshots the README links to.
 *
 *   npm run e2e
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'screenshots');
const REPORT = path.join(ROOT, 'docs', 'e2e-report.txt');

module.exports = async function drive(win, electronApp) {
  const checks = [];
  const shots = [];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const js = (code) => win.webContents.executeJavaScript(code, true);

  const h = {
    js,
    wait,
    async go(hash) {
      await js(`window.location.hash = ${JSON.stringify(hash)}; true;`);
      await wait(950);
    },
    async shoot(name) {
      const image = await win.webContents.capturePage();
      fs.writeFileSync(path.join(OUT, `${name}.png`), image.toPNG());
      shots.push(name);
      await wait(120);
    },
    async click(selector) {
      const res = await js(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return 'missing';
        el.click();
        return 'ok';
      })()`);
      if (res !== 'ok') throw new Error(`مش لاقي عنصر للضغط: ${selector}`);
      await wait(500);
    },
    async clickIn(containerSelector, text) {
      const res = await js(`(() => {
        const rows = [...document.querySelectorAll(${JSON.stringify(containerSelector)})];
        const row = rows.find((r) => r.innerText.includes(${JSON.stringify(text)}));
        if (!row) return 'norow';
        const btn = [...row.querySelectorAll('button')].find((b) => b.innerText.includes(${JSON.stringify(text)})) ||
                    [...row.querySelectorAll('button')].pop();
        if (!btn) return 'nobtn';
        btn.click();
        return 'ok';
      })()`);
      await wait(500);
      return res;
    },
    async type(selector, value) {
      const res = await js(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return 'missing';
        const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)});
        el.dispatchEvent(new Event('input', { bubbles: true }));
        return 'ok';
      })()`);
      if (res !== 'ok') throw new Error(`مش لاقي خانة للكتابة: ${selector}`);
      await wait(140);
    },
    async select(selector, value) {
      const res = await js(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return 'missing';
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, ${JSON.stringify(String(value))});
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return 'ok';
      })()`);
      if (res !== 'ok') throw new Error(`مش لاقي قايمة اختيار: ${selector}`);
      await wait(180);
    },
    async text(selector) {
      return js(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        return el ? el.innerText.trim() : null;
      })()`);
    },
    async hasText(selector, needle) {
      return js(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        return !!el && el.innerText.includes(${JSON.stringify(needle)});
      })()`);
    },
    async waitFor(selector, timeout = 8000) {
      const started = Date.now();
      while (Date.now() - started < timeout) {
        const found = await js(`!!document.querySelector(${JSON.stringify(selector)})`);
        if (found) return true;
        await wait(150);
      }
      return false;
    },
    async waitForText(selector, needle, timeout = 8000) {
      const started = Date.now();
      while (Date.now() - started < timeout) {
        const ok = await js(`(() => {
          const el = document.querySelector(${JSON.stringify(selector)});
          return !!el && el.innerText.includes(${JSON.stringify(needle)});
        })()`);
        if (ok) return true;
        await wait(150);
      }
      return false;
    },
    /** ask the app's own data layer, the same call the screen made */
    call(method, payload) {
      return js(`window.hudoor.call(${JSON.stringify(method)}, ${JSON.stringify(payload || {})}).then((r) => r.data)`);
    },
    check(label, ok, detail) {
      checks.push({ label, ok: !!ok, detail: detail === undefined ? '' : String(detail) });
      return !!ok;
    },
    async step(label, fn) {
      try {
        await fn();
      } catch (err) {
        checks.push({ label, ok: false, detail: `خطأ: ${String(err && err.message ? err.message : err)}` });
      }
    },
  };

  fs.mkdirSync(OUT, { recursive: true });
  try {
    await new Promise((resolve) => win.webContents.once('did-finish-load', resolve));
    await wait(2400);
    const { showcase } = require('./e2e-showcase.cjs');
    const { runFlow } = require('./e2e-flow.cjs');
    await showcase(h);
    await runFlow(h);
  } catch (err) {
    checks.push({ label: 'تشغيل الاختبار كامل', ok: false, detail: String(err && err.stack ? err.stack : err) });
  }

  const failed = checks.filter((c) => !c.ok);
  const lines = [
    'حضور 2.0 — سجل التحقق من التطبيق وهو شغال (click-through)',
    `التاريخ: ${new Date().toISOString()}`,
    `عدد الفحوصات: ${checks.length} — ناجح: ${checks.length - failed.length} — فاشل: ${failed.length}`,
    '',
    ...checks.map((c, i) => `${c.ok ? 'PASS' : 'FAIL'}  ${String(i + 1).padStart(2, '0')}. ${c.label}${c.detail ? `  [${c.detail}]` : ''}`),
    '',
    `الصور: ${shots.length} صورة في docs/screenshots`,
    ...shots.map((s) => ` - ${s}.png`),
  ];
  fs.writeFileSync(REPORT, `${lines.join('\n')}\n`, 'utf8');
  for (const line of lines) console.log(line);
  console.log(`\nE2E ${failed.length ? 'FAILED' : 'PASSED'} (${checks.length - failed.length}/${checks.length})`);
  electronApp.exit(failed.length ? 1 : 0);
};
