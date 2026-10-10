// SPDX-License-Identifier: Apache-2.0
export type * from './types'
export type * from './agent'
export {
  createAgentRpcClient,
  createAgentRpcServer,
  createDirectAgentSurface,
  isAgentRpcRequest,
  isAgentRpcResponse,
} from './agent-rpc'
export type {
  AgentRpcMethods,
  AgentRpcMethod,
  AgentRpcRequest,
  AgentRpcResponse,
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
  isPlatformCancellation,
  unsupportedCapability,
} from './errors'
export { mimeTypeForName } from './browser'
export { isTauri, onDesktopOpen } from './tauri'
import { createPlatform } from './platform'
import { isTauri, tauriPlatformOptions } from './tauri'
export const platform = createPlatform(isTauri() ? tauriPlatformOptions() : {})
export { decodeText, encodeText, isTextFile } from './text'
export type { DecodedText, TextEncodingName } from './text'
