// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Step, StepMap, StepResult, type Mappable } from '@tiptap/pm/transform'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import type { FileActionContext } from '../file-actions'

/** Existing controller fields only. This is inverse material, not another document model. */
const VALUE_KEYS = [
  'section',
  'sections',
  'trailingStartType',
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
  'zoteroDocumentData',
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
  zoteroDocumentDataDirty: ['zoteroDocumentData'],
  themeFontsDirty: ['themeFonts'],
  themeColorsDirty: ['themeColors'],
  protectionDirty: ['protection'],
  writeProtectionDirty: ['writeProtection'],
  removePersonalInfoDirty: ['removePersonalInfo'],
} as const
const DIRTY_KEYS = Object.keys(DIRTY_GROUPS) as Array<keyof typeof DIRTY_GROUPS>
export type DocsStoreKey = (typeof VALUE_KEYS)[number] | keyof typeof DIRTY_GROUPS
export type DocsStoreSnapshot = Pick<FileActionContext, DocsStoreKey>
export interface DocsStorePatch {
  before: DocsStoreSnapshot
  after: DocsStoreSnapshot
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
export function captureDocsStores(context: FileActionContext): DocsStoreSnapshot {
  return structuredClone(
    Object.fromEntries([...VALUE_KEYS, ...DIRTY_KEYS].map((key) => [key, context[key]])),
  ) as DocsStoreSnapshot
}
export function storesChanged(patch: DocsStorePatch): boolean {
  return VALUE_KEYS.some((key) => !equalStoreValue(patch.before[key], patch.after[key]))
}

const ID_ARRAYS = new Set<DocsStoreKey>(['comments', 'footnotes', 'endnotes'])
const KEYED_RECORDS = new Set<DocsStoreKey>(['styleUpserts', 'sectionHfEdits', 'hfLinks'])
function rebaseKeyedStore(
  key: DocsStoreKey,
  current: unknown,
  before: unknown,
  after: unknown,
): { value: unknown } | null {
  const arrays = ID_ARRAYS.has(key)
  if (!arrays && !KEYED_RECORDS.has(key))
    return equalStoreValue(current, before) ? { value: after } : null
  const asMap = (value: unknown): Map<string, unknown> =>
    arrays
      ? new Map((value as Array<{ id: string }>).map((entry) => [entry.id, entry]))
      : new Map(Object.entries(value as Record<string, unknown>))
  const old = asMap(before)
  const next = asMap(after)
  const live = asMap(current)
  for (const id of new Set([...old.keys(), ...next.keys()])) {
    if (equalStoreValue(old.get(id), next.get(id)) && old.has(id) === next.has(id)) continue
    if (live.has(id) !== old.has(id) || !equalStoreValue(live.get(id), old.get(id))) return null
    if (next.has(id)) live.set(id, structuredClone(next.get(id)))
    else live.delete(id)
  }
  return { value: arrays ? [...live.values()] : Object.fromEntries(live) }
}

/** Only writes are compared, so untouched later manual stores survive selective undo. */
export function applyDocsStorePatch(
  current: DocsStoreSnapshot,
  patch: DocsStorePatch,
): DocsStoreSnapshot | null {
  const next = structuredClone(current)
  for (const key of VALUE_KEYS) {
    if (equalStoreValue(patch.before[key], patch.after[key])) continue
    const rebased = rebaseKeyedStore(key, current[key], patch.before[key], patch.after[key])
    if (!rebased) return null
    ;(next as Record<string, unknown>)[key] = structuredClone(rebased.value)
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

/** A real ProseMirror history step, committed with the body transaction. */
export class DocsStoreStep extends Step {
  constructor(readonly patch: DocsStorePatch) {
    super()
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
const installedStoreHistory = new WeakSet<Editor>()
export function installDocsStoreHistory(editor: Editor, authority: DocsStoreAuthority): () => void {
  // History outlives the panel/provider and keeps normal undo usable after disposal.
  if (installedStoreHistory.has(editor)) return () => {}
  const key = new PluginKey('gladofficeDocsStores')
  const plugin = new Plugin({
    key,
    filterTransaction(tr) {
      let next = authority.capture()
      for (const step of tr.steps)
        if (step instanceof DocsStoreStep) {
          const applied = applyDocsStorePatch(next, step.patch)
          if (!applied) return false
          next = applied
        }
      return true
    },
    state: {
      init: () => null,
      apply(tr) {
        let next: DocsStoreSnapshot | null = null
        for (const step of tr.steps)
          if (step instanceof DocsStoreStep) {
            next = applyDocsStorePatch(next ?? authority.capture(), step.patch)
            if (!next) throw new Error('Docs store transaction lost its preflight.')
          }
        if (next) authority.install(next)
        return null
      },
    },
  })
  editor.registerPlugin(plugin)
  installedStoreHistory.add(editor)
  return () => {}
}

/** Routes only changed values through the controller's existing setters. */
export function installDocsStores(context: FileActionContext, next: DocsStoreSnapshot): void {
  for (const key of [...VALUE_KEYS, ...DIRTY_KEYS]) {
    if (equalStoreValue(context[key], next[key])) continue
    const setter = `set${key[0].toUpperCase()}${key.slice(1)}` as keyof FileActionContext
    if (typeof context[setter] !== 'function')
      throw new Error(`Missing Docs store setter: ${setter}`)
  }
  for (const key of [...VALUE_KEYS, ...DIRTY_KEYS]) {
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
    }
  }
  return { context: out, snapshot: () => structuredClone(draft) }
}
