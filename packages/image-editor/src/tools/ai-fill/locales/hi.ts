// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  aiFill: 'AI',
  aiFillHint:
    'AI मॉडल से किसी वस्तु या दाग़ को हटाएँ। पहली बार इस्तेमाल करने पर मॉडल डाउनलोड होगा (लगभग 14 MB)।',
  aiFillHintInApp: 'Remove an object or blemish with an AI model.',
} satisfies Record<keyof typeof en, string>
