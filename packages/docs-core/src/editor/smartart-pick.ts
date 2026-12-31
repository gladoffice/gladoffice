// SPDX-License-Identifier: Apache-2.0
// The SmartArt node a click picks in Docs (docs/spec/smartart.md, Editing in Docs): a click
// on a drawn node selects its block and names the node the node panel acts on; any other
// selection forgets it. The picked node is outlined; the block's own DOM is static, so the
// class is set again after every update.
import { Extension, type Editor } from '@tiptap/core'
import { NodeSelection, Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import type { ThemeColors } from '@gladoffice/docx-engine'
import { diagramOfAttrs } from './smartart-attrs'

type Pick = { pos: number; nodeId: string } | null

export const smartArtPickKey = new PluginKey<Pick>('smartArtPick')
const PICKED = 'doc-diagram-picked'

/** the selected SmartArt block and the node its panel acts on (the picked one, else the last) */
export function selectedSmartArt(state: EditorState) {
  const sel = state.selection
  if (!(sel instanceof NodeSelection) || sel.node.type.name !== 'docProtected') return null
  const diagram = diagramOfAttrs(sel.node.attrs)
  if (!diagram?.nodes.length) return null
  const picked = smartArtPickKey.getState(state)
  const nodeId =
    picked?.pos === sel.from && diagram.nodes.some((n) => n.id === picked.nodeId)
      ? picked.nodeId
      : diagram.nodes.at(-1)!.id
  return { pos: sel.from, attrs: sel.node.attrs, diagram, nodeId }
}

interface SmartArtStorage {
  /** the document theme's, for what is drawn in them (smartart.ts) */
  themeColors: ThemeColors | null
}
declare module '@tiptap/core' {
  interface Storage {
    smartArtPick: SmartArtStorage
  }
}

/** tells the editor the document's theme colours; the diagrams already drawn take them, those of
 * the opened file only when the theme was `changed` since */
export async function setSmartArtTheme(
  editor: Editor,
  colors: ThemeColors | null,
  changed: boolean,
): Promise<void> {
  editor.storage.smartArtPick.themeColors = colors
  const drawn = (attrs: Record<string, unknown>) =>
    changed ? diagramOfAttrs(attrs) : attrs.genDiagram
  if (editor.state.doc.children.some((node) => drawn(node.attrs)))
    (await import('./smartart')).redrawSmartArt(editor, changed)
}

export const SmartArtPickExtension = Extension.create<object, SmartArtStorage>({
  name: 'smartArtPick',
  addStorage: () => ({ themeColors: null }),
  addProseMirrorPlugins() {
    return [
      new Plugin<Pick>({
        key: smartArtPickKey,
        state: {
          init: () => null,
          apply(tr, value, _old, state) {
            const meta = tr.getMeta(smartArtPickKey) as Pick | undefined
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
            view.dispatch(tr.setMeta(smartArtPickKey, { pos: nodePos, nodeId }))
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
              if (!hit || smartArtPickKey.getState(view.state)?.pos !== hit.pos) return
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
