// Semua algoritma pengolahan citra. Citra = {width, height, data: RGBA}
const P = (() => {
  const clip = v => v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
  const gray = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
  const blank = (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });

  // Operasi titik: f(r,g,b,i) -> [r,g,b]
  function point(img, f) {
    const out = blank(img.width, img.height), a = img.data, o = out.data;
    for (let i = 0; i < a.length; i += 4) {
      const [r, g, b] = f(a[i], a[i + 1], a[i + 2], i);
      o[i] = clip(r); o[i + 1] = clip(g); o[i + 2] = clip(b); o[i + 3] = a[i + 3];
    }
    return out;
  }
  const each = (img, f) => point(img, (r, g, b) => [f(r), f(g), f(b)]);

  // ---------- Konversi warna ----------
  const grayscale = img => point(img, (r, g, b) => { const y = gray(r, g, b); return [y, y, y]; });
  const threshold = (img, T) => point(img, (r, g, b) => { const v = Math.round(gray(r, g, b)) >= T ? 255 : 0; return [v, v, v]; });

  function rgb2hsv(r, g, b) {                       // H 0..360, S dan V 0..1
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [(h * 60 + 360) % 360, max ? d / max : 0, max];
  }
  const rgb2ycbcr = (r, g, b) => [gray(r, g, b),
    128 - 0.168736 * r - 0.331264 * g + 0.5 * b,
    128 + 0.5 * r - 0.418688 * g - 0.081312 * b];

  // ch: -1 = tiga kanal sekaligus, 0/1/2 = satu kanal
  const pick = (c, ch) => ch < 0 ? c : [c[ch], c[ch], c[ch]];
  const hsv = (img, ch) => point(img, (r, g, b) => {
    const [h, s, v] = rgb2hsv(r, g, b);
    return pick([h / 360 * 255, s * 255, v * 255], ch);
  });
  const ycbcr = (img, ch) => point(img, (r, g, b) => pick(rgb2ycbcr(r, g, b), ch));

  // ---------- Aritmetika dan logika ----------
  // b: citra kedua (ukuran sama) atau null; k: konstanta
  const ARIT = {
    tambah: (x, y) => x + y,
    kurang: (x, y) => x - y,
    mutlak: (x, y) => Math.abs(x - y),
    kali:   (x, y, citra) => citra ? x * y / 255 : x * y,
    bagi:   (x, y, citra) => citra ? x / Math.max(y, 1) * 255 : (y === 0 ? 255 : x / y),
    and: (x, y) => x & y,
    or:  (x, y) => x | y,
    xor: (x, y) => x ^ y
  };
  function duaOperand(img, op, b, k) {
    const f = ARIT[op];
    return point(img, (r, g, bl, i) => [r, g, bl].map((x, c) => f(x, b ? b.data[i + c] : k, !!b)));
  }
  const not = img => each(img, v => 255 - v);

  // ---------- Intensitas ----------
  const brightness = (img, b) => each(img, v => v + b);
  const contrast = (img, c) => each(img, v => c * (v - 128) + 128);
  const negative = not;

  // Adaptive threshold: T(x,y) = rata-rata jendela - C
  function adaptive(img, size, C) {
    const { width: w, height: h } = img, g = grayscale(img).data;
    const S = new Float64Array((w + 1) * (h + 1));      // integral image
    for (let y = 0; y < h; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) {
        row += g[(y * w + x) * 4];
        S[(y + 1) * (w + 1) + x + 1] = S[y * (w + 1) + x + 1] + row;
      }
    }
    const r = Math.floor(size / 2), W = w + 1;
    return point(img, (_r, _g, _b, i) => {
      const x = (i / 4) % w, y = Math.floor(i / 4 / w);
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      const mean = (S[y1 * W + x1] - S[y0 * W + x1] - S[y1 * W + x0] + S[y0 * W + x0]) / ((x1 - x0) * (y1 - y0));
      const v = g[i] > mean - C ? 255 : 0;
      return [v, v, v];
    });
  }

  // ---------- Histogram ----------
  // ch: 0=R, 1=G, 2=B, 3=grayscale
  function histogram(img, ch) {
    const h = new Array(256).fill(0), a = img.data;
    for (let i = 0; i < a.length; i += 4)
      h[ch === 3 ? Math.round(gray(a[i], a[i + 1], a[i + 2])) : a[i + ch]]++;
    return h;
  }
  const cdf = h => { const n = h.reduce((s, v) => s + v, 0); let t = 0; return h.map(v => (t += v) / n); };

  // Histogram matching: cari z sehingga CDF_ref(z) >= CDF_asal(r)
  function matching(img, ref) {
    const luts = [0, 1, 2].map(c => {
      const a = cdf(histogram(img, c)), b = cdf(histogram(ref, c));
      let z = 0;
      return a.map(v => { while (z < 255 && b[z] < v - 1e-12) z++; return z; });
    });
    return point(img, (r, g, b) => [luts[0][r], luts[1][g], luts[2][b]]);
  }

  // Stretching: s = (r - min) / (max - min) * 255, per kanal
  function stretching(img) {
    const range = [0, 1, 2].map(c => {
      const h = histogram(img, c);
      return [h.findIndex(v => v), 255 - [...h].reverse().findIndex(v => v)];
    });
    return point(img, (...p) => [0, 1, 2].map(c => {
      const [lo, hi] = range[c];
      return hi === lo ? p[c] : (p[c] - lo) * 255 / (hi - lo);
    }));
  }

  // ---------- Geometri (backward mapping) ----------
  // map(x,y) mengembalikan koordinat asal; di luar citra = hitam
  function warp(img, w, h, map, bilinear) {
    const out = blank(w, h), a = img.data, W = img.width, H = img.height;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        let [u, v] = map(x, y);
        out.data[o + 3] = 255;
        if (u < -0.5 || v < -0.5 || u >= W - 0.5 || v >= H - 0.5) continue;
        u = Math.min(W - 1, Math.max(0, u)); v = Math.min(H - 1, Math.max(0, v));
        if (!bilinear) {
          const i = (Math.round(v) * W + Math.round(u)) * 4;
          for (let c = 0; c < 4; c++) out.data[o + c] = a[i + c];
          continue;
        }
        const x0 = Math.floor(u), y0 = Math.floor(v), x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(H - 1, y0 + 1);
        const p = u - x0, q = v - y0;
        for (let c = 0; c < 4; c++) {
          const at = (i, j) => a[(j * W + i) * 4 + c];
          out.data[o + c] = (at(x0, y0) * (1 - p) + at(x1, y0) * p) * (1 - q) + (at(x0, y1) * (1 - p) + at(x1, y1) * p) * q;
        }
      }
    return out;
  }
  const translasi = (img, dx, dy) => warp(img, img.width, img.height, (x, y) => [x - dx, y - dy]);
  function rotasi(img, deg) {                          // positif = berlawanan arah jarum jam
    const t = deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t), W = img.width, H = img.height;
    const w = Math.ceil(Math.abs(W * c) + Math.abs(H * s) - 1e-9);
    const h = Math.ceil(Math.abs(W * s) + Math.abs(H * c) - 1e-9);
    return warp(img, w, h, (x, y) => {
      const X = x - (w - 1) / 2, Y = y - (h - 1) / 2;
      return [c * X - s * Y + (W - 1) / 2, s * X + c * Y + (H - 1) / 2];
    }, true);
  }
  const scaling = (img, sx, sy, bilinear) => warp(img,
    Math.max(1, Math.round(img.width * sx)), Math.max(1, Math.round(img.height * sy)),
    (x, y) => [(x + 0.5) / sx - 0.5, (y + 0.5) / sy - 0.5], bilinear);
  const flip = (img, hor, ver) => warp(img, img.width, img.height,
    (x, y) => [hor ? img.width - 1 - x : x, ver ? img.height - 1 - y : y]);

  // ---------- Pelacakan tepi ----------
  // Kernel Gx dan Gy; titik acuan (o) = pusat 3x3, atau pojok kiri atas 2x2
  const KERNEL = {
    sobel:   { o: 1, x: [[-1,0,1],[-2,0,2],[-1,0,1]], y: [[-1,-2,-1],[0,0,0],[1,2,1]] },
    prewitt: { o: 1, x: [[-1,0,1],[-1,0,1],[-1,0,1]], y: [[-1,-1,-1],[0,0,0],[1,1,1]] },
    roberts: { o: 0, x: [[1,0],[0,-1]],               y: [[0,1],[-1,0]] }
  };
  // Magnitudo |G| = akar(Gx^2 + Gy^2); T > 0 menghasilkan citra biner
  function tepi(img, metode, T) {
    const { x: kx, y: ky, o } = KERNEL[metode], W = img.width, H = img.height;
    const g = grayscale(img).data;
    return point(img, (_r, _g, _b, i) => {
      const x = (i / 4) % W, y = Math.floor(i / 4 / W);
      let gx = 0, gy = 0;
      for (let m = 0; m < kx.length; m++)
        for (let n = 0; n < kx.length; n++) {
          const u = Math.min(W - 1, Math.max(0, x + n - o)), v = Math.min(H - 1, Math.max(0, y + m - o));
          const f = g[(v * W + u) * 4];                 // tepi citra: piksel terdekat diulang
          gx += kx[m][n] * f; gy += ky[m][n] * f;
        }
      let mag = Math.hypot(gx, gy);
      if (T > 0) mag = mag >= T ? 255 : 0;
      return [mag, mag, mag];
    });
  }
  // Dua hasil berdampingan, dipisah garis
  function gabung(a, b, jarak = 8) {
    const out = blank(a.width + jarak + b.width, a.height);
    for (let y = 0; y < a.height; y++) {
      for (let x = 0; x < jarak; x++) out.data.set([255, 80, 80, 255], (y * out.width + a.width + x) * 4);
      out.data.set(a.data.subarray(y * a.width * 4, (y + 1) * a.width * 4), y * out.width * 4);
      out.data.set(b.data.subarray(y * b.width * 4, (y + 1) * b.width * 4), (y * out.width + a.width + jarak) * 4);
    }
    return out;
  }

  return { tepi, gabung, grayscale, threshold, hsv, ycbcr, rgb2hsv, rgb2ycbcr, duaOperand, not, brightness, contrast,
           negative, adaptive, histogram, matching, stretching, translasi, rotasi, scaling, flip };
})();
if (typeof module !== 'undefined') module.exports = P;
