// SPDX-License-Identifier: Apache-2.0
export type * from './types'
export type * from './agent'
export type { ExportSettings, ExportOptionGroup, VideoQuality } from './export-settings'
// the agent RPC's code is imported from '@gladoffice/platform/agent-rpc' by the shell and the
// editor frame, so a page editor's first open (a viewer, Audio, Image) does not carry it
export type {
  AgentRpcMethod,
  AgentRpcRequest,
  AgentRpcResponse,
  AgentRpcProgress,
  AgentRpcClient,
  AgentRpcClientOptions,
  AgentRpcServer,
  AgentRpcServerOptions,
} from './agent-rpc'
export { IndexedDbStorage } from './storage'
export { createPlatform, copyOfficeFile, SavePersistenceError } from './platform'
export type { PlatformOptions } from './platform'
export {
  PlatformError,
  PlatformCancelledError,
  UnsupportedCapabilityError,
  BrowserLimitError,
  isBrowserLimit,
  EditorNotReadyError,
  isEditorNotReady,
  isPlatformCancellation,
} from './errors'
export type { PlatformErrorCode } from './errors'
export { mimeTypeForName } from './browser'
export {
  appCommand,
  desktopBridgeChannel,
  isTauri,
  onDesktopOpen,
  onUpdateStatus,
  windowCommand,
} from './tauri'
export type { AppCommand, DesktopBridgeChannel, WindowCommand } from './tauri'
import { createPlatform } from './platform'
import { isTauri, isTauriFrame, tauriFrameOptions, tauriPlatformOptions } from './tauri'
export const platform = createPlatform(
  isTauri() ? tauriPlatformOptions() : isTauriFrame() ? tauriFrameOptions() : {},
)
export {
  decodeText,
  decodeTextAs,
  encodeText,
  isTextFile,
  isUnicodeEncoding,
  LEGACY_ENCODING_BY_LANG,
  TEXT_ENCODING_LABELS,
  TEXT_ENCODINGS,
} from './text'
export type { DecodedText, LegacyEncodingName, TextEncodingName, UnicodeEncodingName } from './text'
