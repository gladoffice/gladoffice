// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { box, CHART, edit, floating, inLine, inner, open, p, run, WPS } from './helpers/cell-file'

const vml =
  '<w:pict><v:shape xmlns:v="urn:schemas-microsoft-com:vml" style="position:absolute;width:60pt;height:30pt">' +
  `<v:textbox><w:txbxContent>${p(run('Private VML'))}</w:txbxContent></v:textbox></v:shape></w:pict>`

it('deleting a VML box beside a box containing a table keeps the table with its box', async () => {
  const other = box('Kept').replace('</w:txbxContent>', inner('Table text') + '</w:txbxContent>')
  const { at, drop, save } = await open(p(other) + p(`<w:r>${vml}</w:r>`))
  drop(at('docCellBoxes')[1]!)
  const { xml } = await save()
  expect(xml).not.toContain('Private')
  expect(xml).toContain(other)
  drop(at('docCellBoxes')[0]!)
  expect((await save()).xml).not.toContain('Table text')
})

it('deleting the boxes of a cell removes grouped and VML text, including fallback copies', async () => {
  const group = WPS.replace('Shape', 'Group')
  const shape = box('Private group').match(/<wps:wsp .*?<\/wps:wsp>/)![0]
  const xml = floating(
    group,
    `<wpg:wgp xmlns:wpg="${group}"><wpg:cNvGrpSpPr/><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="300000" cy="300000"/><a:chExt cx="300000" cy="300000"/></a:xfrm></wpg:grpSpPr>${shape}</wpg:wgp>`,
  )
  const choice =
    '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">' +
    `<mc:Choice Requires="wpg">${xml.slice(5, -6)}</mc:Choice><mc:Fallback>${vml}</mc:Fallback></mc:AlternateContent>`
  for (const boxes of [`<w:r>${vml}</w:r>`, xml, `<w:r>${choice}</w:r>`]) {
    const { at, drop, save } = await open(p(run('Words') + boxes + CHART(inLine)))
    expect((await save()).xml).toContain(boxes)
    drop(at('docCellBoxes')[0]!)
    const { xml: saved, bytes } = await save()
    const reopened = await edit(bytes)
    expect(reopened.at('docCellBoxes')).toHaveLength(1)
    reopened.editor.destroy()
    expect(saved).not.toContain('Private')
    expect(saved).toContain(CHART(inLine))
    expect(saved).toContain(run('Words'))
  }
})

it('deleting VML WordArt removes its text from the cell', async () => {
  const shape =
    '<w:r><w:pict><v:shape xmlns:v="urn:schemas-microsoft-com:vml" style="position:absolute;width:60pt;height:30pt"><v:textpath string="Private words"/></v:shape></w:pict></w:r>'
  const { at, drop, save } = await open(p(run('Words') + shape))
  drop(at('docCellBoxes')[0]!)
  expect((await save()).xml).not.toContain('Private words')
})
