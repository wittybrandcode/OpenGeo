# 05-project-maps — Project Maps Browser & Thumbnail Pipeline

- **Ring:** Ring 1 — Core Engine & Extension Points
- **Depends On:** `00-platform-kernel`, `01-map-viewport`, `03-ae-sync`
- **CSS Prefix:** `project-maps-`
- **Isolated Test Command:** `npm run test:system -- project-maps`

## Owned Assets

- **Client Scripts (2):** `client/js/core/ThumbnailProcessor.js`, `client/js/ui/ProjectMapsPanel.js`
- **Stylesheets (1):** `client/css/modules/08-project-maps.css`
- **HTML Partials (0):** _None_
- **Host ExtendScript (1):** `host/modules/projectMapsHost.jsx`
- **Bridge Commands (4):** `project.listOpenGeoMaps`, `project.openOpenGeoMap`, `project.prepareOpenGeoMapThumbnail`, `project.duplicateMap`
- **Network Capabilities:** fetch=none | xhr=none

## Features
- Discovers all OpenGeo compositions in the active AE project via `project.listOpenGeoMaps` (reporting camera `lat/lng/zoom/pitch/bearing`, dimensions, provider, layer count, and document ID).
- **24-Frame Trajectory Preview Sequence:** Captures up to **24 frames** along the AE timeline trajectory (`trajectory.scan` → `captureTrajectoryFrames`), with an **18-frame Ken Burns fallback** (`generateCinematicFrames`) when no motion is present, `480px` filmstrip fallback, and zero-flicker hover-scrub canvas playback.
- Safe map opening (`project.openOpenGeoMap`, invalidating `OPEN_GEO_ACTIVE_STATE_CACHE`), collision-free duplication (`project.duplicateMap`, rebinding `opengeo:feature:`, `opengeo:vector:`, `opengeo:pin:`, and camera rig expressions), and quick `+ New Map` creation.

## Architectural Guardrails

- Every file added to or removed from this system MUST be updated in `system.manifest.json`, then run `npm run assemble` to sync `config/systems.registry.json` and `client/index.html`.
- Never import or reference globals from peer Ring 2 systems (`B-01`). Use `app.systemContext` and `FeatureTypeRegistry` instead.
- Keep every new file `<= 900` lines (`B-05`) and use independent `if (module.exports)` + `if (window)` exports inside IIFEs (`B-06`).
