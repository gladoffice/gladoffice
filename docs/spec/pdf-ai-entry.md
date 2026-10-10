<!-- SPDX-License-Identifier: Apache-2.0 -->

# PDF selection and preset entry points

The PDF ribbon and completed native text selection expose the shared agent launch
port. They do not own a provider, conversation, edit pipeline or save command.
All visible controls remain hidden until the real surface accepts current provider
access. Revocation hides synchronously; late/replayed activation cannot resurrect
controls. The wrapper preserves every surface method and its receiver.

Native selection completion captures text through `capturePdfTextSelection` using
the displayed source before focus moves. Its session, source generation, document
and page revisions, copy permission and provider generation are retained. Actions
never reread whatever document happens to be open after focus or asynchronous
work. A changed source, permissions, revision, access or disposed entry rejects the
old action. Clearing native selection after capture does not change its frozen
scope. Another selection replaces the visible entry and invalidates older prepared
actions, even if the newer native selection is subsequently cleared.

Ask AI requests `compose`; showing controls, expanding presets, loading bundled
labels and capturing text never sends. A direct preset activation alone requests
`send-preset`. Preset IDs and selection requirements use the canonical PDF catalog;
labels reuse the reviewed 21-language shared loader. Selection edits also require
modify permission, form filling requires fill permission, and every launch needs
copy permission. The real surface/host remain the final authority at dispatch.

A Svelte control is mounted by PDF-local React hosts in the existing TextLayer and
Ribbon. Language updates apply labels and preset rows atomically and discard late
locale loads. Theme styles use shared tokens. The shared production visual dock
is an external ownership dependency; mounted producer tests do not claim its final
acceptance.

Acceptance test names:

- PDF entry gates visibility through accepted surface access and preserves methods
- PDF entry rejects source, revision, permission and provider changes after capture
- PDF native selection Ask AI preserves captured text after focus without sending
- PDF preset opening prepares nothing remotely and an explicit preset sends once
- PDF selection controls hide on clear, source replacement, revoke and disposal
- PDF entry language switches retain stable preset IDs without launching

A mounted entry acceptance fixture also connects the native TextLayer to the real
shared launcher, composer model and AgentSession with a mocked provider. Ask AI
must focus the composer and retain its frozen selection without contacting the
provider. Explicit summary/rewrite/redaction presets must reach that same runtime,
respect selection-only tool scope, and preserve surrounding saved/reopened text.
The resulting run remains locally undoable after provider removal, with no extra
provider request and the original selected phrase restored in saved bytes.
The fixture does not replace visual production-dock/browser acceptance.
