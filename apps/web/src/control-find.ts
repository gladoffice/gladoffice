// SPDX-License-Identifier: Apache-2.0
/**
 * The workspace control's `find_control` and `show_control` (docs/spec/agent-rpc.md, Workspace
 * control; docs/spec/command-search.md, The assistant asks where): the command search index of
 * a tab's editor, reached over the editor control RPC, and the shell's own controls. Split out
 * of control.ts.
 */
import type { EditorControlPort, FoundControl, Reply } from '@gladoffice/platform'
import type { ControlTabInfo, WorkspaceControlHost } from './control'
import { ControlError } from './control-catalog'

/** The prefix of the shell's own control ids in the results. */
const SHELL = 'shell:'
/** Shell matches added beside a tab's. */
const SHELL_BESIDE_TAB = 5
/** An editor without a command search (a viewer): its answer, worded here. */
const NO_INDEX = 'There is no controls index in this tab: its editor has no command search.'

interface FinderContext {
  host: WorkspaceControlHost
  /** the tab a call names, or the caller's; undefined for a Home caller naming none */
  target(tabId: unknown): ControlTabInfo | undefined
  /** the started editor of a tab, or a `stale` refusal */
  editor(target: ControlTabInfo): EditorControlPort
  /** a tab-bound dock caller: it cannot bring another tab to the front */
  bound: boolean
}

const shellIds = <T extends FoundControl>(controls: T[]): T[] =>
  controls.map((control) => ({ ...control, id: `${SHELL}${control.id}` }))

function value<T>(reply: Reply<T>): T {
  if (!reply.ok)
    throw new ControlError(reply.code, reply.code === 'unsupported' ? NO_INDEX : reply.message)
  return reply.value
}

/** The two tools' handlers. */
export function controlFinders(context: FinderContext) {
  const { host } = context
  const shellFind = async (query: string, limit: number) =>
    host.shellControls ? shellIds(await host.shellControls.find(query, limit)) : []
  return {
    async find_control(input: Record<string, unknown>) {
      const query = (input.query as string).trim()
      if (!query) throw new ControlError('invalid', 'Give words to look for.')
      const limit = (input.limit as number | undefined) ?? 10
      const target = context.target(input.tabId)
      if (!target) return { where: 'shell', controls: await shellFind(query, limit) }
      const port = context.editor(target)
      const shell = await shellFind(query, Math.min(limit, SHELL_BESIDE_TAB))
      const reply = port.findControls
        ? await port.findControls({ query, limit })
        : ({ ok: false, code: 'unsupported', message: NO_INDEX } as const)
      const where = { where: target.kind, tabId: target.id }
      if (!reply.ok && reply.code === 'unsupported')
        return { ...where, controls: [], note: NO_INDEX, shell }
      return { ...where, controls: value(reply), shell }
    },
    async show_control(input: Record<string, unknown>) {
      const id = input.id as string
      if (id.startsWith(SHELL)) {
        const shown = await host.shellControls?.show(id.slice(SHELL.length))
        if (!shown)
          throw new ControlError(
            'invalid',
            'There is no such control in the app; see find_control.',
          )
        return { ...shown, id }
      }
      const target = context.target(input.tabId)
      if (!target) throw new ControlError('stale', 'No tab is open; give a tabId, or a shell: id.')
      const port = context.editor(target)
      if (!port.showControl) throw new ControlError('unsupported', NO_INDEX)
      if (host.activeTab() !== target.id) {
        // the tab-bound dock follows the tab in front: bringing another forward ends its run
        if (context.bound)
          throw new ControlError(
            'forbidden',
            "This tab is not in front; tell the user which tab to open and the control's path.",
          )
        host.activate(target.id)
        // its editor is drawn once the tab shows
        await new Promise((done) => setTimeout(done, 100))
      }
      return value(await port.showControl({ id }))
    },
  }
}
