# حضور — Hudoor

برنامج سطح مكتب لإدارة الاستقبال: الزوار والشارات، المواعيد، حجز القاعات، الشيفتات، وتقرير يومي. يشتغل أوفلاين على قاعدة SQLite محلية، واجهة عربية RTL بالكامل.

Desktop front-desk management for visitors, appointments, room bookings and staff shifts. Electron + React + SQLite (better-sqlite3), offline, Arabic RTL.

## Screenshots

All screenshots are taken from the real running app (`npm run shots`), with the demo day pinned to 2:10 PM.

| | |
|---|---|
| ![Dashboard](screenshots/01-dashboard.png) | ![Visitors](screenshots/02-visitors.png) |
| لوحة اليوم | الزوار والشارات |
| ![Appointments](screenshots/03-appointments.png) | ![Rooms](screenshots/04-rooms.png) |
| المواعيد | القاعات والحجوزات |
| ![Shifts](screenshots/05-shifts.png) | ![Report](screenshots/06-report.png) |
| الشيفتات | تقرير اليوم |
| ![Settings](screenshots/07-settings.png) | ![Check-in](screenshots/08-checkin-dialog.png) |
| الإعدادات والنسخ الاحتياطي | تسجيل زائر |
| ![Booking](screenshots/09-booking-dialog.png) | |
| حجز قاعة (النظام بيرفض التعارض) | |

## Features

- **Visitors**: check-in / check-out, automatic badge number (smallest free one), host and room, search, 30-day log.
- **Appointments**: daily list, one-click arrival check-in (creates the visitor and marks the appointment), no-show / cancel, room auto-booked.
- **Rooms**: per-room day timeline, status (available / busy / maintenance), double-booking and maintenance guard.
- **Staff and shifts**: weekly grid (Saturday start), click a cell to cycle morning / evening / night / off, who is on shift now.
- **Dashboard**: live counts, people inside, next appointments, hourly traffic, alerts (late appointments, visitors inside 4+ hours, rooms in maintenance).
- **Daily report**: visitors, average visit length, appointment outcomes, room utilization, top hosts. Print button.
- **Backup**: export / import one JSON file (a foreign or broken file is rejected and data stays untouched). Demo data loader.

## Run

```bash
npm install
npm start                 # builds the UI and opens the app
HUDOOR_SEED=1 npm start   # same, pre-filled with a demo day
npm run test:db           # headless check of the whole data layer (41 checks)
npm run shots             # regenerates screenshots/ on a virtual display
npm run dist              # Windows NSIS installer + portable exe (run on Windows)
```

If `better-sqlite3` complains about the Node ABI after switching between `npm run test:db` and the app, run `npm run rebuild`.

## Build the Windows installer

`.github/workflows/build-windows.yml` builds on `windows-latest` for a `v*` tag (or manually) and attaches the installer and portable exe to the release.

## Layout

```
electron/   main process, preload, db.cjs (schema + demo), rpc.cjs (all queries)
src/        React UI (screens/, components/, lib/)
scripts/    test-db.cjs, shots.cjs, shots-driver.cjs
```

Fonts: El Messiri (display) and Readex Pro (interface), bundled locally. Only `ar` and `en-US` Chromium locales are packaged.

## Verified and not verified

- Verified here: data layer (41 checks, 5000-row log: list 1 ms, dashboard 2 ms, report 2 ms), TypeScript clean, UI build, app running in Electron 38 on Linux with real screenshots.
- Not verified here: the Windows installer itself (no Windows machine), so installer size is unknown until the Actions run.
