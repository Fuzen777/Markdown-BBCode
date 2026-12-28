// ==> Section 1 - Shared Side-Edge Image Resize Handles & Width Badge <==
import { computeSnappedWidth, MIN_IMAGE_WIDTH } from './image-resize-model.js';

/**
 * Creates left/right vertical pill resize handles + live floating width badge shared by Visual and Hybrid.
 */
export function createImageResizeHandles({ onHoverEnter, onHoverLeave, getTarget, onCommit }) {
  const leftHandle = document.createElement('div');
  leftHandle.className = 'image-resize-handle image-resize-handle-left';
  leftHandle.setAttribute('role', 'separator');
  leftHandle.setAttribute('aria-orientation', 'vertical');
  leftHandle.setAttribute('aria-label', 'Resize Image Left Edge');
  leftHandle.hidden = true;

  const rightHandle = document.createElement('div');
  rightHandle.className = 'image-resize-handle image-resize-handle-right';
  rightHandle.setAttribute('role', 'separator');
  rightHandle.setAttribute('aria-orientation', 'vertical');
  rightHandle.setAttribute('aria-label', 'Resize Image Right Edge');
  rightHandle.hidden = true;

  const badge = document.createElement('div');
  badge.className = 'image-resize-badge';
  badge.hidden = true;

  document.body.append(leftHandle, rightHandle, badge);

  let drag = null;

  const positionHandles = rect => {
    const height = Math.max(24, Math.min(44, Math.round(rect.height * 0.42)));
    const top = Math.round(rect.top + (rect.height - height) / 2);
    leftHandle.style.height = `${height}px`;
    rightHandle.style.height = `${height}px`;
    leftHandle.style.top = `${top}px`;
    rightHandle.style.top = `${top}px`;
    leftHandle.style.left = `${Math.round(rect.left + 4)}px`;
    rightHandle.style.left = `${Math.round(rect.right - 10)}px`;
  };

  const positionBadge = (rect, width, snappedPercent) => {
    badge.textContent = snappedPercent ? `${width} px · ${snappedPercent}%` : `${width} px`;
    badge.hidden = false;
    const badgeWidth = badge.offsetWidth || 84;
    const left = Math.max(8, Math.min(window.innerWidth - badgeWidth - 8, rect.left + rect.width / 2 - badgeWidth / 2));
    const top = Math.max(8, rect.bottom - 34);
    badge.style.left = `${Math.round(left)}px`;
    badge.style.top = `${Math.round(top)}px`;
  };

  const show = (rect, editable) => {
    if (!editable || rect.width < 40 || rect.height < 28) {
      if (!drag) {
        leftHandle.hidden = true;
        rightHandle.hidden = true;
      }
      return;
    }
    positionHandles(rect);
    leftHandle.hidden = false;
    rightHandle.hidden = false;
  };

  const hide = () => {
    if (drag) return;
    leftHandle.hidden = true;
    rightHandle.hidden = true;
    badge.hidden = true;
  };

  const contains = target => leftHandle.contains(target) || rightHandle.contains(target);
  const isDragging = () => Boolean(drag);

  const onMove = event => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const dx = event.clientX - drag.startX;
    const sign = drag.side === 'left' ? -1 : 1;
    const multiplier = drag.centered ? 2 : 1;
    const rawWidth = drag.startWidth + dx * sign * multiplier;
    const { width, snappedPercent } = computeSnappedWidth(rawWidth, drag.columnWidth, { shiftKey: event.shiftKey });
    drag.currentWidth = width;
    drag.img.style.width = `${width}px`;
    const rect = drag.img.getBoundingClientRect();
    positionHandles(rect);
    positionBadge(rect, width, snappedPercent);
  };

  const onUp = event => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const finished = drag;
    drag = null;
    leftHandle.classList.remove('dragging');
    rightHandle.classList.remove('dragging');
    badge.hidden = true;
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', onUp);
    try {
      if (finished.handle.hasPointerCapture?.(finished.pointerId)) {
        finished.handle.releasePointerCapture(finished.pointerId);
      }
    } catch { /* ignore */ }
    if (Math.abs(finished.currentWidth - finished.startWidth) >= 1) {
      onCommit?.(finished.meta, finished.currentWidth);
    }
  };

  const startDrag = (side, handle) => event => {
    if (event.button !== 0) return;
    const target = getTarget?.();
    if (!target?.img?.isConnected || !target.editable) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = target.img.getBoundingClientRect();
    const columnWidth = Math.max(MIN_IMAGE_WIDTH, Math.round(target.columnWidth || rect.width));
    drag = {
      side,
      handle,
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: Math.round(rect.width),
      currentWidth: Math.round(rect.width),
      columnWidth,
      centered: Boolean(target.centered),
      img: target.img,
      meta: target.meta,
    };
    handle.classList.add('dragging');
    try { handle.setPointerCapture?.(event.pointerId); } catch { /* ignore */ }
    positionBadge(rect, drag.currentWidth, null);
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onUp);
  };

  leftHandle.addEventListener('pointerdown', startDrag('left', leftHandle));
  rightHandle.addEventListener('pointerdown', startDrag('right', rightHandle));
  leftHandle.addEventListener('pointerenter', () => onHoverEnter?.());
  rightHandle.addEventListener('pointerenter', () => onHoverEnter?.());
  leftHandle.addEventListener('pointerleave', () => { if (!drag) onHoverLeave?.(); });
  rightHandle.addEventListener('pointerleave', () => { if (!drag) onHoverLeave?.(); });

  const destroy = () => {
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', onUp);
    leftHandle.remove();
    rightHandle.remove();
    badge.remove();
  };

  return { show, hide, contains, isDragging, destroy };
}
