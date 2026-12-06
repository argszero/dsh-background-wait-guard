/**
 * How much live work one session owns.
 *
 * Three registries can wake a session later: the job registry (`jobs`), the
 * subagent runtime (`subagents`) and the Host schedule service (`schedule`).
 * Each is resolved at call time and may be absent from the composition — an
 * absent registry owns nothing, which is the answer the guard needs.
 *
 * Ownership is fenced by session id. The job list also returns unowned jobs
 * that every caller can see; those never deliver to this session, so they do
 * not count as its work.
 *
 * @module
 */

/** Live work owned by one session. */
export interface OwnedWork {
  /** Jobs this session owns that are `running` or `stopping`. */
  readonly jobs: number
  /** Descendant subagents catalogued as `running`. */
  readonly subagents: number
  /** Active Host tasks that name this session as involved. */
  readonly schedules: number
  /** A registry read failed; `false` only when every registry answered. */
  readonly unknown: boolean
}

/** The context subset the counter reads. */
export interface WorkContext {
  /** Resolve a service by name; an unmounted service answers undefined. */
  get(name: string): unknown
}

interface JobRow {
  readonly owner?: string
  readonly status?: string
}

interface JobsService {
  list(caller?: string): readonly JobRow[]
}

interface DescendantRow {
  readonly kind?: string
  readonly activity?: string
}

interface SubagentsService {
  listDescendants(root: string, signal?: AbortSignal): Promise<readonly DescendantRow[]>
}

interface ScheduleRow {
  readonly status?: string
  readonly involvedSessionIds?: readonly string[]
}

interface ScheduleService {
  list(request?: { active?: boolean; limit?: number }): Promise<{ items: readonly ScheduleRow[] }>
}

/**
 * Count the live work one session owns.
 * @param ctx - plugin context carrying the optional registries.
 * @param sessionId - the session whose ownership is counted.
 * @returns per-registry counts and whether any read failed.
 */
export async function countOwnedWork(ctx: WorkContext, sessionId: string): Promise<OwnedWork> {
  let jobs = 0
  let subagents = 0
  let schedules = 0
  let unknown = false

  const jobService = ctx.get('jobs') as JobsService | undefined
  if (jobService !== undefined) {
    try {
      jobs = jobService.list(sessionId)
        .filter(row => row.owner === sessionId && (row.status === 'running' || row.status === 'stopping'))
        .length
    } catch {
      unknown = true
    }
  }

  const subagentService = ctx.get('subagents') as SubagentsService | undefined
  if (subagentService !== undefined) {
    try {
      const rows = await subagentService.listDescendants(sessionId)
      subagents = rows.filter(row => row.kind === 'child' && row.activity === 'running').length
    } catch {
      unknown = true
    }
  }

  const scheduleService = ctx.get('schedule') as ScheduleService | undefined
  if (scheduleService !== undefined) {
    try {
      const page = await scheduleService.list({ active: true, limit: 500 })
      schedules = page.items
        .filter(row => row.status === 'active' && (row.involvedSessionIds ?? []).includes(sessionId))
        .length
    } catch {
      unknown = true
    }
  }

  return { jobs, subagents, schedules, unknown }
}
