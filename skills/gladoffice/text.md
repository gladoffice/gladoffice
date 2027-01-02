<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->

# Plain text files (`text`)

Part of the gladoffice skill: read [SKILL.md](SKILL.md) first for the loop, `guide` and the path rules.

The domain: `text` (any plain text file).

## Commands

- `gladoffice text read <file> [--range a-b] [--max-lines n]` / `gladoffice text apply <file> --ops <file> [--dry-run] [--out <path>]`: Any plain text file as numbered lines (1-based) with its line ending, BOM and final newline; edit with `replaceLines`, `insert`, `replaceText` (exact or `regex: true`; unique unless `all`) and `applyDiff` (a unified diff). The file keeps its line ending and BOM. For all lines or `from`..`to`: `changeCase` (`case`: upper, lower, title, sentence), `sortLines` (`descending`; numbers by value), `removeDuplicateLines`, `removeEmptyLines`, `trimLines`; `language` (default en) sets the rules of case and order. `text read --json` has the whole file's words, characters, sentences, paragraphs and `readingSeconds` in `detail.counts`

## Which command

| Task                                        | Command path                                                                           | Not for                                              |
| ------------------------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Edit a source, Markdown, CSV or config file | `text read` → `text apply --ops` (`applyDiff` for several hunks) → `text read --range` | Office files (they are zipped XML: use their domain) |

## Behaviour to know

- **Text (`text`)**: line numbers are 1-based and live within a batch; `replaceText` must match exactly once unless `all: true`, and with `regex: true` its `find` is a JavaScript regular expression (`^`/`$` per line; `$1`, `$<name>` in `replace`); `applyDiff` takes a unified diff of that one file, relocates a hunk to the nearest exact match of its context and refuses one that matches nowhere. Binary and UTF-16 files are refused.
- `gladoffice text list <folder> [--path <sub/folder>]` lists one level of a project folder as Code & Text's tree shows it (folders first, `.git` and `node_modules` hidden, at most 2,000 entries).

## Before you say "done"

Three lines per artifact, every time:

| Artifact  | 1. Check                                         | 2. Re-read                                   | 3. Report |
| --------- | ------------------------------------------------ | -------------------------------------------- | --------- |
| Text file | (the tool you would run anyway: tests, a linter) | `text read file --range a-b` around the edit | The path  |

## Example

A one-line fix in a source file:

```
echo '[{"op":"replaceText","find":"retries = 3","replace":"retries = 5"}]' | gladoffice text apply config.toml --ops - --json
```
