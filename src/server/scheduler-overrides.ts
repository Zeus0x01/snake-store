import type { ScheduledHandler, ScheduledTaskType } from './scheduler';

/**
 * Overrides module for scheduled-task handlers.
 *
 * `scheduler.ts` lazily `import()`s this module (via
 * `ensureSchedulerOverridesLoaded`) on every `runDueScheduledTasks` call
 * before dispatching any task, so registrations made here are honored by
 * the cron route and any other serverless function graph that only imports
 * `scheduler.ts` — not just processes that happen to import an owning
 * module (e.g. store-control) first.
 *
 * Tasks 3/4: register overrides here by calling
 * `registerSchedulerOverride(type, handler)` at module top level (or
 * inside `registerSchedulerOverrides`). Handlers registered here take
 * precedence over the default handlers in `scheduler.ts`.
 *
 * Currently no overrides are registered; `registerSchedulerOverrides`
 * is a no-op that simply returns the (empty) override map.
 */
const overrides = new Map<ScheduledTaskType, ScheduledHandler>();

export function registerSchedulerOverride(type: ScheduledTaskType, handler: ScheduledHandler): void {
  overrides.set(type, handler);
}

/** Entry point called by `scheduler.ts` after lazily importing this module. */
export function registerSchedulerOverrides(): ReadonlyMap<ScheduledTaskType, ScheduledHandler> {
  return overrides;
}
