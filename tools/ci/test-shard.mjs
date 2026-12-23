#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * One shard of `bun run test:all` (docs/testing/ci.md, Push tier): the push tier's unit
 * tests run in parallel jobs, each taking a share of test:all's commands, so that list in
 * the root package.json stays the only one.
 *
 *   node tools/ci/test-shard.mjs <index>/<total> [--list]
 *
 * The commands are spread by their measured durations (WEIGHTS), heaviest first onto the
 * lightest shard, so every run gives the same split. Runs the shard's commands one after
 * another (all of them, also after a failure), prints the failed ones, and exits 1 if any
 * failed; a command that prints nothing for QUIET_LIMIT_MS fails too. --list prints the
 * commands without running them.
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, normalize, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const ZH_TW = 'node tools/zh-tw.mjs'

/**
 * Seconds a command took on GitHub's runner (run 51391665462, 2026-12-23); a command not
 * listed counts 5. Only the balance depends on them.
 */
export const WEIGHTS = {
  'bun run --filter @gladoffice/templates test': 990,
  'bun run --filter gladoffice test': 910,
  'bun run --filter @gladoffice/docs test': 447,
  'bun run --filter @gladoffice/sheets test': 410,
  'bun run --filter @gladoffice/artboard test': 400,
  'bun run --filter @gladoffice/music-library test': 211,
  'bun run --filter @gladoffice/web test': 206,
  'bun run --filter @gladoffice/image-editor test': 169,
  'bun run --filter @gladoffice/pdf test': 161,
  'bun run --filter @gladoffice/html2docx test': 150,
  'bun run --filter @gladoffice/stylepick test': 136,
  'node --test': 120,
  'bun run --filter @gladoffice/svg test': 117,
  'bun run --filter @gladoffice/music test': 115,
  'bun run --filter @gladoffice/music-core test': 96,
  'bun run --filter @gladoffice/pptx-artboard test': 73,
  'bun run --filter @gladoffice/styles-site test': 72,
  'bun run --filter @gladoffice/ui test': 43,
  'bun run --filter @gladoffice/docs-core test': 43,
  'bun run --filter @gladoffice/docx-engine test': 39,
  'bun run --filter @gladoffice/audio test': 36,
  'bun run --filter @gladoffice/pptx-engine test': 36,
  'bun run --filter @gladoffice/tts test': 29,
  'bun run --filter @gladoffice/xlsx-wasm test': 27,
  'bun run --filter @gladoffice/ai-web test': 26,
  'bun run --filter @gladoffice/trace-wasm test': 26,
  'bun run --filter @gladoffice/code test': 20,
  'bun run --filter @gladoffice/scene3d test': 17,
  'bun run --filter @gladoffice/pdf2docx test': 17,
  'bun run --filter @gladoffice/fonts test': 16,
  'bun run --filter @gladoffice/audio-core test': 15,
  'bun run --filter @gladoffice/scene3d-core test': 12,
  'bun run --filter @gladoffice/ebook test': 11,
}

/** the tools' tests are one long command, weighed by its start */
export const weightOf = (command) =>
  WEIGHTS[command.startsWith('node --test ') ? 'node --test' : command] ?? 5

/**
 * test:all's commands, without the zh-TW generation the setup runs once. A root script that is
 * itself a chain gives its parts: a chain stops at its first failure, and a passed retry of
 * that one (rerunFailedFiles) would pass the parts that never ran.
 */
export function testCommands(script, scripts) {
  return script
    .split('&&')
    .map((command) => command.trim())
    .filter((command) => command && command !== ZH_TW)
    .flatMap((command) => {
      const own = scripts[command.match(/^bun run (\S+)$/)?.[1]]
      return own?.includes('&&') ? testCommands(own, scripts) : [command]
    })
}

/** The commands (or e2e-shard.mjs's files) of shard `index` (1-based) of `total`, in their order. */
export function shard(commands, index, total, weigh = weightOf) {
  if (!(Number.isInteger(index) && Number.isInteger(total) && index >= 1 && index <= total))
    throw new Error(`No shard ${index}/${total}`)
  const order = [...new Set(commands)].sort((a, b) => weigh(b) - weigh(a) || a.localeCompare(b))
  const loads = Array(total).fill(0)
  const mine = new Set()
  for (const command of order) {
    const lightest = loads.indexOf(Math.min(...loads))
    loads[lightest] += weigh(command)
    if (lightest === index - 1) mine.add(command)
  }
  return commands.filter((command) => mine.has(command))
}

