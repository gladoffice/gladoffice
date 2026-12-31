#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Runs the task set with Codex as the outside agent and scores the files it leaves (README.md).
//   node tools/agent-evals/run.mjs <run> [--surface cli|mcp] [--tasks a,b] [--model m] [--effort e]
//   node tools/agent-evals/run.mjs <run> --score        # score the folders again
import { spawnSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { parts, TASKS } from './tasks.mjs'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    surface: { type: 'string', default: 'cli' },
    tasks: { type: 'string' },
    model: { type: 'string' },
    effort: { type: 'string', default: 'medium' },
    score: { type: 'boolean', default: false },
  },
})
const [run] = positionals
if (!run || !['cli', 'mcp'].includes(values.surface)) {
  console.error('usage: run.mjs <run> [--surface cli|mcp] [--tasks a,b] [--model m] [--score]')
  process.exit(1)
}
const wanted = values.tasks?.split(',')
const unknown = wanted?.filter((id) => !TASKS.some((task) => task.id === id)) ?? []
if (unknown.length) {
  console.error('unknown tasks: ' + unknown.join(', '))
  process.exit(1)
}
const out = resolve(
  process.env.AGENT_EVALS_OUT ?? join(repo, '..', 'tmp', 'agent-evals'),
  run + '-' + values.surface,
)
// the built file and not bin/gladoffice, which would build anew in the middle of a run
const cli = join(repo, 'packages', 'cli', 'dist', 'gladoffice.mjs')
if (!existsSync(cli)) {
  console.error('build the CLI first: node packages/cli/bin/gladoffice --version')
  process.exit(1)
}

const HOW = {
  cli: 'Use the command gladoffice, which is on the PATH. Its guide is skill/SKILL.md: read it first. ',
  mcp: 'Use the tools of the MCP server gladoffice for the documents. ',
}

function start(task, dir) {
  mkdirSync(dir, { recursive: true })
  for (const [name, from] of Object.entries(task.input ?? {}))
    cpSync(join(repo, 'fixtures', from), join(dir, name))
  for (const [name, text] of Object.entries(task.write ?? {})) writeFileSync(join(dir, name), text)
  const bin = join(out, 'bin')
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(bin, 'gladoffice'), '#!/bin/sh\nexec node "' + cli + '" "$@"\n')
  chmodSync(join(bin, 'gladoffice'), 0o755)
  if (values.surface === 'cli')
    cpSync(join(repo, 'skills', 'gladoffice'), join(dir, 'skill'), { recursive: true })
  // Codex runs an MCP server outside its sandbox and asks before a tool that writes, which nobody
  // answers here. In the same sandbox as the agent's own commands its tools need no question.
  const server = ['sandbox', '-C', dir, '-P', ':workspace', '--', process.execPath, cli, 'mcp']
  const mcp =
    'mcp_servers.gladoffice={command="codex",args=' +
    JSON.stringify(server) +
    ',cwd=' +
    JSON.stringify(dir) +
    ',default_tools_approval_mode="approve"}'
  const args = [
    'exec',
    '--json',
    '--ephemeral',
    '--skip-git-repo-check',
    ...['-C', dir, '-s', 'workspace-write'],
    ...(values.model ? ['-m', values.model] : []),
    ...['-c', 'model_reasoning_effort=' + values.effort],
    ...(values.surface === 'mcp' ? ['-c', mcp] : []),
    HOW[values.surface] + 'Work in this folder; nobody can answer questions.\n\n' + task.prompt,
  ]
  const began = Date.now()
  const made = spawnSync('codex', args, {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, PATH: bin + delimiter + process.env.PATH },
    // an open stdin would be waited for
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 1 << 28,
    timeout: 20 * 60_000,
  })
  writeFileSync(join(out, task.id + '.jsonl'), made.stdout ?? '')
  writeFileSync(join(out, task.id + '.err.txt'), made.stderr ?? '')
  return Math.round((Date.now() - began) / 1000)
}

/** what the agent did, from Codex's event log: calls of ours, those that failed, tokens */
export function trace(log) {
  const events = log
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line))
  const items = events.filter((e) => e.type === 'item.completed').map((e) => e.item)
  const calls = items.filter(
    (i) =>
      (i.type === 'command_execution' && /\bgladoffice\b/.test(i.command)) ||
      (i.type === 'mcp_tool_call' && i.server === 'gladoffice'),
  )
  const failed = calls.filter((i) => (i.exit_code ?? 0) !== 0 || i.status === 'failed' || i.error)
  const usage = events.filter((e) => e.type === 'turn.completed').at(-1)?.usage
  return { calls: calls.length, failed: failed.length, tokens: usage?.output_tokens ?? 0 }
}

const results = []
for (const task of TASKS.filter(({ id }) => !wanted || wanted.includes(id))) {
  const dir = join(out, task.id)
  if (values.score && !existsSync(dir)) continue
  if (!values.score && existsSync(dir)) {
    console.error(dir + ' exists: name a new run')
    process.exit(1)
  }
  const seconds = values.score ? null : start(task, dir)
  const before = Object.fromEntries(
    Object.entries(task.input ?? {}).map(([name, from]) => [
      name,
      parts(join(repo, 'fixtures'), from),
    ]),
  )
  let checks
  try {
    checks = task.checks(dir, before)
  } catch (error) {
    checks = { ['the checks ran: ' + error.message]: false }
  }
  const missed = Object.keys(checks).filter((name) => !checks[name])
  const log = join(out, task.id + '.jsonl')
  const did = existsSync(log) ? trace(readFileSync(log, 'utf8')) : null
  results.push({ task: task.id, of: Object.keys(checks).length, missed, seconds, ...did })
  const { of } = results.at(-1)
  console.log(
    [task.id, of - missed.length + '/' + of, JSON.stringify(did), missed.join('; ')].join('  '),
  )
}
const of = results.reduce((sum, r) => sum + r.of, 0)
const passed = of - results.reduce((sum, r) => sum + r.missed.length, 0)
console.log('total ' + passed + '/' + of)
writeFileSync(
  join(out, 'scores.json'),
  JSON.stringify(
    { surface: values.surface, model: values.model ?? null, passed, of, results },
    null,
    2,
  ),
)
