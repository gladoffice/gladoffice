// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { withOpenScope } from './open-files'
import { readFileSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { flagBool, parseArgs, watchFlags, type ParsedArgs } from './args'
import { appendAudit } from './audit'
import { withWrites } from './fs'
import { failOnExit, failOnLevel } from './check'
import { runFingerprinted } from './fingerprint'
import { convertCommand } from './commands/convert'
import { docsCommand } from './commands/docs'
import { gladdocCommand } from './commands/gladdoc'
import { gladsheetCommand } from './commands/gladsheet'
import { exportCommand } from './commands/export'
import { everydayCommand } from './commands/everyday'
import { createCommand } from './commands/create'
import { designCommand } from './commands/design'
import { guideCommand } from './commands/guide'
import { mergeCommand } from './commands/merge'
import { cleanCommand, inspectCommand } from './commands/hidden-data'
import { musicCommand } from './commands/music'
import { model3dCommand, model3dSearchCommand } from './commands/model3d'
import { svgCommand } from './commands/svg'
import { audioCommand } from './commands/audio'
import { subtitlesCommand } from './commands/subtitles'
import { ttsCommand } from './commands/tts'
import { transcribeCommand } from './commands/transcribe'
import { translateCommand } from './commands/translate'
import { imageCommand } from './commands/image'
import { infoCommand } from './commands/info'
import { mcpCommand } from './commands/mcp'
import { liveCommand } from './commands/live'
import { bridgeHostCommand } from './commands/bridge-host'
import { pdfCommand } from './commands/pdf'
import { renderCommand } from './commands/render'
import { sheetCommand } from './commands/sheet'
import { setupCommand } from './commands/setup'
import { skillCommand } from './commands/skill'
import { slidesCommand } from './commands/slides'
import { textCommand } from './commands/text'
import { contentCommand } from './commands/content'
import { loginCommand, logoutCommand } from './commands/login'
import { publishCommand } from './commands/publish'
import { verifySiteCommand } from './commands/verify-site'
import { viewerCommands } from './commands/viewers'
import { CommandRegistry, commandHelp, type CommandContext, type CommandDef } from './registry'
import {
  CliError,
  EXIT,
  formatHuman,
  formatHumanError,
  newerFormatError,
  toJsonError,
  toJsonOk,
  type ExitCode,
  type Warning,
} from './result'
import { didYouMean } from './suggest'
import { installNativeHost } from './native-addon'
import { FEATURE_3D, FEATURE_BETA_FORMATS, FEATURE_SVG } from '@gladoffice/platform/features'
import { BETA_COMMANDS } from './beta-formats'

declare const __GLADOFFICE_VERSION__: string | undefined

/** The gladoffice package version: inlined by build.mjs, read from disk when running from source. */
export const VERSION: string =
  typeof __GLADOFFICE_VERSION__ === 'string' ? __GLADOFFICE_VERSION__ : devVersion()

// once for the process (the MCP server runs many invocations): the addon opens on first use
installNativeHost(VERSION)

function devVersion(): string {
  try {
    const dir = typeof __dirname === 'string' ? __dirname : dirname(fileURLToPath(import.meta.url))
    return `${JSON.parse(readFileSync(join(dir, '..', 'package.json'), 'utf-8')).version}-dev`
  } catch {
    return '0.0.0-dev'
  }
}

/**
 * Every command; `model3d` whole only with the 3D switch on, else its library search alone
 * (docs/spec/scene3d.md, Feature switch),
 * `svg` only with the SVG switch on (docs/spec/svg-editor.md, Feature switch), `paged` and
 * `cad` only with the Beta formats switch on (docs/spec/architecture.md, Feature switches).
 */
export function defaultRegistry(
  with3d = FEATURE_3D,
  withSvg = FEATURE_SVG,
  withBeta = FEATURE_BETA_FORMATS,
): CommandRegistry {
  const registry = new CommandRegistry()
    .register(infoCommand)
    .register(convertCommand)
    .register(exportCommand)
    .register(createCommand)
    .register(slidesCommand)
    .register(sheetCommand)
    .register(docsCommand)
    .register(gladdocCommand)
    .register(gladsheetCommand)
    .register(designCommand)
    .register(textCommand)
    .register(everydayCommand)
    .register(musicCommand)
  registry.register(with3d ? model3dCommand : model3dSearchCommand)
  if (withSvg) registry.register(svgCommand)
  registry
    .register(audioCommand)
    .register(ttsCommand)
    .register(transcribeCommand)
    .register(translateCommand)
    .register(subtitlesCommand)
    .register(imageCommand)
    .register(mergeCommand)
    .register(inspectCommand)
    .register(cleanCommand)
    .register(pdfCommand)
    .register(renderCommand)
    .register(guideCommand)
    .register(mcpCommand)
    .register(liveCommand)
    .register(bridgeHostCommand)
    .register(skillCommand)
    .register(setupCommand)
    .register(verifySiteCommand)
    .register(publishCommand)
    .register(contentCommand)
    .register(loginCommand)
    .register(logoutCommand)
  for (const command of viewerCommands)
    if (withBeta || !BETA_COMMANDS.includes(command.name)) registry.register(command)
  return registry
}

export interface RunIo {
  stdout: (text: string) => void
  stderr: (text: string) => void
}

export interface RunOptions {
  mcp?: boolean
  cwd?: string
  env?: NodeJS.ProcessEnv
  registry?: CommandRegistry
  io?: RunIo
  /** where progress goes instead of the output: the MCP server's notifications */
  onProgress?: CommandContext['progress']
}

/** Runs one invocation; returns the exit code instead of exiting so tests and hosts can embed it. */
export async function runCli(argv: readonly string[], opts: RunOptions = {}): Promise<ExitCode> {
  const registry = opts.registry ?? defaultRegistry()
  const io = opts.io ?? {
    stdout: (t) => process.stdout.write(t + '\n'),
    stderr: (t) => process.stderr.write(t + '\n'),
  }
  let args: ParsedArgs
  try {
    args = parseCliArgs(argv, registry)
  } catch (err) {
    // a usage error from the parser itself (`--force=true`): there are no parsed flags yet
    if (!(err instanceof CliError)) throw err
    const command = argv.find((a) => !a.startsWith('-')) ?? null
    if (argv.includes('--json')) io.stdout(JSON.stringify(toJsonError(command, err)))
    else io.stderr(formatHumanError(err))
    return err.exitCode
  }
  const json = flagBool(args, 'json')
  const name = args.positionals.shift() ?? null

  // the envelope's `tool`: the command path (`slides apply`) once the command is known
  let tool = name
  const fail = (err: CliError): ExitCode => {
    if (json) io.stdout(JSON.stringify(toJsonError(tool, err)))
    else io.stderr(formatHumanError(err))
    return err.exitCode
  }

  if (flagBool(args, 'version')) {
    // the API version and what this installation has (agent-connector.md, API version and features)
    const api = await import('./api-version')
    io.stdout(
      json
        ? JSON.stringify({
            status: 'ok',
            version: VERSION,
            api: api.API_VERSION,
            features: api.features(opts.env ?? process.env),
          })
        : `gladoffice ${VERSION} (API ${api.API_VERSION})`,
    )
    return EXIT.ok
  }
  if (name === null || (name === 'help' && args.positionals.length === 0)) {
    io.stdout(globalHelp(registry))
    return name === null && !flagBool(args, 'help') ? EXIT.usage : EXIT.ok
  }
  const def = registry.get(name === 'help' ? args.positionals[0] : name)
  if (!def)
    return fail(
      new CliError(
        EXIT.usage,
        `unknown command: ${name}`,
        { commands: registry.list().map((d) => d.name) },
        {
          reason: 'unknown_command',
          suggestion: withGuess(
            didYouMean(
              name,
              registry.list().map((d) => d.name),
            ),
            'run `gladoffice help` for the command list',
          ),
        },
      ),
    )
  if (name === 'help' || flagBool(args, 'help')) {
    io.stdout(commandHelp(def))
    return EXIT.ok
  }
  const known = new Set(['json', 'help', 'version', ...(def.options ?? []).map((o) => o.name)])
  const unknown = Object.keys(args.flags).filter((f) => !known.has(f))
  if (unknown.length) {
    return fail(
      new CliError(
        EXIT.usage,
        `unknown option${unknown.length > 1 ? 's' : ''} for ${def.name}: ${unknown.map((f) => `--${f}`).join(', ')}`,
        { options: [...known].map((f) => `--${f}`) },
        {
          reason: 'unknown_option',
          suggestion: withGuess(
            didYouMean(unknown[0]!, known),
            `run \`gladoffice help ${def.name}\` for its options`,
            '--',
          ),
        },
      ),
    )
  }
  // a value option given without its value is refused before the command does anything (a
  // render would write its pictures first); an option whose value may be left out says so
  const bare = (def.options ?? []).find(
    (o) => o.value && !o.optional && args.flags[o.name] === true,
  )
  if (bare)
    return fail(
      new CliError(EXIT.usage, `--${bare.name} needs a value`, undefined, {
        reason: 'missing_argument',
      }),
    )

  tool = commandPath(def, args.positionals[0])
  const warnings: Warning[] = []
  const ctx: CommandContext = {
    mcp: opts.mcp,
    cwd: opts.cwd ?? process.cwd(),
    env: opts.env ?? process.env,
    log: (m) => io.stderr(m),
    progress:
      opts.onProgress ??
      (json
        ? (unit, done, total) => io.stdout(JSON.stringify({ event: 'progress', unit, done, total }))
        : (unit, done, total) => io.stderr(`${unit} ${done}/${total}`)),
    // once: a command may read its input more than once
    warn: (w) => void (warnings.some((had) => isDeepStrictEqual(had, w)) || warnings.push(w)),
  }
  const started = Date.now()
  const audit = (status: 'ok' | 'error', code: ExitCode, outputPath?: string) =>
    appendAudit(ctx.env, {
      command: def.name,
      argv: redactArgv(argv),
      status,
      code,
      ...(outputPath ? { output_path: outputPath } : {}),
      ms: Date.now() - started,
      cwd: ctx.cwd,
    })
  try {
    const unread = watchFlags(args)
    const failOn = failOnLevel(args, tool)
    const run = await withWrites(() => withOpenScope(ctx, () => runFingerprinted(def, args, ctx)))
    // --force is a permission: a command that overwrites nothing has no use for it
    const ignored = unread().filter((f) => f !== 'force' && f !== 'json')
    if (ignored.length) {
      const message = `${ignored.map((f) => `--${f}`).join(', ')} had no effect on this ${tool}`
      if (json) warnings.push({ code: 'option_ignored', message })
      else io.stderr(`warning: ${message}`)
    }
    const result = warnings.length
      ? { ...run, warnings: [...(run.warnings ?? []), ...warnings] }
      : run
    const code = failOn ? failOnExit(result, failOn) : EXIT.ok
    audit('ok', code, result.outputPath)
    const quiet = typeof def.quiet === 'function' ? def.quiet(args) : def.quiet
    if (!quiet) {
      io.stdout(json ? JSON.stringify(toJsonOk(tool, result)) : formatHuman(result))
    }
    return code
  } catch (err) {
    const error =
      err instanceof CliError
        ? err
        : (newerFormatError(err) ??
          staleBundle(err) ??
          mixTooLong(err) ??
          new CliError(EXIT.conversion, err instanceof Error ? err.message : String(err)))
    audit('error', error.exitCode)
    return fail(error)
  }
}

/**
 * A sound too long to mix in memory (audio-core's `MixTooLongError`, docs/format/gladaudio.md,
 * Limits): the project is valid, the render or check is refused. Known by its name, so the
 * entry loads no audio code.
 */
function mixTooLong(err: unknown): CliError | undefined {
  if ((err as { name?: unknown } | null)?.name !== 'MixTooLongError') return undefined
  return new CliError(EXIT.file, (err as Error).message, undefined, {
    reason: 'resource_limit',
    suggestion: 'render a part of it (a range label with --labels), or shorten the timeline',
  })
}

/**
 * Commands load on first use from dist/lazy-*.mjs (fixed names: a rebuild overwrites them and
 * the next first use loads the new code) and their engines from dist/chunk-*.mjs. A rebuild
 * keeps the previous build's chunks; a process older than two rebuilds can still miss one,
 * and only a restart loads the new entry (docs/spec/agent-connector.md#startup).
 */
function staleBundle(err: unknown): CliError | undefined {
  const e = err as { code?: unknown; message?: unknown } | null
  if (e?.code !== 'ERR_MODULE_NOT_FOUND' || typeof e.message !== 'string') return undefined
  if (!/[\\/](chunk-[A-Z0-9]+|lazy-[a-z0-9-]+)\.mjs/.test(e.message)) return undefined
  return new CliError(
    EXIT.conversion,
    'gladoffice was updated while running; restart the MCP server',
    { cause: e.message },
    {
      reason: 'restart_required',
      suggestion:
        'restart the MCP server (in Claude Code: /mcp, then reconnect gladoffice; elsewhere restart the agent harness that started it), then call again. Meanwhile the same commands run from a shell: `gladoffice <command>` (in a checkout `packages/cli/bin/gladoffice <command>`), e.g. `gladoffice audio read <file>`',
    },
  )
}

/** `slides apply`: the command and its verb, when the first argument is one of the verbs its usage lists. */
export function commandPath(def: CommandDef, first: string | undefined): string {
  if (!first || !/^[a-z][a-z-]*$/.test(first)) return def.name
  const verb = new RegExp(`(?:^|\\| )${def.name} (?:<[^>]*\\b${first}\\b[^>]*>|${first}\\b)`)
  return verb.test(def.usage) ? `${def.name} ${first}` : def.name
}

// `everyday qr_make --wifi` holds a network's password
const SECRET_FLAG = /^--(password|api[-_]?key|token|secret|wifi)$/i

/** Secrets never reach the audit log; the flag stays so the call is still recognizable. */
export function redactArgv(argv: readonly string[]): string[] {
  const out: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    const eq = arg.indexOf('=')
    if (eq !== -1 && SECRET_FLAG.test(arg.slice(0, eq))) {
      out.push(`${arg.slice(0, eq)}=***`)
      continue
    }
    out.push(arg)
    if (SECRET_FLAG.test(arg) && i + 1 < argv.length) {
      out.push('***')
      i++
    }
  }
  return out
}

