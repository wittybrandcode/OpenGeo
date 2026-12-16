# 09-geojson-studio — GeoJSON Import Studio & Choropleth Engine

- **Ring:** Ring 2 — Independent Feature Studio
- **Depends On:** `00-platform-kernel`, `01-map-viewport`, `07-feature-registry`
- **CSS Prefix:** `geojson-`
- **DOM Root ID:** `#geojson-import-modal`
- **Isolated Test Command:** `npm run test:system -- geojson-studio`

## Owned Assets

- **Client Scripts (5):** `client/js/core/GeoJSONValidator.js`, `client/js/overlays/GeoJSONLayer.js`, `client/js/ui/geojson-studio/GeoJSONCanvasView.js`, `client/js/ui/geojson-studio/GeoJSONTableView.js`, `client/js/ui/GeoJSONImportModal.js`
- **Stylesheets (1):** `client/css/modules/14-geojson-modal.css`
- **HTML Partials (1):** `client/partials/04-modal-geojson-studio.html`
- **Host ExtendScript (0):** _None_
- **Bridge Commands (0):** _None_
- **Network Capabilities:** fetch=none | xhr=none

## Architectural Guardrails

- Every file added to or removed from this system MUST be updated in `system.manifest.json`, then run `npm run assemble` to sync `config/systems.registry.json` and `client/index.html`.
- Never import or reference globals from peer Ring 2 systems (`B-01`). Use `app.systemContext` and `FeatureTypeRegistry` instead.
- Keep every new file `<= 900` lines (`B-05`) and use independent `if (module.exports)` + `if (window)` exports inside IIFEs (`B-06`).
