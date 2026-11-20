// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  aiFill: 'AI',
  aiFillHint: 'AI 모델로 물체나 잡티를 제거합니다. 처음 사용할 때 모델(약 14 MB)을 다운로드합니다.',
  aiFillHintInApp: 'Remove an object or blemish with an AI model.',
} satisfies Record<keyof typeof en, string>
