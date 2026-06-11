# Artboard — Design Document

**Date:** 2026-06-11
**Status:** Approved for implementation (user delegated stack & route decisions)

## What we're building

Artboard is an open-source Canva alternative: a graphic design editor for posters,
presentations, social posts, letters, business cards, and more. It ships as a web app
(artboard.com) and a desktop app (Tauri 2), sharing one codebase. The editor is also
published to npm as `artboard` (embeddable React component).

Non-goals for v1: AI features of any kind (explicitly excluded by requirements),
collaboration/multiplayer, cloud accounts, stock-photo APIs.

## Success criteria

1. The editor feels *better* than Canva for core operations: select, move, resize, rotate,
   snap, text editing, multi-select, group, align, layer ordering, undo/redo, zoom/pan,
   keyboard shortcuts.
2. Any Google Web Font can be browsed, previewed, and applied instantly.
3. 100 high-quality templates across many categories/sizes, each tagged and categorized,
   findable through fast non-AI search (fuzzy text + category/size/orientation facets).
4. Export to PNG / JPEG / PDF at print-quality scale; save/load project files (.oab).
5. Web app persists documents locally (IndexedDB); desktop app additionally opens/saves
   files natively.

## Architecture

```
artboard/  (pnpm monorepo)
├── packages/
│   ├── editor/        # npm: "artboard" — the whole editor as a React lib
│   │   └── src/
│   │       ├── types.ts            # Document model (single source of truth)
│   │       ├── store/              # zustand store + zundo history + commands
│   │       ├── components/
│   │       │   ├── canvas/         # viewport, page, element views, selection layer,
│   │       │   │                   # snap guides, marquee
│   │       │   ├── panels/         # templates, elements/shapes, text, uploads, layers
│   │       │   ├── toolbar/        # top bar, context toolbar, color picker, font picker
│   │       │   └── dialogs/        # export, resize
│   │       ├── fonts/              # Google Fonts catalog JSON + lazy loader + picker
│   │       ├── export/             # DOM rasterizer (PNG/JPEG), PDF, .oab file I/O
│   │       ├── hooks/              # keyboard shortcuts, clipboard, pointer-drag
│   │       └── utils/              # geometry, snapping, ids, colors, text measure
│   └── templates/     # 100+ template JSON docs + metadata + MiniSearch index builder
├── apps/
│   ├── web/           # Vite + React SPA: home, document manager, template gallery, editor
│   └── desktop/       # Tauri 2 shell wrapping apps/web (+ native file dialogs)
└── docs/
```

## Key decisions & rationale

**DOM-based rendering (not Konva/Fabric/Pixi).** Elements are absolutely-positioned
divs/SVG with CSS transforms. Text editing uses contenteditable in place — native caret,
IME support, wrapping, crisp at any zoom. This is the single biggest editor-feel win over
canvas-based clones. Export rasterizes the page DOM with fonts embedded.

**Zustand + zundo.** Document state in one store slice; history partialized to the
document only; history paused during drags so one gesture = one undo step.

**Google Fonts.** A baked catalog JSON (family, category, variants, popularity) generated
from Google's metadata endpoint. Fonts load on demand via the CSS2 API. The picker is a
virtualized list; each visible row loads a tiny `text=`-subset font for live preview.

**Templates are plain Document JSON** plus meta: `id, name, category, tags[], width,
height, orientation, palette[]`. Thumbnails are *live* scaled-down DOM renders of page 1 —
no thumbnail build step, always in sync with the renderer. Templates use SVG/gradient/
shape art and image placeholders (no copyrighted raster assets).

**Search: MiniSearch** over name+tags+category with prefix & fuzzy matching, plus facet
filters (category, orientation, size class). Fully client-side, deterministic, non-AI.

**Tauri 2 over Electron.** Rust toolchain + webkit2gtk verified present. ~10× smaller
binaries, lower memory. The desktop app is a thin shell: loads the built web app, adds
native save/open via tauri-plugin-dialog/fs.

## Document model (summary)

```ts
Document { id, name, width, height, unit:'px', pages: Page[] }
Page     { id, background: Fill, elements: El[] }
El       = TextEl | ImageEl | ShapeEl | LineEl | FrameEl | GroupEl
Base     { id, x, y, width, height, rotation, opacity, locked, hidden, name? }
TextEl   { text, fontFamily, fontSize, fontWeight, italic, underline, strike,
           align, lineHeight, letterSpacing, color, transform?, listStyle? }
ImageEl  { src, fit, cropX, cropY, cropScale, radius, flipH, flipV, filters{...}, shadow? }
ShapeEl  { shapeId | path, fill, stroke, strokeWidth, radius?, shadow? }
LineEl   { stroke, strokeWidth, dash?, startCap, endCap }   // x/y/w define the segment
FrameEl  { like ImageEl but src may be empty → placeholder }
GroupEl  { children: El[] }                                  // child coords relative to group
```

Coordinates are page-space px. Rotation in degrees around element center.

## Editor features (v1, all included — no corner-cutting)

- Selection: click, shift-click multi, marquee, select-all; transform handles
  (8 resize + rotate), multi-selection bounding-box transform
- Snapping: page edges/center, other elements' edges/centers, with visible guides
- Text: in-place contenteditable editing; side handles change box width (reflow),
  corner handles scale font size (Canva behavior); full typography controls
- Images: upload, replace, crop mode (pan/zoom in frame), CSS filters, radius, flip, shadow
- Shapes: ~60-shape SVG library; fill/stroke/shadow controls
- Lines/arrows with caps
- Group/ungroup; align/distribute (to page or selection); z-order ops
- Layers panel (reorder, lock, hide); Pages bar (live thumbs, add/dup/delete/reorder)
- Zoom 10–500% to cursor, space-drag pan, fit/100%
- Full keyboard map (incl. Canva quick-keys T/R/C/L, nudge, z-order, zoom)
- Color picker: react-colorful core + hex input + swatches + document colors + EyeDropper API
- Undo/redo (gesture-grouped), copy/paste/duplicate (incl. cross-page), alt-drag duplicate
- Export dialog: PNG/JPEG (1–4× scale), PDF, current page or all pages; .oab save/load
- Autosave to IndexedDB; document manager home; template gallery with search & facets

## Error handling

- Image loads: placeholder + retry affordance on failure; uploads stored as data
  URLs/blobs in IndexedDB.
- Font load failures fall back to category default (sans-serif etc.); UI never blocks.
- Corrupt .oab: validated on import with clear error toast.
- Export uses an offscreen clone, never mutates the live canvas.

## Testing

- vitest unit tests for: geometry/snapping math, store commands (undo/redo invariants),
  template JSON validation (every template parses against the schema, elements in bounds),
  search index behavior.
- Smoke verification: run web app, drive with browser automation (load template, edit
  text, export PNG) before declaring done.

## Delivery plan (phases)

1. Scaffold monorepo, tooling, CI-less local build.
2. Core: types, store, commands, history.
3. Canvas: viewport, element renderers, selection/transform/snapping, text editing.
4. Chrome: top bar, context toolbar, panels, color/font pickers, pages bar, layers.
5. Data: Google Fonts catalog; shape library.
6. Export + persistence + file I/O.
7. Web app: home, document manager, template gallery + search.
8. Templates: schema validator, then 100 templates via parallel generation + QA render pass.
9. Desktop: Tauri 2 shell + native file dialogs.
10. Polish pass, tests, README/LICENSE/npm metadata, verification run.
