// SPDX-License-Identifier: Apache-2.0
// Needs the staged library (`node scripts/pdfium.mjs stage <target>`, into .cache/desktop-libraries/pdfium);
// without it the tests that draw say so and pass, as the app then has no native renderer.
use super::*;

const MATRIX: &str = "../../../../e2e/fixtures/conversion-matrix/matrix.pdf";
/// The page's WASM PDFium drew this (apps/pdf/tests/engine/native-render-reference.test.ts).
const MATRIX_WASM_PAGE1: &str = "tests/fixtures/matrix-page1-wasm-scale1.png";

fn manifest(path: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(path)
}

fn ready() -> bool {
    let ok = engine().is_some();
    if !ok {
        eprintln!("no PDFium staged: skipped");
    }
    ok
}

fn open_file(path: &str) -> (u32, Value) {
    let answer = open(std::fs::read(manifest(path)).unwrap(), None).unwrap();
    (answer["id"].as_u64().unwrap() as u32, answer)
}

fn meta(id: u32, page: i32, scale: f32) -> RenderMeta {
    RenderMeta {
        id,
        page,
        scale,
        rotation: 0,
        annotations: true,
        forms: true,
        png: false,
    }
}

#[test]
fn raster_size_matches_the_pages_renderer() {
    assert_eq!(raster_size(612.0, 792.0, 1.0, 0), (612, 792));
    assert_eq!(raster_size(612.0, 792.0, 1.0, 1), (792, 612));
    assert_eq!(raster_size(612.0, 792.0, 150.0 / 72.0, 0), (1275, 1650));
    assert_eq!(raster_size(0.1, 0.1, 1.0, 0), (1, 1));
}

#[test]
fn rows_with_padding_become_tight() {
    let raw = vec![1, 2, 3, 4, 9, 9, 5, 6, 7, 8, 9, 9];
    assert_eq!(tight_rows(raw, 1, 2).unwrap(), vec![1, 2, 3, 4, 5, 6, 7, 8]);
    assert_eq!(
        tight_rows(vec![1, 2, 3, 4], 1, 1).unwrap(),
        vec![1, 2, 3, 4]
    );
    assert!(tight_rows(vec![1, 2, 3], 1, 1).is_err());
}

#[test]
fn opens_answers_page_sizes_and_closes() {
    if !ready() {
        return;
    }
    let (id, answer) = open_file(MATRIX);
    assert_eq!(answer["pageCount"], 2);
    assert_eq!(answer["pages"].as_array().unwrap().len(), 2);
    assert!(caps()["pdfium"].is_string());
    assert!(close(id));
    assert!(!close(id));
    assert!(render(&meta(id, 0, 1.0)).is_err(), "a closed document");
}

#[test]
fn refuses_what_it_cannot_draw() {
    if !ready() {
        return;
    }
    assert!(open(b"not a pdf".to_vec(), None).is_err());
    let (id, _) = open_file(MATRIX);
    assert!(render(&meta(id, 9, 1.0)).is_err(), "no such page");
    assert!(render(&meta(id, 0, f32::NAN)).is_err());
    assert!(render(&meta(id, 0, 0.0)).is_err());
    assert!(
        render(&meta(id, 0, 1000.0)).is_err(),
        "over the pixel budget"
    );
    close(id);
}

#[test]
fn draws_page_one_as_the_wasm_renderer_does() {
    if !ready() {
        return;
    }
    let (id, _) = open_file(MATRIX);
    let native = render(&meta(id, 0, 1.0)).unwrap();
    close(id);
    let decoder = png::Decoder::new(std::io::BufReader::new(
        std::fs::File::open(manifest(MATRIX_WASM_PAGE1)).unwrap(),
    ));
    let mut reader = decoder.read_info().unwrap();
    let mut wasm = vec![0; reader.output_buffer_size().unwrap()];
    let info = reader.next_frame(&mut wasm).unwrap();
    assert_eq!(
        (native.width as u32, native.height as u32),
        (info.width, info.height)
    );
    // Native and WASM builds of PDFium differ in anti-aliasing and font hinting by a
    // level or two at glyph edges; a page drawn differently differs far more.
    let channels = native.rgba.len() as f64;
    let total: u64 = native
        .rgba
        .iter()
        .zip(&wasm)
        .map(|(a, b)| a.abs_diff(*b) as u64)
        .sum();
    let off = native
        .rgba
        .chunks_exact(4)
        .zip(wasm.chunks_exact(4))
        .filter(|(a, b)| a.iter().zip(*b).any(|(x, y)| x.abs_diff(*y) > 64))
        .count() as f64;
    let mean = total as f64 / channels;
    let share = off / (channels / 4.0);
    eprintln!("mean channel difference {mean:.3}, pixels off by > 64: {share:.4}");
    assert!(mean < 2.0, "mean channel difference {mean}");
    assert!(share < 0.01, "pixels off by > 64: {share}");
}

