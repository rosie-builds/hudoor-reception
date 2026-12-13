'use strict';
/**
 * Runs the click-through verification and refreshes docs/screenshots.
 *   npm run e2e
 * It seeds a throw-away database (so the demo day is always current), starts
 * Electron on a virtual display, and lets scripts/e2e-driver.cjs drive the app.
 */
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..');
const dataDir = path.join(os.tmpdir(), 'hudoor-e2e');
const shotsDir = path.join(root, 'docs', 'screenshots');

fs.rmSync(dataDir, { recursive: true, force: true });
fs.mkdirSync(dataDir, { recursive: true });
fs.rmSync(shotsDir, { recursive: true, force: true });
fs.mkdirSync(shotsDir, { recursive: true });
console.log('fresh data dir:', dataDir);

const electron = require('electron');
const args = ['--no-sandbox', '--disable-gpu', '.'];
const env = { ...process.env, HUDOOR_E2E: '1', HUDOOR_DATA_DIR: dataDir, HUDOOR_SEED: '1', HUDOOR_FAKE_NOW: '14:10' };

const res = process.env.DISPLAY
  ? spawnSync(electron, args, { cwd: root, env, stdio: 'inherit', timeout: 300000 })
  : spawnSync('xvfb-run', ['-a', '--server-args=-screen 0 1600x1000x24', electron, ...args], {
      cwd: root,
      env,
      stdio: 'inherit',
      timeout: 300000,
    });

const files = fs.existsSync(shotsDir) ? fs.readdirSync(shotsDir).filter((f) => f.endsWith('.png')).sort() : [];
console.log(`\n${files.length} screenshots in docs/screenshots:`);
for (const f of files) console.log(' -', f, fs.statSync(path.join(shotsDir, f)).size, 'bytes');

if (res.status !== 0) {
  console.error('\nclick-through run exited with', res.status, res.error || '');
  process.exit(res.status || 1);
}
console.log('\nclick-through run passed.');
