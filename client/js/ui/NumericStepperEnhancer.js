/**
 * OpenGeo — NumericStepperEnhancer (Ring 0: 00-platform-kernel)
 * Replaces ugly native Chromium spin arrows on <input type="number"> with sleek,
 * zero-stroke, dark-fill SVG stepper buttons (supports Shift ×10, Alt ×0.1,
 * press-and-hold auto-repeat, and focused mouse-wheel stepping).
 */
(function () {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';

  function countDecimals(num) {
    if (!isFinite(num)) return 0;
    const str = String(num);
    const eIdx = str.indexOf('e-');
    if (eIdx >= 0) return Math.min(6, Number(str.slice(eIdx + 2)) || 0);
    const dotIdx = str.indexOf('.');
    return dotIdx >= 0 ? Math.min(6, str.length - dotIdx - 1) : 0;
  }

  function createArrowSvg(isUp) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 8 5.5');
    svg.setAttribute('width', '7');
    svg.setAttribute('height', '5');
    svg.setAttribute('aria-hidden', 'true');
    const poly = document.createElementNS(SVG_NS, 'polygon');
    poly.setAttribute('points', isUp ? '4,0.8 7.5,4.8 0.5,4.8' : '0.5,0.8 7.5,0.8 4,4.8');
    svg.appendChild(poly);
    return svg;
  }

  function createPlusMinusSvg(isPlus) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 10 10');
    svg.setAttribute('width', '8');
    svg.setAttribute('height', '8');
    svg.setAttribute('aria-hidden', 'true');
    if (isPlus) {
      const p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', 'M4.25 1.5h1.5v2.75h2.75v1.5H5.75v2.75h-1.5V5.75H1.5v-1.5h2.75z');
      svg.appendChild(p);
    } else {
      const r = document.createElementNS(SVG_NS, 'rect');
      r.setAttribute('x', '1.5');
      r.setAttribute('y', '4.25');
      r.setAttribute('width', '7');
      r.setAttribute('height', '1.5');
      svg.appendChild(r);
    }
    return svg;
  }

  class NumericStepperEnhancer {
    constructor() {
      this._observer = null;
      this._repeatDelayTimer = null;
      this._repeatIntervalTimer = null;
      this._cleanups = [];
      this._initialized = false;
    }

    _clearRepeat() {
      if (this._repeatDelayTimer) {
        clearTimeout(this._repeatDelayTimer);
        this._repeatDelayTimer = null;
      }
      if (this._repeatIntervalTimer) {
        clearInterval(this._repeatIntervalTimer);
        this._repeatIntervalTimer = null;
      }
    }

    stepInput(input, dir, mult) {
      if (!input || input.disabled || input.readOnly) return;
      const rawStep = input.step;
      const parsedStep = (rawStep && rawStep !== 'any') ? Number(rawStep) : 1;
      const baseStep = (isFinite(parsedStep) && parsedStep > 0) ? parsedStep : 1;
      const factor = (isFinite(mult) && mult > 0) ? mult : 1;
      const delta = dir * baseStep * factor;

      const minVal = input.min !== '' ? Number(input.min) : NaN;
      const maxVal = input.max !== '' ? Number(input.max) : NaN;
      const rawCur = input.value;
      let cur = rawCur === '' ? (isFinite(minVal) ? minVal : 0) : Number(rawCur);
      if (!isFinite(cur)) cur = isFinite(minVal) ? minVal : 0;

      let next = cur + delta;
      if (isFinite(minVal) && next < minVal) next = minVal;
      if (isFinite(maxVal) && next > maxVal) next = maxVal;

      const decimals = Math.min(6, Math.max(countDecimals(baseStep), countDecimals(delta)));
      next = decimals > 0 ? Number(next.toFixed(decimals)) : Math.round(next);

      input.value = String(next);
      const EventCtor = typeof Event !== 'undefined' ? Event : null;
      if (EventCtor && typeof input.dispatchEvent === 'function') {
        input.dispatchEvent(new EventCtor('input', { bubbles: true }));
        input.dispatchEvent(new EventCtor('change', { bubbles: true }));
      }
    }

    _buildButton(input, isUp) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.tabIndex = -1;
      btn.className = 'og-num-step ' + (isUp ? 'og-num-up' : 'og-num-down');
      btn.title = (isUp ? 'Increase' : 'Decrease') + ' value (Shift ×10, Alt ×0.1)';
      btn.setAttribute('aria-label', (isUp ? 'Increase' : 'Decrease') + ' value');
      btn.appendChild(createArrowSvg(isUp));

      const dir = isUp ? 1 : -1;
      const onDown = (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        e.preventDefault();
        const mult = e.shiftKey ? 10 : (e.altKey ? 0.1 : 1);
        this.stepInput(input, dir, mult);
        this._clearRepeat();
        this._repeatDelayTimer = setTimeout(() => {
          this._repeatIntervalTimer = setInterval(() => {
            this.stepInput(input, dir, mult);
          }, 55);
        }, 320);
      };
      const onStop = () => this._clearRepeat();

      btn.addEventListener('pointerdown', onDown);
      btn.addEventListener('pointerup', onStop);
      btn.addEventListener('pointerleave', onStop);
      btn.addEventListener('pointercancel', onStop);
      btn.addEventListener('blur', onStop);
      this._cleanups.push(() => {
        btn.removeEventListener('pointerdown', onDown);
        btn.removeEventListener('pointerup', onStop);
        btn.removeEventListener('pointerleave', onStop);
        btn.removeEventListener('pointercancel', onStop);
        btn.removeEventListener('blur', onStop);
      });
      return btn;
    }

    enhanceInput(input) {
      if (!input || input.tagName !== 'INPUT' || input.type !== 'number') return null;
      if (input.readOnly) return null;
      if (input.dataset && (input.dataset.ogStepperEnhanced === '1' || input.dataset.ogNoStepper === '1')) {
        return null;
      }
      if (!input.parentNode) return null;

      if (input.dataset) input.dataset.ogStepperEnhanced = '1';

      const wrap = document.createElement('span');
      wrap.className = 'og-num-wrap';

      if (input.classList && (input.classList.contains('path-stop-size-input') || input.classList.contains('path-stop-pause-input'))) {
        wrap.classList.add('og-num-wrap-compact');
      }
      if (input.classList && input.classList.contains('settings-cache-limit-input')) {
        wrap.classList.add('og-num-wrap-inline');
        wrap.style.width = '88px';
      } else if (input.classList && input.classList.contains('vstyle-duration-input')) {
        wrap.classList.add('og-num-wrap-inline');
        wrap.style.width = '68px';
      } else if (input.parentNode.classList && input.parentNode.classList.contains('comp-dim-input-group')) {
        wrap.classList.add('og-num-wrap-flex');
      }

      input.parentNode.insertBefore(wrap, input);
      wrap.appendChild(input);

      const spin = document.createElement('span');
      spin.className = 'og-num-spin';
      spin.appendChild(this._buildButton(input, true));
      spin.appendChild(this._buildButton(input, false));
      wrap.appendChild(spin);

      const onWheel = (e) => {
        if (typeof document === 'undefined' || document.activeElement !== input) return;
        if (input.disabled || input.readOnly) return;
        e.preventDefault();
        const dir = e.deltaY < 0 ? 1 : -1;
        const mult = e.shiftKey ? 10 : (e.altKey ? 0.1 : 1);
        this.stepInput(input, dir, mult);
      };
      input.addEventListener('wheel', onWheel, { passive: false });
      this._cleanups.push(() => input.removeEventListener('wheel', onWheel));
      return wrap;
    }

    _buildRangeButton(range, isPlus) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.tabIndex = -1;
      btn.className = 'og-range-btn ' + (isPlus ? 'og-range-inc' : 'og-range-dec');
      btn.title = (isPlus ? 'Increase' : 'Decrease') + ' value (Shift ×10)';
      btn.setAttribute('aria-label', (isPlus ? 'Increase' : 'Decrease') + ' value');
      btn.appendChild(createPlusMinusSvg(isPlus));

      const dir = isPlus ? 1 : -1;
      const onDown = (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        e.preventDefault();
        const mult = e.shiftKey ? 10 : 1;
        this.stepInput(range, dir, mult);
        this._clearRepeat();
        this._repeatDelayTimer = setTimeout(() => {
          this._repeatIntervalTimer = setInterval(() => {
            this.stepInput(range, dir, mult);
          }, 55);
        }, 320);
      };
      const onStop = () => this._clearRepeat();

      btn.addEventListener('pointerdown', onDown);
      btn.addEventListener('pointerup', onStop);
      btn.addEventListener('pointerleave', onStop);
      btn.addEventListener('pointercancel', onStop);
      btn.addEventListener('blur', onStop);
      this._cleanups.push(() => {
        btn.removeEventListener('pointerdown', onDown);
        btn.removeEventListener('pointerup', onStop);
        btn.removeEventListener('pointerleave', onStop);
        btn.removeEventListener('pointercancel', onStop);
        btn.removeEventListener('blur', onStop);
      });
      return btn;
    }

    enhanceRange(range) {
      if (!range || range.tagName !== 'INPUT' || range.type !== 'range') return null;
      if (range.dataset && (range.dataset.ogRangeEnhanced === '1' || range.dataset.ogNoRangeStepper === '1')) {
        return null;
      }
      if (range.classList && (range.classList.contains('og-studio-scrub-input') || range.classList.contains('cm-scrub-slider'))) {
        return null;
      }
      if (!range.parentNode) return null;
      if (range.dataset) range.dataset.ogRangeEnhanced = '1';

      const wrap = document.createElement('span');
      wrap.className = 'og-range-wrap';
      range.parentNode.insertBefore(wrap, range);
      wrap.appendChild(range);

      const stepper = document.createElement('span');
      stepper.className = 'og-range-stepper';

      const decBtn = this._buildRangeButton(range, false);
      const numInput = document.createElement('input');
      numInput.type = 'text';
      numInput.inputMode = 'decimal';
      numInput.className = 'og-range-num';
      numInput.autocomplete = 'off';
      numInput.spellcheck = false;
      const lbl = (typeof range.getAttribute === 'function' ? range.getAttribute('aria-label') : '') || range.id || 'Slider';
      numInput.setAttribute('aria-label', lbl + ' value');
      const incBtn = this._buildRangeButton(range, true);

      stepper.appendChild(decBtn);
      stepper.appendChild(numInput);
      stepper.appendChild(incBtn);
      wrap.appendChild(stepper);

      const getStep = () => {
        const parsed = (range.step && range.step !== 'any') ? Number(range.step) : 1;
        return (isFinite(parsed) && parsed > 0) ? parsed : 1;
      };
      const formatVal = (v) => {
        const n = Number(v);
        if (!isFinite(n)) return '0';
        const d = countDecimals(getStep());
        return d > 0 ? String(Number(n.toFixed(d))) : String(Math.round(n));
      };
      const clampVal = (n) => {
        const minVal = range.min !== '' ? Number(range.min) : NaN;
        const maxVal = range.max !== '' ? Number(range.max) : NaN;
        let next = n;
        if (isFinite(minVal) && next < minVal) next = minVal;
        if (isFinite(maxVal) && next > maxVal) next = maxVal;
        return next;
      };
      const syncUiFromRange = (force) => {
        if (force || typeof document === 'undefined' || document.activeElement !== numInput) {
          numInput.value = formatVal(range.value);
        }
        const dis = Boolean(range.disabled);
        numInput.disabled = dis;
        decBtn.disabled = dis;
        incBtn.disabled = dis;
        if (wrap.classList && typeof wrap.classList.toggle === 'function') {
          wrap.classList.toggle('is-disabled', dis);
        }
      };

      syncUiFromRange(true);

      // Intercept programmatic range.value / range.disabled updates (presets, _syncDomFromState, canvas drags)
      if (typeof HTMLInputElement !== 'undefined' && HTMLInputElement.prototype) {
        try {
          const valDesc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
          if (valDesc && typeof valDesc.get === 'function' && typeof valDesc.set === 'function') {
            Object.defineProperty(range, 'value', {
              configurable: true,
              get() { return valDesc.get.call(this); },
              set(v) {
                valDesc.set.call(this, v);
                syncUiFromRange(false);
              }
            });
          }
        } catch (_vErr) {}
        try {
          const disDesc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'disabled');
          if (disDesc && typeof disDesc.get === 'function' && typeof disDesc.set === 'function') {
            Object.defineProperty(range, 'disabled', {
              configurable: true,
              get() { return disDesc.get.call(this); },
              set(v) {
                disDesc.set.call(this, v);
                syncUiFromRange(false);
              }
            });
          }
        } catch (_dErr) {}
      }

      const emitRangeEvents = (includeChange) => {
        const EventCtor = typeof Event !== 'undefined' ? Event : null;
        if (!EventCtor || typeof range.dispatchEvent !== 'function') return;
        range.dispatchEvent(new EventCtor('input', { bubbles: true }));
        if (includeChange) range.dispatchEvent(new EventCtor('change', { bubbles: true }));
      };

      let committingFromNum = false;
      const commitNum = (emitChange) => {
        const raw = String(numInput.value || '').trim();
        const parsed = Number(raw);
        if (!raw || !isFinite(parsed)) {
          if (emitChange) numInput.value = formatVal(range.value);
          return;
        }
        const minVal = range.min !== '' ? Number(range.min) : NaN;
        const maxVal = range.max !== '' ? Number(range.max) : NaN;
        if (!emitChange && ((isFinite(minVal) && parsed < minVal) || (isFinite(maxVal) && parsed > maxVal))) {
          return;
        }
        const dec = Math.min(6, Math.max(countDecimals(getStep()), countDecimals(parsed)));
        const next = clampVal(dec > 0 ? Number(parsed.toFixed(dec)) : Math.round(parsed));
        committingFromNum = true;
        try {
          range.value = String(next);
          if (emitChange) numInput.value = formatVal(range.value);
          emitRangeEvents(emitChange);
        } finally {
          committingFromNum = false;
        }
      };

      const onRangeSync = () => {
        if (committingFromNum) return;
        syncUiFromRange(false);
      };
      const onNumInput = () => {
        const raw = String(numInput.value || '').trim();
        if (!raw || raw === '-' || raw === '.' || raw === '-.' || raw.endsWith('.')) return;
        commitNum(false);
      };
      const onNumCommit = () => commitNum(true);
      const onNumKeyDown = (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitNum(true);
          if (typeof numInput.select === 'function') numInput.select();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          if (typeof e.stopPropagation === 'function') e.stopPropagation();
          if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
          syncUiFromRange(true);
          if (typeof numInput.blur === 'function') numInput.blur();
        } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          const mult = e.shiftKey ? 10 : 1;
          this.stepInput(range, e.key === 'ArrowUp' ? 1 : -1, mult);
          syncUiFromRange(true);
        }
      };
      const onNumWheel = (e) => {
        if (typeof document === 'undefined' || document.activeElement !== numInput || range.disabled) return;
        e.preventDefault();
        const mult = e.shiftKey ? 10 : 1;
        this.stepInput(range, e.deltaY < 0 ? 1 : -1, mult);
        syncUiFromRange(true);
      };

      range.addEventListener('input', onRangeSync);
      range.addEventListener('change', onRangeSync);
      numInput.addEventListener('input', onNumInput);
      numInput.addEventListener('change', onNumCommit);
      numInput.addEventListener('blur', onNumCommit);
      numInput.addEventListener('keydown', onNumKeyDown);
      numInput.addEventListener('wheel', onNumWheel, { passive: false });
      this._cleanups.push(() => {
        range.removeEventListener('input', onRangeSync);
        range.removeEventListener('change', onRangeSync);
        numInput.removeEventListener('input', onNumInput);
        numInput.removeEventListener('change', onNumCommit);
        numInput.removeEventListener('blur', onNumCommit);
        numInput.removeEventListener('keydown', onNumKeyDown);
        numInput.removeEventListener('wheel', onNumWheel);
      });
      return wrap;
    }

    enhanceAll(root) {
      const scope = root || (typeof document !== 'undefined' ? document : null);
      if (!scope || typeof scope.querySelectorAll !== 'function') return 0;
      const list = scope.querySelectorAll('input[type="number"]');
      let count = 0;
      for (let i = 0; i < list.length; i++) {
        if (this.enhanceInput(list[i])) count++;
      }
      const ranges = scope.querySelectorAll('input[type="range"]');
      for (let i = 0; i < ranges.length; i++) {
        if (this.enhanceRange(ranges[i])) count++;
      }
      const colors = scope.querySelectorAll('input[type="color"]');
      for (let i = 0; i < colors.length; i++) {
        if (this.enhanceColorInput(colors[i])) count++;
      }
      return count;
    }

    _resolveActiveQuickSwatches() {
      try {
        const app = (typeof window !== 'undefined' && (window.app || window.openGeoApp)) || null;
        const pal = app && (app.colorPaletteService || (app.systemContext && app.systemContext.palette));
        if (pal && typeof pal.getTokens === 'function') {
          const t = pal.getTokens() || {};
          const cat = typeof pal.getCategorical === 'function' ? pal.getCategorical() : [];
          const raw = [t.primary, t.secondary, t.stroke, t.plateBg, t.plateText].concat(cat || []);
          const uniq = [];
          for (let i = 0; i < raw.length && uniq.length < 5; i++) {
            const hex = String(raw[i] || '').trim().toLowerCase();
            if (/^#[0-9a-f]{6}$/.test(hex) && !uniq.includes(hex)) uniq.push(hex);
          }
          if (uniq.length >= 2) return uniq;
        }
      } catch (_e) {}
      return ['#10b981', '#f59e0b', '#ffffff', '#0b0f17', '#ef4444'];
    }

    enhanceColorInput(input) {
      if (!input || input.nodeType !== 1 || input.type !== 'color') return null;
      if (input.dataset && input.dataset.ogThemeSwatches === '1') return null;
      if (typeof input.closest === 'function' && input.closest('#og-color-palette-modal')) return null;
      if (!input.parentNode) return null;
      input.dataset.ogThemeSwatches = '1';

      const bar = document.createElement('span');
      bar.className = 'og-theme-swatch-bar';
      bar.setAttribute('role', 'group');
      bar.setAttribute('aria-label', 'Active theme quick colors');
      this._populateSwatchBar(bar, input);
      input.parentNode.insertBefore(bar, input.nextSibling);
      return bar;
    }

    _populateSwatchBar(bar, input) {
      if (!bar || !input) return;
      const swatches = this._resolveActiveQuickSwatches();
      while (bar.firstChild) bar.removeChild(bar.firstChild);
      for (let i = 0; i < swatches.length; i++) {
        const hex = swatches[i];
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'og-theme-swatch-chip';
        chip.style.backgroundColor = hex;
        chip.title = `Theme color ${hex.toUpperCase()}`;
        chip.setAttribute('aria-label', `Set color ${hex.toUpperCase()}`);
        chip.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          input.value = hex;
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
        });
        bar.appendChild(chip);
      }
    }

    refreshThemeSwatches() {
      if (typeof document === 'undefined') return;
      const bars = document.querySelectorAll('.og-theme-swatch-bar');
      for (let i = 0; i < bars.length; i++) {
        const bar = bars[i];
        const input = bar.previousElementSibling;
        if (input && input.tagName === 'INPUT' && input.type === 'color') {
          this._populateSwatchBar(bar, input);
        }
      }
    }

    init() {
      if (this._initialized || typeof document === 'undefined') return;
      this._initialized = true;
      this.enhanceAll(document);

      const onGlobalUp = () => this._clearRepeat();
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('pointerup', onGlobalUp);
        window.addEventListener('pointercancel', onGlobalUp);
        this._cleanups.push(() => {
          window.removeEventListener('pointerup', onGlobalUp);
          window.removeEventListener('pointercancel', onGlobalUp);
        });
      }

      if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.on === 'function') {
        const unsubPal = globalEventBus.on('palette:changed', () => this.refreshThemeSwatches());
        if (typeof unsubPal === 'function') this._cleanups.push(unsubPal);
      }

      if (typeof MutationObserver !== 'undefined' && document.body) {
        this._observer = new MutationObserver((mutations) => {
          for (let i = 0; i < mutations.length; i++) {
            const added = mutations[i].addedNodes;
            for (let j = 0; j < added.length; j++) {
              const node = added[j];
              if (!node || node.nodeType !== 1) continue;
              if (node.tagName === 'INPUT' && node.type === 'number') {
                this.enhanceInput(node);
              } else if (node.tagName === 'INPUT' && node.type === 'range') {
                this.enhanceRange(node);
              } else if (node.tagName === 'INPUT' && node.type === 'color') {
                this.enhanceColorInput(node);
              } else if (typeof node.querySelectorAll === 'function') {
                this.enhanceAll(node);
              }
            }
          }
        });
        this._observer.observe(document.body, { childList: true, subtree: true });
      }
    }

    dispose() {
      this._clearRepeat();
      if (this._observer) {
        try { this._observer.disconnect(); } catch (_e) {}
        this._observer = null;
      }
      while (this._cleanups.length) {
        try { this._cleanups.pop()(); } catch (_e) {}
      }
      this._initialized = false;
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { NumericStepperEnhancer };
  }
  if (typeof window !== 'undefined') {
    window.NumericStepperEnhancer = NumericStepperEnhancer;
  }
})();

