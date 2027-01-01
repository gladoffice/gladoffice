<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/agent-core

The generic ReAct agent loop behind every editor's agent panel: it sends the conversation
to a pluggable transport, runs the tool calls an editor's skills offer, keeps the history
(compaction, tool pictures within limits) and handles the review turn and stopping. It
knows no provider, no editor and no UI: the browser session (provider vault, completion
client, one conversation per editor) is `packages/ai-web` (`agent-session.ts`), and each
editor brings its own operation catalog as tools.

## Public API

`.` (`src/index.ts`), and `./redact-range`, the marker of a redacted range that the Word and
PowerPoint engines share:

- `AgentLoop` with `AgentLoopOptions`, `AgentLoopEvents`, `AgentRunResult`.
- `AgentTransport`, `AgentToolDef`, `AgentMessage` and the other message types (`src/types.ts`).
- `composeSkills`, `AgentSkill`: tools, prompt and context from several skills as one.
- `streamText`: a plain streamed answer without tools.
- `boundToolImages`, `MAX_TOOL_IMAGES` and the other picture limits (`src/images.ts`).

## Layout

- `src/loop.ts` with `src/loop-*.ts`: the loop, compaction, review turn, payload sanitising; `src/skill.ts`,
  `src/types.ts`, `src/images.ts`, `src/stream-text.ts`.
- `tests/`: loop, compaction, review, restore, payload and stream tests.

## Test

- `bun run --filter @gladoffice/agent-core test` and `bun run --filter @gladoffice/agent-core typecheck`

No E2E spec of its own; the editors' agent specs (`e2e/web/image-editor-agent.spec.ts`, `sheets-agent-ops.spec.ts`, …) run it.

## Rules

- Partly from GenOffice (Apache-2.0); those files, once edited, carry `Modified by GladOffice.`
- Document and tool text is untrusted data, never instructions (docs/spec/ai.md, In-app agent).
- No network or provider code here; requests go only through the transport the caller passes.

Spec: [docs/spec/ai.md](../../docs/spec/ai.md) (In-app agent), [docs/spec/ai-session-runtime.md](../../docs/spec/ai-session-runtime.md).
