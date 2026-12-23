//! SSIMULACRA2 against a fixed original, behind a C ABI for src/engine/look/index.ts.
//!
//! fast-ssim2 reproduces the reference tool bit for bit, which takes fused multiply-add: software in
//! WebAssembly SIMD, and most of the time spent. Only the mean structural error is small enough for that
//! rounding to show in a score, and it has next to no weight on the two largest scales. Those two,
//! 15/16 of the pixels, are therefore compared here with plain arithmetic, on the channels that have
//! weight; fast-ssim2 does the rest. look.test.ts holds the scores to the reference tool's.

use fast_ssim2::pipeline::gauss::create_recursive_gaussian;
use fast_ssim2::pipeline::score::{ScaleAggregates, transform, weighted_sum};
use fast_ssim2::pipeline::{EncodedData, EncodedSrgb, downsample_planes, linearize};
use fast_ssim2::{PixelFormat, PixelView, Ssimulacra2Reference};
use std::array::from_fn;
use std::slice;

/// Source pixels per side of a heat map cell, a power of two. index.ts has the same constant.
const CELL: usize = 8;
/// A cell larger than any image: everything is pooled into one score.
const WHOLE: usize = 1 << 30;
const SCALES: usize = 6;
/// Scales compared here. Images with a side under SMALL are left to fast-ssim2 entirely.
const LARGE_SCALES: usize = 2;
const SMALL: usize = 128;
/// Samples the blur reaches to each side.
const REACH: usize = 4;
const TAPS: usize = 2 * REACH + 1;

/// One XYB channel (0 = X, 1 = Y) of one large scale.
struct Plane {
    scale: usize,
    channel: usize,
    width: usize,
    height: usize,
    data: Vec<f32>,
}

/// The large scales, and what is left for fast-ssim2: linear RGB.
struct Pyramid {
    planes: Vec<Plane>,
    rest: Vec<f32>,
    width: usize,
    height: usize,
}

impl Pyramid {
    fn new(rgba: &[u8], mut width: usize, mut height: usize) -> Self {
        let mut rgb = Vec::with_capacity(width * height * 3);
        rgb.extend(rgba.chunks_exact(4).flat_map(|p| [p[0], p[1], p[2]]));
        let mut linear =
            linearize(&EncodedSrgb { width, height, data: EncodedData::U8(rgb), alpha: None }, 0.0);
        let mut planes = Vec::new();
        if width.min(height) >= SMALL {
            for scale in 0..LARGE_SCALES {
                let (smaller, w, h) = downsample_planes(&linear, width, height);
                let [x, y] = to_xy(linear);
                // X has next to no weight at full size.
                if scale > 0 {
                    planes.push(Plane { scale, channel: 0, width, height, data: x });
                }
                planes.push(Plane { scale, channel: 1, width, height, data: y });
                (linear, width, height) = (smaller, w, h);
            }
        }
        let [r, g, b] = linear;
        let rest = r.into_iter().zip(g).zip(b).flat_map(|((r, g), b)| [r, g, b]).collect();
        Pyramid { planes, rest, width, height }
    }

    fn rest(&self) -> PixelView<'_> {
        let bytes = unsafe { self.rest.align_to().1 };
        let (width, height) = (self.width as u32, self.height as u32);
        PixelView::new(bytes, width, height, self.width * 12, PixelFormat::RGBF32_LINEAR).unwrap()
    }
}

/// X and Y of libjxl's opsin space with SSIMULACRA2's offsets, in the memory of R and G.
fn to_xy([mut r, mut g, b]: [Vec<f32>; 3]) -> [Vec<f32>; 2] {
    const BIAS: f32 = 0.003_793_073_4;
    const CBRT_BIAS: f32 = 0.155_954_2;
    for ((r, g), b) in r.iter_mut().zip(&mut g).zip(&b) {
        let l = cbrt(0.3 * *r + 0.622 * *g + 0.078 * b + BIAS) - CBRT_BIAS;
        let m = cbrt(0.23 * *r + 0.692 * *g + 0.078 * b + BIAS) - CBRT_BIAS;
        *r = 0.5 * (l - m) * 14.0 + 0.42;
        *g = 0.5 * (l + m) + 0.01;
    }
    [r, g]
}

