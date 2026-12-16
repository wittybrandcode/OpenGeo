# 10-route-arc-studio — Route Arc Studio (3D Geodesic Flight Arcs)

- **Ring:** Ring 2 — Independent Feature Studio
- **Depends On:** `00-platform-kernel`, `01-map-viewport`, `07-feature-registry`
- **CSS Prefix:** `route-`
- **DOM Root ID:** `#route-arc-modal`
- **Isolated Test Command:** `npm run test:system -- route-arc-studio`

## Owned Assets

- **Client Scripts (5):** `client/js/core/geometry/GeoRouteMath.js`, `client/js/ui/route-studio/RouteDomBinder.js`, `client/js/ui/route-studio/RouteManagerView.js`, `client/js/ui/route-studio/RouteCanvasRenderer.js`, `client/js/ui/RouteArcModal.js`
- **Stylesheets (1):** `client/css/modules/15-route-modal.css`
- **HTML Partials (1):** `client/partials/06-modal-route-arc-studio.html`
- **Host ExtendScript (2):** `host/modules/route/routeEndpointsHost.jsx`, `host/modules/route/routeRigHost.jsx`
- **Bridge Commands (4):** `route.patchLive`, `route.select`, `route.stagger`, `route.flyCamera`
- **Network Capabilities:** fetch=none | xhr=none

## Architectural Guardrails

- Every file added to or removed from this system MUST be updated in `system.manifest.json`, then run `npm run assemble` to sync `config/systems.registry.json` and `client/index.html`.
- Never import or reference globals from peer Ring 2 systems (`B-01`). Use `app.systemContext` and `FeatureTypeRegistry` instead.
- Keep every new file `<= 900` lines (`B-05`) and use independent `if (module.exports)` + `if (window)` exports inside IIFEs (`B-06`).
