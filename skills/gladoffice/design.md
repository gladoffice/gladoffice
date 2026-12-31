<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->

# GladOffice designs and video (`design`, .glad)

Part of the gladoffice skill: read [SKILL.md](SKILL.md) first for the loop, `guide` and the path rules.

The domain: `design` (.glad, a ZIP package, or a `.glad` folder of its entries that every command takes alike and writes back as a folder: change it with the design commands, never as text; `design unpack <file.glad> <folder>` and `design pack <folder> <file.glad>` turn one form into the other).

## Commands

- `gladoffice design read <file.glad> [--page n] [--masters] [--texts]` / `gladoffice design apply <file.glad> --ops <file> [--dry-run] [--out <path>]` / `gladoffice design check <file.glad> [--page n] [--overlay <dir>] [--brief <text|file>]`: A GladOffice design (Design, Website & App and Slides documents): pages with their background and `{{field}}` placeholders, elements with `id`, `type`, `x`/`y`/`width`/`height` in page px, text with font, color and styled `paragraphs`, shape fills, image sources (data URLs summarized); `--masters` reads a deck's slide master (page 0) and layouts instead, with their placeholders and slides; edit with `addElement`, `updateElement`, `removeElement`, `setText`, `setRichText`, `setFill`, `move`, `resize`, `addPage`, `removePage`, `fillFields`; `check` runs the template validator (schema, colors, self-hosted fonts and their script coverage, shape ids, links; text overflow and off-page elements as warnings) and a layout critic (overflow, overlap, contrast, small text, alignment, gaps, orphans, pictures; each with page px, ids and a fix; `--overlay` draws them boxed and numbered; `guide design check`; `--brief`, the user's words, adds the design review's fact check `detail.facts` and `detail.measures`, also on `slides audit`): run it before calling a page done. `apply` also reports the validator's verdict in `detail.check` and writes nothing when the ops add errors (`op_rejected`, the new ones in `detail.check.new`)
- `gladoffice design create (--template <id|file.json> | --blank <WxH>) [--name <name>] [--kind design|deck|site|app|video] --out <file.glad>`: A new design from a template (a library id, or a template .json path; template images are inlined) or an empty page, e.g. `--blank 1080x1080`; `--data '{"file":"stays.xlsx","kind":"race"}'` in place of both makes a chart film of a table
- `gladoffice design search <query> [--category <id>] [--kind deck|design|site|app] [--limit n]` / `gladoffice design apply-template <file.glad> --template <id> [--sample-content | --template-page n [--page n] [--layout]]` / `gladoffice design write <file.glad> --content <file|-> [--template <id>]`: The template tools (templates are downloaded from GladOffice's site when used): search the catalogue in any language (ids, names, sizes, the first hits' page roles); apply a template to an empty document (a document with content is refused: restyle it with `design apply`, or lay its content out on a template with `design write`) or with `--sample-content` to any, taking the template whole, or `--template-page n` one page of it (added after `--page`, or with `--layout` its layout on `--page`, keeping the content; `--layout` without a number takes the page that fits it best); write a whole presentation, design, website or app as content by role, `{"topic"?, "pages": [{role?, brand, nav[], eyebrow, title, subtitle, date, time, location, body, bullets[], cta, price, quote, attribution, contact, footer, stats[{value, label}], items[{heading, body, price}], people[{name, title, body}], notes}]}`, laid out with the template or the file's own design. A page without `role` gets one by the rules
- `gladoffice design pictures <query> [--orientation landscape|portrait|square] [--aspect r] [--limit n] [--previews]`: Real pictures of the GladOffice picture library (where the picture library is installed) for a topic in any language: id, description, kind (photo, illustration, cut-out), size, aspect and the local path. Put one in with the path: `addPicture` `bytes` in `slides apply`, or an image `src` in `design apply` (the id works there too; the file is embedded)
- `gladoffice model3d search <query> [--category c] [--limit n]`: the 3D model library, in every build (MCP `model3d_library_search`).
- `gladoffice guide style <style-id> [--lang <lang>] [--prompt] [--kind <kind>]`: A visual style's brief (tone of copy, layout tendency, what to avoid); with `--prompt`, its full prompt (palette, fonts, lines, layouts, pictures, what to avoid) for a document kind (deck, poster, site, doc, social, card): follow it when asked for a design in that style

