# artboard

The [Artboard](https://artboard.com) design editor — a full Canva-style editor as one embeddable React component. Selection/transform with snap guides, in-place text editing with 1,900+ Google fonts, shapes, image crop & filters, multi-page documents, layers, alignment tools, gesture-grouped undo/redo, PNG/JPG/PDF export, and `.oab` project files.

Part of the open-source [artboard/artboard](https://github.com/artboard/artboard) project (MIT).

## Install

```bash
npm install artboard react react-dom
```

## Use

```tsx
import { Artboard, createDocument } from 'artboard'
import 'artboard/styles.css'

function App() {
  return (
    <div style={{ height: '100vh' }}>
      <Artboard document={createDocument({ width: 1080, height: 1080 })} />
    </div>
  )
}
```

The editor fills its container — give it a height.

## Host integration

```tsx
<Artboard
  document={doc}
  autosaveMs={1500}
  config={{
    // persistence (called by autosave + Ctrl/Cmd+S)
    onSave: async (doc) => await myStore.put(doc),
    // back button in the top bar (hidden when omitted)
    onBack: () => router.push('/'),
    // template gallery in the left panel (metadata + lazy content loader)
    templates: myTemplateMetas,
    loadTemplate: async (id) => await fetchTemplate(id),
  }}
/>
```

## Useful exports

```ts
import {
  createDocument, createText, createImage, createShape, createLine, // factories
  parseOab, serializeDoc,            // .oab project files
  rasterizePage, exportPdf,          // programmatic export
  PageRenderer, PageThumbnail,       // read-only renderers for galleries
  SIZE_PRESETS, SHAPES, FONT_CATALOG // data
} from 'artboard'
```

Types for the whole document model (`ArtboardDocument`, `CanvasElement`, `Template`, …) are included.

## Notes

- Fonts load from Google Fonts at runtime (`fonts.googleapis.com`); the UI works offline once fonts are cached.
- Documents are plain JSON — safe to store anywhere.
- Keyboard map highlights: `V` selection by default, `T/R/C/L` insert text/rect/circle/line, `Ctrl+Z/Y` undo/redo, `Ctrl+G` group, `Ctrl+[`/`]` z-order, `Ctrl+0` fit, arrows nudge.
