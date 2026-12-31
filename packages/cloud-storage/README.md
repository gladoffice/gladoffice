<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/cloud-storage

The user's own cloud storage without a page around it (docs/spec/cloud-storage.md): what a
provider does, and Google Drive.

## Public API

- `.`: `CloudProvider` (`read`, `newId`, `write`), `CloudFile` (what is kept of a file: never a token),
  `CloudError` with its `reason`.
- `./google-drive`: `googleDrive({ token, digest, fetch, wait, api })`, Drive v3.
- `./google-sign-in`: `googleTokens(client, grant, fetch)`, a code or a refresh token for an access
  token, for the desktop app.

The sign-in, the worker and the questions are the shell's (`apps/web/src/cloud/`); a Drive file as
a file handle is `packages/platform/src/cloud-handle.ts`.

## Test

- `bun run --filter @gladoffice/cloud-storage test` and
  `bun run --filter @gladoffice/cloud-storage typecheck`. `tests/fake-drive.ts` is a Drive of our
  own on 127.0.0.1; no test reaches Google.

## Rules

- No DOM, no storage, no log. A token is in the `Authorization` header and nowhere else: never in
  an address or an error.
- `write` answers only what the service confirmed; everything else is a `CloudError`.
