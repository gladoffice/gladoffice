// SPDX-License-Identifier: Apache-2.0
// The template validator's checks of the elements that carry their own data (validate-rules.mjs
// checkElement): a 3D model's GLB (docs/spec/scene3d-embed.md), a light field's field
// (docs/spec/video.md, 14) and a code element's script, each with its picture. A file's light
// field is also made safe when it is read (lightfield/params.ts sanitizeField).

const PICTURE = /^data:image\/(png|jpeg|webp);/i

/** a picture, when there is one, is embedded */
const embedded = (poster) =>
  poster === undefined || (typeof poster === 'string' && PICTURE.test(poster))

/** a 3D model's problems, pushed to `errors` */
function model3dErrors(errors, el, where) {
  if (typeof el.src !== 'string' || !/^data:model\/gltf-binary;base64,/.test(el.src))
    errors.push(`${where}: model3d src must be a GLB data URL`)
  if (!el.camera || typeof el.camera !== 'object') errors.push(`${where}: model3d needs a camera`)
  if (!embedded(el.poster)) errors.push(`${where}: model3d poster must be an embedded picture`)
}

/** a light field's problems, pushed to `errors` */
function lightFieldErrors(errors, el, where) {
  const layers = el.field?.layers
  if (!Array.isArray(layers) || !layers.length || layers.length > 8)
    errors.push(`${where}: lightfield needs 1 to 8 layers`)
  else if (layers.some((l) => !['strands', 'dust', 'glow'].includes(l?.kind)))
    errors.push(`${where}: lightfield layer kind must be strands, dust or glow`)
  if (!embedded(el.poster)) errors.push(`${where}: lightfield poster must be an embedded picture`)
}

/** a code element's problems: its script travels inside the design (code-layer.md, 1) */
function codeErrors(errors, el, where) {
  if (typeof el.src !== 'string' || !el.src.startsWith('data:text/javascript;base64,'))
    errors.push(`${where}: a code element holds its script as a data URL`)
  if (typeof el.runtime !== 'string') errors.push(`${where}: a code element needs a runtime`)
  if (!embedded(el.poster)) errors.push(`${where}: code poster must be an embedded picture`)
}

/** each self-contained element type's check */
export const EMBEDDED_ERRORS = {
  model3d: model3dErrors,
  lightfield: lightFieldErrors,
  code: codeErrors,
}

/** Check an embedded clip and its optional picture. */
export function mediaErrors(errors, el, where) {
  if (el.kind !== 'video' && el.kind !== 'audio')
    errors.push(`${where}: media kind must be video or audio`)
  if (typeof el.src !== 'string' || !/^(?:data|blob):/.test(el.src))
    errors.push(`${where}: media src must be a data or blob URL`)
  if (typeof el.mimeType !== 'string') errors.push(`${where}: mimeType must be a string`)
  if (
    el.poster !== undefined &&
    !(typeof el.poster === 'string' && /^data:image\/(png|jpeg|webp|gif);/i.test(el.poster))
  )
    errors.push(`${where}: media poster must be an embedded picture`)
  if (el.fit !== undefined && el.fit !== 'cover') errors.push(`${where}: media fit must be cover`)
}
