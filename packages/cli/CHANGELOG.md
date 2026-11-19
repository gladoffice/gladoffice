<!-- SPDX-License-Identifier: Apache-2.0 -->

# Changelog

## Unreleased

### Breaking

- API version 1. The error envelope is `{ status, tool, code, exit_code, message, suggestion?, detail? }`: `code` is the stable string (was `error`), `exit_code` the number (was `code`), and `tool` names the MCP tool or the CLI command path (was `command`). The success envelope says `tool` too.
- A rejected op in `detail.failures` says `code` and `message` (was `reason` and `error`); `available` lists ids only.
- Missing in this installation (a local browser, the app, a model, a library) is the new code `unavailable` with exit code 4 and `detail.needs`, `detail.install_hint` and, where the open app can do it, `detail.run_in: "live_tab_execute"`. It replaces `unsupported` (Chrome not found, library not installed, MOBI books), `file_not_found` (template and music libraries), and the sheets and image editor-only refusals (`not_available`, `app_only`).
- Each error code has one exit code (`invalid_file`, `resource_limit` and `output_exists` exit 2; `unsupported` and `live_refused` exit 1; `live_unavailable` exits 4).
- `slides check` exits 0 with its findings and `detail.counts`, like every other checker.
- Prose next steps moved from `detail.next` to `detail.hint`; `detail.next` is only a pagination offset.
- `merge`: `detail.unresolved_placeholders[].reason` is now `cause`.
- `convert` with several files: `detail.skipped[]` is `{ input, code, message, suggestion? }`.
- MCP live tools answer errors in the same envelope, the app's own code in `detail.app_code` (was the CLI's `detail.code` and a bare `{ code, message }`).

### Added

- MCP results carry the envelope as `structuredContent`; the envelope is always the first content block (a partial batch's summary follows it).
- `capabilities.experimental.gladoffice = { api, features }` in MCP `initialize`; `api` and `features` in `gladoffice --version --json` and in `guide` without arguments.
- The `unknown_field` failure code, with `field` and `did_you_mean`.

### Deprecated

### Fixed

- A dry run's `retry.note` no longer says the other ops were written.
- `create_pptx` no longer suggests a `mode` it does not have; executor prose ("Nothing was applied (atomic) …") no longer reaches messages.
- `pdf_read` on a file that is not a PDF names the MCP read tools.
