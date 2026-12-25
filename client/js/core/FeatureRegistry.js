/** Composition-scoped registry for vector features managed by OpenGeo. */
class FeatureRegistry {
  constructor() {
    this._items = new Map();
    this._listeners = [];
    // Leave enough room in the 256 KB composition comment for camera,
    // cartography and revision metadata. Preview geometry is never serialized.
    this._descriptorBudget = 196608;
    this._maxItems = 500;
  }

  upsert(item, options = {}) {
    const normalized = this._normalize(item);
    const existing = this._items.get(normalized.id);
    if (existing) {
      if (!normalized.previewPayload) normalized.previewPayload = existing.previewPayload || null;
      normalized.previewAvailable = normalized.previewAvailable || existing.previewAvailable === true || !!normalized.previewPayload;
      if (item.colorLocked === undefined) normalized.colorLocked = existing.colorLocked === true;
      if (item.zOrder === undefined) normalized.zOrder = existing.zOrder !== undefined ? existing.zOrder : null;
      if (item.pinMeta === undefined && existing.pinMeta) normalized.pinMeta = Object.assign({}, existing.pinMeta);
    } else if (item.zOrder === undefined && this._hasCustomZOrder()) {
      const existingSorted = this.list();
      const newPri = this._defaultStackPriority(normalized);
      let insertIdx = 0;
      for (let i = 0; i < existingSorted.length; i++) {
        if (this._defaultStackPriority(existingSorted[i]) <= newPri) insertIdx = i + 1;
      }
      normalized.zOrder = insertIdx - 0.5;
    }
    const candidate = new Map(this._items);
    candidate.set(normalized.id, normalized);
    if (!existing && normalized.zOrder !== null) {
      const ordered = Array.from(candidate.values()).sort((a, b) => this._compareStack(a, b));
      for (let oi = 0; oi < ordered.length; oi++) ordered[oi].zOrder = oi;
    }
    this._assertBudget(candidate);
    this._items.set(normalized.id, normalized);
    if (!existing && normalized.zOrder !== null) {
      const orderedLive = Array.from(this._items.values()).sort((a, b) => this._compareStack(a, b));
      for (let li = 0; li < orderedLive.length; li++) orderedLive[li].zOrder = li;
    }
    if (!options.silent) this._notify({ type: existing ? 'updated' : 'added', id: normalized.id });
    return this.get(normalized.id);
  }

  replaceAll(items, options = {}) {
    if (!Array.isArray(items)) throw new Error('Feature registry state must be an array.');
    if (items.length > this._maxItems) throw new Error(`Feature registry exceeds ${this._maxItems} items.`);
    const source = items.slice();
    const candidate = new Map();
    for (let index = 0; index < source.length; index++) {
      const normalized = this._normalize(source[index]);
      candidate.set(normalized.id, normalized);
    }
    this._assertBudget(candidate);
    this._items = candidate;
    if (!options.silent) this._notify({ type: 'replaced' });
    return this.list();
  }

  get(id) {
    const item = this._items.get(String(id || ''));
    return item ? this._clone(item, true) : null;
  }

  list() {
    return Array.from(this._items.values())
      .map(item => this._clone(item, true))
      .sort((left, right) => this._compareStack(left, right));
  }

  listTopFirst() {
    return this.list().reverse();
  }

  reorder(orderedIdsTopToBottom, options = {}) {
    if (!Array.isArray(orderedIdsTopToBottom) || !orderedIdsTopToBottom.length) return this.listTopFirst();
    const seen = new Set();
    const topOrder = [];
    for (let i = 0; i < orderedIdsTopToBottom.length; i++) {
      const key = String(orderedIdsTopToBottom[i] || '');
      if (!key || seen.has(key) || !this._items.has(key)) continue;
      seen.add(key);
      topOrder.push(key);
    }
    const remaining = this.listTopFirst();
    for (let j = 0; j < remaining.length; j++) {
      if (!seen.has(remaining[j].id)) {
        seen.add(remaining[j].id);
        topOrder.push(remaining[j].id);
      }
    }
    const total = topOrder.length;
    for (let k = 0; k < total; k++) {
      const entry = this._items.get(topOrder[k]);
      if (entry) entry.zOrder = total - 1 - k;
    }
    if (!options.silent) this._notify({ type: 'reorder', orderedIds: topOrder.slice() });
    return this.listTopFirst();
  }

