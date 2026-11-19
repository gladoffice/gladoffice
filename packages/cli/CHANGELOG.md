# Changelog

## Unreleased

### Breaking

- MCP tools renamed after their command (`<command>_<verb>`): `create_music` → `music_create`, `template_search` → `design_templates`, `picture_search` → `design_pictures`, `apply_template` → `design_apply_template`, `write_content` → `design_write`, `archive_list` → `archive_read`, `font_info` → `font_read`, `live_pages` → `live_status`. The old names are gone. `create_docx` / `create_xlsx` / `create_pptx`, `style_prompt`, `music_library_*` and the `deck_*` tools keep their names.
- CLI: `archive list` and `font info` are `archive read` and `font read` (the old verbs still work).
- CLI `live --page <pageId>` is `--page-id <id>`; MCP `live_connect.pageId` is `page_id`.
- MCP parameters: `designMd` → `design_md`, `sampleContent` → `sample_content`, `design_apply_template.id` → `template`, `image_read.section` → `part`; paths to a spec or outline end in `_file` (`create_pptx.outline_file`, `slides_check.outline_file`, `slides_replace.spec_file` and `outline_file`).
- MCP `convert.quality` is an integer (1-100, JPEG/WebP); the MP4 quality is `video_quality` (`medium`, `high`, `very-high`).
- `merge --strict` (MCP `strict`) is `--on-missing keep|error` (MCP `on_missing`), default `keep`.
- `render --page` (MCP `render.page`) follows the file's own read tool: 0-based for a .pptx or .glad (as `slides_read` and `design_read`), 1-based for a PDF, .docx or .xlsx (as `pdf_read`); `detail.files[].page` and the contact sheet's tiles use the same numbers.
- MCP integers advertise their real minimum (1 for counts and 1-based numbers), and `text_read.max_lines` is an integer.

- The Beta formats are left out of the default build (`GLADOFFICE_FEATURE_BETA_FORMATS=on` brings them back): no `paged read` / `cad read` (MCP `paged_read`, `cad_read`), no DXF → SVG route, and no Pages, Numbers, Keynote, Visio, Publisher, DjVu, XPS or DXF in the export guide's categories; the `model` category only with 3D.

### Added

- `dry_run` (CLI `--dry-run`) on `slides_replace`, `design_apply_template` and `design_write`.

- `mcp install` and `setup` from the npx cache write `npx -y gladoffice@<major>` (a prerelease: its exact version) instead of an unpinned `gladoffice`.

### Deprecated

### Fixed

- Public help, tool descriptions, guides and errors no longer name repository paths, internal packages or build steps (a missing library is "not in this installation"), and no longer call batches atomic (they are strict by default, or best-effort). The README's tool-count claim is corrected.
- HTTP mode: `merge`, `svg_create`, `music_create` and `music_library_open` get a default `out` like the other creating tools; `music_render` and `audio_render` default to a file with the format's extension. URLs are fetched for every file parameter (`convert.files`, `spec_file`, `outline_file`, `template`, `brief`), not only `file`, `from`, `outline` and `ops`.
- Named styles work in the npm package: it carries the English style prompts and briefs, so `style_prompt`, `design create --style` and `guide style` no longer need a checkout; a missing style says so without naming internal folders.
- `readOnlyHint` is false on `render`, `music_render`, `audio_render` and `design_check`, which write files.
- MCP parameter descriptions no longer carry command-line terms (`--out`, `(required)`, other verbs' clauses); every `*_apply` describes `mode`.
- `music harmonize --track <id>` (MCP `music_harmonize.track`) is read again: a flag is boolean only in the command that declares it, so docs' bare `--track` no longer swallows it.
