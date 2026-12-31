// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { columnLayoutSpecs, type BlockBox } from '@gladoffice/docs-core/pagination'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { frameRowClasses, paraFrameCss, textFlowCss } from '@gladoffice/docs-core/editor/para-frame'

function paraEl(attrs: Record<string, unknown>): HTMLParagraphElement {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        {
          type: 'docParagraph',
          attrs: { docxIndex: null, ...attrs },
          content: [{ type: 'text', text: 'x' }],
        },
      ],
    },
  })
  const p = editor.view.dom.querySelector('p')!.cloneNode(true) as HTMLParagraphElement
  editor.destroy()
  return p
}

it('a centred frame without a width that the page places keeps its text in the middle', () => {
  const { styles } = paraFrameCss(
    {
      xTwips: 0,
      yTwips: 0,
      xAlign: 'center',
      yAlign: 'bottom',
      hAnchor: 'margin',
      vAnchor: 'margin',
    },
    null,
  )
  const content = 'var(--doc-content-w,100%)'
  expect(styles).toEqual(
    expect.arrayContaining([
      'float:left',
      `width:${content}`,
      'text-align:center',
      `margin-left:calc((${content} - ${content})/2)`,
    ]),
  )
})

it('a frame at the text with none beside it has the next frame below, not over it', () => {
  const head = (wTwips: number) =>
    JSON.stringify({ wTwips, xTwips: 0, yTwips: 1, vAnchor: 'text', wrap: 'notBeside' })
  expect(frameRowClasses([head(9072), head(9360)])).toEqual(['', ''])
})

it("a frame at w:y=1 keeps its paragraph's space before", () => {
  const { styles } = paraFrameCss({ wTwips: 1440, xTwips: 0, yTwips: 1, vAnchor: 'text' }, null)
  expect(styles.join(';')).not.toContain('margin-top')
})

it('a frame without a width goes no further than its column', () => {
  const { styles } = paraFrameCss({ xTwips: 2000, yTwips: 0, hAnchor: 'margin' }, null)
  expect(styles).toContain('max-width:calc(var(--doc-content-w,100%) - (100.00pt))')
})

describe('frames in a row while editing', () => {
  const frame = JSON.stringify({ wTwips: 2000, xTwips: 100, yTwips: 100 })
  const para = (text: string) => ({
    type: 'docParagraph',
    attrs: { frame },
    content: [{ type: 'text', text }],
  })
  const open = () =>
    new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: { type: 'doc', content: [para('one'), para('two')] },
    })
  const parts = (editor: Editor) => editor.view.dom.querySelectorAll('.doc-para-frame-part').length

  it('typing keeps the decorations as they are; new markup of the paragraph makes them anew', () => {
    const editor = open()
    expect(parts(editor)).toBe(2)
    editor.commands.insertContentAt(2, 'x')
    expect(parts(editor)).toBe(2)
    editor.view.dispatch(
      editor.state.tr.setNodeMarkup(0, undefined, {
        ...editor.state.doc.child(0).attrs,
        align: 'center',
      }),
    )
    expect(parts(editor)).toBe(2)
    editor.view.dispatch(editor.state.tr.setNodeAttribute(0, 'frame', null))
    expect(parts(editor)).toBe(0)
    editor.destroy()
  })
})

