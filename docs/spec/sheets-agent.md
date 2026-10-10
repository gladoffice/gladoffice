<!-- SPDX-License-Identifier: Apache-2.0 -->

# Shared Sheets agent

The canonical `AgentSurface` is mounted with the shell's per-tab session identity.
It uses the existing workbook tool definitions, DSL validation, live workbook
readers, plan builder and Univer operation executor. Provider configuration and
transport stay in `ai-web`; the editor accepts only access generations. Opening,
inspection and launch requests do not call a provider. Legacy standalone behavior
is retained until its replacement is complete.

A run freezes its selection and active sheet at inspection. Source replacement,
manual revision drift, permission changes, cancellation, disposal and provider
revocation are checked again after asynchronous reads and before mutations.
Receipts describe actual commits, including a partially applied canceled batch.
Retries use operation IDs rather than provider call IDs. Run and per-tool undo
are local operations that remain available after provider removal.

Cell-content receipts retain exact value/formula/rich-text payloads and compare
only that content before selective inverse writes. An unrelated manual cell edit
or style change is preserved. Overlapping content changes reject the entire undo
before any inverse is applied. Sheet rename and protection receipts compare and
restore their own properties, preserving other sheets and later manual cells. Duplicate restored sheet names
reject the entire undo before writes. Other structural/layout operations use
existing native history and advertise tail-only undo; overlap or a later unrelated history item
returns conflict instead of reverting that later edit. A whole-run undo validates
all its receipts before changing the workbook.

Both streaming and fully loaded imported workbooks use the real edit journal and
formula engine. An edit is not a save: this adapter never calls save, Save As,
auto-rename, download, file creation or export. The legacy `create_document`
path persists files and is not used; the shared adapter advertises only an
unsaved CSV output published through the shell host (see "Mixed source/output
whole-run undo"). External image paths are unavailable until
an explicit attachment resolver exists. No hosted search/media tools are exposed.
The existing temporary demo workbook is not a file-backed agent target; new blank
files created by the browser bridge use the ordinary workbook session.

## Merging attached workbooks

`merge_attached_workbooks` (source edit, tail-only undo) imports every sheet of
the run's spreadsheet attachments (xlsx, xlsm, xls, csv, tsv) into the current
workbook through the Data > Merge Workbooks core (`mergeSourcesIntoCurrent`).
Input `indexes` names attachments by their zero-based place in the Send's
attachment list; without it every attachment is tried and the others are skipped
by index ("not a spreadsheet"). The structure lock is checked before any
attachment is read. Bytes come only from the shell host's `readAttachment` (see
`workspace-agent-host.md`, Run attachments): the files the user attached to that
run, while this operation executes. Each source opens as a secondary session
(csv/tsv/xls convert as a normal open does) and closes afterwards; formulas
arrive as computed values.

Undo follows Data > Merge Workbooks: the import is native journaled commands, so
the receipt is one tail-only inverse over the native history items it created.
Receipt Undo replays native undo while those items are still the top of history;
later edits make it a conflict. A merge that fails part-way keeps a receipt for
the sheets it already added. Merge does not join mixed source/output undo
(`prepareMixedUndo` refuses tail-only inverses).

The manifest lists the tool, and the system prompt the old guidance (call it
first, never rebuild sheets from extracted attachment text), only when the
workbook is editable and the shell host can read run attachments.

Acceptance: `imports every sheet of the attached spreadsheets and undoes as one
tail-only run`; `chosen indexes refuse a non-spreadsheet attachment without opening
anything`; `a locked workbook structure refuses the merge before reading or
importing`; Chromium `the dock merges attached spreadsheets into the open workbook`.

## Acceptance names

- `shared Sheets Send applies real DSL cells and recalculates cross-sheet formulas`
- `Sheets run undo preserves unrelated manual cells and styles in lazy and full mode`
- `Sheets undo rejects overlapping manual edits atomically`
- `Sheets inspect, provider changes and reads never save or request a provider`
- `Sheets queued mutations reject canceled, revoked, stale and replaced sessions`
- `Sheets replayed operation IDs commit once and keep authoritative receipts`
- `Sheets source replacement expires old undo receipts`
- `Sheets invalid DSL leaves model, journal and history unchanged`
- `Sheets mount registers the canonical surface without changing manual save behavior`

Production dock mounting remains the shell owner's integration responsibility.

## Verified implementation and remaining integration gates

