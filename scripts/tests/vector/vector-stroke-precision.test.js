'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '../../..');
const { ColorPaletteCatalog } = require(path.join(ROOT, 'client/js/core/ColorPaletteCatalog.js'));
const { LabelStyleCatalog } = require(path.join(ROOT, 'client/js/core/LabelStyleCatalog.js'));
const GeoJSONEngine = require(path.join(ROOT, 'client/js/core/GeoJSONEngine.js'));
const { GeoJSONPayloadBuilder } = require(path.join(ROOT, 'client/js/core/GeoJSONPayloadBuilder.js'));

function loadHostStyleEngine() {
  const src = fs.readFileSync(path.join(ROOT, 'host/modules/vector/vectorStyleEngine.jsx'), 'utf8');
  const ctx = {
    $: { _opengeo: { vector: {} } },
    Math,
    Number,
    isNaN,
    opengeoTransformProp: () => ({ expression: '' }),
    opengeoVectorAddCheckbox: (fx, name, val) => fx.add('checkbox', name, val ? 1 : 0),
    opengeoVectorAddSlider: (fx, name, val) => fx.add('slider', name, val),
    opengeoVectorAddColor: (fx, name, val) => fx.add('color', name, val)
  };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return ctx.$._opengeo.vector.styleEngine;
}

function makeMockProp(name, initial) {
  return {
    name,
    value: initial,
    expression: '',
    setValue(v) { this.value = v; }
  };
}

function makeMockStroke() {
  const props = {
    'ADBE Vector Stroke Line Join': makeMockProp('Line Join', 1),
    'ADBE Vector Stroke Line Cap': makeMockProp('Line Cap', 1),
    'ADBE Vector Stroke Width': makeMockProp('Stroke Width', 2),
    'ADBE Vector Stroke Color': makeMockProp('Color', [1, 1, 1, 1]),
    'ADBE Vector Stroke Opacity': makeMockProp('Opacity', 100)
  };
  return {
    matchName: 'ADBE Vector Graphic - Stroke',
    _props: props,
    property(k) { return props[k] || null; }
  };
}

function loadHostPathBuilder() {
  const src = fs.readFileSync(path.join(ROOT, 'host/modules/vector/vectorPathBuilder.jsx'), 'utf8');
  function Shape() { this.vertices = []; this.inTangents = []; this.outTangents = []; this.closed = false; }
  const ctx = { $: { _opengeo: { vector: {} } }, Math, Number, isNaN, isFinite, Shape };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return ctx.$._opengeo.vector.pathBuilder;
}

function evalStrokeExpr(expr, { zoom, strokeWidth, strokeScalePct = 100, scaleWithZoom = 0, refZoom = 6, divisor = 32 }) {
  const scalePct = ((divisor * 100) / 1024) * Math.pow(2, zoom);
  const effects = {
    'Stroke Width': strokeWidth,
    'Stroke Scale %': strokeScalePct,
    'Scale Stroke with Zoom': scaleWithZoom,
    'Reference Zoom': refZoom
  };
  const ctx = {
    Math,
    value: 999,
    transform: { scale: [scalePct, scalePct, scalePct] },
    effect: (name) => () => ({ value: effects[name] })
  };
  vm.createContext(ctx);
  return vm.runInContext(expr, ctx);
}

