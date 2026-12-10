// SPDX-License-Identifier: Apache-2.0
//! Trace image core (docs/spec/svg-editor.md, Trace image): the curve tracer around the
//! vendored vtracer, built as a zero-import C-ABI WebAssembly module for the page and as a
//! Rust library for the desktop app's native path (docs/spec/native-compute.md, Trace image).
//! JavaScript hands it a label map (one connected region a label, in paint order) that its
//! own pre-pass made; it returns the fitted outlines of each region as text, one shape a line:
//! `<label> M x y L x y C x1 y1 x2 y2 x y Z …` in label-map pixels.

use std::fmt::Write as _;

use visioncortex::{BinaryImage, Color};
use vtracer::compose::Compositing;
use vtracer::fitter::{FitParams, SplineFitter};
use vtracer::frontend::Frontend;
use vtracer::ir::{Layer, Paint, PathCmd, RegionMask, Segmentation, Shape};
use vtracer::mosaic::SplineSegmentFitter;
use vtracer::optimize::{CleanupPass, OptimizerPass, QuantizePass};
use vtracer::simplify::{CurvePass, SimplifyCurves};
use vtracer::{ColorImage, Error, PointI32, VectorDoc};

/// A pixel of no region.
pub const NONE: u32 = u32::MAX;

/// The tracer's options, in the order of the WebAssembly `params` array: [cut-out 0/1,
/// corner threshold °, length threshold px, splice threshold °, simplify tolerance px
/// (0 = off), max iterations, decimals].
pub type Params = [f64; 7];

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

/// A layer's box (left, top, right, bottom, inclusive) and its region's first pixel.
type Region = (usize, usize, usize, usize, usize);

impl Labels<'_> {
    /// Each label's region, `None` for a label with no pixel.
    fn regions(&self) -> Vec<Option<Region>> {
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
                Some(if self.stacked && area[k] * 20 >= w * h {
                    (0, 0, w - 1, h - 1, seed)
                } else {
                    (
                        left.saturating_sub(1),
                        top.saturating_sub(1),
                        (right + 1).min(w - 1),
                        (bottom + 1).min(h - 1),
                        seed,
                    )
                })
            })
            .collect()
    }

    /// Label `k`'s layer: the pixels its region reaches inside its box, its paint the label
    /// (24 bits; JavaScript maps it to its colour). Each layer needs only its own region, so
    /// layers can be made on any thread.
    fn layer(&self, k: usize, (left, top, right, bottom, seed): Region) -> Layer {
        let w = self.width;
        let label = k as u32;
        let covers = |l: u32| {
            if self.stacked {
                l != NONE && l >= label
            } else {
                l == label
            }
        };
        // the mask is its own visited set
        let mut image = BinaryImage::new_w_h(right - left + 1, bottom - top + 1);
        image.set_pixel(seed % w - left, seed / w - top, true);
        let mut stack = vec![seed];
        while let Some(p) = stack.pop() {
            let (x, y) = (p % w, p / w);
            let mut visit = |q: usize, qx: usize, qy: usize| {
                if !image.get_pixel(qx - left, qy - top) && covers(self.labels[q]) {
                    image.set_pixel(qx - left, qy - top, true);
                    stack.push(q);
                }
            };
            if x > left {
                visit(p - 1, x - 1, y);
            }
            if x < right {
                visit(p + 1, x + 1, y);
            }
            if y > top {
                visit(p - w, x, y - 1);
            }
            if y < bottom {
                visit(p + w, x, y + 1);
            }
        }
        let paint = Color::new_rgba(k as u8, (k >> 8) as u8, (k >> 16) as u8, 255);
        Layer {
            paint: Paint::Solid(paint),
            mask: RegionMask::new(
                image,
                PointI32 {
                    x: left as i32,
                    y: top as i32,
                },
            ),
        }
    }
}

impl Frontend for Labels<'_> {
    fn segment(&self, _img: &ColorImage) -> Result<Segmentation, Error> {
        let mut seg = Segmentation::new(self.width as u32, self.height as u32);
        for (k, region) in self.regions().into_iter().enumerate() {
            if let Some(region) = region {
                seg.layers.push(self.layer(k, region));
            }
        }
        Ok(seg)
    }
}

fn fit_params(p: &Params) -> FitParams {
    FitParams {
        corner_threshold: p[1].to_radians(),
        length_threshold: p[2],
        max_iterations: p[5] as usize,
        splice_threshold: p[3].to_radians(),
    }
}

fn curve_passes(p: &Params) -> Vec<Box<dyn CurvePass>> {
    if p[4] > 0.0 {
        vec![Box::new(SimplifyCurves {
            tolerance: p[4],
            corner_threshold: p[1].to_radians(),
        })]
    } else {
        Vec::new()
    }
}

