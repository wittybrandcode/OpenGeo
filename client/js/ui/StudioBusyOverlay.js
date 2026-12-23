/**
 * OpenGeo — StudioBusyOverlay (Ring 0: 00-platform-kernel)
 *
 * Minimalist logo-only blocking overlay shown during After Effects Apply
 * operations over the animated OpenGeo Emerald world-map backdrop. Displays
 * ONLY the crisp white OpenGeo logo with sheen while running, and transitions
 * the logo to radiant OpenGeo Green briefly upon successful completion.
 */
(function () {
  'use strict';

  const DONE_FLASH_MS = 420;

  class StudioBusyOverlay {
    constructor() {
      this._depth = 0;
      this._backdrop = null;
      this._doneTimer = null;
      this._boundKeyGuard = (e) => {
        if (this._depth <= 0) return;
        e.preventDefault();
        e.stopPropagation();
      };
    }

    _ensureBackdrop() {
      if (this._backdrop) return this._backdrop;
      if (typeof document === 'undefined' || typeof PixelWaveBackdrop === 'undefined') return null;
      const canvas = document.getElementById('og-busy-pixel-canvas');
      if (!canvas) return null;
      this._backdrop = new PixelWaveBackdrop(canvas);
      return this._backdrop;
    }

    _getDom() {
      if (typeof document === 'undefined') return null;
      return {
        overlay: document.getElementById('og-studio-busy-overlay'),
        title: document.getElementById('og-busy-title')
      };
    }

    isVisible() {
      return this._depth > 0;
    }

    show(options = {}) {
      const opts = typeof options === 'string' ? { title: options } : (options || {});
      if (this._doneTimer) {
        clearTimeout(this._doneTimer);
        this._doneTimer = null;
      }
      this._depth++;
      this.update(opts);
      const dom = this._getDom();
      if (dom && dom.overlay) {
        dom.overlay.classList.remove('og-busy-done');
        dom.overlay.classList.add('visible');
        dom.overlay.setAttribute('aria-hidden', 'false');
      }
      if (this._depth === 1) {
        const backdrop = this._ensureBackdrop();
        if (backdrop && typeof backdrop.start === 'function') backdrop.start();
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
          window.addEventListener('keydown', this._boundKeyGuard, true);
        }
      }
    }

    update(options = {}) {
      const opts = typeof options === 'string' ? { title: options } : (options || {});
      const dom = this._getDom();
      if (!dom) return;
      if (dom.title && opts.title !== undefined) {
        dom.title.textContent = String(opts.title || 'Applying in After Effects…');
      }
    }

    markDone() {
      const dom = this._getDom();
      if (dom && dom.overlay) {
        dom.overlay.classList.add('og-busy-done');
      }
      if (dom && dom.title) {
        dom.title.textContent = 'Done';
      }
    }

    hide(force = false) {
      if (this._doneTimer) {
        clearTimeout(this._doneTimer);
        this._doneTimer = null;
      }
      if (force) this._depth = 0;
      else this._depth = Math.max(0, this._depth - 1);
      if (this._depth > 0) return;
      const dom = this._getDom();
      if (dom && dom.overlay) {
        dom.overlay.classList.remove('visible');
        dom.overlay.classList.remove('og-busy-done');
        dom.overlay.setAttribute('aria-hidden', 'true');
      }
      if (this._backdrop && typeof this._backdrop.stop === 'function') {
        this._backdrop.stop();
      }
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('keydown', this._boundKeyGuard, true);
      }
    }

    async run(options, taskFn) {
      const fn = typeof options === 'function' ? options : taskFn;
      const opts = typeof options === 'function' ? {} : (options || {});
      if (typeof fn !== 'function') return null;
      this.show(opts);
      let succeeded = false;
      try {
        // Yield one frame so the world-map backdrop & white logo paint before heavy AE bridge work
        await new Promise((resolve) => {
          if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => setTimeout(resolve, 0));
          } else {
            setTimeout(resolve, 0);
          }
        });
        const result = await fn({
          update: (patch) => this.update(patch)
        });
        succeeded = true;
        return result;
      } finally {
        if (succeeded && this._depth === 1) {
          this.markDone();
          await new Promise((resolve) => {
            this._doneTimer = setTimeout(() => {
              this._doneTimer = null;
              resolve();
            }, DONE_FLASH_MS);
          });
        }
        this.hide();
      }
    }

    dispose() {
      this.hide(true);
      if (this._backdrop && typeof this._backdrop.dispose === 'function') {
        this._backdrop.dispose();
      }
      this._backdrop = null;
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { StudioBusyOverlay };
  }
  if (typeof window !== 'undefined') {
    window.StudioBusyOverlay = StudioBusyOverlay;
  }
})();
