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

/// rav1e writes 4:4:4 chroma where libaom writes 4:2:0, so at the same AV1 quantizer index
/// its files are larger. These many index steps coarser, by the web encoder's quality, give
/// files within 5% of the web encoder's size, calibrated on 20 photos (native-compute.md,
/// Image encoding). Between two points the steps follow libaom's index in a straight line,
/// so a higher quality never gets a coarser index.
const INDEX_STEPS: [(f32, f32); 7] = [
    (20.0, 13.0),
    (40.0, 16.0),
    (60.0, 22.0),
    (80.0, 26.0),
    (90.0, 16.0),
    (95.0, 10.0),
    (100.0, 4.0),
];

/// libaom's AV1 quantizer index for libavif's `quality`: libavif's 0–63 quantizer
/// `⌊((100 − q) × 63 + 50) / 100⌋`, which libaom maps to `4 × n` (249 and 255 at the top).
fn aom_index(libavif_quality: f32) -> f32 {
    let q = libavif_quality.clamp(0.0, 100.0);
    match (((100.0 - q) * 63.0 + 50.0) / 100.0).floor() as u32 {
        63 => 255.0,
        62 => 249.0,
        n => 4.0 * n as f32,
    }
}

fn index_steps(quality: f32) -> f32 {
    let index = aom_index(quality);
    let points = INDEX_STEPS.map(|(q, steps)| (aom_index(q), steps));
    if index >= points[0].0 {
        return points[0].1;
    }
    points
        .windows(2)
        .find(|w| index >= w[1].0)
        .map_or(points[points.len() - 1].1, |w| {
            let ((i0, s0), (i1, s1)) = (w[0], w[1]);
            s0 + (s1 - s0) * (i0 - index) / (i0 - i1)
        })
}

/// The index the app encodes at for the web encoder's `quality`.
fn native_index(quality: f32) -> f32 {
    (aom_index(quality) + index_steps(quality)).clamp(0.0, 255.0)
}

/// ravif's 1–100 quality for an AV1 quantizer index: ravif's own mapping (three straight
/// pieces) inverted.
fn ravif_quality(index: f32) -> f32 {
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
    if !quality.is_finite() {
        return Err("The quality is not a number.".into());
    }
    encode_avif_at(rgba, width, height, native_index(quality))
}

/// The largest side and area encoded natively; a larger picture goes to the WASM encoder.
/// The release build aborts on a panic, so nothing outside what is tested reaches rav1e.
const MAX_SIDE: usize = 16_384;
const MAX_PIXELS: usize = 64 << 20;

