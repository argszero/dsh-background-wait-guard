/**
 * Mutation arms for the delivery notes: each one removes a single guard from
 * the built output, runs the suite, and reports which tests noticed.
 *
 * A test that stays green under the mutation it is supposed to cover was not
 * measuring that guard. Every mutation must name at least one failing test.
 *
 * Usage: node scripts/mutate.mjs
 */

import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

const mutations = [
  {
    name: 'ownership fence removed (live work no longer suppresses)',
    file: 'lib/index.js',
    from: 'if (work.jobs + work.subagents + work.schedules > 0) {',
    to: 'if (false) {',
  },
  {
    name: 'negation guard removed',
    file: 'lib/detect.js',
    from: 'if (NEGATION.test(sentence))',
    to: 'if (false)',
  },
  {
    name: 'per-turn cap removed',
    file: 'lib/index.js',
    from: 'if (fired.get(sessionId) === payload.turn) {',
    to: 'if (false) {',
  },
  {
    name: 'owner fence removed in the job counter',
    file: 'lib/work.js',
    from: 'row.owner === sessionId &&',
    to: '',
  },
  {
    name: 'fail-open on an unreadable registry removed',
    file: 'lib/index.js',
    from: 'if (work.unknown) {',
    to: 'if (false) {',
  },
]

/** Run the suite and return the failing test names. */
function runSuite() {
  try {
    execFileSync(process.execPath, ['--test', 'test/detect.spec.mjs', 'test/plugin.spec.mjs'], {
      cwd: root,
      encoding: 'utf8',
      stdio: 'pipe',
    })
    return []
  } catch (error) {
    const output = `${error.stdout ?? ''}${error.stderr ?? ''}`
    return output
      .split('\n')
      .filter(line => line.includes('✖'))
      .map(line => line.replace(/^.*✖\s*/, '').replace(/\s*\(.*$/, ''))
  }
}

const baseline = runSuite()
if (baseline.length > 0) {
  console.error('baseline is not green; fix the suite before measuring mutations:', baseline)
  process.exit(1)
}

let missed = 0
for (const mutation of mutations) {
  const path = join(root, mutation.file)
  const original = readFileSync(path, 'utf8')
  if (!original.includes(mutation.from)) {
    console.error(`NOT FOUND in ${mutation.file}: ${mutation.from}`)
    missed += 1
    continue
  }
  writeFileSync(path, original.replace(mutation.from, mutation.to))
  try {
    const failing = runSuite()
    console.log(`${failing.length === 0 ? 'SILENT' : 'CAUGHT'}: ${mutation.name}`)
    for (const name of failing) console.log(`  - ${name}`)
    if (failing.length === 0) missed += 1
  } finally {
    writeFileSync(path, original)
  }
}

process.exit(missed === 0 ? 0 : 1)
