// SPDX-License-Identifier: Apache-2.0
/**
 * The Docs agent surface's helpers for a run's work and its edits (agent-surface.ts,
 * docs/spec/docs-shared-agent.md): waiting while the run is active, whether a batch's steps
 * stay inside its ranges, and mapping a scope through a change.
 */
import type { Editor } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import type { Mappable, Step } from '@tiptap/pm/transform'
import { getSelectionScope, type SelectionScope } from '@gladoffice/docs-core/ai/protocol'

/** `work`'s value, or null as soon as `signal` aborts. */
export function whileActive<T>(work: Promise<T>, signal: AbortSignal): Promise<T | null> {
  return new Promise((resolve, reject) => {
    const aborted = () => {
      signal.removeEventListener('abort', aborted)
      resolve(null)
    }
    if (signal.aborted) {
      resolve(null)
      return
    }
    signal.addEventListener('abort', aborted, { once: true })
    work.then(
      (value) => {
        signal.removeEventListener('abort', aborted)
        resolve(value)
      },
      (error: unknown) => {
        signal.removeEventListener('abort', aborted)
        reject(error)
      },
    )
  })
}

/** Whether every step touches only the batch's ranges, each mapped through the steps before. */
export function withinBatch(
  steps: readonly Step[],
  initial: Array<{ from: number; to: number }>,
): boolean {
  let ranges = initial.map((range) => ({ ...range }))
  for (const step of steps) {
    const touched: Array<{ from: number; to: number }> = []
    step.getMap().forEach((from, to) => touched.push({ from, to }))
    if (!touched.length) {
      const span = step as { from?: number; to?: number; pos?: number }
      if (typeof span.from === 'number' && typeof span.to === 'number')
        touched.push({ from: span.from, to: span.to })
      else if (typeof span.pos === 'number') touched.push({ from: span.pos, to: span.pos + 1 })
      else return false
    }
    if (
      touched.some(
        (span) => !ranges.some((range) => span.from >= range.from && span.to <= range.to),
      )
    )
      return false
    ranges = ranges.map((range) => ({
      from: step.getMap().map(range.from, -1),
      to: step.getMap().map(range.to, 1),
    }))
  }
  return true
}

/**
 * Maps a scope and its batch ranges through one document change. The run's own edits
 * grow the range over text inserted at its edges; manual edits never do.
 */
export function remap(
  holder: { scope: SelectionScope; ranges?: Array<{ from: number; to: number }> },
  mapping: Mappable,
  doc: ProseMirrorNode,
  grow: boolean,
): void {
  const span = (from: number, to: number) => {
    const start = mapping.map(from, grow ? -1 : 1)
    return { from: start, to: Math.max(start, mapping.map(to, grow ? 1 : -1)) }
  }
  for (const range of holder.ranges ?? []) Object.assign(range, span(range.from, range.to))
  const { from, to } = span(holder.scope.from ?? 1, holder.scope.to ?? holder.scope.from ?? 1)
  // Preserve block-node boundaries instead of snapping them into adjacent text.
  const selection = { from, to, empty: from === to }
  const cells = holder.scope.cells
  holder.scope = getSelectionScope({ state: { doc, selection } } as unknown as Editor)
  if (cells) holder.scope.cells = true
}
