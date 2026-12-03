class TileDownloader {
  constructor(options = {}) {
    this.maxConcurrency = options.concurrency || 4;
    this.maxRetries = options.retries === undefined ? 2 : options.retries;
    this.timeout = options.timeout || 15000;

    this._queue = [];
    this._priorityBuckets = [[], [], []];
    this._active = 0;
    this._pending = new Map();
    this._completedCount = 0;
    this._errors = new Map();
    this._retryTimers = new Map();
    this._settledErrors = new Map();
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

  addTile(key, urls, priority) {
    if (this._pending.has(key)) return;

    const urlList = Array.isArray(urls) ? urls : [{ source: 'default', url: urls }];
    if (!urlList.length) return;

    const prio = Math.max(0, Math.min(2, Number.isFinite(Number(priority)) ? Math.floor(Number(priority)) : 1));
    const task = {
      key,
      urls: urlList,
      urlIndex: 0,
      priority: prio,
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
    this._queue = [];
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
    this._queue = [];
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

        if (this._active === 0 && this._queueLength() === 0 && typeof globalEventBus !== 'undefined') {
          const hasUnsettled = Array.from(this._pending.values()).some(t =>
            t.state === 'retry-wait' || t.state === 'error-final' || t.state === 'loading' || t.state === 'queued'
          );
          if (!hasUnsettled) {
            globalEventBus.emit('tiles:allLoaded');
          }
        }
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
      this._errors.set(task.key, lastError || new Error('Tile request failed'));
      this._settledErrors.set(task.key, lastError || new Error('Tile request failed'));
      task.state = 'error-final';
      task.lastError = lastError || new Error('Tile request failed');
      if (typeof globalEventBus !== 'undefined') {
        globalEventBus.emit('tiles:error', { key: task.key, error: task.lastError });
      }
    }
  }

  _fetch(url, task) {
    return new Promise((resolve, reject) => {
      if (!url) { reject(new Error('No URL provided')); return; }
      const transport = TileTransport.request(url, { responseType: 'blob', timeoutMs: this.timeout, minBytes: 128, maxBytes: 16 * 1024 * 1024 });
      task.controller = { abort: transport.abort };
      transport.promise.then((blob) => {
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
      }).catch(reject);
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