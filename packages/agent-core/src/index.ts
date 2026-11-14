// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
export type {
  AgentImage,
  AgentMessage,
  AgentPhase,
  AgentStreamCallbacks,
  AgentStreamHandle,
  AgentStreamRequest,
  AgentToolCall,
  AgentToolDef,
  AgentToolResult,
  AgentTransport,
  ToolDisplay,
  ToolExecution,
} from './types'
export {
  IMAGE_DROPPED_NOTE,
  MAX_HISTORY_IMAGES,
  MAX_TOOL_IMAGES,
  MAX_TOOL_IMAGE_BASE64,
  MAX_TOOL_IMAGES_BASE64,
  TOOL_IMAGE_MIMES,
  boundToolImages,
  imagesLeftOut,
} from './images'
export { composeSkills } from './skill'
export type { AgentSkill, ExecutedToolCall } from './skill'
export {
  AgentLoop,
  COMPLETED_VIA_TOOLS_TEXT,
  DEFAULT_MAX_TURNS,
  FAILED_NOTE,
  REVIEW_CLOSING_NOTE,
  REVIEW_PREFIX,
  STOPPED_NOTE,
  TOOL_ABORTED_OUTPUT,
  isCompactionSummary,
  invalidArgumentFields,
  missingRequiredFields,
  runtimePreamble,
  sanitizeAgentPayload,
} from './loop'
export type {
  AgentLoopEvents,
  AgentLoopOptions,
  AgentReviewTurn,
  AgentRunResult,
  CompactionOptions,
  ToolExecutedEvent,
} from './loop'
export { streamText } from './stream-text'
export type { StreamTextOptions, StreamTextOutcome } from './stream-text'
