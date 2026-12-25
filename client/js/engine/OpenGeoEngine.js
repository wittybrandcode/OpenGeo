/**
 * OpenGeo Engine v2 — Pure JavaScript IIFE bundle for CEP.
 * Contains: GeoMath, Camera, TileGrid, TileDownloader, Engine
 * Acts as Façade delegating to TilePipelineSession and EngineSyncBridge.
 */
var OpenGeo = (function () {

  // ============================
  // GeoMath (Delegates to Functional Core MercatorMath / TileMath)
  // ============================
  var TILE_SIZE = 256;

  var GeoMath = {
    TILE_SIZE: TILE_SIZE,

    lon2tile: function (lon, zoom) {
      if (typeof TileMath !== 'undefined') return TileMath.latLngToTile(0, lon, zoom).x;
      return Math.floor(((lon + 180) / 360) * Math.pow(2, zoom));
    },
    lat2tile: function (lat, zoom) {
      if (typeof TileMath !== 'undefined') return TileMath.latLngToTile(lat, 0, zoom).y;
      return Math.floor(
        ((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) *
          Math.pow(2, zoom)
      );
    },
    tile2lon: function (x, z) {
      if (typeof TileMath !== 'undefined') return TileMath.tileToLatLng(x, 0, z).lng;
      return (x / Math.pow(2, z)) * 360 - 180;
    },
    tile2lat: function (y, z) {
      if (typeof TileMath !== 'undefined') return TileMath.tileToLatLng(0, y, z).lat;
      var n = Math.PI - (2 * Math.PI * y) / Math.pow(2, z);
      return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    },
    lonToWorldPixel: function (lon, zoom) {
      if (typeof MercatorMath !== 'undefined') return MercatorMath.latLngToWorldPoint(0, lon, zoom, TILE_SIZE).x;
      return ((lon + 180) / 360) * TILE_SIZE * Math.pow(2, zoom);
    },
    latToWorldPixel: function (lat, zoom) {
      if (typeof MercatorMath !== 'undefined') return MercatorMath.latLngToWorldPoint(lat, 0, zoom, TILE_SIZE).y;
      var latRad = (lat * Math.PI) / 180;
      var mercN = Math.log(Math.tan(Math.PI / 4 + latRad / 2));
      return ((1 - mercN / Math.PI) / 2) * TILE_SIZE * Math.pow(2, zoom);
    }
  };

  // ============================
  // Camera
  // ============================
  function Camera(init) {
    init = init || {};
    this._state = {
      lat: init.lat != null ? init.lat : 0,
      lon: init.lon != null ? init.lon : 0,
      zoom: init.zoom != null ? init.zoom : 2,
      pitch: init.pitch != null ? init.pitch : 0,
      bearing: init.bearing != null ? init.bearing : 0,
      viewportWidth: init.viewportWidth != null ? init.viewportWidth : 1920,
      viewportHeight: init.viewportHeight != null ? init.viewportHeight : 1080
    };
  }
  Camera.prototype.getState = function () { return this._state; };
  Camera.prototype.setPosition = function (lat, lon) {
    this._state.lat = Math.max(-85.05, Math.min(85.05, lat));
    this._state.lon = ((lon + 180) % 360 + 360) % 360 - 180;
  };
  Camera.prototype.setZoom = function (zoom) {
    this._state.zoom = Math.max(0, Math.min(19, zoom));
  };
  Camera.prototype.setOrientation = function (pitch, bearing) {
    if (pitch !== undefined) this._state.pitch = Math.max(0, Math.min(45, Number(pitch) || 0));
    if (bearing !== undefined) this._state.bearing = (((Number(bearing) || 0) % 360) + 360) % 360;
  };
  Camera.prototype.setViewport = function (w, h) {
    this._state.viewportWidth = w;
    this._state.viewportHeight = h;
  };

  // ============================
  // Coverage adapter — all geometry is owned by shared CoveragePlanner.
  // ============================
  function TileGrid(urlTemplate) {
    this._url = urlTemplate || 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
  }
  TileGrid.prototype.setUrlTemplate = function (t) { this._url = t; };
  TileGrid.prototype.getVisibleTiles = function (cam) {
    var baseZoom = Math.floor(cam.zoom);
    var tiles = CoveragePlanner.planComposition(
      {
        lat: cam.lat,
        lon: cam.lon,
        zoom: cam.compZoom !== undefined ? cam.compZoom : baseZoom,
        pitch: cam.pitch || 0,
        bearing: cam.bearing || 0
      },
      {
        width: cam.viewportWidth || cam.compWidth || 1920,
        height: cam.viewportHeight || cam.compHeight || 1080,
        downloadZoom: baseZoom,
        tileSize: GeoMath.TILE_SIZE
      }
    );
    for (var index = 0; index < tiles.length; index++) {
      var tile = tiles[index];
      tile.url = this._url.replace('{z}', baseZoom).replace('{x}', tile.wrappedX).replace('{y}', tile.y);
    }
    return tiles;
  };

  // ============================
  // TileDownloader
  // ============================
  function TileDownloader(cacheDir, maxConcurrent, maxDiskBytes) {
    this._cacheDir = cacheDir.replace(/\\/g, '/').replace(/\/$/, '');
    this._max = maxConcurrent || 20;
    this._active = 0;
    this._queue = [];
    this._cancelled = false;
    this._activeRequests = new Set();
    this._retryTimers = new Set();
    this._cacheNamespace = 'default';
    this._maxDiskBytes = (typeof maxDiskBytes === 'number' && maxDiskBytes >= 0)
      ? maxDiskBytes
      : TileDownloader.getConfiguredLimitBytes();
    this._writeCount = 0;
    this._lastEnforceTime = 0;
    this._protectedPaths = new Set();
    this._suspendEviction = false;
    this._activeBatches = 0;
  }

  TileDownloader.DEFAULT_MAX_DISK_BYTES = 512 * 1024 * 1024;

  TileDownloader.getConfiguredLimitBytes = function () {
    try {
      if (typeof localStorage !== 'undefined') {
        var mb = Number(localStorage.getItem('opengeo_tile_cache_limit_mb'));
        if (isFinite(mb) && mb >= 64) {
          return Math.round(mb * 1024 * 1024);
        }
      }
    } catch (e) { /* storage fallback */ }
    return TileDownloader.DEFAULT_MAX_DISK_BYTES;
  };

  TileDownloader.prototype.downloadBatch = function (tiles, onProgress) {
    var self = this;
    self._cancelled = false;
    var normPath = function (p) { return String(p || '').replace(/\\/g, '/').toLowerCase(); };
    for (var pIdx = 0; pIdx < tiles.length; pIdx++) {
      var t = tiles[pIdx];
      self._protectedPaths.add(normPath(self.filePath(t, '.png')));
      self._protectedPaths.add(normPath(self.filePath(t, '.jpg')));
    }
    self._activeBatches = (self._activeBatches || 0) + 1;
    self._suspendEviction = true;
    var results = [];
    var done = 0;
    var total = tiles.length;
    var nextIdx = 0;
    var probeWorkers = Math.max(1, Math.min(24, total));
    var workers = [];
    function runWorker() {
      if (nextIdx >= total) return Promise.resolve();
      var tile = tiles[nextIdx++];
      return self.downloadSingle(tile).then(function (r) {
        done++;
        results.push(r);
        if (onProgress) onProgress(done, total, r);
        return runWorker();
      });
    }
    for (var w = 0; w < probeWorkers; w++) {
      workers.push(runWorker());
    }
    var finishBatch = function () {
      self._activeBatches = Math.max(0, (self._activeBatches || 1) - 1);
      if (self._activeBatches === 0) {
        self._suspendEviction = false;
        try {
          if (typeof self.enforceDiskBudget === 'function') {
            self.enforceDiskBudget();
          }
        } catch (_budgetErr) {
          /* ignore post-batch disk budget error */
        }
        self._protectedPaths.clear();
      }
    };
    return Promise.all(workers).then(function () {
      finishBatch();
      return results;
    }, function (err) {
      finishBatch();
      throw err;
    });
  };

  TileDownloader.prototype.downloadSingle = function (tile) {
    if (this._cancelled) return Promise.resolve({ tile: tile, status: 'cancelled', filePath: null });
    var self = this;
    return self._findCachedTileAsync(tile).then(function (hitPath) {
      if (self._cancelled) return { tile: tile, status: 'cancelled', filePath: null };
      if (hitPath) {
        return { tile: tile, status: 'complete', filePath: hitPath };
      }
      return new Promise(function (resolve) {
        self._queue.push({ tile: tile, resolve: resolve });
        self._flush();
      });
    });
  };

  TileDownloader.prototype._findCachedTileAsync = function (tile) {
    var self = this;
    var candidates = [self.filePath(tile, '.png'), self.filePath(tile, '.jpg')];
    try {
      if (typeof StoragePathService !== 'undefined' && typeof StoragePathService.getLegacyTileCacheDir === 'function') {
        var legacyDir = StoragePathService.getLegacyTileCacheDir();
        if (legacyDir && legacyDir.toLowerCase() !== String(self._cacheDir || '').toLowerCase()) {
          candidates.push(legacyDir + '/' + CachePolicy.diskFilename(self._cacheNamespace, tile, '.png'));
          candidates.push(legacyDir + '/' + CachePolicy.diskFilename(self._cacheNamespace, tile, '.jpg'));
        }
      }
    } catch (_legErr) {}
    var idx = 0;
    function checkNext() {
      if (idx >= candidates.length || self._cancelled) return Promise.resolve(null);
      var fp = candidates[idx++];
      return self._existsAsync(fp).then(function (ok) {
        return ok ? fp : checkNext();
      });
    }
    return checkNext();
  };

  TileDownloader.prototype.filePath = function (tile, ext) {
    ext = ext || '.png';
    return this._cacheDir + '/' + CachePolicy.diskFilename(this._cacheNamespace, tile, ext);
  };

  TileDownloader.prototype.setCacheNamespace = function (namespace) {
    if (typeof EngineSyncBridge !== 'undefined' && EngineSyncBridge.normalizeNamespace) {
      this._cacheNamespace = EngineSyncBridge.normalizeNamespace(namespace);
      return;
    }
    this._cacheNamespace = CachePolicy.sanitizeNamespace(namespace);
  };

  TileDownloader.prototype._flush = function () {
    var self = this;
    if (self._cancelled) {
      while (self._queue.length) {
        var cancelledItem = self._queue.shift();
        cancelledItem.resolve({ tile: cancelledItem.tile, status: 'cancelled', filePath: null });
      }
      return;
    }
    while (self._active < self._max && self._queue.length > 0) {
      var item = self._queue.shift();
      self._active++;
      (function (it) {
        self._fetch(it.tile).then(function (r) {
          self._active--;
          it.resolve(r);
          self._flush();
        });
      })(item);
    }
  };

  TileDownloader.prototype._fetch = function (tile, attempt) {
    attempt = attempt || 1;
    var self = this;
    if (self._cancelled) return Promise.resolve({ tile: tile, status: 'cancelled', filePath: null });
    return self._httpGet(tile.url).then(function (res) {
      if (self._cancelled) return { tile: tile, status: 'cancelled', filePath: null };
      var ext = res.ext || '.png';
      var fp = self.filePath(tile, ext);
      return self._writeAsync(fp, res.buffer).then(function (ok) {
        if (ok) return { tile: tile, status: 'complete', filePath: fp };
        return { tile: tile, status: 'error', filePath: null, error: 'fs write failed' };
      });
    }).catch(function (err) {
      if (self._cancelled) return { tile: tile, status: 'cancelled', filePath: null };
      if (attempt < 4) {
        var backoffMs = Math.min(4000, (Math.pow(2, attempt - 1) * 500) + Math.floor(Math.random() * 250));
        return new Promise(function(resolve) {
          var entry = { timerId: null, cancel: null };
          entry.cancel = function () {
            if (entry.timerId !== null) {
              clearTimeout(entry.timerId);
              entry.timerId = null;
            }
            self._retryTimers.delete(entry);
            resolve({ tile: tile, status: 'cancelled', filePath: null });
          };
          entry.timerId = setTimeout(function() {
            entry.timerId = null;
            self._retryTimers.delete(entry);
            if (self._cancelled) {
              resolve({ tile: tile, status: 'cancelled', filePath: null });
              return;
            }
            resolve(self._fetch(tile, attempt + 1));
          }, backoffMs);
          self._retryTimers.add(entry);
        });
      }
      console.error('[TileDownloader] ' + (tile.downloadKey || 'unknown-download') + ' failed after 4 attempts', err);
      return { tile: tile, status: 'error', filePath: null, error: err.message || String(err) };
    });
  };

  TileDownloader.prototype._httpGet = function (url) {
    if (typeof TileTransport === 'undefined') return Promise.reject(new Error('Shared TileTransport is unavailable'));
    var self = this;
    var req;
    try {
      req = TileTransport.request(url, { responseType: 'arraybuffer', timeoutMs: 15000, minBytes: 500, maxBytes: 16 * 1024 * 1024 });
    } catch (syncErr) {
      return Promise.reject(syncErr);
    }
    self._activeRequests.add(req);
    return req.promise.then(function (buf) {
      self._activeRequests.delete(req);
      var header = new Uint8Array(buf, 0, 4);
      var isPng = (header[0] === 0x89 && header[1] === 0x50);
      var isJpg = (header[0] === 0xFF && header[1] === 0xD8);
      if (!isPng && !isJpg) throw new Error('Not a valid PNG/JPG image');
      return { buffer: buf, ext: isJpg ? '.jpg' : '.png' };
    }, function (err) {
      self._activeRequests.delete(req);
      throw err;
    });
  };

  TileDownloader.prototype.cancelAll = function () {
    this._cancelled = true;
    var activeRequests = Array.from(this._activeRequests);
    this._activeRequests.clear();
    for (var i = 0; i < activeRequests.length; i++) {
      try { activeRequests[i].abort(); } catch (ignoreAbort) { /* request already settled or aborted */ }
    }
    var retryTimers = Array.from(this._retryTimers);
    this._retryTimers.clear();
    for (var t = 0; t < retryTimers.length; t++) {
      try { retryTimers[t].cancel(); } catch (ignoreTimer) { /* retry timer cancel fallback */ }
    }
    this._flush();
  };

  TileDownloader.prototype._toBase64 = function (buf) {
    var bytes = new Uint8Array(buf);
    var s = '';
    for (var i = 0; i < bytes.byteLength; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  };

  TileDownloader.prototype._writeAsync = function (fp, buffer) {
    var self = this;
    if (typeof require === 'undefined') {
      return Promise.resolve(self._write(fp, buffer));
    }
    var fs = require('fs');
    if (!fs.promises) return Promise.resolve(self._write(fp, buffer));
    var tmpPath = fp + '.tmp.' + Date.now().toString(36) + '.' + Math.floor(Math.random() * 1e6);
    return fs.promises.mkdir(self._cacheDir, { recursive: true })
      .then(function () { return fs.promises.writeFile(tmpPath, Buffer.from(buffer)); })
      .then(function () {
        return fs.promises.rename(tmpPath, fp).catch(function () {
          return fs.promises.writeFile(fp, Buffer.from(buffer)).then(function () {
            return fs.promises.unlink(tmpPath).catch(function () {});
          });
        });
      })
      .then(function () {
        if (!self._suspendEviction) {
          self._writeCount = (self._writeCount || 0) + 1;
          var now = Date.now();
          if (self._writeCount % 50 === 0 || (now - (self._lastEnforceTime || 0)) > 60000) {
            self.enforceDiskBudget();
          }
        }
        return true;
      })
      .catch(function () {
        fs.promises.unlink(tmpPath).catch(function () {});
        return false;
      });
  };

  TileDownloader.prototype._write = function (fp, buffer) {
    try {
      this._mkdir(this._cacheDir);
      var written = false;
      if (typeof require !== 'undefined') {
        var fs = require('fs');
        fs.writeFileSync(fp, Buffer.from(buffer));
        written = true;
      } else {
        var cepFs = window.cep && window.cep.fs;
        if (!cepFs) return false;
        var b64 = this._toBase64(buffer);
        var enc = (window.cep && window.cep.encoding && window.cep.encoding.Base64) || 'Base64';
        written = cepFs.writeFile(fp, b64, enc).err === 0;
      }
      if (written && !this._suspendEviction) {
        this._writeCount = (this._writeCount || 0) + 1;
        var now = Date.now();
        if (this._writeCount % 50 === 0 || (now - (this._lastEnforceTime || 0)) > 60000) {
          this.enforceDiskBudget();
        }
      }
      return written;
    } catch (e) { return false; }
  };

  TileDownloader.prototype.enforceDiskBudget = function (maxBytes) {
    this._lastEnforceTime = Date.now();
    var limit = (typeof maxBytes === 'number' && maxBytes >= 0) ? maxBytes : this._maxDiskBytes;
    var protectedSnapshot = new Set(this._protectedPaths);
    if (typeof Engine._enforceDiskCacheBudgetAsync === 'function') {
      return Engine._enforceDiskCacheBudgetAsync(this._cacheDir, limit, protectedSnapshot);
    }
    return Engine._enforceDiskCacheBudget(this._cacheDir, limit, protectedSnapshot);
  };

  TileDownloader.prototype._mkdir = function (dir) {
    try {
      if (typeof require !== 'undefined') {
        var fs = require('fs');
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      } else {
        var cepFs = window.cep && window.cep.fs;
        if (cepFs && cepFs.stat(dir).err !== 0) cepFs.makedir(dir);
      }
    } catch (mkdirErr) {
      /* directory exists or permission handled upstream */
    }
  };

  TileDownloader.prototype._existsAsync = function (fp) {
    var self = this;
    if (typeof require === 'undefined') {
      return Promise.resolve(self._exists(fp));
    }
    var fs = require('fs');
    if (!fs.promises) return Promise.resolve(self._exists(fp));
    return fs.promises.stat(fp).then(function (stat) {
      if (!stat || !stat.isFile()) return false;
      if (stat.size < 500) {
        return fs.promises.unlink(fp).catch(function () {}).then(function () { return false; });
      }
      var checkHeader = Promise.resolve(true);
      if (fp.slice(-4).toLowerCase() === '.png') {
        checkHeader = fs.promises.open(fp, 'r').then(function (fh) {
          var buf = Buffer.alloc(2);
          return fh.read(buf, 0, 2, 0).then(function () {
            return fh.close().catch(function () {}).then(function () {
              if (buf[0] === 0xFF && buf[1] === 0xD8) {
                console.warn('[TileDownloader] Purging misnamed JPEG file:', fp);
                return fs.promises.unlink(fp).catch(function () {}).then(function () { return false; });
              }
              return true;
            });
          }, function () {
            return fh.close().catch(function () {}).then(function () { return true; });
          });
        }).catch(function () { return true; });
      }
      return checkHeader.then(function (valid) {
        if (!valid) return false;
        var touchNow = new Date();
        return fs.promises.utimes(fp, touchNow, touchNow).catch(function () {}).then(function () { return true; });
      });
    }).catch(function () { return false; });
  };

  TileDownloader.prototype._exists = function (fp) {
    try {
      if (typeof require !== 'undefined') {
        var fs = require('fs');
        if (fs.existsSync(fp)) {
          var stat = fs.statSync(fp);
          if (stat.size < 500) {
            fs.unlinkSync(fp);
            return false;
          }
          // JPEG magic bytes check
          if (fp.slice(-4).toLowerCase() === '.png') {
            try {
              var fd = fs.openSync(fp, 'r');
              var buffer = Buffer.alloc(2);
              try {
                fs.readSync(fd, buffer, 0, 2, 0);
              } finally {
                fs.closeSync(fd);
              }
              if (buffer[0] === 0xFF && buffer[1] === 0xD8) {
                console.warn('[TileDownloader] Purging misnamed JPEG file:', fp);
                fs.unlinkSync(fp);
                return false;
              }
            } catch (ex) {
              /* header inspection fallback */
            }
          }
          try {
            var touchNow = new Date();
            fs.utimesSync(fp, touchNow, touchNow);
          } catch (touchErr) { /* utime fallback */ }
          return true;
        }
        return false;
      } else {
        var cepFs = window.cep && window.cep.fs;
        if (!cepFs) return false;
        var stat = cepFs.stat(fp);
        if (stat.err !== 0) return false;
        if (stat.data && stat.data.size < 500) {
          cepFs.deleteFile(fp);
          return false;
        }
        if (fp.slice(-4).toLowerCase() === '.png') {
          var enc = (window.cep && window.cep.encoding && window.cep.encoding.Base64) || 'Base64';
          var readRes = cepFs.readFile(fp, enc);
          if (readRes.err === 0 && readRes.data) {
            try {
              var raw = atob(readRes.data.slice(0, 32));
              if (raw.charCodeAt(0) === 0xFF && raw.charCodeAt(1) === 0xD8) {
                console.warn('[TileDownloader] Purging misnamed JPEG file:', fp);
                cepFs.deleteFile(fp);
                return false;
              }
            } catch (ex) {
              /* header inspection fallback */
            }
          }
        }
        return true;
      }
    } catch(e) { return false; }
  };

  // ============================
  // Engine
  // ============================
  function Engine(config) {
    this._camera = new Camera({ viewportWidth: config.compWidth || 1920, viewportHeight: config.compHeight || 1080 });
    this._tileGrid = new TileGrid(config.urlTemplate);
    this._downloader = new TileDownloader(config.cacheDir, config.maxConcurrent || 6);
    this._providerSignature = 'default';
    this._sourceTileSize = config.sourceTileSize || 256;
  }

  Engine.prototype.setCamera = function (lat, lon, zoom, pitch, bearing) {
    this._camera.setPosition(lat, lon);
    if (zoom !== undefined) this._camera.setZoom(zoom);
    this._camera.setOrientation(pitch, bearing);
  };
  Engine.prototype.setZoom = function (z) { this._camera.setZoom(z); };
  Engine.prototype.setViewport = function (w, h) { this._camera.setViewport(w, h); };
  Engine.prototype.getCameraState = function () { return this._camera.getState(); };
  Engine.prototype.setUrlTemplate = function (t) { this._tileGrid.setUrlTemplate(t); };
  Engine.prototype.setCacheNamespace = function (namespace) {
    this._providerSignature = namespace || 'default';
    this._downloader.setCacheNamespace(namespace);
  };

  Engine.prototype.sync = function (onProgress, qualityOffset) {
    if (typeof TilePipelineSession !== 'undefined' && TilePipelineSession.executeSync) {
      return TilePipelineSession.executeSync(this, onProgress, qualityOffset);
    }

    var cam = this._camera.getState();
    var offset = (qualityOffset !== undefined) ? qualityOffset : -2;
    var downloadZoom = Math.max(0, Math.min(19, Math.floor(cam.zoom + offset)));
    
    var modifiedCam = {
      lat: cam.lat,
      lon: cam.lon,
      zoom: downloadZoom,
      pitch: cam.pitch || 0,
      bearing: cam.bearing || 0,
      compZoom: cam.compZoom || cam.zoom,
      compWidth: cam.compWidth,
      compHeight: cam.compHeight,
      viewportWidth: cam.viewportWidth,
      viewportHeight: cam.viewportHeight
    };
    
    var visible = this._tileGrid.getVisibleTiles(modifiedCam);
    var plan = PlacementExpander.createDownloadPlan([
      { sampleId: 'viewport', camera: cam, tiles: visible }
    ], {
      providerSignature: this._providerSignature,
      tileMatrix: 'webMercator',
      sourceTileSize: this._sourceTileSize
    });

    return this._downloader.downloadBatch(plan, function (c, t) {
      if (onProgress) onProgress(c, t);
    }).then(function (results) {
      var errors = [];
      for (var i = 0; i < results.length; i++) {
        var r = results[i];
        if (r.status !== 'complete' || !r.filePath) errors.push(r);
      }
      if (errors.length) console.warn('[OpenGeo.Engine] ' + errors.length + ' tiles failed');
      var expandedTiles = PlacementExpander.expandCompleted(plan, results);
      return {
        plan: plan,
        results: results,
        tiles: expandedTiles,
        coverage: CoverageContract.evaluate(plan, results, expandedTiles),
        errors: errors,
        camera: { lat: cam.lat, lon: cam.lon, zoom: cam.zoom, pitch: cam.pitch || 0, bearing: cam.bearing || 0, viewportWidth: cam.viewportWidth, viewportHeight: cam.viewportHeight }
      };
    });
  };

  Engine.prototype.downloadTiles = function (tiles, onProgress) {
    return this._downloader.downloadBatch(tiles, onProgress);
  };
  Engine.prototype.cancelDownloads = function () { this._downloader.cancelAll(); };

  Engine.getDefaultCacheDir = function () {
    try {
      if (typeof StoragePathService !== 'undefined' && typeof StoragePathService.getTileCacheDir === 'function') {
        var managed = StoragePathService.getTileCacheDir();
        if (managed) return managed;
      }
    } catch (_spsErr) {}
    try {
      var cs = new CSInterface();
      var uri = cs.getSystemPath(SystemPath.USER_DATA);
      var p = String(uri || '').replace(/^file:\/\//i, '');
      if (/^\/[A-Za-z]:/.test(p)) p = p.slice(1);
      p = decodeURIComponent(p).replace(/\\/g, '/');
      if (p) return p + '/OpenGeo_TileCache';
    } catch (e) {}
    try {
      if (typeof require !== 'undefined') {
        var osMod = require('os');
        if (osMod && typeof osMod.tmpdir === 'function') {
          return String(osMod.tmpdir()).replace(/\\/g, '/') + '/OpenGeo_TileCache';
        }
      }
    } catch (_osErr) {}
    return '/tmp/OpenGeo_TileCache';
  };

  Engine._evictionInFlight = new Map();

  Engine._scanDiskCacheFilesAsync = function (cacheDir) {
    var result = { files: [], totalBytes: 0 };
    if (!cacheDir || typeof require === 'undefined') return Promise.resolve(result);
    var fs = require('fs');
    var path = require('path');
    if (!fs.promises) return Promise.resolve(Engine._scanDiskCacheFiles(cacheDir));
    var walkDir = function (dir) {
      return fs.promises.readdir(dir).then(function (entries) {
        var idx = 0;
        var next = function () {
          if (idx >= entries.length) return Promise.resolve();
          var name = entries[idx++];
          var fullPath = path.join(dir, name);
          return fs.promises.stat(fullPath).then(function (st) {
            if (st.isDirectory()) {
              if (String(name).toLowerCase() !== 'previewmegatiles') {
                return walkDir(fullPath).then(next);
              }
              return next();
            }
            if (/\.(png|jpe?g)$/i.test(name)) {
              result.files.push({ path: fullPath, size: st.size || 0, mtimeMs: st.mtimeMs || 0 });
              result.totalBytes += st.size || 0;
            }
            return next();
          }, next);
        };
        return next();
      }, function () {});
    };
    return walkDir(cacheDir).then(function () { return result; });
  };

  Engine._enforceDiskCacheBudgetAsync = function (cacheDir, maxBytes, protectedPaths) {
    if (!cacheDir || !(maxBytes > 0) || typeof require === 'undefined') {
      return Promise.resolve({ evicted: 0, freedBytes: 0, totalBytes: 0 });
    }
    var key = String(cacheDir).replace(/\\/g, '/').toLowerCase();
    if (Engine._evictionInFlight.has(key)) return Engine._evictionInFlight.get(key);
    var fs = require('fs');
    if (!fs.promises) return Promise.resolve(Engine._enforceDiskCacheBudget(cacheDir, maxBytes, protectedPaths));
    var run = Engine._scanDiskCacheFilesAsync(cacheDir).then(function (scan) {
      if (scan.totalBytes <= maxBytes) {
        return { evicted: 0, freedBytes: 0, totalBytes: scan.totalBytes };
      }
      var targetBytes = Math.floor(maxBytes * 0.85);
      scan.files.sort(function (a, b) { return (a.mtimeMs || 0) - (b.mtimeMs || 0); });
      var evicted = 0;
      var freedBytes = 0;
      var remainingBytes = scan.totalBytes;
      var hasProtected = protectedPaths && typeof protectedPaths.has === 'function' && protectedPaths.size > 0;
      var idx = 0;
      var step = function () {
        if (idx >= scan.files.length || remainingBytes <= targetBytes) {
          return Promise.resolve({ evicted: evicted, freedBytes: freedBytes, totalBytes: remainingBytes });
        }
        var entry = scan.files[idx++];
        if (hasProtected) {
          var normEntry = String(entry.path || '').replace(/\\/g, '/').toLowerCase();
          if (protectedPaths.has(normEntry)) return step();
        }
        return fs.promises.unlink(entry.path).then(function () {
          evicted++;
          freedBytes += entry.size;
          remainingBytes -= entry.size;
          return step();
        }, step);
      };
      return step();
    }).finally(function () {
      Engine._evictionInFlight.delete(key);
    });
    Engine._evictionInFlight.set(key, run);
    return run;
  };

  Engine._scanDiskCacheFiles = function (cacheDir) {
    var result = { files: [], totalBytes: 0 };
    if (!cacheDir || typeof require === 'undefined') return result;
    try {
      var fs = require('fs');
      var path = require('path');
      if (!fs.existsSync(cacheDir)) return result;
      var stack = [cacheDir];
      while (stack.length > 0) {
        var dir = stack.pop();
        var entries;
        try {
          entries = fs.readdirSync(dir);
        } catch (readErr) {
          continue;
        }
        for (var i = 0; i < entries.length; i++) {
          var fullPath = path.join(dir, entries[i]);
          var st;
          try {
            st = fs.statSync(fullPath);
          } catch (statErr) {
            continue;
          }
          if (st.isDirectory()) {
            // Never scan or evict stitched PreviewMegaTiles stored inside cacheDir
            if (String(entries[i]).toLowerCase() !== 'previewmegatiles') {
              stack.push(fullPath);
            }
          } else if (/\.(png|jpe?g)$/i.test(entries[i])) {
            result.files.push({ path: fullPath, size: st.size || 0, mtimeMs: st.mtimeMs || 0 });
            result.totalBytes += st.size || 0;
          }
        }
      }
    } catch (scanErr) {
      /* cache directory inaccessible */
    }
    return result;
  };

  Engine._enforceDiskCacheBudget = function (cacheDir, maxBytes, protectedPaths) {
    var scan = Engine._scanDiskCacheFiles(cacheDir);
    if (!(maxBytes > 0) || scan.totalBytes <= maxBytes || typeof require === 'undefined') {
      return { evicted: 0, freedBytes: 0, totalBytes: scan.totalBytes };
    }
    var fs = require('fs');
    var targetBytes = Math.floor(maxBytes * 0.85);
    scan.files.sort(function (a, b) {
      return (a.mtimeMs || 0) - (b.mtimeMs || 0);
    });
    var evicted = 0;
    var freedBytes = 0;
    var remainingBytes = scan.totalBytes;
    var hasProtected = protectedPaths && typeof protectedPaths.has === 'function' && protectedPaths.size > 0;
    for (var i = 0; i < scan.files.length && remainingBytes > targetBytes; i++) {
      var entry = scan.files[i];
      if (hasProtected) {
        var normEntry = String(entry.path || '').replace(/\\/g, '/').toLowerCase();
        if (protectedPaths.has(normEntry)) continue;
      }
      try {
        fs.unlinkSync(entry.path);
        evicted++;
        freedBytes += entry.size;
        remainingBytes -= entry.size;
      } catch (unlinkErr) {
        /* skip locked tile */
      }
    }
    return { evicted: evicted, freedBytes: freedBytes, totalBytes: remainingBytes };
  };

  Engine.getDiskCacheStats = function (cacheDir) {
    var scan = Engine._scanDiskCacheFiles(cacheDir || Engine.getDefaultCacheDir());
    return { files: scan.files.length, bytes: scan.totalBytes };
  };

  Engine.clearDiskCache = function (cacheDir) {
    var scan = Engine._scanDiskCacheFiles(cacheDir || Engine.getDefaultCacheDir());
    if (typeof require === 'undefined') return { files: 0, bytes: 0 };
    var fs = require('fs');
    var removedFiles = 0;
    var removedBytes = 0;
    for (var i = 0; i < scan.files.length; i++) {
      try {
        fs.unlinkSync(scan.files[i].path);
        removedFiles++;
        removedBytes += scan.files[i].size;
      } catch (unlinkErr) {
        /* ignore locked file */
      }
    }
    return { files: removedFiles, bytes: removedBytes };
  };

  // Public API
  return {
    GeoMath: GeoMath,
    Camera: Camera,
    TileGrid: TileGrid,
    TileDownloader: TileDownloader,
    Engine: Engine
  };

})();