async function main(argv) {
  const [index, total] = (argv.find((arg) => /^\d+\/\d+$/.test(arg)) ?? '').split('/').map(Number)
  if (!index) {
    console.error('Usage: node tools/ci/test-shard.mjs <index>/<total> [--list]')
    return 2
  }
  const pkg = JSON.parse(readFileSync(new URL('package.json', `file://${root}`), 'utf8'))
  const mine = shard(testCommands(pkg.scripts['test:all'], pkg.scripts), index, total)
  if (argv.includes('--list')) {
    for (const command of mine) console.log(command)
    return 0
  }
  const failed = []
  const flaky = []
  for (const command of [ZH_TW, ...mine]) {
    console.log(`\n$ ${command}`)
    const annotated = []
    if (await runCommand(command, { annotated })) continue
    const files = await rerunFailedFiles(annotated)
    if (files) flaky.push(...files)
    else failed.push(command)
  }
  for (const file of flaky) console.log(`::warning file=${file},title=flaky::passed when run again`)
  if (flaky.length)
    console.error(
      `\nPassed only when run again (flaky, owner OK 2026-12-20):\n  ${flaky.join('\n  ')}`,
    )
  if (failed.length) console.error(`\nFailed in shard ${index}/${total}:\n  ${failed.join('\n  ')}`)
  return failed.length ? 1 : 0
}

const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/
const CONFIGS = ['vitest.config.ts', 'vitest.config.mts', 'vitest.config.js', 'vitest.config.mjs']

/**
 * A failed vitest command's failed test files, run once more each in its own project; the
 * files when they all pass, else undefined. Only on GitHub's runner, where a busy machine
 * made a different test or two fail in every round of burn-ins (2026-12-20); a failure that
 * names no test file (an unhandled error, a quiet command, a non-vitest step) stands. The
 * owner agreed to one retry with every retried file reported (2026-12-20).
 */
export async function rerunFailedFiles(annotated, env = process.env) {
  if (!env.GITHUB_ACTIONS || !annotated.length) return undefined
  if (!annotated.every((file) => TEST_FILE.test(file))) return undefined
  const files = [...new Set(annotated)]
  const projects = new Map()
  for (const file of files) {
    let dir = dirname(file)
    while (!CONFIGS.some((name) => existsSync(join(dir, name))) && dir !== dirname(dir))
      dir = dirname(dir)
    projects.set(dir, [...(projects.get(dir) ?? []), relative(dir, file)])
  }
  const vitest = join(root, 'node_modules/vitest/vitest.mjs')
  for (const [dir, mine] of projects) {
    const config = CONFIGS.find((name) => existsSync(join(dir, name)))
    if (!config) return undefined
    const again = `node ${vitest} run --config ${config} ${mine.join(' ')}`
    console.log(`\n$ (run again) ${again}`)
    if (!(await runCommand(again, { cwd: dir }))) return undefined
  }
  return files
}

/**
 * A vitest run that waits forever for a worker gives no output again (2026-12-20: artboard
 * on GitHub's runner sat silent for 31 minutes until the job's timeout cut it off); in
 * passing runs no command is silent for more than a minute.
 */
export const QUIET_LIMIT_MS = 10 * 60_000

/**
 * The JavaScript stack of the Node process `pid`, paused through its inspector (SIGUSR1
 * opens it on port 9229, as `node --inspect` would). A worker in a busy loop runs no timer or
 * signal handler of its own, and a diagnostic report waits for its event loop; the
 * inspector interrupts it (2026-12-20: lightfield.test.ts at 95 % CPU and 13.6 GB for 14
 * minutes). Undefined when it does not answer within `waitMs`.
 */
export async function pausedStack(pid, waitMs = 10_000) {
  const until = Date.now() + waitMs
  const rest = () => new Promise((resolve) => setTimeout(resolve, 100))
  process.kill(pid, 'SIGUSR1')
  let target
  while (!target && Date.now() < until) {
    await rest()
    target = await fetch('http://127.0.0.1:9229/json/list')
      .then((r) => r.json())
      .then(
        (list) => list[0],
        () => undefined,
      )
  }
  if (!target) return undefined
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  let late
  try {
    return await new Promise((resolve) => {
      late = setTimeout(resolve, Math.max(0, until - Date.now()))
      ws.onerror = () => resolve(undefined)
      ws.onmessage = ({ data }) => {
        const message = JSON.parse(String(data))
        if (message.method !== 'Debugger.paused') return
        const frames = message.params.callFrames.map(
          (f) => `  ${f.functionName || '(anonymous)'} ${f.url}:${f.location.lineNumber + 1}`,
        )
        resolve(frames.join('\n'))
      }
      ws.onopen = () => {
        ws.send(JSON.stringify({ id: 1, method: 'Debugger.enable' }))
        ws.send(JSON.stringify({ id: 2, method: 'Debugger.pause' }))
      }
    })
  } finally {
    clearTimeout(late)
    ws.close()
  }
}

