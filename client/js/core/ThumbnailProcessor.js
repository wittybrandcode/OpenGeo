/** Creates compact project thumbnails directly from the OpenGeo preview canvas. */
class ThumbnailProcessor {
  constructor(options = {}) {
    this.maxDimension = Math.max(320, Math.min(1600, Number(options.maxDimension) || 960));
    this.maxInputBytes = Math.max(1024, Number(options.maxInputBytes) || 67108864);
  }

  inspectPng(buffer) {
    if (!buffer || buffer.length < 33 || buffer.slice(0, 8).toString('hex') !== '89504e470d0a1a0a') {
      throw this._error('THUMBNAIL_PNG_INVALID', 'The captured file is not a valid PNG.');
    }
    const ihdrLength = buffer.readUInt32BE(8);
    if (ihdrLength !== 13 || buffer.toString('ascii', 12, 16) !== 'IHDR') {
      throw this._error('THUMBNAIL_PNG_INVALID', 'The captured PNG has no valid IHDR header.');
    }
    const result = {
      width: buffer.readUInt32BE(16),
      height: buffer.readUInt32BE(20),
      bitDepth: buffer[24],
      colorType: buffer[25],
      hasColorProfile: false
    };
    let offset = 8;
    let foundEnd = false;
    while (offset + 12 <= buffer.length) {
      const length = buffer.readUInt32BE(offset);
      const type = buffer.toString('ascii', offset + 4, offset + 8);
      if (length < 0 || offset + 12 + length > buffer.length) break;
      if (type === 'gAMA' || type === 'sRGB' || type === 'iCCP') result.hasColorProfile = true;
      offset += length + 12;
      if (type === 'IEND') { foundEnd = true; break; }
    }
    if (!foundEnd || !result.width || !result.height) {
      throw this._error('THUMBNAIL_PNG_INCOMPLETE', 'The captured PNG is incomplete.');
    }
    return result;
  }

