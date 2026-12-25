'use strict';

/**
 * OpenGeo Regression Suite: Universal Label Appear/Disappear Timing Controls
 * & Interactive IN/OUT Markers across ALL 5 Label Categories.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '../../..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  PASS: ${name}`);
}

function mkProp(v) {
  return { value: v, expression: '', numKeys: 0, setValue(n) { this.value = n; }, setValueAtTime(_t, n) { this.value = n; } };
}
function mkMarkerProp() {
  const keys = [];
  return {
    get numKeys() { return keys.length; },
    keyTime(i) { return keys[i - 1].time; },
    keyValue(i) { return keys[i - 1].val; },
    setValueAtTime(t, val) {
      const idx = keys.findIndex(k => Math.abs(k.time - t) < 1e-6);
      if (idx >= 0) keys[idx] = { time: t, val };
      else keys.push({ time: t, val });
      keys.sort((a, b) => a.time - b.time);
    },
    removeKey(i) { keys.splice(i - 1, 1); },
    _keys: keys
  };
}
function mkVectorNode(name) {
  const children = [];
  const props = {};
  return {
    name, matchName: name, _children: children, _props: props,
    addProperty(m) { const c = mkVectorNode(m); children.push(c); return c; },
    property(k) {
      if (k === 'ADBE Vectors Group' || k === 'Contents') {
        if (!props._c) props._c = mkVectorNode('ADBE Vectors Group');
        return props._c;
      }
      return children.find(c => c.matchName === k || c.name === k) || (props[k] || (props[k] = mkProp(0)));
    }
  };
}
function mkFx() {
  const list = [];
  return {
    _list: list,
    addProperty(m) {
      const sub = mkProp(0);
      const eff = { name: m, matchName: m, property() { return sub; } };
      list.push(eff);
      return eff;
    },
    property(n) { return list.find(e => e.name === n) || null; }
  };
}

console.log('--- OpenGeo Label Timing & Markers Suite ---');

test('LabelStyleCatalog exposes useMarkers, displayDuration, fadeOut across all 5 categories', () => {
  const { LabelStyleCatalog: LC } = require(path.join(root, 'client/js/core/LabelStyleCatalog.js'));
  for (const cat of LC.CATEGORY_IDS) {
    const d = LC.DEFAULT_PROFILES[cat];
    assert.strictEqual(d.useMarkers, true, `${cat} default useMarkers must be true`);
    assert.strictEqual(d.fadeOut, true, `${cat} default fadeOut must be true`);
    assert.ok(Number.isFinite(d.displayDuration) && d.displayDuration >= 0.5, `${cat} displayDuration invalid`);
  }
  const n = LC.normalizeCategoryProfile('region', { useMarkers: false, displayDuration: 999, fadeOut: false });
  assert.strictEqual(n.useMarkers, false);
  assert.strictEqual(n.displayDuration, 60);
  assert.strictEqual(n.fadeOut, false);
});

test('Label Studio UI partial & built HTML expose display duration and marker controls', () => {
  for (const rel of ['client/partials/10-modal-label-studio.html', 'client/index.html']) {
    const html = read(rel);
    for (const id of ['og-lbl-display-dur', 'og-lbl-use-markers', 'og-lbl-fade-out']) {
      assert.strictEqual(html.includes(`id="${id}"`), true, `${rel} missing #${id}`);
    }
  }
});

test('labelEngineHost attaches IN/OUT markers & 4 timing controls on ALL 5 categories (even plateStyle=none & motionStyle=none)', () => {
  const compLayers = [];
  function mkLayer(name, textStr, comment, opExpr) {
    const doc = { text: textStr, fontSize: 24, tracking: 0, fillColor: [1, 1, 1], applyStroke: false, strokeColor: [0, 0, 0], strokeWidth: 0 };
    const tf = {
      'Anchor Point': mkProp([0, 0, 0]), 'Position': mkProp([0, 0, 0]), 'Scale': mkProp([100, 100, 100]),
      'Orientation': mkProp([0, 0, 0]), 'X Rotation': mkProp(0), 'Opacity': mkProp(100)
    };
    if (opExpr) tf['Opacity'].expression = opExpr;
    return {
      name, comment: comment || '', threeDLayer: true, shy: false, enabled: true, label: 1, parent: null,
      inPoint: 0, outPoint: 20, _fx: mkFx(), _mk: mkMarkerProp(), _srcText: mkProp(doc), _root: mkVectorNode('ADBE Root Vectors Group'),
      moveAfter() {},
      remove() { const i = compLayers.indexOf(this); if (i >= 0) compLayers.splice(i, 1); },
      property(k) {
        if (k === 'ADBE Effect Parade') return this._fx;
        if (k === 'ADBE Marker' || k === 'Marker') return this._mk;
        if (k === 'ADBE Text Properties') return { property: () => this._srcText };
        if (k === 'ADBE Root Vectors Group') return this._root;
        if (k === 'ADBE Transform Group') return { property: (p) => tf[p] || null };
        return tf[k] || null;
      }
    };
  }
  const mockComp = {
    id: 55, time: 2.0, duration: 20,
    get numLayers() { return compLayers.length; },
    layer(i) { return compLayers[i - 1] || null; },
    layers: { addShape() { const s = mkLayer('BG', '', ''); compLayers.push(s); return s; } }
  };
  const ctx = {
    $: {},
    MarkerValue: function (t) { this.comment = t; this.duration = 0; this.label = 0; },
    ensureComp: () => mockComp,
    withUndoGroup: (_n, fn) => fn(),
    opengeoProp: (l, m, f) => l.property(m) || l.property(f),
    opengeoTransformProp: (l, _m, f) => l.property(f),
    opengeoVectorEscapeExpressionString: (s) => String(s || ''),
    opengeoVectorAddSlider: (fx, n, v) => { const e = fx.addProperty('ADBE Slider Control'); e.name = n; e.property(1).setValue(v); return e; },
    opengeoVectorAddColor: (fx, n, v) => { const e = fx.addProperty('ADBE Color Control'); e.name = n; e.property(1).setValue(v); return e; }
  };
  vm.createContext(ctx);
  vm.runInContext(read('host/modules/labelEngineHost.jsx'), ctx);

  const cases = [
    { cat: 'region', cmt: 'opengeo:feature:reg-1:label:0', op: 'thisComp.layer("REG SHAPE").effect("Visible")(1).value' },
    { cat: 'location', cmt: 'opengeo:pin_child:pin-1:label', op: '' },
    { cat: 'routeEndpoint', cmt: 'opengeo:feature:route-1:start_label', op: 'thisComp.layer("ARC SHAPE").effect("Visible")(1).value' },
    { cat: 'pathStop', cmt: 'opengeo:feature:path-1:stop_0_label', op: 'thisComp.layer("PATH SHAPE").effect("Visible")(1).value' },
    { cat: 'routeHud', cmt: 'opengeo:feature:route-1:counter', op: 'thisComp.layer("ARC SHAPE").effect("Trim End")(1).value' }
  ];

  for (const c of cases) {
    const lyr = mkLayer(`Lbl-${c.cat}`, 'TEST', c.cmt, c.op);
    compLayers.push(lyr);
    const info = ctx.opengeoLabelClassifyLayer(lyr);
    assert.strictEqual(info.category, c.cat);
    assert.strictEqual(info.applyOwnMotion, true, `${c.cat} must have applyOwnMotion=true`);

    // Test plateStyle='none' + motionStyle='none' still adds markers & controls
    const bg = ctx.opengeoLabelAttachToTextLayer(mockComp, lyr, {
      category: c.cat,
      profile: { plateStyle: 'none', motionStyle: 'none', useMarkers: true, displayDuration: 6.5, fadeOut: true },
      addMarkers: true, applyOwnMotion: true, markerStartTime: 2.0, markerDuration: 6.5
    });
    assert.strictEqual(bg, null, `${c.cat} plateStyle=none must return null`);
    assert.strictEqual(lyr._mk.numKeys, 2, `${c.cat} must have IN and OUT markers`);
    assert.strictEqual(lyr._mk.keyValue(1).comment, 'IN');
    assert.strictEqual(lyr._mk.keyValue(1).label, 9);
    assert.strictEqual(lyr._mk.keyTime(1), 2.0);
    assert.strictEqual(lyr._mk.keyValue(2).comment, 'OUT');
    assert.strictEqual(lyr._mk.keyValue(2).label, 11);
    assert.strictEqual(lyr._mk.keyTime(2), 8.5);
    for (const effName of ['Use Label IN/OUT Markers', 'Auto-Hide at OUT Marker', 'Label Motion Duration', 'Label Display Duration (s)']) {
      assert.ok(lyr._fx.property(effName), `${c.cat} missing Effect Control "${effName}"`);
    }
    const opEx = lyr.property('Opacity').expression;
    assert.strictEqual(opEx.includes('(function'), false, 'AE expression must not use IIFE');
    assert.strictEqual(opEx.includes('Use Label IN/OUT Markers'), true);
    if (c.cat === 'location') assert.strictEqual(opEx.includes('Show Pin'), true);
    else if (c.cat === 'routeHud') assert.strictEqual(opEx.includes('Trim End'), true);
    else assert.strictEqual(opEx.includes('Show Label'), true);

    // slide-up applies idempotently and cleans up when switching to fade
    ctx.opengeoLabelApplyMotionToText(lyr, { motionStyle: 'slide-up', motionDuration: 0.4, displayDuration: 6.5 }, true, c.cat);
    assert.strictEqual(lyr.property('Anchor Point').expression.includes('/* OG_SLIDE_UP */'), true);
    ctx.opengeoLabelApplyMotionToText(lyr, { motionStyle: 'slide-up', motionDuration: 0.4, displayDuration: 6.5 }, true, c.cat);
    assert.strictEqual((lyr.property('Anchor Point').expression.match(/\/\* OG_SLIDE_UP \*\//g) || []).length, 1, 'slide-up must not stack');
    ctx.opengeoLabelApplyMotionToText(lyr, { motionStyle: 'fade', motionDuration: 0.4, displayDuration: 6.5 }, true, c.cat);
    assert.strictEqual(lyr.property('Anchor Point').expression.includes('/* OG_SLIDE_UP */'), false, 'fade must remove slide-up wrapper');

    // applyCategoryLive preserves IN time and updates OUT to tIn + new displayDuration
    const res = JSON.parse(ctx.opengeoLabelApplyCategoryLive(55, c.cat, {
      plateStyle: 'none', motionStyle: 'fade', motionDuration: 0.5, displayDuration: 9.0, useMarkers: true, fadeOut: true
    }, {}, []));
    assert.strictEqual(res.updated, 1);
    assert.strictEqual(lyr._mk.keyTime(1), 2.0, 'IN marker time must be preserved');
    assert.strictEqual(lyr._mk.keyTime(2), 11.0, 'OUT marker must move to tIn + displayDuration');
  }
});

