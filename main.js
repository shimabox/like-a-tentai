import { Map as GlobeMap, addProtocol } from './vendor/maplibre-gl/maplibre-gl.mjs';
import { geocode } from './geocode.js';
import { loadTile, prefetch, prefetchWorld, CLOUDS_MAX, NASA_MIN, NASA_MAX, GSI_MIN, GSI_MAX } from './tiles.js';
import { createSky, createBlur, createAir } from './effects.js';

// ── 演出の時間割 ──
// どれも [出発からの秒数, 値] の並び。間はなめらかにつなぐ。最後の秒数が着地。
const ZOOM = [
  [0, -3.6], [1.3, -2.95], [2.1, -2.4],            // 遠くの小さな地球。速さは上がる一方にする（途中で緩むと、飛び出して見える）
  [3.3, -1.45], [4.4, -0.05], [5.3, 1.6], [6.2, 3.6], // ゆっくり近づき、だんだん加速して雲に入る
  [7.2, 5.4], [7.8, 7], [8.5, 8.8],                // 雲の中でも、もや越しに地上が近づくのを見せる。見えない間に進めると、抜けたら急に地上にいる
  [9.2, 10.4], [9.95, 12],                         // 抜けたら、街全体が見える高さを少しかけて通る。ここが短いと、急に地上に着いたように見える
  // 一気に落ちて一拍（約 0.1 秒）おき、上への動き（CLIMB）に移る。落ちる速さと上への速さの谷が長いと、止まって見える
  [10.45, 13.85], [10.6, 14.65], [10.75, 15.47], [10.88, 16.17], [11, 16.72], [11.08, 16.96],
  [11.16, 17.12], [11.3, 17.32], [11.5, 17.56], [11.75, 17.75], [12.1, 17.86], [12.5, 17.9],
];
const BEARING = [[0, -12], [6.2, -28], [9.7, -38], [10.2, -41], [10.7, -26], [11.1, 0], [12.5, 0]]; // 傾いたまま落ち、最後にまっすぐ戻る
// 地球の中心を画面の真ん中から下げる量（画面の高さ比、上限 0.5）。迫りながら沈む。下げ方が近づく速さに負けると、下へ向かって見える。真ん中へ戻すのは FOG が 1 で何も見えない間だけ（透けて見えると、カメラが下がったように見える）
const DROP = [[0, 0.02], [3.3, 0.03], [4.4, 0.045], [5.2, 0.06], [5.7, 0.1], [6.1, 0.17], [6.6, 0.3], [7.05, 0.48], [7.2, 0.5], [7.55, 0], [12.5, 0]];
// 目的地の少し手前（画面の下側）へ落ち、上へすべり上がって着く。落ちている間からわずかに上がり始め、一拍おいてから一気に速くする。値は残りの割合
const CLIMB = [[0, 1], [9.9, 1], [10.7, 0.928], [10.9, 0.887], [11, 0.868], [11.12, 0.843], [11.2, 0.808], [11.3, 0.725], [11.4, 0.619], [11.7, 0.323], [11.9, 0.169], [12.1, 0.067], [12.3, 0.015], [12.5, 0]];
const EARTH = [[0, 0], [0.9, 0], [2.4, 1], [12.5, 1]]; // 地球が暗闇から浮かび上がる
const SUN = [[0, 0], [4.05, 0], [4.7, 1], [5.55, 0.95], [6.1, 0], [12.5, 0]];
const SUN_X = [[0, 1.03], [4.05, 1.03], [6.1, 1.12], [12.5, 1.12]]; // 太陽の位置（画面比）。画面の外をゆっくり下がる
const SUN_Y = [[0, -0.03], [4.05, -0.03], [6.1, 0.17], [12.5, 0.17]];
const EARTH_LIGHT = [[0, 0], [0.9, 0], [2.4, 1], [5.4, 1], [6, 0], [12.5, 0]]; // 地球の、太陽に照らされた側と影
const FOG = [[0, 0], [5.35, 0], [7.05, 1], [7.6, 1], [8.2, 0.72], [9.1, 0.3], [10, 0], [12.5, 0]];
const NIGHT = [[0, 0], [6.9, 0], [7.9, 1], [10.7, 1], [11.4, 0.74], [12, 0.33], [12.5, 0]]; // 街を夜にする。着地まで少しずつ明ける
const WIND = [[0, 0.55], [7.2, 0.6], [8.4, 1.1], [9.6, 2.2], [12.5, 2.2]]; // 雲が後ろへ流れる速さ。抜けるときに速くなる
const BLUR = [[0, 0.2], [5.3, 0.3], [6.4, 1], [7.2, 0.5], [8.4, 0.3], [9.9, 0.2], [10.6, 0.25], [11, 0.28], [12.5, 0.3]]; // 街へ落ちる間は弱くして、建物の形が見えたまま大きくなるようにする
const SATURATE = [[0, 0.45], [6.2, 0.45], [7.7, 0.9], [12.5, 0.88]];
const BRIGHTNESS = [[0, 0.57], [6.2, 0.57], [7.7, 1], [10.9, 1], [12.5, 0.96]];
const CONTRAST = [[0, 1.2], [6.2, 1.2], [7.7, 1], [10.9, 1], [12.5, 1.08]];

