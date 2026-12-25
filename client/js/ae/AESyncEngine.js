/**
 * AESyncEngine — always-on, bi-directional camera synchronization.
 *
 * Panel writes carry a monotonic revision. After Effects persists that
 * revision beside the controller values and echoes it from camera.getActive.
 * This lets us suppress only the exact write echo instead of dropping every
 * AE camera change inside an arbitrary time window.
 */
class AESyncEngine {
  constructor(aeBridge, session) {
    this.aeBridge = aeBridge;
    this.session = session;

    this.isRunning = false;
    this.isKeyframeRecording = false;
    this._recordingByComp = new Map();
    this.isApplyingAeState = false;

    this._syncTimer = null;
    this._cameraPushTimer = null;
    this._pendingCamera = null;
    this._lastPushedCamera = null;
    this._cameraPushInFlightCount = 0;
    this._lastPushCompletedAt = 0;
    this._pollInFlight = false;
    this._pollEpoch = 0;
    this._suspendActiveCompPolling = false;

    this._lastAeCamState = null;
    this._activeControllerId = null;
    this._revisionModulus = 1000000;
    this._revisionClock = Math.floor(Date.now() / 1000) % 900000;
    this._cameraWrites = new Map();
    this._lastAcknowledgedRevision = 0;
    this._latestLocalIntentRevision = 0;
    this._detachedAeCamera = null;

    this._pollBaseIntervalMs = 1200;
    this._pollRecordingIntervalMs = 650;
    this._pollCalmIntervalMs = 2500;
    this._pollHiddenIntervalMs = 4000;
    this._pollMaxIntervalMs = 6000;
    this._isSplashVisible = false;
    this._pollFailureCount = 0;
    this._pollHealth = 'healthy';
    this._lastPollDurationMs = 0;
    this._isPanelHidden = typeof document !== 'undefined' && document && document.hidden === true;
    this._isPanelBlurred = false;
    this._lastActivityAt = Date.now();
    this._visibilityCleanups = [];

    if (typeof globalEventBus !== 'undefined') {
      const events = typeof OpenGeoEvents !== 'undefined' ? OpenGeoEvents : { VIEWPORT_CHANGED: 'viewport:changed' };
      this._unsubscribeViewport = globalEventBus.on(events.VIEWPORT_CHANGED, () => this._onPanelViewportChanged());
    }
    this._bindVisibilityAdapters();
  }

  _bindVisibilityAdapters() {
    if (typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') {
      const onVis = () => {
        this._isPanelHidden = document.hidden === true;
        if (!this._isPanelHidden) {
          this._lastActivityAt = Date.now();
          this._wakePoll();
        }
      };
      document.addEventListener('visibilitychange', onVis);
      this._visibilityCleanups.push(() => document.removeEventListener('visibilitychange', onVis));
    }
    if (typeof window !== 'undefined' && window && typeof window.addEventListener === 'function') {
      const onFocus = () => {
        this._isPanelBlurred = false;
        this._lastActivityAt = Date.now();
        this._wakePoll();
      };
      const onBlur = () => {
        this._isPanelBlurred = true;
      };
      window.addEventListener('focus', onFocus);
      window.addEventListener('blur', onBlur);
      this._visibilityCleanups.push(() => window.removeEventListener('focus', onFocus));
      this._visibilityCleanups.push(() => window.removeEventListener('blur', onBlur));
    }
  }

  setSplashVisible(visible) {
    const next = Boolean(visible);
    const wasVisible = this._isSplashVisible;
    this._isSplashVisible = next;
    if (wasVisible && !next) {
      this._lastActivityAt = Date.now();
      this._wakePoll();
    }
  }

  _wakePoll() {
    if (!this.isRunning || this._pollInFlight) return;
    if (this._syncTimer) {
      clearTimeout(this._syncTimer);
      this._syncTimer = null;
    }
    this._schedulePoll(0);
  }

