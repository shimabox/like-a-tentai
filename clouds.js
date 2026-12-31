// 雲の写った衛星写真から雲だけを抜き出し、雲のない地球の上に、量を減らして重ね直す。
// 実際の地球はいつも半分以上が雲に覆われていて、そのままだと海や陸の形がほとんど見えない。

const LEAST = 0.42;   // これより暗いところは雲とみなさない（0〜1）
const UNEVEN = 0.36;  // 場所によって、さらに明るい雲だけに絞る量。大きいほど晴れた場所が増える
const EDGE = 0.34;    // 雲の縁のぼけ
const SEA = [37, 43, 56]; // 海の色。雲のない写真は浅い海がまだらに青いので、雲のある写真の色にそろえる
const LAND_LIFT = 1.3;    // 陸を明るくする倍率。暗い森が海に紛れないようにする

const smooth = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

/** 晴れやすさ 0〜1。地球の上の位置だけで決まるので、画像の継ぎ目で途切れない。 */
function clearness(lng, sinLat, cosLat) {
  const x = cosLat * Math.cos(lng), y = cosLat * Math.sin(lng), z = sinLat;
  const wave = Math.sin(4.1 * x + 2.3 * z + 1.2) + Math.sin(5.3 * y - 3.1 * x + 0.4) + Math.sin(6.2 * z + 2.7 * y + 2.6)
    + 0.6 * Math.sin(11 * x - 7 * z) + 0.6 * Math.sin(10 * y + 9 * z + 1.7);
  return smooth(0.5 + wave / 3.4);
}

const pixels = async (buffer) => {
  const image = await createImageBitmap(new Blob([buffer]));
  const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0);
  image.close();
  return { canvas, ctx, image: ctx.getImageData(0, 0, canvas.width, canvas.height) };
};

/** 海を一様な暗い色に、陸を少し明るくする。 */
function toneGround(g, p) {
  const sea = smooth((g[p + 2] - g[p] - 6) / 14);
  for (let ch = 0; ch < 3; ch++) g[p + ch] = g[p + ch] * LAND_LIFT * (1 - sea) + SEA[ch] * sea;
}

const encode = async ({ canvas, ctx, image }) => {
  ctx.putImageData(image, 0, 0);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
  return blob.arrayBuffer();
};

/** 同じ場所の「雲のある写真」と「雲のない写真」から、雲を減らした画像（JPEG）を作る。 */
export async function thinClouds(cloudy, clear, z, x, y) {
  const [from, onto] = await Promise.all([pixels(cloudy), pixels(clear)]);
  const { width, height } = onto.canvas;
  const c = from.image.data, g = onto.image.data;
  const n = 2 ** z;
  const STEP = 16; // 晴れやすさはゆるやかに変わるので、粗い格子で求めて間を補う
  const cols = width / STEP + 1;
  const grid = [];
  for (let j = 0; j <= height; j += STEP) {
    const sinLat = Math.tanh(Math.PI * (1 - (2 * (y + j / height)) / n));
    const cosLat = Math.sqrt(1 - sinLat * sinLat);
    for (let i = 0; i <= width; i += STEP) grid.push(clearness(((x + i / width) / n) * 2 * Math.PI, sinLat, cosLat));
  }
  for (let j = 0, p = 0; j < height; j++) {
    const row = (j / STEP | 0) * cols, v = (j % STEP) / STEP;
    for (let i = 0; i < width; i++, p += 4) {
      const k = row + (i / STEP | 0), u = (i % STEP) / STEP;
      const fair = (grid[k] * (1 - u) + grid[k + 1] * u) * (1 - v) + (grid[k + cols] * (1 - u) + grid[k + cols + 1] * u) * v;
      // 雲は白いので 3 色とも明るい。砂漠は青が暗く、ここで外れる
      const white = Math.min(c[p], c[p + 1], c[p + 2]) / 255;
      const a = smooth((white - LEAST - UNEVEN * fair) / EDGE);
      toneGround(g, p);
      for (let ch = 0; ch < 3; ch++) g[p + ch] = g[p + ch] * (1 - a) + c[p + ch] * a;
    }
  }
  return encode(onto);
}

/** 雲のない写真の色を、thinClouds の地面とそろえる。 */
export async function evenGround(clear) {
  const onto = await pixels(clear);
  for (let p = 0; p < onto.image.data.length; p += 4) toneGround(onto.image.data, p);
  return encode(onto);
}

/** 写真の明るさの散らばり。dark は真ん中の明るさ、light は明るいほうから 5% のところ（0〜1）。 */
export async function measureTone(data) {
  const size = 96;
  const bitmap = await createImageBitmap(new Blob([data]));
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
  const c = canvas.getContext('2d', { willReadFrequently: true });
  c.drawImage(bitmap, 0, 0, size, size);
  bitmap.close();
  const { data: rgba } = c.getImageData(0, 0, size, size);
  const luma = new Float32Array(size * size);
  for (let i = 0; i < luma.length; i++) luma[i] = (0.3 * rgba[i * 4] + 0.59 * rgba[i * 4 + 1] + 0.11 * rgba[i * 4 + 2]) / 255;
  luma.sort();
  return { dark: luma[Math.floor(luma.length * 0.5)], light: luma[Math.floor(luma.length * 0.95)] };
}
