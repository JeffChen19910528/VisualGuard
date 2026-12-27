import type { Viewport } from '../types.js';
import type { Screen, UiNode } from './tree.js';

/** What the native runner needs from a platform. One instance serves a whole run. */
export interface AppDriver {
  readonly version: string;
  /** Starts the app from a clean state at the requested window or screen size. */
  open(viewport: Viewport): Promise<void>;
  /** Writes a PNG of the app and returns its element tree in the same pixel coordinates. */
  snapshot(screenshot: string): Promise<Screen>;
  activate(node: UiNode): Promise<void>;
  /** The reason the app crashed or exited since it was opened, if it did. */
  crash(): Promise<string | undefined>;
  close(): Promise<void>;
  dispose(): Promise<void>;
}

export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
