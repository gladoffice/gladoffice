<!-- SPDX-License-Identifier: Apache-2.0 -->

# Subtitle files (`subtitles`)

Part of the gladoffice skill: read [SKILL.md](SKILL.md) first for the loop, `guide` and the path rules.

The domain: `subtitles` (.srt, .vtt, .ass, .ssa, .sbv, .ttml, .lrc).

## Commands

- `gladoffice subtitles read <file> [--from id] [--count n]` / `gladoffice subtitles apply <file> --ops <file> [--dry-run] [--out <path>]` / `gladoffice subtitles check <file>`: cues with ids and times in seconds; ops for text (`setCue`, `addCue`, `deleteCues`, `splitCue`, `mergeCues`, `sortCues`, `replaceText`) and timing (`shift`, `stretch`, `sync`)

## Which command

| Task                                   | Command path                                                                            | Not for                                         |
| -------------------------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Subtitles start too early or drift     | `subtitles read` → `subtitles apply --ops` (`shift`, or `sync` with two cues) → `check` | Captions inside a video design (`design apply`) |
| Another format, nothing else to change | `convert film.srt --to ass`                                                             |                                                 |

## Behaviour to know

- **Subtitles (`subtitles`)**: text is in the file's own markup (`<i>` in SRT, `{\i1}` in ASS); styles, notes and positions no op touches stay byte for byte. Ids count from 1 again once the file is written, so read it again before the next batch. A warning `subtitle_losses` names what the `--out` format cannot hold: tell the user.

## Before you say "done"

Three lines per artifact, every time:

| Artifact      | 1. Check               | 2. Re-read                      | 3. Report                          |
| ------------- | ---------------------- | ------------------------------- | ---------------------------------- |
| Subtitle file | `subtitles check file` | `subtitles read file --from id` | The path, the findings, the losses |

## Example

Everything from cue 12 on comes 1.5 seconds sooner:

```
echo '[{"op":"shift","seconds":-1.5,"from":12}]' | gladoffice subtitles apply film.srt --ops - --json
```
