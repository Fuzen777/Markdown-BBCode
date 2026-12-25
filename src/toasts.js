// ==> Section 1 - Shared Toast Host (@fuzen/ui/vanilla) <==
// Thin adapter over @fuzen/ui's Style A2 NotificationStore + createToastHost so existing
// callers keep the { title, body, tone, action: { label, run }, duration } -> { dismiss } API.
import { createToastHost } from '@fuzen/ui/vanilla';

const DEFAULT_DURATION_MS = 5000;
const ACTION_DURATION_MS = 10000;

let host = null;

export function getToastHost() {
  if (host) return host;
  host = createToastHost({
    bottomOffset: 48,
    density: 'compact',
    showCountdown: true,
    keepHistory: false,
    manageTooltips: false,
  });
  return host;
}

/**
 * Shows a Style A2 toast. tone: info | success | warning | error. action: { label, run } adds a button.
 * Returns { dismiss } so callers can remove it early.
 */
export function showToast({ title, body = '', tone = 'info', action = null, duration } = {}) {
  const activeHost = getToastHost();
  const ttlMs = duration === undefined ? (action ? ACTION_DURATION_MS : DEFAULT_DURATION_MS) : duration;
  const id = activeHost.show({
    tone,
    title,
    message: body || undefined,
    ttlMs,
    action: action
      ? {
          label: action.label,
          onClick: async () => {
            await action.run();
          },
        }
      : undefined,
  });
  return {
    dismiss() {
      activeHost.dismiss(id);
    },
  };
}
