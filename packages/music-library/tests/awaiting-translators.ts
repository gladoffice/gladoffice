// SPDX-License-Identifier: Apache-2.0
/**
 * Classical pieces and composers added after the last translation batch: they show their
 * English names until the translators' next package comes back (docs/spec/music-library.md,
 * Translations; AGENTS.md, Who does what). Remove an id when its translations are applied.
 */
export const AWAITING_TRANSLATORS = {
  /** piece ids without names and descriptions in zh, fr, es, ja and ko */
  pieces: [
    'classical-burgmuller-chevaleresque',
    'classical-chopin-mazurka-7-1',
    'classical-cottrau-santa-lucia',
    'classical-foster-beautiful-dreamer',
    'classical-handel-lascia',
    'classical-okano-haru-ogawa',
    'classical-scott-frog-legs',
    'classical-sousa-stars-stripes',
    'classical-stainer-god-rest',
    'classical-stainer-three-ships',
    'classical-verdi-aida-march',
    'classical-verdi-anvil',
    'classical-work-clock',
  ],
  /** composer ids (composers/composers.json) without names in the 19 translated languages */
  composers: ['cottrau', 'foster', 'james-scott', 'stainer', 'work'],
} as const
