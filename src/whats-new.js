// ==> Section 1 - What's New, Update Offers And The About Page <==
// Decides when What's New opens and what it shows. The window and the changelog (whats-new-window.tsx) load the first time they are needed.
import { showToast } from './toasts.js';

const APP_NAME = 'Markdown BBCode';
const REPO_URL = 'https://github.com/Fuzen777/Markdown-BBCode';
const APP_ICON_SVG = '<svg viewBox="240 240 544 544" width="24" height="24" aria-hidden="true"><path d="M442 292 L394 732 M630 292 L582 732 M308 424 H736 M288 600 H716" fill="none" stroke="currentColor" stroke-width="68" stroke-linecap="round"/></svg>';

let windowModule = null;
const loadWindow = () => (windowModule ??= import('./whats-new-window.tsx'));

function dataLocationStateFromRuntime(info) {
  if (!info?.dataFolder) return null;
  return {
    dataLocation: info.dataLocation === 'appdata' ? 'appdata' : 'local',
    canUseLocalData: info.canUseLocalData !== false,
    dataFolder: info.dataFolder,
    otherDataFolder: info.otherDataFolder || '',
    readOnlyReason: info.readOnlyReason || null,
  };
}

export function createWhatsNewController({
  getVersion,
  getPrefs,
  updatePrefs,
  getUpdaterSnapshot = () => null,
  getRuntimeInfo = () => null,
  onCheckForUpdates = () => {},
  onDownloadUpdate = () => {},
  onCancelDownload = () => {},
  onApplyUpdate = async () => false,
  onChangeUpdateMode = () => {},
  onSwitchToPortable = () => {},
  onRepairInstallation = () => {},
  onMoveDataLocation = async () => {},
  onOpenDataFolder = () => {},
  onOpenExternal,
  onBeforeOpen = () => {},
  onAfterClose = () => {},
  onError = () => {},
}) {
  const appName = () => (getRuntimeInfo()?.isDev ? `${APP_NAME} Dev` : APP_NAME);
  let view = null;
  let opened = false;
  let deferredFocusHandler = null;

  const clearDeferredFocus = () => {
    if (!deferredFocusHandler) return;
    window.removeEventListener('focus', deferredFocusHandler);
    deferredFocusHandler = null;
  };

  const close = () => {
    if (!opened) return;
    opened = false;
    view?.hide();
    onAfterClose();
  };

  const openModal = async options => {
    opened = true;
    onBeforeOpen();
    const { WhatsNewWindow } = await loadWindow();
    view ??= new WhatsNewWindow(error => { close(); onError(error); });
    // Closed again while it was loading.
    if (!opened) return;
    view.show({
      appName: appName(),
      appIcon: APP_ICON_SVG,
      repoUrl: REPO_URL,
      currentVersion: getVersion(),
      onOpenExternal,
      onClose: close,
      ...options,
    });
  };

  const openPostUpdate = (releases, previousVersion) => {
    clearDeferredFocus();
    return openModal({
      mode: 'post-update',
      releases,
      previousVersion,
      onOpenHistory: () => openHistory(),
    });
  };

  const openHistory = async () => {
    const { allReleases } = await loadWindow();
    await openModal({ mode: 'history', releases: allReleases });
  };

  const openUpdateOffer = async snapshot => {
    const activeSnapshot = snapshot || getUpdaterSnapshot();
    const targetVersion = activeSnapshot?.targetVersion;
    if (!targetVersion || !['available', 'downloading', 'ready', 'failed'].includes(activeSnapshot.phase)) {
      return;
    }
    const notesText = String(activeSnapshot.notes || '').trim();
    const { parseChangelog } = await loadWindow();
    const parsedNotes = notesText ? parseChangelog(notesText) : [];
    const offerReleases = parsedNotes.length
      ? parsedNotes
      : notesText
        ? [{
            version: targetVersion,
            date: '',
            notice: '',
            intro: [notesText],
            groups: [],
          }]
        : [];
    const sourceLabel = activeSnapshot.sourceLabel || (
      activeSnapshot.copyKind === 'portable' ? 'Portable Release' : 'GitHub Release'
    );
    const showPhase = (phase, details = {}) => view?.update({ offer: { phase, targetVersion, sourceLabel, ...details } });
    await openModal({
      mode: 'offer',
      releases: offerReleases,
      offer: {
        phase: activeSnapshot.phase === 'downloading' ? 'downloading' : 'available',
        targetVersion,
        sourceLabel,
      },
      onInstallUpdate: async () => {
        showPhase('downloading');
        try {
          const result = await onApplyUpdate();
          if (result === false) {
            showPhase('failed', { errorMessage: 'Resolve open conflicts or save errors before installing this update.' });
            return;
          }
          close();
        } catch (error) {
          showPhase('failed', { errorMessage: error?.message || 'Couldn’t install the update. Try again.' });
        }
      },
    });
  };

  const maybeShowOnStartup = async () => {
    const currentVersion = getVersion();
    const prefs = getPrefs();
    const lastSeen = prefs?.lastSeenVersion || null;
    if (!lastSeen) {
      await updatePrefs({ lastSeenVersion: currentVersion });
      return;
    }
    if (lastSeen === currentVersion) return;
    const { allReleases, releasesBetween } = await loadWindow();
    const unseen = releasesBetween(allReleases, lastSeen, currentVersion);
    await updatePrefs({ lastSeenVersion: currentVersion });
    if (!unseen.length) return;
    if (prefs?.showAfterUpdate !== false) {
      if (getUpdaterSnapshot()?.shouldDeferWhatsNew && !document.hasFocus()) {
        clearDeferredFocus();
        deferredFocusHandler = () => {
          clearDeferredFocus();
          openPostUpdate(unseen, lastSeen);
        };
        window.addEventListener('focus', deferredFocusHandler, { once: true });
      } else {
        openPostUpdate(unseen, lastSeen);
      }
    } else {
      showToast({
        tone: 'success',
        title: `Updated to v${currentVersion}`,
        body: `See what changed since v${lastSeen}.`,
        duration: 10000,
        action: {
          label: "What's New",
          run: () => openPostUpdate(unseen, lastSeen),
        },
      });
    }
  };

  /** What the About page of Settings shows, and what its buttons do. */
  const aboutPage = () => {
    const prefs = getPrefs();
    const version = getVersion();
    const info = getRuntimeInfo();
    const snapshot = getUpdaterSnapshot();
    return {
      card: {
        appName: appName(),
        appIcon: APP_ICON_SVG,
        version,
        hasUnseen: Boolean(prefs?.lastSeenVersion && prefs.lastSeenVersion !== version),
        autoOpen: prefs?.showAfterUpdate !== false,
        onOpenWhatsNew: () => void openHistory(),
        onToggleAutoOpen: next => updatePrefs({ showAfterUpdate: next }),
        updater: snapshot && !info?.isDev
          ? {
              snapshot,
              idleActivityDetail: 'unsaved conflicts or open dialogs',
              onCheckNow: () => void onCheckForUpdates(),
              onViewUpdate: () => void openUpdateOffer(getUpdaterSnapshot()),
              onDownloadAndInstall: () => void onDownloadUpdate(),
              onCancelDownload: () => void onCancelDownload(),
              onRestartToUpdate: () => void onApplyUpdate(),
              onRetry: () => void onDownloadUpdate(),
              onOpenReleasePage: () => onOpenExternal?.(`${REPO_URL}/releases/latest`),
              onSwitchToPortable: () => onSwitchToPortable(),
              onRepairInstallation: () => onRepairInstallation(),
              onChangeMode: mode => void onChangeUpdateMode(mode),
            }
          : undefined,
      },
      devDataFolder: info?.isDev ? info.dataFolder : null,
      dataLocation: info?.isDev ? null : dataLocationStateFromRuntime(info),
      onMoveDataLocation,
      onOpenDataFolder: () => void onOpenDataFolder(),
    };
  };

  return {
    maybeShowOnStartup,
    openPostUpdate,
    openHistory,
    openUpdateOffer,
    aboutPage,
    isOpen: () => opened,
    close,
  };
}
