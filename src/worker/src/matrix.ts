import { compareViewports, type ViewportCase } from './viewportcompare.js';
import type { CaseEvent, Emit, Viewport } from './types.js';

/** Evidence file stem of one case; the same on every platform. */
export const caseFile = (id: number, platform: string, viewport: string) =>
  `${String(id).padStart(4, '0')}-${platform}-${viewport.replace(/[^A-Za-z0-9_-]/g, '_')}`;

export const emitDone = (emit: Emit, total: number) => emit({ type: 'progress', done: total, total, message: '完成' });

/**
 * Runs every route × viewport one after another, for applications (a single instance can run at a time).
 * The viewports of a route are compared before its results are written.
 */
export async function runMatrix(platform: string, routes: string[], viewports: Viewport[], emit: Emit,
  runCase: (route: string, viewport: Viewport, id: number) => Promise<CaseEvent>): Promise<void> {
  const total = routes.length * viewports.length;
  let done = 0;
  for (const route of routes) {
    const items: ViewportCase[] = [];
    for (const viewport of viewports) {
      emit({ type: 'progress', done, total, message: `${platform} · ${viewport.name} · ${route}` });
      const event = await runCase(route, viewport, ++done);
      items.push({ viewport: event.viewport, names: event.names ?? [], event });
    }
    compareViewports(items);
    for (const { event } of items) { delete event.names; emit({ ...event }); }
  }
}
