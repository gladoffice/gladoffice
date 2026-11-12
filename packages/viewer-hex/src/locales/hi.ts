// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notice: 'यह फ़ॉर्मैट नहीं खोला जा सकता; हेक्स में दिखाया गया',
  size: 'आकार: {size}',
  type: 'प्रकार: {type}',
  unknown: 'अज्ञात',
  dump: 'हेक्स डंप',
} satisfies Record<keyof typeof en, string>
