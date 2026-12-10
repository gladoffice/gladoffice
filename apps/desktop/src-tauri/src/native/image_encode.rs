// SPDX-License-Identifier: Apache-2.0
// Native picture encoding (docs/spec/native-compute.md, Image encoding): AVIF with rav1e
// through ravif, on all cores, where the web build runs libaom's single-threaded WASM.
use serde::Deserialize;
use serde_json::{json, Value};
use tauri::ipc::{Request, Response};

/// What `native_caps` lists under `imageEncode`.
pub fn caps() -> Value {
    json!(["avif"])
}

#[derive(Deserialize)]
struct Meta {
    width: usize,
    height: usize,
    format: String,
    /// The web encoder's scale (jSquash's libavif `quality`, 0–100).
    quality: f32,
}

/// libavif's quality as ravif's: the same AV1 quantizer index (0–255). libavif turns
/// `quality` into libaom's 0–63 quantizer, which libaom maps to `4 × q` (249 and 255 at the
/// top); ravif maps its own 1–100 scale to the index by three straight pieces, inverted here.
fn ravif_quality(libavif_quality: f32) -> f32 {
    let q = libavif_quality.clamp(0.0, 100.0);
    let aom = ((100.0 - q) * 63.0 + 50.0) / 100.0;
    let aom = aom.floor();
    let index = match aom as u32 {
        63 => 255.0,
        62 => 249.0,
        n => 4.0 * n as f32,
    };
    let t = index / 255.0;
    let quality = if t <= 0.18 * 2.6 {
        1.0 - t / 2.6
    } else if t < 0.75 {
        (0.875 - t) / 0.5
    } else {
        1.0 - t
    };
    (quality * 100.0).clamp(1.0, 100.0)
}

/// AVIF bytes of `rgba` (8-bit RGBA, unassociated alpha, row by row). An opaque picture
/// gets no alpha plane, as libavif does.
pub fn encode_avif(
    rgba: &[u8],
    width: usize,
    height: usize,
    quality: f32,
) -> Result<Vec<u8>, String> {
    use ravif::{BitDepth, Encoder, Img, RGBA8};
    let pixels = width
        .checked_mul(height)
        .filter(|&n| n > 0 && n.checked_mul(4) == Some(rgba.len()))
        .ok_or("The pixels do not match the picture's size.")?;
    let rgba: Vec<RGBA8> = rgba
        .chunks_exact(4)
        .map(|p| RGBA8::new(p[0], p[1], p[2], p[3]))
        .collect();
    debug_assert_eq!(rgba.len(), pixels);
    let quality = ravif_quality(quality);
    // Speed 6 matches the web encoder's (libaom's cpu-used 6) time-for-size trade best;
    // 8-bit as the web encoder writes. Threads: rayon's global pool, one per core, shared by
    // the pictures of a batch encoded at once.
    let encoded = Encoder::new()
        .with_quality(quality)
        .with_alpha_quality(quality)
        .with_speed(6)
        .with_bit_depth(BitDepth::Eight)
        .encode_rgba(Img::new(&rgba[..], width, height))
        .map_err(|e| format!("AVIF encoding failed: {e}"))?;
    Ok(encoded.avif_file)
}

