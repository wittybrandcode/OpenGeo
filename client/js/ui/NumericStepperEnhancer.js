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

    enhanceAll(root) {
      const scope = root || (typeof document !== 'undefined' ? document : null);
      if (!scope || typeof scope.querySelectorAll !== 'function') return 0;
      const list = scope.querySelectorAll('input[type="number"]');
      let count = 0;
      for (let i = 0; i < list.length; i++) {
        if (this.enhanceInput(list[i])) count++;
      }
      return count;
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

      if (typeof MutationObserver !== 'undefined' && document.body) {
        this._observer = new MutationObserver((mutations) => {
          for (let i = 0; i < mutations.length; i++) {
            const added = mutations[i].addedNodes;
            for (let j = 0; j < added.length; j++) {
              const node = added[j];
              if (!node || node.nodeType !== 1) continue;
              if (node.tagName === 'INPUT' && node.type === 'number') {
                this.enhanceInput(node);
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

