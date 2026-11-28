// SPDX-License-Identifier: Apache-2.0
/** The style catalogue (data/styles.json), typed. */
import stylesJson from '../../data/styles.json'

type Axis =
  'luminance' | 'nature' | 'fidelity' | 'intensity' | 'maturity' | 'boldness' | 'sweetness' | 'era'
type Vector = Record<Axis, number>

export interface Style {
  id: string
  family: string
  name: { zh: string; en: string; fr?: string }
  tags: string[]
  temperament: Vector
  temperamentStatus: string
  prompt: string
  avoid: string
  note: string | null
  method: string
  regions: string[]
  breadth: 'general' | 'niche'
  stimulus: boolean
  batch: number | null
  copyVoice?: boolean
}

export const DATA = {
  styles: stylesJson as unknown as Style[],
}
