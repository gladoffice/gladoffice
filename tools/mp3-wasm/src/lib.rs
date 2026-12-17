// SPDX-License-Identifier: Apache-2.0
//! One-shot stereo CBR encoder. `encode_mp3` takes over the PCM the host filled; the host owns
//! the returned MP3 handle. The desktop app
//! calls `encode` natively (docs/spec/native-compute.md, MP3 encoding).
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

/// The MP3 file of interleaved stereo `pcm` at `rate`, constant `kbps` (0 = 192).
pub fn encode(pcm: &[f32], rate: u32, kbps: u32) -> Result<Vec<u8>, Error> {
    encode_owned(pcm.to_vec(), rate, kbps)
}

/// `encode` on samples the caller gives up, sanitized in place: no second copy of a long sound.
pub fn encode_owned(mut pcm: Vec<f32>, rate: u32, kbps: u32) -> Result<Vec<u8>, Error> {
    for value in &mut pcm {
        *value = sanitize(*value);
    }
    let mut encoder = Mp3Encoder::new(Mp3EncoderConfig {
        bitrate_kbps: if kbps == 0 { DEFAULT_KBPS } else { kbps },
        vbr_quality: None,
    });
    encoder.push_pcm_f32(&pcm, 2, rate)?;
    drop(pcm);
    // Finish flushes the audio and completes the queued Info tag before we drain it.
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
    Ok(bytes)
}

#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub extern "C" fn alloc_pcm(samples: usize) -> *mut f32 {
    Box::into_raw(vec![0.0f32; samples].into_boxed_slice()) as *mut f32
}

/// # Safety
/// `ptr` and `samples` must describe a live allocation returned by alloc_pcm.
#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub unsafe extern "C" fn free_pcm(ptr: *mut f32, samples: usize) {
    drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(
        ptr, samples,
    )));
}

/// # Safety
/// `ptr` and `samples` must describe a live allocation returned by alloc_pcm, filled with
/// interleaved stereo f32 values. It is taken over and freed here, so the host never calls
/// free_pcm on it: a long sound is not copied a second time (`encode_owned`). `kbps` is the
/// constant bitrate (snapped to the nearest MPEG rate); 0, as a host that passes only three
/// arguments gives, is 192.
#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub unsafe extern "C" fn encode_mp3(
    ptr: *mut f32,
    samples: usize,
    rate: u32,
    kbps: u32,
) -> *mut Vec<u8> {
    let pcm = Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, samples)).into_vec();
    match encode_owned(pcm, rate, kbps) {
        Ok(bytes) => Box::into_raw(Box::new(bytes)),
        Err(_) => std::ptr::null_mut(),
    }
}

/// # Safety
/// `handle` must be a live handle returned by encode_mp3.
#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub unsafe extern "C" fn mp3_ptr(handle: *const Vec<u8>) -> *const u8 {
    (*handle).as_ptr()
}

/// # Safety
/// `handle` must be a live handle returned by encode_mp3.
#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub unsafe extern "C" fn mp3_len(handle: *const Vec<u8>) -> usize {
    (*handle).len()
}

/// # Safety
/// `handle` must be returned by encode_mp3 and freed exactly once.
#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub unsafe extern "C" fn free_mp3(handle: *mut Vec<u8>) {
    drop(Box::from_raw(handle));
}

#[cfg(test)]
mod tests {
    use super::*;

    const FRAME_SAMPLES: usize = 1152;
    const ENCODER_DELAY: usize = 528;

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
    fn flushes_short_inputs_with_upstream_gapless_info() {
        for rate in [44100, 48000] {
            for length in [1, 1151, 1152, 1153, rate as usize / 20] {
                let pcm: Vec<f32> = (0..length * 2)
                    .map(|i| (i as f32 * 0.04).sin() * 0.5)
                    .collect();
                let bytes = encode(&pcm, rate, 0).unwrap();
                assert_eq!(&bytes[36..40], b"Info");
                let frames = u32::from_be_bytes(bytes[44..48].try_into().unwrap()) as usize;
                assert_eq!(u32::from_be_bytes(bytes[40..44].try_into().unwrap()), 15);
                let mut offset = 0;
                let mut total_frames = 0;
                let mut tag_size = 0;
                while offset < bytes.len() {
                    let header = rusty_mp3::header::FrameHeader::parse(
                        bytes[offset..offset + 4].try_into().unwrap(),
                    )
                    .unwrap();
                    assert_eq!(bytes[offset + 3] >> 6, 1, "every frame uses joint stereo");
                    if total_frames == 0 {
                        tag_size = header.frame_size();
                    }
                    offset += header.frame_size();
                    total_frames += 1;
                }
                assert_eq!(offset, bytes.len());
                assert_eq!(frames, total_frames - 1);
                assert!(frames >= 2);
                assert_eq!(
                    u32::from_be_bytes(bytes[48..52].try_into().unwrap()) as usize,
                    bytes.len()
                );
                let extension = 36 + 120; // Info fields, TOC and quality precede LAME.
                assert_eq!(&bytes[extension..extension + 9], b"LAMErusty");
                let delay = (usize::from(bytes[extension + 21]) << 4)
                    | usize::from(bytes[extension + 22] >> 4);
                let padding = (usize::from(bytes[extension + 22] & 15) << 8)
                    | usize::from(bytes[extension + 23]);
                assert_eq!(
                    u16::from_be_bytes(bytes[extension + 32..extension + 34].try_into().unwrap()),
                    crc16(&bytes[tag_size..]),
                    "music CRC",
                );
                assert_eq!(
                    u16::from_be_bytes(bytes[extension + 34..extension + 36].try_into().unwrap()),
                    crc16(&bytes[..extension + 34]),
                    "tag CRC",
                );
                assert_eq!(delay, ENCODER_DELAY);
                assert_eq!(padding, frames * FRAME_SAMPLES - length - delay);
                assert!(padding < 4096);
            }
        }
    }

    #[test]
    fn writes_the_asked_constant_bitrate() {
        let pcm: Vec<f32> = (0..88200).map(|i| (i as f32 * 0.04).sin() * 0.5).collect();
        let rate_of = |bytes: &[u8]| {
            // the second frame: the first is the Info tag
            let first = rusty_mp3::header::FrameHeader::parse(bytes[0..4].try_into().unwrap())
                .unwrap()
                .frame_size();
            rusty_mp3::header::FrameHeader::parse(bytes[first..first + 4].try_into().unwrap())
                .unwrap()
                .bitrate_kbps
        };
        for kbps in [96, 128, 192, 256, 320] {
            assert_eq!(rate_of(&encode(&pcm, 44100, kbps).unwrap()), kbps);
        }
        assert_eq!(rate_of(&encode(&pcm, 44100, 0).unwrap()), DEFAULT_KBPS);
        assert!(encode(&pcm, 44100, 96).unwrap().len() < encode(&pcm, 44100, 192).unwrap().len());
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
        assert_eq!(
            encode_owned(pcm.clone(), 44100, 128).unwrap(),
            encode(&pcm, 44100, 128).unwrap()
        );
    }

    #[test]
    fn encodes_deterministically() {
        let pcm: Vec<f32> = (0..4410).map(|i| (i as f32 * 0.04).sin() * 0.5).collect();
        for rate in [44100, 48000] {
            assert_eq!(
                encode(&pcm, rate, 0).unwrap(),
                encode(&pcm, rate, 0).unwrap()
            );
        }
    }
}
