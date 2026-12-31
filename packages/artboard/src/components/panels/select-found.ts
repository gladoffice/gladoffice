// SPDX-License-Identifier: Apache-2.0
import { editor } from '../../store/editorStore.svelte'
import { pathTo } from '../../utils/deep-select'

/** Shows what a check found: its page, with its elements selected (one in a group by its group). */
export function selectFound(index: number, ids: readonly string[]): void {
  if (editor.pageIndex !== index) editor.setPageIndex(index)
  const tops = ids.flatMap((id) => pathTo(editor.page, id)[0] ?? [])
  editor.select([...new Set(tops.filter((el) => !el.locked).map((el) => el.id))])
}
