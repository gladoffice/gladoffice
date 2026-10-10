# Exact redaction text scope

## Observed defect

A real selected-text adapter test redacted `True` using individual native character
quads. Existing annotation cleanup derived one sensitive term per rectangle, so
single letters matched and removed an unrelated `Keep this note` annotation.
The same helper is used by manual char-quad redaction. Preserving that behavior
for compatibility is not acceptable; it is a real content-loss bug.

## Bounded repair contract

- A caller with a source-validated exact phrase may pass `ApplyOptions.sensitiveTerms`.
  The PDF agent passes only its validated captured text or unique exact text match.
  Empty/invalid/unbounded terms fail before annotation/content mutation.
- Without explicit terms, cleanup derives actual contiguous selected Unicode
  spans from the current page and individual quad geometry. Rectangle count does
  not define term count. Native multi-codepoint ligature characters stay in their
  source-text sequence.
- Only whitespace whose nonempty native advance-box center is geometrically selected bridges a phrase. Disconnected selected
  ranges or unselected intervening characters/whitespace remain separate terms.
- Deliberate single-character selections remain single-character terms. Geometric
  annotation removal and transitive sensitive widget/reply/popup cleanup retain
  their existing authority and semantics.
- No provider, save/export, or new live mutation authority is introduced.

The dedicated native regression covers manual and exact-term char-quads, spaces,
Unicode, a ToUnicode ligature, disconnected ranges, excluded whitespace,
single-character intent, fields/threads, unrelated annotations and invalid-term
fail-before-mutation. The new manual suite first reproduced five failures, including unrelated annotation
loss and missed genuinely selected single-character/disconnected text. After the
bounded span repair, all nine cases pass. The three-file scope/content/protection
slice passes 17/17, PDF TypeScript and focused ESLint pass. The original geometric,
thread/widget cleanup and encrypted manual-save regressions also remain green.
