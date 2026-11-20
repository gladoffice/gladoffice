// SPDX-License-Identifier: Apache-2.0
/**
 * The formats that ship in Beta (docs/spec/architecture.md, Feature switches): with
 * FEATURE_BETA_FORMATS off, as in the Alpha build, the CLI and the MCP server have no read
 * tool for them and no route, category or guide line names them. Their code stays.
 */
import { FEATURE_3D, FEATURE_BETA_FORMATS } from '@gladoffice/platform/features'

/** Pages, Numbers, Keynote, Visio, Publisher, DjVu, XPS and DXF */
const BETA_EXTENSIONS = new Set([
  'pages',
  'numbers',
  'key',
  'vsdx',
  'vsd',
  'pub',
  'djvu',
  'djv',
  'xps',
  'oxps',
  'dxf',
])

/** the viewer commands that read only Beta formats */
export const BETA_COMMANDS: readonly string[] = ['paged', 'cad']

/** whether a source extension is offered by this build */
export function formatShown(ext: string, withBeta = FEATURE_BETA_FORMATS): boolean {
  return withBeta || !BETA_EXTENSIONS.has(ext)
}

/** whether a batch category is offered: the Beta viewers' with the switch, `model` with 3D */
export function categoryShown(
  category: string,
  withBeta = FEATURE_BETA_FORMATS,
  with3d = FEATURE_3D,
): boolean {
  if (category === 'model') return with3d
  return withBeta || !BETA_COMMANDS.includes(category)
}
