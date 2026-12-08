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
    const base = env.APPDATA || env.LOCALAPPDATA || (typeof mods.os.homedir === 'function' ? mods.os.homedir() : null);
    return base ? mods.path.join(base, 'OpenGeo', 'credentials.enc') : null;
  }

  _deriveVaultKey(mods) {
    if (this._vaultKeyCache) return this._vaultKeyCache;
    let host = 'opengeo-host';
    let user = 'opengeo-user';
    try { if (typeof mods.os.hostname === 'function') host = String(mods.os.hostname() || host); } catch (_e) {}
    try { if (typeof mods.os.userInfo === 'function') user = String((mods.os.userInfo() || {}).username || user); } catch (_e) {}
    const secret = `${host}|${user}|opengeo-vault-v1`;
    this._vaultKeyCache = mods.crypto.scryptSync(secret, 'opengeo-cred-salt-v1', 32);
    return this._vaultKeyCache;
  }

  _readEncryptedVault() {
    const mods = this._getVaultModules();
    const vaultPath = this._resolveVaultPath(mods);
    if (!mods || !vaultPath) return null;
    try {
      if (!mods.fs.existsSync(vaultPath)) return null;
      const envelope = JSON.parse(mods.fs.readFileSync(vaultPath, 'utf8'));
      if (!envelope || envelope.v !== 1 || envelope.alg !== 'aes-256-gcm' || !envelope.iv || !envelope.tag || !envelope.data) {
        return null;
      }
      const key = this._deriveVaultKey(mods);
      const decipher = mods.crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'base64'));
      decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
      const plain = Buffer.concat([
        decipher.update(Buffer.from(envelope.data, 'base64')),
        decipher.final()
      ]).toString('utf8');
      const parsed = JSON.parse(plain);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (_vaultReadErr) {
      return null;
    }
  }

  _writeEncryptedVault(keys) {
    const mods = this._getVaultModules();
    const vaultPath = this._resolveVaultPath(mods);
    if (!mods || !vaultPath) return false;
    try {
      const key = this._deriveVaultKey(mods);
      const iv = mods.crypto.randomBytes(12);
      const cipher = mods.crypto.createCipheriv('aes-256-gcm', key, iv);
      const plain = JSON.stringify({ keys: keys || {} });
      const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
      const envelope = {
        v: 1,
        alg: 'aes-256-gcm',
        iv: iv.toString('base64'),
        tag: cipher.getAuthTag().toString('base64'),
        data: encrypted.toString('base64')
      };
      const dir = mods.path.dirname(vaultPath);
      if (!mods.fs.existsSync(dir)) mods.fs.mkdirSync(dir, { recursive: true });
      mods.fs.writeFileSync(vaultPath, JSON.stringify(envelope), { encoding: 'utf8', mode: 0o600 });
      return true;
    } catch (_vaultWriteErr) {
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
    try {
      if (this.storage && this.storage.setItem) {
        const storagePayload = savedToVault
          ? { keys: {}, customUrl, vaultProtected: true }
          : this.userSettings;
        this.storage.setItem(this.storageKey, JSON.stringify(storagePayload));
      }
    } catch (error) {
      console.error('[ProviderManager] Failed to save settings', error);
    }
    if (this.eventBus) this.eventBus.emit('providers:updated');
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
else if (typeof window !== 'undefined') window.ProviderManager = ProviderManager;
