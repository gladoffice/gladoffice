#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Writes the owner's local progress page data, `.status/status.js`, from `TODO.md`
 * (the single source) and the dated decision list in `docs/spec/README.md`.
 * `.status/` is git-excluded and lives in the main checkout; `index.html` there loads
 * `status.js` with a plain <script>, so the page also opens from file://.
 *
 *   node tools/todo-status.mjs           write the main checkout's .status/status.js
 *   node tools/todo-status.mjs --hook    the same, but only on `main` or `next`, and never fail
 *
 * The git hooks `post-merge` and `post-commit` call it with --hook.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const hook = process.argv.includes('--hook')
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()

/** `- [ ] text (2026-10-25) — spec: … — branch: …` → { done, title, date, refs } */
export function parseItem(line) {
  const m = /^- \[( |x)\] (.*)$/.exec(line)
  if (!m) return null
  const [main, ...parts] = m[2].split(' — ')
  const refs = Object.fromEntries(
    parts
      .map((p) => /^(\w+): (.*)$/.exec(p))
      .filter(Boolean)
      .map((r) => [r[1], r[2]]),
  )
  const dated = /^(.*?)\s*\((\d{4}-\d{2}-\d{2})\)$/.exec(main)
  const title = (dated ? dated[1] : main).replaceAll('`', '')
  return { done: m[1] === 'x', title, date: dated?.[2] ?? '', refs }
}

/** TODO.md → { status line, sections: { 'Before launch': [items], … } } */
export function parseTodo(text) {
  const sections = {}
  let current = null
  let phase = ''
  let status = ''
  for (const line of text.split('\n')) {
    const heading = /^## (.+)$/.exec(line)
    const sub = /^### (.+)$/.exec(line)
    if (heading) {
      current = sections[heading[1].trim()] = []
      phase = ''
    } else if (sub) phase = sub[1].trim()
    else if (current) {
      const item = parseItem(line)
      if (item) current.push({ ...item, phase })
    } else if (line.includes('状态：')) status = line.slice(line.indexOf('状态：') + 3).trim()
  }
  return { status, sections }
}

/** Owner and Waiting on Codex items count for launch unless filed under "### After launch". */
const forLaunch = (i) => i.phase !== 'After launch'
const isDecision = (i) => i.title.startsWith('决定')

export function buildStatus({ todo, decisions, liveBranches, now }) {
  const { status, sections } = parseTodo(todo)
  const open = (name) => (sections[name] ?? []).filter((i) => !i.done)
  const before = sections['Before launch'] ?? []
  const owner = open('Owner')
  const codex = open('Waiting on Codex')
  const running = (i) => !i.done && i.refs.branch && liveBranches.has(i.refs.branch)
  const note = (i) => [i.date, i.refs.branch && `分支 ${i.refs.branch}`].filter(Boolean).join(' · ')
  const ownerTasks = owner.filter((i) => forLaunch(i) && !isDecision(i))
  const ownerDecisions = owner.filter((i) => forLaunch(i) && isDecision(i))
  const codexLaunch = codex.filter(forLaunch)
  const decisionItem = ownerDecisions.length
    ? [{ title: `${ownerDecisions.length} 个决定等你拍板（TODO.md → Owner）`, note: '' }]
    : []
  return {
    updated: now,
    launch: {
      target: status.split('；')[0] || status,
      items: [
        ...before.map((i) => ({
          title: i.title,
          state: i.done ? 'done' : running(i) ? 'doing' : 'todo',
          note: note(i),
        })),
        ...ownerTasks.map((i) => ({ title: i.title, state: 'waiting', note: `等你 · ${i.date}` })),
        ...decisionItem.map((i) => ({ ...i, state: 'waiting' })),
        ...codexLaunch.map((i) => ({
          title: i.title,
          state: 'waiting',
          note: `等 Codex 额度 · ${i.date}`,
        })),
      ],
    },
    doing: before.filter(running).map((i) => ({ title: i.title, detail: note(i) })),
    waiting: [
      ...ownerTasks.map((i) => ({ title: i.title, who: '等你 · 上线前' })),
      ...decisionItem.map((i) => ({ title: i.title, who: '等你 · 上线前' })),
      ...codexLaunch.map((i) => ({ title: i.title, who: '等 Codex 额度 · 上线前' })),
    ],
    later: [
      ...open('After launch').map((i) => ({ title: i.title, who: '' })),
      ...owner.filter((i) => !forLaunch(i)).map((i) => ({ title: i.title, who: '等你' })),
      ...codex.filter((i) => !forLaunch(i)).map((i) => ({ title: i.title, who: '等 Codex 额度' })),
    ],
    done: (sections['Done'] ?? [])
      .slice(0, 12)
      .map((i) => ({ date: i.date, title: i.title, note: i.refs.commit ?? '' })),
    decided: decisions,
  }
}

/** The dated one-line list under "Decided by the user (2026-10-12 …)", newest first. */
export function parseDecisions(readme) {
  const out = []
  let entry = null
  for (const line of readme.split('\n')) {
    const start = /^- (\d{4}-\d{2}-\d{2}|By \d{4}-\d{2}-\d{2}): (.*)$/.exec(line)
    if (start) out.push((entry = `${start[1]}：${start[2]}`))
    else if (entry !== null && /^\s+\S/.test(line)) out[out.length - 1] += ' ' + line.trim()
    else entry = null
  }
  return out.map((s) => s.replaceAll('`', '')).reverse()
}

function main() {
  const top = git('rev-parse', '--show-toplevel')
  if (hook) {
    const branch = git('branch', '--show-current')
    if (branch !== 'main' && branch !== 'next') return
  }
  const mainCheckout = dirname(git('rev-parse', '--path-format=absolute', '--git-common-dir'))
  const statusDir = join(mainCheckout, '.status')
  if (!existsSync(statusDir)) return
  const liveBranches = new Set(
    git('worktree', 'list', '--porcelain')
      .split('\n')
      .filter((l) => l.startsWith('branch refs/heads/'))
      .map((l) => l.slice('branch refs/heads/'.length)),
  )
  const pad = (n) => String(n).padStart(2, '0')
  const d = new Date()
  const data = buildStatus({
    todo: readFileSync(join(top, 'TODO.md'), 'utf8'),
    decisions: parseDecisions(readFileSync(join(top, 'docs/spec/README.md'), 'utf8')),
    liveBranches,
    now: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`,
  })
  writeFileSync(
    join(statusDir, 'status.js'),
    `// Generated by tools/todo-status.mjs from TODO.md; do not edit.\nwindow.GLADOFFICE_STATUS = ${JSON.stringify(data, null, 1)}\n`,
  )
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    main()
  } catch (error) {
    if (!hook) throw error
    console.warn(`todo-status: ${error.message}`)
  }
}
