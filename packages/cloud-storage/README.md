<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/cloud-storage

The user's own cloud accounts without a page around them: what a storage provider does, and Google
Drive (docs/spec/cloud-storage.md); a website at Cloudflare or in a GitHub repository
(docs/spec/publish-site.md).

## Public API

- `.`: `CloudProvider` (`read`, `newId`, `write`), `CloudFile` (what is kept of a file: never a token),
  `CloudError` with its `reason`.
- `./google-drive`: `googleDrive({ token, digest, fetch, wait, api })`, Drive v3.
- `./google-sign-in`: `googleTokens(client, grant, fetch)`, a code or a refresh token for an access
  token, for the desktop app.
- `./site`: what the targets of a published website share: `siteFiles(zip)` and `PublishError` with
  its `reason` (docs/spec/publish-site.md).
- `./cloudflare-site`: `publishToCloudflare({ files, name, token, account, published, replace, fetch, signal,
onProgress })` puts a folder of files on the web as a Worker of the user's own Cloudflare account
  (docs/spec/publish-site.md, 3). The desktop app's main process and
  `gladoffice publish` call it.
- `./github-repo`: `openRepository({ repository, branch, token, fetch, signal, sent, onProgress, wait })`
  for a branch of a GitHub repository: `read()` (every file's path and git hash; refused once another
  repository has taken the name), `blob(sha)`,
  `commit(state, { files, gone }, message)`, never forced, and `retried(work)`, which reads and commits
  once more when the branch moved; `blobName(bytes)` is git's hash of a file. Refusals are a `PublishError`.
- `./github-site`: `publishToGithub({ files, site, document, token, replace, sent, fetch, signal,
onProgress, wait })` commits a website to the user's repository, for Cloudflare to publish
  (docs/spec/publish-site.md, 7). The page, the desktop app's main process and the CLI call it.
- `./sign-in`: signing in with GitHub and Cloudflare (docs/spec/publish-sign-in.md): `githubCode` and
  `githubGrant`, `cloudflareAsk` and `cloudflareGrant`, and `signInKeeper({ clients, store, longest, fetch, alone })`,
  which keeps a sign-in or a pasted token, renews it and signs out. `./sign-in-clients` has our public client ids.
- `./cloudflare-sign-in` and `./loopback` (Node): the browser's answer on this computer. `./pkce`: the proof
  and random names.

Google's sign-in, the worker and the questions are the shell's (`apps/web/src/cloud/`); a Drive file as
a file handle is `packages/platform/src/cloud-handle.ts`.

## Test

- `bun run --filter @gladoffice/cloud-storage test` and
  `bun run --filter @gladoffice/cloud-storage typecheck`. `tests/fake-drive.ts` is a Drive of our
  own on 127.0.0.1 and `tests/fake-cloudflare.ts` and `tests/fake-github.ts` Cloudflare's and GitHub's API as a `fetch`; no test reaches
  either.

## Rules

- No DOM, no storage, no log. A token is in the `Authorization` header and nowhere else: never in
  an address or an error.
- `write` answers only what the service confirmed; everything else is a `CloudError`.