  async normalize(filePath, options = {}) {
    const fs = require('fs');
    const path = require('path');
    const resolved = this._validatePath(filePath, path);
    const source = await fs.promises.readFile(resolved);
    if (!source.length || source.length > this.maxInputBytes) {
      throw this._error('THUMBNAIL_SIZE_INVALID', 'The captured thumbnail exceeds its input size limit.');
    }
    const png = this.inspectPng(source);
    const image = await this._loadImage('data:image/png;base64,' + source.toString('base64'));
    const scale = Math.min(1, this.maxDimension / Math.max(image.naturalWidth || image.width, image.naturalHeight || image.height));
    const width = Math.max(1, Math.round((image.naturalWidth || image.width) * scale));
    const height = Math.max(1, Math.round((image.naturalHeight || image.height) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    try {
      const context = canvas.getContext('2d', { alpha: true });
      if (!context) throw this._error('THUMBNAIL_CANVAS_UNAVAILABLE', 'The thumbnail canvas is unavailable.');
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      context.drawImage(image, 0, 0, width, height);

      const dataUrl = canvas.toDataURL('image/png');
      const output = Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ''), 'base64');
      if (!output.length || output.length > 16777216) {
        throw this._error('THUMBNAIL_OUTPUT_INVALID', 'The optimized thumbnail is invalid or exceeds 16 MB.');
      }
      await this._replaceAtomically(fs, resolved, output);
      const stat = await fs.promises.stat(resolved);
      return {
        path: resolved, width, height, bytes: stat.size, revision: Number(stat.mtimeMs),
        colorCorrected: false, colorStrategy: String(options.colorStrategy || 'ae-render-queue-srgb')
      };
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  async captureCanvas(sourceCanvas, filePath, options = {}) {
    const fs = require('fs');
    const path = require('path');
    const resolved = this._validatePath(filePath, path);
    if (!sourceCanvas || !sourceCanvas.width || !sourceCanvas.height) {
      throw this._error('THUMBNAIL_PREVIEW_UNAVAILABLE', 'The OpenGeo preview is not ready for capture.');
    }

    const bufX = Math.max(1, Number(options.bufferX) || (
      sourceCanvas.clientWidth > 0 && Number(options.viewportWidth) > 0 && sourceCanvas.clientWidth > Number(options.viewportWidth) * 1.05
        ? (sourceCanvas.clientWidth / Number(options.viewportWidth))
        : 1
    ));
    const bufY = Math.max(1, Number(options.bufferY) || (
      sourceCanvas.clientHeight > 0 && Number(options.viewportHeight) > 0 && sourceCanvas.clientHeight > Number(options.viewportHeight) * 1.05
        ? (sourceCanvas.clientHeight / Number(options.viewportHeight))
        : 1
    ));
    const logicalWidth = Math.max(1, Number(options.viewportWidth) || (sourceCanvas.clientWidth ? sourceCanvas.clientWidth / bufX : 0) || sourceCanvas.width);
    const logicalHeight = Math.max(1, Number(options.viewportHeight) || (sourceCanvas.clientHeight ? sourceCanvas.clientHeight / bufY : 0) || sourceCanvas.height);
    const frameWidth = Math.max(1, Math.min(logicalWidth, Number(options.frameWidth) || logicalWidth));
    const frameHeight = Math.max(1, Math.min(logicalHeight, Number(options.frameHeight) || logicalHeight));
    const pixelScaleX = sourceCanvas.width / (logicalWidth * bufX);
    const pixelScaleY = sourceCanvas.height / (logicalHeight * bufY);
    const sourceWidth = Math.max(1, Math.min(sourceCanvas.width, frameWidth * pixelScaleX));
    const sourceHeight = Math.max(1, Math.min(sourceCanvas.height, frameHeight * pixelScaleY));
    const sourceX = Math.max(0, (sourceCanvas.width - sourceWidth) / 2);
    const sourceY = Math.max(0, (sourceCanvas.height - sourceHeight) / 2);
    const outputScale = Math.min(1, this.maxDimension / Math.max(sourceWidth, sourceHeight));
    const width = Math.max(1, Math.round(sourceWidth * outputScale));
    const height = Math.max(1, Math.round(sourceHeight * outputScale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    try {
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) throw this._error('THUMBNAIL_CANVAS_UNAVAILABLE', 'The thumbnail canvas is unavailable.');
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      context.drawImage(
        sourceCanvas,
        sourceX, sourceY, sourceWidth, sourceHeight,
        0, 0, width, height
      );

      let dataUrl = '';
      try {
        dataUrl = canvas.toDataURL('image/png');
      } catch (error) {
        throw this._error('THUMBNAIL_PREVIEW_EXPORT_FAILED', 'The OpenGeo preview could not be encoded: ' + error.message);
      }
      const output = Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ''), 'base64');
      if (!output.length || output.length > 16777216) {
        throw this._error('THUMBNAIL_OUTPUT_INVALID', 'The preview thumbnail is invalid or exceeds 16 MB.');
      }
      this.inspectPng(output);
      await this._replaceAtomically(fs, resolved, output);
      const stat = await fs.promises.stat(resolved);
      return {
        path: resolved,
        width,
        height,
        bytes: stat.size,
        revision: Number(stat.mtimeMs),
        colorCorrected: false,
        colorStrategy: 'opengeo-preview-canvas-srgb',
        source: 'opengeo-preview-canvas'
      };
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  _loadImage(source) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(this._error('THUMBNAIL_DECODE_FAILED', 'Chromium could not decode the captured PNG.'));
      image.src = source;
    });
  }

  _validatePath(filePath, path) {
    const resolved = path.resolve(String(filePath || ''));
    const parent = path.basename(path.dirname(resolved)).toLowerCase();
    const name = path.basename(resolved);
    if (parent !== 'thumbnails' || !/^thumb_[a-z0-9_-]+\.png$/i.test(name)) {
      throw this._error('THUMBNAIL_PATH_REJECTED', 'The thumbnail path is outside the managed project thumbnail folder.');
    }
    return resolved;
  }

