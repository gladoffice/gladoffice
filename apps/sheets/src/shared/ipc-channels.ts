// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// Cap on journaled cell edits (and recalculated formula cached values) in one
/// save request. Bulk actions — pasting, sorting, or moving a large range —
/// journal every affected cell, so this allows one bulk action over an entire
/// very large sheet; past that the bottleneck is memory.
export const MAX_SAVE_EDITS = 10_000_000

/// Upper bound on one CSV export's serialized text.
export const MAX_CSV_EXPORT_CHARS = 64_000_000

/// VML shape id of a header/footer picture slot: left/center/right ×
/// header/footer, with an EVEN or FIRST suffix for the page variants.
export const HEADER_FOOTER_PICTURE_POSITION = /^[LCR][HF](EVEN|FIRST)?$/
