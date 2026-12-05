// SPDX-License-Identifier: Apache-2.0
// The template validator's checks of a shape's or line's compound line and dash (validate-rules.mjs
// checkStyleFields). A file's stroke fields are also made safe when it is read (export/glad-stroke.ts).

const COMPOUNDS = new Set(['dbl', 'thickThin', 'thinThick', 'tri'])

/** a compound line's or dash's problems, pushed to `errors` */
export function strokeFieldErrors(errors, el, where) {
  if (el.strokeCompound !== undefined && !COMPOUNDS.has(el.strokeCompound))
    errors.push(`${where}: bad strokeCompound`)
  // the renderers read `values`: a bare word ("dash") would crash the canvas
  const dash = el.strokeDash
  if (
    dash !== undefined &&
    !(
      dash &&
      typeof dash === 'object' &&
      typeof dash.preset === 'string' &&
      Array.isArray(dash.values) &&
      dash.values.length > 0 &&
      dash.values.every((v) => Number.isFinite(v) && v >= 0)
    )
  )
    errors.push(
      `${where}: strokeDash must be { preset, values } (dash lengths in stroke widths), not ${JSON.stringify(dash)}`,
    )
}
