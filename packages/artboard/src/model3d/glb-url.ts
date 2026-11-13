// SPDX-License-Identifier: Apache-2.0
/**
 * The data URL a 3D model element holds its GLB in (docs/spec/scene3d-embed.md, The
 * element). The same pattern as `GLB_DATA_URL` of `@gladoffice/scene3d-core/embed`
 * (model3d.test.ts checks they agree). It is repeated here, without an import, because
 * the `.glad` schema is also read by the build's configuration, which Node loads
 * directly and which therefore must not reach another workspace package.
 */
export const GLB_DATA_URL = /^data:model\/gltf-binary;base64,/
