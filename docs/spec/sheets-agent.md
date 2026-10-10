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
auto-rename, download, file creation or export. Legacy `create_document` is not
advertised because it persists files. External image paths are unavailable until
an explicit attachment resolver exists. No hosted search/media tools are exposed.
The existing temporary demo workbook is not a file-backed agent target; new blank
files created by the browser bridge use the ordinary workbook session.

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
  controller/operation work, not the proposed mixed-output engine transaction.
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
No mixed source/output atomic undo capability is advertised.

Shared AI format application guards and acknowledges each style field separately;
legacy/manual callers keep the existing bulk helper behavior. A synchronous
listener changing the just-written cell/field or a later planned target cannot be
silently adopted into the AI receipt or overwritten by the next planned command.
Such uncertainty blocks further run progress. Reentrant edits outside selectively
owned cells remain outside the receipt and survive its inverse.

## Mutation reservation coverage and remaining audit

Sheets does not advertise `EditorHandle.reserveAgentOutput` or mixed source/output
atomic undo. An output-target reservation must first quiesce existing work, then
block every source mutation/replacement/save-capture authority until release.
This must preserve the user's autosave preference, with an overlapping save
returning busy or waiting under the existing policy; no external persistence
atomicity is implied.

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
transaction and exact owned command/journal permits, with authoritative settlement
recorded before observers can make the acknowledgement ambiguous. The optional
output-target reservation hook does not authorize source inverse adoption. Until
this is proved with native and journal-only contention tests, unsupported/conflict
is the safe outcome, rather than claiming a revision check is a lock.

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
passes. Other selective inverse families still need equivalent whole-transaction
reservation; no broad mixed source/output capability is advertised.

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

Broader direct-store/callback coverage and whole-inverse staging remain necessary
before reserveAgentOutput or mixed source/output undo can be advertised. External
persistence is outside this in-memory claim.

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
interceptor mutation families fail before rename adoption. This does not imply
rollback after a partial native commit or general mixed-output settlement.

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
after adoption remains indeterminate and blocks unsafe retry. Complete staged
source/output undo remains pending; this is not a new advertised reservation
capability. Repeated all-target checks also need replacement by the complete
staged authority for efficient large inverse batches.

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
retain indeterminate state after a known commit. Mixed source/output atomic undo
remains unavailable. Property-containing sequences use the same lease with actual native rename roots
and exact protection journal permits. Fully staged source/output adoption remains
a separate, unimplemented boundary.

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

This needs a dedicated source-adoption controller seam and engine-supported model /
notification boundary, plus coordination with owners of existing visual and other
plugin histories. No upstream internals will be patched merely to claim completion.
The remaining limitation is an explicit engineering and ownership boundary, not an
environment problem. No public host interface change is currently required or
proposed; the canonical strong host protocol can remain unused until the concrete
source preparation/adoption contract is genuinely implemented.

### Proposal: retained source decision without workbook replacement

Status: design requirement only. The existing source-only selective authority is
implemented and tested; this proposed mixed-output source transaction is neither
implemented nor advertised. A retained, retryable decision can preserve the live
workbook identity, but recording an intention to commit cannot itself supply that
decision.

The current native execution path has a concrete continuation gap:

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

An intent ledger cannot resume that lost JavaScript continuation. Re-executing the
root command re-runs interceptors/listeners and computes the undo payload against
the already changed workbook. Marking the intent complete before this execution
would permit output removal after only a partial source inverse. Marking it
aborted after an observer throws would release locks around a known mutation.
Neither is compatible with the strong host contract.

The installed `ICommandService` declaration has command registration and ordinary
before/after listener APIs, but no prepared-command, resumable dispatch or atomic
publication API. `IUndoRedoService.__tempBatchingUndoRedo` groups history; it does
not stage workbook/journal changes or provide a commit decision. These conclusions
come from the installed `@univerjs/core/lib/types/services/{command,undoredo}`
declarations and the real core/sheets handlers, not from missing tooling. Catching
the outer exception, bypassing the registered service to run a raw handler, or
patching its private listener arrays is not an adequate substitute.

#### Minimum required source-owner and engine contract

Prefer an engine-supported transaction over replacement if it can keep existing
Workbook/Worksheet, file-session and native-history identities intact. The API
name is for future owner review; no new public interface is introduced here.
It must provide all of these semantics:

- **Prepare under exact source authority.** Capture the complete supported native
  mutation, journal and history plan through the actual engine/plugin behavior,
  against transaction-local state. Include primary cells, formula rebinding,
  styles, auto-height, sheet properties and every admitted interceptor effect.
  Preparation must have no live source, file or output side effects. Use the real
  lazy loader before reservation with exact post-await checks, or an explicitly
  transaction-aware loader, never a second mock workbook model.
- **Enroll stateful participants explicitly.** Formula, selection, rendering and
  journal listeners may derive state or additional effects, rather than merely
  observe them. The engine/controller owners must identify which work executes
  against staged state and which notifications publish afterward. A blanket delay
  of every existing callback is not sufficient: callbacks that formerly observed
  an intermediate mutation cannot silently receive different state and be called
  equivalent. Unsupported participants must fail preparation without live writes.
- **Publish one complete in-session decision.** A synchronous, idempotent commit
  installs the prepared model changes, original journal updates and one correctly
  ordered native history item, then records a complete decision before external
  publication. All fallible planning/allocation/validation precedes publication;
  the engine must define the all-or-nothing installation boundary. Source identity,
  permission and cancellation checks still apply immediately before it.
