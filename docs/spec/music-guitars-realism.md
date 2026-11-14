<!-- SPDX-License-Identifier: Apache-2.0 -->

# Electric guitar and bass realism

This family-specific supplement to [music/synthesizer.md](music/synthesizer.md#realism) covers `cleanGuitar`,
`distortionGuitar`, `fingerBass`, and `slapBass`. The fitted acoustic guitars stay unchanged.

The clean guitar, distorted guitar and finger bass use a tuned lossy string, a magnetic
pickup comb, fitted harmonic excitation gains and amplitude envelopes, and a response fitted to CC0 recordings. The distorted voice includes nonlinear amplification and a
fitted cabinet response. Only numeric parameters ship, loaded through `Voice.data`;
recorded waveforms remain outside the repository. The reference manifest quotes the
licence from each recording's own page. References must be played instruments, not
synthesizer samples. Single-dynamic and sparse-pitch references do not establish accuracy
at unmeasured velocities and pitches.

Acceptance tests in `tests/instruments/guitars.test.ts`:

- `cleanGuitar decodes its fitted data and renders deterministically`
- `distortionGuitar decodes its fitted data and renders deterministically`
- `fingerBass decodes its fitted data and renders deterministically`
- `slapBass decodes its fitted data and renders deterministically`
- `slapBass fret contact changes the attack and fades with string decay`
- `distortionGuitar sustains while held`

Existing tuning, velocity, release, pickup and render-budget checks remain applicable.
The owner comparison uses identical pitches, dynamics and loudness for reference, new
synthesis and previous synthesis; corpus log-mel and MFCC scores accompany the demos.

## Reference sources

- Clean guitar: [FreePats FSBS clean](https://github.com/freepats/electric-guitar-FSBS-clean),
  Fender guitar recorded direct and processed through a clean amplifier.
- Distorted guitar: [FreePats FSBS dist1](https://github.com/freepats/electric-guitar-FSBS-dist1),
  the same Fender source through an amplifier and effects rack.
  Each library states: "Published under the terms of Creative Commons CC0 public domain dedication:"
- Finger bass: [Karoryfer Black And Blue Basses](https://github.com/sfzinstruments/karoryfer.black-and-blue-basses),
  Darkblack regular finger plucks, three dynamics; its `license` states "CC0 1.0 Universal".

The original audio and per-file URLs are in `samples/free/<instrument>/SOURCE.txt` outside
this repository. Only the fitted parameters are included here. The octave in Karoryfer's
file names is one higher than the sounding pitch; corpus pitches are checked against the
recorded fundamental, not inferred from the name alone.

No usable slap reference has been downloaded: the public-domain Jonpv Bitwig multisample
link is unavailable, and the CC0 Freesound real-bass recordings by tukyo.eth and CVLTIV8R
return HTTP 403 from the audio host. VINOGRZ's CC0 "Slap Bass" was rejected because its
item description identifies it as a subtractive synth. The slap voice instead adds a
unilateral displacement barrier and a short thumb impulse, inspired by Issanchou et al.,
[String/frets contacts in the electric bass sound: Simulations and experiments](https://doi.org/10.1016/j.apacoust.2017.07.021).
This reduced signal approximation is not their distributed modal solver, and it carries
no claim of measured agreement with real slap bass. The demo marks it without a reference.

The corpus maps FreePats soft/normal plucks to velocities 0.3/1 and Karoryfer p/mf/f
plucks to 0.3/0.6/1. These are velocity anchors, not calibrated acoustic dynamic markings.
Fitting searches a sparse time grid, then checks the complete shared log-mel score and
keeps the previous parameters if a candidate regresses. The report and demos use all
frames of the shared envelope/MFCC metric. String decay never shortens the fitting
window or acts as key release.

Cabinet filtering and modal cancellations make cross-preset treble ordering pitch dependent;
a fixed twofold treble ratio is not an acceptance criterion. `increasing distortion drive adds harmonics through the fitted cabinet`
compares the same guitar and cabinet at low and high drive instead.
Pickup movement changes modal cancellations with pitch; its acceptance check requires an
audible spectral change and stable tuning rather than a fixed twofold treble increase.

The corpus scores measure agreement with the fitting recordings, not unseen instruments.
The metric's per-band floor can hide steady harmonic imbalances in distorted notes;
retain the level-matched listening comparison even when the numeric score improves.

The fitted amplifier compresses string decay, so the distorted guitar uses the family
sustain check; key release must still damp it. Position controls apply bounded changes
to the measured modal response, preserving its fundamental when moving away from a
fitted cancellation notch.
