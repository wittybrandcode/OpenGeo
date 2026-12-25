/**
 * OpenGeo — ColorPaletteCatalog (Ring 0: 00-platform-kernel)
 *
 * Canonical Cartographic Theme & Color Palette Schema (format: 2, backward-compatible
 * with format: 1), 12 curated broadcast/documentary/editorial/tactical/cinema presets,
 * Style DNA defaults, Map Basemap & Grade pairings, hex normalization, RGB[0..1],
 * and WCAG contrast helpers.
 */
(function () {
  'use strict';

  const DEFAULT_TOKENS = Object.freeze({
    primary: '#10b981',
    secondary: '#f59e0b',
    origin: '#10b981',
    destination: '#ef4444',
    waypoint: '#38bdf8',
    actor: '#f59e0b',
    stroke: '#ffffff',
    plateBg: '#0b0f17',
    plateText: '#ffffff'
  });

  const DEFAULT_CATEGORICAL = Object.freeze([
    '#10b981', '#f59e0b', '#ef4444', '#38bdf8',
    '#8b5cf6', '#ec4899', '#14b8a6', '#f97316'
  ]);

  const DEFAULT_CHOROPLETH = Object.freeze({
    stops: Object.freeze(['#ecfdf5', '#6ee7b7', '#10b981', '#047857', '#064e3b']),
    noData: '#4b5563'
  });

  const DEFAULT_STYLE_DNA = Object.freeze({
    regionFillOpacity: 65,
    regionStrokeWidth: 2.5,
    regionStrokeJoin: 'round',
    regionStrokeAlign: 'center',
    routeStrokeWidth: 4.5,
    labelStyle: 'pill',
    labelCornerRadius: 12,
    labelBgOpacity: 88,
    glowEnabled: true,
    casingEnabled: false
  });

  const DEFAULT_MAP_STYLE = Object.freeze({
    tileSource: 'esri',
    grade: Object.freeze({
      enabled: false,
      saturation: 0,
      brightness: 0,
      tintColor: '#0b192c',
      tintAmount: 0
    })
  });

  const ALLOWED_TILE_SOURCES = ['esri', 'cartoDark', 'cartoLight', 'osm', 'satellite2025', 'satellite2024'];
  const ALLOWED_CATEGORIES = ['broadcast', 'documentary', 'editorial', 'tactical', 'cinema', 'tech', 'minimal', 'custom'];

  const BUILTIN_PALETTES = [
    {
      format: 2, id: 'pure-editorial-bw', name: 'Pure Editorial B&W', category: 'minimal', tone: 'light', builtIn: true,
      tokens: { primary: '#ffffff', secondary: '#ffffff', origin: '#ffffff', destination: '#0a0a0a', waypoint: '#a3a3a3', actor: '#0a0a0a', stroke: '#ffffff', plateBg: '#ffffff', plateText: '#0a0a0a' },
      categorical: ['#ffffff', '#d4d4d4', '#a3a3a3', '#737373', '#525252', '#404040', '#262626', '#0a0a0a'],
      choropleth: { stops: ['#fafafa', '#d4d4d4', '#a3a3a3', '#525252', '#171717'], noData: '#404040' },
      styleDna: { regionFillOpacity: 28, regionStrokeWidth: 2.2, regionStrokeJoin: 'round', regionStrokeAlign: 'center', routeStrokeWidth: 4.0, labelStyle: 'tag', labelCornerRadius: 0, labelBgOpacity: 100, glowEnabled: false, casingEnabled: true },
      mapStyle: { tileSource: 'cartoDark', grade: { enabled: true, saturation: -100, brightness: -8, tintColor: '#0a0a0a', tintAmount: 0 } }
    },
    {
      format: 2, id: 'noir-contrast-bw', name: 'Noir Contrast B&W', category: 'minimal', tone: 'dark', builtIn: true,
      tokens: { primary: '#171717', secondary: '#0a0a0a', origin: '#0a0a0a', destination: '#ffffff', waypoint: '#737373', actor: '#ffffff', stroke: '#0a0a0a', plateBg: '#0a0a0a', plateText: '#ffffff' },
      categorical: ['#0a0a0a', '#262626', '#404040', '#525252', '#737373', '#a3a3a3', '#d4d4d4', '#ffffff'],
      choropleth: { stops: ['#f5f5f5', '#d4d4d4', '#737373', '#262626', '#0a0a0a'], noData: '#a3a3a3' },
      styleDna: { regionFillOpacity: 26, regionStrokeWidth: 2.2, regionStrokeJoin: 'round', regionStrokeAlign: 'center', routeStrokeWidth: 4.0, labelStyle: 'tag', labelCornerRadius: 0, labelBgOpacity: 96, glowEnabled: false, casingEnabled: true },
      mapStyle: { tileSource: 'cartoLight', grade: { enabled: true, saturation: -100, brightness: 4, tintColor: '#ffffff', tintAmount: 0 } }
    },
    {
      format: 2, id: 'broadcast-news', name: 'Broadcast News', category: 'broadcast', tone: 'dark', builtIn: true,
      tokens: { primary: '#10b981', secondary: '#f59e0b', origin: '#10b981', destination: '#ef4444', waypoint: '#38bdf8', actor: '#f59e0b', stroke: '#ffffff', plateBg: '#0b0f17', plateText: '#ffffff' },
      categorical: ['#10b981', '#f59e0b', '#ef4444', '#38bdf8', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316'],
      choropleth: { stops: ['#ecfdf5', '#6ee7b7', '#10b981', '#047857', '#064e3b'], noData: '#4b5563' },
      styleDna: { regionFillOpacity: 70, regionStrokeWidth: 3.0, routeStrokeWidth: 4.5, labelStyle: 'pill', labelCornerRadius: 12, labelBgOpacity: 90, glowEnabled: true, casingEnabled: false },
      mapStyle: { tileSource: 'esri', grade: { enabled: false, saturation: -10, brightness: -4, tintColor: '#0b192c', tintAmount: 0 } }
    },
    {
      format: 2, id: 'aljazeera-gold', name: 'Al Jazeera Gold & Slate', category: 'broadcast', tone: 'dark', builtIn: true,
      tokens: { primary: '#d99b26', secondary: '#e8b94c', origin: '#22c55e', destination: '#e11d48', waypoint: '#38bdf8', actor: '#f5c451', stroke: '#f8fafc', plateBg: '#121720', plateText: '#f8fafc' },
      categorical: ['#d99b26', '#2563eb', '#e11d48', '#14b8a6', '#8b5cf6', '#f97316', '#38bdf8', '#84cc16'],
      choropleth: { stops: ['#fef3c7', '#fcd34d', '#d99b26', '#92400e', '#451a03'], noData: '#475569' },
      styleDna: { regionFillOpacity: 62, regionStrokeWidth: 2.5, routeStrokeWidth: 5.0, labelStyle: 'tag', labelCornerRadius: 0, labelBgOpacity: 94, glowEnabled: false, casingEnabled: true },
      mapStyle: { tileSource: 'cartoDark', grade: { enabled: true, saturation: -20, brightness: -6, tintColor: '#101826', tintAmount: 14 } }
    },
    {
      format: 2, id: 'bbc-crimson', name: 'BBC World Crimson', category: 'broadcast', tone: 'dark', builtIn: true,
      tokens: { primary: '#b91c1c', secondary: '#f8fafc', origin: '#0ea5e9', destination: '#dc2626', waypoint: '#f59e0b', actor: '#ffffff', stroke: '#ffffff', plateBg: '#141414', plateText: '#ffffff' },
      categorical: ['#b91c1c', '#0284c7', '#d97706', '#059669', '#7c3aed', '#db2777', '#475569', '#ea580c'],
      choropleth: { stops: ['#fee2e2', '#fca5a5', '#ef4444', '#b91c1c', '#7f1d1d'], noData: '#52525b' },
      styleDna: { regionFillOpacity: 75, regionStrokeWidth: 2.8, routeStrokeWidth: 4.5, labelStyle: 'tag', labelCornerRadius: 0, labelBgOpacity: 96, glowEnabled: false, casingEnabled: true },
      mapStyle: { tileSource: 'esri', grade: { enabled: true, saturation: -35, brightness: -12, tintColor: '#18181b', tintAmount: 15 } }
    },
    {
      format: 2, id: 'documentary-earth', name: 'Documentary Earth', category: 'documentary', tone: 'dark', builtIn: true,
      tokens: { primary: '#2a9d8f', secondary: '#e9c46a', origin: '#2a9d8f', destination: '#e76f51', waypoint: '#f4a261', actor: '#e9c46a', stroke: '#f8f9fa', plateBg: '#161a1d', plateText: '#f8f9fa' },
      categorical: ['#2a9d8f', '#e9c46a', '#e76f51', '#f4a261', '#577590', '#8ab17d', '#b56576', '#4d908e'],
      choropleth: { stops: ['#f6f4d2', '#d4e09b', '#8ab17d', '#2a9d8f', '#264653'], noData: '#52525b' },
      styleDna: { regionFillOpacity: 50, regionStrokeWidth: 2.2, routeStrokeWidth: 4.0, labelStyle: 'pill', labelCornerRadius: 10, labelBgOpacity: 84, glowEnabled: false, casingEnabled: true },
      mapStyle: { tileSource: 'esri', grade: { enabled: true, saturation: -18, brightness: -6, tintColor: '#263836', tintAmount: 10 } }
    },
    {
      format: 2, id: 'natgeo-ochre', name: 'NatGeo Ochre', category: 'documentary', tone: 'dark', builtIn: true,
      tokens: { primary: '#eab308', secondary: '#facc15', origin: '#22c55e', destination: '#ea580c', waypoint: '#38bdf8', actor: '#facc15', stroke: '#fefce8', plateBg: '#111111', plateText: '#fefce8' },
      categorical: ['#eab308', '#ea580c', '#0d9488', '#3b82f6', '#a855f7', '#ec4899', '#84cc16', '#f43f5e'],
      choropleth: { stops: ['#fef9c3', '#fde047', '#eab308', '#a16207', '#422006'], noData: '#52525b' },
      styleDna: { regionFillOpacity: 55, regionStrokeWidth: 2.5, routeStrokeWidth: 4.5, labelStyle: 'tag', labelCornerRadius: 0, labelBgOpacity: 92, glowEnabled: false, casingEnabled: true },
      mapStyle: { tileSource: 'esri', grade: { enabled: true, saturation: -38, brightness: -10, tintColor: '#1f1b10', tintAmount: 12 } }
    },
    {
      format: 2, id: 'editorial-atlas', name: 'Editorial Atlas', category: 'editorial', tone: 'light', builtIn: true,
      tokens: { primary: '#1d4ed8', secondary: '#c2410c', origin: '#0f766e', destination: '#b91c1c', waypoint: '#0369a1', actor: '#c2410c', stroke: '#1e293b', plateBg: '#f8f5ee', plateText: '#141820' },
      categorical: ['#1d4ed8', '#c2410c', '#0f766e', '#b91c1c', '#6d28d9', '#a16207', '#0369a1', '#be185d'],
      choropleth: { stops: ['#eff6ff', '#93c5fd', '#3b82f6', '#1d4ed8', '#1e3a8a'], noData: '#94a3b8' },
      styleDna: { regionFillOpacity: 55, regionStrokeWidth: 2.0, routeStrokeWidth: 4.0, labelStyle: 'tag', labelCornerRadius: 0, labelBgOpacity: 94, glowEnabled: false, casingEnabled: false },
      mapStyle: { tileSource: 'cartoLight', grade: { enabled: true, saturation: -15, brightness: 4, tintColor: '#f5efe2', tintAmount: 14 } }
    },
    {
      format: 2, id: 'vox-warm-editorial', name: 'Vox Warm Editorial', category: 'editorial', tone: 'light', builtIn: true,
      tokens: { primary: '#e11d48', secondary: '#d97706', origin: '#0d9488', destination: '#be123c', waypoint: '#2563eb', actor: '#d97706', stroke: '#1c1917', plateBg: '#fffbeb', plateText: '#1c1917' },
      categorical: ['#e11d48', '#d97706', '#0d9488', '#2563eb', '#7c3aed', '#65a30d', '#ea580c', '#0891b2'],
      choropleth: { stops: ['#fff1f2', '#fda4af', '#f43f5e', '#be123c', '#881337'], noData: '#a8a29e' },
      styleDna: { regionFillOpacity: 60, regionStrokeWidth: 2.2, routeStrokeWidth: 4.2, labelStyle: 'tag', labelCornerRadius: 0, labelBgOpacity: 95, glowEnabled: false, casingEnabled: false },
      mapStyle: { tileSource: 'cartoLight', grade: { enabled: true, saturation: -10, brightness: 2, tintColor: '#fef3c7', tintAmount: 16 } }
    },
    {
      format: 2, id: 'parchment-vintage', name: 'Parchment Vintage', category: 'editorial', tone: 'light', builtIn: true,
      tokens: { primary: '#92400e', secondary: '#9a3412', origin: '#3f6212', destination: '#991b1b', waypoint: '#1e40af', actor: '#78350f', stroke: '#451a03', plateBg: '#f5ead6', plateText: '#29170a' },
      categorical: ['#92400e', '#3f6212', '#1e40af', '#991b1b', '#6b21a8', '#155e75', '#a16207', '#7f1d1d'],
      choropleth: { stops: ['#fef3c7', '#e7c89b', '#c28b52', '#92400e', '#451a03'], noData: '#a8a29e' },
      styleDna: { regionFillOpacity: 48, regionStrokeWidth: 2.0, routeStrokeWidth: 3.5, labelStyle: 'tag', labelCornerRadius: 0, labelBgOpacity: 92, glowEnabled: false, casingEnabled: false },
      mapStyle: { tileSource: 'osm', grade: { enabled: true, saturation: -48, brightness: 2, tintColor: '#e9d5b0', tintAmount: 28 } }
    },
    {
      format: 2, id: 'tactical-radar', name: 'Tactical Radar', category: 'tactical', tone: 'dark', builtIn: true,
      tokens: { primary: '#06b6d4', secondary: '#ef4444', origin: '#22c55e', destination: '#ef4444', waypoint: '#f97316', actor: '#facc15', stroke: '#e2e8f0', plateBg: '#090d14', plateText: '#e2e8f0' },
      categorical: ['#06b6d4', '#ef4444', '#22c55e', '#f97316', '#facc15', '#3b82f6', '#fb7185', '#a3e635'],
      choropleth: { stops: ['#fef08a', '#facc15', '#f97316', '#ef4444', '#7f1d1d'], noData: '#334155' },
      styleDna: { regionFillOpacity: 52, regionStrokeWidth: 2.4, routeStrokeWidth: 4.0, labelStyle: 'tag', labelCornerRadius: 0, labelBgOpacity: 90, glowEnabled: true, casingEnabled: false },
      mapStyle: { tileSource: 'cartoDark', grade: { enabled: true, saturation: -30, brightness: -12, tintColor: '#062030', tintAmount: 22 } }
    },
    {
      format: 2, id: 'night-vision-hud', name: 'Night Vision HUD', category: 'tactical', tone: 'dark', builtIn: true,
      tokens: { primary: '#22c55e', secondary: '#4ade80', origin: '#86efac', destination: '#f59e0b', waypoint: '#38bdf8', actor: '#bef264', stroke: '#dcfce7', plateBg: '#06120a', plateText: '#dcfce7' },
      categorical: ['#22c55e', '#f59e0b', '#38bdf8', '#ef4444', '#a3e635', '#14b8a6', '#eab308', '#4ade80'],
      choropleth: { stops: ['#dcfce7', '#86efac', '#22c55e', '#15803d', '#052e16'], noData: '#1f2937' },
      styleDna: { regionFillOpacity: 45, regionStrokeWidth: 2.0, routeStrokeWidth: 3.8, labelStyle: 'tag', labelCornerRadius: 0, labelBgOpacity: 92, glowEnabled: true, casingEnabled: false },
      mapStyle: { tileSource: 'cartoDark', grade: { enabled: true, saturation: -85, brightness: -18, tintColor: '#072b14', tintAmount: 36 } }
    },
    {
      format: 2, id: 'midnight-telemetry', name: 'Midnight Telemetry', category: 'tech', tone: 'dark', builtIn: true,
      tokens: { primary: '#38bdf8', secondary: '#a855f7', origin: '#34d399', destination: '#f43f5e', waypoint: '#818cf8', actor: '#38bdf8', stroke: '#f1f5f9', plateBg: '#0a0e1a', plateText: '#f1f5f9' },
      categorical: ['#38bdf8', '#a855f7', '#34d399', '#f43f5e', '#818cf8', '#fbbf24', '#2dd4bf', '#e879f9'],
      choropleth: { stops: ['#e0f2fe', '#7dd3fc', '#38bdf8', '#6366f1', '#4c1d95'], noData: '#475569' },
      styleDna: { regionFillOpacity: 58, regionStrokeWidth: 2.5, routeStrokeWidth: 4.5, labelStyle: 'pill', labelCornerRadius: 14, labelBgOpacity: 88, glowEnabled: true, casingEnabled: false },
      mapStyle: { tileSource: 'cartoDark', grade: { enabled: true, saturation: -20, brightness: -8, tintColor: '#0d1530', tintAmount: 20 } }
    },
    {
      format: 2, id: 'monochrome-minimal', name: 'Monochrome Cinema', category: 'cinema', tone: 'dark', builtIn: true,
      tokens: { primary: '#e2e8f0', secondary: '#ffffff', origin: '#cbd5e1', destination: '#ffffff', waypoint: '#94a3b8', actor: '#ffffff', stroke: '#ffffff', plateBg: '#111317', plateText: '#ffffff' },
      categorical: ['#f8fafc', '#cbd5e1', '#94a3b8', '#64748b', '#e2e8f0', '#475569', '#d4d4d8', '#71717a'],
      choropleth: { stops: ['#f8fafc', '#cbd5e1', '#94a3b8', '#475569', '#0f172a'], noData: '#3f3f46' },
      styleDna: { regionFillOpacity: 42, regionStrokeWidth: 2.0, routeStrokeWidth: 3.5, labelStyle: 'tag', labelCornerRadius: 0, labelBgOpacity: 92, glowEnabled: false, casingEnabled: false },
      mapStyle: { tileSource: 'cartoDark', grade: { enabled: true, saturation: -100, brightness: -10, tintColor: '#111317', tintAmount: 10 } }
    }
  ];

  function clampNum(v, lo, hi, fb) {
    const n = Number(v);
    if (!Number.isFinite(n)) return fb;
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

  function hexToRgb01(hex, fallback = '#10b981') {
    const clean = normalizeHex(hex, fallback).slice(1);
    return [
      parseInt(clean.slice(0, 2), 16) / 255,
      parseInt(clean.slice(2, 4), 16) / 255,
      parseInt(clean.slice(4, 6), 16) / 255
    ];
  }

  function hexToRgb01Alpha(hex, alpha = 1, fallback = '#10b981') {
    const rgb = hexToRgb01(hex, fallback);
    const a = Number.isFinite(Number(alpha)) ? Math.max(0, Math.min(1, Number(alpha))) : 1;
    return [rgb[0], rgb[1], rgb[2], a];
  }

  function rgb01ToHex(arr, fallback = '#10b981') {
    if (typeof arr === 'string') return normalizeHex(arr, fallback);
    if (!Array.isArray(arr) || arr.length < 3) return normalizeHex(fallback, '#10b981');
    const to2 = v => Math.max(0, Math.min(255, Math.round((Number(v) || 0) * 255))).toString(16).padStart(2, '0');
    return `#${to2(arr[0])}${to2(arr[1])}${to2(arr[2])}`;
  }

  function getLuminance(hex) {
    const rgb = hexToRgb01(hex, '#000000');
    return 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
  }

  function getContrastText(hex, lightText = '#ffffff', darkText = '#141820') {
    return getLuminance(hex) > 0.72 ? darkText : lightText;
  }

  function resolveContrastingAccent(accentHex, bgHex, fallbackTextHex) {
    const acc = normalizeHex(accentHex, '#10b981');
    const bg = normalizeHex(bgHex, '#0b0f17');
    const diff = Math.abs(getLuminance(acc) - getLuminance(bg));
    if (diff >= 0.24) return acc;
    const fb = normalizeHex(fallbackTextHex, getContrastText(bg, '#ffffff', '#0a0a0a'));
    return Math.abs(getLuminance(fb) - getLuminance(bg)) >= 0.24 ? fb : getContrastText(bg, '#ffffff', '#0a0a0a');
  }

  function resolveRoleTokens(palette) {
    const pal = (palette && palette.tokens) ? palette : null;
    const rawT = (pal && pal.tokens) || (palette && typeof palette === 'object' ? palette : {});
    const t = {};
    for (const k of Object.keys(DEFAULT_TOKENS)) t[k] = normalizeHex(rawT[k], DEFAULT_TOKENS[k]);
    const dna = normalizeStyleDna(pal && pal.styleDna);
    const tone = (pal && pal.tone === 'light') || getLuminance(t.plateBg) > 0.65 ? 'light' : 'dark';
    const plateAccent = resolveContrastingAccent(t.primary, t.plateBg, t.plateText);
    const pinInnerDot = getLuminance(t.primary) > 0.72 ? '#0a0a0a' : '#ffffff';
    const pinRim = Math.abs(getLuminance(t.stroke) - getLuminance(t.primary)) >= 0.22
      ? t.stroke
      : (getLuminance(t.primary) > 0.72 ? '#141820' : '#ffffff');
    const routeCasing = getLuminance(t.secondary) < 0.22 ? '#ffffff' : '#0a0e16';
    const hex = {
      primary: t.primary, secondary: t.secondary, origin: t.origin, destination: t.destination,
      waypoint: t.waypoint, actor: t.actor, stroke: t.stroke, plateBg: t.plateBg, plateText: t.plateText,
      plateAccent, pinInnerDot, pinRim, routeCasing
    };
    const rgba = {};
    for (const k of Object.keys(hex)) rgba[k] = hexToRgb01Alpha(hex[k], 1, hex[k]);
    return {
      tone,
      hex,
      rgba,
      categorical: (pal && Array.isArray(pal.categorical) && pal.categorical.length)
        ? pal.categorical.slice() : DEFAULT_CATEGORICAL.slice(),
      choropleth: (pal && pal.choropleth && Array.isArray(pal.choropleth.stops))
        ? { stops: pal.choropleth.stops.slice(), noData: pal.choropleth.noData || DEFAULT_CHOROPLETH.noData }
        : { stops: DEFAULT_CHOROPLETH.stops.slice(), noData: DEFAULT_CHOROPLETH.noData },
      styleDna: dna,
      mapStyle: normalizeMapStyle(pal && pal.mapStyle, tone)
    };
  }

  function sanitizeId(raw, fallback = 'custom-palette') {
    const clean = String(raw || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
    return clean || fallback;
  }

  function normalizeStyleDna(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const ls = ['plain', 'pill', 'tag'].includes(r.labelStyle) ? r.labelStyle : DEFAULT_STYLE_DNA.labelStyle;
    return {
      regionFillOpacity: Math.round(clampNum(r.regionFillOpacity, 0, 100, DEFAULT_STYLE_DNA.regionFillOpacity)),
      regionStrokeWidth: Number(clampNum(r.regionStrokeWidth, 0.01, 16, DEFAULT_STYLE_DNA.regionStrokeWidth).toFixed(2)),
      regionStrokeJoin: ['round', 'miter', 'bevel'].includes(r.regionStrokeJoin) ? r.regionStrokeJoin : 'round',
      regionStrokeAlign: ['center', 'outside', 'inside'].includes(r.regionStrokeAlign) ? r.regionStrokeAlign : 'center',
      routeStrokeWidth: Number(clampNum(r.routeStrokeWidth, 0.25, 24, DEFAULT_STYLE_DNA.routeStrokeWidth).toFixed(2)),
      labelStyle: ls,
      labelCornerRadius: Math.round(clampNum(r.labelCornerRadius, 0, 32, ls === 'tag' ? 0 : DEFAULT_STYLE_DNA.labelCornerRadius)),
      labelBgOpacity: Math.round(clampNum(r.labelBgOpacity, 0, 100, DEFAULT_STYLE_DNA.labelBgOpacity)),
      glowEnabled: r.glowEnabled !== undefined ? Boolean(r.glowEnabled) : DEFAULT_STYLE_DNA.glowEnabled,
      casingEnabled: r.casingEnabled !== undefined ? Boolean(r.casingEnabled) : DEFAULT_STYLE_DNA.casingEnabled
    };
  }

  function normalizeMapStyle(raw, tone) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const g = r.grade && typeof r.grade === 'object' ? r.grade : {};
    const fallbackSrc = tone === 'light' ? 'cartoLight' : DEFAULT_MAP_STYLE.tileSource;
    const tileSource = ALLOWED_TILE_SOURCES.includes(r.tileSource) ? r.tileSource : fallbackSrc;
    return {
      tileSource,
      grade: {
        enabled: Boolean(g.enabled),
        saturation: Math.round(clampNum(g.saturation, -100, 50, DEFAULT_MAP_STYLE.grade.saturation)),
        brightness: Math.round(clampNum(g.brightness, -60, 40, DEFAULT_MAP_STYLE.grade.brightness)),
        tintColor: normalizeHex(g.tintColor, DEFAULT_MAP_STYLE.grade.tintColor),
        tintAmount: Math.round(clampNum(g.tintAmount, 0, 100, DEFAULT_MAP_STYLE.grade.tintAmount))
      }
    };
  }

  function clonePalette(p) {
    return {
      format: 2,
      id: p.id,
      name: p.name,
      category: p.category,
      tone: p.tone,
      builtIn: Boolean(p.builtIn),
      tokens: Object.assign({}, p.tokens),
      categorical: Array.isArray(p.categorical) ? p.categorical.slice() : DEFAULT_CATEGORICAL.slice(),
      choropleth: {
        stops: p.choropleth && Array.isArray(p.choropleth.stops) ? p.choropleth.stops.slice() : DEFAULT_CHOROPLETH.stops.slice(),
        noData: (p.choropleth && p.choropleth.noData) || DEFAULT_CHOROPLETH.noData
      },
      styleDna: normalizeStyleDna(p.styleDna),
      mapStyle: normalizeMapStyle(p.mapStyle, p.tone)
    };
  }

  function normalizePalette(raw, opts = {}) {
    if (!raw || typeof raw !== 'object') return null;
    const rawTokens = raw.tokens && typeof raw.tokens === 'object' ? raw.tokens : {};
    const tokens = {};
    for (const key of Object.keys(DEFAULT_TOKENS)) {
      tokens[key] = normalizeHex(rawTokens[key], DEFAULT_TOKENS[key]);
    }
    const rawCat = Array.isArray(raw.categorical) ? raw.categorical : [];
    const categorical = [];
    for (let i = 0; i < 8; i++) {
      categorical.push(normalizeHex(rawCat[i], DEFAULT_CATEGORICAL[i % DEFAULT_CATEGORICAL.length]));
    }
    const rawChoro = raw.choropleth && typeof raw.choropleth === 'object' ? raw.choropleth : {};
    const rawStops = Array.isArray(rawChoro.stops) ? rawChoro.stops : [];
    const stops = [];
    for (let i = 0; i < 5; i++) {
      stops.push(normalizeHex(rawStops[i], DEFAULT_CHOROPLETH.stops[i]));
    }
    const name = String(raw.name || 'Custom Palette').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 48) || 'Custom Palette';
    const id = sanitizeId(raw.id || name, `custom-${Date.now().toString(36)}`);
    const tone = raw.tone === 'light' || getLuminance(tokens.plateBg) > 0.65 ? 'light' : 'dark';
    const category = ALLOWED_CATEGORIES.includes(raw.category)
      ? raw.category
      : (opts.builtIn ? 'broadcast' : 'custom');

    return {
      format: 2,
      id,
      name,
      category,
      tone,
      builtIn: Boolean(opts.builtIn),
      tokens,
      categorical,
      choropleth: {
        stops,
        noData: normalizeHex(rawChoro.noData, DEFAULT_CHOROPLETH.noData)
      },
      styleDna: normalizeStyleDna(raw.styleDna),
      mapStyle: normalizeMapStyle(raw.mapStyle, tone)
    };
  }

  const ColorPaletteCatalog = {
    SCHEMA_FORMAT: 2,
    DEFAULT_PALETTE_ID: 'broadcast-news',
    DEFAULT_TOKENS,
    DEFAULT_CATEGORICAL,
    DEFAULT_CHOROPLETH,
    DEFAULT_STYLE_DNA,
    DEFAULT_MAP_STYLE,
    ALLOWED_TILE_SOURCES,
    ALLOWED_CATEGORIES,
    getBuiltInPalettes() {
      return BUILTIN_PALETTES.map(clonePalette);
    },
    getBuiltInById(id) {
      const hit = BUILTIN_PALETTES.find((p) => p.id === id);
      return hit ? clonePalette(hit) : null;
    },
    normalizeHex,
    hexToRgb01,
    hexToRgb01Alpha,
    rgb01ToHex,
    getLuminance,
    getContrastText,
    resolveContrastingAccent,
    resolveRoleTokens,
    sanitizeId,
    normalizeStyleDna,
    normalizeMapStyle,
    clonePalette,
    normalizePalette
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { ColorPaletteCatalog };
  }
  if (typeof window !== 'undefined') {
    window.ColorPaletteCatalog = ColorPaletteCatalog;
  }
})();
