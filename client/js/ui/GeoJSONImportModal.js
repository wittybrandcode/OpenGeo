/**
 * OpenGeo GeoJSON Interactive Map Import Modal Controller (v2.0.0)
 * Self-contained Split-Pane Modal:
 * - Built-in Interactive Web Mercator Preview Map (<canvas id="geojson-modal-map-canvas">)
 * - Instant GeoJSONLayer Mercator LOD compilation, graticule & TileManager tile backdrop
 * - Click-to-select, Shift/Box-Select marquee, pan & cursor-anchored wheel zoom
 * - Virtualized component picker (handles 5,000+ features effortlessly)
 */

(function (root, factory) {
  const exported = factory();
  if (typeof window !== 'undefined' && window) {
    window.GeoJSONImportModal = exported;
    if (typeof root !== 'undefined' && root) root.GeoJSONImportModal = exported;
  } else if (typeof self !== 'undefined' && self) {
    self.GeoJSONImportModal = exported;
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAP_SIZE = 262144;
  const VIRTUAL_ROW_HEIGHT = 34;
  const VIRTUAL_BUFFER = 5;
  const VIRTUAL_MIN_WINDOW = 22;

  function toWorldXY(lng, lat) {
    const safeLat = Math.max(-85.05112878, Math.min(85.05112878, Number(lat) || 0));
    const rad = (safeLat * Math.PI) / 180;
    const mN = Math.log(Math.tan(Math.PI / 4 + rad / 2));
    const normLng = ((((Number(lng) || 0) + 180) % 360 + 360) % 360) - 180;
    return [
      ((normLng + 180) / 360) * MAP_SIZE,
      ((1 - mN / Math.PI) / 2) * MAP_SIZE
    ];
  }

  function worldToLatLng(wx, wy) {
    const normWx = ((wx % MAP_SIZE) + MAP_SIZE) % MAP_SIZE;
    const lng = (normWx / MAP_SIZE) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * wy) / MAP_SIZE;
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    return {
      lat: Math.max(-85.05112878, Math.min(85.05112878, lat)),
      lng
    };
  }

  class GeoJSONImportModal {
    constructor(app) {
      this.app = app;
      this.engine = (typeof window !== 'undefined' && window.GeoJSONEngine) ||
        (typeof global !== 'undefined' && global.GeoJSONEngine) ||
        (typeof GeoJSONEngine !== 'undefined' ? GeoJSONEngine : null);

      this.isOpen = false;
      this.isListOpen = false;
      this.boxSelectMode = false;
      this.validation = null;
      this.fileInfo = null;
      this.features = [];
      this._filteredFeatures = [];
      this._rawFeatureCount = 0;
      this._activeTypeFilter = 'all';
      this._activeSelectionFilter = 'all';
      this._searchQuery = '';
      this._hoveredRawIndex = null;
      this._highlightedRawIndex = -1;
      this._userTouchedSimplify = false;
      this._filterDebounceTimer = null;
      this._scrollRafId = null;
      this._mapRenderRafId = null;
      this._hoverMapRafId = null;
      this._pendingHoverPt = null;
      this._tileRequestTimer = null;
      this._unsubscribeTileLoad = null;
      this._resizeObserver = null;
      this._modalDrag = null;
      this.activeMode = 'separate';
      this._editingFeatureId = null;
      this._availableMaps = [];
      this._pendingUploadAsNew = false;
      this._onConfirmPromise = null;
      this._resolveConfirm = null;
      this._rejectConfirm = null;

      this._modalViewport = this._createModalViewport();
      const LayerClass = (typeof window !== 'undefined' && window.GeoJSONLayer) ||
        (typeof global !== 'undefined' && global.GeoJSONLayer) ||
        (typeof GeoJSONLayer !== 'undefined' ? GeoJSONLayer : null);
      this._modalLayer = LayerClass ? new LayerClass(this._modalViewport, null, { silent: true }) : null;

      this._elements = {};
      this._domCleanups = [];
      this._bound = false;
    }

    _listen(target, event, handler, options) {
      if (!target || typeof target.addEventListener !== 'function') return;
      target.addEventListener(event, handler, options);
      this._domCleanups.push(() => {
        if (typeof target.removeEventListener === 'function') {
          target.removeEventListener(event, handler, options);
        }
      });
    }

    _createModalViewport() {
      const vp = {
        mapState: { panelWidth: 480, panelHeight: 440 },
        width: 480,
        height: 440,
        centerLat: 0,
        centerLng: 0,
        zoom: 2,
        pitch: 0,
        bearing: 0,
        tileSize: 256,
        latLngToScreen(lat, lng) {
          const c = toWorldXY(vp.centerLng, vp.centerLat);
          const p = toWorldXY(lng, lat);
          const scale = (vp.tileSize * Math.pow(2, vp.zoom)) / MAP_SIZE;
          let dx = p[0] - c[0];
          if (dx > 131072) dx -= MAP_SIZE;
          else if (dx < -131072) dx += MAP_SIZE;
          return {
            x: vp.width / 2 + dx * scale,
            y: vp.height / 2 + (p[1] - c[1]) * scale
          };
        },
        screenToLatLng(x, y) {
          const c = toWorldXY(vp.centerLng, vp.centerLat);
          const scale = (vp.tileSize * Math.pow(2, vp.zoom)) / MAP_SIZE;
          const wx = c[0] + (x - vp.width / 2) / scale;
          const wy = Math.max(0, Math.min(MAP_SIZE, c[1] + (y - vp.height / 2) / scale));
          return worldToLatLng(wx, wy);
        }
      };
      return vp;
    }

    _cacheDom() {
      if (this._bound) return;
      this._elements.overlay = document.getElementById('geojson-import-modal');
      if (!this._elements.overlay) return;

      this._elements.panel = this._elements.overlay.querySelector('.geojson-modal-panel');
      this._elements.title = document.getElementById('geojson-modal-title');
      this._elements.subtitle = document.getElementById('geojson-modal-file-subtitle');
      this._elements.openFileBtn = document.getElementById('geojson-open-file-btn');
      this._elements.activeMapSelect = document.getElementById('geojson-active-map-select');
      this._elements.editModeBadge = document.getElementById('geojson-edit-mode-badge');
      this._elements.emptyDropzone = document.getElementById('geojson-empty-dropzone');
      this._elements.emptyTitle = document.getElementById('geojson-empty-title');
      this._elements.emptyDesc = document.getElementById('geojson-empty-desc');
      this._elements.dropzoneBrowseBtn = document.getElementById('geojson-dropzone-browse-btn');
      this._elements.peekBtn = document.getElementById('geojson-peek-btn');
      this._elements.closeBtn = document.getElementById('geojson-modal-close');
      this._elements.cancelBtn = document.getElementById('geojson-btn-cancel');
      this._elements.importBtn = document.getElementById('geojson-btn-import');
      this._elements.importBtnLabel = document.getElementById('geojson-import-btn-label');
      this._elements.statFeatures = document.getElementById('geojson-stat-features');
      this._elements.statPoints = document.getElementById('geojson-stat-points');
      this._elements.statSelected = document.getElementById('geojson-stat-selected');
      this._elements.lodContainer = document.getElementById('geojson-lod-badge-container');
      this._elements.filterInput = document.getElementById('geojson-filter-input');
      this._elements.typeFilter = document.getElementById('geojson-type-filter');
      this._elements.selectionFilter = document.getElementById('geojson-selection-filter');
      this._elements.selectAllBtn = document.getElementById('geojson-select-all');
      this._elements.deselectAllBtn = document.getElementById('geojson-deselect-all');
      this._elements.invertBtn = document.getElementById('geojson-invert-selection');
      this._elements.tableContainer = this._elements.overlay.querySelector('.geojson-table-container');
      this._elements.tbody = document.getElementById('geojson-features-tbody');
      this._elements.modeSeparate = document.getElementById('geojson-mode-opt-separate');
      this._elements.modeBloc = document.getElementById('geojson-mode-opt-bloc');
      this._elements.blocSettings = document.getElementById('geojson-bloc-settings');
      this._elements.blocName = document.getElementById('geojson-bloc-name');
      this._elements.blocColor = document.getElementById('geojson-bloc-color');
      this._elements.optShowExcluded = document.getElementById('geojson-opt-show-excluded');
      this._elements.optShowExcludedBtn = document.getElementById('geojson-opt-show-excluded-btn');
      this._elements.optLabels = document.getElementById('geojson-opt-labels');
      this._elements.optLabelsBtn = document.getElementById('geojson-opt-labels-btn');
      this._elements.optUpright = document.getElementById('geojson-opt-upright');
      this._elements.optUprightBtn = document.getElementById('geojson-opt-upright-btn');
      this._elements.optFitCamera = document.getElementById('geojson-opt-fit-camera');
      this._elements.optFitCameraBtn = document.getElementById('geojson-opt-fit-camera-btn');
      this._elements.optSimplify = document.getElementById('geojson-opt-simplify');
      this._elements.optSimplifyBtn = document.getElementById('geojson-opt-simplify-container');
      this._elements.selectedSidebar = document.getElementById('geojson-selected-sidebar');
      this._elements.selectedSidebarCount = document.getElementById('geojson-selected-sidebar-count');
      this._elements.selectedList = document.getElementById('geojson-selected-list');
      this._elements.selectedCollapseBtn = document.getElementById('geojson-selected-collapse-btn');
      this._elements.selectedClearBtn = document.getElementById('geojson-selected-clear-btn');
      this._elements.choroplethBar = document.getElementById('geojson-choropleth-bar');
      this._elements.choroplethProp = document.getElementById('geojson-choropleth-prop');
      this._elements.choroplethRamp = document.getElementById('geojson-choropleth-ramp');
      this._elements.choroplethMode = document.getElementById('geojson-choropleth-mode');
      this._elements.choroplethLegend = document.getElementById('geojson-choropleth-legend');
      this._elements.footerStatus = document.getElementById('geojson-footer-status');

      // Modal Interactive Map Elements
      this._elements.mapPane = document.getElementById('geojson-modal-map-pane');
      this._elements.mapCanvas = document.getElementById('geojson-modal-map-canvas');
      this._elements.selectBox = document.getElementById('geojson-modal-select-box');
      this._elements.mapFitBtn = document.getElementById('geojson-map-fit-btn');
      this._elements.mapBoxBtn = document.getElementById('geojson-map-box-btn');
      this._elements.mapZoomInBtn = document.getElementById('geojson-map-zoom-in');
      this._elements.mapZoomOutBtn = document.getElementById('geojson-map-zoom-out');
      this._elements.mapHoverBadge = document.getElementById('geojson-map-hover-badge');

      this._bindEvents();
      this._bound = true;
    }

    _bindEvents() {
      const el = this._elements;
      this._listen(el.openFileBtn, 'click', () => {
        this._pendingUploadAsNew = true;
        this._triggerFileBrowse();
      });
      this._listen(el.dropzoneBrowseBtn, 'click', () => {
        // If empty dropzone is shown in legacy missing-source edit mode, keep editingFeatureId so re-uploading relinks it
        this._pendingUploadAsNew = !this._editingFeatureId;
        this._triggerFileBrowse();
      });
      if (el.activeMapSelect) {
        this._listen(el.activeMapSelect, 'change', (e) => {
          const nextId = e && e.target ? String(e.target.value || '') : '';
          if (nextId) this._switchActiveGeoJSONMap(nextId);
        });
      }
      this._listen(el.peekBtn, 'click', () => this.togglePeekMode());
      this._listen(el.closeBtn, 'click', () => this.cancel());
      this._listen(el.cancelBtn, 'click', () => this.cancel());
      this._listen(el.importBtn, 'click', () => this._handleImport());

      if (el.mapPane) {
        this._listen(el.mapPane, 'dragover', (e) => {
          e.preventDefault();
          el.mapPane.classList.add('geojson-drop-hover');
        });
        this._listen(el.mapPane, 'dragleave', () => {
          el.mapPane.classList.remove('geojson-drop-hover');
        });
        this._listen(el.mapPane, 'drop', (e) => {
          e.preventDefault();
          el.mapPane.classList.remove('geojson-drop-hover');
          const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
          if (file && this.app && this.app.toolbarController && typeof this.app.toolbarController.readGeoJSONFile === 'function') {
            if (this.features.length > 0) this._pendingUploadAsNew = true;
            this.app.toolbarController.readGeoJSONFile(file);
          }
        });
      }

      if (el.overlay) {
        this._listen(el.overlay, 'click', (e) => {
          if (e.target === el.overlay) this.cancel();
        });
      }

      if (el.overlay) {
        const modeRadios = el.overlay.querySelectorAll('input[name="geojson-import-mode"]');
        modeRadios.forEach(radio => {
          this._listen(radio, 'change', (e) => {
            if (e && e.target && e.target.checked) {
              this.setMode(e.target.value === 'bloc' ? 'bloc' : 'separate');
            }
          });
        });
      }
      this._onModalKeyDown = (e) => {
        if (!this.isOpen || !e || e.key !== 'Escape') return;
        const openDialog = document.getElementById('opengeo-dialog');
        if (openDialog && openDialog.classList.contains('visible')) return;
        e.preventDefault();
        this.cancel();
      };
      if (typeof document !== 'undefined') {
        this._listen(document, 'keydown', this._onModalKeyDown);
      }
      this._listen(el.selectAllBtn, 'click', () => this.selectAll(true));
      this._listen(el.deselectAllBtn, 'click', () => this.selectAll(false));
      this._listen(el.invertBtn, 'click', () => this.invertSelection());

      if (el.filterInput) {
        this._listen(el.filterInput, 'input', (e) => {
          this._searchQuery = e.target.value || '';
          if (this._filterDebounceTimer) clearTimeout(this._filterDebounceTimer);
          this._filterDebounceTimer = setTimeout(() => {
            this._filterDebounceTimer = null;
            this._filterFeatures(this._searchQuery);
          }, 50);
        });
      }

      if (el.typeFilter) {
        this._listen(el.typeFilter, 'click', (e) => {
          const pill = e.target && e.target.closest ? e.target.closest('[data-geom]') : null;
          if (!pill) return;
          this._setTypeFilter(pill.getAttribute('data-geom') || 'all');
        });
      }

      if (el.selectionFilter) {
        this._listen(el.selectionFilter, 'change', (e) => {
          this._activeSelectionFilter = e.target.value || 'all';
          this._applyFilters();
        });
      }

      if (el.optShowExcluded) {
        this._listen(el.optShowExcluded, 'change', () => {
          this._syncOptionChipStates();
          this._syncMapPreview();
        });
      }
      if (el.optLabels) {
        this._listen(el.optLabels, 'change', () => {
          this._syncOptionChipStates();
          this._scheduleMapRender();
        });
      }
      if (el.optUpright) {
        this._listen(el.optUpright, 'change', () => this._syncOptionChipStates());
      }
      if (el.optFitCamera) {
        this._listen(el.optFitCamera, 'change', () => this._syncOptionChipStates());
      }
      if (el.optSimplify) {
        this._listen(el.optSimplify, 'change', () => {
          this._userTouchedSimplify = true;
          this._syncOptionChipStates();
        });
      }
      if (el.selectedCollapseBtn) {
        this._listen(el.selectedCollapseBtn, 'click', () => {
          if (el.selectedSidebar) {
            const collapsed = el.selectedSidebar.classList.toggle('geojson-selected-collapsed');
            el.selectedCollapseBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
          }
        });
      }
      if (el.selectedClearBtn) {
        this._listen(el.selectedClearBtn, 'click', () => this.selectAll(false));
      }
      if (el.selectedList) {
        this._bindSelectedSidebarDelegation(el.selectedList);
      }

      if (el.tableContainer) {
        this._listen(el.tableContainer, 'scroll', () => {
          if (this._scrollRafId !== null || typeof requestAnimationFrame !== 'function') return;
          this._scrollRafId = requestAnimationFrame(() => {
            this._scrollRafId = null;
            this._renderVisibleWindow();
          });
        });
      }

      if (el.tbody) {
        this._bindTableDelegation(el.tbody);
      }

      this._listen(el.choroplethProp, 'change', () => this._applyChoroplethRamp());
      this._listen(el.choroplethRamp, 'change', () => this._applyChoroplethRamp());
      this._listen(el.choroplethMode, 'change', () => this._applyChoroplethRamp());

      this._bindMapEvents();
    }

    _bindMapEvents() {
      const el = this._elements;
      this._listen(el.mapFitBtn, 'click', () => this._fitModalView());
      this._listen(el.mapBoxBtn, 'click', () => this._toggleBoxSelectMode());
      this._listen(el.mapZoomInBtn, 'click', () => this._zoomModalBy(0.8));
      this._listen(el.mapZoomOutBtn, 'click', () => this._zoomModalBy(-0.8));

      const canvas = el.mapCanvas;
      if (!canvas) return;

      const getLocalPoint = (e) => {
        const rect = canvas.getBoundingClientRect();
        return {
          x: Math.max(0, Math.min(this._modalViewport.width, e.clientX - rect.left)),
          y: Math.max(0, Math.min(this._modalViewport.height, e.clientY - rect.top))
        };
      };

      this._listen(canvas, 'pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        if (this._hoverMapRafId !== null && typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(this._hoverMapRafId);
          this._hoverMapRafId = null;
        }
        this._pendingHoverPt = null;
        const pt = getLocalPoint(e);
        const isBox = this.boxSelectMode || e.shiftKey;
        this._modalDrag = {
          mode: isBox ? 'box' : 'pan',
          startX: pt.x,
          startY: pt.y,
          lastX: pt.x,
          lastY: pt.y,
          moved: false
        };
        try { canvas.setPointerCapture(e.pointerId); } catch (_err) {}
        if (!isBox) canvas.style.cursor = 'grabbing';
      });

      this._listen(canvas, 'pointermove', (e) => {
        const pt = getLocalPoint(e);
        if (this._modalDrag) {
          const dx = pt.x - this._modalDrag.lastX;
          const dy = pt.y - this._modalDrag.lastY;
          if (!this._modalDrag.moved && (Math.abs(pt.x - this._modalDrag.startX) > 4 || Math.abs(pt.y - this._modalDrag.startY) > 4)) {
            this._modalDrag.moved = true;
          }
          if (this._modalDrag.mode === 'pan') {
            this._panModalBy(dx, dy);
            this._modalDrag.lastX = pt.x;
            this._modalDrag.lastY = pt.y;
          } else if (this._modalDrag.mode === 'box' && this._modalDrag.moved && el.selectBox) {
            const x0 = Math.min(this._modalDrag.startX, pt.x);
            const y0 = Math.min(this._modalDrag.startY, pt.y);
            const w = Math.abs(pt.x - this._modalDrag.startX);
            const h = Math.abs(pt.y - this._modalDrag.startY);
            el.selectBox.style.display = 'block';
            el.selectBox.style.left = `${x0}px`;
            el.selectBox.style.top = `${y0}px`;
            el.selectBox.style.width = `${w}px`;
            el.selectBox.style.height = `${h}px`;
          }
          return;
        }

        if (this._modalLayer && typeof this._modalLayer.hitTest === 'function') {
          this._pendingHoverPt = pt;
          if (this._hoverMapRafId === null) {
            const runHover = () => {
              this._hoverMapRafId = null;
              const targetPt = this._pendingHoverPt;
              this._pendingHoverPt = null;
              if (!targetPt || this._modalDrag || !this.isOpen || !this._modalLayer) return;
              const hit = this._modalLayer.hitTest(targetPt.x, targetPt.y);
              canvas.style.cursor = this.boxSelectMode ? 'crosshair' : (hit ? 'pointer' : 'grab');
              this.highlightFromMap(hit ? hit.index : -1);
            };
            if (typeof requestAnimationFrame === 'function') {
              this._hoverMapRafId = requestAnimationFrame(runHover);
            } else {
              runHover();
            }
          }
        }
      });

      this._listen(canvas, 'pointerup', (e) => {
        if (!this._modalDrag) return;
        const drag = this._modalDrag;
        this._modalDrag = null;
        if (el.selectBox) el.selectBox.style.display = 'none';
        canvas.style.cursor = this.boxSelectMode ? 'crosshair' : 'grab';

        const pt = getLocalPoint(e);
        if (!drag.moved) {
          if (this._modalLayer && typeof this._modalLayer.hitTest === 'function') {
            const hit = this._modalLayer.hitTest(pt.x, pt.y);
            if (hit) this.toggleFeatureByIndex(hit.index);
          }
        } else if (drag.mode === 'box') {
          this._selectInScreenBox(
            Math.min(drag.startX, pt.x),
            Math.min(drag.startY, pt.y),
            Math.max(drag.startX, pt.x),
            Math.max(drag.startY, pt.y)
          );
        } else {
          this._scheduleTileRequests();
        }
      });

      this._listen(canvas, 'pointercancel', () => {
        this._modalDrag = null;
        if (el.selectBox) el.selectBox.style.display = 'none';
        canvas.style.cursor = this.boxSelectMode ? 'crosshair' : 'grab';
      });

      this._listen(canvas, 'pointerleave', () => {
        if (this._hoverMapRafId !== null && typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(this._hoverMapRafId);
          this._hoverMapRafId = null;
        }
        this._pendingHoverPt = null;
        if (!this._modalDrag) this.highlightFromMap(-1);
      });

      this._listen(canvas, 'wheel', (e) => {
        e.preventDefault();
        const pt = getLocalPoint(e);
        const step = e.deltaY < 0 ? 0.55 : -0.55;
        this._zoomModalBy(step, pt);
      }, { passive: false });

      if (typeof ResizeObserver !== 'undefined' && el.mapPane) {
        this._resizeObserver = new ResizeObserver(() => this._resizeModalCanvas());
        this._resizeObserver.observe(el.mapPane);
      }
    }

    _bindTableDelegation(tbody) {
      this._listen(tbody, 'change', (e) => {
        const target = e.target;
        if (!target || !target.classList || !target.classList.contains('geojson-feat-check')) return;
        const tr = target.closest('tr[data-raw-index]');
        if (!tr) return;
        const rawIndex = parseInt(tr.getAttribute('data-raw-index'), 10);
        const item = this._findFeatureByRawIndex(rawIndex);
        if (!item) return;
        item.selected = Boolean(target.checked);
        tr.classList.toggle('excluded', !item.selected);
        if (this._activeSelectionFilter !== 'all') {
          this._applyFilters({ preserveScroll: true });
        }
        this._updateStats();
        this._syncMapPreview();
      });

      this._listen(tbody, 'input', (e) => {
        const target = e.target;
        if (!target || !target.classList || !target.classList.contains('geojson-feat-color')) return;
        const tr = target.closest('tr[data-raw-index]');
        if (!tr) return;
        const rawIndex = parseInt(tr.getAttribute('data-raw-index'), 10);
        const item = this._findFeatureByRawIndex(rawIndex);
        if (!item) return;
        item.fillColor = target.value;
        delete item._preChoroplethFillColor;
        this._syncMapPreview();
        this._renderSelectedSidebar();
      });

      this._listen(tbody, 'click', (e) => {
        const target = e.target;
        const btn = target && target.closest ? target.closest('button') : null;
        const tr = target && target.closest ? target.closest('tr[data-raw-index]') : null;
        if (!btn || !tr) return;
        e.stopPropagation();
        const rawIndex = parseInt(tr.getAttribute('data-raw-index'), 10);
        if (btn.classList.contains('geojson-eye-btn')) {
          this._togglePreviewVisibility(rawIndex, tr, btn);
        } else if (btn.classList.contains('geojson-locate-btn')) {
          this._zoomToFeature(rawIndex, tr);
        } else if (btn.classList.contains('geojson-isolate-btn')) {
          this.isolateFeature(rawIndex);
        } else if (btn.classList.contains('geojson-del-btn')) {
          this._deleteFeatureByRawIndex(rawIndex);
        }
      });

      this._listen(tbody, 'mouseover', (e) => {
        const tr = e.target && e.target.closest ? e.target.closest('tr[data-raw-index]') : null;
        if (!tr) return;
        const rawIndex = parseInt(tr.getAttribute('data-raw-index'), 10);
        if (this._hoveredRawIndex === rawIndex) return;
        this._hoveredRawIndex = rawIndex;
        this._highlightFeatureOnMap(rawIndex);
      });

      this._listen(tbody, 'mouseleave', () => {
        this._hoveredRawIndex = null;
        this._highlightedRawIndex = -1;
        this._clearMapHover();
      });
    }

    setMode(mode) {
      this.activeMode = mode;
      const el = this._elements;
      if (el.modeSeparate && el.modeBloc) {
        if (mode === 'bloc') {
          el.modeBloc.classList.add('active');
          el.modeSeparate.classList.remove('active');
          const radioBloc = el.modeBloc.querySelector('input[type="radio"]');
          if (radioBloc) radioBloc.checked = true;
          if (el.blocSettings) el.blocSettings.classList.add('visible');
        } else {
          el.modeSeparate.classList.add('active');
          el.modeBloc.classList.remove('active');
          const radioSep = el.modeSeparate.querySelector('input[type="radio"]');
          if (radioSep) radioSep.checked = true;
          if (el.blocSettings) el.blocSettings.classList.remove('visible');
        }
      }
      this._updateStats();
    }

    _triggerFileBrowse() {
      if (this.app && this.app.toolbarController && typeof this.app.toolbarController.promptGeoJSONFile === 'function') {
        this.app.toolbarController.promptGeoJSONFile();
        return;
      }
      const input = typeof document !== 'undefined' ? document.getElementById('geojson-file-input') : null;
      if (input) input.click();
    }

    togglePeekMode(forceState) {
      this.isListOpen = typeof forceState === 'boolean' ? forceState : !this.isListOpen;
      if (this._elements.overlay) {
        this._elements.overlay.classList.toggle('geojson-list-open', this.isListOpen);
      }
      if (this._elements.peekBtn) {
        this._elements.peekBtn.classList.toggle('active', this.isListOpen);
        this._elements.peekBtn.title = this.isListOpen
          ? 'Hide all GeoJSON features catalog drawer'
          : `Browse & search all GeoJSON components (${this.features.length})`;
      }
      if (this.isListOpen) {
        this._renderVisibleWindow();
      }
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => this._resizeModalCanvas());
      }
    }

    _toggleBoxSelectMode(force) {
      this.boxSelectMode = typeof force === 'boolean' ? force : !this.boxSelectMode;
      if (this._elements.mapBoxBtn) {
        this._elements.mapBoxBtn.classList.toggle('active', this.boxSelectMode);
      }
      if (this._elements.mapCanvas) {
        this._elements.mapCanvas.style.cursor = this.boxSelectMode ? 'crosshair' : 'grab';
      }
    }

    openWorkspace(options = {}) {
      return this.open(null, { name: 'No file loaded', size: 0 }, Object.assign({ editingFeatureId: null }, options));
    }

    openForEdit(session, availableMaps = []) {
      const s = session || {};
      return this.open(s.validation || null, s.fileInfo || { name: (s.item && s.item.name) || 'GeoJSON', size: 0 }, {
        editingFeatureId: s.featureId || null,
        studioState: s.studioState || null,
        availableMaps: Array.isArray(availableMaps) ? availableMaps : [],
        missingSource: Boolean(s.missingSource),
        featureName: (s.item && s.item.name) || (s.fileInfo && s.fileInfo.name) || 'GeoJSON'
      });
    }

    async _switchActiveGeoJSONMap(featureId) {
      if (!featureId || !this.app || !this.app.featureManager || typeof this.app.featureManager.loadGeoJSONStudioSession !== 'function') return;
      this._pendingUploadAsNew = false;
      try {
        const session = await this.app.featureManager.loadGeoJSONStudioSession(featureId);
        if (!this.isOpen) return;
        this.loadValidatedDataset(session.validation || null, session.fileInfo, {
          uploadAsNew: false,
          editingFeatureId: session.featureId,
          studioState: session.studioState || null,
          availableMaps: this._availableMaps,
          missingSource: Boolean(session.missingSource),
          featureName: (session.item && session.item.name) || (session.fileInfo && session.fileInfo.name) || 'GeoJSON'
        });
      } catch (err) {
        console.warn('[GeoJSONImportModal] Could not switch active GeoJSON map:', err.message);
      }
    }

    _syncMapSwitcherUI() {
      const sel = this._elements.activeMapSelect;
      const badge = this._elements.editModeBadge;
      const maps = Array.isArray(this._availableMaps) ? this._availableMaps : [];
      if (sel) {
        if (maps.length > 0 && this._editingFeatureId) {
          while (sel.firstChild) sel.removeChild(sel.firstChild);
          for (let i = 0; i < maps.length; i++) {
            const m = maps[i];
            if (!m || !m.id) continue;
            const opt = document.createElement('option');
            opt.value = m.id;
            opt.textContent = m.name || m.id;
            if (m.id === this._editingFeatureId) opt.selected = true;
            sel.appendChild(opt);
          }
          sel.style.display = 'inline-block';
        } else {
          sel.style.display = 'none';
        }
      }
      if (badge) {
        badge.style.display = this._editingFeatureId ? 'inline-flex' : 'none';
      }
    }

    loadValidatedDataset(validation, fileInfo, options = {}) {
      this._cacheDom();
      const opts = options || {};
      if (this._pendingUploadAsNew || opts.uploadAsNew === true) {
        this._editingFeatureId = null;
        this._pendingUploadAsNew = false;
      } else if (opts.editingFeatureId !== undefined) {
        this._editingFeatureId = opts.editingFeatureId || null;
      }
      if (Array.isArray(opts.availableMaps)) {
        this._availableMaps = opts.availableMaps.slice();
      }
      const studioState = opts.studioState && typeof opts.studioState === 'object' ? opts.studioState : null;

      this.validation = validation || null;
      this.fileInfo = fileInfo || { name: 'Uploaded GeoJSON', size: 0 };
      this._activeTypeFilter = 'all';
      this._activeSelectionFilter = 'all';
      this._searchQuery = '';
      this._hoveredRawIndex = null;
      this._highlightedRawIndex = -1;
      this._userTouchedSimplify = false;
      this.togglePeekMode(false);
      this._toggleBoxSelectMode(false);

      const rawFeatures = (validation && Array.isArray(validation.features)) ? validation.features : [];
      this._rawFeatureCount = rawFeatures.length;
      const savedSelectedSet = (studioState && Array.isArray(studioState.selectedIndices))
        ? new Set(studioState.selectedIndices.map(n => Number(n)))
        : null;
      const savedOverrides = (studioState && studioState.featureOverrides && typeof studioState.featureOverrides === 'object')
        ? studioState.featureOverrides
        : null;
      const startSelected = rawFeatures.length === 1;

      this.features = rawFeatures.map((f, i) => {
        const meta = this.engine && this.engine.resolveFeatureMetadata
          ? this.engine.resolveFeatureMetadata(f, i)
          : {
              id: f.id || `feat_${i}`,
              index: i,
              name: (f.properties && (f.properties.name || f.properties.NAME)) || `Feature ${i + 1}`,
              geometryType: f.geometry ? f.geometry.type : 'Unknown',
              vertexCount: 0,
              selected: startSelected,
              fillColor: '#10b981',
              strokeColor: '#ffffff',
              fillOpacity: 65,
              strokeWidth: 2.5
            };
        const ov = savedOverrides && savedOverrides[i] ? savedOverrides[i] : null;
        const isSelected = savedSelectedSet ? savedSelectedSet.has(i) : startSelected;
        return Object.assign({}, meta, {
          selected: isSelected,
          fillColor: (ov && ov.fillColor) ? ov.fillColor : meta.fillColor,
          fillOpacity: (ov && ov.fillOpacity !== undefined) ? ov.fillOpacity : meta.fillOpacity,
          rawIndex: i,
          previewVisible: true,
          geomCategory: this._categoryForType(meta.geometryType),
          searchKey: `${String(meta.name || '').toLowerCase()} ${String(meta.isoCode || '').toLowerCase()} ${String(meta.geometryType || '').toLowerCase()}`,
          rawFeature: f
        });
      });

      const hasFeatures = this.features.length > 0;
      if (this._elements.emptyDropzone) {
        this._elements.emptyDropzone.classList.toggle('visible', !hasFeatures);
      }
      if (this._elements.emptyTitle && this._elements.emptyDesc) {
        if (!hasFeatures && this._editingFeatureId && opts.missingSource) {
          this._elements.emptyTitle.textContent = `Relink Source for "${opts.featureName || 'GeoJSON Map'}"`;
          this._elements.emptyDesc.textContent = 'This map was added before Studio session saving was enabled. Open its original .geojson file to edit regions in-place, or click "Upload New" in the top bar to add a separate map.';
        } else {
          this._elements.emptyTitle.textContent = 'GeoJSON Map Import Studio';
          this._elements.emptyDesc.textContent = 'Open a .geojson or .json file here (or drop it on the map), then click or box-select only the regions you want to send to After Effects.';
        }
      }
      if (this._elements.selectedSidebar) {
        this._elements.selectedSidebar.classList.toggle('empty-hidden', !hasFeatures);
      }

      const baseName = String(this.fileInfo.name || 'Unified Bloc')
        .replace(/\.(geojson|json)$/i, '')
        .replace(/[-_]+/g, ' ')
        .trim();
      if (this._elements.blocName) {
        this._elements.blocName.value = (studioState && studioState.blocName)
          ? studioState.blocName
          : (hasFeatures ? `Bloc — ${baseName}` : 'Unified Bloc');
      }
      if (this._elements.blocColor) {
        this._elements.blocColor.value = (studioState && studioState.blocColor) ? studioState.blocColor : '#10b981';
      }
      if (this._elements.subtitle) {
        this._elements.subtitle.textContent = hasFeatures
          ? `${this.fileInfo.name} (${this._formatBytes(this.fileInfo.size)})`
          : (this._editingFeatureId ? (opts.featureName || 'Missing source file') : 'No file loaded');
      }
      if (this._elements.filterInput) this._elements.filterInput.value = '';
      if (this._elements.selectionFilter) this._elements.selectionFilter.value = 'all';
      if (this._elements.optShowExcluded) this._elements.optShowExcluded.checked = true;
      if (this._elements.optFitCamera) this._elements.optFitCamera.checked = Boolean(studioState && studioState.fitCamera);
      const resetFormDefaults = Boolean(studioState || opts.uploadAsNew === true || this._editingFeatureId);
      if (this._elements.optLabels) {
        if (studioState && typeof studioState.createLabels === 'boolean') {
          this._elements.optLabels.checked = studioState.createLabels;
        } else if (resetFormDefaults) {
          this._elements.optLabels.checked = true;
        }
      }
      if (this._elements.optUpright) {
        if (studioState && typeof studioState.standUpright === 'boolean') {
          this._elements.optUpright.checked = studioState.standUpright;
        } else if (resetFormDefaults) {
          this._elements.optUpright.checked = false;
        }
      }
      if (this._elements.optSimplify) {
        if (studioState && typeof studioState.autoSimplify === 'boolean') {
          this._elements.optSimplify.checked = studioState.autoSimplify;
        } else if (resetFormDefaults) {
          this._elements.optSimplify.checked = false;
        }
      }
      this._setTypeFilter('all', { skipApply: true });

      if (this._modalLayer) {
        if (validation && hasFeatures) {
          this._modalLayer.loadGeoJSON(validation);
        } else {
          this._modalLayer.clearGeoJSON();
        }
      }

      this._syncMapSwitcherUI();
      this.setMode(studioState && studioState.mode === 'bloc' ? 'bloc' : 'separate');
      this._syncOptionChipStates();
      this._populateChoroplethControls(rawFeatures);
      this._applyFilters();
      this._updateStats();
      this.togglePeekMode(false);

      if (hasFeatures) {
        this._fitModalView();
      } else if (this.app && this.app.viewport) {
        this._modalViewport.centerLat = Number.isFinite(this.app.viewport.centerLat) ? this.app.viewport.centerLat : 20;
        this._modalViewport.centerLng = Number.isFinite(this.app.viewport.centerLng) ? this.app.viewport.centerLng : 0;
        this._modalViewport.zoom = Number.isFinite(this.app.viewport.zoom) ? Math.max(2, this.app.viewport.zoom) : 2.5;
        this._scheduleTileRequests();
      }
      this._syncMapPreview();
      this._scheduleMapRender();
    }

    open(validation, fileInfo, options = {}) {
      this._cacheDom();
      if (!this._elements.overlay) {
        console.warn('[GeoJSONImportModal] Modal overlay not present in DOM');
        return Promise.reject(new Error('GeoJSON modal DOM not found'));
      }

      this.activeMode = 'separate';
      this.loadValidatedDataset(validation, fileInfo, options);

      this._elements.overlay.classList.add('visible');
      this.isOpen = true;

      if (!this._unsubscribeTileLoad && typeof globalEventBus !== 'undefined') {
        this._unsubscribeTileLoad = globalEventBus.on('tiles:loaded', () => {
          if (this.isOpen) this._scheduleMapRender();
        });
      }

      this._resizeModalCanvas();
      if (this.features.length > 0) this._fitModalView();
      else this._scheduleTileRequests();

      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => {
          if (!this.isOpen) return;
          this._resizeModalCanvas();
          if (this.features.length > 0) this._fitModalView();
          this._renderModalMap();
        });
      }

      if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
        lucide.createIcons(this._elements.panel ? { root: this._elements.panel } : undefined);
      }

      if (this._rejectConfirm) {
        const prevReject = this._rejectConfirm;
        this._resolveConfirm = null;
        this._rejectConfirm = null;
        prevReject(new Error('GEOJSON_IMPORT_CANCELLED'));
      }

      return new Promise((resolve, reject) => {
        this._resolveConfirm = resolve;
        this._rejectConfirm = reject;
      });
    }

    close(options = {}) {
      const cancelling = !options || options.cancelling !== false;
      if (cancelling && this.app && this.app.toolbarController && typeof this.app.toolbarController.cancelPendingGeoJSONRead === 'function') {
        this.app.toolbarController.cancelPendingGeoJSONRead();
      }
      if (this._filterDebounceTimer) {
        clearTimeout(this._filterDebounceTimer);
        this._filterDebounceTimer = null;
      }
      if (this._scrollRafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this._scrollRafId);
        this._scrollRafId = null;
      }
      if (this._mapRenderRafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this._mapRenderRafId);
        this._mapRenderRafId = null;
      }
      if (this._hoverMapRafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this._hoverMapRafId);
        this._hoverMapRafId = null;
      }
      this._pendingHoverPt = null;
      if (this._tileRequestTimer) {
        clearTimeout(this._tileRequestTimer);
        this._tileRequestTimer = null;
      }
      if (this._unsubscribeTileLoad) {
        this._unsubscribeTileLoad();
        this._unsubscribeTileLoad = null;
      }
      if (this._modalLayer && typeof this._modalLayer.clearGeoJSON === 'function') {
        this._modalLayer.clearGeoJSON();
      }
      if (this._elements.overlay) {
        this._elements.overlay.classList.remove('visible');
        this._elements.overlay.classList.remove('geojson-list-open');
      }
      if (this._elements.selectedSidebar) {
        this._elements.selectedSidebar.classList.remove('geojson-selected-collapsed');
      }
      if (this._elements.selectedCollapseBtn) {
        this._elements.selectedCollapseBtn.setAttribute('aria-expanded', 'true');
      }
      if (this._elements.optLabels) this._elements.optLabels.checked = true;
      if (this._elements.optUpright) this._elements.optUpright.checked = false;
      if (this._elements.optSimplify) this._elements.optSimplify.checked = true;
      if (this._elements.selectBox) {
        this._elements.selectBox.style.display = 'none';
      }
      this._modalDrag = null;
      this.isOpen = false;
      this.isListOpen = false;
      this.boxSelectMode = false;
      this._hoveredRawIndex = null;
      this._highlightedRawIndex = -1;
      this._userTouchedSimplify = false;
      this._editingFeatureId = null;
      this._availableMaps = [];
      this._pendingUploadAsNew = false;
      if (this._elements.activeMapSelect) this._elements.activeMapSelect.style.display = 'none';
      if (this._elements.editModeBadge) this._elements.editModeBadge.style.display = 'none';
      this._clearMapHover();
      this.validation = null;
      this.fileInfo = null;
      this.features = [];
      this._filteredFeatures = [];
      this._rawFeatureCount = 0;
      this._choroplethSummary = null;
      if (this._elements.tbody) {
        while (this._elements.tbody.firstChild) this._elements.tbody.removeChild(this._elements.tbody.firstChild);
      }
      this._renderSelectedSidebar();
    }

    cancel() {
      this.close();
      if (this._rejectConfirm) {
        this._rejectConfirm(new Error('GEOJSON_IMPORT_CANCELLED'));
        this._rejectConfirm = null;
        this._resolveConfirm = null;
      }
    }

    selectAll(selected) {
      const next = Boolean(selected);
      const targets = this._filteredFeatures.length || this._hasActiveFilter() ? this._filteredFeatures : this.features;
      for (let i = 0; i < targets.length; i++) {
        targets[i].selected = next;
      }
      this._applyFilters({ preserveScroll: true });
      this._updateStats();
      this._syncMapPreview();
    }

    invertSelection() {
      const targets = this._filteredFeatures.length || this._hasActiveFilter() ? this._filteredFeatures : this.features;
      for (let i = 0; i < targets.length; i++) {
        targets[i].selected = !targets[i].selected;
      }
      this._applyFilters({ preserveScroll: true });
      this._updateStats();
      this._syncMapPreview();
    }

    isolateFeature(rawIndex) {
      const target = this._findFeatureByRawIndex(rawIndex);
      if (!target) return false;
      for (let i = 0; i < this.features.length; i++) {
        this.features[i].selected = (this.features[i].rawIndex === rawIndex);
      }
      this._highlightedRawIndex = rawIndex;
      this._applyFilters({ preserveScroll: true });
      this._updateStats();
      this._syncMapPreview();
      if (this.engine && typeof this.engine.computeCameraFramingForFeatures === 'function' && target.rawFeature) {
        const framing = this.engine.computeCameraFramingForFeatures(
          [target.rawFeature],
          this._modalViewport.width || 480,
          this._modalViewport.height || 400
        );
        if (framing) {
          this._modalViewport.centerLat = framing.lat;
          this._modalViewport.centerLng = framing.lon;
          this._modalViewport.zoom = framing.zoom;
          this._scheduleMapRender();
          this._scheduleTileRequests();
        }
      }
      this._highlightFeatureOnMap(rawIndex);
      return true;
    }

    highlightFromMap(rawIndex) {
      if (this._highlightedRawIndex === rawIndex) return;
      this._highlightedRawIndex = rawIndex;
      if (rawIndex < 0) {
        this._clearMapHover();
        this._updateFooterSummary();
        if (this._elements.mapHoverBadge) {
          this._elements.mapHoverBadge.textContent = 'Click component to select • Drag to pan • Shift+Drag box select';
        }
        return;
      }
      const item = this._findFeatureByRawIndex(rawIndex);
      this._highlightFeatureOnMap(rawIndex);
      if (item) {
        const text = `${item.name} (${item.geometryType}) — ${item.selected ? 'Selected (click to remove)' : 'Unselected (click to select)'}`;
        if (this._elements.footerStatus) this._elements.footerStatus.textContent = text;
        if (this._elements.mapHoverBadge) this._elements.mapHoverBadge.textContent = text;
      }
    }

    toggleFeatureByIndex(rawIndex) {
      const item = this._findFeatureByRawIndex(rawIndex);
      if (!item) return false;
      item.selected = !item.selected;
      this._highlightedRawIndex = rawIndex;

      if (this._activeSelectionFilter !== 'all') {
        this._applyFilters({ preserveScroll: true });
      } else {
        const filteredPos = this._filteredFeatures.indexOf(item);
        if (filteredPos >= 0 && this._elements.tableContainer) {
          const tc = this._elements.tableContainer;
          const rowTop = filteredPos * VIRTUAL_ROW_HEIGHT;
          const viewH = tc.clientHeight || 220;
          if (rowTop < tc.scrollTop || rowTop + VIRTUAL_ROW_HEIGHT > tc.scrollTop + viewH) {
            tc.scrollTop = Math.max(0, rowTop - viewH / 2 + VIRTUAL_ROW_HEIGHT / 2);
          }
        }
        this._renderVisibleWindow();
      }

      this._updateStats();
      this._syncMapPreview();
      this._highlightFeatureOnMap(rawIndex);
      if (this._elements.footerStatus) {
        this._elements.footerStatus.textContent = `${item.name} — ${item.selected ? 'Selected' : 'Removed'}`;
      }
      if (this._elements.mapHoverBadge) {
        this._elements.mapHoverBadge.textContent = `${item.name} (${item.geometryType}) — ${item.selected ? 'Selected' : 'Unselected'}`;
      }
      return item.selected;
    }

    _screenBoxHitsPointOrGeom(item, x0, y0, x1, y1, projector) {
      if (!this._modalLayer) return false;
      const sbox = typeof this._modalLayer._getScreenBox === 'function'
        ? this._modalLayer._getScreenBox(item.rawIndex, projector)
        : null;
      let fx0, fy0, fx1, fy1;
      if (sbox) {
        fx0 = sbox.minX; fy0 = sbox.minY; fx1 = sbox.maxX; fy1 = sbox.maxY;
      } else {
        const gb = this._modalLayer._featureBounds[item.rawIndex];
        if (!gb) return false;
        const p1 = this._modalViewport.latLngToScreen(gb[3], gb[0]);
        const p2 = this._modalViewport.latLngToScreen(gb[1], gb[2]);
        fx0 = Math.min(p1.x, p2.x); fx1 = Math.max(p1.x, p2.x);
        fy0 = Math.min(p1.y, p2.y); fy1 = Math.max(p1.y, p2.y);
      }
      if (fx1 < x0 || fx0 > x1 || fy1 < y0 || fy0 > y1) return false;
      if (fx0 >= x0 && fx1 <= x1 && fy0 >= y0 && fy1 <= y1) return true;

      // Visual centroid inside box is an instant confirmation
      const labelPos = this._getFeatureLabelGeo(item);
      if (labelPos && Number.isFinite(labelPos.lat) && Number.isFinite(labelPos.lon)) {
        const lp = this._modalViewport.latLngToScreen(labelPos.lat, labelPos.lon);
        if (lp.x >= x0 && lp.x <= x1 && lp.y >= y0 && lp.y <= y1) return true;
      }

      // Check probe points inside marquee box (catches interior of large polygons)
      const compiled = this._modalLayer._compiledGeoms && this._modalLayer._compiledGeoms[item.rawIndex];
      const geom = item.rawFeature && item.rawFeature.geometry;
      const probes = [
        [(x0 + x1) / 2, (y0 + y1) / 2],
        [x0, y0], [x1, y0], [x0, y1], [x1, y1]
      ];
      for (let p = 0; p < probes.length; p++) {
        const px = probes[p][0], py = probes[p][1];
        if (projector && compiled && typeof this._modalLayer._hitTestCompiledGeometry === 'function') {
          if (this._modalLayer._hitTestCompiledGeometry(compiled, px, py, 3, projector)) return true;
        } else if (geom && typeof this._modalLayer._hitTestGeometry === 'function') {
          if (this._modalLayer._hitTestGeometry(geom, px, py, 3)) return true;
        }
      }

      // Check if any compiled vertex or coordinate vertex falls within the screen box
      if (projector && compiled) {
        const checkArr = (arr) => {
          for (let k = 0; k < arr.length; k += 2) {
            const pt = projector.toScreen(arr[k], arr[k + 1]);
            if (pt.x >= x0 && pt.x <= x1 && pt.y >= y0 && pt.y <= y1) return true;
          }
          return false;
        };
        const checkNode = (node) => {
          if (!node) return false;
          if (node.type === 'GeometryCollection') return node.geometries.some(checkNode);
          if (node.type === 'Point' || node.type === 'MultiPoint' || node.type === 'LineString') return checkArr(node.full);
          if (node.type === 'MultiLineString') return node.lines.some(l => checkArr(l.full));
          if (node.type === 'Polygon') return node.rings.some(r => checkArr(r.full));
          if (node.type === 'MultiPolygon') return node.polygons.some(rings => rings.some(r => checkArr(r.full)));
          return false;
        };
        if (checkNode(compiled)) return true;
      } else if (geom) {
        const checkCoords = (coords) => {
          if (!Array.isArray(coords) || !coords.length) return false;
          if (typeof coords[0] === 'number') {
            const pt = this._modalViewport.latLngToScreen(coords[1], coords[0]);
            return pt.x >= x0 && pt.x <= x1 && pt.y >= y0 && pt.y <= y1;
          }
          for (let c = 0; c < coords.length; c++) {
            if (checkCoords(coords[c])) return true;
          }
          return false;
        };
        if (geom.type === 'GeometryCollection' && Array.isArray(geom.geometries)) {
          if (geom.geometries.some(g => checkCoords(g && g.coordinates))) return true;
        } else if (checkCoords(geom.coordinates)) {
          return true;
        }
      }
      return false;
    }

    _selectInScreenBox(x0, y0, x1, y1) {
      if (!this._modalLayer || !Array.isArray(this._modalLayer._featureBounds)) return 0;
      const projector = typeof this._modalLayer._createFrameProjector === 'function'
        ? this._modalLayer._createFrameProjector()
        : null;
      const q = String(this._searchQuery || '').toLowerCase().trim();
      const cat = this._activeTypeFilter || 'all';
      let count = 0;
      for (let i = 0; i < this.features.length; i++) {
        const item = this.features[i];
        if (item.previewVisible === false) continue;
        if (!this._matchesFilters(item, q, cat, 'all')) continue;
        if (this._screenBoxHitsPointOrGeom(item, x0, y0, x1, y1, projector)) {
          if (!item.selected) {
            item.selected = true;
            count++;
          }
        }
      }
      this._applyFilters({ preserveScroll: true });
      this._updateStats();
      this._syncMapPreview();
      if (this._elements.mapHoverBadge) {
        this._elements.mapHoverBadge.textContent = `Box Select added ${count} component${count === 1 ? '' : 's'}`;
      }
      return count;
    }

    _resizeModalCanvas() {
      const canvas = this._elements.mapCanvas;
      const pane = this._elements.mapPane;
      if (!canvas || !pane) return;
      const w = Math.max(120, Math.round(pane.clientWidth || 480));
      const h = Math.max(120, Math.round(pane.clientHeight || 360));
      const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) ? Math.min(2, window.devicePixelRatio) : 1;
      if (this._modalViewport.width !== w || this._modalViewport.height !== h || canvas.width !== w * dpr) {
        this._modalViewport.width = w;
        this._modalViewport.height = h;
        this._modalViewport.mapState.panelWidth = w;
        this._modalViewport.mapState.panelHeight = h;
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        const ctx = canvas.getContext('2d');
        if (ctx && typeof ctx.setTransform === 'function') {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }
      }
      this._scheduleMapRender();
    }

    _fitModalView() {
      const rawFeatures = this.features && this.features.length
        ? this.features.map(f => f.rawFeature).filter(Boolean)
        : ((this.validation && this.validation.features) || []);
      if (!rawFeatures || !rawFeatures.length) return;
      if (this.engine && typeof this.engine.computeCameraFramingForFeatures === 'function') {
        const framing = this.engine.computeCameraFramingForFeatures(
          rawFeatures,
          this._modalViewport.width || 480,
          this._modalViewport.height || 360,
          0.14
        );
        if (framing) {
          this._modalViewport.centerLat = framing.lat;
          this._modalViewport.centerLng = framing.lon;
          this._modalViewport.zoom = Math.max(1, Math.min(18, framing.zoom));
        }
      }
      this._scheduleMapRender();
      this._scheduleTileRequests();
    }

    _panModalBy(dx, dy) {
      const scale = (this._modalViewport.tileSize * Math.pow(2, this._modalViewport.zoom)) / MAP_SIZE;
      const centerW = toWorldXY(this._modalViewport.centerLng, this._modalViewport.centerLat);
      const nextWx = centerW[0] - dx / scale;
      const nextWy = Math.max(0, Math.min(MAP_SIZE, centerW[1] - dy / scale));
      const nextGeo = worldToLatLng(nextWx, nextWy);
      this._modalViewport.centerLat = nextGeo.lat;
      this._modalViewport.centerLng = nextGeo.lng;
      this._scheduleMapRender();
    }

    _zoomModalBy(deltaZoom, anchorScreenPt) {
      const vp = this._modalViewport;
      const pt = anchorScreenPt || { x: vp.width / 2, y: vp.height / 2 };
      const anchorGeo = vp.screenToLatLng(pt.x, pt.y);
      const nextZoom = Math.max(1, Math.min(18, vp.zoom + deltaZoom));
      if (nextZoom === vp.zoom) return;
      vp.zoom = nextZoom;
      const anchorW = toWorldXY(anchorGeo.lng, anchorGeo.lat);
      const scale = (vp.tileSize * Math.pow(2, vp.zoom)) / MAP_SIZE;
      const nextCenterWx = anchorW[0] - (pt.x - vp.width / 2) / scale;
      const nextCenterWy = Math.max(0, Math.min(MAP_SIZE, anchorW[1] - (pt.y - vp.height / 2) / scale));
      const nextCenter = worldToLatLng(nextCenterWx, nextCenterWy);
      vp.centerLat = nextCenter.lat;
      vp.centerLng = nextCenter.lng;
      this._scheduleMapRender();
      this._scheduleTileRequests();
    }

    _scheduleMapRender() {
      if (!this.isOpen) return;
      if (typeof requestAnimationFrame !== 'function') {
        this._renderModalMap();
        return;
      }
      if (this._mapRenderRafId !== null) return;
      this._mapRenderRafId = requestAnimationFrame(() => {
        this._mapRenderRafId = null;
        this._renderModalMap();
      });
    }

    _scheduleTileRequests() {
      if (!this.isOpen) return;
      if (this._tileRequestTimer) clearTimeout(this._tileRequestTimer);
      this._tileRequestTimer = setTimeout(() => {
        this._tileRequestTimer = null;
        if (!this.isOpen) return;
        const tm = this.app && this.app.tileManager;
        if (!tm || !tm.cache || !tm.downloader || typeof TileGrid === 'undefined' || typeof MemoryCache === 'undefined') return;
        if (typeof this.app._getTileUrls !== 'function') return;

        const visible = TileGrid.getVisibleTiles(this._modalViewport);
        const maxReq = Math.min(visible.length, 16);
        for (let i = 0; i < maxReq; i++) {
          const t = visible[i];
          const cacheKey = MemoryCache.computeKey(t.x, t.y, t.z, tm.sourceSignature);
          if (tm.cache.get(cacheKey)) continue;
          const urls = this.app._getTileUrls(tm.source, t.x, t.y, t.z);
          if (urls && urls.length > 0) {
            tm.downloader.addTile(cacheKey, urls, i < 6 ? 0 : 1);
          }
        }
      }, 90);
    }

    _renderModalMap() {
      const canvas = this._elements.mapCanvas;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const w = this._modalViewport.width;
      const h = this._modalViewport.height;
      ctx.fillStyle = '#0a1019';
      ctx.fillRect(0, 0, w, h);

      // Draw crisp geographic grid backdrop
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1;
      const step = 48;
      ctx.beginPath();
      for (let x = step; x < w; x += step) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
      }
      for (let y = step; y < h; y += step) {
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      ctx.stroke();

      // Draw cached basemap tiles (with parent zoom fallback) at subtle dimmed contrast
      const tm = this.app && this.app.tileManager;
      if (tm && tm.cache && typeof TileGrid !== 'undefined' && typeof MemoryCache !== 'undefined') {
        const visible = TileGrid.getVisibleTiles(this._modalViewport);
        ctx.save();
        ctx.globalAlpha = 0.72;
        for (let i = 0; i < visible.length; i++) {
          const t = visible[i];
          const cacheKey = MemoryCache.computeKey(t.x, t.y, t.z, tm.sourceSignature);
          const bmp = tm.cache.get(cacheKey);
          const size = t.drawSize + 0.5;
          if (bmp) {
            try { ctx.drawImage(bmp, t.screenX, t.screenY, size, size); } catch (_e) {}
            continue;
          }
          for (let dz = 1; dz <= 3; dz++) {
            const pz = t.z - dz;
            if (pz < 0) break;
            const scale = Math.pow(2, dz);
            const px = Math.floor(t.x / scale);
            const py = Math.floor(t.y / scale);
            const pKey = MemoryCache.computeKey(px, py, pz, tm.sourceSignature);
            const pBmp = tm.cache.get(pKey);
            if (pBmp && pBmp.width) {
              const qx = ((t.x % scale) + scale) % scale;
              const qy = ((t.y % scale) + scale) % scale;
              const crop = pBmp.width / scale;
              try {
                ctx.drawImage(pBmp, qx * crop, qy * crop, crop, crop, t.screenX, t.screenY, size, size);
              } catch (_pErr) {}
              break;
            }
          }
        }
        ctx.restore();
        ctx.fillStyle = 'rgba(7, 11, 18, 0.25)';
        ctx.fillRect(0, 0, w, h);
      }

      if (this._modalLayer && typeof this._modalLayer.render === 'function') {
        this._modalLayer.render(ctx);
      }
      this._renderModalSelectedLabels(ctx, w, h);
    }

    _syncOptionChipStates() {
      const el = this._elements;
      if (el.optShowExcludedBtn && el.optShowExcluded) el.optShowExcludedBtn.classList.toggle('active', Boolean(el.optShowExcluded.checked));
      if (el.optLabelsBtn && el.optLabels) el.optLabelsBtn.classList.toggle('active', Boolean(el.optLabels.checked));
      if (el.optUprightBtn && el.optUpright) el.optUprightBtn.classList.toggle('active', Boolean(el.optUpright.checked));
      if (el.optFitCameraBtn && el.optFitCamera) el.optFitCameraBtn.classList.toggle('active', Boolean(el.optFitCamera.checked));
      if (el.optSimplifyBtn && el.optSimplify) el.optSimplifyBtn.classList.toggle('active', Boolean(el.optSimplify.checked));
    }

    _getFeatureLabelGeo(item) {
      if (!item) return null;
      if (item._cachedLabelGeo !== undefined) return item._cachedLabelGeo;
      let pos = null;
      if (this.engine && typeof this.engine.computeFeatureVisualLabelPosition === 'function' && item.rawFeature && item.rawFeature.geometry) {
        try {
          pos = this.engine.computeFeatureVisualLabelPosition(item.rawFeature.geometry);
        } catch (_err) {
          pos = null;
        }
      }
      if (!pos && this._modalLayer && Array.isArray(this._modalLayer._featureBounds)) {
        const gb = this._modalLayer._featureBounds[item.rawIndex];
        if (gb) {
          pos = { lon: (gb[0] + gb[2]) / 2, lat: (gb[1] + gb[3]) / 2 };
        }
      }
      item._cachedLabelGeo = pos || null;
      return item._cachedLabelGeo;
    }

    _renderModalSelectedLabels(ctx, canvasW, canvasH) {
      if (!ctx || typeof ctx.fillText !== 'function') return;
      const placedBoxes = [];
      ctx.save();
      ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const drawLabel = (item, isHovered) => {
        if (!item || !item.name || item.previewVisible === false) return;
        const pos = this._getFeatureLabelGeo(item);
        if (!pos || !Number.isFinite(pos.lat) || !Number.isFinite(pos.lon)) return;
        const pt = this._modalViewport.latLngToScreen(pos.lat, pos.lon);
        if (pt.x < -30 || pt.x > canvasW + 30 || pt.y < -15 || pt.y > canvasH + 15) return;

        const text = String(item.name);
        const textW = typeof ctx.measureText === 'function' ? ctx.measureText(text).width : (text.length * 6.5);
        const box = {
          x0: pt.x - textW / 2 - 5,
          x1: pt.x + textW / 2 + 5,
          y0: pt.y - 9,
          y1: pt.y + 9
        };
        if (!isHovered) {
          for (let b = 0; b < placedBoxes.length; b++) {
            const p = placedBoxes[b];
            if (box.x0 < p.x1 && box.x1 > p.x0 && box.y0 < p.y1 && box.y1 > p.y0) return;
          }
          placedBoxes.push(box);
        }

        const pillW = Math.round(textW + 12);
        const pillH = 18;
        ctx.fillStyle = isHovered ? 'rgba(245, 158, 11, 0.92)' : 'rgba(11, 16, 24, 0.84)';
        ctx.fillRect(Math.round(pt.x - pillW / 2), Math.round(pt.y - pillH / 2), pillW, pillH);
        ctx.strokeStyle = isHovered ? '#fbbf24' : (item.fillColor || '#10b981');
        ctx.lineWidth = 1;
        ctx.strokeRect(Math.round(pt.x - pillW / 2) + 0.5, Math.round(pt.y - pillH / 2) + 0.5, pillW - 1, pillH - 1);
        ctx.fillStyle = isHovered ? '#0a0f18' : '#ffffff';
        ctx.fillText(text, pt.x, pt.y + 0.5);
      };

      // Draw hovered region label first so active inspection always reads clearly
      let hoveredItem = null;
      if (this._highlightedRawIndex >= 0) {
        hoveredItem = this._findFeatureByRawIndex(this._highlightedRawIndex);
        if (hoveredItem) drawLabel(hoveredItem, true);
      }

      // Draw labels for all manually selected regions when Labels preview option is enabled
      const showLabels = !this._elements.optLabels || this._elements.optLabels.checked;
      if (showLabels) {
        for (let i = 0; i < this.features.length; i++) {
          const item = this.features[i];
          if (!item.selected || item === hoveredItem) continue;
          drawLabel(item, false);
        }
      }

      ctx.restore();
    }

    _bindSelectedSidebarDelegation(listEl) {
      this._listen(listEl, 'click', (e) => {
        const target = e.target;
        const removeBtn = target && target.closest ? target.closest('.geojson-sel-remove') : null;
        const row = target && target.closest ? target.closest('[data-raw-index]') : null;
        if (!row) return;
        const rawIndex = parseInt(row.getAttribute('data-raw-index'), 10);
        if (removeBtn) {
          e.stopPropagation();
          const item = this._findFeatureByRawIndex(rawIndex);
          if (item && item.selected) {
            item.selected = false;
            if (this._highlightedRawIndex === rawIndex) this._highlightedRawIndex = -1;
            this._applyFilters({ preserveScroll: true });
            this._updateStats();
            this._syncMapPreview();
          }
          return;
        }
        if (target && target.closest && target.closest('.geojson-sel-info')) {
          this._zoomToFeature(rawIndex, null);
        }
      });

      this._listen(listEl, 'input', (e) => {
        const target = e.target;
        if (!target || !target.classList || !target.classList.contains('geojson-sel-color')) return;
        const row = target.closest('[data-raw-index]');
        if (!row) return;
        const rawIndex = parseInt(row.getAttribute('data-raw-index'), 10);
        const item = this._findFeatureByRawIndex(rawIndex);
        if (!item) return;
        item.fillColor = target.value;
        delete item._preChoroplethFillColor;
        this._syncMapPreview();
        this._renderVisibleWindow();
      });
    }

    _createTrashSvg() {
      if (typeof document.createElementNS !== 'function') return null;
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '2');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      const p1 = document.createElementNS(ns, 'path'); p1.setAttribute('d', 'M3 6h18');
      const p2 = document.createElementNS(ns, 'path'); p2.setAttribute('d', 'M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6');
      const p3 = document.createElementNS(ns, 'path'); p3.setAttribute('d', 'M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2');
      svg.appendChild(p1);
      svg.appendChild(p2);
      svg.appendChild(p3);
      return svg;
    }

    _renderSelectedSidebar() {
      const listEl = this._elements.selectedList;
      if (!listEl) return;
      while (listEl.firstChild) listEl.removeChild(listEl.firstChild);

      const selected = [];
      for (let i = 0; i < this.features.length; i++) {
        if (this.features[i].selected) selected.push(this.features[i]);
      }

      if (this._elements.selectedSidebarCount) {
        this._elements.selectedSidebarCount.textContent = String(selected.length);
      }
      if (this._elements.selectedClearBtn) {
        this._elements.selectedClearBtn.disabled = selected.length === 0;
      }

      if (!selected.length) {
        const empty = document.createElement('div');
        empty.className = 'geojson-selected-empty';
        empty.textContent = 'Click regions on the map to select them for import.';
        listEl.appendChild(empty);
        return;
      }

      const frag = document.createDocumentFragment();
      for (let i = 0; i < selected.length; i++) {
        const item = selected[i];
        const row = document.createElement('div');
        row.className = 'geojson-sel-row';
        row.setAttribute('data-raw-index', String(item.rawIndex));

        const colorInput = document.createElement('input');
        colorInput.type = 'color';
        colorInput.className = 'geojson-sel-color';
        colorInput.value = item.fillColor || '#10b981';
        colorInput.title = 'Change region color';

        const info = document.createElement('div');
        info.className = 'geojson-sel-info';
        info.title = `${item.name} (${item.geometryType} • ${item.vertexCount} pts) — Click to zoom`;

        const nameEl = document.createElement('span');
        nameEl.className = 'geojson-sel-name';
        nameEl.textContent = item.name;

        const metaEl = document.createElement('span');
        metaEl.className = 'geojson-sel-meta';
        metaEl.textContent = `${item.geometryType} • ${item.vertexCount.toLocaleString()} pts`;

        info.appendChild(nameEl);
        info.appendChild(metaEl);

        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'geojson-sel-remove';
        removeBtn.title = `Remove ${item.name} from selection`;
        removeBtn.setAttribute('aria-label', `Remove ${item.name}`);
        const svg = this._createTrashSvg();
        if (svg) removeBtn.appendChild(svg);
        else removeBtn.textContent = 'Remove';

        row.appendChild(colorInput);
        row.appendChild(info);
        row.appendChild(removeBtn);
        frag.appendChild(row);
      }
      listEl.appendChild(frag);
    }

    _hasActiveFilter() {
      return this._activeTypeFilter !== 'all' ||
        this._activeSelectionFilter !== 'all' ||
        Boolean(String(this._searchQuery || '').trim());
    }

    _categoryForType(geometryType) {
      const t = String(geometryType || '').toLowerCase();
      if (t.includes('polygon')) return 'polygon';
      if (t.includes('line')) return 'line';
      if (t.includes('point')) return 'point';
      return 'other';
    }

    _findFeatureByRawIndex(rawIndex) {
      for (let i = 0; i < this.features.length; i++) {
        if (this.features[i].rawIndex === rawIndex) return this.features[i];
      }
      return null;
    }

    _matchesFilters(item, query, geomCat, selFilter) {
      if (geomCat && geomCat !== 'all' && item.geomCategory !== geomCat) return false;
      if (selFilter === 'selected' && !item.selected) return false;
      if (selFilter === 'excluded' && item.selected) return false;
      if (!query) return true;
      const haystack = item.searchKey || `${String(item.name || '').toLowerCase()} ${String(item.isoCode || '').toLowerCase()} ${String(item.geometryType || '').toLowerCase()}`;
      return haystack.includes(query);
    }

    _setTypeFilter(geomCat, options = {}) {
      this._activeTypeFilter = geomCat || 'all';
      if (this._elements.typeFilter) {
        const pills = this._elements.typeFilter.querySelectorAll('[data-geom]');
        pills.forEach((pill) => {
          pill.classList.toggle('active', pill.getAttribute('data-geom') === this._activeTypeFilter);
        });
      }
      if (!options.skipApply) {
        this._applyFilters();
      }
    }

    _filterFeatures(query) {
      this._searchQuery = String(query || '');
      this._applyFilters();
    }

    _applyFilters(options = {}) {
      const q = String(this._searchQuery || '').toLowerCase().trim();
      const cat = this._activeTypeFilter || 'all';
      const sel = this._activeSelectionFilter || 'all';
      const filtered = [];
      for (let i = 0; i < this.features.length; i++) {
        if (this._matchesFilters(this.features[i], q, cat, sel)) {
          filtered.push(this.features[i]);
        }
      }
      this._filteredFeatures = filtered;
      if (!options.preserveScroll && this._elements.tableContainer) {
        this._elements.tableContainer.scrollTop = 0;
      }
      this._renderRows();
    }

    _renderRows() {
      if (!this._filteredFeatures.length && !this._hasActiveFilter() && this.features.length) {
        this._filteredFeatures = this.features.slice();
      }
      this._renderVisibleWindow();
    }

    _renderVisibleWindow() {
      const tbody = this._elements.tbody;
      if (!tbody) return;
      while (tbody.firstChild) tbody.removeChild(tbody.firstChild);

      const list = this._filteredFeatures;
      if (!list.length) {
        const emptyTr = document.createElement('tr');
        const emptyTd = document.createElement('td');
        emptyTd.colSpan = 5;
        emptyTd.style.textAlign = 'center';
        emptyTd.style.color = '#9ca3af';
        emptyTd.style.padding = '16px 8px';
        emptyTd.textContent = 'No matching GeoJSON components.';
        emptyTr.appendChild(emptyTd);
        tbody.appendChild(emptyTr);
        return;
      }

      const tc = this._elements.tableContainer;
      const scrollTop = tc ? (tc.scrollTop || 0) : 0;
      const clientHeight = tc && tc.clientHeight ? tc.clientHeight : (VIRTUAL_MIN_WINDOW * VIRTUAL_ROW_HEIGHT);
      const visibleCount = Math.max(VIRTUAL_MIN_WINDOW, Math.ceil(clientHeight / VIRTUAL_ROW_HEIGHT));
      const start = Math.max(0, Math.floor(scrollTop / VIRTUAL_ROW_HEIGHT) - VIRTUAL_BUFFER);
      const end = Math.min(list.length, start + visibleCount + VIRTUAL_BUFFER * 2);

      const frag = document.createDocumentFragment();
      if (start > 0) {
        const topSpacer = document.createElement('tr');
        topSpacer.className = 'geojson-vscroll-spacer';
        const td = document.createElement('td');
        td.colSpan = 5;
        td.style.height = `${start * VIRTUAL_ROW_HEIGHT}px`;
        topSpacer.appendChild(td);
        frag.appendChild(topSpacer);
      }

      for (let i = start; i < end; i++) {
        frag.appendChild(this._createFeatureRow(list[i]));
      }

      const remaining = list.length - end;
      if (remaining > 0) {
        const bottomSpacer = document.createElement('tr');
        bottomSpacer.className = 'geojson-vscroll-spacer';
        const td = document.createElement('td');
        td.colSpan = 5;
        td.style.height = `${remaining * VIRTUAL_ROW_HEIGHT}px`;
        bottomSpacer.appendChild(td);
        frag.appendChild(bottomSpacer);
      }

      tbody.appendChild(frag);
    }

    _createFeatureRow(item) {
      const tr = document.createElement('tr');
      tr.setAttribute('data-raw-index', String(item.rawIndex));
      tr.setAttribute('data-geom', item.geomCategory || 'other');
      if (!item.selected) tr.classList.add('excluded');
      if (item.previewVisible === false) tr.classList.add('geojson-preview-hidden');
      if (item.rawIndex === this._highlightedRawIndex) tr.classList.add('geojson-row-highlighted');

      const tdCheck = document.createElement('td');
      tdCheck.className = 'geojson-cell-check';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'geojson-feat-check';
      cb.checked = item.selected;
      cb.title = 'Include this component in import';
      tdCheck.appendChild(cb);

      const tdColor = document.createElement('td');
      tdColor.className = 'geojson-cell-color';
      const colorInput = document.createElement('input');
      colorInput.type = 'color';
      colorInput.className = 'geojson-feat-color';
      colorInput.value = item.fillColor;
      colorInput.title = 'Change component color';
      tdColor.appendChild(colorInput);

      const tdName = document.createElement('td');
      tdName.className = 'geojson-cell-name';
      const nameSpan = document.createElement('span');
      nameSpan.textContent = item.name;
      tdName.appendChild(nameSpan);
      if (item.isoCode) {
        const isoSmall = document.createElement('small');
        isoSmall.textContent = `ISO: ${item.isoCode}`;
        tdName.appendChild(isoSmall);
      }

      const tdPts = document.createElement('td');
      tdPts.className = 'geojson-cell-pts';
      tdPts.textContent = `${item.geometryType} • ${item.vertexCount.toLocaleString()}`;

      const tdActions = document.createElement('td');
      tdActions.className = 'geojson-cell-actions';

      const eyeBtn = document.createElement('button');
      eyeBtn.type = 'button';
      eyeBtn.className = `geojson-row-btn geojson-eye-btn ${item.previewVisible !== false ? 'eye-active' : 'eye-off'}`;
      eyeBtn.title = item.previewVisible !== false ? 'Hide component on map preview' : 'Show component on map preview';
      eyeBtn.setAttribute('aria-label', eyeBtn.title);
      eyeBtn.appendChild(this._createRowIconSvg(item.previewVisible !== false ? 'eye' : 'eye-off'));

      const locateBtn = document.createElement('button');
      locateBtn.type = 'button';
      locateBtn.className = 'geojson-row-btn geojson-locate-btn';
      locateBtn.title = 'Zoom map to this component';
      locateBtn.setAttribute('aria-label', 'Zoom map to this component');
      locateBtn.appendChild(this._createRowIconSvg('crosshair'));

      const isolateBtn = document.createElement('button');
      isolateBtn.type = 'button';
      isolateBtn.className = 'geojson-row-btn geojson-isolate-btn';
      isolateBtn.title = 'Select ONLY this component';
      isolateBtn.setAttribute('aria-label', 'Select only this component');
      isolateBtn.appendChild(this._createRowIconSvg('target'));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'geojson-del-btn';
      delBtn.title = 'Remove this component from import list';
      delBtn.setAttribute('aria-label', 'Remove this component');
      delBtn.appendChild(this._createRowIconSvg('x'));

      tdActions.appendChild(eyeBtn);
      tdActions.appendChild(locateBtn);
      tdActions.appendChild(isolateBtn);
      tdActions.appendChild(delBtn);

      tr.appendChild(tdCheck);
      tr.appendChild(tdColor);
      tr.appendChild(tdName);
      tr.appendChild(tdPts);
      tr.appendChild(tdActions);
      return tr;
    }

    _createRowIconSvg(kind) {
      if (typeof document === 'undefined' || typeof document.createElementNS !== 'function') {
        const fallback = document.createElement('span');
        fallback.className = `geojson-icon-fallback geojson-icon-${kind}`;
        return fallback;
      }
      const svgNS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(svgNS, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('width', '12');
      svg.setAttribute('height', '12');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '2');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      svg.setAttribute('aria-hidden', 'true');
      const add = (tag, attrs) => {
        const el = document.createElementNS(svgNS, tag);
        for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
        svg.appendChild(el);
      };
      if (kind === 'eye') {
        add('path', { d: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z' });
        add('circle', { cx: '12', cy: '12', r: '3' });
      } else if (kind === 'eye-off') {
        add('path', { d: 'M9.88 9.88a3 3 0 1 0 4.24 4.24' });
        add('path', { d: 'M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68' });
        add('path', { d: 'M6.61 6.61A13.52 13.52 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61' });
        add('line', { x1: '2', y1: '2', x2: '22', y2: '22' });
      } else if (kind === 'crosshair') {
        add('circle', { cx: '12', cy: '12', r: '8' });
        add('line', { x1: '22', y1: '12', x2: '18', y2: '12' });
        add('line', { x1: '6', y1: '12', x2: '2', y2: '12' });
        add('line', { x1: '12', y1: '6', x2: '12', y2: '2' });
        add('line', { x1: '12', y1: '22', x2: '12', y2: '18' });
      } else if (kind === 'target') {
        add('circle', { cx: '12', cy: '12', r: '9' });
        add('circle', { cx: '12', cy: '12', r: '4' });
        add('circle', { cx: '12', cy: '12', r: '1' });
      } else if (kind === 'alert') {
        add('path', { d: 'M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z' });
        add('line', { x1: '12', y1: '9', x2: '12', y2: '13' });
        add('line', { x1: '12', y1: '17', x2: '12.01', y2: '17' });
      } else if (kind === 'check') {
        add('polyline', { points: '20 6 9 17 4 12' });
      } else {
        add('line', { x1: '18', y1: '6', x2: '6', y2: '18' });
        add('line', { x1: '6', y1: '6', x2: '18', y2: '18' });
      }
      return svg;
    }

    _togglePreviewVisibility(rawIndex, tr, btn) {
      const item = this._findFeatureByRawIndex(rawIndex);
      if (!item) return;
      item.previewVisible = item.previewVisible === false;
      tr.classList.toggle('geojson-preview-hidden', !item.previewVisible);
      btn.classList.toggle('eye-active', item.previewVisible);
      btn.classList.toggle('eye-off', !item.previewVisible);
      while (btn.firstChild) btn.removeChild(btn.firstChild);
      btn.appendChild(this._createRowIconSvg(item.previewVisible ? 'eye' : 'eye-off'));
      btn.title = item.previewVisible ? 'Hide component on map preview' : 'Show component on map preview';
      btn.setAttribute('aria-label', btn.title);
      this._syncMapPreview();
    }

    _zoomToFeature(rawIndex, tr) {
      const item = this._findFeatureByRawIndex(rawIndex);
      if (!item || !item.rawFeature) return;
      this._highlightedRawIndex = rawIndex;
      if (this.engine && typeof this.engine.computeCameraFramingForFeatures === 'function') {
        const framing = this.engine.computeCameraFramingForFeatures(
          [item.rawFeature],
          this._modalViewport.width || 480,
          this._modalViewport.height || 360
        );
        if (framing) {
          this._modalViewport.centerLat = framing.lat;
          this._modalViewport.centerLng = framing.lon;
          this._modalViewport.zoom = Math.max(1, Math.min(18, framing.zoom));
          this._scheduleMapRender();
          this._scheduleTileRequests();
        }
      }
      this._flashHighlightedRow(tr);
      this._highlightFeatureOnMap(rawIndex);
    }

    _flashHighlightedRow(tr) {
      if (!this._elements.tbody || !tr) return;
      const prev = this._elements.tbody.querySelectorAll('tr.geojson-row-highlighted');
      prev.forEach((row) => {
        if (row !== tr) row.classList.remove('geojson-row-highlighted');
      });
      tr.classList.add('geojson-row-highlighted');
    }

    _deleteFeatureByRawIndex(rawIndex) {
      const idx = this.features.findIndex((f) => f.rawIndex === rawIndex);
      if (idx < 0) return;
      this.features.splice(idx, 1);
      if (this._hoveredRawIndex === rawIndex) this._hoveredRawIndex = null;
      if (this._highlightedRawIndex === rawIndex) {
        this._highlightedRawIndex = -1;
        this._clearMapHover();
      }
      this._applyFilters({ preserveScroll: true });
      this._updateStats();
      this._syncMapPreview();
    }

    _deleteFeature(index) {
      if (index >= 0 && index < this.features.length) {
        this._deleteFeatureByRawIndex(this.features[index].rawIndex);
      }
    }

    _syncMapPreview() {
      const total = Math.max(this._rawFeatureCount, this.features.length);
      const states = new Array(total);
      for (let i = 0; i < total; i++) {
        states[i] = { selected: false, previewVisible: false, fillColor: '#10b981' };
      }
      for (let i = 0; i < this.features.length; i++) {
        const item = this.features[i];
        const rIdx = Number.isInteger(item.rawIndex) ? item.rawIndex : i;
        states[rIdx] = {
          selected: Boolean(item.selected),
          previewVisible: item.previewVisible !== false,
          fillColor: item.fillColor || '#10b981',
          strokeColor: item.strokeColor
        };
      }
      const showExcluded = !this._elements.optShowExcluded || this._elements.optShowExcluded.checked;
      if (this._modalLayer && typeof this._modalLayer.setFeatureStates === 'function') {
        this._modalLayer.setFeatureStates(states, { showExcluded });
        this._scheduleMapRender();
      } else if (this.app && this.app.geoJSONLayer && typeof this.app.geoJSONLayer.setFeatureStates === 'function') {
        this.app.geoJSONLayer.setFeatureStates(states, { showExcluded });
      }
    }

    _updateFooterSummary(selectedCount, totalCount) {
      if (!this._elements.footerStatus) return;
      const sel = selectedCount !== undefined ? selectedCount : this.features.filter(f => f.selected).length;
      const tot = totalCount !== undefined ? totalCount : this.features.length;
      this._elements.footerStatus.textContent = sel > 0
        ? `Selected ${sel}/${tot} • Click map to toggle`
        : `0/${tot} selected — Click components on the map to pick`;
    }

    _updateStats() {
      const totalFeats = this.features.length;
      let selectedCount = 0;
      let totalPts = 0;
      let selectedPts = 0;
      for (let i = 0; i < totalFeats; i++) {
        const f = this.features[i];
        totalPts += f.vertexCount;
        if (f.selected) {
          selectedCount++;
          selectedPts += f.vertexCount;
        }
      }

      if (this._elements.statFeatures) this._elements.statFeatures.textContent = totalFeats.toString();
      if (this._elements.statPoints) this._elements.statPoints.textContent = totalPts.toLocaleString();
      if (this._elements.statSelected) this._elements.statSelected.textContent = selectedCount.toString();

      if (this._elements.importBtnLabel) {
        const isEditing = Boolean(this._editingFeatureId);
        if (this.activeMode === 'bloc') {
          this._elements.importBtnLabel.textContent = isEditing
            ? `Merge & Update Selected (${selectedCount})`
            : `Merge & Import Selected (${selectedCount})`;
        } else {
          this._elements.importBtnLabel.textContent = isEditing
            ? `Update Map (${selectedCount})`
            : `Import Selected (${selectedCount})`;
        }
      }
      if (this._elements.importBtn) {
        this._elements.importBtn.disabled = selectedCount === 0;
      }
      this._updateFooterSummary(selectedCount, totalFeats);
      this._renderSelectedSidebar();

      if (this._elements.lodContainer) {
        while (this._elements.lodContainer.firstChild) {
          this._elements.lodContainer.removeChild(this._elements.lodContainer.firstChild);
        }
        const badge = document.createElement('span');
        if (selectedPts > 4000) {
          badge.className = 'geojson-lod-badge warning';
          badge.title = 'Over 4,000 points. Auto-simplification is recommended to prevent AE slowdown.';
          badge.appendChild(this._createRowIconSvg('alert'));
          badge.appendChild(document.createTextNode(` High Point Count: ${selectedPts.toLocaleString()} (Auto-LOD Recommended)`));
          if (this._elements.optSimplify && !this._userTouchedSimplify) {
            this._elements.optSimplify.checked = true;
          }
        } else {
          badge.className = 'geojson-lod-badge safe';
          badge.appendChild(this._createRowIconSvg('check'));
          badge.appendChild(document.createTextNode(` Safe Complexity: ${selectedPts.toLocaleString()} pts`));
        }
        this._elements.lodContainer.appendChild(badge);
      }
      this._syncOptionChipStates();
    }

    _highlightFeatureOnMap(rawIndexOrIndex) {
      const item = this._findFeatureByRawIndex(rawIndexOrIndex) || this.features[rawIndexOrIndex];
      if (!item || !item.rawFeature) return;
      const targetLayer = this._modalLayer || (this.app && this.app.geoJSONLayer);
      if (targetLayer && typeof targetLayer.highlightFeature === 'function') {
        const target = Number.isInteger(item.rawIndex) ? item.rawIndex : item.rawFeature;
        targetLayer.highlightFeature(target);
        if (this._modalLayer) this._scheduleMapRender();
      }
    }

    _clearMapHover() {
      const targetLayer = this._modalLayer || (this.app && this.app.geoJSONLayer);
      if (targetLayer && typeof targetLayer.clearHighlight === 'function') {
        targetLayer.clearHighlight();
        if (this._modalLayer) this._scheduleMapRender();
      }
    }

    _formatBytes(bytes) {
      if (!bytes || bytes <= 0) return '0 B';
      const k = 1024;
      const sizes = ['B', 'KB', 'MB'];
      const i = Math.floor(Math.log(bytes) / Math.log(k));
      return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
    }

    _escapeHtml(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    _populateChoroplethControls(rawFeatures) {
      const bar = this._elements.choroplethBar;
      const propSel = this._elements.choroplethProp;
      const legendEl = this._elements.choroplethLegend;
      this._choroplethSummary = null;
      if (!bar || !propSel) return;
      while (propSel.firstChild) propSel.removeChild(propSel.firstChild);
      const noneOpt = document.createElement('option');
      noneOpt.value = '';
      noneOpt.textContent = 'None (Custom Colors)';
      propSel.appendChild(noneOpt);
      const numericProps = (this.engine && typeof this.engine.detectNumericProperties === 'function')
        ? this.engine.detectNumericProperties(rawFeatures)
        : [];
      if (!numericProps.length) {
        bar.style.display = 'none';
        if (legendEl) legendEl.textContent = '';
        return;
      }
      numericProps.forEach(p => {
        const opt = document.createElement('option');
        opt.value = p.key;
        opt.textContent = `${p.key} (${p.min}..${p.max})`;
        propSel.appendChild(opt);
      });
      bar.style.display = 'flex';
      if (legendEl) legendEl.textContent = 'Select numeric property to shade';
    }

    _applyChoroplethRamp() {
      const propSel = this._elements.choroplethProp;
      const rampSel = this._elements.choroplethRamp;
      const modeSel = this._elements.choroplethMode;
      const legendEl = this._elements.choroplethLegend;
      const propKey = propSel ? propSel.value : '';
      if (!propKey || !this.engine || typeof this.engine.computeChoroplethColors !== 'function') {
        this._choroplethSummary = null;
        if (legendEl) legendEl.textContent = '';
        let restored = false;
        for (let i = 0; i < this.features.length; i++) {
          if (this.features[i]._preChoroplethFillColor) {
            this.features[i].fillColor = this.features[i]._preChoroplethFillColor;
            delete this.features[i]._preChoroplethFillColor;
            restored = true;
          }
        }
        if (restored) {
          this._renderRows();
          this._syncMapPreview();
          this._renderSelectedSidebar();
        }
        return;
      }
      const rawFeatures = this.features.map(f => f.rawFeature);
      const rampId = (rampSel && rampSel.value) || 'emerald';
      const mode = (modeSel && modeSel.value) || 'linear';
      const result = this.engine.computeChoroplethColors(rawFeatures, propKey, rampId, mode);
      for (let i = 0; i < this.features.length && i < result.colors.length; i++) {
        if (!this.features[i]._preChoroplethFillColor) {
          this.features[i]._preChoroplethFillColor = this.features[i].fillColor;
        }
        this.features[i].fillColor = result.colors[i];
      }
      this._choroplethSummary = result;
      if (legendEl) legendEl.textContent = `${result.min.toLocaleString()} -> ${result.max.toLocaleString()}`;
      this._renderRows();
      this._syncMapPreview();
      this._renderSelectedSidebar();
    }

    async _handleImport() {
      const selected = this.features.filter(f => f.selected);
      if (selected.length === 0) return;

      const createLabels = this._elements.optLabels ? this._elements.optLabels.checked : true;
      const standUpright = this._elements.optUpright ? Boolean(this._elements.optUpright.checked) : false;
      const fitCamera = this._elements.optFitCamera ? Boolean(this._elements.optFitCamera.checked) : false;
      const autoSimplify = this._elements.optSimplify ? this._elements.optSimplify.checked : true;

      const blocName = this._elements.blocName ? this._elements.blocName.value.trim() : 'Unified Bloc';
      const blocColor = this._elements.blocColor ? this._elements.blocColor.value : '#10b981';
      const featureOverrides = {};
      const selectedIndices = [];
      for (let i = 0; i < selected.length; i++) {
        const s = selected[i];
        const rIdx = Number.isInteger(s.rawIndex) ? s.rawIndex : i;
        selectedIndices.push(rIdx);
        featureOverrides[rIdx] = {
          fillColor: s.fillColor || '#10b981',
          fillOpacity: s.fillOpacity !== undefined ? s.fillOpacity : 65
        };
      }
      const studioState = {
        fileInfo: this.fileInfo ? { name: this.fileInfo.name || 'GeoJSON', size: Number(this.fileInfo.size) || 0 } : { name: 'GeoJSON', size: 0 },
        mode: this.activeMode,
        blocName,
        blocColor,
        createLabels,
        standUpright,
        fitCamera,
        autoSimplify,
        selectedIndices,
        featureOverrides,
        choropleth: this._choroplethSummary || null
      };

      const importPayload = {
        mode: this.activeMode,
        editingFeatureId: this._editingFeatureId || null,
        fileInfo: this.fileInfo,
        validation: this.validation,
        selectedFeatures: selected.map(s => s.rawFeature),
        featureMetas: selected,
        studioState,
        choropleth: this._choroplethSummary || null,
        createLabels,
        standUpright,
        fitCamera,
        autoSimplify,
        blocName,
        blocColor
      };

      this.close({ cancelling: false });
      if (this._resolveConfirm) {
        this._resolveConfirm(importPayload);
        this._resolveConfirm = null;
        this._rejectConfirm = null;
      }
    }

    dispose() {
      this.close({ cancelling: true });
      if (this._rejectConfirm) {
        const prevReject = this._rejectConfirm;
        this._resolveConfirm = null;
        this._rejectConfirm = null;
        prevReject(new Error('GEOJSON_IMPORT_CANCELLED'));
      }
      if (Array.isArray(this._domCleanups)) {
        for (let i = 0; i < this._domCleanups.length; i++) {
          try { this._domCleanups[i](); } catch (_cErr) {}
        }
        this._domCleanups = [];
      }
      if (this._resizeObserver) {
        try { this._resizeObserver.disconnect(); } catch (_roErr) {}
        this._resizeObserver = null;
      }
      this._onModalKeyDown = null;
      this._modalLayer = null;
      this._modalViewport = null;
      this._elements = {};
      this._bound = false;
    }
  }

  return GeoJSONImportModal;
});
