// ==> Section 1 - Notification Stack <==
// Loaded by app-shell.tsx when the first notification is raised, since most launches never show one.
import { ToastProvider } from '@fuzen/ui/react';
import { notificationStore } from '../toasts.js';

export default function Notifications() {
  return <ToastProvider store={notificationStore} bottomOffset={48} density="compact" showCountdown keepHistory={false}>{null}</ToastProvider>;
}
