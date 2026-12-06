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
/**
 * Count the live work one session owns.
 * @param ctx - plugin context carrying the optional registries.
 * @param sessionId - the session whose ownership is counted.
 * @returns per-registry counts and whether any read failed.
 */
export async function countOwnedWork(ctx, sessionId) {
    let jobs = 0;
    let subagents = 0;
    let schedules = 0;
    let unknown = false;
    const jobService = ctx.get('jobs');
    if (jobService !== undefined) {
        try {
            jobs = jobService.list(sessionId)
                .filter(row => row.owner === sessionId && (row.status === 'running' || row.status === 'stopping'))
                .length;
        }
        catch {
            unknown = true;
        }
    }
    const subagentService = ctx.get('subagents');
    if (subagentService !== undefined) {
        try {
            const rows = await subagentService.listDescendants(sessionId);
            subagents = rows.filter(row => row.kind === 'child' && row.activity === 'running').length;
        }
        catch {
            unknown = true;
        }
    }
    const scheduleService = ctx.get('schedule');
    if (scheduleService !== undefined) {
        try {
            const page = await scheduleService.list({ active: true, limit: 500 });
            schedules = page.items
                .filter(row => row.status === 'active' && (row.involvedSessionIds ?? []).includes(sessionId))
                .length;
        }
        catch {
            unknown = true;
        }
    }
    return { jobs, subagents, schedules, unknown };
}
