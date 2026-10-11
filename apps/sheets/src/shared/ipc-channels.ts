/// Cap on journaled cell edits (and recalculated formula cached values) in one
/// save request. Bulk actions — pasting, sorting, or moving a large range —
/// journal every affected cell, so this allows one bulk action over an entire
/// very large sheet; past that the bottleneck is memory.
export const MAX_SAVE_EDITS = 10_000_000

/// Upper bound on one CSV export's serialized text (shared by the zod schema
/// and the preload validator, like MAX_SAVE_EDITS above).
export const MAX_CSV_EXPORT_CHARS = 64_000_000

/// AI create_document caps (shared by the zod schema and the preload
/// validator). xlsx/csv content carries a worksheet's serialized CSV and is
/// bounded by MAX_CSV_EXPORT_CHARS instead; docx/pdf/md content is
/// AI-authored HTML/Markdown and mirrors the docs/pdf apps' 2M cap.
export const MAX_CREATE_DOCUMENT_TITLE_CHARS = 200
export const MAX_CREATE_DOCUMENT_CONTENT_CHARS = 2_000_000

/// VML shape id of a header/footer picture slot: left/center/right ×
/// header/footer, with an EVEN or FIRST suffix for the page variants.
export const HEADER_FOOTER_PICTURE_POSITION = /^[LCR][HF](EVEN|FIRST)?$/
