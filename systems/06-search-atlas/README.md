# 06-search-atlas — Place Search, Universal Geo Parser & Vector Country Atlas

- **Ring:** Ring 2 — Independent Feature Studio
- **Depends On:** `00-platform-kernel`, `01-map-viewport`, `07-feature-registry`
- **CSS Prefix:** `search-`
- **Isolated Test Command:** `npm run test:system -- search-atlas`

## Owned Assets

- **Client Scripts (12):** `client/js/overlays/VectorPreviewLayer.js`, `client/js/overlays/MarkerLayer.js`, `client/js/overlays/CountryHighlightLayer.js`, `client/js/core/GeographyIdentityResolver.js`, `client/js/map/UniversalGeoParser.js`, `client/js/ui/SearchPanel.js`, `client/js/core/repository/ChunkedFileReader.js`, `client/js/core/repository/GeometryMemoryCache.js`, `client/js/core/GeoDataRepository.js`, `client/js/core/OsmBoundaryService.js`, `client/js/core/CartographyPolicy.js`, `client/js/core/VectorMapManager.js`
- **Stylesheets (1):** `client/css/modules/05-search.css`
- **HTML Partials (0):** _None_
- **Host ExtendScript (0):** _None_
- **Bridge Commands (0):** _None_
- **Network Capabilities:** fetch=`client/js/map/UniversalGeoParser.js` | xhr=`client/js/ui/SearchPanel.js`

## Architectural Guardrails

- Every file added to or removed from this system MUST be updated in `system.manifest.json`, then run `npm run assemble` to sync `config/systems.registry.json` and `client/index.html`.
- Never import or reference globals from peer Ring 2 systems (`B-01`). Use `app.systemContext` and `FeatureTypeRegistry` instead.
- Keep every new file `<= 900` lines (`B-05`) and use independent `if (module.exports)` + `if (window)` exports inside IIFEs (`B-06`).
