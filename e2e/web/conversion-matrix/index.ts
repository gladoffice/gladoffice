// SPDX-License-Identifier: Apache-2.0
// The sections of the conversion matrix: each worker's list of cases in its own file.
import type { MatrixCase } from './case'
import { office } from './office'
import { viewers } from './viewers'

export const sections: Record<string, MatrixCase[]> = { office, viewers }
