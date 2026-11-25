<!-- SPDX-License-Identifier: Apache-2.0 -->

# Changelog

## Unreleased

### Breaking

- API version 1. The error envelope is `{ status, tool, code, exit_code, message, suggestion?, detail? }`: `code` is the stable string (was `error`), `exit_code` the number (was `code`), and `tool` names the MCP tool or the CLI command path (was `command`). The success envelope says `tool` too.
- A rejected op in `detail.failures` says `code` and `message` (was `reason` and `error`); `available` lists ids only.
- Missing in this installation (a local browser, the app, a model, a library) is the new code `unavailable` with exit code 4 and `detail.needs`, `detail.install_hint` and, where the open app can do it, `detail.run_in: "live_tab_execute"`. It replaces `unsupported` (Chrome not found, library not installed, MOBI books), `file_not_found` (template and music libraries, style data), and the sheets and image editor-only refusals (`not_available`, `app_only`).
- Each error code has one exit code (`invalid_file`, `resource_limit` and `output_exists` exit 2; `unsupported` and `live_refused` exit 1; `live_unavailable` exits 4).
- `slides check` exits 0 with its findings and `detail.counts`, like every other checker.
- Prose next steps moved from `detail.next` to `detail.hint`; `detail.next` is only a pagination offset.
- `merge`: `detail.unresolved_placeholders[].reason` is now `cause`.
- `convert` with several files: `detail.skipped[]` is `{ input, code, message, suggestion? }`.
- MCP live tools answer errors in the same envelope, the app's own code in `detail.app_code` (was the CLI's `detail.code` and a bare `{ code, message }`).
- MCP tools renamed after their command (`<command>_<verb>`): `create_music` → `music_create`, `template_search` → `design_templates`, `picture_search` → `design_pictures`, `apply_template` → `design_apply_template`, `write_content` → `design_write`, `archive_list` → `archive_read`, `font_info` → `font_read`, `live_pages` → `live_status`. The old names are gone. `create_docx` / `create_xlsx` / `create_pptx`, `style_prompt`, `music_library_*` and the `deck_*` tools keep their names.
- CLI `live --page <pageId>` is `--page-id <id>`; MCP `live_connect.pageId` is `page_id`.
- MCP parameters: `designMd` → `design_md`, `sampleContent` → `sample_content`, `design_apply_template.id` → `template`, `image_read.section` → `part` (CLI `image read --section` → `--part`); paths to a spec or outline end in `_file` (`create_pptx.outline_file`, `slides_check.outline_file`, `slides_replace.spec_file` and `outline_file`).
- MCP `convert.quality` is an integer (1-100, JPEG/WebP); the MP4 quality is `video_quality` (`medium`, `high`, `very-high`).
- `merge --strict` (MCP `strict`) is `--on-missing keep|error` (MCP `on_missing`), default `keep`.
- `render --page` (MCP `render.page`) follows the file's own read tool: 0-based for a .pptx or .glad (as `slides_read` and `design_read`), 1-based for a PDF, .docx or .xlsx (as `pdf_read`); `detail.files[].page` and the contact sheet's tiles use the same numbers.
- MCP integers advertise their real minimum (1 for counts and 1-based numbers), and `text_read.max_lines` is an integer.
- The Beta formats are left out of the default build (`GLADOFFICE_FEATURE_BETA_FORMATS=on` brings them back): no `paged read` / `cad read` (MCP `paged_read`, `cad_read`), no DXF → SVG route, and no Pages, Numbers, Keynote, Visio, Publisher, DjVu, XPS or DXF in the export guide's categories; the `model` category only with 3D.
- Warning and issue codes are snake_case with one name per meaning: `design check` on a video says `video_time`, `video_clip`, `video_audio`, `video_caption`, `video_caption_fast`, `video_silent` and `motion_<check>` (`motion_end_hold`; were `video-*` and `motion-*`); `formula_errors` is `formula_error`; `images_dropped` is `pictures_dropped`; the docs and sheet checks' `placeholder_left` is `unresolved_placeholder`, as `merge` says.
- The docs content ops are named in camelCase like the block ops (`insertContent`, `defineStyle`, `addComment`, …); answers and the guide use these names. The snake_case names stay accepted.
- Every domain refuses an op field it does not take with the failure code `unknown_field`, `field` and `did_you_mean` (text dropped such fields; sheets, slides, svg, image, audio, music, pdf and model3d answered `op_rejected`). The message reads `unknown field "colour" (did you mean "color"?); fields: …` in every domain.

### Added

