# 01-map-viewport — Map Viewport, 3D Camera & Projection Engine

- **Ring:** Ring 1 — Core Engine & Extension Points
- **Depends On:** `00-platform-kernel`
- **CSS Prefix:** `map-`
- **Isolated Test Command:** `npm run test:system -- map-viewport`

## Owned Assets

- **Client Scripts (14):** `client/js/MapState.js`, `client/js/core/PreviewController.js`, `client/js/core/geometry/MercatorMath.js`, `client/js/core/geometry/FrustumMath.js`, `client/js/core/geometry/TileMath.js`, `client/js/core/geometry/PolylineMath.js`, `client/js/map/MercatorProjection.js`, `client/js/map/core/ViewportTransform.js`, `client/js/map/core/ViewportAnchor.js`, `client/js/map/Viewport.js`, `client/js/map/TileGrid.js`, `client/js/map/MapRenderer.js`, `client/js/ui/InputHandler.js`, `client/js/ui/LocationHudController.js`
- **Stylesheets (1):** `client/css/modules/04-map.css`
- **HTML Partials (0):** _None_
- **Host ExtendScript (0):** _None_
- **Bridge Commands (0):** _None_
- **Network Capabilities:** fetch=`client/js/ui/LocationHudController.js` | xhr=none

## Architectural Guardrails

- Every file added to or removed from this system MUST be updated in `system.manifest.json`, then run `npm run assemble` to sync `config/systems.registry.json` and `client/index.html`.
- Never import or reference globals from peer Ring 2 systems (`B-01`). Use `app.systemContext` and `FeatureTypeRegistry` instead.
- Keep every new file `<= 900` lines (`B-05`) and use independent `if (module.exports)` + `if (window)` exports inside IIFEs (`B-06`).
