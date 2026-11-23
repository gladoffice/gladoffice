// SPDX-License-Identifier: MIT
// The templates whose figures Dot is re-casting (owner, 2026-11-22, SW2): the figure round's
// checks (figure order, level cameras, ground contact; docs/spec/svg-asset-library.md, 13)
// report their hits but neither refuse nor change them until the fixed versions are imported.
// Remove an id when its re-cast lands and the checks pass on it.
// None waits now (2026-11-23).
export const FIGURE_PENDING = new Set([])
