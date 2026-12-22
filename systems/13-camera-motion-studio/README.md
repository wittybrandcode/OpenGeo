# 13 — Camera Motion Studio (`systems/13-camera-motion-studio`)

- **Ring:** `2` (Isolated Feature Studio)
- **CSS Prefix:** `.cm-*`
- **DOM Root:** `#camera-motion-modal`
- **Z-Index:** `var(--z-modal-backdrop, 2000)`
- **Depends On:** `00-platform-kernel`, `01-map-viewport`, `07-feature-registry`

## Responsibilities
Provides ready-made **5-DOF camera choreography** (`Latitude`, `Longitude`, `Zoom`, `Pitch`, `Bearing`) through a zero-snap **Live Viewfinder + Map Pins** interface:
- **12 Presets** across 4 categories (`Reveal`, `Orbit`, `Travel`, `Scene`).
- **Unified Shot-Framing Modes (`_stageMode`):**
  - `frameA` (`Target Frame` / `1. Start A`): Emerald live viewfinder; panning, wheel-zoom, right-drag/Shift+drag 3D tilt & bearing, double-click centering, and quick search update `shotA` live and auto-capture `thumbA` on settle.
  - `frameB` (`+ End B` / `2. End B`): Amber live viewfinder; auto-promotes `1-Shot` presets to `Parabolic Fly-To` preserving duration without snapping the map on first entry.
  - `map` (`Map Pins`): Open overview map showing exact rotated camera footprint rectangles, draggable `14px` A/B pins (`18px` hit target), double-click pin to edit its viewfinder, and floating tools (`Drag Pins`, `Click -> A`, `Click -> B`).
- **Pure Math Engine (`CameraMotionGenerator.js`):** Sparse parabolic apex (eliminating mid-air stalls), unbroken 2-key `-360..+360` orbits, `AUTO_BEZIER` path waypoints, aspect-aware `BBox Fit`, independent per-channel sampling, and sampled tile budget warnings.
- **After Effects Host Engine (`host/modules/cameraMotionHost.jsx`):**
  - Pure ES3 / ASCII, single Undo Group, **Two-Pass** keyframe + easing writer.
  - **Default Clean Timeline (`applyMode: 'replace-all'`):** Clears prior camera keys, expressions, and `CAM IN / OUT` markers before applying new motion (`replace-range` and `insert` remain selectable).
  - **Two Control Modes:**
    - `keyframes` (default): Native AE keyframes preserving Graph Editor & Bezier curves. When `addMarkers: true` on an owned timeline, attaches **`// OPENGEO_CAM_MOTION_LINK`** (`valueAtTime(kS + u * kSpan)` with dynamic `key(1).time..key(numKeys).time`) so dragging `CAM IN` / `CAM OUT` moves and stretches the keyframed animation seamlessly.
    - `markers`: Zero-keyframe **`// OPENGEO_CAM_MOTION`** expression driven purely by draggable `CAM IN` / `CAM OUT` markers.
  - `camera.readKeyframes` reports `controlMode` (`static | keyframes | keyframes-linked | markers`), `markerRange`, and proportionally remapped timestamps/pre-expression poses for linked timelines.
- **Zero Direct `this.app.*` Coupling:** Uses frozen `SystemContext` facades (`comp.getSize`, `comp.getCompZoom`, `camera.previewPose`, `camera.queueTrajectoryPreview`, `bridge`, `features`, `search`, `events`).

## Bridge Commands Owned
- `camera.applyMotionPreset`
- `camera.readKeyframes`

## Events Owned
- `camera-motion:applied`

## Tests
- `systems/13-camera-motion-studio/tests/camera-motion-studio.isolation.test.js`
- `scripts/tests/camera-motion/camera-motion.test.js`
