# 11-path-studio — Ground Path & Vehicle Studio (Bezier, Stops, OSRM)

- **Ring:** Ring 2 — Independent Feature Studio
- **Depends On:** `00-platform-kernel`, `01-map-viewport`, `07-feature-registry`
- **CSS Prefix:** `ps-`
- **DOM Root ID:** `#path-studio-modal`
- **Isolated Test Command:** `npm run test:system -- path-studio`

## Owned Assets

- **Client Scripts (5):** `client/js/core/geometry/GeoPathMath.js`, `client/js/core/routing/RoadRoutingService.js`, `client/js/ui/path-studio/PathStopListView.js`, `client/js/ui/path-studio/PathCanvasEditor.js`, `client/js/ui/path-studio/PathStudioModal.js`
- **Stylesheets (1):** `client/css/modules/16-path-studio.css`
- **HTML Partials (1):** `client/partials/08-modal-path-studio.html`
- **Host ExtendScript (1):** `host/modules/pathHost.jsx`
- **Bridge Commands (4):** `path.patchLive`, `path.select`, `path.stagger`, `path.flyCamera`
- **Network Capabilities:** fetch=`client/js/core/routing/RoadRoutingService.js` | xhr=none

## Architectural Guardrails

- Every file added to or removed from this system MUST be updated in `system.manifest.json`, then run `npm run assemble` to sync `config/systems.registry.json` and `client/index.html`.
- Never import or reference globals from peer Ring 2 systems (`B-01`). Use `app.systemContext` and `FeatureTypeRegistry` instead.
- Keep every new file `<= 900` lines (`B-05`) and use independent `if (module.exports)` + `if (window)` exports inside IIFEs (`B-06`).
