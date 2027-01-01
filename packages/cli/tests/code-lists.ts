// SPDX-License-Identifier: Apache-2.0
// Every module's warning and issue code list (docs/spec/agent-connector.md, Op names and
// compatibility), for issue-codes.test.ts and the contract snapshot (api-contract.ts).
import { AUDIO_WARNING_CODES } from '../src/commands/audio-run'
import { CONTENT_WARNING_CODES } from '../src/commands/content-run'
import { CONVERT_BATCH_WARNING_CODES } from '../src/commands/convert-batch'
import { CONVERT_WARNING_CODES } from '../src/commands/convert-run'
import { ARGS_WARNING_CODES } from '../src/args'
import { CREATE_WARNING_CODES } from '../src/commands/create-run'
import { DESIGN_RUN_CODES, MEDIA_ISSUE_CODES } from '../src/commands/design-run'
import { DOCS_WARNING_CODES } from '../src/commands/docs-run'
import { LIVE_WARNING_CODES } from '../src/commands/live'
import { MCP_INSTALL_WARNING_CODES } from '../src/commands/mcp'
import { MERGE_WARNING_CODES } from '../src/commands/merge-run'
import { MUSIC_WARNING_CODES } from '../src/commands/music-run'
import { SHEET_WARNING_CODES } from '../src/commands/sheet-run'
import { SKILL_WARNING_CODES } from '../src/commands/skill'
import { SVG_WARNING_CODES } from '../src/commands/svg-run'
import { DESIGN_EXPORTS_WARNING_CODES } from '../src/exports/design'
import { OFFICE_EXPORT_WARNING_CODES } from '../src/exports/office'
import { AUDIO_CHECKS } from '../src/formats/audio'
import { DESIGN_SCHEMA_CODES, GLAD_READ_CODES } from '../src/formats/design'
import { DESIGN_EXPORT_WARNING_CODES } from '../src/formats/design-export'
import { DESIGN_FONT_WARNING_CODES } from '../src/formats/design-fonts'
import { DESIGN_RENDER_WARNING_CODES } from '../src/formats/design-render'
import { VIDEO_ISSUE_CODES } from '../src/formats/design-video'
import { DOCS_CHECKS } from '../src/formats/docx-check'
import { IMAGE_FILE_WARNING_CODES } from '../src/formats/image-file'
import { MARKDOWN_WARNING_CODES } from '../src/formats/markdown'
import { MUSIC_CHECKS } from '../src/formats/music'
import { SVG_MEDIA_WARNING_CODES } from '../src/formats/svg-media'
import { SUBTITLE_CHECKS, SUBTITLE_WARNING_CODES } from '../src/formats/subtitles'
import { RECIPE_WARNING_CODES } from '../src/formats/recipe'
import { VIEWER_CONVERT_WARNING_CODES } from '../src/formats/viewer-convert'
import { SHEET_CHECKS } from '../src/formats/xlsx-check'
import { XLSX_WRITE_WARNING_CODES } from '../src/formats/xlsx-write'
import { MCP_WARNING_CODES } from '../src/mcp/run'
import { OPEN_FILE_WARNING_CODES } from '../src/open-files'
import { SETUP_WARNING_CODES } from '../src/setup'
import { SCENE_CHECK_CODES } from '../src/formats/scene'
import { CSV_WARNING_CODES } from '../src/formats/csv'
import { FONT_EMBED_WARNING_CODES } from '../src/formats/font-embed'
import { DOC_INFO_WARNING_CODES } from '../src/formats/doc-info'
import { PDF_APPLY_WARNING_CODES, PDF_CONVERT_WARNING_CODES } from '../src/formats/pdf'

/** The codes a check reports as `detail.issues[].code`, by list. */
export const ISSUE_CODE_LISTS: Record<string, readonly string[]> = {
  AUDIO_CHECKS,
  DESIGN_SCHEMA_CODES,
  GLAD_READ_CODES,
  VIDEO_ISSUE_CODES,
  MEDIA_ISSUE_CODES,
  DOCS_CHECKS,
  MUSIC_CHECKS,
  SHEET_CHECKS,
  SUBTITLE_CHECKS,
  SCENE_CHECK_CODES,
}

/** The codes a result carries as `warnings[].code`, by list (`parse` there is a file that does not read). */
export const WARNING_CODE_LISTS: Record<string, readonly string[]> = {
  ARGS_WARNING_CODES,
  AUDIO_WARNING_CODES,
  CONTENT_WARNING_CODES,
  CONVERT_BATCH_WARNING_CODES,
  CONVERT_WARNING_CODES,
  FONT_EMBED_WARNING_CODES,
  DOC_INFO_WARNING_CODES,
  CREATE_WARNING_CODES,
  DESIGN_RUN_CODES,
  GLAD_READ_CODES,
  DOCS_WARNING_CODES,
  LIVE_WARNING_CODES,
  MCP_INSTALL_WARNING_CODES,
  MERGE_WARNING_CODES,
  RECIPE_WARNING_CODES,
  MCP_WARNING_CODES,
  MUSIC_WARNING_CODES,
  SHEET_WARNING_CODES,
  SKILL_WARNING_CODES,
  SUBTITLE_WARNING_CODES,
  SVG_WARNING_CODES,
  DESIGN_EXPORTS_WARNING_CODES,
  OFFICE_EXPORT_WARNING_CODES,
  DESIGN_EXPORT_WARNING_CODES,
  DESIGN_FONT_WARNING_CODES,
  DESIGN_RENDER_WARNING_CODES,
  IMAGE_FILE_WARNING_CODES,
  CSV_WARNING_CODES,
  MARKDOWN_WARNING_CODES,
  SVG_MEDIA_WARNING_CODES,
  VIEWER_CONVERT_WARNING_CODES,
  XLSX_WRITE_WARNING_CODES,
  OPEN_FILE_WARNING_CODES,
  PDF_CONVERT_WARNING_CODES,
  PDF_APPLY_WARNING_CODES,
  SETUP_WARNING_CODES,
}