  async _replaceAtomically(fs, target, output) {
    const nonce = Date.now() + '_' + Math.random().toString(36).slice(2, 8);
    const temporary = target + '.normalize_' + nonce;
    const backup = target + '.normalize_backup_' + nonce;
    let hasBackup = false;
    try {
      await fs.promises.writeFile(temporary, output, { flag: 'wx' });
      try {
        await fs.promises.rename(temporary, target);
      } catch (renameErr) {
        // Fallback for filesystems where rename over existing target fails (EEXIST/EPERM)
        let targetExists = false;
        try {
          await fs.promises.access(target);
          targetExists = true;
        } catch (_missingTargetError) {
          targetExists = false;
        }
        if (targetExists) {
          await fs.promises.copyFile(target, backup);
          hasBackup = true;
          await fs.promises.unlink(target);
        }
        await fs.promises.rename(temporary, target);
        if (hasBackup) {
          await fs.promises.unlink(backup);
          hasBackup = false;
        }
      }
    } catch (error) {
      try {
        if (hasBackup) {
          try {
            await fs.promises.unlink(target);
          } catch (_unlinkTargetError) {
            /* target was not present or already removed */
          }
          await fs.promises.copyFile(backup, target);
        }
      } catch (_restoreError) {
        console.warn('[ThumbnailProcessor] Rollback restore failed:', _restoreError);
      }
      throw this._error('THUMBNAIL_COMMIT_FAILED', 'The display-ready thumbnail could not be committed: ' + error.message);
    } finally {
      try {
        await fs.promises.unlink(temporary);
      } catch (_temporaryCleanupError) {
        /* temporary file already cleaned up */
      }
      try {
        await fs.promises.unlink(backup);
      } catch (_backupCleanupError) {
        /* backup file already cleaned up */
      }
    }
  }

  /**
   * Normalizes a trajectory response (either raw array or { frames: [...] }) to a frame array.
   */
  _normalizeTrajectoryFrames(trajectory) {
    if (Array.isArray(trajectory)) return trajectory;
    if (trajectory && Array.isArray(trajectory.frames)) return trajectory.frames;
    return [];
  }

  /**
   * Returns true if the trajectory contains meaningful camera movement across frames.
   */
  hasTrajectoryMovement(trajectory) {
    const frames = this._normalizeTrajectoryFrames(trajectory);
    if (frames.length <= 1) return false;
    const firstCam = frames[0];
    if (!firstCam) return false;
    const firstLat = Number(firstCam.lat) || 0;
    const firstLon = Number(firstCam.lon !== undefined ? firstCam.lon : firstCam.lng) || 0;
    const firstZoom = Number(firstCam.compZoom !== undefined ? firstCam.compZoom : firstCam.zoom) || 0;
    const firstPitch = Number(firstCam.pitch) || 0;
    const firstBearing = Number(firstCam.bearing) || 0;
    for (let i = 1; i < frames.length; i++) {
      const cur = frames[i];
      if (!cur) continue;
      const lat = Number(cur.lat) || 0;
      const lon = Number(cur.lon !== undefined ? cur.lon : cur.lng) || 0;
      const zoom = Number(cur.compZoom !== undefined ? cur.compZoom : cur.zoom) || 0;
      const pitch = Number(cur.pitch) || 0;
      const bearing = Number(cur.bearing) || 0;
      if (Math.abs(lat - firstLat) > 0.0005 ||
          Math.abs(lon - firstLon) > 0.0005 ||
          Math.abs(zoom - firstZoom) > 0.02 ||
          Math.abs(pitch - firstPitch) > 0.5 ||
          Math.abs(bearing - firstBearing) > 0.5) {
        return true;
      }
    }
    return false;
  }

