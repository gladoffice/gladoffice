// SPDX-License-Identifier: Apache-2.0
export type * from './types'
export type * from './agent'
export type { FrontSignal } from './front'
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
export {
  createPlatform,
  copyOfficeFile,
  questionsOf,
  sameFileContent,
  SavePersistenceError,
  setDialogHost,
} from './platform'
export type { PlatformOptions } from './platform'
export { cloudHandle, setCloudHost } from './cloud-handle'
export type { CloudHost } from './cloud-handle'
export { setSiteSend, siteHandle } from './site-handle'
export type { SiteSend } from './site-handle'
export {
  PlatformError,
  PlatformCancelledError,
  UnsupportedCapabilityError,
  BrowserLimitError,
  isBrowserLimit,
  EditorNotReadyError,
  isEditorNotReady,
  SaveRefusedError,
  isSaveRefused,
  isChangedOnDisk,
  isPlatformCancellation,
} from './errors'
export type { PlatformErrorCode } from './errors'
export { mimeTypeForName } from './browser'
export {
  appCommand,
  isDesktopApp,
  isDesktopFrame,
  onDesktopOpen,
  onOfflineStatus,
  onQuickBarOpenRecent,
  onUpdateStatus,
  onWindowCloseRequested,
  onWindowMaximized,
  windowCommand,
} from './desktop'
export type { AppCommand, WindowCommand } from './desktop'
export type { DesktopBridgeChannel } from './desktop-network'
import { cloudRecords } from './cloud-handle'
import { CLOUD_STORAGE } from './cloud-build'
import { siteRecords } from './site-handle'
import { keepWhenStored, persistentStorageRequest } from './mobile'
import { createPlatform } from './platform'
import { IndexedDbStorage } from './storage'
import {
  desktopFrameOptions,
  desktopPlatformOptions,
  isDesktopApp,
  isDesktopFrame,
} from './desktop'
/** the browser's own; the sites' records are nearest to it, as `cloudRecords` reads a handle in each */
const browserStorage = () => {
  const own = siteRecords(new IndexedDbStorage())
  return CLOUD_STORAGE ? cloudRecords(own) : own
}
// the web asks to keep its data the first time it stores the user's (mobile.md, Keep local copies)
export const platform = createPlatform(
  isDesktopApp()
    ? desktopPlatformOptions()
    : isDesktopFrame()
      ? desktopFrameOptions()
      : {
          storage: keepWhenStored(browserStorage(), persistentStorageRequest()),
        },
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