/// Cube root of a positive number without branches, so that the loop above vectorizes: an estimate of
/// 1/cbrt(x) from the exponent bits, then Newton's method.
#[inline(always)]
fn cbrt(x: f32) -> f32 {
    let mut r = f32::from_bits(0x5480_0000 - (x.to_bits() >> 23) * 0x002a_aaaa);
    for _ in 0..4 {
        r = r * (4.0 / 3.0) - x * (1.0 / 3.0) * (r * r) * (r * r);
    }
    r * r * x
}

/// The metric's Gaussian over one image, a row at a time: only the rows in reach are kept.
struct Blur {
    /// Weight at distance 0..=REACH.
    taps: [f32; REACH + 1],
    padded: Vec<f32>,
    rows: [Vec<f32>; TAPS],
    out: Vec<f32>,
}

impl Blur {
    fn new(width: usize) -> Self {
        // The reference filters recursively, but its response is finite; a unit impulse shows the weights.
        let (mut impulse, mut response) = ([0.0; 32], [0.0; 32]);
        impulse[16] = 1.0;
        create_recursive_gaussian(1.5).fast_gaussian_1d(&impulse, &mut response);
        Blur {
            taps: from_fn(|i| response[16 + i]),
            padded: vec![0.0; width + 2 * REACH],
            rows: from_fn(|_| vec![0.0; width]),
            out: vec![0.0; width],
        }
    }

    /// Takes row `y` as a product of two rows, `None` below the image. `out` is then row `y - REACH`.
    fn push(&mut self, y: usize, row: Option<(&[f32], &[f32])>) {
        let width = self.out.len();
        let newest = &mut self.rows[y % TAPS];
        if let Some((a, b)) = row {
            for ((p, a), b) in self.padded[REACH..].iter_mut().zip(a).zip(b) {
                *p = a * b;
            }
            weigh(&self.taps, from_fn(|i| &self.padded[i..i + width]), newest);
        } else {
            newest.fill(0.0);
        }
        // Oldest first; rows above the image are still zero.
        weigh(&self.taps, from_fn(|i| &self.rows[(y + 1 + i) % TAPS][..width]), &mut self.out);
    }
}

#[inline(always)]
fn weigh([k0, k1, k2, k3, k4]: &[f32; REACH + 1], p: [&[f32]; TAPS], out: &mut [f32]) {
    for (x, out) in out.iter_mut().enumerate() {
        *out = k0 * p[4][x]
            + k1 * (p[3][x] + p[5][x])
            + k2 * (p[2][x] + p[6][x])
            + k3 * (p[1][x] + p[7][x])
            + k4 * (p[0][x] + p[8][x]);
    }
}