function run() {
  // 1. AE host styleEngine: Round Join/Cap, Stroke Scale %, Scale Stroke with Zoom, zero fallback safety
  const engine = loadHostStyleEngine();
  assert.strictEqual(typeof engine.buildStrokeWidthExpression, 'function');
  assert.strictEqual(typeof engine.configureStrokeStyle, 'function');
  assert.strictEqual(typeof engine.healLayerStrokes, 'function');

  const added = {};
  const fx = {
    add(kind, name, val) { added[name] = { kind, val }; return added[name]; },
    addProperty() { return { name: '', property: () => ({ setValue() {} }) }; }
  };
  const layer = { property: (k) => (k === 'ADBE Effect Parade' ? fx : null) };
  engine.attachStyleControls(layer, { strokeWidth: 0, referenceZoom: 10, scaleStrokeWithZoom: true }, { fillOpacity: 50, strokeOpacity: 100 });
  assert.strictEqual(added['Stroke Width'].val, 0, 'strokeWidth: 0 must stay 0 (no || 3 bug)');
  assert.strictEqual(added['Stroke Scale %'].val, 100, 'Stroke Scale % must default to 100');
  assert.strictEqual(added['Scale Stroke with Zoom'].val, 1, 'Scale Stroke with Zoom checkbox must reflect payload');

  const stroke = makeMockStroke();
  engine.configureStrokeStyle(stroke, { strokeWidth: 1.5, referenceZoom: 10 });
  assert.strictEqual(stroke._props['ADBE Vector Stroke Line Join'].value, 2, 'Line Join must be Round (2)');
  assert.strictEqual(stroke._props['ADBE Vector Stroke Line Cap'].value, 2, 'Line Cap must be Round (2)');
  assert.ok(stroke._props['ADBE Vector Stroke Width'].value < 0.1, 'static fallback at Z=10 must be tiny (< 0.1), never 2.0');
  assert.ok(stroke._props['ADBE Vector Stroke Width'].expression.includes('Stroke Scale %'));

  // 2. Expression math across zoom levels & 0.01 precision
  const expr = engine.buildStrokeWidthExpression();
  const s10 = 3.125 * Math.pow(2, 10) / 100;
  const localFixed = evalStrokeExpr(expr, { zoom: 10, strokeWidth: 0.01, strokeScalePct: 100, scaleWithZoom: 0 });
  assert.ok(Math.abs(localFixed * s10 - 0.01) < 1e-6, '0.01 screen px stroke must stay exact at Z=10');

  const localScaledPct = evalStrokeExpr(expr, { zoom: 10, strokeWidth: 1.0, strokeScalePct: 15, scaleWithZoom: 0 });
  assert.ok(Math.abs(localScaledPct * s10 - 0.15) < 1e-6, 'Stroke Scale % = 15% must give 0.15px');

  const sLow = 3.125 * Math.pow(2, 2) / 100;
  const screenAtLow = evalStrokeExpr(expr, { zoom: 2, strokeWidth: 2.0, scaleWithZoom: 1, refZoom: 6 }) * sLow;
  const sRef = 3.125 * Math.pow(2, 6) / 100;
  const screenAtRef = evalStrokeExpr(expr, { zoom: 6, strokeWidth: 2.0, scaleWithZoom: 1, refZoom: 6 }) * sRef;
  assert.ok(screenAtLow < screenAtRef, 'Scale Stroke with Zoom must thin borders when zooming out');

  // 3. vectorHost.jsx attaches style controls BEFORE per-feature stroke expressions
  const vhSrc = fs.readFileSync(path.join(ROOT, 'host/modules/vectorHost.jsx'), 'utf8');
  const attachIdx = vhSrc.indexOf('styleEng.attachStyleControls');
  const loopIdx = vhSrc.indexOf('for (var i = 0; i < features.length; i++)');
  assert.ok(attachIdx > -1 && attachIdx < loopIdx, 'attachStyleControls must execute before per-feature stroke loop');

  // 4. Client precision (0.01) & pure ASCII check on modified JSX
  const normDna = ColorPaletteCatalog.normalizeStyleDna({ regionStrokeWidth: 0.01 });
  assert.strictEqual(normDna.regionStrokeWidth, 0.01, 'ColorPaletteCatalog must preserve 0.01 stroke width');
  const meta = GeoJSONEngine.resolveFeatureMetadata({ type: 'Feature', properties: { name: 'Test', 'stroke-width': 0.05 }, geometry: { type: 'Point', coordinates: [0, 0] } }, 0);
  assert.strictEqual(meta.strokeWidth, 0.05, 'GeoJSONEngine must preserve 0.05 stroke width');

  for (const rel of [
    'host/modules/vector/vectorStyleEngine.jsx',
    'host/modules/vector/vectorFeatureLifecycle.jsx',
    'host/modules/vectorHost.jsx',
    'host/modules/vector/vectorPathBuilder.jsx',
    'host/modules/vector/vectorExpressions.jsx',
    'host/modules/route/routeRigHost.jsx',
    'host/modules/path/pathRoadStylingHost.jsx',
    'host/modules/labelEngineHost.jsx',
    'host/modules/pin/spatialPinGeometryHost.jsx',
    'host/modules/spatialPinHost.jsx'
  ]) {
    const jsx = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.strictEqual(/[^\x00-\x7F]/.test(jsx), false, `${rel} must remain pure ASCII`);
    assert.strictEqual(/instanceof\s+Array/.test(jsx), false, `${rel} must avoid instanceof Array`);
  }

  // 4c. Enum resolvers & Offset Paths alignment expression (Center / Outside / Inside)
  assert.strictEqual(engine.resolveLineJoinCode('round'), 2);
  assert.strictEqual(engine.resolveLineJoinCode('miter'), 1);
  assert.strictEqual(engine.resolveLineJoinCode('bevel'), 3);
  assert.strictEqual(engine.resolveLineCapCode('round'), 2);
  assert.strictEqual(engine.resolveLineCapCode('butt'), 1);
  assert.strictEqual(engine.resolveLineCapCode('projecting'), 3);
  assert.strictEqual(engine.resolveStrokeAlignCode('center'), 0);
  assert.strictEqual(engine.resolveStrokeAlignCode('outside'), 1);
  assert.strictEqual(engine.resolveStrokeAlignCode('inside'), -1);

  const offExpr = engine.buildStrokeOffsetExpression(0.03);
  const evalOffset = (alignVal) => {
    const scPct = ((0.03 * 100) / 1024) * Math.pow(2, 13);
    const ctx = {
      Math,
      value: 0,
      transform: { scale: [scPct, scPct, scPct] },
      effect: (n) => () => ({ value: n === 'Stroke Align' ? alignVal : (n === 'Stroke Width' ? 4 : (n === 'Stroke Scale %' ? 100 : 0)) })
    };
    vm.createContext(ctx);
    return vm.runInContext(offExpr, ctx);
  };
  assert.strictEqual(evalOffset(0), 0, 'Center align must short-circuit offset to 0');
  assert.ok(evalOffset(1) > 0, 'Outside align must return positive +0.5 * swLocal offset');
  assert.ok(evalOffset(-1) < 0, 'Inside align must return negative -0.5 * swLocal offset');
  assert.ok(Math.abs(evalOffset(1) + evalOffset(-1)) < 1e-9, 'Outside and Inside offsets must be symmetric');

  // 4d. vectorHost.jsx isolates Stroke Group + Offset Paths away from Fill Group
  assert.ok(vhSrc.includes('ADBE Vector Filter - Offset'), 'vectorHost must add Offset Paths operator inside Stroke Group');
  assert.ok(vhSrc.includes('Fill Group') && vhSrc.includes('Stroke Group'), 'vectorHost must isolate Fill and Stroke groups');

  // 4e. ColorPaletteCatalog & LabelStyleCatalog normalize alignment/join properties
  const normDna2 = ColorPaletteCatalog.normalizeStyleDna({ regionStrokeAlign: 'outside', regionStrokeJoin: 'bevel', routeStrokeWidth: 0.5 });
  assert.strictEqual(normDna2.regionStrokeAlign, 'outside');
  assert.strictEqual(normDna2.regionStrokeJoin, 'bevel');
  assert.strictEqual(normDna2.routeStrokeWidth, 0.5);
  const normLbl = LabelStyleCatalog.normalizeCategoryProfile('region', { borderAlign: 'inside', borderJoin: 'miter' });
  assert.strictEqual(normLbl.borderAlign, 'inside');
  assert.strictEqual(normLbl.borderJoin, 'miter');

  // 4b. Local anchor-centered frame math for city/municipality polygons (e.g. Oran at Z=13)
  const pb = loadHostPathBuilder();
  const oranRing = [[130500, 102000], [130560, 102000], [130560, 102060], [130500, 102060]];
  const frame = pb.computeLocalFrame([{ rings: [oranRing] }]);
  assert.ok(frame && Math.abs(frame.divisor - 0.03) < 1e-6, `expected divisor=0.03 for span=60, got ${frame && frame.divisor}`);
  assert.strictEqual(frame.originX, 130530);
  assert.strictEqual(frame.originY, 102030);
  const oranShape = pb.buildBezierShape(oranRing, true, frame);
  assert.strictEqual(oranShape.vertices[0][0], -1000, 'centered vertex must sit at -1000px native AE space');
  assert.strictEqual(oranShape.vertices[1][0], 1000, 'centered vertex must sit at +1000px native AE space');

  // Verify exact screen-space equivalence & healthy stroke width (~10.4px instead of 0.0097px!)
  const z13 = 13;
  const localScalePct = ((frame.divisor * 100) / 1024) * Math.pow(2, z13);
  assert.ok(localScalePct > 20 && localScalePct < 30, `expected healthy ~24% scale at Z=13, got ${localScalePct}%`);
  const localExpr = engine.buildStrokeWidthExpression(frame.divisor);
  const aeStrokeW = evalStrokeExpr(localExpr, { zoom: z13, strokeWidth: 2.5, scaleWithZoom: 0, divisor: frame.divisor });
  assert.ok(aeStrokeW > 10 && aeStrokeW < 11, `expected healthy ~10.4px AE stroke width at Z=13, got ${aeStrokeW}`);
  assert.ok(Math.abs(aeStrokeW * (localScalePct / 100) - 2.5) < 1e-6, 'screen stroke must equal exact 2.5px');

  // Screen position of vertex[0] matches world projection to < 1e-6
  const camX = 130520, camY = 102025, mapPosX = 960, mapPosY = 540;
  const sWorld = (Math.pow(2, z13) * 256) / 262144;
  const layerPosX = mapPosX + (frame.originX - camX) * sWorld;
  const layerPosY = mapPosY + (frame.originY - camY) * sWorld;
  const vxScreen = layerPosX + oranShape.vertices[0][0] * (localScalePct / 100);
  const vyScreen = layerPosY + oranShape.vertices[0][1] * (localScalePct / 100);
  const expectedVx = mapPosX + (oranRing[0][0] - camX) * sWorld;
  const expectedVy = mapPosY + (oranRing[0][1] - camY) * sWorld;
  assert.ok(Math.abs(vxScreen - expectedVx) < 1e-6 && Math.abs(vyScreen - expectedVy) < 1e-6, 'local frame vertex projection must be exact');

  // Scale Stroke with Zoom thins properly when zooming out from Z=13 to Z=9 using local divisor
  const localAt13 = evalStrokeExpr(localExpr, { zoom: 13, strokeWidth: 2.5, scaleWithZoom: 1, refZoom: 13, divisor: frame.divisor }) * (((frame.divisor * 100) / 1024) * Math.pow(2, 13) / 100);
  const localAt9 = evalStrokeExpr(localExpr, { zoom: 9, strokeWidth: 2.5, scaleWithZoom: 1, refZoom: 13, divisor: frame.divisor }) * (((frame.divisor * 100) / 1024) * Math.pow(2, 9) / 100);
  assert.ok(localAt9 < localAt13, 'local frame Scale Stroke with Zoom must thin borders when zooming out');

  // World-scale polygon clamps divisor to 32
  const worldFrame = pb.computeLocalFrame([{ rings: [[[0, 0], [262144, 0], [262144, 262144], [0, 262144]]] }]);
  assert.strictEqual(worldFrame.divisor, 32, 'full-world polygon must clamp divisor to 32');

  // 5. Smart density defaults in GeoJSONPayloadBuilder
  const mockBuilder = Object.assign({}, GeoJSONPayloadBuilder, {
    app: { session: { mapState: { compZoom: 6 } } },
    _getGeoJSONLayerName: (n) => n,
    _getActivePaletteColors: () => ({ fill: [0.1, 0.7, 0.5, 1], stroke: [1, 1, 1, 1], label: [1, 1, 1], fillOpacity: 65, strokeWidth: 2.5 }),
    _hashText: () => 'abc123',
    _collectGeoJSONGeometry: (g, groups) => groups.polygons.push([[[0, 0], [1, 0], [1, 1], [0, 0]]]),
    _getPayloadAnchor: () => ({ lat: 0, lng: 0, point: [0, 0] }),
    _getGeoJSONEngine: () => GeoJSONEngine
  });
  const makeFeats = (n) => Array.from({ length: n }, (_, i) => ({
    type: 'Feature',
    properties: { name: `F${i}` },
    geometry: { type: 'Polygon', coordinates: [[[i * 0.1, 0], [i * 0.1 + 0.05, 0], [i * 0.1 + 0.05, 0.05], [i * 0.1, 0]]] }
  }));
  const p58 = mockBuilder._buildCustomGeoJSONPayload({ ok: true, features: makeFeats(58) }, 'dz.geojson', { mode: 'separate', selectedFeatures: makeFeats(58) });
  assert.strictEqual(p58.strokeWidth, 1.0, '58-region GeoJSON should default strokeWidth to 1.0');
  assert.strictEqual(p58.scaleStrokeWithZoom, true, '58-region GeoJSON should enable scaleStrokeWithZoom');

  const p100 = mockBuilder._buildCustomGeoJSONPayload({ ok: true, features: makeFeats(100) }, 'communes.geojson', { mode: 'separate', selectedFeatures: makeFeats(100) });
  assert.strictEqual(p100.strokeWidth, 0.5, '100-region GeoJSON should default strokeWidth to 0.5');
  assert.strictEqual(p100.scaleStrokeWithZoom, true);

  console.log('[PASS] vector-stroke-precision.test.js (all assertions passed)');
}

run();