const CLOUD_ENTRY = 6.2;        // 雲に入る秒数。ZOOM の同じ秒数の点と対になる
const CLOUD_EXIT = 9.7;         // 雲を抜ける秒数。読み込みが遅いときは、入ってからここまでの間をゆっくり進む
const SLOWEST = 0.65;          // そのときの進み方の下限。止まると、雲の中で固まったように見える
const [LANDING, CLOSEST_ZOOM] = ZOOM.at(-1); // 着地の秒数と、写真が最大ズームまである場所での近さ
const CLIMB_LENGTH = 2.6;     // すべり上がる長さ（画面の高さ比）
const EARTH_TURN = 70;         // 近づく間に地球が回る量（度）
const FULL_BLUR_SPEED = 5;     // ブレが最大になる速さ（ズーム段 / 秒）
const PREFETCH_TIMEOUT = 10000;
const AERIAL_MIN = 14;         // 航空写真になる段
const TILE_FADE = 300;         // 写真を次の細かさに切り替える時間（ミリ秒）。0 だと色の違いがちらついて見える。地球の画像に使うと背景が透けるので、街の写真だけに使う

// スマホは小さい画面を明るい場所で見ることが多く、同じ暗さだと何も見えなくなる
const ON_PHONE = matchMedia('(pointer: coarse)').matches;
const NIGHT_DEPTH = ON_PHONE ? 0.75 : 1;    // 夜の暗さ。0 で昼のまま
const MIN_BRIGHTNESS = ON_PHONE ? 0.72 : 0; // 地球の明るさの下限

const SPACE_ZOOM = ZOOM[0][1]; // 出発前の遠さ
const MAP_MIN_ZOOM = -2;       // 地図側の下限。これより遠くは表示を縮小して見せる

const $ = (id) => document.getElementById(id);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const easeInOut = (t) => t * t * (3 - 2 * t);
const cosLat = (lat) => Math.cos((lat * Math.PI) / 180);

/** 点を行き過ぎずになめらかにつなぐ（単調 3 次補間）。 */
function track(keys) {
  const slope = keys.map(([x, y], i) => {
    if (i === 0 || i === keys.length - 1) return 0;
    const before = (y - keys[i - 1][1]) / (x - keys[i - 1][0]);
    const after = (keys[i + 1][1] - y) / (keys[i + 1][0] - x);
    return before * after > 0 ? (2 * before * after) / (before + after) : 0;
  });
  return (t) => {
    let i = 0;
    while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
    const [[x0, y0], [x1, y1]] = [keys[i], keys[i + 1]];
    const w = x1 - x0;
    const u = clamp01((t - x0) / w);
    return y0 * (1 + 2 * u) * (1 - u) ** 2 + slope[i] * w * u * (1 - u) ** 2
      + y1 * u * u * (3 - 2 * u) + slope[i + 1] * w * u * u * (u - 1);
  };
}
const bearingAt = track(BEARING);
const dropAt = track(DROP);
const climbAt = track(CLIMB);
const earthAt = track(EARTH);
const sunAt = track(SUN);
const sunXAt = track(SUN_X);
const sunYAt = track(SUN_Y);
const earthLightAt = track(EARTH_LIGHT);
const fogAt = track(FOG);
const windAt = track(WIND);
const blurAt = track(BLUR);
const nightAt = track(NIGHT);
const saturateAt = track(SATURATE);
const brightnessAt = track(BRIGHTNESS);
const contrastAt = track(CONTRAST);

