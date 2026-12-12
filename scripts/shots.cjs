'use strict';
/**
 * Takes the README screenshots from the real running app.
 *   npm run shots
 * It seeds a throw-away database (so the demo day is always current), starts
 * Electron on a virtual display and lets scripts/shots-driver.cjs walk the app.
 */
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const root = path.join(__dirname, '..');
const dataDir = path.join(os.tmpdir(), 'hudoor-shots');
const shotsDir = path.join(root, 'screenshots');

fs.rmSync(dataDir, { recursive: true, force: true });
fs.mkdirSync(dataDir, { recursive: true });
fs.rmSync(shotsDir, { recursive: true, force: true });
fs.mkdirSync(shotsDir, { recursive: true });

console.log('fresh data dir:', dataDir);

const electron = require('electron');
const args = ['--no-sandbox', '--disable-gpu', '.'];
const env = { ...process.env, HUDOOR_SHOTS: '1', HUDOOR_DATA_DIR: dataDir, HUDOOR_SEED: '1', HUDOOR_FAKE_NOW: '14:10' };

const res = process.env.DISPLAY
  ? spawnSync(electron, args, { cwd: root, env, stdio: 'inherit', timeout: 240000 })
  : spawnSync('xvfb-run', ['-a', '--server-args=-screen 0 1600x1000x24', electron, ...args], {
      cwd: root,
      env,
      stdio: 'inherit',
      timeout: 240000,
    });

if (res.status !== 0) {
  console.error('screenshot run exited with', res.status, res.error || '');
  process.exit(1);
}

const files = fs.readdirSync(shotsDir).filter((f) => f.endsWith('.png')).sort();
console.log(`\n${files.length} screenshots written to screenshots/:`);
for (const f of files) console.log(' -', f, fs.statSync(path.join(shotsDir, f)).size, 'bytes');
