/**
 * OpenGeo — GeoJSONAdminRegionsView (Ring 2: 09-geojson-studio)
 *
 * Mixin on GeoJSONImportModal providing:
 * - EventBus listener for `geojson:loadCountryRegions` (decoupled from 06-search-atlas)
 * - Context bar inside GeoJSON Studio for switching ADM1 (States) / ADM2 (Districts) and Refresh
 * - Quick country picker inside the empty GeoJSON dropzone (searchable EN / AR / ISO3)
 * - Abortable loading wrapped in StudioBusyOverlay with seamless Local Library synergy
 * Pure DOM creation (ZERO innerHTML).
 */
(function () {
  'use strict';

  const GeoJSONAdminRegionsView = {
    _bindAdminRegionsBus() {
      if (this._adminBusBound) return;
      this._adminBusBound = true;
      this._adminRegionContext = null;
      this._adminAbortController = null;
      this._regionSearchAbort = null;
      this._adminCountries = [];
      this._adminBoundaryService = null;
      this._regionDrawerOpen = false;

      if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.on === 'function') {
        this._adminBusUnsub = globalEventBus.on('geojson:loadCountryRegions', (payload) => {
          this._loadCountryAdminRegions(payload);
        });
        this._osmBusUnsub = globalEventBus.on('geojson:loadOsmRegion', (payload) => {
          this._loadOsmRegionBoundary(payload);
        });
      }
    },

    _initAdminRegionsView() {
      if (this._adminViewInit) return;
      this._adminViewInit = true;
      this._bindAdminRegionsBus();

      this._adminEls = {
        bar: document.getElementById('geojson-admin-context-bar'),
        title: document.getElementById('geojson-admin-title'),
        badge: document.getElementById('geojson-admin-source-badge'),
        adm1Btn: document.getElementById('geojson-admin-adm1-btn'),
        adm2Btn: document.getElementById('geojson-admin-adm2-btn'),
        adm3Btn: document.getElementById('geojson-admin-adm3-btn'),
        refreshBtn: document.getElementById('geojson-admin-refresh-btn'),
        emptyInput: document.getElementById('geojson-empty-country-input'),
        emptyList: document.getElementById('geojson-empty-country-list'),
        emptyLoadBtn: document.getElementById('geojson-empty-country-load-btn'),
        emptyRegionBtn: document.getElementById('geojson-empty-region-search-btn'),
        emptyContinentsQuick: document.getElementById('geojson-empty-continents-quick'),
        regionSearchBtn: document.getElementById('geojson-region-search-btn'),
        regionDrawer: document.getElementById('geojson-region-search-drawer'),
        regionCloseBtn: document.getElementById('geojson-region-drawer-close-btn'),
        regionInput: document.getElementById('geojson-region-search-input'),
        regionSubmitBtn: document.getElementById('geojson-region-search-submit-btn'),
        regionStatus: document.getElementById('geojson-region-search-status'),
        regionResults: document.getElementById('geojson-region-search-results')
      };

      const el = this._adminEls;
      if (el.adm1Btn) {
        this._listen(el.adm1Btn, 'click', () => {
          if (this._adminRegionContext && this._adminRegionContext.mode !== 'osm') {
            this._loadCountryAdminRegions(Object.assign({}, this._adminRegionContext, { level: 'ADM1', forceRefresh: false }));
          }
        });
      }
      if (el.adm2Btn) {
        this._listen(el.adm2Btn, 'click', () => {
          if (this._adminRegionContext && this._adminRegionContext.mode !== 'osm') {
            this._loadCountryAdminRegions(Object.assign({}, this._adminRegionContext, { level: 'ADM2', forceRefresh: false }));
          }
        });
      }
      if (el.adm3Btn) {
        this._listen(el.adm3Btn, 'click', () => {
          if (this._adminRegionContext && this._adminRegionContext.mode !== 'osm') {
            this._loadCountryAdminRegions(Object.assign({}, this._adminRegionContext, { level: 'ADM3', forceRefresh: false }));
          }
        });
      }
      if (el.refreshBtn) {
        this._listen(el.refreshBtn, 'click', () => {
          const ctx = this._adminRegionContext;
          if (!ctx) return;
          if (ctx.mode === 'osm' && !ctx.merged && ctx.osmType && ctx.osmId) {
            this._loadOsmRegionBoundary(Object.assign({}, ctx, { forceRefresh: true, append: false }));
          } else if (ctx.mode !== 'osm') {
            this._loadCountryAdminRegions(Object.assign({}, ctx, { forceRefresh: true }));
          }
        });
      }
      if (el.regionSearchBtn) {
        this._listen(el.regionSearchBtn, 'click', () => this._toggleRegionSearchDrawer());
      }
      if (el.emptyRegionBtn) {
        this._listen(el.emptyRegionBtn, 'click', () => this._toggleRegionSearchDrawer(true));
      }
      if (el.regionCloseBtn) {
        this._listen(el.regionCloseBtn, 'click', () => this._toggleRegionSearchDrawer(false));
      }
      if (el.regionSubmitBtn) {
        this._listen(el.regionSubmitBtn, 'click', () => this._runRegionSearch());
      }
      if (el.regionInput) {
        this._listen(el.regionInput, 'keydown', (e) => {
          if (e && e.key === 'Enter') {
            e.preventDefault();
            this._runRegionSearch();
          }
        });
      }
      if (el.emptyLoadBtn) {
        this._listen(el.emptyLoadBtn, 'click', () => this._triggerEmptyCountryPicker());
      }
      if (el.emptyInput) {
        this._listen(el.emptyInput, 'keydown', (e) => {
          if (e && e.key === 'Enter') {
            e.preventDefault();
            this._triggerEmptyCountryPicker();
          }
        });
      }

      this._populateAdminCountryPicker();
      this._populateContinentsQuickBar();
      this._renderAdminContextBar();
    },

    _normalizeContinentSearch(text) {
      return String(text || '')
        .toLowerCase()
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي')
        .replace(/\s+/g, ' ')
        .trim();
    },

    _getLocalContinents() {
      const searchSvc = this.app && this.app.systemContext && this.app.systemContext.search;
      if (!searchSvc || typeof searchSvc.listContinents !== 'function') return [];
      const list = searchSvc.listContinents();
      return Array.isArray(list) ? list : [];
    },

    _populateContinentsQuickBar() {
      const box = this._adminEls && this._adminEls.emptyContinentsQuick;
      if (!box) return;
      const list = this._getLocalContinents().filter(c => c && c.code !== 'WLD');
      while (box.firstChild) box.removeChild(box.firstChild);
      if (!list.length) {
        box.style.display = 'none';
        return;
      }
      const title = document.createElement('div');
      title.className = 'geojson-empty-continents-title';
      title.textContent = 'Continents (Instant Offline)';
      const grid = document.createElement('div');
      grid.className = 'geojson-empty-continents-grid';

      const allBtn = document.createElement('button');
      allBtn.type = 'button';
      allBtn.className = 'geojson-continent-chip geojson-continent-chip-all';
      allBtn.textContent = 'All 7 Continents';
      allBtn.title = 'Load all 7 continents as selectable layers in GeoJSON Studio';
      allBtn.addEventListener('click', () => this._loadContinentInStudio('ALL', { append: false }));
      grid.appendChild(allBtn);

      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'geojson-continent-chip';
        btn.textContent = c.name;
        btn.title = c.nameAr ? `${c.name} (${c.nameAr}) — Unified Continent Outline` : `${c.name} — Unified Continent Outline`;
        btn.addEventListener('click', () => this._loadContinentInStudio(c.code, { append: false }));
        grid.appendChild(btn);
      }

      box.appendChild(title);
      box.appendChild(grid);
      box.style.display = 'flex';
    },

    _matchLocalContinents(query) {
      const q = this._normalizeContinentSearch(query);
      if (!q || q.length < 2) return [];
      const list = this._getLocalContinents();
      const hits = [];
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        const pool = [c.code, c.name, c.nameAr].concat(c.aliases || []).map(v => this._normalizeContinentSearch(v));
        const matched = pool.some(v => v && (v.indexOf(q) !== -1 || q.indexOf(v) !== -1));
        if (!matched) continue;
        const isAll = c.code === 'WLD';
        hits.push({
          isContinent: true,
          continentCode: isAll ? 'ALL' : c.code,
          key: `continent:${c.code}`,
          name: isAll ? 'All 7 Continents (Selectable)' : (c.nameAr ? `${c.name} · ${c.nameAr}` : c.name),
          displayName: isAll
            ? 'All 7 unified continents as individual selectable regions (Offline)'
            : `Unified continent landmass without country borders (Offline · ${c.ringCount} polygons)`,
          adminType: 'continent'
        });
      }
      return hits;
    },

    async _loadContinentInStudio(continentCode, opts) {
      const searchSvc = this.app && this.app.systemContext && this.app.systemContext.search;
      if (!searchSvc || typeof searchSvc.loadContinentGeoJSON !== 'function') {
        if (typeof globalEventBus !== 'undefined') {
          globalEventBus.emit('toast:show', { message: 'Offline continent loader is unavailable.', type: 'error' });
        }
        return null;
      }
      const append = Boolean(opts && opts.append === true);
      const res = await searchSvc.loadContinentGeoJSON(continentCode);
      if (!res || !res.ok || !res.geojson) {
        if (typeof globalEventBus !== 'undefined') {
          globalEventBus.emit('toast:show', { message: (res && res.message) || 'Could not load continent outline.', type: 'error' });
        }
        return res;
      }

      const ValidatorClass = (typeof window !== 'undefined' && window.GeoJSONValidator) ||
        (typeof GeoJSONValidator !== 'undefined' ? GeoJSONValidator : null);
      if (!ValidatorClass) return null;
      const validator = new ValidatorClass();
      const validation = validator.parse(res.geojson, { rawBytes: res.bytes });
      if (!validation || !validation.ok) {
        if (typeof globalEventBus !== 'undefined') {
          globalEventBus.emit('toast:show', { message: (validation && validation.error && validation.error.message) || 'Continent geometry validation failed.', type: 'error' });
        }
        return null;
      }

      if (append && this.isOpen && this.validation && Array.isArray(this.validation.features) && this.validation.features.length > 0) {
        const SvcClass = (typeof window !== 'undefined' && window.AdminBoundaryService) ||
          (typeof AdminBoundaryService !== 'undefined' ? AdminBoundaryService : null);
        const existingFc = this._buildFeatureCollectionFromValidation();
        const combined = SvcClass && typeof SvcClass.mergeFeatureCollections === 'function'
          ? SvcClass.mergeFeatureCollections(existingFc, res.geojson)
          : { type: 'FeatureCollection', features: (existingFc.features || []).concat(res.geojson.features || []) };
        const mergedVal = validator.parse(combined);
        if (mergedVal && mergedVal.ok) {
          const prevSel = new Set(Array.from(this.selectedIndices || []));
          const prevOverrides = this.featureOverrides ? new Map(this.featureOverrides) : new Map();
          const prevCount = this.validation.features.length;
          for (let fi = prevCount; fi < mergedVal.features.length; fi++) prevSel.add(fi);
          const nextInfo = {
            name: (this.fileInfo && this.fileInfo.name) || res.fileName,
            size: JSON.stringify(combined).length
          };
          this.loadValidatedDataset(mergedVal, nextInfo, {
            uploadAsNew: true,
            preserveExistingSelection: Array.from(prevSel),
            preserveOverrides: prevOverrides
          });
          this._toggleRegionSearchDrawer(false);
          if (typeof globalEventBus !== 'undefined') {
            globalEventBus.emit('toast:show', { message: `Added ${res.name} to current GeoJSON map.`, type: 'success', duration: 3400 });
          }
          return res;
        }
      }

      this._adminRegionContext = {
        mode: 'continent',
        code: res.code,
        name: res.name,
        nameAr: res.nameAr,
        source: 'offline-cache',
        featureCount: res.featureCount,
        fileName: res.fileName
      };
      const fileInfo = { name: res.fileName, size: res.bytes };
      const allIndices = validation.features.map((_, idx) => idx);
      if (this.isOpen) {
        this.loadValidatedDataset(validation, fileInfo, { uploadAsNew: true, preserveExistingSelection: allIndices });
      } else if (this.app && this.app.toolbarController && typeof this.app.toolbarController.openValidatedGeoJSON === 'function') {
        this.app.toolbarController.openValidatedGeoJSON(validation, fileInfo, { uploadAsNew: true });
      } else {
        this.open(validation, fileInfo, { uploadAsNew: true });
      }
      this._toggleRegionSearchDrawer(false);
      this._renderAdminContextBar();
      if (typeof globalEventBus !== 'undefined') {
        globalEventBus.emit('toast:show', {
          message: `Loaded ${res.name} (${res.featureCount} ${res.featureCount === 1 ? 'continent' : 'continents'}) — Offline.`,
          type: 'success',
          duration: 3600
        });
      }
      return res;
    },

    _populateAdminCountryPicker() {
      const listEl = this._adminEls && this._adminEls.emptyList;
      if (!listEl) return;
      const searchSvc = this.app && this.app.systemContext && this.app.systemContext.search;
      const countries = searchSvc && typeof searchSvc.listCountries === 'function' ? searchSvc.listCountries() : [];
      this._adminCountries = Array.isArray(countries) ? countries : [];
      while (listEl.firstChild) listEl.removeChild(listEl.firstChild);
      for (let i = 0; i < this._adminCountries.length; i++) {
        const c = this._adminCountries[i];
        const opt = document.createElement('option');
        opt.value = c.nameAr && c.nameAr !== c.name
          ? `${c.name} · ${c.nameAr} (${c.iso3})`
          : `${c.name} (${c.iso3})`;
        listEl.appendChild(opt);
      }
    },

    _resolvePickerCountry(rawText) {
      const q = String(rawText || '').trim();
      if (!q) return null;
      if (!this._adminCountries || !this._adminCountries.length) {
        this._populateAdminCountryPicker();
      }
      const list = this._adminCountries || [];
      const codeMatch = q.match(/\(([A-Za-z]{3})\)\s*$/);
      if (codeMatch) {
        const iso = codeMatch[1].toUpperCase();
        const found = list.find((c) => c.iso3 === iso);
        if (found) return found;
        return { iso3: iso, name: q.replace(/\s*\([A-Za-z]{3}\)\s*$/, '').trim() || iso, nameAr: '' };
      }
      const qUpper = q.toUpperCase();
      const qLower = q.toLowerCase();
      if (/^[A-Z]{3}$/.test(qUpper)) {
        const byIso = list.find((c) => c.iso3 === qUpper);
        return byIso || { iso3: qUpper, name: qUpper, nameAr: '' };
      }
      return list.find((c) => c.name.toLowerCase() === qLower || (c.nameAr && c.nameAr === q)) ||
        list.find((c) => c.name.toLowerCase().indexOf(qLower) !== -1 || (c.nameAr && c.nameAr.indexOf(q) !== -1)) ||
        null;
    },

    _triggerEmptyCountryPicker() {
      const input = this._adminEls && this._adminEls.emptyInput;
      if (!input) return;
      const raw = String(input.value || '').trim();
      const match = this._resolvePickerCountry(raw);
      if (match) {
        this._loadCountryAdminRegions({ iso3: match.iso3, name: match.name, nameAr: match.nameAr || '', level: 'ADM1' });
        return;
      }
      const contHits = this._matchLocalContinents(raw);
      if (contHits.length > 0) {
        this._loadContinentInStudio(contHits[0].continentCode, { append: false });
        return;
      }
      if (typeof globalEventBus !== 'undefined') {
        globalEventBus.emit('toast:show', { message: 'Pick a valid country or continent name (e.g. Algeria, Africa, Europe).', type: 'warning', duration: 3600 });
      }
    },

    _toggleRegionSearchDrawer(forceState) {
      const el = this._adminEls;
      if (!el || !el.regionDrawer) return;
      const next = typeof forceState === 'boolean' ? forceState : !this._regionDrawerOpen;
      this._regionDrawerOpen = next;
      el.regionDrawer.style.display = next ? 'flex' : 'none';
      if (el.regionSearchBtn) el.regionSearchBtn.classList.toggle('active', next);
      if (next) {
        if (this.isListOpen && typeof this.togglePeekMode === 'function') this.togglePeekMode(false);
        const libDrawer = document.getElementById('geojson-library-drawer');
        if (libDrawer) libDrawer.style.display = 'none';
        if (typeof this._libOpen !== 'undefined') this._libOpen = false;
        const libBtn = document.getElementById('geojson-library-btn');
        if (libBtn) libBtn.classList.remove('active');
        if (el.regionInput && !String(el.regionInput.value || '').trim() && el.regionResults && !el.regionResults.childElementCount) {
          const allConts = this._getLocalContinents().map(c => ({
            isContinent: true,
            continentCode: c.code === 'WLD' ? 'ALL' : c.code,
            key: `continent:${c.code}`,
            name: c.code === 'WLD' ? 'All 7 Continents (Selectable)' : (c.nameAr ? `${c.name} · ${c.nameAr}` : c.name),
            displayName: c.code === 'WLD'
              ? 'All 7 unified continents as individual selectable regions (Offline)'
              : `Unified continent landmass without country borders (Offline · ${c.ringCount} polygons)`,
            adminType: 'continent'
          }));
          if (allConts.length) {
            if (el.regionStatus) el.regionStatus.textContent = `${allConts.length} offline continents ready • or search any region`;
            this._renderRegionSearchResults(allConts);
          }
        }
        if (el.regionInput && typeof el.regionInput.focus === 'function') {
          setTimeout(() => { try { el.regionInput.focus(); } catch (_e) {} }, 20);
        }
      }
    },

    async _runRegionSearch() {
      const el = this._adminEls;
      if (!el || !el.regionInput || !el.regionResults) return;
      const query = String(el.regionInput.value || '').trim();
      if (query.length < 2) {
        if (el.regionStatus) el.regionStatus.textContent = 'Enter at least 2 characters';
        return;
      }
      const localContinents = this._matchLocalContinents(query);
      const svc = this._ensureAdminBoundaryService();
      if (!svc || typeof svc.searchRegions !== 'function') {
        if (localContinents.length) {
          if (el.regionStatus) el.regionStatus.textContent = `${localContinents.length} offline continent${localContinents.length === 1 ? '' : 's'} found`;
          this._renderRegionSearchResults(localContinents);
          return;
        }
        if (el.regionStatus) el.regionStatus.textContent = 'Search service unavailable';
        return;
      }
      if (this._regionSearchAbort) {
        try { this._regionSearchAbort.abort(); } catch (_e) {}
      }
      const controller = new AbortController();
      this._regionSearchAbort = controller;
      if (localContinents.length) {
        if (el.regionStatus) el.regionStatus.textContent = `${localContinents.length} offline continent match — searching OSM...`;
        this._renderRegionSearchResults(localContinents);
      } else {
        if (el.regionStatus) el.regionStatus.textContent = 'Searching OpenStreetMap...';
        while (el.regionResults.firstChild) el.regionResults.removeChild(el.regionResults.firstChild);
      }

      const res = await svc.searchRegions(query, { signal: controller.signal });
      if (this._regionSearchAbort === controller) this._regionSearchAbort = null;
      if (!res || res.code === 'ADMIN_BOUNDARY_ABORTED') return;

      const osmResults = (res.ok && Array.isArray(res.results)) ? res.results : [];
      const combined = localContinents.concat(osmResults);
      if (!combined.length) {
        if (!res.ok) {
          if (el.regionStatus) el.regionStatus.textContent = res.message || 'Search failed';
          return;
        }
        if (el.regionStatus) el.regionStatus.textContent = 'No polygon regions found';
        const emptyDiv = document.createElement('div');
        emptyDiv.className = 'geojson-lib-empty';
        emptyDiv.textContent = 'No continents, municipalities, or regions with polygon boundaries matched your query.';
        el.regionResults.appendChild(emptyDiv);
        return;
      }
      if (el.regionStatus) {
        el.regionStatus.textContent = `${combined.length} result${combined.length === 1 ? '' : 's'} found${res.cached ? ' (cached)' : ''}`;
      }
      this._renderRegionSearchResults(combined);
    },

    _renderRegionSearchResults(results) {
      const container = this._adminEls && this._adminEls.regionResults;
      if (!container) return;
      while (container.firstChild) container.removeChild(container.firstChild);
      const canAppend = Boolean(this.validation && Array.isArray(this.validation.features) && this.validation.features.length > 0);
      for (let i = 0; i < results.length; i++) {
        const item = results[i];
        const card = document.createElement('div');
        card.className = 'geojson-region-result-card';

        const top = document.createElement('div');
        top.className = 'geojson-region-result-top';
        const nameEl = document.createElement('span');
        nameEl.className = 'geojson-region-result-name';
        nameEl.textContent = item.name || item.key;
        nameEl.title = item.displayName || item.name;
        const typeEl = document.createElement('span');
        typeEl.className = item.isContinent ? 'geojson-region-type-pill is-continent' : 'geojson-region-type-pill';
        typeEl.textContent = item.isContinent ? 'continent · offline' : (item.adminType || 'region');
        top.appendChild(nameEl);
        top.appendChild(typeEl);

        const subEl = document.createElement('div');
        subEl.className = 'geojson-region-result-sub';
        subEl.textContent = item.displayName || '';

        const actions = document.createElement('div');
        actions.className = 'geojson-region-card-actions';

        const openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'geojson-lib-action-btn geojson-lib-btn-primary';
        openBtn.textContent = 'Open';
        openBtn.title = item.isContinent ? 'Load this continent outline in GeoJSON Studio' : 'Load this region boundary in GeoJSON Studio';
        openBtn.addEventListener('click', () => {
          if (item.isContinent) this._loadContinentInStudio(item.continentCode, { append: false });
          else this._loadOsmRegionBoundary(Object.assign({}, item, { append: false }));
        });
        actions.appendChild(openBtn);

        if (canAppend) {
          const addBtn = document.createElement('button');
          addBtn.type = 'button';
          addBtn.className = 'geojson-lib-action-btn';
          addBtn.textContent = '+ Add';
          addBtn.title = item.isContinent ? 'Append this continent to the currently open map' : 'Append this region to the currently open map';
          addBtn.addEventListener('click', () => {
            if (item.isContinent) this._loadContinentInStudio(item.continentCode, { append: true });
            else this._loadOsmRegionBoundary(Object.assign({}, item, { append: true }));
          });
          actions.appendChild(addBtn);
        }

        card.appendChild(top);
        card.appendChild(subEl);
        card.appendChild(actions);
        container.appendChild(card);
      }
    },

    async _loadOsmRegionBoundary(req) {
      if (!req || !req.osmType || !req.osmId) return null;
      const svc = this._ensureAdminBoundaryService();
      if (!svc || typeof svc.fetchOsmRegionBoundary !== 'function') {
        if (typeof globalEventBus !== 'undefined') {
          globalEventBus.emit('toast:show', { message: 'AdminBoundaryService is unavailable.', type: 'error' });
        }
        return null;
      }
      const append = req.append === true;
      const forceRefresh = req.forceRefresh === true;
      this._abortAdminRegionLoad();
      const controller = new AbortController();
      this._adminAbortController = controller;

      const busy = this.app && this.app.systemContext && this.app.systemContext.busy;
      const label = req.name || `${req.osmType}${req.osmId}`;
      const exec = () => svc.fetchOsmRegionBoundary(req, { forceRefresh, signal: controller.signal });
      let res = null;
      try {
        res = busy && typeof busy.run === 'function'
          ? await busy.run({ title: 'Loading Region Boundary…', detail: `${label} • OpenStreetMap` }, exec)
          : await exec();
      } catch (err) {
        res = { ok: false, code: 'ADMIN_BOUNDARY_NETWORK_ERROR', message: (err && err.message) || 'Failed to load region.' };
      } finally {
        if (this._adminAbortController === controller) this._adminAbortController = null;
      }
      if (!res || res.code === 'ADMIN_BOUNDARY_ABORTED') return null;
      if (!res.ok) {
        if (typeof globalEventBus !== 'undefined') {
          globalEventBus.emit('toast:show', {
            message: res.message || `Could not load boundary for ${label}.`,
            type: res.code === 'ADMIN_BOUNDARY_NO_POLYGON' ? 'warning' : 'error',
            duration: 5000
          });
        }
        return res;
      }

      if (append && this.isOpen && this.validation && Array.isArray(this.validation.features) && this.validation.features.length > 0) {
        const SvcClass = (typeof window !== 'undefined' && window.AdminBoundaryService) ||
          (typeof AdminBoundaryService !== 'undefined' ? AdminBoundaryService : null);
        const ValidatorClass = (typeof window !== 'undefined' && window.GeoJSONValidator) ||
          (typeof GeoJSONValidator !== 'undefined' ? GeoJSONValidator : null);
        if (SvcClass && typeof SvcClass.mergeFeatureCollections === 'function' && ValidatorClass) {
          const prevFeatures = this.validation.features;
          const prevStudioState = typeof this._buildStudioState === 'function' ? this._buildStudioState() : {};
          const prevSelected = [];
          const prevOverrides = Object.assign({}, prevStudioState.featureOverrides || {});
          if (Array.isArray(this.features)) {
            for (let i = 0; i < this.features.length; i++) {
              const ft = this.features[i];
              if (!ft) continue;
              const rIdx = Number.isInteger(ft.rawIndex) ? ft.rawIndex : i;
              if (ft.selected) prevSelected.push(rIdx);
              if (!prevOverrides[rIdx]) {
                prevOverrides[rIdx] = { fillColor: ft.fillColor || '#10b981', fillOpacity: ft.fillOpacity !== undefined ? ft.fillOpacity : 65 };
              }
            }
          }
          const merged = SvcClass.mergeFeatureCollections(prevFeatures, res.geojson.features);
          if (merged.addedCount === 0) {
            if (typeof globalEventBus !== 'undefined') {
              globalEventBus.emit('toast:show', { message: `"${res.name}" is already in the current map.`, type: 'info', duration: 3200 });
            }
            return res;
          }
          const mergedStr = JSON.stringify(merged.geojson);
          const mergedBytes = typeof NetworkPolicy !== 'undefined' && typeof NetworkPolicy.utf8Bytes === 'function'
            ? NetworkPolicy.utf8Bytes(mergedStr)
            : mergedStr.length;
          const mergedValidation = new ValidatorClass().parse(merged.geojson, { sourceBytes: mergedBytes });
          if (!mergedValidation || !mergedValidation.ok) {
            if (typeof globalEventBus !== 'undefined') {
              globalEventBus.emit('toast:show', { message: 'Combined regions exceeded GeoJSON safety limits.', type: 'error', duration: 5000 });
            }
            return res;
          }
          const totalCount = mergedValidation.features.length;
          const selectedIndices = prevSelected.slice();
          for (let i = prevFeatures.length; i < totalCount; i++) selectedIndices.push(i);
          const mergedFileName = `Custom Regions (${totalCount}).geojson`;
          this._adminRegionContext = {
            mode: 'osm',
            merged: true,
            name: `Custom Regions`,
            source: res.source,
            featureCount: totalCount,
            fileName: mergedFileName
          };
          this.loadValidatedDataset(mergedValidation, { name: mergedFileName, size: mergedBytes }, {
            uploadAsNew: false,
            studioState: Object.assign({}, prevStudioState, {
              fileInfo: { name: mergedFileName, size: mergedBytes },
              selectedIndices,
              featureOverrides: prevOverrides
            })
          });
          this._renderAdminContextBar();
          if (typeof globalEventBus !== 'undefined') {
            globalEventBus.emit('toast:show', {
              message: `Added "${res.name}" to current map (${totalCount} regions total).`,
              type: 'success',
              duration: 3600
            });
          }
          return res;
        }
      }

      this._adminRegionContext = {
        mode: 'osm',
        merged: false,
        osmType: req.osmType,
        osmId: String(req.osmId),
        name: res.name,
        displayName: res.displayName,
        adminType: res.adminType,
        source: res.source,
        featureCount: res.featureCount,
        fileName: res.fileName
      };
      const fileInfo = { name: res.fileName, size: res.bytes };
      if (this.isOpen) {
        this.loadValidatedDataset(res.validation, fileInfo, { uploadAsNew: true });
      } else if (this.app && this.app.toolbarController && typeof this.app.toolbarController.openValidatedGeoJSON === 'function') {
        this.app.toolbarController.openValidatedGeoJSON(res.validation, fileInfo, { uploadAsNew: true });
      } else {
        this.open(res.validation, fileInfo, { uploadAsNew: true });
      }
      this._toggleRegionSearchDrawer(false);
      this._renderAdminContextBar();
      if (typeof globalEventBus !== 'undefined') {
        const suffix = res.source === 'cache' ? ' (cached)' : (res.source === 'offline-cache' ? ' (offline cache)' : '');
        globalEventBus.emit('toast:show', { message: `Loaded boundary for ${res.name}${suffix}.`, type: 'success', duration: 3600 });
      }
      return res;
    },

    _abortAdminRegionLoad() {
      if (this._adminAbortController) {
        try { this._adminAbortController.abort(); } catch (_e) {}
        this._adminAbortController = null;
      }
      if (this._regionSearchAbort) {
        try { this._regionSearchAbort.abort(); } catch (_e) {}
        this._regionSearchAbort = null;
      }
    },

    _ensureAdminBoundaryService() {
      if (!this._adminBoundaryService) {
        const SvcClass = (typeof window !== 'undefined' && window.AdminBoundaryService) ||
          (typeof AdminBoundaryService !== 'undefined' ? AdminBoundaryService : null);
        if (SvcClass) this._adminBoundaryService = new SvcClass();
      }
      return this._adminBoundaryService;
    },

    async _loadCountryAdminRegions(req) {
      if (!req || !req.iso3) return null;
      const iso3 = String(req.iso3).trim().toUpperCase();
      const name = String(req.name || iso3).trim();
      const nameAr = String(req.nameAr || '').trim();
      const rawLevel = String(req.level || 'ADM1').trim().toUpperCase();
      const level = rawLevel === 'ADM3' ? 'ADM3' : (rawLevel === 'ADM2' ? 'ADM2' : 'ADM1');
      const forceRefresh = req.forceRefresh === true;
      const displayName = nameAr && nameAr !== name ? `${nameAr} · ${name}` : name;

      const svc = this._ensureAdminBoundaryService();
      if (!svc) {
        if (typeof globalEventBus !== 'undefined') {
          globalEventBus.emit('toast:show', { message: 'AdminBoundaryService is unavailable.', type: 'error' });
        }
        return null;
      }

      this._abortAdminRegionLoad();
      const controller = new AbortController();
      this._adminAbortController = controller;

      const busy = this.app && this.app.systemContext && this.app.systemContext.busy;
      const exec = () => svc.fetchCountryBoundaries(iso3, {
        level,
        countryName: name,
        forceRefresh,
        signal: controller.signal
      });

      let res = null;
      try {
        res = busy && typeof busy.run === 'function'
          ? await busy.run({ title: 'Loading Country Regions…', detail: `${displayName} (${iso3}) • ${level}` }, exec)
          : await exec();
      } catch (err) {
        res = { ok: false, code: 'ADMIN_BOUNDARY_NETWORK_ERROR', message: (err && err.message) || 'Failed to load regions.' };
      } finally {
        if (this._adminAbortController === controller) {
          this._adminAbortController = null;
        }
      }

      if (!res || res.code === 'ADMIN_BOUNDARY_ABORTED') return null;

      if (!res.ok) {
        if (typeof globalEventBus !== 'undefined') {
          globalEventBus.emit('toast:show', {
            message: res.message || `No ${level} regions available for ${displayName} (${iso3}).`,
            type: res.code === 'ADMIN_BOUNDARY_NOT_FOUND' ? 'warning' : 'error',
            duration: 5000
          });
        }
        return res;
      }

      this._adminRegionContext = {
        mode: 'country',
        iso3: res.iso3,
        name,
        nameAr,
        level: res.level,
        source: res.source,
        featureCount: res.featureCount,
        metadata: res.metadata || {},
        fileName: res.fileName
      };

      const fileInfo = { name: res.fileName, size: res.bytes };
      if (this.isOpen) {
        this.loadValidatedDataset(res.validation, fileInfo, { uploadAsNew: true });
      } else if (this.app && this.app.toolbarController && typeof this.app.toolbarController.openValidatedGeoJSON === 'function') {
        this.app.toolbarController.openValidatedGeoJSON(res.validation, fileInfo, { uploadAsNew: true });
      } else {
        this.open(res.validation, fileInfo, { uploadAsNew: true });
      }

      this._renderAdminContextBar();

      if (typeof globalEventBus !== 'undefined') {
        const suffix = res.source === 'cache'
          ? ' (cached)'
          : (res.source === 'offline-cache' ? ' (offline cache)' : '');
        globalEventBus.emit('toast:show', {
          message: `Loaded ${res.featureCount} ${res.level} regions for ${name} (${res.iso3})${suffix}.`,
          type: 'success',
          duration: 3800
        });
      }
      return res;
    },

    _renderAdminContextBar() {
      const el = this._adminEls;
      if (!el || !el.bar) return;
      const ctx = this._adminRegionContext;
      if (!ctx) {
        el.bar.style.display = 'none';
        return;
      }
      const isOsm = ctx.mode === 'osm';
      const isCont = ctx.mode === 'continent';
      if (el.title) {
        if (isCont) {
          const cLabel = ctx.nameAr && ctx.nameAr !== ctx.name ? `${ctx.nameAr} · ${ctx.name}` : ctx.name;
          el.title.textContent = `${cLabel} · ${ctx.featureCount} ${ctx.featureCount === 1 ? 'Continent' : 'Continents'}`;
        } else if (isOsm) {
          el.title.textContent = ctx.merged
            ? `${ctx.featureCount} Combined Regions`
            : `${ctx.name} (${ctx.adminType || 'region'})`;
        } else {
          const label = ctx.nameAr && ctx.nameAr !== ctx.name ? `${ctx.nameAr} · ${ctx.name}` : ctx.name;
          el.title.textContent = `${label} (${ctx.iso3}) · ${ctx.featureCount} ${ctx.level} Regions`;
        }
      }
      if (el.badge) {
        const netLabel = isCont ? 'Offline Continents' : (isOsm ? 'OpenStreetMap' : 'geoBoundaries');
        el.badge.textContent = isCont
          ? 'Offline'
          : (ctx.source === 'cache'
            ? 'Cached'
            : (ctx.source === 'offline-cache' ? 'Offline Cache' : netLabel));
        el.badge.classList.toggle('is-cached', isCont || ctx.source === 'cache' || ctx.source === 'offline-cache');
      }
      const hideAdm = isOsm || isCont;
      if (el.adm1Btn) {
        el.adm1Btn.style.display = hideAdm ? 'none' : '';
        const isAdm1 = !hideAdm && ctx.level === 'ADM1';
        el.adm1Btn.classList.toggle('active', isAdm1);
        el.adm1Btn.setAttribute('aria-pressed', isAdm1 ? 'true' : 'false');
      }
      if (el.adm2Btn) {
        el.adm2Btn.style.display = hideAdm ? 'none' : '';
        const isAdm2 = !hideAdm && ctx.level === 'ADM2';
        el.adm2Btn.classList.toggle('active', isAdm2);
        el.adm2Btn.setAttribute('aria-pressed', isAdm2 ? 'true' : 'false');
      }
      if (el.adm3Btn) {
        el.adm3Btn.style.display = hideAdm ? 'none' : '';
        const isAdm3 = !hideAdm && ctx.level === 'ADM3';
        el.adm3Btn.classList.toggle('active', isAdm3);
        el.adm3Btn.setAttribute('aria-pressed', isAdm3 ? 'true' : 'false');
      }
      if (el.refreshBtn) {
        el.refreshBtn.style.display = (isCont || (isOsm && ctx.merged)) ? 'none' : '';
      }
      el.bar.style.display = 'flex';
    },

    _onAdminRegionsDatasetChanged() {
      const ctx = this._adminRegionContext;
      if (ctx && this.fileInfo && this.fileInfo.name !== ctx.fileName) {
        this._adminRegionContext = null;
      }
      this._renderAdminContextBar();
    },

    _disposeAdminRegionsView() {
      this._abortAdminRegionLoad();
      if (typeof this._adminBusUnsub === 'function') {
        try { this._adminBusUnsub(); } catch (_e) {}
        this._adminBusUnsub = null;
      }
      if (typeof this._osmBusUnsub === 'function') {
        try { this._osmBusUnsub(); } catch (_e) {}
        this._osmBusUnsub = null;
      }
      this._adminBusBound = false;
      this._adminViewInit = false;
    }
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { GeoJSONAdminRegionsView };
  }
  if (typeof window !== 'undefined') {
    window.GeoJSONAdminRegionsView = GeoJSONAdminRegionsView;
  }
})();

