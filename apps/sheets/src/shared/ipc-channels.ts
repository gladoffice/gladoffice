// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// Upper bound on one CSV export's serialized text.
export const MAX_CSV_EXPORT_CHARS = 64_000_000

/// VML shape id of a header/footer picture slot: left/center/right ×
/// header/footer, with an EVEN or FIRST suffix for the page variants.
export const HEADER_FOOTER_PICTURE_POSITION = /^[LCR][HF](EVEN|FIRST)?$/