  _hasCustomZOrder() {
    for (const item of this._items.values()) {
      if (item && item.zOrder !== null && item.zOrder !== undefined && Number.isFinite(Number(item.zOrder))) {
        return true;
      }
    }
    return false;
  }

  _isContinentDescriptor(item) {
    if (!item) return false;
    if (item.type === 'continent') return true;
    const payload = item.previewPayload;
    if (payload && String(payload.elevationRole || '').toLowerCase() === 'continent') return true;
    const probe = `${item.sourceId || ''} ${item.layerName || ''} ${item.name || ''}`.toLowerCase();
    return /(^|[\s—_\-/\\])(continent_[a-z]{2,4}|world_continents)(\.|$|[\s—_\-])/.test(probe);
  }

  _defaultStackPriority(item) {
    if (!item) return 25;
    if (this._isContinentDescriptor(item)) return 10;
    switch (item.type) {
      case 'country': return 20;
      case 'unmanaged': return 25;
      case 'geojson': return 30;
      case 'path': return 40;
      case 'route': return 50;
      case 'pin': return 60;
      default: return 25;
    }
  }

  _compareStack(left, right) {
    const lCustom = left && left.zOrder !== null && left.zOrder !== undefined && Number.isFinite(Number(left.zOrder));
    const rCustom = right && right.zOrder !== null && right.zOrder !== undefined && Number.isFinite(Number(right.zOrder));
    if (lCustom && rCustom && left.zOrder !== right.zOrder) {
      return left.zOrder - right.zOrder;
    }
    const lp = this._defaultStackPriority(left);
    const rp = this._defaultStackPriority(right);
    if (lp !== rp) return lp - rp;
    return (left.createdAt - right.createdAt) || left.name.localeCompare(right.name);
  }

  serialize() {
    return Array.from(this._items.values()).map(item => this._clone(item, false));
  }

  setVisibility(id, visible, options = {}) {
    const item = this._items.get(String(id || ''));
    if (!item) return false;
    item.visible = !!visible;
    item.hostPresent = item.hostPresent !== false;
    if (!options.silent) this._notify({ type: 'visibility', id: item.id, visible: item.visible });
    return true;
  }

  setColorLocked(id, locked, options = {}) {
    const item = this._items.get(String(id || ''));
    if (!item) return false;
    item.colorLocked = Boolean(locked);
    if (!options.silent) this._notify({ type: 'colorLock', id: item.id, colorLocked: item.colorLocked });
    return true;
  }

  setHostState(id, state, options = {}) {
    const item = this._items.get(String(id || ''));
    if (!item) return false;
    if (state && typeof state.visible === 'boolean') item.visible = state.visible;
    if (state || item.hostPresent) item.wasHostPresent = true;
    item.hostPresent = !!state;
    item.ae = state ? {
      controllerId: state.controllerId || null,
      layerCount: Number(state.layerCount) || 0
    } : null;
    if (!options.silent) this._notify({ type: 'host', id: item.id });
    return true;
  }

  attachPreview(id, payload, options = {}) {
    const item = this._items.get(String(id || ''));
    if (!item) return false;
    item.previewPayload = payload || null;
    item.previewAvailable = !!payload;
    if (!options.silent) this._notify({ type: 'preview', id: item.id });
    return true;
  }

  remove(id, options = {}) {
    const key = String(id || '');
    const removed = this._items.delete(key);
    if (removed && !options.silent) this._notify({ type: 'removed', id: key });
    return removed;
  }

