<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->

# Results, errors, warnings and stability

Part of the gladoffice skill: read [SKILL.md](SKILL.md) first for the loop, `guide` and the path rules.

## Results

Always add `--json` when a program reads the output: one JSON object on stdout, `{ "status": "ok" | "partial", "tool", "summary", "output_path"?, "warnings"?, "detail"? }` (`partial`: an `apply` with `--mode best-effort` wrote the file but lost ops; `tool` is the command path such as `slides apply`, over MCP the tool's name) or `{ "status": "error", "tool", "code", "exit_code", "message", "suggestion"?, "detail"? }`. `code` is the stable machine-readable string (list under "When a command fails", with each code's exit code), `suggestion` the next step in one sentence, including `did you mean "…"?` when a command, option, op name, field, element id or sheet name is one typo away. `detail` carries facts as fields (`failures[]` with `index`, `op`, `code`, `message`, `usage`, `did_you_mean`, `field`, `valid_range`, `available`, `supported`, `needs`, `run_in`; `sheets`, `options`, `commands`); never parse `message`. A prose next step is `detail.hint`; `detail.next` is only the offset of the rest of a capped read. This skill is written for API 2: `gladoffice --version --json` gives `api` and `features` (what this installation has: a local browser, the template, picture, music and style libraries); see Stability.

## Pitfalls

| Pitfall                                                                                                                                                                                  | Rule                                                                                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `create`/`convert` never overwrite (exit 2, `output_exists`); `apply --out` onto an existing file also refuses                                                                           | Pick another name, or `--force` when the user asked for replacement.                                                           |
| Every `apply` takes `--mode best-effort` (MCP `mode: "best-effort"`; default `strict`): it answers `status: "partial"` with exit 0; `check`/`audit` exit 0 with problems inside `detail` | Read `status`, `detail.batch`, `detail.failures` / `detail.issues`; resend only `detail.retry.indexes`; exit 0 is not "clean". |

## When a command fails

Branch on `code`, do what `suggestion` says, then resend the batch: a strict apply wrote nothing and lists every rejected op in `detail.failures` at once (so does `--dry-run`). To keep the valid ops instead, resend with `--mode best-effort` and then only the ops in `detail.retry.indexes`. `detail` has the facts as fields, never parse `message`. Each code has one exit code (`0` is success, `partial` included):

