'use client';

import { Component, type ReactNode } from 'react';

/**
 * A part of the app's frame that must never take the app down with it: the pinned title bar is drawn once
 * in the root layout, around every screen, so an error inside it would otherwise blank the whole window.
 * It drops just that part (and reports it, as any error is), and the screen goes on.
 */
export class Contained extends Component<{ name: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) {
    console.error(`[signature] ${this.props.name} failed and was left out:`, error);
  }
  render() { return this.state.failed ? null : this.props.children; }
}
