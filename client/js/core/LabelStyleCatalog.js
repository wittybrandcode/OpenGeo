/**
 * OpenGeo — LabelStyleCatalog (Ring 0: 00-platform-kernel)
 *
 * Canonical schema (format: 1) for the centralized 5-category Broadcast Label
 * & Callout Engine:
 * - 5 independent categories: region, location, routeEndpoint, pathStop, routeHud
 * - 7 AE dynamic vector plate shapes: none, box, accent-bar, pointer, leader-elbow, underline-tag, hud-brackets
 * - 6 IN/OUT marker-driven motion presets: none, fade, pop, slide-up, wipe-box, leader-draw
 * - Native RTL/LTR accent side support & curated Theme Studio pairings
 */
(function () {
  'use strict';

  const CATEGORIES = Object.freeze([
    { id: 'region', label: 'Regions & GeoJSON', shortLabel: 'Regions', sampleText: 'ALGERIA / الجزائر', description: 'Countries, continents, states & GeoJSON polygons' },
    { id: 'location', label: 'Locations & Pins', shortLabel: 'Locations', sampleText: 'CAPITAL HUB', description: 'Spatial Pins & georeferenced landmarks' },
    { id: 'routeEndpoint', label: 'Route Endpoints', shortLabel: 'Endpoints', sampleText: 'ORIGIN → DEST', description: 'Start (A) and Destination (B) Route Arc plates' },
    { id: 'pathStop', label: 'Path Checkpoints', shortLabel: 'Stops', sampleText: 'CHECKPOINT 02', description: 'Ground Path stops & intermediate waypoints' },
    { id: 'routeHud', label: 'Route Info & HUD', shortLabel: 'Info HUD', sampleText: '1,235 KM', description: 'Live distance counter & route descriptor badge' }
  ]);

  const PLATE_STYLES = Object.freeze([
    { id: 'none', label: 'Text Only', desc: 'Clean cartographic text with stroke/halo' },
    { id: 'box', label: 'Flat / Pill Box', desc: 'Dynamic box with corner radius & border' },
    { id: 'accent-bar', label: 'Accent Bar Tag', desc: 'Broadcast plate with bold RTL/LTR color bar' },
    { id: 'pointer', label: 'Location Pointer', desc: 'Callout box with bottom anchor pointer' },
    { id: 'leader-elbow', label: 'Leader Elbow', desc: 'Floating plate linked by angled elbow line' },
    { id: 'underline-tag', label: 'Underline Tag', desc: 'Minimal editorial text over sharp accent rule' },
    { id: 'hud-brackets', label: 'HUD Brackets', desc: 'Tactical 4-corner bracket frame [ LABEL ]' }
  ]);

  const MOTION_STYLES = Object.freeze([
    { id: 'none', label: 'Static (None)' },
    { id: 'fade', label: 'Smooth Fade' },
    { id: 'pop', label: 'Overshoot Pop' },
    { id: 'slide-up', label: 'Slide Up Reveal' },
    { id: 'wipe-box', label: 'Broadcast Box Wipe' },
    { id: 'leader-draw', label: 'Leader Draw + Reveal' }
  ]);

  const ACCENT_SIDES = Object.freeze(['auto', 'left', 'right']);
  const ORIENTATION_MODES = Object.freeze(['auto-orient', 'upright-90', 'flat']);

  const CATEGORY_IDS = CATEGORIES.map((c) => c.id);
  const PLATE_IDS = PLATE_STYLES.map((p) => p.id);
  const MOTION_IDS = MOTION_STYLES.map((m) => m.id);

  const DEFAULT_PROFILES = Object.freeze({
    region: Object.freeze({
      plateStyle: 'accent-bar',
      motionStyle: 'wipe-box',
      motionDuration: 0.45,
      useMarkers: true,
      displayDuration: 4.0,
      fadeOut: true,
      fontSize: 28,
      tracking: 40,
      uppercase: false,
      paddingX: 16,
      paddingY: 9,
      cornerRadius: 0,
      bgOpacity: 88,
      borderWidth: 1.5,
      accentSide: 'auto',
      leaderX: 48,
      leaderY: -44,
      orientationMode: 'auto-orient'
    }),
    location: Object.freeze({
      plateStyle: 'pointer',
      motionStyle: 'pop',
      motionDuration: 0.4,
      useMarkers: true,
      displayDuration: 4.0,
      fadeOut: true,
      fontSize: 22,
      tracking: 20,
      uppercase: false,
      paddingX: 14,
      paddingY: 8,
      cornerRadius: 0,
      bgOpacity: 92,
      borderWidth: 1.8,
      accentSide: 'auto',
      leaderX: 54,
      leaderY: -50,
      orientationMode: 'auto-orient'
    }),
    routeEndpoint: Object.freeze({
      plateStyle: 'box',
      motionStyle: 'pop',
      motionDuration: 0.35,
      useMarkers: true,
      displayDuration: 4.0,
      fadeOut: true,
      fontSize: 26,
      tracking: 25,
      uppercase: false,
      paddingX: 14,
      paddingY: 8,
      cornerRadius: 12,
      bgOpacity: 88,
      borderWidth: 1.6,
      accentSide: 'auto',
      leaderX: 46,
      leaderY: -42,
      orientationMode: 'auto-orient'
    }),
    pathStop: Object.freeze({
      plateStyle: 'box',
      motionStyle: 'slide-up',
      motionDuration: 0.35,
      useMarkers: true,
      displayDuration: 3.5,
      fadeOut: true,
      fontSize: 24,
      tracking: 20,
      uppercase: false,
      paddingX: 14,
      paddingY: 7,
      cornerRadius: 10,
      bgOpacity: 88,
      borderWidth: 1.5,
      accentSide: 'auto',
      leaderX: 44,
      leaderY: -40,
      orientationMode: 'auto-orient'
    }),
    routeHud: Object.freeze({
      plateStyle: 'box',
      motionStyle: 'fade',
      motionDuration: 0.3,
      useMarkers: true,
      displayDuration: 4.0,
      fadeOut: true,
      fontSize: 20,
      tracking: 40,
      uppercase: true,
      paddingX: 12,
      paddingY: 6,
      cornerRadius: 0,
      bgOpacity: 90,
      borderWidth: 1.5,
      accentSide: 'left',
      leaderX: 0,
      leaderY: -34,
      orientationMode: 'auto-orient'
    })
  });

  // Curated optional label profile pairings per built-in Theme Studio palette
  const THEME_PAIRINGS = Object.freeze({
    'pure-editorial-bw': {
      region: { plateStyle: 'box', motionStyle: 'fade', cornerRadius: 0, bgOpacity: 100, borderWidth: 1.5, tracking: 40, uppercase: true },
      location: { plateStyle: 'pointer', motionStyle: 'pop', cornerRadius: 0, bgOpacity: 100, borderWidth: 1.5 },
      routeEndpoint: { plateStyle: 'box', motionStyle: 'pop', cornerRadius: 0, bgOpacity: 100, borderWidth: 1.5 },
      pathStop: { plateStyle: 'box', motionStyle: 'slide-up', cornerRadius: 0, bgOpacity: 100, borderWidth: 1.5 },
      routeHud: { plateStyle: 'box', motionStyle: 'fade', cornerRadius: 0, bgOpacity: 100, borderWidth: 1.5 }
    },
    'noir-contrast-bw': {
      region: { plateStyle: 'box', motionStyle: 'fade', cornerRadius: 0, bgOpacity: 96, borderWidth: 1.5, tracking: 40, uppercase: true },
      location: { plateStyle: 'pointer', motionStyle: 'pop', cornerRadius: 0, bgOpacity: 96, borderWidth: 1.5 },
      routeEndpoint: { plateStyle: 'box', motionStyle: 'pop', cornerRadius: 0, bgOpacity: 96, borderWidth: 1.5 },
      pathStop: { plateStyle: 'box', motionStyle: 'slide-up', cornerRadius: 0, bgOpacity: 96, borderWidth: 1.5 },
      routeHud: { plateStyle: 'box', motionStyle: 'fade', cornerRadius: 0, bgOpacity: 96, borderWidth: 1.5 }
    },
    'broadcast-news': {
      region: { plateStyle: 'accent-bar', motionStyle: 'wipe-box', cornerRadius: 0 },
      location: { plateStyle: 'pointer', motionStyle: 'pop', cornerRadius: 0 },
      routeEndpoint: { plateStyle: 'box', motionStyle: 'pop', cornerRadius: 12 },
      pathStop: { plateStyle: 'box', motionStyle: 'slide-up', cornerRadius: 10 },
      routeHud: { plateStyle: 'box', motionStyle: 'fade', cornerRadius: 0 }
    },
    'aljazeera-gold': {
      region: { plateStyle: 'accent-bar', motionStyle: 'wipe-box', cornerRadius: 0, bgOpacity: 94 },
      location: { plateStyle: 'accent-bar', motionStyle: 'wipe-box', cornerRadius: 0, bgOpacity: 94 },
      routeEndpoint: { plateStyle: 'accent-bar', motionStyle: 'wipe-box', cornerRadius: 0, bgOpacity: 94 },
      pathStop: { plateStyle: 'accent-bar', motionStyle: 'slide-up', cornerRadius: 0, bgOpacity: 92 },
      routeHud: { plateStyle: 'accent-bar', motionStyle: 'fade', cornerRadius: 0, bgOpacity: 94 }
    },
    'bbc-crimson': {
      region: { plateStyle: 'accent-bar', motionStyle: 'wipe-box', cornerRadius: 0, bgOpacity: 96, uppercase: true },
      location: { plateStyle: 'pointer', motionStyle: 'pop', cornerRadius: 0, bgOpacity: 96 },
      routeEndpoint: { plateStyle: 'box', motionStyle: 'wipe-box', cornerRadius: 0, bgOpacity: 96 },
      pathStop: { plateStyle: 'box', motionStyle: 'slide-up', cornerRadius: 0, bgOpacity: 94 },
      routeHud: { plateStyle: 'box', motionStyle: 'fade', cornerRadius: 0, bgOpacity: 96 }
    },
    'documentary-earth': {
      region: { plateStyle: 'underline-tag', motionStyle: 'slide-up', cornerRadius: 0, bgOpacity: 72 },
      location: { plateStyle: 'leader-elbow', motionStyle: 'leader-draw', cornerRadius: 0, bgOpacity: 86 },
      routeEndpoint: { plateStyle: 'underline-tag', motionStyle: 'slide-up', cornerRadius: 0, bgOpacity: 82 },
      pathStop: { plateStyle: 'leader-elbow', motionStyle: 'leader-draw', cornerRadius: 0, bgOpacity: 84 },
      routeHud: { plateStyle: 'box', motionStyle: 'fade', cornerRadius: 6, bgOpacity: 84 }
    },
    'natgeo-ochre': {
      region: { plateStyle: 'accent-bar', motionStyle: 'wipe-box', cornerRadius: 0, bgOpacity: 92, uppercase: true },
      location: { plateStyle: 'leader-elbow', motionStyle: 'leader-draw', cornerRadius: 0, bgOpacity: 92 },
      routeEndpoint: { plateStyle: 'accent-bar', motionStyle: 'pop', cornerRadius: 0, bgOpacity: 92 },
      pathStop: { plateStyle: 'underline-tag', motionStyle: 'slide-up', cornerRadius: 0, bgOpacity: 88 },
      routeHud: { plateStyle: 'box', motionStyle: 'fade', cornerRadius: 0, bgOpacity: 92 }
    },
    'editorial-atlas': {
      region: { plateStyle: 'box', motionStyle: 'fade', cornerRadius: 0, bgOpacity: 94, borderWidth: 1.5, tracking: 60 },
      location: { plateStyle: 'leader-elbow', motionStyle: 'leader-draw', cornerRadius: 0, bgOpacity: 94 },
      routeEndpoint: { plateStyle: 'box', motionStyle: 'fade', cornerRadius: 0, bgOpacity: 94 },
      pathStop: { plateStyle: 'underline-tag', motionStyle: 'slide-up', cornerRadius: 0, bgOpacity: 90 },
      routeHud: { plateStyle: 'box', motionStyle: 'fade', cornerRadius: 0, bgOpacity: 94 }
    },
    'vox-warm-editorial': {
      region: { plateStyle: 'box', motionStyle: 'pop', cornerRadius: 0, bgOpacity: 96, borderWidth: 2 },
      location: { plateStyle: 'pointer', motionStyle: 'pop', cornerRadius: 0, bgOpacity: 96 },
      routeEndpoint: { plateStyle: 'accent-bar', motionStyle: 'wipe-box', cornerRadius: 0, bgOpacity: 96 },
      pathStop: { plateStyle: 'box', motionStyle: 'slide-up', cornerRadius: 0, bgOpacity: 95 },
      routeHud: { plateStyle: 'box', motionStyle: 'fade', cornerRadius: 0, bgOpacity: 95 }
    },
    'parchment-vintage': {
      region: { plateStyle: 'none', motionStyle: 'fade', tracking: 90, uppercase: true },
      location: { plateStyle: 'leader-elbow', motionStyle: 'leader-draw', cornerRadius: 0, bgOpacity: 92 },
      routeEndpoint: { plateStyle: 'underline-tag', motionStyle: 'fade', cornerRadius: 0, bgOpacity: 88 },
      pathStop: { plateStyle: 'underline-tag', motionStyle: 'fade', cornerRadius: 0, bgOpacity: 88 },
      routeHud: { plateStyle: 'box', motionStyle: 'fade', cornerRadius: 0, bgOpacity: 92 }
    },
    'tactical-radar': {
      region: { plateStyle: 'hud-brackets', motionStyle: 'wipe-box', cornerRadius: 0, bgOpacity: 86, uppercase: true },
      location: { plateStyle: 'hud-brackets', motionStyle: 'leader-draw', cornerRadius: 0, bgOpacity: 90, uppercase: true },
      routeEndpoint: { plateStyle: 'hud-brackets', motionStyle: 'pop', cornerRadius: 0, bgOpacity: 90, uppercase: true },
      pathStop: { plateStyle: 'hud-brackets', motionStyle: 'slide-up', cornerRadius: 0, bgOpacity: 88, uppercase: true },
      routeHud: { plateStyle: 'hud-brackets', motionStyle: 'fade', cornerRadius: 0, bgOpacity: 92, uppercase: true }
    },
    'night-vision-hud': {
      region: { plateStyle: 'hud-brackets', motionStyle: 'wipe-box', cornerRadius: 0, bgOpacity: 88, uppercase: true },
      location: { plateStyle: 'leader-elbow', motionStyle: 'leader-draw', cornerRadius: 0, bgOpacity: 92, uppercase: true },
      routeEndpoint: { plateStyle: 'hud-brackets', motionStyle: 'pop', cornerRadius: 0, bgOpacity: 92, uppercase: true },
      pathStop: { plateStyle: 'hud-brackets', motionStyle: 'slide-up', cornerRadius: 0, bgOpacity: 90, uppercase: true },
      routeHud: { plateStyle: 'hud-brackets', motionStyle: 'fade', cornerRadius: 0, bgOpacity: 92, uppercase: true }
    },
    'midnight-telemetry': {
      region: { plateStyle: 'box', motionStyle: 'slide-up', cornerRadius: 10, bgOpacity: 88 },
      location: { plateStyle: 'pointer', motionStyle: 'pop', cornerRadius: 8, bgOpacity: 90 },
      routeEndpoint: { plateStyle: 'box', motionStyle: 'pop', cornerRadius: 14, bgOpacity: 88 },
      pathStop: { plateStyle: 'box', motionStyle: 'slide-up', cornerRadius: 10, bgOpacity: 88 },
      routeHud: { plateStyle: 'hud-brackets', motionStyle: 'fade', cornerRadius: 0, bgOpacity: 90 }
    },
    'monochrome-minimal': {
      region: { plateStyle: 'underline-tag', motionStyle: 'fade', cornerRadius: 0, bgOpacity: 80, tracking: 70, uppercase: true },
      location: { plateStyle: 'leader-elbow', motionStyle: 'leader-draw', cornerRadius: 0, bgOpacity: 88, uppercase: true },
      routeEndpoint: { plateStyle: 'box', motionStyle: 'fade', cornerRadius: 0, bgOpacity: 90 },
      pathStop: { plateStyle: 'underline-tag', motionStyle: 'fade', cornerRadius: 0, bgOpacity: 84 },
      routeHud: { plateStyle: 'box', motionStyle: 'fade', cornerRadius: 0, bgOpacity: 92 }
    }
  });

  function clampNum(v, lo, hi, fb) {
    const n = Number(v);
    if (!Number.isFinite(n)) return fb;
    return Math.max(lo, Math.min(hi, n));
  }

  function normalizeCategoryProfile(categoryId, raw) {
    const cat = CATEGORY_IDS.includes(categoryId) ? categoryId : 'region';
    const base = DEFAULT_PROFILES[cat] || DEFAULT_PROFILES.region;
    const r = raw && typeof raw === 'object' ? raw : {};
    return {
      plateStyle: PLATE_IDS.includes(r.plateStyle) ? r.plateStyle : base.plateStyle,
      motionStyle: MOTION_IDS.includes(r.motionStyle) ? r.motionStyle : base.motionStyle,
      motionDuration: Number(clampNum(r.motionDuration, 0.1, 3.0, base.motionDuration).toFixed(2)),
      useMarkers: r.useMarkers !== undefined ? Boolean(r.useMarkers) : (base.useMarkers !== false),
      displayDuration: Number(clampNum(r.displayDuration, 0.5, 60.0, base.displayDuration || 4.0).toFixed(1)),
      fadeOut: r.fadeOut !== undefined ? Boolean(r.fadeOut) : (base.fadeOut !== false),
      fontSize: Math.round(clampNum(r.fontSize, 10, 96, base.fontSize)),
      tracking: Math.round(clampNum(r.tracking, -50, 300, base.tracking)),
      uppercase: r.uppercase !== undefined ? Boolean(r.uppercase) : base.uppercase,
      paddingX: Math.round(clampNum(r.paddingX, 2, 64, base.paddingX)),
      paddingY: Math.round(clampNum(r.paddingY, 2, 48, base.paddingY)),
      cornerRadius: Math.round(clampNum(r.cornerRadius, 0, 36, base.cornerRadius)),
      bgOpacity: Math.round(clampNum(r.bgOpacity, 0, 100, base.bgOpacity)),
      borderWidth: Number(clampNum(r.borderWidth, 0, 8, base.borderWidth).toFixed(1)),
      borderAlign: ['center', 'outside', 'inside'].includes(r.borderAlign) ? r.borderAlign : (base.borderAlign || 'center'),
      borderJoin: ['round', 'miter', 'bevel'].includes(r.borderJoin) ? r.borderJoin : (base.borderJoin || 'round'),
      accentSide: ACCENT_SIDES.includes(r.accentSide) ? r.accentSide : base.accentSide,
      leaderX: Math.round(clampNum(r.leaderX, -240, 240, base.leaderX)),
      leaderY: Math.round(clampNum(r.leaderY, -240, 240, base.leaderY)),
      orientationMode: ORIENTATION_MODES.includes(r.orientationMode) ? r.orientationMode : base.orientationMode
    };
  }

  function getDefaultProfileSet() {
    const out = {};
    for (let i = 0; i < CATEGORY_IDS.length; i++) {
      const id = CATEGORY_IDS[i];
      out[id] = Object.assign({}, DEFAULT_PROFILES[id]);
    }
    return out;
  }

  function normalizeProfileSet(rawSet) {
    const src = rawSet && typeof rawSet === 'object' ? rawSet : {};
    const out = {};
    for (let i = 0; i < CATEGORY_IDS.length; i++) {
      const id = CATEGORY_IDS[i];
      out[id] = normalizeCategoryProfile(id, src[id]);
    }
    return out;
  }

  function getThemePairing(paletteId) {
    const pair = THEME_PAIRINGS[String(paletteId || '')];
    if (!pair) return null;
    const out = {};
    for (let i = 0; i < CATEGORY_IDS.length; i++) {
      const id = CATEGORY_IDS[i];
      out[id] = normalizeCategoryProfile(id, pair[id]);
    }
    return out;
  }

  function containsRtlText(text) {
    return /[\u0590-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(String(text || ''));
  }

  const LabelStyleCatalog = {
    SCHEMA_FORMAT: 1,
    CATEGORIES,
    CATEGORY_IDS,
    PLATE_STYLES,
    PLATE_IDS,
    MOTION_STYLES,
    MOTION_IDS,
    ACCENT_SIDES,
    ORIENTATION_MODES,
    DEFAULT_PROFILES,
    THEME_PAIRINGS,
    normalizeCategoryProfile,
    normalizeProfileSet,
    getDefaultProfileSet,
    getThemePairing,
    containsRtlText
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { LabelStyleCatalog };
  }
  if (typeof window !== 'undefined') {
    window.LabelStyleCatalog = LabelStyleCatalog;
  }
})();

