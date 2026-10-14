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
to modify and its confirmation, all four
editing restrictions (tracked changes, comments, read only and forms), optional
restriction password and privacy flag. Existing unknown passwords remain masked
sentinels until edited. Removing a modify password preserves read-only recommendation.
Changing a password-protected restriction verifies the current password; changing
only its mode retains the existing hash. Existing engine hashing and verification
remain authoritative. The UI adds no encryption implementation or provider request.
There is no password to open in this dialog (owner decision, 2026-10-12): a
document opened with a password keeps it on save, and setting, changing or removing
one is not offered (docs-encrypted-files.md).

Confirmation mismatches and incorrect unlock passwords block application and clear
when the relevant fields change. Pending hashing locks the fields and prevents
duplicate submission. Cancellation, disposal, a changed document/security snapshot
or loss of permission prevents late results from applying. Crypto failures produce
an accessible translated error and permit retry. Protect Document remains usable
to unlock a configured editing restriction; its caller's permission flag describes
whether the dialog may change this document, independently of body editability.

The password prompt keeps its caller-owned value, error and busy state. Empty or
busy submissions are ignored, including Enter. Composition Enter is ignored.
Cancel continues in read-only mode for a modify password. Returned callback promises
also lock the prompt; asynchronous unlocking remains guarded by the root against
cancellation and document replacement. (The prompt for opening an encrypted document reuses
this component before the editor mounts; see docs-encrypted-files.md.) Password reveal preserves
the input focus and selection, ignores disabled controls and stays unavailable for
sentinel values. Pending caret restoration is cancelled on disposal and never
steals focus from another control.

The framework-free protection actions own request cancellation as well as the
dialogs. Each asynchronous continuation checks the current document, editor,
parent lifetime, prompt identity and value. Error changes retain a prompt's
request key; opening another prompt creates a new key. Cancellation and opening
read-only invalidate requests synchronously, before a UI render. Document
replacement and teardown invalidate every pending protection action.
Protection changes commit together.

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
- `Docs protection actions fence password verification after opening read-only`
- `Docs protection actions ignore stale verification after document replacement or teardown`
- `Docs protection actions commit all requested settings at once`
- `Docs protection actions allow removing configured editing restrictions`
- `Docs Svelte protection awaits application and displays host failures without closing`
- `Docs protection keeps the same document editable across adapter prop updates`

The translated dialog error above is the only message, so the user never sees an
untranslated alert first.

## Root integration contract

`createProtectionActions(getCurrentContext)` is created once per parent lifetime.
The getter reads current refs, including the file-action context's document/editor,
read mode, security settings and the modify prompt. `lifetime` is a stable object
for that parent. `ModifyPasswordPrompt` adds `requestKey: {}` when the prompt is
opened; subsequent value/error updates spread the existing prompt and retain that key.

Wire the modify-password prompt's `onSubmit` directly to `submitModifyPassword`,
retaining its promise, and open-read-only to `cancelModifyPassword`. Wire Protect Document's `onApply`
to `apply` and `onCancel` to `cancelProtect`; its `canEdit` remains
`!!doc && !readMode`, independently of enforced restrictions, and `documentKey` is
`doc`. The helper closes Protect Document after successful application.

Call `invalidate()` synchronously before creating a new prompt, changing the
password value, opening Protect Document again, entering read mode, or starting
a document replacement. Password changes retain the request key but invalidate
pending work even if a value is later restored. Error updates do not invalidate
requests. Invalidate before publishing replacement state, so a callback resolving
before the next UI render cannot mutate it. Final parent teardown calls `dispose()`
before destroying its editor/context. No App callback should additionally close
Protect Document before `apply` has completed.
