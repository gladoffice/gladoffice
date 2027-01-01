// SPDX-License-Identifier: Apache-2.0
// The Markdown editor on a page, with the extensions that read and write Markdown here
// (docs/spec/site-content.md, 1, The visual editor).
import type { Editor, JSONContent } from '@tiptap/core'
import { modules } from '@gladoffice/markdown-docx/editor'

interface VisualOptions {
  element: HTMLElement
  document: JSONContent
  /** the attributes of the text's element, its name among them */
  attributes: Record<string, string>
  /** the node of a block that is edited as its source, in `attrs.text`, and what stands above it */
  source: { type: string; label: string }
  /** where to show a picture from; '' for none: nothing is loaded from the address itself */
  picture: (address: string) => Promise<string>
  /** after each change and each move of the caret */
  onchange?: (edited: boolean) => void
  /** files that were dropped at a place, or pasted at the caret */
  onfiles?: (files: File[], at?: number) => unknown
  /** the text is only shown, with what differs from another: the parts of each block, by its characters */
  differences?: [from: number, to: number][][]
}

// The browser tells a new selection late. While the editor still has an old, empty one it leaves a cut
// to the browser, which takes the label of a source block and loses the source.
function readSelection(view: Editor['view']): void {
  ;(view as unknown as { domObserver: { flush(): void } }).domObserver.flush()
}

export async function mountVisual(options: VisualOptions): Promise<Editor> {
  const [{ Editor, extensions }, { Decoration, Node }] = await Promise.all([
    modules(false),
    import('@tiptap/core'),
  ])
  const { source, picture, onfiles, differences } = options

  // the article alone holds sources: inside of a quote or a list they have no Markdown
  const content = `(block | ${source.type})+`
  const Article = Node.create({
    name: 'doc',
    topNode: true,
    content,
    // bullets and quote bars stand where the text begins, not where the app's language does
    addDecorations: () => ({
      create({ state }) {
        const blocks: InstanceType<typeof Decoration>[] = []
        state.doc.forEach((node, at, i) => {
          const differs = differences?.[i] ?? []
          const whole = differs.length > 0 && !node.isTextblock
          const attributes = { dir: 'auto', ...(whole ? { 'data-differs': '' } : {}) }
          blocks.push(Decoration.Node(at, at + node.nodeSize, attributes))
          if (whole) return
          for (const [from, to] of differs)
            blocks.push(Decoration.Inline(at + 1 + from, at + 1 + to, { 'data-differs': '' }))
        })
        return blocks
      },
      shouldUpdate: ({ tr }) => tr.docChanged,
    }),
  })
  const Source = Node.create({
    name: source.type,
    atom: true,
    addAttributes: () => ({ text: { default: '', parseHTML: (from) => from.textContent } }),
    // the clipboard's form; a code block takes every other `pre`
    parseHTML: () => [{ tag: 'pre[data-markdown-source]', priority: 100 }],
    renderHTML: ({ node }) => ['pre', { 'data-markdown-source': '' }, String(node.attrs.text)],
    addNodeView: () => (view) => {
      let { node } = view
      const dom = document.createElement('label')
      dom.dataset.markdownSource = ''
      const area = document.createElement('textarea')
      area.spellcheck = false
      area.readOnly = !!differences
      area.value = node.attrs.text
      dom.append(source.label, area)
      area.addEventListener('input', () => {
        const at = view.getPos()
        if (at === undefined) return
        view.editor.view.dispatch(
          view.editor.state.tr.setNodeMarkup(at, undefined, { text: area.value }),
        )
      })
      return {
        dom,
        update(next) {
          if (next.type !== node.type) return false
          node = next
          if (area.value !== next.attrs.text) area.value = next.attrs.text
          return true
        },
        stopEvent: ({ target }) => target === area,
        ignoreMutation: () => true,
      }
    },
  })

  const editor = new Editor({
    injectCSS: false,
    element: options.element,
    extensions: [
      ...extensions.map((extension) => {
        if (extension.name === 'starterKit')
          return extension.configure({
            document: false,
            link: { openOnClick: false, defaultProtocol: 'https' },
          })
        // drawn by the browser, without KaTeX's own styles and fonts
        if (/^(?:block|inline)Math$/.test(extension.name))
          return extension.configure({ katexOptions: { output: 'mathml', throwOnError: false } })
        if (extension.name !== 'image') return extension
        return (extension as ReturnType<typeof Node.create>).extend({
          addNodeView:
            () =>
            ({ node }) => {
              const dom = document.createElement('img')
              dom.alt = node.attrs.alt || node.attrs.src
              void picture(node.attrs.src).then((address) => address && (dom.src = address))
              return { dom }
            },
        })
      }),
      Article,
      Source,
    ],
    content: options.document,
    editable: !differences,
    editorProps: {
      attributes: options.attributes,
      handleDOMEvents: {
        copy: readSelection,
        cut: readSelection,
        dragstart: readSelection,
        // where nothing can be typed the browser follows a link
        click(_view, event) {
          if (differences) event.preventDefault()
          return false
        },
      },
      handleDrop(view, event, _slice, moved) {
        const files = [...(event.dataTransfer?.files ?? [])]
        if (moved || !files.length || !onfiles) return false
        event.preventDefault()
        onfiles(files, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos)
        return true
      },
      handlePaste(_view, event) {
        const data = event.clipboardData
        // Word and Excel give a picture of the text beside the text
        if (!data?.files.length || !onfiles || data.types.includes('text/html')) return false
        onfiles([...data.files])
        return true
      },
    },
    onTransaction: ({ transaction }) => options.onchange?.(transaction.docChanged),
  })
  return editor
}
