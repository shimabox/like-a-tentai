// 宇宙の背景と、カメラの手前に重ねるブレ・光・雲。
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function seeded(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

// オリオン座だけは実際の位置（赤経・赤緯、度）と明るさ（等級）で描く。
const ORION = [
  [88.79, 7.41, 0.5, '#ffc9a0'], [78.63, -8.2, 0.1, '#cfe0ff'], [81.28, 6.35, 1.6, '#dbe6ff'],
  [83.0, -0.3, 2.2, '#dbe6ff'], [84.05, -1.2, 1.7, '#dbe6ff'], [85.19, -1.94, 1.8, '#dbe6ff'],
  [86.94, -9.67, 2.1, '#dbe6ff'],
];

function makeNoise(rand) {
  const cells = 32;
  const grid = Float32Array.from({ length: cells * cells }, rand);
  const at = (i, j) => grid[(j % cells) * cells + (i % cells)];
  const value = (x, y) => {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = smooth(0, 1, x - x0), fy = smooth(0, 1, y - y0);
    return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy)
      + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
  };
  return (u, v, octaves = 5) => {
    let n = 0;
    for (let o = 0, amp = 0.5, f = 4; o < octaves; o++, amp /= 2, f *= 2) n += amp * value(u * f, v * f);
    return n;
  };
}

const MARGIN = 1.3; // 回転しても端が見えないように、遠景は画面より広く描いておく
const onScreen = (u) => (u - 0.5) * MARGIN + 0.5; // 遠景の中の位置 → 画面比
const inFar = (u) => (u - 0.5) / MARGIN + 0.5;    // その逆
// 星雲の帯の中心線（画面比）。左上から入って真ん中の上を通り、右下へ折れて落ちる。
const bandY = (u) => 0.17 + 0.34 * u + 0.2 * smooth(0.62, 1.05, u);

