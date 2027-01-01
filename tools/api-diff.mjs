#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Classifies a change of the public API (docs/spec/agent-connector.md, Contract snapshot):
 * packages/cli/api/contract.json and live-tools.json at a base against the working copy.
 *
 *   node tools/api-diff.mjs                    against `next`
 *   node tools/api-diff.mjs --base main        another base
 *   node tools/api-diff.mjs --released <ref>   the last release, whose `api` a breaking change must exceed
 *
 * Breaking (an `api` bump over the release and a CHANGELOG "Breaking" line): a tool,
 * parameter, op, field, alias, enum value, error, warning or issue code, command or option
 * removed; a type, unit or exit code changed; a bound tightened; an input that becomes
 * required; an op that now needs the app. Additive (an "Added" line): anything new that
 * nothing has to send, and an input that now takes more, every old call still valid. A name moved to aliases (an op whose new name lists the old one, a
 * field the field aliases map) and a changed usage or description text are neither. Exits 1
 * with the reasons when the CHANGELOG or `api` does not say what the change needs.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const API = 'packages/cli/api'
const FILES = ['contract.json', 'live-tools.json']
const CHANGELOG = 'packages/cli/CHANGELOG.md'

/** Parts that are derived from the rest or informative: their changes need no line. */
const NEUTRAL =
  /^(?:tools_by_feature|tools_by_library|http_deltas)\b|\.annotations\b|^ops\.[^.]+\.[^.]+\.group$/

/**
 * Every difference between two contracts, as `{ path, kind, value? }`: `removed`, `added`
 * or `changed` (`from` → `to`). Arrays are sets of names or values. An `anyOf` is compared
 * choice by choice, so a value added to one choice's enum, or a choice appended, is an
 * addition; any other change of its choices reads as breaking. A `oneOf` that changes at all is
 * one `changed`, breaking: a new choice can make an input match two and fail.
 * @param {any} a
 * @param {any} b
 * @param {string} [path]
 * @returns {{ path: string, kind: string, value?: any, from?: any, to?: any }[]}
 */
export function differences(a, b, path = '') {
  const at = (key) => (path ? `${path}.${key}` : String(key))
  if (Array.isArray(a) && Array.isArray(b)) {
    if (/(?:^|\.)oneOf$/.test(path))
      return JSON.stringify(a) === JSON.stringify(b)
        ? []
        : [{ path, kind: 'changed', from: a, to: b }]
    // choices appended at the end are additions; the others compare choice by choice
    if (/(?:^|\.)anyOf$/.test(path) && a.length <= b.length)
      return [
        ...a.flatMap((v, i) => differences(v, b[i], at(i))),
        ...b.slice(a.length).map((value) => ({ path, kind: 'added', value })),
      ]
    const key = (v) => JSON.stringify(v)
    const left = new Set(a.map(key))
    const right = new Set(b.map(key))
    return [
      ...a.filter((v) => !right.has(key(v))).map((value) => ({ path, kind: 'removed', value })),
      ...b.filter((v) => !left.has(key(v))).map((value) => ({ path, kind: 'added', value })),
    ]
  }
  const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
  if (object(a) && object(b)) {
    // one type that became a choice is the first of the choices
    if (b.anyOf && !a.anyOf) {
      const shared = Object.entries(a).filter(([k]) => k in b)
      const own = Object.entries(a).filter(([k]) => !(k in b))
      const first = Object.fromEntries(own)
      return differences({ ...Object.fromEntries(shared), anyOf: [first] }, b, path)
    }
    const out = []
    for (const k of Object.keys(a))
      if (!(k in b)) out.push({ path: at(k), kind: 'removed', value: a[k] })
      else out.push(...differences(a[k], b[k], at(k)))
    for (const k of Object.keys(b))
      if (!(k in a)) out.push({ path: at(k), kind: 'added', value: b[k] })
    return out
  }
  return JSON.stringify(a) === JSON.stringify(b) ? [] : [{ path, kind: 'changed', from: a, to: b }]
}

/** `ops.<domain>.<op>` or `ops.<domain>.<op>.fields.<field>` of a path, when it is one. */
const OP = /^ops\.([^.]+)\.([^.]+)$/
const FIELD = /^ops\.([^.]+)\.([^.]+)\.fields\.([^.]+)$/

