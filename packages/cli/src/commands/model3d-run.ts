// SPDX-License-Identifier: Apache-2.0
import { basename } from 'node:path'
import { FEATURE_3D } from '@gladoffice/platform/features'
import { flagBool, flagString, type ParsedArgs } from '../args'
import { checkResult } from '../check'
import {
  assertKeepsScene,
  newScene,
  openScene,
  SCENE_CHECK_CODES,
  SCENE_INPUTS,
  sceneIssueDrafts,
  sceneRecipes,
  cliLibrary,
} from '../formats/scene'
import type { SceneDoc } from '@gladoffice/scene3d-core/doc'
import {
  applyOps,
  LIBRARY_NOT_INSTALLED,
  librarySearch,
  readScene,
  type ApplyResult,
  type ModelLibraryHit,
  type ReadAnimation,
  type ReadExtent,
  type ReadNode,
  type SceneRead,
} from '@gladoffice/scene3d-core/agent'
import { extension, readInput, resolveInput, resolveOutput, writeChecked } from '../fs'
import { opFailure, opSuggestion, type OpFailure } from '../op-errors'
import { rejectedBatch, runApplyBatch } from '../batch'
import { aliasedDetail, canonicalOps, parseOpsArray, readOpsInput } from '../ops-input'
import type { CommandContext, CommandDef } from '../registry'
import { CliError, EXIT, type CommandResult, unavailable } from '../result'
import { MODEL_LIBRARY_HINT } from '../resources'

const VERBS = ['read', 'apply', 'check', 'create', 'search']

function unknownVerb(verb: string | undefined, verbs: string[]): never {
  throw new CliError(
    EXIT.usage,
    `expected "model3d ${verbs.join('|')}"`,
    { supported: verbs },
    {
      reason: verb === undefined ? 'missing_argument' : 'invalid_argument',
      suggestion: 'run `gladoffice help model3d`',
    },
  )
}

export function runSearch(args: ParsedArgs): Promise<CommandResult> {
  const verb = args.positionals[0]
  return verb === 'search' ? searchLibrary(args) : unknownVerb(verb, ['search'])
}

export const run: CommandDef['run'] = async (args, ctx) => {
  const [verb, file] = args.positionals
  switch (verb) {
    case 'read':
      return read(file, args, ctx)
    case 'apply':
      return apply(file, args, ctx)
    case 'check':
      return check(file, ctx)
    case 'create':
      return create(args, ctx)
    case 'search':
      return searchLibrary(args)
    default:
      return unknownVerb(verb, VERBS)
  }
}

function inputPath(file: string | undefined, ctx: CommandContext): string {
  const path = resolveInput(file, ctx)
  if (!(SCENE_INPUTS as readonly string[]).includes(extension(path)))
    throw new CliError(
      EXIT.usage,
      `${basename(path)}: a scene is a ${SCENE_INPUTS.join(', ')} file`,
      undefined,
      { reason: 'invalid_argument' },
    )
  return path
}

async function load(file: string | undefined, ctx: CommandContext) {
  const path = inputPath(file, ctx)
  return { path, doc: await openScene(readInput(path), path) }
}

function head(name: string, read: SceneRead): string {
  const s = read.scene
  const extent = read.extent ? `, extent ${size(read.extent)}` : ''
  return `${name}: ${read.nodes} node(s), ${read.triangles.toLocaleString('en')} triangle(s)${extent}, background ${s.background ?? 'none'}, ambient ${s.ambient} ${s.ambientColor}, render camera ${s.activeCamera ?? 'none'}`
}

const v = (x: number[]) => x.join(',')
/** world bounds as "2x1x1 m from 0,0,-2.5" (width x height x depth, from the lowest corner) */
const size = (e: ReadExtent): string => `${e.size.join('x')} m from ${v(e.min)}`

/** one line per node, indented by depth: the human form of `model3d read` */
function outline(nodes: ReadNode[], depth = 1): string[] {
  return nodes.flatMap((n) => {
    const parts = [
      `${'  '.repeat(depth)}${n.id} ${n.kind}${n.shape ? ` ${n.shape}` : ''}${n.recipe !== undefined ? ` recipe` : ''} "${n.name}"`,
    ]
    if (n.hidden) parts.push('hidden')
    if (n.position) parts.push(`at ${v(n.position)}`)
    if (n.rotation) parts.push(`rot ${v(n.rotation)}`)
    if (n.scale) parts.push(`scale ${v(n.scale)}`)
    if (n.params) parts.push(JSON.stringify(n.params))
    if (n.material) parts.push(`material ${JSON.stringify(n.material)}`)
    if (n.size && n.min) parts.push(`size ${size({ size: n.size, min: n.min })}`)
    if (n.slots?.length) parts.push(`slots ${n.slots.join(', ')}`)
    if (n.materials) parts.push(`materials ${JSON.stringify(n.materials)}`)
    if (n.light) parts.push(JSON.stringify(n.light))
    if (n.camera) parts.push(JSON.stringify(n.camera))
    return [parts.join('  '), ...outline(n.children ?? [], depth + 1)]
  })
}

