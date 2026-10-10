<!-- SPDX-License-Identifier: Apache-2.0 -->

# Retired hosted-provider source cleanup

The production web build already routes metadata through `web-browser.ts` and the
shared BYOK transport. This cleanup removes unused hosted-provider source surface;
it does not assert that the production app previously contacted the retired host.

- `catalogs omit the retired hosted provider`: chat, media and search catalogs list
  only supported direct providers. Existing direct BYOK capabilities stay available.
- `fresh settings require explicit usable provider configuration`: chat defaults to
  OpenAI with an empty key and media to unconfigured OpenAI/Gemini. Settings carry no
  search backend. No defaults activate hosted tools or keyless search.
- `unconfigured and retired selections never choose another provider`: active
  provider helpers return null when the selected provider is unusable, unknown or
  retired, including when a different provider has a saved usable key.
- `stored hosted credentials and opt-ins cannot restore hosted capabilities`:
  settings resolution clears obsolete hosted configurations and forces the old
  cloud-tools compatibility flag off. Legacy account/status and identifier types
  remain until the owned editor contracts no longer import them.
- `retired direct transport calls fail without fetching`: the registry retains only
  a disabled compatibility tombstone with no model catalog or URL. Existing callers
  passing a retired identifier receive the explicit removal error.
- `direct protocols never construct hosted attribution`: delete retired proxy URL
  constants, the attribution helper and its six protocol call sites. Preserve
  unrelated OpenCode session headers.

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
resolution and the retained editor predicates read it; the retired hosted id is no
longer a media provider id and stored hosted media credentials are still dropped.
