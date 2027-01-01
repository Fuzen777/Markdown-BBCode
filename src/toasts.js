// ==> Section 1 - Notifications <==
// Any code can raise one here. The store holds them, and React draws them (react/app-shell.tsx).
import { NotificationStore } from '@fuzen/ui/core';

const DEFAULT_DURATION_MS = 5000;
const ACTION_DURATION_MS = 10000;

export const notificationStore = new NotificationStore({ keepHistory: false });

/**
 * Shows a Style A2 toast. tone: info | success | warning | error. action: { label, run } adds a button.
 * Returns { dismiss } so callers can remove it early.
 */
export function showToast({ title, body = '', tone = 'info', action = null, duration } = {}) {
  const ttlMs = duration === undefined ? (action ? ACTION_DURATION_MS : DEFAULT_DURATION_MS) : duration;
  const id = notificationStore.push({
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
      notificationStore.dismiss(id);
    },
  };
}
