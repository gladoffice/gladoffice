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
    // localized names for the panel's category filter (falls back to the id)
    categoryLabel: (id, locale) => myCategoryNames[locale]?.[id] ?? id,
    // documents the editor derives from the open one ("create resized copies");
    // the copies option is hidden when omitted
    onCreateDocument: async (doc, { open }) => {
      await myStore.put(doc)
      if (open) router.push(`/edit/${doc.id}`)
    },
    // optional: heavy multilingual search data for the Templates panel, loaded on the
    // first query (descriptions, i18n tags, canvas text, category synonyms, lexicon)
    loadSearchResources: async () => await fetchSearchResources(),
  }}
/>
```

Template metadata may carry derived fields that power the panel: `lang` (the
language the design is written in — "my language first" ordering and the
language filter), `pageCount`, `photos` (empty photo frames to fill) and
`images` (image elements that already carry artwork).

When a template is applied, the panel copies its images into the document as
`data:` URLs (`inlineTemplateImages`) so documents stay self-contained for
export, backup and offline use. Serve template images same-origin or with CORS
headers: a same-origin image that cannot be fetched becomes an empty photo
frame, and a cross-origin one that cannot be fetched (no CORS) is kept as a
plain URL.

## Useful exports

```ts
import {
  createDocument, createText, createImage, createShape, createLine, // factories
  parseOab, serializeDoc,            // .oab project files
  rasterizePage, exportPdf,          // programmatic export
  PageRenderer, PageThumbnail,       // read-only renderers for galleries
  resizedCopy, resizePageContent,    // layout-aware resizing
  parseCsv, pageFields, bulkPages,   // bulk create from spreadsheet data
  OverlayHost, toast, confirmDialog, // the editor's toasts & dialogs, for host pages
  buildTemplateSearch,               // template search (sync); 2nd arg: SearchResources
  buildTemplateSearchAsync,          // same, indexed in chunks without blocking the UI
  inlineTemplateImages,              // copy a template's images in as data: URLs
  SIZE_PRESETS, SHAPES, FONT_CATALOG // data
} from 'artboard'
```

Types for the whole document model (`ArtboardDocument`, `CanvasElement`, `Template`, …) are included.

## Notes

- Fonts load from Google Fonts at runtime (`fonts.googleapis.com`); the UI works offline once fonts are cached.
- Documents are plain JSON — safe to store anywhere.
- Keyboard map highlights: `T/R/C/L` insert text/rect/circle/line, `Ctrl+Z/Y` undo/redo, `Ctrl+G` group, `Ctrl+[`/`]` z-order, `Ctrl+Alt+C`/`V` copy/paste style, `Ctrl+0` fit, `Ctrl+Alt+P` present, arrows nudge, `Ctrl+K` all commands, `?` the full cheat sheet.
- Toasts and dialogs render through `OverlayHost`, which the editor mounts itself; a host app may mount one more at its root — only one ever draws.