const GLOBAL_BOOLEANS = ['json', 'help', 'version']

/**
 * The argv of one invocation. A flag is boolean only in the command that declares it so
 * (docs takes a bare `--track`, music harmonize `--track <id>`); the command is found
 * first with the global switches alone, and an argv whose command that does not find
 * (a command's own switch before its name) falls back to every command's switches.
 */
export function parseCliArgs(argv: readonly string[], registry: CommandRegistry): ParsedArgs {
  const first = parseArgs(argv, new Set(GLOBAL_BOOLEANS))
  const [name, sub] = first.positionals
  const def = registry.get(name === 'help' ? (sub ?? '') : (name ?? ''))
  return parseArgs(argv, booleanFlags(def ? [def] : registry.list()))
}

function booleanFlags(defs: readonly CommandDef[]): Set<string> {
  const names = new Set(GLOBAL_BOOLEANS)
  for (const def of defs) {
    for (const o of def.options ?? []) if (!o.value) names.add(o.name)
  }
  return names
}

function withGuess(guess: string | undefined, fallback: string, prefix = ''): string {
  return guess ? `did you mean \`${prefix}${guess}\`? (${fallback})` : fallback
}

function globalHelp(registry: CommandRegistry): string {
  const defs = registry.list()
  const width = Math.max(...defs.map((d) => d.name.length))
  return [
    `gladoffice ${VERSION} — GladOffice command line`,
    '',
    'Usage: gladoffice <command> [options]',
    '',
    'Commands:',
    ...defs.map((d) => `  ${d.name.padEnd(width)}  ${d.summary.split('\n')[0]}`),
    '',
    'Global options:',
    '  --json     machine-readable output (one JSON object on stdout)',
    '  --help     show help for a command',
    '  --version  print the version',
    '',
    'Exit codes: 0 ok, 1 usage, 2 file, 3 conversion failed, 4 unavailable here (needs a browser, the app, a model or a library), 5 a check with --fail-on found an issue',
    'Errors (--json): { status, tool, code, exit_code, message, suggestion?, detail? }; code is a stable string such as unknown_op or target_not_found',
    'Batches (<domain> apply --ops): --mode strict by default (a rejected op writes nothing); --mode best-effort writes what applied and answers status "partial" with detail.batch counts',
  ].join('\n')
}

/** The process entry (bin/gladoffice): runs one invocation and exits with its code. */
export function main(argv: readonly string[]): void {
  // stdout is async on a pipe: exiting right after write() drops everything past the
  // 64 KiB pipe buffer, so a `--json` consumer would see a cut JSON object
  const exit = (code: number) =>
    process.stdout.write('', (err) =>
      process.exit(code || (err && 'code' in err && err.code === 'EPIPE' ? 141 : 0)),
    )
  runCli(argv).then(exit, (err) => {
    process.stderr.write(
      `gladoffice: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`,
    )
    exit(EXIT.conversion)
  })
}

// build.mjs computes dist/mcp-schemas.json with the built entry
export { computeTypedSchemas } from './mcp/op-schemas'

// `node dist/gladoffice.mjs …` runs the entry directly; bin/gladoffice imports it and calls
// main. This code may sit in a chunk beside the entry, so the entry is named by its file.
if (process.argv[1] && isEntry(process.argv[1])) main(process.argv.slice(2))

function isEntry(script: string): boolean {
  try {
    return realpathSync(script) === fileURLToPath(new URL('gladoffice.mjs', import.meta.url))
  } catch {
    return false
  }
}
