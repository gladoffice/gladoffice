<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs protection and password dialogs

Protect Document, the password prompt and the shared password field render in
Svelte. Temporary React adapters retain the existing root's signatures. The dialogs
reuse the shared Svelte modal for its accessible title, focus trap, Escape/backdrop
cancellation and focus restoration. All labels come from existing Docs dictionaries
or the password prompt's caller. Live language changes relabel controls in place
without losing drafts, focused inputs, selection or reveal state.

Protect Document produces the existing sparse `ProtectDialogResult`: undefined
means unchanged, null removes a setting and a value updates it. Keep the password
to open and its confirmation, password to modify and its confirmation, all four
editing restrictions (tracked changes, comments, read only and forms), optional
restriction password and privacy flag. Existing unknown passwords remain masked
sentinels until edited. Removing a modify password preserves read-only recommendation.
Changing a password-protected restriction verifies the current password; changing
only its mode retains the existing hash. Existing engine hashing and verification
remain authoritative. The UI adds no encryption implementation or provider request.

Confirmation mismatches and incorrect unlock passwords block application and clear
when the relevant fields change. Pending hashing locks the fields and prevents
duplicate submission. Cancellation, disposal, a changed document/security snapshot
or loss of permission prevents late results from applying. Crypto failures produce
an accessible translated error and permit retry. Protect Document remains usable
to unlock a configured editing restriction; its caller's permission flag describes
whether the dialog may change this document, independently of body editability.

The password prompt keeps its caller-owned value, error and busy state. Empty or
busy submissions are ignored, including Enter. Composition Enter is ignored.
Cancel retains the caller's distinct semantics: abort opening an encrypted document,
or continue in read-only mode for a modify password. Returned callback promises
also lock the prompt; asynchronous document opening and unlocking remain guarded by
the root against cancellation and document replacement. Password reveal preserves
the input focus and selection, ignores disabled controls and stays unavailable for
sentinel values. Pending caret restoration is cancelled on disposal and never
steals focus from another control.

The framework-free protection actions own request cancellation as well as the
dialogs. Each asynchronous continuation checks the current document, editor,
parent lifetime, prompt identity and value. Busy/error changes retain a prompt's
request key; opening another prompt creates a new key. Cancellation and opening
read-only invalidate requests synchronously, before a UI render. Document
replacement and teardown invalidate every pending protection action. Decryption
must finish and pass the existing replacement confirmation before loading a file.
Protection changes commit together only after the password host operation succeeds;
failed or unsupported encryption leaves the dialog open with a translated error,
without changing privacy, restrictions, dirty flags or the document's encryption
state. This preserves the browser edition's existing unavailable encryption host.
Known unavailable-encryption failures retain a typed reason code, so both the
error prefix and reason relabel when the UI language changes after a failed apply.

Acceptance criteria:

- `Docs Svelte protection preserves unchanged passwords and read-only recommendation`
- `Docs Svelte protection validates confirmation and offers every restriction mode`
- `Docs Svelte protection verifies changes and preserves existing restriction credentials`
- `Docs Svelte protection ignores late hashing after cancel disposal or permission loss`
- `Docs Svelte protection ignores late verification after document replacement`
- `Docs Svelte protection preserves drafts focus and errors across all UI languages`
- `Docs Svelte protection handles crypto failures and permits retry`
- `Docs Svelte password prompt guards empty busy and composition submissions`
- `Docs Svelte password prompt traps focus cancels and restores its opener`
- `Docs Svelte password reveal preserves caret and cleans up pending work`
- `Docs protection restrictions and privacy persist through save and reopen`
- `Docs modify-password cancellation opens read-only and retry unlocks editing`
- `Docs protection actions fence decryption across cancellation and replacement confirmation`
- `Docs protection actions preserve prompt identity through busy and error updates`
- `Docs protection actions fence password verification after opening read-only`
- `Docs protection actions ignore stale results after document replacement or teardown`
- `Docs protection actions commit all requested settings only after host success`
- `Docs protection actions allow removing configured editing restrictions`
- `Docs Svelte protection awaits application and displays host failures without closing`
- `Docs protection host failure keeps the dialog open without partial settings`
- `Docs protection keeps the same document editable across adapter prop updates`
- `Docs Svelte protection relabels unavailable encryption failures across all UI languages`

The browser entry's password host answers `{ ok: false }` without a dialog of its own:
the translated dialog error above is the only message, so the user never sees an
untranslated alert first.

- `Docs browser entry refuses password encryption without an alert of its own`

## Root integration contract

`createProtectionActions(getCurrentContext)` is created once per parent lifetime.
The getter reads current refs, including the file-action context's document/editor,
`tornDown`, read mode, security settings and prompts. `lifetime` is a stable object
for that parent. `OpenPasswordPrompt` and `ModifyPasswordPrompt` add `requestKey: {}`
when a prompt is opened; subsequent value/error/busy updates spread the existing
prompt and retain that key. `passwordFailureMessage` returns the existing translator's
`appProtectPasswordUnavailable` label.

Wire the password prompts' `onSubmit` directly to `submitOpenPassword` and
`submitModifyPassword`, retaining their promises. Wire cancel/open-read-only to
`cancelOpenPassword` and `cancelModifyPassword`. Wire Protect Document's `onApply`
to `apply` and `onCancel` to `cancelProtect`; its `canEdit` remains
`!!doc && !readMode`, independently of enforced restrictions, and `documentKey` is
`doc`. The helper closes Protect Document after successful application.

Call `invalidate()` synchronously before creating a new prompt, changing either
password value, opening Protect Document again, entering read mode, or starting
an accepted document replacement/new/reset action. Password changes retain the
request key but invalidate pending work even if a value is later restored. Busy and
error updates do not invalidate requests. Invalidate before publishing replacement
state, so a callback resolving before the next UI render cannot mutate it. Existing
replacement confirmation stays in the guarded file actions; encrypted-file opening
runs that confirmation inside `submitOpenPassword` after decryption. Final parent
teardown calls `dispose()` before destroying its editor/context. No App callback
should additionally close Protect Document before `apply` has completed.
