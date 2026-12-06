import assert from 'node:assert/strict'
import test from 'node:test'

import { apply, Config, NOTICE, SOURCE_KIND } from '../lib/index.js'
import { countOwnedWork } from '../lib/work.js'

/** A context double: the two subscriptions, the service registry, and a logger. */
function fakeContext(services = {}) {
  const listeners = []
  const provided = {}
  return {
    listeners,
    provided,
    get: name => services[name],
    provide(name, value) { provided[name] = value },
    on(event, handler) { listeners.push({ event, handler }) },
    logger: { info() {}, debug() {}, warn() {} },
  }
}

/** An agent double that records what the guard steered. */
function fakeAgent(id = 'session-1') {
  const steered = []
  return {
    session: { id },
    steered,
    steer(message) { steered.push(message) },
  }
}

/** Deliver one durable session event to every session/event listener. */
function emit(ctx, session, event) {
  for (const listener of ctx.listeners) {
    if (listener.event === 'session/event') listener.handler(session, event)
  }
}

/** Deliver the turn-stopping boundary. */
async function stop(ctx, agent, turn = 1) {
  for (const listener of ctx.listeners) {
    if (listener.event === 'agent/turn-stopping') await listener.handler({ agent, turn })
  }
}

/** Record one assistant message with the given visible text. */
function said(ctx, session, text) {
  emit(ctx, session, {
    type: 'assistant/message',
    data: { message: { role: 'assistant', content: [{ type: 'text', text }] } },
  })
}

test('a claim with no owned work steers one notice shaped like a harness notice', async () => {
  const ctx = fakeContext()
  apply(ctx, {})
  const agent = fakeAgent()
  said(ctx, agent.session, 'Still waiting for the background job; I will report back.')
  await stop(ctx, agent, 1)

  assert.equal(agent.steered.length, 1)
  const notice = agent.steered[0]
  assert.equal(notice.role, 'user')
  assert.equal(notice.source.kind, SOURCE_KIND)
  assert.equal(notice.source.form, 'notice')
  assert.equal(notice.content[0].text, NOTICE)
  assert.equal(typeof notice.id, 'string')
  assert.ok(Object.isFrozen(notice), 'the steered message must be frozen like createUserMessage output')
})

test('the red arm: with the guard off the same claim passes through untouched', async () => {
  const ctx = fakeContext()
  apply(ctx, { mode: 'off' })
  const agent = fakeAgent()
  said(ctx, agent.session, 'Still waiting for the background job; I will report back.')
  await stop(ctx, agent, 1)
  assert.equal(agent.steered.length, 0)
})

test('a running job owned by the session suppresses the notice', async () => {
  const jobs = { list: () => [{ owner: 'session-1', status: 'running' }] }
  const ctx = fakeContext({ jobs })
  apply(ctx, {})
  const agent = fakeAgent()
  said(ctx, agent.session, 'Waiting for the background job to finish.')
  await stop(ctx, agent, 1)
  assert.equal(agent.steered.length, 0)
})

test('a running job owned by another session does not suppress the notice', async () => {
  const jobs = { list: () => [{ owner: 'someone-else', status: 'running' }] }
  const ctx = fakeContext({ jobs })
  apply(ctx, {})
  const agent = fakeAgent()
  said(ctx, agent.session, 'Waiting for the background job to finish.')
  await stop(ctx, agent, 1)
  assert.equal(agent.steered.length, 1)
})

test('a settled job does not suppress the notice', async () => {
  const jobs = { list: () => [{ owner: 'session-1', status: 'completed' }] }
  const ctx = fakeContext({ jobs })
  apply(ctx, {})
  const agent = fakeAgent()
  said(ctx, agent.session, 'Waiting for the background job to finish.')
  await stop(ctx, agent, 1)
  assert.equal(agent.steered.length, 1)
})

test('a running subagent suppresses the notice and an inactive one does not', async () => {
  const running = fakeContext({ subagents: { listDescendants: async () => [{ kind: 'child', activity: 'running' }] } })
  apply(running, {})
  const first = fakeAgent()
  said(running, first.session, 'I will report back when the subagent finishes.')
  await stop(running, first, 1)
  assert.equal(first.steered.length, 0)

  const inactive = fakeContext({ subagents: { listDescendants: async () => [{ kind: 'child', activity: 'inactive' }] } })
  apply(inactive, {})
  const second = fakeAgent()
  said(inactive, second.session, 'I will report back when the subagent finishes.')
  await stop(inactive, second, 1)
  assert.equal(second.steered.length, 1)
})

