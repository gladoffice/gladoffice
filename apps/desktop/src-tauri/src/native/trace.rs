// SPDX-License-Identifier: Apache-2.0
// Native Trace image core (docs/spec/native-compute.md, Trace image): the same curve tracer
// as the web build's WebAssembly (packages/trace-wasm/rust), with the stacked layers fitted
// on several cores.
use serde::Deserialize;
use serde_json::Value;
use tauri::ipc::{Request, Response};

/// What `native_caps` lists under `trace`.
pub fn caps() -> Value {
    true.into()
}

/// The page's label maps are at most 2,048 pixels a side, doubled by the sub-pixel pass.
const MAX_SIDE: usize = 16_384;
const MAX_PIXELS: usize = 64 << 20;
/// Labels are 24 bits in the tracer's paint.
const MAX_LAYERS: usize = 1 << 24;
/// More threads gained nothing measurable on a 20-core machine (native-compute.md).
const MAX_THREADS: usize = 8;

#[derive(Deserialize)]
struct Meta {
    width: usize,
    height: usize,
    layers: usize,
    params: gladoffice_trace_wasm::Params,
}

/// The ranges the trace dialog's settings can produce, with room; anything outside them is
/// refused, so nothing untested reaches the tracer (the release build aborts on a panic).
fn check_params(p: &gladoffice_trace_wasm::Params) -> Result<(), String> {
    let within = |v: f64, lo: f64, hi: f64| v.is_finite() && v >= lo && v <= hi;
    let ok = (p[0] == 0.0 || p[0] == 1.0)
        && within(p[1], 0.0, 180.0)
        && within(p[2], 0.0, 1_000.0)
        && within(p[3], 0.0, 180.0)
        && within(p[4], 0.0, 1_000.0)
        && within(p[5], 0.0, 100.0)
        && within(p[6], 0.0, 8.0);
    if ok {
        Ok(())
    } else {
        Err("The trace settings are out of range.".into())
    }
}

/// The label map from the request's bytes (`u32` little-endian a pixel), checked: its size,
/// and every label below `layers` or the no-region mark.
fn labels_of(bytes: &[u8], meta: &Meta) -> Result<Vec<u32>, String> {
    let (w, h) = (meta.width, meta.height);
    if w == 0 || h == 0 || w > MAX_SIDE || h > MAX_SIDE || w * h > MAX_PIXELS {
        return Err(format!("A {w} × {h} label map is not traced natively."));
    }
    // the tracer sizes a table by `layers` before it reads a pixel; the page's layers are its
    // regions (regionsOf), each at least one pixel
    if meta.layers > MAX_LAYERS || meta.layers > w * h {
        return Err("Too many regions to trace natively.".into());
    }
    if bytes.len() != w * h * 4 {
        return Err("The label map does not match its size.".into());
    }
    let labels: Vec<u32> = bytes
        .chunks_exact(4)
        .map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
        .collect();
    if labels
        .iter()
        .any(|&l| l != gladoffice_trace_wasm::NONE && l as usize >= meta.layers)
    {
        return Err("A label is past the number of regions.".into());
    }
    Ok(labels)
}

fn threads() -> usize {
    std::thread::available_parallelism().map_or(1, |n| n.get().min(MAX_THREADS))
}

/// The checked request's labels.
fn checked(bytes: &[u8], meta: &Meta) -> Result<Vec<u32>, String> {
    check_params(&meta.params)?;
    labels_of(bytes, meta)
}

/// The tracer's text for checked labels (`trace` in packages/trace-wasm/rust/src/lib.rs).
fn trace(labels: &[u32], meta: &Meta) -> Vec<u8> {
    gladoffice_trace_wasm::trace_parallel(
        labels,
        meta.width,
        meta.height,
        meta.layers,
        &meta.params,
        threads(),
    )
    .into_bytes()
}

#[cfg(test)]
fn run(bytes: &[u8], meta: &Meta) -> Result<Vec<u8>, String> {
    Ok(trace(&checked(bytes, meta)?, meta))
}

