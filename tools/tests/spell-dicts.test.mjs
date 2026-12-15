// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { newestDictionaries } from '../spell-dicts.mjs'

test("each language's newest dictionary is served, without the test language", () => {
  assert.deepEqual(
    newestDictionaries([
      'uk-UA-4-0.bdic',
      'uk-UA-5-0.bdic',
      'en-GB-oxendict-10-2.bdic',
      'en-GB-10-2.bdic',
      'sh-3-0.bdic',
      'sh-4-0.bdic',
      'de-DE-3-0.bdic',
      'de-DE-3-1.bdic',
      'xx-XX-3-0.bdic',
      'de_DE_neu.dic',
      'af_ZA/README_af_ZA.txt',
    ]),
    [
      'de-DE-3-1.bdic',
      'en-GB-10-2.bdic',
      'en-GB-oxendict-10-2.bdic',
      'sh-4-0.bdic',
      'uk-UA-5-0.bdic',
    ],
  )
})
