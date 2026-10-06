<div align="center">

# 🎨 Artboard

**A free, open-source design editor. Posters, presentations, social posts, résumés — designed by you, owned by you.**

[artboard.com](https://artboard.com) · [npm](https://www.npmjs.com/package/artboard) · MIT License

</div>

---

Artboard is an open-source alternative to Canva that runs entirely on your device — as a web app and as a lightweight desktop app (Tauri 2).

- **A truly pleasant editor** — buttery selection/move/resize/rotate with smart snap guides (edges, centers and equal spacing, with live size and distance readouts), in-place text editing, multi-select, grouping, alignment & distribution, layers, multi-page documents, gesture-grouped undo/redo, a right-click menu, a command palette (`Ctrl+K`) and a full keyboard map (`T`/`R`/`C`/`L` quick-insert, `?` for the cheat sheet).
- **Looks, not just layout** — drop shadows, text outline and highlight, bulleted and numbered lists, image borders and filters, copy style / paste style, and one-click recoloring of a whole design (swap its palette or change any color everywhere).
- **Every Google font** — the full catalog (1,900+ families) browsable in a virtualized picker with live previews; fonts load on demand.
- **Template library** — 3,300+ templates across 31 categories (posters, presentations, stories, menus, résumés, certificates, infographics…), each tagged, translated (EN/FR/中文) and credited to the AI model that designed it. Fast client-side fuzzy search with category, orientation, color, language and "no photos needed" filters; your own language comes first. Placeholder photo frames fill with a click, a drop or a paste.
- **Built-in graphics** — 70+ shapes, 1,600+ recolorable line icons and editable QR codes.
- **Work at scale** — layout-aware resizing (content re-anchors to the new format instead of stretching) with one-click copies in several sizes at once, and bulk create: fill `{{Name}}`-style fields from a spreadsheet to get one page per row.
- **Present and export** — full-screen presenter; PNG (optionally transparent) / JPG (1–3×), multi-page PDF, copy-as-image, or re-editable `.oab` project files.
- **Works on phones** — bottom tabs and sheets, pinch zoom and two-finger pan.
- **Private by design** — no account, no cloud, no telemetry, and no AI inside the editor. Designs are stored in your browser (IndexedDB, protected from automatic eviction where the browser allows); *My designs* backs everything up to a single file and restores it anywhere. The desktop app currently wraps the same web app (native file saving is planned).

## Quick start

```bash
pnpm install
pnpm dev            # web app at http://localhost:5173
```

Desktop app (requires Rust + Tauri 2 system deps):

```bash
pnpm desktop:dev    # run the Tauri shell
pnpm desktop:build  # produce installers
```

Tests:

```bash
pnpm test
```

## Embed the editor in your app

The editor ships on npm as a single React component:

```bash
npm install artboard
```

```tsx
import { Artboard, createDocument } from 'artboard'
import 'artboard/styles.css'

export default function App() {
  return (
    <div style={{ height: '100vh' }}>
      <Artboard
        document={createDocument({ width: 1080, height: 1080 })}
        config={{ onSave: (doc) => localStorage.setItem('design', JSON.stringify(doc)) }}
      />
    </div>
  )
}
```

See [`packages/editor/README.md`](packages/editor/README.md) for the full embedding API (templates, persistence hooks, file loading).

## Repository layout

| Path                 | What it is                                                              |
| -------------------- | ----------------------------------------------------------------------- |
| `packages/editor`    | The editor, a private workspace package used by the web and desktop app |
| `packages/templates` | Template library + validator + search index build                       |
| `apps/web`           | The web app (artboard.com): home, gallery, document manager          |
| `apps/desktop`       | Tauri 2 desktop shell with native save dialogs                          |

## Architecture notes

- **DOM-based rendering.** Elements are absolutely-positioned DOM/SVG nodes — which is why text editing is a native caret with IME support, fonts are crisp at every zoom, and exports match the canvas exactly. One pure `PageRenderer` powers the canvas, page thumbnails, the gallery, and PNG/PDF export.
- **Gesture-grouped history.** Every drag, slider sweep or text edit session is exactly one undo step.
- **Templates are plain JSON documents** validated against the schema in CI (`pnpm --filter @artboard/templates validate`). Gallery thumbnails are live renders — never stale screenshots.

## Contributing templates

Add a JSON file under `packages/templates/templates/` (see existing files for the schema), then:

```bash
cd packages/templates
node scripts/validate.mjs     # schema + layout sanity checks
node scripts/build-index.mjs  # refresh the search index
```

## License

[MIT](LICENSE) — do anything, just keep the notice.
