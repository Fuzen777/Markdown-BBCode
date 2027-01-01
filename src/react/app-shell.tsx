// ==> Section 1 - The React Part Of The Main Window <==
// Title bar, theme button, updates and notifications. Drawn once at startup, so keep what it imports small.
// The app name, tabs and split buttons stay plain JavaScript: their elements move into the React title bar as they are.
import { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { ThemeButton, TitleBar, getUpdaterState, runThemeTransition, useFuzenUpdater, type ThemeChoice } from '@fuzen/ui/tauri/react';
import { notificationStore } from '../toasts.js';
import { AppIcon } from './app-icon.tsx';
import { Boundary } from './boundary.tsx';

type Updater = ReturnType<typeof useFuzenUpdater>;
type UpdaterOptions = NonNullable<Parameters<typeof useFuzenUpdater>[0]>;
type UpdaterSnapshot = Updater['snapshot'];

export interface UpdateButtonState { hidden: boolean; disabled: boolean; label: string; tooltip: string }
interface ShellState { theme: ThemeChoice; update: UpdateButtonState }

export interface AppShellOptions {
  onThemeChange: (theme: ThemeChoice) => void | Promise<void>;
  onOpenUpdate: () => void;
  /** The title bar holds something else than before, or something wider. */
  onTitleBarChange: () => void;
  updater: UpdaterOptions & { onSnapshot: (snapshot: UpdaterSnapshot) => void };
  onError: (error: unknown) => void;
}

/** What main.js shows in the shell. Setting what is already there draws nothing. */
class ShellStore {
  private state: ShellState = { theme: 'auto', update: { hidden: true, disabled: false, label: '', tooltip: '' } };
  private readonly listeners = new Set<() => void>();
  get = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  set(next: ShellState) {
    if (JSON.stringify(next) === JSON.stringify(this.state)) return;
    this.state = next;
    for (const listener of this.listeners) listener();
  }
}

// ==> Section 2 - Title Bar <==
function UpdateButton({ state, onOpen, onChange }: { state: UpdateButtonState; onOpen: () => void; onChange: () => void }) {
  useLayoutEffect(onChange, [state, onChange]);
  return (
    <button id="update-app" type="button" className="update-pill" hidden={state.hidden} disabled={state.disabled} aria-label={state.label} data-tooltip={state.tooltip} onClick={onOpen}>
      <AppIcon name="download" />
      <span id="update-label">{state.label}</span>
    </button>
  );
}

function ShellTitleBar({ store, plainParts, options }: { store: ShellStore; plainParts: Element[]; options: AppShellOptions }) {
  const { theme, update } = useSyncExternalStore(store.subscribe, store.get);
  const content = useRef<HTMLDivElement>(null);
  // Before the buttons React draws. Its class names belong to main.js and title-bar.js from here on.
  useLayoutEffect(() => { content.current!.prepend(...plainParts); }, [plainParts]);
  const pickTheme = (next: ThemeChoice) => {
    // Shown at once; the app puts the old one back if it can't be saved.
    store.set({ ...store.get(), theme: next });
    return options.onThemeChange(next);
  };
  return (
    <TitleBar
      id="title-bar"
      height="auto"
      left={(
        <div ref={content} className="header-content">
          <Boundary onError={options.onError}><UpdateButton state={update} onOpen={options.onOpenUpdate} onChange={options.onTitleBarChange} /></Boundary>
          <Boundary onError={options.onError}><ThemeButton theme={theme} onChange={pickTheme} /></Boundary>
        </div>
      )}
    />
  );
}

// ==> Section 3 - Updates <==
function UpdaterBridge({ options, onReady }: { options: AppShellOptions['updater']; onReady: (updater: Updater) => void }) {
  const updater = useFuzenUpdater(options);
  const { snapshot } = updater;
  const { onSnapshot } = options;
  useLayoutEffect(() => onReady(updater), [updater, onReady]);
  useEffect(() => { onSnapshot(snapshot); }, [snapshot, onSnapshot]);
  return null;
}

// ==> Section 4 - Notifications <==
const Notifications = lazy(() => import('./notifications.tsx'));

function NotificationsOnDemand() {
  const [needed, setNeeded] = useState(false);
  useEffect(() => notificationStore.subscribe(() => setNeeded(true)), []);
  return needed && <Suspense><Notifications /></Suspense>;
}

// ==> Section 5 - What main.js Calls <==
export function mountAppShell(host: HTMLElement, options: AppShellOptions) {
  const store = new ShellStore();
  const plainParts = [...host.querySelector('.header-content')!.children];
  let updater: Updater | null = null;
  const receiveUpdater = (next: Updater) => { updater = next; };

  flushSync(() => createRoot(host).render(
    <>
      <ShellTitleBar store={store} plainParts={plainParts} options={options} />
      <Boundary onError={options.onError}><NotificationsOnDemand /></Boundary>
      <Boundary onError={options.onError}><UpdaterBridge options={options.updater} onReady={receiveUpdater} /></Boundary>
    </>,
  ));

  return {
    titleBar: host.querySelector<HTMLElement>('#title-bar')!,
    setTheme: (theme: ThemeChoice) => store.set({ ...store.get(), theme }),
    /** Picks a theme as the title bar's button does, with the same reveal. */
    chooseTheme(theme: ThemeChoice) {
      runThemeTransition(host.querySelector<HTMLElement>('.fui-theme-button'), () => options.onThemeChange(theme), {
        toDark: theme === 'auto' ? undefined : theme === 'dark',
        targetKey: theme,
      });
    },
    setUpdateButton: (update: UpdateButtonState) => store.set({ ...store.get(), update }),
    updater: {
      checkNow: async () => { await updater?.checkNow(); },
      /** Resolves to the state once downloaded: React hands it to `onSnapshot` only later. */
      download: async () => { await updater?.download(); return getUpdaterState(); },
      cancel: async () => { await updater?.cancel(); },
      apply: async () => { await updater?.apply(); },
      setMode: async (mode: Parameters<Updater['setMode']>[0]) => { await updater?.setMode(mode); },
      switchToPortable: async () => { await updater?.switchToPortable(); },
      repairInstallation: async () => { await updater?.repairInstallation(); },
    },
  };
}
