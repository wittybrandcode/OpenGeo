/** Safe DOM-only feature layer panel. */
class LayersPanel {
  constructor(app = {}) {
    const isDeps = app && (app.featureRegistry || app.featureManager);
    this.app = isDeps && app.app ? app.app : app;
    this.featureRegistry = (isDeps && app.featureRegistry) || (this.app && this.app.featureRegistry) || null;
    this.featureManager = (isDeps && app.featureManager) || (this.app && this.app.featureManager) || null;
    this.panel = typeof document !== 'undefined' ? document.getElementById('feature-layers-panel') : null;
    this.listElement = typeof document !== 'undefined' ? document.getElementById('feature-layers-list') : null;
    this.toggleButton = typeof document !== 'undefined' ? document.getElementById('feature-layers-btn') : null;
    this.headerToggleButton = typeof document !== 'undefined' ? document.getElementById('toolbar-vector-layers-btn') : null;
    this.countBadge = typeof document !== 'undefined' ? document.getElementById('vector-layers-count-badge') : null;
    this.countLabel = typeof document !== 'undefined' ? document.getElementById('feature-layers-count-label') : null;
    this.closeButton = typeof document !== 'undefined' ? document.getElementById('feature-layers-close') : null;
    this.resizer = typeof document !== 'undefined' ? document.getElementById('feature-layers-resizer') : null;
    this.widthHud = typeof document !== 'undefined' ? document.getElementById('feature-layers-width-hud') : null;
    this.stackBar = typeof document !== 'undefined' ? document.getElementById('feature-layers-stack-bar') : null;

    // Merge toolbar elements
    this.selectAllCheckbox = typeof document !== 'undefined' ? document.getElementById('feature-layers-select-all') : null;
    this.selectedCountElement = typeof document !== 'undefined' ? document.getElementById('feature-layers-selected-count') : null;
    this.mergeButton = typeof document !== 'undefined' ? document.getElementById('feature-layers-merge-btn') : null;

    // Merge modal elements
    this.mergeModal = typeof document !== 'undefined' ? document.getElementById('merge-vector-modal') : null;
    this.mergeModalClose = typeof document !== 'undefined' ? document.getElementById('merge-modal-close-btn') : null;
    this.mergeCancelBtn = typeof document !== 'undefined' ? document.getElementById('merge-cancel-btn') : null;
    this.mergeConfirmBtn = typeof document !== 'undefined' ? document.getElementById('merge-confirm-btn') : null;
    this.mergeConfirmBtnText = typeof document !== 'undefined' ? document.getElementById('merge-confirm-btn-text') : null;
    this.mergeNameInput = typeof document !== 'undefined' ? document.getElementById('merge-bloc-name-input') : null;
    this.mergeChipsContainer = typeof document !== 'undefined' ? document.getElementById('merge-selected-chips') : null;
    this.mergeCountBadge = typeof document !== 'undefined' ? document.getElementById('merge-selected-count-badge') : null;
    this.mergeColorPalette = typeof document !== 'undefined' ? document.getElementById('merge-color-palette') : null;
    this.mergeLabelsCheck = typeof document !== 'undefined' ? document.getElementById('merge-create-labels-check') : null;
    this.mergeSimplifyCheck = typeof document !== 'undefined' ? document.getElementById('merge-auto-simplify-check') : null;
    this.mergeSingleShapeCheck = typeof document !== 'undefined' ? document.getElementById('merge-single-shape-check') : null;

    this._selectedIds = new Set();
    this._selectedMergeColor = '#10b981';
    this._paletteColors = ['#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#f59e0b', '#ef4444', '#06b6d4', '#84cc16'];
    this._activeStyleFeatureId = null;
    this._widthStorageKey = 'opengeo.layersPanelWidth';
    this._resizeState = null;
    this._dragState = null;
    this._lastDroppedId = null;

    // Style modal elements (UPG-C1)
    this.styleModal = typeof document !== 'undefined' ? document.getElementById('vector-style-modal') : null;
    this.styleModalClose = typeof document !== 'undefined' ? document.getElementById('style-modal-close') : null;
    this.styleCancelBtn = typeof document !== 'undefined' ? document.getElementById('style-modal-cancel') : null;
    this.styleApplyBtn = typeof document !== 'undefined' ? document.getElementById('style-modal-apply') : null;
    this.styleLayerNameEl = typeof document !== 'undefined' ? document.getElementById('style-modal-layer-name') : null;
    this.styleFillColor = typeof document !== 'undefined' ? document.getElementById('style-fill-color') : null;
    this.styleFillOpacity = typeof document !== 'undefined' ? document.getElementById('style-fill-opacity') : null;
    this.styleStrokeColor = typeof document !== 'undefined' ? document.getElementById('style-stroke-color') : null;
    this.styleStrokeWidth = typeof document !== 'undefined' ? document.getElementById('style-stroke-width') : null;
    this.styleStrokeAlign = typeof document !== 'undefined' ? document.getElementById('style-stroke-align') : null;
    this.styleStrokeJoin = typeof document !== 'undefined' ? document.getElementById('style-stroke-join') : null;
    this.styleStrokeCap = typeof document !== 'undefined' ? document.getElementById('style-stroke-cap') : null;
    this.styleLineStyle = typeof document !== 'undefined' ? document.getElementById('style-line-style') : null;
    this.styleScaleStrokeZoom = typeof document !== 'undefined' ? document.getElementById('style-scale-stroke-zoom') : null;
    this.styleAltitudeZ = typeof document !== 'undefined' ? document.getElementById('style-altitude-z') : null;
    this.styleShowLabel = typeof document !== 'undefined' ? document.getElementById('style-show-label') : null;
    this.styleStandUpright = typeof document !== 'undefined' ? document.getElementById('style-stand-upright') : null;
    this.styleAnimateReveal = typeof document !== 'undefined' ? document.getElementById('style-animate-reveal') : null;
    this.styleRevealDuration = typeof document !== 'undefined' ? document.getElementById('style-reveal-duration') : null;

    this._onToggle = () => this.toggle();
    this._onClose = () => this.close();
    this._onSelectAll = (e) => this._handleSelectAll(e && e.target && e.target.checked);
    this._onOpenMerge = () => this._openMergeModal();
    this._onCloseMerge = () => this._closeMergeModal();
    this._onConfirmMerge = () => this._executeMerge();
    this._onCloseStyle = () => this._closeStyleModal();
    this._onApplyStyle = () => this._executeStyleUpdate();
    this._onMergeBackdropClick = (e) => { if (this.mergeModal && e.target === this.mergeModal) this._closeMergeModal(); };
    this._onStyleBackdropClick = (e) => { if (this.styleModal && e.target === this.styleModal) this._closeStyleModal(); };
    this._onKeyDown = (e) => {
      if (!e || e.key !== 'Escape') return;
      if (this._dragState) {
        this._cancelRowDrag();
        return;
      }
      if (this.styleModal && (this.styleModal.classList.contains('visible') || this.styleModal.style.display === 'flex')) {
        this._closeStyleModal();
        return;
      }
      if (this.mergeModal && (this.mergeModal.classList.contains('visible') || this.mergeModal.style.display === 'flex')) {
        this._closeMergeModal();
        return;
      }
      if (this.panel && this.panel.classList.contains('visible')) {
        if (typeof document !== 'undefined' && document.querySelector('.og-studio-overlay.visible, .geojson-modal-overlay.visible, #project-maps-modal.visible, #opengeo-dialog.visible, .cm-overlay.visible, #og-color-palette-modal.visible, #og-label-studio-modal.visible')) {
          return;
        }
        this.close();
      }
    };

    this._onResizerDown = (e) => this._startResize(e);
    this._onResizerDblClick = () => this._resetPanelWidth();
    this._onWindowResize = () => this._clampCurrentWidth();
    this._onDocPointerMove = (e) => {
      if (this._resizeState) this._handleResizeMove(e);
      else if (this._dragState) this._handleDragMove(e);
    };
    this._onDocPointerUp = (e) => {
      if (this._resizeState) this._endResize(e);
      else if (this._dragState) this._endRowDrag(e);
    };

    if (this.toggleButton) this.toggleButton.addEventListener('click', this._onToggle);
    if (this.headerToggleButton) this.headerToggleButton.addEventListener('click', this._onToggle);
    if (this.closeButton) this.closeButton.addEventListener('click', this._onClose);
    if (this.resizer) {
      this.resizer.addEventListener('pointerdown', this._onResizerDown);
      this.resizer.addEventListener('dblclick', this._onResizerDblClick);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this._onWindowResize);
      window.addEventListener('pointermove', this._onDocPointerMove);
      window.addEventListener('pointerup', this._onDocPointerUp);
      window.addEventListener('pointercancel', this._onDocPointerUp);
    }
    this._restorePanelWidth();
    if (this.selectAllCheckbox) this.selectAllCheckbox.addEventListener('change', this._onSelectAll);
    if (this.mergeButton) this.mergeButton.addEventListener('click', this._onOpenMerge);
    if (this.mergeModal) this.mergeModal.addEventListener('click', this._onMergeBackdropClick);
    if (this.mergeModalClose) this.mergeModalClose.addEventListener('click', this._onCloseMerge);
    if (this.mergeCancelBtn) this.mergeCancelBtn.addEventListener('click', this._onCloseMerge);
    if (this.mergeConfirmBtn) this.mergeConfirmBtn.addEventListener('click', this._onConfirmMerge);
    if (this.styleModal) this.styleModal.addEventListener('click', this._onStyleBackdropClick);
    if (this.styleModalClose) this.styleModalClose.addEventListener('click', this._onCloseStyle);
    if (this.styleCancelBtn) this.styleCancelBtn.addEventListener('click', this._onCloseStyle);
    if (this.styleApplyBtn) this.styleApplyBtn.addEventListener('click', this._onApplyStyle);
    if (typeof document !== 'undefined') document.addEventListener('keydown', this._onKeyDown);

