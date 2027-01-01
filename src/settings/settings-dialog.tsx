// ==> Section 1 - Settings Window <==
// Dynamically imported the first time Settings opens, so none of this costs startup time. main.js talks to SettingsDialog, at the end.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Modal } from '@fuzen/ui/react';
import { holdApp } from '../open-dialogs.js';
import { ReactWindow, keepUsedEscape } from '../react/react-window.tsx';
import { AboutPage } from './about-page.tsx';
import { GeneralPage } from './general-page.tsx';
import { LintingPage, INITIAL_RULE_VIEW } from './linting-page.tsx';
import { PresetsPage } from './presets-page.tsx';
import { PromptsPage } from './prompts-page.tsx';
import type { SettingsHost } from './settings-host.ts';

const PAGES = [['general', 'General'], ['presets', 'Style Presets'], ['linting', 'Linting'], ['prompts', 'Prompts'], ['about', 'About']] as const;
type PageId = (typeof PAGES)[number][0];

interface SettingsWindowProps {
  open: boolean;
  page: PageId;
  /** Grows each time the app opens Settings, even at the page already shown. */
  openedCount: number;
  target: Element;
  host: SettingsHost;
  onShowPage: (page: PageId) => void;
  onClose: () => void;
}

function SettingsWindow({ open, page, openedCount, target, host, onShowPage, onClose }: SettingsWindowProps) {
  // Kept while Settings is closed, like the page itself.
  const [ruleView, setRuleView] = useState(INITIAL_RULE_VIEW);
  const currentTab = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (open) currentTab.current?.focus(); }, [open, openedCount]);

  const moveWithArrows = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const index = PAGES.findIndex(([id]) => id === page);
    const [next] = PAGES[(index + (event.key === 'ArrowDown' ? 1 : PAGES.length - 1)) % PAGES.length];
    onShowPage(next);
    document.getElementById(`settings-tab-${next}`)?.focus();
  };

  const state = host.getState();
  const pages: Record<PageId, () => ReactNode> = {
    general: () => <GeneralPage state={state} host={host} />,
    presets: () => <PresetsPage host={host} />,
    linting: () => <LintingPage state={state} host={host} view={ruleView} onViewChange={setRuleView} />,
    prompts: () => <PromptsPage state={state} host={host} />,
    about: () => <AboutPage about={host.getAbout()} />,
  };

  return (
    <Modal open={open} onClose={onClose} title="Settings" className="settings-window" portalTarget={target} manageTooltips={false} initialFocusRef={currentTab}>
      <div className="settings-body" onKeyDown={keepUsedEscape}>
        <nav className="settings-nav" role="tablist" aria-orientation="vertical" aria-label="Settings Pages" onKeyDown={moveWithArrows}>
          {PAGES.map(([id, label]) => (
            <button
              key={id}
              ref={id === page ? currentTab : undefined}
              id={`settings-tab-${id}`}
              type="button"
              role="tab"
              aria-selected={id === page}
              aria-controls="settings-page"
              tabIndex={id === page ? 0 : -1}
              onClick={() => onShowPage(id)}
            >
              {label}
            </button>
          ))}
        </nav>
        <section key={page} id="settings-page" className="settings-page" role="tabpanel" aria-labelledby={`settings-tab-${page}`}>
          {pages[page]()}
        </section>
      </div>
    </Modal>
  );
}

// ==> Section 2 - What main.js Calls <==
export class SettingsDialog {
  private readonly target: HTMLElement;
  private readonly host: SettingsHost;
  private readonly onClosed: () => void;
  private readonly window: ReactWindow;
  private page: PageId = 'general';
  private opened = false;
  private openedCount = 0;

  constructor(target: HTMLElement, host: SettingsHost, { onClosed, onError }: { onClosed: () => void; onError: (error: unknown) => void }) {
    this.target = target;
    this.host = host;
    this.onClosed = onClosed;
    this.window = new ReactWindow(target, error => { this.close(); onError(error); });
  }

  isOpen() { return this.opened; }

  open(page: string = this.page) {
    this.opened = true;
    this.openedCount += 1;
    holdApp('settings', true);
    this.showPage(page);
  }

  close() {
    if (!this.opened) return;
    this.opened = false;
    holdApp('settings', false);
    this.render();
    this.onClosed();
  }

  /** Called by the app whenever settings change elsewhere (header controls, Lint tab, window focus). */
  sync() { if (this.opened) this.render(); }

  /** Escape reaches the window before the dropdown it is meant for. */
  private closeUnlessDropdownOpen() {
    if (!document.querySelector('.fui-select-menu:not([data-closing])')) this.close();
  }

  private showPage(page: string) {
    this.page = PAGES.find(([id]) => id === page)?.[0] ?? 'general';
    this.render();
  }

  private render() {
    this.window.render(
      <SettingsWindow
        open={this.opened}
        page={this.page}
        openedCount={this.openedCount}
        target={this.target}
        host={this.host}
        onShowPage={page => this.showPage(page)}
        onClose={() => this.closeUnlessDropdownOpen()}
      />,
    );
  }
}
