# OpenGeo — System Architecture & AI Developer Technical Specification

> **Version:** `1.0.0` · **Host:** Adobe After Effects `2021 (18.4)` – `2026+` (`CEP 11+ / 12+`, `CSXS 11.0`) · **License:** MIT  
> **Scope:** Exhaustive ground-truth architectural specification for human engineers and AI coding agents. Every contract, state machine, comment tag, event name, performance budget, security rule, and line ceiling documented here is **mechanically verified** by `npm run verify:release`.

---

## Table of Contents
1. [Executive Overview & Runtime Topology](#1-executive-overview--runtime-topology)
2. [Repository Layout & Generated vs. Source-of-Truth Files](#2-repository-layout--generated-vs-source-of-truth-files)
3. [The 3-Ring Vertical Systems Architecture (All 14 Systems)](#3-the-3-ring-vertical-systems-architecture-all-14-systems)
4. [Ring 0 Dependency Injection: `SystemContext` (13 Frozen Facades)](#4-ring-0-dependency-injection-systemcontext-13-frozen-facades)
5. [Event Bus Contract (`45` Typed Events)](#5-event-bus-contract-45-typed-events)
6. [Finite State Machines (`SyncStateMachine` & `FinalizeStateMachine`)](#6-finite-state-machines-syncstatemachine--finalizestatemachine)
7. [After Effects Host Engine (`33` ES3 Modules & `opengeo:*` Layer Protocol)](#7-after-effects-host-engine-33-es3-modules--opengeo-layer-protocol)
8. [Bridge Protocol v2 (`42` Commands, Payload Handoff & Error Codes)](#8-bridge-protocol-v2-42-commands-payload-handoff--error-codes)
9. [Coordinate Math, 3D Camera Rig & 4K MegaTile Pipeline](#9-coordinate-math-3d-camera-rig--4k-megatile-pipeline)
10. [Pro Color & Theme Engine v2 + Centralized Label & Callout Engine](#10-pro-color--theme-engine-v2--centralized-label--callout-engine)
11. [Non-Negotiable Mechanical Guardrails (Boundaries, Security, Performance, ES3)](#11-non-negotiable-mechanical-guardrails-boundaries-security-performance-es3)
12. [AI Developer Cookbooks (Step-by-Step Recipes)](#12-ai-developer-cookbooks-step-by-step-recipes)
13. [Master QA Matrix (`34` Suites) & Mandatory Release Pipeline](#13-master-qa-matrix-34-suites--mandatory-release-pipeline)
14. [Strategic Roadmap & Future Extension Opportunities](#14-strategic-roadmap--future-extension-opportunities)

---

## 1. Executive Overview & Runtime Topology

OpenGeo is a zero-framework, studio-grade geospatial and map animation engine for Adobe After Effects. It executes across **two cooperating runtimes**:
1. **Client Panel (`client/`):** Adobe CEP Chromium browser with `--enable-nodejs` enabled (`NodeRuntime.js`), vanilla ES6+ JavaScript modules loaded in deterministic topological order, Canvas 2D interactive viewports, and off-thread Web Workers (`MegaTileStitcher`) for `1024px`/`2048px` tile assembly.
2. **Host Engine (`host/`):** After Effects single-threaded **ExtendScript (ES3)** scripting engine, executing `33` modular `.jsx` files loaded via `#include` in `host/index.jsx` and invoked via **Bridge Protocol v2** (`AEBridge.js` ↔ `opengeoDispatch()`).

```mermaid
flowchart LR
  subgraph Client["CEP Panel (Chromium + Node.js --enable-nodejs)"]
    direction TB
    R2["Ring 2: 7 Isolated Feature Systems\n06 Search Atlas | 08 Spatial Pins | 09 GeoJSON Studio\n10 Route Arc Studio | 11 Ground Path Studio | 12 Settings & Vault\n13 Camera Motion Studio"]
    R1["Ring 1: 6 Core Engine Systems\n01 Map Viewport | 02 Tile Pipeline + Workers | 03 AE Sync\n04 Finalize FSM | 05 Project Maps | 07 Feature Registry"]
    R0["Ring 0: Platform Kernel (00-platform-kernel)\nSystemContext (13 Facades) | EventBus (43 Events) | AEBridge v2\nStudioWorkspace | LivePropertyPatcher | Theme Engine v2 | Label Engine"]
    R2 --> R1
    R2 --> R0
    R1 --> R0
  end

  subgraph Disk["Local Storage (Node.js fs)"]
    CACHE["OS Tile Cache\n%LOCALAPPDATA%/OpenGeo/cache"]
    ASSETS["Portable Project Assets\n<ProjectDir>/OpenGeo_Assets/"]
    TMP["Large JSON Payload Handoff\nTemp payloadFile"]
  end

  subgraph Host["After Effects ExtendScript Host (ES3)"]
    DISP["bridgeDispatcher.jsx\nopengeoDispatch() — 40 Commands"]
    MODS["31 Domain Host Modules\ncompBuilder | cameraSync | cameraMotionHost | vector/* | route/* | path/*\npin/* | themeControllerHost | labelEngineHost"]
    COMP["AE Composition Rig\nOpenGeo Camera | OpenGeo Controller | MapPivot\nOpenGeo Theme Controller | Map Layer | 3D Feature & Label Layers"]
    DISP --> MODS --> COMP
  end

  R1 <--> CACHE
  R1 <--> ASSETS
  R0 <--> TMP
  R0 <-->|"JSON-RPC 2.0.0"| DISP
  TMP -.->|"opengeoReadPayloadFile()"| DISP
```

### Verified Codebase Metrics (`v1.0.0`)
| Metric | Value | Source of Verification |
| :--- | :---: | :--- |
| Vertical Systems (`systems/*`) | **14** (`1` Ring-0 · `6` Ring-1 · `7` Ring-2 isolated) | `scripts/audit-boundaries.js` |
| Client JS / CSS / HTML Partials | **144** `<script>` tags · **22** CSS modules · **11** partials | `scripts/assemble-systems.js` |
| Host ExtendScript Modules | **33** `.jsx` files under `host/modules/**` | `host/index.jsx` |
| Bridge Protocol v2 Commands | **42** uniquely owned commands | `host/modules/bridgeDispatcher.jsx` |
| Typed EventBus Contracts | **45** validated events | `client/js/events/EventContracts.js` |
| Automated QA Suites | **34** master suites (all systems + behavioral regressions) | `scripts/run-all-tests.js` |
| SHA-256 Baseline Tracked Files | **665** files | `config/BASELINE_MANIFEST.json` |

---

## 2. Repository Layout & Generated vs. Source-of-Truth Files

```text
OpenGeo/
├── CSXS/
│   ├── manifest.xml                 # CEP 11/12 bundle descriptor (Version MUST equal package.json: 1.0.0)
│   └── extension.properties         # Extension metadata (Version MUST equal 1.0.0)
├── config/
│   ├── systems.registry.json        # [GENERATED] Topological registry built from systems/*/system.manifest.json
│   ├── performance-budgets.json     # [SOURCE] Hard runtime, memory, tile & retry limits audited statically
│   └── BASELINE_MANIFEST.json       # [GENERATED] SHA-256 hashes of client/, host/, scripts/, CSXS/manifest.xml, package.json
├── systems/                         # [SOURCE] 14 vertical system manifests, handbooks (README.md), & isolation tests
├── client/
│   ├── index.template.html          # [SOURCE] Master HTML template with partial & script injection markers
│   ├── index.html                   # [GENERATED] Compiled by `npm run assemble` — NEVER edit directly!
│   ├── partials/                    # [SOURCE] 11 modular HTML partials (01..11)
│   ├── css/style.css                # [SOURCE] Master @import aggregator for modules/01..20
│   ├── css/modules/                 # [SOURCE] 22 strict-0px modular stylesheets
│   ├── js/                          # [SOURCE] 134 first-party JS files + 2 vendored libs in client/lib/
│   └── assets/data/                 # [SOURCE] Natural Earth compressed vector data + RUNTIME_DATA_MANIFEST.json
├── host/
│   ├── index.jsx                    # [SOURCE] Ordered #include entrypoint for all 31 ExtendScript modules
│   └── modules/                     # [SOURCE] Strict ES3 / pure ASCII host modules
├── scripts/                         # [SOURCE] Assembler, boundary/security/perf/event/compat auditors, 25 QA suites, build/ZXP
├── ARCHITECTURE.md                  # [SOURCE] THIS FILE — Master technical specification
└── README.md                        # [SOURCE] End-user showcase & installation guide
```

> **CRITICAL RULE:** Never hand-edit `client/index.html`, `config/systems.registry.json`, or `config/BASELINE_MANIFEST.json`. Edit their sources (`systems/*/system.manifest.json`, `client/index.template.html`, `client/partials/*.html`) and regenerate via `npm run assemble` → `npm run build` → `npm run baseline:record`.

---

## 3. The 3-Ring Vertical Systems Architecture (All 14 Systems)

Dependency direction is strictly **downward (`Ring 2 → Ring 1 → Ring 0`)**. **Zero peer coupling is permitted among Ring 2 systems (`B-01`).**

| System ID | Ring | Name | Dependencies | Client Scripts / Host Modules | Owned Bridge Commands | CSS Prefix |
| :--- | :---: | :--- | :--- | :---: | :--- | :--- |
| `00-platform-kernel` | **0** | Platform Kernel & Shared UI Primitives | `—` | `38` / `5` | `project.getState`, `theme.syncController`, `theme.applyMapGrade`, `theme.readController`, `label.applyCategory` | `og-` |
| `01-map-viewport` | **1** | Map Viewport, 3D Camera & Projection Engine | `00` | `14` / `0` | `—` | `map-` |
| `02-tile-pipeline` | **1** | Unified Tile Pipeline & 4K MegaTile Engine | `00`, `01` | `16` (+worker) / `1` | `—` | `download-` |
| `03-ae-sync` | **1** | AE Live Sync, Metadata & Composition Rig | `00`, `01`, `02` | `7` / `6` | `camera.getActive`, `camera.update`, `metadata.get`, `metadata.set`, `composition.build`, `composition.prepare`, `composition.commit`, `composition.rollback`, `composition.getRevision`, `keyframe.add`, `keyframe.clear` | `sync-` |
| `04-finalize-render` | **1** | 4K Finalize Transaction & Timeline Scanner | `00`, `01`, `02`, `03` | `6` / `1` | `trajectory.scan`, `trajectory.syncEasing` | `finalize-` |
| `05-project-maps` | **1** | Project Maps Browser & Thumbnail Pipeline | `00`, `01`, `03` | `2` / `1` | `project.listOpenGeoMaps`, `project.openOpenGeoMap`, `project.prepareOpenGeoMapThumbnail`, `project.duplicateMap` | `project-maps-` |
| `07-feature-registry` | **1** | Feature Registry, Overlay Bus, Layers & Vector Core | `00`, `01`, `03` | `10` / `7` | `vector.import`, `feature.list`, `feature.normalizeControls`, `feature.visibility`, `feature.updateStyle`, `feature.delete` | `feature-` |
| `06-search-atlas` | **2** | Place Search, Geo Parser & Country Atlas | `00`, `01`, `07` | `13` / `0` | `—` | `search-` |
| `08-spatial-pins` | **2** | 3D Spatial Pins System | `00`, `01`, `07` | `3` / `3` | `pin.add`, `pin.patchLive` | `pin-` |
| `09-geojson-studio` | **2** | GeoJSON Import Studio & Choropleth Engine | `00`, `01`, `07` | `7` / `0` | `—` | `geojson-` |
| `10-route-arc-studio` | **2** | Route Arc Studio (3D Geodesic Flight Arcs) | `00`, `01`, `07` | `5` / `2` | `route.patchLive`, `route.select`, `route.stagger`, `route.flyCamera` | `route-` |
| `11-path-studio` | **2** | Ground Path & Vehicle Studio (Bézier, OSRM) | `00`, `01`, `07` | `8` / `4` | `path.patchLive`, `path.select`, `path.stagger`, `path.flyCamera` | `ps-` |
| `12-settings-providers` | **2** | Settings, Tile Providers & Encrypted API Vault | `00`, `02` | `3` / `0` | `—` | `settings-` |
| `13-camera-motion-studio` | **2** | Camera Motion Studio (5-DOF Presets & Markers) | `00`, `01`, `07` | `4` / `1` | `camera.applyMotionPreset`, `camera.readKeyframes` | `cm-` |

Each system has a vertical manifest (`systems/<id>/system.manifest.json`), handbook (`systems/<id>/README.md`), and isolation test (`systems/<id>/tests/*.isolation.test.js`). Run any single system in isolation via `npm run test:system -- <system-id>`.

---

## 4. Ring 0 Dependency Injection: `SystemContext` (13 Frozen Facades)

To prevent Ring 2 systems from coupling to `OpenGeoApp` internals (`B-02`), `client/js/core/SystemContext.js` exposes **13 `Object.freeze(...)` facades** on `app.systemContext`:

| Facade | Purpose & Primary Methods |
| :--- | :--- |
| `bridge` | `invoke(cmd, args, opts)`, `invokeWithPayloadFile(cmd, payload, opts)` |
| `dialog` | `confirm(...)`, `prompt(...)`, `toast(msg, type)`, `status(msg, isError)` |
| `comp` | `getActiveId()`, `getSize()`, `getScaleRatio()`, `scheduleSave()` |
| `camera` | `getState()`, `getViewport()`, `setCenter()`, `setZoom()`, `getTileUrls()` |
| `features` | `list()`, `get(id)`, `draw(...)`, `delete(id)`, `buildGeoJSONPreviewPayload(...)` |
| `search` | `parseGeoInput()`, `searchLocalPlaces()`, `findNearestCity()`, `resolveOfflineCountry()`, `listCountries()` |
| `studios` | `open(name, featureId)` — polymorphic studio opener without Ring 2 peer imports |
| `scene` | `getPrefs()`, `setPrefs()`, `getSummary()`, `renderBackdrop()`, `findSnapNode()`, `renderSnapIndicator()`, `hitTestFeature()`, `getSceneBounds()`, `getActiveSceneGeoPrimitives()`, `togglePopover()`, `closePopover()` |
| `workspace` | `registerTab()`, `openTab()`, `switchTab()`, `getActiveTabId()`, `syncCameraFrom()`, `getSharedCamera()`, `jumpToFeature()`, `closeAll()`, `refreshTabStrips()` |
| `busy` | `show(opts)`, `update(opts)`, `hide()`, `run(opts, fn)` |
| `livePatch` | `isEnabled()`, `setEnabled()`, `toggle()`, `isSyncing()`, `schedule(key, fn, opts)`, `cancel(key)`, `cancelAll()`, `setRebuildNeeded(key, bool)`, `isRebuildNeeded(key)`, `clearAllRebuildNeeded()`, `onChange(fn)` |
| `palette` | `getActive()`, `getTokens()`, `getStyleDna()`, `getSwatches()`, `getChoropleth()`, `setActive()`, `saveCustom()`, `duplicate()`, `deleteCustom()`, `exportJson()`, `importJson()`, `onChange()`, `openManager()` |
| `labels` | `getAll()`, `getProfile(categoryId)`, `updateProfile(categoryId, patch)`, `isSyncWithTheme()`, `onChange()`, `openStudio(categoryId)` |

---

## 5. Event Bus Contract (`45` Typed Events)

Every cross-module `globalEventBus.emit(...)` and `.on(...)` event MUST be registered in `client/js/events/EventContracts.js` (mechanically verified by `scripts/audit-events.js`).

| Domain | Registered Event Names (`OpenGeoEvents`) |
| :--- | :--- |
| **Viewport & Camera (`3`)** | `viewport:changed`, `camera:intent`, `composition:resized` |
| **AE Sync & FSM (`5`)** | `sync:compChanged`, `sync:aeCamera`, `sync:health`, `sync:stateChange`, `finalize:stateChange` |
| **Tiles & Stitching (`6`)** | `tiles:loaded`, `tiles:error`, `tiles:allLoaded`, `tiles:renderReady`, `stitch:progress`, `stitch:complete` |
| **UI, Operations & Errors (`6`)** | `ui:status`, `ui:download_modal`, `toast:show`, `operation:progress`, `operation:result`, `error:report` |
| **Overlays & Markers (`5`)** | `overlay:changed`, `marker:add`, `marker:clear`, `geojson:load`, `geojson:clear` |
| **Settings & Providers (`4`)** | `providers:updated`, `settings:sourceChanged`, `settings:tileSizeChanged`, `settings:themeChanged` |
| **Search & Atlas (`6`)** | `search:drawCountryOutline`, `search:drawContinentOutline`, `search:drawStudioCountryOutline`, `search:drawUltraOsmCountryOutline`, `search:countryHighlight`, `search:countryJump` |
| **Project Maps (`1`)** | `project-maps:thumbnail-updated` |
| **Unified Studio, Theme & Labels (`6`)** | `studio:tabChanged`, `studio:cameraSynced`, `studio:scenePrefsChanged`, `studio:liveSyncState`, `palette:changed`, `label:profileChanged` |

---

## 6. Finite State Machines (`SyncStateMachine` & `FinalizeStateMachine`)

All asynchronous AE synchronization and 4K finalize transactions are governed by formal FSMs throwing `FSM_ILLEGAL_TRANSITION` on invalid state changes (verified by `scripts/tests/fsm/fsm-lifecycle.test.js`).

### 6.1 `FinalizeStateMachine` (`11` States, 2-Phase Transaction)
```mermaid
stateDiagram-v2
  [*] --> IDLE
  IDLE --> VALIDATING
  VALIDATING --> PLANNING
  PLANNING --> PREPARING_STAGE
  PREPARING_STAGE --> DOWNLOADING_TILES
  DOWNLOADING_TILES --> STITCHING_MEGATILES
  STITCHING_MEGATILES --> HOST_PREPARING
  HOST_PREPARING --> HOST_COMMITTING
  HOST_COMMITTING --> FINALIZED
  FINALIZED --> IDLE

  VALIDATING --> ROLLING_BACK : error / cancel
  PLANNING --> ROLLING_BACK : error / cancel
  PREPARING_STAGE --> ROLLING_BACK : error / cancel
  DOWNLOADING_TILES --> ROLLING_BACK : error / cancel
  STITCHING_MEGATILES --> ROLLING_BACK : error / cancel
  HOST_PREPARING --> ROLLING_BACK : error / cancel
  HOST_COMMITTING --> ROLLING_BACK : commit failure
  ROLLING_BACK --> ROLLED_BACK
  ROLLED_BACK --> IDLE
```
*Note: `canCancel` returns `false` once `HOST_COMMITTING` begins so AE compositions are never left half-committed.*

### 6.2 `SyncStateMachine` (`7` States)
States: `DETACHED` ↔ `ATTACHED_IDLE` ↔ `{ SCRUBBING_CTI, QUEUEING_EXPORT, EXPORTING_PREVIEW, RECORDING_KEYFRAMES, CAPTURING_TRAJECTORY }`. Transitioning to `DETACHED` is always permitted (`detach()`) when the user closes or switches away from an OpenGeo composition in AE.

---

## 7. After Effects Host Engine (`31` ES3 Modules & `opengeo:*` Layer Protocol)

### 7.1 Deterministic `#include` Order (`host/index.jsx`) & `$._opengeo.*` Namespaces
| Load Order | Module Path | Host Namespace Export | Primary Responsibility |
| :---: | :--- | :--- | :--- |
| 1 | `modules/json2.jsx` | Global `JSON` | ES3 JSON polyfill for ExtendScript |
| 2 | `modules/helpers.jsx` | `$._opengeo.helpers` (`MAP_SIZE`, `TILE_REF_SIZE`, `MAX_ZOOM`) | `ensureComp`, `withUndoGroup`, `opengeoProp`, `opengeoTransformProp`, `findLayerByComment` |
| 3 | `modules/themeControllerHost.jsx` | `$._opengeo.theme` | `OpenGeo Theme Controller` Null, HLS/Tint AE Map Grade, read-back |
| 4 | `modules/labelEngineHost.jsx` | `$._opengeo.labels` | 7 dynamic `sourceRectAtTime` plates, 6 IN/OUT motions, RTL, live category apply |
| 5 | `modules/metadataSync.jsx` | `$._opengeo.metadata` | Composition + sidecar JSON metadata persistence |
| 6–11 | `compositionAssets`, `compositionTiles`, `compositionRig`, `compositionResult`, `compositionTransaction`, `compBuilder` | `$._opengeo.{assets,tiles,rig,result,transaction,builder}` | Asset import, tile grid placement, 3D camera/pivot rig, 2-phase commit/rollback |
| 12 | `pin/spatialPinGeometryHost`, `pin/spatialPinPatchHost`, `modules/spatialPinHost.jsx` | `$._opengeo.spatialPin` | 3D Spatial Pin vector marker, shadow, IN/OUT markers, live patch |
| 13 | `modules/trajectoryScanner.jsx` | `$._opengeo.trajectory` | Timeline keyframe camera sampling & easing synchronization |
| 14–17 | `vector/vectorExpressions`, `vector/vectorPayloadValidator`, `vector/vectorFeatureLifecycle`, `vector/vectorPathBuilder`, `vector/vectorStyleEngine`, `vector/vectorRigTimeline`, `vectorHost` | `$._opengeo.vector` | Countries, continents, GeoJSON polygons, extrusion, bloc merge, KM HUD, feature CRUD |
| 18–19 | `route/routeEndpointsHost`, `route/routeRigHost` | — (consumed by `vectorHost`) | 3D Geodesic Arch rig, ground shadow, animated head tracker, Start/End discs & plates |
| 20–21 | `path/pathRoadStylingHost`, `path/pathVehicleRigHost`, `path/pathStopsHost`, `pathHost` | `$._opengeo.path` | Ground Path Bézier spline, vehicle rig, stops/checkpoints, live patch |
| 22 | `modules/projectMapsHost.jsx` | `$._opengeo.projectMaps` | Project map discovery, thumbnail capture, collision-free duplication |
| 23 | `modules/cameraMotionHost.jsx` | `$._opengeo.cameraMotion` | 5-DOF presets, Two-Pass ease, `replace-all` cleanup, `OPENGEO_CAM_MOTION` & `OPENGEO_CAM_MOTION_LINK` marker retiming |
| 24 | `modules/bridgeDispatcher.jsx` | `$._opengeo.dispatcher` | Bridge Protocol v2 router (`40` handlers) |

### 7.2 Structured AE Layer Comment Protocol (`14` Canonical Tag Prefixes)
OpenGeo identifies and recovers every composition, feature, and companion layer purely through deterministic layer/comp `comment` tags — **never rely on fragile localized layer names alone**:

| Comment Pattern | Owner / Meaning |
| :--- | :--- |
| `opengeo:v2` | Marks an OpenGeo v2 composition |
| `opengeo:document:<docId>` | Unique persistent map document ID (used by Project Maps & Safe Duplication) |
| `opengeo:controller` | Main `OpenGeo Controller` Null / Map controller holding camera sliders |
| `opengeo:camera` / `opengeo:camera_orbit` | `OpenGeo Camera` and `MapPivot` 3D orbit rig layers |
| `opengeo:theme_controller` | Master `OpenGeo Theme Controller` Null (9 colors + DNA + Map Grade) |
| `opengeo:themeState:<json>` | Serialized Theme Studio metadata snapshot |
| `opengeo:feature:<fid>:<role>` | Feature layers — roles include `label:<idx>`, `label_bg:<idx>`, `start_label`, `start_label_bg`, `end_label`, `end_label_bg`, `stop_<n>_label`, `stop_<n>_bg`, `counter`, `counter_bg`, `shadow`, `head`, `tracker` |
| `opengeo:vector:<fid>` | Primary vector polygon / route / path control shape layer |
| `opengeo:routeState:<json>` | Self-contained Route Arc recovery payload embedded on route layer |
| `opengeo:pathState:<json>` | Self-contained Ground Path recovery payload embedded on path layer |
| `opengeo:pin:<pinId>` | Primary 3D Spatial Pin Null/Shape layer |
| `opengeo:pinState:<json>` | Self-contained Spatial Pin recovery payload |
| `opengeo:pin_child:<pinId>:<role>` | Pin child layers — roles: `label`, `label_bg`, `icon`, `ring`, `shadow` |

---

## 8. Bridge Protocol v2 (`40` Commands, Payload Handoff & Error Codes)

### Request & Response Envelope (`protocolVersion: "2.0.0"`)
```json
// Request (Client -> Host via AEBridge.invoke)
{ "protocolVersion": "2.0.0", "requestId": "req_1734...", "command": "label.applyCategory", "args": { "compId": 42, "categoryId": "region", "profile": {}, "colors": {}, "lockedIds": [] } }

// Success Response (Host -> Client)
{ "protocolVersion": "2.0.0", "ok": true, "data": { "categoryId": "region", "updated": 4, "skipped": 1 }, "requestId": "req_1734...", "command": "label.applyCategory" }

// Error Response (Host -> Client)
{ "protocolVersion": "2.0.0", "ok": false, "error": { "code": "HOST_EXCEPTION", "message": "...", "details": { "line": 94 } }, "requestId": "req_1734...", "command": "label.applyCategory" }
```

### Standard Bridge Error Codes
`INVALID_REQUEST`, `BRIDGE_PROTOCOL_UNSUPPORTED`, `INVALID_REQUEST_ID`, `UNKNOWN_COMMAND`, `INVALID_ARGUMENTS`, `HOST_COMMAND_FAILED`, `HOST_RESPONSE_MALFORMED`, `HOST_EXCEPTION` (plus custom host codes parsed from `error: [CODE] message`).

### Complete 40-Command Table
| Domain | Commands (`kind`: `json` unless noted) |
| :--- | :--- |
| **Project (`5`)** | `project.getState`, `project.listOpenGeoMaps`, `project.openOpenGeoMap`, `project.prepareOpenGeoMapThumbnail`, `project.duplicateMap` |
| **Camera & Keys (`6`)** | `camera.getActive`, `camera.update`, `camera.applyMotionPreset`, `camera.readKeyframes`, `keyframe.add` (`empty`), `keyframe.clear` |
| **Metadata (`2`)** | `metadata.get`, `metadata.set` (`empty`) |
| **Comp & Finalize (`7`)** | `composition.build` *(supports `payloadFile`)*, `composition.prepare` *(supports `payloadFile`)*, `composition.commit`, `composition.rollback`, `composition.getRevision`, `trajectory.scan`, `trajectory.syncEasing` |
| **Feature Core (`6`)** | `vector.import` *(filePath handoff)*, `feature.list`, `feature.normalizeControls`, `feature.visibility`, `feature.updateStyle`, `feature.delete` |
| **Spatial Pins (`2`)** | `pin.add` (`scalar`), `pin.patchLive` |
| **Route Arcs (`4`)** | `route.patchLive`, `route.select`, `route.stagger`, `route.flyCamera` |
| **Ground Paths (`4`)** | `path.patchLive`, `path.select`, `path.stagger`, `path.flyCamera` |
| **Theme Engine (`3`)** | `theme.syncController`, `theme.applyMapGrade`, `theme.readController` |
| **Label Engine (`1`)** | `label.applyCategory` |

---

## 9. Coordinate Math, 3D Camera Rig & 4K MegaTile Pipeline

### Coordinate Spaces & Precision Invariants
- **Web Mercator World Space:** `262,144 × 262,144` px (`256 × 2^10`, `MAX_ZOOM = 23`). Used by `MercatorMath.js`, `GeoRouteMath.js`, `GeoPathMath.js`, and `TileMath.js`.
- **AE Map Local Space:** `8,192 × 8,192` px (`world / 32`). Every AE Shape Layer (GeoJSON polygons, 3D Route Arches, Ground Paths) draws vertices in **`8192`-space** so that inheriting `Map` layer scale `Scale = 3.125 * 2^zoom` aligns vector features to sub-pixel precision across all zoom levels (`0..23`).
- **3D Arch Geometry (`opengeoRouteConvertTo3DArch`):** Clears inherited `8192` anchor expression, sets `Anchor Point = [0, 0, 0]`, builds a 65-vertex symmetric arch in local XY centered at chord midpoint (`-chordLength/64 .. +chordLength/64`), lifts `-Y` into `-Z` via `X Rotation` (`Arch Tilt`), and drives real-time height/curve via a `Curvature %` slider expression using `createPath(...)`.
- **Portable Asset Storage (`StoragePathService.js`):**
  - Exported composition tiles/MegaTiles → `<AEP_Folder>/OpenGeo_Assets/<docId>/` (portable with `.aep`, never inside extension directory).
  - Local download cache → `%LOCALAPPDATA%/OpenGeo/cache` (Windows) or `~/Library/Application Support/OpenGeo/cache` (macOS).

---

## 10. Pro Color & Theme Engine v2 + Centralized Label & Callout Engine

### 10.1 Pro Color & Theme Engine v2 (`format: 2`)
- **Files:** `ColorHarmonyEngine.js`, `ColorPaletteCatalog.js`, `ColorPaletteService.js`, `ColorPaletteModal.js`, `host/modules/themeControllerHost.jsx`.
- **Schema v2 Object:** `{ id, name, category, builtIn, format: 2, tokens: { primary, secondary, origin, destination, waypoint, actor, stroke, plateBg, plateText }, categorical[8], choropleth: { low, midLow, mid, midHigh, high, noData }, styleDna: { regionFillOpacity, regionStrokeWidth, routeStrokeWidth, labelStyle, labelCornerRadius, labelPlateOpacity, routeGlow, routeCasing }, mapStyle: { source, grade: { enabled, saturation, brightness, tintAmount, tintColor } } }`.
- **Color Science Guarantees:**
  - `ColorHarmonyEngine.autoFixContrast(fg, bg, targetRatio)` uses true WCAG 2.1 relative luminance crossover (`0.1791`) over full lightness `[0..100]` to guarantee `>= 7.0:1 AAA` readability.
  - `clampPaletteBroadcastSafe(palette)` clamps all tokens including `plateText` to Rec.709 legal studio range (`[16..235]`).
  - `themeControllerHost.jsx` guards dark `tintColor` (`lum < 0.45`) and explicitly pins `ADBE Tint-0001` (`Map Black To`) so tinted dark maps never crush to solid black.
- **Per-Layer `Color Lock`:** `FeatureRegistry.setColorLocked(id, true)` shields individual layers in both `ColorPaletteService.applyToComposition` and `LabelStyleService.applyCategoryToComposition`.

### 10.2 Centralized Label & Callout Engine (`format: 1`)
- **Files:** `LabelStyleCatalog.js`, `LabelStyleService.js`, `LabelStudioModal.js`, `host/modules/labelEngineHost.jsx`.
- **5 Independent Categories:** `region` (`vectorHost.jsx`) · `location` (`spatialPinHost.jsx`) · `routeEndpoint` (`routeEndpointsHost.jsx`) · `pathStop` (`pathStopsHost.jsx`) · `routeHud` (`vectorRigTimeline.jsx`).
- **7 Dynamic AE Vector Plate Shapes** (every shape dynamically tracks `parent.sourceRectAtTime(time, false)`):
  1. `none` — Clean text with halo/stroke (no BG layer created)
  2. `box` — Rounded/flat plate with border
  3. `accent-bar` — Broadcast tag with accent strip (`accentSide: 'auto'` detects Arabic/Hebrew `[\u0590-\u08FF...]` and places the strip on the **right** for RTL, **left** for LTR)
  4. `pointer` — Callout box with bottom anchor triangle
  5. `leader-elbow` — Floating plate + angled leader line (`ADBE Vector Filter - Trim`) + anchor dot
  6. `underline-tag` — Editorial translucent plate with sharp accent rule
  7. `hud-brackets` — Tactical 4-corner bracket frame `[ LABEL ]`
- **6 Marker-Driven Motion Presets (`IN`/`OUT`):** `none`, `fade`, `pop` (overshoot sine pop), `slide-up`, `wipe-box`, `leader-draw`.
- **Live AE Effect Controls on Text Layer:** `Label Padding X`, `Label Padding Y`, `Label Corner Radius`, `Label BG Opacity`, `Label Border Width`, `Label Motion Duration`, `Label Leader X`, `Label Leader Y`.

---

## 11. Non-Negotiable Mechanical Guardrails (Boundaries, Security, Performance, ES3)

**Every check below is enforced automatically by CI and `npm run verify:release`.**

### 11.1 Boundary Auditor (`scripts/audit-boundaries.js` — `B-01` .. `B-08`)
- **`B-01` Zero Ring-2 Peer Coupling:** No Ring-2 script may reference any global symbol owned by another Ring-2 system.
- **`B-02` No New `app._*` Reach-Through:** **`legacyPrivateAppAllowlist` = `0` files** (zero exceptions — all private `app._*` reach-throughs eliminated in favor of public `ApplicationCoordinator` / `SystemContext` APIs).
- **`B-03` Strict 4-Way Studio CSS Namespace Isolation:** `.pin-*`, `.geojson-*`, `.route-*`, and `.ps-*` must never leak into sibling studios; shared studio controls use `.og-studio-*`.
- **`B-04` Unique Bridge Command Ownership:** Every command in `bridgeDispatcher.jsx` must appear in `host.commands` of **exactly one** system manifest.
- **`B-05` Strict File-Size Ceilings:** New files MUST stay **`<= 900` lines**. Current legacy file ceilings & exact headroom:

| Legacy File | Current Lines | Max Ceiling | Headroom |
| :--- | :---: | :---: | :---: |
| `client/js/core/GeoJSONEngine.js` | `1002` | `1020` | `18 lines` |
| `client/js/core/geometry/GeoRouteMath.js` | `1026` | `1050` | `24 lines` |
| `client/js/core/geometry/GeoPathMath.js` | `1264` | `1300` | `36 lines` |

> **Eliminated Legacy Ceilings (`Q-3` & `Q-5`):** `host/modules/vectorHost.jsx` (`1411 → 599`), `client/js/core/VectorMapManager.js` (`1246 → 542`), `client/js/core/FeatureManager.js` (`1387 → 682`), `client/js/core/FinalizeController.js` (`1175 → 815`), and `client/css/modules/14-geojson-modal.css` (`1216 → 703`) all sit cleanly below the `900`-line default ceiling (alongside `spatialPinHost.jsx` `896 → 581`, `pathHost.jsx` `887 → 301`, and `GeoJSONTableView.js` `899 → 657`).

- **`B-06` CEP `--enable-nodejs` Dual-Export Guard:** Enforced globally across **all** `client/js/**/*.js` files (not just IIFEs). Never chain `else if (typeof window !== 'undefined')` after `if (typeof module !== 'undefined' && module.exports)`. Use two separate `if` blocks so both Node tests and CEP browser globals receive the export.
- **`B-07` Deterministic Assembly Parity** & **`B-08` Vertical Manifest, README & Isolation Test Parity**.

### 11.2 Security & Capability Audit (`scripts/security-audit.js`)
- **Mandatory CSP on `client/index.html`:** `default-src 'self'`, `script-src 'self'` (no `unsafe-eval`, no remote scripts), `connect-src https:`, `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`.
- **Forbidden Sinks (Hard Fail):** `innerHTML=`, `outerHTML=`, `insertAdjacentHTML(`, `document.write(`, `eval(`, `new Function(`, `window.open(`, `location=`.
- **Allowlisted Node Built-ins in Client JS:** ONLY `buffer`, `crypto`, `fs`, `os`, `path`, `process`, `zlib`. Requiring `child_process`, `http`, `https`, `net`, or `vm` in client code fails the audit.
- **Manifest-Driven Network Ownership:** Every file using `fetch()` or `new XMLHttpRequest()` MUST be declared in its `systems/<id>/system.manifest.json` (`capabilities.networkFetch` / `capabilities.networkXhr`) AND must enforce `NetworkPolicy` (`validateHttpsUrl`, `validateFinalUrl`, `AbortController` timeout, `maxBytes`).

### 11.3 Performance Budgets (`config/performance-budgets.json` — Audited Statically!)
Do **NOT** casually change these runtime constants without updating `config/performance-budgets.json` and proving stability:
| Parameter | Enforced Value | Parameter | Enforced Value |
| :--- | :---: | :--- | :---: |
| `tileMemoryEntries` | `200` | `finalizeTiles` | `20,000` |
| `tileDownloadConcurrency` | `4` | `cameraWriteRevisions` | `32` |
| `vectorChunkConcurrency` | `2` | `operationLogBytes` / `Files` | `1 MB` / `3` |
| `vectorPointBudget` | `400,000` | `max2048pxStitchMemoryBytes` | `500 MB` |
| `vectorUnloadDelayMs` | `15,000 ms` | `max4096pxStitchMemoryBytes` | `2,000 MB` |
| `trajectoryPreviewTiles` | `2,500` | `maxConcurrentStitchJobs` | `1` |
| `retry.maxAttempts` / `backoffMs` | `3` / `[300, 900, 2200]` | `previewVector.parseP95Ms` | `<= 50 ms` |

### 11.4 UI, Z-Index & Accessibility Invariants
- **Every `<button>` in HTML partials MUST have `title="..."`** (`scripts/tests/ui/tooltip-manager.test.js`).
- **Z-Index Stack:** Feature Studios = `2000` · Project Maps = `2100` · Theme Studio & Label Studio (`--z-modal-utility`) = **`2150`** · Studio Scene Popover (`--z-studio-popover`) = **`2180`** · Confirmation Dialogs (`--z-dialog`) = `2200` · Tooltips (`--z-tooltip`) = `2250` · Toasts (`--z-toast`) = `2300` · Splash (`--z-splash`) = `9999`.
- **Layered `Escape` Key:** Overlays at `z-index >= 2150` MUST listen on `document` in capture phase (`true`) and call `e.stopImmediatePropagation()` when closing so underlying Feature Studios remain open.
- **Design System:** Strict `0px` corners, **100% fill-only zero-stroke buttons** (`--btn-fill-*` tokens, zero `border` strokes on buttons/pills/tabs), recessed matte inputs (`--input-fill-bg`), custom dark SVG numeric steppers (`NumericStepperEnhancer.js`), smart 2-zone bottom dock (`Features Left | Utilities Right`), Project Maps 24-frame trajectory preview sequence (`18`-frame Ken Burns fallback), `OPENGEO_CAM_MOTION_LINK` marker-linked keyframes, unified neutral charcoal + Technical Emerald (`#10b981`) accent across **all** studios (including Theme Studio, Label Studio, Camera Motion Studio & Download HUD), and `.og-studio-slider` for sliders.

### 11.5 ExtendScript (`.jsx`) Strict Rules
1. **Strict ES3 Only:** `var`, `function`, `for (var i = 0; ...)`. No `let`/`const`/arrows/templates/`Object.keys`/trailing commas.
2. **Pure ASCII Only (`<= 0x7F`):** Use `\uXXXX` escapes for non-ASCII character ranges.
3. **`P0-02` Static Regex Guard:** **NEVER** write `l.comment` or `shp.comment` anywhere in `host/modules/**/*.jsx` (use `layer.comment`, `cand.comment`, etc.).
4. **Localized AE Property Access:** Always use `opengeoProp(layer, 'ADBE MatchName', 'Fallback')` and `opengeoTransformProp(...)`.
5. **Cross-Realm Array Check:** Use `opengeoIsArray(arr)` (defined in `helpers.jsx`) or `Object.prototype.toString.call(arr) === '[object Array]'` (never `arr instanceof Array`).
6. **Keyframe-Safe Writes:** Check `prop.numKeys > 0 ? prop.setValueAtTime(comp.time, v) : prop.setValue(v)`.
7. **Atomic Undo:** Wrap every host mutation entry point in `withUndoGroup('OpenGeo: ...', fn)`.

---

## 12. AI Developer Cookbooks (Step-by-Step Recipes)

### Recipe A: Add a New Ring 2 Feature Studio
1. Create `systems/14-<name>/` with `system.manifest.json` (`ring: 2`, `dependsOn: ["00-platform-kernel", "01-map-viewport", "07-feature-registry"]`, unique `cssPrefix`), `README.md`, and `tests/<name>.isolation.test.js`.
2. Add partial (`client/partials/`), CSS module (`client/css/modules/` + `@import` in `client/css/style.css`), and JS modules (`<= 900` lines each, B-06 dual-export, zero `innerHTML`, `title="..."` on every button, full `dispose()`).
3. Register tab via `systemContext.workspace.registerTab(...)`, draw shared backdrop via `systemContext.scene.renderBackdrop(...)`, and consume `systemContext.palette` + `systemContext.labels`.
4. Add partial/script placeholders to `client/index.template.html` and run `npm run assemble` + `npm run audit:boundaries`.

### Recipe B: Add a New Bridge Protocol v2 Command
1. Implement the ES3 handler in the owning host module (`host/modules/*.jsx`) wrapped in `withUndoGroup(...)`.
2. Add the route in `host/modules/bridgeDispatcher.jsx` (`opengeoBridgeHandlers['domain.action']`).
3. Declare `'domain.action'` in `systems/<owner>/system.manifest.json` → `host.commands` (`B-04`).
4. Add a Node `vm` behavioral test in `scripts/tests/regression/post-audit-remediation.test.js`.

### Recipe C: Add a New Theme Template or Label Plate Shape
- **Theme Template:** Add Schema v2 object to `ColorPaletteCatalog.js` + matching 5-category label pairing in `LabelStyleCatalog.js` (`THEME_PAIRINGS`).
- **Label Plate Shape:** Add ID to `LabelStyleCatalog.js` (`PLATE_STYLES`) → implement `sourceRectAtTime` vector geometry in `host/modules/labelEngineHost.jsx` (`opengeoLabelBuildPlateGeometry`) → add thumbnail & live preview renderer in `LabelStudioModal.js` → assert in Regression Test `#47`.

### Recipe D: Register a New EventBus Event
Add the constant to `OpenGeoEvents` AND its owner/publishers/subscribers/validator entry to `OpenGeoEventCatalog` in `client/js/events/EventContracts.js`, then verify with `npm run audit:events`.

---

## 13. Master QA Matrix (`25` Suites) & Mandatory Release Pipeline

### All 25 Master QA Suites (`npm run test:all`)
| # | Suite Name | Script Path |
| :-: | :--- | :--- |
| 1 | Smoke, Security & Regression Suite | `scripts/test.js` |
| 2 | Functional Core: Pure Math & Geometry | `scripts/tests/geometry/pure-math.test.js` |
| 3 | 4K Tile Pipeline & Fault-Injection | `scripts/tests/tile-pipeline/fault-injection.test.js` |
| 4 | Viewport Resize & Camera Event | `scripts/tests/map/viewport-resize.test.js` |
| 5 | Vector Rigging & Expression Architecture | `scripts/tests/vector/vector-rigging.test.js` |
| 6 | Project Maps & Thumbnail Architecture | `scripts/tests/project-maps/project-maps.test.js` |
| 7 | Universal Geo Link & Coordinate Parser | `scripts/tests/map/universal-geo-parser.test.js` |
| 8 | Download Telemetry HUD | `scripts/tests/ui/download-telemetry.test.js` |
| 9 | Tooltip Manager & Z-Index | `scripts/tests/ui/tooltip-manager.test.js` |
| 10 | 3D Map Pitch & Horizon Architecture | `scripts/tests/map/pitch-3d.test.js` |
| 11 | End-to-End Production Stress | `scripts/tests/e2e/production-stress.test.js` |
| 12 | FSM Governance & Lifecycle Safety | `scripts/tests/fsm/fsm-lifecycle.test.js` |
| 13 | Tile Zoom Blending & Color Discrepancy | `scripts/tests/tile-pipeline/tile-blending.test.js` |
| 14 | Navigation Drift & Screen-Space Velocity | `scripts/tests/map/navigation-drift.test.js` |
| 15 | Finalize Decomposition & Delegate Wiring | `scripts/tests/finalize/finalize-decomposition.test.js` |
| 16 | Vector Studio 10m Quality & Isolation | `scripts/tests/vector/vector-studio-quality.test.js` |
| 17 | Vector Ultra OSM Quality & Integration | `scripts/tests/vector/vector-ultra-osm.test.js` |
| 18 | Live Country Highlight & Vector Preview | `scripts/tests/vector/live-country-highlight.test.js` |
| 19 | Continents Outlines & Effect Controls | `scripts/tests/vector/continents-and-transforms.test.js` |
| 20 | GeoJSON Elevation & Bloc Merge | `scripts/tests/vector/geojson-elevation.test.js` |
| 21 | AE Sync Camera Math Regression | `scripts/ae-sync-camera-regression.js` |
| 22 | Tile Pipeline Baseline Architecture | `scripts/tests/tile-pipeline/verify-red-baseline.js` |
| 23 | Per-System Vertical Isolation (All 14 Systems) | `scripts/test-system.js` |
| 24 | Post-Audit Remediation Behavioral Regression (`52` tests) | `scripts/tests/regression/post-audit-remediation.test.js` |
| 25 | Camera Motion Studio & Marker-Link Retiming | `scripts/tests/camera-motion/camera-motion.test.js` |

### Mandatory Pre-Commit Verification Sequence
> **Windows PowerShell 5.1:** Use `; if ($LASTEXITCODE -eq 0) { ... }` instead of `&&`.

```powershell
npm run assemble
if ($LASTEXITCODE -eq 0) { npm run audit:boundaries }
if ($LASTEXITCODE -eq 0) { npm run build }
if ($LASTEXITCODE -eq 0) { npm run baseline:record }
if ($LASTEXITCODE -eq 0) { npm run verify:release }
```

**Release Gate Definition of Done:**
1. `npm run verify:release` exits with code **`0`** (`[OpenGeo] Release verification passed.`).
2. Version parity (`1.0.0`) holds identically across `package.json`, `package-lock.json`, `CSXS/manifest.xml`, `CSXS/extension.properties`, and `client/js/config.js`.
3. `git status` shows zero unintended temporary artifacts or untracked build scraps.

---

## 14. Strategic Roadmap & Future Extension Opportunities

1. **Custom Vector Pin Icon Library (`08-spatial-pins`):** Expand `spatialPinHost.jsx` with selectable vector glyphs (Airport, Port, Capital Star, Radar, Alert Diamond, Custom SVG Path) synced to Theme Studio and Label Studio `location` plates.
2. **Client-Side Vector Tiles / MVT Renderer (`02-tile-pipeline`):** Optional PBF vector tile rendering with live Theme Studio palette injection for infinitely crisp urban roads, water, and labels.
3. **3D DEM Terrain Displacement (`01-map-viewport` + `03-ae-sync`):** Fetch Terrarium/Mapbox RGB elevation tiles to generate native AE displacement maps and true altitude profiles along routes and paths.
4. **Unified Newsroom Brand Preset Bundle (`.opengeo-preset`):** Export/import a single file combining Theme Studio v2 palette + Label Studio 5-category profiles + basemap + camera easing.
5. **Native Multi-Language UI & RTL Panel Mode (i18n):** Externalize UI copy in `00-platform-kernel` with full English, Arabic (RTL layout), French, and Spanish localization.
6. **Visual Timeline Easing & Choreography Studio (`04-finalize-render`):** Interactive Bézier speed-graph editor wired to `trajectory.syncEasing` and multi-feature `route.stagger` / `path.stagger`.
