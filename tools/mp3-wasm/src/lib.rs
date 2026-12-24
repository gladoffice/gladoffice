// SPDX-License-Identifier: Apache-2.0
//! Mono or stereo CBR encoder. The host pushes the PCM in pieces (`open_mp3`, `push_mp3`,
//! `finish_mp3`) and owns the returned MP3 handle. The desktop app
//! calls `encode` natively (docs/spec/native-compute.md, MP3 encoding).
use rusty_mp3::encode::lametag;
use rusty_mp3::{Error, Mp3Encoder, Mp3EncoderConfig};

// Upstream silences NaN but clamps infinities and finite input to +/-8.
fn sanitize(value: f32) -> f32 {
    if value.is_finite() {
        value.clamp(-1.0, 1.0)
    } else {
        0.0
    }
}

/// The bitrate when the host names none (0): the one every caller had before the choice.
const DEFAULT_KBPS: u32 = 192;

/// The MP3 file of `pcm`, one channel or two interleaved, at `rate` (one of the nine MPEG-1,
/// 2 and 2.5 rates, which chooses the version), constant `kbps` (0 = 192), which rusty_mp3
/// snaps to that version's table.
pub fn encode(pcm: &[f32], channels: u16, rate: u32, kbps: u32) -> Result<Vec<u8>, Error> {
    encode_owned(pcm.to_vec(), channels, rate, kbps)
}

/// `encode` on samples the caller gives up, sanitized in place: no second copy of a long sound.
pub fn encode_owned(
    mut pcm: Vec<f32>,
    channels: u16,
    rate: u32,
    kbps: u32,
) -> Result<Vec<u8>, Error> {
    let mut encoder = open(kbps);
    push(&mut encoder, &mut pcm, channels, rate)?;
    drop(pcm);
    finish(encoder)
}

fn open(kbps: u32) -> Mp3Encoder {
    Mp3Encoder::new(Mp3EncoderConfig {
        bitrate_kbps: if kbps == 0 { DEFAULT_KBPS } else { kbps },
        vbr_quality: None,
    })
}

/// Encodes the next piece of the sound, sanitized in place; pieces of any whole number of
/// samples per channel give the file of one push.
fn push(encoder: &mut Mp3Encoder, pcm: &mut [f32], channels: u16, rate: u32) -> Result<(), Error> {
    // upstream reads any count past two as stereo frames of that many interleaved samples
    if !(1..=2).contains(&channels) {
        return Err(Error::unsupported("mp3 encode: one or two channels"));
    }
    for value in pcm.iter_mut() {
        *value = sanitize(*value);
    }
    encoder.push_pcm_f32(pcm, channels, rate)
}

fn finish(mut encoder: Mp3Encoder) -> Result<Vec<u8>, Error> {
    // Finish flushes the audio and completes the queued tag before we drain it.
    encoder.finish();
    let mut bytes = Vec::new();
    loop {
        match encoder.next_packet() {
            Ok(packet) => {
                bytes.extend_from_slice(&packet);
            }
            Err(Error::Eof) => break,
            Err(error) => return Err(error),
        }
    }
    name_tag_xing(&mut bytes);
    Ok(bytes)
}

/// Apple's decoder takes the length of an `Info` (constant bitrate) file from its bytes over
/// the average frame size and ignores the tag's frame count. rusty_mp3 never pads a frame, so
/// at 44.1 kHz that cut the end off every sound in Safari (0.3 s of 71 s at 64 kbit/s). Under
/// the name `Xing` it takes the count, as every other decoder does under either name.
fn name_tag_xing(bytes: &mut [u8]) {
    // the side info before the tag is all zeros, so the first match is the tag
    let head = &bytes[..bytes.len().min(64)];
    let Some(tag) = head.windows(4).position(|name| name == b"Info") else {
        return;
    };
    bytes[tag..tag + 4].copy_from_slice(b"Xing");
    // the tag's own checksum ends it: 120 bytes of Xing fields, then 36 of LAME's
    let crc_at = tag + 120 + 34;
    let crc = lametag::crc16(0, &bytes[..crc_at]);
    bytes[crc_at..crc_at + 2].copy_from_slice(&crc.to_be_bytes());
}

