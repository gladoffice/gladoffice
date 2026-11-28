// SPDX-License-Identifier: Apache-2.0
//! Trace image core (docs/spec/svg-editor.md, Trace image): a zero-import C-ABI WebAssembly
//! module around the vendored curve tracer. JavaScript hands it a label map (one connected
//! region a label, in paint order) that its own pre-pass made; it returns the fitted
//! outlines of each region as text, one shape a line:
//! `<label> M x y L x y C x1 y1 x2 y2 x y Z …` in label-map pixels.

use std::fmt::Write as _;

use vtracer::compose::Compositing;
use vtracer::fitter::{FitParams, SplineFitter};
use vtracer::frontend::Frontend;
use vtracer::ir::{Layer, Paint, PathCmd, RegionMask, Segmentation};
use vtracer::mosaic::SplineSegmentFitter;
use vtracer::optimize::{CleanupPass, QuantizePass};
use vtracer::simplify::{CurvePass, SimplifyCurves};
use vtracer::svg::SvgWriter;
use vtracer::{ColorImage, Error, Pipeline, PointI32};
use visioncortex::{BinaryImage, Color};

const NONE: u32 = u32::MAX;

fn layout(n: usize) -> std::alloc::Layout {
    // 8-byte aligned, so JavaScript can view the buffer as u32 or f64
    std::alloc::Layout::from_size_align(n.max(1), 8).unwrap()
}

#[unsafe(no_mangle)]
pub extern "C" fn alloc(n: usize) -> *mut u8 {
    unsafe { std::alloc::alloc(layout(n)) }
}

#[unsafe(no_mangle)]
pub extern "C" fn dealloc(ptr: *mut u8, n: usize) {
    unsafe { std::alloc::dealloc(ptr, layout(n)) }
}

/// The label map as the tracer's frontend: one paint layer per label (a connected region),
/// bottom to top in label order. Stacked: a region's layer also covers, inside its bounding
/// box, the regions above it that it reaches through them (its holes and the edges of its
/// upper neighbours), so upper shapes lie on lower ones and no gap shows between them.
/// Cut-out: each layer is exactly its own pixels, and the mosaic shares every edge.
struct Labels<'a> {
    labels: &'a [u32],
    width: usize,
    height: usize,
    layers: usize,
    stacked: bool,
}

impl Labels<'_> {
    fn masks(&self) -> Vec<Option<RegionMask>> {
        let (w, h) = (self.width, self.height);
        // bounding box and first pixel of each label
        let mut boxes = vec![(usize::MAX, usize::MAX, 0usize, 0usize, usize::MAX); self.layers];
        let mut area = vec![0usize; self.layers];
        for (p, &l) in self.labels.iter().enumerate() {
            if l == NONE {
                continue;
            }
            area[l as usize] += 1;
            let b = &mut boxes[l as usize];
            let (x, y) = (p % w, p / w);
            if b.4 == usize::MAX {
                b.4 = p;
            }
            b.0 = b.0.min(x);
            b.1 = b.1.min(y);
            b.2 = b.2.max(x);
            b.3 = b.3.max(y);
        }
        let mut seen = vec![0u32; w * h];
        let mut stack = Vec::new();
        boxes
            .iter()
            .enumerate()
            .map(|(k, &(left, top, right, bottom, seed))| {
                if seed == usize::MAX {
                    return None;
                }
                // a box one pixel larger than the region's own; a large stacked region (a
                // background, a panel) covers what lies on it anywhere, so it keeps its whole
                // outline even where its own pixels are hidden
                let (left, top, right, bottom) = if self.stacked && area[k] * 20 >= w * h {
                    (0, 0, w - 1, h - 1)
                } else {
                    (
                        left.saturating_sub(1),
                        top.saturating_sub(1),
                        (right + 1).min(w - 1),
                        (bottom + 1).min(h - 1),
                    )
                };
                let k = k as u32;
                let mut image = BinaryImage::new_w_h(right - left + 1, bottom - top + 1);
                let covers = |l: u32| if self.stacked { l != NONE && l >= k } else { l == k };
                let stamp = k + 1;
                seen[seed] = stamp;
                stack.push(seed);
                while let Some(p) = stack.pop() {
                    let (x, y) = (p % w, p / w);
                    image.set_pixel(x - left, y - top, true);
                    let mut visit = |q: usize| {
                        if seen[q] != stamp && covers(self.labels[q]) {
                            seen[q] = stamp;
                            stack.push(q);
                        }
                    };
                    if x > left {
                        visit(p - 1);
                    }
                    if x < right {
                        visit(p + 1);
                    }
                    if y > top {
                        visit(p - w);
                    }
                    if y < bottom {
                        visit(p + w);
                    }
                }
                Some(RegionMask::new(image, PointI32 { x: left as i32, y: top as i32 }))
            })
            .collect()
    }
}