  setActiveComp(compId) {
    this._pollEpoch += 1;
    const existing = this.session.composition || {};
    if (existing.compId !== compId) {
      this.session.setComposition(Object.assign({}, existing, { compId }));
      this._resetCameraProtocol();
    }
    this.isKeyframeRecording = this.isKeyframeRecordingEnabled(compId);
    if (compId) this._suspendActiveCompPolling = false;
  }

  beginNewDocument() {
    this._pollEpoch += 1;
    this._suspendActiveCompPolling = true;
    this._lastAeCamState = null;
    this._activeControllerId = null;
    this._pendingCamera = null;
    this._lastPushedCamera = null;
    this._cameraWrites.clear();
    this._latestLocalIntentRevision = 0;
    this._lastAcknowledgedRevision = 0;
    this._lastPushCompletedAt = 0;
    this._detachedAeCamera = null;
    this.isKeyframeRecording = false;
    if (this._cameraPushTimer) clearTimeout(this._cameraPushTimer);
    this._cameraPushTimer = null;
  }

  cancelNewDocument() {
    this._suspendActiveCompPolling = false;
  }

  get _cameraPushInFlight() {
    return this._cameraPushInFlightCount > 0;
  }

  set _cameraPushInFlight(value) {
    this._cameraPushInFlightCount = value ? Math.max(1, this._cameraPushInFlightCount) : 0;
  }

  getActiveCompId() {
    return this.session.composition && this.session.composition.compId;
  }

  start() {
    if (this.isRunning) return;
    this.isRunning = true;
    this._schedulePoll(0);
  }

  setKeyframeRecording(enabled, compId) {
    const targetCompId = compId === undefined ? this.getActiveCompId() : compId;
    if (!targetCompId) {
      this.isKeyframeRecording = false;
      return false;
    }
    const key = String(targetCompId);
    if (enabled) this._recordingByComp.set(key, true);
    else this._recordingByComp.delete(key);
    if (String(this.getActiveCompId() || '') === key) this.isKeyframeRecording = !!enabled;
    return !!enabled;
  }

  isKeyframeRecordingEnabled(compId) {
    const targetCompId = compId === undefined ? this.getActiveCompId() : compId;
    return !!targetCompId && this._recordingByComp.get(String(targetCompId)) === true;
  }

  getHealth() {
    return {
      state: this._pollHealth,
      consecutiveFailures: this._pollFailureCount,
      lastDurationMs: this._lastPollDurationMs,
      nextIntervalMs: this._getNextPollDelay()
    };
  }

  _schedulePoll(delayMs) {
    if (!this.isRunning || this._syncTimer) return;
    this._syncTimer = setTimeout(() => {
      this._syncTimer = null;
      this._pollAfterEffects();
    }, Math.max(0, delayMs));
  }

  _stopPolling() {
    this._pollEpoch += 1;
    if (this._syncTimer) clearTimeout(this._syncTimer);
    if (this._cameraPushTimer) clearTimeout(this._cameraPushTimer);
    this._syncTimer = null;
    this._cameraPushTimer = null;
    this._pendingCamera = null;
    this._cameraWrites.clear();
    this._latestLocalIntentRevision = 0;
    this._lastAcknowledgedRevision = 0;
    this._lastPushCompletedAt = 0;
    this._detachedAeCamera = null;
  }

  _nextRevision() {
    this._revisionClock = (this._revisionClock + 1) % this._revisionModulus;
    if (this._revisionClock === 0) this._revisionClock = 1;
    return this._revisionClock;
  }

  _isRevisionAfter(candidate, reference) {
    const left = Number(candidate);
    const right = Number(reference);
    if (!isFinite(left) || !isFinite(right) || left === right) return false;
    const delta = (left - right + this._revisionModulus) % this._revisionModulus;
    return delta > 0 && delta < this._revisionModulus / 2;
  }

  _acknowledgeRevision(revision) {
    const normalized = Number(revision);
    if (!isFinite(normalized) || normalized < 0 || normalized >= this._revisionModulus) return;
    if (this._lastAcknowledgedRevision === 0 || normalized === this._lastAcknowledgedRevision ||
        this._isRevisionAfter(normalized, this._lastAcknowledgedRevision)) {
      this._lastAcknowledgedRevision = normalized;
    }
  }

