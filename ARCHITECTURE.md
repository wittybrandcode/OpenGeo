# OpenGeo — System Architecture & AI Developer Blueprint

> **Version:** `1.0.0` · **Platform:** Adobe After Effects `2021 (18.4)` – `2026+` (`CEP 11+ / 12+`) · **License:** MIT  
> **Audience:** Human software engineers and AI coding agents extending, auditing, or maintaining OpenGeo.

OpenGeo is a free, open-source, studio-grade geospatial and map animation engine for Adobe After Effects. It runs inside Adobe's **Common Extensibility Platform (CEP)** as a Chromium + Node.js (`--enable-nodejs`) client panel communicating over a deterministic JSON-RPC protocol (**Bridge Protocol v2**) with a modular **ExtendScript (ES3)** host engine inside After Effects.

This document is the single authoritative architectural blueprint for the repository. **Every AI agent and contributor should read Sections 3, 4, 6, and 8 before modifying code.**

---

## 1. Executive Summary & Architectural Principles

OpenGeo is deliberately built with **zero frontend runtime frameworks** (no React/Webpack/TypeScript bundler). Every browser module is clean, vanilla ES6+ JavaScript loaded in deterministic topological order, and every After Effects host module is strict ES3 ExtendScript.

### Core Design Pillars
1. **Strict Vertical System Isolation (3-Ring Architecture):** The codebase is partitioned into **13 self-contained systems** across 3 rings (`Ring 0`, `Ring 1`, `Ring 2`), mechanically enforced by `scripts/audit-boundaries.js` (`B-01` .. `B-08`).
2. **Single Source of Truth & Deterministic Assembly:** `systems/*/system.manifest.json` drives `config/systems.registry.json`, `client/index.html`, `host/index.jsx`, and security audits via `npm run assemble`.
3. **Non-Destructive Live Editing:** Color, text, style, theme, and label updates inject directly into After Effects layers via coalesced live patchers (`LivePropertyPatcher`, `theme.*`, `label.applyCategory`) without rebuilding geometry.
4. **Broadcast-Grade Cartographic Consistency:** A centralized **Pro Theme Engine v2** (`OpenGeo Theme Controller` Null + WCAG 2.1 + Rec.709 Safe) and **Centralized Label & Callout Engine** (5 independent categories × 7 dynamic `sourceRectAtTime` plates × 6 `IN/OUT` marker motions + native Arabic RTL/LTR) ensure visual cohesion across every map system.
5. **Automated Zero-Regression Release Gate:** `npm run verify:release` executes `24` QA test suites (`47` deep regression specs), boundary/security/event/performance/supply-chain audits, ExtendScript syntax checks, package verification, and SHA-256 baseline verification across `623+` files.

### Codebase Snapshot (`v1.0.0`)
| Dimension | Verified Count |
| :--- | :--- |
| Vertical Systems (`systems/*`) | **13** (`1` Ring-0, `6` Ring-1, `6` Ring-2 isolated) |
| Client Scripts / Modular CSS / HTML Partials | **124** scripts · **21** CSS modules · **10** HTML partials |
| After Effects Host Modules (`host/modules/**`) | **23** ExtendScript `.jsx` modules |
| Bridge Protocol v2 Commands | **38** uniquely owned commands |
| Master QA Suites / Regression Specs | **24** suites · **47** post-audit regression tests |

---

## 2. High-Level Runtime Topology

```mermaid
flowchart LR
  subgraph CEP["Adobe CEP Panel (Chromium + Node.js --enable-nodejs)"]
    direction TB
    R2["Ring 2: Isolated Feature Studios\n(GeoJSON | Route Arc | Ground Path | Spatial Pins | Search Atlas | Settings)"]
    R1["Ring 1: Core Engine & Registries\n(Map Viewport | Tile Pipeline & Workers | AE Sync | Finalize FSM | Project Maps | Feature Registry)"]
    R0["Ring 0: Platform Kernel\n(SystemContext | EventBus | AEBridge | LivePropertyPatcher | StudioWorkspace | Theme Studio | Label Studio)"]
    R2 --> R1
    R2 --> R0
    R1 --> R0
  end

  subgraph Bridge["Bridge Protocol v2 (JSON-RPC + Payload File Handoff)"]
    B["AEBridge.invoke()  <-->  opengeoDispatch()"]
  end

  subgraph AE["Adobe After Effects Host (ExtendScript ES3)"]
    direction TB
    DISP["host/modules/bridgeDispatcher.jsx\n(38 registered handlers)"]
    HOST["Domain Host Modules\n(compBuilder | cameraSync | vectorHost | route/* | path/* | spatialPinHost | themeControllerHost | labelEngineHost)"]
    COMP["After Effects Composition Rig\n(OpenGeo Camera | OpenGeo Controller | MapPivot | OpenGeo Theme Controller | Map Layer | 3D Vector/Route/Path/Pin/Label Layers)"]
    DISP --> HOST --> COMP
  end

  R0 <--> B <--> DISP
```

