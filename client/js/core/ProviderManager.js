class ProviderManager {
  constructor(config, storage, eventBus, options = {}) {
    this.config = config || OpenGeoConfig;
    const defaultStorage = typeof localStorage !== 'undefined' ? localStorage : null;
    this._usesDefaultStorage = !storage || storage === defaultStorage;
    this.storage = storage || defaultStorage;
    this.eventBus = eventBus || (typeof globalEventBus !== 'undefined' ? globalEventBus : null);
    this.storageKey = 'opengeo_providers';
    this._vaultPathOverride = options && options.vaultPath ? String(options.vaultPath) : null;
    this._vaultKeyCache = null;
    this.userSettings = this._loadSettings();
    this.providers = this._buildRegistry(this.userSettings.customUrl);
  }

  _getVaultModules() {
    if (!this._usesDefaultStorage && !this._vaultPathOverride) return null;
    try {
      if (typeof require === 'function') {
        const fs = require('fs');
        const path = require('path');
        const crypto = require('crypto');
        const os = require('os');
        if (fs && path && crypto && os) return { fs, path, crypto, os };
      }
    } catch (_e) {}
    return null;
  }

  _resolveVaultPath(mods) {
    if (this._vaultPathOverride) return this._vaultPathOverride;
    if (!mods) return null;
    try {
      if (typeof StoragePathService !== 'undefined' && typeof StoragePathService.getUserDataDir === 'function') {
        const ud = StoragePathService.getUserDataDir();
        if (ud) return mods.path.join(ud, 'OpenGeo', 'credentials.enc');
      }
    } catch (_e) {}
    const env = typeof process !== 'undefined' && process && process.env ? process.env : {};
    const platform = typeof process !== 'undefined' && process ? process.platform : '';
    let base = env.APPDATA || env.LOCALAPPDATA || null;
    if (!base && typeof mods.os.homedir === 'function') {
      const home = mods.os.homedir();
      if (home) {
        base = platform === 'darwin'
          ? mods.path.join(home, 'Library', 'Application Support')
          : (platform === 'linux' ? (env.XDG_DATA_HOME || mods.path.join(home, '.local', 'share')) : home);
      }
    }
    return base ? mods.path.join(base, 'OpenGeo', 'credentials.enc') : null;
  }

  _deriveLegacyVaultKey(mods) {
    let host = 'opengeo-host';
    let user = 'opengeo-user';
    try { if (typeof mods.os.hostname === 'function') host = String(mods.os.hostname() || host); } catch (_e) {}
    try { if (typeof mods.os.userInfo === 'function') user = String((mods.os.userInfo() || {}).username || user); } catch (_e) {}
    return mods.crypto.scryptSync(`${host}|${user}|opengeo-vault-v1`, 'opengeo-cred-salt-v1', 32);
  }

  _deriveVaultKey(mods, vaultPath) {
    if (this._vaultKeyCache) return this._vaultKeyCache;
    if (vaultPath) {
      try {
        const dir = mods.path.dirname(vaultPath);
        const keyPath = mods.path.join(dir, 'vault.key');
        if (mods.fs.existsSync(keyPath)) {
          const raw = mods.fs.readFileSync(keyPath);
          if (raw && raw.length >= 32) {
            this._vaultKeyCache = raw.slice(0, 32);
            return this._vaultKeyCache;
          }
        }
        if (!mods.fs.existsSync(dir)) mods.fs.mkdirSync(dir, { recursive: true });
        const generated = mods.crypto.randomBytes(32);
        const tmpKey = `${keyPath}.tmp.${Date.now().toString(36)}`;
        mods.fs.writeFileSync(tmpKey, generated, { mode: 0o600 });
        try { mods.fs.renameSync(tmpKey, keyPath); } catch (_rK) {
          mods.fs.writeFileSync(keyPath, generated, { mode: 0o600 });
          try { mods.fs.unlinkSync(tmpKey); } catch (_uK) {}
        }
        this._vaultKeyCache = generated;
        return this._vaultKeyCache;
      } catch (_kfErr) {}
    }
    this._vaultKeyCache = this._deriveLegacyVaultKey(mods);
    return this._vaultKeyCache;
  }

  _decryptEnvelopeWithKey(mods, envelope, key) {
    const decipher = mods.crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(envelope.data, 'base64')),
      decipher.final()
    ]).toString('utf8');
    const parsed = JSON.parse(plain);
    return parsed && typeof parsed === 'object' ? parsed : null;
  }

  _readEncryptedVault() {
    const mods = this._getVaultModules();
    const vaultPath = this._resolveVaultPath(mods);
    if (!mods || !vaultPath) return null;
    try {
      if (!mods.fs.existsSync(vaultPath)) return null;
      const envelope = JSON.parse(mods.fs.readFileSync(vaultPath, 'utf8'));
      if (!envelope || (envelope.v !== 1 && envelope.v !== 2) || envelope.alg !== 'aes-256-gcm' || !envelope.iv || !envelope.tag || !envelope.data) {
        return null;
      }
      try {
        const key = this._deriveVaultKey(mods, vaultPath);
        return this._decryptEnvelopeWithKey(mods, envelope, key);
      } catch (_primaryErr) {
        if (envelope.v === 1) {
          const legacyKey = this._deriveLegacyVaultKey(mods);
          const migrated = this._decryptEnvelopeWithKey(mods, envelope, legacyKey);
          if (migrated && migrated.keys) {
            try { this._writeEncryptedVault(migrated.keys); } catch (_migErr) {}
          }
          return migrated;
        }
        return null;
      }
    } catch (_vaultReadErr) {
      return null;
    }
  }

  _writeEncryptedVault(keys) {
    const mods = this._getVaultModules();
    const vaultPath = this._resolveVaultPath(mods);
    if (!mods || !vaultPath) return false;
    const tmpPath = `${vaultPath}.tmp.${Date.now().toString(36)}.${Math.floor(Math.random() * 1e6)}`;
    try {
      const key = this._deriveVaultKey(mods, vaultPath);
      const iv = mods.crypto.randomBytes(12);
      const cipher = mods.crypto.createCipheriv('aes-256-gcm', key, iv);
      const plain = JSON.stringify({ keys: keys || {} });
      const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
      const envelope = {
        v: 2,
        alg: 'aes-256-gcm',
        iv: iv.toString('base64'),
        tag: cipher.getAuthTag().toString('base64'),
        data: encrypted.toString('base64')
      };
      const dir = mods.path.dirname(vaultPath);
      if (!mods.fs.existsSync(dir)) mods.fs.mkdirSync(dir, { recursive: true });
      const encoded = JSON.stringify(envelope);
      mods.fs.writeFileSync(tmpPath, encoded, { encoding: 'utf8', mode: 0o600 });
      try {
        mods.fs.renameSync(tmpPath, vaultPath);
      } catch (_renErr) {
        mods.fs.writeFileSync(vaultPath, encoded, { encoding: 'utf8', mode: 0o600 });
        try { mods.fs.unlinkSync(tmpPath); } catch (_ulErr) {}
      }
      return true;
    } catch (_vaultWriteErr) {
      try { if (mods.fs.existsSync(tmpPath)) mods.fs.unlinkSync(tmpPath); } catch (_clErr) {}
      return false;
    }
  }

  _loadSettings() {
    let parsed = null;
    try {
      const data = this.storage && this.storage.getItem ? this.storage.getItem(this.storageKey) : null;
      if (data) parsed = JSON.parse(data);
    } catch (error) {
      console.error('[ProviderManager] Failed to load settings', error);
    }
    const vaultData = this._readEncryptedVault();
    const legacyKeys = parsed && parsed.keys && typeof parsed.keys === 'object' ? parsed.keys : {};
    const vaultKeys = vaultData && vaultData.keys && typeof vaultData.keys === 'object' ? vaultData.keys : null;
    const rawKeys = vaultKeys ? Object.assign({}, legacyKeys, vaultKeys) : legacyKeys;
    const safeKeys = {};
    for (const k of Object.keys(rawKeys)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      if (typeof rawKeys[k] === 'string') safeKeys[k] = rawKeys[k];
    }
    let customUrl = parsed && typeof parsed.customUrl === 'string' ? parsed.customUrl.trim() : '';
    if (customUrl && !this.validateCustomTemplate(customUrl).ok) customUrl = '';

    // Transparent one-time migration: move legacy plaintext keys from localStorage into encrypted vault
    const hasPlaintextLegacyKeys = Object.keys(legacyKeys).some(k => typeof legacyKeys[k] === 'string' && legacyKeys[k].trim().length > 0);
    if (hasPlaintextLegacyKeys && this._writeEncryptedVault(safeKeys)) {
      try {
        if (this.storage && this.storage.setItem) {
          this.storage.setItem(this.storageKey, JSON.stringify({ keys: {}, customUrl, vaultProtected: true }));
        }
      } catch (_migErr) {}
    }

    return {
      keys: safeKeys,
      customUrl
    };
  }

  _buildRegistry(customUrl) {
    const registry = {};
    const source = this.config && this.config.tileSources ? this.config.tileSources : {};
    for (const id of Object.keys(source)) registry[id] = Object.freeze(Object.assign({}, source[id]));
    registry.customXYZ = Object.freeze({
      name: 'Custom XYZ Server',
      url: customUrl || 'https://a.tile.openstreetmap.org/{z}/{x}/{y}.png',
      maxZoom: 19,
      minZoom: 1,
      requiresKey: false,
      attribution: 'Custom Server',
      attributionUrl: '',
      format: 'png',
      isCustom: true
    });
    return Object.freeze(registry);
  }

  saveSettings(settings) {
    const candidate = settings || {};
    const customUrl = String(candidate.customUrl || '').trim();
    const validation = this.validateCustomTemplate(customUrl);
    if (!validation.ok) return validation;
    const keys = {};
    for (const id of this.getKeyProviderIds()) keys[id] = String(candidate.keys && candidate.keys[id] || '').trim();
    this.userSettings = { keys, customUrl };
    this.providers = this._buildRegistry(customUrl);
    const savedToVault = this._writeEncryptedVault(keys);
    const hasAnyKey = Object.keys(keys).some((k) => Boolean(keys[k]));
    try {
      if (this.storage && this.storage.setItem) {
        const storagePayload = savedToVault
          ? { keys: {}, customUrl, vaultProtected: true }
          : (hasAnyKey ? { keys: {}, customUrl, vaultProtected: false, vaultWriteFailed: true } : { keys: {}, customUrl, vaultProtected: false });
        this.storage.setItem(this.storageKey, JSON.stringify(storagePayload));
      }
    } catch (error) {
      console.error('[ProviderManager] Failed to save settings', error);
    }
    if (this.eventBus) this.eventBus.emit('providers:updated');
    if (hasAnyKey && !savedToVault) {
      return { ok: true, vaultWarning: 'Encrypted credential vault could not be written to disk; API keys are active for this session only.' };
    }
    return { ok: true };
  }

  validateCustomTemplate(template) {
    if (!template) return { ok: true };
    if (!/^https:\/\//i.test(template)) return { ok: false, code: 'CUSTOM_URL_PROTOCOL', message: 'Custom XYZ URL must use HTTPS.' };
    if (template.indexOf('{z}') === -1 || template.indexOf('{x}') === -1 || template.indexOf('{y}') === -1) {
      return { ok: false, code: 'CUSTOM_URL_TEMPLATE', message: 'Custom XYZ URL must contain {z}, {x}, and {y}.' };
    }
    try {
      const sample = template.replace(/\{z\}/g, '1').replace(/\{x\}/g, '1').replace(/\{y\}/g, '1');
      if (typeof NetworkPolicy !== 'undefined' && typeof NetworkPolicy.validateHttpsUrl === 'function') {
        const netCheck = NetworkPolicy.validateHttpsUrl(sample);
        if (!netCheck.ok) {
          return { ok: false, code: 'CUSTOM_URL_INVALID', message: (netCheck.error && netCheck.error.message) || 'Custom XYZ URL is malformed or contains credentials.' };
        }
      } else if (typeof URL === 'function') {
        const parsed = new URL(sample);
        if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
          return { ok: false, code: 'CUSTOM_URL_INVALID', message: 'Custom XYZ URL is malformed or contains credentials.' };
        }
      } else if (/^https:\/\/[^/?#]*@/i.test(sample) || /\s/.test(sample)) {
        return { ok: false, code: 'CUSTOM_URL_INVALID', message: 'Custom XYZ URL cannot contain credentials or whitespace.' };
      }
    } catch (_urlErr) {
      return { ok: false, code: 'CUSTOM_URL_INVALID', message: 'Custom XYZ URL is not a valid HTTPS URL.' };
    }
    return { ok: true };
  }

  getSettings() {
    return { keys: Object.assign({}, this.userSettings.keys), customUrl: this.userSettings.customUrl };
  }

  getProvider(id) { return Object.prototype.hasOwnProperty.call(this.providers, id) ? this.providers[id] : null; }
  getProviderIds() { return Object.keys(this.providers); }
  getKeyProviderIds() { return Object.keys(this.providers).filter(id => this.providers[id].requiresKey === true); }
  getProviderSchema() {
    return this.getProviderIds().map(id => Object.freeze({
      id,
      name: this.providers[id].name,
      requiresKey: this.providers[id].requiresKey === true,
      isCustom: this.providers[id].isCustom === true
    }));
  }

  validateProvider(id) {
    const provider = this.getProvider(id);
    if (!provider) return { ok: false, code: 'UNKNOWN_PROVIDER', message: `Unknown provider: ${id}` };
    const key = this.userSettings.keys && this.userSettings.keys[id];
    if (provider.requiresKey && !key) return { ok: false, code: 'MISSING_PROVIDER_KEY', message: `A key is required for ${provider.name}` };
    return { ok: true, provider, key: key || '' };
  }

  getResolvedTemplate(id) {
    const validation = this.validateProvider(id);
    if (!validation.ok) return '';
    return validation.provider.url.replace(/\{key\}/g, () => encodeURIComponent(validation.key));
  }

  buildTileUrl(id, x, y, z) {
    const template = this.getResolvedTemplate(id);
    if (!template) return '';
    return template
      .replace(/\{z\}/g, String(z))
      .replace(/\{x\}/g, String(x))
      .replace(/\{y\}/g, String(y));
  }

  getSignature(id) {
    const provider = this.getProvider(id);
    if (!provider) return '';
    const activeKey = (this.userSettings && this.userSettings.keys && this.userSettings.keys[id]) ? String(this.userSettings.keys[id]) : '';
    const material = `${id}|${provider.tileSize || 256}|${provider.url || ''}|${activeKey}`;
    let hash = 2166136261;
    for (let i = 0; i < material.length; i++) {
      hash ^= material.charCodeAt(i);
      hash = (hash * 16777619) >>> 0;
    }
    return `${String(id).replace(/[^a-zA-Z0-9_-]/g, '_')}_${provider.tileSize || 256}_${hash.toString(36)}`;
  }

}

if (typeof module !== 'undefined' && module.exports) module.exports = ProviderManager;

if (typeof window !== 'undefined') window.ProviderManager = ProviderManager;
