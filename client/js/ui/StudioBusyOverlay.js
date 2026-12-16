/**
 * OpenGeo — StudioBusyOverlay (Ring 0: 00-platform-kernel)
 *
 * Minimalist dark-charcoal blocking overlay shown during After Effects Apply
 * operations. Displays the compact white OpenGeo logo with an animated sheen
 * sweep, current command label, and flat 0px progress indicator while blocking
 * all pointer and keyboard interaction until execution finishes.
 */
(function () {
  'use strict';

  class StudioBusyOverlay {
    constructor() {
      this._depth = 0;
      this._boundKeyGuard = (e) => {
        if (this._depth <= 0) return;
        e.preventDefault();
        e.stopPropagation();
      };
    }

    _getDom() {
      if (typeof document === 'undefined') return null;
      return {
        overlay: document.getElementById('og-studio-busy-overlay'),
        title: document.getElementById('og-busy-title'),
        detail: document.getElementById('og-busy-detail'),
        fill: document.getElementById('og-busy-progress-fill')
      };
    }

    isVisible() {
      return this._depth > 0;
    }

    show(options = {}) {
      const opts = typeof options === 'string' ? { title: options } : (options || {});
      this._depth++;
      this.update(opts);
      const dom = this._getDom();
      if (dom && dom.overlay) {
        dom.overlay.classList.add('visible');
        dom.overlay.setAttribute('aria-hidden', 'false');
      }
      if (this._depth === 1 && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('keydown', this._boundKeyGuard, true);
      }
    }

    update(options = {}) {
      const opts = typeof options === 'string' ? { title: options } : (options || {});
      const dom = this._getDom();
      if (!dom) return;
      if (dom.title && opts.title !== undefined) {
        dom.title.textContent = String(opts.title || 'Applying in After Effects…');
      }
      if (dom.detail && opts.detail !== undefined) {
        dom.detail.textContent = String(opts.detail || '');
      }
      if (dom.fill) {
        const pct = Number(opts.progress);
        if (opts.progress !== undefined && opts.progress !== null && Number.isFinite(pct)) {
          const clamped = Math.max(0, Math.min(100, pct));
          dom.fill.classList.remove('indeterminate');
          dom.fill.style.width = `${clamped}%`;
        } else if (opts.progress === null || opts.indeterminate === true || opts.progress === undefined) {
          if (opts.progress === null || opts.indeterminate === true || !dom.fill.style.width) {
            dom.fill.classList.add('indeterminate');
            dom.fill.style.width = '';
          }
        }
      }
    }

    hide(force = false) {
      if (force) this._depth = 0;
      else this._depth = Math.max(0, this._depth - 1);
      if (this._depth > 0) return;
      const dom = this._getDom();
      if (dom && dom.overlay) {
        dom.overlay.classList.remove('visible');
        dom.overlay.setAttribute('aria-hidden', 'true');
      }
      if (dom && dom.fill) {
        dom.fill.classList.add('indeterminate');
        dom.fill.style.width = '';
      }
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('keydown', this._boundKeyGuard, true);
      }
    }

    async run(options, taskFn) {
      const fn = typeof options === 'function' ? options : taskFn;
      const opts = typeof options === 'function' ? {} : (options || {});
      if (typeof fn !== 'function') return null;
      this.show(Object.assign({ progress: null, detail: '' }, opts));
      try {
        // Yield one frame so the dark overlay & white logo paint before heavy AE bridge work
        await new Promise((resolve) => {
          if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => setTimeout(resolve, 0));
          } else {
            setTimeout(resolve, 0);
          }
        });
        return await fn({
          update: (patch) => this.update(patch)
        });
      } finally {
        this.hide();
      }
    }

    dispose() {
      this.hide(true);
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { StudioBusyOverlay };
  }
  if (typeof window !== 'undefined') {
    window.StudioBusyOverlay = StudioBusyOverlay;
  }
})();