  async _onPanelViewportChanged() {
    this._lastActivityAt = Date.now();
    const compId = this.getActiveCompId();
    if (!this.isRunning || !compId || this.isApplyingAeState) return;

    const currentLat = this.session.mapState.latitude;
    const currentLng = this.session.mapState.longitude;
    const currentZoom = this.session.mapState.compZoom;
    const currentPitch = this.session.mapState.pitch || 0;
    const currentBearing = this.session.mapState.bearing || 0;

    if (!this.isKeyframeRecording && this._lastPushedCamera && this._lastPushedCamera.compId === compId) {
      const pitchDiff = Math.abs(currentPitch - (this._lastPushedCamera.pitch || 0));
      const rawBearDiff = Math.abs(currentBearing - (this._lastPushedCamera.bearing || 0));
      const bearingDiff = Math.min(rawBearDiff, 360 - rawBearDiff);
      const isEquivalent = pitchDiff < 0.1 && bearingDiff < 0.5 && (typeof MercatorProjection !== 'undefined' && MercatorProjection.camerasEquivalent
        ? MercatorProjection.camerasEquivalent(
            { lat: currentLat, lng: currentLng, zoom: currentZoom },
            this._lastPushedCamera,
            { tileSize: this.session.mapState.tileSize }
          )
        : (Math.abs(currentLat - this._lastPushedCamera.lat) < 1e-6 && Math.abs(currentLng - this._lastPushedCamera.lng) < 1e-6 && Math.abs(currentZoom - this._lastPushedCamera.zoom) < 0.001));
      if (isEquivalent) {
        return;
      }
    }

    this._pendingCamera = {
      compId,
      lat: currentLat,
      lng: currentLng,
      zoom: currentZoom,
      pitch: currentPitch,
      bearing: currentBearing,
      recordKeyframe: this.isKeyframeRecording,
      revision: this._nextRevision()
    };
    this._lastPushedCamera = { compId, lat: currentLat, lng: currentLng, zoom: currentZoom, pitch: currentPitch, bearing: currentBearing };
    // A poll that started before this local intent is necessarily stale, even
    // while the debounced write has not reached After Effects yet.
    this._latestLocalIntentRevision = this._pendingCamera.revision;
    this._detachedAeCamera = null;

    clearTimeout(this._cameraPushTimer);
    this._cameraPushTimer = setTimeout(async () => {
      this._cameraPushTimer = null;
      const camera = this._pendingCamera;
      this._pendingCamera = null;
      if (!camera || !this.isRunning || camera.compId !== this.getActiveCompId()) {
        if (camera && camera.revision === this._latestLocalIntentRevision) {
          this._latestLocalIntentRevision = this._lastAcknowledgedRevision;
        }
        return;
      }

      this._cameraWrites.set(camera.revision, camera);
      this._pruneCameraWrites();
      this._cameraPushInFlightCount += 1;
      try {
        const result = await this.aeBridge.invoke('camera.update', camera, { timeoutMs: 10000 });
        if (!this.isRunning || camera.compId !== this.getActiveCompId()) return;
        if (result && result.applied === false) {
          this._cameraWrites.delete(camera.revision);
          if (camera.revision === this._latestLocalIntentRevision) {
            this._lastPushedCamera = null;
            this._latestLocalIntentRevision = this._lastAcknowledgedRevision;
            this._detachedAeCamera = result.camera || null;
          }
          return;
        }
        if (result && result.camera) {
          this._cameraWrites.set(camera.revision, Object.assign({}, camera, result.camera));
        }
        if (result && isFinite(Number(result.appliedRevision))) {
          this._acknowledgeRevision(result.appliedRevision);
        }
      } catch (e) {
        if (!this.isRunning || camera.compId !== this.getActiveCompId()) return;
        this._cameraWrites.delete(camera.revision);
        if (camera.revision === this._latestLocalIntentRevision) {
          this._lastPushedCamera = null;
          this._latestLocalIntentRevision = this._lastAcknowledgedRevision;
        }
        if (e && e.message && e.message.indexOf('Object is invalid') !== -1) {
          // AE object was invalidated during camera write (e.g. comp closed or transaction in flight); dropped gracefully
        } else {
          console.warn('[AESyncEngine] Camera sync failed', e.message);
        }
      } finally {
        this._cameraPushInFlightCount = Math.max(0, this._cameraPushInFlightCount - 1);
        if (camera.compId === this.getActiveCompId()) {
          this._lastPushCompletedAt = Date.now();
        }
      }
    }, 200);
  }

