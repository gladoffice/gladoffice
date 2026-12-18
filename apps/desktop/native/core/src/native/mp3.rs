// SPDX-License-Identifier: Apache-2.0
// Native MP3 encoding (docs/spec/native-compute.md, MP3 encoding): the web build's own encoder
// wrapper (tools/mp3-wasm, rusty_mp3) compiled natively: the same file, byte for byte on Linux.
use serde::Deserialize;
use serde_json::Value;

/// What `native_caps` lists under `mp3`.
pub fn caps() -> Value {
    true.into()
}

/// The nine MPEG-1, 2 and 2.5 rates (audio-core's MP3_OWN_RATES); the page resamples others.
const RATES: [u32; 9] = [
    8_000, 11_025, 12_000, 16_000, 22_050, 24_000, 32_000, 44_100, 48_000,
];
/// About 46 minutes of 48 kHz stereo (audio-core's NATIVE_MP3_FRAMES): the body and its
/// samples are both held while encoding, so a longer sound goes to the Worker, whose peak is
/// no higher than before.
const MAX_BYTES: usize = 1 << 30;

#[derive(Deserialize)]
struct Meta {
    rate: u32,
    /// 0 = the encoder's default (192); rusty_mp3 snaps it to the rate's MPEG version
    kbps: u32,
    /// 1 mono, 2 stereo
    channels: u16,
}

/// The interleaved samples of f32 little-endian `bytes`, every input checked first, so
/// nothing untested reaches the encoder.
fn samples(bytes: &[u8], meta: &Meta) -> Result<Vec<f32>, String> {
    if !RATES.contains(&meta.rate) {
        return Err(format!("{} Hz is not encoded natively.", meta.rate));
    }
    if meta.kbps != 0 && !(8..=320).contains(&meta.kbps) {
        return Err(format!("{} kbit/s is not encoded natively.", meta.kbps));
    }
    if !(1..=2).contains(&meta.channels) {
        return Err(format!(
            "{} channels are not encoded natively.",
            meta.channels
        ));
    }
    let frame = 4 * usize::from(meta.channels);
    if bytes.is_empty() || !bytes.len().is_multiple_of(frame) || bytes.len() > MAX_BYTES {
        return Err("The sound is not float samples of a size encoded natively.".into());
    }
    Ok(bytes
        .chunks_exact(4)
        .map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]]))
        .collect())
}

/// The MP3 file of checked samples; the encoder sanitizes them in place, with no copy.
fn encode_samples(pcm: Vec<f32>, meta: &Meta) -> Result<Vec<u8>, String> {
    gladoffice_mp3_wasm::encode_owned(pcm, meta.channels, meta.rate, meta.kbps)
        .map_err(|e| format!("MP3 encoding failed: {e:?}"))
}

#[cfg(test)]
fn encode(bytes: &[u8], meta: &Meta) -> Result<Vec<u8>, String> {
    encode_samples(samples(bytes, meta)?, meta)
}