#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub extern "C" fn alloc_pcm(samples: usize) -> *mut f32 {
    Box::into_raw(vec![0.0f32; samples].into_boxed_slice()) as *mut f32
}

/// An encoder of constant `kbps` (snapped to the nearest rate of the MPEG version the sound's
/// rate chooses; 0 is 192), for `push_mp3` and then `finish_mp3`.
#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub extern "C" fn open_mp3(kbps: u32) -> *mut Mp3Encoder {
    Box::into_raw(Box::new(open(kbps)))
}

/// False when the encoder refuses the rate.
///
/// # Safety
/// `encoder` must be live, from open_mp3. `ptr` and `samples` must describe a live allocation
/// returned by alloc_pcm, filled with f32 values, one channel (`channels` 1) or two
/// interleaved; the host keeps it and may fill it again.
#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub unsafe extern "C" fn push_mp3(
    encoder: *mut Mp3Encoder,
    ptr: *mut f32,
    samples: usize,
    rate: u32,
    channels: u32,
) -> bool {
    let pcm = std::slice::from_raw_parts_mut(ptr, samples);
    push(&mut *encoder, pcm, if channels == 1 { 1 } else { 2 }, rate).is_ok()
}

/// The MP3 file's handle, or null.
///
/// # Safety
/// `encoder` must be live, from open_mp3; it is taken over and freed here.
#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub unsafe extern "C" fn finish_mp3(encoder: *mut Mp3Encoder) -> *mut Vec<u8> {
    match finish(*Box::from_raw(encoder)) {
        Ok(bytes) => Box::into_raw(Box::new(bytes)),
        Err(_) => std::ptr::null_mut(),
    }
}

/// # Safety
/// `handle` must be a live handle returned by finish_mp3.
#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub unsafe extern "C" fn mp3_ptr(handle: *const Vec<u8>) -> *const u8 {
    (*handle).as_ptr()
}