const view = { lng: 139.7, lat: 35.7, zoom: SPACE_ZOOM, bearing: 0, drop: 0 };
const space = { distance: 0, velocity: 0, approach: 0, roll: 0 };
let phase = 'idle';
let speed = 0; // 0〜1 のブレの強さ（降下の速さに比例）
let spin = 0;  // ブレの間に回る角度（ラジアン）
let slide = 0; // ブレの間に上へ動く長さ（画面の高さ比）
let target = null;

// 毎コマ値を渡すので、地図側の補間は切る
const INSTANT = Object.fromEntries(
  ['brightness-min', 'brightness-max', 'contrast', 'saturation'].map((name) => [`raster-${name}-transition`, { duration: 0 }]),
);

const setPhase = (next) => {
  phase = next;
  document.body.dataset.phase = next;
};

addProtocol('tile', loadTile);
const map = createMap();
const blur = createBlur($('blur'));
const air = createAir($('air'));
const sky = createSky($('stars'));

function createMap() {
  try {
    return new GlobeMap({
      container: 'map',
      attributionControl: false, // 出典はフッターに表示している
      minZoom: MAP_MIN_ZOOM,
      maxZoom: 19,
      center: [view.lng, view.lat],
      zoom: MAP_MIN_ZOOM,
      pixelRatio: Math.min(devicePixelRatio, 2),
      style: {
        version: 8,
        projection: { type: 'globe' },
        sky: { 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.8, 4, 0.6, 7, 0] },
        light: { anchor: 'viewport', position: [1.5, 0, 0] },
        sources: {
          nasa: { type: 'raster', tiles: ['tile://nasa/{z}/{x}/{y}'], tileSize: 256, minzoom: NASA_MIN, maxzoom: NASA_MAX },
          clouds: { type: 'raster', tiles: ['tile://clouds/{z}/{x}/{y}'], tileSize: 256, maxzoom: CLOUDS_MAX },
          // 同じ配信元でも、ここを境に衛星写真（広い範囲）から航空写真（街）に変わり、色も明るさも違う
          wide: { type: 'raster', tiles: ['tile://gsi/{z}/{x}/{y}'], tileSize: 256, minzoom: GSI_MIN, maxzoom: AERIAL_MIN - 1 },
          gsi: { type: 'raster', tiles: ['tile://gsi/{z}/{x}/{y}'], tileSize: 256, minzoom: AERIAL_MIN, maxzoom: GSI_MAX },
        },
        layers: [
          { id: 'nasa', type: 'raster', source: 'nasa', minzoom: 4, paint: { 'raster-fade-duration': 0 } },
          {
            id: 'clouds', type: 'raster', source: 'clouds', maxzoom: 7,
            paint: { 'raster-fade-duration': 0, 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 5, 1, 6.8, 0] },
          },
          {
            id: 'wide', type: 'raster', source: 'wide', minzoom: 7.6,
            paint: { ...INSTANT, 'raster-fade-duration': TILE_FADE, 'raster-brightness-min': 0.14, 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 7.6, 0, 9, 1] },
          },
          {
            id: 'gsi', type: 'raster', source: 'gsi', minzoom: 12.6,
            paint: { ...INSTANT, 'raster-fade-duration': TILE_FADE, 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 12.6, 0, 14.6, 1] },
          },
        ],
      },
    });
  } catch (error) {
    $('message').textContent = '地球を表示できませんでした。WebGL が使えるブラウザで開いてください。';
    throw error;
  }
}

const gestures = ['dragPan', 'scrollZoom', 'dragRotate', 'touchZoomRotate', 'doubleClickZoom', 'boxZoom', 'keyboard'];
const allowGestures = (on) => gestures.forEach((g) => map[g][on ? 'enable' : 'disable']());
allowGestures(false);

// 写真のない範囲（海上など）のタイルは 404 になる。粗い画像が残るので表示には影響しない。
map.on('error', ({ error }) => {
  if (!/tile \d+|abort/i.test(`${error?.name} ${error?.message}`)) console.error(error);
});

const earthDiameter = () => (512 * 2 ** view.zoom) / Math.PI / cosLat(view.lat);

/** 画面に映る地球の半径（画面の高さ比）。近いほど、手前の丸みに隠れて見える範囲が狭まる。 */
function earthRadius() {
  const zoom = Math.max(MAP_MIN_ZOOM, view.zoom);
  const radius = (512 * 2 ** zoom) / (2 * Math.PI) / cosLat(view.lat);
  const eye = innerHeight * 1.5; // 地図の視野角（約 36.9 度）での、地表から視点までの距離
  return (1.5 * radius) / Math.sqrt((eye + radius) ** 2 - radius ** 2) * 2 ** (view.zoom - zoom);
}

