<!-- SPDX-License-Identifier: Apache-2.0 -->

# Retired hosted provider and desktop provider package

GladOffice talks only to the user's own provider, directly from the browser
(`packages/ai-web`: `types.ts` lists the providers, `client.ts` and
`provider-stream.ts` make the requests). There is no hosted provider and no
compatibility slot for one: GladOffice was never released with it.

- `exposes only direct BYOK providers`: the provider list is Anthropic, OpenAI,
  Gemini and a custom OpenAI-compatible endpoint.
- `rejects a retired hosted provider even when an old saved setting includes a key`.

## Removed packages (2026-10-11)

`packages/ai-provider` (GenOffice's multi-provider desktop client: protocols,
registry, streaming, watchdog, media and search catalogs, the Codex app-server
bridge) was reached only by its own tests and by the Electron AI bridge. The bridge
chain went with it: `createLegacyAiBridge` and its spreading into the Docs and
Sheets `window.api`, `createDocsTransport`, agent-core's Electron IPC transport,
and the AI members of the Docs and Sheets `DesktopApi` interfaces.
