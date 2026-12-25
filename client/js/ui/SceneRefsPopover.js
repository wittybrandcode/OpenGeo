/**
 * OpenGeo — SceneRefsPopover (Ring 0: 00-platform-kernel)
 *
 * Shared, DOM-safe floating filter popover for toggling Cross-System Scene
 * Reference layers (Arcs, Paths, Regions, Pins, Labels, Magnetic Snap, Opacity)
 * consistently across every Feature Studio.
 */
(function () {
  'use strict';

  class SceneRefsPopover {
    constructor(sceneFacade) {
      this._scene = sceneFacade || null;
      this._el = null;
      this._anchorBtn = null;
      this._onFitScene = null;
      this._excludeFeatureId = null;
      this._onDocClick = (e) => {
        if (!this._el || this._el.style.display === 'none') return;
        if (this._el.contains(e.target) || (this._anchorBtn && this._anchorBtn.contains(e.target))) return;
        this.close();
      };
      this._onDocKey = (e) => {
        if (e && e.key === 'Escape' && this._el && this._el.style.display !== 'none') {
          e.preventDefault();
          if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
          this.close();
        }
      };
      if (typeof document !== 'undefined') {
        document.addEventListener('mousedown', this._onDocClick);
        document.addEventListener('keydown', this._onDocKey, true);
      }
    }

    _ensureEl() {
      if (this._el || typeof document === 'undefined') return this._el;
      const box = document.createElement('div');
      box.className = 'og-studio-scene-popover';
      box.id = 'og-studio-scene-popover';
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-label', 'Project Scene Reference Layers');
      box.style.display = 'none';
      document.body.appendChild(box);
      this._el = box;
      return box;
    }

    toggle(anchorBtn, options = {}) {
      const box = this._ensureEl();
      if (!box) return;
      const isOpen = box.style.display !== 'none' && this._anchorBtn === anchorBtn;
      if (isOpen) {
        this.close();
        return;
      }
      this._anchorBtn = anchorBtn || null;
      this._onFitScene = typeof options.onFitScene === 'function' ? options.onFitScene : null;
      this._excludeFeatureId = options.excludeFeatureId || null;
      this._renderContents();
      box.style.display = 'flex';
      this._positionAt(anchorBtn);
    }

    close() {
      if (this._el) this._el.style.display = 'none';
    }

    _positionAt(anchorBtn) {
      if (!this._el || !anchorBtn || typeof anchorBtn.getBoundingClientRect !== 'function') return;
      const r = anchorBtn.getBoundingClientRect();
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1200;
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
      const popH = Math.min(vh - 16, Math.max(180, this._el.offsetHeight || 260));
      const left = Math.max(8, Math.min(vw - 236, r.left));
      const desiredTop = r.bottom + 6;
      const top = Math.max(8, Math.min(vh - popH - 8, desiredTop));
      this._el.style.left = `${Math.round(left)}px`;
      this._el.style.top = `${Math.round(top)}px`;
    }

    _renderContents() {
      if (!this._el || !this._scene) return;
      while (this._el.firstChild) this._el.removeChild(this._el.firstChild);

      const prefs = this._scene.getPrefs();
      const counts = this._scene.getSummary(this._excludeFeatureId);

      // Header row
      const head = document.createElement('div');
      head.className = 'og-studio-scene-pop-head';
      const title = document.createElement('span');
      title.textContent = `Project Scene (${counts.total})`;
      const masterWrap = document.createElement('label');
      masterWrap.className = 'og-studio-scene-master';
      const masterChk = document.createElement('input');
      masterChk.type = 'checkbox';
      masterChk.checked = prefs.enabled !== false;
      masterChk.title = 'Toggle all project reference overlays';
      masterChk.addEventListener('change', () => {
        this._scene.setPrefs({ enabled: masterChk.checked });
        this._renderContents();
      });
      const masterTxt = document.createElement('span');
      masterTxt.textContent = prefs.enabled ? 'On' : 'Off';
      masterWrap.appendChild(masterChk);
      masterWrap.appendChild(masterTxt);
      head.appendChild(title);
      head.appendChild(masterWrap);
      this._el.appendChild(head);

      // Layer checkboxes
      const rows = [
        { key: 'routes', label: 'Route Arcs', count: counts.routes, dot: '#f59e0b' },
        { key: 'paths', label: 'Ground Paths', count: counts.paths, dot: '#38bdf8' },
        { key: 'regions', label: 'Regions & GeoJSON', count: counts.regions, dot: '#10b981' },
        { key: 'pins', label: 'Spatial Pins', count: counts.pins, dot: '#60a5fa' }
      ];
      const list = document.createElement('div');
      list.className = 'og-studio-scene-pop-list';
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const row = document.createElement('label');
        row.className = 'og-studio-scene-pop-row';
        const chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.checked = prefs[r.key] !== false;
        chk.disabled = !prefs.enabled;
        chk.addEventListener('change', () => this._scene.setPrefs({ [r.key]: chk.checked }));
        const dot = document.createElement('span');
        dot.className = 'og-studio-scene-dot';
        dot.style.backgroundColor = r.dot;
        const txt = document.createElement('span');
        txt.className = 'og-studio-scene-row-label';
        txt.textContent = r.label;
        const badge = document.createElement('span');
        badge.className = 'og-studio-scene-row-count';
        badge.textContent = String(r.count);
        row.appendChild(chk);
        row.appendChild(dot);
        row.appendChild(txt);
        row.appendChild(badge);
        list.appendChild(row);
      }
      this._el.appendChild(list);

      // Options row: Labels + Magnetic Snap
      const opts = document.createElement('div');
      opts.className = 'og-studio-scene-pop-opts';
      for (const opt of [
        { key: 'labels', label: 'Ref Labels' },
        { key: 'snap', label: 'Magnetic Snap' }
      ]) {
        const lbl = document.createElement('label');
        lbl.className = 'og-studio-scene-pop-opt';
        const chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.checked = prefs[opt.key] !== false;
        chk.disabled = !prefs.enabled;
        chk.addEventListener('change', () => this._scene.setPrefs({ [opt.key]: chk.checked }));
        const sp = document.createElement('span');
        sp.textContent = opt.label;
        lbl.appendChild(chk);
        lbl.appendChild(sp);
        opts.appendChild(lbl);
      }
      this._el.appendChild(opts);

      // Opacity slider
      const opRow = document.createElement('div');
      opRow.className = 'og-studio-scene-pop-opacity';
      const opLbl = document.createElement('span');
      opLbl.textContent = `Opacity ${Math.round((prefs.opacity || 0.58) * 100)}%`;
      const opRange = document.createElement('input');
      opRange.type = 'range';
      opRange.min = '20';
      opRange.max = '90';
      opRange.value = String(Math.round((prefs.opacity || 0.58) * 100));
      opRange.disabled = !prefs.enabled;
      opRange.title = 'Adjust reference overlay opacity';
      opRange.addEventListener('input', () => {
        const val = Math.max(20, Math.min(90, Number(opRange.value) || 58));
        opLbl.textContent = `Opacity ${val}%`;
        this._scene.setPrefs({ opacity: val / 100 });
      });
      opRow.appendChild(opLbl);
      opRow.appendChild(opRange);
      this._el.appendChild(opRow);

      // Optional Fit Scene button
      if (this._onFitScene) {
        const fitBtn = document.createElement('button');
        fitBtn.type = 'button';
        fitBtn.className = 'og-studio-tiny-btn og-studio-scene-fit-btn';
        fitBtn.title = 'Fit all project elements into the map view';
        fitBtn.textContent = 'Fit Entire Project Scene';
        fitBtn.addEventListener('click', () => {
          this._onFitScene();
          this.close();
        });
        this._el.appendChild(fitBtn);
      }
    }

    dispose() {
      if (typeof document !== 'undefined') {
        document.removeEventListener('mousedown', this._onDocClick);
        document.removeEventListener('keydown', this._onDocKey);
      }
      if (this._el && this._el.parentNode) {
        this._el.parentNode.removeChild(this._el);
      }
      this._el = null;
      this._anchorBtn = null;
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SceneRefsPopover };
  }
  if (typeof window !== 'undefined') {
    window.SceneRefsPopover = SceneRefsPopover;
  }
})();

