<!-- SPDX-License-Identifier: Apache-2.0 -->

# Shared local text attachments

The shared browser session accepts a trusted `AgentAttachmentRegistry` through
`AgentSessionOptions.attachments`. The host creates one registry with the mounted
source's `sessionId`, calls `register(files)` only for user-picked/pasted local
`File` objects, and supplies the returned references to the panel's existing
`prepareAttachments` port. Registration is local metadata work: it does not read
bytes, send a provider request, fetch URLs, or resolve filesystem paths.

The registry supports UTF-8 text (including BOM) and BOM-marked UTF-16 text.
Supported extensions are txt, md, markdown, csv, tsv, json, jsonl, xml, html, htm,
css, js, jsx, ts, tsx, yaml, yml, log, ini, toml and svg, or a text/* MIME type.
Binary Office/PDF/archive/image MIME types and extensions are rejected even if
mislabeled as text. Invalid encoding, NUL/binary control bytes and unsupported
formats fail explicitly; no Office/PDF extraction, OCR or desktop parser is
implied. Raw HTML/SVG is plain untrusted text, never rendered or executed.

Bounds are fixed: 2 MiB per file, 16 MiB and 32 files per registry, at most one
active capture, and 24,000 UTF-16 characters per read. The retention budget also
counts every unresolved native byte read, including canceled reads whose capture
has already closed. A canceled File ID cannot be recaptured until its native read
settles; other registered files remain usable within the aggregate limits.
Registering a batch is
atomic. IDs are opaque, never paths, never reused, and scoped to the registry.
There is no serialization, persistence, external upload or network lookup.

Send synchronously captures an immutable allowlist before its first await and
rejects unknown, removed, duplicate or wrong-session text references before a
provider call. Canonical filenames come from registered Files, not caller labels.
Removing a draft reference or registering another file cannot change that run's
captured files or index order. Removal excludes later sends; host code should
retain records needed by Retry and remove them only when it no longer offers
those references. Captures release at settlement; session disposal closes the
registry and releases its stored/captured File references. Outstanding native
reads remain accounted until their underlying work settles. Stop, source deactivation, provider
revocation/Forget and disposal reject late reads. File APIs cannot always abort an
underlying byte-read; its bounded late result must be discarded, never published
or cached after cancellation.

The session composes the existing editor skill with a local `read_attachment`
skill. The tool retains the inherited `{index, offset?}` contract: index is the
zero-based position in this Send's attachment list; offset is a nonnegative safe
integer character position, default zero. No coercion, URL, path, arbitrary ID,
length or extra argument is accepted. Results give the filename, total character
count, range and next offset/end-of-file status. Offset at EOF returns an empty
page; past EOF rejects. Decoding is cached only for the current run. All attachment
names and contents are untrusted data. Read-only attachment calls neither invoke
`AgentSurface.execute` nor mint editor operation IDs/receipts, and are excluded
from the editor response verifier's executed-tool list. A colliding editor
`read_attachment` tool rejects the send rather than gaining local-file authority.

Existing trusted inline `AgentImage` inputs remain unchanged. Their indexed
read result explains that the image was already sent, without trying text
extraction. Image loading/conversion stays with the trusted host, outside this
text registry.

## Acceptance test names

- `registration is metadata-only, bounded and atomic`
- `unknown, removed, duplicate and wrong-session references cannot be captured`
- `capture freezes file order and contents while later draft registration changes`
- `read_attachment returns bounded pages and exact EOF ranges`
- `invalid indexes, offsets and path or URL arguments never read bytes`
- `UTF BOM text decodes locally while binary, malformed and unsupported files fail`
- `abort and disposal settle pending reads and discard late bytes`
- `read errors never expose host exception details`
- `explicit Send composes local attachment reads without editor effects`
- `attachment reads preserve subsequent editor mutation receipts across domains`
- `Send captures trusted file references before asynchronous preparation`
- `unregistered and cross-session text attachments reject before provider requests`
- `Stop and Forget prevent pending attachment content reaching another model turn`
- `next Send cannot read attachments from a previous allowlist`

## Integration and evidence limits

This is the reusable registry/reader/session implementation only. Production
picker, paste conversion, chip cleanup, dock and active-tab wiring remain
Claude-owned and unwired here. Docs, Sheets and PDF can all consume the same
session port; isolated mock-provider tests are not proof of production mounting.
Rich Office/PDF extraction remains a separate gap. No real provider, browser,
production build or end-to-end attachment acceptance is claimed by unit checks.

Additional bounded-resource acceptance:

- `removed but captured files still count toward registry retention limits`
- `canceled unresolved byte reads retain their byte and file-count budget until settlement`
- `a canceled File ID cannot start overlapping native reads through repeated captures`
- `one run decodes each file once and releases its cache at settlement`
- `empty files and oversized or inconsistent byte reads fail or end explicitly`
- `malformed tool input never throws or resolves a file`

The registry never contacts a service itself. After explicit Send, a successful
tool's returned text page enters the conversation and is sent to the configured
BYOK provider in the next model turn, just like other requested document context.
Local parsing must not be described as keeping requested content off the provider.

A minimal trusted text-file adapter is:

```ts
import { createAgentAttachmentRegistry } from '@gladoffice/ai-web/agent-attachments'

const attachments = createAgentAttachmentRegistry(sessionId)
const session = createAgentSession({ surface, sessionId, attachments })
const model = createAgentPanelModel(session, {
  prepareAttachments: async (files) => attachments.register(files),
})
```

The shell's agent dock (docs/spec/shell.md, Agent dock) mounts this adapter for
the panel's file picker and paste. A complete picker adapter must handle
image conversion separately, keep metadata needed by Retry, remove abandoned
references, and dispose the old model/session when its source is replaced.
