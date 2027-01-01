// ==> Section 1 - What's New Window <==
// Lazily loaded with the changelog by whats-new.js, which decides when it opens and what it shows.
import type { ComponentProps } from 'react';
import { parseChangelog, releasesBetween } from '@fuzen/ui/core';
import { WhatsNewModal } from '@fuzen/ui/react';
import icons from 'virtual:fuzen-changelog-icons';
import changelogMarkdown from '../CHANGELOG.md?raw';
import { holdApp } from './open-dialogs.js';
import { ReactWindow } from './react/react-window.tsx';

export type WhatsNewWindowProps = Omit<ComponentProps<typeof WhatsNewModal>, 'icons' | 'manageTooltips' | 'open'>;

export { parseChangelog, releasesBetween };
export const allReleases = parseChangelog(changelogMarkdown);

export class WhatsNewWindow {
  private readonly window: ReactWindow;
  private props: WhatsNewWindowProps | null = null;

  constructor(onError: (error: unknown) => void) {
    const host = document.createElement('div');
    host.id = 'whats-new-window';
    document.body.append(host);
    this.window = new ReactWindow(host, onError);
  }

  show(props: WhatsNewWindowProps) {
    this.props = props;
    holdApp('whats-new', true);
    this.render();
  }

  update(patch: Partial<WhatsNewWindowProps>) {
    if (!this.props) return;
    this.props = { ...this.props, ...patch };
    this.render();
  }

  hide() {
    this.props = null;
    holdApp('whats-new', false);
    this.render();
  }

  private render() {
    // The app has one tooltip of its own for every [data-tooltip].
    this.window.render(this.props && <WhatsNewModal {...this.props} icons={icons} manageTooltips={false} />);
  }
}
