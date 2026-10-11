// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
// Loaded template content, shared by every card and tile (the gallery and the editor's panel).
import type { Template } from '../types'

const templateCache = new Map<string, Template>()
const pendingLoads = new Map<string, Promise<Template>>()

export const cachedTemplate = (id: string) => templateCache.get(id) ?? null

/** A template's content, loaded once however many cards ask for it at the same time. */
export function fetchTemplate(
  id: string,
  load: (id: string) => Promise<Template>,
): Promise<Template> {
  const cached = templateCache.get(id)
  if (cached) return Promise.resolve(cached)
  let pending = pendingLoads.get(id)
  if (!pending) {
    pending = load(id)
      .then((tpl) => {
        templateCache.set(id, tpl)
        return tpl
      })
      .finally(() => pendingLoads.delete(id))
    pendingLoads.set(id, pending)
  }
  return pending
}