fn encode_avif_at(rgba: &[u8], width: usize, height: usize, index: f32) -> Result<Vec<u8>, String> {
    use ravif::{BitDepth, Encoder, Img, RGBA8};
    if width == 0 || height == 0 || width > MAX_SIDE || height > MAX_SIDE {
        return Err(format!(
            "A {width} × {height} picture is not encoded natively."
        ));
    }
    let pixels = width * height;
    if pixels > MAX_PIXELS {
        return Err(format!(
            "A {width} × {height} picture is not encoded natively."
        ));
    }
    if rgba.len() != pixels * 4 {
        return Err("The pixels do not match the picture's size.".into());
    }
    let rgba: Vec<RGBA8> = rgba
        .chunks_exact(4)
        .map(|p| RGBA8::new(p[0], p[1], p[2], p[3]))
        .collect();
    // ravif asserts 1..=100, so the index is clamped before it is turned into its quality
    let quality = ravif_quality(index.clamp(0.0, 255.0));
    // speed 6 and 8 bits as the web encoder; rayon's global pool (a thread per core) is
    // shared by the pictures a batch encodes at once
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
        assert!(encode_avif(&[0; 4], 1, 0, 60.0).is_err());
        assert!(
            encode_avif(&[0; 4], usize::MAX, 2, 60.0).is_err(),
            "overflow"
        );
        // refused before a byte is read: the sizes alone are too large
        assert!(encode_avif(&[], MAX_SIDE + 1, 1, 60.0).is_err());
        assert!(encode_avif(&[], 1, MAX_SIDE + 1, 60.0).is_err());
        assert!(
            encode_avif(&[], 8193, 8193, 60.0).is_err(),
            "over MAX_PIXELS"
        );
        assert!(encode_avif(&picture(2, 2, 255), 2, 2, f32::NAN).is_err());
        assert!(encode_avif(&picture(2, 2, 255), 2, 2, f32::INFINITY).is_err());
    }

    #[test]
    fn tiny_odd_and_thin_pictures_encode() {
        for (w, h) in [
            (1, 1),
            (1, 7),
            (7, 1),
            (3, 5),
            (2, 2),
            (1, 300),
            (300, 1),
            (129, 65),
        ] {
            for alpha in [255, 0, 1, 128] {
                let file = encode_avif(&picture(w, h, alpha), w, h, 60.0)
                    .unwrap_or_else(|e| panic!("{w}×{h} alpha {alpha}: {e}"));
                assert_eq!(&file[4..12], b"ftypavif", "{w}×{h} alpha {alpha}");
            }
        }
    }

    #[test]
    fn every_quality_encodes() {
        let p = picture(17, 9, 200);
        for q in [-5.0, 0.0, 0.5, 1.0, 20.0, 99.9, 100.0, 250.0] {
            assert!(encode_avif(&p, 17, 9, q).is_ok(), "quality {q}");
        }
    }

    #[test]
    fn mixed_alpha_keeps_an_alpha_plane() {
        // one transparent pixel in an opaque picture, and a picture fully transparent
        let mut p = picture(8, 8, 255);
        p[3] = 0;
        let file = encode_avif(&p, 8, 8, 60.0).unwrap();
        assert!(file.windows(4).any(|w| w == b"auxC"));
        let file = encode_avif(&picture(8, 8, 0), 8, 8, 60.0).unwrap();
        assert!(file.windows(4).any(|w| w == b"auxC"));
    }

    #[test]
    fn the_quality_scale_follows_libavifs_quantizer() {
        // ravif's own quality → index mapping, which ravif_quality inverts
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
        // libavif 60 → libaom 25 → index 100
        for (libavif, aom) in [
            (100.0, 0.0),
            (80.0, 52.0),
            (60.0, 100.0),
            (10.0, 228.0),
            (0.0, 255.0),
        ] {
            assert_eq!(aom_index(libavif), aom, "libavif {libavif}");
        }
        for target in [0u32, 24, 76, 124, 200, 252] {
            assert_eq!(index(ravif_quality(target as f32)), target);
        }
        // the calibrated points exactly, their ends held, straight lines between
        for (q, steps) in INDEX_STEPS {
            assert_eq!(index_steps(q), steps, "quality {q}");
        }
        assert_eq!(index_steps(0.0), INDEX_STEPS[0].1);
        // libavif 70 → libaom index 76, halfway between 60's 100 and 80's 52
        assert!((index_steps(70.0) - (22.0 + 26.0) / 2.0).abs() < 1e-4);
    }

    #[test]
    fn a_higher_quality_never_gets_a_coarser_index() {
        let mut previous = (f32::INFINITY, 0.0);
        for tenth in 0..=1000 {
            let q = tenth as f32 / 10.0;
            let (index, ravif) = (native_index(q), ravif_quality(native_index(q)));
            assert!(index <= previous.0 && ravif >= previous.1, "quality {q}");
            previous = (index, ravif);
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
        // the files themselves, at `$AVIF_BENCH_Q`, for comparing sizes and fidelity
        if let Ok(out) = std::env::var("AVIF_BENCH_OUT") {
            let q: f32 = std::env::var("AVIF_BENCH_Q").map_or(60.0, |q| q.parse().unwrap());
            for (file, photo) in files.iter().zip(&photos) {
                let name = file.with_extension("avif");
                let path = std::path::Path::new(&out).join(name.file_name().unwrap());
                // `$AVIF_BENCH_STEPS` in place of the table, for calibrating it
                let index = std::env::var("AVIF_BENCH_STEPS").map_or(native_index(q), |s| {
                    (aom_index(q) + s.parse::<f32>().unwrap()).clamp(0.0, 255.0)
                });
                std::fs::write(path, encode_avif_at(photo, w, h, index).unwrap()).unwrap();
            }
            return;
        }
        // one at a time, then four at once as Batch convert's lanes on this machine
        for lanes in [1usize, 4] {
            for run in 0..3 {
                let load = std::fs::read_to_string("/proc/loadavg").unwrap_or_default();
                let start = std::time::Instant::now();
                let next = std::sync::atomic::AtomicUsize::new(0);
                let total = std::sync::atomic::AtomicUsize::new(0);
                std::thread::scope(|s| {
                    for _ in 0..lanes {
                        s.spawn(|| loop {
                            let i = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                            let Some(p) = photos.get(i) else { break };
                            let n = encode_avif(p, w, h, 60.0).unwrap().len();
                            total.fetch_add(n, std::sync::atomic::Ordering::Relaxed);
                        });
                    }
                });
                println!(
                    "run {run}: lanes {lanes}, {} photos {:.2} s, load {}, {} bytes",
                    photos.len(),
                    start.elapsed().as_secs_f64(),
                    load.split(' ').next().unwrap_or("?"),
                    total.into_inner()
                );
            }
        }
    }
}
