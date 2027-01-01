// SPDX-License-Identifier: Apache-2.0
/**
 * The sound output of Play and Record (docs/spec/music/editor.md, Transport), opened by the
 * user's press. What the user reads when there is none: `@gladoffice/ui/sound-output`.
 */

/** ms an output may take to open: a Bluetooth speaker needs some seconds to wake */
const OUTPUT_WAIT = 5000

export class SoundOutputError extends Error {
  override name = 'SoundOutputError'
  constructor() {
    super('The browser opened no sound output.')
  }
}

/**
 * Resumes a context, or fails when its clock has not started after `OUTPUT_WAIT`: Firefox
 * without an output device leaves `resume()` pending for good. `resumed`: a resume already
 * asked for, in the press.
 */
export async function openSound(
  context: AudioContext,
  resumed: Promise<void> = context.resume(),
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new SoundOutputError()), OUTPUT_WAIT)
  })
  try {
    await Promise.race([resumed, late])
  } finally {
    clearTimeout(timer)
  }
}
