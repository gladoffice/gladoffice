// SPDX-License-Identifier: Apache-2.0
/**
 * Sound files Node cannot decode (docs/spec/audio.md, CLI and MCP): MP3, M4A/AAC, Ogg,
 * Opus and the sound of an MP4 or WebM go through the Audio editor's own decoder on the
 * CLI's design page in a local Chrome, Chromium or Edge (src/design-page-audio.ts). The
 * file goes in and the samples come back in base64 chunks under the DevTools message
 * limit, the latter as the headless export reads a page's file (`runPageExport`).
 */
import { basename } from 'node:path'
import { sniffCodec, type Channels } from '@gladoffice/audio-core'
import { designPageScript } from '../resources'
import { CliError, EXIT, unavailable, BROWSER_INSTALL_HINT } from '../result'
import { DiagramBrowser, findBrowser } from './diagrams'
import { runPageExport } from './headless-export'

/** bytes of the file per piece handed in (base64 makes a message of about 5.6 MB) */
const IN_BYTES = 4 * 1024 * 1024
/** a long file takes a while to decode (the page reports no progress meanwhile) */
const DECODE_MS = 300_000

interface BrowserDecoded {
  channels: Channels
  sampleRate: number
  bits: 16 | 24
  codec?: string
}

type PageAnswer =
  | {
      bytes: number
      sampleRate: number
      channels: number
      frames: number
      bits: 16 | 24
      codec?: string
    }
  | { failure: 'cannotDecode' | 'damaged'; message: string; bytes?: undefined }

/**
 * The samples of `bytes` decoded in the local browser. Without one: `unsupported`, naming
 * the formats that open without it and the next step; a file it cannot decode:
 * `conversion_failed` with the codec the container names.
 */
export async function decodeInBrowser(
  bytes: Uint8Array,
  file: string,
  find: () => string | null = () => findBrowser(),
): Promise<BrowserDecoded> {
  const name = basename(file)
  const executable = find()
  if (!executable)
    throw unavailable(
      `${name}: opening this sound file needs Chrome, Chromium or Edge (the editor's decoder runs there), and none was found; WAV and FLAC open without one`,
      'browser',
      {
        suggestion:
          'install Chrome or Chromium (or set CHROME_PATH to one), or convert the file to WAV or FLAC first',
        install_hint: BROWSER_INSTALL_HINT,
        detail: { supported: ['wav', 'flac'] },
      },
    )
  const browser = await DiagramBrowser.launch(executable, designPageScript).catch((err) => {
    throw new CliError(
      EXIT.conversion,
      `${name}: the browser did not start (${err instanceof Error ? err.message : String(err)})`,
      undefined,
      { reason: 'conversion_failed' },
    )
  })
  try {
    await browser.evaluate('gladofficeAudioIn(null)')
    for (let at = 0; at < bytes.length; at += IN_BYTES)
      await browser.limit(
        browser.evaluate(
          `gladofficeAudioIn(${JSON.stringify(Buffer.from(bytes.subarray(at, at + IN_BYTES)).toString('base64'))})`,
        ),
      )
    const { made, bytes: samples } = await runPageExport<PageAnswer>(
      browser,
      'gladofficeDecodeAudio()',
      { stallMs: DECODE_MS },
    )
    if ('failure' in made) {
      const codec = sniffCodec(bytes)
      throw new CliError(
        EXIT.conversion,
        made.failure === 'cannotDecode'
          ? `${name}: this browser cannot decode ${codec ? `the ${codec} codec` : 'this encoding'} (${made.message})`
          : `${name}: empty or damaged, or not a sound file the browser decodes (${made.message})`,
        undefined,
        {
          reason: 'conversion_failed',
          suggestion: 'convert the file to WAV or FLAC with another tool, then open that',
        },
      )
    }
    // a copy: the chunks' buffer need not sit on a 4-byte boundary
    const all = new Float32Array(samples.slice().buffer)
    const channels = Array.from({ length: made.channels }, (_, c) =>
      all.slice(c * made.frames, (c + 1) * made.frames),
    )
    return {
      channels,
      sampleRate: made.sampleRate,
      bits: made.bits,
      ...(made.codec ? { codec: made.codec } : {}),
    }
  } catch (err) {
    if (err instanceof CliError) throw err
    throw new CliError(
      EXIT.conversion,
      `${name}: decoding failed (${err instanceof Error ? err.message : String(err)})`,
      undefined,
      { reason: 'conversion_failed' },
    )
  } finally {
    await browser.close()
  }
}