The web mount exposes a stable canonical surface while React initializes and
registers the live controller. The binding exposes a trusted captured-selection
launch hook with a fresh request ID, but does not mint provider access or resolve
preset text. The shared dock and toolbar/context-menu migration remain the shell
owner's responsibility; working legacy controls are deliberately retained until
that dock is mounted.

Shared-run completion never invokes the legacy `autoSaveCompletedAiRun` helper.
The existing user-enabled ordinary autosave and crash-recovery timers continue to
observe the same journal under their existing policy. They are independent of AI
completion and have not been disabled for mixed manual/AI work.

Focused tests exercise actual Univer commands, formula recalculation and the edit
journal in full and resident-lazy mode, plus an offscreen XLSX read through the real
WASM engine and `ensureLazyRangeLoaded`, followed by DSL edit and selective undo.
Mock-provider Send uses the real shared session/loop, including cross-sheet recalc
and undo after provider removal. Deferred chart reads cover cancellation, access
revocation, source replacement, manual revision change, disposal and read-only
policy. A throwing/reentrant listener after a commit must yield a receipt or an
indeterminate run; it cannot clear uncertainty with an empty finished ledger.

Whole-run selective parity is **not complete** for structural/layout/range-level
native operations. Those receipts remain tail-only and conflict after later
manual history, including unrelated edits. Cell undo materializes evicted imported
targets with bounded one-cell reads during inverse preflight, checking the exact source/revision/permission after each await.
The current journal is replayed before comparison, preserving later manual edits.
A failed load conflicts without applying any inverse. Source replacement
expires receipts; native save paths that replace state do so conservatively too.
Ordinary browser snapshot saves retain the live state. Arbitrary image paths,
file-creation tools and hosted output attachments remain unavailable.

Selective property tests also exercise mixed cell/name/protection whole-run undo
and authoritative rename journal updates. Coordinate-changing operations remain
conservative conflicts; full non-cell selective parity is still pending.

## Selective field coverage

The DSL's `fill: null` and `fill: {pattern: 'solid', fg}` (without a background
component) have the same existing native background-color effect as `fillColor`.
They may share its bounded field-specific inverse after real-command acceptance.
Non-solid patterns, gradients and solid descriptions carrying an additional
background component remain tail-only; a representative display color is not a
complete rich-fill model. The existing 2,000 unique-format-target capture limit is
unchanged, including the union of multiple ranges in one plan.

Acceptance: `selectively restores a simple fill alias while preserving manual
content style and native undo redo`; `unsupported fill models and format capture
budgets retain native tail-only fallback`.

### Remaining source-only families, separate from mixed-output transactions

- Coordinate-changing rows/columns and sheet creation/deletion/move need selective
  structural inverses plus ownership of App's lazy range, formula, visual and
  journal mappings. Existing native-tail receipts remain conservative. This is
  controller/operation work; mixed undo refuses these tail-only participants.
- Scalar layout (sheet visibility, line dimensions/hiding and freeze panes) can
  gain operation-specific selective inverses. Real native roots and App's
  `recordSheetHidden`, `recordStructuralOp` and `recordPageSetup` paths need exact
  journal permits, preflight of native side effects and corresponding fixtures.
  Those controller/journal boundary edits require a narrow owner allocation.
- Borders require actual native effect capture: `SetBorderCommand` changes the
  adjacent opposite edges outside its nominal range and handles merged cells.
  Capture must own individual edges, compare/restore their journal fields and
  include the whole native effect footprint. Capturing only the input rectangle
  or treating all `bd` edges as one field is incomplete.
- Rich fills need the real fill model and journal representation. The existing
  application helper paints a representative foreground/first-stop color. A new
  inverse cannot claim restoration of a pattern/gradient by restoring that color;
  this also requires coordination with the format owner, not a file-save shortcut.
- Number formats have a supported `INumfmtService` and actual set/remove commands.
  In the installed 0.25.1 engine that service reads and writes the live style pool's
  `n.pattern`; there is no separate opaque number-format store. Bounded selective
  support can use service-aware snapshots and the existing real SetRangeValues
  inverse if real plugin tests verify service state, journal removal and native
  history. Additional set/remove journal permit seams are needed only if that
  inverse actually dispatches number-format mutations under its reservation.
- Bulk fill/copy/convert and larger formatting need a separately bounded capture
  and chunk-attribution design. Existing DSL expansion already turns small
  clear/find/replace/sort operations into ordinary cell receipts, whereas range
  primitives may carry styles, shifted formulas or declarative bulk journal fills.
  Preserve the existing 2,000-cell capture and 200,000-cell operation budgets until
  a reviewed representation and real lazy/history acceptance justify a change.

