import { thinClouds, evenGround, measureTone } from './clouds.js';

// 降下中は 1 秒に何段もズームが進み、その場で読み込むと間に合わない。
// 降りる先の画像を先に読み込み、地図には手元のデータを渡す。
const SOURCES = {
  // 雲の写った衛星写真。日本の上に雲が帯になってかかり、列島も見えている日を選んだ
  clouds: (z, x, y) => `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_SNPP_CorrectedReflectance_TrueColor/default/2023-05-10/GoogleMapsCompatible_Level9/${z}/${y}/${x}.jpg`,
  nasa: (z, x, y) => `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/${z}/${y}/${x}.jpeg`,
  gsi: (z, x, y) => `https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/${z}/${x}/${y}.jpg`,
};
export const CLOUDS_MAX = 6;
export const NASA_MIN = 5;
export const NASA_MAX = 8;
export const GSI_MIN = 9;
export const GSI_MAX = 18;

// 一度に全部取りに行くと、スマホでは降り始めがカクつく。遠くの画像から順に、少しずつ読む
const PARALLEL = matchMedia('(pointer: coarse)').matches ? 16 : 48;
let running = 0;
let waiting = [];
function next() {
  while (running < PARALLEL && waiting.length) {
    running++;
    waiting.shift()().finally(() => { running--; next(); });
  }
}
const inTurn = (task) => new Promise((resolve, reject) => {
  waiting.push(() => task().then(resolve, reject));
  next();
});

const warm = new Map();

async function download(source, z, x, y, signal) {
  const get = async (from) => {
    const res = await fetch(SOURCES[from](z, x, y), { signal });
    if (!res.ok) throw new Error(`tile ${res.status}`);
    return res.arrayBuffer();
  };
  if (source === 'gsi') return get(source);
  if (source === 'nasa') return evenGround(await get(source));
  const [cloudy, clear] = await Promise.all([get('clouds'), get('nasa').catch(() => null)]);
  return clear ? thinClouds(cloudy, clear, +z, +x, +y) : cloudy;
}

// MapLibre の addProtocol に渡す。URL は tile://nasa/3/7/3 の形。
export async function loadTile({ url }, abort) {
  const [source, z, x, y] = url.replace('tile://', '').split('/');
  const ready = warm.get(url) ?? world.get(url);
  const data = ready
    ? await ready.catch(() => download(source, z, x, y, abort.signal))
    : await download(source, z, x, y, abort.signal);
  return { data: data.slice(0) };
}

// 地球全体の画像はどこへ降りるときも使うので、入力を待つ間に読み込んで持ち続ける
const world = new Map();
export function prefetchWorld() {
  for (let z = 0; z <= 2; z++) {
    for (let x = 0; x < 2 ** z; x++) {
      for (let y = 0; y < 2 ** z; y++) {
        const job = download('clouds', z, x, y);
        job.catch(() => {}); // 失敗した分は loadTile が取り直す
        world.set(`tile://clouds/${z}/${x}/${y}`, job);
      }
    }
  }
}

let warmFor = null;

/** 目的地から縦横に何枚先まで読むか。画面の形と、降下中の傾きに合わせる。 */
function reachAt(z) {
  if (z <= 4) return [3, 3];                           // 地球がほぼ丸ごと映る
  const tilt = (40 * Math.PI) / 180;
  const half = (a, b) => (a * Math.cos(tilt) + b * Math.sin(tilt)) / 2;
  const passing = z >= 5 && z <= 16; // 一瞬で通り過ぎる段は、端は 1 つ手前の粗い写真で足りる
  const tiles = (px) => Math.min(3, Math.max(1, passing ? Math.floor(px / 256) : Math.ceil(px / 256)));
  return [tiles(half(innerWidth, innerHeight)), tiles(half(innerHeight, innerWidth))];
}

/**
 * 目的地の真上の画像を全段ぶん読み込む。
 * below: 目的地より南をどれだけ余分に読むか（地図全体の高さを 1 とする）
 * maxTile: 写真がある最大ズーム（なければ null）  tone(from, to): その段の間の、真ん中の写真の明るさ（なければ null）
 * done: 全部そろったとき  loadedTo(): そこまでの段がすべてそろっているズーム
 */
export function prefetch({ lng, lat }, timeoutMs, below = 0) {
  const key = `${lng},${lat}`;
  if (warmFor?.key !== key) warmFor = { key, result: load(lng, lat, timeoutMs, below) };
  return warmFor.result;
}

function load(lng, lat, timeoutMs, below) {
  warm.clear();
  waiting = []; // 前の行き先の分はもう要らない
  const FIRST = 3;
  const found = new Set();
  const left = new Map(); // ズームごとの、まだそろっていない枚数
  const jobs = [];
  const add = (source, z, x, y, onLoad = () => {}) => {
    const url = `tile://${source}/${z}/${x}/${y}`;
    if (warm.has(url)) return warm.get(url).then(() => {}, () => {});
    const job = inTurn(() => download(source, z, x, y));
    warm.set(url, job);
    left.set(z, (left.get(z) ?? 0) + 1);
    const settled = job.then(onLoad, () => {}).then(() => left.set(z, left.get(z) - 1));
    jobs.push(settled);
    return settled;
  };
  const center = (z) => {
    const n = 2 ** z;
    const rad = (lat * Math.PI) / 180;
    return [Math.floor(((lng + 180) / 360) * n), Math.floor(((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * n)];
  };
  const timeout = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // どこまで寄れるかを早く知りたいので、真ん中の 1 枚だけ全段ぶん先に読む
  const probes = [];
  for (let z = GSI_MIN; z <= GSI_MAX; z++) probes.push(add('gsi', z, ...center(z), () => found.add(z)));

  for (let z = FIRST; z <= GSI_MAX; z++) {
    const n = 2 ** z;
    const [cx, cy] = center(z);
    const sources = [z <= CLOUDS_MAX && 'clouds', z >= NASA_MIN && z <= NASA_MAX && 'nasa', z >= GSI_MIN && 'gsi'].filter(Boolean);
    const [reachX, reachY] = reachAt(z);
    const south = below && z >= 14 ? Math.ceil(below * n) : 0; // 南から近づくぶん
    for (const source of sources) {
      for (let dx = -reachX; dx <= reachX; dx++) {
        for (let dy = -reachY; dy <= reachY + south; dy++) {
          if (cy + dy >= 0 && cy + dy < n) add(source, z, (cx + dx + n) % n, cy + dy);
        }
      }
    }
  }
  const tone = async (from, to) => {
    await Promise.race([Promise.all(probes), timeout(timeoutMs)]);
    const measured = [];
    for (let z = from; z <= to; z++) {
      if (found.has(z)) measured.push(await measureTone(await warm.get(`tile://gsi/${z}/${center(z).join('/')}`)).catch(() => null));
    }
    const tones = measured.filter(Boolean);
    const mean = (key) => tones.reduce((sum, one) => sum + one[key], 0) / tones.length;
    return tones.length ? { dark: mean('dark'), light: mean('light') } : null;
  };
  return {
    tone,
    maxTile: Promise.race([Promise.all(probes), timeout(timeoutMs)]).then(() => (found.size ? Math.max(...found) : null)),
    done: Promise.race([Promise.all(jobs), timeout(timeoutMs)]),
    loadedTo() {
      let z = FIRST;
      while (z <= GSI_MAX && !left.get(z)) z++;
      return z - 1;
    },
  };
}