/** Whether a removed op or field lives on under an alias in the new contract. */
function aliased(change, next) {
  const op = OP.exec(change.path)
  if (op) {
    const ops = next.ops?.[op[1]] ?? {}
    return Object.values(ops).some((entry) => entry?.aliases?.includes(op[2]))
  }
  const field = FIELD.exec(change.path)
  if (field) return next.ops?.[field[1]]?.[field[2]]?.field_aliases?.[field[3]] !== undefined
  return false
}

// The snapshot reads a unit from description words, so an enum's unit is a word that named
// something else ("chart-grow (bars rise)"); an enum's values bind a caller, not that word.
// So was "in" on a whole number ("0-11 in PowerPoint's order"): no field counts whole inches.
// A plain text or yes/no field binds no unit either ("s" from "an http(s) URL"); arrays, objects
// and choices can hold numbers, so their units stay.
function wordUnit(change, prev) {
  if (!change.path.endsWith('.unit')) return false
  const field = change.path
    .split('.')
    .slice(0, -1)
    .reduce((node, key) => node?.[key], prev)
  return (
    Array.isArray(field?.enum) ||
    (field?.type === 'integer' && field.unit === 'in') ||
    (field?.type !== undefined &&
      [field.type].flat().every((t) => ['string', 'null', 'boolean'].includes(t)))
  )
}

/** an input's bounds: dropping one loosens the input (additive), adding one tightens it (breaking) */
const BOUNDS = new Set(['minimum', 'maximum', 'minItems', 'maxItems'])

const typeOf = (value) =>
  value === null ? 'null' : Number.isInteger(value) ? 'integer' : typeof value
/** the types a field takes; a list of values without a type has those of its values */
const typesOf = (field) =>
  field.anyOf?.flatMap(typesOf) ?? [field.type ?? (field.enum ?? [field.const]).map(typeOf)].flat()

const choicesOf = (field) => field.anyOf?.flatMap(choicesOf) ?? [field]

/** whether `field`, without a list of values or choices, takes every value that `was` took */
function takesAll(field, was) {
  if (field?.type === undefined || field.enum || field.anyOf) return false
  const types = typesOf(field)
  return (
    typesOf(was).every(
      (type) => types.includes(type) || (type === 'integer' && types.includes('number')),
    ) &&
    // a property one of the choices did not have may have been sent there as anything
    Object.entries(field.properties ?? {}).every(([name, now]) =>
      choicesOf(was).every((choice) => {
        const own = choice.properties?.[name]
        return own && (own.required || !now.required) && takesAll(now, own)
      }),
    )
  )
}

const PARAM = /^tools\.[^.]+\.params\./

/** whether an input lost its list of values or choices as a whole and now takes any of their types */
function opened(change, prev, next) {
  const path = change.path.split('.')
  const leaf = path.pop()
  if (leaf !== 'enum' && leaf !== 'anyOf') return false
  if (!FIELD.test(path.join('.')) && !PARAM.test(change.path)) return false
  const [was, field] = [prev, next].map((from) => path.reduce((node, key) => node?.[key], from))
  return takesAll(field, was)
}

/**
 * Each difference with its class: `breaking`, `additive` or `neutral`.
 * @param {any} prev
 * @param {any} next
 */
export function classify(prev, next) {
  const { api: _a, ...left } = prev
  const { api: _b, ...right } = next
  return differences(left, right).map((change) => {
    const leaf = change.path.split('.').at(-1) ?? ''
    let kind = 'additive'
    if (NEUTRAL.test(change.path)) kind = 'neutral'
    // an input no longer required, or an op that no longer needs the app, is an addition
    else if (change.kind === 'removed')
      kind =
        leaf === 'required' || leaf === 'needs' || BOUNDS.has(leaf) || opened(change, prev, next)
          ? 'additive'
          : aliased(change, next) || wordUnit(change, prev)
            ? 'neutral'
            : 'breaking'
    else if (change.kind === 'added') {
      // a new input that must be sent, an op that now needs the app, or a new bound on an input;
      // an op that needed the app took no call before, so its new fields break nothing
      const field = FIELD.exec(change.path)
      const required =
        change.value?.required === true &&
        /\.(?:params|fields|properties)\.[^.]+$/.test(change.path) &&
        !(field && prev.ops?.[field[1]]?.[field[2]]?.needs !== undefined)
      if (required || leaf === 'required' || leaf === 'needs' || BOUNDS.has(leaf)) kind = 'breaking'
    } else if (leaf === 'minimum' || leaf === 'minItems')
      kind = change.to < change.from ? 'additive' : 'breaking'
    else if (leaf === 'maximum' || leaf === 'maxItems')
      kind = change.to > change.from ? 'additive' : 'breaking'
    // help text: a usage or description that names a new option is no change to a caller
    else if (leaf === 'group' || leaf === 'usage' || leaf === 'description') kind = 'neutral'
    else kind = 'breaking'
    return { ...change, class: kind }
  })
}