These are distinct engineering scopes. None becomes implemented by adding strong
output-host reservations, and none is classified as an environment limitation.

### Bounded number-format field acceptance

For the installed native style-pool-backed number-format service, selective
snapshots must read the authoritative `INumfmtService` pattern, ignoring derived
render caches. Restore only that pattern via real native commands and verify the
service and journal after adoption. Preserve later manual values, formulas and
other style keys; reject later edits to the owned pattern before any inverse.
An absent pattern and an explicit `General` pattern remain distinct native states.
The existing DSL's `numberFormat: null` applies explicit `General`; inverse restores
the captured original, not a guessed display string. Repeated format fields and
mixed content/name/protection runs share the existing whole-sequence reservation
and native history. Keep the 2,000 unique-format-target budget unchanged.

The actual SetNumfmtCommand uses native sequence execution, which contains
observer exceptions, and its facade ignores a false result. Shared AI plans
therefore delegate the real command through the existing private source lease,
capture its actual set-number-format mutation and require an exact journal permit.
The App's existing set-numfmt recorder passes that one-use permit; manual callers
retain their old tokenless path. Record raw commitment before observers, preserve
indeterminate results after a partial acknowledgement, and remove only exact
failed invocation frames. The same forward guard applies to larger and forced-tail
plans under the existing 200,000-cell operation limit; their inverse remains
tail-only beyond the unchanged 2,000 unique-format-target capture budget. Ordinary
manual facade calls are unchanged. A larger native commit whose observer fails
cannot become a successful operation with an empty receipt ledger.
Do not install optional plugin commands merely while reserving unrelated cells.

Acceptance: `selectively restores native number-format patterns preserving manual
values and styles`; `number-format inverse distinguishes absent and General and
supports native undo redo`; `changed number-format model conflicts before mixed
inverse writes`; `number-format observer failure retains commit uncertainty`.

In addition to cell content, sheet names and sheet protection, the adapter captures
up to 2,000 formatted cells per plan for basic font, foreground/background color,
simple fill aliases, number-format patterns, alignment, wrapping, rotation and
indent fields. Each inverse compares only its
owned grid and journal fields, restores those fields through real Univer commands,
and leaves later manual cell values and other style fields intact. Repeated fields
across one run are simulated before any inverse. Ordinary native undo of the
selective inverse also restores the matching journal deltas.

Borders, rich fills, larger format ranges, bulk range
operations and other layout/structural families still use tail-only fallback.
Those families do not yet meet whole-run selective preservation, and their native
history batching is not an atomic reservation against reentrant manual commands.
Mixed source/output undo accepts only the selective families listed in
"Mixed source/output whole-run undo"; tail-only participants are refused.

Shared AI format application guards and acknowledges each style field separately;
legacy/manual callers keep the existing bulk helper behavior. A synchronous
listener changing the just-written cell/field or a later planned target cannot be
silently adopted into the AI receipt or overwritten by the next planned command.
Such uncertainty blocks further run progress. Reentrant edits outside selectively
owned cells remain outside the receipt and survive its inverse.

## Mutation reservation coverage and remaining audit

A workbook opened as an AI output advertises `EditorHandle.reserveAgentOutput`
(`shared-agent-output-reservation.ts`), so a mounted Sheets output joins strong and
multi-frame output reservations. Mixed source/output undo of a Sheets source uses
its private source authority, not this hook. The output reservation is the same
private mutation authority holding an empty mutation list: every Univer command
(including undo/redo and selection operations) and every journal helper is
rejected, and its source hold refuses save, recovery capture, close-save, lazy
loading and replacement until release. Acquisition is refused (`conflict`) unless
the workbook is quiescent (no preload, range loading, recalculation, open cell
editor, save in flight, other hold or source activity) and its journal is empty:
an edit whose dirty report has not reached the shell yet still refuses. While held
the editor frame is `inert`, so user input waits visibly instead of being dropped.
Release is idempotent; controller change, binding disposal and editor disposal
release every held lock. The autosave preference is unchanged; a tick during the
hold is skipped like any reserved source. No external persistence atomicity is
implied.

The Sheets handle also implements `EditorHandle.releaseAgentSelection`: the
binding forwards the shell's selection release to the surface, which drops that
captured selection (unknown IDs, releases before the controller starts and after
disposal are ignored); a later inspect of a released ID answers `expired`.
Acceptance: `releases a captured selection the shell dropped and ignores unknown or
late releases`.

