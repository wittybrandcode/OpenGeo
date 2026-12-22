class TilePlanner {
  constructor(app) {
    this.app = app;
  }

  /**
   * Plans which tiles need to be downloaded based on the camera trajectory.
   * Optimizes for spatial coverage and incorporates the "Base Zoom + Peak Zoom" coverage strategy.
   * @param {Array} frames - Array of AE camera keyframe objects { lat, lon, zoom }
   * @param {Object} options - { qualityOffset, sourceTileSize, maxSourceZoom, sourceKey, fetchWidth, fetchHeight, gutterTiles, includeBaseCoverage }
   * @returns {Array} Unique download requests with placements and coverageSamples metadata
   */
  createPlan(frames, options) {
    const {
      qualityOffset, sourceTileSize, maxSourceZoom, sourceKey, providerSignature,
      fetchWidth, fetchHeight, gutterTiles, includeBaseCoverage
    } = options;
    
    let currentQualityOffset = qualityOffset;
    if (sourceTileSize === 512) {
      currentQualityOffset = qualityOffset - 1;
    }

    const blendDuration = options.blendDuration !== undefined ? options.blendDuration : 0;
    const zoomKeyframes = Array.isArray(options.zoomKeyframes) && options.zoomKeyframes.length > 1
      ? options.zoomKeyframes
      : null;

    // Align sampled frame positions to AE MapPivot's nonlinear screen-space trajectory on zoom+pan intervals
    const resolvedFrames = (zoomKeyframes && typeof MercatorMath !== 'undefined' && typeof MercatorMath.screenSpaceTrajectoryPoint === 'function')
      ? frames.map((f, idx) => {
          const ft = f && f.time !== undefined ? Number(f.time) : null;
          if (!Number.isFinite(ft)) return f;
          let k1 = null, k2 = null;
          for (let ki = 0; ki < zoomKeyframes.length - 1; ki++) {
            if (ft >= zoomKeyframes[ki].time && ft <= zoomKeyframes[ki + 1].time) {
              k1 = zoomKeyframes[ki];
              k2 = zoomKeyframes[ki + 1];
              break;
            }
          }
          if (!k1 || !k2 || k2.time <= k1.time || Math.abs((k2.zoom || 0) - (k1.zoom || 0)) <= 0.2) return f;
          const u = Math.max(0, Math.min(1, (ft - k1.time) / (k2.time - k1.time)));
          const pt = MercatorMath.screenSpaceTrajectoryPoint(k1, k2, u, { currentZoom: f.zoom });
          return Object.assign({}, f, { lat: pt.lat, lon: pt.lng });
        })
      : frames;

    let minZoom = 99;
    let maxZoom = -1;
    const frameZooms = [];
    for (let i = 0; i < resolvedFrames.length; i++) {
      const f = resolvedFrames[i];
      if (f.zoom < minZoom) minZoom = f.zoom;
      if (f.zoom > maxZoom) maxZoom = f.zoom;
      const z = Math.max(0, Math.min(maxSourceZoom, Math.floor(f.zoom + currentQualityOffset)));
      frameZooms.push(z);
    }

    const minDownloadZoom = Math.max(0, Math.min(maxSourceZoom, Math.floor(minZoom + currentQualityOffset)));
    const maxDownloadZoom = Math.max(0, Math.min(maxSourceZoom, Math.floor(maxZoom + currentQualityOffset)));

    // Detect zoom level boundary transitions across frames
    const zoomTransitions = [];
    if (blendDuration > 0 && resolvedFrames.length > 1) {
      for (let i = 1; i < resolvedFrames.length; i++) {
        const prevZ = frameZooms[i - 1];
        const currZ = frameZooms[i];
        if (prevZ !== currZ) {
          const prevTime = resolvedFrames[i - 1].time !== undefined ? resolvedFrames[i - 1].time : ((i - 1) / 30);
          const currTime = resolvedFrames[i].time !== undefined ? resolvedFrames[i].time : (i / 30);
          const boundaryTime = (prevTime + currTime) / 2;
          let startTime = Math.max(0, boundaryTime - blendDuration / 2);
          const endTime = boundaryTime + blendDuration / 2;

          const prevTr = zoomTransitions.length ? zoomTransitions[zoomTransitions.length - 1] : null;
          if (prevTr && startTime < prevTr.endTime) {
            const mid = Number(((prevTr.boundaryTime + boundaryTime) / 2).toFixed(4));
            prevTr.endTime = Math.min(prevTr.endTime, mid);
            prevTr.duration = Number(Math.max(0, prevTr.endTime - prevTr.startTime).toFixed(4));
            startTime = Math.max(startTime, mid);
          }

          const existing = zoomTransitions.find(t =>
            t.fromZoom === prevZ && t.toZoom === currZ && Math.abs(t.startTime - startTime) < blendDuration
          );
          if (!existing && endTime > startTime) {
            zoomTransitions.push({
              fromZoom: prevZ,
              toZoom: currZ,
              boundaryTime: Number(boundaryTime.toFixed(4)),
              startTime: Number(startTime.toFixed(4)),
              endTime: Number(endTime.toFixed(4)),
              duration: Number((endTime - startTime).toFixed(4))
            });
          }
        }
      }
    }

    const samples = [];
    
    // Spatial Cache to prevent redundant calculations for identical/near-identical frames
    let lastFrameState = { lat: null, lon: null, zoom: null, rawZoom: null, pitch: null, bearing: null, extraZooms: [], tiles: [] };

    for (let frameIndex = 0; frameIndex < resolvedFrames.length; frameIndex++) {
      const frame = resolvedFrames[frameIndex];
      const frameDownloadZoom = frameZooms[frameIndex];
      const effectiveZoom = frameDownloadZoom;

      // Identify active transitions for this frame
      const frameTime = frame.time !== undefined ? frame.time : (frameIndex / 30);
      const activeTransitions = zoomTransitions.filter(tr => frameTime >= tr.startTime && frameTime <= tr.endTime);
      const extraZooms = [];
      for (let at = 0; at < activeTransitions.length; at++) {
        const tr = activeTransitions[at];
        const targetExtra = (effectiveZoom === tr.fromZoom) ? tr.toZoom : (effectiveZoom === tr.toZoom ? tr.fromZoom : null);
        if (targetExtra !== null && targetExtra !== effectiveZoom && extraZooms.indexOf(targetExtra) === -1) {
          extraZooms.push(targetExtra);
        }
      }

      // Check Spatial Cache (if camera hasn't moved significantly, reuse tiles)
      const zoomDiff = Math.abs(frameDownloadZoom - lastFrameState.zoom);
      const rawZoomDiff = lastFrameState.rawZoom !== null ? Math.abs(frame.zoom - lastFrameState.rawZoom) : Infinity;
      const pitchDiff = Math.abs((Number(frame.pitch) || 0) - (Number(lastFrameState.pitch) || 0));
      const rawBearDiff = Math.abs((((Number(frame.bearing) || 0) % 360 + 360) % 360) - (((Number(lastFrameState.bearing) || 0) % 360 + 360) % 360));
      const bearingDiff = Math.min(rawBearDiff, 360 - rawBearDiff);
      const extraZoomChanged = (lastFrameState.extraZooms || []).join(',') !== extraZooms.join(',');
      const movementPixels = MercatorProjection.cameraPixelDistance(
        frame,
        lastFrameState,
        frameDownloadZoom,
        sourceTileSize
      );
      const hasCachedFrame = lastFrameState.lat !== null && lastFrameState.lon !== null && lastFrameState.zoom !== null;
      
      // A geographic epsilon changes meaning with latitude and zoom. Reuse is
      // safe only when the projected camera movement is below one source pixel,
      // continuous camera zoom has not shifted meaningfully, and transitions match.
      if (hasCachedFrame && movementPixels < 1 && zoomDiff === 0 && rawZoomDiff < 0.02 && pitchDiff < 0.5 && bearingDiff < 1 && !extraZoomChanged) {
        samples.push({
          sampleId: frame.sampleId !== undefined ? frame.sampleId : `frame-${frameIndex}`,
          camera: frame,
          tiles: lastFrameState.tiles
        });
      } else {
        // Calculate new tiles
        const tiles = CoveragePlanner.planComposition(frame, {
          width: fetchWidth,
          height: fetchHeight,
          downloadZoom: effectiveZoom,
          tileSize: 256,
          gutterTiles,
          alignMegaTiles: false
        });

        // Add extra dual-zoom transition tiles when inside blend window
        let transitionTiles = [];
        for (let ez = 0; ez < extraZooms.length; ez++) {
          const tTiles = CoveragePlanner.planComposition(frame, {
            width: fetchWidth,
            height: fetchHeight,
            downloadZoom: extraZooms[ez],
            tileSize: 256,
            gutterTiles,
            alignMegaTiles: false
          });
          transitionTiles = transitionTiles.concat(tTiles);
        }

        // Continuous Base Pyramid Coverage:
        // When the shot spans multiple download zooms, use minDownloadZoom as the
        // shared base layer for higher-zoom frames; when zoom is constant across
        // the shot, synthesize a continuous (effectiveZoom - 2) underlay.
        let baseTiles = [];
        const baseCoverageZoom = maxDownloadZoom > minDownloadZoom
          ? minDownloadZoom
          : Math.max(0, effectiveZoom - 2);
        if (includeBaseCoverage === true && effectiveZoom > baseCoverageZoom) {
          baseTiles = CoveragePlanner.planComposition(frame, {
            width: fetchWidth,
            height: fetchHeight,
            downloadZoom: baseCoverageZoom,
            tileSize: 256,
            gutterTiles: Math.max(1, gutterTiles || 1),
            alignMegaTiles: false
          }).map(bt => Object.assign({}, bt, { isBaseCoverage: true }));
        }

        // Order baseTiles first, then transitionTiles, then highest-detail active tiles
        const allVisibleTiles = baseTiles.concat(transitionTiles).concat(tiles);

        for (const t of allVisibleTiles) {
          if (!t.url) t.url = (this.app.providerManager && typeof this.app.providerManager.buildTileUrl === 'function') ? this.app.providerManager.buildTileUrl(sourceKey, t.wrappedX, t.y, t.z) : this.app.buildTileUrl(sourceKey, t.wrappedX, t.y, t.z);
          t.source = sourceKey;
        }

        samples.push({
          sampleId: frame.sampleId !== undefined ? frame.sampleId : `frame-${frameIndex}`,
          camera: frame,
          tiles: allVisibleTiles
        });

        // Update cache
        lastFrameState = {
          lat: frame.lat,
          lon: frame.lon,
          zoom: frameDownloadZoom,
          rawZoom: frame.zoom,
          pitch: frame.pitch || 0,
          bearing: frame.bearing || 0,
          extraZooms: extraZooms.slice(),
          tiles: allVisibleTiles
        };
      }
    }

    const plan = PlacementExpander.createDownloadPlan(samples, {
      providerSignature: providerSignature || sourceKey,
      tileMatrix: options.tileMatrix || 'webMercator',
      sourceTileSize
    });
    plan.zoomTransitions = zoomTransitions;
    return plan;
  }
}

TilePlanner.DEFAULT_BLEND_DURATION = 0.25;

if (typeof module !== 'undefined' && module.exports) {
  module.exports = TilePlanner;
}
if (typeof window !== 'undefined') {
  window.TilePlanner = TilePlanner;
}