/** The bullet lines under `### <heading>` in the CHANGELOG's Unreleased section. */
export function changelogLines(text, heading) {
  const unreleased = /^## Unreleased\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(text ?? '')?.[1] ?? ''
  const section =
    new RegExp(`^### ${heading}\\s*$([\\s\\S]*?)(?=^### |(?![\\s\\S]))`, 'm').exec(
      unreleased,
    )?.[1] ?? ''
  return section.split('\n').filter((line) => /^\s*- \S/.test(line))
}

/**
 * What the change needs that the CHANGELOG or `api` does not say: an empty list when all is
 * well. `released` is the last release's contract (by default the base's).
 */
export function violations({ prev, next, released = prev, changelogBefore, changelogAfter }) {
  const changes = classify(prev, next)
  const out = []
  const gained = (heading) =>
    changelogLines(changelogAfter, heading).length > changelogLines(changelogBefore, heading).length
  if (changes.some((c) => c.class === 'breaking')) {
    if (!(next.api > released.api))
      out.push(
        `a breaking change needs "api" above ${released.api} (packages/cli/src/api-version.ts)`,
      )
    if (!gained('Breaking')) out.push(`a breaking change needs a "Breaking" line in ${CHANGELOG}`)
  }
  if (changes.some((c) => c.class === 'additive') && !gained('Added'))
    out.push(`an addition needs an "Added" line in ${CHANGELOG}`)
  return { changes, violations: out }
}

function git(args) {
  try {
    return execFileSync('git', args, {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  } catch {
    return undefined
  }
}

/** contract.json and live-tools.json as one object; undefined when the ref has no contract. */
function contractAt(ref) {
  const parts = FILES.map((file) =>
    ref
      ? git(['show', `${ref}:${API}/${file}`])
      : existsSync(join(ROOT, API, file))
        ? readFileSync(join(ROOT, API, file), 'utf8')
        : undefined,
  )
  if (parts[0] === undefined) return undefined
  return Object.assign({}, ...parts.map((text) => (text ? JSON.parse(text) : {})))
}

function main(argv) {
  const option = (name, fallback) => {
    const at = argv.indexOf(name)
    return at >= 0 ? argv[at + 1] : fallback
  }
  const base = option('--base', 'next')
  const prev = contractAt(base)
  const next = contractAt(undefined)
  if (!next) {
    console.error(`No ${API}/contract.json: run bun run api:snapshot.`)
    return 1
  }
  if (!prev) {
    console.log(`${base} has no contract yet: nothing to compare.`)
    return 0
  }
  const releasedRef = option('--released', undefined)
  const result = violations({
    prev,
    next,
    released: (releasedRef && contractAt(releasedRef)) || prev,
    changelogBefore: git(['show', `${base}:${CHANGELOG}`]) ?? '',
    changelogAfter: existsSync(join(ROOT, CHANGELOG))
      ? readFileSync(join(ROOT, CHANGELOG), 'utf8')
      : '',
  })
  const shown = result.changes.filter((c) => c.class !== 'neutral')
  console.log(shown.length ? `API changes against ${base}:` : `No API change against ${base}.`)
  for (const c of shown)
    console.log(
      `  ${c.class}: ${c.kind} ${c.path}${c.kind === 'changed' ? ` (${JSON.stringify(c.from)} → ${JSON.stringify(c.to)})` : c.value !== undefined && typeof c.value !== 'object' ? ` ${JSON.stringify(c.value)}` : ''}`,
    )
  for (const v of result.violations) console.error(`Not allowed yet: ${v}`)
  return result.violations.length ? 1 : 0
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  process.exit(main(process.argv.slice(2)))
