# 12-settings-providers — Settings, Tile Providers & Encrypted API Vault

- **Ring:** Ring 2 — Independent Feature Studio
- **Depends On:** `00-platform-kernel`, `02-tile-pipeline`
- **CSS Prefix:** `settings-`
- **DOM Root ID:** `#provider-settings-modal`
- **Isolated Test Command:** `npm run test:system -- settings-providers`

## Owned Assets

- **Client Scripts (3):** `client/js/core/ProviderManager.js`, `client/js/ui/ProviderSettingsModal.js`, `client/js/ui/SettingsPanel.js`
- **Stylesheets (1):** `client/css/modules/09-settings.css`
- **HTML Partials (1):** `client/partials/02-overlays-and-settings.html`
- **Host ExtendScript (0):** _None_
- **Bridge Commands (0):** _None_
- **Network Capabilities:** fetch=none | xhr=none

## Architectural Guardrails

- Every file added to or removed from this system MUST be updated in `system.manifest.json`, then run `npm run assemble` to sync `config/systems.registry.json` and `client/index.html`.
- Never import or reference globals from peer Ring 2 systems (`B-01`). Use `app.systemContext` and `FeatureTypeRegistry` instead.
- Keep every new file `<= 900` lines (`B-05`) and use independent `if (module.exports)` + `if (window)` exports inside IIFEs (`B-06`).
