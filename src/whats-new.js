// ==> Section 1 - Shared What's New, Changelog, Updater & Data Location (@fuzen/ui/vanilla) <==
import changelogMarkdown from '../CHANGELOG.md?raw';
import icons from 'virtual:fuzen-changelog-icons';
import { parseChangelog, releasesBetween } from '@fuzen/ui/core';
import { createDataLocationRow, createWhatsNewAboutCard, mountWhatsNewModal } from '@fuzen/ui/vanilla';
import { showToast } from './toasts.js';

const APP_NAME = 'Markdown BBCode';
const REPO_URL = 'https://github.com/Fuzen777/Markdown-BBCode';
const APP_ICON_SVG = '<svg viewBox="240 240 544 544" width="24" height="24" aria-hidden="true"><path d="M442 292 L394 732 M630 292 L582 732 M308 424 H736 M288 600 H716" fill="none" stroke="currentColor" stroke-width="68" stroke-linecap="round"/></svg>';

const allReleases = parseChangelog(changelogMarkdown);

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
}) {
  const appName = () => (getRuntimeInfo()?.isDev ? `${APP_NAME} Dev` : APP_NAME);
  let activeModal = null;
  let deferredFocusHandler = null;

  const clearDeferredFocus = () => {
    if (!deferredFocusHandler) return;
    window.removeEventListener('focus', deferredFocusHandler);
    deferredFocusHandler = null;
  };

  const close = () => {
    if (!activeModal) return;
    activeModal.destroy();
    activeModal = null;
    onAfterClose();
  };

  const openModal = options => {
    if (activeModal) {
      activeModal.destroy();
      activeModal = null;
    }
    onBeforeOpen();
    activeModal = mountWhatsNewModal(document.body, {
      appName: appName(),
      appIcon: APP_ICON_SVG,
      repoUrl: REPO_URL,
      currentVersion: getVersion(),
      icons,
      onOpenExternal,
      onClose: close,
      ...options,
    });
    const focusTarget = activeModal.element?.querySelector?.('.fui-btn-icon[aria-label="Close"], .fui-btn-primary, button') || activeModal.element;
    if (focusTarget) {
      if (!focusTarget.matches?.('button, a, input, select, textarea, [tabindex]')) focusTarget.tabIndex = -1;
      focusTarget.focus({ preventScroll: true });
    }
    return activeModal;
  };

  const openPostUpdate = (releases, previousVersion) => {
    clearDeferredFocus();
    openModal({
      mode: 'post-update',
      releases,
      previousVersion,
      onOpenHistory: () => openHistory(),
    });
  };

  const openHistory = () => {
    openModal({
      mode: 'history',
      releases: allReleases,
    });
  };

  const openUpdateOffer = snapshot => {
    const activeSnapshot = snapshot || getUpdaterSnapshot();
    const targetVersion = activeSnapshot?.targetVersion;
    if (!targetVersion || !['available', 'downloading', 'ready', 'failed'].includes(activeSnapshot.phase)) {
      return;
    }
    const notesText = String(activeSnapshot.notes || '').trim();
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
    const modal = openModal({
      mode: 'offer',
      releases: offerReleases,
      offer: {
        phase: activeSnapshot.phase === 'downloading' ? 'downloading' : 'available',
        targetVersion,
        sourceLabel,
      },
      onInstallUpdate: async () => {
        modal.update({
          offer: {
            phase: 'downloading',
            targetVersion,
            sourceLabel,
          },
        });
        try {
          const result = await onApplyUpdate();
          if (result === false) {
            modal.update({
              offer: {
                phase: 'failed',
                targetVersion,
                sourceLabel,
                errorMessage: 'Resolve open conflicts or save errors before installing this update.',
              },
            });
            return;
          }
          close();
        } catch (error) {
          modal.update({
            offer: {
              phase: 'failed',
              targetVersion,
              sourceLabel,
              errorMessage: error?.message || 'Couldn’t install the update. Try again.',
            },
          });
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

  const mountAboutSection = container => {
    const aboutCardSlot = document.createElement('div');
    container.appendChild(aboutCardSlot);

    let dataLocationHandle = null;
    const initialLocation = dataLocationStateFromRuntime(getRuntimeInfo());
    if (getRuntimeInfo()?.isDev) {
      const hint = document.createElement('p');
      hint.className = 'settings-hint';
      hint.textContent = `Every copy of Markdown BBCode Dev on this PC keeps its data in ${getRuntimeInfo().dataFolder}.`;
      container.appendChild(hint);
    } else if (initialLocation) {
      dataLocationHandle = createDataLocationRow({
        state: initialLocation,
        onOpenFolder: () => void onOpenDataFolder(),
        onMoveData: async toLocal => {
          dataLocationHandle?.update({ busy: true, error: null });
          try {
            await onMoveDataLocation(toLocal);
          } catch (error) {
            dataLocationHandle?.update({
              busy: false,
              error: error?.message || String(error),
            });
          }
        },
      });
      container.appendChild(dataLocationHandle.element);
    }

    const updateUpdater = () => {
      const prefs = getPrefs();
      const currentVersion = getVersion();
      const snapshot = getUpdaterSnapshot();
      const card = createWhatsNewAboutCard({
        appName: appName(),
        appIcon: APP_ICON_SVG,
        version: currentVersion,
        hasUnseen: Boolean(prefs?.lastSeenVersion && prefs.lastSeenVersion !== currentVersion),
        autoOpen: prefs?.showAfterUpdate !== false,
        onOpenWhatsNew: () => openHistory(),
        onToggleAutoOpen: next => {
          void updatePrefs({ showAfterUpdate: next });
        },
        updater: snapshot && !getRuntimeInfo()?.isDev
          ? {
              snapshot,
              idleActivityDetail: 'unsaved conflicts or open dialogs',
              onCheckNow: () => void onCheckForUpdates(),
              onViewUpdate: () => openUpdateOffer(getUpdaterSnapshot()),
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
      });
      aboutCardSlot.replaceChildren(card);
    };

    const updateDataLocation = () => {
      const nextState = dataLocationStateFromRuntime(getRuntimeInfo());
      if (dataLocationHandle && nextState) {
        dataLocationHandle.update({ state: nextState });
      }
    };

    updateUpdater();

    return {
      updateUpdater,
      updateDataLocation,
      destroy() {
        dataLocationHandle?.destroy();
        dataLocationHandle = null;
        aboutCardSlot.remove();
      },
    };
  };

  return {
    maybeShowOnStartup,
    openPostUpdate,
    openHistory,
    openUpdateOffer,
    mountAboutSection,
    isOpen: () => Boolean(activeModal),
    close,
  };
}
