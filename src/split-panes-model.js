// ==> Section 1 - Pure 2-Pane Split Editor State Model (Node-safe) <==
export const MIN_SPLIT_RATIO = 0.3;
export const MAX_SPLIT_RATIO = 0.7;
export const DEFAULT_SPLIT_RATIO = 0.5;
const VALID_MODES = new Set(['visual', 'hybrid', 'source']);

export function clampSplitRatio(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_SPLIT_RATIO;
  return Math.min(MAX_SPLIT_RATIO, Math.max(MIN_SPLIT_RATIO, num));
}

export function otherPaneSide(side) {
  return side === 'right' ? 'left' : 'right';
}

export function complementarySplitMode(mode) {
  return mode === 'source' ? 'visual' : 'source';
}

export function defaultSplitState() {
  return {
    enabled: false,
    ratio: DEFAULT_SPLIT_RATIO,
    activePane: 'left',
    syncScroll: true,
    panes: {
      left: { tabIds: [], activeId: null, modes: {} },
      right: { tabIds: [], activeId: null, modes: {} },
    },
  };
}

function dedupeIds(list, openSet) {
  const out = [];
  const seen = new Set();
  if (!Array.isArray(list)) return out;
  for (const id of list) {
    if (typeof id !== 'string' || !openSet.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function cleanModes(rawModes, validIds) {
  const allowed = new Set(validIds);
  const out = {};
  if (!rawModes || typeof rawModes !== 'object') return out;
  for (const [id, mode] of Object.entries(rawModes)) {
    if (allowed.has(id) && VALID_MODES.has(mode)) out[id] = mode;
  }
  return out;
}

function clonePane(pane) {
  return {
    tabIds: [...(pane?.tabIds || [])],
    activeId: pane?.activeId ?? null,
    modes: { ...(pane?.modes || {}) },
  };
}

function cloneState(state) {
  return {
    enabled: Boolean(state?.enabled),
    ratio: clampSplitRatio(state?.ratio),
    activePane: state?.activePane === 'right' ? 'right' : 'left',
    syncScroll: state?.syncScroll !== false,
    panes: {
      left: clonePane(state?.panes?.left),
      right: clonePane(state?.panes?.right),
    },
  };
}

function pickFallbackActive(remainingIds, fallbackOrder = []) {
  if (!remainingIds.length) return null;
  const remainingSet = new Set(remainingIds);
  for (let i = fallbackOrder.length - 1; i >= 0; i--) {
    const id = fallbackOrder[i];
    if (remainingSet.has(id)) return id;
  }
  return remainingIds[0];
}

export function normalizeSplitState(raw, documents = []) {
  const openDocs = (Array.isArray(documents) ? documents : []).filter(doc => doc?.open && typeof doc.id === 'string');
  const openIds = new Set(openDocs.map(doc => doc.id));

  let leftIds = dedupeIds(raw?.panes?.left?.tabIds, openIds);
  const rightIds = dedupeIds(raw?.panes?.right?.tabIds, openIds);
  const placed = new Set([...leftIds, ...rightIds]);
  for (const doc of openDocs) {
    if (!placed.has(doc.id)) {
      leftIds.push(doc.id);
      placed.add(doc.id);
    }
  }

  let enabled = Boolean(raw?.enabled);
  const leftModes = cleanModes(raw?.panes?.left?.modes, leftIds);
  const rightModes = cleanModes(raw?.panes?.right?.modes, rightIds);
  let leftActive = leftIds.includes(raw?.panes?.left?.activeId) ? raw.panes.left.activeId : (leftIds[0] || null);
  let rightActive = rightIds.includes(raw?.panes?.right?.activeId) ? raw.panes.right.activeId : (rightIds[0] || null);
  let activePane = enabled && raw?.activePane === 'right' ? 'right' : 'left';

  if (enabled && (!leftIds.length || !rightIds.length)) {
    const survivingSide = leftIds.length ? 'left' : 'right';
    const survivingIds = leftIds.length ? leftIds : rightIds;
    const survivingModes = survivingSide === 'left' ? leftModes : rightModes;
    const survivingActive = survivingSide === 'left' ? leftActive : rightActive;
    return {
      enabled: false,
      ratio: clampSplitRatio(raw?.ratio),
      activePane: 'left',
      syncScroll: raw?.syncScroll !== false,
      panes: {
        left: {
          tabIds: survivingIds,
          activeId: survivingActive && survivingIds.includes(survivingActive) ? survivingActive : (survivingIds[0] || null),
          modes: survivingModes,
        },
        right: { tabIds: [], activeId: null, modes: {} },
      },
    };
  }

  if (!enabled) {
    const merged = [...leftIds];
    const seen = new Set(merged);
    for (const id of rightIds) {
      if (!seen.has(id)) {
        merged.push(id);
        seen.add(id);
      }
    }
    const mergedModes = { ...rightModes, ...leftModes };
    leftIds = merged;
    leftActive = leftActive && merged.includes(leftActive)
      ? leftActive
      : rightActive && merged.includes(rightActive)
        ? rightActive
        : (merged[0] || null);
    return {
      enabled: false,
      ratio: clampSplitRatio(raw?.ratio),
      activePane: 'left',
      syncScroll: raw?.syncScroll !== false,
      panes: {
        left: { tabIds: leftIds, activeId: leftActive, modes: mergedModes },
        right: { tabIds: [], activeId: null, modes: {} },
      },
    };
  }

  return {
    enabled: true,
    ratio: clampSplitRatio(raw?.ratio),
    activePane,
    syncScroll: raw?.syncScroll !== false,
    panes: {
      left: { tabIds: leftIds, activeId: leftActive, modes: leftModes },
      right: { tabIds: rightIds, activeId: rightActive, modes: rightModes },
    },
  };
}

export function paneMode(state, side, docRecord) {
  const saved = state?.panes?.[side]?.modes?.[docRecord?.id];
  if (VALID_MODES.has(saved)) return saved;
  return VALID_MODES.has(docRecord?.mode) ? docRecord.mode : 'visual';
}

export function setPaneMode(state, side, docId, mode) {
  const next = cloneState(state);
  if (!docId || !VALID_MODES.has(mode)) return next;
  next.panes[side].modes[docId] = mode;
  return next;
}

export function isSameDocumentInBothPanes(state) {
  return Boolean(
    state?.enabled
    && state.panes?.left?.activeId
    && state.panes.left.activeId === state.panes?.right?.activeId,
  );
}

export function paneForDocument(state, docId, preferredPane = state?.activePane || 'left') {
  if (!docId || !state?.panes) return null;
  const first = preferredPane === 'right' && state.enabled ? 'right' : 'left';
  if (state.panes[first]?.tabIds?.includes(docId)) return first;
  if (state.enabled) {
    const other = otherPaneSide(first);
    if (state.panes[other]?.tabIds?.includes(docId)) return other;
  }
  return null;
}

export function addDocToPane(state, side, docId, { activate = true, mode = null } = {}) {
  const next = cloneState(state);
  if (!docId) return next;
  const targetSide = side === 'right' && next.enabled ? 'right' : 'left';
  const pane = next.panes[targetSide];
  if (!pane.tabIds.includes(docId)) pane.tabIds.push(docId);
  if (mode && VALID_MODES.has(mode)) pane.modes[docId] = mode;
  if (activate) {
    pane.activeId = docId;
    next.activePane = targetSide;
  }
  return next;
}

export function closeSplit(state, { keepPane = state?.activePane || 'left' } = {}) {
  const current = cloneState(state);
  const keep = keepPane === 'right' ? 'right' : 'left';
  const other = otherPaneSide(keep);
  const merged = [...current.panes.left.tabIds];
  const seen = new Set(merged);
  for (const id of current.panes.right.tabIds) {
    if (!seen.has(id)) {
      merged.push(id);
      seen.add(id);
    }
  }
  const mergedModes = { ...current.panes[other].modes, ...current.panes[keep].modes };
  const preferredActive = current.panes[keep].activeId;
  const activeId = preferredActive && merged.includes(preferredActive) ? preferredActive : (merged[0] || null);
  return {
    enabled: false,
    ratio: current.ratio,
    activePane: 'left',
    syncScroll: current.syncScroll,
    panes: {
      left: { tabIds: merged, activeId, modes: cleanModes(mergedModes, merged) },
      right: { tabIds: [], activeId: null, modes: {} },
    },
  };
}

export function splitPaneWithDoc(state, docId, { move = false, sourcePane = 'left', defaultMode = null, fallbackOrder = [] } = {}) {
  const next = cloneState(state);
  if (!docId) return next;
  if (!next.enabled) {
    const canMove = move && next.panes.left.tabIds.length > 1 && next.panes.left.tabIds.includes(docId);
    let movedMode = null;
    if (canMove) {
      movedMode = next.panes.left.modes[docId] || null;
      next.panes.left.tabIds = next.panes.left.tabIds.filter(id => id !== docId);
      delete next.panes.left.modes[docId];
      if (next.panes.left.activeId === docId) {
        next.panes.left.activeId = pickFallbackActive(next.panes.left.tabIds, fallbackOrder);
      }
    } else if (!next.panes.left.tabIds.includes(docId)) {
      next.panes.left.tabIds.push(docId);
      if (!next.panes.left.activeId) next.panes.left.activeId = docId;
    }
    next.enabled = true;
    next.activePane = 'right';
    next.panes.right = {
      tabIds: [docId],
      activeId: docId,
      modes: (defaultMode && VALID_MODES.has(defaultMode))
        ? { [docId]: defaultMode }
        : (movedMode && VALID_MODES.has(movedMode))
          ? { [docId]: movedMode }
          : {},
    };
    return next;
  }

  const fromSide = sourcePane === 'right' ? 'right' : 'left';
  const targetSide = otherPaneSide(fromSide);
  const alreadyInTarget = next.panes[targetSide].tabIds.includes(docId);
  if (!alreadyInTarget) next.panes[targetSide].tabIds.push(docId);
  if (!alreadyInTarget && defaultMode && VALID_MODES.has(defaultMode)) {
    next.panes[targetSide].modes[docId] = defaultMode;
  } else if (move && next.panes[fromSide].modes[docId] && !next.panes[targetSide].modes[docId]) {
    next.panes[targetSide].modes[docId] = next.panes[fromSide].modes[docId];
  }
  next.panes[targetSide].activeId = docId;
  next.activePane = targetSide;

  if (move && next.panes[fromSide].tabIds.includes(docId)) {
    next.panes[fromSide].tabIds = next.panes[fromSide].tabIds.filter(id => id !== docId);
    delete next.panes[fromSide].modes[docId];
    if (!next.panes[fromSide].tabIds.length) {
      return closeSplit(next, { keepPane: targetSide });
    }
    if (next.panes[fromSide].activeId === docId) {
      next.panes[fromSide].activeId = pickFallbackActive(next.panes[fromSide].tabIds, fallbackOrder);
    }
  }
  return next;
}

export function moveTabBetweenPanes(state, docId, fromPane, toPane, { targetDocId = null, after = false, fallbackOrder = [] } = {}) {
  const next = cloneState(state);
  if (!next.enabled || !docId || fromPane === toPane) return next;
  const from = next.panes[fromPane];
  const to = next.panes[toPane];
  if (!from || !to || !from.tabIds.includes(docId)) return next;

  const movedMode = from.modes[docId];
  from.tabIds = from.tabIds.filter(id => id !== docId);
  delete from.modes[docId];
  if (from.activeId === docId) {
    from.activeId = pickFallbackActive(from.tabIds, fallbackOrder);
  }

  const existingIdx = to.tabIds.indexOf(docId);
  if (existingIdx >= 0) to.tabIds.splice(existingIdx, 1);
  if (targetDocId && to.tabIds.includes(targetDocId)) {
    const insertIdx = to.tabIds.indexOf(targetDocId) + (after ? 1 : 0);
    to.tabIds.splice(insertIdx, 0, docId);
  } else {
    to.tabIds.push(docId);
  }
  if (movedMode && VALID_MODES.has(movedMode) && !to.modes[docId]) to.modes[docId] = movedMode;
  to.activeId = docId;
  next.activePane = toPane;

  if (!from.tabIds.length) {
    return closeSplit(next, { keepPane: toPane });
  }
  return next;
}

export function reorderTabInPane(state, side, sourceId, targetId, after, isPinnedFn = () => false) {
  const next = cloneState(state);
  const pane = next.panes[side];
  if (!pane || !sourceId || !targetId || sourceId === targetId) return next;
  if (!pane.tabIds.includes(sourceId) || !pane.tabIds.includes(targetId)) return next;
  if (Boolean(isPinnedFn(sourceId)) !== Boolean(isPinnedFn(targetId))) return next;
  const ids = [...pane.tabIds];
  ids.splice(ids.indexOf(sourceId), 1);
  const targetIdx = ids.indexOf(targetId);
  ids.splice(targetIdx + (after ? 1 : 0), 0, sourceId);
  pane.tabIds = ids;
  return next;
}

export function closeTabInPane(state, side, docId, fallbackOrder = []) {
  const next = cloneState(state);
  const targetSide = side === 'right' && next.enabled ? 'right' : 'left';
  const pane = next.panes[targetSide];
  if (!pane.tabIds.includes(docId)) {
    return { state: next, closeDocument: false };
  }
  const other = otherPaneSide(targetSide);
  const stillOpenElsewhere = next.enabled && next.panes[other].tabIds.includes(docId);
  pane.tabIds = pane.tabIds.filter(id => id !== docId);
  delete pane.modes[docId];
  if (next.enabled && pane.tabIds.length === 0) {
    return { state: closeSplit(next, { keepPane: other }), closeDocument: !stillOpenElsewhere };
  }
  if (pane.activeId === docId) {
    pane.activeId = pickFallbackActive(pane.tabIds, fallbackOrder);
  }
  return { state: next, closeDocument: !stillOpenElsewhere };
}

export function swapSplitPanes(state) {
  if (!state?.enabled) return cloneState(state);
  const next = cloneState(state);
  const temp = next.panes.left;
  next.panes.left = next.panes.right;
  next.panes.right = temp;
  next.activePane = otherPaneSide(next.activePane);
  return next;
}
