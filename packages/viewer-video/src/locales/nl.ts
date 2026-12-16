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
  damaged: 'Dit bestand lijkt beschadigd of is geen videobestand',
  noPicture:
    'Deze browser kan het beeld van deze video niet weergeven. Het geluid speelt wel door.',
  noPictureSilent: 'Deze browser kan het beeld van deze video niet weergeven',
  saveFailed: 'Deze video kan niet in dit formaat worden opgeslagen',
  noSound:
    'Deze browser kan het geluid voor {format} niet coderen: de opgeslagen video heeft geen geluid',
  scaledDown:
    'Deze browser kan {format} niet coderen bij deze videogrootte: opgeslagen als {width} × {height}',
  // English until translated
  opusSound:
    'Het geluid is in Opus omdat deze browser niet in AAC kan coderen. Sommige spelers en apps kunnen het mogelijk niet afspelen',
  // English until translated
  gifTitle: 'Opslaan als GIF',
  gifWidth: 'Breedte',
  gifFrameRate: 'Framesnelheid',
  gifFps: '{n} fps',
  save: 'Opslaan',
  cancel: 'Annuleren',
  close: 'Sluiten',
} satisfies Record<keyof typeof en, string>
