<!-- SPDX-License-Identifier: Apache-2.0 -->

# Retired hosted-provider source cleanup

The production web build already routes metadata through `web-browser.ts` and the
shared BYOK transport. This cleanup removes unused hosted-provider source surface;
it does not assert that the production app previously contacted the retired host.

- `catalogs and the registry list only direct providers`: chat, media and search
  catalogs, the adapter registry and fresh settings carry no entry for the removed
  hosted provider. GladOffice was never released with it, so no identifier, settings
  slot or compatibility flag is kept for old settings (removed 2026-10-11).
- `fresh settings require explicit usable provider configuration`: chat defaults to
  OpenAI with an empty key and media to unconfigured OpenAI/Gemini. Settings carry no
  search backend. No defaults activate keyless search or media tools.
- `unknown selections never choose another provider`: active provider helpers return
  null when the selected provider is unusable or unknown, including when a different
  provider has a saved usable key.
- `stored settings keep only known providers`: settings resolution and the settings
  guard drop chat provider entries whose id is not in the catalog, so credentials stored
  for a provider GladOffice does not know are not kept.
- `unknown providers fail without fetching`: chat and stream calls with an unknown
  provider id throw before any request.
- `direct protocols never construct hosted attribution`: no proxy URL constants or
  attribution helper exist. Preserve unrelated OpenCode session headers.

Tests use mocked fetch and fake keys only. Actual provider CORS and live endpoint
availability remain owner verification; no keys, runtime requests or model-catalog
refresh are required for this source cleanup.

## Removed desktop-only modules (2026-10-10)

The search-backend settings (`search-settings.ts`, the `search` settings block and
its catalog) and the direct media protocols (`media-protocols.ts`: image generation,
media analysis and the media credential test) had no caller outside their own tests:
the Electron main process that used them is gone, and the browser build substitutes
`web-browser.ts`, whose media and search catalogs are empty. They were deleted with
their tests. The media settings catalog in `media.ts` stays because settings
resolution reads it. The media availability predicates had no caller and were
deleted with the hosted-provider identifier on 2026-10-11.
