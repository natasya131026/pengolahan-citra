const $ = id => document.getElementById(id);
let A = null, B = null, hasil = null;

// Parameter: [id, label, default] atau [id, label, {nilai: teks}]
const kanal = names => ['ch', 'Kanal', { '-1': 'Gabungan', 0: names[0], 1: names[1], 2: names[2] }];
const sumber = ['src', 'Operand kedua', { b: 'Citra B', k: 'Konstanta' }];
const konst = d => ['k', 'Konstanta k', d];
const arit = (op, nama, d, rumus) => ({ nama, rumus, params: [sumber, konst(d)],
  run: p => P.duaOperand(A, op, p.src === 'b' ? butuhB() : null, +p.k) });

const METODE = { sobel: 'Sobel', prewitt: 'Prewitt', roberts: 'Roberts' };
const persen = (img, T) => (P.histogram(img, 3).slice(T > 0 ? 255 : 50).reduce((s, v) => s + v, 0) / (img.width * img.height) * 100).toFixed(2) + '%';

const MENU = {
  'Konversi Warna': [
    { nama: 'RGB ke Grayscale', rumus: 'Y = 0.299R + 0.587G + 0.114B', run: () => P.grayscale(A) },
    { nama: 'RGB ke Biner', rumus: 'g = 255 jika Y ≥ T, selain itu 0', params: [['T', 'Ambang T', 128]], run: p => P.threshold(A, +p.T) },
    { nama: 'RGB ke HSV', rumus: 'V = max(R,G,B); S = (max−min)/max; H = sudut warna. Ditampilkan 0–255', params: [kanal(['H', 'S', 'V'])], run: p => P.hsv(A, +p.ch) },
    { nama: 'RGB ke YCbCr', rumus: 'Y = 0.299R+0.587G+0.114B; Cb, Cr = selisih warna + 128', params: [kanal(['Y', 'Cb', 'Cr'])], run: p => P.ycbcr(A, +p.ch) }
  ],
  'Aritmetika': [
    arit('tambah', 'Penjumlahan', 50, 'C = A + B (dibatasi 0–255)'),
    arit('kurang', 'Pengurangan', 50, 'C = A − B (negatif menjadi 0)'),
    arit('mutlak', 'Selisih mutlak', 50, 'C = |A − B|'),
    arit('kali', 'Perkalian', 1.5, 'Dua citra: C = A·B/255. Konstanta: C = A·k'),
    arit('bagi', 'Pembagian', 2, 'Dua citra: C = 255·A/max(B,1). Konstanta: C = A/k')
  ],
  'Logika': [
    arit('and', 'AND', 240, 'C = A AND B (per bit)'),
    arit('or', 'OR', 15, 'C = A OR B (per bit)'),
    { nama: 'NOT', rumus: 'C = 255 − A', run: () => P.not(A) },
    arit('xor', 'XOR', 255, 'C = A XOR B (per bit)')
  ],
  'Intensitas dan Ambang': [
    { nama: 'Brightness', rumus: 'g = f + b', params: [['b', 'Nilai b', 50]], run: p => P.brightness(A, +p.b) },
    { nama: 'Contrast', rumus: 'g = c·(f − 128) + 128', params: [['c', 'Faktor c', 1.5]], run: p => P.contrast(A, +p.c) },
    { nama: 'Image Negative', rumus: 'g = 255 − f', run: () => P.negative(A) },
    { nama: 'Global Thresholding', rumus: 'Satu T untuk seluruh citra', params: [['T', 'Ambang T', 128]], run: p => P.threshold(A, +p.T) },
    { nama: 'Adaptive Thresholding', rumus: 'T(x,y) = rata-rata jendela − C', params: [['n', 'Ukuran jendela (ganjil)', 15], ['C', 'Konstanta C', 5]], run: p => P.adaptive(A, +p.n, +p.C) }
  ],
  'Pengolahan Histogram': [
    { nama: 'Histogram Matching', rumus: 'z = G⁻¹(T(r)); histogram A dibuat mengikuti Citra B', run: () => P.matching(A, butuhB(true)) },
    { nama: 'Histogram Stretching', rumus: 's = (r − min)/(max − min) × 255', run: () => P.stretching(A) }
  ],
  'Transformasi Geometri': [
    { nama: 'Translasi', rumus: "x' = x + dx; y' = y + dy", params: [['dx', 'dx', 50], ['dy', 'dy', 30]], run: p => P.translasi(A, +p.dx, +p.dy) },
    { nama: 'Rotasi', rumus: 'Rotasi terhadap pusat (positif = berlawanan jarum jam), interpolasi bilinear', params: [['d', 'Sudut (derajat)', 30]], run: p => P.rotasi(A, +p.d) },
    { nama: 'Scaling', rumus: "x' = sx·x; y' = sy·y", params: [['sx', 'sx', 1.5], ['sy', 'sy', 1.5], ['m', 'Interpolasi', { 1: 'Bilinear', 0: 'Nearest' }]], run: p => {
        const sx = +p.sx, sy = +p.sy;
        if (!(sx > 0 && sy > 0) || A.width * sx * A.height * sy > 16e6) throw Error('Skala harus positif dan hasilnya tidak terlalu besar.');
        return P.scaling(A, sx, sy, p.m === '1'); } },
    { nama: 'Flipping', rumus: "x' = W−1−x dan/atau y' = H−1−y", params: [['f', 'Arah', { h: 'Horizontal', v: 'Vertikal', hv: 'Keduanya' }]], run: p => P.flip(A, p.f.includes('h'), p.f.includes('v')) }
  ],
  'Pelacakan Tepi': [
    { nama: 'Bandingkan dua metode', rumus: '|G| = √(Gx² + Gy²). Kiri: metode 1, kanan: metode 2. T = 0 berarti tanpa ambang',
      params: [['m1', 'Metode 1', METODE], ['m2', 'Metode 2', { prewitt: 'Prewitt', roberts: 'Roberts', sobel: 'Sobel' }], ['T', 'Ambang T', 0]],
      run: p => {
        const a = P.tepi(A, p.m1, +p.T), b = P.tepi(A, p.m2, +p.T), out = P.gabung(a, b);
        out.catatan = `Piksel tepi (nilai ≥ ${+p.T > 0 ? 255 : 50}): ${METODE[p.m1]} ${persen(a, +p.T)}, ${METODE[p.m2]} ${persen(b, +p.T)}`;
        return out; } },
    { nama: 'Satu metode', rumus: 'Sobel dan Prewitt memakai jendela 3×3, Roberts 2×2',
      params: [['m1', 'Metode', METODE], ['T', 'Ambang T', 0]], run: p => P.tepi(A, p.m1, +p.T) }
  ]
};