- **Keep exact histories and identities.** Retain earlier unrelated manual/native
  history, including closure-backed visual/journal entries and valid style-pool
  references. Preserve loaded/lazy mappings, stable worksheet/formula unit IDs,
  existing file session and calculation/recovery policy. Redo invalidation follows
  ordinary native edit semantics; it must not discard additional prior history or
  use save/reopen as a shortcut. Future mutations use the same live authority.
- **Publish callbacks with retained outcomes.** Deliver every supported observer
  once in its defined order, retaining per-notification delivery state and reported
  failures. A throwing observer cannot erase the source decision, skip all later
  observers, or authorize unrelated reentrant writes. Read-only observers must
  never see an adopted prefix represented as a complete transaction. This needs an
  explicit supported engine publication mode, not suppressed callbacks or a hidden
  change to ordinary command delivery.
- **Reconcile, do not repeat.** Retain a private operation identity and immutable
  committed decision independently of a caller's acknowledgement. Exact commit or
  query replay returns that decision without invoking native handlers, appending
  history or delivering completed notifications again. Before adoption, abort is
  provably unchanged; after adoption, cancellation/disposal cannot turn the result
  into an abort. Uncertain outcomes retain the source lease until reconciled.
- **Release and cleanup are separate.** Release/attachment cleanup is retryable and
  cannot revoke a committed decision. An observer must not release the private
  source permit during publication. Keep queued load/save/close/replacement work
  outside the private authority until final settlement. No AI operation initiates
  saving; existing user-enabled autosave resumes according to its normal policy.

The source ledger here is retained in memory, as are canonical host receipts. It
does not promise crash recovery or external persistence atomicity and does not
write a file to make its decision durable. A journaled design satisfying these
requirements would avoid full workbook replacement, but still needs a supported
native model/history/publication transaction. The current held sequential inverse
does not have that engine primitive.

#### Reconciliation with the canonical strong host

No shared host API change is currently needed. The private source transaction must
fit the existing `AgentHostPort` strong protocol in this order:

1. Prepare and retain the real source transaction under its source-specific lease.
   `EditorHandle.reserveAgentOutput` is an output-target lock and cannot authorize
   source adoption. Assign exact source-operation and host-request identities.
2. Call `reserveOutputUndo` once for the captured output receipts. Require an
   acknowledged `locked: true` reservation before source adoption. Known-clean
   failure can abort the unchanged source. Unknown acquisition retains its exact
   preparation identity and source authority for reconciliation; cleanup of a
   different known lease cannot resolve it.
3. Commit the prepared source and query its retained complete decision if the
   acknowledgement is lost or publication throws. Only that complete decision
   authorizes `undoOutputs`. A source outcome that remains uncertain retains all
   locks; it must not use `releaseOutputUndo` as optimistic cleanup.
4. Commit outputs with the exact reservation. Lost output acknowledgement retries
   the same `undoOutputs` identity without applying the source inverse again. A
   host error or conflict after source commitment cannot be converted to a clean
   abort or a successful whole-run undo; retain the decision and barriers for exact
   reconciliation or a surfaced unresolved failure.
5. Once the host decision is known, retain the complete source/output receipt,
   finish source publication, release the private source lease and perform any
   required retryable attachment work. Then `releaseOutputUndo` finalizes the shell
   source barrier; `false` means outputs already committed and finalization
   succeeded. A failed release keeps the exact identity for retry.

If adoption provably never occurred, abort the prepared source and release the
acknowledged output reservation with the canonical abort path. Do not report
terminal abort until required cleanup is confirmed. For an in-flight or uncertain
host acquisition, reconcile its original preparation identity instead of acquiring
a replacement or assuming an absent reservation ID means no participant is locked.

#### Required acceptance before enabling mixed source/output undo

These are proposed test names, not claims of tests already implemented or passed.
They require actual supported native Sheets commands and a real strong host fixture
with mocked provider/transport failures, rather than a fake transactional adapter:

- `prepared mixed undo rejects unsupported native participants without changing
  source journal history or output tabs`
- `mixed undo holds native journal and lifecycle authority before interceptor
  capture and throughout source and output settlement`
- `mixed cell format rename and protection undo preserves manual native history
  stable formula units lazy mappings and file identity`
- `source publication records the complete decision before observers and drains
  later observers after a throw without authorizing reentrant mutation`
- `lost source acknowledgement replays one source decision without duplicate
  native effects history entries or observer delivery`
- `cancellation readonly and disposal before adoption abort unchanged while
  cancellation after adoption retains the committed decision`
- `known clean host preparation failure aborts while unknown acquisition retains
  source authority and the original preparation identity`
- `lost output acknowledgement replays the same reservation without another source
  inverse and release failure retains the finalization barrier`
- `queued manual save close and replacement resume only after private and shell
  release and mixed undo never initiates persistence`
- `mixed undo keeps native undo redo movement and complete journal callbacks at
  ninety nine one hundred and one hundred four format targets`

Required ownership is explicit: the native engine owner must supply/review the
transactional model/history/publication API and participant rules; Sheets source
and plugin-controller owners must implement real preparation, journal/lazy/formula
integration and any attachment lifecycle; this adapter lane can then implement
the private decision/replay coordinator against the unchanged root-owned strong
host. Visual/format/plugin internals outside this lane need owner allocation before
edits. This is remaining engineering, not a reason to weaken the host guarantee or
advertise mixed undo on the existing source-only lease.