  /**
   * Samples a bounded set of evenly distributed indices along the trajectory.
   * Gives smooth coverage across animated timelines, capped at maxSamples (default 24).
   */
  sampleTrajectoryIndices(trajectory, maxSamples = 24) {
    const frames = this._normalizeTrajectoryFrames(trajectory);
    if (frames.length === 0) return [];
    if (frames.length === 1) return [0];
    const total = frames.length;
    const targetCount = Math.max(2, Math.min(maxSamples, total));
    const indices = [];
    const step = (total - 1) / (targetCount - 1);
    for (let i = 0; i < targetCount; i++) {
      const idx = Math.min(total - 1, Math.round(i * step));
      if (!indices.includes(idx)) {
        indices.push(idx);
      }
    }
    return indices;
  }

  /**
   * Assembles an array of frame canvases or images into a single horizontal filmstrip sprite sheet.
   */
  async createFilmstrip(frames, filePath, options = {}) {
    const fs = require('fs');
    const path = require('path');
    const resolved = this._validatePath(filePath, path);
    if (!Array.isArray(frames) || frames.length === 0) {
      throw this._error('FILMSTRIP_FRAMES_EMPTY', 'No frames provided for filmstrip assembly.');
    }

    const frameWidth = Math.max(80, Math.min(640, Number(options.frameWidth) || 240));
    const frameHeight = Math.max(45, Math.min(480, Number(options.frameHeight) || 135));
    const totalWidth = frameWidth * frames.length;

    const canvas = document.createElement('canvas');
    canvas.width = totalWidth;
    canvas.height = frameHeight;
    try {
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) throw this._error('THUMBNAIL_CANVAS_UNAVAILABLE', 'Filmstrip canvas unavailable.');

      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';

      for (let i = 0; i < frames.length; i++) {
        const frame = frames[i];
        context.drawImage(frame, i * frameWidth, 0, frameWidth, frameHeight);
      }

      let dataUrl = '';
      try {
        dataUrl = canvas.toDataURL('image/png');
      } catch (error) {
        throw this._error('FILMSTRIP_EXPORT_FAILED', 'Filmstrip could not be encoded: ' + error.message);
      }

      const output = Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ''), 'base64');
      if (!output.length || output.length > 16777216) {
        throw this._error('THUMBNAIL_OUTPUT_INVALID', 'Filmstrip is invalid or exceeds 16 MB.');
      }

      this.inspectPng(output);
      await this._replaceAtomically(fs, resolved, output);
      const stat = await fs.promises.stat(resolved);

      return {
        path: resolved,
        frameCount: frames.length,
        frameWidth,
        frameHeight,
        totalWidth,
        bytes: stat.size,
        revision: Number(stat.mtimeMs)
      };
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  /**
   * Captures a single cropped composition-aspect offscreen canvas from sourceCanvas.
   */
  captureFrameCanvas(sourceCanvas, options = {}) {
    if (!sourceCanvas || !sourceCanvas.width || !sourceCanvas.height) return null;
    const bufX = Math.max(1, Number(options.bufferX) || (
      sourceCanvas.clientWidth > 0 && Number(options.viewportWidth) > 0 && sourceCanvas.clientWidth > Number(options.viewportWidth) * 1.05
        ? (sourceCanvas.clientWidth / Number(options.viewportWidth))
        : 1
    ));
    const bufY = Math.max(1, Number(options.bufferY) || (
      sourceCanvas.clientHeight > 0 && Number(options.viewportHeight) > 0 && sourceCanvas.clientHeight > Number(options.viewportHeight) * 1.05
        ? (sourceCanvas.clientHeight / Number(options.viewportHeight))
        : 1
    ));
    const logicalWidth = Math.max(1, Number(options.viewportWidth) || (sourceCanvas.clientWidth ? sourceCanvas.clientWidth / bufX : 0) || sourceCanvas.width);
    const logicalHeight = Math.max(1, Number(options.viewportHeight) || (sourceCanvas.clientHeight ? sourceCanvas.clientHeight / bufY : 0) || sourceCanvas.height);
    const frameWidth = Math.max(1, Math.min(logicalWidth, Number(options.frameWidth) || logicalWidth));
    const frameHeight = Math.max(1, Math.min(logicalHeight, Number(options.frameHeight) || logicalHeight));
    const pixelScaleX = sourceCanvas.width / (logicalWidth * bufX);
    const pixelScaleY = sourceCanvas.height / (logicalHeight * bufY);
    const sourceWidth = Math.max(1, Math.min(sourceCanvas.width, frameWidth * pixelScaleX));
    const sourceHeight = Math.max(1, Math.min(sourceCanvas.height, frameHeight * pixelScaleY));
    const sourceX = Math.max(0, (sourceCanvas.width - sourceWidth) / 2);
    const sourceY = Math.max(0, (sourceCanvas.height - sourceHeight) / 2);
    const outW = Math.max(160, Math.min(640, Number(options.outWidth) || 480));
    const aspect = (frameWidth && frameHeight) ? (frameWidth / frameHeight) : (16 / 9);
    const outH = Math.max(90, Math.round(outW / (aspect > 0 ? aspect : (16 / 9))));
    const frameCanvas = document.createElement('canvas');
    frameCanvas.width = outW;
    frameCanvas.height = outH;
    const ctx = frameCanvas.getContext('2d', { alpha: false });
    if (ctx) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(sourceCanvas, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, outW, outH);
    }
    return frameCanvas;
  }

  /**
   * Captures real multi-frame animation sequence directly from the live OpenGeo preview
   * along an After Effects camera trajectory, restoring the user's original camera cleanly.
   */
  async captureTrajectoryFrames(app, trajectory, options = {}) {
    if (!app || !app.session || !app.mapRenderer || !app.mapRenderer.canvas) return [];
    const frames = this._normalizeTrajectoryFrames(trajectory);
    const sampleIndices = this.sampleTrajectoryIndices(frames, options.maxFrames || 24);
    if (sampleIndices.length < 2) return [];
    const sourceCanvas = app.mapRenderer.canvas;
    const vp = app.viewport;
    const prevCam = {
      lat: vp ? vp.centerLat : 0,
      lng: vp ? vp.centerLng : 0,
      compZoom: (app.mapState && typeof app.mapState.getCompZoom === 'function')
        ? app.mapState.getCompZoom()
        : (app.mapState && Number.isFinite(app.mapState.compZoom) ? app.mapState.compZoom : (vp ? vp.zoom : 2)),
      pitch: (app.mapState && typeof app.mapState.getPitch === 'function') ? app.mapState.getPitch() : 0,
      bearing: (app.mapState && typeof app.mapState.getBearing === 'function') ? app.mapState.getBearing() : 0
    };
    const settleMs = Math.max(8, Math.min(220, Number(options.settleMs) || 65));
    const applyCam = (cam) => {
      const run = () => {
        if (app.syncEngine) app.syncEngine.isApplyingAeState = true;
        try {
          app.session.setCamera({
            lat: Number(cam.lat) || 0,
            lng: Number(cam.lon !== undefined ? cam.lon : cam.lng) || 0,
            compZoom: Number(cam.compZoom !== undefined ? cam.compZoom : cam.zoom) || 2,
            pitch: Math.max(0, Math.min(45, Number(cam.pitch) || 0)),
            bearing: Number(cam.bearing) || 0
          }, { origin: 'ae' });
        } finally {
          if (app.syncEngine) app.syncEngine.isApplyingAeState = false;
        }
      };
      if (app.coordinator && typeof app.coordinator.withViewportSuppressed === 'function') {
        app.coordinator.withViewportSuppressed(run);
      } else {
        run();
      }
    };
    const renderLiveFrame = () => {
      if (app.previewController && typeof app.previewController.render === 'function') {
        app.previewController.render();
      } else if (typeof app.mapRenderer.render === 'function') {
        const tiles = app.tileManager && typeof app.tileManager.getTilesForRender === 'function'
          ? app.tileManager.getTilesForRender() : [];
        const overlays = [app.geoJSONLayer, app.featureOverlayLayer, app.countryHighlightLayer, app.markerLayer].filter(Boolean);
        app.mapRenderer.render(tiles, overlays);
      }
    };
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const frameCanvases = [];
    try {
      for (let i = 0; i < sampleIndices.length; i++) {
        const cam = frames[sampleIndices[i]];
        if (!cam) continue;
        applyCam(cam);
        if (app.previewController && typeof app.previewController.triggerTileUpdate === 'function') {
          app.previewController.triggerTileUpdate();
        }
        await wait(settleMs);
        renderLiveFrame();
        const frame = this.captureFrameCanvas(sourceCanvas, options);
        if (frame) frameCanvases.push(frame);
        if (typeof options.onProgress === 'function') {
          options.onProgress(i + 1, sampleIndices.length);
        }
      }
    } finally {
      applyCam(prevCam);
      if (app.previewController && typeof app.previewController.triggerTileUpdate === 'function') {
        app.previewController.triggerTileUpdate();
      }
      renderLiveFrame();
    }
    return frameCanvases;
  }

  /**
   * Generates a vivid, seamless multi-frame Ken Burns cinematic motion sequence
   * from a static source canvas so hover preview always feels alive and fluid.
   */
  generateCinematicFrames(sourceCanvas, frameCount = 18, options = {}) {
    if (!sourceCanvas || !sourceCanvas.width || !sourceCanvas.height) return [];
    const bufX = Math.max(1, Number(options.bufferX) || (
      sourceCanvas.clientWidth > 0 && Number(options.viewportWidth) > 0 && sourceCanvas.clientWidth > Number(options.viewportWidth) * 1.05
        ? (sourceCanvas.clientWidth / Number(options.viewportWidth))
        : 1
    ));
    const bufY = Math.max(1, Number(options.bufferY) || (
      sourceCanvas.clientHeight > 0 && Number(options.viewportHeight) > 0 && sourceCanvas.clientHeight > Number(options.viewportHeight) * 1.05
        ? (sourceCanvas.clientHeight / Number(options.viewportHeight))
        : 1
    ));
    const logicalWidth = Math.max(1, Number(options.viewportWidth) || (sourceCanvas.clientWidth ? sourceCanvas.clientWidth / bufX : 0) || sourceCanvas.width);
    const logicalHeight = Math.max(1, Number(options.viewportHeight) || (sourceCanvas.clientHeight ? sourceCanvas.clientHeight / bufY : 0) || sourceCanvas.height);
    const frameWidth = Math.max(1, Math.min(logicalWidth, Number(options.frameWidth) || logicalWidth));
    const frameHeight = Math.max(1, Math.min(logicalHeight, Number(options.frameHeight) || logicalHeight));
    const pixelScaleX = sourceCanvas.width / (logicalWidth * bufX);
    const pixelScaleY = sourceCanvas.height / (logicalHeight * bufY);
    const sourceWidth = Math.max(1, Math.min(sourceCanvas.width, frameWidth * pixelScaleX));
    const sourceHeight = Math.max(1, Math.min(sourceCanvas.height, frameHeight * pixelScaleY));
    const sourceX = Math.max(0, (sourceCanvas.width - sourceWidth) / 2);
    const sourceY = Math.max(0, (sourceCanvas.height - sourceHeight) / 2);

    const outW = Math.max(160, Math.min(640, Number(options.outWidth) || 480));
    const aspect = (frameWidth && frameHeight) ? (frameWidth / frameHeight) : (16 / 9);
    const outH = Math.max(90, Math.round(outW / (aspect > 0 ? aspect : (16 / 9))));

    const frames = [];
    const count = Math.max(4, Math.min(24, frameCount));

    for (let i = 0; i < count; i++) {
      const progress = count > 1 ? i / (count - 1) : 0;
      // Seamless cosine ease-in-out Ken Burns push-in + gentle orbital drift
      const wave = 0.5 - 0.5 * Math.cos(progress * Math.PI * 2);
      const zoomFactor = 1 + 0.14 * wave;
      const cropW = Math.max(1, sourceWidth / zoomFactor);
      const cropH = Math.max(1, sourceHeight / zoomFactor);
      const centerX = sourceX + sourceWidth / 2 + Math.sin(progress * Math.PI * 2) * (sourceWidth * 0.055);
      const centerY = sourceY + sourceHeight / 2 + Math.sin(progress * Math.PI * 4) * (sourceHeight * 0.022);
      const cropX = Math.max(0, Math.min(sourceCanvas.width - cropW, centerX - cropW / 2));
      const cropY = Math.max(0, Math.min(sourceCanvas.height - cropH, centerY - cropH / 2));

      const frameCanvas = document.createElement('canvas');
      frameCanvas.width = outW;
      frameCanvas.height = outH;
      const ctx = frameCanvas.getContext('2d', { alpha: false });
      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(sourceCanvas, cropX, cropY, cropW, cropH, 0, 0, outW, outH);
      }
      frames.push(frameCanvas);
    }
    return frames;
  }

  /**
   * Renders a real map frame for a given camera position using downloaded tile assets.
   */
  async renderFrameFromTiles(camera, assets, width, height, options = {}) {
    const fs = require('fs');
    const tileSize = Number(options.tileSize) || 256;
    const zoom = Number(camera && camera.zoom) || 2;
    const lat = Number(camera && camera.lat) || 0;
    const lng = Number(camera && (camera.lon !== undefined ? camera.lon : camera.lng)) || 0;

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(80, Math.round(width) || 480);
    canvas.height = Math.max(45, Math.round(height) || 270);
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return canvas;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // Draw base fallback from sourceCanvas if available
    if (options.sourceCanvas && options.sourceCanvas.width) {
      ctx.drawImage(options.sourceCanvas, 0, 0, canvas.width, canvas.height);
    } else {
      ctx.fillStyle = '#10171e';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    if (!Array.isArray(assets) || assets.length === 0) return canvas;

    const planner = typeof CoveragePlanner !== 'undefined' ? CoveragePlanner :
      (typeof window !== 'undefined' ? window.CoveragePlanner : null);
    if (!planner || typeof planner.planViewport !== 'function') return canvas;

    // Fast lookup for tile files (wrapped by zoom world count)
    const tileMap = new Map();
    const availableZoomSet = new Set();
    for (const a of assets) {
      if (a && a.filePath && Number.isFinite(Number(a.z)) && Number.isFinite(Number(a.x)) && Number.isFinite(Number(a.y))) {
        const az = Math.max(0, Math.round(Number(a.z)));
        const worldTiles = Math.pow(2, az);
        const ax = ((Math.round(Number(a.x)) % worldTiles) + worldTiles) % worldTiles;
        const ay = Math.round(Number(a.y));
        tileMap.set(`${az}_${ax}_${ay}`, a.filePath);
        availableZoomSet.add(az);
      }
    }

    const refWidth = Math.max(canvas.width, Number(options.compWidth) || canvas.width);
    let effectiveZoom = Math.max(0, zoom + Math.log2(canvas.width / refWidth));
    const availableZooms = Array.from(availableZoomSet).sort((a, b) => a - b);
    if (availableZooms.length > 0) {
      const targetIntZoom = Math.floor(effectiveZoom);
      let hasNearZoom = false;
      for (let d = 0; d <= 3; d++) {
        if (availableZoomSet.has(targetIntZoom - d)) {
          hasNearZoom = true;
          break;
        }
      }
      if (!hasNearZoom) {
        let bestZoom = availableZooms[0];
        let foundLowerOrEqual = false;
        for (let zi = 0; zi < availableZooms.length; zi++) {
          if (availableZooms[zi] <= effectiveZoom) {
            bestZoom = availableZooms[zi];
            foundLowerOrEqual = true;
          }
        }
        if (!foundLowerOrEqual) bestZoom = availableZooms[0];
        effectiveZoom = bestZoom;
      }
    }

    let tilesDrawn = 0;
    try {
      const planned = planner.planViewport({
        centerLat: lat,
        centerLng: lng,
        zoom: effectiveZoom,
        width: canvas.width,
        height: canvas.height,
        tileSize
      });

      const loadedImages = options.imageCache || new Map();
      for (const t of planned) {
        const tz = Math.max(0, Math.round(t.z));
        const worldTiles = Math.pow(2, tz);
        const wx = ((Math.round(t.x) % worldTiles) + worldTiles) % worldTiles;
        const wy = Math.round(t.y);
        let filePath = tileMap.get(`${tz}_${wx}_${wy}`);
        let ancestorDepth = 0;
        if (!filePath) {
          for (let d = 1; d <= 3 && tz - d >= 0; d++) {
            const factor = Math.pow(2, d);
            const candidate = tileMap.get(`${tz - d}_${Math.floor(wx / factor)}_${Math.floor(wy / factor)}`);
            if (candidate) {
              filePath = candidate;
              ancestorDepth = d;
              break;
            }
          }
        }
        if (filePath) {
          try {
            let img = loadedImages.get(filePath);
            if (!img) {
              const buf = await fs.promises.readFile(filePath);
              const mime = /\.jpe?g$/i.test(filePath) ? 'image/jpeg' : 'image/png';
              const dataUrl = `data:${mime};base64,` + buf.toString('base64');
              img = await this._loadImage(dataUrl);
              loadedImages.set(filePath, img);
            }
            if (ancestorDepth > 0) {
              const factor = Math.pow(2, ancestorDepth);
              const imgW = img.naturalWidth || img.width || tileSize;
              const imgH = img.naturalHeight || img.height || tileSize;
              const subW = imgW / factor;
              const subH = imgH / factor;
              const sx = (wx % factor) * subW;
              const sy = (wy % factor) * subH;
              ctx.drawImage(img, sx, sy, subW, subH, t.screenX, t.screenY, t.drawSize, t.drawSize);
            } else {
              ctx.drawImage(img, t.screenX, t.screenY, t.drawSize, t.drawSize);
            }
            tilesDrawn++;
          } catch (tileDrawErr) {
            /* tile decode or draw error fallback */
          }
        }
      }
    } catch (frameRenderErr) {
      /* canvas rendering fallback */
    }

    canvas._tilesDrawn = tilesDrawn;
    return canvas;
  }

  /**
   * Saves an array of frame canvases as a sequence of distinct, high-quality PNG images.
   * e.g. thumb_[docId]_0.png, thumb_[docId]_1.png, ..., thumb_[docId]_[N-1].png
   */
  async savePngSequence(frames, basePathPattern) {
    const fs = require('fs');
    const path = require('path');
    if (!Array.isArray(frames) || frames.length === 0) return [];
    const saved = [];
    for (let i = 0; i < frames.length; i++) {
      const targetPath = basePathPattern.replace('%d', String(i));
      const resolved = this._validatePath(targetPath, path);
      const canvas = frames[i];
      let dataUrl = '';
      try {
        dataUrl = canvas.toDataURL('image/png');
      } catch (err) {
        continue;
      }
      const output = Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ''), 'base64');
      if (!output.length) continue;
      this.inspectPng(output);
      await this._replaceAtomically(fs, resolved, output);
      const stat = await fs.promises.stat(resolved);
      saved.push({
        index: i,
        path: resolved,
        width: canvas.width,
        height: canvas.height,
        bytes: stat.size,
        revision: Number(stat.mtimeMs)
      });
    }
    // Prune stale leftover frames when a shorter sequence replaces a longer one
    for (let staleIdx = frames.length; staleIdx < 60; staleIdx++) {
      try {
        const stalePath = this._validatePath(basePathPattern.replace('%d', String(staleIdx)), path);
        await fs.promises.unlink(stalePath);
      } catch (staleErr) {
        if (staleErr && staleErr.code === 'ENOENT') break;
      }
    }
    return saved;
  }

  _error(code, message) {
    const error = new Error(message);
    error.code = code;
    return error;
  }
}

if (typeof module !== 'undefined' && module.exports) module.exports = ThumbnailProcessor;

if (typeof window !== 'undefined') window.ThumbnailProcessor = ThumbnailProcessor;
