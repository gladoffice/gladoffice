#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * The release gate (docs/RELEASE.md; docs/testing/ci.md, Release gate): a commit is tagged,
 * released or deployed only when the push tier (ci.yml and web.yml) passed on it and a
 * release-suite record covers it. The suites are started by hand, early; the gate only looks
 * up their recorded runs through the GitHub API and starts nothing.
 *
 * A record covers the commit when it is a green run of the suite the tag needs on that
 * commit, or on an ancestor when no product file changed since (release-gate.config.json).
 * When every product change since the newest green full or lite record is a site file, a
 * green Release suite (sites) on a commit with no product change after it covers the rest.
 * A formal release (`vX.Y.0`, `vX.Y.0-beta.N`; a commit without a version tag counts as one)
 * needs Release suite (full); an Alpha (`vX.Y.0-alpha.N`; owner decision, 2026-12-18), a
 * patch (`vX.Y.Z`, Z > 0) or any other pre-release (a tester build) needs full or lite.
 * The owner's emergency skip of the suite record (with a warning) comes from the release's
 * own input, never from the commit: RELEASE_GATE_OWNER_SKIP=1 in the environment (on
 * GitHub set only by the dispatch input `skip-release-suite` of desktop-release.yml; locally
 * by the owner who deploys).
 * A desktop release also needs a green Desktop suite run on the commit itself that built
 * each system it publishes (--desktop linux,windows); a web release needs none, so a desktop
 * failure never holds it up.
 *
 *   node tools/ci/release-gate.mjs [<commit, branch or tag>] [--tag <tag>] [--repo owner/name]
 *     [--desktop <systems>]
 *
 * The commit defaults to HEAD; --tag defaults to GITHUB_REF_NAME when GITHUB_REF_TYPE is
 * `tag`, else to the v* tags at the commit. --repo [GITHUB_REPOSITORY] defaults to the origin
 * remote. The token is GITHUB_TOKEN or GH_TOKEN, else `gh auth token`. Prints one line per
 * check; exits 0 when all pass, 1 when any fails, 2 on a usage or API error. On GitHub it
 * also writes `skipped=true|false` to GITHUB_OUTPUT and the lines to the step summary.
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

/** the push tier's workflows: every push to main runs both */
export const PUSH_WORKFLOWS = ['ci.yml', 'web.yml']
/** the release suites (docs/testing/ci.md): started by hand, never by a tag or a schedule */
export const SUITES = {
  full: { workflow: 'full.yml', name: 'Release suite (full)' },
  lite: { workflow: 'release-lite.yml', name: 'Release suite (lite)' },
  sites: { workflow: 'release-sites.yml', name: 'Release suite (sites)' },
}
/**
 * The desktop packages and tests, apart from the web suites so that a desktop failure never
 * holds up a web release (the owner's release order, 2026-12-14). Its run name lists the
 * systems it built: `Desktop suite (linux,windows)`.
 */
export const DESKTOP_SUITE = { workflow: 'desktop-suite.yml', name: 'Desktop suite' }
/** the desktop systems a desktop suite run built, from its name; none for another name */
export function desktopSystemsOf(title = '') {
  return /^Desktop suite \(([a-z,]+)\)$/.exec(title)?.[1].split(',') ?? []
}
/** the newest ancestor runs compared with the commit before the gate gives up */
const MAX_COMPARES = 20
/** the compare API lists at most this many files; a longer diff counts as a product change */
const MAX_FILES = 300

export const CONFIG = JSON.parse(
  readFileSync(new URL('release-gate.config.json', import.meta.url), 'utf8'),
)

/** `owner/name` of a GitHub remote URL, or undefined */
export function parseRepo(url) {
  return /github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(url)?.[1]
}

/**
 * What a tag releases: `formal` (Beta, Stable, every minor or major) needs the full suite;
 * `alpha`, `patch` and `prerelease` (a tester build) full or lite. An Alpha takes lite by
 * the owner's decision of 2026-12-18; Beta and Stable keep needing full. No tag is formal; a
 * tag that is not a version is an error.
 */
