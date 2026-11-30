// SPDX-License-Identifier: Apache-2.0
/**
 * Old files after a preset or a parameter is renamed or removed (docs/spec/music/format-ops.md,
 * File format › Renamed and removed instruments). Add an entry in the change that renames or
 * removes; each entry stays for good, and an old name is never reused for another sound.
 */
import {
  PRESETS,
  defaultParams,
  defaultTracks,
  paramSpecs,
  type InstrumentPreset,
  type Track,
} from './model'

/** Presets renamed after Alpha: old name → new name. None so far. */
export const PRESET_RENAMES: Record<string, InstrumentPreset> = {}

/** Parameters renamed after Alpha, per preset under its current name: old name → new name. */
export const PARAM_RENAMES: Partial<Record<InstrumentPreset, Record<string, string>>> = {}

/** Presets removed after Alpha: old name → the nearest preset left, of the same family. */
export const REMOVED_PRESETS: Record<string, InstrumentPreset> = {}

const own = <T>(table: Record<string, T> | undefined, key: string): T | undefined =>
  table && Object.hasOwn(table, key) ? table[key] : undefined

/** Whether this version has the preset (a name such as `toString` is not one). */
export const knownPreset = (preset: string): preset is InstrumentPreset =>
  Object.hasOwn(PRESETS, preset)

/**
 * The instrument as this version names it: a renamed preset, with its renamed parameters
 * under their new names. A parameter whose new name is also written keeps both as written.
 */
export function renamedInstrument<T extends { preset: string; params: Record<string, number> }>(
  instrument: T,
): T {
  const preset = own(PRESET_RENAMES, instrument.preset) ?? instrument.preset
  const renames = own(PARAM_RENAMES, preset)
  if (preset === instrument.preset && !renames) return instrument
  const params: Record<string, number> = {}
  for (const [name, value] of Object.entries(instrument.params)) {
    const renamed = own(renames, name)
    params[renamed !== undefined && !Object.hasOwn(instrument.params, renamed) ? renamed : name] =
      value
  }
  return { ...instrument, preset, params }
}

/**
 * The preset's parameters as they play: the track's values clamped to their ranges, defaults
 * for any it leaves out. A name the preset does not have is left out, and so are an unknown
 * preset's own.
 */
export function effectiveParams(track: Pick<Track, 'instrument'>): Record<string, number> {
  const { preset, params } = track.instrument
  const out = defaultParams(preset)
  if (!knownPreset(preset)) return out
  const specs = paramSpecs(preset)
  for (const k in out)
    if (Object.hasOwn(params, k))
      out[k] = Math.min(specs[k]!.max, Math.max(specs[k]!.min, params[k]!))
  return out
}

let roleDefaults: Map<string, InstrumentPreset> | undefined

/**
 * What a track whose preset this version does not know plays as: the preset a removed one
 * names, else the preset a new score's track of its role has, else the piano.
 */
export function fallbackPreset(
  track: Pick<Track, 'instrument'> & Partial<Pick<Track, 'role'>>,
): InstrumentPreset {
  const removed = own(REMOVED_PRESETS, track.instrument.preset)
  if (removed) return removed
  if (!roleDefaults) {
    roleDefaults = new Map()
    for (const t of defaultTracks())
      if (t.role && !roleDefaults.has(t.role)) roleDefaults.set(t.role, t.instrument.preset)
  }
  return (track.role && roleDefaults.get(track.role)) || 'piano'
}
