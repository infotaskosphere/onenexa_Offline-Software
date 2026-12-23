# OneNexa software — what comes next

## v2 / v3: the software's own layout (approved design, not built yet)

Design canvas: https://claude.ai/artifact/PW96psWWuFd3p5KEewwGyG ("OneNexa software new layout", 23 Dec 2026)

Four screens: Sign in, Dashboard, DSC Register, Offline with task / reminder pop-ups.

- **Blue title bar** (#1d4ed8): OneNexa logo, one search for everything (tasks, clients, DSCs, documents), this
  computer's status (Synced / Offline · N changes waiting, DSCs plugged in), notifications, the person, window buttons.
  Can be built in the software alone (frameless window with its own title bar).
- **Navy app rail** (#0b2a5b) on the left, one icon per module (Tasks, Finix, ClientSync, CompliGenie, People,
  WhatsApp, AIWeave; Settings at the bottom), in place of the website's module tabs.
- **White page menu** for the open module, with "This computer" status at its foot (office computer, Depot folder
  shared, DSCs plugged in).
- Pages: white cards on #eef3fb.
- Sign in: navy introduction panel + white form with "Keep me signed in on this computer".
- DSC Register: In / Out / Expiring / Expired counts, filters, "Renew with new DSC" on expired rows.

The rail and page menu need the web app (infotaskosphere/tasko-commecial) to show this layout when it is opened inside
the software (for example when the page sees it runs in OneNexa's window); onenexa.in keeps its own layout.

Until then (1.5.x): the window shows the website's layout, with a blue frame.
