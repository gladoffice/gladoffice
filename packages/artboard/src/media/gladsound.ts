// SPDX-License-Identifier: Apache-2.0
// A `.gladsound` where a document keeps a sound file (docs/spec/sound-effects.md, In Slides and Video).

export const GLADSOUND_ACCEPT = '.gladsound'

/** a chosen `.gladsound` as the WAV of its sound, any other file as it is; throws when it is damaged */
export async function renderedSound(file: File): Promise<File> {
  if (!/\.gladsound$/i.test(file.name)) return file
  const { soundFileWav } = await import('@gladoffice/music-core/sound-file')
  const wav = soundFileWav(new Uint8Array(await file.arrayBuffer()))
  return new File([wav as BlobPart], file.name.replace(/\.[^.]+$/, '.wav'), { type: 'audio/wav' })
}