#[test]
fn a_quarter_turn_swaps_the_bitmaps_sides() {
    if !ready() {
        return;
    }
    let (id, answer) = open_file(MATRIX);
    let [w, h] = [0, 1].map(|i| answer["pages"][0][i].as_f64().unwrap() as f32);
    let turned = render(&RenderMeta {
        rotation: 1,
        ..meta(id, 0, 0.5)
    })
    .unwrap();
    close(id);
    assert_eq!((turned.width, turned.height), raster_size(w, h, 0.5, 1));
    assert_eq!(
        turned.rgba.len(),
        (turned.width * turned.height * 4) as usize
    );
}

#[test]
fn png_and_rgba_frames_agree() {
    if !ready() {
        return;
    }
    let (id, _) = open_file(MATRIX);
    let rgba = render_frame(&meta(id, 1, 0.5)).unwrap();
    let (head, bytes) = super::super::decode_frame(&rgba).unwrap();
    assert_eq!(head["format"], "rgba");
    let (w, h) = (
        head["width"].as_u64().unwrap(),
        head["height"].as_u64().unwrap(),
    );
    assert_eq!(bytes.len() as u64, w * h * 4);
    let png_frame = render_frame(&RenderMeta {
        png: true,
        ..meta(id, 1, 0.5)
    })
    .unwrap();
    close(id);
    let (head, png_bytes) = super::super::decode_frame(&png_frame).unwrap();
    assert_eq!(head["format"], "png");
    let mut reader = png::Decoder::new(Cursor::new(png_bytes))
        .read_info()
        .unwrap();
    let mut back = vec![0; reader.output_buffer_size().unwrap()];
    reader.next_frame(&mut back).unwrap();
    assert_eq!(back, bytes);
}

#[test]
fn pages_drawn_from_many_threads_match_one_thread() {
    if !ready() {
        return;
    }
    let (id, _) = open_file(MATRIX);
    let one: Vec<Vec<u8>> = (0..2)
        .map(|p| render(&meta(id, p, 0.5)).unwrap().rgba)
        .collect();
    let many: Vec<Vec<u8>> = std::thread::scope(|s| {
        let handles: Vec<_> = (0..8)
            .map(|i| s.spawn(move || render(&meta(id, i % 2, 0.5)).unwrap().rgba))
            .collect();
        handles.into_iter().map(|h| h.join().unwrap()).collect()
    });
    close(id);
    for (i, rgba) in many.iter().enumerate() {
        assert_eq!(rgba, &one[i % 2]);
    }
}

/// native-compute.md, PDF rendering: `GLADOFFICE_PDF_BENCH=<file.pdf> cargo test --release
/// --lib native::pdf_render::tests::bench -- --ignored --nocapture`; 50 pages at 150 dpi,
/// in 1 and in 4 threads, 3 runs each.
#[test]
#[ignore]
fn bench() {
    assert!(ready(), "stage PDFium first");
    let path = std::env::var("GLADOFFICE_PDF_BENCH").expect("GLADOFFICE_PDF_BENCH");
    let answer = open(std::fs::read(path).unwrap(), None).unwrap();
    let id = answer["id"].as_u64().unwrap() as u32;
    let pages = (answer["pageCount"].as_u64().unwrap() as i32).min(50);
    let scale = 150.0 / 72.0;
    for (threads, png) in [(1usize, false), (4, false), (1, true), (4, true)] {
        let mut times = Vec::new();
        for _ in 0..3 {
            let start = std::time::Instant::now();
            std::thread::scope(|s| {
                for t in 0..threads {
                    s.spawn(move || {
                        for p in (t as i32..pages).step_by(threads) {
                            render_frame(&RenderMeta {
                                png,
                                ..meta(id, p, scale)
                            })
                            .unwrap();
                        }
                    });
                }
            });
            times.push(start.elapsed().as_secs_f64());
        }
        times.sort_by(f64::total_cmp);
        println!(
            "{pages} pages, {threads} thread(s), {}: median {:.2} s (min {:.2}, max {:.2})",
            if png { "png" } else { "rgba" },
            times[1],
            times[0],
            times[2]
        );
    }
    close(id);
}