  async _pollAfterEffects() {
    if (!this.isRunning || this._pollInFlight) return;
    this._pollInFlight = true;
    const pollEpoch = this._pollEpoch;
    const startedAt = Date.now();

    try {
      const state = await this.aeBridge.invoke('camera.getActive', {}, { timeoutMs: 10000 });
      this._markPollSuccess(Date.now() - startedAt);
      if (!state || !this.isRunning || pollEpoch !== this._pollEpoch || this._suspendActiveCompPolling) return;
      if (typeof state.projectPath === 'string' && typeof StoragePathService !== 'undefined' && typeof StoragePathService.setActiveProjectPath === 'function') {
        StoragePathService.setActiveProjectPath(state.projectPath || null);
      }

      const activeCompId = this.getActiveCompId();
      if (!state.compId && activeCompId) {
        const oldId = activeCompId;
        this.setActiveComp(null);
        this._activeControllerId = null;
        if (typeof globalEventBus !== 'undefined') {
          const eventName = typeof OpenGeoEvents !== 'undefined' ? OpenGeoEvents.SYNC_COMP_CHANGED : 'sync:compChanged';
          globalEventBus.emit(eventName, { newId: null, oldId });
        }
        return;
      }
      if (state.compId && state.compId !== activeCompId) {
        const oldId = activeCompId;
        this.setActiveComp(state.compId);
        if (state.compWidth && state.compHeight && this.session) {
          this.session.setComposition(Object.assign({}, this.session.composition || {}, {
            compId: state.compId,
            width: state.compWidth,
            height: state.compHeight
          }));
        }
        this._activeControllerId = state.controllerId || null;
        if (state.camera) {
          this._lastAeCamState = `${state.camera.lat}_${state.camera.lng}_${state.camera.zoom}_${state.camera.bearing || 0}_${state.camera.pitch || 0}`;
          this._lastPushedCamera = {
            compId: state.compId,
            lat: state.camera.lat,
            lng: state.camera.lng,
            zoom: state.camera.zoom,
            pitch: state.camera.pitch || 0,
            bearing: state.camera.bearing || 0
          };
        }
        if (typeof globalEventBus !== 'undefined') {
          const eventName = typeof OpenGeoEvents !== 'undefined' ? OpenGeoEvents.SYNC_COMP_CHANGED : 'sync:compChanged';
          globalEventBus.emit(eventName, { newId: state.compId, oldId, camera: state.camera || null });
          if (state.camera) {
            const camEventName = typeof OpenGeoEvents !== 'undefined' ? OpenGeoEvents.SYNC_AE_CAMERA : 'sync:aeCamera';
            globalEventBus.emit(camEventName, {
              compId: state.compId,
              lat: state.camera.lat,
              lng: state.camera.lng,
              zoom: state.camera.zoom,
              pitch: state.camera.pitch || 0,
              bearing: state.camera.bearing || 0
            });
          }
        }
        return;
      }

      if (state.controllerId !== undefined && state.controllerId !== this._activeControllerId) {
        // Controller replacement invalidates pending acknowledgements, even if
        // the composition id is unchanged.
        if (this._activeControllerId !== null) this._resetCameraProtocol();
        this._activeControllerId = state.controllerId;
      }

      if (state.compWidth && state.compHeight && this.session) {
        const curW = (this.session.composition && this.session.composition.width) || (this.session.mapState && this.session.mapState.compWidth);
        const curH = (this.session.composition && this.session.composition.height) || (this.session.mapState && this.session.mapState.compHeight);
        if (curW !== state.compWidth || curH !== state.compHeight) {
          const updated = Object.assign({}, this.session.composition || {}, { width: state.compWidth, height: state.compHeight });
          this.session.setComposition(updated);
          if (typeof globalEventBus !== 'undefined') {
            globalEventBus.emit('composition:resized', { width: state.compWidth, height: state.compHeight });
          }
        }
      }

      if (state.camera) {
        const camHash = `${state.camera.lat}_${state.camera.lng}_${state.camera.zoom}_${state.camera.bearing || 0}_${state.camera.pitch || 0}`;
        if (this._shouldIgnoreAeCamera(state.camera, state.appliedRevision, startedAt)) return;
        if (camHash !== this._lastAeCamState) {
          this._lastAeCamState = camHash;
          this._lastPushedCamera = {
            compId: activeCompId,
            lat: state.camera.lat,
            lng: state.camera.lng,
            zoom: state.camera.zoom,
            pitch: state.camera.pitch || 0,
            bearing: state.camera.bearing || 0
          };
          if (typeof globalEventBus !== 'undefined') {
            const eventName = typeof OpenGeoEvents !== 'undefined' ? OpenGeoEvents.SYNC_AE_CAMERA : 'sync:aeCamera';
            globalEventBus.emit(eventName, state.camera);
          }
        }
      }
    } catch (e) {
      this._markPollFailure(e, Date.now() - startedAt);
    } finally {
      this._pollInFlight = false;
      if (this.isRunning) this._schedulePoll(this._getNextPollDelay());
    }
  }

