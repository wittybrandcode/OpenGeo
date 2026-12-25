/**
 * OpenGeo — LivePropertyPatcher (Ring 0: 00-platform-kernel)
 *
 * Debounced, single-flight latest-wins coalescing queue for instant AE
 * property injection (colors, strokes, text labels, coordinates, offsets,
 * markers) without triggering full structural layer rebuilds.
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'opengeo_studio_live_sync';

  class LivePropertyPatcher {
    constructor(options = {}) {
      this._defaultDebounceMs = Number.isFinite(Number(options.debounceMs))
        ? Math.max(0, Number(options.debounceMs))
        : 120;
      this._storage = options.storage !== undefined
        ? options.storage
        : (typeof localStorage !== 'undefined' ? localStorage : null);
      this._enabled = this._loadEnabled();
      this._channels = new Map();
      this._rebuildNeededChannels = new Set();
      this._listeners = new Set();
      this._activeCount = 0;
      this._lastError = null;
    }

    _loadEnabled() {
      try {
        if (this._storage && typeof this._storage.getItem === 'function') {
          const raw = this._storage.getItem(STORAGE_KEY);
          if (raw === '0' || raw === 'false') return false;
        }
      } catch (_e) {}
      return true;
    }

    isEnabled() {
      return this._enabled === true;
    }

    setEnabled(enabled) {
      const next = Boolean(enabled);
      if (next === this._enabled) return next;
      this._enabled = next;
      try {
        if (this._storage && typeof this._storage.setItem === 'function') {
          this._storage.setItem(STORAGE_KEY, next ? '1' : '0');
        }
      } catch (_e) {}
      if (!next) this.cancelAll();
      this._emitState();
      return next;
    }

    toggle() {
      return this.setEnabled(!this._enabled);
    }

    isSyncing() {
      return this._activeCount > 0;
    }

    setRebuildNeeded(channelKey, needed) {
      const key = String(channelKey || 'default');
      const had = this._rebuildNeededChannels.has(key);
      const next = Boolean(needed);
      if (next === had) return next;
      if (next) this._rebuildNeededChannels.add(key);
      else this._rebuildNeededChannels.delete(key);
      this._emitState();
      return next;
    }

    isRebuildNeeded(channelKey) {
      if (channelKey !== undefined && channelKey !== null) {
        return this._rebuildNeededChannels.has(String(channelKey));
      }
      return this._rebuildNeededChannels.size > 0;
    }

    clearAllRebuildNeeded() {
      if (!this._rebuildNeededChannels.size) return;
      this._rebuildNeededChannels.clear();
      this._emitState();
    }

    onChange(listener) {
      if (typeof listener !== 'function') return () => {};
      this._listeners.add(listener);
      return () => { this._listeners.delete(listener); };
    }

    _emitState() {
      const snap = {
        enabled: this._enabled,
        syncing: this._activeCount > 0,
        rebuildNeeded: this._rebuildNeededChannels.size > 0,
        activeCount: this._activeCount,
        lastError: this._lastError
      };
      this._listeners.forEach((fn) => {
        try { fn(snap); } catch (_e) {}
      });
      if (typeof globalEventBus !== 'undefined' && typeof globalEventBus.emit === 'function') {
        try { globalEventBus.emit('studio:liveSyncState', snap); } catch (_e) {}
      }
    }

    _getChannel(key) {
      const id = String(key || 'default');
      let ch = this._channels.get(id);
      if (!ch) {
        ch = { timer: null, inFlight: false, pendingFn: null, pendingWaiters: [] };
        this._channels.set(id, ch);
      }
      return ch;
    }

    /**
     * Schedule a live property patch for a given channel key (e.g. "pin:pin-123").
     * Rapid calls coalesce so only the latest patch runs after any in-flight AE call.
     */
    schedule(key, patchFn, options = {}) {
      if (!this._enabled && !options.force) return Promise.resolve(false);
      if (typeof patchFn !== 'function') return Promise.resolve(false);
      const ch = this._getChannel(key);
      const delay = options.immediate === true
        ? 0
        : (Number.isFinite(Number(options.debounceMs)) ? Math.max(0, Number(options.debounceMs)) : this._defaultDebounceMs);

      return new Promise((resolve) => {
        ch.pendingFn = patchFn;
        ch.pendingWaiters.push(resolve);
        if (ch.timer) {
          clearTimeout(ch.timer);
          ch.timer = null;
        }
        if (ch.inFlight) return;
        if (delay <= 0) {
          this._drain(key);
        } else {
          ch.timer = setTimeout(() => {
            ch.timer = null;
            this._drain(key);
          }, delay);
        }
      });
    }

    async _drain(key) {
      const ch = this._channels.get(String(key || 'default'));
      if (!ch || ch.inFlight || !ch.pendingFn) return;
      const fn = ch.pendingFn;
      const waiters = ch.pendingWaiters.splice(0, ch.pendingWaiters.length);
      ch.pendingFn = null;
      ch.inFlight = true;
      this._activeCount++;
      this._lastError = null;
      this._emitState();

      let result = null;
      try {
        result = await fn();
      } catch (err) {
        this._lastError = err && err.message ? err.message : String(err || 'Live patch error');
        result = false;
      } finally {
        ch.inFlight = false;
        this._activeCount = Math.max(0, this._activeCount - 1);
        for (let i = 0; i < waiters.length; i++) {
          try { waiters[i](result); } catch (_wErr) {}
        }
        if (ch.pendingFn && !ch.timer) {
          this._drain(key);
        } else {
          if (!ch.timer && !ch.pendingFn && !ch.inFlight && ch.pendingWaiters.length === 0) {
            this._channels.delete(String(key || 'default'));
          }
          this._emitState();
        }
      }
    }

    cancel(key) {
      const id = String(key || 'default');
      const ch = this._channels.get(id);
      if (this._rebuildNeededChannels.delete(id)) this._emitState();
      if (!ch) return;
      if (ch.timer) {
        clearTimeout(ch.timer);
        ch.timer = null;
      }
      ch.pendingFn = null;
      const waiters = ch.pendingWaiters.splice(0, ch.pendingWaiters.length);
      for (let i = 0; i < waiters.length; i++) {
        try { waiters[i](false); } catch (_e) {}
      }
      if (!ch.inFlight) this._channels.delete(String(key || 'default'));
    }

    cancelAll() {
      for (const key of this._channels.keys()) {
        this.cancel(key);
      }
      this.clearAllRebuildNeeded();
    }

    dispose() {
      this.cancelAll();
      this._channels.clear();
      this._listeners.clear();
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { LivePropertyPatcher };
  }
  if (typeof window !== 'undefined') {
    window.LivePropertyPatcher = LivePropertyPatcher;
  }
})();