- `design apply` takes `addModel3d` whatever the 3D switch says: the 3D model element is in Slides and Website & App in Alpha (docs/spec/slides-stage.md, 3.2).
- Document properties › Info: `docs read`, `sheet read`, `slides read` and `design read` give `detail.info` (title, author, subject, keywords, category, comments, company; the fields with a value), and the op `setDocumentInfo` of `docs apply`, `sheet apply`, `slides apply` and `design apply` sets the fields it names (an empty string removes one).
- Optimized SVG: `svg export --format optimized` and `convert`/`export` of an .svg `--to svg` write a smaller plain SVG through SVGO, without the editor model; `--svgo` (MCP `svgo` on `convert` and `export`) takes the Export dialog's options as JSON or a JSON file, and an unknown option is refused.
- `docs read` lists each block's stable `id` (its `w14:paraId`), and every docs op takes `{ "id": "…" }` as a target; a save gives paragraphs without an id one.
- `docs check` reports `fake_heading` (a bold or enlarged body line standing in for a heading) with a `setHeadingLevel` fix in `suggest` and the block's `blockId`; `sheet check` reports `mixed_types` and `text_numbers`.
- `--fail-on error|warning|info` on every checker: exit code 5 when a finding reaches the level, `detail.fail_on` and `detail.failed` in the result.
- `inspect` and `clean` (MCP `inspect`, `clean`): list the hidden data and personal information in a .docx, .xlsx or .pptx by category and remove the chosen categories (docs/spec/office-hidden-data.md).
- MCP results carry the envelope as `structuredContent`; the envelope is always the first content block (a partial batch's summary follows it).
- `capabilities.experimental.gladoffice = { api, features }` in MCP `initialize`; `api` and `features` in `gladoffice --version --json` and in `guide` without arguments.
- `dry_run` (CLI `--dry-run`) on `slides_replace`, `design_apply_template` and `design_write`.
- `mcp install` and `setup` from the npx cache write `npx -y gladoffice@<major>` (a prerelease: its exact version) instead of an unpinned `gladoffice`.
- Op aliases in every `*_apply`, `create_pptx` ops and the app's own apply (`live_tab_execute`): the other casing of an op name (`set_cell` / `setCell`), pdf names without `pdf_`, alias names and field aliases. An answer whose batch used one lists it in `detail.aliased: [{ index, sent, op }]`. First aliases: slides `removeElement`, `removeSlide`, `removePage`; design `deleteElement`, `deleteSlide`, `deletePage`, `removeSlide`; docs `nodeType` `heading`, `paragraph`, `listItem`; docs `firstLineIndent` / `indentFirstLine` in both `setParagraphFormat` and `defineStyle`; image `setLayer.hidden`; design `setMediaClip.mute`; audio `gain.gainDb`.
- `render` frames over time for a video `.glad`: `--every <ms>` (a labelled contact sheet) and `--around <ms> [--step ms] [--span ms]` (an action strip); MCP `render.every`, `around`, `step`, `span`.
- `tts` (MCP `tts`): speech from text to a WAV, with `--voice`, `--speed`, `--lang` and `--captions` (SRT, VTT or ASS); the `tts` op in `audio_apply` and `design_apply`.
- Design ops: the `draw-on` animation effect; `duck` and `rate` on audio clips; caption `words` (`addCaption`, `setCaption`, `setCaptions` cues) and `setCaptionStyle` `readColor` / `unreadColor`; `setFilm.loudness`; `setNotes`.
- The guide resource `gladoffice://guide/design/video-explainer`.
- `.gladdoc`, a Word document kept in git: `convert <file.docx> --to gladdoc` (`--folder` for the folder form, MCP `convert.folder`) and back; `convert <file> <output>` takes the format from the output; `docs read`, `docs apply` and `docs check` take a `.gladdoc` file or folder; `gladdoc check` names each issue after a git merge.
- `.gladsheet`, an Excel workbook kept in git: `convert <file.xlsx> --to gladsheet` (`--folder` for the folder form) and back (`--to xlsx`, formulas calculated by the engine); `sheet read`, `sheet apply` and `sheet check` (MCP `sheet_read`, `sheet_apply`, `sheet_check`) take a `.gladsheet` file or folder, and `apply` writes it back in its form with its row ids; `gladsheet check [--reviewed]` names each issue after a git merge, including the rows and formulas to review.
- A `.gladsheet` made from an `.xlsm` keeps its macros: `convert` writes it to `.xlsm` with them and to `.xlsx` without them (`detail.macros_removed`); an `.xlsx` never holds a VBA project.
- Macro-enabled files convert as their family's file: `.docm` to `docx` and every docx target, `.xlsm` to `xlsx` and every xlsx target, `.pptm` to `pptx` and every pptx target; `gladdoc` and `gladsheet` keep the macros, a `.gladdoc` with macros converts to `docm`, and every route that drops them says `detail.macros_removed` with the new warning `macros_removed`. Macros are never run.
- The guide topic `video-recipes` (`guide design video-recipes`, MCP `guide("design", "video-recipes")`, the resource `gladoffice://guide/design/video-recipes`): the video recipes with numbers and the light field section, split from `video-motion`, which keeps the core rules.
- Design ops on a video: `addLightField`, `setLightField` and `keyLightField` (the light field element: glowing strands, dust and glows in 3D, keyframed); the `video-motion` guide's Light fields section.
- The warning `opacity_scale` when image `setLayer.opacity` (a percent) is between 0 and 1.
- Image `rotate` takes `angle` (degrees, -359.9 to 359.9, clockwise; the canvas grows to the turned picture, new corners transparent) beside `direction`, which is no longer required: give one of the two.
- The README's Stability section: the `api` version, the prerelease and 1.0.0 rules, closed inputs and open outputs, the promised `detail` fields, and how to read `api` and `features`. The skill (4.0.0) names the `api` it is written for (`metadata.api`) in place of the stale `cli` range.

- `music search --tag` (MCP `music_library_search.tag`, also on the live tool): filter the music library by its tags (game-battle, wedding, christmas…); search words match tags too.
- Audio ops for the More effects (`compressor`, `limiter`, `reverb`, `echo`, `highPass`, `lowPass`, `declick`, `channels`, `speed`, `envelope`) and labels (`addLabel`, `setLabel`, `removeLabel`); a WAV keeps its labels as cue points, and `audio render --labels` (MCP `audio_render.labels`) writes one file per range label.
- SVG ops `clip`, `releaseClip`, `reversePath`, `simplifyPath`, `breakPath`, `joinPath` and `offsetPath`, and `setStyle` fields `blur`, `shadow`, `blend`, `markerStart` and `markerEnd`.
- `tts` (CLI and MCP) and the audio and design `tts` ops: offline speech with word times; `render --every`, `--around`, `--step` and `--span` (MCP `render.every`, `around`, `step`, `span`) for video frames; design `setNotes`, caption `words` and read/unread colours, audio clip `duck` and `rate`, `setFilm.loudness` and the `draw-on` animation effect.
- 79 more built-in sound effects (101 in all, 12 of them seamless `-loop` sounds) for audio `insertSound.sound` and the design `sound` fields of `addAnimation`, `setAnimation` and `setTransition`.
- Image ops for the image editor's new tools: retouch (`spotHeal`, `healingBrush`, `cloneStamp`, `tone` for dodge and burn, `focusBrush` for the blur and sharpen brushes), `layerStyle`, the adjustments `channelMixer`, `hslRanges`, `photoFilter`, `selectiveColor` and `temperatureTint`, and the filters `emboss`, `findEdges`, `highPass`, `median` and `motionBlur`.
- The warning codes `csv_truncated` (a CSV larger than a sheet), `pictures_not_converted` (a design export) and `scaled_down` (a picture over 4096 px) are listed in the contract, as the commands already gave them; svg `breakPath`/`joinPath` anchors say they are 0-based.

- `merge` mail merge: `data` (CLI `--data`) takes an array of records (one document of a section per record for .docx, or `--split` / MCP `split` for a file per record; a docx table row naming an array field repeats per entry).
- Design ops `setGrain` (film grain or halftone on a picture or a page) and `setSiteSettings` (a website's title, description, share picture, favicon and language); `setEffects` `glow` takes an `opacity`.
- Sheets ops without the app: `group_rows`, `group_cols`, `subtotal` and `text_to_columns` run headless with their fields (`sheet`, `range`, …); `add_conditional_format` rules take icon sets and colour-scale / data-bar thresholds; `edit_chart` takes `valueAxis`, `seriesAxis` and `trendlines`.
- `design check` reports each video and audio clip (`media_clip`: its length, size, sound and bytes, and that its frames and sound are not checked; `media_size` over the 50 MB media budget), and `design apply` makes a video file added with `addElement` a video element with its length, as `updateElement` does.
- `render --transitions` (MCP `render.transitions`): with `--time`, `--every` or `--around` on a video's clock, a frame inside a scene's transition draws it as the preview does (default: each scene at rest). `render` draws a video clip's own frame at that moment instead of its poster.

- Film sound (sound tools, 2026-11-21): `audio_apply` `insertSynth` places a synthesized sound by seconds (recipes `tone`, `noise`, `pluck`, `bell`, `impact`, `tick`; seeded and deterministic), and `insertSound` and `insertSynth` share `align` (onset, peak, end), `gainDb`, `pan`, `vary`, `seed`, `reverbSend` and `mode` (insert, overlay); `guide audio sound` lists the recipes and every built-in sound's length, peak offset and band. New audio ops `gate` (digital silence over a range of the mix) and `setLength`; `loudnessMatch` takes `truePeakCeilingDb`; `audio apply --quiet` (MCP `quiet`) gives counts instead of records; a batch that lengthens the sound warns `lengthened`.
- `music conform` (MCP `music_conform`): a bar plan from a film's anchors (eighth-note bars grouped 2+3, a ritardando and a rest bar before an off-grid stop) and the `music_apply` ops that write it; `music read --timeline` (MCP `timeline`) gives each played bar's start second; `set_section_mix` takes `cutTails`; `set_bar_notes` takes MIDI numbers; `music apply --quiet` (MCP `quiet`).

- Design op `cursorPath` (video): a pointer picture moved like a hand through `stops` (`x`, `y`, `at`, `move`, `hold`, `click`, `appear`, `bend`), with `tip`, `camera`, `seed`, `bend`, `overshoot`, `settle`, `fade`, `press`, `hideAfter`, `counter` and `tremor`; it writes Custom motion steps and returns `clicks`.

- The design animation effect `text-stream` (text boxes): an AI answer streaming in uneven bursts with a blur-in and a head dot (`params.color`, `size`, `pause`).
- The design animation effect `chart-focus` (charts; `chart-grow` is now listed among `addAnimation` and `setAnimation` effects too): a pointer tour that keeps the pointed category full and dims the rest, with an optional series focus, one sliding band and a line re-targeted to another series (guide animation).
- Keyframes (`keyframes` effect, `params.kf`): colour fields `fillColor`, `strokeColor` and `stopColors`, and `params.link` (a value read from another element's step with a ratio and an offset; guide design keyframes).
- Design picture `mode` `fill` (`setBackground`, `setImageFill`, `setSiteSettings` pictures): scaled from the centre to cover the page or shape, the overflow cropped.
- `design pack <folder> <file.glad>` and `design unpack <file.glad> <folder>`: a `.glad` as a folder of its entries to keep in git, and back (the same bytes GladOffice writes). Every `design` verb, `info`, `render`, `convert`, `export` and the `design_*` MCP tools take a `.glad` folder wherever they take a `.glad` file, and write a folder back as a folder (only its changed files).

### Changed

- Design `setBackground` and `setImageFill` without a picture `mode` now fill the page or shape (`fill`), as Format Background and the shape's Image or texture menu do for a new picture; they stretched before.
- `music render` without `--end` stops at the score's end with a 20 ms fade; `--tail` (MCP `tail`) keeps the release and reverb tail as before. `silence` keeps the length also at the end of a track; a `from`, `to` or `at` up to 1 ms past a track's end means its end. `music apply` folds the ops that fail only because an earlier op failed into that root failure.
- The `audio`, `music` and `render` usage lines gain their new optional flags (`--labels`; `--tag`; `--every`, `--around`, `--step`, `--span`); no flag was removed or changed.
- The design `sound` fields (`addAnimation`, `setAnimation`, `setTransition`) list the 101 sounds; their choice list only grew, no sound was removed.
- The `design` usage line gains `pack` and `unpack`; no verb or flag was removed or changed. A `.glad` the CLI writes no longer carries `createdAt` or `updatedAt` (the file's `document.json` is laid out for git; docs/format/glad.md).
- `.glad` is schema 6: `document.json` lists the pages and each page is its own file, `pages/<name>.json`, with GladOffice's own fields in `app` objects; schema 4 and 5 files are `invalid_file`. A file of a newer minor opens with a `newer_minor` warning (on `design check` a warning issue) and is never written back in place: `design apply`, `apply-template` and `write` to the same path are refused with `unsupported`, `--out` to another path works. Each value the reader reset is a `value_reset` warning issue of `design check`, and one `value_reset` warning on the other design verbs and `info`.
- `merge`'s usage line gains `--split`, and MCP `merge.data` is an object or an array of records (was an object only); an object still works as before.
- `group_rows`, `group_cols`, `subtotal` and `text_to_columns` list their fields now that they run without the app (they needed the app before, so no CLI call changes); the `add_conditional_format` rule and `setEffects` `glow` schemas only gained choices and an optional field.