  _shouldIgnoreAeCamera(camera, appliedRevision, pollStartedAt) {
    const revision = Number(appliedRevision);
    const hasRevision = isFinite(revision) && revision >= 0;

    // Detect After Effects Undo (Ctrl+Z): if no local push is queued or in flight
    // and this poll started AFTER our last completed push, a lower revision (or 0)
    // means AE reverted its Sync Revision slider and we must accept AE's state.
    const isFreshPostPushPoll = Number.isFinite(pollStartedAt) &&
      !this._pendingCamera &&
      !this._cameraPushInFlight &&
      this._lastPushCompletedAt > 0 &&
      pollStartedAt > this._lastPushCompletedAt;
    if (hasRevision && isFreshPostPushPoll && this._lastAcknowledgedRevision > 0 &&
        (revision === 0 || this._isRevisionAfter(this._lastAcknowledgedRevision, revision))) {
      this._lastAcknowledgedRevision = revision;
      this._latestLocalIntentRevision = revision;
      this._cameraWrites.clear();
      this._lastAeCamState = null;
      this._detachedAeCamera = null;
      return false;
    }

    // Revision zero is the Host sentinel for "no panel write acknowledged";
    // it is not a member of the circular sequence generated by _nextRevision().
    // Any pending local intent is therefore newer than zero regardless of the
    // clock's position relative to the modulus midpoint.
    if (hasRevision && this._latestLocalIntentRevision > 0 &&
        (revision === 0 || this._isRevisionAfter(this._latestLocalIntentRevision, revision))) return true;

    if (this._detachedAeCamera) {
      if (MercatorProjection.camerasEquivalent(camera, this._detachedAeCamera, { pixelTolerance: 2, zoomTolerance: 0.002 })) {
        // Navigation outside a keyframe intentionally remains local while
        // Record is off. Repeating the unchanged timeline camera must not snap
        // the panel back. A real timeline/AE camera change clears this guard.
        return true;
      }
      this._detachedAeCamera = null;
    }

    if (!hasRevision) return false;

    const localWrite = this._cameraWrites.get(revision);
    if (localWrite) {
      this._acknowledgeRevision(revision);
      this._deleteAcknowledgedWrites(revision);
      if (MercatorProjection.camerasEquivalent(camera, localWrite, { pixelTolerance: 1, zoomTolerance: 0.002 })) {
        this._lastAeCamState = `${camera.lat}_${camera.lng}_${camera.zoom}_${camera.bearing || 0}_${camera.pitch || 0}`;
        return true;
      }
      // Same revision but different values means the user subsequently moved
      // the camera in AE. It is a real remote update and must be applied.
      return false;
    }

    // A response older than an already acknowledged write was in flight before
    // the write reached AE. Suppress that stale snapshot only; do not adopt
    // unrecognized cross-session revisions into active circular comparison state.
    if (this._lastAcknowledgedRevision > 0 && this._isRevisionAfter(this._lastAcknowledgedRevision, revision)) return true;
    return false;
  }