describe('w:framePr paragraph frames', () => {
  it('a page-anchored wrap-around frame floats at its x minus the section margin', () => {
    const frame = {
      wTwips: 2851,
      hTwips: 3241,
      hRule: 'atLeast',
      xTwips: 1816,
      yTwips: 299,
      vAnchor: 'text',
      wrap: 'around',
      hSpaceTwips: 180,
    }
    const p = paraEl({ frame: JSON.stringify(frame), textDirection: 'tbRl' })
    expect(p.classList.contains('doc-para-frame')).toBe(true)
    expect(p.classList.contains('doc-para-frame-float')).toBe(true)
    expect(p.style.width).toBe('142.55pt')
    expect(p.style.height).toBe('162.05pt')
    expect(p.style.minHeight).toBe('')
    expect(p.style.cssFloat).toBe('left')
    expect(p.style.marginLeft).toBe('calc(90.80pt - var(--doc-margin-left, 0px))')
    expect(p.style.marginRight).toBe('9pt')
    expect(p.style.marginTop).toBe('14.95pt')
    expect(p.style.writingMode).toBe('vertical-rl')
  })

  it('a tight-wrap frame floats like an around-wrap one', () => {
    const p = paraEl({
      frame: JSON.stringify({ wTwips: 1200, xTwips: 0, yTwips: 0, wrap: 'tight', xAlign: 'right' }),
    })
    expect(p.classList.contains('doc-para-frame-float')).toBe(true)
    expect(p.style.cssFloat).toBe('right')
  })

  it('exact height clips; notBeside frames stay in flow', () => {
    const { classes, styles } = paraFrameCss(
      {
        wTwips: 1200,
        hTwips: 600,
        hRule: 'exact',
        xTwips: 0,
        yTwips: 0,
        wrap: 'notBeside',
        xAlign: 'right',
      },
      null,
    )
    expect(classes).toEqual(['doc-para-frame'])
    expect(styles).toContain('height:30.00pt')
    expect(styles).toContain('overflow:hidden')
    expect(styles.some((s) => s.startsWith('float:'))).toBe(false)
    expect(styles.some((s) => s.startsWith('margin-left'))).toBe(false)
  })

  it('a centered wrap-around frame takes its own line instead of floating', () => {
    const { classes, styles } = paraFrameCss(
      { wTwips: 1200, xTwips: 0, yTwips: 0, hAnchor: 'margin', wrap: 'around', xAlign: 'center' },
      null,
    )
    expect(classes).toEqual(['doc-para-frame'])
    expect(styles).toContain('margin-left:calc((var(--doc-content-w,100%) - 60.00pt)/2)')
    expect(styles.some((s) => s.startsWith('float:'))).toBe(false)
  })

  it('a frame at the right or in the middle is placed in its section, narrower or wider than the canvas', () => {
    const styles = (xAlign: 'right' | 'center') =>
      paraFrameCss(
        { wTwips: 1200, xTwips: 0, yTwips: 0, hAnchor: 'margin', wrap: 'around', xAlign },
        null,
      ).styles
    expect(styles('right')).toContain('margin-right:calc(100% - var(--doc-content-w,100%))')
    expect(styles('center')).toContain('margin-left:calc((var(--doc-content-w,100%) - 60.00pt)/2)')
  })

  const place = { wTwips: 2000, xTwips: 1000, yTwips: 3000, wrap: 'around' as const }

  it('a frame placed from the page or the margin takes its Y from the pagination', () => {
    const page = paraFrameCss({ ...place, hAnchor: 'page', vAnchor: 'page' }, null)
    expect(page.data).toEqual({ 'data-tblp-vy': '200.0', 'data-tblp-vanchor': 'page' })
    expect(page.classes).toContain('doc-para-frame-float')
    expect(page.styles).toContain('margin-top:var(--tblp-dy,0px)')
    const bottom = paraFrameCss({ ...place, yTwips: 0, vAnchor: 'margin', yAlign: 'bottom' }, null)
    expect(bottom.data).toEqual({
      'data-tblp-vy': '0.0',
      'data-tblp-vanchor': 'margin',
      'data-tblp-vspec': 'bottom',
    })
    expect(paraFrameCss({ ...place, vAnchor: 'text' }, null).data).toEqual({})
  })

  it('a page-anchored frame without text beside it takes its lines whole', () => {
    const { styles } = paraFrameCss({ ...place, hAnchor: 'margin', wrap: 'notBeside' }, null)
    expect(styles).toContain('margin-right:calc(var(--doc-content-w,100%) - (50.00pt) - 100.00pt)')
  })

  it('a frame in the right half of its column floats right, one without wrapping takes no room', () => {
    const right = paraFrameCss({ ...place, hAnchor: 'margin', right: true }, null).styles
    expect(right).toContain('float:right')
    expect(right).toContain('margin-right:calc(100% - (50.00pt) - 100.00pt)')
    const none = paraFrameCss({ ...place, wrap: 'none' }, null).styles
    expect(none).toContain('margin-right:-9999px')
    expect(none.some((s) => s.startsWith('shape-outside'))).toBe(false)
  })

  it('a frame without a width is as wide as its text', () => {
    const { classes, styles } = paraFrameCss({ xTwips: 0, yTwips: 20, vAnchor: 'text' }, null)
    expect(classes).toContain('doc-para-frame-auto')
    expect(styles.some((s) => s.startsWith('width:'))).toBe(false)
  })

  it('paragraphs in a row with the same frame are one frame, and the text clears the lowest', () => {
    const a = JSON.stringify({ ...place, hTwips: 3000 })
    const b = JSON.stringify(place)
    expect(frameRowClasses([null, a, null])).toEqual(['', '', ''])
    expect(frameRowClasses([b, b])).toEqual([
      'doc-para-frame-part',
      'doc-para-frame-part doc-para-frame-next',
    ])
    const over = 'doc-para-frame-float doc-para-frame-over'
    expect(frameRowClasses([a, b, b])).toEqual([
      '',
      `doc-para-frame-part ${over}`,
      `doc-para-frame-part doc-para-frame-next ${over}`,
    ])
  })

  it('maps the three sideways flows to writing modes', () => {
    expect(textFlowCss('tbRl')).toEqual(['writing-mode:vertical-rl'])
    expect(textFlowCss('tbRlV')).toEqual(['writing-mode:vertical-rl', 'text-orientation:sideways'])
    expect(textFlowCss('btLr')).toEqual(['writing-mode:sideways-lr'])
    expect(textFlowCss(null)).toEqual([])
  })

  it('a paragraph without a frame carries no frame styling even with a text direction', () => {
    const p = paraEl({ textDirection: 'tbRl' })
    expect(p.classList.contains('doc-para-frame')).toBe(false)
    expect(p.style.writingMode).toBe('')
  })
})