test('all 5 label creation host modules wire addMarkers=true, applyOwnMotion=true and remain pure ASCII ES3', () => {
  for (const rel of [
    'host/modules/labelEngineHost.jsx',
    'host/modules/vectorHost.jsx',
    'host/modules/spatialPinHost.jsx',
    'host/modules/route/routeEndpointsHost.jsx',
    'host/modules/path/pathStopsHost.jsx',
    'host/modules/vector/vectorRigTimeline.jsx'
  ]) {
    const src = read(rel);
    assert.strictEqual(/[^\x00-\x7F]/.test(src), false, `${rel} must be pure ASCII`);
    assert.strictEqual(src.includes('addMarkers: true'), true, `${rel} must pass addMarkers: true`);
    assert.strictEqual(src.includes('applyOwnMotion: true'), true, `${rel} must pass applyOwnMotion: true`);
  }
});

test('all 7 label plate shapes bind to live Label Plate BG / Accent / Border Color controls and recolor in-place', () => {
  const compLayers = [];
  function mkLayer(name, comment) {
    const doc = { text: 'ORAN', fontSize: 24, tracking: 0, fillColor: [1, 1, 1], applyFill: true, applyStroke: true, strokeColor: [0, 0, 0], strokeWidth: 2 };
    const tf = {
      'Anchor Point': mkProp([0, 0, 0]), 'Position': mkProp([0, 0, 0]), 'Scale': mkProp([100, 100, 100]),
      'Orientation': mkProp([0, 0, 0]), 'X Rotation': mkProp(0), 'Opacity': mkProp(100)
    };
    const layer = {
      name, comment: comment || '', threeDLayer: true, shy: false, enabled: true, label: 1, parent: null,
      inPoint: 0, outPoint: 20, _fx: mkFx(), _mk: mkMarkerProp(), _srcText: mkProp(doc), _root: mkVectorNode('ADBE Root Vectors Group'),
      moveAfter() {},
      remove() { const i = compLayers.indexOf(this); if (i >= 0) compLayers.splice(i, 1); },
      property(k) {
        if (k === 'ADBE Effect Parade') return this._fx;
        if (k === 'ADBE Marker' || k === 'Marker') return this._mk;
        if (k === 'ADBE Text Properties') return { property: () => this._srcText };
        if (k === 'ADBE Root Vectors Group') return this._root;
        if (k === 'ADBE Transform Group') return { property: (p) => tf[p] || null };
        return tf[k] || null;
      }
    };
    Object.defineProperty(layer._root, 'numProperties', { get() { return this._children.length; } });
    const origProp = layer._root.property.bind(layer._root);
    layer._root.property = (k) => (typeof k === 'number' ? layer._root._children[k - 1] || null : origProp(k));
    return layer;
  }
  const mockComp = {
    id: 88, time: 0, duration: 20,
    get numLayers() { return compLayers.length; },
    layer(i) { return compLayers[i - 1] || null; },
    layers: { addShape() { const s = mkLayer('BG', ''); compLayers.push(s); return s; } }
  };
  const ctx = {
    $: {},
    MarkerValue: function (t) { this.comment = t; this.duration = 0; this.label = 0; },
    ensureComp: () => mockComp,
    withUndoGroup: (_n, fn) => fn(),
    opengeoProp: (l, m, f) => l.property(m) || l.property(f),
    opengeoTransformProp: (l, _m, f) => l.property(f),
    opengeoVectorEscapeExpressionString: (s) => String(s || ''),
    opengeoVectorAddSlider: (fx, n, v) => { const e = fx.addProperty('ADBE Slider Control'); e.name = n; e.property(1).setValue(v); return e; },
    opengeoVectorAddColor: (fx, n, v) => { const e = fx.addProperty('ADBE Color Control'); e.name = n; e.property(1).setValue(v); return e; }
  };
  vm.createContext(ctx);
  vm.runInContext(read('host/modules/labelEngineHost.jsx'), ctx);

  const txt = mkLayer('Region Label', 'opengeo:feature:reg-c:label:0');
  compLayers.push(txt);
  for (const style of ['box', 'accent-bar', 'pointer', 'leader-elbow', 'underline-tag', 'hud-brackets']) {
    const bg = ctx.opengeoLabelAttachToTextLayer(mockComp, txt, {
      category: 'region',
      bgComment: 'opengeo:feature:reg-c:label_bg:0',
      plateBg: [0.05, 0.05, 0.08, 1],
      plateText: [1, 1, 1, 1],
      accentColor: [0.06, 0.72, 0.5, 1],
      borderColor: [0.06, 0.72, 0.5, 1],
      profile: { plateStyle: style, motionStyle: 'fade', borderWidth: 2, borderAlign: style === 'box' ? 'outside' : 'center' }
    });
    assert.ok(txt._fx.property('Label Plate BG'), `${style} missing Label Plate BG`);
    assert.ok(txt._fx.property('Label Accent Color'), `${style} missing Label Accent Color`);
    assert.ok(txt._fx.property('Label Border Color'), `${style} missing Label Border Color`);
    const dump = JSON.stringify(bg._root);
    assert.strictEqual(dump.includes('Label Plate BG'), true, `${style} Callout Plate must bind Label Plate BG`);
    if (style === 'box') assert.strictEqual(dump.includes('Label Border Color'), true, 'box must bind Label Border Color');
    else assert.strictEqual(dump.includes('Label Accent Color'), true, `${style} must bind Label Accent Color`);

    ctx.opengeoLabelPatchPlateColorsInPlace(bg, mockComp, [0.95, 0.94, 0.9, 1], [0.85, 0.15, 0.15, 1], [0.85, 0.15, 0.15, 1]);
    assert.deepStrictEqual(Array.from(txt._fx.property('Label Plate BG').property(1).value).slice(0, 3), [0.95, 0.94, 0.9]);
    assert.deepStrictEqual(Array.from(txt._fx.property('Label Accent Color').property(1).value).slice(0, 3), [0.85, 0.15, 0.15]);
    assert.deepStrictEqual(Array.from(txt._fx.property('Label Border Color').property(1).value).slice(0, 3), [0.85, 0.15, 0.15]);
    bg.remove();
  }

  ctx.opengeoLabelPatchTextColorsInPlace(txt, mockComp, [0.1, 0.1, 0.12, 1], [0.95, 0.94, 0.9, 1], [0.85, 0.15, 0.15, 1]);
  assert.deepStrictEqual(Array.from(txt._srcText.value.fillColor), [0.1, 0.1, 0.12]);
  assert.strictEqual(txt._srcText.value.applyStroke, false, 'Plate-backed text must stay crisp without outline stroke');

  txt._srcText.value.applyStroke = true;
  ctx.opengeoLabelPatchTextColorsInPlace(txt, mockComp, [0.1, 0.1, 0.12, 1], [0.95, 0.94, 0.9, 1], [0.85, 0.15, 0.15, 1]);
  assert.deepStrictEqual(Array.from(txt._srcText.value.strokeColor), [0.95, 0.94, 0.91], 'Text-only label on light plateBg must flip halo stroke to light');
});

