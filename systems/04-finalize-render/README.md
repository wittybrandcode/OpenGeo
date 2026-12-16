# 04-finalize-render — 4K Finalize Transaction & Timeline Trajectory Scanner

- **Ring:** Ring 1 — Core Engine & Extension Points
- **Depends On:** `00-platform-kernel`, `01-map-viewport`, `02-tile-pipeline`, `03-ae-sync`
- **CSS Prefix:** `finalize-`
- **Isolated Test Command:** `npm run test:system -- finalize-render`

## Owned Assets

- **Client Scripts (4):** `client/js/core/fsm/FinalizeStateMachine.js`, `client/js/core/FinalizeTimelineScanner.js`, `client/js/core/FinalizeTransactionManager.js`, `client/js/core/FinalizeController.js`
- **Stylesheets (0):** _None_
- **HTML Partials (0):** _None_
- **Host ExtendScript (1):** `host/modules/trajectoryScanner.jsx`
- **Bridge Commands (2):** `trajectory.scan`, `trajectory.syncEasing`
- **Network Capabilities:** fetch=none | xhr=none

## Architectural Guardrails

- Every file added to or removed from this system MUST be updated in `system.manifest.json`, then run `npm run assemble` to sync `config/systems.registry.json` and `client/index.html`.
- Never import or reference globals from peer Ring 2 systems (`B-01`). Use `app.systemContext` and `FeatureTypeRegistry` instead.
- Keep every new file `<= 900` lines (`B-05`) and use independent `if (module.exports)` + `if (window)` exports inside IIFEs (`B-06`).
