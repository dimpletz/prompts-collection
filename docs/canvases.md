# Plugin canvases

## Session learnings

- Plugin canvases live in `plugins/<name>/com.github.copilot/extensions/<canvas>/`; `plugin.json` gets no `extensions` path (in this schema it is a namespace object) (learned 2026-12-26)
- Canvas UIs never tell the user to run a command; give them a button that does it (learned 2026-12-26)
- While a canvas step runs, disable every input and button except step navigation and the controls that recover from a stuck run (learned 2026-12-26)
- Canvas step navigation stays clickable, except while the next-step popup is open; keep that popup modal (learned 2026-12-26)
- Reusing a previous step's output is opt-in: its selector defaults to None, even after the user picks the next step (learned 2026-12-26)
- A step picked from the next-step popup keeps a distinct background until it completes (learned 2027-01-01)
- Defaults the user wants to change without a plugin release are read from their URL at every use; never bundle a copy (learned 2027-01-01)
- A new workflow canvas imports `sdd-workflow`'s `lib/`, `ui/common.js` and `ui/styles.css` instead of copying them; run every canvas's tests after changing those (learned 2027-01-01)
