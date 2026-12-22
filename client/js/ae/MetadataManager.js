/**
 * MetadataManager — Handles persistent GIS state inside After Effects compositions.
 * It reads and writes JSON configuration data to the composition's comment field
 * or via XMP metadata, ensuring projects survive being closed and reopened.
 */
class MetadataManager {
  constructor(aeBridge, cartographyPolicy) {
    this.aeBridge = aeBridge;
    this.cartographyPolicy = cartographyPolicy || null;
  }

  _getCartographyStamp() {
    if (this.cartographyPolicy && typeof this.cartographyPolicy.getMetadataStamp === 'function') {
      return this.cartographyPolicy.getMetadataStamp();
    }
    return {
      policyId: 'opengeo-cartography-policy',
      policyVersion: typeof OpenGeoVersions !== 'undefined' ? OpenGeoVersions.cartographyPolicy : 'unknown',
      dataBundleVersion: 'unknown',
      activeProfileIds: [],
      sourcePolicySha256: null
    };
  }

  _getNodeFs() {
    try {
      if (typeof require === 'function') {
        const fs = require('fs');
        const path = require('path');
        if (fs && fs.promises && path) return { fs, path };
      }
    } catch (_e) {}
    return null;
  }

  _safeDocId(documentId) {
    return String(documentId || '').replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 80);
  }

  async _resolveMetadataDir() {
    if (typeof StoragePathService === 'undefined' || typeof StoragePathService.getMetadataDir !== 'function') {
      return null;
    }
    let dir = StoragePathService.getMetadataDir();
    if (!dir && this.aeBridge && typeof this.aeBridge.invoke === 'function') {
      try {
        const proj = await this.aeBridge.invoke('project.getState', {}, { timeoutMs: 3000 });
        if (proj && proj.isSaved && proj.path && typeof StoragePathService.setActiveProjectPath === 'function') {
          StoragePathService.setActiveProjectPath(proj.path);
          dir = StoragePathService.getMetadataDir(proj.path);
        }
      } catch (_projErr) {}
    }
    return dir || null;
  }

  async _prepareCommentStateWithSidecar(state) {
    if (!state || !state.opengeo || !state.opengeo.documentId) return state;
    const node = this._getNodeFs();
    if (!node) return state;
    const metaDir = await this._resolveMetadataDir();
    if (!metaDir) return state;
    const safeDoc = this._safeDocId(state.opengeo.documentId);
    if (!safeDoc) return state;
    const fileName = `${safeDoc}.opengeo.json`;
    const targetPath = node.path.resolve(metaDir, fileName);
    const rootPrefix = node.path.resolve(metaDir).toLowerCase() + node.path.sep;
    if (targetPath.toLowerCase().indexOf(rootPrefix) !== 0) return state;
    const tmpPath = `${targetPath}.tmp.${Date.now().toString(36)}.${Math.floor(Math.random() * 1e6)}`;
    try {
      await node.fs.promises.mkdir(metaDir, { recursive: true });
      await node.fs.promises.writeFile(tmpPath, JSON.stringify(state), 'utf8');
      try {
        await node.fs.promises.rename(tmpPath, targetPath);
      } catch (_renErr) {
        await node.fs.promises.writeFile(targetPath, JSON.stringify(state), 'utf8');
        await node.fs.promises.unlink(tmpPath).catch(() => {});
      }
      // Return a compact comp.comment payload pointing to the portable sidecar file
      const thinOpengeo = Object.assign({}, state.opengeo, { metadataSidecar: fileName });
      delete thinOpengeo.features;
      return { opengeo: thinOpengeo };
    } catch (_sidecarWriteErr) {
      node.fs.promises.unlink(tmpPath).catch(() => {});
      return state;
    }
  }

  async _hydrateFromSidecar(data) {
    if (!data || !data.opengeo || typeof data.opengeo.metadataSidecar !== 'string') return data;
    const sidecarName = String(data.opengeo.metadataSidecar).trim();
    if (!/^[A-Za-z0-9._-]+\.opengeo\.json$/.test(sidecarName)) return data;
    const node = this._getNodeFs();
    if (!node) return data;
    const metaDir = await this._resolveMetadataDir();
    if (!metaDir) return data;
    const targetPath = node.path.resolve(metaDir, sidecarName);
    const rootPrefix = node.path.resolve(metaDir).toLowerCase() + node.path.sep;
    if (targetPath.toLowerCase().indexOf(rootPrefix) !== 0) return data;
    try {
      const stat = await node.fs.promises.stat(targetPath);
      if (!stat.isFile() || stat.size > 10 * 1024 * 1024) return data;
      const realRoot = (await node.fs.promises.realpath(metaDir)).toLowerCase() + node.path.sep;
      const realFile = (await node.fs.promises.realpath(targetPath)).toLowerCase();
      if (realFile.indexOf(realRoot) !== 0) return data;
      const parsed = JSON.parse(await node.fs.promises.readFile(targetPath, 'utf8'));
      if (parsed && parsed.opengeo && typeof parsed.opengeo === 'object') {
        return {
          opengeo: Object.assign({}, parsed.opengeo, data.opengeo, {
            features: Array.isArray(data.opengeo.features) && data.opengeo.features.length
              ? data.opengeo.features
              : (Array.isArray(parsed.opengeo.features) ? parsed.opengeo.features : [])
          })
        };
      }
    } catch (_sidecarReadErr) {
      /* missing sidecar degrades safely to inline comp.comment fields */
    }
    return data;
  }

  /**
   * Serialize current map state and save to active AE Composition.
   */
  async saveToComp(compId, viewport, tileManager, session) {
    if (!compId || !viewport || !tileManager) return false;

    let liveColorPalette = session ? session.colorPalette : null;
    if (typeof window !== 'undefined' && window.app && window.app.colorPaletteService && typeof window.app.colorPaletteService.getActive === 'function') {
      const activePal = window.app.colorPaletteService.getActive();
      if (activePal) liveColorPalette = activePal.builtIn ? activePal.id : activePal;
    }
    let liveLabelProfiles = session ? session.labelProfiles : null;
    if (typeof window !== 'undefined' && window.app && window.app.labelStyleService && typeof window.app.labelStyleService.getAllProfiles === 'function') {
      liveLabelProfiles = window.app.labelStyleService.getAllProfiles();
    }
    if (session) {
      session.colorPalette = liveColorPalette;
      session.labelProfiles = liveLabelProfiles;
    }

    const state = {
      opengeo: {
        version: typeof OpenGeoVersions !== 'undefined' ? OpenGeoVersions.metadataSchema : '2.2.0',
        centerLat: viewport.mapState.latitude,
        centerLng: viewport.mapState.longitude,
        zoom: viewport.mapState.compZoom,
        pitch: viewport.mapState.pitch || 0,
        bearing: viewport.mapState.bearing || 0,
        tileSize: viewport.tileSize,
        source: tileManager.source,
        documentId: session ? session.documentId : null,
        isFinalized: session ? !!session.isFinalized : false,
        compWidth: viewport.mapState.compWidth,
        compHeight: viewport.mapState.compHeight,
        displayName: String(session && session.composition && session.composition.displayName || 'OpenGeo Map').slice(0, 80),
        colorPalette: liveColorPalette,
        labelProfiles: liveLabelProfiles,
        cartography: this._getCartographyStamp(),
        features: session && session.featureRegistry ? session.featureRegistry.serialize() : []
      }
    };

    try {
      const commentState = await this._prepareCommentStateWithSidecar(state);
      await this.aeBridge.invoke('metadata.set', { compId, data: this.serializeState(commentState) });
      return true;
    } catch (e) {
      console.warn('MetadataManager: Failed to save comp metadata', e);
      return false;
    }
  }

  async saveSnapshotToComp(compId, snapshot, isFinalized, activeRevision) {
    if (!compId || !snapshot) return false;
    const state = this.createSnapshotState(snapshot, isFinalized, activeRevision);
    try {
      const commentState = await this._prepareCommentStateWithSidecar(state);
      await this.aeBridge.invoke('metadata.set', { compId, data: this.serializeState(commentState) });
      return true;
    } catch (error) {
      console.warn('MetadataManager: Failed to save immutable comp metadata', error);
      return false;
    }
  }

  createSnapshotState(snapshot, isFinalized, activeRevision) {
    return {
      opengeo: {
        version: typeof OpenGeoVersions !== 'undefined' ? OpenGeoVersions.metadataSchema : '2.2.0',
        centerLat: snapshot.camera.lat,
        centerLng: snapshot.camera.lon,
        zoom: snapshot.camera.zoom,
        pitch: snapshot.camera.pitch || 0,
        bearing: snapshot.camera.bearing || 0,
        tileSize: snapshot.tileSize,
        source: snapshot.sourceKey,
        documentId: snapshot.documentId,
        isFinalized: isFinalized === true,
        compWidth: snapshot.composition.width,
        compHeight: snapshot.composition.height,
        displayName: String(snapshot.composition.displayName || 'OpenGeo Map').slice(0, 80),
        activeRevision: activeRevision || snapshot.operationId,
        colorPalette: snapshot.colorPalette || null,
        labelProfiles: snapshot.labelProfiles || null,
        cartography: this._getCartographyStamp(),
        features: Array.isArray(snapshot.features) ? snapshot.features : []
      }
    };
  }

  serializeState(state) {
    const serialized = JSON.stringify(state);
    if (serialized.length > 262144) {
      const error = new Error('OpenGeo composition metadata exceeds the 256 KB safety limit.');
      error.code = 'METADATA_SIZE_LIMIT';
      throw error;
    }
    return serialized;
  }

  /**
   * Read saved map state from an AE Composition.
   */
  async loadFromComp(compId) {
    if (!compId) return null;
    
    try {
      const raw = await this.aeBridge.invoke('metadata.get', { compId });
      if (!raw) return null;
      const data = await this._hydrateFromSidecar(raw);
      if (typeof OpenGeoVersionMigrations !== 'undefined') {
        const migration = OpenGeoVersionMigrations.migrateMetadata(data);
        if (!migration.ok) return null;
        if (migration.future) console.warn('MetadataManager: Newer metadata schema loaded in compatibility mode:', migration.from);
        return migration.value;
      }
      return data && data.opengeo ? data.opengeo : null;
    } catch (e) {
      console.warn('MetadataManager: Failed to load comp metadata', e);
    }
    return null;
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = MetadataManager;
}
if (typeof window !== 'undefined') {
  window.MetadataManager = MetadataManager;
}
