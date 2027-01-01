<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/bridge-protocol

The browser bridge protocol v1, shared by the web app's page side (`apps/web`), the
browser extension (`apps/extension`) and the CLI (`packages/cli`): message types and
validators, NDJSON and native-messaging framing, chunking of large messages, page
envelopes, and (Node only) endpoint discovery. Framework-free, no dependencies. It holds
no transport and no tools: those live in the three users above.

## Public API

- `.` (browser-safe; also Node): `PROTOCOL_VERSION`, `MAX_MESSAGE_BYTES`, `NATIVE_HOST_NAME`
  and other constants; `BridgeMessage` and one interface per message type; `message()`,
  `parseMessage`, `parseMessageText`, `serializeMessage`, `replyToInvalid`; `encodeLine`,
  `createLineDecoder`, `encodeNativeFrame`, `createNativeFrameDecoder`; `chunkMessage`,
  `createReassembler`; `pageEnvelope`, `readPageEvent`; the agent host messages
  (`agentMessageProblem`, `pinAgentLine`, which pins a page's agent line to the host's MCP
  server and folder: docs/spec/ai-acp.md, Pinned lines).
- `./local-agents`: the local agents the app knows and the settings that allow them
  (docs/spec/ai-acp.md, Agents).
- `./node` (Node only): `endpointDirectory`, `ensureEndpointDirectory`, `endpointAddress`,
  `writeEndpointManifest`, `removeEndpoint`, `listEndpoints`, `packagedEndpointDirectories` (the Store app's redirected copies on Windows), `pickEndpoint`, `isProcessAlive`.

## Layout

- `src/constants.ts`, `src/messages.ts`: limits, message shapes, parsing and serializing.
- `src/framing.ts`, `src/chunks.ts`: line and native frames, chunking and reassembly.
- `src/page.ts`: the page-to-extension envelope. `src/node.ts`: endpoint manifests on disk.
- `tests/`: one test file per module, plus `boundary.test.ts` (the main entry imports no Node module).

## Test

- `bun run --filter @gladoffice/bridge-protocol test` and `bun run --filter @gladoffice/bridge-protocol typecheck`

E2E: `e2e/web/page-bridge.spec.ts` and `e2e/web/browser-bridge.spec.ts`.

## Rules

- The main entry stays browser-safe: Node modules only in `src/node.ts`.

Spec: [docs/spec/browser-bridge.md](../../docs/spec/browser-bridge.md) (Protocol v1;
Shared package `@gladoffice/bridge-protocol`).
