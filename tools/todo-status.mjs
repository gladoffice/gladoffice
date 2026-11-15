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
      .map((r) => [/** @type {RegExpExecArray} */ (r)[1], /** @type {RegExpExecArray} */ (r)[2]]),
  )
  const dated = /^(.*?)\s*\((\d{4}-\d{2}-\d{2})\)$/.exec(main)
  const title = (dated ? dated[1] : main).replaceAll('`', '')
  return { done: m[1] === 'x', title, date: dated?.[2] ?? '', refs }
}

/** TODO.md → { release: { group: [items] } }, e.g. sections['Alpha release']['Done'] */
export function parseTodo(text) {
  /** @type {Record<string, Record<string, NonNullable<ReturnType<typeof parseItem>>[]>>} */
  const sections = {}
  /** @type {Record<string, NonNullable<ReturnType<typeof parseItem>>[]> | null} */
  let release = null
  /** @type {NonNullable<ReturnType<typeof parseItem>>[] | null} */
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
const RELEASES = [
  ['Alpha release', 'Alpha 发布', '首次上线：网页版（含 PWA）+ 桌面版（Linux、Windows）'],
  ['Beta release', 'Beta 发布', 'Alpha 之后的下一版'],
  ['Stable', 'Stable 1.0.0', '第一个正式版'],
]
const GROUPS = [
  ['In progress', '进行中', 'doing'],
  ['Waiting on the owner', '等你', 'owner'],
  ['Waiting on Codex quota', '等 Codex 额度', 'codex'],
  ['Waiting on Claude quota', '等 Claude 额度', 'claude'],
  ['Not started', '未开始', 'todo'],
  ['Done', '已完成', 'done'],
]

/** Every release with its groups in TODO.md's order of urgency; "Decide:" items are flagged. */
export function buildStatus({ todo, decisions, now }) {
  const sections = parseTodo(todo)
  const note = (i) =>
    [i.date, i.refs.branch && `分支 ${i.refs.branch}`, i.refs.commit && `提交 ${i.refs.commit}`]
      .filter(Boolean)
      .join(' · ')
  return {
    updated: now,
    releases: RELEASES.map(([name, label, target]) => ({
      name,
      label,
      target,
      groups: GROUPS.map(([group, groupLabel, state]) => ({
        name: group,
        label: groupLabel,
        state,
        items: (sections[name]?.[group] ?? [])
          .filter((i) => state === 'done' || !i.done)
          .map((i) => {
            const decide = i.title.startsWith('Decide:')
            return {
              title: decide ? i.title.slice(7).trim() : i.title,
              decide,
              note: note(i),
            }
          }),
      })),
    })),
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
    console.warn(`todo-status: ${/** @type {Error} */ (error).message}`)
  }
}
