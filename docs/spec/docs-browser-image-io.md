<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs browser image export and clipboard

Embedded image data URLs are decoded locally. Saving or copying them must work
with the existing `connect-src` policy, without fetching a `data:` URL or widening
the policy. Base64 and percent-encoded image data retain their exact bytes and
image MIME type. Invalid image inputs and images above the existing 50 MiB limit
are rejected.

The same decoder supplies image fetching, Save Image As and image clipboard
writes. Fetches are limited to same-origin HTTP(S) resources and same-origin blob
URLs. Other origins and schemes are rejected before a request starts; redirects
are rejected so an allowed local URL cannot make a third-party request.

Save Image As calls `EditorContext.exportFile` when supplied, otherwise
`platform.files.export`. It preserves the image MIME type and uses its file
extension, including `.jpg` and `.svg`. An explicit false result or platform
cancellation returns `{ ok: false }` without falling back to document save.
Successful exports return `{ ok: true, path }`. Other export failures remain
errors. Image exports never enter recent files, rename the source document or
change its dirty state.

Pasting HTML that only references remote images neither fetches them nor
inserts anything: the editor's own paste rules accept only embedded image data.

The production clipboard bridge uses the same validated image bytes to construct
its `ClipboardItem`. Unsupported clipboard APIs and failed writes return false.
Neither image export nor copying changes the document or its undo history.

Acceptance criteria:

- `Docs image data URLs decode exact bytes without fetch under the existing CSP`
- `Docs image reads allow only same-origin image resources and reject redirects`
- `Docs image reads reject invalid types and the existing size limit`
- `Docs Save Image As exports exact bytes without saving a document or touching recents`
- `Docs Save Image As preserves export cancellation without fallback`
- `Docs Save Image As propagates export failures`
- `Docs native image clipboard copies embedded data without fetching it`
- `Docs native image clipboard rejects unavailable APIs and failed writes`
- `pasting HTML that only references remote images never fetches them`