test('vectorFeatureLifecycle patches label_bg and ColorPaletteService propagates plateBg/plateText/labels', () => {
  const vfl = read('host/modules/vector/vectorFeatureLifecycle.jsx');
  assert.strictEqual(vfl.includes("role.indexOf('label_bg:') === 0"), true);
  assert.strictEqual(vfl.includes('opengeoLabelPatchPlateColorsInPlace'), true);
  const cps = read('client/js/core/ColorPaletteService.js');
  assert.strictEqual(cps.includes('plateBg: plateBgRgba, plateText: plateTextRgba, accentColor: safeAccentRgba'), true);
  assert.strictEqual(cps.includes('this.syncAEController(app, pal'), true);
  const leh = read('host/modules/labelEngineHost.jsx');
  assert.strictEqual(leh.includes("opengeoThemeColorExpr('Theme Plate BG'") && leh.includes("opengeoThemeColorExpr('Theme Plate Text'"), true);
  const routeEp = read('host/modules/route/routeEndpointsHost.jsx');
  assert.strictEqual(routeEp.includes("role === 'counter_bg'"), true);
  const pathH = read('host/modules/pathHost.jsx');
  assert.strictEqual(pathH.includes("role === 'counter_bg'"), true);
});

console.log(`\n[label-timing-markers] ALL ${passed} tests PASSED.`);

