# OneNexa — computer software (Windows and Mac)

OneNexa as installable software. Phase 1:

- **The full OneNexa web app in its own window.** Every feature works as on onenexa.in, because it is the same app.
- **An offline copy of your tasks and to-dos.** When the internet drops, the window switches to the offline view:
  add tasks and to-dos, change a task's status, tick to-dos off. Changes are saved on the computer at once and go to
  OneNexa as soon as the internet is back, so everyone in the firm (web, phone, other computers) sees them.
- **Nobody's work is overwritten.** If a colleague changed the same task in OneNexa while you were offline, their
  version is kept and your offline change is shown to you instead.

## How it connects to the firm's data

Shared records (tasks, to-dos, and later the DSC Register, Document Register, clients and accounts) stay **live in
MongoDB behind OneNexa's server**. This software talks to OneNexa's API with the person's own sign-in, exactly like
the web app, so the same permissions apply. It never holds database passwords: a password inside software installed
on staff computers could be copied off any of them.

```
  This computer                         OneNexa server                 MongoDB
  ┌───────────────────────────┐         ┌────────────────────┐        ┌─────────┐
  │ OneNexa window (web app)  │ ──────▶ │ /api/... (same as  │ ─────▶ │ firm's  │
  │ offline copy (tasks,todos)│ ◀────── │ the web and phone) │ ◀───── │ data    │
  └───────────────────────────┘  sync   └────────────────────┘        └─────────┘
```

WhatsApp photos and files, and the Documents Depot folder, are kept on the office computer by the OneNexa desktop
app (`dsc-agent` in the main repository); that app will be merged into this software in a later phase.

## Layout

| Path | What it is |
|---|---|
| `src/main/main.js` | The Electron app: window, tray, sign-in pick-up, switching to offline and back |
| `src/main/sync.js` | Sync between the offline copy and OneNexa (refresh, offline changes, clashes) |
| `src/main/store.js` | The offline copy on disk (JSON files now; same interface can become SQLite) |
| `src/main/api.js` | OneNexa's API with the person's sign-in |
| `src/renderer/offline.*` | The offline view |
| `tests/` | `npm test` (no Electron needed) |

## Build

- `npm test` — tests
- `npm start` — run it
- `npm run dist:win` / `npm run dist:mac` — installers in `dist/`
- GitHub Actions builds both on every push to `main` (download them from the run's artifacts); pushing a tag like
  `v0.1.0` publishes them as a release.

Not code-signed yet: Windows shows "Windows protected your PC" (More info → Run anyway) and macOS asks to allow it in
System Settings → Privacy & Security. A code-signing certificate (Windows) and an Apple Developer ID (Mac) remove that.

## Next phases

1. More shared records offline: DSC Register, Document Register, clients.
2. Merge the desktop app (`dsc-agent`): DSC reading, the Documents Depot folder, WhatsApp media, power-on alerts.
3. WhatsApp chat history and the Documents Depot file list on the office computer.
4. Mobile app (Android and iPhone) from the same screens.
5. Signing, auto-update, and backups of each firm's data as files.