function applyView() {
  const shrink = Math.min(1, 2 ** (view.zoom - MAP_MIN_ZOOM));
  map.jumpTo({
    center: [view.lng, view.lat], zoom: Math.max(MAP_MIN_ZOOM, view.zoom), bearing: view.bearing, pitch: 0,
    padding: { top: 2 * view.drop * innerHeight, bottom: 0, left: 0, right: 0 },
  });
  $('map').style.transformOrigin = `50% ${50 + view.drop * 100}%`;
  $('map').style.transform = shrink < 1 ? `scale(${shrink})` : '';
}

// 夜の街の締め方。写真の真ん中の明るさを dark へ、明るいところを light へ移す。間は黒く沈み、建物の明るいところだけが残る。
// 衛星写真（wide）は、もや越しに海岸線が見えるように弱める。ここでは少し明るめにそろえ、残りは画面全体の NIGHT_CONTRAST で締める
const NIGHT_LOOK = {
  gsi: { dark: 0.18, light: 0.52, day: 0, fade: 0.35 },
  wide: { dark: 0.22, light: 0.45, day: 0.14, fade: 0.55 },
};
const NIGHT_CONTRAST = 0.4;
const PLAIN_TONE = { dark: 0.4, light: 0.62 }; // 測れなかったときの、街の写真の平均的な明るさ
let tones = {};         // 目的地の写真の明るさ
let paintedNight = 0;   // 地図に反映済みの夜の強さ
/** 昼の写真を夜にする。0 で写真そのまま、1 で夜。土地によって写真の明るさが違うので、目的地の写真に合わせて締める。 */
function paintNight(night) {
  if (night === paintedNight || !map.getLayer('gsi')) return;
  paintedNight = night;
  for (const [layer, look] of Object.entries(NIGHT_LOOK)) {
    const tone = tones[layer] ?? PLAIN_TONE;
    const gain = Math.min(3, Math.max(1, (look.light - look.dark) / Math.max(0.05, tone.light - tone.dark)));
    const black = Math.min(0.49, Math.max(0, tone.dark - look.dark / gain)); // ここより暗いところは真っ黒になる
    // 地図の contrast は 0.5 を中心に広げる。black が 0 になる広げ方は 2 * black で、傾きは brightness-max で合わせる
    map.setPaintProperty(layer, 'raster-contrast', 2 * black * night);
    map.setPaintProperty(layer, 'raster-brightness-max', 1 + (Math.min(1, gain * (1 - 2 * black)) - 1) * night);
    map.setPaintProperty(layer, 'raster-brightness-min', look.day * (1 - night));
    map.setPaintProperty(layer, 'raster-saturation', -look.fade * night);
  }
  map.setPaintProperty('nasa', 'raster-saturation', -0.5 * night);
}

let drift = 0; // 雲の中を進んだ距離
let lastLook = 0;
function setLook(t) {
  const now = performance.now();
  drift += (Math.min(50, now - lastLook) / 1000) * windAt(t); // 読み込みを待つ間も流れるように、実時間で進める
  lastLook = now;
  $('map').style.opacity = earthAt(t);
  const night = clamp01(nightAt(t)) * NIGHT_DEPTH;
  $('stage').style.setProperty('--grade',
    `saturate(${saturateAt(t)}) brightness(${Math.max(MIN_BRIGHTNESS, brightnessAt(t))}) contrast(${contrastAt(t) + NIGHT_CONTRAST * night})`);
  $('night').style.opacity = night;
  paintNight(night);
  $('vignette').style.setProperty('--sun', sunAt(t)); // 太陽のある隅を暗くしない
  air.draw({
    sun: sunAt(t), sunX: sunXAt(t), sunY: sunYAt(t),
    earth: { y: 0.5 + view.drop, radius: earthRadius(), light: earthLightAt(t) },
    fog: fogAt(t), distance: drift,
  });
}

// 描画直後の地図を写して作るため、地図の描画に合わせて重ねる
map.on('render', () => {
  if (phase === 'dive' && view.zoom > MAP_MIN_ZOOM) blur.draw(map.getCanvas(), speed, spin, slide, 0.5 + view.drop);
  else blur.clear();
});

