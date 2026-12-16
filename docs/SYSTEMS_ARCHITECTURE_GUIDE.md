# OpenGeo — Vertical Systems Separation & Isolation Architecture Guide

> **Authoritative Developer Handbook** — Version `1.0.0`
> Enforced mechanically on every commit & release via `npm run assemble:check`, `npm run audit:boundaries`, `npm run test:system`, and `npm run verify:release`.

---

## 1. The 3-Ring Isolation Model

OpenGeo is organized into **13 vertical systems** across **3 strict concentric rings**. Dependency arrows may ONLY point inward (`Ring 2 -> Ring 1 -> Ring 0`). Cycles and peer Ring 2 cross-references are mechanically rejected.

| Ring | Role | Systems |
| :---: | :--- | :--- |
| **Ring 0** | **Platform Kernel** — zero domain knowledge, shared UI `.og-studio-*` primitives, EventBus, AEBridge, `SystemContext` | `00-platform-kernel` |
| **Ring 1** | **Core Engine & Extension Points** — viewport, 4K tile pipeline, AE live sync, finalize, project maps, `FeatureTypeRegistry`, Host `OPENGEO_VECTOR_RIG_HANDLERS` | `01-map-viewport`, `02-tile-pipeline`, `03-ae-sync`, `04-finalize-render`, `05-project-maps`, `07-feature-registry` |
| **Ring 2** | **Independent Feature Studios** — isolated domains with **ZERO** peer global coupling (`B-01`) and **ZERO** cross-studio CSS leaks (`B-03`) | `06-search-atlas`, `08-spatial-pins`, `09-geojson-studio`, `10-route-arc-studio`, `11-path-studio`, `12-settings-providers` |

---

## 2. Vertical System Manifests (`systems/<id>/`)

Each of the 13 systems has a dedicated folder under `systems/<id>/` containing:
1. **`system.manifest.json`** — Single Source of Truth declaring `ring`, `dependsOn`, `cssPrefix`, `globals`, `client.{partials,styles,scripts}`, `host.{includes,commands}`, `capabilities.{networkFetch,networkXhr}`, and `tests[]`.
2. **`README.md`** — Concise system handbook listing owned files, commands, and safe-change rules.
3. **`tests/<short>.isolation.test.js`** — Fast, standalone isolation & contract verification suite.

Running **`npm run assemble`**:
- Reads all `systems/*/system.manifest.json` files
- Validates Ring topology (no cycles, no Ring 2 -> Ring 2 dependencies)
- Syncs `config/systems.registry.json`
- Verifies 100% ownership coverage against `client/index.template.html`, `client/css/style.css`, and `host/index.jsx`
- Deterministically compiles `client/index.html`

---

## 3. Automated Boundary Rules (`B-01` .. `B-08`)

Executed automatically by `npm run audit:boundaries` and `npm run verify:release`:

| Rule | Automated Check |
| :---: | :--- |
| **B-01** | **Zero Ring 2 Peer Coupling:** No Ring 2 script may reference globals owned by another Ring 2 system (0 exceptions). |
| **B-02** | **No New Private `app._*` Reach-Through:** Ring 2 studios use `app.systemContext` instead of `app._*`. |
| **B-03** | **3-Way Studio CSS Isolation:** `09-geojson-studio`, `10-route-arc-studio`, and `11-path-studio` share Ring 0 `.og-studio-*` primitives and never reference peer studio classes. |
| **B-04** | **1:1 Bridge Command Ownership:** Every command in `host/modules/bridgeDispatcher.jsx` belongs to exactly 1 system manifest. |
| **B-05** | **File-Size Ceiling:** All new JS/CSS/JSX modules must stay `<= 900` lines. |
| **B-06** | **CEP `--enable-nodejs` Dual-Export Guard:** IIFE client scripts must use independent `if (module.exports)` AND `if (window)` blocks — never `else if (typeof window !== 'undefined')`. |
| **B-07** | **Deterministic Assembly Parity:** `systems/*/system.manifest.json`, `config/systems.registry.json`, and `client/index.html` must stay byte-exact. |
| **B-08** | **Manifest, Handbook & Isolation Test Parity:** Every system must declare and maintain its `system.manifest.json`, `README.md`, and `.isolation.test.js`. |

---

## 4. How to Add a Brand-New System Safely (5-Step Recipe)

1. Create `systems/13-<your-system>/` with `system.manifest.json`, `README.md`, and `tests/<your-system>.isolation.test.js`.
2. Add your client JS/CSS/partial and optional Host `.jsx` modules (keeping every file `<= 900` lines, using `.og-studio-*` + your own CSS prefix, and registering via `app.featureTypeRegistry.register(...)` & `opengeoVectorRegisterRigHandler(...)`).
3. Include your partial/scripts in `client/index.template.html`, stylesheet in `client/css/style.css`, and any Host `.jsx` in `host/index.jsx`.
4. Run `npm run assemble` and `npm run test:system -- <your-system>` to test your new system in isolation (`< 1s`).
5. Run `npm run baseline:record` followed by `npm run verify:release` — the boundary auditor (`B-01..B-08`) and security auditor mathematically verify your new system cannot break any existing system.

