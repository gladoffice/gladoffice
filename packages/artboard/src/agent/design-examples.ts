// SPDX-License-Identifier: Apache-2.0
import { STRUCTURE_EXAMPLES } from './page-structures'

/**
 * One or two worked examples per design op group (docs/spec/agent-editors.md, Guide
 * completeness): `guide design <group>` prints them after the op's fields. Each passes a dry
 * run of `gladoffice design apply` on a 1280x720 video with the elements title, box and body
 * (packages/cli/tests/guide-fixtures.ts), so ids and values here are real; the layout group's
 * run on a blank website.
 */
export const DESIGN_OP_EXAMPLES: Partial<Record<string, string[]>> = {
  // elements
  addElement: [
    '{"op":"addElement","page":0,"element":{"type":"shape","id":"badge","shapeId":"ellipse","x":1040,"y":60,"width":160,"height":160,"fill":"#e4572e"}}',
  ],
  updateElement: ['{"op":"updateElement","id":"title","set":{"fontSize":64,"fontWeight":700}}'],
  // code
  addCode: [
    '{"op":"addCode","page":0,"params":{"speed":1},"script":"const { ctx, width, height, params } = glad\\nglad.render = (t) => {\\n  ctx.clearRect(0, 0, width, height)\\n  ctx.fillStyle = \'#4f7cff\'\\n  ctx.fillRect((Math.sin(t * params.speed) * 0.4 + 0.4) * width, height / 3, width / 5, height / 3)\\n}"}',
  ],
  // arrange
  arrange: ['{"op":"arrange","ids":["box","body"],"layout":"row","gap":40}'],
  alignElements: ['{"op":"alignElements","ids":["title","box"],"mode":"left"}'],
  // format
  setEffects: ['{"op":"setEffects","id":"box","shadow":{"preset":"outer-b","blur":12}}'],
  // tables
  addTable: [
    '{"op":"addTable","page":0,"rows":3,"cols":2,"cells":[["Plan","Price"],["Basic","$9"],["Pro","$29"]],"x":80,"y":440,"width":480,"height":180}',
  ],
  addChart: [
    '{"op":"addChart","page":0,"type":"column","categories":["Q1","Q2","Q3"],"series":[{"name":"Sales","values":[12,18,24]}]}',
  ],
  // animation
  addAnimation: ['{"op":"addAnimation","id":"title","effect":"fade","duration":600}'],
  // pages
  setBackground: ['{"op":"setBackground","page":0,"fill":"#f4f1ea"}'],
  addPage: ['{"op":"addPage","duplicate":0}'],
  // document
  findReplace: ['{"op":"findReplace","find":"Body","replace":"Copy"}'],
  // masters
  editMasters: [
    '{"op":"editMasters","ops":[{"op":"addElement","page":0,"element":{"type":"shape","id":"logo","x":1760,"y":40,"width":120,"height":120}}]}',
  ],
  addLayout: ['{"op":"addLayout","name":"Quote","placeholders":["title","body"]}'],
  // content
  fillFields: ['{"op":"fillFields","values":{"Name":"Ada"}}'],
  // comments, pictures, text
  addComment: ['{"op":"addComment","page":0,"text":"Check this date","id":"title"}'],
  addQrCode: ['{"op":"addQrCode","page":0,"text":"https://example.com","x":1040,"y":480}'],
  formatParagraphs: ['{"op":"formatParagraphs","id":"body","spaceAfter":12}'],
  bulkCreate: ['{"op":"bulkCreate","page":0,"rows":[{"Name":"Ada"},{"Name":"Lin"}]}'],
  // layout (websites and apps)
  setConstraints: ['{"op":"setConstraints","id":"title","h":"left-right","v":"top"}'],
  // page structures (page-structures.ts), each a whole sequence on a blank website page
  setAutoLayout: [JSON.stringify(STRUCTURE_EXAMPLES.fixedSidebar)],
  setSizing: [JSON.stringify(STRUCTURE_EXAMPLES.pricing)],
  setBreakpoint: [JSON.stringify(STRUCTURE_EXAMPLES.holyGrail)],
  // fly-through
  setFlyThrough: ['{"op":"setFlyThrough","kind":"road","theme":"neon"}'],
  // text
  textToOutlines: ['{"op":"textToOutlines","id":"title"}'],
  // maps
  addMap: ['{"op":"addMap","page":0,"id":"trip","region":"France"}'],
  // video
  setSceneLength: ['{"op":"setSceneLength","page":0,"length":6000}'],
  addCaption: ['{"op":"addCaption","start":0,"end":2000,"text":"Hello"}'],
  setFilm: ['{"op":"setFilm","contrast":1.1,"vignette":0.3}'],
  cursorPath: [
    '{"op":"cursorPath","id":"box","stops":[{"x":1100,"y":650,"at":500},{"x":640,"y":360,"click":true},{"x":300,"y":200,"hold":800}]}',
  ],
  zoomPath: ['{"op":"zoomPath","id":"box","stops":[{"at":1000,"until":3000,"x":30,"y":40}]}'],
}

/**
 * Other names agents use for design ops and fields (docs/spec/agent-editors.md, Op aliases):
 * the slides words for removing and for the same fields, and the other editors' `mute`.
 */
const DESIGN_ALIASES: Partial<
  Record<string, { aliases?: string[]; fieldAliases?: Record<string, string> }>
> = {
  removeElement: { aliases: ['deleteElement'] },
  removePage: { aliases: ['deleteSlide', 'deletePage', 'removeSlide'] },
  setMediaClip: { fieldAliases: { mute: 'muted' } },
  setTransition: { fieldAliases: { kind: 'effect' } },
  // `palette` stays: it also names one of the palettes of the toolbar
  addChart: { fieldAliases: { kind: 'type', colorScheme: 'colors', seriesColors: 'colors' } },
  setChartData: { fieldAliases: { colorScheme: 'colors', seriesColors: 'colors' } },
  addElement: { fieldAliases: { 'element.bytes': 'src' } },
  updateElement: { fieldAliases: { 'set.bytes': 'src' } },
}

/** What a design op's catalogue entry carries besides its schema: examples and aliases. */
export function designOpExtras(op: string): {
  examples?: string[]
  aliases?: string[]
  fieldAliases?: Record<string, string>
} {
  const examples = DESIGN_OP_EXAMPLES[op]
  return { ...(examples ? { examples } : {}), ...DESIGN_ALIASES[op] }
}
