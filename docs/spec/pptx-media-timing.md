<!-- SPDX-License-Identifier: Apache-2.0 -->

# PowerPoint media loop and autoplay timing

Task 4 extends `packages/pptx-artboard`. Where a new `p:timing` goes is the engine's rule for
every changed slide (`slideInOrder` in `packages/pptx-engine/src/glad/slide-order.ts`).

## Model and XML mapping

- `MediaElement.loop === true` maps to `repeatCount="indefinite"` on the
  `p:cTn` child of the clip's `p:video/p:cMediaNode` or
  `p:audio/p:cMediaNode`. Its sibling `p:tgtEl/p:spTgt` identifies the shape.
  The repeat attribute does not belong on `p:cMediaNode` itself.
- Autoplay already uses the model's `play` animation with `trigger: 'auto'`;
  there is no separate autoplay field. Reuse the engine's main-sequence media
  command: `p:par/p:cTn` has `presetClass="mediacall"`, `presetID="2"`, and
  `nodeType="afterEffect"` for the first automatic effect (`withEffect` when
  joining another automatic effect). It contains `p:cmd cmd="playFrom(0.0)"`.
  Import keeps it as a `play` animation with `trigger: 'auto'`.
- Loop and playback trigger are independent. A looping clip without an animation
  gets a media timeline node whose start condition is indefinite; writing loop
  must not manufacture an autoplay command. Click-triggered play stays on click.
- A new media node lives beside the main sequence inside the timing root's
  `p:childTnLst`. Allocate its `p:cTn` ID above existing time-node IDs when
  possible, or reuse an unoccupied unsigned integer if the maximum is exhausted.
- Timing patches target only the matching media node and preserve unrelated
  animation XML. Preserve loop metadata around main-sequence rewrites, including
  when the engine rebuilds an unfamiliar timing root from scratch. This also
  covers looping clips without any animation. Retain the complete original media
  node, including volume and end conditions, and allocate fresh timing IDs if a
  rebuilt tree requires restoring it. Restore only surviving shape targets.
- Export writes a clip's `volume` (0 to 1) as the new node's `vol` (100,000 = 100 %;
  a clip without a volume keeps 80,000, and is read back without one; any other `vol` is
  read as the clip's volume), and a clip with a volume but no loop gets a node
  without `repeatCount` (Background music, editors.md). Acceptance: `a clip's volume
exports as its media node's vol`.
- Import reads only `repeatCount="indefinite"` as the boolean loop option.
  Token and integer attribute values accept XML Schema whitespace normalization
  for surrounding whitespace on tokens and shape IDs.
  Finite repeat counts, repeat duration, volume, trimming, and bookmarks are not
  added to the model by this task. Untouched imported parts remain unchanged.
- A slide without timing gets its new `p:timing` in schema order: after `</p:cSld>`,
  `p:clrMapOvr` and the transition (bare or in its `mc:AlternateContent` wrapper),
  before a slide-level `p:extLst`. `p:cSld` ends with its own `p:extLst` on most
  PowerPoint slides (`p14:creationId`), and a bodySuffix starts inside `p:spTree`, so
  neither the first nor the last `p:extLst` is an anchor.
- Saving an unchanged page must bypass timing writes. Edited and newly inserted
  media use the same timing helpers as export.

## Authoritative structure

The repository's ECMA/ISO schema at
`tools/ooxml-validate/schemas/pml.xsd` defines `CT_TLCommonMediaNodeData` as
`cTn` followed by `tgtEl`; `repeatCount`, `nodeType`, and `presetClass` are
attributes of `CT_TLCommonTimeNodeData`. See Microsoft's
[CommonMediaNode reference](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.presentation.commonmedianode)
and [CommonTimeNode.RepeatCount reference](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.presentation.commontimenode.repeatcount).

## Acceptance

- `a looping, autoplaying video keeps both through PowerPoint`
- `a looping, autoplaying audio clip keeps both through PowerPoint`
- `loop without autoplay does not add a play command`
- `media timing does not disturb entrance animations on the same slide`
- `loop options are scoped to the matching media shape`
- `loop timing reads independently authored PowerPoint XML`
- `an untouched media slide saves every original part byte-identically`
- `editing loop and autoplay saves the new settings and keeps other animations`
- `loop timing survives an unrelated edit when the clip has no animation`
- `loop timing patches preserve unrelated timing bytes and use unique IDs`
- `media timing accepts schema-normalized token and integer attributes`
- `a new timing lands after the transition and before the slide extLst, not in p:cSld`
- `a looping video and a fade animation added to a PowerPoint slide save schema-valid`
- `a timing rebuild keeps loops from a whitespace-normalized root`
- `fallback timing rebuilds preserve complete media node settings`
- `timing rebuilds do not restore removed or orphaned media targets`
- `autoplay imports equivalent token and quote spellings without rewriting source bytes`
- `media timing ignores commented-out nodes`
- `restored media nodes remap their local timing references`
- `new media timing is a slide sibling of transition extensions`
- `new timing IDs remain within the unsigned integer range`
- `editing loop or autoplay preserves original media volume and mute settings`
- `removing or replacing media with padded targets leaves no dangling timing references`

The focused tests build their decks in memory. Schema validation runs when the
repository validator's `xmllint` dependency is available; desktop PowerPoint
playback remains a manual interoperability check.