it('a drop cap in a paragraph of its own stands beside the next one', () => {
  const dropCap = JSON.stringify({ type: 'drop', lines: 3, hSpace: 144 })
  const cap = (text: string, more: object[] = [], attrs = {}, joined: object[] = []) => {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: {
        type: 'doc',
        content: [
          {
            type: 'docParagraph',
            attrs: { docxIndex: null, dropCap, ...attrs },
            content: [
              {
                type: 'text',
                text,
                marks: [{ type: 'docTextStyle', attrs: { sizeHalfPoints: 106 } }],
              },
              ...joined,
            ],
          },
          ...more,
        ],
      },
    })
    const p = editor.view.dom.querySelector('p')!.cloneNode(true) as HTMLParagraphElement
    editor.destroy()
    return p
  }
  const next = { type: 'docParagraph', content: [{ type: 'text', text: 'orem ipsum' }] }
  const alone = cap('L', [next])
  expect(alone.classList.contains('drop-cap-frame')).toBe(true)
  expect(alone.classList.contains('doc-para-frame-float')).toBe(true)
  expect(alone.classList.contains('has-drop-cap')).toBe(false)
  expect(alone.style.marginRight).toBe('7.2pt')
  expect(alone.style.cssFloat).toBe('left')
  // the initial of a right-to-left paragraph stands where its lines begin
  const rtl = cap('ש', [next], { bidi: true }).style
  expect([rtl.cssFloat, rtl.marginLeft, rtl.marginRight]).toEqual(['right', '7.2pt', ''])
  // Backspace has joined the paragraph to its initial
  const joined = cap('I', [next], {}, [{ type: 'text', text: 'ntroduction' }])
  expect(joined.classList.contains('drop-cap-frame')).toBe(false)
  expect(joined.classList.contains('has-drop-cap')).toBe(true)
  // nothing to stand beside, or a paragraph that holds its own text
  expect(cap('L').classList.contains('has-drop-cap')).toBe(true)
  expect(cap('Lorem ipsum', [next]).classList.contains('has-drop-cap')).toBe(true)
})

it('a drop cap moves into the column of its paragraph', () => {
  const root = document.createElement('div')
  root.innerHTML = '<p></p><p class="drop-cap-frame doc-para-frame-float"></p><p></p>'
  const [first, cap, own] = [...root.children] as HTMLElement[]
  const block = (el: HTMLElement, top: number): BlockBox => ({
    top,
    height: 20,
    section: 0,
    el,
    ...(el === cap ? { floated: true } : {}),
  })
  const settings = {
    pageWidth: 12240,
    pageHeight: 15840,
    marginTop: 1440,
    marginRight: 1440,
    marginBottom: 1440,
    marginLeft: 1440,
    columns: 2,
    colSpace: 720,
  }
  const columns = [
    { start: 0, end: 20 },
    { start: 20, end: 40 },
  ]
  const specs = columnLayoutSpecs(
    [block(first!, 0), block(cap!, 20), block(own!, 20)],
    [{ start: 0, end: 40, section: 0, regions: [{ top: 0, height: 20, section: 0, columns }] }],
    [{ settings }] as never,
  )
  const placeOf = (el: HTMLElement) => {
    const spec = specs.find((one) => one.el === el)
    return spec && [spec.dx, spec.dy]
  }
  expect(placeOf(own!)![0]).toBeGreaterThan(300)
  expect(placeOf(cap!)).toEqual(placeOf(own!))
})
