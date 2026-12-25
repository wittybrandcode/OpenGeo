/**
 * LayersPanelInteractions — Resizable 1/3 Splitter & Smooth Pointer Drag-and-Drop Mixin
 * Ring 1 (07-feature-registry): Mixed onto LayersPanel.prototype.
 */
(function () {
  'use strict';

  const LayersPanelInteractions = {
    _getWidthBounds() {
      const winW = (typeof window !== 'undefined' && Number.isFinite(window.innerWidth) && window.innerWidth > 0)
        ? window.innerWidth : 1200;
      const maxW = Math.max(240, Math.floor(winW / 3));
      const minW = Math.min(maxW, 240);
      const defaultW = Math.min(maxW, Math.max(minW, Math.round(winW * 0.28)));
      return { winW, minW, maxW, defaultW };
    },

    _applyPanelWidth(widthPx, persist = false) {
      if (!this.panel) return 0;
      const { winW, minW, maxW } = this._getWidthBounds();
      const clamped = Math.max(minW, Math.min(maxW, Math.round(Number(widthPx) || minW)));
      this.panel.style.setProperty('--feature-layers-width', `${clamped}px`);
      this.panel.style.width = `${clamped}px`;
      if (this.widthHud) {
        const pct = Math.min(33, Math.round((clamped / winW) * 100));
        this.widthHud.textContent = `${clamped}px · ${pct}%`;
      }
      if (persist) {
        try {
          if (typeof localStorage !== 'undefined') localStorage.setItem(this._widthStorageKey, String(clamped));
        } catch (_e) {}
      }
      return clamped;
    },

    _restorePanelWidth() {
      if (!this.panel) return;
      let saved = null;
      try {
        if (typeof localStorage !== 'undefined') {
          const raw = Number(localStorage.getItem(this._widthStorageKey));
          if (Number.isFinite(raw) && raw >= 200) saved = raw;
        }
      } catch (_e) {}
      const { defaultW } = this._getWidthBounds();
      this._applyPanelWidth(saved !== null ? saved : defaultW, false);
    },

    _clampCurrentWidth() {
      if (!this.panel) return;
      const raw = parseFloat(this.panel.style.width)
        || (this.panel.getBoundingClientRect ? this.panel.getBoundingClientRect().width : 0);
      const { defaultW } = this._getWidthBounds();
      this._applyPanelWidth(raw > 0 ? raw : defaultW, false);
    },

    _resetPanelWidth() {
      const { defaultW } = this._getWidthBounds();
      this._applyPanelWidth(defaultW, true);
    },

    _startResize(e) {
      if (!this.panel || !e || e.button !== 0) return;
      e.preventDefault();
      const rect = this.panel.getBoundingClientRect();
      this._resizeState = { startX: e.clientX, startWidth: rect.width || this._getWidthBounds().defaultW };
      this.panel.classList.add('is-resizing');
      if (typeof document !== 'undefined' && document.body) document.body.style.cursor = 'col-resize';
      this._applyPanelWidth(this._resizeState.startWidth, false);
    },

    _handleResizeMove(e) {
      if (!this._resizeState || !e) return;
      const delta = this._resizeState.startX - e.clientX;
      this._applyPanelWidth(this._resizeState.startWidth + delta, false);
    },

    _endResize() {
      if (!this._resizeState) return;
      const curW = this.panel
        ? (parseFloat(this.panel.style.width) || this._resizeState.startWidth)
        : this._resizeState.startWidth;
      this._resizeState = null;
      if (this.panel) this.panel.classList.remove('is-resizing');
      if (typeof document !== 'undefined' && document.body) document.body.style.cursor = '';
      this._applyPanelWidth(curW, true);
    },

    _resolveTypeMeta(item) {
      const payload = item && item.previewPayload;
      const probe = `${(item && item.sourceId) || ''} ${(item && item.layerName) || ''} ${(item && item.name) || ''}`.toLowerCase();
      const isContinent = (item && item.type === 'continent')
        || (payload && String(payload.elevationRole || '').toLowerCase() === 'continent')
        || /(^|[^a-z0-9])(continent_[a-z]{2,4}|world_continents)($|[^a-z0-9])/.test(probe);
      if (isContinent) return { icon: 'globe', tag: 'Continent' };
      switch (item && item.type) {
        case 'country': return { icon: 'hexagon', tag: 'Country' };
        case 'geojson': return { icon: 'layers', tag: 'GeoJSON' };
        case 'route': return { icon: 'navigation', tag: 'Route Arc' };
        case 'path': return { icon: 'route', tag: 'Ground Path' };
        case 'pin': return { icon: 'map-pin', tag: 'Spatial Pin' };
        default: return { icon: 'shapes', tag: String((item && item.type) || 'Vector') };
      }
    },

    _beginRowPointerDrag(e, item, row, fromHandle) {
      if (!e || e.button !== 0 || !this.listElement) return;
      if (!fromHandle && e.target && e.target.closest('button, input, label, a')) return;
      if (this.listElement.querySelectorAll('.feature-layer-row').length < 2) return;
      const rect = row.getBoundingClientRect();
      this._dragState = {
        featureId: item.id,
        name: item.name || item.id,
        row,
        startX: e.clientX,
        startY: e.clientY,
        threshold: fromHandle ? 3 : 6,
        active: false,
        ghost: null,
        ghostSlotEl: null,
        panelRect: this.panel ? this.panel.getBoundingClientRect() : rect,
        targetId: null,
        position: null
      };
      if (fromHandle) e.preventDefault();
    },

    _handleDragMove(e) {
      const st = this._dragState;
      if (!st || !e || !this.listElement) return;
      if (!st.active) {
        if (Math.hypot(e.clientX - st.startX, e.clientY - st.startY) < st.threshold) return;
        st.active = true;
        st.row.classList.add('is-dragging');
        if (typeof document !== 'undefined' && document.body) {
          document.body.style.cursor = 'grabbing';
          const ghost = document.createElement('div');
          ghost.className = 'feature-layer-drag-ghost';
          ghost.style.width = `${Math.max(180, Math.round(st.panelRect.width - 14))}px`;
          ghost.style.left = `${Math.round(st.panelRect.left + 7)}px`;
          const grip = document.createElement('span');
          grip.className = 'feature-layer-drag-ghost-grip';
          const gi = document.createElement('i');
          gi.setAttribute('data-lucide', 'grip-vertical');
          grip.appendChild(gi);
          const label = document.createElement('span');
          label.className = 'feature-layer-drag-ghost-name';
          label.textContent = st.name;
          const slot = document.createElement('span');
          slot.className = 'feature-layer-drag-ghost-slot';
          slot.textContent = '#01';
          ghost.appendChild(grip);
          ghost.appendChild(label);
          ghost.appendChild(slot);
          document.body.appendChild(ghost);
          st.ghost = ghost;
          st.ghostSlotEl = slot;
          if (typeof lucide !== 'undefined') lucide.createIcons({ root: ghost });
        }
      }
      if (st.ghost) {
        st.ghost.style.top = `${Math.round(e.clientY - 18)}px`;
      }
      const listRect = this.listElement.getBoundingClientRect();
      if (e.clientY < listRect.top + 28) this.listElement.scrollTop -= 8;
      else if (e.clientY > listRect.bottom - 28) this.listElement.scrollTop += 8;

      const rows = Array.from(this.listElement.querySelectorAll('.feature-layer-row'));
      rows.forEach(r => r.classList.remove('drop-before', 'drop-after'));
      const ids = rows.map(r => r.dataset.featureId);
      const dragIdx = ids.indexOf(st.featureId);
      let chosenRow = null;
      let chosenPos = null;
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const rr = r.getBoundingClientRect();
        if (e.clientY < rr.top + rr.height / 2) {
          chosenRow = r;
          chosenPos = 'before';
          break;
        }
        chosenRow = r;
        chosenPos = 'after';
      }
      let predictedSlot = dragIdx >= 0 ? dragIdx + 1 : 1;
      if (chosenRow && chosenRow !== st.row) {
        chosenRow.classList.add(chosenPos === 'before' ? 'drop-before' : 'drop-after');
        st.targetId = chosenRow.dataset.featureId || null;
        st.position = chosenPos;
        const withoutDrag = ids.filter(id => id !== st.featureId);
        const toIdx = withoutDrag.indexOf(st.targetId);
        if (toIdx !== -1) predictedSlot = (chosenPos === 'before' ? toIdx : toIdx + 1) + 1;
      } else {
        st.targetId = null;
        st.position = null;
      }
      if (st.ghostSlotEl) {
        st.ghostSlotEl.textContent = `#${String(Math.max(1, Math.min(rows.length, predictedSlot))).padStart(2, '0')}`;
      }
    },

    _endRowDrag() {
      const st = this._dragState;
      if (!st) return;
      const wasActive = st.active;
      const dragId = st.featureId;
      const targetId = st.targetId;
      const position = st.position;
      this._cancelRowDrag();
      if (!wasActive || !targetId || !position || targetId === dragId) return;
      const mgr = this.featureManager || (this.app && this.app.featureManager);
      if (!this.featureRegistry || !mgr || typeof mgr.reorderFeatures !== 'function') return;
      const ids = (typeof this.featureRegistry.listTopFirst === 'function'
        ? this.featureRegistry.listTopFirst()
        : this.featureRegistry.list().reverse()).map(it => it.id);
      const fromIdx = ids.indexOf(dragId);
      if (fromIdx === -1) return;
      ids.splice(fromIdx, 1);
      const toIdx = ids.indexOf(targetId);
      if (toIdx === -1) return;
      ids.splice(position === 'before' ? toIdx : toIdx + 1, 0, dragId);
      this._lastDroppedId = dragId;
      this._run(() => mgr.reorderFeatures(ids));
    },

    _cancelRowDrag() {
      const st = this._dragState;
      if (!st) return;
      this._dragState = null;
      if (st.row) st.row.classList.remove('is-dragging');
      if (st.ghost && st.ghost.parentNode) st.ghost.parentNode.removeChild(st.ghost);
      if (this.listElement) {
        Array.from(this.listElement.querySelectorAll('.feature-layer-row')).forEach(r => {
          r.classList.remove('drop-before', 'drop-after', 'is-dragging');
        });
      }
      if (typeof document !== 'undefined' && document.body && !this._resizeState) {
        document.body.style.cursor = '';
      }
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = LayersPanelInteractions;
  if (typeof window !== 'undefined') window.LayersPanelInteractions = LayersPanelInteractions;
})();

