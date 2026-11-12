// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  video: 'Video',
  play: 'Afspelen',
  pause: 'Pauzeren',
  frameBack: 'Vorig frame',
  frameForward: 'Volgend frame',
  position: 'Positie',
  speed: 'Snelheid',
  volume: 'Volume',
  mute: 'Dempen',
  unmute: 'Dempen opheffen',
  fullScreen: 'Volledig scherm',
  exitFullScreen: 'Volledig scherm sluiten',
  markStart: 'Begin instellen',
  markEnd: 'Einde instellen',
  clearPart: 'Fragment wissen',
  part: 'Fragment {start} – {end}',
  saveFrame: 'Frame opslaan als PNG',
  editFrame: 'Frame bewerken in Afbeelding',
  cannotPlay: 'Deze video kan niet in deze browser worden afgespeeld',
  saveFailed: 'Deze video kan niet in dit formaat worden opgeslagen',
} satisfies Record<keyof typeof en, string>