// GitHub escapes `%`, `:` and `,` in an annotation's properties, and vitest writes the file
// with forward slashes, so a Windows path starts `C%3A/`
const annotationPath = (file) =>
  normalize(file.replace(/%(25|3A|2C)/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16))))

/**
 * Runs `command`, passing its output through; resolves false when it fails or stays quiet
 * for `quietMs`, in which case its processes are listed (a vitest worker names its test
 * file, see packages/artboard/tests/name-worker.ts), the stack of the busiest Node process
 * among them is printed, and they are killed.
 * @param {string} command
 * @param {{ quietMs?: number, cwd?: string, annotated?: string[] }} [options]
 * @returns {Promise<boolean>}
 */
export function runCommand(command, { quietMs = QUIET_LIMIT_MS, cwd = root, annotated } = {}) {
  // the files of the GitHub annotations vitest prints for its failures; an unhandled error
  // counts as one that names no test file
  const lineReader = () => {
    let partial = ''
    return (data) => {
      if (!annotated) return
      const lines = (partial + data).split('\n')
      partial = lines.pop() ?? ''
      for (const line of lines) {
        const file = line.match(/::error file=([^,]+),/)?.[1]
        if (file) annotated.push(annotationPath(file))
        else if (/Unhandled (Error|Rejection)/.test(line)) annotated.push('(unhandled)')
      }
    }
  }
  const [noteOut, noteErr] = [lineReader(), lineReader()]
  return new Promise((resolve) => {
    // its own process group, so a stuck grandchild (a vitest worker) is killed with it
    const posix = process.platform !== 'win32'
    const child = spawn(command, {
      cwd,
      shell: true,
      detached: posix,
      stdio: ['inherit', 'pipe', 'pipe'],
    })
    let quiet = false
    let timer
    const arm = () => {
      clearTimeout(timer)
      timer = setTimeout(stalled, quietMs)
    }
    const stalled = async () => {
      // the inspector's own notice is output too: the processes are handled once
      if (quiet) return
      quiet = true
      // a quiet command is never run again
      annotated?.push('(quiet)')
      console.error(`\n${command}: no output for ${Math.round(quietMs / 1000)} s; its processes:`)
      if (posix && child.pid !== undefined) {
        // every process, filtered by its group (the detached child's pid): `ps -s` lists a
        // session on Linux only, and macOS's ps has no such option
        const ps = spawnSync('ps', ['-A', '-o', 'pgid=,pid=,stat=,pcpu=,etime=,rss=,args='], {
          encoding: 'utf8',
          // the default 1 MB is too little on a machine with many long command lines
          maxBuffer: 1 << 26,
        })
        const group = (ps.stdout ?? '')
          .split('\n')
          .map((line) => line.trim().split(/\s+/))
          .filter(([pgid]) => pgid === String(child.pid))
          .map((columns) => columns.slice(1))
        console.error(
          ps.error?.message ??
            ['PID STAT %CPU ELAPSED RSS COMMAND', ...group.map((c) => c.join(' '))].join('\n'),
        )
        // node or a vitest worker (named `vitest <file>`); a shell or bun would end on SIGUSR1
        const busiest = group
          .filter(
            ([, , , , , program]) => program === 'vitest' || /(^|\/)node$/.test(program ?? ''),
          )
          .sort((a, b) => Number(b[2]) - Number(a[2]))[0]
        if (busiest) {
          const stack = await pausedStack(Number(busiest[0])).catch(() => undefined)
          console.error(`the JavaScript stack of ${busiest[0]}:\n${stack ?? '  (no answer)'}`)
        }
        process.kill(-child.pid, 'SIGKILL')
      } else if (child.pid !== undefined)
        // Windows has no process groups: killing the shell alone leaves its child holding the
        // pipes, and the command never closes (the release suite's os-build hung on it)
        spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'])
      else child.kill('SIGKILL')
    }
    child.stdout.on('data', (data) => (process.stdout.write(data), noteOut(data), arm()))
    child.stderr.on('data', (data) => (process.stderr.write(data), noteErr(data), arm()))
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve(code === 0 && !quiet)
    })
    arm()
  })
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  process.exit(await main(process.argv.slice(2)))
