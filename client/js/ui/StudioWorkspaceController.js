/**
 * OpenGeo — StudioWorkspaceController (Ring 0: 00-platform-kernel)
 *
 * Orchestrates the Unified Tabbed Studio Workspace across independent Ring 2
 * Feature Studios (GeoJSON, Route Arc, Ground Path, Spatial Pins, and any
 * future Ring 2 studio) WITHOUT creating any Ring 2 peer coupling (B-01 = 0).
 *
 * Responsibilities:
 *  - Dynamic Tab Registration (`registerTab`)
 *  - Seamless Camera Handoff (`lat`, `lng`, `zoom`) across tab switches
 *  - Unified Top Tab Strip rendering with live feature counts per system
 *  - Cross-Studio Feature Jump (`jumpToFeature`, triggered by Alt+Double-Click)
 */
(function () {
  'use strict';

  class StudioWorkspaceController {
    constructor(app) {
      this._app = app || {};
      this._tabs = new Map();
      this._activeTabId = null;
      this._sharedCamera = null;
      this._registryUnsub = null;
      this._switching = false;
    }

    registerTab(def) {
      if (!def || !def.id) throw new Error('StudioWorkspaceController.registerTab requires an id.');
      const entry = {
        id: String(def.id),
        label: String(def.label || def.id),
        icon: String(def.icon || 'layers'),
        order: Number.isFinite(Number(def.order)) ? Number(def.order) : 50,
        featureTypes: Array.isArray(def.featureTypes) ? def.featureTypes.slice() : [],
        open: typeof def.open === 'function' ? def.open : null,
        close: typeof def.close === 'function' ? def.close : null,
        isOpen: typeof def.isOpen === 'function' ? def.isOpen : null,
        getCamera: typeof def.getCamera === 'function' ? def.getCamera : null,
        getCount: typeof def.getCount === 'function' ? def.getCount : null
      };
      this._tabs.set(entry.id, entry);
      this._ensureRegistrySubscription();
      this.refreshTabStrips();
      return entry;
    }

    listTabs() {
      return Array.from(this._tabs.values()).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    }

    getActiveTabId() {
      if (this._activeTabId) {
        const t = this._tabs.get(this._activeTabId);
        if (t && (!t.isOpen || t.isOpen())) return this._activeTabId;
      }
      for (const tab of this._tabs.values()) {
        if (tab.isOpen && tab.isOpen()) {
          this._activeTabId = tab.id;
          return tab.id;
        }
      }
      return null;
    }

    _seedCameraFromMainViewport() {
      const vp = this._app && this._app.viewport;
      if (vp && Number.isFinite(Number(vp.centerLat)) && Number.isFinite(Number(vp.centerLng))) {
        return {
          centerLat: Number(vp.centerLat),
          centerLng: Number(vp.centerLng),
          zoom: Number.isFinite(Number(vp.zoom)) ? Number(vp.zoom) : 4
        };
      }
      const ms = this._app && this._app.mapState;
      if (ms && Number.isFinite(Number(ms.latitude)) && Number.isFinite(Number(ms.longitude))) {
        return {
          centerLat: Number(ms.latitude),
          centerLng: Number(ms.longitude),
          zoom: Number.isFinite(Number(ms.zoom)) ? Number(ms.zoom) : 4
        };
      }
      return null;
    }

    syncCameraFrom(tabId, camera) {
      if (!camera || !Number.isFinite(Number(camera.centerLat)) || !Number.isFinite(Number(camera.centerLng))) return;
      this._sharedCamera = {
        centerLat: Number(camera.centerLat),
        centerLng: Number(camera.centerLng),
        zoom: Number.isFinite(Number(camera.zoom)) ? Number(camera.zoom) : (this._sharedCamera ? this._sharedCamera.zoom : 4)
      };
      if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.emit === 'function') {
        globalEventBus.emit('studio:cameraSynced', Object.assign({ tabId: String(tabId || '') }, this._sharedCamera));
      }
    }

    getSharedCamera() {
      return this._sharedCamera ? Object.assign({}, this._sharedCamera) : this._seedCameraFromMainViewport();
    }

    openTab(tabId, options = {}) {
      const target = this._tabs.get(String(tabId || ''));
      if (!target || !target.open) return false;
      if (this._switching) return false;
      this._switching = true;

      try {
        const prevId = this.getActiveTabId();
        const prevTab = prevId && prevId !== target.id ? this._tabs.get(prevId) : null;

        // Capture live camera from previous tab (or main viewport if opening fresh)
        if (options.camera && Number.isFinite(Number(options.camera.centerLat))) {
          this._sharedCamera = Object.assign({}, options.camera);
        } else if (prevTab && prevTab.getCamera) {
          const prevCam = prevTab.getCamera();
          if (prevCam && Number.isFinite(Number(prevCam.centerLat))) {
            this._sharedCamera = Object.assign({}, prevCam);
          }
        } else if (!this._sharedCamera) {
          this._sharedCamera = this._seedCameraFromMainViewport();
        }

        const openOpts = Object.assign({}, options, {
          camera: this._sharedCamera ? Object.assign({}, this._sharedCamera) : null,
          preserveCamera: options.preserveCamera !== undefined ? Boolean(options.preserveCamera) : Boolean(prevTab)
        });

        // Open new tab BEFORE closing previous tab to eliminate visual flicker
        const scene = this._app && this._app.systemContext && this._app.systemContext.scene;
        if (scene && typeof scene.closePopover === 'function') scene.closePopover();

        this._activeTabId = target.id;
        target.open(openOpts);

        if (prevTab && prevTab.close) {
          prevTab.close({ switchingTab: true, cancelling: true });
        }

        this.refreshTabStrips();
        if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.emit === 'function') {
          globalEventBus.emit('studio:tabChanged', { tabId: target.id, previousTabId: prevId || null });
        }
        return true;
      } finally {
        this._switching = false;
      }
    }

    switchTab(tabId) {
      if (String(tabId || '') === this.getActiveTabId()) return true;
      return this.openTab(tabId, { preserveCamera: true });
    }

    jumpToFeature(featureId) {
      if (!featureId) return false;
      const reg = this._app && this._app.featureRegistry;
      const item = reg && typeof reg.get === 'function' ? reg.get(featureId) : null;
      if (!item) return false;
      for (const tab of this.listTabs()) {
        if (tab.featureTypes.includes(item.type)) {
          return this.openTab(tab.id, { featureId: item.id, preserveCamera: true });
        }
      }
      return false;
    }

    _countForTab(tab) {
      if (tab.getCount) {
        try { return Math.max(0, Number(tab.getCount()) || 0); } catch (_e) {}
      }
      const reg = this._app && this._app.featureRegistry;
      if (!reg || typeof reg.list !== 'function' || !tab.featureTypes.length) return 0;
      return reg.list().filter(it => it && tab.featureTypes.includes(it.type)).length;
    }

    _ensureRegistrySubscription() {
      if (this._registryUnsub) return;
      const reg = this._app && this._app.featureRegistry;
      if (reg && typeof reg.onChange === 'function') {
        this._registryUnsub = reg.onChange(() => this.refreshTabStrips());
      }
    }

    renderTabStrip(slotEl, activeTabId) {
      if (!slotEl || typeof document === 'undefined') return;
      while (slotEl.firstChild) slotEl.removeChild(slotEl.firstChild);

      const bar = document.createElement('div');
      bar.className = 'og-studio-tabbar';
      bar.setAttribute('role', 'tablist');
      bar.setAttribute('aria-label', 'OpenGeo Unified Studio Workspaces');

      const brand = document.createElement('span');
      brand.className = 'og-studio-tabbar-brand';
      brand.textContent = 'STUDIO';
      bar.appendChild(brand);

      const tabsWrap = document.createElement('div');
      tabsWrap.className = 'og-studio-tabbar-tabs';

      const tabs = this.listTabs();
      for (let i = 0; i < tabs.length; i++) {
        const tab = tabs[i];
        const isActive = tab.id === activeTabId;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'og-studio-tabbar-btn' + (isActive ? ' active' : '');
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
        btn.dataset.studioTab = tab.id;
        btn.title = `Switch to ${tab.label} workspace (keeps current map view)`;

        const ico = document.createElement('i');
        ico.setAttribute('data-lucide', tab.icon);
        btn.appendChild(ico);

        const lbl = document.createElement('span');
        lbl.className = 'og-studio-tabbar-label';
        lbl.textContent = tab.label;
        btn.appendChild(lbl);

        const cnt = this._countForTab(tab);
        if (cnt > 0) {
          const badge = document.createElement('span');
          badge.className = 'og-studio-tabbar-count';
          badge.textContent = String(cnt);
          btn.appendChild(badge);
        }

        btn.addEventListener('click', () => {
          if (!isActive) this.switchTab(tab.id);
        });
        tabsWrap.appendChild(btn);
      }
      bar.appendChild(tabsWrap);

      const hint = document.createElement('span');
      hint.className = 'og-studio-tabbar-hint';
      hint.textContent = 'Alt+DblClick ref to jump';
      bar.appendChild(hint);

      slotEl.appendChild(bar);
      if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
        try { lucide.createIcons({ root: bar }); } catch (_e) {}
      }
    }

    refreshTabStrips() {
      if (typeof document === 'undefined') return;
      const slots = document.querySelectorAll('.og-studio-tabbar-slot[data-studio-tabbar]');
      for (let i = 0; i < slots.length; i++) {
        const slot = slots[i];
        const ownerTabId = slot.getAttribute('data-studio-tabbar') || this.getActiveTabId();
        this.renderTabStrip(slot, ownerTabId);
      }
    }

    dispose() {
      if (this._registryUnsub) {
        try { this._registryUnsub(); } catch (_e) {}
        this._registryUnsub = null;
      }
      this._tabs.clear();
      this._activeTabId = null;
      this._sharedCamera = null;
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { StudioWorkspaceController };
  }
  if (typeof window !== 'undefined') {
    window.StudioWorkspaceController = StudioWorkspaceController;
  }
})();