export function tagKind(tag) {
  if (!tag) return 'formal'
  const m = /^v(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(tag)
  if (!m) throw new Error(`${tag} is not a version tag (v1.2.3, v1.0.0-alpha.1)`)
  const [, , , patch, pre] = m
  if (patch === '0' && /^alpha\.\d+$/.test(pre ?? '')) return 'alpha'
  if (patch === '0' && (!pre || /^beta\.\d+$/.test(pre))) return 'formal'
  return pre ? 'prerelease' : 'patch'
}

/** the suites whose green run covers a release of `kind` */
export function suitesFor(kind) {
  return kind === 'formal' ? [SUITES.full] : [SUITES.full, SUITES.lite]
}

const extension = (path) => {
  const name = path.slice(path.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot).toLowerCase() : ''
}

/** whether a changed file can change what the release suites test (release-gate.config.json) */
export function isProduct(path, config = CONFIG) {
  if (config.productPaths.some((prefix) => path.startsWith(prefix))) return true
  if (!path.includes('/'))
    return (
      config.rootProductFiles.includes(path) ||
      config.rootProductExtensions.includes(extension(path))
    )
  return (
    config.productFolders.some((folder) => path.startsWith(folder)) &&
    !config.docExtensions.includes(extension(path))
  )
}

/** whether a product file belongs to the style, Help or docs site alone */
export function isSiteFile(path, config = CONFIG) {
  return config.sitesPaths.some((prefix) =>
    prefix.endsWith('/') ? path.startsWith(prefix) : path === prefix,
  )
}

/**
 * Checks `sha` in `repo` for a release tagged `tag` (none: formal). Resolves to
 * `{ ok, skipped, lines }`; rejects on an API error. `ownerSkip`: the owner's emergency skip
 * of the suite record, from the release's input (RELEASE_GATE_OWNER_SKIP). `desktop`: the
 * systems a desktop release publishes, which need a green Desktop suite run on `sha` itself
 * that built them all; a web release passes none.
 * @param {{ sha?: string, repo?: string, tag?: string, token?: string, ownerSkip?: boolean,
 *   desktop?: string[], fetch?: typeof globalThis.fetch, api?: string }} options
 */
export async function releaseGate({
  sha,
  repo,
  tag,
  token,
  ownerSkip = false,
  desktop = [],
  fetch = globalThis.fetch,
  api = 'https://api.github.com',
}) {
  if (!/^[0-9a-f]{40}$/.test(sha ?? ''))
    throw new Error(`the commit must be a full 40-character hash, not ${sha}`)
  if (!/^[^/\s]+\/[^/\s]+$/.test(repo ?? ''))
    throw new Error(`No GitHub repository (owner/name): ${repo}`)
  const kind = tagKind(tag)
  const headers = {
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  }
  const get = async (path) => {
    const response = await fetch(`${api}/repos/${repo}${path}`, { headers })
    const text = await response.text()
    if (!response.ok) throw new Error(`GitHub API GET ${path}: ${response.status} ${text}`)
    return JSON.parse(text)
  }
  const runsOf = async (workflow, query) =>
    (await get(`/actions/workflows/${workflow}/runs?${query}&per_page=100`)).workflow_runs.map(
      (run) => ({ ...run, workflow }),
    )
  const short = (commit) => commit.slice(0, 10)

  const lines = []
  for (const workflow of PUSH_WORKFLOWS) {
    // only the push's own run: a pull request's tested a merge commit, and one started by
    // hand has no `before`, so its changed-file checks compared nothing (docs/testing/ci.md)
    const runs = (await runsOf(workflow, `head_sha=${sha}`)).filter((r) => r.event === 'push')
    const { state, run } = verdict(runs)
    const at = run ? `: ${run.html_url}` : ''
    // the owner's skip also lets a red or unfinished push tier through, loudly (owner
    // decision, 2026-12-19, first deploy: the E2E specs' first GitHub run failed on the
    // runner's environment); a commit that never ran on main still fails
    if (ownerSkip && (state === 'red' || state === 'running')) {
      lines.push(
        `WARNING push tier ${workflow} ${state === 'red' ? 'failed' : 'still running'} on ${sha}${at}; let through by the owner's skip`,
      )
      continue
    }
    lines.push(
      {
        green: `PASS push tier ${workflow}${at}`,
        running: `FAIL push tier ${workflow} still running on ${sha}${at}; run the gate again when it passes`,
        red: `FAIL push tier ${workflow} failed on ${sha}${at}`,
        missing: `FAIL push tier ${workflow} has no run on ${sha}; only commits pushed to main are released`,
      }[state],
    )
  }

  if (ownerSkip) {
    lines.push(
      `WARNING release suite skipped by owner: RELEASE_GATE_OWNER_SKIP for ${sha}; no release-suite record was checked${desktop.length ? `, nor a ${DESKTOP_SUITE.name} run` : ''}`,
    )
    return { ok: lines.every((l) => !l.startsWith('FAIL')), skipped: true, lines }
  }

  /**
   * The newest green run of `suites` that covers `sha`: on it, or on an ancestor whose
   * product changes since then all pass `allowed`. Resolves to `{ run, changed }` (the
   * product files since the run's commit), `{ state, run }` for a run on `sha` itself that
   * is still going or failed, `{ blocked, run, changed }` when the newest ancestor record has
   * changes `allowed` refuses, or `{}` when no record is found.
   */
  async function record(suites, allowed) {
    const here = (
      await Promise.all(suites.map((s) => runsOf(s.workflow, `head_sha=${sha}`)))
    ).flat()
    const { state, run } = verdict(here)
    if (state === 'green') return { run, changed: [] }
    if (state !== 'missing') return { state, run }
    const green = (await Promise.all(suites.map((s) => runsOf(s.workflow, 'status=success'))))
      .flat()
      .filter((r) => r.conclusion === 'success' && r.head_sha !== sha)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
    const seen = new Set()
    for (const candidate of green) {
      if (seen.has(candidate.head_sha)) continue
      seen.add(candidate.head_sha)
      if (seen.size > MAX_COMPARES) break
      const diff = await get(`/compare/${candidate.head_sha}...${sha}`)
      // `ahead`: the run's commit is an ancestor of the released one
      if (diff.status !== 'ahead' && diff.status !== 'identical') continue
      // a rename is a change at both paths: a file moved out of the product left the app
      const files = (diff.files ?? []).flatMap((f) =>
        f.previous_filename ? [f.previous_filename, f.filename] : [f.filename],
      )
      const listed = diff.files?.length ?? 0
      const changed =
        listed >= MAX_FILES
          ? [`(${listed} or more files changed)`]
          : files.filter((f) => isProduct(f))
      if (changed.every(allowed)) return { run: candidate, changed }
      // an older record only has more changes since it
      return { blocked: true, run: candidate, changed }
    }
    return {}
  }

  const suites = suitesFor(kind)
  const names = suites.map((s) => s.name).join(' or ')
  const trigger = (suite) =>
    `trigger ${suite.name} on ${sha} (gh workflow run ${suite.workflow} --ref main, with main at that commit)`
  /** @param {{ run?: any, changed?: string[] }} found a record that `record` found */
  const describe = ({ run, changed = [] }) =>
    `${Object.values(SUITES).find((suite) => suite.workflow === run.workflow)?.name} ${run.html_url} on ${short(run.head_sha)}${
      run.head_sha === sha
        ? ''
        : `, ${changed.length ? `${changed.length} site file(s)` : 'no product file'} changed since`
    }`
  const release = tag ? `${tag} (${kind})` : `a commit without a version tag (formal)`

  const app = await record(suites, (file) => isSiteFile(file))
  if (app.state)
    lines.push(
      `FAIL ${names} ${app.state === 'running' ? 'still running' : 'failed'} on ${sha}: ${app.run.html_url}; ${
        app.state === 'running'
          ? 'run the gate again when it passes'
          : `fix it, then ${trigger(suites.at(-1))}`
      }`,
    )
  else if (!app.run)
    lines.push(
      `FAIL no green ${names} record covers ${sha} for ${release}; ${trigger(suites.at(-1))}`,
    )
  else if (app.blocked)
    lines.push(
      `FAIL the newest green ${names} record (${app.run.html_url} on ${short(app.run.head_sha)}) is older than product changes: ${app.changed.slice(0, 5).join(', ')}${app.changed.length > 5 ? ', …' : ''}; ${trigger(suites.at(-1))}`,
    )
  else if (app.changed.length === 0) lines.push(`PASS ${describe(app)}`)
  else {
    lines.push(`PASS ${describe(app)}`)
    const sites = await record([SUITES.sites], () => false)
    if (sites.run && !sites.blocked && !sites.state) lines.push(`PASS ${describe(sites)}`)
    else
      lines.push(
        `FAIL site files changed since ${short(app.run.head_sha)} (${app.changed.slice(0, 5).join(', ')}) and no green ${SUITES.sites.name} record covers ${sha}${
          sites.run ? ` (newest: ${sites.run.html_url})` : ''
        }; ${trigger(SUITES.sites)}`,
      )
  }

  if (desktop.length) {
    const systems = desktop.join(',')
    // only runs that built every system released count; on this commit, as the packages are
    const runs = (await runsOf(DESKTOP_SUITE.workflow, `head_sha=${sha}`)).filter((r) =>
      desktop.every((system) => desktopSystemsOf(r.display_title).includes(system)),
    )
    const { state, run } = verdict(runs)
    const start = `trigger ${DESKTOP_SUITE.name} on ${sha} with systems including ${systems} (gh workflow run ${DESKTOP_SUITE.workflow} --ref main -f systems=…, with main at that commit)`
    lines.push(
      {
        green: `PASS ${DESKTOP_SUITE.name} (${systems}) ${run?.html_url}`,
        running: `FAIL ${DESKTOP_SUITE.name} (${systems}) still running on ${sha}: ${run?.html_url}; run the gate again when it passes`,
        red: `FAIL ${DESKTOP_SUITE.name} (${systems}) failed on ${sha}: ${run?.html_url}; fix it, then ${start}`,
        missing: `FAIL no ${DESKTOP_SUITE.name} run with ${systems} on ${sha}; ${start}`,
      }[state],
    )
  }
  return { ok: lines.every((line) => !line.startsWith('FAIL')), skipped: false, lines }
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

function run(command, args) {
  try {
    return execFileSync(command, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return undefined
  }
}

/** the release's tag: the strictest v* tag at the commit (formal before the others) */
function tagAt(sha) {
  const tags = (run('git', ['tag', '--points-at', sha, '--list', 'v*']) ?? '')
    .split('\n')
    .filter(Boolean)
  const order = ['formal', 'alpha', 'patch', 'prerelease']
  const rank = (tag) => {
    try {
      return order.indexOf(tagKind(tag))
    } catch {
      return -1
    }
  }
  return tags.filter((tag) => rank(tag) >= 0).sort((a, b) => rank(a) - rank(b))[0]
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { tag: { type: 'string' }, repo: { type: 'string' }, desktop: { type: 'string' } },
  })
  const target = positionals[0] ?? 'HEAD'
  const sha = run('git', ['rev-parse', `${target}^{commit}`]) ?? target
  const tag =
    values.tag ??
    (process.env.GITHUB_REF_TYPE === 'tag' ? process.env.GITHUB_REF_NAME : undefined) ??
    tagAt(sha)
  const result = await releaseGate({
    sha,
    tag,
    repo:
      values.repo ??
      (process.env.GITHUB_REPOSITORY ||
        parseRepo(run('git', ['remote', 'get-url', 'origin']) ?? '')),
    token: process.env.GITHUB_TOKEN || process.env.GH_TOKEN || run('gh', ['auth', 'token']),
    ownerSkip: process.env.RELEASE_GATE_OWNER_SKIP === '1',
    desktop: values.desktop?.split(',').filter(Boolean) ?? [],
    api: process.env.GITHUB_API_URL || undefined,
  })
  for (const line of result.lines) console.log(line)
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, `skipped=${result.skipped}\n`)
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `## Release gate\n\n${result.lines.map((l) => `- ${l}`).join('\n')}\n`,
    )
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
