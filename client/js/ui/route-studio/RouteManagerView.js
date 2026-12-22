/** Route Arc Studio — Comp Routes Manager, Quick Search & File Import (Ring 2: 10-route-arc-studio) */
(function () {
  'use strict';

  const RouteManagerView = {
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
        addPath('M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6');
        addPath('M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2');
      }
      return svg;
    },

    _renderManagerList() {
      const el = this._elements;
      const routes = this._getExistingRouteFeatures();
      if (el.managerCountLabel) {
        el.managerCountLabel.textContent = `Routes (${routes.length})`;
      }
      if (el.staggerBtn) {
        const aeCount = routes.filter(r => r.hostPresent).length;
        el.staggerBtn.style.display = aeCount >= 2 ? 'inline-block' : 'none';
      }
      const listEl = el.managerList;
      if (!listEl) return;
      while (listEl.firstChild) listEl.removeChild(listEl.firstChild);

      if (!routes.length) {
        const empty = document.createElement('div');
        empty.className = 'og-studio-manager-empty';
        empty.textContent = 'No routes in this composition yet. Pick Start (A) and End (B) on the map or click Scan Comp.';
        listEl.appendChild(empty);
        return;
      }

      const fm = this.app && this.app.featureManager;
      routes.forEach(item => {
        const p = item.previewPayload || {};
        const rs = p.routeState || {};
        const meta = (item.ae && item.ae.routeMeta) || {};
        const startCol = rs.startDiscColor || '#10b981';
        const endCol = rs.endDiscColor || rs.color || '#f59e0b';
        const arcCol = rs.color || '#f59e0b';
        const modeText = rs.arcMode === 'arch3d'
          ? '3D Arch'
          : (rs.arcMode === 'curved2d' ? '2D Curve' : (rs.arcMode === 'line' ? 'Line' : 'Geodesic'));
        const distText = Number.isFinite(Number(p.distanceKm))
          ? `${Math.round(p.distanceKm).toLocaleString()} km`
          : '';
        const layersCount = (item.ae && item.ae.layerCount) ? `${item.ae.layerCount} layers` : (item.hostPresent ? 'In AE' : 'Preview');

        const card = document.createElement('div');
        card.className = 'og-studio-card' + (item.id === this._editingFeatureId ? ' active' : '');
        card.setAttribute('data-route-id', item.id);

        const top = document.createElement('div');
        top.className = 'og-studio-card-top';
        const title = document.createElement('span');
        title.className = 'og-studio-card-title';
        title.textContent = item.name || rs.name || item.id;
        const badge = document.createElement('span');
        badge.className = 'og-studio-card-badge route-card-badge';
        badge.textContent = modeText;
        top.appendChild(title);
        top.appendChild(badge);

        const visual = document.createElement('div');
        visual.className = 'og-studio-card-visual';
        const dA = document.createElement('span');
        dA.className = 'og-studio-card-dot';
        dA.style.backgroundColor = startCol;
        const nA = document.createElement('span');
        nA.className = 'og-studio-card-endpoint';
        nA.textContent = rs.startName || 'A';
        const line = document.createElement('span');
        line.className = 'og-studio-card-line';
        line.style.backgroundColor = arcCol;
        const nB = document.createElement('span');
        nB.className = 'og-studio-card-endpoint';
        nB.textContent = rs.endName || 'B';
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
        leftMeta.textContent = [distText, layersCount].filter(Boolean).join(' • ');
        const rightMeta = document.createElement('span');
        rightMeta.textContent = item.hostPresent ? (meta.routeState ? 'AE Synced' : 'In AE') : 'Preview';
        metaRow.appendChild(leftMeta);
        metaRow.appendChild(rightMeta);

        const actions = document.createElement('div');
        actions.className = 'og-studio-card-actions';

        const makeBtn = (icon, label, titleTxt, isDanger, onClick) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'og-studio-card-btn' + (isDanger ? ' danger' : '');
          b.title = titleTxt;
          b.setAttribute('aria-label', titleTxt);
          b.appendChild(this._createActionIconSvg(icon));
          if (label) {
            const sp = document.createElement('span');
            sp.textContent = label;
            b.appendChild(sp);
          }
          b.addEventListener('click', (e) => {
            e.stopPropagation();
            onClick();
          });
          return b;
        };

        actions.appendChild(makeBtn(item.visible ? 'eye' : 'eye-off', '', item.visible ? 'Hide route' : 'Show route', false, async () => {
          if (fm && typeof fm.setVisibility === 'function') {
            await fm.setVisibility(item.id, !item.visible);
            this._renderManagerList();
          }
        }));
        if (item.hostPresent) {
          actions.appendChild(makeBtn('crosshair', '', 'Select route layers in After Effects', false, async () => {
            if (fm && typeof fm.selectRouteInAE === 'function') {
              await fm.selectRouteInAE(item.id);
            }
          }));
          actions.appendChild(makeBtn('video', '', 'Auto-fly AE camera along this route', false, async () => {
            await this._flyCameraForState(rs.startLat !== undefined ? rs : this.state);
          }));
        }
        actions.appendChild(makeBtn('copy', '', 'Duplicate route', false, async () => {
          if (fm && typeof fm.duplicateRoute === 'function') {
            const dup = await fm.duplicateRoute(item.id);
            this._syncSwitcherUI();
            this._renderManagerList();
            if (dup && dup.featureId) {
              const created = this._findRouteFeature(dup.featureId);
              if (created) this._loadRouteFeatureForEdit(created);
            }
          }
        }));
        actions.appendChild(makeBtn('trash', '', 'Delete route from AE and OpenGeo', true, async () => {
          if (!fm || typeof fm.deleteFeature !== 'function') return;
          const ok = (this.app && this.app.dialog && typeof this.app.dialog.confirm === 'function')
            ? await this.app.dialog.confirm({
                title: 'Delete Route Arc',
                message: `Delete “${item.name}” from After Effects and OpenGeo?`,
                confirmLabel: 'Delete', cancelLabel: 'Cancel', danger: true
              })
            : true;
          if (!ok) return;
          await fm.deleteFeature(item.id);
          if (this._editingFeatureId === item.id) {
            this._editingFeatureId = null;
            this._loadedEditSnapshot = null;
          }
          this._syncSwitcherUI();
          this._renderManagerList();
        }));

        card.addEventListener('click', () => this._loadRouteFeatureForEdit(item));
        card.appendChild(top);
        card.appendChild(visual);
        card.appendChild(metaRow);
        card.appendChild(actions);
        listEl.appendChild(card);
      });
    },

    _syncSwitcherUI() {
      const el = this._elements;
      const routes = this._getExistingRouteFeatures();
      if (el.activeSelect) {
        while (el.activeSelect.firstChild) el.activeSelect.removeChild(el.activeSelect.firstChild);
        if (routes.length > 0) {
          const newOpt = document.createElement('option');
          newOpt.value = '';
          newOpt.textContent = '+ New Route Arc';
          if (!this._editingFeatureId) newOpt.selected = true;
          el.activeSelect.appendChild(newOpt);
          routes.forEach(r => {
            const opt = document.createElement('option');
            opt.value = r.id;
            opt.textContent = r.name || r.id;
            if (r.id === this._editingFeatureId) opt.selected = true;
            el.activeSelect.appendChild(opt);
          });
          el.activeSelect.style.display = 'inline-block';
        } else {
          el.activeSelect.style.display = 'none';
        }
      }
      if (el.newBtn) {
        el.newBtn.style.display = this._editingFeatureId ? 'inline-block' : 'none';
      }
      if (el.createBtn) {
        const lbl = el.createBtn.querySelector ? (el.createBtn.querySelector('span') || el.createBtn) : el.createBtn;
        lbl.textContent = 'Apply Route Arc';
      }
    },

    _renderExtraNodesUI() {
      const el = this._elements;
      if (!el.extraNodesSection || !el.extraNodesList) return;
      while (el.extraNodesList.firstChild) el.extraNodesList.removeChild(el.extraNodesList.firstChild);

      const isFan = this._fanTargets.length > 0;
      const items = isFan ? this._fanTargets : this._waypoints;
      if (!items.length) {
        el.extraNodesSection.style.display = 'none';
        if (el.createBtn) {
          const lbl = el.createBtn.querySelector ? (el.createBtn.querySelector('span') || el.createBtn) : el.createBtn;
          lbl.textContent = 'Apply Route Arc';
        }
        return;
      }

      el.extraNodesSection.style.display = 'block';
      if (el.extraNodesTitle) {
        el.extraNodesTitle.textContent = isFan
          ? `Hub & Spoke Targets (${items.length})`
          : `Multi-Stop Waypoints (${items.length})`;
      }
      if (el.createBtn) {
        const lbl = el.createBtn.querySelector ? (el.createBtn.querySelector('span') || el.createBtn) : el.createBtn;
        lbl.textContent = isFan
          ? `Apply ${items.length} Fan Arcs`
          : `Apply ${items.length + 1} Connected Legs`;
      }

      items.forEach((node, idx) => {
        const chip = document.createElement('span');
        chip.className = 'route-extra-chip' + (isFan ? ' fan' : '');
        const txt = document.createElement('span');
        txt.textContent = `${idx + 1}. ${node.name}`;
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'route-extra-chip-remove';
        rm.title = `Remove ${node.name}`;
        rm.textContent = '×';
        rm.addEventListener('click', () => {
          items.splice(idx, 1);
          this._renderExtraNodesUI();
          this._updateMetricsAndFooter();
          this._scheduleMapRender();
        });
        chip.appendChild(txt);
        chip.appendChild(rm);
        el.extraNodesList.appendChild(chip);
      });
    }

    /**
     * Local CSV / GPX File Importer (B3) via FileReader.
     */,

    _handleImportFile(file) {
      if (!file || typeof FileReader === 'undefined' || typeof GeoRouteMath === 'undefined') return;
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const parsed = GeoRouteMath.parseRouteImportText(String(reader.result || ''), file.name || '');
          if (!parsed.routes || !parsed.routes.length) {
            if (typeof globalEventBus !== 'undefined') {
              globalEventBus.emit('toast:show', { message: 'No valid routes found in file. Expected CSV (startName,sLat,sLng,endName,eLat,eLng) or GPX.', type: 'warning' });
            }
            return;
          }
          if (parsed.format === 'gpx' || parsed.routes.length === 1) {
            const r0 = parsed.routes[0];
            this._editingFeatureId = null;
            this._loadedEditSnapshot = null;
            this.state.startName = r0.startName;
            this.state.startLat = r0.startLat;
            this.state.startLng = r0.startLng;
            this.state.endName = r0.endName;
            this.state.endLat = r0.endLat;
            this.state.endLng = r0.endLng;
            if (r0.color) this.state.color = r0.color;
            this.state.name = `${r0.startName} → ${r0.endName}`;
            this._waypoints = Array.isArray(parsed.waypoints) ? parsed.waypoints.slice() : [];
            this._fanTargets = [];
            this._syncSwitcherUI();
            this._syncDomFromState();
            this._renderExtraNodesUI();
            this._fitEndpoints();
            if (typeof globalEventBus !== 'undefined') {
              globalEventBus.emit('toast:show', {
                message: `Loaded ${parsed.format.toUpperCase()} route (${this._waypoints.length} intermediate stops).`,
                type: 'success'
              });
            }
            return;
          }
          // Multi-route CSV batch import!
          const payloads = parsed.routes.map((r, idx) => GeoRouteMath.buildRoutePayload(Object.assign({}, this.state, {
            featureId: `route-csv-${Date.now().toString(36)}-${idx + 1}`,
            name: `${r.startName} → ${r.endName}`,
            startName: r.startName,
            startLat: r.startLat,
            startLng: r.startLng,
            endName: r.endName,
            endLat: r.endLat,
            endLng: r.endLng,
            color: r.color || this.state.color,
            referenceZoom: this.app && this.app.mapState ? this.app.mapState.compZoom : 4
          })));
          const fm = this.app && this.app.featureManager;
          if (fm && typeof fm.drawBatchRoutes === 'function') {
            this.close();
            await fm.drawBatchRoutes(payloads, 0.35);
            if (typeof globalEventBus !== 'undefined') {
              globalEventBus.emit('toast:show', {
                message: `Imported ${payloads.length} CSV routes with auto-stagger!`,
                type: 'success'
              });
            }
          }
        } catch (err) {
          if (typeof globalEventBus !== 'undefined') {
            globalEventBus.emit('toast:show', { message: 'Import failed: ' + err.message, type: 'error' });
          }
        }
      };
      reader.readAsText(file);
    }

    /**
     * Trigger Auto-Fly Camera Along Route in AE (C1).
     */,

    async _flyCameraForState(routeState) {
      this._readStateFromDom();
      const fm = this.app && this.app.featureManager;
      if (!fm || typeof fm.flyCameraAlongRoute !== 'function') {
        if (typeof globalEventBus !== 'undefined') {
          globalEventBus.emit('toast:show', { message: 'Auto-Fly Camera requires an active AE composition.', type: 'warning' });
        }
        return;
      }
      try {
        await fm.flyCameraAlongRoute(routeState || this.state);
        if (typeof globalEventBus !== 'undefined') {
          globalEventBus.emit('toast:show', { message: 'Auto-Fly Camera keyframes added to OpenGeo Controller!', type: 'success' });
        }
      } catch (err) {
        if (typeof globalEventBus !== 'undefined') {
          globalEventBus.emit('toast:show', { message: 'Auto-Fly Camera failed: ' + err.message, type: 'error' });
        }
      }
    },

    _runQuickSearch(rawQuery, pickFirstOnEnter = false) {
      const q = String(rawQuery || '').trim();
      const box = this._elements.searchResults;
      if (!q || q.length < 2) {
        this._closeSearchResults();
        return;
      }

      const matches = [];
      // 1. Check SystemContext geo parser (Google Maps URLs, decimal coords, DMS)
      const searchCtx = this.app && this.app.systemContext && this.app.systemContext.search;
      if (searchCtx && typeof searchCtx.parseGeoInput === 'function') {
        const parsed = searchCtx.parseGeoInput(q);
        if (parsed && Number.isFinite(parsed.lat) && Number.isFinite(parsed.lng)) {
          matches.push({
            name: parsed.label || `${parsed.lat.toFixed(3)}, ${parsed.lng.toFixed(3)}`,
            subtitle: 'Coordinates',
            lat: parsed.lat,
            lng: parsed.lng
          });
        }
      }

      // 2. Offline GeoDataRepository countries & cities
      const repo = this.app && this.app.geoDataRepository;
      if (repo && typeof repo.searchPlaces === 'function') {
        try {
          const found = repo.searchPlaces(q, 8) || [];
          for (let i = 0; i < found.length; i++) {
            const p = found[i];
            if (p && Number.isFinite(p.lat) && Number.isFinite(p.lng)) {
              matches.push({
                name: p.name || p.nameEn || q,
                subtitle: p.country || p.type || 'Place',
                lat: p.lat,
                lng: p.lng
              });
            }
          }
        } catch (_e) {}
      } else if (repo && typeof repo.query === 'function') {
        try {
          const countries = repo.query({ dataset: 'countries_50m.json', searchTerm: q }) || [];
          for (let i = 0; i < Math.min(8, countries.length); i++) {
            const f = countries[i];
            const props = (f && f.properties) || {};
            const lp = f && f.labelPoint;
            if (lp && Number.isFinite(lp[0]) && Number.isFinite(lp[1])) {
              const ll = typeof MercatorProjection !== 'undefined' && typeof MercatorProjection.worldToLatLng === 'function'
                ? MercatorProjection.worldToLatLng(lp[0], lp[1])
                : (typeof MercatorMath !== 'undefined' && typeof MercatorMath.worldToLatLng === 'function'
                  ? MercatorMath.worldToLatLng(lp[0], lp[1])
                  : { lng: (lp[0] / 262144) * 360 - 180, lat: Math.atan(Math.sinh(Math.PI * (1 - (2 * lp[1]) / 262144))) * (180 / Math.PI) });
              matches.push({
                name: props.name || props.NAME || props.ADMIN || q,
                subtitle: props.iso_a2 || props.ISO_A2 || 'Country',
                lat: ll.lat,
                lng: ll.lng
              });
            }
          }
        } catch (_e) {}
      }

      if (pickFirstOnEnter && matches.length > 0) {
        this._selectSearchResult(matches[0]);
        return;
      }

      if (!box) return;
      while (box.firstChild) box.removeChild(box.firstChild);
      if (!matches.length) {
        box.classList.remove('open');
        return;
      }
      const targetRole = this._pickMode === 'pick-end' ? 'end' : 'start';
      const targetBadge = targetRole === 'end' ? 'Set B' : 'Set A';
      matches.slice(0, 8).forEach(m => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'og-studio-search-item';
        const nameSpan = document.createElement('span');
        nameSpan.textContent = m.name;
        const meta = document.createElement('small');
        meta.textContent = `${m.subtitle} • ${targetBadge}`;
        btn.appendChild(nameSpan);
        btn.appendChild(meta);
        btn.addEventListener('click', () => this._selectSearchResult(m));
        box.appendChild(btn);
      });
      box.classList.add('open');
    },

    _selectSearchResult(match) {
      const role = this._pickMode === 'pick-end' ? 'end' : 'start';
      this._assignEndpoint(role, match.lat, match.lng, { labelName: match.name });
      if (role === 'start') {
        this._hasPickedStart = true;
        if (!this._hasPickedEnd) this._setPickMode('pick-end');
      } else {
        this._hasPickedEnd = true;
      }
      if (this._elements.searchInput) this._elements.searchInput.value = '';
      this._closeSearchResults();
      this._fitEndpoints();
    },

    _closeSearchResults() {
      if (this._elements.searchResults) {
        this._elements.searchResults.classList.remove('open');
      }
    },

    _updateMetricsAndFooter() {
      if (typeof GeoRouteMath === 'undefined') return;
      const km = GeoRouteMath.haversineDistanceKm(
        this.state.startLat, this.state.startLng,
        this.state.endLat, this.state.endLng
      );
      const bearing = GeoRouteMath.initialBearingDeg(
        this.state.startLat, this.state.startLng,
        this.state.endLat, this.state.endLng
      );
      if (this._elements.metricsBadge) {
        const useMiles = this.state.distanceUnit === 'mi';
        const val = useMiles ? km * 0.621371 : km;
        const unit = useMiles ? 'mi' : 'km';
        const valStr = val >= 100 ? Math.round(val).toLocaleString() : val.toFixed(1);
        this._elements.metricsBadge.textContent = `${valStr} ${unit} • ${Math.round(bearing)}°`;
      }
      if (this._elements.footerSummary) {
        const modeLabel = this.state.arcMode === 'arch3d'
          ? `True 3D Arch (Curv=${this.state.archCurvature ?? 100}%${this.state.autoArchHeight ? ', Auto Z' : `, Z=${this.state.zArchElevation}`})`
          : (this.state.arcMode === 'curved2d'
            ? `2D Curve (${this.state.curveBend}%)`
            : (this.state.arcMode === 'line' ? 'Straight Line (0%)' : 'Geodesic SLERP'));
        const extraLabel = this._fanTargets.length > 0
          ? ` • ${this._fanTargets.length} Fan Targets`
          : (this._waypoints.length > 0 ? ` • ${this._waypoints.length + 1} Legs` : '');
        this._elements.footerSummary.textContent = `${modeLabel}${extraLabel} • ${this.state.startName || 'A'} → ${this.state.endName || 'B'}`;
      }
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
      if (el.extraNodesList) {
        while (el.extraNodesList.firstChild) el.extraNodesList.removeChild(el.extraNodesList.firstChild);
      }
      if (el.searchResults) {
        while (el.searchResults.firstChild) el.searchResults.removeChild(el.searchResults.firstChild);
        el.searchResults.classList.remove('open');
      }
    }
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { RouteManagerView };
  }
  if (typeof window !== 'undefined') {
    window.RouteManagerView = RouteManagerView;
  }
})();
