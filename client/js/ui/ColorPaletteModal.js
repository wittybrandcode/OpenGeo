/**
 * OpenGeo — ColorPaletteModal / Pro Theme & Color Studio (Ring 0: 00-platform-kernel)
 *
 * Categorized 12+ template library with favorites, Multi-Basemap Live Preview +
 * WCAG 2.1 contrast monitor, Smart Harmony Generator, Rec.709 Broadcast Safe clamp,
 * direct #HEX editing, Style DNA & AE Map Grade editors, Pull-from-AE sync,
 * and Strict Auto-Enforce composition re-theming.
 */
(function () {
  'use strict';

  const CORE_TOKEN_META = [
    { key: 'primary', label: 'Regions & Pins' },
    { key: 'secondary', label: 'Routes & Paths' },
    { key: 'stroke', label: 'Outline Stroke' },
    { key: 'plateBg', label: 'Label Box BG' },
    { key: 'plateText', label: 'Label Text' }
  ];
  const ADV_TOKEN_META = [
    { key: 'origin', label: 'Origin (Start A)' },
    { key: 'destination', label: 'Destination (End B)' },
    { key: 'waypoint', label: 'Waypoint (Stops)' },
    { key: 'actor', label: 'Vehicle / Head' }
  ];

  class ColorPaletteModal {
    constructor(app, paletteService) {
      this.app = app || {};
      this._service = paletteService || null;
      this.isOpen = false;
      this._bound = false;
      this._applying = false;
      this._activeCategory = 'all';
      this._activeTab = 'colors';
      this._previewBgMode = 'auto';
      this._cleanups = [];
      this._unsubPalette = null;
      this._el = {};
    }

    _listen(target, ev, fn, opts) {
      if (!target || typeof target.addEventListener !== 'function') return;
      target.addEventListener(ev, fn, opts);
      this._cleanups.push(() => { try { target.removeEventListener(ev, fn, opts); } catch (_e) {} });
    }

    bind() {
      if (this._bound || typeof document === 'undefined') return;
      const byId = (id) => document.getElementById(id);
      const modal = byId('og-color-palette-modal');
      if (!modal) return;
      this._bound = true;
      const idMap = {
        activeBadge: 'og-pal-active-badge', count: 'og-pal-count', catFilters: 'og-pal-cat-filters', list: 'og-pal-list',
        bgSwitcher: 'og-pal-bg-switcher', wcagBadge: 'og-pal-wcag-badge', fixContrastBtn: 'og-pal-fix-contrast-btn',
        previewCanvas: 'og-pal-preview-canvas', nameInput: 'og-pal-name-input', forkBtn: 'og-pal-fork-btn',
        deleteBtn: 'og-pal-delete-btn', readonlyNote: 'og-pal-readonly-note', seedColor: 'og-pal-seed-color',
        seedHex: 'og-pal-seed-hex', harmonyRule: 'og-pal-harmony-rule', generateBtn: 'og-pal-generate-btn',
        invertBtn: 'og-pal-invert-btn', rec709Btn: 'og-pal-rec709-btn', tabs: 'og-pal-tabs',
        tokenGrid: 'og-pal-token-grid', advTokenGrid: 'og-pal-adv-token-grid', catRow: 'og-pal-cat-row', choroRow: 'og-pal-choro-row',
        dnaFillOp: 'og-pal-dna-fill-op', dnaFillOpVal: 'og-pal-dna-fill-op-val', dnaStrokeW: 'og-pal-dna-stroke-w',
        dnaStrokeWVal: 'og-pal-dna-stroke-w-val', dnaStrokeAlign: 'og-pal-dna-stroke-align', dnaStrokeJoin: 'og-pal-dna-stroke-join', dnaRouteW: 'og-pal-dna-route-w', dnaRouteWVal: 'og-pal-dna-route-w-val',
        dnaLabelStyle: 'og-pal-dna-label-style', dnaCornerR: 'og-pal-dna-corner-r', dnaCornerRVal: 'og-pal-dna-corner-r-val',
        dnaPlateOp: 'og-pal-dna-plate-op', dnaPlateOpVal: 'og-pal-dna-plate-op-val', dnaGlow: 'og-pal-dna-glow',
        dnaCasing: 'og-pal-dna-casing', mapSource: 'og-pal-map-source', gradeEnabled: 'og-pal-grade-enabled',
        gradeSat: 'og-pal-grade-sat', gradeSatVal: 'og-pal-grade-sat-val', gradeBri: 'og-pal-grade-bri',
        gradeBriVal: 'og-pal-grade-bri-val', gradeTintAmt: 'og-pal-grade-tint-amt', gradeTintAmtVal: 'og-pal-grade-tint-amt-val',
        gradeTintCol: 'og-pal-grade-tint-col', gradeTintHex: 'og-pal-grade-tint-hex', newBtn: 'og-pal-new-btn',
        syncAeBtn: 'og-pal-sync-ae-btn', importBtn: 'og-pal-import-btn', importInput: 'og-pal-import-input',
        exportBtn: 'og-pal-export-btn', exportBundleBtn: 'og-pal-export-bundle-btn', closeBtn: 'og-pal-close-btn',
        cancelBtn: 'og-pal-cancel-btn', applyCompBtn: 'og-pal-apply-comp-btn', applyCompLabel: 'og-pal-apply-comp-label',
        strictToggle: 'og-pal-strict-toggle', scopeRegions: 'og-pal-scope-regions', scopeRoutes: 'og-pal-scope-routes',
        scopePaths: 'og-pal-scope-paths', scopePins: 'og-pal-scope-pins', scopeLabels: 'og-pal-scope-labels',
        scopeDna: 'og-pal-scope-dna', scopeMap: 'og-pal-scope-map', mainBtn: 'color-palette-btn'
      };
      this._el = { modal };
      for (const [k, id] of Object.entries(idMap)) this._el[k] = byId(id);

      this._bindCoreControls();
      this._bindGeneratorControls();
      this._bindDnaAndMapControls();

      if (this._service && typeof this._service.onChange === 'function') {
        this._unsubPalette = this._service.onChange((ev) => {
          this.syncMainTrigger();
          if (this.isOpen) this._renderAll(ev && ev.reason === 'select');
          if (ev && ev.reason !== 'composition-restore' && ev.reason !== 'favorite' && ev.reason !== 'strict-toggle') {
            this._scheduleLiveCompApply();
          }
        });
      }
      this.syncMainTrigger();
    }

    _bindCoreControls() {
      const el = this._el;
      this._listen(el.closeBtn, 'click', () => this.close());
      this._listen(el.cancelBtn, 'click', () => this.close());
      this._listen(el.modal, 'click', (e) => { if (e.target === el.modal) this.close(); });
      this._listen(document, 'keydown', (e) => {
        if (!this.isOpen || e.key !== 'Escape') return;
        const dlg = document.getElementById('opengeo-dialog');
        if (dlg && dlg.classList.contains('visible')) return;
        if (document.activeElement && document.activeElement.classList && document.activeElement.classList.contains('og-range-num')) return;
        e.preventDefault();
        if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        this.close();
      }, true);
      this._listen(el.mainBtn, 'click', () => this.open());

      const forkActive = (msg) => {
        if (!this._service) return;
        try {
          const active = this._service.getActive();
          this._service.duplicate(active && active.id, `${(active && active.name) || 'Theme'} Custom`);
          if (this._activeCategory !== 'all' && this._activeCategory !== 'custom') this._setCategoryFilter('all');
          if (msg) this._toast(msg, 'success');
        } catch (err) { this._toast(err.message, 'error'); }
      };
      this._listen(el.newBtn, 'click', () => forkActive('Created editable custom template.'));
      this._listen(el.forkBtn, 'click', () => forkActive(''));
      this._listen(el.deleteBtn, 'click', () => {
        if (!this._service) return;
        const active = this._service.getActive();
        if (!active || active.builtIn) return;
        this._service.deleteCustom(active.id);
        this._toast(`Deleted custom template "${active.name}".`, 'info');
      });
      this._listen(el.nameInput, 'change', () => {
        if (!this._service) return;
        const active = this._service.getActive();
        if (!active || active.builtIn) return;
        const nextName = el.nameInput.value.trim();
        if (!nextName || nextName === active.name) return;
        active.name = nextName;
        this._service.saveCustom(active, { activate: true });
      });

      this._listen(el.exportBtn, 'click', () => this._handleExport(false));
      this._listen(el.exportBundleBtn, 'click', () => this._handleExport(true));
      this._listen(el.syncAeBtn, 'click', () => this._handlePullFromAE());
      this._listen(el.importBtn, 'click', () => {
        if (el.importInput) { el.importInput.value = ''; el.importInput.click(); }
      });
      this._listen(el.importInput, 'change', (e) => {
        const file = e.target && e.target.files && e.target.files[0];
        if (file) this._handleImportFile(file);
      });
      this._listen(el.applyCompBtn, 'click', () => this._handleApplyToComp());
      if (el.strictToggle) {
        this._listen(el.strictToggle, 'change', () => {
          if (this._service && typeof this._service.setStrictEnforcement === 'function') {
            this._service.setStrictEnforcement(el.strictToggle.checked);
          }
        });
      }

      if (el.catFilters) {
        this._listen(el.catFilters, 'click', (e) => {
          const btn = e.target && e.target.closest ? e.target.closest('[data-cat]') : null;
          if (!btn) return;
          this._activeCategory = btn.getAttribute('data-cat') || 'all';
          el.catFilters.querySelectorAll('[data-cat]').forEach((b) => b.classList.toggle('active', b === btn));
          this._renderList();
        });
      }
      if (el.bgSwitcher) {
        this._listen(el.bgSwitcher, 'click', (e) => {
          const btn = e.target && e.target.closest ? e.target.closest('[data-bg]') : null;
          if (!btn) return;
          this._previewBgMode = btn.getAttribute('data-bg') || 'auto';
          el.bgSwitcher.querySelectorAll('[data-bg]').forEach((b) => b.classList.toggle('active', b === btn));
          const active = this._service && this._service.getActive();
          if (active) this._drawPreview(active);
        });
      }
      if (el.tabs) {
        this._listen(el.tabs, 'click', (e) => {
          const tab = e.target && e.target.closest ? e.target.closest('[data-pal-tab]') : null;
          if (!tab) return;
          this._switchEditorTab(tab.getAttribute('data-pal-tab') || 'colors');
        });
      }
    }

    _bindGeneratorControls() {
      const el = this._el;
      const syncSeed = (hex) => {
        if (typeof ColorHarmonyEngine === 'undefined') return;
        const clean = ColorHarmonyEngine.normalizeHex(hex, '#10b981');
        if (el.seedColor) el.seedColor.value = clean;
        if (el.seedHex) el.seedHex.value = clean.toUpperCase();
      };
      this._listen(el.seedColor, 'input', () => syncSeed(el.seedColor.value));
      this._listen(el.seedHex, 'change', () => syncSeed(el.seedHex.value));

      this._listen(el.generateBtn, 'click', () => {
        if (typeof ColorHarmonyEngine === 'undefined') return;
        const seed = (el.seedColor && el.seedColor.value) || '#10b981';
        const rule = (el.harmonyRule && el.harmonyRule.value) || 'broadcast-contrast';
        const cur = this._service && this._service.getActive();
        const tone = cur ? cur.tone : 'dark';
        const gen = ColorHarmonyEngine.generateFromSeed(seed, rule, tone);
        this._mutateEditablePalette((p) => {
          p.tokens = Object.assign({}, gen.tokens);
          p.categorical = gen.categorical.slice();
          p.choropleth = { stops: gen.choropleth.stops.slice(), noData: gen.choropleth.noData };
          p.tone = gen.tone;
        });
        this._toast(`Generated ${rule} template from ${seed.toUpperCase()}.`, 'success');
      });

      this._listen(el.invertBtn, 'click', () => {
        if (typeof ColorHarmonyEngine === 'undefined') return;
        this._mutateEditablePalette((p) => {
          const inv = ColorHarmonyEngine.invertTone(p);
          p.tone = inv.tone;
          p.tokens = inv.tokens;
          if (inv.mapStyle) p.mapStyle = inv.mapStyle;
        });
        this._toast('Inverted template tone (Dark / Light).', 'info');
      });

      this._listen(el.rec709Btn, 'click', () => {
        if (typeof ColorHarmonyEngine === 'undefined') return;
        this._mutateEditablePalette((p) => {
          const safe = ColorHarmonyEngine.clampPaletteBroadcastSafe(p);
          p.tokens = safe.tokens;
          p.categorical = safe.categorical;
          p.choropleth = safe.choropleth;
        });
        this._toast('Clamped all colors to Rec.709 Broadcast Safe legal levels.', 'success');
      });

      this._listen(el.fixContrastBtn, 'click', () => {
        if (typeof ColorHarmonyEngine === 'undefined') return;
        this._mutateEditablePalette((p) => {
          p.tokens.plateText = ColorHarmonyEngine.autoFixContrast(p.tokens.plateText, p.tokens.plateBg, 7.5);
        });
        this._toast('Auto-adjusted Label Text to AAA broadcast contrast.', 'success');
      });
    }

    _bindDnaAndMapControls() {
      const el = this._el;
      const bindDna = (node, ev, fn) => {
        this._listen(node, ev, () => this._mutateEditablePalette((p) => {
          p.styleDna = p.styleDna || {};
          fn(p.styleDna);
        }));
      };
      bindDna(el.dnaFillOp, 'change', (d) => { d.regionFillOpacity = Number(el.dnaFillOp.value); });
      bindDna(el.dnaStrokeW, 'change', (d) => { d.regionStrokeWidth = Number(el.dnaStrokeW.value); });
      bindDna(el.dnaStrokeAlign, 'change', (d) => { d.regionStrokeAlign = el.dnaStrokeAlign.value; });
      bindDna(el.dnaStrokeJoin, 'change', (d) => { d.regionStrokeJoin = el.dnaStrokeJoin.value; });
      bindDna(el.dnaRouteW, 'change', (d) => { d.routeStrokeWidth = Number(el.dnaRouteW.value); });
      bindDna(el.dnaLabelStyle, 'change', (d) => {
        d.labelStyle = el.dnaLabelStyle.value;
        if (d.labelStyle === 'tag') d.labelCornerRadius = 0;
      });
      bindDna(el.dnaCornerR, 'change', (d) => { d.labelCornerRadius = Number(el.dnaCornerR.value); });
      bindDna(el.dnaPlateOp, 'change', (d) => { d.labelBgOpacity = Number(el.dnaPlateOp.value); });
      bindDna(el.dnaGlow, 'change', (d) => { d.glowEnabled = Boolean(el.dnaGlow.checked); });
      bindDna(el.dnaCasing, 'change', (d) => { d.casingEnabled = Boolean(el.dnaCasing.checked); });

      const bindLiveVal = (inp, lbl, suffix) => {
        this._listen(inp, 'input', () => { if (lbl) lbl.textContent = `${inp.value}${suffix}`; });
      };
      bindLiveVal(el.dnaFillOp, el.dnaFillOpVal, '%');
      bindLiveVal(el.dnaStrokeW, el.dnaStrokeWVal, 'px');
      bindLiveVal(el.dnaRouteW, el.dnaRouteWVal, 'px');
      bindLiveVal(el.dnaCornerR, el.dnaCornerRVal, 'px');
      bindLiveVal(el.dnaPlateOp, el.dnaPlateOpVal, '%');
      bindLiveVal(el.gradeSat, el.gradeSatVal, '');
      bindLiveVal(el.gradeBri, el.gradeBriVal, '');
      bindLiveVal(el.gradeTintAmt, el.gradeTintAmtVal, '%');

      const bindMap = (node, ev, fn, autoEnableGrade) => {
        this._listen(node, ev, () => {
          if (autoEnableGrade && el.scopeMap) el.scopeMap.checked = true;
          this._mutateEditablePalette((p) => {
            p.mapStyle = p.mapStyle || { tileSource: 'esri', grade: {} };
            p.mapStyle.grade = p.mapStyle.grade || {};
            if (autoEnableGrade) p.mapStyle.grade.enabled = true;
            fn(p.mapStyle);
          });
        });
      };
      bindMap(el.mapSource, 'change', (m) => { m.tileSource = el.mapSource.value; }, false);
      bindMap(el.gradeEnabled, 'change', (m) => {
        m.grade.enabled = Boolean(el.gradeEnabled.checked);
        if (el.scopeMap) el.scopeMap.checked = true;
      }, false);
      bindMap(el.gradeSat, 'change', (m) => { m.grade.saturation = Number(el.gradeSat.value); }, true);
      bindMap(el.gradeBri, 'change', (m) => { m.grade.brightness = Number(el.gradeBri.value); }, true);
      bindMap(el.gradeTintAmt, 'change', (m) => { m.grade.tintAmount = Number(el.gradeTintAmt.value); }, true);
      bindMap(el.gradeTintCol, 'change', (m) => { m.grade.tintColor = el.gradeTintCol.value; }, true);
      bindMap(el.gradeTintHex, 'change', (m) => {
        const clean = typeof ColorPaletteCatalog !== 'undefined' ? ColorPaletteCatalog.normalizeHex(el.gradeTintHex.value, '#0b192c') : el.gradeTintHex.value;
        m.grade.tintColor = clean;
      }, true);
    }

    _switchEditorTab(tabId) {
      this._activeTab = tabId;
      if (this._el.tabs) {
        this._el.tabs.querySelectorAll('[data-pal-tab]').forEach((b) => {
          const on = b.getAttribute('data-pal-tab') === tabId;
          b.classList.toggle('active', on);
          b.setAttribute('aria-selected', on ? 'true' : 'false');
        });
      }
      if (this._el.modal) {
        this._el.modal.querySelectorAll('[data-pal-pane]').forEach((p) => {
          p.classList.toggle('active', p.getAttribute('data-pal-pane') === tabId);
        });
      }
    }

    syncMainTrigger() {
      const btn = typeof document !== 'undefined' ? document.getElementById('color-palette-btn') : null;
      if (!btn || !this._service) return;
      const active = this._service.getActive();
      if (!active) return;
      const chipsWrap = btn.querySelector('.og-pal-mini-chips');
      if (chipsWrap) {
        while (chipsWrap.firstChild) chipsWrap.removeChild(chipsWrap.firstChild);
        const cols = [active.tokens.primary, active.tokens.secondary, active.tokens.origin, active.tokens.destination];
        for (let i = 0; i < cols.length; i++) {
          const s = document.createElement('span');
          s.className = 'og-pal-mini-chip';
          s.style.backgroundColor = cols[i];
          chipsWrap.appendChild(s);
        }
      }
      const lbl = btn.querySelector('.og-pal-btn-name');
      if (lbl) lbl.textContent = 'Colors';
      btn.title = `Theme & Color Studio: ${active.name} (click to switch or customize)`;
    }

    open() {
      if (!this._bound) this.bind();
      if (!this._el.modal) return;
      this.isOpen = true;
      this._el.modal.style.display = 'flex';
      this._el.modal.classList.add('visible');
      this._renderAll(true);
      if (typeof window !== 'undefined' && window.lucide && typeof window.lucide.createIcons === 'function') {
        try { window.lucide.createIcons({ root: this._el.modal }); } catch (_e) {}
      }
    }

    close() {
      this.isOpen = false;
      if (this._el.modal) {
        this._el.modal.style.display = 'none';
        this._el.modal.classList.remove('visible');
      }
    }

    _setCategoryFilter(cat) {
      this._activeCategory = cat || 'all';
      if (this._el.catFilters) {
        this._el.catFilters.querySelectorAll('[data-cat]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-cat') === this._activeCategory));
      }
    }

    _mutateEditablePalette(mutatorFn) {
      if (!this._service) return;
      const active = this._service.getActive();
      if (!active) return;
      const target = JSON.parse(JSON.stringify(active));
      mutatorFn(target);
      try {
        if ((active.builtIn || (typeof this._service.isEphemeralDraft === 'function' && this._service.isEphemeralDraft())) && typeof this._service.setEphemeralDraft === 'function') {
          target.name = target.name.endsWith(' (Modified)') ? target.name : `${target.name} (Modified)`.slice(0, 48);
          this._service.setEphemeralDraft(target, { reason: 'draft' });
        } else {
          this._service.saveCustom(target, { activate: true });
        }
      } catch (err) {
        this._toast(err && err.message ? err.message : 'Unable to update theme.', 'error');
      }
    }

    _renderAll(syncSeed) {
      if (!this._service) return;
      const active = this._service.getActive();
      const all = this._service.list();
      if (!active) return;
      const el = this._el;

      if (el.activeBadge) el.activeBadge.textContent = active.name;
      if (el.count) el.count.textContent = String(all.length);
      if (el.nameInput && document.activeElement !== el.nameInput) {
        el.nameInput.value = active.name;
        el.nameInput.disabled = Boolean(active.builtIn);
      } else if (el.nameInput) {
        el.nameInput.disabled = Boolean(active.builtIn);
      }
      if (el.forkBtn) el.forkBtn.style.display = active.builtIn ? '' : 'none';
      if (el.deleteBtn) el.deleteBtn.style.display = active.builtIn ? 'none' : '';
      if (el.readonlyNote) el.readonlyNote.style.display = active.builtIn ? '' : 'none';
      if (el.strictToggle && typeof this._service.isStrictEnforcement === 'function') {
        el.strictToggle.checked = this._service.isStrictEnforcement();
      }
      if (syncSeed && active.tokens && active.tokens.primary) {
        if (el.seedColor) el.seedColor.value = active.tokens.primary;
        if (el.seedHex) el.seedHex.value = active.tokens.primary.toUpperCase();
      }

      this._renderList();
      this._renderTokens(active);
      this._renderCategorical(active);
      this._renderChoropleth(active);
      this._renderDnaAndMap(active);
      this._renderWcagBadge(active);
      this._drawPreview(active);
    }

    _renderList() {
      const list = this._el.list;
      if (!list || !this._service) return;
      const all = this._service.list();
      const activeId = this._service.getActiveId();
      const cat = this._activeCategory;
      const filtered = all.filter((p) => {
        if (cat === 'all') return true;
        if (cat === 'favorites') return this._service.isFavorite(p.id);
        if (cat === 'custom') return !p.builtIn;
        if (cat === 'minimal') return p.category === 'minimal' || p.id === 'monochrome-minimal';
        if (cat === 'color') return p.builtIn && p.category !== 'minimal' && p.id !== 'monochrome-minimal';
        if (cat === 'cinema') return p.category === 'cinema' || p.category === 'tech' || p.category === 'minimal';
        return p.category === cat;
      });
      while (list.firstChild) list.removeChild(list.firstChild);
      if (!filtered.length) {
        const empty = document.createElement('div');
        empty.className = 'og-pal-readonly-note';
        empty.textContent = cat === 'favorites' ? 'Star any template to pin it here.' : 'No templates in this category.';
        list.appendChild(empty);
        return;
      }

      for (let i = 0; i < filtered.length; i++) {
        const p = filtered[i];
        const card = document.createElement('div');
        card.className = 'og-pal-card' + (p.id === activeId ? ' active' : '');
        card.setAttribute('role', 'button');
        card.tabIndex = 0;
        card.title = `Select ${p.name} template`;

        const head = document.createElement('div');
        head.className = 'og-pal-card-head';
        const left = document.createElement('div');
        left.className = 'og-pal-card-left';
        const favBtn = document.createElement('button');
        favBtn.type = 'button';
        const isFav = this._service.isFavorite(p.id);
        favBtn.className = 'og-pal-fav-btn' + (isFav ? ' starred' : '');
        favBtn.textContent = isFav ? '\u2605' : '\u2606';
        favBtn.title = isFav ? 'Remove from favorites' : 'Pin to favorites';
        favBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          this._service.toggleFavorite(p.id);
        });
        const nm = document.createElement('span');
        nm.className = 'og-pal-card-name';
        nm.textContent = p.name;
        left.appendChild(favBtn);
        left.appendChild(nm);

        const tag = document.createElement('span');
        tag.className = 'og-pal-card-tag' + (!p.builtIn ? ' custom' : (p.tone === 'light' ? ' light' : ''));
        tag.textContent = !p.builtIn ? 'CUSTOM' : (p.category === 'minimal' ? 'B&W' : (p.tone === 'light' ? 'LIGHT' : p.category));
        head.appendChild(left);
        head.appendChild(tag);

        const strip = document.createElement('div');
        strip.className = 'og-pal-strip';
        const previewCols = [p.tokens.primary, p.tokens.secondary, p.tokens.origin, p.tokens.destination, p.tokens.plateBg];
        for (let c = 0; c < previewCols.length; c++) {
          const seg = document.createElement('span');
          seg.className = 'og-pal-strip-seg';
          seg.style.backgroundColor = previewCols[c];
          strip.appendChild(seg);
        }

        card.appendChild(head);
        card.appendChild(strip);
        card.addEventListener('click', () => this._service.setActive(p.id));
        card.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); this._service.setActive(p.id); }
        });
        list.appendChild(card);
      }
    }

    _renderTokenGroup(grid, list, active) {
      if (!grid) return;
      if (grid.childElementCount === list.length) {
        for (let i = 0; i < list.length; i++) {
          const hex = active.tokens[list[i].key] || '#10b981';
          const cell = grid.children[i];
          const col = cell && cell.querySelector('input[type="color"]');
          const txt = cell && cell.querySelector('.og-pal-hex-input');
          if (col && col.value !== hex) col.value = hex;
          if (txt && document.activeElement !== txt && txt.value !== hex.toUpperCase()) txt.value = hex.toUpperCase();
        }
        return;
      }
      while (grid.firstChild) grid.removeChild(grid.firstChild);
      for (let i = 0; i < list.length; i++) {
        const meta = list[i];
        const hex = active.tokens[meta.key] || '#10b981';
        const cell = document.createElement('div');
        cell.className = 'og-pal-token-cell';
        const input = document.createElement('input');
        input.type = 'color'; input.className = 'og-pal-color-input'; input.value = hex; input.title = `Pick ${meta.label} color`;
        input.addEventListener('change', () => { const v = input.value; this._mutateEditablePalette((p) => { p.tokens[meta.key] = v; }); });
        const info = document.createElement('div'); info.className = 'og-pal-token-meta';
        const lbl = document.createElement('span'); lbl.className = 'og-pal-token-lbl'; lbl.textContent = meta.label;
        const hexInp = document.createElement('input');
        hexInp.type = 'text'; hexInp.className = 'og-studio-input og-pal-hex-input'; hexInp.maxLength = 7; hexInp.value = hex.toUpperCase();
        hexInp.title = `Type or paste #HEX for ${meta.label}`;
        hexInp.addEventListener('change', () => {
          const norm = typeof ColorPaletteCatalog !== 'undefined' ? ColorPaletteCatalog.normalizeHex(hexInp.value, input.value) : input.value;
          this._mutateEditablePalette((p) => { p.tokens[meta.key] = norm; });
        });
        info.appendChild(lbl); info.appendChild(hexInp); cell.appendChild(input); cell.appendChild(info); grid.appendChild(cell);
      }
    }

    _renderTokens(active) {
      this._renderTokenGroup(this._el.tokenGrid, CORE_TOKEN_META, active);
      this._renderTokenGroup(this._el.advTokenGrid, ADV_TOKEN_META, active);
    }

    _renderCategorical(active) {
      const row = this._el.catRow;
      if (!row) return;
      while (row.firstChild) row.removeChild(row.firstChild);
      const list = active.categorical || [];
      for (let i = 0; i < list.length; i++) {
        const slot = document.createElement('div');
        slot.className = 'og-pal-swatch-slot';
        const inp = document.createElement('input');
        inp.type = 'color';
        inp.className = 'og-pal-color-input';
        inp.value = list[i];
        inp.title = `Categorical swatch ${i + 1}`;
        const idx = i;
        inp.addEventListener('change', () => {
          this._mutateEditablePalette((p) => { p.categorical[idx] = inp.value; });
        });
        const cap = document.createElement('span');
        cap.className = 'og-pal-swatch-caption';
        cap.textContent = `#${i + 1}`;
        slot.appendChild(inp);
        slot.appendChild(cap);
        row.appendChild(slot);
      }
    }

    _renderChoropleth(active) {
      const row = this._el.choroRow;
      if (!row) return;
      while (row.firstChild) row.removeChild(row.firstChild);
      const stops = (active.choropleth && active.choropleth.stops) || [];
      const labels = ['Low', '25%', 'Mid', '75%', 'High'];
      for (let i = 0; i < stops.length; i++) {
        const slot = document.createElement('div');
        slot.className = 'og-pal-swatch-slot';
        const inp = document.createElement('input');
        inp.type = 'color';
        inp.className = 'og-pal-color-input';
        inp.value = stops[i];
        inp.title = `Choropleth stop ${labels[i] || (i + 1)}`;
        const idx = i;
        inp.addEventListener('change', () => {
          this._mutateEditablePalette((p) => { p.choropleth.stops[idx] = inp.value; });
        });
        const cap = document.createElement('span');
        cap.className = 'og-pal-swatch-caption';
        cap.textContent = labels[i] || String(i + 1);
        slot.appendChild(inp);
        slot.appendChild(cap);
        row.appendChild(slot);
      }
      const ndSlot = document.createElement('div');
      ndSlot.className = 'og-pal-swatch-slot';
      const ndInp = document.createElement('input');
      ndInp.type = 'color';
      ndInp.className = 'og-pal-color-input';
      ndInp.value = (active.choropleth && active.choropleth.noData) || '#4b5563';
      ndInp.title = 'Choropleth missing data color';
      ndInp.addEventListener('change', () => {
        this._mutateEditablePalette((p) => { p.choropleth.noData = ndInp.value; });
      });
      const ndCap = document.createElement('span');
      ndCap.className = 'og-pal-swatch-caption';
      ndCap.textContent = 'N/A';
      ndSlot.appendChild(ndInp);
      ndSlot.appendChild(ndCap);
      row.appendChild(ndSlot);
    }

    _renderDnaAndMap(active) {
      const el = this._el, d = active.styleDna || {}, m = active.mapStyle || {}, g = m.grade || {};
      const setR = (inp, lbl, val, sfx) => { if (inp) inp.value = String(val); if (lbl) lbl.textContent = `${val}${sfx}`; };
      setR(el.dnaFillOp, el.dnaFillOpVal, d.regionFillOpacity !== undefined ? d.regionFillOpacity : 65, '%');
      setR(el.dnaStrokeW, el.dnaStrokeWVal, d.regionStrokeWidth !== undefined ? d.regionStrokeWidth : 2.5, 'px');
      if (el.dnaStrokeAlign) el.dnaStrokeAlign.value = d.regionStrokeAlign || 'center';
      if (el.dnaStrokeJoin) el.dnaStrokeJoin.value = d.regionStrokeJoin || 'round';
      setR(el.dnaRouteW, el.dnaRouteWVal, d.routeStrokeWidth !== undefined ? d.routeStrokeWidth : 4.5, 'px');
      setR(el.dnaCornerR, el.dnaCornerRVal, d.labelCornerRadius !== undefined ? d.labelCornerRadius : 12, 'px');
      setR(el.dnaPlateOp, el.dnaPlateOpVal, d.labelBgOpacity !== undefined ? d.labelBgOpacity : 88, '%');
      if (el.dnaLabelStyle) el.dnaLabelStyle.value = d.labelStyle || 'pill';
      if (el.dnaGlow) el.dnaGlow.checked = Boolean(d.glowEnabled);
      if (el.dnaCasing) el.dnaCasing.checked = Boolean(d.casingEnabled);
      if (el.mapSource) el.mapSource.value = m.tileSource || 'esri';
      if (el.gradeEnabled) el.gradeEnabled.checked = Boolean(g.enabled);
      setR(el.gradeSat, el.gradeSatVal, g.saturation || 0, '');
      setR(el.gradeBri, el.gradeBriVal, g.brightness || 0, '');
      setR(el.gradeTintAmt, el.gradeTintAmtVal, g.tintAmount || 0, '%');
      if (el.gradeTintCol) el.gradeTintCol.value = g.tintColor || '#0b192c';
      if (el.gradeTintHex) el.gradeTintHex.value = (g.tintColor || '#0b192c').toUpperCase();
    }

    _renderWcagBadge(active) {
      const badge = this._el.wcagBadge;
      const fixBtn = this._el.fixContrastBtn;
      if (!badge || typeof ColorHarmonyEngine === 'undefined') return;
      const ratio = ColorHarmonyEngine.computeContrastRatio(active.tokens.plateText, active.tokens.plateBg);
      const info = ColorHarmonyEngine.getWcagGrade(ratio);
      badge.textContent = info.label;
      badge.classList.remove('ok', 'warn', 'fail');
      badge.classList.add(info.grade === 'AAA' || info.grade === 'AA' ? 'ok' : (info.grade === 'AA-L' ? 'warn' : 'fail'));
      if (fixBtn) fixBtn.style.display = ratio < 4.5 ? '' : 'none';
    }

    _drawPreview(p) {
      const canvas = this._el.previewCanvas;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const w = canvas.width;
      const h = canvas.height;
      const t = p.tokens;
      const dna = p.styleDna || {};
      const gr = (p.mapStyle && p.mapStyle.grade) || {};

      ctx.clearRect(0, 0, w, h);
      let bgMode = this._previewBgMode;
      if (bgMode === 'auto') {
        const ts = p.mapStyle && p.mapStyle.tileSource;
        bgMode = ts === 'cartoLight' || ts === 'osm' ? 'light' : (ts === 'cartoDark' ? 'dark' : 'satellite');
      }
      if (bgMode === 'light') {
        ctx.fillStyle = '#ddd7ca';
        ctx.fillRect(0, 0, w, h);
      } else if (bgMode === 'satellite') {
        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, '#133146');
        grad.addColorStop(0.45, '#2b4738');
        grad.addColorStop(1, '#5c523b');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
      } else {
        ctx.fillStyle = '#11161f';
        ctx.fillRect(0, 0, w, h);
      }
      if (gr.enabled && Number(gr.tintAmount) > 0 && gr.tintColor) {
        ctx.save();
        ctx.fillStyle = gr.tintColor;
        ctx.globalAlpha = Math.min(0.65, (Number(gr.tintAmount) || 0) / 100);
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }
      ctx.strokeStyle = bgMode === 'light' ? 'rgba(20,24,32,0.09)' : 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1;
      for (let gx = 40; gx < w; gx += 40) { ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke(); }
      for (let gy = 32; gy < h; gy += 32) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke(); }

      // 1. Sample Country / GeoJSON Polygon with Style DNA opacity & strokeWidth
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(32, 92); ctx.lineTo(72, 40); ctx.lineTo(142, 46); ctx.lineTo(158, 86); ctx.lineTo(112, 114); ctx.lineTo(48, 108);
      ctx.closePath();
      ctx.fillStyle = t.primary;
      ctx.globalAlpha = Math.max(0.1, Math.min(1, (Number(dna.regionFillOpacity) || 65) / 100));
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = t.stroke;
      ctx.lineWidth = Math.max(1, Math.min(5, (Number(dna.regionStrokeWidth) || 2.5) * 0.85));
      ctx.stroke();
      ctx.restore();

      // 2. Sample Route Arc (Origin -> Destination) with Glow/Casing DNA
      const rw = Math.max(2, Math.min(7, (Number(dna.routeStrokeWidth) || 4.5) * 0.72));
      ctx.save();
      if (dna.casingEnabled) {
        ctx.strokeStyle = 'rgba(8, 10, 16, 0.85)';
        ctx.lineWidth = rw + 3;
        ctx.beginPath(); ctx.moveTo(102, 82); ctx.quadraticCurveTo(215, 14, 326, 88); ctx.stroke();
      }
      if (dna.glowEnabled) {
        ctx.shadowColor = t.secondary;
        ctx.shadowBlur = 10;
      }
      ctx.strokeStyle = t.secondary;
      ctx.lineWidth = rw;
      ctx.beginPath(); ctx.moveTo(102, 82); ctx.quadraticCurveTo(215, 14, 326, 88); ctx.stroke();
      ctx.shadowBlur = 0;
      for (const node of [{ x: 102, y: 82, c: t.origin }, { x: 326, y: 88, c: t.destination }]) {
        ctx.fillStyle = node.c;
        ctx.strokeStyle = t.stroke;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(node.x, node.y, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      ctx.restore();

      // 3. Sample Ground Path with Waypoint & Actor
      ctx.save();
      ctx.strokeStyle = t.secondary;
      ctx.lineWidth = Math.max(2, rw * 0.8);
      ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.moveTo(326, 88); ctx.lineTo(392, 62); ctx.lineTo(454, 94); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = t.waypoint;
      ctx.strokeStyle = t.stroke;
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(392, 62, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = t.actor;
      ctx.beginPath(); ctx.arc(360, 75, 5.5, 0, Math.PI * 2); ctx.fill();
      ctx.restore();

      // 4. Sample Spatial Pin + Styled Callout Plate
      const px = 492, py = 96;
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath(); ctx.ellipse(px, py + 1, 8, 3.5, 0, 0, Math.PI * 2); ctx.fill();
      const pinRimCol = (typeof ColorPaletteCatalog !== 'undefined' && typeof ColorPaletteCatalog.resolveRoleTokens === 'function')
        ? ColorPaletteCatalog.resolveRoleTokens(p).hex.pinRim
        : t.stroke;
      const plateBorderCol = (typeof ColorPaletteCatalog !== 'undefined' && typeof ColorPaletteCatalog.resolveContrastingAccent === 'function')
        ? ColorPaletteCatalog.resolveContrastingAccent(t.primary, t.plateBg, t.plateText)
        : t.primary;
      ctx.fillStyle = t.primary;
      ctx.strokeStyle = pinRimCol;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px - 9, py - 14);
      ctx.arc(px, py - 19, 10, Math.PI * 0.85, Math.PI * 0.15, false);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = typeof ColorPaletteCatalog !== 'undefined' ? ColorPaletteCatalog.getContrastText(t.primary) : '#ffffff';
      ctx.beginPath(); ctx.arc(px, py - 19, 3.5, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = Math.max(0.2, Math.min(1, (Number(dna.labelBgOpacity) || 88) / 100));
      ctx.fillStyle = t.plateBg;
      ctx.strokeStyle = plateBorderCol;
      ctx.lineWidth = 1.25;
      ctx.fillRect(px - 44, py - 52, 88, 19);
      ctx.globalAlpha = 1;
      ctx.strokeRect(px - 44, py - 52, 88, 19);
      ctx.fillStyle = t.plateText;
      ctx.font = '700 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('CAPITAL PIN', px, py - 42.5);
      ctx.restore();

      // 5. Choropleth Ramp Strip along bottom
      const stops = (p.choropleth && p.choropleth.stops) || [];
      const barW = 150, barH = 8, bx = 14, by = h - 18;
      for (let i = 0; i < stops.length; i++) {
        ctx.fillStyle = stops[i];
        ctx.fillRect(bx + i * (barW / stops.length), by, barW / stops.length, barH);
      }
    }

    _readApplyScope() {
      const el = this._el;
      return {
        regions: el.scopeRegions ? el.scopeRegions.checked : true,
        routes: el.scopeRoutes ? el.scopeRoutes.checked : true,
        paths: el.scopePaths ? el.scopePaths.checked : true,
        pins: el.scopePins ? el.scopePins.checked : true,
        labels: el.scopeLabels ? el.scopeLabels.checked : true,
        styleDna: el.scopeDna ? el.scopeDna.checked : true,
        mapStyle: el.scopeMap ? el.scopeMap.checked : false
      };
    }

    _handleExport(isBundle) {
      if (!this._service) return;
      const active = this._service.getActive();
      const json = isBundle ? this._service.exportBundleJson() : this._service.exportJson(active && active.id);
      if (!json) return;
      try {
        const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
        const a = document.createElement('a');
        a.href = url; a.download = isBundle ? 'opengeo-theme-pack.json' : `opengeo-theme-${(active && active.id) || 'custom'}.json`;
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        this._toast(isBundle ? 'Exported OpenGeo theme pack.' : `Exported "${active.name}".`, 'success');
      } catch (err) { this._toast('Export failed: ' + err.message, 'error'); }
    }

    _handleImportFile(file) {
      if (!this._service || !file) return;
      if (file.size > 262144) { this._toast('Theme file is too large (max 256 KB).', 'error'); return; }
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const imported = this._service.importJson(String(reader.result || ''), { activate: true });
          if (imported) this._toast(`Imported theme "${imported.name}".`, 'success');
        } catch (err) { this._toast('Invalid theme file: ' + err.message, 'error'); }
      };
      reader.readAsText(file);
    }

    async _handlePullFromAE() {
      if (!this._service || !this.app || !this.app.activeCompId) { this._toast('Open an active OpenGeo composition first.', 'warning'); return; }
      const data = await this._service.readFromAEController(this.app);
      if (!data || !data.tokens) { this._toast('No OpenGeo Theme Controller found in active comp yet.', 'info'); return; }
      this._mutateEditablePalette((p) => {
        p.tokens = Object.assign({}, p.tokens, data.tokens);
        if (data.styleDna) p.styleDna = Object.assign({}, p.styleDna, data.styleDna);
        if (data.grade && p.mapStyle) p.mapStyle.grade = Object.assign({}, p.mapStyle.grade, data.grade);
      });
      this._toast('Pulled live theme values from AE OpenGeo Theme Controller!', 'success');
    }

    _scheduleLiveCompApply() {
      const app = this.app;
      if (!app || !app.activeCompId || !app.featureManager || typeof app.featureManager.applyPaletteToComposition !== 'function') return;
      const strict = this._service && typeof this._service.isStrictEnforcement === 'function' && this._service.isStrictEnforcement();
      if (!strict) return;
      const palette = this._service && this._service.getActive();
      if (!palette) return;
      const scope = this._readApplyScope();
      const lp = app.systemContext && app.systemContext.livePatch;
      if (lp && typeof lp.schedule === 'function') {
        if (typeof lp.isEnabled === 'function' && !lp.isEnabled()) return;
        lp.schedule('palette:comp', () => app.featureManager.applyPaletteToComposition(palette, scope), { debounceMs: 140 });
      } else {
        app.featureManager.applyPaletteToComposition(palette, scope).catch(() => {});
      }
    }

    async _handleApplyToComp() {
      if (this._applying || !this._service) return;
      const app = this.app;
      const fm = app && app.featureManager;
      if (!fm || typeof fm.applyPaletteToComposition !== 'function') {
        this._toast('Composition re-theme service unavailable.', 'warning');
        return;
      }
      const palette = this._service.getActive();
      if (!palette) return;
      const scope = this._readApplyScope();
      this._applying = true;
      if (this._el.applyCompBtn) this._el.applyCompBtn.disabled = true;
      if (this._el.applyCompLabel) this._el.applyCompLabel.textContent = 'Applying...';
      try {
        const res = await fm.applyPaletteToComposition(palette, scope);
        const count = res && Number.isFinite(res.updated) ? res.updated : 0, skipped = res && Number.isFinite(res.skipped) ? res.skipped : 0;
        this._toast(count > 0 ? `Applied "${palette.name}" to ${count} layer${count === 1 ? '' : 's'}${skipped ? ` (${skipped} locked)` : ''}!` : `Synced "${palette.name}" to OpenGeo Theme Controller.`, count > 0 ? 'success' : 'info');
      } catch (err) {
        this._toast('Failed to apply theme: ' + err.message, 'error');
      } finally {
        this._applying = false;
        if (this._el.applyCompBtn) this._el.applyCompBtn.disabled = false;
        if (this._el.applyCompLabel) this._el.applyCompLabel.textContent = 'Apply Theme to Comp';
      }
    }

    _toast(message, type) {
      if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.emit === 'function') globalEventBus.emit('toast:show', { message, type: type || 'info' });
    }

    dispose() {
      const lp = this.app && this.app.systemContext && this.app.systemContext.livePatch;
      if (lp && typeof lp.cancel === 'function') lp.cancel('palette:comp');
      this.close();
      if (this._unsubPalette) { try { this._unsubPalette(); } catch (_e) {} this._unsubPalette = null; }
      while (this._cleanups.length) { try { this._cleanups.pop()(); } catch (_e) {} }
      this._bound = false;
    }
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { ColorPaletteModal };
  if (typeof window !== 'undefined') window.ColorPaletteModal = ColorPaletteModal;
})();
