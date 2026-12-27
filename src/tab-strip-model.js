// ==> Section 1 - Pure Tab Strip Model Helpers (Node-safe) <==

export function normalizePreviewTabs(value) {
  return value !== false;
}

function tabDisplayName(record) {
  return record?.path?.split(/[\\/]/).at(-1) || record?.name || 'Untitled';
}

function parentSegments(filePath) {
  if (!filePath || typeof filePath !== 'string') return [];
  const parts = filePath.split(/[\\/]+/).filter(Boolean);
  if (parts.length <= 1) return [];
  return parts.slice(0, -1);
}

/**
 * Computes the shortest disambiguating parent folder path for open tabs whose filenames collide.
 * Tabs with unique filenames or no file path map to an empty string.
 */
export function computeTabFolderHints(tabs) {
  const hints = new Map();
  const groups = new Map();
  for (const tab of tabs || []) {
    if (!tab?.id) continue;
    hints.set(tab.id, '');
    const key = tabDisplayName(tab).toLowerCase();
    let list = groups.get(key);
    if (!list) {
      list = [];
      groups.set(key, list);
    }
    list.push(tab);
  }

  for (const peers of groups.values()) {
    if (peers.length < 2) continue;
    const peerSegments = peers.map(tab => parentSegments(tab.path));
    for (let index = 0; index < peers.length; index++) {
      const ownSegments = peerSegments[index];
      if (!ownSegments.length) continue;
      let chosen = ownSegments.join('/');
      for (let depth = 1; depth <= ownSegments.length; depth++) {
        const candidate = ownSegments.slice(-depth).join('/');
        const candidateKey = candidate.toLowerCase();
        let unique = true;
        for (let other = 0; other < peers.length; other++) {
          if (other === index) continue;
          const otherSegments = peerSegments[other];
          if (!otherSegments.length) continue;
          const otherSlice = otherSegments.slice(-depth).join('/').toLowerCase();
          if (otherSlice === candidateKey) {
            unique = false;
            break;
          }
        }
        if (unique) {
          chosen = candidate;
          break;
        }
      }
      hints.set(peers[index].id, chosen);
    }
  }
  return hints;
}

/**
 * Decides how opening a file from the Folder Browser should affect the tab strip.
 * Keeps an untouched single empty draft replaceable so the first click stays on 1 tab.
 */
export function resolvePreviewOpenPlan({
  openTabs = [],
  activeDoc = null,
  existingDoc = null,
  hasContentFn = () => false,
  previewTabsEnabled = true,
  requestedPreview = false,
  replaceCurrent = false,
} = {}) {
  if (existingDoc) {
    return {
      action: 'activate',
      targetId: existingDoc.id,
      promote: !requestedPreview && Boolean(existingDoc.preview),
    };
  }
  if (previewTabsEnabled && requestedPreview) {
    const isInitialEmptyDraft = openTabs.length === 1
      && Boolean(activeDoc)
      && !activeDoc.path
      && !activeDoc.pinned
      && !hasContentFn(activeDoc.content);
    if (isInitialEmptyDraft) {
      return { action: 'open', asPreview: true, replaceId: activeDoc.id };
    }
    const existingPreview = openTabs.find(
      tab => tab.preview && !tab.pinned && !tab.error && tab.content === tab.savedContent,
    );
    return {
      action: 'open',
      asPreview: true,
      replaceId: existingPreview ? existingPreview.id : null,
    };
  }
  if (!previewTabsEnabled && replaceCurrent && activeDoc?.open && !activeDoc.pinned) {
    return { action: 'open', asPreview: false, replaceId: activeDoc.id };
  }
  return { action: 'open', asPreview: false, replaceId: null };
}

/**
 * Converts a mouse wheel event over the horizontal tab strip into a pixel scroll delta.
 */
export function wheelScrollDelta(event) {
  if (!event || event.ctrlKey || event.metaKey) return 0;
  const dx = Number(event.deltaX) || 0;
  const dy = Number(event.deltaY) || 0;
  const raw = Math.abs(dy) >= Math.abs(dx) ? dy : dx;
  if (!raw) return 0;
  const scale = event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? 240 : 1;
  return raw * scale;
}
