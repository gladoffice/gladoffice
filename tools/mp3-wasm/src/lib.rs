// SPDX-License-Identifier: Apache-2.0
//! One-shot stereo CBR encoder. The host owns PCM and the returned MP3 handle.
use rusty_mp3::{Error, Mp3Encoder, Mp3EncoderConfig};

const FRAME_SAMPLES: usize = 1152;
// Measured untrimmed chirp lag: 1,057 samples minus FFmpeg decoder delay 529.
const ENCODER_DELAY: usize = 528;

fn prepare_pcm(pcm: &[f32]) -> Vec<f32> {
    let mut clean = Vec::with_capacity(pcm.len() + 2 * FRAME_SAMPLES * 2);
    clean.extend(pcm.iter().map(|&value| {
        if value.is_finite() {
            value.clamp(-1.0, 1.0)
        } else {
            0.0
        }
    }));
    // Upstream finish pads the last partial frame but does not flush its filterbank.
    clean.resize(pcm.len() + 2 * FRAME_SAMPLES * 2, 0.0);
    clean
}

fn rewrite_info(bytes: &mut [u8], audio_frames: usize, input_frames: usize) {
    // Our only caller uses MPEG-1 stereo, CBR 192: Info at 4 + 32, flags = 3.
    // The byte count already covers the complete stream; the frame count must
    // exclude the metadata frame (FFmpeg libavformat/mp3dec.c).
    bytes[44..48].copy_from_slice(&(audio_frames as u32).to_be_bytes());
    let padding = audio_frames * FRAME_SAMPLES - input_frames - ENCODER_DELAY;
    // LAME-style extension, 36 bytes. This identifies the layout, not the codec:
    // rusty_mp3 is the encoder. FFmpeg recognizes the LAME prefix for trimming.
    let extension = &mut bytes[52..88];
    extension.fill(0);
    extension[..9].copy_from_slice(b"LAMEr1.02");
    extension[9] = 1; // revision 0, CBR
    extension[20] = 192;
    extension[21] = (ENCODER_DELAY >> 4) as u8;
    extension[22] = ((ENCODER_DELAY & 15) << 4 | padding >> 8) as u8;
    extension[23] = (padding & 255) as u8;
}

fn encode(pcm: &[f32], rate: u32) -> Result<Vec<u8>, Error> {
    let mut encoder = Mp3Encoder::new(Mp3EncoderConfig {
        bitrate_kbps: 192,
        vbr_quality: None,
    });
    encoder.push_pcm_f32(&prepare_pcm(pcm), 2, rate)?;
    // Upstream prepends the finalized Info frame at finish; drain only afterwards.
    encoder.finish();
    let mut bytes = Vec::new();
    let mut packets = 0;
    loop {
        match encoder.next_packet() {
            Ok(packet) => {
                bytes.extend_from_slice(&packet);
                packets += 1;
            }
            Err(Error::Eof) => break,
            Err(error) => return Err(error),
        }
    }
    rewrite_info(&mut bytes, packets - 1, pcm.len() / 2);
    Ok(bytes)
}

#[no_mangle]
pub extern "C" fn alloc_pcm(samples: usize) -> *mut f32 {
    Box::into_raw(vec![0.0f32; samples].into_boxed_slice()) as *mut f32
}

/// # Safety
/// `ptr` and `samples` must describe a live allocation returned by alloc_pcm.
#[no_mangle]
pub unsafe extern "C" fn free_pcm(ptr: *mut f32, samples: usize) {
    drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(
        ptr, samples,
    )));
}

/// # Safety
/// `ptr` must reference `samples` initialized, interleaved stereo f32 values.
#[no_mangle]
pub unsafe extern "C" fn encode_mp3(ptr: *const f32, samples: usize, rate: u32) -> *mut Vec<u8> {
    match encode(std::slice::from_raw_parts(ptr, samples), rate) {
        Ok(bytes) => Box::into_raw(Box::new(bytes)),
        Err(_) => std::ptr::null_mut(),
    }
}

/// # Safety
/// `handle` must be a live handle returned by encode_mp3.
#[no_mangle]
pub unsafe extern "C" fn mp3_ptr(handle: *const Vec<u8>) -> *const u8 {
    (*handle).as_ptr()
}

/// # Safety
/// `handle` must be a live handle returned by encode_mp3.
#[no_mangle]
pub unsafe extern "C" fn mp3_len(handle: *const Vec<u8>) -> usize {
    (*handle).len()
}

/// # Safety
/// `handle` must be returned by encode_mp3 and freed exactly once.
#[no_mangle]
pub unsafe extern "C" fn free_mp3(handle: *mut Vec<u8>) {
    drop(Box::from_raw(handle));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_and_flushes_stereo_pcm() {
        let input = [f32::NAN, f32::INFINITY, f32::NEG_INFINITY, 2.0, -2.0, 0.25];
        let prepared = prepare_pcm(&input);
        assert_eq!(&prepared[..6], &[0.0, 0.0, 0.0, 1.0, -1.0, 0.25]);
        assert_eq!(prepared.len(), input.len() + 2 * FRAME_SAMPLES * 2);
        assert!(prepared[6..].iter().all(|&value| value == 0.0));
        assert!(input[0].is_nan());
    }

    #[test]
    fn rewrites_frame_count_delay_and_padding() {
        for rate in [44100, 48000] {
            for length in [1, 1151, 1152, 1153, rate as usize / 20] {
                let bytes = encode(&vec![0.0; length * 2], rate).unwrap();
                assert_eq!(&bytes[36..40], b"Info");
                let frames = u32::from_be_bytes(bytes[44..48].try_into().unwrap()) as usize;
                assert_eq!(frames, length.div_ceil(FRAME_SAMPLES) + 2);
                assert_eq!(
                    u32::from_be_bytes(bytes[48..52].try_into().unwrap()) as usize,
                    bytes.len()
                );
                assert_eq!(&bytes[52..61], b"LAMEr1.02");
                let delay = (usize::from(bytes[73]) << 4) | usize::from(bytes[74] >> 4);
                let padding = (usize::from(bytes[74] & 15) << 8) | usize::from(bytes[75]);
                assert_eq!(delay, ENCODER_DELAY);
                assert_eq!(padding, frames * FRAME_SAMPLES - length - delay);
                assert!(padding < 4096);
            }
        }
    }

    #[test]
    fn encodes_deterministically() {
        let pcm: Vec<f32> = (0..4410).map(|i| (i as f32 * 0.04).sin() * 0.5).collect();
        assert_eq!(encode(&pcm, 44100).unwrap(), encode(&pcm, 44100).unwrap());
    }
}
