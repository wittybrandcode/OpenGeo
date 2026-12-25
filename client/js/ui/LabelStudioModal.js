/**
 * OpenGeo — LabelStudioModal / Centralized Label & Callout Studio (Ring 0: 00-platform-kernel)
 *
 * Dedicated modal for styling all 5 independent label categories:
 *   region | location | routeEndpoint | pathStop | routeHud
 * Features 7 dynamic vector plate shapes, 6 IN/OUT motion presets with live
 * requestAnimationFrame preview, native Arabic/RTL accent-side auto-detection,
 * active Theme Studio color integration, JSON import/export, and one-click
 * live composition application without rebuilding feature geometry.
 */
(function () {
  'use strict';

  const SAMPLE_EN = {
    region: 'ALGERIA',
    location: 'CAPITAL HUB',
    routeEndpoint: 'ORIGIN',
    pathStop: 'CHECKPOINT 02',
    routeHud: '1,235 KM'
  };

  const SAMPLE_AR = {
    region: 'الجزائر',
    location: 'الموقع الرئيسي',
    routeEndpoint: 'نقطة الانطلاق',
    pathStop: 'محطة العبور 02',
    routeHud: '1,235 كم'
  };

  const PLATE_SHORT = {
    'none': 'Text Only',
    'box': 'Box',
    'accent-bar': 'Accent Bar',
    'pointer': 'Pointer',
    'leader-elbow': 'Leader',
    'underline-tag': 'Underline',
    'hud-brackets': 'HUD'
  };

  function hexToRgba(hex, alpha) {
    const h = String(hex || '#10b981').replace('#', '');
    if (h.length !== 6) return `rgba(16,185,129,${alpha})`;
    const r = parseInt(h.slice(0, 2), 16) || 0;
    const g = parseInt(h.slice(2, 4), 16) || 0;
    const b = parseInt(h.slice(4, 6), 16) || 0;
    return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha))})`;
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    const rad = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    if (rad > 0) ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    if (rad > 0) ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    if (rad > 0) ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    if (rad > 0) ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  class LabelStudioModal {
    constructor(app, labelStyleService, paletteService) {
      this.app = app || {};
      this._service = labelStyleService || null;
      this._palette = paletteService || (app && app.colorPaletteService) || null;
      this.isOpen = false;
      this._bound = false;
      this._applying = false;
      this._activeCat = 'region';
      this._bgMode = 'auto';
      this._sampleLang = 'en';
      this._animRaf = null;
      this._animStart = 0;
      this._animProgress = 1;
      this._cleanups = [];
      this._unsubLabels = null;
      this._unsubPalette = null;
      this._el = {};
    }

    _listen(target, ev, fn, opts) {
      if (!target || typeof target.addEventListener !== 'function') return;
      target.addEventListener(ev, fn, opts);
      this._cleanups.push(() => { try { target.removeEventListener(ev, fn, opts); } catch (_e) {} });
    }

    _toast(msg, type = 'info') {
      if (this.app && this.app.toast && typeof this.app.toast.show === 'function') {
        this.app.toast.show(msg, type);
      } else if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.emit === 'function') {
        globalEventBus.emit('ui:status', { message: msg, isError: type === 'error' });
      }
    }

    bind() {
      if (this._bound || typeof document === 'undefined') return;
      const byId = (id) => document.getElementById(id);
      const modal = byId('og-label-studio-modal');
      if (!modal) return;
      this._bound = true;

      const idMap = {
        activeBadge: 'og-lbl-active-badge', resetBtn: 'og-lbl-reset-btn',
        importBtn: 'og-lbl-import-btn', importInput: 'og-lbl-import-input',
        exportBtn: 'og-lbl-export-btn', closeBtn: 'og-lbl-close-btn',
        cancelBtn: 'og-lbl-cancel-btn', catTabs: 'og-lbl-cat-tabs',
        bgSwitcher: 'og-lbl-bg-switcher', sampleText: 'og-lbl-sample-text',
        rtlSampleBtn: 'og-lbl-rtl-sample-btn', playBtn: 'og-lbl-play-btn',
        previewCanvas: 'og-lbl-preview-canvas', catDesc: 'og-lbl-cat-desc',
        plateGrid: 'og-lbl-plate-grid', motionSelect: 'og-lbl-motion-select',
        motionDur: 'og-lbl-motion-dur', motionDurVal: 'og-lbl-motion-dur-val',
        displayDur: 'og-lbl-display-dur', displayDurVal: 'og-lbl-display-dur-val',
        useMarkers: 'og-lbl-use-markers', fadeOut: 'og-lbl-fade-out',
        orientSelect: 'og-lbl-orient-select', accentSide: 'og-lbl-accent-side',
        fontSize: 'og-lbl-font-size', fontSizeVal: 'og-lbl-font-size-val',
        tracking: 'og-lbl-tracking', trackingVal: 'og-lbl-tracking-val',
        padX: 'og-lbl-pad-x', padXVal: 'og-lbl-pad-x-val',
        padY: 'og-lbl-pad-y', padYVal: 'og-lbl-pad-y-val',
        cornerR: 'og-lbl-corner-r', cornerRVal: 'og-lbl-corner-r-val',
        bgOpacity: 'og-lbl-bg-opacity', bgOpacityVal: 'og-lbl-bg-opacity-val',
        borderW: 'og-lbl-border-w', borderWVal: 'og-lbl-border-w-val', borderAlign: 'og-lbl-border-align', borderJoin: 'og-lbl-border-join',
        uppercase: 'og-lbl-uppercase', leaderRow: 'og-lbl-leader-row',
        leaderX: 'og-lbl-leader-x', leaderXVal: 'og-lbl-leader-x-val',
        leaderY: 'og-lbl-leader-y', leaderYVal: 'og-lbl-leader-y-val',
        syncTheme: 'og-lbl-sync-theme', themeNote: 'og-lbl-theme-note',
        applyCatBtn: 'og-lbl-apply-cat-btn', applyCatLabel: 'og-lbl-apply-cat-label',
        applyAllBtn: 'og-lbl-apply-all-btn', applyAllLabel: 'og-lbl-apply-all-label',
        mainBtn: 'label-studio-btn'
      };
      this._el = { modal };
      for (const [k, id] of Object.entries(idMap)) this._el[k] = byId(id);

      this._buildPlateCards();
      this._bindEvents();

      if (this._service && typeof this._service.onChange === 'function') {
        this._unsubLabels = this._service.onChange(() => {
          if (this.isOpen) this._syncUI();
        });
      }
      if (this._palette && typeof this._palette.onChange === 'function') {
        this._unsubPalette = this._palette.onChange(() => {
          if (this.isOpen) {
            this._updateThemeNote();
            this._drawPlateThumbs();
            this._drawPreview(this._animProgress);
          }
        });
      }
    }

    _bindEvents() {
      const el = this._el;
      this._listen(el.mainBtn, 'click', () => this.open(this._activeCat));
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

      if (el.catTabs) {
        const tabs = el.catTabs.querySelectorAll('[data-lbl-cat]');
        for (let i = 0; i < tabs.length; i++) {
          const btn = tabs[i];
          this._listen(btn, 'click', () => this._selectCategory(btn.getAttribute('data-lbl-cat')));
        }
      }

      if (el.bgSwitcher) {
        const btns = el.bgSwitcher.querySelectorAll('[data-bg]');
        for (let i = 0; i < btns.length; i++) {
          const btn = btns[i];
          this._listen(btn, 'click', () => {
            this._bgMode = btn.getAttribute('data-bg') || 'auto';
            btns.forEach((b) => b.classList.toggle('active', b === btn));
            this._drawPreview(this._animProgress);
          });
        }
      }

      this._listen(el.sampleText, 'input', () => this._drawPreview(this._animProgress));
      this._listen(el.rtlSampleBtn, 'click', () => {
        this._sampleLang = this._sampleLang === 'en' ? 'ar' : 'en';
        if (el.sampleText) {
          el.sampleText.value = this._sampleLang === 'ar'
            ? (SAMPLE_AR[this._activeCat] || 'الجزائر')
            : (SAMPLE_EN[this._activeCat] || 'ALGERIA');
        }
        this._drawPreview(1);
      });
      this._listen(el.playBtn, 'click', () => this._playMotion());

      const patch = (obj, replay = false) => {
        if (!this._service) return;
        this._service.updateProfile(this._activeCat, obj);
        if (replay) this._playMotion();
      };

      this._listen(el.motionSelect, 'change', () => patch({ motionStyle: el.motionSelect.value }, true));
      this._listen(el.orientSelect, 'change', () => patch({ orientationMode: el.orientSelect.value }));
      this._listen(el.accentSide, 'change', () => patch({ accentSide: el.accentSide.value }));
      this._listen(el.uppercase, 'change', () => patch({ uppercase: Boolean(el.uppercase.checked) }));

      const bindSlider = (inputEl, valEl, key, fmt, replay = false) => {
        if (!inputEl) return;
        this._listen(inputEl, 'input', () => {
          const n = Number(inputEl.value);
          if (valEl) valEl.textContent = fmt(n);
          patch({ [key]: n }, false);
        });
        if (replay) {
          this._listen(inputEl, 'change', () => this._playMotion());
        }
      };

      bindSlider(el.motionDur, el.motionDurVal, 'motionDuration', (n) => `${n.toFixed(2)}s`, true);
      bindSlider(el.displayDur, el.displayDurVal, 'displayDuration', (n) => `${n.toFixed(1)}s`);
      this._listen(el.useMarkers, 'change', () => patch({ useMarkers: Boolean(el.useMarkers.checked) }));
      this._listen(el.fadeOut, 'change', () => patch({ fadeOut: Boolean(el.fadeOut.checked) }));
      bindSlider(el.fontSize, el.fontSizeVal, 'fontSize', (n) => `${Math.round(n)}px`);
      bindSlider(el.tracking, el.trackingVal, 'tracking', (n) => `${Math.round(n)}`);
      bindSlider(el.padX, el.padXVal, 'paddingX', (n) => `${Math.round(n)}px`);
      bindSlider(el.padY, el.padYVal, 'paddingY', (n) => `${Math.round(n)}px`);
      bindSlider(el.cornerR, el.cornerRVal, 'cornerRadius', (n) => `${Math.round(n)}px`);
      bindSlider(el.bgOpacity, el.bgOpacityVal, 'bgOpacity', (n) => `${Math.round(n)}%`);
      bindSlider(el.borderW, el.borderWVal, 'borderWidth', (n) => `${n.toFixed(1)}px`);
      this._listen(el.borderAlign, 'change', () => patch({ borderAlign: el.borderAlign.value }));
      this._listen(el.borderJoin, 'change', () => patch({ borderJoin: el.borderJoin.value }));
      bindSlider(el.leaderX, el.leaderXVal, 'leaderX', (n) => `${Math.round(n)}px`);
      bindSlider(el.leaderY, el.leaderYVal, 'leaderY', (n) => `${Math.round(n)}px`);

      this._listen(el.syncTheme, 'change', () => {
        if (this._service) this._service.setSyncWithTheme(Boolean(el.syncTheme.checked));
      });

      this._listen(el.resetBtn, 'click', () => {
        if (!this._service) return;
        this._service.resetCategory(this._activeCat);
        this._toast('Reset label category to default broadcast preset.', 'info');
      });

      this._listen(el.exportBtn, 'click', () => this._exportJson());
      this._listen(el.importBtn, 'click', () => { if (el.importInput) el.importInput.click(); });
      this._listen(el.importInput, 'change', (e) => this._importJsonFile(e));
      this._listen(el.applyCatBtn, 'click', () => this._applyToComp(false));
      this._listen(el.applyAllBtn, 'click', () => this._applyToComp(true));
    }

    _buildPlateCards() {
      const grid = this._el.plateGrid;
      if (!grid || typeof LabelStyleCatalog === 'undefined') return;
      while (grid.firstChild) grid.removeChild(grid.firstChild);
      const list = LabelStyleCatalog.PLATE_STYLES || [];
      for (let i = 0; i < list.length; i++) {
        const ps = list[i];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'og-lbl-plate-card';
        btn.dataset.plateStyle = ps.id;
        btn.title = `${ps.label} — ${ps.desc}`;

        const thumb = document.createElement('div');
        thumb.className = 'og-lbl-plate-thumb';
        const cv = document.createElement('canvas');
        cv.className = 'og-lbl-plate-thumb-canvas';
        cv.width = 78;
        cv.height = 26;
        cv.dataset.thumbPlate = ps.id;
        thumb.appendChild(cv);

        const lbl = document.createElement('span');
        lbl.className = 'og-lbl-plate-name';
        lbl.textContent = ps.label;

        btn.appendChild(thumb);
        btn.appendChild(lbl);
        this._listen(btn, 'click', () => {
          if (!this._service) return;
          this._service.updateProfile(this._activeCat, { plateStyle: ps.id });
          this._playMotion();
        });
        grid.appendChild(btn);
      }
      this._drawPlateThumbs();
    }

    _getActiveColors() {
      const t = this._palette && typeof this._palette.getTokens === 'function' ? this._palette.getTokens() : {};
      const plateBg = t.plateBg || '#0b0f17';
      const plateText = t.plateText || '#ffffff';
      const accentByCat = {
        region: t.primary || '#10b981',
        location: t.primary || '#10b981',
        routeEndpoint: t.origin || '#10b981',
        pathStop: t.waypoint || '#38bdf8',
        routeHud: t.secondary || '#f59e0b'
      };
      const rawAccent = accentByCat[this._activeCat] || t.primary || '#10b981';
      const safeAccent = (typeof ColorPaletteCatalog !== 'undefined' && typeof ColorPaletteCatalog.resolveContrastingAccent === 'function')
        ? ColorPaletteCatalog.resolveContrastingAccent(rawAccent, plateBg, plateText)
        : rawAccent;
      return {
        accent: safeAccent,
        secondary: t.secondary || '#f59e0b',
        plateBg,
        plateText,
        stroke: t.stroke || '#ffffff'
      };
    }

    _drawPlateThumbs() {
      const grid = this._el.plateGrid;
      if (!grid) return;
      const cols = this._getActiveColors();
      const canvases = grid.querySelectorAll('canvas[data-thumb-plate]');
      for (let i = 0; i < canvases.length; i++) {
        const cv = canvases[i];
        const style = cv.dataset.thumbPlate;
        const ctx = cv.getContext('2d');
        if (!ctx) continue;
        ctx.clearRect(0, 0, cv.width, cv.height);
        const cx = 39, cy = 13, w = 44, h = 14, x = cx - w / 2, y = cy - h / 2;

        if (style === 'box') {
          drawRoundedRect(ctx, x, y, w, h, 3);
          ctx.fillStyle = cols.plateBg;
          ctx.fill();
          ctx.strokeStyle = cols.accent;
          ctx.lineWidth = 1.2;
          ctx.stroke();
        } else if (style === 'accent-bar') {
          ctx.fillStyle = cols.plateBg;
          ctx.fillRect(x, y, w, h);
          ctx.fillStyle = cols.accent;
          ctx.fillRect(x, y, 4, h);
        } else if (style === 'pointer') {
          ctx.fillStyle = cols.plateBg;
          ctx.fillRect(x, y - 2, w, h - 1);
          ctx.strokeStyle = cols.accent;
          ctx.lineWidth = 1;
          ctx.strokeRect(x, y - 2, w, h - 1);
          ctx.beginPath();
          ctx.moveTo(cx - 4, y + h - 3);
          ctx.lineTo(cx, y + h + 3);
          ctx.lineTo(cx + 4, y + h - 3);
          ctx.closePath();
          ctx.fillStyle = cols.accent;
          ctx.fill();
        } else if (style === 'leader-elbow') {
          ctx.strokeStyle = cols.accent;
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.moveTo(12, 21);
          ctx.lineTo(24, 11);
          ctx.lineTo(31, 11);
          ctx.stroke();
          ctx.fillStyle = cols.accent;
          ctx.beginPath();
          ctx.arc(12, 21, 2.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = cols.plateBg;
          ctx.fillRect(31, 4, 36, 13);
          ctx.strokeRect(31, 4, 36, 13);
        } else if (style === 'underline-tag') {
          ctx.fillStyle = hexToRgba(cols.plateBg, 0.55);
          ctx.fillRect(x, y, w, h - 2);
          ctx.fillStyle = cols.accent;
          ctx.fillRect(x, y + h - 2, w, 2);
        } else if (style === 'hud-brackets') {
          ctx.fillStyle = hexToRgba(cols.plateBg, 0.72);
          ctx.fillRect(x, y, w, h);
          ctx.strokeStyle = cols.accent;
          ctx.lineWidth = 1.4;
          const b = 5;
          ctx.beginPath();
          ctx.moveTo(x + b, y); ctx.lineTo(x, y); ctx.lineTo(x, y + b);
          ctx.moveTo(x + w - b, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + b);
          ctx.moveTo(x, y + h - b); ctx.lineTo(x, y + h); ctx.lineTo(x + b, y + h);
          ctx.moveTo(x + w, y + h - b); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w - b, y + h);
          ctx.stroke();
        }
        // Text line indicator
        ctx.fillStyle = cols.plateText;
        if (style === 'leader-elbow') {
          ctx.fillRect(36, 9.5, 24, 2);
        } else {
          ctx.fillRect(cx - 12, cy - (style === 'pointer' ? 3 : 1), 24, 2);
        }
      }
    }

    open(categoryId) {
      if (!this._bound) this.bind();
      if (!this._el.modal) return;
      if (categoryId && typeof LabelStyleCatalog !== 'undefined' && LabelStyleCatalog.CATEGORY_IDS.includes(categoryId)) {
        this._activeCat = categoryId;
      }
      this.isOpen = true;
      this._el.modal.style.display = 'flex';
      this._syncSampleForCategory();
      this._syncUI();
      this._playMotion();
      if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
        try { lucide.createIcons({ root: this._el.modal }); } catch (_e) {}
      }
    }

    close() {
      this._stopAnim();
      this.isOpen = false;
      if (this._el.modal) this._el.modal.style.display = 'none';
    }

    _selectCategory(catId) {
      if (!catId || catId === this._activeCat) return;
      this._activeCat = catId;
      this._syncSampleForCategory();
      this._syncUI();
      this._playMotion();
    }

    _syncSampleForCategory() {
      if (!this._el.sampleText) return;
      const map = this._sampleLang === 'ar' ? SAMPLE_AR : SAMPLE_EN;
      this._el.sampleText.value = map[this._activeCat] || 'OPENGEO';
    }

    _updateThemeNote() {
      if (!this._el.themeNote) return;
      const activePal = this._palette && typeof this._palette.getActive === 'function' ? this._palette.getActive() : null;
      this._el.themeNote.textContent = activePal
        ? `Palette colors linked to "${activePal.name}"`
        : 'Colors follow active Theme Studio palette';
    }

    _syncUI() {
      if (!this._service || typeof LabelStyleCatalog === 'undefined') return;
      const el = this._el;
      const p = this._service.getProfile(this._activeCat);
      const all = this._service.getAllProfiles();
      const catMeta = (LabelStyleCatalog.CATEGORIES || []).find((c) => c.id === this._activeCat);

      if (el.activeBadge && catMeta) el.activeBadge.textContent = catMeta.label;
      if (el.catDesc && catMeta) el.catDesc.textContent = `${catMeta.description} — dynamic AE sourceRectAtTime vector callout + IN/OUT markers.`;
      if (el.applyCatLabel && catMeta) el.applyCatLabel.textContent = `Apply ${catMeta.shortLabel}`;

      if (el.catTabs) {
        const tabs = el.catTabs.querySelectorAll('[data-lbl-cat]');
        for (let i = 0; i < tabs.length; i++) {
          const id = tabs[i].getAttribute('data-lbl-cat');
          const active = id === this._activeCat;
          tabs[i].classList.toggle('active', active);
          tabs[i].setAttribute('aria-selected', active ? 'true' : 'false');
          const sub = tabs[i].querySelector('[data-lbl-sub]');
          if (sub && all[id]) sub.textContent = PLATE_SHORT[all[id].plateStyle] || all[id].plateStyle;
        }
      }

      if (el.plateGrid) {
        const cards = el.plateGrid.querySelectorAll('[data-plate-style]');
        for (let i = 0; i < cards.length; i++) {
          cards[i].classList.toggle('active', cards[i].dataset.plateStyle === p.plateStyle);
        }
      }

      if (el.motionSelect) el.motionSelect.value = p.motionStyle;
      if (el.orientSelect) el.orientSelect.value = p.orientationMode;
      if (el.accentSide) el.accentSide.value = p.accentSide;
      if (el.uppercase) el.uppercase.checked = Boolean(p.uppercase);
      if (el.syncTheme) el.syncTheme.checked = this._service.isSyncWithTheme();

      const setR = (inp, valEl, v, txt) => {
        if (inp) inp.value = String(v);
        if (valEl) valEl.textContent = txt;
      };
      setR(el.motionDur, el.motionDurVal, p.motionDuration, `${Number(p.motionDuration).toFixed(2)}s`);
      setR(el.displayDur, el.displayDurVal, p.displayDuration || 4.0, `${Number(p.displayDuration || 4.0).toFixed(1)}s`);
      if (el.useMarkers) el.useMarkers.checked = p.useMarkers !== false;
      if (el.fadeOut) el.fadeOut.checked = p.fadeOut !== false;
      setR(el.fontSize, el.fontSizeVal, p.fontSize, `${p.fontSize}px`);
      setR(el.tracking, el.trackingVal, p.tracking, `${p.tracking}`);
      setR(el.padX, el.padXVal, p.paddingX, `${p.paddingX}px`);
      setR(el.padY, el.padYVal, p.paddingY, `${p.paddingY}px`);
      setR(el.cornerR, el.cornerRVal, p.cornerRadius, `${p.cornerRadius}px`);
      setR(el.bgOpacity, el.bgOpacityVal, p.bgOpacity, `${p.bgOpacity}%`);
      setR(el.borderW, el.borderWVal, p.borderWidth, `${Number(p.borderWidth).toFixed(1)}px`);
      if (el.borderAlign) el.borderAlign.value = p.borderAlign || 'center';
      if (el.borderJoin) el.borderJoin.value = p.borderJoin || 'round';
      setR(el.leaderX, el.leaderXVal, p.leaderX, `${p.leaderX}px`);
      setR(el.leaderY, el.leaderYVal, p.leaderY, `${p.leaderY}px`);

      if (el.leaderRow) el.leaderRow.classList.toggle('is-disabled', p.plateStyle !== 'leader-elbow');

      this._updateThemeNote();
      this._drawPlateThumbs();
      this._drawPreview(this._animProgress);
    }

    _stopAnim() {
      if (this._animRaf) {
        cancelAnimationFrame(this._animRaf);
        this._animRaf = null;
      }
    }

    _playMotion() {
      this._stopAnim();
      const p = this._service ? this._service.getProfile(this._activeCat) : { motionStyle: 'fade', motionDuration: 0.45 };
      if (!p || p.motionStyle === 'none') {
        this._animProgress = 1;
        this._drawPreview(1);
        return;
      }
      const durMs = Math.max(150, (Number(p.motionDuration) || 0.45) * 1000);
      this._animStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const tick = (now) => {
        const elapsed = (now || Date.now()) - this._animStart;
        const t = Math.max(0, Math.min(1, elapsed / durMs));
        this._animProgress = t;
        this._drawPreview(t);
        if (t < 1 && this.isOpen) {
          this._animRaf = requestAnimationFrame(tick);
        } else {
          this._animRaf = null;
        }
      };
      this._animRaf = requestAnimationFrame(tick);
    }

    _drawPreview(progress = 1) {
      const cv = this._el.previewCanvas;
      if (!cv || !this._service) return;
      const ctx = cv.getContext('2d');
      if (!ctx) return;

      const W = cv.width, H = cv.height;
      const p = this._service.getProfile(this._activeCat);
      const cols = this._getActiveColors();

      // Backdrop fill
      let bgMode = this._bgMode;
      if (bgMode === 'auto') {
        const pal = this._palette && typeof this._palette.getActive === 'function' ? this._palette.getActive() : null;
        const src = pal && pal.mapStyle ? (pal.mapStyle.tileSource || pal.mapStyle.source || 'esri') : 'esri';
        bgMode = src === 'cartoLight' ? 'light' : (src === 'cartoDark' ? 'dark' : 'satellite');
      }
      ctx.clearRect(0, 0, W, H);
      if (bgMode === 'light') {
        ctx.fillStyle = '#e7e4dc';
      } else if (bgMode === 'dark') {
        ctx.fillStyle = '#10141c';
      } else {
        const g = ctx.createLinearGradient(0, 0, W, H);
        g.addColorStop(0, '#142634');
        g.addColorStop(0.55, '#1e322b');
        g.addColorStop(1, '#3b3224');
        ctx.fillStyle = g;
      }
      ctx.fillRect(0, 0, W, H);

      // Subtle cartographic grid
      ctx.strokeStyle = bgMode === 'light' ? 'rgba(30,41,59,0.10)' : 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1;
      for (let gx = 40; gx < W; gx += 64) {
        ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, H); ctx.stroke();
      }
      for (let gy = 26; gy < H; gy += 48) {
        ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke();
      }

      const cx = W * 0.5, cy = H * 0.54;

      // Contextual map feature silhouette behind the label
      ctx.save();
      if (this._activeCat === 'region') {
        ctx.beginPath();
        ctx.moveTo(cx - 115, cy - 34); ctx.lineTo(cx - 42, cy - 52); ctx.lineTo(cx + 88, cy - 42);
        ctx.lineTo(cx + 125, cy + 12); ctx.lineTo(cx + 55, cy + 48); ctx.lineTo(cx - 95, cy + 38);
        ctx.closePath();
        ctx.fillStyle = hexToRgba(cols.accent, 0.22);
        ctx.fill();
        ctx.strokeStyle = cols.accent;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      } else if (this._activeCat === 'routeEndpoint' || this._activeCat === 'routeHud') {
        ctx.strokeStyle = cols.secondary;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(cx - 190, cy + 28);
        ctx.quadraticCurveTo(cx, cy - 52, cx + 190, cy + 28);
        ctx.stroke();
        ctx.fillStyle = cols.accent;
        ctx.beginPath(); ctx.arc(cx, cy + 20, 5.5, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.6; ctx.stroke();
      } else if (this._activeCat === 'location' || this._activeCat === 'pathStop') {
        ctx.fillStyle = cols.accent;
        ctx.beginPath(); ctx.arc(cx, cy + 28, 6, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.stroke();
      }
      ctx.restore();

      // Measure sample text
      const rawTxt = (this._el.sampleText && this._el.sampleText.value.trim()) || 'OPENGEO';
      const isRtl = typeof LabelStyleCatalog !== 'undefined' && LabelStyleCatalog.containsRtlText(rawTxt);
      const displayTxt = p.uppercase && !isRtl ? rawTxt.toUpperCase() : rawTxt;
      const previewFontPx = Math.max(12, Math.min(34, Math.round(p.fontSize * 0.78)));
      ctx.font = `700 ${previewFontPx}px "Segoe UI", "Inter", sans-serif`;
      try { ctx.direction = isRtl ? 'rtl' : 'ltr'; } catch (_dirErr) {}
      const trackingPx = (Number(p.tracking) || 0) * 0.02;
      const textMetrics = ctx.measureText(displayTxt);
      const tw = textMetrics.width + Math.max(0, displayTxt.length - 1) * trackingPx;
      const th = previewFontPx * 1.18;

      const padX = Math.max(4, p.paddingX * 0.85);
      const padY = Math.max(2, p.paddingY * 0.85);
      const bw = tw + padX * 2;
      const bh = th + padY * 2;

      // Easing for motion preview
      const t = Math.max(0, Math.min(1, progress));
      const easeOut = 1 - Math.pow(1 - t, 3);
      let alpha = 1, scaleX = 1, scaleY = 1, offsetY = 0, clipRatio = 1, leaderTrim = 1;

      if (p.motionStyle === 'fade') {
        alpha = easeOut;
      } else if (p.motionStyle === 'pop') {
        const back = t < 0.72 ? (t / 0.72) * 1.12 : 1.12 - ((t - 0.72) / 0.28) * 0.12;
        scaleX = scaleY = Math.max(0.01, back);
        alpha = Math.min(1, t * 2.5);
      } else if (p.motionStyle === 'slide-up') {
        offsetY = (1 - easeOut) * 20;
        alpha = easeOut;
      } else if (p.motionStyle === 'wipe-box') {
        clipRatio = Math.max(0.01, easeOut);
        alpha = Math.min(1, t * 2.4);
      } else if (p.motionStyle === 'leader-draw') {
        leaderTrim = Math.min(1, t * 1.6);
        alpha = t < 0.3 ? 0 : Math.min(1, (t - 0.3) / 0.7);
      }

      const isLeader = p.plateStyle === 'leader-elbow';
      const lx = isLeader ? Math.max(-130, Math.min(130, (Number(p.leaderX) || 48) * 0.65)) : 0;
      const ly = isLeader ? Math.max(-55, Math.min(55, (Number(p.leaderY) || -44) * 0.65)) : 0;
      const anchorX = cx - (isLeader ? lx * 0.5 : 0);
      const anchorY = cy + (isLeader ? 24 : 0);
      const boxCx = isLeader ? anchorX + lx : cx;
      const boxCy = isLeader ? anchorY + ly : (cy - (p.plateStyle === 'pointer' ? 10 : 4));

      // Leader elbow line drawn BEFORE box
      if (isLeader) {
        const dir = lx >= 0 ? 1 : -1;
        const elbowX = anchorX + lx * 0.45;
        const targetX = boxCx - dir * (bw * 0.5);
        ctx.save();
        ctx.strokeStyle = cols.accent;
        ctx.lineWidth = Math.max(1.5, p.borderWidth || 1.8);
        ctx.beginPath();
        ctx.moveTo(anchorX, anchorY);
        if (leaderTrim < 0.55) {
          const f = leaderTrim / 0.55;
          ctx.lineTo(anchorX + (elbowX - anchorX) * f, anchorY + (boxCy - anchorY) * f);
        } else {
          const f = (leaderTrim - 0.55) / 0.45;
          ctx.lineTo(elbowX, boxCy);
          ctx.lineTo(elbowX + (targetX - elbowX) * f, boxCy);
        }
        ctx.stroke();
        ctx.fillStyle = cols.accent;
        ctx.beginPath(); ctx.arc(anchorX, anchorY, 4.5, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.restore();
      }

      // Plate + Text transform
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(boxCx, boxCy + offsetY);
      ctx.scale(scaleX, scaleY);

      const x = -bw * 0.5, y = -bh * 0.5;
      const bgAlpha = Math.max(0, Math.min(1, (Number(p.bgOpacity) || 88) / 100));
      const useRightBar = p.accentSide === 'right' || (p.accentSide === 'auto' && isRtl);

      if (p.motionStyle === 'wipe-box' && clipRatio < 1) {
        ctx.beginPath();
        const cw = bw * clipRatio;
        ctx.rect(useRightBar ? (bw * 0.5 - cw) : x, y - 16, cw, bh + 32);
        ctx.clip();
      }

      if (p.plateStyle === 'box' || p.plateStyle === 'leader-elbow') {
        drawRoundedRect(ctx, x, y, bw, bh, p.cornerRadius);
        ctx.fillStyle = hexToRgba(cols.plateBg, bgAlpha);
        ctx.fill();
        if (p.borderWidth > 0) {
          ctx.strokeStyle = cols.accent;
          ctx.lineWidth = p.borderWidth;
          ctx.stroke();
        }
      } else if (p.plateStyle === 'accent-bar') {
        drawRoundedRect(ctx, x, y, bw, bh, p.cornerRadius);
        ctx.fillStyle = hexToRgba(cols.plateBg, bgAlpha);
        ctx.fill();
        ctx.fillStyle = cols.accent;
        const barW = Math.max(5, Math.min(8, bh * 0.16));
        ctx.fillRect(useRightBar ? (x + bw - barW) : x, y, barW, bh);
      } else if (p.plateStyle === 'pointer') {
        drawRoundedRect(ctx, x, y, bw, bh, p.cornerRadius);
        ctx.fillStyle = hexToRgba(cols.plateBg, bgAlpha);
        ctx.fill();
        if (p.borderWidth > 0) {
          ctx.strokeStyle = cols.accent;
          ctx.lineWidth = p.borderWidth;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.moveTo(-8, y + bh);
        ctx.lineTo(0, y + bh + 10);
        ctx.lineTo(8, y + bh);
        ctx.closePath();
        ctx.fillStyle = cols.accent;
        ctx.fill();
      } else if (p.plateStyle === 'underline-tag') {
        ctx.fillStyle = hexToRgba(cols.plateBg, bgAlpha * 0.65);
        ctx.fillRect(x, y, bw, bh);
        ctx.fillStyle = cols.accent;
        ctx.fillRect(x, y + bh - 3, bw, 3);
      } else if (p.plateStyle === 'hud-brackets') {
        ctx.fillStyle = hexToRgba(cols.plateBg, bgAlpha * 0.8);
        ctx.fillRect(x, y, bw, bh);
        ctx.strokeStyle = cols.accent;
        ctx.lineWidth = Math.max(1.8, p.borderWidth || 2);
        const b = Math.min(12, bh * 0.36);
        ctx.beginPath();
        ctx.moveTo(x + b, y); ctx.lineTo(x, y); ctx.lineTo(x, y + b);
        ctx.moveTo(x + bw - b, y); ctx.lineTo(x + bw, y); ctx.lineTo(x + bw, y + b);
        ctx.moveTo(x, y + bh - b); ctx.lineTo(x, y + bh); ctx.lineTo(x + b, y + bh);
        ctx.moveTo(x + bw, y + bh - b); ctx.lineTo(x + bw, y + bh); ctx.lineTo(x + bw - b, y + bh);
        ctx.stroke();
      }

      // Draw text
      ctx.font = `700 ${previewFontPx}px "Segoe UI", "Inter", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (p.plateStyle === 'none') {
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = 'rgba(0,0,0,0.82)';
        ctx.strokeText(displayTxt, 0, 1);
      }
      ctx.fillStyle = cols.plateText;
      ctx.fillText(displayTxt, 0, 1);
      ctx.restore();

      // Corner HUD tag showing active RTL / Motion state
      ctx.save();
      ctx.font = '600 9.5px "Segoe UI", sans-serif';
      ctx.fillStyle = bgMode === 'light' ? 'rgba(15,23,42,0.68)' : 'rgba(226,232,240,0.58)';
      ctx.textAlign = 'left';
      ctx.fillText(`PLATE: ${p.plateStyle.toUpperCase()}  |  MOTION: ${p.motionStyle.toUpperCase()} (${Number(p.motionDuration).toFixed(2)}s)  |  DIR: ${isRtl ? 'RTL' : 'LTR'}`, 10, H - 8);
      ctx.restore();
    }

    _exportJson() {
      if (!this._service) return;
      try {
        const json = this._service.exportJson();
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'opengeo-label-profiles.json';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        this._toast('Exported OpenGeo label profiles JSON.', 'success');
      } catch (err) {
        this._toast(`Export failed: ${err.message}`, 'error');
      }
    }

    _importJsonFile(e) {
      const file = e && e.target && e.target.files && e.target.files[0];
      if (!file || !this._service) return;
      if (Number(file.size) > 256 * 1024) {
        this._toast('Label profile JSON exceeds the 256 KB safety limit.', 'error');
        if (e.target) e.target.value = '';
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        try {
          this._service.importJson(String(reader.result || ''));
          this._toast('Imported OpenGeo label profiles.', 'success');
        } catch (err) {
          this._toast(`Import failed: ${err.message}`, 'error');
        } finally {
          if (e.target) e.target.value = '';
        }
      };
      reader.readAsText(file);
    }

    async _applyToComp(applyAll) {
      if (this._applying || !this._service) return;
      if (!this.app || !this.app.activeCompId) {
        this._toast('Open or create an OpenGeo map composition in After Effects first.', 'warning');
        return;
      }
      this._applying = true;
      const btn = applyAll ? this._el.applyAllBtn : this._el.applyCatBtn;
      if (btn) btn.disabled = true;
      try {
        const res = applyAll
          ? await this._service.applyAllToComposition(this.app)
          : await this._service.applyCategoryToComposition(this.app, this._activeCat);
        const updated = Number(res && res.updated) || 0;
        const skipped = Number(res && res.skipped) || 0;
        if (updated > 0) {
          this._toast(`Updated ${updated} label${updated === 1 ? '' : 's'} in After Effects${skipped ? ` (${skipped} locked/skipped)` : ''}.`, 'success');
        } else {
          this._toast(applyAll ? 'No matching unlocked labels found in active composition.' : 'No labels of this type found in active composition yet — new labels will use this style automatically.', 'info');
        }
      } catch (err) {
        this._toast(`Label apply failed: ${err.message}`, 'error');
      } finally {
        this._applying = false;
        if (btn) btn.disabled = false;
      }
    }

    dispose() {
      this.close();
      this._stopAnim();
      if (this._unsubLabels) { try { this._unsubLabels(); } catch (_e) {} this._unsubLabels = null; }
      if (this._unsubPalette) { try { this._unsubPalette(); } catch (_e) {} this._unsubPalette = null; }
      while (this._cleanups.length) {
        const fn = this._cleanups.pop();
        try { fn(); } catch (_e) {}
      }
      this._bound = false;
      this.isOpen = false;
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { LabelStudioModal };
  }
  if (typeof window !== 'undefined') {
    window.LabelStudioModal = LabelStudioModal;
  }
})();

