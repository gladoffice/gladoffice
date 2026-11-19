# Changelog

## Unreleased

### Breaking

- MCP tools renamed after their command (`<command>_<verb>`): `create_music` → `music_create`, `template_search` → `design_templates`, `picture_search` → `design_pictures`, `apply_template` → `design_apply_template`, `write_content` → `design_write`, `archive_list` → `archive_read`, `font_info` → `font_read`, `live_pages` → `live_status`. The old names are gone. `create_docx` / `create_xlsx` / `create_pptx`, `style_prompt`, `music_library_*` and the `deck_*` tools keep their names.
- CLI: `archive list` and `font info` are `archive read` and `font read` (the old verbs still work).
- CLI `live --page <pageId>` is `--page-id <id>`; MCP `live_connect.pageId` is `page_id`.

### Added

### Deprecated

### Fixed

- `music harmonize --track <id>` (MCP `music_harmonize.track`) is read again: a flag is boolean only in the command that declares it, so docs' bare `--track` no longer swallows it.