/** 重い環境では飛ばさずにゆっくり進める。pace(t) は進む速さの倍率。 */
function animate(seconds, step, pace) {
  return new Promise((resolve) => {
    let t = 0;
    let rate = 1;
    let last = performance.now();
    const frame = (now) => {
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      rate += (pace(t) - rate) * Math.min(1, dt * 4); // 倍率が変わっても、急に速さが変わらないようにする
      t = Math.min(seconds, t + dt * rate);
      last = now;
      step(t);
      applyView();
      if (t < seconds) requestAnimationFrame(frame);
      else resolve();
    };
    requestAnimationFrame(frame);
  });
}

// 星空は待機中も降下中も同じループで描き、入力から降下へ途切れずにつなぐ
let lastSky = performance.now();
function drawSky(now) {
  const dt = Math.min(0.05, Math.max(0, (now - lastSky) / 1000));
  lastSky = now;
  const covered = phase === 'landed' || earthDiameter() > 2.5 * Math.hypot(innerWidth, innerHeight);
  if (!covered) {
    const drift = reducedMotion.matches ? 0 : 0.012;
    space.distance += (drift + space.velocity) * dt;
    sky.draw(space);
  }
  requestAnimationFrame(drawSky);
}

/** 画面の高さと、その場所の写真の細かさに合わせた、ズームの時間割。 */
function zoomTrack(end) {
  const fit = Math.log2(innerHeight / 800);
  const base = ZOOM.find(([t]) => t === CLOUD_ENTRY)[1] + fit;
  return track(ZOOM.map(([t, z]) => {
    if (t <= CLOUD_ENTRY) return [t, z + fit];
    return [t, base + ((z + fit - base) * (end - base)) / (CLOSEST_ZOOM + fit - base)];
  }));
}

/** 写真を読み込みながら降りる。どこまで寄れるかは、雲を抜けるまでに分かればよい。 */
async function dive(place, photos) {
  // ズームの値は緯度で見かけの大きさが変わるので、赤道での値にそろえて動かす
  const byLat = (lat) => Math.log2(cosLat(lat));
  let zoomAt = zoomTrack(CLOSEST_ZOOM - byLat(place.lat));
  let below = climbSpan(CLOSEST_ZOOM);
  photos.maxTile.then((maxTile) => {
    zoomAt = zoomTrack(landingZoom(maxTile) - byLat(place.lat));
    below = climbSpan(landingZoom(maxTile));
  });
  tones = {};
  photos.tone(AERIAL_MIN, 16).then((tone) => { tones.gsi = tone; });
  photos.tone(11, AERIAL_MIN - 1).then((tone) => { tones.wide = tone; });
  const shutter = 0.05; // ブレとして写し込む時間（秒）
  await animate(LANDING, (t) => {
    const facing = easeInOut(clamp01(t / CLOUD_ENTRY));
    view.lng = place.lng - EARTH_TURN * (1 - facing);
    view.lat = 15 + (southOf(place.lat, below * climbAt(t)) - 15) * facing;
    view.zoom = zoomAt(t) + byLat(view.lat);
    view.bearing = bearingAt(t);
    view.drop = dropAt(t);
    speed = clamp01((zoomAt(t) - zoomAt(t - shutter)) / shutter / FULL_BLUR_SPEED) * blurAt(t);
    spin = t < CLOUD_ENTRY ? 0 : ((bearingAt(t - shutter) - bearingAt(t)) * Math.PI) / 180;
    slide = (climbAt(t - shutter) - climbAt(t)) * CLIMB_LENGTH;
    space.velocity = 0.03 + 0.13 * clamp01((t - 1.8) / 3.8) ** 2;
    space.approach = clamp01(t / 5.6);
    space.roll = 0.05 * easeInOut(space.approach);
    setLook(t);
  }, (t) => {
    if (t < CLOUD_ENTRY || t > CLOUD_EXIT) return 1;
    const behind = zoomAt(t + 0.5) + 1 - photos.loadedTo(); // 画像の段は、地図のズームより 1 つ深い
    return Math.min(1, Math.max(SLOWEST, 1 - 0.15 * (behind - 2)));
  });
  speed = spin = slide = space.velocity = 0;
}

/** すべり上がる長さを、地図全体の高さを 1 とした長さで返す。 */
const climbSpan = (zoom) => (CLIMB_LENGTH * innerHeight) / (512 * 2 ** zoom);

