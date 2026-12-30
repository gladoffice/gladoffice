// SPDX-License-Identifier: Apache-2.0
// Ops the app's agent does not call but the CLI and MCP can, documented for them. Pictures:
// the app inserts web images through its own tools; here the bytes field takes a local file
// path, which the CLI reads (docs/spec/ai.md, Slide pictures). The guide shows these
// entries instead of the app's. setChart is a documented pptx-ops op (table group).
// pasteSlide: the app pastes from its clipboard; here `from` names the other deck's file.

interface FileOpDoc {
  sig: string
  body: string
}

export const FILE_OPS: Record<string, FileOpDoc> = {
  addPicture: {
    sig: '{bytes:path|dataURL|base64,ext?,offset:{x,y,cx,cy}}',
    body: [
      'Adds a picture to a slide. `bytes` is a local image file (png, jpg, gif, webp, svg; ext is',
      'taken from its name), a data URL or base64 with `ext`. `offset` is the frame in EMU (or',
      "with in/cm/mm/pt/px suffixes); give it the picture's aspect, or the picture is stretched",
      '(slides_audit reports it).',
      '',
      '```json',
      '{ "op": "addPicture", "target": { "slide": 1 }, "bytes": "photos/team.jpg", "offset": { "x": "1in", "y": "1.5in", "cx": "4in", "cy": "3in" } }',
      '```',
    ].join('\n'),
  },
  replacePicture: {
    sig: '{bytes:path|dataURL|base64,ext?}',
    body: 'Swaps the bytes of the target picture (`target.el`), keeping its frame, crop and effects. `bytes` as for addPicture.',
  },
  addMedia: {
    sig: '{kind:"video"|"audio",bytes:path|dataURL|base64,ext?,offset:{x,y,cx,cy},poster?:{bytes,ext?}}',
    body: [
      'Embeds a video (mp4, m4v, mov, webm) or a sound (mp3, m4a, wav) that plays on the slide.',
      '`bytes` as for addPicture; `poster.bytes` is the picture shown before it plays.',
      '',
      '```json',
      '{ "op": "addMedia", "target": { "slide": 1 }, "kind": "video", "bytes": "clips/demo.mp4", "poster": { "bytes": "clips/demo.png" }, "offset": { "x": "1in", "y": "1in", "cx": "6in", "cy": "3.375in" } }',
      '```',
    ].join('\n'),
  },
  pasteSlide: {
    sig: '{afterIndex,from:path,slide?:n,mode?:"source"}',
    body: [
      'Reuse Slides: inserts a slide of another deck after `afterIndex` (-1 = first). `from` is the other .pptx file, `slide` its 0-based slide index (default 0). The slide takes this deck\'s theme and the layout of the same name (else the neighbour\'s); `mode` "source" keeps its source formatting, bringing its layout, master and theme. One op per slide: count the slides the earlier ops added when you give the next `afterIndex`.',
      '',
      '```json',
      '{ "op": "pasteSlide", "afterIndex": 2, "from": "other.pptx", "slide": 4, "mode": "source" }',
      '```',
    ].join('\n'),
  },
  setImageFill: {
    sig: '{source:{bytes:path|dataURL|base64,ext?}|{mediaPath},tile?}',
    body: 'Fills the target shape with a picture (stretched, or tiled with `tile`). `source.bytes` as for addPicture.',
  },
}

/** Whether the CLI and MCP list an op: one the app's agent may call too, or one of these. */
export const isListed = (op: string, doc: { aiCallable?: boolean; pending?: boolean }): boolean =>
  (doc.aiCallable !== false || Object.hasOwn(FILE_OPS, op)) && !doc.pending

/** A group guide with only the listed ops, these in the CLI's words. */
export function withFileOps(
  markdown: string,
  docs: Record<string, { aiCallable?: boolean; pending?: boolean }>,
): string {
  return markdown.replace(
    /^### (\w+)[^\n]*\n[\s\S]*?(?=^### |(?![\s\S]))/gm,
    (block, name: string) => {
      if (docs[name] && !isListed(name, docs[name])) return ''
      const doc = FILE_OPS[name]
      return doc ? `### ${name}\n\n\`${doc.sig}\`\n\n${doc.body}\n\n` : block
    },
  )
}

/** A failure's usage line in the CLI's words for these ops (the executor appends the app's). */
export function withFileOpUsage(error: string): string {
  return error.replace(/^Usage: (\w+) .*?(?= Nothing was applied\b|$)/m, (line, name: string) => {
    const doc = FILE_OPS[name]
    return doc ? `Usage: ${name} ${doc.sig}` : line
  })
}
