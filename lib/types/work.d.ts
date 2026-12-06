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
    readonly jobs: number;
    /** Descendant subagents catalogued as `running`. */
    readonly subagents: number;
    /** Active Host tasks that name this session as involved. */
    readonly schedules: number;
    /** A registry read failed; `false` only when every registry answered. */
    readonly unknown: boolean;
}
/** The context subset the counter reads. */
export interface WorkContext {
    /** Resolve a service by name; an unmounted service answers undefined. */
    get(name: string): unknown;
}
/**
 * Count the live work one session owns.
 * @param ctx - plugin context carrying the optional registries.
 * @param sessionId - the session whose ownership is counted.
 * @returns per-registry counts and whether any read failed.
 */
export declare function countOwnedWork(ctx: WorkContext, sessionId: string): Promise<OwnedWork>;