#[tauri::command]
pub async fn native_trace_run(request: Request<'_>) -> Result<Response, String> {
    let meta: Meta = serde_json::from_value(super::request_meta(&request)?)
        .map_err(|e| format!("The trace request is not valid: {e}"))?;
    // checked and decoded from the borrowed body here, so no owned copy of the body is made
    let labels = checked(
        &crate::body_bytes(request.body()).ok_or("The request has no body.")?,
        &meta,
    )?;
    tauri::async_runtime::spawn_blocking(move || trace(&labels, &meta))
        .await
        .map(Response::new)
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const STACKED: gladoffice_trace_wasm::Params = [0.0, 90.0, 4.0, 45.0, 1.8, 10.0, 2.0];
    const CUTOUT: gladoffice_trace_wasm::Params = [1.0, 90.0, 4.0, 45.0, 1.8, 10.0, 2.0];

    /// The label map of packages/trace-wasm/tests/native-fixture.test.ts, drawn the same way
    /// in integers so both languages draw the same pixels: a background, then discs, rings
    /// and bars in paint order, each label one connected region.
    fn scene(width: i64, height: i64) -> (Vec<u32>, usize) {
        let mut labels = vec![0u32; (width * height) as usize];
        let mut layers = 1;
        let mut stamp = |inside: &dyn Fn(i64, i64) -> bool| {
            let mut any = false;
            for (p, l) in labels.iter_mut().enumerate() {
                if inside(p as i64 % width, p as i64 / width) {
                    *l = layers as u32;
                    any = true;
                }
            }
            if any {
                layers += 1;
            }
        };
        let d2 = |x: i64, y: i64, cx: i64, cy: i64| (x - cx) * (x - cx) + (y - cy) * (y - cy);
        for i in 0..6 {
            let (cx, cy, r) = (
                width * (15 + 14 * i) / 100,
                height * 30 / 100,
                width * 6 / 100,
            );
            stamp(&|x, y| d2(x, y, cx, cy) < r * r);
        }
        for i in 0..4 {
            let (cx, cy) = (width * (20 + 20 * i) / 100, height * 70 / 100);
            let (outer, inner) = (width * 8 / 100, width * 4 / 100);
            stamp(&|x, y| d2(x, y, cx, cy) < outer * outer && d2(x, y, cx, cy) > inner * inner);
        }
        for i in 0..5 {
            let top = height * (880 + 20 * i) / 1000;
            let bottom = top + (height * 12 / 1000).max(1);
            stamp(&|x, y| y >= top && y < bottom && x > width / 10 && x < width * 9 / 10);
        }
        (labels, layers)
    }

    fn le(labels: &[u32]) -> Vec<u8> {
        labels.iter().flat_map(|l| l.to_le_bytes()).collect()
    }

    fn meta(
        width: usize,
        height: usize,
        layers: usize,
        params: gladoffice_trace_wasm::Params,
    ) -> Meta {
        Meta {
            width,
            height,
            layers,
            params,
        }
    }

    #[test]
    fn several_threads_trace_what_one_thread_traces() {
        let (labels, layers) = scene(600, 400);
        for params in [STACKED, CUTOUT] {
            let one = gladoffice_trace_wasm::trace(&labels, 600, 400, layers, &params);
            assert!(
                one.lines().count() >= layers - 1,
                "every region has a shape"
            );
            for threads in [2, 3, 8] {
                assert_eq!(
                    gladoffice_trace_wasm::trace_parallel(
                        &labels, 600, 400, layers, &params, threads
                    ),
                    one
                );
            }
        }
    }

    /// The web build's WebAssembly traced the same scene (the fixture is its output, written
    /// by packages/trace-wasm/tests/native-fixture.test.ts). Native code reaches its f64
    /// functions (atan2, sin, powi) through the system's maths library where the WebAssembly
    /// has its own, so a corner can fall on the other side of a threshold: the shapes, their
    /// order and labels are the same, nearly all outlines identical and the rest within a
    /// pixel or two (native-compute.md, Trace image, Same result).
    #[test]
    fn the_native_trace_matches_the_web_builds() {
        let (labels, layers) = scene(600, 400);
        for (params, fixture) in [
            (
                STACKED,
                include_str!("../../../../../packages/trace-wasm/tests/fixtures/scene-stacked.txt"),
            ),
            (
                CUTOUT,
                include_str!("../../../../../packages/trace-wasm/tests/fixtures/scene-cutout.txt"),
            ),
        ] {
            let native =
                String::from_utf8(run(&le(&labels), &meta(600, 400, layers, params)).unwrap())
                    .unwrap();
            let (ours, theirs): (Vec<_>, Vec<_>) =
                (native.lines().collect(), fixture.lines().collect());
            assert_eq!(ours.len(), theirs.len(), "the same shapes");
            let mut identical = 0;
            for (a, b) in ours.iter().zip(&theirs) {
                assert_eq!(
                    a.split(' ').next(),
                    b.split(' ').next(),
                    "the same label, in order"
                );
                if a == b {
                    identical += 1;
                } else {
                    let (x, y) = (ends_box(a), ends_box(b));
                    for k in 0..4 {
                        assert!((x[k] - y[k]).abs() <= 2.0, "{a}\n{b}");
                    }
                }
            }
            // measured with glibc only; the MSVC and Apple maths libraries may round elsewhere
            assert!(
                !cfg!(target_os = "linux") || identical * 10 >= ours.len() * 9,
                "{identical} of {} identical",
                ours.len()
            );
        }
    }

    /// The box of a shape's on-curve points.
    fn ends_box(line: &str) -> [f64; 4] {
        let t: Vec<&str> = line.split(' ').collect();
        let mut b = [f64::MAX, f64::MAX, f64::MIN, f64::MIN];
        let mut i = 1;
        while i < t.len() {
            let (at, step) = match t[i] {
                "M" | "L" => (i + 1, 3),
                "C" => (i + 5, 7),
                _ => (0, 1),
            };
            if at > 0 {
                let (x, y): (f64, f64) = (t[at].parse().unwrap(), t[at + 1].parse().unwrap());
                b = [b[0].min(x), b[1].min(y), b[2].max(x), b[3].max(y)];
            }
            i += step;
        }
        b
    }

    #[test]
    fn a_one_pixel_map_and_an_empty_one_trace() {
        for params in [STACKED, CUTOUT] {
            run(&le(&[0]), &meta(1, 1, 1, params)).unwrap();
            let square = run(&le(&[0; 16]), &meta(4, 4, 1, params)).unwrap();
            assert!(String::from_utf8(square).unwrap().starts_with("0 M"));
        }
        let none = run(
            &le(&[gladoffice_trace_wasm::NONE; 6]),
            &meta(3, 2, 0, CUTOUT),
        )
        .unwrap();
        assert!(none.is_empty());
        let (labels, layers) = scene(1, 300);
        run(&le(&labels), &meta(1, 300, layers, STACKED)).unwrap();
    }

    #[test]
    fn a_bad_request_is_refused_before_the_tracer() {
        let (labels, layers) = scene(40, 30);
        let bytes = le(&labels);
        assert!(run(&bytes, &meta(40, 30, layers, STACKED)).is_ok());
        assert!(
            run(&bytes[..bytes.len() - 4], &meta(40, 30, layers, STACKED)).is_err(),
            "short"
        );
        assert!(
            run(&bytes, &meta(30, 40, layers, STACKED)).is_ok(),
            "same size, other shape"
        );
        assert!(
            run(&bytes, &meta(41, 30, layers, STACKED)).is_err(),
            "size mismatch"
        );
        assert!(run(&[], &meta(0, 0, 0, STACKED)).is_err(), "empty");
        assert!(
            run(&bytes, &meta(40, 30, layers - 1, STACKED)).is_err(),
            "label past layers"
        );
        assert!(run(&bytes, &meta(40, 30, MAX_LAYERS + 1, STACKED)).is_err());
        assert!(
            run(&le(&[0]), &meta(1, 1, MAX_LAYERS, STACKED)).is_err(),
            "more layers than pixels"
        );
        assert!(
            run(&[], &meta(MAX_SIDE + 1, 1, 1, STACKED)).is_err(),
            "too wide"
        );
        assert!(
            run(&[], &meta(usize::MAX, usize::MAX, 1, STACKED)).is_err(),
            "no overflow"
        );
        for (i, bad) in [2.0, -1.0, f64::NAN, -1.0, -0.5, f64::INFINITY, 9.0]
            .into_iter()
            .enumerate()
        {
            let mut params = STACKED;
            params[i] = bad;
            assert!(
                run(&bytes, &meta(40, 30, layers, params)).is_err(),
                "param {i} = {bad}"
            );
        }
    }

    /// The release build aborts on a panic, so a tracer bug on some map would close the app
    /// where the WebAssembly's would only trap its worker. Test builds unwind and check integer
    /// overflow: hundreds of odd maps (noise, one-pixel regions, a label in several pieces,
    /// unused labels, no-region holes, whole-frame layers, 1 × N and N × 1) in both modes on
    /// 1, 2 and 8 threads must trace without a panic, and alike on every thread count.
    #[test]
    fn odd_label_maps_trace_without_a_panic() {
        let mut seed = 0x9E37_79B9_7F4A_7C15u64;
        let mut next = move |n: u64| {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            seed % n
        };
        for case in 0..240 {
            let (w, h) = match case % 6 {
                0 => (1, 1 + next(60) as usize),
                1 => (1 + next(60) as usize, 1),
                _ => (1 + next(40) as usize, 1 + next(40) as usize),
            };
            // never more layers than pixels, as labels_of asks
            let kinds = 1 + next(9.min(w * h) as u64) as u32;
            let layers = (kinds as usize + next(3) as usize).min(w * h);
            let labels: Vec<u32> = (0..w * h)
                .map(|p| match case % 4 {
                    // noise: every pixel its own pick
                    0 => next(u64::from(kinds)) as u32,
                    // stripes and checks: one label in many pieces
                    1 => ((p % w) / (1 + case % 3) + (p / w) / 2) as u32 % kinds,
                    // a frame-filling layer with holes and one-pixel islands
                    2 if next(7) == 0 => {
                        if next(2) == 0 {
                            gladoffice_trace_wasm::NONE
                        } else {
                            next(u64::from(kinds)) as u32
                        }
                    }
                    2 => 0,
                    _ => (p * kinds as usize / (w * h)) as u32,
                })
                .collect();
            for params in [STACKED, CUTOUT] {
                run(&le(&labels), &meta(w, h, layers, params))
                    .unwrap_or_else(|e| panic!("case {case}: {e}"));
                let one = gladoffice_trace_wasm::trace(&labels, w, h, layers, &params);
                for threads in [1, 2, 8] {
                    let text = gladoffice_trace_wasm::trace_parallel(
                        &labels, w, h, layers, &params, threads,
                    );
                    assert_eq!(text, one, "case {case}, {threads} threads");
                }
            }
        }
    }

    /// A 12 MP photo's label map (2,048 × 1,536 after the dialog's High quality), traced
    /// natively against the numbers in native-compute.md. Run with `TRACE_BENCH=<dir>` holding
    /// `<name>.labels` and `<name>.json` dumped by the page's pipeline, and
    /// `-- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn trace_bench() {
        let Ok(dir) = std::env::var("TRACE_BENCH") else {
            return;
        };
        for name in ["photo12mp", "cartoon12mp", "logo9mp"] {
            let json: Value =
                serde_json::from_slice(&std::fs::read(format!("{dir}/{name}.json")).unwrap())
                    .unwrap();
            let bytes = std::fs::read(format!("{dir}/{name}.labels")).unwrap();
            let m = &json["options"];
            let f = |k: &str| m[k].as_f64().unwrap();
            for cutout in [0.0, 1.0] {
                let params = [
                    cutout,
                    f("cornerThreshold"),
                    f("lengthThreshold"),
                    f("spliceThreshold"),
                    f("simplify"),
                    f("maxIterations"),
                    f("decimals")
                        + if json["scale"].as_f64().unwrap() > 1.0 {
                            1.0
                        } else {
                            0.0
                        },
                ];
                let meta = meta(
                    json["width"].as_u64().unwrap() as usize,
                    json["height"].as_u64().unwrap() as usize,
                    json["layers"].as_u64().unwrap() as usize,
                    params,
                );
                let mut times: Vec<f64> = (0..3)
                    .map(|_| {
                        let start = std::time::Instant::now();
                        run(&bytes, &meta).unwrap();
                        start.elapsed().as_secs_f64() * 1e3
                    })
                    .collect();
                times.sort_by(f64::total_cmp);
                println!(
                    "{name} cutout={cutout}: median {:.0} ms ({:.0}–{:.0})",
                    times[1], times[0], times[2]
                );
            }
        }
    }
}
