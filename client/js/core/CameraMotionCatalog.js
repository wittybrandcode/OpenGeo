/**
 * OpenGeo — CameraMotionCatalog (Ring 2: 13-camera-motion-studio)
 *
 * Pure catalog of 12 studio-grade 5-DOF camera motion presets across 4 categories
 * plus reusable per-channel temporal easing profiles.
 * Zero DOM, zero After Effects, zero network dependencies.
 */
(function () {
  'use strict';

  const CATEGORIES = Object.freeze([
    { id: 'all', label: 'All' },
    { id: 'reveal', label: 'Reveal' },
    { id: 'orbit', label: 'Orbit' },
    { id: 'travel', label: 'Travel' },
    { id: 'scene', label: 'Scene' }
  ]);

  const EASING_PROFILES = Object.freeze({
    cinematic: Object.freeze({
      id: 'cinematic',
      label: 'Cinematic Smooth',
      channels: Object.freeze({
        lat: { type: 'BEZIER', inSpeed: 0, inInfluence: 72, outSpeed: 0, outInfluence: 72 },
        lng: { type: 'BEZIER', inSpeed: 0, inInfluence: 72, outSpeed: 0, outInfluence: 72 },
        zoom: { type: 'BEZIER', inSpeed: 0, inInfluence: 75, outSpeed: 0, outInfluence: 75 },
        pitch: { type: 'BEZIER', inSpeed: 0, inInfluence: 65, outSpeed: 0, outInfluence: 80 },
        bearing: { type: 'BEZIER', inSpeed: 0, inInfluence: 65, outSpeed: 0, outInfluence: 75 }
      }),
      previewCurve: 'smooth'
    }),
    'expo-out': Object.freeze({
      id: 'expo-out',
      label: 'Expo Out (Dive)',
      channels: Object.freeze({
        lat: { type: 'BEZIER', inSpeed: 0, inInfluence: 88, outSpeed: 0, outInfluence: 18 },
        lng: { type: 'BEZIER', inSpeed: 0, inInfluence: 88, outSpeed: 0, outInfluence: 18 },
        zoom: { type: 'BEZIER', inSpeed: 0, inInfluence: 92, outSpeed: 0, outInfluence: 15 },
        pitch: { type: 'BEZIER', inSpeed: 0, inInfluence: 85, outSpeed: 0, outInfluence: 22 },
        bearing: { type: 'BEZIER', inSpeed: 0, inInfluence: 80, outSpeed: 0, outInfluence: 22 }
      }),
      previewCurve: 'expo-out'
    }),
    'smooth-orbit': Object.freeze({
      id: 'smooth-orbit',
      label: 'Smooth Orbit',
      channels: Object.freeze({
        lat: { type: 'BEZIER', inSpeed: 0, inInfluence: 45, outSpeed: 0, outInfluence: 45 },
        lng: { type: 'BEZIER', inSpeed: 0, inInfluence: 45, outSpeed: 0, outInfluence: 45 },
        zoom: { type: 'BEZIER', inSpeed: 0, inInfluence: 55, outSpeed: 0, outInfluence: 55 },
        pitch: { type: 'BEZIER', inSpeed: 0, inInfluence: 60, outSpeed: 0, outInfluence: 60 },
        bearing: { type: 'LINEAR', inSpeed: 0, inInfluence: 33.33, outSpeed: 0, outInfluence: 33.33 }
      }),
      previewCurve: 'linear'
    }),
    'whip-pan': Object.freeze({
      id: 'whip-pan',
      label: 'News Whip-Pan',
      channels: Object.freeze({
        lat: { type: 'BEZIER', inSpeed: 0, inInfluence: 88, outSpeed: 0, outInfluence: 88 },
        lng: { type: 'BEZIER', inSpeed: 0, inInfluence: 88, outSpeed: 0, outInfluence: 88 },
        zoom: { type: 'BEZIER', inSpeed: 0, inInfluence: 82, outSpeed: 0, outInfluence: 82 },
        pitch: { type: 'BEZIER', inSpeed: 0, inInfluence: 78, outSpeed: 0, outInfluence: 78 },
        bearing: { type: 'BEZIER', inSpeed: 0, inInfluence: 80, outSpeed: 0, outInfluence: 80 }
      }),
      previewCurve: 'whip'
    }),
    'ease-in-out': Object.freeze({
      id: 'ease-in-out',
      label: 'Balanced Ease',
      channels: Object.freeze({
        lat: { type: 'BEZIER', inSpeed: 0, inInfluence: 50, outSpeed: 0, outInfluence: 50 },
        lng: { type: 'BEZIER', inSpeed: 0, inInfluence: 50, outSpeed: 0, outInfluence: 50 },
        zoom: { type: 'BEZIER', inSpeed: 0, inInfluence: 50, outSpeed: 0, outInfluence: 50 },
        pitch: { type: 'BEZIER', inSpeed: 0, inInfluence: 50, outSpeed: 0, outInfluence: 50 },
        bearing: { type: 'BEZIER', inSpeed: 0, inInfluence: 50, outSpeed: 0, outInfluence: 50 }
      }),
      previewCurve: 'smooth'
    }),
    linear: Object.freeze({
      id: 'linear',
      label: 'Linear (Constant)',
      channels: Object.freeze({
        lat: { type: 'LINEAR', inSpeed: 0, inInfluence: 33.33, outSpeed: 0, outInfluence: 33.33 },
        lng: { type: 'LINEAR', inSpeed: 0, inInfluence: 33.33, outSpeed: 0, outInfluence: 33.33 },
        zoom: { type: 'LINEAR', inSpeed: 0, inInfluence: 33.33, outSpeed: 0, outInfluence: 33.33 },
        pitch: { type: 'LINEAR', inSpeed: 0, inInfluence: 33.33, outSpeed: 0, outInfluence: 33.33 },
        bearing: { type: 'LINEAR', inSpeed: 0, inInfluence: 33.33, outSpeed: 0, outInfluence: 33.33 }
      }),
      previewCurve: 'linear'
    })
  });

  const PRESETS = Object.freeze([
    {
      id: 'cinematic-push-in',
      name: 'Cinematic Push-In',
      category: 'reveal',
      anchorMode: 'single',
      defaultAnchorRole: 'end',
      badge: '1-Shot',
      description: 'Smooth approach with progressive 3D horizon tilt onto your framed subject.',
      defaultDuration: 4.0,
      defaultStrength: 1.8,
      defaultTilt: 32,
      defaultOrbitDeg: 10,
      defaultDip: 0,
      easingId: 'cinematic',
      svgPath: 'M3 17 L12 8 L21 5'
    },
    {
      id: 'context-pull-back',
      name: 'Context Pull-Back',
      category: 'reveal',
      anchorMode: 'single',
      defaultAnchorRole: 'start',
      badge: '1-Shot',
      description: 'Pulls back gently from a focused point to reveal regional or continental context.',
      defaultDuration: 4.0,
      defaultStrength: 2.2,
      defaultTilt: 0,
      defaultOrbitDeg: -6,
      defaultDip: 0,
      easingId: 'cinematic',
      svgPath: 'M3 5 L12 8 L21 17'
    },
    {
      id: 'satellite-dive',
      name: 'Satellite Dive',
      category: 'reveal',
      anchorMode: 'single',
      defaultAnchorRole: 'end',
      badge: '1-Shot',
      description: 'High-altitude orbital plunge with sharp Expo Out deceleration on arrival.',
      defaultDuration: 3.2,
      defaultStrength: 3.6,
      defaultTilt: 28,
      defaultOrbitDeg: 14,
      defaultDip: 0,
      easingId: 'expo-out',
      svgPath: 'M3 4 Q7 15 21 19'
    },
    {
      id: 'horizon-3d-tilt',
      name: '3D Horizon Tilt',
      category: 'reveal',
      anchorMode: 'single',
      defaultAnchorRole: 'start',
      badge: '1-Shot',
      description: 'Holds location steady while tilting Pitch up into a dramatic 3D perspective.',
      defaultDuration: 3.0,
      defaultStrength: 0.35,
      defaultTilt: 38,
      defaultOrbitDeg: 12,
      defaultDip: 0,
      easingId: 'cinematic',
      svgPath: 'M3 16 L21 16 M4 16 L19 7'
    },
    {
      id: 'hero-orbit',
      name: 'Hero Orbit',
      category: 'orbit',
      anchorMode: 'single',
      defaultAnchorRole: 'start',
      badge: '1-Shot',
      description: 'Elevated turntable orbit circling smoothly around a capital, landmark, or pin.',
      defaultDuration: 5.0,
      defaultStrength: 0.15,
      defaultTilt: 38,
      defaultOrbitDeg: 90,
      defaultDip: 0,
      easingId: 'smooth-orbit',
      svgPath: 'M4 12 A8 4 0 1 0 20 12 A8 4 0 1 0 4 12'
    },
    {
      id: 'documentary-drift',
      name: 'Documentary Drift',
      category: 'orbit',
      anchorMode: 'single',
      defaultAnchorRole: 'start',
      badge: '1-Shot',
      description: 'Subtle continuous lateral glide with gentle breathing zoom for voice-over holds.',
      defaultDuration: 6.0,
      defaultStrength: 0.45,
      defaultTilt: 20,
      defaultOrbitDeg: 8,
      defaultDip: 0,
      easingId: 'linear',
      svgPath: 'M3 14 C8 10 16 14 21 10'
    },
    {
      id: 'spiral-reveal',
      name: 'Spiral Reveal',
      category: 'orbit',
      anchorMode: 'single',
      defaultAnchorRole: 'end',
      badge: '1-Shot',
      description: 'Descending helical reveal combining zoom, pitch, and continuous bearing sweep.',
      defaultDuration: 4.5,
      defaultStrength: 2.0,
      defaultTilt: 36,
      defaultOrbitDeg: 65,
      defaultDip: 0,
      easingId: 'cinematic',
      svgPath: 'M4 17 C6 5 18 5 19 13 C19 17 12 18 11 12'
    },
    {
      id: 'parabolic-fly-to',
      name: 'Parabolic Fly-To',
      category: 'travel',
      anchorMode: 'dual',
      defaultAnchorRole: 'ab',
      badge: 'A -> B',
      description: 'Broadcast-standard flight lifting to a smart midpoint altitude before landing on B.',
      defaultDuration: 3.8,
      defaultStrength: 0,
      defaultTilt: 26,
      defaultOrbitDeg: 0,
      defaultDip: 1.0,
      easingId: 'cinematic',
      svgPath: 'M3 18 Q12 2 21 18'
    },
    {
      id: 'low-altitude-glide',
      name: 'Low-Altitude Glide',
      category: 'travel',
      anchorMode: 'dual',
      defaultAnchorRole: 'ab',
      badge: 'A -> B',
      description: 'Shallow helicopter-style cruise connecting nearby cities or corridor stops.',
      defaultDuration: 4.2,
      defaultStrength: 0,
      defaultTilt: 35,
      defaultOrbitDeg: 0,
      defaultDip: 0.25,
      easingId: 'ease-in-out',
      svgPath: 'M3 16 Q12 11 21 16'
    },
    {
      id: 'news-whip-pan',
      name: 'News Whip-Pan',
      category: 'travel',
      anchorMode: 'dual',
      defaultAnchorRole: 'ab',
      badge: 'A -> B',
      description: 'High-energy newsroom snap transition with steep 88% Bezier velocity.',
      defaultDuration: 1.2,
      defaultStrength: 0,
      defaultTilt: 18,
      defaultOrbitDeg: 0,
      defaultDip: 0.55,
      easingId: 'whip-pan',
      svgPath: 'M3 15 L10 15 L14 9 L21 9'
    },
    {
      id: 'frame-region',
      name: 'Frame Region',
      category: 'scene',
      anchorMode: 'feature',
      defaultAnchorRole: 'feature',
      badge: 'Scene',
      description: 'Automatically computes aspect-aware bounds framing for any GeoJSON region or pin.',
      defaultDuration: 3.2,
      defaultStrength: 0.14,
      defaultTilt: 22,
      defaultOrbitDeg: 0,
      defaultDip: 0.85,
      easingId: 'cinematic',
      svgPath: 'M4 8 L4 4 L8 4 M16 4 L20 4 L20 8 M20 16 L20 20 L16 20 M8 20 L4 20 L4 16'
    },
    {
      id: 'follow-route-path',
      name: 'Follow Arc / Path',
      category: 'scene',
      anchorMode: 'feature',
      defaultAnchorRole: 'feature',
      badge: 'Scene',
      description: 'Tracks any Route Arc or Ground Path with Overview, Lead Follow, or 3D Chase Cam.',
      defaultDuration: 5.0,
      defaultStrength: 0,
      defaultTilt: 34,
      defaultOrbitDeg: 0,
      defaultDip: 0.4,
      easingId: 'ease-in-out',
      svgPath: 'M3 18 C8 6 16 18 21 6'
    }
  ]);

  const CameraMotionCatalog = {
    CATEGORIES,
    EASING_PROFILES,
    PRESETS,

    listCategories() {
      return CATEGORIES.slice();
    },

    listPresets(category) {
      const cat = String(category || 'all').toLowerCase();
      if (!cat || cat === 'all') return PRESETS.slice();
      return PRESETS.filter(p => p.category === cat);
    },

    getPreset(id) {
      const key = String(id || '');
      for (let i = 0; i < PRESETS.length; i++) {
        if (PRESETS[i].id === key) return PRESETS[i];
      }
      return PRESETS[0];
    },

    getEasingProfile(id) {
      const key = String(id || 'cinematic');
      return EASING_PROFILES[key] || EASING_PROFILES.cinematic;
    },

    listEasingProfiles() {
      return Object.keys(EASING_PROFILES).map(k => EASING_PROFILES[k]);
    }
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = CameraMotionCatalog;
  }
  if (typeof window !== 'undefined') {
    window.CameraMotionCatalog = CameraMotionCatalog;
  }
})();

