/**
 * OpenGeo — ColorHarmonyEngine (Ring 0: 00-platform-kernel)
 *
 * Pure cartographic color science utilities:
 * - RGB <-> HSL conversions & exact WCAG 2.1 relative luminance / contrast ratio
 * - Auto-fix contrast to meet AAA/AA broadcast readability
 * - Rec.709 Broadcast Safe legal luma/chroma clamping
 * - 6 deterministic harmony rules from a single Brand Seed color
 * - Instant Dark <-> Light tone inversion
 */
(function () {
  'use strict';

  function clamp(v, lo, hi) {
    const n = Number(v);
    if (!Number.isFinite(n)) return lo;
    return Math.max(lo, Math.min(hi, n));
  }

  function normalizeHex(input, fallback = '#10b981') {
    const fb = /^#[0-9a-f]{6}$/i.test(String(fallback || '')) ? String(fallback).toLowerCase() : '#10b981';
    if (typeof input !== 'string') return fb;
    let s = input.trim();
    if (!s) return fb;
    if (s[0] !== '#') s = '#' + s;
    if (/^#[0-9a-f]{3}$/i.test(s)) {
      s = '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
    }
    return /^#[0-9a-f]{6}$/i.test(s) ? s.toLowerCase() : fb;
  }

  function hexToRgb255(hex, fallback = '#10b981') {
    const clean = normalizeHex(hex, fallback).slice(1);
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16)
    ];
  }

  function rgb255ToHex(r, g, b) {
    const ch = (x) => clamp(Math.round(x), 0, 255).toString(16).padStart(2, '0');
    return '#' + ch(r) + ch(g) + ch(b);
  }

  function rgbToHsl(r255, g255, b255) {
    const r = clamp(r255, 0, 255) / 255;
    const g = clamp(g255, 0, 255) / 255;
    const b = clamp(b255, 0, 255) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    let h = 0;
    const l = (max + min) / 2;
    let s = 0;
    if (d !== 0) {
      s = d / (1 - Math.abs(2 * l - 1));
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0));
      else if (max === g) h = ((b - r) / d + 2);
      else h = ((r - g) / d + 4);
      h *= 60;
    }
    return [((h % 360) + 360) % 360, clamp(s * 100, 0, 100), clamp(l * 100, 0, 100)];
  }

  function hslToRgb(hDeg, sPct, lPct) {
    const rawH = Number(hDeg);
    const h = Number.isFinite(rawH) ? ((rawH % 360) + 360) % 360 : 0;
    const s = clamp(sPct, 0, 100) / 100;
    const l = clamp(lPct, 0, 100) / 100;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; b = 0; }
    else if (h < 120) { r = x; g = c; b = 0; }
    else if (h < 180) { r = 0; g = c; b = x; }
    else if (h < 240) { r = 0; g = x; b = c; }
    else if (h < 300) { r = x; g = 0; b = c; }
    else { r = c; g = 0; b = x; }
    return [
      Math.round((r + m) * 255),
      Math.round((g + m) * 255),
      Math.round((b + m) * 255)
    ];
  }

  function hexToHsl(hex, fallback = '#10b981') {
    const [r, g, b] = hexToRgb255(hex, fallback);
    return rgbToHsl(r, g, b);
  }

  function hslToHex(h, s, l) {
    const [r, g, b] = hslToRgb(h, s, l);
    return rgb255ToHex(r, g, b);
  }

  function relativeLuminance(hex) {
    const [r, g, b] = hexToRgb255(hex, '#000000');
    const lin = (c) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  }

  function computeContrastRatio(fgHex, bgHex) {
    const l1 = relativeLuminance(fgHex);
    const l2 = relativeLuminance(bgHex);
    const hi = Math.max(l1, l2);
    const lo = Math.min(l1, l2);
    return Number(((hi + 0.05) / (lo + 0.05)).toFixed(2));
  }

  function getWcagGrade(ratio) {
    const r = Number(ratio) || 1;
    if (r >= 7.0) return { grade: 'AAA', ok: true, label: `${r.toFixed(1)}:1 AAA` };
    if (r >= 4.5) return { grade: 'AA', ok: true, label: `${r.toFixed(1)}:1 AA` };
    if (r >= 3.0) return { grade: 'AA-L', ok: false, label: `${r.toFixed(1)}:1 LOW` };
    return { grade: 'FAIL', ok: false, label: `${r.toFixed(1)}:1 FAIL` };
  }

  function autoFixContrast(fgHex, bgHex, targetRatio = 7.0) {
    const cleanBg = normalizeHex(bgHex, '#0b0f17');
    const cleanFg = normalizeHex(fgHex, '#ffffff');
    if (computeContrastRatio(cleanFg, cleanBg) >= targetRatio) return cleanFg;
    const bgLum = relativeLuminance(cleanBg);
    const [h, s] = hexToHsl(cleanFg);
    const goLight = bgLum < 0.1791;
    let best = goLight ? '#f8fafc' : '#0f172a';
    let bestRatio = computeContrastRatio(best, cleanBg);
    for (let step = 0; step <= 20; step++) {
      const candL = goLight ? (55 + step * 2.25) : (45 - step * 2.25);
      const cand = hslToHex(h, Math.min(s, 22), clamp(candL, 0, 100));
      const r = computeContrastRatio(cand, cleanBg);
      if (r >= targetRatio) return cand;
      if (r > bestRatio) {
        bestRatio = r;
        best = cand;
      }
    }
    return best;
  }

  /**
   * Rec.709 Broadcast Safe legal IRE clamp:
   * Constrains luma channels inside [16..235] (6.3%..92.2%) and reins in illegal
   * chroma spikes (especially hot reds/magentas/cyans above 86% saturation).
   */
  function clampBroadcastSafe(hex) {
    const clean = normalizeHex(hex, '#10b981');
    const [h, s, l] = hexToHsl(clean);
    const redZone = (h <= 25 || h >= 335);
    const maxSat = redZone ? 78 : 86;
    const safeS = Math.min(s, maxSat);
    const safeL = clamp(l, 8, 90);
    const [r, g, b] = hslToRgb(h, safeS, safeL);
    return rgb255ToHex(clamp(r, 16, 235), clamp(g, 16, 235), clamp(b, 16, 235));
  }

  function clampPaletteBroadcastSafe(palette) {
    if (!palette || typeof palette !== 'object') return palette;
    const next = JSON.parse(JSON.stringify(palette));
    if (next.tokens) {
      for (const k of Object.keys(next.tokens)) {
        next.tokens[k] = clampBroadcastSafe(next.tokens[k]);
      }
      if (next.tokens.plateBg && next.tokens.plateText) {
        next.tokens.plateText = clampBroadcastSafe(autoFixContrast(next.tokens.plateText, next.tokens.plateBg, 7.0));
      }
    }
    if (Array.isArray(next.categorical)) {
      next.categorical = next.categorical.map(clampBroadcastSafe);
    }
    if (next.choropleth && Array.isArray(next.choropleth.stops)) {
      next.choropleth.stops = next.choropleth.stops.map(clampBroadcastSafe);
      if (next.choropleth.noData) next.choropleth.noData = clampBroadcastSafe(next.choropleth.noData);
    }
    return next;
  }

  const HARMONY_RULES = [
    { id: 'broadcast-contrast', label: 'Broadcast Contrast' },
    { id: 'complementary', label: 'Complementary' },
    { id: 'analogous', label: 'Analogous' },
    { id: 'triadic', label: 'Triadic' },
    { id: 'split-complementary', label: 'Split-Comp' },
    { id: 'monochromatic', label: 'Monochrome' }
  ];

  function generateFromSeed(seedHex, harmonyRule = 'broadcast-contrast', tone = 'dark') {
    const cleanSeed = normalizeHex(seedHex, '#10b981');
    const isLight = tone === 'light';
    const [rawH0, s0, l0] = hexToHsl(cleanSeed);
    const isAchromatic = s0 < 6;
    const h0 = isAchromatic ? (harmonyRule === 'monochromatic' ? 215 : 210) : rawH0;
    const baseS = (isAchromatic && harmonyRule === 'monochromatic') ? 6 : clamp(s0 < 18 ? 64 : s0, 28, 86);
    const baseL = isLight ? clamp(l0, 32, 48) : clamp(l0, 44, 62);
    const rot = (deg) => (h0 + deg + 360) % 360;

    let secH = rot(180);
    let origH = rot(-32);
    let destH = rot(150);
    let wpH = rot(45);
    let actH = secH;

    if (harmonyRule === 'analogous') {
      secH = rot(34);
      origH = rot(-28);
      destH = rot(68);
      wpH = rot(-56);
      actH = rot(34);
    } else if (harmonyRule === 'triadic') {
      secH = rot(120);
      origH = rot(0);
      destH = rot(240);
      wpH = rot(180);
      actH = rot(120);
    } else if (harmonyRule === 'split-complementary') {
      secH = rot(150);
      origH = rot(0);
      destH = rot(210);
      wpH = rot(60);
      actH = rot(150);
    } else if (harmonyRule === 'monochromatic') {
      secH = h0;
      origH = h0;
      destH = rot(12);
      wpH = rot(-12);
      actH = h0;
    } else if (harmonyRule === 'broadcast-contrast') {
      secH = rot(155);
      origH = rot(-20);
      destH = rot(195);
      wpH = rot(52);
      actH = rot(155);
    }

    const plateBg = isLight
      ? hslToHex(h0, 18, 95)
      : hslToHex(h0, 24, 8);
    const rawPlateText = isLight ? hslToHex(h0, 26, 12) : '#f8fafc';
    const plateText = autoFixContrast(rawPlateText, plateBg, 8.0);
    const stroke = isLight ? hslToHex(h0, 28, 18) : '#f1f5f9';

    const primary = hslToHex(h0, baseS, baseL);
    const secondary = harmonyRule === 'monochromatic'
      ? hslToHex(secH, clamp(baseS - 10, 14, 82), isLight ? 24 : 76)
      : hslToHex(secH, clamp(baseS + 4, 34, 86), isLight ? 40 : 58);
    const origin = harmonyRule === 'monochromatic'
      ? hslToHex(origH, clamp(baseS - 6, 16, 80), isLight ? 36 : 62)
      : hslToHex(origH, clamp(baseS, 36, 84), isLight ? 36 : 54);
    const destination = harmonyRule === 'monochromatic'
      ? hslToHex(destH, clamp(baseS + 6, 20, 86), isLight ? 28 : 72)
      : hslToHex(destH, clamp(baseS + 6, 42, 86), isLight ? 42 : 56);
    const waypoint = hslToHex(wpH, clamp(baseS - 4, 30, 82), isLight ? 38 : 62);
    const actor = hslToHex(actH, clamp(baseS + 6, 36, 86), isLight ? 36 : 66);

    const catOffsets = harmonyRule === 'monochromatic'
      ? [0, 0, 0, 0, 0, 0, 0, 0]
      : [0, 155, 195, 52, 265, 310, 96, 28];
    const categorical = catOffsets.map((deg, idx) => {
      if (harmonyRule === 'monochromatic') {
        const ml = isLight ? clamp(24 + idx * 8.5, 18, 84) : clamp(78 - idx * 7.5, 22, 84);
        return hslToHex(h0, clamp(baseS - idx * 3, 16, 82), ml);
      }
      const cl = isLight ? clamp(38 + (idx % 3) * 5, 32, 52) : clamp(52 + (idx % 3) * 6, 46, 68);
      return hslToHex(rot(deg), clamp(baseS - (idx % 2) * 8, 34, 84), cl);
    });

    const lightStops = [
      hslToHex(h0, clamp(baseS * 0.55, 16, 65), 92),
      hslToHex(h0, clamp(baseS * 0.78, 22, 76), 74),
      hslToHex(h0, clamp(baseS, 28, 84), 54),
      hslToHex(h0, clamp(baseS * 0.95, 28, 84), 38),
      hslToHex(h0, clamp(baseS * 0.88, 24, 80), 22)
    ];
    const stops = isLight ? lightStops : lightStops.slice().reverse();

    return {
      tone: isLight ? 'light' : 'dark',
      tokens: {
        primary, secondary, origin, destination, waypoint, actor, stroke, plateBg, plateText
      },
      categorical,
      choropleth: {
        stops,
        noData: isLight ? '#94a3b8' : '#475569'
      }
    };
  }

  function invertTone(palette) {
    if (!palette || typeof palette !== 'object') return palette;
    const next = JSON.parse(JSON.stringify(palette));
    const nextTone = next.tone === 'light' ? 'dark' : 'light';
    const isLight = nextTone === 'light';
    next.tone = nextTone;
    if (next.tokens) {
      const [bh] = hexToHsl(next.tokens.primary || '#10b981');
      next.tokens.plateBg = isLight ? hslToHex(bh, 16, 95) : hslToHex(bh, 22, 8);
      next.tokens.plateText = autoFixContrast(isLight ? '#141820' : '#f8fafc', next.tokens.plateBg, 8.0);
      next.tokens.stroke = isLight ? '#1e293b' : '#f1f5f9';
      const shiftKeys = ['primary', 'secondary', 'origin', 'destination', 'waypoint', 'actor'];
      for (let i = 0; i < shiftKeys.length; i++) {
        const k = shiftKeys[i];
        if (!next.tokens[k]) continue;
        const [h, s, l] = hexToHsl(next.tokens[k]);
        const adjL = isLight ? clamp(l - 12, 26, 48) : clamp(l + 12, 46, 68);
        next.tokens[k] = hslToHex(h, s, adjL);
      }
    }
    if (next.mapStyle) {
      next.mapStyle.tileSource = isLight ? 'cartoLight' : 'cartoDark';
    }
    return next;
  }

  const ColorHarmonyEngine = {
    HARMONY_RULES,
    normalizeHex,
    hexToRgb255,
    rgb255ToHex,
    rgbToHsl,
    hslToRgb,
    hexToHsl,
    hslToHex,
    relativeLuminance,
    computeContrastRatio,
    getWcagGrade,
    autoFixContrast,
    clampBroadcastSafe,
    clampPaletteBroadcastSafe,
    generateFromSeed,
    invertTone
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { ColorHarmonyEngine };
  }
  if (typeof window !== 'undefined') {
    window.ColorHarmonyEngine = ColorHarmonyEngine;
  }
})();

