# 07-feature-registry — Feature Registry, Overlay Bus, Layers Drawer & Vector Core

- **Ring:** Ring 1 — Core Engine & Extension Points
- **Depends On:** `00-platform-kernel`, `01-map-viewport`, `03-ae-sync`
- **CSS Prefix:** `feature-`
- **Isolated Test Command:** `npm run test:system -- feature-registry`

## Owned Assets

- **Client Scripts (6):** `client/js/core/FeatureRegistry.js`, `client/js/core/FeatureTypeRegistry.js`, `client/js/core/GeoJSONEngine.js`, `client/js/overlays/FeatureOverlayLayer.js`, `client/js/ui/LayersPanel.js`, `client/js/core/FeatureManager.js`
- **Stylesheets (1):** `client/css/modules/07-drawers.css`
- **HTML Partials (1):** `client/partials/05-modal-vector-style.html`
- **Host ExtendScript (4):** `host/modules/vector/vectorPathBuilder.jsx`, `host/modules/vector/vectorStyleEngine.jsx`, `host/modules/vector/vectorRigTimeline.jsx`, `host/modules/vectorHost.jsx`
- **Bridge Commands (6):** `vector.import`, `feature.list`, `feature.normalizeControls`, `feature.visibility`, `feature.updateStyle`, `feature.delete`
- **Network Capabilities:** fetch=none | xhr=none

## Architectural Guardrails

- Every file added to or removed from this system MUST be updated in `system.manifest.json`, then run `npm run assemble` to sync `config/systems.registry.json` and `client/index.html`.
- Never import or reference globals from peer Ring 2 systems (`B-01`). Use `app.systemContext` and `FeatureTypeRegistry` instead.
- Keep every new file `<= 900` lines (`B-05`) and use independent `if (module.exports)` + `if (window)` exports inside IIFEs (`B-06`).
