// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Step, StepMap, StepResult, type Mappable } from '@tiptap/pm/transform'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { pendingNumberingDirty } from '@gladoffice/docs-core/editor/pending-numbering'
import type { FileActionContext } from '../file-actions'

/** Existing controller fields only. This is inverse material, not another document model. */
const VALUE_KEYS = [
  'source',
  'section',
  'sections',
  'pageColor',
  'header',
  'footer',
  'hfVariants',
  'sectionHfEdits',
  'hfLinks',
  'titlePg',
  'evenOddHf',
  'mirrorMargins',
  'pgNumEdit',
  'pgNumDirtySections',
  'pendingNumbering',
  'defaultFonts',
  'styleUpserts',
  'comments',
  'watermark',
  'watermarkStyle',
  'watermarkPicture',
  'inkAnnotations',
  'footnotes',
  'endnotes',
  'sources',
  'themeFonts',
  'themeColors',
  'protection',
  'writeProtection',
  'removePersonalInfo',
] as const satisfies readonly (keyof FileActionContext)[]
const DIRTY_GROUPS = {
  sectionDirty: ['section'],
  sectionsDirty: ['sections'],
  pageColorDirty: ['pageColor'],
  headerDirty: ['header'],
  footerDirty: ['footer'],
  hfVariantsDirty: ['hfVariants'],
  titlePgDirty: ['titlePg'],
  evenOddHfDirty: ['evenOddHf'],
  mirrorMarginsDirty: ['mirrorMargins'],
  numberingDirty: ['pendingNumbering'],
  commentsDirty: ['comments'],
  watermarkDirty: ['watermark', 'watermarkStyle', 'watermarkPicture'],
  inksDirty: ['inkAnnotations'],
  notesDirty: ['footnotes', 'endnotes'],
  sourcesDirty: ['sources'],
  themeFontsDirty: ['themeFonts'],
  themeColorsDirty: ['themeColors'],
  protectionDirty: ['protection'],
  writeProtectionDirty: ['writeProtection'],
  removePersonalInfoDirty: ['removePersonalInfo'],
} as const
const DIRTY_KEYS = Object.keys(DIRTY_GROUPS) as Array<keyof typeof DIRTY_GROUPS>
/** dirty flags the controller derives from their store: installing that store sets them */
const DERIVED = new Set<DocsStoreKey>(['numberingDirty'])
export type DocsStoreKey = (typeof VALUE_KEYS)[number] | keyof typeof DIRTY_GROUPS
export type DocsStoreSnapshot = Pick<FileActionContext, DocsStoreKey>
interface DocsStorePatch {
  before: Partial<DocsStoreSnapshot>
  after: Partial<DocsStoreSnapshot>
}

