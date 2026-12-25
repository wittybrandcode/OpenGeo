'use strict';

/**
 * OpenGeo UI Suite: Universal Range Slider Input Box & (-/+) Stepper Enhancement
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '../../..');

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...cls) => cls.forEach(c => set.add(c)),
    remove: (...cls) => cls.forEach(c => set.delete(c)),
    contains: (c) => set.has(c),
    toggle: (c, force) => {
      if (force === undefined) {
        if (set.has(c)) { set.delete(c); return false; }
        set.add(c); return true;
      }
      if (force) set.add(c); else set.delete(c);
      return Boolean(force);
    },
    toString: () => Array.from(set).join(' ')
  };
}

function makeElement(tag, attrs = {}) {
  const listeners = new Map();
  const children = [];
  const el = {
    tagName: String(tag || 'DIV').toUpperCase(),
    nodeType: 1,
    parentNode: null,
    children,
    dataset: {},
    style: {},
    attributes: {},
    classList: makeClassList(),
    _value: attrs.value !== undefined ? String(attrs.value) : '',
    _disabled: Boolean(attrs.disabled),
    type: attrs.type || '',
    id: attrs.id || '',
    min: attrs.min !== undefined ? String(attrs.min) : '',
    max: attrs.max !== undefined ? String(attrs.max) : '',
    step: attrs.step !== undefined ? String(attrs.step) : '',
    readOnly: Boolean(attrs.readOnly),
    get className() { return this.classList.toString(); },
    set className(v) { this.classList = makeClassList(String(v || '').split(/\s+/).filter(Boolean)); },
    setAttribute(k, v) {
      this.attributes[k] = String(v);
      if (k === 'id') this.id = String(v);
      if (k === 'class') this.className = String(v);
    },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null; },
    appendChild(child) {
      if (child.parentNode) {
        const idx = child.parentNode.children.indexOf(child);
        if (idx >= 0) child.parentNode.children.splice(idx, 1);
      }
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    insertBefore(newChild, refChild) {
      const idx = this.children.indexOf(refChild);
      newChild.parentNode = this;
      if (idx >= 0) this.children.splice(idx, 0, newChild);
      else this.children.push(newChild);
      return newChild;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(ev) {
      const arr = (listeners.get(ev.type) || []).slice();
      for (const fn of arr) fn(ev);
      return true;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (sel === 'input[type="number"]' && ch.tagName === 'INPUT' && ch.type === 'number') out.push(ch);
          else if (sel === 'input[type="range"]' && ch.tagName === 'INPUT' && ch.type === 'range') out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
  };
  if (attrs.class) el.className = attrs.class;
  return el;
}

class MockHTMLInputElement {}
Object.defineProperty(MockHTMLInputElement.prototype, 'value', {
  configurable: true,
  get() { return this._value; },
  set(v) { this._value = String(v); }
});
Object.defineProperty(MockHTMLInputElement.prototype, 'disabled', {
  configurable: true,
  get() { return this._disabled; },
  set(v) { this._disabled = Boolean(v); }
});

function makeInput(attrs) {
  const el = makeElement('input', attrs);
  Object.setPrototypeOf(el, MockHTMLInputElement.prototype);
  return el;
}

class MockEvent {
  constructor(type, opts = {}) {
    this.type = type;
    this.bubbles = Boolean(opts.bubbles);
  }
}

const mockDoc = {
  activeElement: null,
  body: makeElement('body'),
  createElement: (tag) => makeElement(tag),
  createElementNS: (_ns, tag) => makeElement(tag),
  querySelectorAll: (sel) => mockDoc.body.querySelectorAll(sel)
};

const sandbox = {
  module: { exports: {} },
  exports: {},
  window: {},
  document: mockDoc,
  HTMLInputElement: MockHTMLInputElement,
  Event: MockEvent,
  setTimeout: () => 1,
  clearTimeout: () => {},
  setInterval: () => 1,
  clearInterval: () => {},
  Math, Number, String, Boolean, Array, Object, isFinite
};
sandbox.global = sandbox;

const src = fs.readFileSync(path.join(root, 'client/js/ui/NumericStepperEnhancer.js'), 'utf8');
vm.runInNewContext(src, sandbox, { filename: 'NumericStepperEnhancer.js' });
const { NumericStepperEnhancer } = sandbox.module.exports;

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  PASS: ${name}`);
}

console.log('--- OpenGeo Range Slider Input & Stepper Suite ---');

test('enhanceRange wraps parameter slider with -, editable input, and + using pure fill SVGs', () => {
  const enh = new NumericStepperEnhancer();
  const parent = makeElement('div');
  const range = makeInput({ id: 'route-arch-curve-input', type: 'range', min: 0, max: 250, step: 5, value: 100, class: 'og-studio-slider' });
  parent.appendChild(range);

  const wrap = enh.enhanceRange(range);
  assert.ok(wrap && wrap.classList.contains('og-range-wrap'));
  assert.strictEqual(wrap.children[0], range);
  const stepper = wrap.children[1];
  assert.ok(stepper && stepper.classList.contains('og-range-stepper'));
  const [decBtn, numInput, incBtn] = stepper.children;
  assert.ok(decBtn.classList.contains('og-range-dec'));
  assert.strictEqual(numInput.type, 'text');
  assert.ok(numInput.classList.contains('og-range-num'));
  assert.strictEqual(numInput.value, '100');
  assert.ok(incBtn.classList.contains('og-range-inc'));

  // Zero stroke in SVG icons
  for (const btn of [decBtn, incBtn]) {
    const svg = btn.children[0];
    assert.strictEqual(svg.tagName, 'SVG');
    assert.strictEqual(svg.getAttribute('stroke'), null);
    for (const shape of svg.children) {
      assert.strictEqual(shape.getAttribute('stroke'), null);
    }
  }
  enh.dispose();
});

test('enhanceRange skips playback scrubbers and explicit opt-out', () => {
  const enh = new NumericStepperEnhancer();
  const parent = makeElement('div');
  const r1 = makeInput({ type: 'range', class: 'og-studio-scrub-input', value: 50 });
  const r2 = makeInput({ type: 'range', class: 'cm-scrub-slider', value: 50 });
  const r3 = makeInput({ type: 'range', value: 50 });
  r3.dataset.ogNoRangeStepper = '1';
  parent.appendChild(r1);
  parent.appendChild(r2);
  parent.appendChild(r3);

  assert.strictEqual(enh.enhanceRange(r1), null);
  assert.strictEqual(enh.enhanceRange(r2), null);
  assert.strictEqual(enh.enhanceRange(r3), null);
  enh.dispose();
});

test('clicking +/- steps decimal & integer ranges with Shift/Alt multipliers and clamps', () => {
  const enh = new NumericStepperEnhancer();
  const parent = makeElement('div');
  const range = makeInput({ type: 'range', min: 0.05, max: 12, step: 0.05, value: 0.15 });
  parent.appendChild(range);
  const wrap = enh.enhanceRange(range);
  const [decBtn, numInput, incBtn] = wrap.children[1].children;

  const events = [];
  range.addEventListener('input', () => events.push('input'));
  range.addEventListener('change', () => events.push('change'));

  incBtn.dispatchEvent({ type: 'pointerdown', button: 0, preventDefault() {} });
  incBtn.dispatchEvent({ type: 'pointerup' });
  assert.strictEqual(range.value, '0.2');
  assert.strictEqual(numInput.value, '0.2');
  assert.ok(events.includes('input') && events.includes('change'));

  incBtn.dispatchEvent({ type: 'pointerdown', button: 0, shiftKey: true, preventDefault() {} });
  incBtn.dispatchEvent({ type: 'pointerup' });
  assert.strictEqual(range.value, '0.7');
  assert.strictEqual(numInput.value, '0.7');

  decBtn.dispatchEvent({ type: 'pointerdown', button: 0, shiftKey: true, preventDefault() {} });
  decBtn.dispatchEvent({ type: 'pointerup' });
  assert.strictEqual(range.value, '0.2');

  decBtn.dispatchEvent({ type: 'pointerdown', button: 0, shiftKey: true, preventDefault() {} });
  decBtn.dispatchEvent({ type: 'pointerup' });
  assert.strictEqual(range.value, '0.05', 'Should clamp to min');
  assert.strictEqual(numInput.value, '0.05');
  enh.dispose();
});

test('direct numeric input edit clamps and syncs back to range; programmatic range.value syncs input', () => {
  const enh = new NumericStepperEnhancer();
  const parent = makeElement('div');
  const range = makeInput({ type: 'range', min: 0, max: 250, step: 5, value: 100 });
  parent.appendChild(range);
  const wrap = enh.enhanceRange(range);
  const [decBtn, numInput, incBtn] = wrap.children[1].children;

  numInput.value = '999';
  numInput.dispatchEvent({ type: 'change' });
  assert.strictEqual(range.value, '250');
  assert.strictEqual(numInput.value, '250');

  numInput.value = 'abc';
  numInput.dispatchEvent({ type: 'blur' });
  assert.strictEqual(numInput.value, '250');

  range.value = '75';
  assert.strictEqual(numInput.value, '75', 'Programmatic range.value update must sync input box');

  range.disabled = true;
  assert.strictEqual(numInput.disabled, true);
  assert.strictEqual(decBtn.disabled, true);
  assert.strictEqual(incBtn.disabled, true);
  assert.strictEqual(wrap.classList.contains('is-disabled'), true);
  enh.dispose();
});

test('enhanceAll enhances both type=number and type=range cleanly without double-wrapping', () => {
  mockDoc.body.children = [];
  const n = makeInput({ type: 'number', value: 10 });
  const r = makeInput({ type: 'range', min: 0, max: 100, step: 1, value: 42 });
  mockDoc.body.appendChild(n);
  mockDoc.body.appendChild(r);

  const enh = new NumericStepperEnhancer();
  assert.strictEqual(enh.enhanceAll(mockDoc.body), 2);
  assert.strictEqual(enh.enhanceAll(mockDoc.body), 0, 'Second pass must be idempotent');
  enh.dispose();
});

test('all parameter range sliders in client/partials/*.html are eligible; all 3 scrubbers excluded', () => {
  const dir = path.join(root, 'client/partials');
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.html'));
  let paramCount = 0;
  const scrubIds = [];
  for (const f of files) {
    const html = fs.readFileSync(path.join(dir, f), 'utf8');
    const tags = html.match(/<input[^>]*type="range"[^>]*>/g) || [];
    for (const tag of tags) {
      const idM = tag.match(/id="([^"]+)"/);
      const id = idM ? idM[1] : '(no-id)';
      if (tag.includes('og-studio-scrub-input') || tag.includes('cm-scrub-slider')) {
        scrubIds.push(id);
      } else {
        paramCount++;
      }
    }
  }
  assert.ok(paramCount >= 28, `Expected at least 28 parameter sliders, found ${paramCount}`);
  assert.deepStrictEqual(scrubIds.sort(), ['cm-scrub-slider', 'path-scrub-input', 'route-scrub-input']);
});

console.log(`\n[range-slider-stepper] ALL ${passed} tests PASSED.`);