/// # Safety
/// `handle` must be a live handle returned by finish_mp3.
#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub unsafe extern "C" fn mp3_len(handle: *const Vec<u8>) -> usize {
    (*handle).len()
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusty_mp3::header::{FrameHeader, MpegVersion};

    const ENCODER_DELAY: usize = 528;
    /// MPEG-2.5, MPEG-2 and MPEG-1, low to high
    const RATES: [u32; 9] = [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000];

    fn version_of(rate: u32) -> MpegVersion {
        match rate {
            32000 | 44100 | 48000 => MpegVersion::V1,
            16000 | 22050 | 24000 => MpegVersion::V2,
            _ => MpegVersion::V2_5,
        }
    }

    /// interleaved sines, a different pitch in each channel
    fn tone(frames: usize, channels: u16) -> Vec<f32> {
        let channels = channels as usize;
        (0..frames * channels)
            .map(|i| {
                let step = if i % channels == 0 { 0.04 } else { 0.07 };
                ((i / channels) as f32 * step).sin() * 0.5
            })
            .collect()
    }

    /// every frame's header and where it starts; the frames fill the file exactly
    fn frames(bytes: &[u8]) -> Vec<(usize, FrameHeader)> {
        let mut out = Vec::new();
        let mut offset = 0;
        while offset < bytes.len() {
            let header = FrameHeader::parse(bytes[offset..offset + 4].try_into().unwrap()).unwrap();
            let size = header.frame_size();
            out.push((offset, header));
            offset += size;
        }
        assert_eq!(offset, bytes.len());
        out
    }

    /// where the first frame's Xing/Info tag starts: past the header and the side info
    fn tag_at(bytes: &[u8]) -> usize {
        let mono = bytes[3] >> 6 == 3;
        let side = match (version_of_header(bytes), mono) {
            (MpegVersion::V1, false) => 32,
            (MpegVersion::V1, true) | (_, false) => 17,
            (_, true) => 9,
        };
        4 + side
    }

    fn version_of_header(bytes: &[u8]) -> MpegVersion {
        FrameHeader::parse(bytes[0..4].try_into().unwrap())
            .unwrap()
            .version
    }

    #[test]
    fn sanitizes_stereo_pcm_without_adding_samples() {
        let input = [f32::NAN, f32::INFINITY, f32::NEG_INFINITY, 2.0, -2.0, 0.25];
        let prepared: Vec<f32> = input.iter().map(|&v| sanitize(v)).collect();
        assert_eq!(prepared, [0.0, 0.0, 0.0, 1.0, -1.0, 0.25]);
    }

    // CRC-16/ARC: the LAME tag and music checksums use reflected polynomial 0xA001.
    fn crc16(data: &[u8]) -> u16 {
        let mut crc = 0u16;
        for &byte in data {
            crc ^= u16::from(byte);
            for _ in 0..8 {
                crc = if crc & 1 == 0 {
                    crc >> 1
                } else {
                    (crc >> 1) ^ 0xA001
                };
            }
        }
        crc
    }

    #[test]
    fn flushes_short_inputs_with_an_exact_xing_tag() {
        for channels in [1u16, 2] {
            for rate in RATES {
                let spf = version_of(rate).samples_per_frame();
                for length in [1, spf - 1, spf, spf + 1, rate as usize / 20] {
                    let what = format!("{channels} ch {rate} Hz {length} samples");
                    let bytes = encode(&tone(length, channels), channels, rate, 0).unwrap();
                    let tag = tag_at(&bytes);
                    assert_eq!(&bytes[tag..tag + 4], b"Xing", "{what}");
                    let count = |at: usize| {
                        u32::from_be_bytes(bytes[at..at + 4].try_into().unwrap()) as usize
                    };
                    assert_eq!(count(tag + 4), 15, "{what}");
                    let audio_frames = count(tag + 8);
                    let all = frames(&bytes);
                    assert_eq!(audio_frames, all.len() - 1, "{what}");
                    assert!(audio_frames >= 2, "{what}");
                    assert_eq!(count(tag + 12), bytes.len(), "{what}");
                    let tag_size = all[0].1.frame_size();
                    let extension = tag + 120; // Xing fields, TOC and quality precede LAME.
                    assert_eq!(&bytes[extension..extension + 9], b"LAMErusty", "{what}");
                    let delay = (usize::from(bytes[extension + 21]) << 4)
                        | usize::from(bytes[extension + 22] >> 4);
                    let padding = (usize::from(bytes[extension + 22] & 15) << 8)
                        | usize::from(bytes[extension + 23]);
                    let crc_at =
                        |at: usize| u16::from_be_bytes(bytes[at..at + 2].try_into().unwrap());
                    assert_eq!(
                        crc_at(extension + 32),
                        crc16(&bytes[tag_size..]),
                        "music CRC {what}"
                    );
                    assert_eq!(
                        crc_at(extension + 34),
                        crc16(&bytes[..extension + 34]),
                        "tag CRC {what}"
                    );
                    // an MPEG-2 or 2.5 input under 95 samples is primed a little more, so
                    // FFmpeg's start skip and end trim never meet in one frame
                    let extra = rusty_mp3::encode::lametag::extra_priming(length as u64, spf);
                    assert_eq!(extra > 0, spf == 576 && length < 95, "{what}");
                    assert_eq!(delay, ENCODER_DELAY + extra, "{what}");
                    assert_eq!(padding, audio_frames * spf - length - delay, "{what}");
                    assert!(padding < 4096, "{what}");
                }
            }
        }
    }

    #[test]
    fn keeps_mono_and_every_mpeg_rate() {
        // docs/spec/audio.md, Bitrate: an MP3 written back into itself keeps its channels
        // and rate (owner decision, 2026-12-18)
        for channels in [1u16, 2] {
            for rate in RATES {
                let what = format!("{channels} ch {rate} Hz");
                let pcm = tone(rate as usize / 4, channels);
                let bytes = encode(&pcm, channels, rate, 0).unwrap();
                for (offset, header) in frames(&bytes) {
                    assert_eq!(header.sample_rate, rate, "{what}");
                    assert_eq!(header.version, version_of(rate), "{what}");
                    let mode = bytes[offset + 3] >> 6;
                    if channels == 1 {
                        assert_eq!(mode, 3, "mono {what}");
                    } else {
                        assert_eq!(mode, 1, "joint stereo {what}");
                    }
                }
                // the file decodes back to sound with the same channels and rate
                let mut decoder = rusty_mp3::Mp3Decoder::new();
                decoder.push(&bytes);
                decoder.flush();
                let mut decoded = Vec::new();
                loop {
                    match decoder.next_frame() {
                        Ok(frame) => {
                            assert_eq!(frame.channels, channels, "{what}");
                            assert_eq!(frame.sample_rate, rate, "{what}");
                            decoded.extend(frame.samples);
                        }
                        Err(Error::Eof) => break,
                        Err(error) => panic!("{what}: {error:?}"),
                    }
                }
                let rms =
                    |s: &[f32]| (s.iter().map(|v| v * v).sum::<f32>() / s.len() as f32).sqrt();
                let (heard, sent) = (rms(&decoded), rms(&pcm));
                assert!(
                    heard > sent * 0.7 && heard < sent * 1.3,
                    "{what}: rms {heard} of {sent}"
                );
            }
        }
    }

    #[test]
    fn refuses_other_channel_counts() {
        for channels in [0u16, 3, 6] {
            assert!(
                encode(&tone(1152, 2), channels, 44100, 0).is_err(),
                "{channels}"
            );
        }
    }

    /// the second frame's bitrate: the first is the tag
    fn kbps_of(bytes: &[u8]) -> u32 {
        frames(bytes)[1].1.bitrate_kbps
    }

    #[test]
    fn writes_the_asked_constant_bitrate() {
        let pcm = tone(44100, 2);
        for kbps in [96, 128, 192, 256, 320] {
            assert_eq!(kbps_of(&encode(&pcm, 2, 44100, kbps).unwrap()), kbps);
        }
        assert_eq!(kbps_of(&encode(&pcm, 2, 44100, 0).unwrap()), DEFAULT_KBPS);
        assert!(
            encode(&pcm, 2, 44100, 96).unwrap().len() < encode(&pcm, 2, 44100, 192).unwrap().len()
        );
    }

    #[test]
    fn snaps_the_bitrate_to_the_versions_table() {
        // MPEG-1 has 32 to 320 kbit/s; MPEG-2 and 2.5 have 8 to 160
        for (rate, channels, asked, written) in [
            (44100, 1, 320, 320),
            (44100, 2, 8, 32),
            (22050, 1, 0, 160),
            (22050, 1, 192, 160),
            (24000, 2, 320, 160),
            (16000, 1, 144, 144),
            (11025, 1, 8, 8),
            (8000, 2, 64, 64),
        ] {
            let bytes = encode(&tone(rate as usize / 2, channels), channels, rate, asked).unwrap();
            assert_eq!(
                kbps_of(&bytes),
                written,
                "{rate} Hz {channels} ch {asked} kbit/s"
            );
        }
    }

    #[test]
    fn the_owned_samples_encode_as_the_borrowed_ones() {
        let pcm: Vec<f32> = (0..8820)
            .map(|i| match i % 97 {
                0 => f32::NAN,
                1 => f32::INFINITY,
                2 => -3.0,
                _ => (i as f32 * 0.04).sin() * 0.5,
            })
            .collect();
        for channels in [1, 2] {
            assert_eq!(
                encode_owned(pcm.clone(), channels, 44100, 128).unwrap(),
                encode(&pcm, channels, 44100, 128).unwrap()
            );
        }
    }

    #[test]
    fn pieces_encode_as_one_push() {
        for (channels, rate, kbps) in [(2u16, 44100, 192), (1, 22050, 64), (2, 48000, 320)] {
            for frames in [0, 1, 5000, 48000] {
                let pcm = tone(frames, channels);
                let mut encoder = open(kbps);
                push(&mut encoder, &mut [], channels, rate).unwrap();
                for piece in pcm.clone().chunks_mut(1001 * usize::from(channels)) {
                    push(&mut encoder, piece, channels, rate).unwrap();
                }
                assert!(
                    finish(encoder).unwrap() == encode(&pcm, channels, rate, kbps).unwrap(),
                    "{channels} ch {rate} Hz {frames} samples"
                );
            }
        }
    }

    #[test]
    fn encodes_deterministically() {
        for channels in [1, 2] {
            let pcm = tone(4410, channels);
            for rate in RATES {
                assert_eq!(
                    encode(&pcm, channels, rate, 0).unwrap(),
                    encode(&pcm, channels, rate, 0).unwrap()
                );
            }
        }
    }
}
