// SPDX-License-Identifier: Apache-2.0
// The first import of every page entry: the narrow `default` Trusted Types policy
// (script URLs from this origin or blob: only) exists before any module starts a worker
// (docs/spec/architecture.md, Trusted Types step 4).
import { installDefaultPolicy } from '@gladoffice/platform/trusted-types'

installDefaultPolicy()
