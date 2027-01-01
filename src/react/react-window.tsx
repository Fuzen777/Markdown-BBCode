// ==> Section 1 - React Windows In A Plain JavaScript App <==
import type { KeyboardEvent, ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Boundary } from './boundary.tsx';

/** Draws one window in its `host` element. A failed window gets a fresh start the next time it is drawn. */
export class ReactWindow {
  private readonly host: Element;
  private readonly onError: (error: unknown) => void;
  private root: Root | null = null;

  constructor(host: Element, onError: (error: unknown) => void) {
    this.host = host;
    this.onError = onError;
  }

  render(content: ReactNode) {
    this.root ??= createRoot(this.host);
    const root = this.root;
    flushSync(() => root.render(
      <Boundary onError={error => { this.reset(); this.onError(error); }}>{content}</Boundary>,
    ));
  }

  private reset() {
    const failedRoot = this.root;
    this.root = null;
    // React can't unmount a root while it is still drawing it.
    setTimeout(() => failedRoot?.unmount());
  }
}

/** Escape that a dropdown or a field inside a window already used must not also close the window. */
export function keepUsedEscape(event: KeyboardEvent) {
  if (event.key === 'Escape' && event.defaultPrevented) event.stopPropagation();
}
