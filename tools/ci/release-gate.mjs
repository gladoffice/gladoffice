#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * The release gate (docs/testing/ci.md, Release gate): a commit is released or deployed
 * only when the push tier (ci.yml and web.yml) passed on it and the full tier (full.yml)
 * passed on it too. Nothing is rerun here; the gate reads the runs through the GitHub API.
 * When the full tier never ran on the commit, the gate starts it on the ref (a branch or
 * tag at that commit) and fails, so the release is re-run once it passes.
 *
 *   node tools/ci/release-gate.mjs [--sha <commit>] [--ref <branch or tag>] [--repo owner/name] [--no-dispatch]
 *
 * --sha    the commit (default: HEAD)
 * --ref    where to start a missing full run [GITHUB_REF_NAME] (default: the current branch)
 * --repo   owner/name [GITHUB_REPOSITORY] (default: from the origin remote)
 * The token is GITHUB_TOKEN or GH_TOKEN, else `gh auth token`; starting a run needs the
 * `actions: write` permission. Prints one PASS or FAIL line per tier and workflow; exits 0
 * when all pass, 1 when any fails, 2 on a usage or API error.
 */
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

/** the push tier's workflows: every push to main runs both */
export const PUSH_WORKFLOWS = ['ci.yml', 'web.yml']
/** the full tier's workflow: nightly, and on demand */
export const FULL_WORKFLOW = 'full.yml'

/** `owner/name` of a GitHub remote URL, or undefined */
export function parseRepo(url) {
  return /github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(url)?.[1]
}

/**
 * The state of a workflow on the commit, from its runs: green when one run passed, else
 * running when one has not finished, else red (the newest run), else missing.
 */
function verdict(runs) {
  const passed = runs.find((r) => r.status === 'completed' && r.conclusion === 'success')
  if (passed) return { state: 'green', run: passed }
  const going = runs.find((r) => r.status !== 'completed')
  if (going) return { state: 'running', run: going }
  const newest = [...runs].sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
  return newest ? { state: 'red', run: newest } : { state: 'missing' }
}

/**
 * Checks `sha` in `repo` and, when the full tier never ran there, starts it on `ref`
 * (unless `dispatch` is false). Resolves to `{ ok, lines }`; rejects on an API error.
 * @param {{ sha?: string, repo?: string, ref?: string, token?: string, dispatch?: boolean,
 *   fetch?: typeof globalThis.fetch, api?: string, server?: string }} options
 */
export async function releaseGate({
  sha,
  repo,
  ref,
  token,
  dispatch = true,
  fetch = globalThis.fetch,
  api = 'https://api.github.com',
  server = 'https://github.com',
}) {
  if (!/^[0-9a-f]{40}$/.test(sha ?? ''))
    throw new Error(`--sha must be a full 40-character commit hash, not ${sha}`)
  if (!/^[^/\s]+\/[^/\s]+$/.test(repo ?? ''))
    throw new Error(`No GitHub repository (owner/name): ${repo}`)
  const headers = {
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  }
  const call = async (method, path, body) => {
    const response = await fetch(`${api}/repos/${repo}${path}`, {
      method,
      headers: body ? { ...headers, 'content-type': 'application/json' } : headers,
      body: body ? JSON.stringify(body) : undefined,
    })
    const text = await response.text()
    if (!response.ok) throw new Error(`GitHub API ${method} ${path}: ${response.status} ${text}`)
    return text ? JSON.parse(text) : null
  }
  const runsOf = async (workflow) =>
    (await call('GET', `/actions/workflows/${workflow}/runs?head_sha=${sha}&per_page=100`))
      .workflow_runs

  const lines = []
  for (const workflow of PUSH_WORKFLOWS) {
    // a pull request's run tested a merge commit, not this one
    const { state, run } = verdict(
      (await runsOf(workflow)).filter((r) => r.event !== 'pull_request'),
    )
    const at = run ? `: ${run.html_url}` : ''
    lines.push(
      {
        green: `PASS push tier ${workflow}${at}`,
        running: `FAIL push tier ${workflow} still running on ${sha}${at}; re-run the release when it passes`,
        red: `FAIL push tier ${workflow} failed on ${sha}${at}`,
        missing: `FAIL push tier ${workflow} has no run on ${sha}; only commits pushed to main are released`,
      }[state],
    )
  }

  const { state, run } = verdict(await runsOf(FULL_WORKFLOW))
  if (state === 'green') lines.push(`PASS full suite ${FULL_WORKFLOW}: ${run.html_url}`)
  else if (state === 'running')
    lines.push(
      `FAIL full suite still running on ${sha}: ${run.html_url}; re-run the release when it passes`,
    )
  else if (state === 'red')
    lines.push(
      `FAIL full suite failed on ${sha}: ${run.html_url}; fix it or re-run its failed jobs, then re-run the release`,
    )
  else lines.push(`FAIL ${await startFull()}`)

  async function startFull() {
    const missing = `full suite not green on ${sha}`
    if (!dispatch) return `${missing}; no run there (starting one is off)`
    if (!ref) return `${missing}; no run there; pass --ref <branch or tag> to start one`
    const at = (await call('GET', `/commits/${encodeURIComponent(ref)}`)).sha
    if (at !== sha) return `${missing}; no run there, and ${ref} is at ${at}, not this commit`
    const started = await call('POST', `/actions/workflows/${FULL_WORKFLOW}/dispatches`, {
      ref,
      // the run's link in the answer (older API versions answer 204 without it)
      return_run_details: true,
    })
    const url = started?.html_url ?? `${server}/${repo}/actions/workflows/${FULL_WORKFLOW}`
    return `${missing}; started run ${url}; re-run the release when it passes`
  }

  return { ok: lines.every((line) => line.startsWith('PASS')), lines }
}

function git(args) {
  try {
    return execFileSync('git', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return undefined
  }
}

function ghToken() {
  try {
    return execFileSync('gh', ['auth', 'token'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return undefined
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      sha: { type: 'string' },
      ref: { type: 'string' },
      repo: { type: 'string' },
      'no-dispatch': { type: 'boolean', default: false },
    },
  })
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD'])
  const result = await releaseGate({
    sha: git(['rev-parse', values.sha ?? 'HEAD']) ?? values.sha,
    ref: values.ref ?? (process.env.GITHUB_REF_NAME || (branch !== 'HEAD' ? branch : undefined)),
    repo:
      values.repo ??
      (process.env.GITHUB_REPOSITORY || parseRepo(git(['remote', 'get-url', 'origin']) ?? '')),
    token: process.env.GITHUB_TOKEN || process.env.GH_TOKEN || ghToken(),
    dispatch: !values['no-dispatch'],
    api: process.env.GITHUB_API_URL || undefined,
    server: process.env.GITHUB_SERVER_URL || undefined,
  })
  for (const line of result.lines) console.log(line)
  return result.ok ? 0 : 1
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.error(error.message)
      process.exit(2)
    },
  )
