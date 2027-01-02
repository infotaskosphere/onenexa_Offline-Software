# OneNexa — computer software (Windows and Mac)

OneNexa as installable software:

- **The full OneNexa web app in its own window.** Every feature works as on onenexa.in, because it is the same app.
- **An offline copy of your tasks and to-dos.** When the internet drops, the window switches to the offline view:
  add tasks and to-dos, change a task's status, tick to-dos off. Changes are saved on the computer at once and go to
  OneNexa as soon as the internet is back, so everyone in the firm (web, phone, other computers) sees them.
- **The desktop agent built in.** DSC reading (including several tokens at once), the Documents Depot folder,
  WhatsApp photos and files kept on the office computer, and "computer turned on" alerts all run inside the software.
  It connects itself with the person's sign-in: no pop-up, nothing to approve. If the separate desktop agent is
  already installed on a computer, the software uses it instead of starting a second copy. The software starts with
  the computer (in the tray) so alerts and DSC reading work from the start.
- **Offline registers.** The DSC Register, Document Register and clients are copied too, for looking things up offline
  (editing them offline comes next).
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

The desktop agent's code lives in the main repository (`dsc-agent/`) and is copied into `agent/` here with
`scripts/sync-agent.sh ../tasko-commecial`; `agent/SOURCE.txt` says which version. Change it there, not here. People who
use only the web app keep using the separate desktop agent.

## Layout

| Path | What it is |
|---|---|
| `src/main/main.js` | The Electron app: window, tray, sign-in pick-up, switching to offline and back |
| `src/main/agentHost.js` | Runs the built-in desktop agent and connects it with the person's sign-in |
| `agent/` | The desktop agent (copied from the main repository) |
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

1. Edit the DSC Register, Document Register and clients offline (DSC IN/OUT, notes, contact details).
2. Show the agent's notices (DSC plugged in, folder shared) as the software's own notifications.
3. WhatsApp chat history and the Documents Depot file list on the office computer.
4. Mobile app (Android and iPhone) from the same screens.
5. Signing, auto-update, and backups of each firm's data as files.

## Mobile app

`mobile/` is OneNexa for Android and iPhone (Capacitor). See `mobile/README.md`. GitHub Actions builds `OneNexa.apk`.

## 1.5.1
- Opens at the sign-in page; "Remember me" keeps you signed in after the computer restarts.
- The desktop agent is built in: a separate Taskosphere Agent left on the computer is removed quietly.
- Google and Microsoft sign-in open in your normal browser (they do not allow sign-in inside app windows).
- Corner pop-ups with OneNexa's own sound for every new task given to you and every reminder due.

## 1.5.2
- The window looks exactly like the web app: no blue frame, and the File / Edit / View menu row is hidden (press Alt to show it).
- Buttons in OneNexa's header (only in the software): Refresh, Zoom out, Zoom in, Sync now, Offline copy.

## 1.5.3
- Updates itself: after sign-in a pop-up offers a new version (Download and Install | Later); it downloads in the background and asks to restart. Later asks again at the next sign-in. On Mac the button downloads the new version to open by hand (the Mac app is not signed by Apple yet).
- Closing the window keeps OneNexa in the tray; opening it again starts at the Taskosphere dashboard, not the page it was closed on.
- 1.5.4: the built-in desktop agent now starts in the installed app (its libraries are unpacked next to it); every build checks this.
- 1.5.5: a normal setup wizard on Windows (folder, desktop icon, start with Windows, Run OneNexa). Updates stay silent and keep those choices.
- 1.5.5: printing and downloading documents opens inside OneNexa (no more "new app to open this about link").
- 1.5.6: the tray icon next to the clock is visible again (its picture is now packed with the app).
- 1.5.8: downloading or printing a document offers Save as PDF with the document's name filled in.
- 1.5.9: with "Remember me" ticked, the e-mail and password are kept on the computer (encrypted by the system) and filled into the sign-in page.
- 1.5.9: after connecting Google or Microsoft in the browser, OneNexa comes back to the front.
- 1.5.10 (phone app): invoices and other documents can be saved as PDF or printed, and exported files go to Downloads.
- 1.5.11: square tabs on every page and tidier layouts on computer and phone; on the phone all modules show in two rows, and tabs, buttons, headings and forms are no longer cut off.
- 1.5.12 (release V1.5.08_2026): long lists open much faster; score cards show how every point was earned; tasks can be given across your companies; Compliance Tracker shows referred-by and auditor with full export and import.
- 1.5.13 (release V1.5.10_2026): the client list is fetched every 30 minutes and compressed, not every minute, so the app uses far less internet.
- 1.5.14: Activity Tracker (desktop agent 4.8.0) shows what was done on each office computer.
- 1.5.16 (release V1.5.13_2026): desktop agent 4.10.0 — DocMatic files and the ROC document history are kept on the super admin's computer.
- 1.5.21: desktop agent 4.13.0 — Databridge can put entries straight into TallyPrime open on this computer (or the office server) and read the client's ledger names from it.
