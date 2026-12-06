# @argszero/dsh-background-wait-guard

Stop a dsh turn from closing on a background wait that has nothing behind it.

The guard listens on `agent/turn-stopping`, reads the turn's last durable
assistant message, and — when that message says it is waiting for a background
job, subagent or scheduled task while this session owns no running one — steers
a notice before the boundary commits. The model then answers from the result it
already has instead of leaving the session idle.

It answers [deepseek-harness discussion #15030](https://github.com/deepseek-ai/deepseek-harness/discussions/15030).

## The gap

A root agent ended its turn with "still waiting for the background job". The
job's result had already arrived eight seconds earlier as an ordinary
foreground tool result, and the session owned no running job and no subagent.
Nothing was ever going to wake it, so the promised answer never came and the
session sat idle for about ninety minutes.

The harness has the seam for this policy and says so in
`packages/core/agent-loop/README.md`: a turn-stopping listener that objects
steers, and the loop re-reads its inbox, running another step. Nothing in the
composition uses that seam to check a claimed wait, which is what this package
adds.

## What it checks

Before the turn closes it asks three registries whether the session owns live
work:

| registry | counted as live work |
|---|---|
| `jobs` | a job whose `owner` is this session and whose status is `running` or `stopping` |
| `subagents` | a descendant catalogued with `activity: 'running'` |
| `schedule` | an `active` task that names this session in `involvedSessionIds` |

A job owned by another session, a settled job, an inactive subagent and a Host
task about a different session all count as no work — none of them will deliver
to this session.

The message check is narrow on purpose: a sentence must carry both a wait verb
(`waiting`, `awaiting`, `still running`, `report back`, …) and a background-work
noun (`background job`, `job_output`, `subagent`, `scheduled task`, …), and must
not carry a negation. Fenced code is ignored. Only the last assistant message
of the turn is read, so a claim followed by a real answer does not fire.

## Install

The package ships a bundle patch, so it is mounted like any other dsh plugin:

```sh
dsh plugin add @argszero/dsh-background-wait-guard
```

or, from a profile that pins git sources:

```sh
npm install github:argszero/dsh-background-wait-guard#v0.1.1
```

The patch mounts one row with an empty config. Nothing else is required: the
three registries are resolved at call time and a composition that mounts none
of them still works.

## Settings

| key | default | meaning |
|---|---|---|
| `mode` | `steer` | `steer` sends the notice, `observe` counts what it would do, `off` installs no listener |
| `report` | `true` | write decisions to the host log |

A misspelled `mode` resolves to `steer` and is reported, because a guard whose
typo silently disables it is worse than one that still guards.

The plugin provides `ctx.backgroundWaitGuard.snapshot()` with counters:
`turns`, `claims`, `liveWork`, `steered`, `suppressed`, `failed`.

## What it does not do

- It reads the last durable assistant message only. A turn whose final step
  produced no visible text has no claim to check.
- It matches wording, not intent.
- A registry read that throws suppresses the notice rather than risking a false
  accusation; those reads are counted under `failed`.
- It fires at most once per turn, so a model that repeats the claim ends the
  turn rather than looping.
- It cannot reopen a turn that already closed before the plugin was mounted.

## The notice

The steered message is an ordinary user-role `notice`, the same shape the
harness uses for a model-switch notice:

```
You are ending the turn while saying you are waiting on background work, but this
session owns none: no running background job, no running subagent, and no active
scheduled task. Nothing will wake you, so the answer you are waiting for will never
arrive. If the result was already delivered earlier in this conversation, read it
and answer now. If the work still has to happen, start it in this turn and report
what you started. Do not end the turn on a wait that has nothing behind it.
```

## Verification

The suite runs against the built `lib/`:

```sh
npm test
```

The red arm is the `mode: 'off'` case: the same closing claim passes through
with nothing steered. Removing the ownership fence, the negation guard or the
per-turn cap each turns a named test red; the measurements are recorded in the
delivery notes.