## Which command

| Task                                                                  | Command path                                                                                                                                                                        | Not for                           |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| A poster, social post, web or app screen                              | `design create --template <id> \| --blank WxH` → `design read` → `design apply --ops` → `design check` → `design read`                                                              | a PowerPoint deck (`slides`)      |
| A presentation as a GladOffice deck (.glad, Slides)                   | `design search <topic> --kind deck` → `design create --blank 1920x1080 --kind deck` → `design write --content --template <id>` → `design check` → `design read`                     | a PowerPoint deck (`slides`)      |
| A website, app or design as a GladOffice file (Website & App, Design) | `design search <topic> --kind site` (or `app`, `design`) → `design create --blank 1440x900 --kind site` → `design write --content --template <id>` → `design check` → `design read` | free-form layout (`design apply`) |

## Behaviour to know

- **Design (`design`)**: `read` exposes styled `paragraphs`. Use `setRichText` with paragraph runs to replace styled content; `setText` clears run overrides and uses the box base style. `fillFields` preserves styles when each placeholder fits inside a run and falls back to plain text for placeholders spanning runs.
- **Video (`design`)**: Music dips under voice by default (12 dB, 150 ms attack, 400 ms release). On a music clip, `duck: false` disables the dip and a `duck` object sets its numbers. Use `duck: null` to restore the default. On `addAudioClip`, omitting `duck` has the same effect.
- **Designs (`design`)**: coordinates are page pixels from the top-left, group children relative to their group; ids are stable across edits (only new elements get new ids, `addElement` may set its own `id`). Elements take the editor's fields (`guide design` lists them per type): text `fontFamily`, `fontSize`, `fontWeight`, `align`, `lineHeight`, `color`; shape `shapeId`, `fill` (a color or `{type: "linear"|"radial", angle, stops: [{color, offset}]}`), `stroke`; image `src` (a data URL, or `""` for a placeholder frame). Use `guide design fonts` for locally renderable families. `design check` reports both catalogue validity and availability to the export renderer; text heights follow content in the editor, so the overflow warnings are estimates. Template ids come from the GladOffice template library, downloaded when used; without a connection pass a template .json path or start from `--blank`. Custom motion (`addAnimation` effect `keyframes`, `params.kf` as JSON text) has every field, easing and param in `guide design keyframes`; an explainer or diagram video follows `guide design video-explainer`. `setNotes` writes a page's notes, where `design check` reads `key <ms>`, `breath <from>-<to>`, `explainer` and `palette spectrum`/`palette data` lines. `convert --to handouts` writes a deck's (a .glad deck's or a .pptx's) slide pictures and notes as Word (`<stem>-handouts.docx`); `convert --to astro` a website or app as an Astro project (`<stem>-astro.zip`).
- Designs: text measurement is estimated (no layout engine), so `design check` overflow and overlap findings are warnings marked "(estimated)"; the editor re-flows text heights when the file is opened. `render --rulers [--ruler-grid]` (`rulers: true` over MCP; off by default on both) labels PDF pictures with coordinates in points, deck and design pictures in page px.

## Reading a design

- gladoffice: `gladoffice design read file.glad --json`.

## Before you say "done"

Three lines per artifact, every time:

| Artifact | 1. Check                                                                  | 2. Re-read                                             | 3. Report        |
| -------- | ------------------------------------------------------------------------- | ------------------------------------------------------ | ---------------- |
| Design   | `design check poster.glad --json` → no errors; read the overflow warnings | `design read poster.glad`: every text and field filled | The `.glad` path |

## Examples

A square poster, then its headline:

```
gladoffice design create --blank 1080x1080 --name "Launch" --out launch.glad
echo '[{"op":"setFill","page":0,"fill":"#101820"},{"op":"addElement","page":0,"element":{"type":"text","id":"title","text":"We are live","x":80,"y":420,"width":920,"fontSize":96,"fontWeight":700,"align":"center","color":"#ffffff"}}]' | gladoffice design apply launch.glad --ops - --json
gladoffice design check launch.glad --json
```

A project that keeps a DESIGN.md (its design-system file) starts in its colours, fonts and corners with `--design-md DESIGN.md` on `design create` and `create --type pptx|docx`; an open file takes it with the `importDesignMd {markdown}` op. Only the file's tokens are read.
