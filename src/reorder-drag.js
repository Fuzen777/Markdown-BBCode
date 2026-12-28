// Pointer-based internal drags coexist with Tauri's native file-drop handler.
export function installReorderDrag(host, selector, locate, drop, options = {}) {
  const axis = options.axis === 'x' ? 'x' : 'y';
  const sameGroup = typeof options.sameGroup === 'function' ? options.sameGroup : null;
  const isChildRow = typeof options.isChildRow === 'function' ? options.isChildRow : null;
  const onDragStart = typeof options.onDragStart === 'function' ? options.onDragStart : null;
  const onDragEnd = typeof options.onDragEnd === 'function' ? options.onDragEnd : null;
  const onExternalMove = typeof options.onExternalMove === 'function' ? options.onExternalMove : null;
  const onExternalDrop = typeof options.onExternalDrop === 'function' ? options.onExternalDrop : null;
  const onExternalClear = typeof options.onExternalClear === 'function' ? options.onExternalClear : null;
  const ignoreSelector = typeof options.ignoreSelector === 'string' && options.ignoreSelector ? options.ignoreSelector : '';
  let gesture = null;
  let indicator = null;
  let skipClick = false;

  function clearIndicator() {
    if (indicator) delete indicator.dataset.dropPosition;
    indicator = null;
  }

  function clearDisplacement() {
    if (!gesture) return;
    host.classList.remove('reorder-dragging', 'reorder-displacing');
    gesture.row.classList.remove('reorder-source', 'reorder-source-hidden');
    for (const entry of gesture.snapshot) entry.row.style.transform = '';
    gesture.ghost?.remove();
    gesture.ghost = null;
  }

  function cancel() {
    const wasDragging = Boolean(gesture?.dragging);
    if (gesture) {
      try {
        if (gesture.row?.hasPointerCapture?.(gesture.id)) gesture.row.releasePointerCapture(gesture.id);
      } catch { /* Synthetic pointers may not hold native capture. */ }
    }
    clearIndicator();
    clearDisplacement();
    onExternalClear?.();
    gesture = null;
    if (wasDragging) onDragEnd?.();
  }

  function createSnapshot(source) {
    const rows = [...host.querySelectorAll(selector)];
    const snapshot = rows.map(row => ({ row, rect: row.getBoundingClientRect() }));
    const siblings = (sameGroup
      ? snapshot.filter(entry => sameGroup(source, entry.row))
      : snapshot).map(entry => {
      const startSnapIdx = snapshot.indexOf(entry);
      const blockRows = [entry.row];
      let endRect = entry.rect;
      if (isChildRow && startSnapIdx >= 0) {
        for (let idx = startSnapIdx + 1; idx < snapshot.length; idx++) {
          const candidate = snapshot[idx];
          if (!isChildRow(entry.row, candidate.row)) break;
          blockRows.push(candidate.row);
          endRect = candidate.rect;
        }
      }
      return { ...entry, blockRows, endRect };
    });
    const sourceEntry = siblings.find(entry => entry.row === source) || snapshot.find(entry => entry.row === source);
    let gap = 0;
    if (siblings.length >= 2) {
      const firstEnd = siblings[0].endRect;
      gap = axis === 'x'
        ? Math.max(0, siblings[1].rect.left - firstEnd.right)
        : Math.max(0, siblings[1].rect.top - firstEnd.bottom);
    }
    const baseSpan = axis === 'x'
      ? ((sourceEntry?.endRect?.right ?? sourceEntry?.rect.right ?? 0) - (sourceEntry?.rect.left ?? 0))
      : ((sourceEntry?.endRect?.bottom ?? sourceEntry?.rect.bottom ?? 0) - (sourceEntry?.rect.top ?? 0));
    return {
      snapshot,
      siblings,
      sourceIndex: siblings.findIndex(entry => entry.row === source),
      stepSpan: Math.round(baseSpan + gap),
      sourceRect: sourceEntry?.rect || source.getBoundingClientRect(),
    };
  }

  function buildGhost(source, rect) {
    const ghost = source.cloneNode(true);
    for (const element of ghost.querySelectorAll('[id]')) element.removeAttribute('id');
    ghost.classList.remove('reorder-source', 'reorder-source-hidden');
    ghost.classList.add('reorder-drag-ghost');
    ghost.style.left = `${Math.round(rect.left)}px`;
    ghost.style.top = `${Math.round(rect.top)}px`;
    ghost.style.width = `${Math.round(rect.width)}px`;
    ghost.style.height = `${Math.round(rect.height)}px`;
    document.body.append(ghost);
    return ghost;
  }

  function startDragging() {
    gesture.dragging = true;
    try { gesture.row.setPointerCapture?.(gesture.id); } catch { /* Synthetic pointers may not be capturable. */ }
    Object.assign(gesture, createSnapshot(gesture.row));
    gesture.ghost = buildGhost(gesture.row, gesture.sourceRect);
    host.classList.add('reorder-dragging');
    gesture.row.classList.add('reorder-source');
    onDragStart?.(gesture.row);
  }

  function snapshotHit(event) {
    if (!gesture?.snapshot.length) return null;
    for (const entry of gesture.snapshot) {
      const { rect } = entry;
      if (event.clientX >= rect.left - 2 && event.clientX <= rect.right + 2 && event.clientY >= rect.top - 2 && event.clientY <= rect.bottom + 2) {
        return entry;
      }
    }
    return null;
  }

  function destination(event) {
    if (axis === 'x' && gesture?.siblings.length && gesture.sourceRect) {
      const { left, top, bottom, width } = gesture.sourceRect;
      if (event.clientY < top - 48 || event.clientY > bottom + 48) return null;
      const dx = event.clientX - gesture.x;
      const ghostLeft = left + dx;
      const ghostRight = ghostLeft + width;
      if (dx > 0) {
        for (let i = gesture.siblings.length - 1; i > gesture.sourceIndex; i--) {
          const candidate = gesture.siblings[i];
          const mid = (candidate.rect.left + candidate.rect.right) / 2;
          if (ghostRight > mid) {
            return locate(gesture.row, candidate.row, event, candidate.rect) ? { row: candidate.row, position: 'right' } : null;
          }
        }
      } else if (dx < 0) {
        for (let i = 0; i < gesture.sourceIndex; i++) {
          const candidate = gesture.siblings[i];
          const mid = (candidate.rect.left + candidate.rect.right) / 2;
          if (ghostLeft < mid) {
            return locate(gesture.row, candidate.row, event, candidate.rect) ? { row: candidate.row, position: 'left' } : null;
          }
        }
      }
      return null;
    }
    const hit = snapshotHit(event);
    if (hit && hit.row !== gesture.row) return locate(gesture.row, hit.row, event, hit.rect);
    if (!hit) {
      const row = document.elementFromPoint(event.clientX, event.clientY)?.closest(selector);
      if (row && host.contains(row) && row !== gesture.row) return locate(gesture.row, row, event, row.getBoundingClientRect());
    }
    return null;
  }

  function updateDisplacement(target) {
    for (const entry of gesture.snapshot) entry.row.style.transform = '';
    gesture.row.classList.remove('reorder-source-hidden');
    if (!target) {
      host.classList.remove('reorder-displacing');
      return;
    }
    if (target.position === 'inside' || gesture.sourceIndex < 0) {
      host.classList.remove('reorder-displacing');
      gesture.row.classList.add('reorder-source-hidden');
      return;
    }
    const targetIndex = gesture.siblings.findIndex(entry => entry.row === target.row);
    if (targetIndex < 0 || !gesture.stepSpan) {
      host.classList.remove('reorder-displacing');
      gesture.row.classList.add('reorder-source-hidden');
      return;
    }
    const after = target.position === 'after' || target.position === 'right';
    const insertSlot = targetIndex + (after ? 1 : 0);
    const src = gesture.sourceIndex;
    if (insertSlot === src || insertSlot === src + 1) {
      host.classList.remove('reorder-displacing');
      return;
    }
    host.classList.add('reorder-displacing');
    const prop = axis === 'x' ? 'translateX' : 'translateY';
    const setBlockTransform = (entry, value) => {
      for (const blockRow of entry.blockRows || [entry.row]) blockRow.style.transform = value;
    };
    const srcEntry = gesture.siblings[src];
    if (src < insertSlot) {
      for (let index = src + 1; index < insertSlot; index++) {
        setBlockTransform(gesture.siblings[index], `${prop}(-${gesture.stepSpan}px)`);
      }
      const lastMoved = gesture.siblings[insertSlot - 1];
      const delta = Math.round(axis === 'x' ? lastMoved.endRect.right - srcEntry.endRect.right : lastMoved.endRect.bottom - srcEntry.endRect.bottom);
      setBlockTransform(srcEntry, `${prop}(${delta}px)`);
    } else {
      for (let index = insertSlot; index < src; index++) {
        setBlockTransform(gesture.siblings[index], `${prop}(${gesture.stepSpan}px)`);
      }
      const firstMoved = gesture.siblings[insertSlot];
      const delta = Math.round(axis === 'x' ? firstMoved.rect.left - srcEntry.rect.left : firstMoved.rect.top - srcEntry.rect.top);
      setBlockTransform(srcEntry, `${prop}(${delta}px)`);
    }
  }

  host.addEventListener('pointerdown', event => {
    skipClick = false;
    const row = event.target.closest(selector);
    if (event.button !== 0 || !row || event.target.closest('input, .close-tab') || (ignoreSelector && event.target.closest(ignoreSelector))) return;
    gesture = { row, id: event.pointerId, x: event.clientX, y: event.clientY, dragging: false, snapshot: [], siblings: [], sourceIndex: -1, stepSpan: 0, sourceRect: null, ghost: null };
  });

  document.addEventListener('pointermove', event => {
    if (!gesture || event.pointerId !== gesture.id) return;
    if (!gesture.row.isConnected) { cancel(); return; }
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (!gesture.dragging) {
      if (Math.hypot(dx, dy) < 5) return;
      startDragging();
    }
    if (gesture.ghost) {
      const ghostX = axis === 'x' ? dx : Math.round(dx * 0.2);
      const ghostY = axis === 'x' ? (onExternalMove && Math.abs(dy) > 40 ? dy : 0) : dy;
      gesture.ghost.style.transform = `translate3d(${Math.round(ghostX)}px, ${Math.round(ghostY)}px, 0)`;
    }
    clearIndicator();
    const target = destination(event);
    updateDisplacement(target);
    if (target) {
      onExternalClear?.();
      indicator = target.row;
      indicator.dataset.dropPosition = target.position;
    } else if (onExternalMove) {
      onExternalMove(gesture.row, event);
    }
  });

  document.addEventListener('pointerup', event => {
    if (!gesture || event.pointerId !== gesture.id) return;
    const wasDragging = gesture.dragging;
    const target = wasDragging && destination(event);
    const source = gesture.row;
    skipClick = wasDragging;
    cancel();
    if (skipClick) setTimeout(() => { skipClick = false; }, 0);
    if (target) drop(source, target);
    else if (wasDragging && onExternalDrop) onExternalDrop(source, event);
  });

  host.addEventListener('click', event => {
    if (skipClick) { skipClick = false; event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);

  document.addEventListener('pointercancel', event => { if (gesture && event.pointerId === gesture.id) cancel(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && gesture) { skipClick = gesture.dragging; cancel(); } });
  window.addEventListener('blur', cancel);
}
