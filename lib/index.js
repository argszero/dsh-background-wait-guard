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
import { randomUUID } from 'node:crypto';
import { assistantText, detectWaitClaim } from './detect.js';
import { countOwnedWork } from './work.js';
export * from './detect.js';
export * from './work.js';
/** Cordis plugin name used by loader diagnostics. */
export const name = 'background-wait-guard';
/**
 * No service is a hard requirement: every registry the guard reads is optional,
 * and the seam itself (`agent/turn-stopping`) exists in any composition that
 * runs an agent.
 */
export const inject = [];
/** The Cordis name this plugin's counters are provided under. */
export const SERVICE_NAME = 'backgroundWaitGuard';
/** The source kind stamped on the notice the guard steers. */
export const SOURCE_KIND = 'background-wait-guard';
/** What the model reads when the guard objects. */
export const NOTICE = [
    'You are ending the turn while saying you are waiting on background work, but this session owns none:',
    'no running background job, no running subagent, and no active scheduled task.',
    'Nothing will wake you, so the answer you are waiting for will never arrive.',
    'If the result was already delivered earlier in this conversation, read it and answer now.',
    'If the work still has to happen, start it in this turn and report what you started.',
    'Do not end the turn on a wait that has nothing behind it.',
].join(' ');
/** The properties this plugin is honest about not having. */
export const BLIND_SPOTS = [
    'It reads the last durable assistant message only. A turn whose final step produced no visible text has no claim to check, and the guard stays silent.',
    'It matches wording, not intent. A sentence with a wait verb and a background-work noun is a claim; a claim worded in a way this list does not cover passes through.',
    'It counts work the session owns. A job owned by another session, or a Host task that does not name this session, cannot wake it and does not suppress the notice.',
    'It reads the schedule page of active tasks and asks whether this session is named among the task\'s involved sessions; a task created with a `new` target is not involved with this session.',
    'A registry read that throws suppresses the notice rather than risking a false accusation. The service snapshot counts those reads under `failed`.',
    'It fires at most once per turn. A model that answers the notice with the same claim again ends the turn; the guard does not loop.',
    'It cannot recover a turn that already closed. It objects before the boundary commits; a session that ended before the plugin was mounted stays ended.',
];
const fail = (message) => ({ issues: [{ message }] });
/**
 * Plugin settings, validated by Cordis through `Config['~standard'].validate`.
 *
 * Hand-written rather than imported: the loader entry must not runtime-import a
 * package the tarball does not ship, and a plain install should not carry a
 * schema library for two keys.
 */
export const Config = {
    '~standard': {
        version: 1,
        vendor: 'background-wait-guard',
        validate(value) {
            if (value === undefined || value === null)
                return { value: {} };
            if (typeof value !== 'object' || Array.isArray(value))
                return fail('config must be an object');
            const raw = value;
            if (raw.mode !== undefined && typeof raw.mode !== 'string')
                return fail('"mode" must be a string');
            if (raw.report !== undefined && typeof raw.report !== 'boolean')
                return fail('"report" must be a boolean');
            return {
                value: {
                    ...(typeof raw.mode === 'string' ? { mode: raw.mode } : {}),
                    ...(typeof raw.report === 'boolean' ? { report: raw.report } : {}),
                },
            };
        },
    },
};
/** Resolve a loader-supplied config, falling back to `steer` on a typo. */
export function normalizeConfig(config) {
    const raw = (config ?? {});
    const mode = raw.mode;
    const resolved = mode === 'observe' || mode === 'off' ? mode : 'steer';
    return {
        mode: resolved,
        report: typeof raw.report === 'boolean' ? raw.report : true,
    };
}
/** Deep-freeze a notice the way the harness freezes its own messages. */
function freeze(value) {
    if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
        for (const member of Object.values(value))
            freeze(member);
        Object.freeze(value);
    }
    return value;
}
/** Build the notice message the guard steers. */
export function createNotice() {
    return freeze({
        id: randomUUID(),
        role: 'user',
        content: [{ type: 'text', text: NOTICE }],
        source: {
            kind: SOURCE_KIND,
            form: 'notice',
            summary: 'turn ended on a background wait this session does not own',
        },
    });
}
/** Install the guard. */
export function apply(ctx, config = {}) {
    const settings = normalizeConfig(config);
    let turns = 0;
    let claims = 0;
    let liveWork = 0;
    let steered = 0;
    let suppressed = 0;
    let failed = 0;
    const last = new Map();
    const fired = new Map();
    const say = (level, message) => {
        if (!settings.report)
            return;
        if (level === 'info')
            ctx.logger.info(`background-wait-guard: ${message}`);
        else
            ctx.logger.warn(`background-wait-guard: ${message}`);
    };
    const service = {
        snapshot: () => ({ mode: settings.mode, turns, claims, liveWork, steered, suppressed, failed }),
    };
    ctx.provide(SERVICE_NAME, service);
    if (settings.mode === 'off') {
        say('info', 'mode is off: no listener installed');
        return;
    }
    ctx.on('session/event', (session, event) => {
        if (event.type !== 'assistant/message')
            return;
        const content = event.data?.message?.content;
        if (content === undefined)
            return;
        const text = assistantText(content);
        if (text !== undefined)
            last.set(String(session.id), text);
    });
    ctx.on('agent/turn-stopping', async (payload) => {
        turns += 1;
        const sessionId = String(payload.agent.session.id);
        const text = last.get(sessionId);
        if (text === undefined)
            return;
        const claim = detectWaitClaim(text);
        if (claim === undefined)
            return;
        claims += 1;
        let work;
        try {
            work = await countOwnedWork(ctx, sessionId);
        }
        catch {
            failed += 1;
            return;
        }
        if (work.jobs + work.subagents + work.schedules > 0) {
            liveWork += 1;
            return;
        }
        if (work.unknown) {
            failed += 1;
            return;
        }
        if (fired.get(sessionId) === payload.turn) {
            suppressed += 1;
            return;
        }
        fired.set(sessionId, payload.turn);
        steered += 1;
        if (settings.mode === 'observe') {
            say('info', `turn ${String(payload.turn)} ended on a background wait with no owned work; notice withheld because mode is observe`);
            return;
        }
        try {
            payload.agent.steer(createNotice());
            say('info', `turn ${String(payload.turn)} ended on a background wait with no owned work; steered a notice`);
        }
        catch (error) {
            failed += 1;
            say('warn', `could not steer the notice: ${String(error)}`);
        }
    });
    say('info', `installed on agent/turn-stopping in ${settings.mode} mode`);
}
/** The loader entry: cordis mounts this object for a row that names the package. */
export default { name, inject, apply };