  clear(options = {}) {
    this._items.clear();
    if (!options.silent) this._notify({ type: 'cleared' });
  }

  onChange(callback) {
    if (typeof callback !== 'function') return () => {};
    this._listeners.push(callback);
    return () => {
      const index = this._listeners.indexOf(callback);
      if (index !== -1) this._listeners.splice(index, 1);
    };
  }

  _normalize(item) {
    if (!item || typeof item !== 'object') throw new Error('Feature registry item is required.');
    const id = String(item.id || '').replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 160);
    if (!id) throw new Error('Feature registry identity is invalid.');
    const rawType = String(item.type || '').toLowerCase();
    const allowedTypes = { country: 'country', continent: 'continent', geojson: 'geojson', route: 'route', path: 'path', pin: 'pin', unmanaged: 'unmanaged' };
    const type = allowedTypes[rawType]
      || (this._typeRegistry && typeof this._typeRegistry.get === 'function' && this._typeRegistry.get(rawType) ? rawType : 'unmanaged');
    const bounds = Array.isArray(item.bounds) && item.bounds.length === 4 && item.bounds.every(Number.isFinite)
      ? item.bounds.slice() : null;
    const anchor = item.anchor && Number.isFinite(item.anchor.lat) && Number.isFinite(item.anchor.lng)
      ? { lat: item.anchor.lat, lng: item.anchor.lng } : null;
    return {
      id,
      type,
      name: String(item.name || id).slice(0, 160),
      sourceId: String(item.sourceId || '').slice(0, 160),
      featureSignature: String(item.featureSignature || id).slice(0, 160),
      layerName: String(item.layerName || item.name || id).slice(0, 160),
      visible: item.visible !== false,
      colorLocked: item.colorLocked === true,
      zOrder: (item.zOrder !== undefined && item.zOrder !== null && Number.isFinite(Number(item.zOrder))) ? Number(item.zOrder) : null,
      hostPresent: item.hostPresent !== false,
      wasHostPresent: item.wasHostPresent === true,
      previewAvailable: item.previewAvailable === true || !!item.previewPayload,
      previewPayload: item.previewPayload || null,
      sourcePath: typeof item.sourcePath === 'string' ? item.sourcePath.slice(0, 2048) : null,
      bounds,
      anchor,
      pinMeta: item.pinMeta && typeof item.pinMeta === 'object' ? Object.assign({}, item.pinMeta) : null,
      ae: item.ae && typeof item.ae === 'object' ? Object.assign({}, item.ae) : null,
      createdAt: Number.isFinite(item.createdAt) ? item.createdAt : Date.now()
    };
  }

  _clone(item, includePreview) {
    const copy = Object.assign({}, item, {
      bounds: item.bounds ? item.bounds.slice() : null,
      anchor: item.anchor ? Object.assign({}, item.anchor) : null,
      pinMeta: item.pinMeta ? Object.assign({}, item.pinMeta) : null,
      ae: item.ae ? Object.assign({}, item.ae) : null
    });
    if (!includePreview) delete copy.previewPayload;
    return copy;
  }

  _assertBudget(items) {
    if (items.size > this._maxItems) throw new Error(`Feature registry exceeds ${this._maxItems} items.`);
    const descriptors = Array.from(items.values()).map(item => this._clone(item, false));
    if (JSON.stringify(descriptors).length > this._descriptorBudget) {
      const error = new Error('Feature registry exceeds the composition metadata safety budget.');
      error.code = 'FEATURE_REGISTRY_SIZE_LIMIT';
      throw error;
    }
  }

  _notify(change) {
    const snapshot = this.list();
    this._listeners.slice().forEach(listener => {
      try { listener(snapshot, change); }
      catch (error) { console.error('[FeatureRegistry] Change listener failed:', error); }
    });
  }
}

if (typeof module !== 'undefined' && module.exports) module.exports = FeatureRegistry;

if (typeof window !== 'undefined') window.FeatureRegistry = FeatureRegistry;
