// SPDX-License-Identifier: Apache-2.0
/**
 * Browser bridge protocol v1 (docs/spec/browser-bridge.md). Browser-safe: no Node
 * modules, no framework. Endpoint discovery on disk is in `@gladoffice/bridge-protocol/node`.
 */
export * from './constants'
export * from './messages'
export * from './agent-messages'
export * from './local-agents'
export * from './framing'
export * from './chunks'
export * from './page'