// Citra B disesuaikan ke ukuran A untuk operasi dua citra
function butuhB(asli) {
  if (!B) throw Error('Unggah Citra B terlebih dahulu.');
  return asli ? B : P.scaling(B, A.width / B.width, A.height / B.height, true);
}

function tampil(id, img) {
  const c = $(id);
  c.width = img.width; c.height = img.height;
  c.getContext('2d').putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
}

function gambarHistogram(id, img) {
  const c = $(id), x = c.getContext('2d'), norm = $('norm').checked;
  x.clearRect(0, 0, c.width, c.height);
  if (!img) return;
  const set = $('mode').value === 'rgb' ? [[0, 'red'], [1, 'green'], [2, 'blue']] : [[3, '#333']];
  const data = set.map(([ch]) => P.histogram(img, ch).map(v => norm ? v / (img.width * img.height) : v));
  const max = Math.max(...data.flat());
  data.forEach((h, i) => {
    x.fillStyle = set[i][1]; x.globalAlpha = set.length > 1 ? 0.45 : 1;
    h.forEach((v, k) => x.fillRect(k * 2 + 40, 140 - v / max * 125, 2, v / max * 125));
  });
  x.globalAlpha = 1; x.fillStyle = '#000'; x.font = '11px sans-serif';
  x.fillText(norm ? max.toFixed(3) : max, 2, 18);
  x.fillText('0', 40, 153); x.fillText('255', 532, 153);
}
const histo = () => { gambarHistogram('hA', A); gambarHistogram('hC', hasil); };

function setHasil(img) {
  hasil = img;
  if (img) tampil('cC', img); else $('cC').width = 0;
  $('info').textContent = img ? img.catatan || `Hasil: ${img.width} × ${img.height} piksel` : '';
  histo();
}

function muat(file, pasang) {
  const im = new Image(), url = URL.createObjectURL(file);
  im.onload = () => {
    const s = Math.min(1, 1000 / Math.max(im.width, im.height));   // batasi ukuran
    const c = document.createElement('canvas');
    c.width = Math.round(im.width * s); c.height = Math.round(im.height * s);
    const x = c.getContext('2d');
    x.drawImage(im, 0, 0, c.width, c.height);
    pasang(x.getImageData(0, 0, c.width, c.height));
    URL.revokeObjectURL(url);
  };
  im.onerror = () => alert('File bukan gambar yang bisa dibaca.');
  im.src = url;
}

const opAktif = () => MENU[$('grup').value][$('op').value];

function buatParam() {
  const o = opAktif();
  $('rumus').textContent = o.rumus;
  $('params').innerHTML = (o.params || []).map(([id, label, d]) => `<label>${label} ` + (typeof d === 'object'
    ? `<select id="p_${id}">${Object.entries(d).sort((a, b) => id === 'm' ? b[0] - a[0] : 0).map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>`
    : `<input id="p_${id}" type="number" step="any" value="${d}">`) + '</label>').join('');
}

function proses() {
  if (!A) return alert('Unggah Citra A terlebih dahulu.');
  const o = opAktif(), p = {};
  (o.params || []).forEach(([id]) => p[id] = $('p_' + id).value);
  try { setHasil(o.run(p)); } catch (e) { alert(e.message); }
}

$('grup').innerHTML = Object.keys(MENU).map(g => `<option>${g}</option>`).join('');
$('grup').onchange = () => { $('op').innerHTML = MENU[$('grup').value].map((o, i) => `<option value="${i}">${o.nama}</option>`).join(''); buatParam(); };
$('op').onchange = buatParam;
$('grup').onchange();
$('fA').onchange = e => e.target.files[0] && muat(e.target.files[0], img => { A = img; tampil('cA', A); setHasil(null); });
$('fB').onchange = e => e.target.files[0] && muat(e.target.files[0], img => { B = img; tampil('cB', B); });
$('run').onclick = proses;
$('pakai').onclick = () => { if (hasil) { A = hasil; tampil('cA', A); setHasil(null); } };
$('unduh').onclick = () => { if (!hasil) return; const a = document.createElement('a'); a.href = $('cC').toDataURL('image/png'); a.download = 'hasil.png'; a.click(); };
$('mode').onchange = $('norm').onchange = histo;