    this._unsubscribe = (app && app.featureRegistry)
      ? app.featureRegistry.onChange(items => this.render(items))
      : (this.featureRegistry && typeof this.featureRegistry.onChange === 'function'
          ? this.featureRegistry.onChange(items => this.render(items))
          : null);
    if (this.featureRegistry && typeof this.featureRegistry.list === 'function') {
      this.render(this.featureRegistry.list());
    }
  }

  destroy() {
    this.dispose();
  }

  dispose() {
    if (this.toggleButton) this.toggleButton.removeEventListener('click', this._onToggle);
    if (this.headerToggleButton) this.headerToggleButton.removeEventListener('click', this._onToggle);
    if (this.closeButton) this.closeButton.removeEventListener('click', this._onClose);
    if (this.resizer) {
      this.resizer.removeEventListener('pointerdown', this._onResizerDown);
      this.resizer.removeEventListener('dblclick', this._onResizerDblClick);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this._onWindowResize);
      window.removeEventListener('pointermove', this._onDocPointerMove);
      window.removeEventListener('pointerup', this._onDocPointerUp);
      window.removeEventListener('pointercancel', this._onDocPointerUp);
    }
    this._cancelRowDrag();
    this._endResize();
    if (this.selectAllCheckbox) this.selectAllCheckbox.removeEventListener('change', this._onSelectAll);
    if (this.mergeButton) this.mergeButton.removeEventListener('click', this._onOpenMerge);
    if (this.mergeModal) this.mergeModal.removeEventListener('click', this._onMergeBackdropClick);
    if (this.mergeModalClose) this.mergeModalClose.removeEventListener('click', this._onCloseMerge);
    if (this.mergeCancelBtn) this.mergeCancelBtn.removeEventListener('click', this._onCloseMerge);
    if (this.mergeConfirmBtn) this.mergeConfirmBtn.removeEventListener('click', this._onConfirmMerge);
    if (this.styleModal) this.styleModal.removeEventListener('click', this._onStyleBackdropClick);
    if (this.styleModalClose) this.styleModalClose.removeEventListener('click', this._onCloseStyle);
    if (this.styleCancelBtn) this.styleCancelBtn.removeEventListener('click', this._onCloseStyle);
    if (this.styleApplyBtn) this.styleApplyBtn.removeEventListener('click', this._onApplyStyle);
    if (typeof document !== 'undefined') document.removeEventListener('keydown', this._onKeyDown);
    if (typeof this._unsubscribe === 'function') {
      this._unsubscribe();
      this._unsubscribe = null;
    }
  }

  toggle() { if (this.panel && this.panel.classList.contains('visible')) this.close(); else this.open(); }
  open() {
    if (this.panel) {
      this._clampCurrentWidth();
      this.panel.classList.add('visible');
      this.panel.setAttribute('aria-hidden', 'false');
    }
    if (this.toggleButton) this.toggleButton.setAttribute('aria-expanded', 'true');
    if (this.headerToggleButton) this.headerToggleButton.setAttribute('aria-expanded', 'true');
    if (this.app.featureManager) this._run(() => this.app.featureManager.refresh());
  }
  close() {
    this._cancelRowDrag();
    if (this.panel) { this.panel.classList.remove('visible'); this.panel.setAttribute('aria-hidden', 'true'); }
    if (this.toggleButton) this.toggleButton.setAttribute('aria-expanded', 'false');
    if (this.headerToggleButton) this.headerToggleButton.setAttribute('aria-expanded', 'false');
  }

  render(items = []) {
    const safeItems = Array.isArray(items) ? items : [];
    const totalCount = safeItems.length;

    // Update count badge on header toolbar
    if (this.countBadge) {
      this.countBadge.textContent = String(totalCount);
      this.countBadge.style.display = totalCount > 0 ? 'flex' : 'none';
    }
    if (this.countLabel) {
      this.countLabel.textContent = totalCount > 0
        ? `${totalCount} map${totalCount === 1 ? '' : 's'} in composition`
        : 'Preview and AE composition';
    }

    // Clean up selected IDs that no longer exist in the registry
    const validIds = new Set(safeItems.map(it => it.id));
    for (const id of this._selectedIds) {
      if (!validIds.has(id)) this._selectedIds.delete(id);
    }
    this._updateSelectionState(safeItems);

    if (this.stackBar) {
      this.stackBar.classList.toggle('hidden', totalCount < 2);
    }

    if (!this.listElement) return;
    while (this.listElement.firstChild) this.listElement.removeChild(this.listElement.firstChild);

    if (!safeItems.length) {
      const empty = document.createElement('div'); empty.className = 'feature-layers-empty';
      empty.textContent = this.app.activeCompId
        ? 'No vector maps are registered in this composition.'
        : 'No preview maps yet. Import GeoJSON or use the drawing action in Search.';
      this.listElement.appendChild(empty);
      return;
    }

    const displayItems = (this.featureRegistry && typeof this.featureRegistry.listTopFirst === 'function')
      ? this.featureRegistry.listTopFirst()
      : safeItems.slice().reverse();
    displayItems.forEach((item, idx) => this.listElement.appendChild(this._createRow(item, idx, displayItems.length)));
    if (this._lastDroppedId) this._lastDroppedId = null;
    if (typeof lucide !== 'undefined') setTimeout(() => lucide.createIcons({ root: this.panel || this.listElement }), 0);
  }

  _updateSelectionState(items = []) {
    const selectedCount = this._selectedIds.size;
    if (this.selectedCountElement) {
      this.selectedCountElement.textContent = `${selectedCount} selected`;
    }
    if (this.mergeButton) {
      this.mergeButton.disabled = selectedCount < 2;
    }
    if (this.selectAllCheckbox) {
      const total = items.length;
      this.selectAllCheckbox.checked = total > 0 && selectedCount === total;
      this.selectAllCheckbox.indeterminate = selectedCount > 0 && selectedCount < total;
    }
  }

  _handleSelectAll(checked) {
    const items = this.featureRegistry ? this.featureRegistry.list() : [];
    if (checked) {
      items.forEach(it => this._selectedIds.add(it.id));
    } else {
      this._selectedIds.clear();
    }
    this.render(items);
  }

  _createRow(item, rowIndex = 0, totalRows = 1) {
    const row = document.createElement('div');
    row.className = 'feature-layer-row';
    row.dataset.featureId = item.id;
    if (!item.visible) row.classList.add('is-hidden');
    if (this._selectedIds.has(item.id)) row.classList.add('is-selected');
    if (this._lastDroppedId && this._lastDroppedId === item.id) row.classList.add('is-dropped');

    // Resolve color swatch & type meta
    const preview = item.previewPayload;
    const firstLayer = preview && Array.isArray(preview.layers) && preview.layers[0] ? preview.layers[0] : null;
    const firstLayerCol = firstLayer && (Array.isArray(firstLayer.fillColor) ? firstLayer.fillColor : (Array.isArray(firstLayer.strokeColor) ? firstLayer.strokeColor : null));
    const rawFill = firstLayerCol || (preview && (Array.isArray(preview.fillColor) ? preview.fillColor : (Array.isArray(preview.strokeColor) ? preview.strokeColor : null))) || null;
    let colorHex = '#10b981';
    if (rawFill && rawFill.length >= 3) {
      colorHex = `rgb(${Math.round(rawFill[0] * 255)},${Math.round(rawFill[1] * 255)},${Math.round(rawFill[2] * 255)})`;
    }
    row.style.setProperty('--feature-accent', colorHex);
    const typeMeta = this._resolveTypeMeta(item);
    const mgr = this.featureManager || (this.app && this.app.featureManager);

    // Left rail: Drag Grip + Custom 0px Checkbox
    const rail = document.createElement('div'); rail.className = 'feature-layer-rail';
    const dragHandle = document.createElement('button');
    dragHandle.type = 'button';
    dragHandle.className = 'feature-layer-drag-handle';
    dragHandle.title = 'Drag to reorder layer priority';
    dragHandle.setAttribute('aria-label', `Drag ${item.name} to reorder`);
    const gripIcon = document.createElement('i'); gripIcon.setAttribute('data-lucide', 'grip-vertical');
    dragHandle.appendChild(gripIcon);
    dragHandle.addEventListener('pointerdown', (e) => this._beginRowPointerDrag(e, item, row, true));
    row.addEventListener('pointerdown', (e) => this._beginRowPointerDrag(e, item, row, false));

    const checkWrap = document.createElement('label'); checkWrap.className = 'feature-layer-check-wrap';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'feature-layer-checkbox';
    checkbox.title = `Select ${item.name} for merge`;
    checkbox.setAttribute('aria-label', `Select ${item.name} for merge`);
    checkbox.checked = this._selectedIds.has(item.id);
    checkbox.addEventListener('change', (e) => {
      if (e.target.checked) this._selectedIds.add(item.id);
      else this._selectedIds.delete(item.id);
      row.classList.toggle('is-selected', e.target.checked);
      this._updateSelectionState(this.featureRegistry ? this.featureRegistry.list() : []);
    });
    checkWrap.appendChild(checkbox);
    rail.appendChild(dragHandle);
    rail.appendChild(checkWrap);

    // Main 2-tier column
    const main = document.createElement('div'); main.className = 'feature-layer-main';

    // Tier 1: Type Icon Badge + Stack Rank + Full Name + Sync Pill
    const top = document.createElement('div'); top.className = 'feature-layer-top';
    const typeBadge = document.createElement('span');
    typeBadge.className = 'feature-layer-type-badge';
    typeBadge.title = typeMeta.tag;
    const typeIcon = document.createElement('i'); typeIcon.setAttribute('data-lucide', typeMeta.icon);
    typeBadge.appendChild(typeIcon);

    const titleWrap = document.createElement('div'); titleWrap.className = 'feature-layer-title-wrap';
    const rankTag = document.createElement('span'); rankTag.className = 'feature-layer-rank';
    rankTag.textContent = String(rowIndex + 1).padStart(2, '0');
    rankTag.title = rowIndex === 0 ? 'Top-most layer (renders above all)' : `Stack slot #${rowIndex + 1}`;
    const name = document.createElement('div'); name.className = 'feature-layer-name'; name.textContent = item.name; name.title = item.name;
    name.addEventListener('dblclick', () => { if (mgr && typeof mgr.focusFeature === 'function') mgr.focusFeature(item.id); });
    titleWrap.appendChild(rankTag);
    titleWrap.appendChild(name);

    const syncPill = document.createElement('span');
    syncPill.className = 'feature-layer-sync-pill' + (item.hostPresent ? '' : ' preview-only');
    syncPill.textContent = item.hostPresent ? 'AE' : 'PRE';
    syncPill.title = item.hostPresent
      ? (item.previewAvailable ? 'Synced with After Effects' : 'Present in After Effects only')
      : 'Preview only — click Send to draw in AE';

    top.appendChild(typeBadge);
    top.appendChild(titleWrap);
    top.appendChild(syncPill);

    // Tier 2: Category Meta + Fill-Only Action Cluster
    const bottom = document.createElement('div'); bottom.className = 'feature-layer-bottom';
    const meta = document.createElement('div'); meta.className = 'feature-layer-meta';
    const swatch = document.createElement('span'); swatch.className = 'feature-layer-swatch'; swatch.style.backgroundColor = colorHex;
    const metaText = document.createElement('span'); metaText.textContent = typeMeta.tag;
    meta.appendChild(swatch);
    meta.appendChild(metaText);

    const actions = document.createElement('div'); actions.className = 'feature-layer-actions';

    // Quick precision ↑ / ↓ nudges
    if (totalRows > 1) {
      const moveUpBtn = this._button('chevron-up', 'Bring forward (place on top)');
      moveUpBtn.classList.add('feature-layer-nudge');
      moveUpBtn.dataset.action = 'move-up';
      moveUpBtn.disabled = rowIndex <= 0;
      moveUpBtn.addEventListener('click', () => {
        if (mgr && typeof mgr.moveFeatureOrder === 'function') {
          this._lastDroppedId = item.id;
          this._run(() => mgr.moveFeatureOrder(item.id, 'up'));
        }
      });
      const moveDownBtn = this._button('chevron-down', 'Send backward (place underneath)');
      moveDownBtn.classList.add('feature-layer-nudge');
      moveDownBtn.dataset.action = 'move-down';
      moveDownBtn.disabled = rowIndex >= totalRows - 1;
      moveDownBtn.addEventListener('click', () => {
        if (mgr && typeof mgr.moveFeatureOrder === 'function') {
          this._lastDroppedId = item.id;
          this._run(() => mgr.moveFeatureOrder(item.id, 'down'));
        }
      });
      actions.appendChild(moveUpBtn);
      actions.appendChild(moveDownBtn);
    }

    // Visibility toggle
    const visibility = this._button(item.visible ? 'eye' : 'eye-off', item.visible ? 'Hide layer' : 'Show layer');
    visibility.classList.add(item.visible ? 'feature-layer-vis-on' : 'muted');
    visibility.addEventListener('click', async () => this._run(() => this.app.featureManager.setVisibility(item.id, !item.visible)));
    actions.appendChild(visibility);

    // Focus
    const focus = this._button('crosshair', 'Focus in preview');
    focus.addEventListener('click', () => mgr.focusFeature(item.id));
    actions.appendChild(focus);

    // Per-Layer Theme Color Lock
    const isColorLocked = item.colorLocked === true;
    const lockBtn = this._button(
      isColorLocked ? 'lock' : 'unlock',
      isColorLocked
        ? 'Color locked — protected from active Theme Palette changes (click to unlock)'
        : 'Following active Theme Palette — click to lock custom color'
    );
    lockBtn.classList.add('feature-layer-color-lock');
    if (isColorLocked) lockBtn.classList.add('locked');
    lockBtn.addEventListener('click', () => {
      if (mgr && typeof mgr.setFeatureColorLock === 'function') {
        this._run(() => mgr.setFeatureColorLock(item.id, !isColorLocked));
      } else if (this.featureRegistry && typeof this.featureRegistry.setColorLocked === 'function') {
        this.featureRegistry.setColorLocked(item.id, !isColorLocked);
        const compCtx = this.app && this.app.systemContext && this.app.systemContext.comp;
        if (compCtx && typeof compCtx.scheduleMetadataSave === 'function') compCtx.scheduleMetadataSave();
      }
    });
    actions.appendChild(lockBtn);

    // Open in dedicated Feature Studio
    let editStudioBtn = null;
    const typeReg = this.app && this.app.featureTypeRegistry;
    const adapter = typeReg && typeof typeReg.get === 'function' ? typeReg.get(item.type) : null;
    if (adapter && typeof adapter.openEditor === 'function' && adapter.layersIcon) {
      editStudioBtn = this._button(adapter.layersIcon, adapter.layersTooltip || `Edit ${item.type}`);
      editStudioBtn.classList.add('feature-layer-studio');
      editStudioBtn.addEventListener('click', () => adapter.openEditor(item.id, this.app));
    } else if (item.type === 'geojson') {
      editStudioBtn = this._button('map', 'Open in GeoJSON Studio to edit regions');
      editStudioBtn.classList.add('feature-layer-studio');
      editStudioBtn.addEventListener('click', () => {
        if (this.app && this.app.toolbarController && typeof this.app.toolbarController.openGeoJSONStudioForFeature === 'function') {
          this.app.toolbarController.openGeoJSONStudioForFeature(item.id);
        }
      });
    } else if (item.type === 'route') {
      editStudioBtn = this._button('navigation', 'Open in Route Arc Studio to edit endpoints & arch');
      editStudioBtn.classList.add('feature-layer-studio');
      editStudioBtn.addEventListener('click', () => {
        if (this.app && this.app.toolbarController && typeof this.app.toolbarController.openRouteArcStudioForFeature === 'function') {
          this.app.toolbarController.openRouteArcStudioForFeature(item.id);
        }
      });
    } else if (item.type === 'path') {
      editStudioBtn = this._button('route', 'Open in Ground Path Studio to edit stops & vehicle');
      editStudioBtn.classList.add('feature-layer-studio');
      editStudioBtn.addEventListener('click', () => {
        if (this.app && this.app.toolbarController && typeof this.app.toolbarController.openPathStudioForFeature === 'function') {
          this.app.toolbarController.openPathStudioForFeature(item.id);
        }
      });
    }
    if (editStudioBtn) actions.appendChild(editStudioBtn);

    // Edit Style
    const canEditStyle = adapter ? adapter.canEditStyle !== false : item.type !== 'pin';
    if (canEditStyle) {
      const editStyle = this._button('sliders-horizontal', 'Edit style, label & reveal animation');
      editStyle.addEventListener('click', () => this._openStyleModal(item));
      actions.appendChild(editStyle);
    }

    // Duplicate layer (all feature types supported in LayersPanel)
    const duplicateBtn = this._button('copy', 'Duplicate layer (creates an independent copy)');
    duplicateBtn.classList.add('feature-layer-duplicate');
    duplicateBtn.dataset.action = 'duplicate';
    duplicateBtn.addEventListener('click', async () => {
      if (!mgr || typeof mgr.duplicateFeature !== 'function') return;
      duplicateBtn.disabled = true;
      try {
        let dup = null;
        await this._run(async () => { dup = await mgr.duplicateFeature(item.id); });
        if (dup && dup.id && this.listElement) {
          const dupRow = this.listElement.querySelector(`.feature-layer-row[data-feature-id="${dup.id}"]`);
          if (dupRow) dupRow.classList.add('is-dropped');
        }
      } finally {
        duplicateBtn.disabled = false;
      }
    });
    actions.appendChild(duplicateBtn);

    // Send to AE if preview-only
    if (!item.hostPresent && this.app.activeCompId) {
      const send = this._button('upload-cloud', 'Draw this preview map in After Effects');
      send.classList.add('feature-layer-send');
      send.addEventListener('click', async () => this._run(() => mgr.importPreviewToAE(item.id)));
      actions.appendChild(send);
    }

    // Delete
    const remove = this._button('trash-2', 'Delete from AE and OpenGeo');
    remove.classList.add('feature-layer-delete');
    remove.addEventListener('click', async () => {
      const confirmed = await this.app.dialog.confirm({
        title: 'Delete vector map',
        message: item.hostPresent
          ? `Delete “${item.name}” from the OpenGeo preview and After Effects composition?`
          : `Remove “${item.name}” from the OpenGeo preview?`,
        confirmLabel: 'Delete', cancelLabel: 'Keep map', danger: true
      });
      if (confirmed) await this._run(() => this.app.featureManager.deleteFeature(item.id));
    });
    actions.appendChild(remove);

    bottom.appendChild(meta);
    bottom.appendChild(actions);
    main.appendChild(top);
    main.appendChild(bottom);

    row.appendChild(rail);
    row.appendChild(main);
    return row;
  }

  _openMergeModal() {
    if (this._selectedIds.size < 2) {
      if (typeof globalEventBus !== 'undefined') {
        globalEventBus.emit('toast:show', { message: 'Select at least 2 vector maps to merge.', type: 'info' });
      }
      return;
    }
    if (!this.mergeModal) return;
    const items = this.featureRegistry ? this.featureRegistry.list() : [];
    const selectedItems = items.filter(it => this._selectedIds.has(it.id));

    if (this.mergeCountBadge) {
      this.mergeCountBadge.textContent = String(selectedItems.length);
    }

    // Populate chips
    if (this.mergeChipsContainer) {
      while (this.mergeChipsContainer.firstChild) {
        this.mergeChipsContainer.removeChild(this.mergeChipsContainer.firstChild);
      }
      selectedItems.forEach(item => {
        const chip = document.createElement('div');
        chip.className = 'merge-selected-chip';
        const dot = document.createElement('span');
        dot.className = 'chip-dot';
        const text = document.createElement('span');
        text.textContent = item.name;
        chip.appendChild(dot);
        chip.appendChild(text);
        this.mergeChipsContainer.appendChild(chip);
      });
    }

    // Default name
    if (this.mergeNameInput) {
      const names = selectedItems.map(it => it.name);
      this.mergeNameInput.value = `Merged: ${names.slice(0, 2).join(' + ')}${names.length > 2 ? ` (+${names.length - 2})` : ''}`;
    }

    // Color swatches synced to active Color Palette
    const palSvc = this.app && this.app.systemContext && this.app.systemContext.palette;
    const palSwatches = palSvc && typeof palSvc.getSwatches === 'function' ? palSvc.getSwatches() : null;
    const palTok = palSvc && typeof palSvc.getTokens === 'function' ? palSvc.getTokens() : {};
    if (Array.isArray(palSwatches) && palSwatches.length) {
      this._paletteColors = palSwatches.slice();
      this._selectedMergeColor = palTok.primary || palSwatches[0];
    }
    if (this.mergeColorPalette) {
      while (this.mergeColorPalette.firstChild) {
        this.mergeColorPalette.removeChild(this.mergeColorPalette.firstChild);
      }
      this._paletteColors.forEach(hex => {
        const swatch = document.createElement('button');
        swatch.type = 'button';
        swatch.className = 'geojson-palette-swatch' + (hex === this._selectedMergeColor ? ' active' : '');
        swatch.style.backgroundColor = hex;
        swatch.title = `Color ${hex}`;
        swatch.setAttribute('aria-label', `Color ${hex}`);
        swatch.addEventListener('click', () => {
          this._selectedMergeColor = hex;
          const allSwatches = this.mergeColorPalette.querySelectorAll('.geojson-palette-swatch');
          allSwatches.forEach(s => s.classList.remove('active'));
          swatch.classList.add('active');
        });
        this.mergeColorPalette.appendChild(swatch);
      });
    }

    this.mergeModal.style.display = 'flex';
    this.mergeModal.classList.add('visible');
    if (typeof lucide !== 'undefined') setTimeout(() => lucide.createIcons({ root: this.mergeModal }), 0);
  }

  _closeMergeModal() {
    if (this.mergeModal) {
      this.mergeModal.style.display = 'none';
      this.mergeModal.classList.remove('visible');
    }
  }

  async _executeMerge() {
    const selectedIds = Array.from(this._selectedIds);
    if (selectedIds.length < 2) return;
    const blocName = this.mergeNameInput && this.mergeNameInput.value.trim()
      ? this.mergeNameInput.value.trim()
      : 'Unified Bloc';
    const singleShape = this.mergeSingleShapeCheck ? this.mergeSingleShapeCheck.checked : true;
    const createLabels = this.mergeLabelsCheck ? this.mergeLabelsCheck.checked : true;
    const autoSimplify = this.mergeSimplifyCheck ? this.mergeSimplifyCheck.checked : true;
    const color = this._selectedMergeColor || '#10b981';

    if (this.mergeConfirmBtn) this.mergeConfirmBtn.disabled = true;
    if (this.mergeConfirmBtnText) this.mergeConfirmBtnText.textContent = 'Merging...';

    try {
      await this.app.featureManager.mergeFeaturesIntoBloc(selectedIds, {
        name: blocName,
        color,
        createLabels,
        autoSimplify,
        singleShape
      });
      this._closeMergeModal();
      this._selectedIds.clear();
      if (typeof globalEventBus !== 'undefined') {
        globalEventBus.emit('toast:show', {
          message: `Merged ${selectedIds.length} maps into "${blocName}" in AE (Original maps preserved).`,
          type: 'success'
        });
      }
    } catch (err) {
      if (typeof globalEventBus !== 'undefined') {
        globalEventBus.emit('toast:show', {
          message: `Merge failed: ${err.message}`,
          type: 'error'
        });
      }
    } finally {
      if (this.mergeConfirmBtn) this.mergeConfirmBtn.disabled = false;
      if (this.mergeConfirmBtnText) this.mergeConfirmBtnText.textContent = 'Merge & Draw in AE';
      if (this.featureRegistry) this.render(this.featureRegistry.list());
    }
  }

  highlightRow(id) {
    if (!this.listElement) return;
    const rows = this.listElement.querySelectorAll('.feature-layer-row');
    rows.forEach(r => {
      if (r.dataset.featureId === id) {
        r.style.background = 'rgba(56, 189, 248, 0.14)';
        if (typeof r.scrollIntoView === 'function') r.scrollIntoView({ block: 'nearest' });
      } else {
        r.style.background = '';
      }
    });
  }

  _rgbArrayToHex(arr, fallback) {
    if (!Array.isArray(arr) || arr.length < 3) return fallback;
    const toHex = v => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0');
    return `#${toHex(arr[0])}${toHex(arr[1])}${toHex(arr[2])}`;
  }

  _hexToRgbArray(hex) {
    const clean = String(hex || '#10b981').replace('#', '').trim();
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return [0.06, 0.72, 0.5, 1];
    return [
      parseInt(clean.slice(0, 2), 16) / 255,
      parseInt(clean.slice(2, 4), 16) / 255,
      parseInt(clean.slice(4, 6), 16) / 255,
      1.0
    ];
  }

  _openStyleModal(item) {
    if (!this.styleModal || !item) return;
    this._activeStyleFeatureId = item.id;
    const payload = item.previewPayload || {};
    const firstLayer = Array.isArray(payload.layers) && payload.layers[0] ? payload.layers[0] : {};
    if (this.styleLayerNameEl) this.styleLayerNameEl.textContent = item.name || item.id;
    if (this.styleFillColor) this.styleFillColor.value = this._rgbArrayToHex(firstLayer.fillColor || payload.fillColor, '#10b981');
    if (this.styleStrokeColor) this.styleStrokeColor.value = this._rgbArrayToHex(firstLayer.strokeColor || payload.strokeColor, '#ffffff');
    if (this.styleFillOpacity) this.styleFillOpacity.value = String(firstLayer.fillOpacity !== undefined ? firstLayer.fillOpacity : (payload.fillOpacity !== undefined ? payload.fillOpacity : 75));
    if (this.styleStrokeWidth) this.styleStrokeWidth.value = String(payload.strokeWidth !== undefined ? payload.strokeWidth : 2.5);
    if (this.styleStrokeAlign) this.styleStrokeAlign.value = payload.strokeAlign || 'center';
    if (this.styleStrokeJoin) this.styleStrokeJoin.value = payload.strokeJoin || 'round';
    if (this.styleStrokeCap) this.styleStrokeCap.value = payload.strokeCap || 'round';
    if (this.styleLineStyle) this.styleLineStyle.value = payload.lineStyle || 'solid';
    if (this.styleScaleStrokeZoom) this.styleScaleStrokeZoom.checked = payload.scaleStrokeWithZoom === true;
    if (this.styleAltitudeZ) this.styleAltitudeZ.value = String(payload.altitude !== undefined ? payload.altitude : 0);
    if (this.styleShowLabel) this.styleShowLabel.checked = payload.showLabel !== false;
    if (this.styleStandUpright) this.styleStandUpright.checked = payload.standUpright === true;
    if (this.styleAnimateReveal) this.styleAnimateReveal.checked = payload.animateReveal === true;
    if (this.styleRevealDuration) this.styleRevealDuration.value = String(payload.revealDuration !== undefined ? payload.revealDuration : 2);
    this.styleModal.style.display = 'flex';
    this.styleModal.classList.add('visible');
    if (typeof lucide !== 'undefined') setTimeout(() => lucide.createIcons({ root: this.styleModal }), 0);
  }

  _closeStyleModal() {
    if (this.styleModal) {
      this.styleModal.style.display = 'none';
      this.styleModal.classList.remove('visible');
    }
    this._activeStyleFeatureId = null;
  }

  async _executeStyleUpdate() {
    if (this._isSavingStyle || !this._activeStyleFeatureId || !this.app.featureManager) return;
    this._isSavingStyle = true;
    if (this.styleApplyBtn) this.styleApplyBtn.disabled = true;
    try {
      const id = this._activeStyleFeatureId;
      const clamp = (val, min, max, fb) => {
        const n = Number(val);
        return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fb;
      };
      const style = {
        fillColor: this._hexToRgbArray(this.styleFillColor ? this.styleFillColor.value : '#10b981'),
        fillOpacity: clamp(this.styleFillOpacity ? this.styleFillOpacity.value : 75, 0, 100, 75),
        strokeColor: this._hexToRgbArray(this.styleStrokeColor ? this.styleStrokeColor.value : '#ffffff'),
        strokeWidth: Math.round(clamp(this.styleStrokeWidth ? this.styleStrokeWidth.value : 2.5, 0, 24, 2.5) * 100) / 100,
        strokeAlign: this.styleStrokeAlign ? this.styleStrokeAlign.value : 'center',
        strokeJoin: this.styleStrokeJoin ? this.styleStrokeJoin.value : 'round',
        strokeCap: this.styleStrokeCap ? this.styleStrokeCap.value : 'round',
        lineStyle: this.styleLineStyle ? this.styleLineStyle.value : 'solid',
        scaleStrokeWithZoom: this.styleScaleStrokeZoom ? Boolean(this.styleScaleStrokeZoom.checked) : false,
        altitude: clamp(this.styleAltitudeZ ? this.styleAltitudeZ.value : 0, -5000, 5000, 0),
        showLabel: this.styleShowLabel ? this.styleShowLabel.checked : true,
        standUpright: this.styleStandUpright ? Boolean(this.styleStandUpright.checked) : false,
        animateReveal: this.styleAnimateReveal ? this.styleAnimateReveal.checked : false,
        revealDuration: clamp(this.styleRevealDuration ? this.styleRevealDuration.value : 2, 0.2, 30, 2)
      };
      // Smart Auto-Lock: if user picked custom fill/stroke colors different from active theme, protect layer automatically
      const palCtx = this.app && this.app.systemContext && this.app.systemContext.palette;
      const palT = palCtx && typeof palCtx.getTokens === 'function' ? palCtx.getTokens() : null;
      if (palT) {
        const pickedFill = String(this.styleFillColor ? this.styleFillColor.value : '').toLowerCase();
        const pickedStroke = String(this.styleStrokeColor ? this.styleStrokeColor.value : '').toLowerCase();
        const themeFill = String(palT.primary || '').toLowerCase();
        const themeStroke = String(palT.stroke || '').toLowerCase();
        if ((pickedFill && themeFill && pickedFill !== themeFill) || (pickedStroke && themeStroke && pickedStroke !== themeStroke)) {
          style.followTheme = false;
        }
      }
      const result = await this._run(() => this.app.featureManager.updateFeatureStyle(id, style));
      if (result === false) return;
      this._closeStyleModal();
      if (typeof globalEventBus !== 'undefined') {
        globalEventBus.emit('toast:show', { message: 'Vector style updated.', type: 'success', duration: 2200 });
      }
    } finally {
      this._isSavingStyle = false;
      if (this.styleApplyBtn) this.styleApplyBtn.disabled = false;
    }
  }

  _button(icon, title) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'feature-layer-action';
    button.title = title;
    button.setAttribute('aria-label', title);
    const element = document.createElement('i');
    element.setAttribute('data-lucide', icon);
    button.appendChild(element);
    return button;
  }

  async _run(callback) {
    try {
      const res = await callback();
      return res === false ? false : true;
    } catch (error) {
      if (typeof globalEventBus !== 'undefined') {
        globalEventBus.emit('toast:show', { message: error.message, type: 'error', duration: 6000 });
      }
      return false;
    }
  }
}

if (typeof LayersPanelInteractions !== 'undefined') Object.assign(LayersPanel.prototype, LayersPanelInteractions);

if (typeof module !== 'undefined' && module.exports) module.exports = LayersPanel;

if (typeof window !== 'undefined') window.LayersPanel = LayersPanel;
