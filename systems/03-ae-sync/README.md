# 03-ae-sync — After Effects Live Sync, Metadata & Composition Rig

- **Ring:** Ring 1 — Core Engine & Extension Points
- **Depends On:** `00-platform-kernel`, `01-map-viewport`, `02-tile-pipeline`
- **CSS Prefix:** `sync-`
- **Isolated Test Command:** `npm run test:system -- ae-sync`

## Owned Assets

- **Client Scripts (7):** `client/js/core/MapSession.js`, `client/js/core/ApplicationCoordinator.js`, `client/js/core/CompositionController.js`, `client/js/ae/MetadataManager.js`, `client/js/ae/AESyncEngine.js`, `client/js/core/fsm/SyncStateMachine.js`, `client/js/core/SyncManager.js`
- **Stylesheets (0):** _None_
- **HTML Partials (0):** _None_
- **Host ExtendScript (6):** `host/modules/metadataSync.jsx`, `host/modules/compositionAssets.jsx`, `host/modules/compositionRig.jsx`, `host/modules/compositionResult.jsx`, `host/modules/compositionTransaction.jsx`, `host/modules/compBuilder.jsx`
- **Bridge Commands (11):** `camera.getActive`, `camera.update`, `metadata.get`, `metadata.set`, `composition.build`, `composition.prepare`, `composition.commit`, `composition.rollback`, `composition.getRevision`, `keyframe.add`, `keyframe.clear`
- **Network Capabilities:** fetch=none | xhr=none

## Architectural Guardrails

- Every file added to or removed from this system MUST be updated in `system.manifest.json`, then run `npm run assemble` to sync `config/systems.registry.json` and `client/index.html`.
- Never import or reference globals from peer Ring 2 systems (`B-01`). Use `app.systemContext` and `FeatureTypeRegistry` instead.
- Keep every new file `<= 900` lines (`B-05`) and use independent `if (module.exports)` + `if (window)` exports inside IIFEs (`B-06`).
