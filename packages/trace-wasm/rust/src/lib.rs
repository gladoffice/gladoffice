// SPDX-License-Identifier: Apache-2.0
//! Trace image core (docs/spec/svg-editor.md, Trace image): a zero-import C-ABI WebAssembly
//! module around the vendored curve tracer. JavaScript hands it a label map (one palette
//! index a pixel, 255 = none) that its own pre-pass made; it returns the fitted outlines
//! of each colour as text, one shape a line:
//! `<palette index> M x y L x y C x1 y1 x2 y2 x y Z …` in label-map pixels.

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

const NONE: u8 = 255;

#[unsafe(no_mangle)]
pub extern "C" fn alloc(n: usize) -> *mut u8 {
    let mut v = Vec::<u8>::with_capacity(n.max(1));
    let p = v.as_mut_ptr();
    std::mem::forget(v);
    p
}

#[unsafe(no_mangle)]
pub extern "C" fn dealloc(ptr: *mut u8, n: usize) {
    unsafe { drop(Vec::from_raw_parts(ptr, 0, n.max(1))) }
}

/// The label map as the tracer's frontend: one layer per palette index, bottom to top.
/// Stacked: a colour's layer also covers the colours above it that touch it, so upper
/// shapes lie on lower ones and no gap shows between neighbours. Cut-out: each layer is
/// exactly its own pixels, and the mosaic shares every edge between two neighbours.
struct Labels<'a> {
    labels: &'a [u8],
    width: usize,
    height: usize,
    colors: usize,
    stacked: bool,
}

impl Labels<'_> {
    fn layer_mask(&self, k: u8) -> Option<BinaryImage> {
        let (w, h) = (self.width, self.height);
        let own = |l: u8| l == k;
        let mut image = BinaryImage::new_w_h(w, h);
        let mut any = false;
        if !self.stacked {
            for (i, &l) in self.labels.iter().enumerate() {
                if own(l) {
                    image.set_pixel(i % w, i / w, true);
                    any = true;
                }
            }
            return any.then_some(image);
        }
        // flood the pixels of this colour or above, starting from this colour's pixels
        let covers = |l: u8| l != NONE && l >= k;
        let mut seen = vec![false; w * h];
        let mut stack = Vec::new();
        for (i, &l) in self.labels.iter().enumerate() {
            if own(l) && !seen[i] {
                seen[i] = true;
                stack.push(i);
                while let Some(p) = stack.pop() {
                    image.set_pixel(p % w, p / w, true);
                    any = true;
                    let (x, y) = (p % w, p / w);
                    let mut visit = |q: usize| {
                        if !seen[q] && covers(self.labels[q]) {
                            seen[q] = true;
                            stack.push(q);
                        }
                    };
                    if x > 0 {
                        visit(p - 1);
                    }
                    if x + 1 < w {
                        visit(p + 1);
                    }
                    if y > 0 {
                        visit(p - w);
                    }
                    if y + 1 < h {
                        visit(p + w);
                    }
                }
            }
        }
        any.then_some(image)
    }
}

impl Frontend for Labels<'_> {
    fn segment(&self, _img: &ColorImage) -> Result<Segmentation, Error> {
        let mut seg = Segmentation::new(self.width as u32, self.height as u32);
        for k in 0..self.colors as u8 {
            if let Some(image) = self.layer_mask(k) {
                // the paint carries the palette index; JavaScript maps it to the colour
                seg.layers.push(Layer {
                    paint: Paint::Solid(Color::new_rgba(k, 0, 0, 255)),
                    mask: RegionMask::new(image, PointI32 { x: 0, y: 0 }),
                });
            }
        }
        Ok(seg)
    }
}

/// Trace a label map. `params` (f64): [cut-out 0/1, corner threshold °, length threshold
/// px, splice threshold °, simplify tolerance px (0 = off), max iterations, decimals].
/// Returns the text described above; its byte length goes to `out_len`.
#[unsafe(no_mangle)]
pub extern "C" fn trace(
    labels: *const u8,
    width: usize,
    height: usize,
    colors: usize,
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
            merge_diff: 0,
        }
    } else {
        Compositing::Stacked(Box::new(SplineFitter::new(fit)))
    };
    let pipeline = Pipeline {
        frontend: Box::new(Labels {
            labels,
            width,
            height,
            colors,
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
            let _ = write!(text, "{}", shape.paint.color().r);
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
    let mut bytes = text.into_bytes();
    bytes.shrink_to_fit();
    unsafe { *out_len = bytes.len() }
    let ptr = bytes.as_mut_ptr();
    std::mem::forget(bytes);
    ptr
}
