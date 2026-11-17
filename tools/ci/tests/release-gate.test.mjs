// SPDX-License-Identifier: Apache-2.0
// The release gate (tools/ci/release-gate.mjs; docs/testing/ci.md, Release gate), against a
// mocked GitHub API.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { FULL_WORKFLOW, PUSH_WORKFLOWS, parseRepo, releaseGate } from '../release-gate.mjs'

const repo = 'gladoffice/gladoffice'
const sha = 'a'.repeat(40)
const api = 'https://api.github.test'
const server = 'https://github.test'

let next = 1
/** a workflow run as the API lists it */
const run = (fields) => {
  const id = next++
  return {
    id,
    run_number: id,
    event: 'push',
    status: 'completed',
    conclusion: 'success',
    head_sha: sha,
    html_url: `${server}/${repo}/actions/runs/${id}`,
    created_at: new Date(Date.UTC(2026, 10, 17, 0, id)).toISOString(),
    ...fields,
  }
}

/**
 * A fetch that answers the gate's requests from `runs` (workflow file -> runs) and records
 * them. `dispatch` is the dispatch answer: a run's details (200) or null (204).
 */
function github({ runs = {}, dispatch = null, refSha = sha } = {}) {
  const calls = []
  const fetch = async (url, init = {}) => {
    const method = init.method ?? 'GET'
    calls.push({ method, url: String(url), body: init.body && JSON.parse(init.body), init })
    const path = String(url).slice(api.length)
    const json = (body, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      })
    let m
    if (
      method === 'GET' &&
      (m = /^\/repos\/[^/]+\/[^/]+\/actions\/workflows\/([^/]+)\/runs\?(.*)$/.exec(path))
    ) {
      const query = new URLSearchParams(m[2])
      assert.equal(query.get('head_sha'), sha)
      return json({ total_count: 0, workflow_runs: runs[m[1]] ?? [] })
    }
    if (method === 'GET' && /^\/repos\/[^/]+\/[^/]+\/commits\/.+$/.test(path))
      return json({ sha: refSha })
    if (method === 'POST' && /\/actions\/workflows\/[^/]+\/dispatches$/.test(path))
      return dispatch
        ? json({ workflow_run_id: 99, run_url: `${api}/x`, html_url: dispatch })
        : new Response(null, { status: 204 })
    return json({ message: 'Not Found' }, 404)
  }
  return { fetch, calls }
}

const green = () => ({
  'ci.yml': [run({})],
  'web.yml': [run({})],
  [FULL_WORKFLOW]: [run({ event: 'schedule' })],
})
const gate = (fetch, options = {}) =>
  releaseGate({ sha, repo, ref: 'v1.0.0', token: 't0ken', fetch, api, server, ...options })

test('the push tier is ci.yml and web.yml and the full tier full.yml, all of them workflows', () => {
  assert.deepEqual(PUSH_WORKFLOWS, ['ci.yml', 'web.yml'])
  assert.equal(FULL_WORKFLOW, 'full.yml')
  for (const name of [...PUSH_WORKFLOWS, FULL_WORKFLOW]) {
    const file = new URL(`../../../.github/workflows/${name}`, import.meta.url)
    assert.ok(existsSync(file), name)
    assert.match(readFileSync(file, 'utf8'), /workflow_dispatch:/, name)
  }
})

test('a commit whose push tier and full suite both passed is released', async () => {
  const { fetch, calls } = github({ runs: green() })
  const result = await gate(fetch)
  assert.equal(result.ok, true, result.lines.join('\n'))
  assert.equal(result.lines.filter((line) => line.startsWith('PASS')).length, 3)
  assert.ok(calls.every((call) => call.method === 'GET'))
  // asks for the runs of exactly that commit, with the token
  for (const call of calls) {
    assert.match(call.url, new RegExp(`head_sha=${sha}`))
    assert.equal(call.init.headers.authorization, 'Bearer t0ken')
  }
})

test('without a full run on the commit the gate starts one on the ref and fails with its link', async () => {
  const runs = green()
  runs[FULL_WORKFLOW] = []
  const url = `${server}/${repo}/actions/runs/4242`
  const { fetch, calls } = github({ runs, dispatch: url })
  const result = await gate(fetch)
  assert.equal(result.ok, false)
  assert.ok(
    result.lines.includes(
      `FAIL full suite not green on ${sha}; started run ${url}; re-run the release when it passes`,
    ),
    result.lines.join('\n'),
  )
  const post = calls.filter((call) => call.method === 'POST')
  assert.equal(post.length, 1)
  assert.equal(post[0].url, `${api}/repos/${repo}/actions/workflows/full.yml/dispatches`)
  assert.equal(post[0].body.ref, 'v1.0.0')
})