/** 緯度 lat から、地図の上で span（地図全体の高さを 1 とする）だけ南の緯度。 */
function southOf(lat, span) {
  const y = Math.asinh(Math.tan((lat * Math.PI) / 180)) - 2 * Math.PI * span;
  return (Math.atan(Math.sinh(y)) * 180) / Math.PI;
}

const landingZoom = (maxTile) => CLOSEST_ZOOM - (GSI_MAX - (maxTile ?? 15));

const curtain = (closed) => {
  $('fade').classList.toggle('clear', !closed);
  return new Promise((r) => setTimeout(r, 620));
};

async function descend(place) {
  target = place;
  document.querySelector('footer details').open = false;
  setPhase('dive');
  const photos = prefetch(place, PREFETCH_TIMEOUT, reducedMotion.matches ? 0 : climbSpan(CLOSEST_ZOOM));

  if (reducedMotion.matches) {
    const [maxTile] = await Promise.all([photos.maxTile, photos.done, curtain(true)]);
    Object.assign(view, { lng: place.lng, lat: place.lat, zoom: landingZoom(maxTile), bearing: 0, drop: 0 });
    setLook(LANDING);
    applyView();
    await curtain(false);
  } else {
    await dive(place, photos);
  }

  blur.clear();
  $('place').textContent = place.title;
  setPhase('landed');
  allowGestures(true);
  $('again').focus({ preventScroll: true });
}

async function backToSpace() {
  setPhase('return');
  allowGestures(false);
  await curtain(true);
  map.stop();
  $('place').textContent = '';
  Object.assign(view, { zoom: SPACE_ZOOM, bearing: 0, drop: 0 });
  Object.assign(space, { approach: 0, roll: 0 });
  setLook(0);
  applyView();
  await curtain(false);
}

function showCandidates(places) {
  $('candidates').replaceChildren(...places.map((place) => {
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: place.title });
    button.addEventListener('click', () => {
      if (phase !== 'idle') return;
      clearSearch();
      descend(place);
    });
    const item = document.createElement('li');
    item.append(button);
    return item;
  }));
}

function clearSearch(message = '') {
  $('message').textContent = message;
  $('candidates').replaceChildren();
}

// 候補は、入力欄から ↓ で入り、↑↓ で選んで Enter で決める。先頭で ↑ か、Esc で入力欄に戻る
$('search').addEventListener('keydown', (event) => {
  if (event.isComposing || event.keyCode === 229) return; // かな漢字変換の候補を選んでいる間は触らない
  const buttons = [...$('candidates').querySelectorAll('button')];
  const at = buttons.indexOf(document.activeElement);
  const inInput = document.activeElement === $('destination');
  if (!buttons.length || (at < 0 && !inInput)) return;
  let next;
  if (event.key === 'ArrowDown') next = buttons[Math.min(at + 1, buttons.length - 1)];
  else if (event.key === 'ArrowUp' && at >= 0) next = buttons[at - 1] ?? $('destination');
  else if (event.key === 'Escape' && at >= 0) next = $('destination');
  if (!next) return;
  event.preventDefault();
  next.focus();
});

$('search').addEventListener('submit', async (event) => {
  event.preventDefault();
  const query = $('destination').value.trim();
  if (!query || phase !== 'idle') return;
  const submit = event.target.querySelector('[type=submit]');
  setPhase('search');
  submit.disabled = true;
  clearSearch('場所を探しています…');
  try {
    const { exact, places } = await geocode(query);
    setPhase('idle');
    if (exact) {
      clearSearch();
      $('destination').blur();
      descend(places[0]);
    } else if (places.length) {
      clearSearch('どの場所ですか？');
      showCandidates(places);
    } else {
      clearSearch('見つかりませんでした。日本国内の住所を、都道府県や市区町村から入れてください。');
    }
  } catch (error) {
    console.error(error);
    setPhase('idle');
    clearSearch('住所を検索できませんでした。通信状況を確かめて、もう一度お試しください。');
  } finally {
    submit.disabled = false;
  }
});

$('again').addEventListener('click', async () => {
  if (phase !== 'landed') return;
  await backToSpace();
  descend(target);
});

$('other').addEventListener('click', async () => {
  if (phase !== 'landed') return;
  await backToSpace();
  setPhase('idle');
  $('destination').focus();
  $('destination').select();
});

addEventListener('resize', () => {
  sky.resize();
  blur.resize();
  air.resize();
});

setLook(0);
prefetchWorld();
requestAnimationFrame(drawSky);
curtain(false);