pub async fn native_mp3_encode(meta: Value, body: Option<&[u8]>) -> Result<Vec<u8>, String> {
    let meta: Meta =
        serde_json::from_value(meta).map_err(|e| format!("The MP3 settings are not valid: {e}"))?;
    // decoded from the borrowed body here (a copy-speed pass), so the encode thread holds the
    // samples alone and no owned copy of the body is made
    let pcm = samples(body.ok_or("The request has no body.")?, &meta)?;
    super::blocking(move || encode_samples(pcm, &meta)).await?
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Interleaved stereo with values exact in f32 (k / 1024), so the page's test draws the
    /// same samples: packages/audio-core/tests/mp3-native.test.ts.
    fn tone(frames: usize) -> Vec<u8> {
        (0..frames * 2)
            .flat_map(|i| ((((i * 37) % 2001) as f32 - 1000.0) / 1024.0).to_le_bytes())
            .collect()
    }

    fn meta(rate: u32, kbps: u32) -> Meta {
        Meta {
            rate,
            kbps,
            channels: 2,
        }
    }

    /// The fixture is the web build's encoder (packages/audio-core/src/encoders/rusty_mp3.wasm)
    /// on this tone, written by packages/audio-core/tests/mp3-native.test.ts. The encoder
    /// calls sin, cos, powf and log10, which come from the system's maths library natively:
    /// with glibc the file is the same byte for byte; the MSVC and Apple libraries were never
    /// measured, so there only the frames must match (a constant bitrate makes the length
    /// independent of the sound).
    #[test]
    fn the_native_file_is_the_web_builds_byte_for_byte() {
        let file = encode(&tone(44_100), &meta(44_100, 128)).unwrap();
        let fixture =
            include_bytes!("../../../../../../packages/audio-core/tests/fixtures/tone-1s-128.mp3");
        assert_eq!(file.len(), fixture.len(), "the same frames");
        assert_eq!(file[..4], fixture[..4], "the same frame header");
        assert_eq!(file[36..40], fixture[36..40], "the Info tag");
        if cfg!(target_os = "linux") {
            assert!(file == fixture.as_slice(), "the same bytes");
        }
    }

    #[test]
    fn every_rate_and_bitrate_the_page_sends_encodes() {
        for rate in RATES {
            for kbps in [0, 8, 32, 96, 128, 192, 256, 320] {
                for channels in [1, 2] {
                    let what = format!("{rate} Hz {kbps} kbit/s {channels} ch");
                    let pcm = tone(rate as usize / 20);
                    let pcm = &pcm[..pcm.len() / 2 * usize::from(channels)];
                    let file = encode(
                        pcm,
                        &Meta {
                            rate,
                            kbps,
                            channels,
                        },
                    )
                    .expect(&what);
                    // channel mode 3 is mono: one channel stays one (audio.md, Bitrate)
                    assert_eq!(file[3] >> 6 == 3, channels == 1, "{what}");
                }
            }
        }
        // one stereo sample, silence, and values past full scale or not numbers
        encode(&tone(1), &meta(48_000, 0)).unwrap();
        encode(&[0; 8 * 4_000], &meta(44_100, 0)).unwrap();
        let wild: Vec<u8> = [
            f32::NAN,
            f32::INFINITY,
            f32::NEG_INFINITY,
            1e30,
            -7.0,
            f32::MIN_POSITIVE,
        ]
        .iter()
        .cycle()
        .take(2 * 3_000)
        .flat_map(|v| v.to_le_bytes())
        .collect();
        encode(&wild, &meta(32_000, 320)).unwrap();
    }

    #[test]
    fn a_bad_request_is_refused_before_the_encoder() {
        let pcm = tone(2_000);
        for rate in [0, 7_999, 22_000, 96_000, u32::MAX] {
            assert!(encode(&pcm, &meta(rate, 0)).is_err(), "{rate} Hz");
        }
        for kbps in [1, 7, 321, u32::MAX] {
            assert!(encode(&pcm, &meta(44_100, kbps)).is_err(), "{kbps} kbit/s");
        }
        for channels in [0, 3, 6] {
            let meta = Meta {
                rate: 44_100,
                kbps: 0,
                channels,
            };
            assert!(encode(&pcm, &meta).is_err(), "{channels} channels");
        }
        assert!(encode(&[], &meta(44_100, 0)).is_err(), "empty");
        // never written, so the pages are not touched: refused on its length
        assert!(
            encode(&vec![0; MAX_BYTES + 8], &meta(44_100, 0)).is_err(),
            "past 1 GiB"
        );
        assert!(
            encode(&pcm[..pcm.len() - 4], &meta(44_100, 0)).is_err(),
            "half a frame"
        );
        assert!(
            encode(&pcm[..3], &meta(44_100, 0)).is_err(),
            "not whole samples"
        );
        let mono = Meta {
            rate: 44_100,
            kbps: 0,
            channels: 1,
        };
        assert!(
            encode(&pcm[..pcm.len() - 4], &mono).is_ok(),
            "mono takes any whole sample"
        );
        assert!(encode(&pcm[..6], &mono).is_err(), "not whole mono samples");
    }

    /// A 5-minute stereo track at 44.1 kHz and 192 kbit/s, against the numbers in
    /// native-compute.md. Run with `-- --ignored --nocapture` in a release-like profile.
    #[test]
    #[ignore]
    fn mp3_bench() {
        let pcm = tone(44_100 * 300);
        let mut times: Vec<f64> = (0..3)
            .map(|_| {
                let start = std::time::Instant::now();
                encode(&pcm, &meta(44_100, 192)).unwrap();
                start.elapsed().as_secs_f64() * 1e3
            })
            .collect();
        times.sort_by(f64::total_cmp);
        println!(
            "5 min stereo: median {:.0} ms ({:.0}–{:.0})",
            times[1], times[0], times[2]
        );
    }
}
