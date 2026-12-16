# 00-platform-kernel — Platform Kernel & Shared UI Primitives

- **Ring:** Ring 0 — Platform Kernel
- **Depends On:** _None (Root Kernel)_
- **CSS Prefix:** `og-`
- **Isolated Test Command:** `npm run test:system -- platform-kernel`

## Owned Assets

- **Client Scripts (26):** `client/lib/lucide.min.js`, `client/lib/CSInterface.js`, `client/lib/turf.min.js`, `client/js/core/NodeRuntime.js`, `client/js/core/StoragePathService.js`, `client/js/config.js`, `client/js/events/EventBus.js`, `client/js/events/EventContracts.js`, `client/js/core/StateContracts.js`, `client/js/core/SecurityPolicy.js`, `client/js/core/NetworkPolicy.js`, `client/js/core/VersionMigrations.js`, `client/js/core/PreferencesStore.js`, `client/js/core/StateHydrator.js`, `client/js/core/OperationLogger.js`, `client/js/core/OperationSnapshot.js`, `client/js/core/ApplicationLifecycle.js`, `client/js/core/SystemContext.js`, `client/js/core/JobManager.js`, `client/js/core/AEBridge.js`, `client/js/ui/Toast.js`, `client/js/ui/TooltipManager.js`, `client/js/ui/OperationPresenter.js`, `client/js/ui/DialogManager.js`, `client/js/ui/ToolbarController.js`, `client/js/app.js`
- **Stylesheets (9):** `client/css/modules/01-tokens.css`, `client/css/modules/02-base.css`, `client/css/modules/03-layout.css`, `client/css/modules/06-bottom-bar.css`, `client/css/modules/10-dialogs.css`, `client/css/modules/12-feedback.css`, `client/css/modules/13-responsive.css`, `client/css/modules/13b-studio-shell.css`, `client/css/modules/13c-studio-controls.css`
- **HTML Partials (2):** `client/partials/01-app-shell.html`, `client/partials/07-modals-merge-and-dialog.html`
- **Host ExtendScript (3):** `host/modules/json2.jsx`, `host/modules/helpers.jsx`, `host/modules/bridgeDispatcher.jsx`
- **Bridge Commands (1):** `project.getState`
- **Network Capabilities:** fetch=none | xhr=none

## Architectural Guardrails

- Every file added to or removed from this system MUST be updated in `system.manifest.json`, then run `npm run assemble` to sync `config/systems.registry.json` and `client/index.html`.
- Never import or reference globals from peer Ring 2 systems (`B-01`). Use `app.systemContext` and `FeatureTypeRegistry` instead.
- Keep every new file `<= 900` lines (`B-05`) and use independent `if (module.exports)` + `if (window)` exports inside IIFEs (`B-06`).