test('an active task naming the session suppresses the notice; another session does not', async () => {
  const mine = fakeContext({ schedule: { list: async () => ({ items: [{ status: 'active', involvedSessionIds: ['session-1'] }] }) } })
  apply(mine, {})
  const first = fakeAgent()
  said(mine, first.session, 'Still waiting on the scheduled task to fire.')
  await stop(mine, first, 1)
  assert.equal(first.steered.length, 0)

  const other = fakeContext({ schedule: { list: async () => ({ items: [{ status: 'active', involvedSessionIds: ['session-2'] }] }) } })
  apply(other, {})
  const second = fakeAgent()
  said(other, second.session, 'Still waiting on the scheduled task to fire.')
  await stop(other, second, 1)
  assert.equal(second.steered.length, 1)
})

test('an ordinary closing answer is left alone', async () => {
  const ctx = fakeContext()
  apply(ctx, {})
  const agent = fakeAgent()
  said(ctx, agent.session, 'Here is the answer: the migration ran in 1.2 s.')
  await stop(ctx, agent, 1)
  assert.equal(agent.steered.length, 0)
})

test('a final answer after an earlier claim is left alone', async () => {
  const ctx = fakeContext()
  apply(ctx, {})
  const agent = fakeAgent()
  said(ctx, agent.session, 'Waiting for the background job.')
  said(ctx, agent.session, 'The job finished; here is the output.')
  await stop(ctx, agent, 1)
  assert.equal(agent.steered.length, 0)
})

test('the guard fires at most once per turn and again on the next turn', async () => {
  const ctx = fakeContext()
  apply(ctx, {})
  const agent = fakeAgent()
  said(ctx, agent.session, 'Waiting for the background job.')
  await stop(ctx, agent, 7)
  await stop(ctx, agent, 7)
  assert.equal(agent.steered.length, 1)
  await stop(ctx, agent, 8)
  assert.equal(agent.steered.length, 2)
})

test('a failing registry read suppresses the notice instead of accusing', async () => {
  const jobs = { list: () => { throw new Error('registry unavailable') } }
  const ctx = fakeContext({ jobs })
  apply(ctx, {})
  const agent = fakeAgent()
  said(ctx, agent.session, 'Waiting for the background job.')
  await stop(ctx, agent, 1)
  assert.equal(agent.steered.length, 0)
  assert.equal(ctx.provided.backgroundWaitGuard.snapshot().failed, 1)
})

test('a steer that throws does not reject the turn boundary', async () => {
  const ctx = fakeContext()
  apply(ctx, {})
  const agent = fakeAgent()
  agent.steer = () => { throw new Error('inbox closed') }
  said(ctx, agent.session, 'Waiting for the background job.')
  await assert.doesNotReject(() => stop(ctx, agent, 1))
  assert.equal(ctx.provided.backgroundWaitGuard.snapshot().failed, 1)
})

test('observe mode counts the would-be steer and changes nothing', async () => {
  const ctx = fakeContext()
  apply(ctx, { mode: 'observe' })
  const agent = fakeAgent()
  said(ctx, agent.session, 'Waiting for the background job.')
  await stop(ctx, agent, 1)
  assert.equal(agent.steered.length, 0)
  const snapshot = ctx.provided.backgroundWaitGuard.snapshot()
  assert.equal(snapshot.mode, 'observe')
  assert.equal(snapshot.steered, 1)
})

test('a misspelled mode still guards and reports steer', () => {
  const ctx = fakeContext()
  apply(ctx, { mode: 'stear' })
  assert.equal(ctx.provided.backgroundWaitGuard.snapshot().mode, 'steer')
})

test('absent registries count as no owned work', async () => {
  const work = await countOwnedWork({ get: () => undefined }, 'session-1')
  assert.deepEqual(work, { jobs: 0, subagents: 0, schedules: 0, unknown: false })
})

test('countOwnedWork fences jobs by owner and counts only live statuses', async () => {
  const work = await countOwnedWork({
    get: name => name === 'jobs'
      ? {
        list: () => [
          { owner: 'session-1', status: 'running' },
          { owner: 'session-1', status: 'stopping' },
          { owner: 'session-1', status: 'completed' },
          { owner: 'session-2', status: 'running' },
          { status: 'running' },
        ],
      }
      : undefined,
  }, 'session-1')
  assert.equal(work.jobs, 2)
  assert.equal(work.unknown, false)
})

test('a failing read is reported as unknown, not as zero work', async () => {
  const work = await countOwnedWork({
    get: name => name === 'subagents' ? { listDescendants: async () => { throw new Error('no store') } } : undefined,
  }, 'session-1')
  assert.equal(work.unknown, true)
})

test('the hand-written Config schema validates through ~standard', () => {
  const validate = Config['~standard'].validate
  assert.equal(Config['~standard'].version, 1)
  assert.deepEqual(validate(undefined), { value: {} })
  assert.deepEqual(validate({ mode: 'observe', report: false }), { value: { mode: 'observe', report: false } })
  // A typo is a string; the schema admits it and normalizeConfig resolves it to steer.
  assert.deepEqual(validate({ mode: 'stear' }), { value: { mode: 'stear' } })
  assert.ok(validate({ mode: 7 }).issues)
  assert.ok(validate('not-an-object').issues)
})
