/**
 * OpenGeo Centralized Storage & Portable Project Path Service (v1.1.0)
 *
 * Separates volatile machine caches (LOCALAPPDATA / ~/Library/Caches) from
 * portable project-bound assets (<projectDir>/OpenGeo_Assets/), while keeping
 * seamless read-fallback compatibility with v1.0.0 AppData/Roaming paths.
 */
class StoragePathService {
  static _normalizeSlash(p) {
    if (!p || typeof p !== 'string') return '';
    return p.replace(/\\/g, '/').replace(/\/+$/, '');
  }

  static _decodeCepUri(uri) {
    if (!uri || typeof uri !== 'string') return '';
    let decoded = uri;
    try { decoded = decodeURIComponent(uri); } catch (_e) {}
    if (/^file:\/\//i.test(decoded)) {
      decoded = decoded.replace(/^file:\/\//i, '');
      if (/^\/[A-Za-z]:/.test(decoded)) decoded = decoded.slice(1);
    }
    return StoragePathService._normalizeSlash(decoded);
  }

  static _getNodeEnv() {
    let osMod = null;
    let pathMod = null;
    try {
      if (typeof require === 'function') {
        osMod = require('os');
        pathMod = require('path');
      }
    } catch (_e) {}
    const proc = typeof process !== 'undefined' && process ? process : null;
    const env = proc && proc.env ? proc.env : {};
    const platform = (proc && proc.platform) || (osMod && typeof osMod.platform === 'function' ? osMod.platform() : '');
    return { os: osMod, path: pathMod, env, platform };
  }

  static _join(...segments) {
    const clean = segments.filter(s => typeof s === 'string' && s.length > 0);
    if (!clean.length) return '';
    const joined = clean.map((seg, idx) => {
      const norm = seg.replace(/\\/g, '/');
      if (idx === 0) return norm.replace(/\/+$/, '');
      return norm.replace(/^\/+/, '').replace(/\/+$/, '');
    }).join('/');
    return joined;
  }

  static getUserDataDir() {
    if (StoragePathService._cachedUserData) return StoragePathService._cachedUserData;
    try {
      const CS = typeof CSInterface !== 'undefined'
        ? CSInterface
        : (typeof window !== 'undefined' && window.CSInterface ? window.CSInterface : null);
      const SP = typeof SystemPath !== 'undefined'
        ? SystemPath
        : (typeof window !== 'undefined' && window.SystemPath ? window.SystemPath : null);
      if (CS && SP && SP.USER_DATA) {
        const cs = new CS();
        const decoded = StoragePathService._decodeCepUri(cs.getSystemPath(SP.USER_DATA));
        if (decoded) {
          StoragePathService._cachedUserData = decoded;
          return decoded;
        }
      }
    } catch (_cepErr) {}
    const { env, os, platform } = StoragePathService._getNodeEnv();
    if (env.APPDATA) {
      StoragePathService._cachedUserData = StoragePathService._normalizeSlash(env.APPDATA);
      return StoragePathService._cachedUserData;
    }
    if (os && typeof os.homedir === 'function') {
      const home = StoragePathService._normalizeSlash(os.homedir());
      if (home) {
        const resolved = platform === 'darwin'
          ? StoragePathService._join(home, 'Library', 'Application Support')
          : (platform === 'linux' ? (StoragePathService._normalizeSlash(env.XDG_DATA_HOME) || StoragePathService._join(home, '.local', 'share')) : home);
        StoragePathService._cachedUserData = resolved;
        return resolved;
      }
    }
    return '';
  }

  static getMachineCacheRoot() {
    if (StoragePathService._cachedMachineRoot) return StoragePathService._cachedMachineRoot;
    const { os, env, platform } = StoragePathService._getNodeEnv();
    let root = '';

    if (platform === 'win32' || env.LOCALAPPDATA) {
      if (env.LOCALAPPDATA) {
        root = StoragePathService._join(env.LOCALAPPDATA, 'OpenGeo', 'Cache');
      } else {
        const userData = StoragePathService.getUserDataDir();
        if (userData && /\/appdata\/roaming$/i.test(userData)) {
          root = StoragePathService._join(userData.replace(/\/roaming$/i, '/Local'), 'OpenGeo', 'Cache');
        }
      }
    } else if (platform === 'darwin') {
      const home = os && typeof os.homedir === 'function' ? os.homedir() : (env.HOME || '');
      if (home) root = StoragePathService._join(home, 'Library', 'Caches', 'OpenGeo');
    } else {
      const xdg = env.XDG_CACHE_HOME;
      const home = os && typeof os.homedir === 'function' ? os.homedir() : (env.HOME || '');
      if (xdg) root = StoragePathService._join(xdg, 'OpenGeo');
      else if (home) root = StoragePathService._join(home, '.cache', 'OpenGeo');
    }

    if (!root) {
      const tmp = os && typeof os.tmpdir === 'function' ? os.tmpdir() : '/tmp';
      root = StoragePathService._join(tmp, 'OpenGeo', 'Cache');
    }

    StoragePathService._cachedMachineRoot = StoragePathService._normalizeSlash(root);
    return StoragePathService._cachedMachineRoot;
  }

  static getLegacyRoamingRoot() {
    const userData = StoragePathService.getUserDataDir();
    return userData ? StoragePathService._join(userData, 'OpenGeo') : '';
  }

  static getLegacyTileCacheDir() {
    const userData = StoragePathService.getUserDataDir();
    return userData ? StoragePathService._join(userData, 'OpenGeo_TileCache') : '';
  }

  static getTileCacheDir() {
    return StoragePathService._join(StoragePathService.getMachineCacheRoot(), 'tiles');
  }

  static getTempDir() {
    return StoragePathService._join(StoragePathService.getMachineCacheRoot(), 'temp');
  }

  static getLogsDir() {
    return StoragePathService._join(StoragePathService.getMachineCacheRoot(), 'logs');
  }

  static getOsmCacheDir() {
    return StoragePathService._join(StoragePathService.getMachineCacheRoot(), 'osm-cache');
  }

  static getAdminBoundaryCacheDir() {
    return StoragePathService._join(StoragePathService.getMachineCacheRoot(), 'admin-boundaries');
  }

  static getFallbackFeaturesDir() {
    return StoragePathService._join(StoragePathService.getMachineCacheRoot(), 'features');
  }

  static getUnsavedPreviewMegaTilesDir() {
    return StoragePathService._join(StoragePathService.getMachineCacheRoot(), 'unsaved-previews');
  }

  static getGeoJSONLibraryDir() {
    const userData = StoragePathService.getUserDataDir();
    if (userData) {
      return StoragePathService._join(userData, 'OpenGeo', 'Library', 'geojson');
    }
    return StoragePathService._join(StoragePathService.getMachineCacheRoot(), 'library-geojson');
  }

  static setActiveProjectPath(projectPath) {
    const clean = StoragePathService._normalizeSlash(projectPath);
    StoragePathService._activeProjectPath = clean || null;
    return StoragePathService._activeProjectPath;
  }

  static getActiveProjectPath() {
    return StoragePathService._activeProjectPath;
  }

  static getProjectAssetsRoot(projectPath = null) {
    const target = StoragePathService._normalizeSlash(projectPath || StoragePathService._activeProjectPath);
    if (!target) return null;
    return StoragePathService._join(target, 'OpenGeo_Assets');
  }

  static getFinalizeMegaTilesDir(projectPath = null) {
    const assets = StoragePathService.getProjectAssetsRoot(projectPath);
    return assets ? StoragePathService._join(assets, 'MegaTiles') : null;
  }

  static getPreviewMegaTilesDir(projectPath = null) {
    const assets = StoragePathService.getProjectAssetsRoot(projectPath);
    return assets
      ? StoragePathService._join(assets, 'PreviewMegaTiles')
      : StoragePathService.getUnsavedPreviewMegaTilesDir();
  }

  static getFeaturesDir(projectPath = null) {
    const assets = StoragePathService.getProjectAssetsRoot(projectPath);
    return assets
      ? StoragePathService._join(assets, 'Features')
      : StoragePathService.getFallbackFeaturesDir();
  }

  static getThumbnailsDir(projectPath = null) {
    const assets = StoragePathService.getProjectAssetsRoot(projectPath);
    return assets ? StoragePathService._join(assets, 'Thumbnails') : null;
  }

  static getMetadataDir(projectPath = null) {
    const assets = StoragePathService.getProjectAssetsRoot(projectPath);
    return assets ? StoragePathService._join(assets, 'Metadata') : null;
  }

  static _uniqueDirs(list) {
    const out = [];
    const seen = new Set();
    for (let i = 0; i < list.length; i++) {
      const dir = StoragePathService._normalizeSlash(list[i]);
      if (!dir) continue;
      const key = dir.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(dir);
    }
    return out;
  }

  static getAllTileCacheReadDirs() {
    return StoragePathService._uniqueDirs([
      StoragePathService.getTileCacheDir(),
      StoragePathService.getLegacyTileCacheDir()
    ]);
  }

  static getAllFeatureStorageReadDirs(projectPath = null) {
    const legacyRoaming = StoragePathService.getLegacyRoamingRoot();
    return StoragePathService._uniqueDirs([
      StoragePathService.getFeaturesDir(projectPath),
      StoragePathService.getFallbackFeaturesDir(),
      legacyRoaming ? StoragePathService._join(legacyRoaming, 'features') : ''
    ]);
  }

  static getAllOsmCacheReadDirs() {
    const legacyRoaming = StoragePathService.getLegacyRoamingRoot();
    return StoragePathService._uniqueDirs([
      StoragePathService.getOsmCacheDir(),
      legacyRoaming ? StoragePathService._join(legacyRoaming, 'osm-cache') : ''
    ]);
  }

  static resetCacheForTesting() {
    StoragePathService._activeProjectPath = null;
    StoragePathService._cachedMachineRoot = null;
    StoragePathService._cachedUserData = null;
  }
}

StoragePathService._activeProjectPath = null;
StoragePathService._cachedMachineRoot = null;
StoragePathService._cachedUserData = null;

if (typeof module !== 'undefined' && module.exports) module.exports = StoragePathService;

if (typeof window !== 'undefined') window.StoragePathService = StoragePathService;