### Key Runtime Separation
- **Chromium Renderer (Client):** Handles map tile rendering (Canvas 2D), Web Worker MegaTile stitching (`1024px`/`2048px`), interactive studio canvases, GeoJSON/OSRM/GPX parsing, WCAG/Rec.709 color math, and UI state.
- **Node.js Runtime inside CEP (`NodeRuntime.js`):** Handles disk tile caching (`%LOCALAPPDATA%/OpenGeo/cache`), portable `OpenGeo_Assets` writes beside `.aep` projects, chunked vector data streaming, and temporary JSON payload files for large `composition.build` / `vector.import` calls.
- **After Effects ExtendScript Engine (`host/`):** Runs synchronously inside AE's single-threaded ES3 scripting host. All mutations are wrapped in `withUndoGroup(...)`, use localized `matchName` lookups (`opengeoProp` / `opengeoTransformProp`), and tag layers with structured `opengeo:*` metadata comments.

---

## 3. Repository Directory Map & Source-of-Truth Rules

```text
OpenGeo/
├── CSXS/                        # Adobe CEP manifest.xml & extension.properties (Version locked: 1.0.0)
├── config/
│   ├── systems.registry.json    # GENERATED by `npm run assemble` from systems/*/system.manifest.json
│   └── BASELINE_MANIFEST.json   # SHA-256 integrity manifest (recorded via `npm run baseline:record`)
├── systems/                     # 13 vertical system manifests, handbooks (README.md), & isolation tests
│   ├── 00-platform-kernel/
│   ├── 01-map-viewport/ ... 12-settings-providers/
├── client/
│   ├── index.template.html      # SOURCE OF TRUTH template (tokens replaced by assembler)
│   ├── index.html               # GENERATED — NEVER edit directly! Run `npm run assemble`
│   ├── partials/                # 10 modular HTML partials (01-app-shell.html .. 10-modal-label-studio.html)
│   ├── css/
│   │   ├── style.css            # Master @import aggregator
│   │   └── modules/             # 21 modular CSS files (01-tokens.css .. 19-label-studio.css)
│   ├── js/
│   │   ├── app.js               # Main OpenGeoApp bootstrap & lifecycle wiring
│   │   ├── config.js            # Version, defaults, tile providers, security constants
│   │   ├── events/              # EventBus.js & EventContracts.js
│   │   ├── core/                # Kernel services, geometry math, Theme & Label engines, FeatureManager, SyncManager
│   │   ├── engine/              # TileManager, DownloadSession, MegaTileStitcher + Web Worker
│   │   ├── map/                 # Viewport, ViewportTransform, MercatorProjection, MapRenderer, InputHandler
│   │   ├── ae/                  # AESyncEngine, MetadataManager, SpatialPin
│   │   ├── overlays/            # FeatureOverlayLayer, SceneContextRenderer, GeoJSONLayer, VectorPreviewLayer
│   │   └── ui/                  # Modals, Studios (geojson-studio/, route-studio/, path-studio/, pin-studio/), Panels
│   ├── assets/                  # Icons, logos, & compressed runtime Natural Earth vector data
│   └── lib/                     # Vendored libraries (CSInterface.js, lucide.min.js, turf.min.js)
├── host/
│   ├── index.jsx                # Master #include loader (verified against manifests)
│   └── modules/                 # 23 ES3 ExtendScript modules (core, vector/, route/, path/, theme, label)
├── scripts/                     # Assembler, boundary auditor, build pipeline, 24 QA suites, ZXP packager
├── docs/                        # Supplementary architecture guides & CI notes
├── ARCHITECTURE.md              # THIS FILE — Authoritative system & AI developer blueprint
└── README.md                    # End-user overview & installation guide
```