Acceptance: `Sheets output reservation blocks commands, journal writes, saves and
loading until release`; `Sheets output reservation is acquired only when quiescent
and unedited`; `Sheets output reservation is released when the controller is
disposed`; `Sheets binding forwards output reservations and releases them on
dispose`.

The existing App `BeforeCommandExecute` event is a genuine pre-mutation gate. A
reservation check must precede its `journalSuppression` escape hatch: loading and
other suppressed commands can still change the live model. The low-level
`ICommandService.beforeCommandExecuted` hook also reaches native commands/mutations,
including sync-only execution that ordinary after-command listeners may omit.

That bus is insufficient by itself. Journal-only workbook protection, page setup,
neutral-style fields, sparklines, visual changes and several dialog/pivot callbacks
mutate authoritative state without entering it. The existing App ribbon dispatcher
and `ChromeActions` cover many entry points, but callbacks already awaiting chart,
image, full-preload or save work must be tracked/quiesced too. A source reservation
must cover those stores and outstanding work, not merely disable visible buttons.

A general synchronous bypass depth is not ownership: an observer can reenter inside
an owned command and inherit it. Source inverse adoption needs a private staged
adoption under exact owned command/journal permits, with authoritative settlement
recorded before observers can make the acknowledgement ambiguous. The optional
output-target reservation hook does not authorize source inverse adoption. Families
without such permits remain unsupported/conflict, rather than claiming a revision
check is a lock.

### Formula references across selective sheet renames

Receipts retain the sheet-ID/name maps from their actual before/acknowledged-after
states. Formula inverses rebind local qualified references with Univer's real
lexer and reference serializer. Whole-run preflight compares the recorded formula
against the surviving sheet identities and rebases restored formulas after the
planned name inverses. It does not rewrite formula string literals or external
workbook references. A combined formula/rename plan advances its formula checkpoint
only by the deterministic acknowledged name substitution; it never adopts arbitrary
live formula text. Quoted names, absolute/range references, repeated renames, later
manual renames, and manual formula edits have focused tests.

Cell receipts now additionally check their owned journal content fields, excluding
unrelated style fields, during commit acknowledgement and complete-run undo
preflight. A journal-only manual formula change causes a conflict before grid
mutation. Journal entries created by actual rename/formula commands are checked in
integration tests; no whole-journal rollback is used for these selective receipts.

Formula rebinding alone did not close the native rename observer window: Univer
precomputes formula-rewrite mutations before applying the name mutation. The public
shared rename and selective rename inverse now reserve their captured native
sequence and reject unowned reentrant writes. The formerly failing overwrite test
passes. Families without equivalent whole-transaction reservation stay tail-only
and are refused by mixed source/output undo.

### Reserved rename and source-activity acceptance

The private source authority must reserve the actual command service and exact edit
journal together. Captured native mutation payloads receive one-use owner tokens;
unowned commands and journal helper calls, including synchronous reentry, fail
before mutation. A token is bound to one captured source, mutation, and journal
operation. Capturing a sequence does not authorize arbitrary later commands.
Release, source replacement and cancellation invalidate unused authorizations.
Legacy callers retain ordinary behavior when no reservation is held.

Public acceptance covers reentrant rename writes, source replacement, provider
revocation, a throwing listener before journal observers, native command events,
history/undo and real formula recalculation. Save capture, lazy range loading and
full preload hold source-activity permits until their asynchronous work ends.
Reservation acquisition refuses overlapping activity. Held reservations refuse new
save/recovery capture and loading, block visual journal restoration, and defer
source teardown; App open/close paths also check the authority. Enabled autosave
and recovery preferences stay unchanged and skip only a held reservation.

The output reservation reuses this authority (see "Mutation reservation coverage"
above). Mixed source/output undo holds this
source-activity reservation from adoption to finalization. External persistence is
outside this in-memory claim.

#### Native integration and retained uncertainty

The rename implementation uses lifecycle-owned command registration wrappers,
not dependency-file patches. For an explicitly owned rename only, delegate the
actual exported `SetWorksheetNameCommand.handler` through a scoped accessor whose
command-service facade executes its real captured interceptor sequence with exact
private permits. Ordinary calls delegate unchanged. Preserve the original command
ID, before/after command events, real interceptor outputs, and native undo/redo
pushes rather than maintaining a second rename implementation.

The two underlying mutation wrappers retain a raw-commit flag immediately after
the real mutation handler returns, before command-service observers. Raw commit
followed by journal/notification failure yields a retained indeterminate run, even
when the receipt ledger is empty; it is never a finished empty-ledger success.
Wrappers restore the exact original descriptors in finally, including failures.
Only the captured cell/name mutation families are supported here; additional
interceptor mutation families fail before rename adoption. Source-only undo does
not roll back after a partial native commit; mixed undo compensates as described
in "Mixed source/output whole-run undo".

