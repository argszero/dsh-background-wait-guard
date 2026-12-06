/**
 * Background-wait guard for the dsh harness.
 *
 * A turn can close while the final assistant message says it is waiting for a
 * background job — after the job's result already arrived as an ordinary
 * foreground tool result, or after the job was killed, or when no job was ever
 * started. Nothing wakes the agent afterwards: no job, no subagent and no
 * scheduled task is going to deliver anything to this session, so the answer
 * the model promised never comes and the session sits idle.
 *
 * The harness documents the seam for exactly this policy in the agent-loop
 * package: `agent/turn-stopping` is awaited before the turn boundary commits,
 * and "a listener that objects steers (`agent.steer(...)`) and the machine
 * re-reads its inbox: fresh steering runs another step". The guard uses it
 * directly. It reads the last durable `assistant/message`, asks the three
 * registries whether this session owns any live work, and — only when the text
 * claims a background wait and the count is zero — steers a notice that says
 * nothing will wake the session, so the model answers from what it already has.
 *
 * The plugin resolves `jobs`, `subagents` and `schedule` with `ctx.get()` at
 * call time instead of a hard `inject`, because a profile that mounts none of
 * them is a valid composition: an absent registry owns no work, which is the
 * answer this guard needs. A failed read is different from an empty one and
 * suppresses the notice, so a guard that cannot see never nags.
 *
 * @module
 */
export * from './detect.js';
export * from './work.js';
/** Cordis plugin name used by loader diagnostics. */
export declare const name = "background-wait-guard";
/**
 * No service is a hard requirement: every registry the guard reads is optional,
 * and the seam itself (`agent/turn-stopping`) exists in any composition that
 * runs an agent.
 */
export declare const inject: readonly string[];
/** The Cordis name this plugin's counters are provided under. */
export declare const SERVICE_NAME = "backgroundWaitGuard";
/** The source kind stamped on the notice the guard steers. */
export declare const SOURCE_KIND = "background-wait-guard";
/** What the model reads when the guard objects. */
export declare const NOTICE: string;
/** The properties this plugin is honest about not having. */
export declare const BLIND_SPOTS: readonly string[];
/** What a profile layer may set. */
export interface GuardSettings {
    /**
     * `steer` (default) sends the notice, `observe` counts what `steer` would do
     * and changes nothing, `off` provides the service and installs no listener.
     *
     * Declared as a free string rather than a union on purpose: a union would
     * make a misspelling fail the mount, and a guard whose typo takes the
     * deployment down is worse than one that still guards. `normalizeConfig`
     * resolves the value and reports an unrecognised one.
     */
    mode?: string;
    /** Whether the plugin writes its decisions to the host log. Defaults to true. */
    report?: boolean;
}
/** One validation issue in the Standard Schema shape Cordis reads. */
export interface ConfigIssue {
    /** Human-readable reason, shown by the loader when the mount fails. */
    readonly message: string;
}
/** The plugin's settings schema, in Standard Schema v1 form. */
export interface ConfigSchema {
    readonly '~standard': {
        readonly version: 1;
        readonly vendor: string;
        validate(value: unknown): {
            readonly value: GuardSettings;
        } | {
            readonly issues: readonly ConfigIssue[];
        };
    };
}
/**
 * Plugin settings, validated by Cordis through `Config['~standard'].validate`.
 *
 * Hand-written rather than imported: the loader entry must not runtime-import a
 * package the tarball does not ship, and a plain install should not carry a
 * schema library for two keys.
 */
export declare const Config: ConfigSchema;
/** Resolved settings. */
export interface GuardConfig {
    /** Resolved mode. */
    readonly mode: 'steer' | 'observe' | 'off';
    /** Whether decisions are logged. */
    readonly report: boolean;
}
/** Counters a profile can read to see what the guard did. */
export interface GuardCounters {
    /** Turn boundaries the listener observed. */
    readonly turns: number;
    /** Turns whose final message claimed a background wait. */
    readonly claims: number;
    /** Claims cleared because the session owns live work. */
    readonly liveWork: number;
    /** Notices steered (or, in `observe` mode, that would have been). */
    readonly steered: number;
    /** Claims already handled earlier in the same turn. */
    readonly suppressed: number;
    /** Registry reads that failed, or steer calls that threw. */
    readonly failed: number;
}
/** The value the plugin supplies as `ctx.backgroundWaitGuard`. */
export interface GuardService {
    /** A copy of every counter, safe to log or compare. */
    snapshot(): GuardSnapshot;
}
/** What one `snapshot()` reports. */
export interface GuardSnapshot extends GuardCounters {
    /** The mode in force. */
    readonly mode: GuardConfig['mode'];
}
/** Resolve a loader-supplied config, falling back to `steer` on a typo. */
export declare function normalizeConfig(config: unknown): GuardConfig;
/** The context subset the plugin uses. The loader supplies the real one. */
export interface GuardContext {
    /** Subscribe to an event; the payload shape depends on the event. */
    on(event: string, listener: (...args: never[]) => unknown): unknown;
    /** Resolve a service by name. */
    get(name: string): unknown;
    /** Register the plugin's counters under a name. */
    provide(name: string, value: unknown): void;
    /** Host logger. */
    logger: {
        info(message: string): void;
        debug(message: string): void;
        warn(message: string): void;
    };
}
/** Build the notice message the guard steers. */
export declare function createNotice(): unknown;
/** Install the guard. */
export declare function apply(ctx: GuardContext, config?: unknown): void;
/** The loader entry: cordis mounts this object for a row that names the package. */
declare const _default: {
    name: string;
    inject: readonly string[];
    apply: typeof apply;
};
export default _default;