#[tauri::command]
pub async fn native_image_encode(request: Request<'_>) -> Result<Response, String> {
    let meta: Meta = serde_json::from_value(super::request_meta(&request)?)
        .map_err(|e| format!("The encoding settings are not valid: {e}"))?;
    if meta.format != "avif" {
        return Err(format!("No native {} encoder.", meta.format));
    }
    let bytes = crate::body_bytes(request.body())
        .ok_or("The request has no body.")?
        .into_owned();
    tauri::async_runtime::spawn_blocking(move || {
        encode_avif(&bytes, meta.width, meta.height, meta.quality)
    })
    .await
    .map_err(|e| e.to_string())?
    .map(Response::new)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn picture(width: usize, height: usize, alpha: u8) -> Vec<u8> {
        (0..width * height)
            .flat_map(|i| {
                let (x, y) = (i % width, i / width);
                [
                    (x * 255 / width) as u8,
                    (y * 255 / height) as u8,
                    ((x ^ y) & 0xff) as u8,
                    alpha,
                ]
            })
            .collect()
    }

    /// The box types of an ISOBMFF file's top level.
    fn boxes(file: &[u8]) -> Vec<String> {
        let mut out = Vec::new();
        let mut at = 0;
        while at + 8 <= file.len() {
            let size = u32::from_be_bytes(file[at..at + 4].try_into().unwrap()) as usize;
            out.push(String::from_utf8_lossy(&file[at + 4..at + 8]).into_owned());
            if size < 8 {
                break;
            }
            at += size;
        }
        assert_eq!(at, file.len(), "the boxes fill the file");
        out
    }

    #[test]
    fn an_opaque_picture_encodes_as_avif() {
        let file = encode_avif(&picture(96, 64, 255), 96, 64, 60.0).unwrap();
        assert_eq!(&file[4..12], b"ftypavif");
        assert_eq!(boxes(&file), ["ftyp", "meta", "mdat"]);
        assert!(file.windows(4).any(|w| w == b"av1C"), "an AV1 item");
        assert!(!file.windows(4).any(|w| w == b"auxC"), "no alpha plane");
        assert!(
            file.len() < 96 * 64 * 4 / 4,
            "compressed: {} bytes",
            file.len()
        );
    }

    #[test]
    fn a_transparent_picture_keeps_an_alpha_plane() {
        let file = encode_avif(&picture(32, 32, 128), 32, 32, 60.0).unwrap();
        assert_eq!(&file[4..12], b"ftypavif");
        assert!(file.windows(4).any(|w| w == b"auxC"), "an alpha plane");
    }

    #[test]
    fn higher_quality_is_larger() {
        let p = picture(64, 64, 255);
        let low = encode_avif(&p, 64, 64, 30.0).unwrap().len();
        let high = encode_avif(&p, 64, 64, 90.0).unwrap().len();
        assert!(low < high, "{low} < {high}");
    }

    #[test]
    fn wrong_sizes_are_refused() {
        assert!(encode_avif(&[0; 16], 3, 1, 60.0).is_err());
        assert!(encode_avif(&[], 0, 0, 60.0).is_err());
    }

    #[test]
    fn the_quality_scale_matches_libavifs_quantizer() {
        // libavif 60 → libaom 25 → index 100; ravif's index of the answer must be 100
        let index = |q: f32| {
            let q = q / 100.0;
            let x = if q >= 0.82 {
                (1.0 - q) * 2.6
            } else if q > 0.25 {
                q.mul_add(-0.5, 1.0 - 0.125)
            } else {
                1.0 - q
            };
            (x * 255.0).round() as u32
        };
        for (libavif, aom_index) in [
            (100.0, 0),
            (80.0, 52),
            (60.0, 100),
            (30.0, 176),
            (10.0, 228),
        ] {
            assert_eq!(
                index(ravif_quality(libavif)),
                aom_index,
                "libavif {libavif}"
            );
        }
    }

    /// 20 photos (raw RGBA files in `$AVIF_BENCH_DIR`, `$AVIF_BENCH_W`×`$AVIF_BENCH_H`) one
    /// after another, three runs (native-compute.md, Image encoding). Run in an optimized
    /// build with `-- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn bench_photos() {
        let dir = std::env::var("AVIF_BENCH_DIR").expect("AVIF_BENCH_DIR");
        let w: usize = std::env::var("AVIF_BENCH_W").unwrap().parse().unwrap();
        let h: usize = std::env::var("AVIF_BENCH_H").unwrap().parse().unwrap();
        let mut files: Vec<_> = std::fs::read_dir(&dir)
            .unwrap()
            .map(|e| e.unwrap().path())
            .filter(|p| p.extension().is_some_and(|e| e == "rgba"))
            .collect();
        files.sort();
        let photos: Vec<Vec<u8>> = files.iter().map(|p| std::fs::read(p).unwrap()).collect();
        for run in 0..3 {
            let start = std::time::Instant::now();
            let sizes: Vec<usize> = photos
                .iter()
                .map(|p| encode_avif(p, w, h, 60.0).unwrap().len())
                .collect();
            println!(
                "run {run}: {} photos {:.2} s, {} bytes in all, sizes {:?}",
                photos.len(),
                start.elapsed().as_secs_f64(),
                sizes.iter().sum::<usize>(),
                sizes
            );
        }
    }
}