### Selective inverse observer checkpoints

Before and after each selective inverse mutation, the controller checks every owned
cell-content, journal-content, sheet-property and basic-format checkpoint. Only the
known inverse advances its own checkpoint. Name inverses deterministically rebind
formula checkpoints by stable sheet identity. A synchronous manual edit to a later
inverse target therefore stops the remaining inverse instead of being overwritten.
A manual edit to the just-written target also remains intact with an indeterminate
undo outcome. Content-journal expectations use the actual journal recorder and
shared-formula resolver, not a parallel workbook model.

Basic-format inverse code validates the native grid and expected native journal
delta before restoring the prior owned journal fields. It cannot erase a reentrant
manual style while cleaning up its own journal. These checkpoints prevent silent
loss but do not make partially applied inverses roll back atomically: a conflict
after adoption remains indeterminate and blocks unsafe retry for source-only undo;
mixed undo adds verified compensation. Repeated all-target checks still need a
cheaper representation for efficient large inverse batches.

### Held selective cell inverse authority

A complete cell/basic-format inverse sequence captures its exact native command
roots before adoption and holds one source/native/journal reservation until the
native undo batch settles. Reentrant manual commands and journal writes must be
rejected before mutation, including attempts on unrelated cells, so they cannot
enter the inverse's native history item. Native undo of the completed inverse
restores the AI edit while unrelated edits made before or after the reservation
retain their own history. Release restores ordinary manual behavior.

Delegate the real `SetRangeValuesCommand` handler and its actual interceptor and
auto-height services. Admit each derived mutation only after capturing its exact
payload with a one-use source-bound permit; no callback inherits authorization.
Univer computes these derived mutations after its primary cell mutation, so this
is serialized adoption, not a claim that every effect was staged before mutation
or can roll back after failure. Unknown derived families and throwing observers
retain indeterminate state after a known commit in source-only undo. Property-containing
sequences use the same lease with actual native rename roots and exact protection
journal permits. Mixed source/output undo reuses this authority and adds verified
compensation; it is not a staged engine transaction.

