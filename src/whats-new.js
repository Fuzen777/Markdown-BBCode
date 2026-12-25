// ==> Section 1 - Shared What's New, Changelog & Update Offer (@fuzen/ui/vanilla) <==
import changelogMarkdown from '../CHANGELOG.md?raw';
import icons from 'virtual:fuzen-changelog-icons';
import { parseChangelog, releasesBetween } from '@fuzen/ui/core';
import { createWhatsNewAboutRow, mountWhatsNewModal } from '@fuzen/ui/vanilla';
import { showToast } from './toasts.js';

const APP_NAME = 'Markdown BBCode';
const REPO_URL = 'https://github.com/Fuzen777/Markdown-BBCode';
const APP_ICON_SVG = '<svg viewBox="240 240 544 544" width="24" height="24" aria-hidden="true"><path d="M442 292 L394 732 M630 292 L582 732 M308 424 H736 M288 600 H716" fill="none" stroke="currentColor" stroke-width="68" stroke-linecap="round"/></svg>';

const allReleases = parseChangelog(changelogMarkdown);

export function createWhatsNewController({
  getVersion,
  getPrefs,
  updatePrefs,
  onInstallUpdate,
  onOpenExternal,
  onBeforeOpen = () => {},
  onAfterClose = () => {},
}) {
  let activeModal = null;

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
      appName: APP_NAME,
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

  const openUpdateOffer = updateInfo => {
    if (!updateInfo?.available) return;
    const notesText = String(updateInfo.notes || '').trim();
    const parsedNotes = notesText ? parseChangelog(notesText) : [];
    const offerReleases = parsedNotes.length
      ? parsedNotes
      : notesText
        ? [{
            version: updateInfo.latestVersion,
            date: '',
            notice: '',
            intro: [notesText],
            groups: [],
          }]
        : [];
    const modal = openModal({
      mode: 'offer',
      releases: offerReleases,
      offer: {
        phase: 'available',
        targetVersion: updateInfo.latestVersion,
        sourceLabel: updateInfo.isPortable ? 'Portable Release' : 'GitHub Release',
      },
      onInstallUpdate: async () => {
        modal.update({
          offer: {
            phase: 'downloading',
            targetVersion: updateInfo.latestVersion,
            sourceLabel: updateInfo.isPortable ? 'Portable Release' : 'GitHub Release',
          },
        });
        try {
          const result = await onInstallUpdate();
          if (result === false) {
            modal.update({
              offer: {
                phase: 'failed',
                targetVersion: updateInfo.latestVersion,
                sourceLabel: updateInfo.isPortable ? 'Portable Release' : 'GitHub Release',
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
              targetVersion: updateInfo.latestVersion,
              sourceLabel: updateInfo.isPortable ? 'Portable Release' : 'GitHub Release',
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
      openPostUpdate(unseen, lastSeen);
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

  const renderAboutRow = container => {
    const prefs = getPrefs();
    const currentVersion = getVersion();
    const row = createWhatsNewAboutRow({
      appName: APP_NAME,
      appIcon: APP_ICON_SVG,
      version: currentVersion,
      hasUnseen: Boolean(prefs?.lastSeenVersion && prefs.lastSeenVersion !== currentVersion),
      autoOpen: prefs?.showAfterUpdate !== false,
      onOpenWhatsNew: () => openHistory(),
      onToggleAutoOpen: next => {
        void updatePrefs({ showAfterUpdate: next });
      },
    });
    container.appendChild(row);
  };

  return {
    maybeShowOnStartup,
    openPostUpdate,
    openHistory,
    openUpdateOffer,
    renderAboutRow,
    isOpen: () => Boolean(activeModal),
    close,
  };
}
