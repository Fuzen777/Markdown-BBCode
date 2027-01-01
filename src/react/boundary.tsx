// ==> Section 1 - Failures Stay Small <==
import { Component, type ReactNode } from 'react';

interface BoundaryProps {
  onError: (error: unknown) => void;
  children?: ReactNode;
}

/** A part that fails goes away by itself. The editors and saving don't depend on React, so they carry on. */
export class Boundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) { this.props.onError(error); }
  render() { return this.state.failed ? null : this.props.children; }
}