The inverse controller retains each real native history push and status
notification. Within the held inverse batch, reverse the order
of native undo groups (leave each group's own order and redo order intact). Univer's
temporary batch otherwise appends undo groups forward, which loses a restored style
when a later overlapping content inverse carries its earlier full-cell snapshot.
Owned journal callbacks stay with their original group. Ordinary user batches and
commands outside this reservation are unchanged.

Reservation acquisition and release failures must not strand the source-activity
barrier: if native gate installation fails, release the acquired source permit;
if gate disposal throws, still release the source permit. No unused authorization
survives either path. A failed native batch start must likewise release its newly
acquired sequence lease without altering the workbook.

### Property-containing inverse authority

The same held source authority must cover selective runs containing sheet-name or
sheet-protection inverses together with cell/basic-format inverses. A reserved
rename alone is insufficient: releasing it before the following cell inverse lets
manual history enter that run's native batch. Protection journal changes need an
exact property-specific permit, not a general journal-write bypass. Preserve real
rename interceptors and formula rebinding, native undo/redo groups, and the existing
unrelated manual journal. The complete property-containing path holds one authority before real rename
interceptor capture and through native batch settlement. Sheet-protection changes
use exact sheet/desired/original journal permits. All journal-only inverse steps
join the same composite callback as basic formats, including protection-only runs.

### Collision-free whole-run sheet-name inverse

Coalescing a run's name receipts must not execute final names in arbitrary map
order. For a valid name swap or longer cycle, intermediate duplicate names destroy
the identity of real formula references even if the final names are unique. Plan
the native renames by stable sheet ID before adoption: take each free destination
first and break a remaining cycle with a valid temporary name absent from all live
and desired names (case-insensitively). Keep every intermediate rename under the
same source authority and advance formula/journal checkpoints after each real
native command. Preserve native history groups so one native undo or redo reverses
the complete collision-free sequence. Final name conflicts with unrelated sheets
still reject before any write. No file lifecycle or alternate formula engine.

Acceptance: `restores a valid sheet-name swap without rebinding unrelated formulas
to the wrong sheet`; `rename inverse preserves formula identity and unique names
through native undo and redo`; `rename inverse avoids occupied temporary names and
still rejects unrelated final-name conflicts before writing`.

### Format inverse history lifetime

A bounded multi-cell selective format inverse uses one composite journal-history
step for its native history item, not one capped visual-registry token per cell.
Crossing 100 cells must not evict callbacks from that same undo item. Native undo
and redo must both complete and restore all grid and journal style fields at 99,
100 and 104-cell boundaries, including mixed content/style inverses. Do not repair
this by increasing the visual registry's fixed token cap.

Native command vetoes must remove only their exact command frame before throwing,
matching the existing calculation veto seams. Univer does not dispose its command
execution stack entry on a listener exception. Owned dispatch failure must also
remove its own stranded frame, without popping a still-active outer command or
retaining rejected payloads and stale trigger attribution after release.

### Staged source/output adoption assessment

Held native/journal adoption is not yet a prepared replacement with an atomic
whole-source decision. The current source-only path deliberately retains
indeterminate state after a partial native commit. Do not connect that path to
strong output removal and assume the first raw mutation means the entire source
inverse was adopted.

Inspected installed API evidence:

- `@univerjs/core` Workbook declarations expose `save()` (snapshot clone) and
  `getSnapshot()` (live reference), with an explicit note that plugin-associated
  resources need the resource loader. They expose no public atomic snapshot
  replacement operation. An isolated workbook can stage native operations, but a
  plain workbook snapshot does not establish equivalent plugin/controller state.
- `IUniverInstanceService` exposes `createUnit`, `makeCurrent: false`, `disposeUnit`
  and creation/disposal/focus observables. It has no public replace-workbook or
  transaction publication API. Its `__addUnit` is marked internal. Creating a
  non-current unit in the existing runtime is not isolation from its controllers
  or lifecycle observers; a truly isolated runtime needs the actual plugin setup.
- `ICommandService` dispatches a real primary cell mutation before command
  observers and before SetRangeValuesCommand derives interceptor/height effects.
  Its public declaration exposes no notification transaction. Deferring or
  suppressing arbitrary native callbacks would change supported command semantics.
- `IUndoRedoService` has ordinary push/clear/pop operations, not a supported
  complete history transfer. Existing `undo-carry.ts` deliberately drops the
  suffix boundary at visual/journal closure steps and uses private redo maps;
  errors clear history. That save-oriented fallback cannot preserve all existing
  manual/AI history for a mixed undo transaction.
- App's existing `openLazyWorkbookUnreserved` clears lazy state, closes the old
  desktop workbook session, creates a fresh journal and resets calculation state.
  It is file-open lifecycle, not a permitted shared-AI source-adoption primitive.
  Reusing it would also change lazy/formula/unit identities and lose pending
  source-only state. Shared AI must not call that lifecycle to claim staging.

A supported isolated-workbook design must therefore establish all of the following
before exposing mixed source/output undo: complete native/plugin staging without
live source effects; adoption preserving the existing file session, source identity,
loaded/lazy range mappings, original journal and formula resources; a real history
transfer or retargetable declarative inverse representation including existing
closure-backed manual history; and a durable whole-source decision before lifecycle
observers can fail, with retryable post-adoption attachment and exact replay.

That would need an engine-supported model/notification boundary. No upstream
internals are patched. Mixed undo instead uses verified compensation on the live
workbook with the unchanged canonical strong host protocol; no public host
interface change was needed.

### Native continuation gap (why staging is not used)

The installed native execution path cannot stage a source inverse:

1. `SetRangeValuesCommand.handler` computes the primary undo payload, then calls
   `SetRangeValuesMutation` against the live workbook.
2. `ICommandService.syncExecuteCommand` runs mutation listeners before returning
   to the outer handler. A thrown listener stops that return and skips later
   listeners. The outer handler has not yet generated interceptor/auto-height
   effects or pushed its native history item.
3. Only after the primary dispatch returns does the outer handler derive and
   execute those effects, then push native undo/redo. The reservation's raw-commit
   flag proves a prefix changed, not that all native effects, journal changes and
   history are installed.

An intent ledger cannot resume that lost JavaScript continuation, and re-executing
the root command would derive its undo payload from the already changed workbook.
The installed `ICommandService` and `IUndoRedoService` declarations expose no
prepared command, resumable dispatch or atomic publication. Univer internals are
not patched. Mixed undo therefore uses a saga with verified compensation over the
live workbook, described next, instead of a prepared engine transaction.

### Mixed source/output whole-run undo: saga with verified compensation

A Sheets run can create unsaved CSV outputs through the shell's `AgentHostPort`
(`create_document` with `type: 'csv'`, effect `new-document`). The tool copies one
worksheet's displayed values into `<title>.csv` bytes and calls `publishOutput`;
nothing is saved, exported or downloaded, and the workbook is not modified. Other
output types (xlsx, docx, pdf, md, html) are refused by the shared adapter.
Output-only undo uses the optimistic `prepareOutputUndo`/`undoOutputs` path.

A whole-run undo whose pending receipts contain both selective source edits and
outputs is a mixed undo. Supported source participants are exactly the selective
families: cell content and formulas, bounded basic formats and number formats,
sheet names (including rename cycles) and sheet protection. A tail-only receipt,
a host without `reserveOutputUndo`/`releaseOutputUndo`, or a receipt from another
source generation is refused before any host call or workbook write.

The coordinator, in the editor's serialized queue, runs these steps:

1. **Prepare (async, read-only).** Load evicted lazy targets with the existing
   bounded one-cell reads, rechecking source/revision/permission after each await,
   then simulate every inverse (overlap, journal ownership, formula rebinding,
   duplicate final names). A failure here is a clean `conflict`; nothing is locked.
2. **Reserve outputs.** Call `reserveOutputUndo` once with a transaction-owned
   request ID and require an acknowledged `locked: true` reservation. A known
   failure (conflict, unsupported, expired) is a clean refusal with no change. An
   unknown acquisition returns `indeterminate` and retains the original request ID;
   retries reuse it and never acquire another reservation.
3. **Adopt (one synchronous section).** Recheck cancellation, disposal, read-only
   policy and source identity, then take the private source hold (save capture,
   recovery capture, lazy loading and source teardown wait or refuse), re-run the
   complete simulation against the live workbook (manual edits made while the host
   reserved now conflict before any write), and capture a canonical pre-adoption
   snapshot: every target's grid content and content journal, owned format grid and
   journal fields, sheet properties, the full sheet-name map, the row/column
   structure key, the canonical (entry-order-insensitive) edit journal, every
   resident formula when a rename takes part, and the workbook's native undo and
   redo stacks. The inverse is then applied under the existing held native/journal
   authority inside one native undo batch, and the result is verified against the
   desired state.
4. **Compensate on any failure.** If any step throws (including a native observer
   that throws after its primary mutation, the continuation gap above), the inverse
   lease is released and, with no intervening task, a second exact lease applies
   forward writes for every target whose grid, journal or property still differs
   from the snapshot: original sheet names through the collision-free rename plan,
   owned format fields, then cell contents. The workbook is then compared with the
   snapshot. Only if every compared part is equal are the native undo/redo stacks
   reset to their captured items, the private hold released, and the output
   reservation released with `releaseOutputUndo`. Then the undo reports a clean
   failure (`aborted`, nothing changed) and can be retried with a new request.
5. **Unresolved.** If compensation throws or verification fails, or the source was
   replaced or became read-only during adoption, the undo reports `indeterminate`
   and retains the output reservation, the private source hold and the transaction.
   New runs and other undos are refused. The exact request (or a new undo request
   for the same receipts) retries compensation only when every target still equals
   either its snapshot or the state observed after the failed attempt, so a manual
   edit made in between is never overwritten. Because unrelated manual work may
   have happened, a retry verifies the targets, sheet names, structure and
   rename-affected resident formulas (not the whole journal), removes only this
   transaction's native history items, and restores the redo stack only when no
   other history was added. Nothing is reported clean or done until a verified
   compensation or a verified completion exists.
6. **Commit outputs.** After a verified source inverse, the coordinator records the
   source decision before any await, then calls `undoOutputs` with the retained
   reservation. A lost or failed reply returns `indeterminate`; reconciliation
   replays the same commit request and never applies the source inverse again. A
   conflict or expiry after the source decision is also `indeterminate` (never a
   clean abort). An acknowledgement must list exactly the requested output receipts.
7. **Finalize.** After the host acknowledges output removal, the receipts are
   marked undone, the private source hold is released and `releaseOutputUndo`
   finalizes the shell source barrier; it must answer `false` (outputs already
   committed). A failed finalization returns `indeterminate` and is retried alone.

The native batch is a single history item while the inverse succeeds. Native undo
of that item restores the AI edit and redo reapplies the inverse, exactly as for a
source-only selective undo. Later manual native history, lazy range mappings,
formula units, worksheet identities and the file session are untouched: the
workbook is never replaced and no file lifecycle function is called. The private
source hold blocks save capture during the whole operation, the strong reservation
queues shell save/close/remount of the source and outputs until finalization, and
mixed undo itself never saves, exports or writes recovery data.

#### Guarantee

Every mixed undo ends in exactly one of these reported states:

- `undone`: every selective source target is restored and the host acknowledged
  removal of every output and finalization.
- A clean failure (`conflict` result, or `aborted`/`forbidden`/`stale`/`unsupported`
  reply): the workbook targets, journal, sheet names, structure, rename-affected
  formulas and native undo/redo stacks equal the pre-adoption snapshot (after a
  reconciliation retry: the reduced comparison of step 5), every output is still
  open, and the output reservation release was acknowledged.
- `indeterminate`: locks and the exact transaction identity are retained for
  reconciliation; the workbook may contain a partial inverse, but no later
  operation treats it as clean, done or released.

It never reports `undone` or a clean failure for a partially applied state.

#### Honest limits

- This is forward compensation on the live model, not an engine rollback.
  Synchronous observers can see intermediate states during the adoption section,
  and asynchronous formula recalculation runs after it. Effects outside the compared
  snapshot (render caches, plugin stores outside the edit journal, derived row
  auto-heights) are recomputed by the native commands, not compared.
- The private native/journal gate is held only during the synchronous adoption
  and compensation sections; holding it across awaits would also block formula
  calculation and selection commands. Across the host awaits, only the private
  source hold and the strong host barriers are held. Manual grid edits in those
  windows are ordinary later edits: before adoption they cause a clean conflict,
  after the source decision they keep their own history and are preserved. While
  the hold is held, lazy range loading and full preload return without loading
  (the existing reserved-source behavior) and resume on the next request.
- The strong host locks a mounted output through its editor's
  `EditorHandle.reserveAgentOutput`. A CSV output opened in Sheets (the default)
  or Code & Text implements it, so mixed undo also succeeds after the user opened
  the output: the output editor stays locked until the shell removed the tab. If
  the user edited the opened output, mixed undo answers `conflict` and changes
  nothing, even when the edit's dirty report has not reached the shell yet.
  Background outputs that were never mounted are locked by the shell barrier
  alone. Acceptance:
  - `mixed undo locks an opened output editor, restores the source and closes the output`
  - `mixed undo refuses an opened output the user edited (reported) and changes nothing`
  - `mixed undo refuses an opened output the user edited (unreported) and changes nothing`
- An unresolved compensation keeps its locks until a reconciliation succeeds. A
  persistently failing observer therefore keeps the source save barrier and the
  outputs locked until the page is closed. Receipts and decisions are memory-only;
  there is no crash recovery or external persistence atomicity.
- Source-only selective undo keeps its existing semantics: a partial native commit
  is reported `indeterminate` without compensation.

#### Acceptance

- `Sheets CSV output publishes an unsaved worksheet copy only after host acknowledgement`
- `mixed undo restores the source and removes the output in one decision in lazy and full mode`
- `mixed undo refuses tail-only participants and hosts without strong reservations before any change`
- `mixed undo compensates a throwing native observer and reports a clean unchanged failure`
- `mixed undo keeps every lock when compensation cannot be verified and reconciles without overwriting manual edits`
- `mixed undo replays one source decision after a lost source acknowledgement`
- `mixed undo aborts unchanged on cancellation readonly or disposal before adoption`
- `mixed undo keeps the committed decision when disposed after adoption`
- `mixed undo treats a known host preparation failure as clean and retains an unknown acquisition`
- `mixed undo replays the same reservation after a lost output acknowledgement and retries finalization`
- `mixed undo holds the source save barrier until finalization and never saves`
- `mixed undo restores a sheet-name cycle through compensation without corrupting formula identity`
- `mixed undo rejects a later overlapping manual edit and preserves later unrelated history`
- `mixed undo keeps native undo redo movement and complete journal callbacks at %s format targets` (99, 100, 104)
- `shared runtime sends a mixed Sheets run and reconciles its whole-run undo after a lost output acknowledgement`
- `mixed undo never overwrites a manual edit made to a target while unresolved`
- `mixed undo never reports a clean failure while a rename-rewritten formula is wrong` (throw in a rename's formula rewrite, and in the second step of a rename cycle)
- `a stale clean-failure request cannot disturb a newer transaction for the same receipts`
- `output-only undo removes an unchanged output and leaves an edited one with the workbook untouched`

These run against real Univer commands and the real `createAgentOutputHost` strong
host (`apps/sheets/tests/shared-agent-mixed-*.test.ts`); the runtime case uses a mock
provider over a real MessageChannel RPC.
