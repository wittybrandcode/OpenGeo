/**
 * OpenGeo — PathManagerView (Ring 2: 11-path-studio)
 *
 * Composition Paths Manager drawer, place search dropdown, route switcher,
 * stagger & chase-camera actions mixin for PathStudioModal.
 */
(function () {
  'use strict';

  function cloneNodesSafe(nodes) {
    return (Array.isArray(nodes) ? nodes : []).map(n => {
      const copy = Object.assign({}, n);
      if (Array.isArray(n.inHandle)) copy.inHandle = n.inHandle.slice();
      if (Array.isArray(n.outHandle)) copy.outHandle = n.outHandle.slice();
      return copy;
    });
  }

  const PathManagerView = {
    _onSearchInput(immediate) {
      if (this._searchDebounceTimer) clearTimeout(this._searchDebounceTimer);
      const run = () => {
        const el = this._elements;
        if (!el.searchInput || !el.searchResults) return;
        const query = String(el.searchInput.value || '').trim();
        while (el.searchResults.firstChild) el.searchResults.removeChild(el.searchResults.firstChild);
        if (!query) {
          el.searchResults.style.display = 'none';
          return;
        }
        const matches = [];
        const searchCtx = this.app && this.app.systemContext && this.app.systemContext.search;
        if (searchCtx && typeof searchCtx.parseGeoInput === 'function') {
          try {
            const p = searchCtx.parseGeoInput(query);
            if (p && Number.isFinite(p.lat) && Number.isFinite(p.lng)) {
              matches.push({ name: p.label || `${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}`, lat: p.lat, lng: p.lng, sub: p.source || 'Coordinates' });
            }
          } catch (_e) {}
        }
        if (searchCtx && typeof searchCtx.searchLocalPlaces === 'function') {
          try {
            const local = searchCtx.searchLocalPlaces(query, 6) || [];
            for (let i = 0; i < local.length; i++) {
              if (Number.isFinite(local[i].lat) && Number.isFinite(local[i].lng)) {
                matches.push({ name: local[i].name || local[i].display_name || query, lat: local[i].lat, lng: local[i].lng, sub: local[i].country || 'Place' });
              }
            }
          } catch (_e) {}
        } else {
          const sp = this.app && this.app.searchPanel;
          if (sp && typeof sp.searchLocal === 'function') {
            try {
              const local = sp.searchLocal(query, 6) || [];
              for (let i = 0; i < local.length; i++) {
                if (Number.isFinite(local[i].lat) && Number.isFinite(local[i].lng)) {
                  matches.push({ name: local[i].name || local[i].display_name || query, lat: local[i].lat, lng: local[i].lng, sub: local[i].country || 'Place' });
                }
              }
            } catch (_e) {}
          }
        }
        if (!matches.length) {
          el.searchResults.style.display = 'none';
          return;
        }
        el.searchResults.style.display = 'block';
        for (let i = 0; i < Math.min(6, matches.length); i++) {
          const item = matches[i];
          const row = document.createElement('button');
          row.type = 'button';
          row.className = 'og-studio-search-item';
          row.title = `Add ${item.name} to path`;
          const strong = document.createElement('strong');
          strong.textContent = item.name;
          const sub = document.createElement('span');
          sub.textContent = item.sub;
          row.appendChild(strong);
          row.appendChild(sub);
          row.addEventListener('click', () => {
            this.appendNode(item.lat, item.lng, item.name, true);
            if (this.canvasEditor) this.canvasEditor.focusLatLng(item.lat, item.lng, 6);
            el.searchInput.value = '';
            el.searchResults.style.display = 'none';
          });
          el.searchResults.appendChild(row);
        }
      };
      if (immediate) run();
      else this._searchDebounceTimer = setTimeout(run, 160);
    },

    _getExistingPathFeatures() {
      const fm = this.app && this.app.featureManager;
      const list = (fm && fm.registry && typeof fm.registry.list === 'function')
        ? fm.registry.list()
        : (fm && typeof fm.getFeatures === 'function' ? fm.getFeatures() : []);
      return list.filter(f => f && (
        f.type === 'path' ||
        (f.previewPayload && f.previewPayload.dataset === 'ground-path') ||
        String(f.id || '').indexOf('path-') === 0
      ));
    },

    _findPathFeature(featureId) {
      return this._getExistingPathFeatures().find(f => f.id === featureId) || null;
    },

    _loadPathFeatureForEdit(item, opts = {}) {
      if (!item) return;
      this.editingFeatureId = item.id;
      const saved = (item.previewPayload && item.previewPayload.pathState) || null;
      this.state = Object.assign(this._defaultState(), saved || { name: item.name || 'Road Route' });
      if (saved && Array.isArray(saved.nodes) && saved.nodes.length >= 2) {
        this.state.nodes = cloneNodesSafe(saved.nodes);
      }
      this._loadedEditSnapshot = JSON.parse(JSON.stringify(this.state));
      this._undoStack = [];
      this._redoStack = [];
      this._userEditedName = true;
      this.selectedNodeIndex = 0;
      this.previewProgress = 1;
      this._invalidateGeometry();
      this._syncSwitcherUI();
      this._syncDomFromState();
      this._renderManagerList();
      if (!opts.skipFit && this.canvasEditor) this.canvasEditor.fitToNodes(this.state.nodes);
    },

    _syncSwitcherUI() {
      const el = this._elements;
      const items = this._getExistingPathFeatures();
      if (el.managerCountLabel) el.managerCountLabel.textContent = `Paths (${items.length})`;
      if (el.staggerBtn) el.staggerBtn.style.display = items.length >= 2 ? 'inline-flex' : 'none';
      if (el.newBtn) el.newBtn.style.display = this.editingFeatureId ? 'inline-flex' : 'none';
      if (el.activeSelect) {
        while (el.activeSelect.firstChild) el.activeSelect.removeChild(el.activeSelect.firstChild);
        if (items.length > 0) {
          el.activeSelect.style.display = 'inline-block';
          const newOpt = document.createElement('option');
          newOpt.value = '';
          newOpt.textContent = '+ New Ground Path';
          el.activeSelect.appendChild(newOpt);
          for (let i = 0; i < items.length; i++) {
            const opt = document.createElement('option');
            opt.value = items[i].id;
            opt.textContent = items[i].name || items[i].id;
            if (items[i].id === this.editingFeatureId) opt.selected = true;
            el.activeSelect.appendChild(opt);
          }
        } else {
          el.activeSelect.style.display = 'none';
        }
      }
    },

    _createActionIconSvg(kind) {
      if (typeof document === 'undefined' || typeof document.createElementNS !== 'function') {
        const s = document.createElement('span');
        s.textContent = kind;
        return s;
      }
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '2');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      const addPath = d => {
        const p = document.createElementNS(ns, 'path');
        p.setAttribute('d', d);
        svg.appendChild(p);
      };
      if (kind === 'eye') {
        addPath('M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z');
        const c = document.createElementNS(ns, 'circle');
        c.setAttribute('cx', '12'); c.setAttribute('cy', '12'); c.setAttribute('r', '3');
        svg.appendChild(c);
      } else if (kind === 'eye-off') {
        addPath('M9.88 9.88a3 3 0 1 0 4.24 4.24');
        addPath('M10.73 5.08A10.43 10.43 0 0 1 12 5c6.5 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68');
        addPath('M6.61 6.61A13.526 13.526 0 0 0 2 12s3.5 7 10 7a9.74 9.74 0 0 0 5.39-1.61');
        addPath('m2 2 20 20');
      } else if (kind === 'copy') {
        addPath('M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2');
        addPath('M8 2h8v4H8z');
      } else if (kind === 'crosshair') {
        const c = document.createElementNS(ns, 'circle');
        c.setAttribute('cx', '12'); c.setAttribute('cy', '12'); c.setAttribute('r', '7');
        svg.appendChild(c);
        addPath('M12 2v3M12 19v3M2 12h3M19 12h3');
      } else if (kind === 'video') {
        addPath('m22 8-6 4 6 4V8Z');
        const r = document.createElementNS(ns, 'rect');
        r.setAttribute('x', '2'); r.setAttribute('y', '6'); r.setAttribute('width', '14'); r.setAttribute('height', '12'); r.setAttribute('rx', '2');
        svg.appendChild(r);
      } else if (kind === 'trash') {
        addPath('M3 6h18');
        addPath('M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6');
        addPath('M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2');
      }
      return svg;
    },

    _renderManagerList() {
      const listEl = this._elements.managerList;
      if (!listEl || typeof document === 'undefined') return;
      while (listEl.firstChild) listEl.removeChild(listEl.firstChild);

      const items = this._getExistingPathFeatures();
      if (this._elements.managerCountLabel) {
        this._elements.managerCountLabel.textContent = `Paths (${items.length})`;
      }
      if (this._elements.staggerBtn) {
        const aeCount = items.filter(p => p.hostPresent).length;
        this._elements.staggerBtn.style.display = aeCount >= 2 ? 'inline-block' : 'none';
      }

      if (!items.length) {
        const empty = document.createElement('div');
        empty.className = 'og-studio-manager-empty';
        empty.textContent = 'No ground paths in this composition yet. Edit or draw a path on the map, import GeoJSON / GPX, or click Scan Comp.';
        listEl.appendChild(empty);
        return;
      }

      const fm = this.app && this.app.featureManager;
      items.forEach(item => {
        const p = item.previewPayload || {};
        const ps = p.pathState || {};
        const nodes = Array.isArray(ps.nodes) ? ps.nodes : [];
        const stops = Array.isArray(p.pathStops) ? p.pathStops : [];
        const firstNode = nodes[0] || stops[0] || {};
        const lastNode = nodes[nodes.length - 1] || stops[stops.length - 1] || {};
        const startCol = firstNode.color || '#10b981';
        const endCol = lastNode.color || ps.color || '#f59e0b';
        const roadCol = ps.color || '#f59e0b';
        const vehLabel = (ps.vehicleStyle && ps.vehicleStyle !== 'none') ? String(ps.vehicleStyle).toUpperCase() : 'PATH';
        const distText = Number.isFinite(Number(p.distanceKm)) ? `${Math.round(p.distanceKm).toLocaleString()} km` : '';
        const stopsText = stops.length ? `${stops.length} stops` : '';
        const layersText = (item.ae && item.ae.layerCount) ? `${item.ae.layerCount} layers` : (item.hostPresent ? 'In AE' : 'Preview');

        const card = document.createElement('div');
        card.className = 'og-studio-card' + (item.id === this.editingFeatureId ? ' active' : '');
        card.setAttribute('data-path-id', item.id);

        const top = document.createElement('div');
        top.className = 'og-studio-card-top';
        const title = document.createElement('span');
        title.className = 'og-studio-card-title';
        title.textContent = item.name || ps.name || item.id;
        const badge = document.createElement('span');
        badge.className = 'og-studio-card-badge';
        badge.textContent = vehLabel;
        top.appendChild(title);
        top.appendChild(badge);

        const visual = document.createElement('div');
        visual.className = 'og-studio-card-visual';
        const dA = document.createElement('span');
        dA.className = 'og-studio-card-dot';
        dA.style.backgroundColor = startCol;
        const nA = document.createElement('span');
        nA.className = 'og-studio-card-endpoint';
        nA.textContent = firstNode.name || 'Start';
        const line = document.createElement('span');
        line.className = 'og-studio-card-line';
        line.style.backgroundColor = roadCol;
        const nB = document.createElement('span');
        nB.className = 'og-studio-card-endpoint';
        nB.textContent = lastNode.name || 'End';
        const dB = document.createElement('span');
        dB.className = 'og-studio-card-dot';
        dB.style.backgroundColor = endCol;
        visual.appendChild(dA);
        visual.appendChild(nA);
        visual.appendChild(line);
        visual.appendChild(nB);
        visual.appendChild(dB);

        const metaRow = document.createElement('div');
        metaRow.className = 'og-studio-card-meta';
        const leftMeta = document.createElement('span');
        leftMeta.textContent = [distText, stopsText, layersText].filter(Boolean).join(' • ');
        const rightMeta = document.createElement('span');
        rightMeta.textContent = item.hostPresent ? ((item.ae && item.ae.pathMeta && item.ae.pathMeta.pathState) ? 'AE Synced' : 'In AE') : 'Preview';
        metaRow.appendChild(leftMeta);
        metaRow.appendChild(rightMeta);

        const actions = document.createElement('div');
        actions.className = 'og-studio-card-actions';

        const makeBtn = (icon, titleTxt, isDanger, onClick) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'og-studio-card-btn' + (isDanger ? ' danger' : '');
          b.title = titleTxt;
          b.setAttribute('aria-label', titleTxt);
          b.appendChild(this._createActionIconSvg(icon));
          b.addEventListener('click', (e) => {
            e.stopPropagation();
            onClick();
          });
          return b;
        };

        actions.appendChild(makeBtn(item.visible !== false ? 'eye' : 'eye-off', item.visible !== false ? 'Hide path' : 'Show path', false, async () => {
          if (fm && typeof fm.setVisibility === 'function') {
            await fm.setVisibility(item.id, item.visible === false);
            this._renderManagerList();
            if (this.canvasEditor) this.canvasEditor.scheduleRender();
          }
        }));
        if (item.hostPresent) {
          actions.appendChild(makeBtn('crosshair', 'Select path layers in After Effects', false, async () => {
            if (fm && typeof fm.selectPathInAE === 'function') await fm.selectPathInAE(item.id);
          }));
          actions.appendChild(makeBtn('video', 'Auto-keyframe AE Chase Camera along this path', false, async () => {
            if (fm && typeof fm.flyCameraAlongPath === 'function' && typeof GeoPathMath !== 'undefined' && nodes.length >= 2) {
              const keys = GeoPathMath.computeChaseCameraKeyframes(ps, { duration: ps.revealDuration || 5 });
              if (keys.length) {
                await fm.flyCameraAlongPath(keys);
                this._toast(`Created ${keys.length} Chase Camera keyframes for "${item.name}"!`, 'success');
              }
            }
          }));
        }
        actions.appendChild(makeBtn('copy', 'Duplicate ground path', false, async () => {
          if (fm && typeof fm.duplicatePath === 'function') {
            const dup = await fm.duplicatePath(item.id);
            this._syncSwitcherUI();
            this._renderManagerList();
            if (dup && dup.featureId) {
              const created = this._findPathFeature(dup.featureId);
              if (created) this._loadPathFeatureForEdit(created);
            }
          }
        }));
        actions.appendChild(makeBtn('trash', 'Delete path from AE and OpenGeo', true, async () => {
          if (!fm || typeof fm.deleteFeature !== 'function') return;
          const ok = (this.app && this.app.dialog && typeof this.app.dialog.confirm === 'function')
            ? await this.app.dialog.confirm({
                title: 'Delete Ground Path',
                message: `Delete “${item.name}” from After Effects and OpenGeo?`,
                confirmLabel: 'Delete', cancelLabel: 'Cancel', danger: true
              })
            : true;
          if (!ok) return;
          await fm.deleteFeature(item.id);
          if (this.editingFeatureId === item.id) this.startNewPath();
          this._syncSwitcherUI();
          this._renderManagerList();
        }));

        card.appendChild(top);
        card.appendChild(visual);
        card.appendChild(metaRow);
        card.appendChild(actions);
        card.addEventListener('click', () => this._loadPathFeatureForEdit(item));
        listEl.appendChild(card);
      });
    },

    async _scanCompositionPaths() {
      const fm = this.app && this.app.featureManager;
      if (!fm || typeof fm.reconcileHost !== 'function') return;
      try {
        await fm.reconcileHost();
        this._syncSwitcherUI();
        this._renderManagerList();
        const count = this._getExistingPathFeatures().length;
        this._toast(`Found ${count} ground path${count === 1 ? '' : 's'} in active composition.`, 'info');
      } catch (err) {
        this._toast(`Scan failed: ${(err && err.message) || err}`, 'error');
      }
    },

    async _staggerAllPaths() {
      const fm = this.app && this.app.featureManager;
      if (!fm || typeof fm.staggerPaths !== 'function') return;
      const items = this._getExistingPathFeatures().filter(f => f.hostPresent);
      if (items.length < 2) {
        this._toast('Need at least 2 ground paths in AE to stagger.', 'warning');
        return;
      }
      await fm.staggerPaths(items.map(f => f.id), 0.5);
      this._toast(`Staggered ${items.length} ground paths sequentially in AE timeline!`, 'success');
    },

    async _flyChaseCamera() {
      const fm = this.app && this.app.featureManager;
      if (!fm || typeof fm.flyCameraAlongPath !== 'function' || typeof GeoPathMath === 'undefined') return;
      const keyframes = GeoPathMath.computeChaseCameraKeyframes(this.state, {
        duration: this.state.revealDuration
      });
      if (!keyframes.length) return;
      await fm.flyCameraAlongPath(keyframes);
      this._toast(`Created ${keyframes.length} Chase Camera keyframes along path!`, 'success');
    },

    _disposeManagerView() {
      if (this._searchDebounceTimer) {
        clearTimeout(this._searchDebounceTimer);
        this._searchDebounceTimer = null;
      }
      const el = this._elements || {};
      if (el.managerList) {
        while (el.managerList.firstChild) el.managerList.removeChild(el.managerList.firstChild);
      }
      if (el.searchResults) {
        while (el.searchResults.firstChild) el.searchResults.removeChild(el.searchResults.firstChild);
        el.searchResults.style.display = 'none';
      }
    }
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = PathManagerView;
  }
  if (typeof window !== 'undefined') {
    window.PathManagerView = PathManagerView;
  }
})();

