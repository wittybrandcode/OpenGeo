# 02-tile-pipeline — Unified Tile Pipeline & 4K MegaTile Engine

- **Ring:** Ring 1 — Core Engine & Extension Points
- **Depends On:** `00-platform-kernel`, `01-map-viewport`
- **CSS Prefix:** `download-`
- **Isolated Test Command:** `npm run test:system -- tile-pipeline`

## Owned Assets

- **Client Scripts (16):** `client/js/tiles/TileAddress.js`, `client/js/tiles/PlacementExpander.js`, `client/js/tiles/CoverageContract.js`, `client/js/tiles/CachePolicy.js`, `client/js/tiles/CoveragePlanner.js`, `client/js/tiles/MemoryCache.js`, `client/js/tiles/TileTransport.js`, `client/js/tiles/TileDownloader.js`, `client/js/tiles/TileManager.js`, `client/js/engine/pipeline/EngineSyncBridge.js`, `client/js/engine/pipeline/TilePipelineSession.js`, `client/js/engine/OpenGeoEngine.js`, `client/js/engine/DownloadSession.js`, `client/js/engine/MegaTileArtifactStore.js`, `client/js/engine/MegaTileStitcher.js`, `client/js/engine/TilePlanner.js`
- **Stylesheets (1):** `client/css/modules/11-download-hud.css`
- **HTML Partials (0):** _None_
- **Host ExtendScript (1):** `host/modules/compositionTiles.jsx`
- **Bridge Commands (0):** _None_
- **Network Capabilities:** fetch=none | xhr=`client/js/tiles/TileTransport.js`

## Architectural Guardrails

- Every file added to or removed from this system MUST be updated in `system.manifest.json`, then run `npm run assemble` to sync `config/systems.registry.json` and `client/index.html`.
- Never import or reference globals from peer Ring 2 systems (`B-01`). Use `app.systemContext` and `FeatureTypeRegistry` instead.
- Keep every new file `<= 900` lines (`B-05`) and use independent `if (module.exports)` + `if (window)` exports inside IIFEs (`B-06`).
