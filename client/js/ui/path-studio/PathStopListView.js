/**
 * OpenGeo — PathStopListView
 *
 * Pure DOM builder (zero innerHTML) for the interactive Stops & Checkpoints
 * timeline inside Ground Path Studio.
 * Supports smooth per-node Point Type switching (Via / Pass / Stop) and
 * Marker Shape customization (Circle, Square, Location Pin, Diamond, Pulse, Target).
 */
(function () {
  'use strict';

  const MARKER_SHAPES = [
    { value: 'circle', label: 'Circle' },
    { value: 'square', label: 'Square' },
    { value: 'location', label: 'Location Pin' },
    { value: 'diamond', label: 'Diamond' },
    { value: 'pulse', label: 'Pulse' },
    { value: 'target', label: 'Target' }
  ];

  function normalizeShapeValue(raw) {
    const s = String(raw || '').toLowerCase();
    if (s === 'dot-ring' || s === 'ring' || !s) return 'circle';
    return MARKER_SHAPES.some(m => m.value === s) ? s : 'circle';
  }

  function resolvePointType(node, isEndpoint) {
    if (isEndpoint) return 'stop';
    const raw = String((node && node.pointType) || '').toLowerCase();
    if (raw === 'via' || raw === 'pass' || raw === 'stop') return raw;
    if (node && node.isStop) return (Number(node.pauseSec) || 0) > 0 ? 'stop' : 'pass';
    return 'via';
  }

  class PathStopListView {
    constructor(containerEl, callbacks) {
      this.container = containerEl || null;
      this.callbacks = callbacks || {};
    }

    setContainer(containerEl) {
      this.container = containerEl || null;
    }

    render(nodes, selectedIndex, geometry) {
      const container = this.container;
      if (!container || typeof document === 'undefined') return;
      while (container.firstChild) container.removeChild(container.firstChild);

      const list = Array.isArray(nodes) ? nodes : [];
      if (!list.length) {
        const empty = document.createElement('div');
        empty.className = 'path-stop-meta';
        empty.textContent = 'Click on the map to add Start & End points.';
        container.appendChild(empty);
        return;
      }

      const stopPctByNodeIdx = new Map();
      const stopKmByNodeIdx = new Map();
      if (geometry && Array.isArray(geometry.stops)) {
        for (let i = 0; i < geometry.stops.length; i++) {
          const st = geometry.stops[i];
          if (Number.isInteger(st.nodeIndex)) {
            stopPctByNodeIdx.set(st.nodeIndex, st.pct);
            stopKmByNodeIdx.set(st.nodeIndex, st.cumKm);
          }
        }
      }

      const visibleIndices = [];
      for (let i = 0; i < list.length; i++) {
        const isEnd = i === 0 || i === list.length - 1;
        if (isEnd || list[i].isStop || i === selectedIndex || list.length <= 16) {
          visibleIndices.push(i);
        }
      }

      const hiddenViaCount = list.length - visibleIndices.length;

      for (let k = 0; k < visibleIndices.length; k++) {
        const idx = visibleIndices[k];
        const node = list[idx];
        const isFirst = idx === 0;
        const isLast = idx === list.length - 1;
        const isEndpoint = isFirst || isLast;
        const pType = resolvePointType(node, isEndpoint);
        const role = isFirst ? 'start' : (isLast ? 'end' : pType);

        const card = document.createElement('div');
        card.className = `path-stop-card role-${role}${idx === selectedIndex ? ' selected' : ''}`;
        card.dataset.nodeIndex = String(idx);

        // Top row: badge + quick order/focus/delete actions
        const topRow = document.createElement('div');
        topRow.className = 'path-stop-row-top';

        const badge = document.createElement('span');
        badge.className = 'path-stop-badge';
        const dot = document.createElement('span');
        dot.className = 'path-stop-badge-dot';
        dot.style.background = node.color || (isFirst ? '#10b981' : (isLast ? '#f59e0b' : (pType === 'via' ? '#94a3b8' : '#38bdf8')));
        badge.appendChild(dot);

        const roleLabel = document.createElement('span');
        roleLabel.textContent = isFirst
          ? 'Start (A)'
          : (isLast ? 'End (B)' : (pType === 'stop' ? `Stop #${idx}` : (pType === 'pass' ? `Pass #${idx}` : `Via #${idx}`)));
        badge.appendChild(roleLabel);
        topRow.appendChild(badge);

        const actions = document.createElement('div');
        actions.className = 'path-stop-card-actions';

        const upBtn = document.createElement('button');
        upBtn.type = 'button';
        upBtn.className = 'path-stop-icon-btn';
        upBtn.title = 'Move node earlier along path';
        upBtn.textContent = '↑';
        upBtn.disabled = idx === 0;
        upBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (this.callbacks.onMoveNode) this.callbacks.onMoveNode(idx, -1);
        });
        actions.appendChild(upBtn);

        const downBtn = document.createElement('button');
        downBtn.type = 'button';
        downBtn.className = 'path-stop-icon-btn';
        downBtn.title = 'Move node later along path';
        downBtn.textContent = '↓';
        downBtn.disabled = idx === list.length - 1;
        downBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (this.callbacks.onMoveNode) this.callbacks.onMoveNode(idx, 1);
        });
        actions.appendChild(downBtn);

        const focusBtn = document.createElement('button');
        focusBtn.type = 'button';
        focusBtn.className = 'path-stop-icon-btn';
        focusBtn.title = 'Center map on this point';
        focusBtn.textContent = '◎';
        focusBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (this.callbacks.onFocusNode) this.callbacks.onFocusNode(idx);
        });
        actions.appendChild(focusBtn);

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'path-stop-icon-btn danger';
        delBtn.title = 'Remove this node from path';
        delBtn.textContent = '×';
        delBtn.disabled = list.length <= 2;
        delBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (this.callbacks.onDeleteNode) this.callbacks.onDeleteNode(idx);
        });
        actions.appendChild(delBtn);

        topRow.appendChild(actions);
        card.appendChild(topRow);

        // Smooth 3-way Point Type switcher for intermediate nodes: Via | Pass | Stop
        if (!isEndpoint) {
          const typeBar = document.createElement('div');
          typeBar.className = 'path-type-pills';
          const types = [
            { id: 'via', label: 'Via', tip: 'Silent curve bend only (no marker or label)' },
            { id: 'pass', label: 'Pass', tip: 'Labeled pass-through marker (vehicle drives right past)' },
            { id: 'stop', label: 'Stop', tip: 'Stop checkpoint with marker, label and dwell pause' }
          ];
          for (let t = 0; t < types.length; t++) {
            const item = types[t];
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `path-type-pill${pType === item.id ? ` active type-${item.id}` : ''}`;
            btn.title = item.tip;
            btn.textContent = item.label;
            btn.addEventListener('click', (e) => {
              e.stopPropagation();
              if (this.callbacks.onSetPointType) this.callbacks.onSetPointType(idx, item.id);
            });
            typeBar.appendChild(btn);
          }
          card.appendChild(typeBar);
        }

        // Visible point editing rows (Endpoints, Pass-through, and Stop)
        if (isEndpoint || pType !== 'via') {
          const showPause = !isEndpoint && pType === 'stop';
          const editRow = document.createElement('div');
          editRow.className = showPause ? 'path-stop-row-edit' : 'path-stop-row-edit no-pause';

          const colorInput = document.createElement('input');
          colorInput.type = 'color';
          colorInput.className = 'og-studio-color-input';
          colorInput.value = node.color || (isFirst ? '#10b981' : (isLast ? '#f59e0b' : '#38bdf8'));
          colorInput.title = 'Point marker and label accent color';
          colorInput.addEventListener('click', e => e.stopPropagation());
          colorInput.addEventListener('input', () => {
            if (this.callbacks.onUpdateNode) this.callbacks.onUpdateNode(idx, { color: colorInput.value });
          });
          editRow.appendChild(colorInput);

          const nameInput = document.createElement('input');
          nameInput.type = 'text';
          nameInput.className = 'og-studio-input';
          nameInput.maxLength = 60;
          nameInput.value = node.name || '';
          nameInput.placeholder = isFirst ? 'Start name' : (isLast ? 'Destination name' : (pType === 'pass' ? `Waypoint ${idx}` : `Stop ${idx}`));
          nameInput.addEventListener('click', e => e.stopPropagation());
          nameInput.addEventListener('input', () => {
            if (this.callbacks.onUpdateNode) this.callbacks.onUpdateNode(idx, { name: nameInput.value });
          });
          editRow.appendChild(nameInput);

          if (showPause) {
            const pauseInput = document.createElement('input');
            pauseInput.type = 'number';
            pauseInput.className = 'path-stop-pause-input';
            pauseInput.min = '0';
            pauseInput.max = '15';
            pauseInput.step = '0.2';
            pauseInput.value = String(Number(node.pauseSec) || 0);
            pauseInput.title = 'Dwell pause duration in seconds when vehicle arrives at this stop';
            pauseInput.addEventListener('click', e => e.stopPropagation());
            pauseInput.addEventListener('input', () => {
              const v = Math.max(0, Math.min(15, Number(pauseInput.value) || 0));
              if (this.callbacks.onUpdateNode) this.callbacks.onUpdateNode(idx, { pauseSec: v });
            });
            editRow.appendChild(pauseInput);
          }

          card.appendChild(editRow);

          // Marker Shape + Size + Show Marker/Label row
          const shapeRow = document.createElement('div');
          shapeRow.className = 'path-stop-shape-row';

          const shapeSelect = document.createElement('select');
          shapeSelect.className = 'og-studio-select path-shape-select';
          shapeSelect.title = 'Point marker shape (Circle, Square, Location Pin, Diamond, Pulse, Target)';
          const curShape = normalizeShapeValue(node.discStyle || (isLast ? 'location' : 'circle'));
          for (let s = 0; s < MARKER_SHAPES.length; s++) {
            const opt = document.createElement('option');
            opt.value = MARKER_SHAPES[s].value;
            opt.textContent = MARKER_SHAPES[s].label;
            if (MARKER_SHAPES[s].value === curShape) opt.selected = true;
            shapeSelect.appendChild(opt);
          }
          shapeSelect.addEventListener('click', e => e.stopPropagation());
          shapeSelect.addEventListener('change', () => {
            if (this.callbacks.onUpdateNode) this.callbacks.onUpdateNode(idx, { discStyle: shapeSelect.value });
          });
          shapeRow.appendChild(shapeSelect);

          const sizeInput = document.createElement('input');
          sizeInput.type = 'number';
          sizeInput.className = 'path-stop-size-input';
          sizeInput.min = '6';
          sizeInput.max = '64';
          sizeInput.step = '2';
          sizeInput.value = String(Number(node.discSize) || 18);
          sizeInput.title = 'Point marker size (px)';
          sizeInput.addEventListener('click', e => e.stopPropagation());
          sizeInput.addEventListener('input', () => {
            const v = Math.max(6, Math.min(64, Number(sizeInput.value) || 18));
            if (this.callbacks.onUpdateNode) this.callbacks.onUpdateNode(idx, { discSize: v });
          });
          shapeRow.appendChild(sizeInput);

          const makeToggle = (checked, label, tip, field) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `path-mini-toggle${checked ? ' active' : ''}`;
            btn.title = tip;
            btn.textContent = label;
            btn.addEventListener('click', (e) => {
              e.stopPropagation();
              if (this.callbacks.onUpdateNode) {
                const patch = {};
                patch[field] = !checked;
                this.callbacks.onUpdateNode(idx, patch, { rebuildList: true });
              }
            });
            return btn;
          };

          shapeRow.appendChild(makeToggle(node.showDisc !== false, 'Icon', 'Show or hide point marker shape', 'showDisc'));
          shapeRow.appendChild(makeToggle(node.showLabel !== false, 'Lbl', 'Show or hide point callout label', 'showLabel'));
          card.appendChild(shapeRow);
        }

        // Meta row: coords + cumulative distance/percent
        const metaRow = document.createElement('div');
        metaRow.className = 'path-stop-meta';
        const coordSpan = document.createElement('span');
        coordSpan.textContent = `${Number(node.lat).toFixed(3)}, ${Number(node.lng).toFixed(3)}`;
        metaRow.appendChild(coordSpan);

        const pctSpan = document.createElement('span');
        if (stopPctByNodeIdx.has(idx)) {
          const pct = Math.round(stopPctByNodeIdx.get(idx) * 100);
          const km = Math.round(stopKmByNodeIdx.get(idx) || 0);
          const tag = (!isEndpoint && pType === 'stop' && (Number(node.pauseSec) || 0) > 0) ? ` • ${node.pauseSec}s` : '';
          pctSpan.textContent = `${km.toLocaleString()} km (${pct}%)${tag}`;
        } else {
          pctSpan.textContent = 'via bend';
        }
        metaRow.appendChild(pctSpan);
        card.appendChild(metaRow);

        card.addEventListener('click', () => {
          if (this.callbacks.onSelectNode) this.callbacks.onSelectNode(idx);
        });

        container.appendChild(card);
      }

      if (hiddenViaCount > 0) {
        const note = document.createElement('div');
        note.className = 'path-stop-meta';
        note.style.padding = '2px 4px';
        note.textContent = `+ ${hiddenViaCount} intermediate road vertices (editable on map)`;
        container.appendChild(note);
      }
    }

    dispose() {
      if (this.container) {
        while (this.container.firstChild) {
          this.container.removeChild(this.container.firstChild);
        }
        this.container = null;
      }
      this.callbacks = {};
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = PathStopListView;
  }
  if (typeof window !== 'undefined') {
    window.PathStopListView = PathStopListView;
  }
})();
