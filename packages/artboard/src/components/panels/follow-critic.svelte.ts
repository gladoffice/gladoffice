// SPDX-License-Identifier: Apache-2.0
import { untrack } from 'svelte'
import type { CriticIssue } from '../../agent/critic-types'
import { critiqueInApp } from '../../agent/design-check'
import { editor } from '../../store/editorStore.svelte'
import type { Page } from '../../types'

/** The design critic's errors and warnings that `wanted` lets through, page by page, following the
 * open document while the panel that calls it is there. */
export function followCritic(wanted: (issue: CriticIssue) => boolean) {
  let found = $state.raw(new Map<Page, CriticIssue[]>())
  let failed = $state(false)
  /** the page size the findings are for: a resize can keep the page objects */
  let size = ''
  const waiting = $derived(!failed && editor.doc.pages.some((page) => !found.has(page)))

  // an edit makes a new page object, so only the pages it changed are checked again
  $effect(() => {
    const now = editor.doc
    if (size !== (size = `${now.width}×${now.height}`)) found = new Map()
    let stopped = false
    const timer = setTimeout(async () => {
      for (const [index, page] of now.pages.entries()) {
        if (untrack(() => found.has(page))) continue
        const issues = await critiqueInApp(now, [index]).then(
          (result) => result.issues,
          () => undefined,
        )
        if (stopped) return
        failed = !issues
        if (!issues) return
        const kept = [...untrack(() => found)].filter(([old]) => now.pages.includes(old))
        found = new Map(kept).set(
          page,
          issues.filter((i) => i.severity !== 'info' && wanted(i)),
        )
      }
    }, 300)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  })

  return {
    get found() {
      return found
    },
    get failed() {
      return failed
    },
    get waiting() {
      return waiting
    },
  }
}
