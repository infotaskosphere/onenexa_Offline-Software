# OneNexa computer software — notes for anyone changing this code

This repository is OneNexa as Windows and Mac software. The server, web app and the current desktop app live in
`infotaskosphere/tasko-commecial` (branch `feature/master-console`). Push this repository to `main`.

## Rules
- **Shared data stays live in MongoDB behind OneNexa's server.** This software reaches it only through OneNexa's API
  with the person's own sign-in (same permissions as the web app). Never put database passwords or connection strings
  in this software.
- **Data that belongs to one office lives on that office's computer**: WhatsApp media, the Documents Depot folder,
  later WhatsApp chat history.
- **Offline edits never overwrite someone else's newer change**: keep theirs, show ours as a conflict.
- **Keep the sync engine and store free of Electron** (`src/main/sync.js`, `store.js`, `api.js`), so they are tested
  with `npm test` and can be reused by the mobile app.
- Mind the database size: the Atlas free plan holds 512 MB in all.

- **The desktop agent is copied, not edited here**: change `dsc-agent/` in the main repository, then run
  `scripts/sync-agent.sh ../tasko-commecial`. Inside the software it runs with `TASKOSPHERE_AGENT_EMBEDDED=1`.

## A desktop agent change is a software release
People update one thing: this software. After any change to `dsc-agent/` in the main repository, run
`scripts/sync-agent.sh ../tasko-commecial`, bump the version in `package.json` and publish a release, so installed
copies are offered the update. Update pop-ups and notices say "OneNexa software", never "agent".

## Checks before pushing
- `npm test`
- GitHub Actions builds the Windows installer and the Mac app; check both pass.

## Next big update
The software's own layout (blue title bar, navy app rail, page menu) is designed and waiting for v2/v3: see
`docs/ROADMAP.md`. Build that, not a new design, when the layout comes up.
