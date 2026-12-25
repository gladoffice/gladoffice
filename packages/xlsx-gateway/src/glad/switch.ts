// SPDX-License-Identifier: Apache-2.0
// `if (GLAD) return ours.name(…)`, the first line of an upstream function, hands its calls to ours
// (UPSTREAM.md): upstream's text stays below it, so that an update merges. A constant of type
// boolean, as TypeScript no longer checks what stands after a plain return.
export const GLAD: boolean = true