export function equalStoreValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false
  if (a instanceof Map || b instanceof Map)
    return a instanceof Map && b instanceof Map && equalStoreValue([...a], [...b])
  if (ArrayBuffer.isView(a) || ArrayBuffer.isView(b))
    return (
      ArrayBuffer.isView(a) &&
      ArrayBuffer.isView(b) &&
      equalStoreValue(
        Array.from(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)),
        Array.from(new Uint8Array(b.buffer, b.byteOffset, b.byteLength)),
      )
    )
  const ka = Object.keys(a)
  const kb = Object.keys(b)
  return (
    ka.length === kb.length &&
    ka.every(
      (key) =>
        Object.hasOwn(b, key) &&
        equalStoreValue((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
    )
  )
}
/** the parsed file the stores are of: as opened, or as it was last settled */
export const sourceOf = ({ doc, source }: FileActionContext) =>
  doc?.sources?.[source] ?? doc?.parsed

export function captureDocsStores(context: FileActionContext): DocsStoreSnapshot {
  return structuredClone(
    Object.fromEntries([...VALUE_KEYS, ...DIRTY_KEYS].map((key) => [key, context[key]])),
  ) as DocsStoreSnapshot
}
export function storesChanged(patch: DocsStorePatch): boolean {
  return VALUE_KEYS.some((key) => !equalStoreValue(patch.before[key], patch.after[key]))
}

const ID_ARRAYS = new Set<DocsStoreKey>(['comments', 'footnotes', 'endnotes', 'inkAnnotations'])
const KEYED_RECORDS = new Set<DocsStoreKey>(['styleUpserts', 'sectionHfEdits', 'hfLinks'])
/**
 * Applies a patch on top of later manual store edits. A value or keyed entry the user
 * changed since the patch was made keeps the user's version, so an undo never fails.
 */
function rebaseStore(
  key: DocsStoreKey,
  current: unknown,
  before: unknown,
  after: unknown,
): unknown {
  const arrays = ID_ARRAYS.has(key)
  if (!arrays && !KEYED_RECORDS.has(key)) return equalStoreValue(current, before) ? after : current
  const asMap = (value: unknown): Map<string, unknown> =>
    arrays
      ? new Map((value as Array<{ id: string }>).map((entry) => [entry.id, entry]))
      : new Map(Object.entries(value as Record<string, unknown>))
  const old = asMap(before)
  const next = asMap(after)
  const live = asMap(current)
  for (const id of new Set([...old.keys(), ...next.keys()])) {
    if (equalStoreValue(old.get(id), next.get(id)) && old.has(id) === next.has(id)) continue
    if (live.has(id) !== old.has(id) || !equalStoreValue(live.get(id), old.get(id))) continue
    if (next.has(id)) live.set(id, structuredClone(next.get(id)))
    else live.delete(id)
  }
  if (!arrays) return Object.fromEntries(live)
  // what comes back does so in its place
  const inPlace = live.size === next.size && [...next.keys()].every((id) => live.has(id))
  return inPlace ? [...next.keys()].map((id) => live.get(id)) : [...live.values()]
}

/** Only writes are compared, so untouched later manual stores survive selective undo. */
function applyDocsStorePatch(current: DocsStoreSnapshot, patch: DocsStorePatch): DocsStoreSnapshot {
  const next = structuredClone(current)
  for (const key of VALUE_KEYS) {
    if (equalStoreValue(patch.before[key], patch.after[key])) continue
    ;(next as Record<string, unknown>)[key] = structuredClone(
      rebaseStore(key, current[key], patch.before[key], patch.after[key]),
    )
  }
  for (const key of DIRTY_KEYS) {
    if (equalStoreValue(patch.before[key], patch.after[key])) continue
    const target = patch.after[key]
    const unrelated = DIRTY_GROUPS[key].some(
      (dependency) => !equalStoreValue(next[dependency], patch.after[dependency]),
    )
    // A sibling store changed after the receipt. Preserve its dirty metadata.
    if (unrelated) continue
    ;(next as Record<string, unknown>)[key] = structuredClone(target)
  }
  return next
}

/**
 * What the history keeps of a change: the stores it changed, and of the ink on both sides
 * only the id. Whole snapshots took megabytes a stroke. A change that sets a dirty flag
 * keeps the flag's stores whole: undoing it compares them with the later ones.
 */
function onlyChanged({ before, after }: DocsStorePatch): DocsStorePatch {
  const differs = (key: DocsStoreKey) => !equalStoreValue(before[key], after[key])
  const flags = DIRTY_KEYS.filter(differs)
  const whole = new Set<DocsStoreKey>(flags.flatMap((flag) => DIRTY_GROUPS[flag]))
  const keys = new Set<DocsStoreKey>([...whole, ...VALUE_KEYS.filter(differs), ...flags])
  const pick = (from: Partial<DocsStoreSnapshot>, other: Partial<DocsStoreSnapshot>) => {
    const kept: Record<string, unknown> = Object.fromEntries(
      [...keys].map((key) => [key, from[key]]),
    )
    if (keys.has('inkAnnotations') && !whole.has('inkAnnotations')) {
      const others = new Map(other.inkAnnotations?.map((ink) => [ink.id, ink]))
      kept.inkAnnotations = from.inkAnnotations?.map((ink) =>
        equalStoreValue(ink, others.get(ink.id)) ? { id: ink.id } : ink,
      )
    }
    return kept
  }
  return { before: pick(before, after), after: pick(after, before) }
}

/** A real ProseMirror history step, committed with the body transaction. */
export class DocsStoreStep extends Step {
  readonly patch: DocsStorePatch
  constructor(patch: DocsStorePatch) {
    super()
    this.patch = onlyChanged(patch)
  }
  apply(doc: ProseMirrorNode): StepResult {
    return StepResult.ok(doc)
  }
  invert(): DocsStoreStep {
    return new DocsStoreStep({ before: this.patch.after, after: this.patch.before })
  }
  map(_mapping: Mappable): DocsStoreStep {
    return this
  }
  getMap(): StepMap {
    return StepMap.empty
  }
  toJSON() {
    return { stepType: 'gladofficeDocsStores', patch: this.patch }
  }
  static fromJSON(_schema: unknown, json: { patch: DocsStorePatch }): DocsStoreStep {
    return new DocsStoreStep(json.patch)
  }
}
Step.jsonID('gladofficeDocsStores', DocsStoreStep)

export interface DocsStoreAuthority {
  capture(): DocsStoreSnapshot
  /** Must synchronously install the already-validated values using controller setters. */
  install(next: DocsStoreSnapshot): void
}
export function installDocsStoreHistory(editor: Editor, authority: DocsStoreAuthority): () => void {
  // History outlives the panel/provider and keeps normal undo usable after disposal.
  // Checked on the live state: a plugin registered before the view mounted is gone.
  const installed = editor.state.plugins.some((p) =>
    String((p as unknown as { key: string }).key).startsWith('gladofficeDocsStores$'),
  )
  if (installed) return () => {}
  const key = new PluginKey('gladofficeDocsStores')
  const plugin = new Plugin({
    key,
    state: {
      init: () => null,
      apply(tr) {
        let next: DocsStoreSnapshot | null = null
        for (const step of tr.steps)
          if (step instanceof DocsStoreStep)
            next = applyDocsStorePatch(next ?? authority.capture(), step.patch)
        if (next) authority.install(next)
        return null
      },
    },
  })
  editor.registerPlugin(plugin)
  return () => {}
}

/** Routes only changed values through the controller's existing setters. */
export function installDocsStores(context: FileActionContext, next: DocsStoreSnapshot): void {
  const keys = [...VALUE_KEYS, ...DIRTY_KEYS].filter((key) => !DERIVED.has(key))
  for (const key of keys) {
    if (equalStoreValue(context[key], next[key])) continue
    const setter = `set${key[0].toUpperCase()}${key.slice(1)}` as keyof FileActionContext
    if (typeof context[setter] !== 'function')
      throw new Error(`Missing Docs store setter: ${setter}`)
  }
  for (const key of keys) {
    if (equalStoreValue(context[key], next[key])) continue
    const setter = `set${key[0].toUpperCase()}${key.slice(1)}` as keyof FileActionContext
    const write = context[setter] as ((value: unknown) => void) | undefined
    if (typeof write !== 'function') throw new Error(`Missing Docs store setter: ${setter}`)
    write(structuredClone(next[key]))
  }
  context.dirtyRef.current = true
}

/** Prepared tools call existing helpers against an isolated copy of the same stores. */
export function draftDocsContext(context: FileActionContext, editor: Editor) {
  const draft = captureDocsStores(context)
  const out = {
    ...context,
    editor,
    dirtyRef: { current: context.dirtyRef.current },
  } as FileActionContext
  for (const key of [...VALUE_KEYS, ...DIRTY_KEYS]) {
    Object.defineProperty(out, key, { get: () => draft[key], configurable: true })
    const setter = `set${key[0].toUpperCase()}${key.slice(1)}`
    ;(out as unknown as Record<string, unknown>)[setter] = (value: unknown) => {
      ;(draft as Record<string, unknown>)[key] =
        typeof value === 'function' ? value(draft[key]) : value
      // the controller derives it from the pending numbering; the draft follows suit
      if (key === 'pendingNumbering')
        draft.numberingDirty = pendingNumberingDirty(draft.pendingNumbering)
    }
  }
  return { context: out, snapshot: () => structuredClone(draft) }
}
