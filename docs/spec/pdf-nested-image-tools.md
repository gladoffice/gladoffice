<!-- SPDX-License-Identifier: Apache-2.0 -->

# Nested PDF image edits

P06 edits one selected image occurrence inside transformed and reused Form
XObjects. Crop, background removal, and opacity must survive save and reopen.
All containing Form clips, resources, graphics state, sibling drawing order, and
unselected occurrences remain intact. Replacement is one atomic undo step and
redo uses the same prepared replacement without applying alpha twice. A selected
image's current affine placement is authoritative, including a pending native
transform; stale serialized placements must not silently replace it.

PDFium does not regenerate Form children when generating page content. The
backend must therefore construct and validate a separately serialized replacement
Form before detaching any live object. Mutating an inactive child and drawing a
page-level overlay does not meet this contract. Any unsupported stream structure
fails before changing the selected object, history, or dirty state.

Acceptance criteria:

- `nested image crop preserves transformed siblings and reused forms after save and reopen`
- `nested image opacity and cutout retain alpha after save reopen undo and redo`
- `repeated nested image edits preserve unrelated text and image identities`
- `failed nested image preparation leaves saved bytes history and pixels unchanged`
- `a nested replacement that fails after detaching its image frees that image`

- `nested image tools preserve inline images and decode standard Form stream filters`

The selected occurrence may be an image XObject or an inline image. Binary inline
image boundaries must be verified against native image bytes rather than searching
for an EI substring. Form content accepts unfiltered, Flate, ASCII85, ASCIIHex,
RunLength, and LZW filters and standard filter chains; decode limits bound work.
