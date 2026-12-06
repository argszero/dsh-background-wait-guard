import assert from 'node:assert/strict'
import test from 'node:test'

import { assistantText, detectWaitClaim, sentences } from '../lib/detect.js'

test('a closing claim about a background job is detected', () => {
  const claim = detectWaitClaim('The build is done. I am still waiting for the background job to report its result.')
  assert.ok(claim)
  assert.match(claim.sentence, /background job/)
})

test('a wait on the user is not a background wait', () => {
  assert.equal(detectWaitClaim('I am waiting for your confirmation before I continue.'), undefined)
})

test('a negated claim is not a claim', () => {
  assert.equal(detectWaitClaim('Nothing is waiting on a background job, so here is the answer.'), undefined)
  assert.equal(detectWaitClaim('I am not waiting for any background job.'), undefined)
  assert.equal(detectWaitClaim('The background job already completed and its output is above.'), undefined)
})

test('the reported wording is detected', () => {
  // The exact closing message from discussion #15030.
  const claim = detectWaitClaim('Still waiting for the 3 reruns; the background job will notify me when it ends. Nothing else to do now.')
  assert.ok(claim)
  assert.match(claim.sentence, /will notify me when it ends/)
})

test('a subagent and a scheduled task count as background work', () => {
  assert.ok(detectWaitClaim('I will report back when the subagent finishes.'))
  assert.ok(detectWaitClaim('Still waiting on the scheduled task to fire.'))
  assert.ok(detectWaitClaim('Awaiting the workflow run.'))
})

test('the last claim wins over an earlier mention', () => {
  const claim = detectWaitClaim('Earlier I was waiting for the subagent. Here is the final answer.')
  // The earlier sentence has the verb and the noun; the later one has neither,
  // so the earlier claim is still the only one — scanning backwards must find it.
  assert.ok(claim)
  assert.match(claim.sentence, /subagent/)
})

test('fenced code is not a claim', () => {
  const text = 'Run this:\n\n```sh\nwaiting for background job #3\n```\n\nThe command prints a status line.'
  assert.equal(detectWaitClaim(text), undefined)
})

test('sentences split on punctuation and newlines', () => {
  assert.deepEqual(sentences('One. Two!\nThree'), ['One.', 'Two!', 'Three'])
})

test('assistant text joins text blocks and ignores reasoning', () => {
  const content = [
    { type: 'reasoning', text: 'thinking about the job' },
    { type: 'text', text: 'first' },
    { type: 'text', text: 'second' },
  ]
  assert.equal(assistantText(content), 'first\nsecond')
})

test('a message with no text blocks has no visible text', () => {
  assert.equal(assistantText([{ type: 'reasoning', text: 'only thinking' }]), undefined)
  assert.equal(assistantText([{ type: 'text', text: '   ' }]), undefined)
})
