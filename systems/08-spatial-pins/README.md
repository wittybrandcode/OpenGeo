# 08-spatial-pins — 3D Spatial Pins System

- **Ring:** Ring 2 — Independent Feature Studio
- **Depends On:** `00-platform-kernel`, `01-map-viewport`, `07-feature-registry`
- **CSS Prefix:** `pin-`
- **DOM Root ID:** `#spatial-pin-modal`
- **Isolated Test Command:** `npm run test:system -- spatial-pins`

## Owned Assets

- **Client Scripts (2):** `client/js/ae/SpatialPin.js`, `client/js/ui/SpatialPinModal.js`
- **Stylesheets (0):** _None_
- **HTML Partials (1):** `client/partials/03-modal-spatial-pin.html`
- **Host ExtendScript (1):** `host/modules/spatialPinHost.jsx`
- **Bridge Commands (1):** `pin.add`
- **Network Capabilities:** fetch=none | xhr=none

## Architectural Guardrails

- Every file added to or removed from this system MUST be updated in `system.manifest.json`, then run `npm run assemble` to sync `config/systems.registry.json` and `client/index.html`.
- Never import or reference globals from peer Ring 2 systems (`B-01`). Use `app.systemContext` and `FeatureTypeRegistry` instead.
- Keep every new file `<= 900` lines (`B-05`) and use independent `if (module.exports)` + `if (window)` exports inside IIFEs (`B-06`).
