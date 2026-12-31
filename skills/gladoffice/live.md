<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->

# The open app, the MCP server and setup

Part of the gladoffice skill: read [SKILL.md](SKILL.md) first for the loop, `guide` and the path rules.

## Install and connect

`gladoffice` is an npm package (Node 22+). Run `gladoffice --version` first; if the command is not found, use `npx -y gladoffice` in its place below (or `npm install -g gladoffice` once; with Bun, `bunx gladoffice` or `bun add -g gladoffice`). To connect this computer's coding agents (MCP server, this skill) and the GladOffice browser extension in one step, run `gladoffice setup` (or `npx -y gladoffice setup`; the connector from `gladoffice.com/connector` does the same); `gladoffice setup --remove` undoes it. Every command runs locally on the GladOffice engines; nothing leaves the machine, and the GladOffice app does not need to be installed or running.

## Commands

- `gladoffice setup [--remove] [--force]`: Connect the browsers and coding agents on this machine to this connector in one step (native host, MCP server, this skill, the `gladoffice` command when needed); a second run changes nothing; `--remove` takes away what it wrote; `--force` also replaces another program's `gladoffice` entry
- `gladoffice verify-site <url> [--all] [--manifest <file>]`: Check that a GladOffice site serves exactly the released code, by SHA-256 against the newest release's file list; exit 2 (`invalid_file`) and `detail.problems` when it does not; only when the user asks for it
- `gladoffice skill list` / `gladoffice skill install <agent|all> [--dir <path>] [--force]` / `gladoffice skill path`: Coding agents found on this machine (Claude Code, Codex, Cursor, Gemini CLI, Copilot, OpenCode, Windsurf) with the skill version each has; copy or update this skill and the gladoffice-design skill into their skills directory, or print the bundled SKILL.md files (each skill is its whole folder)
- `gladoffice live status` / `gladoffice live tabs` / `gladoffice live tools` / `gladoffice live open <path>` / `gladoffice live inspect <tab>` / `gladoffice live run <tab> <tool> <json> [--look id]` / `gladoffice live save <tab> <path> [--format f]` / `gladoffice live export <tab> <format> <path>` / `gladoffice live call <tool> [json]`, each with `[--app <kind|pid>] [--page-id <id>]`: Work in the GladOffice app the user has open (browser tab with the extension, or the desktop app): see Working in the open app

## Which command

| Task                                               | Command path                                                                       | Not for                   |
| -------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------- |
| Give another agent (or a fresh machine) this skill | `skill list` → `skill install <agent>` (or `skill path` and copy its whole folder) | writing the skill by hand |

## The MCP server

`gladoffice mcp` serves the same commands as MCP tools on stdio; `gladoffice mcp --http <port> [--host <addr>] [--token <secret>]` serves Streamable HTTP instead; `gladoffice mcp install <agent|all> [--dir <path>] [--force]` registers the stdio server in a coding agent's MCP config (`gladoffice mcp uninstall <agent>` removes it, `gladoffice mcp list` shows each agent); to install, prefer `gladoffice setup`, which does this for every agent together with the browser side and the skill. As an MCP client sees it:

