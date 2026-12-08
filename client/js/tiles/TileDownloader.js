class TileDownloader {
  constructor(options = {}) {
    this.maxConcurrency = options.concurrency || 4;
    this.maxRetries = options.retries === undefined ? 2 : options.retries;
    this.timeout = options.timeout || 15000;

    this._priorityBuckets = [[], [], []];
    this._active = 0;
    this._pending = new Map();
    this._completedCount = 0;
    this._errors = new Map();
    this._retryTimers = new Map();
    this._settledErrors = new Map();
    this._maxErrorEntries = 500;
  }

  _queueLength() {
    return this._priorityBuckets[0].length + this._priorityBuckets[1].length + this._priorityBuckets[2].length;
  }

  _dequeueTask() {
    for (let p = 0; p < this._priorityBuckets.length; p++) {
      if (this._priorityBuckets[p].length > 0) return this._priorityBuckets[p].shift();
    }
    return null;
  }

  addTile(key, urls, priority, meta = null) {
    if (this._pending.has(key)) return;

    const urlList = Array.isArray(urls) ? urls : [{ source: 'default', url: urls }];
    if (!urlList.length) return;

    const prio = Math.max(0, Math.min(2, Number.isFinite(Number(priority)) ? Math.floor(Number(priority)) : 1));
    const task = {
      key,
      urls: urlList,
      urlIndex: 0,
      priority: prio,
      meta: meta && typeof meta === 'object' ? meta : null,
      retries: this.maxRetries,
      active: false,
      cancelled: false,
      controller: null,
      state: 'queued',
      attempt: 0,
      lastError: null
    };

    this._pending.set(key, task);
    this._priorityBuckets[prio].push(task);
    this._processNext();
  }

  cancelTile(key) {
    const task = this._pending.get(key);
    if (!task) return;

    task.cancelled = true;
    if (task.controller) task.controller.abort();
    this._clearRetryTimer(key);

    const bucket = this._priorityBuckets[task.priority] || this._priorityBuckets[1];
    const idx = bucket.indexOf(task);
    if (idx !== -1) bucket.splice(idx, 1);

    this._pending.delete(key);
  }

  cancelAll() {
    const tasks = Array.from(this._pending.values());
    for (const task of tasks) {
      this.cancelTile(task.key);
    }
    this._priorityBuckets = [[], [], []];
  }

  reset() {
    this.cancelAll();
    this._completedCount = 0;
    this._errors.clear();
    this._settledErrors.clear();
  }

  dispose() {
    this.cancelAll();
    const timerKeys = Array.from(this._retryTimers.keys());
    for (const key of timerKeys) {
      this._clearRetryTimer(key);
    }
    this._retryTimers.clear();
    this._settledErrors.clear();
    this._pending = new Map();
    this._completedCount = 0;
    this._errors = new Map();
  }

  getStats() {
    return {
      active: this._active,
      queued: this._queueLength(),
      loaded: this._completedCount,
      errors: this._errors.size,
      pending: this._pending.size,
      retryWait: Array.from(this._pending.values()).filter(t => t.state === 'retry-wait').length,
      errorFinal: Array.from(this._pending.values()).filter(t => t.state === 'error-final').length
    };
  }

  _processNext() {
    while (this._active < this.maxConcurrency && this._queueLength() > 0) {
      const task = this._dequeueTask();
      if (!task || task.cancelled) continue;

      this._active++;
      task.active = true;
      task.state = 'loading';

      this._fetchWithFallback(task).finally(() => {
        this._active--;
        task.active = false;
        if (this._pending.get(task.key) === task) {
          this._pending.delete(task.key);
        }
        this._processNext();
      });
    }

    if (this._active === 0 && this._queueLength() === 0 && typeof globalEventBus !== 'undefined') {
      const hasUnsettled = Array.from(this._pending.values()).some(t =>
        t.state === 'retry-wait' || t.state === 'error-final' || t.state === 'loading' || t.state === 'queued'
      );
      if (!hasUnsettled) {
        globalEventBus.emit('tiles:allLoaded');
      }
    }
  }

  async _fetchWithFallback(task) {
    let lastError = null;

    // 1. Check shared async disk cache first so tiles fetched in earlier sessions
    // or by Finalize render instantly with zero duplicate HTTP traffic.
    if (task.meta && !task.cancelled) {
      const diskBitmap = await this._readFromSharedDiskCache(task.meta);
      if (diskBitmap && !task.cancelled) {
        this._completedCount++;
        this._errors.delete(task.key);
        this._settledErrors.delete(task.key);
        task.state = 'loaded';
        if (typeof globalEventBus !== 'undefined') {
          globalEventBus.emit('tiles:loaded', { key: task.key, bitmap: diskBitmap });
        }
        return;
      }
    }

    for (let attempt = 0; attempt <= task.retries && !task.cancelled; attempt++) {
      const urlEntry = task.urls[task.urlIndex % task.urls.length];
      task.urlIndex++;
      task.attempt = attempt + 1;

      try {
        const bitmap = await this._fetch(urlEntry.url, task);
        if (task.cancelled) return;

        this._completedCount++;
        this._errors.delete(task.key);
        this._settledErrors.delete(task.key);
        task.state = 'loaded';

        if (typeof globalEventBus !== 'undefined') {
          globalEventBus.emit('tiles:loaded', { key: task.key, bitmap });
        }
        return;
      } catch (error) {
        if (task.cancelled || (error && error.name === 'AbortError')) return;
        lastError = error;
        if (attempt < task.retries) {
          task.state = 'retry-wait';
          const delay = this._getBackoffDelay(attempt);
          await this._delayWithTimer(task.key, delay);
          if (task.cancelled) return;
          task.state = 'loading';
        }
      }
    }

    if (!task.cancelled) {
      const errObj = lastError || new Error('Tile request failed');
      this._recordBoundedError(this._errors, task.key, errObj);
      this._recordBoundedError(this._settledErrors, task.key, errObj);
      task.state = 'error-final';
      task.lastError = errObj;
      if (typeof globalEventBus !== 'undefined') {
        globalEventBus.emit('tiles:error', { key: task.key, error: task.lastError });
      }
    }
  }

  _recordBoundedError(map, key, errObj) {
    if (!map) return;
    if (map.has(key)) map.delete(key);
    map.set(key, errObj);
    const limit = this._maxErrorEntries || 500;
    while (map.size > limit) {
      const oldest = map.keys().next().value;
      if (oldest !== undefined) map.delete(oldest);
      else break;
    }
  }

  _getSharedDiskCacheNode() {
    if (typeof require !== 'function' || typeof CachePolicy === 'undefined' || typeof StoragePathService === 'undefined') {
      return null;
    }
    try {
      const fs = require('fs');
      const path = require('path');
      if (!fs || !fs.promises) return null;
      return { fs, path };
    } catch (_e) {
      return null;
    }
  }

  _decodeBlobToImage(blob) {
    return new Promise((resolve, reject) => {
      if (typeof URL === 'undefined' || typeof Image === 'undefined') {
        reject(new Error('Image decoding unavailable'));
        return;
      }
      const objectUrl = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Image decode error'));
      };
      img.src = objectUrl;
    });
  }

  async _readFromSharedDiskCache(meta) {
    if (!meta || !Number.isFinite(meta.x) || !Number.isFinite(meta.y) || !Number.isFinite(meta.z)) return null;
    const node = this._getSharedDiskCacheNode();
    if (!node || typeof Blob === 'undefined' || typeof Image === 'undefined') return null;
    const dirs = StoragePathService.getAllTileCacheReadDirs();
    const ns = meta.sourceSignature || 'default';
    for (let d = 0; d < dirs.length; d++) {
      for (const ext of ['.jpg', '.png']) {
        const fileName = CachePolicy.diskFilename(ns, meta, ext);
        const fullPath = node.path.join(dirs[d], fileName);
        try {
          const stat = await node.fs.promises.stat(fullPath);
          if (!stat.isFile() || stat.size < 500) continue;
          const buf = await node.fs.promises.readFile(fullPath);
          if (!buf || buf.length < 500) continue;
          const isJpg = buf[0] === 0xFF && buf[1] === 0xD8;
          const isPng = buf[0] === 0x89 && buf[1] === 0x50;
          if (!isJpg && !isPng) continue;
          const mime = isJpg ? 'image/jpeg' : 'image/png';
          const blob = new Blob([buf], { type: mime });
          const img = await this._decodeBlobToImage(blob);
          const now = new Date();
          node.fs.promises.utimes(fullPath, now, now).catch(() => {});
          return img;
        } catch (_miss) { /* cache miss or unreadable tile */ }
      }
    }
    return null;
  }

  async _persistBlobToSharedDiskCache(blob, meta) {
    if (!blob || !meta || typeof blob.arrayBuffer !== 'function') return false;
    const node = this._getSharedDiskCacheNode();
    if (!node) return false;
    try {
      const ab = await blob.arrayBuffer();
      if (!ab || ab.byteLength < 500) return false;
      const bytes = new Uint8Array(ab);
      const isJpg = bytes[0] === 0xFF && bytes[1] === 0xD8;
      const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
      if (!isJpg && !isPng) return false;
      const ext = isJpg ? '.jpg' : '.png';
      const cacheDir = StoragePathService.getTileCacheDir();
      if (!cacheDir) return false;
      await node.fs.promises.mkdir(cacheDir, { recursive: true });
      const fileName = CachePolicy.diskFilename(meta.sourceSignature || 'default', meta, ext);
      const targetPath = node.path.join(cacheDir, fileName);
      const tmpPath = `${targetPath}.tmp.${Date.now().toString(36)}.${Math.floor(Math.random() * 1e6)}`;
      await node.fs.promises.writeFile(tmpPath, Buffer.from(ab));
      try {
        await node.fs.promises.rename(tmpPath, targetPath);
      } catch (_renameErr) {
        await node.fs.promises.writeFile(targetPath, Buffer.from(ab));
        await node.fs.promises.unlink(tmpPath).catch(() => {});
      }
      return true;
    } catch (_writeErr) {
      return false;
    }
  }

  _fetch(url, task) {
    return new Promise((resolve, reject) => {
      if (!url) { reject(new Error('No URL provided')); return; }
      const transport = TileTransport.request(url, { responseType: 'blob', timeoutMs: this.timeout, minBytes: 128, maxBytes: 16 * 1024 * 1024 });
      task.controller = { abort: transport.abort };
      transport.promise.then((blob) => {
        if (task && task.meta) {
          this._persistBlobToSharedDiskCache(blob, task.meta).catch(() => {});
        }
        return this._decodeBlobToImage(blob);
      }).then(resolve, reject);
    });
  }

  _getBackoffDelay(attempt) {
    const base = [300, 900, 2200][attempt] || 2200;
    const jitter = base * 0.2 * (Math.random() * 2 - 1);
    return Math.max(50, base + jitter);
  }

  _delayWithTimer(key, ms) {
    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        const entry = this._retryTimers.get(key);
        if (entry && entry.cancel === done) {
          this._retryTimers.delete(key);
        }
        resolve();
      };
      if (typeof setTimeout !== 'undefined') {
        const handle = setTimeout(done, ms);
        this._retryTimers.set(key, { handle, cancel: done });
      }
      if (this._delay !== TileDownloader.prototype._delay) {
        Promise.resolve(this._delay(ms)).then(done).catch(done);
      } else if (typeof setTimeout === 'undefined') {
        done();
      }
    });
  }

  _clearRetryTimer(key) {
    const entry = this._retryTimers.get(key);
    if (!entry) return;
    this._retryTimers.delete(key);
    if (entry.handle && typeof clearTimeout !== 'undefined') {
      try { clearTimeout(entry.handle); } catch (_) { /* timer clear fallback */ }
    } else if (typeof entry !== 'object' && typeof clearTimeout !== 'undefined') {
      try { clearTimeout(entry); } catch (_) { /* timer clear fallback */ }
    }
    if (typeof entry.cancel === 'function') {
      entry.cancel();
    }
  }

  _delay(ms) {
    if (typeof setTimeout === 'undefined') return Promise.resolve();
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}