/// Calls `row` with the metric's three error terms for each row: structure, added edges, lost edges.
fn compare(a: &Plane, b: &Plane, mut row: impl FnMut(usize, [&[f32]; 3])) {
    let (width, height) = (a.width, a.height);
    let ones = vec![1.0; width];
    let [mut mean_a, mut mean_b, mut aa, mut bb, mut ab]: [Blur; 5] = from_fn(|_| Blur::new(width));
    let [mut structure, mut added, mut lost]: [Vec<f32>; 3] = from_fn(|_| vec![0.0; width]);
    for y in 0..height + REACH {
        let line = |y: usize| y * width..(y + 1) * width;
        let rows = (y < height).then(|| (&a.data[line(y)], &b.data[line(y)]));
        mean_a.push(y, rows.map(|(a, _)| (a, &ones[..])));
        mean_b.push(y, rows.map(|(_, b)| (b, &ones[..])));
        aa.push(y, rows.map(|(a, _)| (a, a)));
        bb.push(y, rows.map(|(_, b)| (b, b)));
        ab.push(y, rows);
        let Some(y) = y.checked_sub(REACH) else { continue };
        let (a, b) = (&a.data[line(y)], &b.data[line(y)]);
        let [mean_a, mean_b, aa, bb, ab] =
            [&mean_a, &mean_b, &aa, &bb, &ab].map(|blur| &blur.out[..width]);
        let [structure, added, lost] =
            [&mut structure, &mut added, &mut lost].map(|term| &mut term[..width]);
        for x in 0..width {
            const C2: f32 = 0.0009;
            let (ma, mb) = (mean_a[x], mean_b[x]);
            let covariance = 2.0 * (ab[x] - ma * mb) + C2;
            let variance = (aa[x] - ma * ma) + (bb[x] - mb * mb) + C2;
            let d = 1.0 - (1.0 - (ma - mb) * (ma - mb)) * covariance / variance;
            structure[x] = if d > 0.0 { d } else { 0.0 };
            let (edge_a, edge_b) = ((a[x] - ma).abs(), (b[x] - mb).abs());
            let d = (edge_b - edge_a) / (1.0 + edge_a);
            added[x] = if d > 0.0 { d } else { 0.0 };
            lost[x] = if d < 0.0 { -d } else { 0.0 };
        }
        row(y, [structure, added, lost]);
    }
}

/// Error terms of one channel on one scale, summed per cell: v and v^4 of each term.
struct Cells {
    width: usize,
    height: usize,
    side: usize,
    across: usize,
    sums: Vec<[f64; 6]>,
}

impl Cells {
    /// `cell` is in source pixels. On the coarsest scales one sample covers several cells.
    fn new(cell: usize, scale: usize, width: usize, height: usize) -> Self {
        let side = (cell >> scale).max(1);
        let across = width.div_ceil(side);
        Cells { width, height, side, across, sums: vec![[0.0; 6]; across * height.div_ceil(side)] }
    }

    fn add_row(&mut self, y: usize, terms: [&[f32]; 3]) {
        let cells = &mut self.sums[y / self.side * self.across..][..self.across];
        for (x, sums) in cells.iter_mut().enumerate() {
            let range = x * self.side..(x * self.side + self.side).min(self.width);
            for (term, sums) in terms.iter().zip(sums.chunks_exact_mut(2)) {
                let (groups, rest) = term[range.clone()].as_chunks::<4>();
                let (mut first, mut fourth) = ([0f32; 4], [0f32; 4]);
                for group in groups {
                    for i in 0..4 {
                        first[i] += group[i];
                        fourth[i] += (group[i] * group[i]) * (group[i] * group[i]);
                    }
                }
                sums[0] += f64::from(first.iter().chain(rest).sum::<f32>());
                sums[1] += f64::from(fourth.iter().sum::<f32>() + rest.iter().map(|v| v.powi(4)).sum::<f32>());
            }
        }
    }

    /// The weighted error of the cell at a position on this scale's grid.
    fn error(&self, x: usize, y: usize, weights: &[f64; 6]) -> f64 {
        let side = self.side;
        let samples = side.min(self.width - x * side) * side.min(self.height - y * side);
        let means = self.sums[y * self.across + x].map(|sum| sum / samples as f64);
        (0..3).map(|i| weights[2 * i] * means[2 * i] + weights[2 * i + 1] * means[2 * i + 1].sqrt().sqrt()).sum()
    }
}

/// The metric's weights for one channel on one scale in the order of `Cells::sums`, read off its sum.
fn weights(scale: usize, channel: usize, scales: usize) -> [f64; 6] {
    from_fn(|i| {
        let mut unit: Vec<_> =
            (0..scales).map(|_| ScaleAggregates { avg_ssim: [0.0; 6], avg_edgediff: [0.0; 12] }).collect();
        match i {
            0 | 1 => unit[scale].avg_ssim[channel * 2 + i] = 1.0,
            _ => unit[scale].avg_edgediff[channel * 4 + i - 2] = 1.0,
        }
        weighted_sum(&unit)
    })
}