test('when the dispatch answers without the run, the link is the workflow page', async () => {
  const runs = green()
  runs[FULL_WORKFLOW] = []
  const { fetch } = github({ runs, dispatch: null })
  const result = await gate(fetch)
  assert.ok(
    result.lines.includes(
      `FAIL full suite not green on ${sha}; started run ${server}/${repo}/actions/workflows/full.yml; re-run the release when it passes`,
    ),
    result.lines.join('\n'),
  )
})

test('a full run still going or failed is reported, and none is started', async () => {
  for (const [state, fields, words] of [
    ['running', { status: 'in_progress', conclusion: null }, 'still running'],
    ['queued', { status: 'queued', conclusion: null }, 'still running'],
    ['failed', { conclusion: 'failure' }, 'failed'],
  ]) {
    const runs = green()
    runs[FULL_WORKFLOW] = [run({ event: 'workflow_dispatch', ...fields })]
    const { fetch, calls } = github({ runs, dispatch: 'unused' })
    const result = await gate(fetch)
    assert.equal(result.ok, false, state)
    const line = result.lines.find((l) => l.startsWith('FAIL full suite'))
    assert.match(line, new RegExp(`${words} on ${sha}: ${runs[FULL_WORKFLOW][0].html_url}`), state)
    assert.ok(!calls.some((call) => call.method === 'POST'), state)
  }
})

test('one green full run is enough, even beside a failed one on the same commit', async () => {
  const runs = green()
  runs[FULL_WORKFLOW] = [run({ conclusion: 'failure' }), run({ event: 'workflow_dispatch' })]
  const { fetch } = github({ runs })
  assert.equal((await gate(fetch)).ok, true)
})

test('the push tier must have passed on the commit itself: pull-request runs do not count', async () => {
  for (const [name, runsOf, words] of [
    ['missing', [], 'has no run'],
    ['pull request only', [run({ event: 'pull_request' })], 'has no run'],
    ['failed', [run({ conclusion: 'failure' })], 'failed'],
    ['cancelled', [run({ conclusion: 'cancelled' })], 'failed'],
    ['running', [run({ status: 'in_progress', conclusion: null })], 'still running'],
  ]) {
    const runs = green()
    runs['web.yml'] = runsOf
    const { fetch } = github({ runs })
    const result = await gate(fetch)
    assert.equal(result.ok, false, name)
    assert.ok(
      result.lines.some(
        (line) => line.startsWith('FAIL push tier web.yml') && line.includes(words),
      ),
      `${name}: ${result.lines.join('\n')}`,
    )
    assert.ok(
      result.lines.some((line) => line.startsWith('PASS push tier ci.yml')),
      name,
    )
  }
})

test('no run is started without a ref, with --no-dispatch, or when the ref is not at the commit', async () => {
  for (const [name, options, refSha, words] of [
    ['no ref', { ref: undefined }, sha, 'pass --ref'],
    ['no dispatch', { dispatch: false }, sha, 'no run there'],
    ['moved ref', {}, 'b'.repeat(40), `v1.0.0 is at ${'b'.repeat(40)}`],
  ]) {
    const runs = green()
    runs[FULL_WORKFLOW] = []
    const { fetch, calls } = github({ runs, dispatch: 'unused', refSha })
    const result = await gate(fetch, options)
    assert.equal(result.ok, false, name)
    assert.ok(
      result.lines.some((line) => line.startsWith('FAIL full suite') && line.includes(words)),
      `${name}: ${result.lines.join('\n')}`,
    )
    assert.ok(!calls.some((call) => call.method === 'POST'), name)
  }
})

test('an API error stops the gate with its status', async () => {
  const fetch = async () => new Response('{"message":"Bad credentials"}', { status: 401 })
  await assert.rejects(gate(fetch), /401.*Bad credentials/)
})

test('the gate wants a full commit hash and a repository', async () => {
  const { fetch } = github({ runs: green() })
  await assert.rejects(gate(fetch, { sha: 'abc123' }), /full 40-character commit/)
  await assert.rejects(gate(fetch, { repo: '' }), /repository/)
})

test('the repository is read from a GitHub remote URL', () => {
  assert.equal(parseRepo('https://github.com/gladoffice/gladoffice.git'), repo)
  assert.equal(parseRepo('https://github.com/gladoffice/gladoffice'), repo)
  assert.equal(parseRepo('git@github.com:gladoffice/gladoffice.git'), repo)
  assert.equal(parseRepo('ssh://git@github.com/gladoffice/gladoffice.git'), repo)
  assert.equal(parseRepo('/home/someone/repo'), undefined)
})