/** the animation lines of `model3d read`: length and rate, model clips, then a line per track */
function animationLines(a: ReadAnimation): string[] {
  const lines = [`  animation ${a.duration} s at ${a.fps} fps${a.name ? ` "${a.name}"` : ''}`]
  for (const c of a.clips ?? [])
    lines.push(
      `    clip ${c.id} "${c.name}"${c.model ? ` of ${c.model}` : ''} ${c.duration} s${c.playing ? '' : ' (not playing)'}`,
    )
  for (const t of a.tracks ?? [])
    lines.push(
      typeof t.keys === 'number'
        ? `    ${t.id} ${t.property}: ${t.keys} key(s), ${t.from} to ${t.to} s`
        : `    ${t.id} ${t.property}: ${t.keys.map((k) => `${k.time} s ${JSON.stringify(k.value)} ${k.ease}`).join('; ')}`,
    )
  return lines
}

function intFlag(args: ParsedArgs, name: string): number | undefined {
  const raw = flagString(args, name)
  if (raw === undefined) return undefined
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 1)
    throw new CliError(EXIT.usage, `--${name} must be a whole number from 1`, undefined, {
      reason: 'invalid_argument',
    })
  return n
}

async function read(
  file: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  const { path, doc } = await load(file, ctx)
  try {
    const node = flagString(args, 'node')
    const keys = flagString(args, 'keys')
    const limit = intFlag(args, 'limit')
    let scene: SceneRead
    try {
      scene = readScene(doc, {
        ...(node !== undefined ? { node } : {}),
        ...(keys !== undefined ? { keys } : {}),
        ...(limit !== undefined ? { limit } : {}),
      })
    } catch (err) {
      throw new CliError(EXIT.usage, (err as Error).message, undefined, {
        reason: 'target_not_found',
        suggestion: 'run `gladoffice model3d read <file>` for the node ids',
      })
    }
    const summary = head(basename(path), scene)
    // the outline is the human output; --json carries the same as detail
    if (flagBool(args, 'json')) return { summary, detail: { ...scene } }
    return {
      summary: [
        summary,
        ...outline(scene.tree),
        ...(scene.note ? [`  … ${scene.note}`] : []),
        ...(scene.animation ? animationLines(scene.animation) : []),
      ].join('\n'),
    }
  } finally {
    doc.dispose()
  }
}

/** one run of the scene ops; a rejected batch leaves `doc` as it was */
async function attemptScene(doc: SceneDoc, ops: unknown[], ctx: CommandContext) {
  const library = cliLibrary()
  const result: ApplyResult = await applyOps(doc, ops, {
    ...(sceneRecipes.source ? { recipes: sceneRecipes.source } : {}),
    ...(library ? { library } : {}),
    // a model by file path (the command line only), read relative to the working directory
    readModel: async (file) => {
      const abs = resolveInput(file, ctx)
      return { bytes: readInput(abs), name: basename(abs) }
    },
  })
  return result.applied ? { ok: result } : { failure: result.failure }
}

const sceneSuggestion = (f: OpFailure) => opSuggestion(f, '3d')

/** applies `ops`, or throws the shared op-batch error; nothing is written on a failure */
async function applyBatch(doc: SceneDoc, ops: unknown[], ctx: CommandContext) {
  const r = await attemptScene(doc, ops, ctx)
  if (r.failure) throw rejectedBatch([opFailure(r.failure)], ops.length, sceneSuggestion)
  return r.ok
}

/** `model3d search <query>`: models of the fetched library, for an add of `{ kind: 'model', library: id }` */
async function searchLibrary(args: ParsedArgs): Promise<CommandResult> {
  const query = args.positionals.slice(1).join(' ')
  const library = cliLibrary()
  if (!library)
    throw unavailable(LIBRARY_NOT_INSTALLED, 'library:models', {
      // the 3D guide exists only in a build with 3D scenes
      suggestion: `add a model of your own to a design or video with {"op":"addModel3d","page":0,"src":"<file>.glb"}${FEATURE_3D ? ', or an object as a recipe (`gladoffice guide 3d gallery`, `gladoffice guide 3d recipe`)' : ''}`,
      install_hint: MODEL_LIBRARY_HINT,
    })
  const category = flagString(args, 'category')
  const limit = intFlag(args, 'limit')
  const answer = await librarySearch(library, {
    query,
    ...(category !== undefined ? { category } : {}),
    ...(limit !== undefined ? { limit } : {}),
  })
  if (answer.isError)
    throw new CliError(EXIT.usage, answer.output, undefined, { reason: 'invalid_argument' })
  const { results } = JSON.parse(answer.output) as { results: ModelLibraryHit[] }
  return {
    summary: results.length
      ? [
          `${results.length} model(s); add one to a design or video with {"op":"addModel3d","page":0,"src":"model:<id>"}${FEATURE_3D ? ', to a 3D scene with {"op":"add","node":{"kind":"model","library":"<id>"}}' : ''}`,
          ...results.map(
            (r) =>
              `  ${r.id}  "${r.name}"  ${r.category}  ${r.size.join(' × ')} m  ${r.triangles} triangles`,
          ),
        ].join('\n')
      : `no model found for "${query}"`,
    detail: { results },
  }
}