fn optimize(doc: &mut VectorDoc, p: &Params) {
    QuantizePass::new(p[6] as u32).run(doc);
    CleanupPass.run(doc);
}

fn frontend<'a>(
    labels: &'a [u32],
    width: usize,
    height: usize,
    layers: usize,
    p: &Params,
) -> Labels<'a> {
    Labels {
        labels,
        width,
        height,
        layers,
        stacked: p[0] == 0.0,
    }
}

fn segment(labels: &[u32], width: usize, height: usize, layers: usize, p: &Params) -> Segmentation {
    let image = ColorImage {
        pixels: Vec::new(),
        width,
        height,
    };
    frontend(labels, width, height, layers, p)
        .segment(&image)
        .unwrap_or_else(|_| Segmentation::new(width as u32, height as u32))
}

/// Trace a label map (`u32` a pixel, [`NONE`] = none; labels 0..layers, each one connected
/// region; `labels.len() == width * height`) on this thread.
pub fn trace(labels: &[u32], width: usize, height: usize, layers: usize, p: &Params) -> String {
    let seg = segment(labels, width, height, layers, p);
    let fit = fit_params(p);
    let compositing = if p[0] != 0.0 {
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
    let mut doc = compositing.compose(&seg, &curve_passes(p));
    optimize(&mut doc, p);
    write_shapes(&doc.shapes)
}

/// [`trace`] with the stacked layers fitted on up to `threads` threads; the text is the same,
/// since each stacked layer is fitted alone and the optimizer passes work shape by shape. A
/// cut-out trace shares every edge between its layers, so it runs on one thread.
#[cfg(not(target_arch = "wasm32"))]
pub fn trace_parallel(
    labels: &[u32],
    width: usize,
    height: usize,
    layers: usize,
    p: &Params,
    threads: usize,
) -> String {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use vtracer::fitter::CurveFitter;
    use vtracer::ir::MultiPath;
    if p[0] != 0.0 || threads <= 1 {
        return trace(labels, width, height, layers, p);
    }
    let frontend = frontend(labels, width, height, layers, p);
    let regions = frontend.regions();
    let fitter = SplineFitter::new(fit_params(p));
    let next = AtomicUsize::new(0);
    // one layer at a time from a shared counter: a background layer costs as much as
    // hundreds of small ones, so fixed chunks would leave threads idle
    let mut fitted: Vec<(usize, Shape)> = std::thread::scope(|scope| {
        let workers: Vec<_> = (0..threads.min(regions.len().max(1)))
            .map(|_| {
                scope.spawn(|| {
                    let passes = curve_passes(p);
                    let mut done = Vec::new();
                    loop {
                        let i = next.fetch_add(1, Ordering::Relaxed);
                        let Some(region) = regions.get(i) else {
                            break;
                        };
                        let Some(region) = *region else { continue };
                        let layer = frontend.layer(i, region);
                        // compose.rs's fit_region (private there), for one stacked layer
                        let mut path = MultiPath::new();
                        for mut geom in fitter.fit_region(&layer.mask) {
                            for pass in &passes {
                                geom = pass.ring(geom);
                            }
                            path.push(geom.into_closed_subpath());
                        }
                        if !path.is_empty() {
                            done.push((
                                i,
                                Shape {
                                    paint: layer.paint,
                                    path,
                                },
                            ));
                        }
                    }
                    done
                })
            })
            .collect();
        workers
            .into_iter()
            .flat_map(|w| w.join().unwrap_or_else(|e| std::panic::resume_unwind(e)))
            .collect()
    });
    fitted.sort_unstable_by_key(|&(i, _)| i);
    let mut doc = VectorDoc::new(width as u32, height as u32);
    doc.shapes = fitted.into_iter().map(|(_, shape)| shape).collect();
    optimize(&mut doc, p);
    write_shapes(&doc.shapes)
}

fn write_shapes(shapes: &[Shape]) -> String {
    let mut text = String::new();
    for shape in shapes {
        let c = shape.paint.color();
        let _ = write!(
            text,
            "{}",
            c.r as u32 | (c.g as u32) << 8 | (c.b as u32) << 16
        );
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
    text
}

#[cfg(target_arch = "wasm32")]
mod wasm {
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

    /// [`super::trace`] over the module's memory; the text's byte length goes to `out_len`.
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
        let p: super::Params = std::array::from_fn(|i| unsafe { *params.add(i) });
        let text = super::trace(labels, width, height, layers, &p);
        let ptr = alloc(text.len());
        unsafe {
            std::ptr::copy_nonoverlapping(text.as_ptr(), ptr, text.len());
            *out_len = text.len();
        }
        ptr
    }
}
