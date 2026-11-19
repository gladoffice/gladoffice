<!-- SPDX-License-Identifier: Apache-2.0 -->

# Changelog

## Unreleased

### Breaking

- Warning and issue codes are snake_case with one name per meaning: `design check` on a video says `video_time`, `video_clip`, `video_audio`, `video_caption`, `video_caption_fast`, `video_silent` and `motion_<check>` (`motion_end_hold`; were `video-*` and `motion-*`); `formula_errors` is `formula_error`; `images_dropped` is `pictures_dropped`; the docs and sheet checks' `placeholder_left` is `unresolved_placeholder`, as `merge` says.
- The docs content ops are named in camelCase like the block ops (`insertContent`, `defineStyle`, `addComment`, …); answers and the guide use these names. The snake_case names stay accepted.
- Every domain refuses an op field it does not take with the failure code `unknown_field`, `field` and `did_you_mean` (text dropped such fields; sheets, slides, svg, image, audio, music, pdf and model3d answered `op_rejected`). The message reads `unknown field "colour" (did you mean "color"?); fields: …` in every domain.

### Added

- Op aliases in every `*_apply`, `create_pptx` ops and the app's own apply (`live_tab_execute`): the other casing of an op name (`set_cell` / `setCell`), pdf names without `pdf_`, alias names and field aliases. An answer whose batch used one lists it in `detail.aliased: [{ index, sent, op }]`. First aliases: slides `removeElement`, `removeSlide`, `removePage`; design `deleteElement`, `deleteSlide`, `deletePage`, `removeSlide`; docs `nodeType` `heading`, `paragraph`, `listItem`; docs `firstLineIndent` / `indentFirstLine` in both `setParagraphFormat` and `defineStyle`; image `setLayer.hidden`; design `setMediaClip.mute`; audio `gain.gainDb`.
- The warning `opacity_scale` when image `setLayer.opacity` (a percent) is between 0 and 1.

### Deprecated

### Fixed

- The guide no longer reads the word "in" as inches in a field's description (`transpose.steps` printed `n(-28..28 in)`).