> **CRITICAL RULE FOR GENERATED FILES:**
> - **NEVER** manually edit `client/index.html` or `config/systems.registry.json`.
> - Edit `systems/<id>/system.manifest.json`, `client/partials/*.html`, or `client/index.template.html`, then run **`npm run assemble`**.

---

## 4. The 3-Ring Vertical Systems Architecture (All 13 Systems)

OpenGeo enforces a strict unidirectional dependency hierarchy:
- **Ring 0 (`00-platform-kernel`):** Zero domain knowledge. Infrastructure, EventBus, Bridge, Theme Studio, Label Studio, Unified Workspace shell, and `SystemContext` facade.
- **Ring 1 (Core Engine & Extension Points):** May depend on Ring 0 and lower Ring 1 systems. Provides viewport math, tile pipeline, AE sync, finalize FSM, project browser, and the polymorphic `FeatureRegistry`.
- **Ring 2 (Isolated Feature Studios & Add-ons):** May depend **ONLY** on Ring 0 and Ring 1. **ZERO peer coupling between Ring 2 systems (`B-01`).** Cross-studio awareness happens strictly through Ring 0/1 facades (`SystemContext.scene`, `SystemContext.workspace`, `FeatureRegistry`, `EventBus`).

| System ID | Ring | Name | Depends On | Bridge Commands Owned | CSS Prefix |
| :--- | :---: | :--- | :--- | :--- | :--- |
| `00-platform-kernel` | **0** | Platform Kernel & Shared UI Primitives | — | `project.getState`, `theme.syncController`, `theme.applyMapGrade`, `theme.readController`, `label.applyCategory` | `og-` |
| `01-map-viewport` | **1** | Map Viewport, 3D Camera & Projection Engine | `00` | — | `map-` |
| `02-tile-pipeline` | **1** | Unified Tile Pipeline & 4K MegaTile Engine | `00`, `01` | — | `dl-` |
| `03-ae-sync` | **1** | After Effects Live Sync, Metadata & Comp Rig | `00`, `01`, `02` | `camera.getActive`, `camera.update`, `metadata.get`, `metadata.set`, `composition.build`, `composition.prepare`, `composition.commit`, `composition.rollback`, `composition.getRevision`, `keyframe.add`, `keyframe.clear` | `sync-` |
| `04-finalize-render` | **1** | 4K Finalize Transaction & Timeline Scanner | `00`, `01`, `02`, `03` | `trajectory.scan`, `trajectory.syncEasing` | `fin-` |
| `05-project-maps` | **1** | Project Maps Browser & Thumbnail Pipeline | `00`, `01`, `03` | `project.listOpenGeoMaps`, `project.openOpenGeoMap`, `project.prepareOpenGeoMapThumbnail`, `project.duplicateMap` | `pm-` |
| `07-feature-registry` | **1** | Feature Registry, Overlay Bus, Layers & Vector Core | `00`, `01`, `03` | `vector.import`, `feature.list`, `feature.normalizeControls`, `feature.visibility`, `feature.updateStyle`, `feature.delete` | `fl-` |
| `06-search-atlas` | **2** | Place Search, Geo Parser & Country Atlas | `00`, `01`, `07` | — | `search-` |
| `08-spatial-pins` | **2** | 3D Spatial Pins System | `00`, `01`, `07` | `pin.add`, `pin.patchLive` | `pin-` |
| `09-geojson-studio` | **2** | GeoJSON Import Studio & Choropleth Engine | `00`, `01`, `07` | — | `geojson-` |
| `10-route-arc-studio` | **2** | Route Arc Studio (3D Geodesic Flight Arcs) | `00`, `01`, `07` | `route.patchLive`, `route.select`, `route.stagger`, `route.flyCamera` | `route-` |
| `11-path-studio` | **2** | Ground Path & Vehicle Studio (Bézier, OSRM) | `00`, `01`, `07` | `path.patchLive`, `path.select`, `path.stagger`, `path.flyCamera` | `ps-` |
| `12-settings-providers` | **2** | Settings, Tile Providers & Encrypted API Vault | `00`, `02` | — | `settings-` |

