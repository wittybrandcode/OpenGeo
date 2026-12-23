/**
 * OpenGeo — PixelWaveBackdrop (Ring 0: 00-platform-kernel)
 *
 * Ultra-lightweight procedural fBm wave & shimmer 2D canvas animation rendered
 * as luminous OpenGeo Emerald animated squares across an embedded 144×72 world
 * land bitmask (~1.3 KB raw, ZERO runtime file I/O, 0% CPU when hidden).
 */
(function () {
  'use strict';

  const WORLD_MASK_W = 144;
  const WORLD_MASK_H = 72;
  const WORLD_MASK_B64 =
    'AAAAAh/D//8AD0AAAAOAAAAAAAAAER/f//8ADwAAAADAAAAAAAAAEEOf//4ABgAAAAAAAAAAAAAAwAcP//+AAgAAAABAAAAAAAABir+P//6AAAAAMAB4AAAAAAAA7JIA//8AAAABwAf8AcAAAAAAEH8Af/8AAAABAB/4AZAAAAADgCAAP/4AAAACAB/wAAAAAAADgK+AP/oAAAAGCP/ecAAAAAADfIvAP/wAAAAEGX//8PAAgEAAfGfwP/4AAAAEHf//9/gAAfgAfmd4P/wAAHABG/////8AA/+/mvq4D/wAAf4Q2f//////w///xnp8H+AAAf8v+///////4f////4eH8AAB/s/////////J/////A6HwHAB7z/////////AP////8cHwGAB3/////////+A////+AIDgAAHv////////+/A////8BwBgAAPn////////x4AdD//8BwAAAAPj///////+SAAGBf/+B+AAAABz///////wGAAIAf//h+AAACFP///////gOAAAAP//7/gAANA////////wMAAAAH//5/wAALv////////4AAAAAH////AAACf////////0AAAAAB///84AAD/////////wAAAAAD///9AAAA//Xn/////gAAAAAD///wAAAB6+Dv/////EAAAAAD///gAAAPhORz////8AAAAAAB///AAAAPEp/z///+IIAAAAAB///AAAAA8Af/////EQAAAAAAf/+AAAAH8AP/////BAAAAAAAX/4AAAAP/u//////gAAAAAAAP4EAAAAf///v////gAAAAAAAH4AAAAA///363///AAAAAAAAA4MAAAB///7/D/f4AAAAAAAAA4gQAAB///7+B8PAAAAAAAAAAPgAAAB///94B4HggAAAAAAAAA4AAAB////gAwHwAAAAAAAAAAI/AAA////wAwEgQAAAAAAAAAB/gAAf///wAIQAIAAAAAAAAAB/8AAAD//gAACGAAAAAAAAAAD/8AAAD/+AAACOwAAAAAAAAAD//AAAD/8AAADugQAAAAAAAAD//8AAB/8AAAAAAfgAAAAAAAB//8AAB/8AAAADoIAAAAAAAAB//4AAA/8AAAAABAAAAAAAAAA//wAAB/8QAAAAPEAAAAAAAAAP/wAAB/4wAAAAf8AAAAAAAAAP/wAAB/wgAAAD//AAAAAAAAAP+AAAA/xgAAAH//gAAAAAAAAP+AAAA/gAAAAD//gAAAAAAAAf8AAAAfAAAAAD//gAAAAAAAAf4AAAAeAAAAADw/gAAAAAAAAfgAAAAAAAAAAAAfAEAAAAAAAfgAAAAAAAAAAAAPACAAAAAAAeAAAAAAAAAAAAAAACAAAAAAAeAAAAAAAAAAAAACAIAAAAAAAcAAAAAAAAAAAAAAAQAAAAAAA8AAAAAAAAAAAAAAAAAAAAAAA4AAAAAAAAAAAAAAAAAAAAAAAwgAAAAAAAAAAAAAAAAAAAAAAYAAAAAAAAAAAAAAAAAAAAAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAADAAAAAAAAAAAAAAAAAAAAAAADAAAAAAAEAABMAAAAAAAAAAAMAAAAAAAPAD///8AA';

  let cachedLandMask = null;

  function decodeBase64Bytes(b64) {
    if (typeof atob === 'function') {
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    if (typeof Buffer !== 'undefined') {
      return new Uint8Array(Buffer.from(b64, 'base64'));
    }
    return null;
  }

  function getWorldLandMask() {
    if (cachedLandMask) return cachedLandMask;
    const bytes = decodeBase64Bytes(WORLD_MASK_B64);
    if (!bytes) return null;
    const total = WORLD_MASK_W * WORLD_MASK_H;
    const mask = new Uint8Array(total);
    for (let i = 0; i < total; i++) {
      const byteIdx = i >> 3;
      if (byteIdx >= bytes.length) break;
      mask[i] = (bytes[byteIdx] & (1 << (7 - (i & 7)))) ? 1 : 0;
    }
    cachedLandMask = mask;
    return mask;
  }

  const DEFAULT_OPTIONS = Object.freeze({
    angle: -90,
    colors: ['#065F46', '#10B981', '#34D399', '#A7F3D0'],
    contrast: 1.25,
    gap: 2,
    glow: 0,
    intensity: 0.90,
    levels: 8,
    scale: 1,
    seed: 0,
    shimmer: 0.42,
    size: 6,
    speed: 0.55,
    opacity: 1,
    shape: 'square',
    worldMask: true
  });

  function clamp01(v) {
    return v <= 0 ? 0 : (v >= 1 ? 1 : v);
  }

  function parseHexColor(hex) {
    const cleaned = String(hex || '').trim().replace(/^#/, '');
    if (cleaned.length === 3) {
      return {
        r: parseInt(cleaned[0] + cleaned[0], 16),
        g: parseInt(cleaned[1] + cleaned[1], 16),
        b: parseInt(cleaned[2] + cleaned[2], 16)
      };
    }
    if (cleaned.length >= 6) {
      return {
        r: parseInt(cleaned.slice(0, 2), 16),
        g: parseInt(cleaned.slice(2, 4), 16),
        b: parseInt(cleaned.slice(4, 6), 16)
      };
    }
    return { r: 16, g: 185, b: 129 };
  }

  function sampleColorRamp(palette, t) {
    if (!palette.length) return { r: 16, g: 185, b: 129 };
    if (palette.length === 1) return palette[0];
    const scaled = clamp01(t) * (palette.length - 1);
    const idx = Math.min(Math.floor(scaled), palette.length - 2);
    const frac = scaled - idx;
    const a = palette[idx];
    const b = palette[idx + 1];
    return {
      r: Math.round(a.r + (b.r - a.r) * frac),
      g: Math.round(a.g + (b.g - a.g) * frac),
      b: Math.round(a.b + (b.b - a.b) * frac)
    };
  }

  function hash2D(ix, iy, seed) {
    let n =
      Math.imul(ix, 374761393) +
      Math.imul(iy, 668265263) +
      Math.imul(seed | 0, 1442695041);
    n = (n ^ (n >>> 13)) >>> 0;
    n = Math.imul(n, 1274126177) >>> 0;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }

  function fade(t) {
    return t * t * (3 - 2 * t);
  }

  function valueNoise2D(x, y, seed) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = fade(x - ix);
    const fy = fade(y - iy);
    const n00 = hash2D(ix, iy, seed);
    const n10 = hash2D(ix + 1, iy, seed);
    const n01 = hash2D(ix, iy + 1, seed);
    const n11 = hash2D(ix + 1, iy + 1, seed);
    const nx0 = n00 + (n10 - n00) * fx;
    const nx1 = n01 + (n11 - n01) * fx;
    return nx0 + (nx1 - nx0) * fy;
  }

  function fbmWave2D(x, y, seed) {
    const n1 = valueNoise2D(x, y, seed);
    const n2 = valueNoise2D(x * 2.03 + 11.7, y * 2.03 - 7.3, seed + 17);
    return n1 * 0.68 + n2 * 0.32;
  }

  class PixelWaveBackdrop {
    constructor(canvasEl, options = {}) {
      this.canvas = canvasEl || null;
      this.options = Object.assign({}, DEFAULT_OPTIONS, options || {});
      this.options.colors = Array.isArray(this.options.colors) && this.options.colors.length
        ? this.options.colors.slice()
        : DEFAULT_OPTIONS.colors.slice();
      this._ctx = null;
      this._running = false;
      this._rafId = 0;
      this._resizeObserver = null;
      this._isVisible = true;
      this._lastDraw = 0;
      this._startPerf = 0;
      this._width = 0;
      this._height = 0;
      this._cols = 0;
      this._rows = 0;
      this._offsetX = 0;
      this._offsetY = 0;
      this._mapRect = { x: 0, y: 0, w: 0, h: 0 };
      this._hoverPt = null;
      this._landMask = this.options.worldMask !== false ? getWorldLandMask() : null;
      this._bucketCount = Math.max(2, Math.min(16, Math.round(this.options.levels)));
      this._bucketCoords = Array.from({ length: this._bucketCount }, () => []);
      this._oceanStyles = ['rgba(20, 34, 30, 0.52)', 'rgba(16, 185, 129, 0.11)'];
      this._oceanCoords = [[], []];
      this._hoverCells = [];
      const ramp = this.options.colors.map(parseHexColor);
      this._fillStyles = Array.from({ length: this._bucketCount }, (_, i) => {
        const t = i / (this._bucketCount - 1);
        const c = sampleColorRamp(ramp, t);
        const a = clamp01((0.34 + t * 0.66) * this.options.intensity * this.options.opacity);
        return `rgba(${c.r}, ${c.g}, ${c.b}, ${a.toFixed(3)})`;
      });
      const radians = (this.options.angle * Math.PI) / 180;
      this._cosAngle = Math.cos(radians);
      this._sinAngle = Math.sin(radians);
      this._cellSize = Math.max(4, this.options.size);
      this._step = this._cellSize + Math.max(0, this.options.gap);
      this._radius = this.options.shape === 'round' ? this._cellSize * 0.42 : this._cellSize;
      this._onVisibility = () => {
        this._isVisible = typeof document === 'undefined' ? true : !document.hidden;
      };
    }

    _resize() {
      if (!this.canvas || !this._ctx) return;
      const rect = typeof this.canvas.getBoundingClientRect === 'function'
        ? this.canvas.getBoundingClientRect()
        : { width: this.canvas.width || 640, height: this.canvas.height || 480 };
      const dpr = Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 2);
      this._width = Math.max(1, Math.floor(rect.width || 640));
      this._height = Math.max(1, Math.floor(rect.height || 480));
      this.canvas.width = Math.floor(this._width * dpr);
      this.canvas.height = Math.floor(this._height * dpr);
      if (typeof this._ctx.setTransform === 'function') {
        this._ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      this._cols = Math.max(1, Math.ceil(this._width / this._step));
      this._rows = Math.max(1, Math.ceil(this._height / this._step));
      this._offsetX = (this._width - (this._cols - 1) * this._step) * 0.5;
      this._offsetY = (this._height - (this._rows - 1) * this._step) * 0.5;
      const mapW = Math.min(this._width * 0.96, this._height * 0.92 * 2);
      const mapH = mapW * 0.5;
      this._mapRect = {
        x: (this._width - mapW) * 0.5,
        y: (this._height - mapH) * 0.5,
        w: mapW,
        h: mapH
      };
    }

    setHoverPoint(x, y) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        this._hoverPt = null;
        return;
      }
      this._hoverPt = { x, y };
    }

    clearHoverPoint() {
      this._hoverPt = null;
    }

    clientPointToWorld(clientX, clientY) {
      if (!this.canvas || typeof this.canvas.getBoundingClientRect !== 'function') return null;
      const rect = this.canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const mr = this._mapRect;
      if (!mr || mr.w <= 0 || mr.h <= 0) return null;
      if (x < mr.x || x >= mr.x + mr.w || y < mr.y || y >= mr.y + mr.h) return null;

      const u = (x - mr.x) / mr.w;
      const v = (y - mr.y) / mr.h;
      const mx = Math.min(WORLD_MASK_W - 1, Math.max(0, Math.floor(u * WORLD_MASK_W)));
      const my = Math.min(WORLD_MASK_H - 1, Math.max(0, Math.floor(v * WORLD_MASK_H)));
      const isLand = Boolean(this._landMask && this._landMask[my * WORLD_MASK_W + mx]);

      const MAP_SIZE = 262144;
      const wx = u * MAP_SIZE;
      const wy = (0.12 + v * 0.64) * MAP_SIZE;
      const lng = u * 360 - 180;
      const n = Math.PI - (2 * Math.PI * wy) / MAP_SIZE;
      const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
      return { x, y, wx, wy, lat, lng, isLand };
    }

    drawFrame(timeSec) {
      const ctx = this._ctx;
      if (!ctx || this._width <= 0 || this._height <= 0) return;

      const opts = this.options;
      const bucketCount = this._bucketCount;
      const bucketCoords = this._bucketCoords;
      const landMask = this._landMask;
      const oceanCoords = this._oceanCoords;
      const hoverCells = this._hoverCells;
      ctx.clearRect(0, 0, this._width, this._height);
      oceanCoords[0].length = 0;
      oceanCoords[1].length = 0;
      hoverCells.length = 0;
      for (let b = 0; b < bucketCount; b++) bucketCoords[b].length = 0;

      // Centered 2:1 contain rect for the embedded world land silhouette
      const mapW = Math.min(this._width * 0.96, this._height * 0.92 * 2);
      const mapH = mapW * 0.5;
      const mapX = (this._width - mapW) * 0.5;
      const mapY = (this._height - mapH) * 0.5;
      this._mapRect = { x: mapX, y: mapY, w: mapW, h: mapH };
      const hoverPt = this._hoverPt;
      const hoverRadius = 108;
      const hoverRadiusSq = hoverRadius * hoverRadius;

      const safeScale = Math.max(0.25, opts.scale);
      const flow = timeSec * opts.speed * 0.42;
      const rows = this._rows;
      const cols = this._cols;
      const step = this._step;
      const cosAngle = this._cosAngle;
      const sinAngle = this._sinAngle;

      for (let r = 0; r < rows; r++) {
        const cy = this._offsetY + r * step;
        const inMapY = Boolean(landMask && cy >= mapY && cy < mapY + mapH);
        const my = inMapY ? Math.floor(((cy - mapY) / mapH) * WORLD_MASK_H) : -1;
        const validMy = my >= 0 && my < WORLD_MASK_H;
        const rowOffset = validMy ? my * WORLD_MASK_W : 0;
        const ny = (r / Math.max(1, rows)) * 2.8 * safeScale;

        for (let c = 0; c < cols; c++) {
          const cx = this._offsetX + c * step;
          let isLand = !landMask;
          if (landMask && validMy && cx >= mapX && cx < mapX + mapW) {
            const mx = Math.floor(((cx - mapX) / mapW) * WORLD_MASK_W);
            isLand = mx >= 0 && mx < WORLD_MASK_W && Boolean(landMask[rowOffset + mx]);
          }

          if (!isLand) {
            // Subtle breathing dark matrix across ocean & outer canvas (cheap — zero fBm calls)
            const wave = Math.sin((c * 0.14 + r * 0.11) - flow * 2.1 + hash2D(c, r, opts.seed + 31) * 2.4);
            oceanCoords[wave > 0.62 ? 1 : 0].push(cx, cy);
            continue;
          }

          const nx = (c / Math.max(1, cols)) * 4.2 * safeScale;
          const sx = nx + cosAngle * flow;
          const sy = ny + sinAngle * flow;

          const warp = fbmWave2D(sx * 0.72 + 3.1, sy * 0.72 - 1.9, opts.seed);
          const primary = fbmWave2D(sx + warp * 0.95, sy + warp * 0.95, opts.seed + 53);
          const waveBand =
            0.5 +
            0.5 *
              Math.sin((nx * cosAngle + ny * sinAngle) * 1.45 - flow * 1.15 + warp * 3.2);

          let value = primary * 0.65 + waveBand * 0.35;

          if (opts.shimmer > 0) {
            const phase = hash2D(c, r, opts.seed + 97) * Math.PI * 2;
            const sparkle = 0.5 + 0.5 * Math.sin(timeSec * (1.2 + opts.speed * 1.4) + phase);
            value += (sparkle - 0.5) * opts.shimmer * 0.32;
          }

          value = clamp01((value - 0.5) * opts.contrast + 0.5);
          // Keep full world silhouette softly visible while bright squares ripple across land
          const lit = landMask ? clamp01(0.22 + value * 0.78) : value;
          if (!landMask && lit < 0.24) continue;

          if (hoverPt && landMask) {
            const dx = cx - hoverPt.x;
            const dy = cy - hoverPt.y;
            const distSq = dx * dx + dy * dy;
            if (distSq < hoverRadiusSq) {
              const dist = Math.sqrt(distSq);
              const prox = 1 - dist / hoverRadius;
              const ripple = 0.5 + 0.5 * Math.sin(dist * 0.16 - timeSec * 9.5 + hash2D(c, r, opts.seed + 71) * 3.1);
              const push = (prox * prox) * (3.2 + ripple * 4.4);
              const nxDir = dist > 0.001 ? dx / dist : 0;
              const nyDir = dist > 0.001 ? dy / dist : 0;
              const hx = cx + nxDir * push + Math.sin(timeSec * 12 + c * 1.7) * prox * 1.6;
              const hy = cy + nyDir * push + Math.cos(timeSec * 11 + r * 1.9) * prox * 1.6;
              const sizePx = this._radius * (1 + prox * 0.45 + ripple * prox * 0.25);
              hoverCells.push(hx, hy, sizePx, clamp01(prox * 0.65 + ripple * 0.45));
              continue;
            }
          }
          const normalized = landMask ? lit : clamp01((lit - 0.24) / 0.76);
          const bucket = Math.min(bucketCount - 1, Math.floor(normalized * bucketCount));
          bucketCoords[bucket].push(cx, cy);
        }
      }

      if (typeof ctx.shadowBlur === 'number' || ctx.shadowBlur === undefined) {
        ctx.shadowBlur = opts.glow > 0 ? opts.glow : 0;
        if (opts.glow > 0) ctx.shadowColor = opts.colors[opts.colors.length - 1] || '#34D399';
      }

      const radius = this._radius;
      const half = radius * 0.5;
      // Draw subtle ocean/background square matrix first
      for (let o = 0; o < oceanCoords.length; o++) {
        const coords = oceanCoords[o];
        if (!coords.length) continue;
        ctx.fillStyle = this._oceanStyles[o];
        ctx.beginPath();
        if (opts.shape === 'round') {
          for (let i = 0; i < coords.length; i += 2) {
            const ox = coords[i];
            const oy = coords[i + 1];
            ctx.moveTo(ox + radius, oy);
            ctx.arc(ox, oy, radius, 0, Math.PI * 2);
          }
        } else {
          for (let i = 0; i < coords.length; i += 2) {
            ctx.rect(coords[i] - half, coords[i + 1] - half, radius, radius);
          }
        }
        ctx.fill();
      }
      // Draw luminous animated world-map squares on top
      for (let b = 0; b < bucketCount; b++) {
        const coords = bucketCoords[b];
        if (!coords.length) continue;
        ctx.fillStyle = this._fillStyles[b];
        ctx.beginPath();
        if (opts.shape === 'round') {
          for (let i = 0; i < coords.length; i += 2) {
            const cx = coords[i];
            const cy = coords[i + 1];
            ctx.moveTo(cx + radius, cy);
            ctx.arc(cx, cy, radius, 0, Math.PI * 2);
          }
        } else {
          for (let i = 0; i < coords.length; i += 2) {
            ctx.rect(coords[i] - half, coords[i + 1] - half, radius, radius);
          }
        }
        ctx.fill();
      }

      // Ultra-fast zero-blur 3-layer bloom pass for hovered land cells
      if (hoverCells.length) {
        // Pass A: soft outer emerald halo (no software Gaussian blur!)
        ctx.fillStyle = 'rgba(16, 185, 129, 0.24)';
        ctx.beginPath();
        for (let i = 0; i < hoverCells.length; i += 4) {
          const s = hoverCells[i + 2] + 6;
          const hs = s * 0.5;
          ctx.rect(hoverCells[i] - hs, hoverCells[i + 1] - hs, s, s);
        }
        ctx.fill();

        // Pass B: vivid bright emerald body
        ctx.fillStyle = '#34D399';
        ctx.beginPath();
        for (let i = 0; i < hoverCells.length; i += 4) {
          const s = hoverCells[i + 2] + 1.5;
          const hs = s * 0.5;
          ctx.rect(hoverCells[i] - hs, hoverCells[i + 1] - hs, s, s);
        }
        ctx.fill();

        // Pass C: hot luminous white-emerald core
        ctx.fillStyle = '#ECFDF5';
        ctx.beginPath();
        for (let i = 0; i < hoverCells.length; i += 4) {
          if (hoverCells[i + 3] <= 0.56) continue;
          const s = hoverCells[i + 2];
          const hs = s * 0.5;
          ctx.rect(hoverCells[i] - hs, hoverCells[i + 1] - hs, s, s);
        }
        ctx.fill();
      }

      // Crisp animated 0px emerald square corner bracket (fast 2-pass stroke)
      if (hoverPt && typeof ctx.stroke === 'function') {
        const pulse = 14 + Math.sin(timeSec * 6) * 2.5;
        const cLen = 5;
        const x0 = hoverPt.x - pulse;
        const x1 = hoverPt.x + pulse;
        const y0 = hoverPt.y - pulse;
        const y1 = hoverPt.y + pulse;
        ctx.beginPath();
        ctx.moveTo(x0, y0 + cLen); ctx.lineTo(x0, y0); ctx.lineTo(x0 + cLen, y0);
        ctx.moveTo(x1 - cLen, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + cLen);
        ctx.moveTo(x0, y1 - cLen); ctx.lineTo(x0, y1); ctx.lineTo(x0 + cLen, y1);
        ctx.moveTo(x1 - cLen, y1); ctx.lineTo(x1, y1); ctx.lineTo(x1, y1 - cLen);
        ctx.strokeStyle = 'rgba(16, 185, 129, 0.36)';
        ctx.lineWidth = 3.5;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(236, 253, 245, 0.94)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }

    start() {
      if (this._running || !this.canvas || typeof this.canvas.getContext !== 'function') return;
      this._ctx = this.canvas.getContext('2d');
      if (!this._ctx) return;

      this._running = true;
      this._isVisible = typeof document === 'undefined' ? true : !document.hidden;
      this._startPerf = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      this._lastDraw = 0;

      const reducedMotion = Boolean(
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      );

      this._resize();
      this.drawFrame(1.4);

      if (typeof ResizeObserver !== 'undefined') {
        this._resizeObserver = new ResizeObserver(() => {
          this._resize();
          if (reducedMotion) this.drawFrame(1.4);
        });
        this._resizeObserver.observe(this.canvas);
      }

      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        document.addEventListener('visibilitychange', this._onVisibility);
      }

      if (!reducedMotion && typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        const loop = (now) => {
          if (!this._running) return;
          if (this._isVisible && now - this._lastDraw >= 32) {
            this._lastDraw = now;
            this.drawFrame((now - this._startPerf) * 0.001 + 1.4);
          }
          this._rafId = window.requestAnimationFrame(loop);
        };
        this._rafId = window.requestAnimationFrame(loop);
      }
    }

    stop() {
      this._running = false;
      if (this._rafId && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(this._rafId);
      }
      this._rafId = 0;
      if (this._resizeObserver) {
        this._resizeObserver.disconnect();
        this._resizeObserver = null;
      }
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('visibilitychange', this._onVisibility);
      }
    }

    dispose() {
      this.stop();
      this._ctx = null;
      this.canvas = null;
    }
  }

  PixelWaveBackdrop.DEFAULT_OPTIONS = DEFAULT_OPTIONS;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = PixelWaveBackdrop;
  }
  if (typeof window !== 'undefined') {
    window.PixelWaveBackdrop = PixelWaveBackdrop;
  }
})();