- `unknown_command`, `unknown_option` (exit 1): Use `suggestion`'s `did you mean`; `detail.commands` / `detail.options` list the valid ones; `gladoffice <command> --help` when this skill is older than the CLI
- `unknown_parameter` (exit 1): An MCP tool has no such parameter and nothing ran: use `suggestion`'s `did you mean`; `detail.parameters` lists the tool's parameters
- `missing_argument`, `invalid_argument`, `invalid_usage` (exit 1): Fix the flag named in `message`; `gladoffice <command> --help` shows the flags
- `invalid_json` (exit 1): Re-serialize the ops file; check quoting when piping through `--ops -`
- `unknown_op` (exit 1): `detail.failures[].supported` and `did_you_mean`; `gladoffice guide <domain>` for the list
- `unknown_field` (exit 1): The op has no such field: `detail.failures[].field` and `did_you_mean`; `gladoffice guide <domain> <op>` lists its fields
- `op_rejected` (exit 1): `detail.failures[].usage` is the usage line; `gladoffice guide <domain> <op> --json` for the schema; fix that one op
- `unresolved_placeholder` (exit 1): `merge --on-missing error`: `detail.unresolved_placeholders[]` names each placeholder, where it is and its `cause`; add the keys to `--data` and rerun
- `target_not_found` (exit 1): `detail.failures[].available` lists the ids (and `did_you_mean`); otherwise `gladoffice <domain> read <file> --json` and retarget
- `out_of_range` (exit 1): `detail.failures[].valid_range` (or `detail.valid_range`); `read` shows the current count
- `sheet_not_found` (exit 1): `detail.sheets` has the tab names as in the file; use one verbatim
- `unsupported` (exit 1): Never possible here (a wrong file type, a route that does not exist): `detail.supported` lists what this command accepts; pick another route from a domain file's Which command table
- `file_open_in_app` (exit 1): The file is open in a GladOffice tab or the desktop app and nothing was written: edit that tab with the live tools (`detail.app`, `detail.pageId`, `detail.tabId`; see Files the user has open in [live.md](live.md)), or ask the user to close it and retry
- `live_refused` (exit 1): The app refused the call: `detail.app_code` is `invalid` (fix the input), `forbidden`, `busy` (wait), `stale` (re-read the tab) or `unsupported`
- `setup_failed` (exit 1): `gladoffice setup`: `detail.browsers` / `agents` / `skills` / `command` list every item; fix the ones with status `failed` (their `message` says why) and run setup again
- `file_not_found` (exit 2): Check the path (relative to the current directory); for `--ops`, `-` means stdin
- `invalid_file` (exit 2): The input is empty, cut off, not an Office package, or another kind than the tool reads (`detail.found`): use the tools for that kind, or tell the user the file is broken
- `newer_format` (exit 2): The file was made with a newer GladOffice (`detail.format`, `file_schema`, `app_schema`): tell the user to update GladOffice (and the CLI); never recreate or rewrite the file
- `output_exists` (exit 2): Another `--out`, or `--force` if the user asked to replace
- `outside_allowed_roots` (exit 2): Stay inside `GLADOFFICE_ALLOWED_ROOTS`; do not try another location
- `resource_limit` (exit 2): The package has too many or too large parts, an implausible compression ratio or an entry path that escapes the archive; `detail` names the entry and the limit. Do not retry; tell the user
- `stale` (exit 2): Another program or call changed or deleted the file after this one read it, and nothing was written: read the file again and repeat the edit on what it holds now
- `not_writable` (exit 2): The folder or drive of the output refuses the write: another `--out`, in a folder the user names
- `conversion_failed` (exit 3): The file could not be processed: retry once; if it fails again tell the user which file
- `restart_required` (exit 3): gladoffice was updated while the MCP server ran: tell the user to restart the MCP server (or the harness), then call again
- `unavailable` (exit 4): Not in this installation: `detail.needs` says what is missing (`browser`: a local Chrome, Chromium or Edge, see `detail.install_hint`; `app`: run it in the open tab with `live_tab_execute` when `detail.run_in` says so; `model`; `library:<name>`: use the user's own files). Tell the user what is missing; do not retry as is
- `live_unavailable` (exit 4): No GladOffice app runs, the user declined or the tab closed: `gladoffice live status`, then ask the user to open or allow it

A successful result may still carry `warnings[]` (`{code, message, suggestion?}`): `formulas_not_cached`, `manual_calculation` (`sheet apply` on a workbook that calculates manually), `op_warning` (a sheets op was adjusted), `cell_text_cut` (a text over 32,767 characters, the most a cell holds, was cut in the .xlsx: tell the user), `pictures_dropped` (`convert docx→md` / `docx→html`), `images_missing` (`design create`: a template image became a placeholder), `unresolved_placeholder` (`merge` left placeholders without a value in place), `signature_removed` (the file was digitally signed, and your change ended the signature: tell the user), `track_changes_on` (`docs apply`: the document records changes, but your edits went in untracked: use `--track` for such a document, or tell the user), `open_in_app_unsaved` (the file is open in GladOffice with unsaved changes: read the tab instead), `open_check_unanswered` (a GladOffice tab did not say in time whether it has the written file open: ask the user, as saving an older open copy would replace your change), `edited_meanwhile` (over MCP: a parallel call edited the file while this one waited, so block, row or slide numbers may have moved: read it again and check), `open_in_office` (a lock file says the written file is open in Word, Excel, PowerPoint or LibreOffice: ask the user to close it there without saving), `value_reset` (a .glad held a value the reader reset to its default: `design check` names each; fix the field), `newer_minor` (a .glad made by a newer GladOffice: it is read-only, write any result to another path), `save_cut_off` (a package folder whose last save was cut short: pages or sheets may be missing), `subtitle_losses` (what the new subtitle format cannot hold), `raised_text_flattened` (`convert docx→md` lost superscript or subscript: 10² reads 102), `recording_not_in_pptx` and `slide_timeline_as_clicks` (what a .pptx does not keep of a recorded talk or a timed slide). Read them, report what matters, do not retry.

## Stability

- `api` (an integer, 2 here) is the contract version, apart from the package version. Read it with `gladoffice --version --json` (`{ status, version, api, features }`), `gladoffice guide` (its first line; `detail.api` / `detail.features` with `--json`) or the MCP `initialize` answer (`capabilities.experimental.gladoffice`). `features` says what this installation has: `svg`, `model3d`, `video`, `browser` (a local Chrome was found), `libraries.templates` / `pictures` / `music` / `styles` / `svgAssets` and `addons`.
- From Alpha on changes are additive, and a renamed name keeps working as an alias with a `deprecated` warning for at least one release. A breaking change comes only with an `api` bump and a "Breaking" line in the package's CHANGELOG.
- Inputs are closed (an unknown parameter, option, op or field is refused); outputs are open: ignore result fields, warning, issue and error codes you do not know. Rely on `detail.failures`, `batch`, `retry`, `issues`, `counts`, `created`, `aliased`, `truncated` / `next`, `needs` / `install_hint` / `run_in` and `output_path`; other `detail` fields are informative.