Each system also owns its own vertical handbook and isolation test under `systems/<id>/README.md` and `systems/<id>/tests/*.isolation.test.js`, runnable individually via:
```bash
npm run test:system -- 10-route-arc-studio
```

---

## 5. Deep-Dive Into Core Subsystems

### 5.1 Unified Studio Workspace & Cross-Studio Context
All four creative studios (`GeoJSON`, `Route Arc`, `Ground Path`, `Spatial Pins`) share a single tabbed workspace orchestrated by Ring 0 without violating Ring 2 isolation:
- **`StudioWorkspaceController.js`:** Registers tabs dynamically (`registerTab`), renders the unified top tab strip with live per-system feature counts, performs zero-flicker camera handoff (`centerLat`, `centerLng`, `zoom`) when switching tabs, supports **`Alt+Double-Click`** cross-studio feature jumping (`jumpToFeature`), and hosts direct triggers for **Theme Studio**, **Label Studio** (context-aware to the open studio's label category), and **Live Sync**.
- **`SceneContextRenderer.js` & `SceneRefsPopover.js`:** Renders ghosted reference backdrops of all existing composition features (Regions, Routes, Paths, Pins) inside every studio's map canvas, exposing universal magnetic snapping (`findSnapNode`) and hit-testing (`hitTestFeature`).
- **`LivePropertyPatcher.js`:** Coalescing async queue that patches color, stroke, opacity, text, and geometry tweaks directly into AE (`pin.patchLive`, `route.patchLive`, `path.patchLive`, `feature.updateStyle`) without rebuilding layers.
- **`StudioBusyOverlay.js`:** Full-modal non-interactive progress curtain shown during heavy `Apply` operations so the user cannot trigger racing bridge calls.
- **`SystemContext.js`:** Frozen Ring-0 dependency-injection facade exposing `.events`, `.bridge`, `.registry`, `.features`, `.scene`, `.workspace`, `.livePatch`, `.busy`, `.palette`, and `.labels` so Ring 2 systems never reach into private `app._*` fields.

### 5.2 After Effects Composition Rig & Coordinate Mathematics
Understanding OpenGeo's dual coordinate system is **essential** when touching camera, vector, route, path, or pin math:

| Space | Width | Used By | Conversion Formula |
| :--- | :---: | :--- | :--- |
| **Mercator World Space** | `262,144 px` (`256 × 2^10`) | Client math (`MercatorMath`, `GeoRouteMath`, `GeoPathMath`) | `x = (lng + 180) / 360 * 262144` |
| **AE Map Local Space** | `8,192 px` (`262144 / 32`) | AE Shape Layers, `Map` precomp, 3D Arch local geometry | `x_ae = x_world / 32` |
| **Map Scale Factor** | `3.125 * 2^zoom` % | AE `Map` layer scale expression | Compensates `8192` layer to exact screen zoom |

- **Rig Hierarchy inside AE:**
  1. `OpenGeo Controller` (`opengeo:controller`): Stores `Latitude`, `Longitude`, `Zoom`, `Pitch`, `Bearing`, `Map Scale` sliders.
  2. `MapPivot` (`opengeo:pivot`): 3D Null controlling 3D tilt (`X Rotation = -Pitch`) and compass rotation (`Z Rotation = -Bearing`).
  3. `OpenGeo Camera`: Linked to `MapPivot` with automatic 3D frustum overscan calculation (`FrustumMath.js`) preventing black void edges during tilted flyovers.
  4. `OpenGeo Theme Controller` (`opengeo:theme_controller`): Master Null holding all 9 semantic color controls + Style DNA sliders + Map Grade sliders (expression-linked to `ADBE Color Balance (HLS)` and `ADBE Tint` on the Map layer).
- **4K Finalize Transaction (`04-finalize-render`):** Scans all camera keyframes along the timeline (`trajectory.scan`), computes minimal tile coverage per zoom level, stitches `1024px`/`2048px` MegaTiles off-thread in a Web Worker, and executes a 2-phase commit (`composition.prepare` → `composition.commit` or `composition.rollback` on failure) controlled by `FinalizeStateMachine.js`.

### 5.3 Bridge Protocol v2 (`AEBridge.js` ↔ `bridgeDispatcher.jsx`)
Every CEP-to-AE call uses a versioned JSON envelope (`protocolVersion: "2.0.0"`, `requestId`, `command`, `args`).
- **Large Payload Handoff:** Commands with large geometry (`composition.build`, `composition.prepare`, `vector.import`) write JSON to a temp file and invoke `AEBridge.invokeWithPayloadFile(...)` to bypass `evalScript` string-length limits.
- **Complete 38-Command Registry:**
  - **Project (`5`):** `project.getState`, `project.listOpenGeoMaps`, `project.openOpenGeoMap`, `project.prepareOpenGeoMapThumbnail`, `project.duplicateMap`
  - **Camera & Keyframes (`4`):** `camera.getActive`, `camera.update`, `keyframe.add`, `keyframe.clear`
  - **Metadata (`2`):** `metadata.get`, `metadata.set`
  - **Composition & Finalize (`7`):** `composition.build`, `composition.prepare`, `composition.commit`, `composition.rollback`, `composition.getRevision`, `trajectory.scan`, `trajectory.syncEasing`
  - **Features & Vector Core (`6`):** `vector.import`, `feature.list`, `feature.normalizeControls`, `feature.visibility`, `feature.updateStyle`, `feature.delete`
  - **Spatial Pins (`2`):** `pin.add`, `pin.patchLive`
  - **Route Arcs (`4`):** `route.patchLive`, `route.select`, `route.stagger`, `route.flyCamera`
  - **Ground Paths (`4`):** `path.patchLive`, `path.select`, `path.stagger`, `path.flyCamera`
  - **Theme Engine (`3`):** `theme.syncController`, `theme.applyMapGrade`, `theme.readController`
  - **Label Engine (`1`):** `label.applyCategory`

### 5.4 Pro Color & Theme Engine v2
- **Files:** `ColorHarmonyEngine.js`, `ColorPaletteCatalog.js` (`format: 2`), `ColorPaletteService.js`, `ColorPaletteModal.js`, `host/modules/themeControllerHost.jsx`.
- **12 Curated Templates** across 5 editorial categories (`broadcast`, `documentary`, `editorial`, `tactical`, `cinema`), each defining:
  - `9` Semantic Tokens (`primary`, `secondary`, `origin`, `destination`, `waypoint`, `actor`, `stroke`, `plateBg`, `plateText`)
  - `8` Categorical Swatches + `5`-stop Choropleth Ramp (`+ noData`)
  - `styleDna` (region fill opacity, stroke width, route width, callout radius, glow, dark casing)
  - `mapStyle` (recommended basemap + AE Map Grade HLS/Tint parameters)
- **Color Science (`ColorHarmonyEngine.js`):** Exact WCAG 2.1 contrast ratio calculation with true `0.1791` luminance crossover in `autoFixContrast`, Rec.709 Broadcast Safe legal luma/chroma clamping (`[16..235]`), 6 harmony generators, and Dark ↔ Light inversion.
- **Per-Layer Color Lock:** `FeatureRegistry.setColorLocked(id, bool)` and the lock toggle in `LayersPanel.js` protect hero features from batch re-theming and batch label updates.

### 5.5 Centralized Label & Callout Engine
- **Files:** `LabelStyleCatalog.js`, `LabelStyleService.js`, `LabelStudioModal.js`, `host/modules/labelEngineHost.jsx`.
- **5 Independent Categories:**
  1. `region` — Countries, Continents & GeoJSON polygons (`vectorHost.jsx`)
  2. `location` — Spatial Pins (`spatialPinHost.jsx`)
  3. `routeEndpoint` — Route Arc Origin/Destination (`routeEndpointsHost.jsx`)
  4. `pathStop` — Ground Path Stops & Checkpoints (`pathStopsHost.jsx`)
  5. `routeHud` — Live Distance Counter & Route Info Badge (`vectorRigTimeline.jsx`)
- **7 Dynamic AE Vector Plate Shapes** (all powered by live `parent.sourceRectAtTime(time, false)`): `none`, `box`, `accent-bar` (native Arabic RTL right-side / LTR left-side auto-placement), `pointer`, `leader-elbow` (angled elbow + anchor dot + `ADBE Vector Filter - Trim`), `underline-tag`, `hud-brackets`.
- **6 Marker-Driven Motion Presets (`IN`/`OUT`):** `none`, `fade`, `pop`, `slide-up`, `wipe-box`, `leader-draw`.
- **Live Re-styling:** `label.applyCategory` classifies existing text layers by structured `opengeo:*` comment tags, removes previous companion `*_bg` plates without duplication, rebuilds the new dynamic vector plate, and skips locked feature IDs.

### 5.6 Persistence, Storage & Migration Architecture
- **Portable Project Assets (`StoragePathService.js`):** Exported tiles and MegaTiles live in `OpenGeo_Assets/` beside the saved `.aep` file (never inside the extension installation folder or system temp!).
- **Local Download Cache:** Stored in OS user app data (`%LOCALAPPDATA%/OpenGeo/cache` on Windows, `~/Library/Application Support/OpenGeo/cache` on macOS) with async LRU eviction.
- **Metadata & Sidecar Recovery (`MetadataManager.js`, `VersionMigrations.js`, `OperationSnapshot.js`):** Persists camera state, tile source, features, `colorPalette`, and `labelProfiles` across AE sessions and upgrades older schema payloads non-destructively.

---

## 6. Non-Negotiable Guardrails & Engineering Rules (CRITICAL FOR AI AGENTS)

Violation of **any** rule below will fail `npm run audit:boundaries`, `npm run audit:security`, `npm run test:all`, or `npm run verify:release`.

### 6.1 Automated Boundary Rules (`scripts/audit-boundaries.js`)
| Code | Rule | Enforcement |
| :---: | :--- | :--- |
| **B-01** | **Zero Ring-2 Peer Coupling:** No Ring-2 script may reference any global owned by another Ring-2 system. | Hard fail (`0` exceptions) |
| **B-02** | **No New Private `app._*` Reach-Through:** Use public methods or `SystemContext` facades outside the shrinking legacy allowlist. | Hard fail |
| **B-03** | **Strict 4-Way Studio CSS Namespace Isolation:** `08-spatial-pins` (`.pin-*`), `09-geojson-studio` (`.geojson-*`), `10-route-arc-studio` (`.route-*`), `11-path-studio` (`.ps-*`) must never cross-reference each other's class prefixes; shared chrome uses `.og-studio-*`. | Hard fail |
| **B-04** | **Unique Bridge Command Ownership:** Every command in `bridgeDispatcher.jsx` must be owned by exactly one system manifest. | Hard fail |
| **B-05** | **File-Size Ceiling:** Every new file MUST be **`<= 900` lines**. Legacy ceilings in `systems.registry.json` may only shrink, never grow. | Hard fail |
| **B-06** | **CEP `--enable-nodejs` Dual-Export Guard:** Because both `module.exports` AND `window` exist simultaneously in CEP, **NEVER** write `else if (typeof window !== 'undefined')` after `if (typeof module !== 'undefined')`. Always use two independent `if` blocks! | Hard fail |
| **B-07** | **Deterministic Assembly Parity:** `client/index.html`, `config/systems.registry.json`, and `host/index.jsx` must match `systems/*/system.manifest.json`. | Hard fail |
| **B-08** | **Vertical Manifest Parity:** Every system folder must have a valid `system.manifest.json`, `README.md`, and isolation test. | Hard fail |

```javascript
// ✅ CORRECT (B-06 Dual-Export Pattern for CEP --enable-nodejs)
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { MyService };
}
if (typeof window !== 'undefined') {
  window.MyService = MyService;
}
```

### 6.2 Client Security, UI & UX Invariants
1. **Zero `innerHTML` / `outerHTML` / `eval` / `new Function`:** Build all dynamic DOM nodes with `document.createElement`, `textContent`, and `setAttribute` (enforced by `scripts/security-audit.js`).
2. **Tooltips on Every Button:** Every `<button>` in every HTML partial MUST include a meaningful `title="..."` attribute (enforced by `scripts/tests/ui/tooltip-manager.test.js`).
3. **Adobe-Native Flat Design System:** Use `0px` crisp corners, `#1b1d22` / `#16181d` dark surfaces, `#2d313a` hairlines, `#1473e6` Adobe accent blue, and `.og-studio-slider` for range inputs.
4. **Z-Index Hierarchy:** Feature Studios sit at `z-index: 2000`; Overlay Studios (`Theme Studio`, `Label Studio`) sit at **`z-index: 2150`**; Confirmation Dialogs at `2200`; Toasts at `2300`.
5. **Layered Escape Key Handling:** Overlay modals above Feature Studios MUST register `keydown` in the **capture phase (`true`)** and call `e.stopImmediatePropagation()` when closing on `Escape` so the underlying Feature Studio stays open.
6. **Memory Hygiene:** Every modal/controller must implement `dispose()` removing DOM listeners, event subscriptions, timers, and `requestAnimationFrame` handles.

### 6.3 After Effects ExtendScript (`.jsx`) Strict Rules
1. **Strict ES3 Syntax Only:** Use `var` and `function`. **NO** `const`, `let`, arrow functions, template literals, `Object.keys`, `Array.prototype.map/filter/forEach`, or trailing commas.
2. **Pure ASCII Only (`<= 0x7F`):** Never put non-ASCII characters (emojis, em-dashes, Arabic literals) directly in `.jsx` source files (use Unicode escapes `\u0600` if needed).
3. **`P0-02` Static Audit Guard:** **NEVER** name a layer variable `l` or `shp` and access `.comment` (regex `/\b(?:l|shp)\.comment\b/` rejects it). Use descriptive names like `layer.comment` or `cand.comment`.
4. **Localized After Effects Compatibility:** Never rely solely on English property display names for AE built-in properties. Always use `opengeoProp(layer, 'ADBE MatchName', 'English Fallback')` and `opengeoTransformProp(...)`.
5. **Cross-Realm Array Checks:** Use `arr && typeof arr.length === 'number'` instead of `arr instanceof Array` (ensures compatibility across both ExtendScript and Node `vm` test sandboxes).
6. **Keyframe-Safe Writes:** Never call `.setValue()` blindly on a property that may already be animated (`numKeys > 0`); use `.setValueAtTime(comp.time, val)` when `numKeys > 0`.
7. **Always Wrap Mutations in `withUndoGroup('OpenGeo: ...', fn)`** so a single `Ctrl+Z` cleanly undoes any OpenGeo operation inside After Effects.

---

## 7. AI Developer Cookbooks (How to Extend OpenGeo Safely)

### Recipe A: Adding a New Ring 2 Feature Studio
1. Create `systems/13-my-feature/` containing `system.manifest.json` (`ring: 2`, `dependsOn: ["00-platform-kernel", "01-map-viewport", "07-feature-registry"]`, unique `cssPrefix`), `README.md`, and `tests/my-feature.isolation.test.js`.
2. Add your HTML partial in `client/partials/`, CSS module in `client/css/modules/` (imported in `client/css/style.css`), and JS modules in `client/js/` (each `<= 900` lines, using the B-06 dual-export pattern).
3. Register your tab with `systemContext.workspace.registerTab(...)` and render cross-studio context via `systemContext.scene.renderBackdrop(...)`.
4. Subscribe to `systemContext.palette` and `systemContext.labels` instead of hardcoding colors or callout plates.
5. Add a reference to the new partial/scripts in `client/index.template.html` and run `npm run assemble && npm run audit:boundaries`.

### Recipe B: Adding a New Bridge Protocol v2 Command
1. Implement the ES3 handler function in the owning system's `host/modules/*.jsx` file (or a new module `#include`d in `host/index.jsx`).
2. Register the command in `host/modules/bridgeDispatcher.jsx` (`opengeoBridgeHandlers['domain.action'] = { kind: 'json', run: ... }`).
3. Declare `'domain.action'` inside the owning system's `systems/<id>/system.manifest.json` → `host.commands` (must be unique across all 13 systems — `B-04`).
4. Call it from the client via `app.aeBridge.invoke('domain.action', args)` (or `invokeWithPayloadFile` for large payloads).
5. Add a Node `vm` unit/regression test verifying the `.jsx` handler in `scripts/tests/regression/post-audit-remediation.test.js`.

### Recipe C: Adding a New Theme Template or Label Plate Shape
- **New Theme Template:** Add a Schema v2 entry in `ColorPaletteCatalog.js` (with `tokens`, `categorical`, `choropleth`, `styleDna`, `mapStyle`) and a matching curated label pairing in `LabelStyleCatalog.js` (`THEME_PAIRINGS`).
- **New Label Plate Shape:**
  1. Add the plate ID & metadata to `LabelStyleCatalog.js` (`PLATE_STYLES`).
  2. Implement its dynamic `sourceRectAtTime` vector geometry inside `opengeoLabelBuildPlateGeometry(...)` in `host/modules/labelEngineHost.jsx`.
  3. Add its thumbnail and animated canvas renderer in `LabelStudioModal.js` (`_drawPlateThumbs` & `_drawPreview`).
  4. Extend Regression Test `#47` in `scripts/tests/regression/post-audit-remediation.test.js`.

### Recipe D: Editing Partials, Styles, or System Manifests
Never edit `client/index.html` directly. Always follow this exact loop:
```powershell
npm run assemble
npm run audit:boundaries
npm run build
npm run baseline:record
npm run verify:release
```

---

## 8. Build, Audit & Release Verification Pipeline

> **Windows PowerShell 5.1 Note:** Avoid `&&` chaining in PowerShell 5.1; use `; if ($LASTEXITCODE -eq 0) { ... }`.

| Command | Purpose |
| :--- | :--- |
| `npm run assemble` | Regenerates `config/systems.registry.json` & `client/index.html` from manifests + partials |
| `npm run audit:boundaries` | Enforces all `B-01 .. B-08` isolation, CSS namespace, line-ceiling & dual-export rules |
| `npm run test:system -- <id>` | Runs a single system's vertical isolation test suite |
| `npm run test:all` | Runs all `24` QA suites (`47` deep regression specs included) |
| `npm run build` | Compiles HTML, stages production package in `release/stage`, compresses vector JSON (-65.5%) |
| `npm run baseline:record` | Updates `config/BASELINE_MANIFEST.json` SHA-256 checksums after verified changes |
| `npm run verify:release` | **Master Gate:** runs HTML/assembly/boundary/data/geometry/24 QA suites/security/compat/event/perf/supply-chain/build/package/syntax/baseline checks |
| `npm run package:zxp` | Runs `verify:release` and builds distributable `.zxp` archive |

### Mandatory Pre-Commit Checklist
Before committing any change, **`npm run verify:release` MUST exit with code `0`** (`[OpenGeo] Release verification passed.`) and version parity (`package.json`, `CSXS/manifest.xml`, `CSXS/extension.properties`, `client/js/config.js`) must remain intact.

---

## 9. High-Leverage Roadmap for Future Evolution

Future developers and AI agents can build cleanly on OpenGeo's Ring 0/1/2 foundation without architectural rewrites:

1. **Custom Vector Pin Icon Library (`08-spatial-pins`):** Expand `spatialPinHost.jsx` with selectable broadcast vector shapes (Airport, Port, Capital Star, Building, Radar, Alert Diamond, Custom SVG Path) inheriting Theme Studio colors and Label Studio `location` plates.
2. **Vector Tile (MVT / MapLibre-style) Renderer (`02-tile-pipeline`):** Add optional client-side PBF vector tile rendering for razor-sharp roads, water, and borders at any zoom level with live Theme Studio color injection.
3. **3D Terrain / DEM Elevation Relief (`01-map-viewport` + `03-ae-sync`):** Fetch Terrarium/Mapbox RGB elevation tiles to generate displacement maps and true 3D altitude profiles for Route Arcs and Ground Paths.
4. **Full Project Style Presets (`.opengeo-preset`):** Bundle `Theme Studio` palette + `Label Studio` 5-category profiles + basemap + camera easing into a single shareable newsroom/studio brand preset file.
5. **Multi-Language UI Localization (i18n):** Externalize UI strings in `00-platform-kernel` to support English, Arabic (RTL UI layout), French, and Spanish panels natively.
6. **Timeline Keyframe & Animation Curve Studio (`04-finalize-render`):** Interactive visual Bézier speed-graph editor inside the panel synced with `trajectory.syncEasing` and multi-feature `stagger` choreography.
