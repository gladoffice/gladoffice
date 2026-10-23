<!-- SPDX-License-Identifier: Apache-2.0 -->

# Asian plucked strings and congas realism

This supplement covers only `koto`, `guzheng`, `pipa`, and `congas`; the other
presets in their family files retain their existing synthesis and attribution.

The three plucked strings use the shared commuted waveguide, with separate compact
parameter files loaded through `dataOf`. Their excitations contain a procedural
pick response and a fixed-frequency wooden body response. String losses depend on
register, and the guzheng has two polarizations. Pipa wheel tones excite the string
again with finger-to-finger variation instead of replaying one rendered pluck.
Existing parameter names and playing-technique mappings remain available.

No usable unrestricted real recordings were found for the three plucked strings
after checking VCSL, FreePats, sfzinstruments, and public-domain search results.
Their parameters are acoustic estimates, informed by Ando's koto modes (via
Coaldrake, 2012), Zhang et al.'s guzheng waveguide (2019), Yang and Tsai's guzheng
plucking-position study (2013), and Chen and Huang's pipa model (2011). These
presets have previous/current listening comparisons and no recording score.

Congas use modes and transient-noise parameters derived from the CC0 FreePats
World Percussion 2020-09-05 conga recordings, originally by Versilian Studios.
Open and muted strokes are measured separately. Slap is a modeled articulation;
the reference bank does not identify a slap recording. MIDI classes 0–3 select
open, 4–7 slap, and 8–11 muted. Reference files and provenance stay outside git.
Only parameters ship, each instrument below 50,000 bytes.

Acceptance tests in `tests/instruments/asia.test.ts`:

- `koto decodes its acoustic model and renders deterministically`
- `guzheng decodes its acoustic model and renders deterministically`
- `pipa decodes its acoustic model and renders deterministically`
- `Asian plucks change their body colour without moving the string pitch`
- `pipa wheel strokes vary with the event seed and remain repeatable`

Acceptance tests in `tests/instruments/hand-drums.test.ts`:

- `congas decode their measured modes and render deterministically`
- `congas open strokes ring at the measured head modes`

The existing family tests cover playable tuning, finite signals at parameter
limits, clean endings, stroke selection, and the 35/20 ms per note-second budgets.
