// SPDX-License-Identifier: Apache-2.0
// The in-app agent catalogs against the MCP server with the 3D switch on
// (docs/spec/agent-editors.md, Shared catalogs; docs/spec/scene3d.md, Feature switch).
import { vi } from 'vitest'
import { describeCatalogParity } from './catalog-parity'

vi.mock('@gladoffice/platform/features', () => ({
  FEATURE_3D: true,
  FEATURE_SVG: true,
  FEATURE_VIDEO: true,
  FEATURE_BETA_FORMATS: false,
  FEATURE_LIVING: false,
}))

describeCatalogParity()
