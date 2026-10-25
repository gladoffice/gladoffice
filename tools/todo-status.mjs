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

/** TODO.md → { release: { group: [items] } }, e.g. sections['Alpha release']['Done'] */
export function parseTodo(text) {
  const sections = {}
  let release = null
  let group = null
  for (const line of text.split('\n')) {
    const heading = /^## (.+)$/.exec(line)
    const sub = /^### (.+)$/.exec(line)
    if (heading) {
      release = sections[heading[1].trim()] = {}
      group = null
    } else if (sub && release) group = release[sub[1].trim()] = []
    else if (group) {
      const item = parseItem(line)
      if (item) group.push(item)
    }
  }
  return sections
}

/** The owner page is in Chinese; TODO.md is in English. */
const TARGET = 'Alpha 发布：只上网页版（含 PWA）'
const WAITING = {
  'Waiting on the owner': '等你',
  'Waiting on Codex quota': '等 Codex 额度',
  'Waiting on Claude quota': '等 Claude 额度',
}
const isDecision = (i) => i.title.startsWith('Decide:')

export function buildStatus({ todo, decisions, now }) {
  const sections = parseTodo(todo)
  const alpha = sections['Alpha release'] ?? {}
  const group = (release, name) => (release[name] ?? []).filter((i) => !i.done)
  const note = (i) => [i.date, i.refs.branch && `分支 ${i.refs.branch}`].filter(Boolean).join(' · ')
  // the owner's decisions collapse into one line
  const waiting = Object.entries(WAITING).flatMap(([name, who]) => {
    const items = group(alpha, name)
    const decide = items.filter(isDecision)
    return [
      ...items.filter((i) => !isDecision(i)).map((i) => ({ title: i.title, who, date: i.date })),
      ...(decide.length
        ? [
            {
              title: `${decide.length} 个决定等你拍板（TODO.md → Waiting on the owner）`,
              who,
              date: '',
            },
          ]
        : []),
    ]
  })
  const doing = group(alpha, 'In progress')
  const later = (name, label) =>
    Object.entries(sections[name] ?? {})
      .filter(([g]) => g !== 'Done')
      .flatMap(([, items]) => items.filter((i) => !i.done))
      .map((i) => ({ title: i.title, who: label }))
  return {
    updated: now,
    launch: {
      target: TARGET,
      items: [
        ...(alpha['Done'] ?? []).map((i) => ({ title: i.title, state: 'done', note: note(i) })),
        ...doing.map((i) => ({ title: i.title, state: 'doing', note: note(i) })),
        ...waiting.map((i) => ({
          title: i.title,
          state: 'waiting',
          note: [i.who, i.date].filter(Boolean).join(' · '),
        })),
        ...group(alpha, 'Not started').map((i) => ({
          title: i.title,
          state: 'todo',
          note: note(i),
        })),
      ],
    },
    doing: doing.map((i) => ({ title: i.title, detail: note(i) })),
    waiting: waiting.map((i) => ({ title: i.title, who: i.who })),
    later: [...later('Beta release', 'Beta'), ...later('Stable', 'Stable')],
    done: (alpha['Done'] ?? [])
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
  const pad = (n) => String(n).padStart(2, '0')
  const d = new Date()
  const data = buildStatus({
    todo: readFileSync(join(top, 'TODO.md'), 'utf8'),
    decisions: parseDecisions(readFileSync(join(top, 'docs/spec/README.md'), 'utf8')),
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
