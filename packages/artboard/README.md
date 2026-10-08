# @gladoffice/artboard

The [Artboard](https://artboard.com) design editor: selection/transform with snap guides,
in-place text editing with 1,900+ Google fonts, shapes, image crop & filters, multi-page documents,
layers, alignment tools, gesture-grouped undo/redo, PNG/JPG/PDF/SVG/HTML export and `.oab` project
files.

A private workspace package: the web app (`apps/web`) imports it from source, and the desktop app
wraps the web app. It is not published to npm.

## Notes

- Fonts load from Google Fonts at runtime (`fonts.googleapis.com`); the UI works offline once fonts
  are cached.
- Documents are plain JSON — safe to store anywhere.
- Keyboard map highlights: `T/R/C/L` insert text/rect/circle/line, `Ctrl+Z/Y` undo/redo, `Ctrl+G`
  group, `Ctrl+[`/`]` z-order, `Ctrl+Alt+C`/`V` copy/paste style, `Ctrl+0` fit, `Ctrl+Alt+P`
  present, arrows nudge, `Ctrl+K` all commands, `?` the full cheat sheet.
- When a template is applied, its images are copied into the document as `data:` URLs
  (`inlineTemplateImages`) so documents stay self-contained for export, backup and offline use.