  _markPollSuccess(durationMs) {
    this._lastPollDurationMs = durationMs;
    const recovered = this._pollHealth === 'degraded';
    this._pollFailureCount = 0;
    this._pollHealth = 'healthy';
    if (recovered) this._emitHealth('AE sync recovered.', false);
  }

  _markPollFailure(error, durationMs) {
    this._lastPollDurationMs = durationMs;
    this._pollFailureCount += 1;
    if (this._pollFailureCount >= 3 && this._pollHealth !== 'degraded') {
      this._pollHealth = 'degraded';
      this._emitHealth('AE sync temporarily degraded; retrying in the background.', false, error);
    }
  }

  _getNextPollDelay() {
    if (this._pollFailureCount > 0) {
      return Math.min(this._pollMaxIntervalMs, this._pollBaseIntervalMs * Math.pow(2, this._pollFailureCount - 1));
    }
    if (this._isPanelHidden || this._isPanelBlurred || this._isSplashVisible) {
      return this._pollHiddenIntervalMs;
    }
    if (this.isKeyframeRecording && this.getActiveCompId()) {
      return this._pollRecordingIntervalMs;
    }
    const idleMs = Date.now() - (this._lastActivityAt || 0);
    if (!this.getActiveCompId() || idleMs > 6000) {
      return this._pollCalmIntervalMs;
    }
    return this._pollBaseIntervalMs;
  }

  _emitHealth(message, isError, error) {
    if (typeof globalEventBus === 'undefined') return;
    const detail = {
      state: this._pollHealth,
      consecutiveFailures: this._pollFailureCount,
      durationMs: this._lastPollDurationMs,
      message,
      error: error ? String(error.message || error) : null
    };
    globalEventBus.emit('sync:health', detail);
    globalEventBus.emit('ui:status', { message, isError: !!isError });
  }

  _deleteAcknowledgedWrites(revision) {
    for (const candidate of this._cameraWrites.keys()) {
      if (candidate === revision || this._isRevisionAfter(revision, candidate)) this._cameraWrites.delete(candidate);
    }
  }

  _pruneCameraWrites() {
    while (this._cameraWrites.size > 32) {
      const oldest = this._cameraWrites.keys().next();
      if (oldest.done) break;
      this._cameraWrites.delete(oldest.value);
    }
  }

  _resetCameraProtocol() {
    this._lastAeCamState = null;
    this._lastPushedCamera = null;
    this._activeControllerId = null;
    this._cameraWrites.clear();
    this._lastAcknowledgedRevision = 0;
    this._latestLocalIntentRevision = 0;
    this._lastPushCompletedAt = 0;
    this._detachedAeCamera = null;
  }

  dispose() {
    this.isRunning = false;
    this._stopPolling();
    this._recordingByComp.clear();
    this.isKeyframeRecording = false;
    if (this._unsubscribeViewport) this._unsubscribeViewport();
    this._unsubscribeViewport = null;
    if (Array.isArray(this._visibilityCleanups)) {
      while (this._visibilityCleanups.length) {
        try { this._visibilityCleanups.pop()(); } catch (_e) {}
      }
    }
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = AESyncEngine;
}
if (typeof window !== 'undefined') {
  window.AESyncEngine = AESyncEngine;
}