- Tools mirror the commands (`info`, `convert`, `export`, `tts`, `create_docx` / `create_xlsx` / `create_pptx`, `docs_read` / `docs_apply` / `docs_check`, `sheet_read` / `sheet_apply` / `sheet_check`, `slides_read` / `slides_apply` / `slides_audit` / `slides_check` / `slides_replace`, `design_read` / `design_apply` / `design_check` / `design_create`, `music_read` / `music_apply` / `music_check` / `music_create` / `music_render` / `music_harmonize` / `music_library_search` / `music_library_open`, `svg_read` / `svg_apply` / `svg_create`, `audio_read` / `audio_apply` / `audio_check` / `audio_render`, `design_templates` / `design_apply_template` / `design_write`, `design_pictures`, `text_read` / `text_apply` / `text_diff`, `image_read` / `image_apply`, `pdf_read` / `pdf_apply`, the viewers `ebook_read` / `email_read` / `notebook_read` / `calendar_read` / `archive_read` / `font_read`, `style_prompt`, `merge`, `render`, `guide`); ops, cells, specs and Markdown go inline, results are the `--json` envelope with `tool` the MCP tool's name, as the first content block and as `structuredContent` (a `partial` batch is not `isError`). Without a library its tools (`design_templates`, `design_pictures`, `music_library_*`) are not listed.
- `deck_start` / `deck_page` / `deck_build` / `deck_replace` are the staged deck flow of [slides.md](slides.md) with the deck folder as state; a short deck with concrete content is one `create_pptx` call.
- The op references are resources: `gladoffice://guide/docs`, `…/sheets`, `…/slides`, `…/design`, `…/text`, `…/music`, `…/svg`, `…/audio`, `…/image`, `…/pdf`, `…/export`, `…/slides/design`, `…/slides/spec`, `…/design/design`, `…/design/video-motion`, `…/design/keyframes`, `…/design/stage`, `…/viewers`.
- The `*_apply` tools name no op, so the tool list stays small: `guide(<domain>)` lists the ops by group; read `guide(<domain>, <group>)` for a group's fields before its first op (`guide <domain> --json` has each op's JSON schema); `cells` and `data` keep their schemas.
- `--http`: files travel with the calls (`PUT /files/<name>` uploads one and returns a URL, every path parameter also takes an http(s) URL, `out` omitted returns the file as a download URL).

## Working in the open app

When the user has the document open in GladOffice (the browser tab with the GladOffice extension, or the desktop app) and wants you to work there rather than on a file, use `gladoffice live` (or the MCP `live_status`, then `live_connect`, then the `live_*` tools):

1. `gladoffice live status`: the running apps and their open pages, never which files. Nothing running: tell the user to open GladOffice with the extension; the extension needs the connector once (`gladoffice setup`, or the download at `gladoffice.com/connector`).
2. `gladoffice live tabs`, then `gladoffice live inspect <tab>`: the tab's own tools with their input schemas, its text and selection. The first command after a page load asks the user to allow "gladoffice CLI"; a declined or closed connection is code `live_unavailable` (exit 4).
3. `gladoffice live run <tab> <tool> '<json>'` runs one of those tools. An edit needs `--look <id>`, the `look` that `live inspect` and every `live run` answer with: you edit only what you have read. When the user changed something since, the edit is refused and says what: read that with a reading tool and the same look, then edit. Each command is its own undo group in the app (`gladoffice live call tab_undo_run '{"tabId":"<tab>"}'` undoes the last one).
4. `gladoffice live save <tab> <path>` writes the file where you say and marks the tab saved (the path's extension must be the tab's format; `--format f` writes a copy in another Save As format); `gladoffice live export <tab> <format> <path>` writes an export (`--options '{"bitrate":128}'`: the export dialog's choices); `gladoffice live open <path>` opens a file of this computer in a new tab (`--editor docs`: another editor of its Open with choices).

Answers are JSON. A refusal from the app is code `live_refused` with the app's own code in `detail.app_code` (`invalid`, `forbidden`, `busy`, `stale`, …): fix the input, or wait when it is `busy`. `--app web|desktop|<pid>` and `--page-id <id>` (from `live status`; MCP `live_connect` `app` and `page_id`) choose the app and tab.

**Files the user has open.** A file open in a GladOffice tab or the desktop app is the user's to save: writing it on disk behind the app's back loses their work. `live_status` names no files; every write is checked. A write to a file open in the app is refused with code `file_open_in_app` (nothing was written; `detail` names the `app`, `pageId`, `tabId` and `title`): connect to that tab (`live_connect` with that `app` and `page_id` set to its `pageId`, then `live_tab_inspect` and `live_tab_execute`; on the command line `gladoffice live inspect <tab>` and `gladoffice live run`), edit it there, then save it with `gladoffice live save <tab> <path>` to the same path, or ask the user to close the tab and try again. A read of a file open with unsaved changes carries the warning `open_in_app_unsaved`: the disk copy is older than what the user sees, so read the tab with `live_tab_inspect` instead. A file the user opened in the browser with the file picker has no path GladOffice can see and is not detected: when the user says a file is open in GladOffice, use the live tools.