/** @param aspect 画面の縦横比。模様が縦長の画面で引き伸ばされないようにする */
function paintNebula(aspect) {
  const w = aspect < 1 ? 240 : 480, h = Math.round(w / aspect);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const noise = makeNoise(seeded(11));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = onScreen(x / w), v = onScreen(y / h);
      const a = u * Math.min(1, aspect), b = v / Math.max(1, aspect);
      const wobble = noise(a + 1.5, b + 0.5, 4) - 0.47;
      const d = (v - bandY(u) + wobble * 0.36) / (0.16 + 0.05 * smooth(0.6, 1, u));
      const plume = Math.exp(-(((u - 0.52 + wobble * 0.5) / 0.08) ** 2)) * smooth(0.5, 0.2, v) * 0.45; // 帯から上へ立ちのぼる筋
      const glow = Math.max(Math.exp(-d * d * 1.2), plume) * (0.25 + 0.75 * smooth(0.3, 0.62, noise(a * 1.7 + 1, b * 2.4 + 2)));
      const teal = smooth(0.25, 0.7, noise(a * 0.9 + 3, b * 0.9 + 1.5, 3));
      const i = (y * w + x) * 4;
      img.data[i] = 12;
      img.data[i + 1] = 62 + teal * 8;
      img.data[i + 2] = 94 - teal * 12;
      img.data[i + 3] = 245 * glow;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** 帯の下の縁に沿った、銀河のような細かい星屑。濃さを場所ごとにまだらにして、塊や均等なばらまきに見えないようにする。 */
function paintGalaxy(canvas, w, h, dpr) {
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext('2d');
  const short = Math.min(w, h) / MARGIN;
  const random = seeded(5);
  const noise = makeNoise(seeded(28));
  const edge = (u) => bandY(u) + 0.09;
  const CORE = 0.44; // 地球のすぐ上にある、いちばん明るいところ

  // 粒の奥の、ぼんやりした光
  c.globalCompositeOperation = 'lighter';
  for (const [u, dy, radius, stretch, color, alpha] of [
    [CORE + 0.02, 0, 0.17, 1.8, '112 142 214', 0.2], [CORE - 0.03, 0.005, 0.07, 1.7, '170 190 236', 0.1],
    [0.56, 0.01, 0.07, 1.5, '56 168 200', 0.12], [0.76, 0.05, 0.12, 1.2, '84 146 196', 0.18], [0.88, 0.09, 0.14, 1.1, '122 106 92', 0.14],
  ]) {
    c.save();
    c.translate(inFar(u) * w, inFar(edge(u) + dy) * h);
    c.rotate(0.35);
    c.scale(short * radius * stretch, short * radius);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    for (let k = 0; k <= 8; k++) g.addColorStop(k / 8, `rgb(${color} / ${alpha * (1 - smooth(0, 1, k / 8))})`);
    c.fillStyle = g;
    c.fillRect(-1, -1, 2, 2);
    c.restore();
  }

  const PALE = ['#ffffff', '#dfe6ff', '#b9c8ff'], CYAN = ['#a9e4f2', '#d6f2f5', '#8fd0e4'], SAND = ['#d8c7ae', '#b39b80', '#cdbfae'];
  const tries = Math.min(90000, (innerWidth * innerHeight) / 10);
  for (let i = 0; i < tries; i++) {
    const u = 0.08 + random(), v = 0.15 + random() * 0.9;
    const a = (u * w) / h / 1.33, b = v * Math.max(1, h / w / 1.33);
    const width = 0.04 + 0.075 * smooth(0.55, 0.9, u);
    const off = (v - edge(u) - (noise(a * 0.8 + 2, b * 0.8, 3) - 0.44) * 0.2) / width;
    const ridge = Math.exp(-off * off) * (0.12 + 0.88 * smooth(0.25, 0.45, u));
    const core = Math.exp(-((((u - CORE) * w) / short / 0.2) ** 2) - ((((v - edge(CORE)) * h) / short / 0.075) ** 2));
    if (ridge + core < 0.02) continue;
    const patch = smooth(0.4, 0.66, noise(a * 2.2 + 1, b * 2.2 + 4));
    if (random() > ridge * (0.04 + 0.44 * patch) + core * (0.08 + 0.4 * patch)) continue;
    const hue = noise(a * 1.1 + 5, b * 1.1 + 3, 3) + (u - 0.6) * 0.35;
    const tints = core > 0.25 ? PALE : hue > 0.46 ? SAND : hue > 0.36 ? PALE : CYAN;
    const bright = random() ** 7; // 大半は淡く細かい粒にして、明るい粒はところどころに
    const size = (0.5 + bright * 0.8) * dpr;
    c.globalAlpha = 0.13 + 0.28 * random() + 0.55 * bright;
    c.fillStyle = tints[Math.floor(random() * 3)];
    c.fillRect(inFar(u) * w, inFar(v) * h, size, size);
  }
  c.globalAlpha = 1;
  c.globalCompositeOperation = 'source-over';
}

/** 深宇宙。遠くの星雲と星団は 1 枚絵、手前の星は奥行きを持たせて横を流す。 */
export function createSky(canvas) {
  const ctx = canvas.getContext('2d');
  const nebulae = {}; // 縦長と横長で描き分ける
  const far = document.createElement('canvas');
  const dust = document.createElement('canvas'); // 帯に沿った星屑。地球に近づくと見えてくる
  const rand = seeded(20010314);
  const near = Array.from({ length: 700 }, () => ({
    x: (rand() - 0.5) * 2, y: (rand() - 0.5) * 2, z: rand(), size: 0.5 + rand() ** 4 * 1.3,
  }));
  let dpr = 1;

  function paintFar() {
    const sky = far.getContext('2d');
    const random = seeded(88);
    const gauss = () => (random() + random() + random() + random() - 2) / 1.15;
    const w = (far.width = Math.round(innerWidth * MARGIN * dpr));
    const h = (far.height = Math.round(innerHeight * MARGIN * dpr));
    const dot = (x, y, r, color, alpha, c = sky) => {
      c.globalAlpha = alpha;
      c.fillStyle = color;
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    };
    const aspect = w < h ? 0.55 : 1.6;
    sky.drawImage(nebulae[aspect] ??= paintNebula(aspect), 0, 0, w, h);

    const area = innerWidth * innerHeight;
    for (let i = 0; i < area / 800; i++) {
      const m = random() ** 4;
      dot(random() * w, random() * h, (0.5 + m * 0.7) * dpr, '#dcece9', 0.35 + m * 0.6);
    }
    paintGalaxy(dust, w, h, dpr);
    const k = (Math.min(w, h) * 0.2) / 18;
    for (const [ra, dec, mag, color] of ORION) {
      const x = w * 0.27 + (83.5 - ra) * k;
      const y = h * 0.74 - (dec + 1) * k;
      dot(x, y, (1.7 - mag * 0.35) * dpr, color, 0.95);
    }
  }

  function resize() {
    dpr = Math.min(devicePixelRatio, 1.5);
    canvas.width = Math.round(innerWidth * dpr);
    canvas.height = Math.round(innerHeight * dpr);
    paintFar();
  }
  resize();

  return {
    resize,
    /**
     * @param distance 進んだ距離（手前の星が 1 で一巡する）
     * @param approach 0〜1 の地球への近づき具合  @param roll 画面の傾き（ラジアン）
     */
    draw({ distance, approach, roll }) {
      const { width: w, height: h } = canvas;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#020403';
      ctx.fillRect(0, 0, w, h);
      ctx.translate(w / 2, h / 2);
      ctx.rotate(roll);

      const s = 1 + approach * 0.12; // 遠すぎて、近づいてもほとんど大きさが変わらない
      ctx.globalAlpha = 0.5 + approach * 0.5;
      const place = [(-far.width * s) / 2, (-far.height * s) / 2, far.width * s, far.height * s];
      ctx.drawImage(far, ...place);
      const dusty = smooth(0.3, 0.75, approach);
      if (dusty > 0) {
        ctx.globalAlpha = dusty;
        ctx.drawImage(dust, ...place);
      }

      ctx.fillStyle = '#e2efec';
      const reach = Math.max(w, h) * 0.5;
      for (const star of near) {
        const z = (((star.z - distance) % 1) + 1) % 1 + 0.03;
        const x = (star.x / z) * reach, y = (star.y / z) * reach;
        if (Math.abs(x) > w * 0.75 || Math.abs(y) > h * 0.75) continue;
        ctx.globalAlpha = smooth(1.03, 0.75, z) * 0.85;
        ctx.beginPath();
        ctx.arc(x, y, (Math.min(2.4, star.size * (0.8 + 0.12 / z)) / 2) * dpr, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  };
}

function cloudSprite(seed) {
  const size = 256;
  const rand = seeded(seed);
  const noise = makeNoise(rand);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const n = noise(u, v);
      const falloff = 1 - smooth(0.15, 0.5, Math.hypot(u - 0.5, v - 0.5));
      const i = (y * size + x) * 4;
      const shade = 226 + n * 29;
      img.data[i] = shade;
      img.data[i + 1] = shade + 2;
      img.data[i + 2] = 255;
      img.data[i + 3] = 235 * smooth(0.36, 0.72, n) * falloff;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** 降下のブレ。描画直後の地図を、少しずつ拡大・回転させて重ねる。 */
export function createBlur(canvas) {
  const ctx = canvas.getContext('2d');
  const resize = () => {
    canvas.width = Math.round(innerWidth / 1.5);
    canvas.height = Math.round(innerHeight / 1.5);
  };
  resize();
  return {
    resize,
    clear() {
      ctx.setTransform(1, 0, 0, 1, 0, 0); // draw が残した拡大・回転のままだと一部しか消えない
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    },
    /** @param speed 0〜1 の降下の速さ  @param spin 1 コマの間に回る角度（ラジアン）
     * @param slide 1 コマの間に上へ動く長さ（画面の高さ比）  @param centerY 広がる中心の高さ（画面比） */
    draw(source, speed, spin, slide = 0, centerY = 0.5) {
      const { width: w, height: h } = canvas;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (speed < 0.02 && Math.abs(spin) < 0.002 && slide < 0.002) return;
      const steps = 10;
      for (let i = 1; i <= steps; i++) {
        const s = 1 + (0.16 * speed * i) / steps;
        ctx.setTransform(1, 0, 0, 1, w / 2, h * (centerY - (slide * i) / steps));
        ctx.rotate((spin * i) / steps);
        ctx.scale(s, s + (2 * slide * i) / steps); // ずらしたぶん縦に伸ばして、端に隙間を作らない
        ctx.globalAlpha = 1 / (i + 1);
        ctx.drawImage(source, -w / 2, -h * centerY, w, h);
      }
      ctx.globalAlpha = 1;
    },
  };
}

// レンズの反射。画面外の光源から画面の中心を通る直線の上に並び、その向きに伸びる
// [中心からの位置（-1 が光源、1 がその反対側）, 長さ（画面の短辺比）, 太さ（長さ比）, 明るい色, 暗い色, 濃さ, 縁のぼけ]
const GHOSTS = [
  [-0.66, 0.18, 0.88, '30 110 180', '20 80 140', 0.24, 0.95],
  [-0.32, 0.098, 0.8, '190 112 40', '140 80 30', 0.6, 0.9],
  [0.42, 0.08, 0.34, '40 160 125', '20 110 90', 0.5, 0.85],
  [0.68, 0.3, 0.82, '176 114 6', '34 20 2', 0.68, 0.45],
];

/** 反射ひとつ分の絵。右が光源の側。向きに沿った細かいムラを入れて、平らな丸に見えないようにする。 */
function ghostSprite(seed, light, dark, softness) {
  const size = 256;
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
  const ctx = canvas.getContext('2d');
  const rand = seeded(seed);
  const base = ctx.createLinearGradient(size * 0.75, size * 0.05, size * 0.4, size * 0.85);
  base.addColorStop(0, `rgb(${dark})`);
  base.addColorStop(1, `rgb(${light})`);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 26; i++) {
    const length = size * (0.35 + rand() * 0.5), thickness = size * (0.12 + rand() * 0.2);
    ctx.save();
    ctx.translate(rand() * size, rand() * size);
    ctx.scale(length / 2, thickness / 2);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    const color = rand() < 0.5 ? light : dark;
    g.addColorStop(0, `rgb(${color} / .22)`);
    g.addColorStop(1, `rgb(${color} / 0)`);
    ctx.fillStyle = g;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
  ctx.globalCompositeOperation = 'destination-in';
  const c = size / 2;
  const edge = ctx.createRadialGradient(c, c, 0, c, c, c);
  for (let k = 0; k <= 10; k++) {
    const at = 1 - softness * (1 - k / 10);
    edge.addColorStop(at, `rgb(0 0 0 / ${1 - smooth(0, 1, k / 10)})`);
  }
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

/** 太陽の光と、突き抜ける雲。どちらもカメラの手前にあるもの。 */
export function createAir(canvas) {
  const ctx = canvas.getContext('2d');
  const sprites = [11, 29, 47].map(cloudSprite);
  const rand = seeded(7);
  const wisps = Array.from({ length: 14 }, (_, i) => ({
    sprite: sprites[i % sprites.length],
    x: (rand() - 0.5) * 1.6, y: (rand() - 0.5) * 1.6, z: i / 14, turn: rand() * Math.PI * 2,
  }));
  const resize = () => {
    const scale = Math.min(1, 900 / Math.max(innerWidth, innerHeight));
    canvas.width = Math.round(innerWidth * scale);
    canvas.height = Math.round(innerHeight * scale);
  };
  resize();

  const ghosts = GHOSTS.map(([along, length, ratio, light, dark, alpha, softness], i) => (
    { along, length, ratio, alpha, sprite: ghostSprite(i + 3, light, dark, softness) }));

  function glow(x, y, rx, ry, stops) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(rx, ry);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    stops.forEach(([at, rgb, alpha]) => g.addColorStop(at, `rgb(${rgb} / ${alpha})`));
    ctx.fillStyle = g;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  /** 太陽の側の縁が青白く光り、反対側が影になる地球。(ux, uy) は中心から太陽への向き。 */
  function drawEarthLight(x, y, radius, ux, uy, strength) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.clip();
    ctx.globalAlpha = strength;
    const paint = (g, stops) => {
      stops.forEach(([at, color]) => g.addColorStop(at, color));
      ctx.fillStyle = g;
      ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    };
    const lit = radius * 0.75;
    paint(ctx.createRadialGradient(x + ux * lit, y + uy * lit, 0, x + ux * lit, y + uy * lit, radius * 1.75),
      [[0, 'rgb(2 8 14 / 0)'], [0.35, 'rgb(2 8 14 / .06)'], [0.7, 'rgb(2 8 14 / .28)'], [1, 'rgb(2 8 14 / .46)']]);
    // 太陽と反対へずらした円の外側だけを塗ると、太陽の側に三日月形の光が残る
    ctx.globalCompositeOperation = 'lighter';
    // 影の側も縁だけはかすかに光らせ、背景に溶けずに丸く見えるようにする
    paint(ctx.createRadialGradient(x, y, 0, x, y, radius),
      [[0.8, 'rgb(40 84 104 / 0)'], [0.96, 'rgb(48 92 112 / .17)'], [1, 'rgb(84 130 150 / .28)']]);
    const back = radius * 0.16;
    paint(ctx.createRadialGradient(x - ux * back, y - uy * back, 0, x - ux * back, y - uy * back, radius + back),
      [[0.86, 'rgb(20 62 100 / 0)'], [0.95, 'rgb(44 92 130 / .16)'], [0.99, 'rgb(116 158 184 / .36)'], [1, 'rgb(160 190 206 / .44)']]);
    ctx.restore();
  }

  /** 画面外の (x, y) から差し込む太陽の光と、レンズの反射。太陽そのものは映さない。 */
  function drawSun(w, h, x, y, strength) {
    const short = Math.min(w, h);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = strength;
    glow(x, y, Math.max(w * 0.6, short * 0.7), h * 0.9,
      [[0, '232 208 212', 1], [0.2, '202 180 184', 0.82], [0.45, '142 126 128', 0.5], [0.72, '80 72 74', 0.2], [1, '40 36 40', 0]]);
    // 反射の位置と傾きは太陽の位置だけで決まる。太陽が下がれば、反対側の反射は上がる
    const dx = w / 2 - x, dy = h / 2 - y;
    for (const { along, length, ratio, alpha, sprite } of ghosts) {
      const size = short * length;
      ctx.save();
      ctx.globalAlpha = strength * alpha;
      ctx.translate(w / 2 + dx * along, h / 2 + dy * along);
      ctx.rotate(Math.atan2(-dy, -dx));
      ctx.drawImage(sprite, -size / 2, (-size * ratio) / 2, size, size * ratio);
      ctx.restore();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  return {
    resize,
    /**
     * @param sun, fog 光と雲の強さ 0〜1  @param sunX, sunY 太陽の位置（画面比）
     * @param earth 地球の中心の高さと半径（画面の高さ比）と、光の当たり方の強さ 0〜1  @param distance 雲の中を進んだ距離
     */
    draw({ sun, sunX, sunY, earth, fog, distance }) {
      const { width: w, height: h } = canvas;
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, w, h);
      const x = w * sunX, y = h * sunY;
      if (earth.light > 0) {
        const cy = h * earth.y;
        const away = Math.hypot(x - w / 2, y - cy);
        drawEarthLight(w / 2, cy, earth.radius * h, (x - w / 2) / away, (y - cy) / away, earth.light);
      }
      if (sun > 0) drawSun(w, h, x, y, sun);
      if (fog > 0) {
        ctx.globalAlpha = fog * 0.92 + 0.08 * smooth(0.95, 1, fog); // いちばん濃いときは何も透けない
        ctx.fillStyle = '#565957';
        ctx.fillRect(0, 0, w, h);
        for (const c of wisps) {
          const z = (((c.z - distance) % 1) + 1) % 1 + 0.12;
          const size = (Math.max(w, h) * 0.75) / z;
          ctx.save();
          ctx.globalAlpha = fog * 0.17 * smooth(0.12, 0.3, z) * (1 - smooth(0.85, 1.12, z));
          ctx.translate(w / 2 + (c.x * w * 0.5) / z, h / 2 + (c.y * h * 0.5) / z);
          ctx.rotate(c.turn);
          ctx.drawImage(c.sprite, -size / 2, -size / 2, size, size);
          ctx.restore();
        }
      }
    },
  };
}