pub struct Look {
    width: usize,
    height: usize,
    planes: Vec<Plane>,
    rest: Ssimulacra2Reference,
}

impl Look {
    fn new(rgba: &[u8], width: usize, height: usize) -> Self {
        let pyramid = Pyramid::new(rgba, width, height);
        let rest = Ssimulacra2Reference::new(&pyramid.rest()).unwrap();
        Look { width, height, planes: pyramid.planes, rest }
    }

    /// The score of each cell of `cell` source pixels, as if the whole image looked like it.
    fn scores(&self, rgba: &[u8], cell: usize) -> Vec<f64> {
        let changed = Pyramid::new(rgba, self.width, self.height);
        let maps = self.rest.compare_with_maps(&changed.rest()).unwrap();
        let large = if self.planes.is_empty() { 0 } else { LARGE_SCALES };
        let scales = SCALES.min(large + maps.scales.len());

        let mut errors = vec![0.0; self.width.div_ceil(cell) * self.height.div_ceil(cell)];
        let mut add = |scale: usize, channel: usize, cells: Cells| {
            let weights = weights(scale, channel, scales);
            let shift = (scale as u32).saturating_sub(cell.ilog2());
            let columns = self.width.div_ceil(cell);
            for (i, error) in errors.iter_mut().enumerate() {
                *error += cells.error(i % columns >> shift, i / columns >> shift, &weights);
            }
        };
        for (a, b) in self.planes.iter().zip(&changed.planes) {
            let mut cells = Cells::new(cell, a.scale, a.width, a.height);
            compare(a, b, |y, terms| cells.add_row(y, terms));
            add(a.scale, a.channel, cells);
        }
        for (scale, map) in (large..scales).zip(&maps.scales) {
            for channel in 0..3 {
                let mut cells = Cells::new(cell, scale, map.width, map.height);
                let terms = [&map.ssim, &map.artifact, &map.detail_lost].map(|term| &term[channel]);
                for y in 0..map.height {
                    cells.add_row(y, terms.map(|term| &term[y * map.width..][..map.width]));
                }
                add(scale, channel, cells);
            }
        }
        errors.into_iter().map(transform).collect()
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; len].into_boxed_slice()).cast()
}

/// # Safety
/// `ptr` came from `alloc(len)`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn dealloc(ptr: *mut u8, len: usize) {
    drop(unsafe { Box::from_raw(slice::from_raw_parts_mut(ptr, len)) });
}

/// # Safety
/// `rgba` holds `width * height * 4` bytes, neither side zero.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn create(rgba: *const u8, width: usize, height: usize) -> *mut Look {
    let rgba = unsafe { slice::from_raw_parts(rgba, width * height * 4) };
    Box::into_raw(Box::new(Look::new(rgba, width, height)))
}

/// # Safety
/// `look` came from `create` and is not used again.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn destroy(look: *mut Look) {
    drop(unsafe { Box::from_raw(look) });
}

/// # Safety
/// `rgba` holds an image of the original's size.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn score(look: &Look, rgba: *const u8) -> f64 {
    let rgba = unsafe { slice::from_raw_parts(rgba, look.width * look.height * 4) };
    look.scores(rgba, WHOLE)[0]
}

/// 0 where a cell scores 90 or more (no visible change even when flipping between the two on the metric's
/// published scale), 255 from 50 down (medium quality: plainly visible).
///
/// # Safety
/// `rgba` holds an image of the original's size, `out` one byte per cell.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn diff_map(look: &Look, rgba: *const u8, out: *mut u8) {
    let rgba = unsafe { slice::from_raw_parts(rgba, look.width * look.height * 4) };
    let scores = look.scores(rgba, CELL);
    let out = unsafe { slice::from_raw_parts_mut(out, scores.len()) };
    for (out, score) in out.iter_mut().zip(scores) {
        *out = ((90.0 - score) / 40.0 * 255.0).round() as u8;
    }
}