impl Frontend for Labels<'_> {
    fn segment(&self, _img: &ColorImage) -> Result<Segmentation, Error> {
        let mut seg = Segmentation::new(self.width as u32, self.height as u32);
        for (k, mask) in self.masks().into_iter().enumerate() {
            if let Some(mask) = mask {
                // the paint carries the label (24 bits); JavaScript maps it to its colour
                let paint = Color::new_rgba(k as u8, (k >> 8) as u8, (k >> 16) as u8, 255);
                seg.layers.push(Layer { paint: Paint::Solid(paint), mask });
            }
        }
        Ok(seg)
    }
}

/// Trace a label map (`u32` a pixel, `u32::MAX` = none; labels 0..layers, each one connected
/// region). `params` (f64): [cut-out 0/1, corner threshold °, length threshold px, splice
/// threshold °, simplify tolerance px (0 = off), max iterations, decimals].
/// Returns the text described above; its byte length goes to `out_len`.
#[unsafe(no_mangle)]
pub extern "C" fn trace(
    labels: *const u32,
    width: usize,
    height: usize,
    layers: usize,
    params: *const f64,
    out_len: *mut usize,
) -> *mut u8 {
    let labels = unsafe { std::slice::from_raw_parts(labels, width * height) };
    let p = unsafe { std::slice::from_raw_parts(params, 7) };
    let cutout = p[0] != 0.0;
    let deg = |d: f64| d.to_radians();
    let fit = FitParams {
        corner_threshold: deg(p[1]),
        length_threshold: p[2],
        max_iterations: p[5] as usize,
        splice_threshold: deg(p[3]),
    };
    let passes: Vec<Box<dyn CurvePass>> = if p[4] > 0.0 {
        vec![Box::new(SimplifyCurves {
            tolerance: p[4],
            corner_threshold: fit.corner_threshold,
        })]
    } else {
        Vec::new()
    };
    let compositing = if cutout {
        Compositing::Mosaic {
            fitter: Box::new(SplineSegmentFitter {
                corner_threshold: fit.corner_threshold,
                length_threshold: fit.length_threshold,
                max_iterations: fit.max_iterations,
                splice_threshold: fit.splice_threshold,
                ..SplineSegmentFitter::default()
            }),
            merge_diff: -1,
        }
    } else {
        Compositing::Stacked(Box::new(SplineFitter::new(fit)))
    };
    let pipeline = Pipeline {
        frontend: Box::new(Labels {
            labels,
            width,
            height,
            layers,
            stacked: !cutout,
        }),
        color_fitters: Vec::new(),
        compositing,
        curve_passes: passes,
        optimizers: vec![Box::new(QuantizePass::new(p[6] as u32)), Box::new(CleanupPass)],
        writer: SvgWriter::default(),
    };
    let image = ColorImage {
        pixels: Vec::new(),
        width,
        height,
    };
    let mut text = String::new();
    if let Ok(doc) = pipeline.run(&image) {
        for shape in &doc.shapes {
            let c = shape.paint.color();
            let _ = write!(text, "{}", c.r as u32 | (c.g as u32) << 8 | (c.b as u32) << 16);
            for sub in &shape.path.subpaths {
                for cmd in &sub.commands {
                    let _ = match cmd {
                        PathCmd::MoveTo(a) => write!(text, " M {} {}", a.x, a.y),
                        PathCmd::LineTo(a) => write!(text, " L {} {}", a.x, a.y),
                        PathCmd::CubicTo(a, b, c) => {
                            write!(text, " C {} {} {} {} {} {}", a.x, a.y, b.x, b.y, c.x, c.y)
                        }
                        PathCmd::Close => write!(text, " Z"),
                    };
                }
            }
            text.push('\n');
        }
    }
    let ptr = alloc(text.len());
    unsafe {
        std::ptr::copy_nonoverlapping(text.as_ptr(), ptr, text.len());
        *out_len = text.len();
    }
    ptr
}