function checkSummary(doc: SceneDoc) {
  const issues = sceneIssueDrafts(doc)
  const warnings = issues.filter((i) => i.level !== 'info').length
  return {
    warnings,
    notes: issues.length - warnings,
    ...(issues.length ? { first: issues.slice(0, 5).map((i) => `${i.path}: ${i.message}`) } : {}),
  }
}

async function apply(
  file: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  const { path, doc } = await load(file, ctx)
  try {
    const { text, source } = readOpsInput(args, ctx)
    const { ops, aliased } = await canonicalOps(parseOpsArray(text, source, ctx.warn), '3d')
    const out = flagString(args, 'out')
    const {
      outcome: result,
      applied,
      done,
    } = await runApplyBatch(args, ops, (some) => attemptScene(doc, some, ctx), sceneSuggestion)
    const detail = {
      ops: ops.length,
      ...aliasedDetail(aliased),
      created: result.created,
      removed: result.removed,
      ...(doc.rest.notKept.length ? { not_kept: doc.rest.notKept } : {}),
      check: checkSummary(doc),
    }
    if (flagBool(args, 'dry-run'))
      return done({ summary: `dry run: ${applied} op(s) validated, nothing written`, detail })
    const output = resolveOutput(out, ctx, {
      fallback: path,
      force: flagBool(args, 'force'),
      fresh: out !== undefined,
    })
    if (extension(output) !== 'glb')
      throw new CliError(EXIT.usage, `${basename(output)}: a scene is saved as .glb`, undefined, {
        reason: 'invalid_argument',
        suggestion: 'pass --out <file.glb>',
      })
    assertKeepsScene(doc, path, output)
    await writeChecked(output, await doc.save())
    return done({
      summary: `applied ${applied} op(s) to ${basename(output)}${result.created.length ? `; created ${result.created.join(', ')}` : ''}`,
      outputPath: output,
      detail: {
        ...detail,
        hint: 'run `gladoffice model3d read` to confirm and `gladoffice model3d check` for what is left',
      },
    })
  } finally {
    doc.dispose()
  }
}

async function check(file: string | undefined, ctx: CommandContext): Promise<CommandResult> {
  const path = inputPath(file, ctx)
  let doc: SceneDoc
  try {
    doc = await openScene(readInput(path), path)
  } catch (err) {
    return checkResult(
      path,
      [{ code: 'parse', level: 'error', path: 'file', message: (err as Error).message }],
      SCENE_CHECK_CODES,
    )
  }
  try {
    return checkResult(path, sceneIssueDrafts(doc), SCENE_CHECK_CODES)
  } finally {
    doc.dispose()
  }
}

async function create(args: ParsedArgs, ctx: CommandContext): Promise<CommandResult> {
  const output = resolveOutput(flagString(args, 'out'), ctx, {
    force: flagBool(args, 'force'),
    fresh: true,
  })
  if (extension(output) !== 'glb')
    throw new CliError(EXIT.usage, `${basename(output)}: a new scene is a .glb`, undefined, {
      reason: 'invalid_argument',
    })
  const doc = newScene()
  try {
    let created: string[] = []
    if (flagString(args, 'ops') !== undefined) {
      const { text, source } = readOpsInput(args, ctx)
      const { ops } = await canonicalOps(parseOpsArray(text, source, ctx.warn), '3d')
      created = (await applyBatch(doc, ops, ctx)).created
    }
    await writeChecked(output, await doc.save())
    const scene = readScene(doc, { limit: 1 })
    return {
      summary: `created ${basename(output)} (${scene.nodes} node(s))`,
      outputPath: output,
      detail: {
        nodes: scene.nodes,
        created,
        check: checkSummary(doc),
        hint: 'read `gladoffice guide 3d ops`, then `gladoffice model3d apply`',
      },
    }
  } finally {
    doc.dispose()
  }
}
