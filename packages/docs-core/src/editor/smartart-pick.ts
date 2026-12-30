// SPDX-License-Identifier: Apache-2.0
// The SmartArt node a click picks in Docs (docs/spec/smartart.md, Editing in Docs): a click
// on a drawn node selects its block and names the node the node panel acts on; any other
// selection forgets it. The picked node is outlined; the block's own DOM is static, so the
// class is set again after every update.
import { Extension, type Editor } from '@tiptap/core'
import { NodeSelection, Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import type { DiagramAction } from '@gladoffice/diagram-core'
import { diagramOfAttrs, smartArtActionAttrs } from './smartart'

type Pick = { pos: number; nodeId: string } | null

const key = new PluginKey<Pick>('smartArtPick')
const PICKED = 'doc-diagram-picked'

/** the selected SmartArt block and the node its panel acts on (the picked one, else the last) */
export function selectedSmartArt(state: EditorState) {
  const sel = state.selection
  if (!(sel instanceof NodeSelection) || sel.node.type.name !== 'docProtected') return null
  const diagram = diagramOfAttrs(sel.node.attrs)
  if (!diagram?.nodes.length) return null
  const picked = key.getState(state)
  const nodeId =
    picked?.pos === sel.from && diagram.nodes.some((n) => n.id === picked.nodeId)
      ? picked.nodeId
      : diagram.nodes.at(-1)!.id
  return { pos: sel.from, attrs: sel.node.attrs, diagram, nodeId }
}

/**
 * One node panel action on the selected SmartArt block, in one undo step; the block stays
 * selected and the acted-on node (a new one after add) stays picked. False when it cannot
 * apply.
 */
export function smartArtCommand(editor: Editor, action: DiagramAction): boolean {
  const hit = selectedSmartArt(editor.state)
  if (!hit) return false
  const attrs = smartArtActionAttrs(hit.attrs, action, hit.nodeId)
  if (!attrs) return false
  const before = new Set(hit.diagram.nodes.map((n) => n.id))
  const after = diagramOfAttrs(attrs)!.nodes
  const nodeId = after.find((n) => !before.has(n.id))?.id ?? hit.nodeId
  const tr = editor.state.tr.setNodeMarkup(hit.pos, undefined, attrs)
  tr.setSelection(NodeSelection.create(tr.doc, hit.pos)).setMeta(key, { pos: hit.pos, nodeId })
  editor.view.dispatch(tr)
  return true
}

export const SmartArtPickExtension = Extension.create({
  name: 'smartArtPick',
  addProseMirrorPlugins() {
    return [
      new Plugin<Pick>({
        key,
        state: {
          init: () => null,
          apply(tr, value, _old, state) {
            const meta = tr.getMeta(key) as Pick | undefined
            if (meta !== undefined) return meta
            if (!value) return null
            const pos = tr.mapping.map(value.pos)
            const sel = state.selection
            return sel instanceof NodeSelection && sel.from === pos ? { ...value, pos } : null
          },
        },
        props: {
          handleClickOn(view, _pos, node, nodePos, event) {
            if (node.type.name !== 'docProtected' || !diagramOfAttrs(node.attrs)) return false
            const shape = (event.target as Element | null)?.closest?.('[data-node-id]')
            const nodeId = shape?.getAttribute('data-node-id')
            if (!nodeId) return false
            const tr = view.state.tr.setSelection(NodeSelection.create(view.state.doc, nodePos))
            view.dispatch(tr.setMeta(key, { pos: nodePos, nodeId }))
            return true
          },
        },
        view: () => {
          let picked: Element | undefined
          return {
            update(view) {
              picked?.classList.remove(PICKED)
              picked = undefined
              const hit = selectedSmartArt(view.state)
              if (!hit || key.getState(view.state)?.pos !== hit.pos) return
              const dom = view.nodeDOM(hit.pos) as HTMLElement | null
              picked = [...(dom?.querySelectorAll('[data-node-id]') ?? [])].find(
                (el) => el.getAttribute('data-node-id') === hit.nodeId,
              )
              picked?.classList.add(PICKED)
            },
          }
        },
      }),
    ]
  },
})
