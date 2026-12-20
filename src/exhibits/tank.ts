import * as THREE from 'three';

export interface TankExhibit {
  id: 'tank';
  group: THREE.Group;
  onTouch: () => void;
  update: (dt: number) => void;
  dispose: () => void;
}

export interface TankOptions {
  random?: () => number;
}

type TrackFn = <T extends { dispose: () => void }>(item: T) => T;

interface ExtraAttrSpec {
  name: string;
  itemSize: number;
}

function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** 外部モジュール不要の軽量ジオメトリ結合ヘルパー（extra attributes 完全対応） */
function mergeGeometries(
  geos: THREE.BufferGeometry[],
  extraAttrs: ExtraAttrSpec[] = []
): THREE.BufferGeometry {
  const nonIndexed = geos.map((g) => {
    const out = g.index ? g.toNonIndexed() : g.clone();
    if (!out.attributes.normal) out.computeVertexNormals();
    if (!out.attributes.uv) {
      out.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(out.attributes.position.count * 2), 2));
    }
    return out;
  });

  let totalVerts = 0;
  for (const g of nonIndexed) totalVerts += g.attributes.position.count;

  const posArr = new Float32Array(totalVerts * 3);
  const normArr = new Float32Array(totalVerts * 3);
  const uvArr = new Float32Array(totalVerts * 2);
  const extraArrs = extraAttrs.map((a) => new Float32Array(totalVerts * a.itemSize));

  let offset = 0;
  for (const g of nonIndexed) {
    const count = g.attributes.position.count;
    posArr.set(g.attributes.position.array as Float32Array, offset * 3);
    normArr.set(g.attributes.normal.array as Float32Array, offset * 3);
    uvArr.set(g.attributes.uv.array as Float32Array, offset * 2);

    extraAttrs.forEach((spec, idx) => {
      const attr = g.getAttribute(spec.name);
      if (attr) {
        extraArrs[idx].set(attr.array as Float32Array, offset * spec.itemSize);
      }
    });

    offset += count;
    g.dispose();
  }

  for (const g of geos) g.dispose();

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
  extraAttrs.forEach((spec, idx) => {
    merged.setAttribute(spec.name, new THREE.BufferAttribute(extraArrs[idx], spec.itemSize));
  });
  return merged;
}

function attachConstAttr(
  geo: THREE.BufferGeometry,
  name: string,
  values: number[]
): void {
  const count = geo.attributes.position.count;
  const itemSize = values.length;
  const arr = new Float32Array(count * itemSize);
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < itemSize; j++) {
      arr[i * itemSize + j] = values[j];
    }
  }
  geo.setAttribute(name, new THREE.BufferAttribute(arr, itemSize));
}

function remapUvRect(
  geo: THREE.BufferGeometry,
  uMin: number,
  uMax: number,
  vMin: number,
  vMax: number
): void {
  const uv = geo.attributes.uv;
  if (!uv) return;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(
      i,
      THREE.MathUtils.lerp(uMin, uMax, uv.getX(i)),
      THREE.MathUtils.lerp(vMin, vMax, uv.getY(i))
    );
  }
  uv.needsUpdate = true;
}

// ==========================================
// 省VRAM プロシージャルテクスチャ生成群
// ==========================================

/** ヘアライン入りダークメタル（フレーム・金具用：256px） */
function createBrushedMetalTexture(rand: () => number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1f242c';
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    const s = Math.floor((rand() - 0.5) * 18);
    ctx.fillStyle = `rgb(${31 + s}, ${36 + s}, ${44 + s})`;
    ctx.fillRect(0, y, size, 1);
  }
  for (let i = 0; i < 240; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(rand() * size, rand() * size, 24 + rand() * 88, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** ブロンズ銘板（ほんのりシュールな注意書き付き） */
function createPlaqueTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 112;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#241c13');
  grad.addColorStop(0.5, '#3b2e1f');
  grad.addColorStop(1, '#1a140d');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#c4a068';
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  ctx.fillStyle = '#efd5a4';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 30px serif';
  ctx.fillText('AQUATIC BIOTOPE', w * 0.5, h * 0.39);

  ctx.fillStyle = '#dd9b68';
  ctx.font = 'bold 17px sans-serif';
  ctx.fillText('PLEASE DO NOT TAP THE GLASS', w * 0.5, h * 0.74);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 奥行きのある水槽背面シルエット（512×256） */
function createBackdropTexture(rand: () => number): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#1e85a6');
  grad.addColorStop(0.32, '#105c7d');
  grad.addColorStop(0.75, '#08324d');
  grad.addColorStop(1.0, '#051d30');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // 遠くの岩稜線
  ctx.fillStyle = 'rgba(4, 20, 34, 0.44)';
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, h * 0.68);
  for (let x = 0; x <= w; x += 16) {
    const wave = Math.sin(x * 0.015) * 18 + Math.cos(x * 0.041) * 9;
    ctx.lineTo(x, h * 0.72 + wave);
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  // 遠景の水草シルエット
  for (let i = 0; i < 24; i++) {
    const bx = rand() * w;
    const bh = 52 + rand() * 110;
    const bw = 4 + rand() * 7;
    const sway = (rand() - 0.5) * 24;
    ctx.fillStyle = `rgba(7, 44, 58, ${0.22 + rand() * 0.25})`;
    ctx.beginPath();
    ctx.moveTo(bx - bw * 0.5, h);
    ctx.quadraticCurveTo(bx + sway * 0.45, h - bh * 0.5, bx + sway, h - bh);
    ctx.quadraticCurveTo(bx + sway * 0.45 + bw * 0.6, h - bh * 0.5, bx + bw * 0.5, h);
    ctx.closePath();
    ctx.fill();
  }

  return new THREE.CanvasTexture(canvas);
}

/** 底砂（512px 粒状感＋貝殻片＋明暗斑） */
function createSandTexture(rand: () => number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#c8b288';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 55; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 24 + rand() * 68;
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    if (rand() > 0.45) {
      g.addColorStop(0, 'rgba(228, 208, 162, 0.26)');
    } else {
      g.addColorStop(0, 'rgba(116, 98, 68, 0.24)');
    }
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < 8500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.7 + rand() * 2.1;
    const pick = rand();
    if (pick > 0.92) {
      ctx.fillStyle = 'rgba(244, 234, 210, 0.65)';
    } else if (pick > 0.8) {
      ctx.fillStyle = 'rgba(72, 62, 50, 0.55)';
    } else {
      const sh = Math.floor(164 + (rand() - 0.5) * 64);
      ctx.fillStyle = `rgb(${sh}, ${sh - 20}, ${sh - 48})`;
    }
    ctx.fillRect(x, y, r, r);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** シームレス Voronoi コースティクス（256px：砂・岩・流木・すべてで共有） */
function createCausticsTexture(rand: () => number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const count = 24;
  const pts: Array<[number, number]> = Array.from({ length: count }, () => [rand(), rand()]);

  for (let y = 0; y < size; y++) {
    const py = y / size;
    for (let x = 0; x < size; x++) {
      const px = x / size;
      let d1 = 99;
      let d2 = 99;
      for (let i = 0; i < count; i++) {
        let dx = Math.abs(px - pts[i][0]);
        let dy = Math.abs(py - pts[i][1]);
        if (dx > 0.5) dx = 1 - dx;
        if (dy > 0.5) dy = 1 - dy;
        const d = Math.hypot(dx, dy);
        if (d < d1) {
          d2 = d1;
          d1 = d;
        } else if (d < d2) {
          d2 = d;
        }
      }
      const edge = Math.max(0, 1 - (d2 - d1) * 14.5);
      const v = Math.floor(Math.pow(edge, 2.5) * 255);
      const idx = (y * size + x) * 4;
      data[idx] = v;
      data[idx + 1] = v;
      data[idx + 2] = v;
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** 層状リバーストーン / ドラゴンストーン（256px） */
function createRockTexture(rand: () => number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#4f5756';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 4) {
    const sh = 64 + Math.floor((rand() - 0.5) * 34);
    ctx.fillStyle = `rgba(${sh}, ${sh + 6}, ${sh + 5}, 0.55)`;
    ctx.fillRect(0, y, size, 2 + rand() * 5);
  }
  for (let i = 0; i < 60; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 8 + rand() * 28;
    const g = ctx.createRadialGradient(x, y, 1, x, y, r);
    g.addColorStop(0, rand() > 0.5 ? 'rgba(26, 32, 34, 0.45)' : 'rgba(148, 154, 146, 0.25)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 2200; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(22,26,26,0.38)' : 'rgba(170,178,168,0.2)';
    ctx.fillRect(rand() * size, rand() * size, 1.5, 1.5);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** 流木の縦繊維テクスチャ（256px） */
function createWoodTexture(rand: () => number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#483020';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 220; i++) {
    const y = rand() * size;
    ctx.fillStyle = rand() > 0.48 ? 'rgba(122, 84, 52, 0.34)' : 'rgba(24, 14, 8, 0.45)';
    ctx.fillRect(0, y, size, 1 + rand() * 3);
  }
  for (let i = 0; i < 20; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 8 + rand() * 20;
    const g = ctx.createRadialGradient(x, y, 1, x, y, r);
    g.addColorStop(0, 'rgba(48, 86, 44, 0.32)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** 3種水草アトラス（512×256：リボン草／有茎広葉／ロゼット葉） */
function createLeafAtlasTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const cellW = w / 3;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  const drawPanel = (index: number, kind: 'ribbon' | 'broad' | 'rosette') => {
    ctx.save();
    ctx.translate(index * cellW, 0);

    ctx.beginPath();
    if (kind === 'ribbon') {
      ctx.moveTo(cellW * 0.31, h);
      ctx.bezierCurveTo(cellW * 0.22, h * 0.65, cellW * 0.24, h * 0.28, cellW * 0.5, 4);
      ctx.bezierCurveTo(cellW * 0.76, h * 0.28, cellW * 0.78, h * 0.65, cellW * 0.69, h);
    } else if (kind === 'broad') {
      ctx.moveTo(cellW * 0.44, h);
      ctx.bezierCurveTo(cellW * 0.08, h * 0.68, cellW * 0.1, h * 0.24, cellW * 0.5, 8);
      ctx.bezierCurveTo(cellW * 0.9, h * 0.24, cellW * 0.92, h * 0.68, cellW * 0.56, h);
    } else {
      ctx.moveTo(cellW * 0.42, h);
      ctx.bezierCurveTo(cellW * 0.05, h * 0.74, cellW * 0.07, h * 0.18, cellW * 0.5, 16);
      ctx.bezierCurveTo(cellW * 0.93, h * 0.18, cellW * 0.95, h * 0.74, cellW * 0.58, h);
    }
    ctx.closePath();

    const grad = ctx.createLinearGradient(0, h, 0, 0);
    if (kind === 'ribbon') {
      grad.addColorStop(0.0, '#164c2b');
      grad.addColorStop(0.5, '#2d8246');
      grad.addColorStop(0.92, '#5db45a');
      grad.addColorStop(1.0, '#84cc6b');
    } else if (kind === 'broad') {
      grad.addColorStop(0.0, '#1e5b31');
      grad.addColorStop(0.5, '#3f9646');
      grad.addColorStop(1.0, '#7cc65e');
    } else {
      grad.addColorStop(0.0, '#0f3922');
      grad.addColorStop(0.55, '#1d6037');
      grad.addColorStop(1.0, '#408c4c');
    }
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.clip();
    ctx.strokeStyle = kind === 'rosette' ? 'rgba(130, 196, 120, 0.34)' : 'rgba(195, 240, 138, 0.44)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cellW * 0.5, h);
    ctx.lineTo(cellW * 0.5, 12);
    ctx.stroke();

    ctx.lineWidth = 1.6;
    const veins = kind === 'ribbon' ? 11 : 7;
    for (let i = 1; i <= veins; i++) {
      const vy = (i / (veins + 1)) * h;
      ctx.beginPath();
      ctx.moveTo(cellW * 0.5, vy + 18);
      ctx.lineTo(cellW * 0.14, vy - 12);
      ctx.moveTo(cellW * 0.5, vy + 18);
      ctx.lineTo(cellW * 0.86, vy - 12);
      ctx.stroke();
    }
    ctx.restore();
  };

  drawPanel(0, 'ribbon');
  drawPanel(1, 'broad');
  drawPanel(2, 'rosette');

  return new THREE.CanvasTexture(canvas);
}

/** 4種熱帯魚アトラス（512×512：4段 × 128px、Sphere UV u=0.5が鼻先, v上=背） */
function createFishAtlasTexture(): THREE.CanvasTexture {
  const w = 512;
  const bandH = 128;
  const h = bandH * 4;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const drawBand = (row: number, fn: (y0: number) => void) => {
    const y0 = row * bandH;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, y0, w, bandH);
    ctx.clip();
    fn(y0);

    // 共通の微細な鱗ハイライト網目
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
    ctx.lineWidth = 1.1;
    const sx = 20;
    const sy = 14;
    for (let y = y0; y < y0 + bandH; y += sy) {
      const off = (Math.floor((y - y0) / sy) % 2) * (sx * 0.5);
      for (let x = -sx; x < w + sx; x += sx) {
        ctx.beginPath();
        ctx.arc(x + off, y, 8.5, -Math.PI * 0.38, Math.PI * 0.38);
        ctx.stroke();
      }
    }
    ctx.restore();
  };

  const stripe = (y0: number, uCenter: number, uHalf: number, color: string) => {
    const x0 = (uCenter - uHalf) * w;
    const widthPx = uHalf * 2 * w;
    ctx.fillStyle = color;
    ctx.fillRect(x0, y0, widthPx, bandH);
    if (x0 < 0) ctx.fillRect(x0 + w, y0, widthPx, bandH);
    if (x0 + widthPx > w) ctx.fillRect(x0 - w, y0, widthPx, bandH);
  };

  // Row 0: カクレクマノミ風
  drawBand(0, (y0) => {
    const g = ctx.createLinearGradient(0, y0, 0, y0 + bandH);
    g.addColorStop(0.0, '#c83e09');
    g.addColorStop(0.45, '#ff7d1c');
    g.addColorStop(1.0, '#ffb46e');
    ctx.fillStyle = g;
    ctx.fillRect(0, y0, w, bandH);
    for (const off of [0.16, 0.34]) {
      stripe(y0, 0.5 - off, 0.036, '#18100d');
      stripe(y0, 0.5 + off, 0.036, '#18100d');
      stripe(y0, 0.5 - off, 0.025, '#fff9f2');
      stripe(y0, 0.5 + off, 0.025, '#fff9f2');
    }
    stripe(y0, 0.0, 0.048, '#18100d');
    stripe(y0, 0.0, 0.032, '#fff9f2');
  });

  // Row 1: カージナル・ネオンコバルト風
  drawBand(1, (y0) => {
    const g = ctx.createLinearGradient(0, y0, 0, y0 + bandH);
    g.addColorStop(0.0, '#0f367d');
    g.addColorStop(0.42, '#1d76ea');
    g.addColorStop(0.56, '#4ef2ff');
    g.addColorStop(0.72, '#e0392d');
    g.addColorStop(1.0, '#f4f8ff');
    ctx.fillStyle = g;
    ctx.fillRect(0, y0, w, bandH);
    const glow = ctx.createLinearGradient(0, y0 + bandH * 0.42, 0, y0 + bandH * 0.62);
    glow.addColorStop(0, 'rgba(90, 250, 255, 0)');
    glow.addColorStop(0.5, 'rgba(155, 255, 255, 0.85)');
    glow.addColorStop(1, 'rgba(90, 250, 255, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, y0 + bandH * 0.42, w, bandH * 0.2);
  });

  // Row 2: ゴールデンタイガーバルブ風
  drawBand(2, (y0) => {
    const g = ctx.createLinearGradient(0, y0, 0, y0 + bandH);
    g.addColorStop(0.0, '#c67414');
    g.addColorStop(0.46, '#f9c254');
    g.addColorStop(1.0, '#ffebbc');
    ctx.fillStyle = g;
    ctx.fillRect(0, y0, w, bandH);
    for (const off of [0.12, 0.25, 0.38]) {
      stripe(y0, 0.5 - off, 0.023, 'rgba(28, 22, 18, 0.9)');
      stripe(y0, 0.5 + off, 0.023, 'rgba(28, 22, 18, 0.9)');
    }
  });

  // Row 3: ファイヤー・エンバー系
  drawBand(3, (y0) => {
    const g = ctx.createLinearGradient(0, y0, 0, y0 + bandH);
    g.addColorStop(0.0, '#ac2400');
    g.addColorStop(0.48, '#f45e14');
    g.addColorStop(0.84, '#ffb248');
    g.addColorStop(1.0, '#ffebd0');
    ctx.fillStyle = g;
    ctx.fillRect(0, y0, w, bandH);
    ctx.fillStyle = 'rgba(255, 228, 140, 0.38)';
    ctx.fillRect(0, y0 + bandH * 0.44, w, bandH * 0.14);
  });

  return new THREE.CanvasTexture(canvas);
}

/** 半透明ヒレの条線テクスチャ（256×128：RGB=輝度/条線, A=透過グラデーション） */
function createFinRayTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const g = ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0.0, 'rgba(255, 255, 255, 0.96)');
  g.addColorStop(0.68, 'rgba(240, 248, 255, 0.72)');
  g.addColorStop(1.0, 'rgba(220, 240, 255, 0.25)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.52)';
  ctx.lineWidth = 2.6;
  for (let i = 0; i <= 11; i++) {
    ctx.beginPath();
    ctx.moveTo(0, h * 0.5);
    ctx.lineTo(w, (i / 11) * h);
    ctx.stroke();
  }
  return new THREE.CanvasTexture(canvas);
}

/** 多層ひび割れテクスチャ（1024px：暗色縁取り＋シアン屈折＋白コア＋粉砕中心） */
function createCrackTexture(rand: () => number, cxNorm: number, cyNorm: number): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cx = size * cxNorm;
  const cy = size * cyNorm;

  const paths: Array<{ pts: Array<[number, number]>; lw: number }> = [];
  const rays = 18;
  const rings: Array<Array<[number, number]>> = [[], [], []];

  for (let i = 0; i < rays; i++) {
    let angle = (i / rays) * Math.PI * 2 + (rand() - 0.5) * 0.2;
    let x = cx;
    let y = cy;
    const pts: Array<[number, number]> = [[x, y]];
    const steps = 6 + Math.floor(rand() * 5);

    for (let s = 0; s < steps; s++) {
      const len = 36 + rand() * 68;
      angle += (rand() - 0.5) * 0.34;
      x += Math.cos(angle) * len;
      y += Math.sin(angle) * len;
      pts.push([x, y]);

      if (s === 0) rings[0].push([x, y]);
      if (s === 1) rings[1].push([x, y]);
      if (s === 3) rings[2].push([x, y]);

      if (s >= 1 && rand() > 0.55) {
        let ba = angle + (rand() > 0.5 ? 0.54 : -0.54);
        let bx = x;
        let by = y;
        const bPts: Array<[number, number]> = [[bx, by]];
        const bSteps = 2 + Math.floor(rand() * 3);
        for (let b = 0; b < bSteps; b++) {
          ba += (rand() - 0.5) * 0.35;
          const bl = 26 + rand() * 44;
          bx += Math.cos(ba) * bl;
          by += Math.sin(ba) * bl;
          bPts.push([bx, by]);
        }
        paths.push({ pts: bPts, lw: 1.1 + rand() * 1.1 });
      }
    }
    paths.push({ pts, lw: 2.5 + rand() * 2.5 });
  }

  rings.forEach((nodes, rIdx) => {
    for (let i = 0; i < nodes.length; i++) {
      if (rIdx === 2 && rand() > 0.62) continue;
      const a = nodes[i];
      const b = nodes[(i + 1) % nodes.length];
      paths.push({
        pts: [
          a,
          [(a[0] + b[0]) * 0.5 + (rand() - 0.5) * 14, (a[1] + b[1]) * 0.5 + (rand() - 0.5) * 14],
          b,
        ],
        lw: (1.9 - rIdx * 0.45) * (0.9 - rIdx * 0.2) + 0.6,
      });
    }
  });

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 暗い断面シャドウ
  ctx.strokeStyle = 'rgba(8, 24, 34, 0.58)';
  ctx.shadowBlur = 0;
  for (const p of paths) {
    ctx.lineWidth = p.lw + 2.4;
    ctx.beginPath();
    ctx.moveTo(p.pts[0][0] + 1.5, p.pts[0][1] + 2);
    for (let i = 1; i < p.pts.length; i++) ctx.lineTo(p.pts[i][0] + 1.5, p.pts[i][1] + 2);
    ctx.stroke();
  }

  // シアン屈折グロウ
  ctx.strokeStyle = 'rgba(165, 240, 255, 0.78)';
  ctx.shadowColor = 'rgba(145, 232, 255, 0.92)';
  ctx.shadowBlur = 7;
  for (const p of paths) {
    ctx.lineWidth = p.lw + 1.0;
    ctx.beginPath();
    ctx.moveTo(p.pts[0][0], p.pts[0][1]);
    for (let i = 1; i < p.pts.length; i++) ctx.lineTo(p.pts[i][0], p.pts[i][1]);
    ctx.stroke();
  }

  // 鋭い白コア
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.98)';
  ctx.shadowBlur = 2;
  for (const p of paths) {
    ctx.lineWidth = Math.max(0.9, p.lw * 0.72);
    ctx.beginPath();
    ctx.moveTo(p.pts[0][0], p.pts[0][1]);
    for (let i = 1; i < p.pts.length; i++) ctx.lineTo(p.pts[i][0], p.pts[i][1]);
    ctx.stroke();
  }

  ctx.shadowBlur = 0;
  const crush = ctx.createRadialGradient(cx, cy, 2, cx, cy, 38);
  crush.addColorStop(0.0, 'rgba(255, 255, 255, 0.96)');
  crush.addColorStop(0.32, 'rgba(220, 246, 255, 0.65)');
  crush.addColorStop(1.0, 'rgba(200, 238, 255, 0.0)');
  ctx.fillStyle = crush;
  ctx.beginPath();
  ctx.arc(cx, cy, 38, 0, Math.PI * 2);
  ctx.fill();

  return new THREE.CanvasTexture(canvas);
}

// ==========================================
// 造形ジオメトリビルダー群
// ==========================================

function createRockGeo(rx: number, ry: number, rz: number, seed: number): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 16, 12);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ridge =
      1 +
      0.16 * Math.sin(x * 3.1 + seed) * Math.cos(z * 2.7 - seed * 0.7) +
      0.1 * Math.cos(y * 4.8 + x * 2.4 + seed * 1.6) +
      0.05 * Math.sin(z * 6.2 + y * 3.5);
    const flatY = y < -0.1 ? y * 0.56 : y * 0.94;
    pos.setXYZ(i, x * rx * ridge, flatY * ry * ridge, z * rz * ridge);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function createDriftwoodBranch(
  pts: Array<[number, number, number]>,
  rStart: number,
  rEnd: number,
  tubularSegs: number,
  radialSegs: number,
  seed: number
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const geo = new THREE.TubeGeometry(curve, tubularSegs, 1.0, radialSegs, false);
  const pos = geo.attributes.position;
  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    const center = curve.getPointAt(t);
    const radius = THREE.MathUtils.lerp(rStart, rEnd, Math.pow(t, 0.85));
    for (let j = 0; j <= radialSegs; j++) {
      const idx = i * (radialSegs + 1) + j;
      const theta = (j / radialSegs) * Math.PI * 2;
      const knurl =
        1 + 0.16 * Math.sin(theta * 3 + t * 11 + seed) + 0.09 * Math.cos(theta * 5 - t * 16);
      pos.setXYZ(
        idx,
        center.x + (pos.getX(idx) - center.x) * radius * knurl,
        center.y + (pos.getY(idx) - center.y) * radius * knurl,
        center.z + (pos.getZ(idx) - center.z) * radius * knurl
      );
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function createCurvedBladeGeo(w: number, h: number, archZ: number): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(w, h, 2, 5);
  geo.translate(0, h * 0.5, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const t = y / h;
    const cup = -Math.abs(x / (w * 0.5)) * w * 0.18;
    pos.setXYZ(i, x, y, archZ * t * t + cup);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function createNormalizedFinGeo(shape: THREE.Shape): THREE.BufferGeometry {
  const geo = new THREE.ShapeGeometry(shape, 8);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    minX = Math.min(minX, pos.getX(i));
    maxX = Math.max(maxX, pos.getX(i));
    minY = Math.min(minY, pos.getY(i));
    maxY = Math.max(maxY, pos.getY(i));
  }
  const rx = Math.max(0.001, maxX - minX);
  const ry = Math.max(0.001, maxY - minY);
  for (let i = 0; i < pos.count; i++) {
    // 根元(maxX)→u=0, 先端(minX)→u=1
    uv.setXY(i, 1 - (pos.getX(i) - minX) / rx, (pos.getY(i) - minY) / ry);
  }
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** 魚メッシュ（不透明ボディ+3Dぎょろ目／半透明条線ヒレをそれぞれ1ジオメトリに統合） */
function createFishGeometries(): {
  bodyBase: THREE.BufferGeometry;
  finBase: THREE.BufferGeometry;
} {
  // --- ボディ（+X=鼻先, +Y=上, +Z=右） ---
  const body = new THREE.SphereGeometry(0.064, 18, 12);
  const bPos = body.attributes.position;
  for (let i = 0; i < bPos.count; i++) {
    const x = bPos.getX(i) * 1.62;
    let y = bPos.getY(i) * 0.92;
    let z = bPos.getZ(i) * 0.5;
    const nx = x / (0.064 * 1.62);
    if (nx < -0.25) {
      const t = Math.min(1, (-0.25 - nx) / 0.75);
      y *= THREE.MathUtils.lerp(1.0, 0.42, Math.pow(t, 1.1));
      z *= THREE.MathUtils.lerp(1.0, 0.45, Math.pow(t, 1.05));
    } else if (nx > 0.38) {
      const t = Math.min(1, (nx - 0.38) / 0.62);
      y *= THREE.MathUtils.lerp(1.0, 0.6, Math.pow(t, 1.2));
      z *= THREE.MathUtils.lerp(1.0, 0.72, Math.pow(t, 1.12));
    }
    if (y > 0) y += 0.0065 * Math.max(0, 1 - nx * nx * 1.35);
    bPos.setXYZ(i, x, y, z);
  }
  bPos.needsUpdate = true;
  body.computeVertexNormals();
  attachConstAttr(body, 'aPart', [0]);
  attachConstAttr(body, 'aEyeLocal', [0, 0, 0]);

  // 3Dぎょろ目（aEyeLocalに球中心からの単位ベクトルを焼いてシェーダーでくっきり虹彩・瞳・ハイライト描画）
  const makeEyeGeo = (side: number, partId: number) => {
    const e = new THREE.SphereGeometry(0.0155, 12, 8);
    const ep = e.attributes.position;
    const eyeLocal = new Float32Array(ep.count * 3);
    for (let i = 0; i < ep.count; i++) {
      const ex = ep.getX(i);
      const ey = ep.getY(i);
      const ez = ep.getZ(i);
      const len = Math.max(0.0001, Math.hypot(ex, ey, ez));
      eyeLocal[i * 3] = ex / len;
      eyeLocal[i * 3 + 1] = ey / len;
      eyeLocal[i * 3 + 2] = ez / len;
      ep.setXYZ(i, ex + 0.056, ey + 0.014, ez + side * 0.0215);
    }
    ep.needsUpdate = true;
    e.computeVertexNormals();
    e.setAttribute('aEyeLocal', new THREE.BufferAttribute(eyeLocal, 3));
    attachConstAttr(e, 'aPart', [partId]);
    return e;
  };

  const bodyBase = mergeGeometries([body, makeEyeGeo(1, 4), makeEyeGeo(-1, 5)], [
    { name: 'aPart', itemSize: 1 },
    { name: 'aEyeLocal', itemSize: 3 },
  ]);

  // --- 半透明ヒレ群（尾・背・尻・左右胸びれ） ---
  const tailShape = new THREE.Shape();
  tailShape.moveTo(0, 0.016);
  tailShape.quadraticCurveTo(-0.048, 0.05, -0.104, 0.072);
  tailShape.quadraticCurveTo(-0.07, 0, -0.104, -0.072);
  tailShape.quadraticCurveTo(-0.048, -0.05, 0, -0.016);
  tailShape.closePath();
  const tail = createNormalizedFinGeo(tailShape);
  tail.translate(-0.088, 0, 0);
  attachConstAttr(tail, 'aPart', [1]);

  const dorsalShape = new THREE.Shape();
  dorsalShape.moveTo(0.036, 0);
  dorsalShape.quadraticCurveTo(0.006, 0.06, -0.058, 0.038);
  dorsalShape.lineTo(-0.054, 0);
  dorsalShape.closePath();
  const dorsal = createNormalizedFinGeo(dorsalShape);
  dorsal.translate(0.002, 0.045, 0);
  attachConstAttr(dorsal, 'aPart', [1]);

  const ventral = createNormalizedFinGeo(dorsalShape);
  ventral.scale(0.62, -0.58, 1);
  ventral.translate(-0.016, -0.036, 0);
  attachConstAttr(ventral, 'aPart', [1]);

  const pecShape = new THREE.Shape();
  pecShape.moveTo(0, 0.008);
  pecShape.quadraticCurveTo(-0.028, 0.024, -0.056, -0.012);
  pecShape.quadraticCurveTo(-0.022, -0.018, 0, -0.006);
  pecShape.closePath();

  const pecR = createNormalizedFinGeo(pecShape);
  pecR.rotateY(-0.38);
  pecR.translate(0.022, -0.014, 0.026);
  attachConstAttr(pecR, 'aPart', [2]);

  const pecL = createNormalizedFinGeo(pecShape);
  pecL.rotateY(0.38);
  pecL.translate(0.022, -0.014, -0.026);
  attachConstAttr(pecL, 'aPart', [3]);

  const finBase = mergeGeometries([tail, dorsal, ventral, pecR, pecL], [
    { name: 'aPart', itemSize: 1 },
  ]);

  return { bodyBase, finBase };
}

// ==========================================
// 魚シェーダー共通頂点変換 GLSL（ボディとヒレを完全同期）
// ==========================================
const FISH_VERTEX_TRANSFORM = /* glsl */ `
  attribute vec4 aOrbit;   // x: angle0, y: speed, z: rx, w: rz
  attribute vec4 aMeta;    // x: baseHeight, y: phase, z: zOffset, w: scale
  attribute float aSpecies;
  attribute float aPart;   // 0: body, 1: spine fins, 2: pecR, 3: pecL, 4: eyeR, 5: eyeL

  uniform float uSwimPhase;
  uniform float uSwimWavePhase;
  uniform float uElapsed;
  uniform float uGather;
  uniform float uAnticipation;
  uniform float uEyePop;
  uniform float uWaterSurfaceY;
  uniform float uMaxX;
  uniform float uMaxZ;

  varying vec2 vUv;
  varying float vSpecies;
  varying float vPart;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  // 水槽の中の座標（霧の計算用）。vWorldPos は水槽を部屋に置いた位置・向き（modelMatrix）を掛けた値
  varying vec3 vLocalPos;

  float approxFloorY(float x, float z) {
    float backSlope = ((0.475 - z) / 0.95) * 0.12;
    float edgeMound = pow(abs(x) / 1.2, 1.9) * 0.075;
    float sand = clamp(0.2 + backSlope + edgeMound, 0.18, 0.39);
    // 主要な左右の岩盛り上がり上を避けて泳がせる
    float r1 = exp(-((x + 0.68) * (x + 0.68) / 0.14 + (z + 0.18) * (z + 0.18) / 0.09)) * 0.32;
    float r2 = exp(-((x - 0.66) * (x - 0.66) / 0.11 + (z + 0.22) * (z + 0.22) / 0.08)) * 0.24;
    return max(sand, sand + max(r1, r2));
  }

  vec3 computeOrbitPos(float ang) {
    float rx = min(mix(aOrbit.z, 0.25, uGather), uMaxX);
    float rz = min(mix(aOrbit.w, 0.13, uGather), uMaxZ);
    float zCenter = aMeta.z * (1.0 - uGather) + uGather * 0.24;
    float nx = clamp(cos(ang) * rx, -uMaxX, uMaxX);
    float nz = clamp(sin(ang) * rz + zCenter, -uMaxZ, uMaxZ);
    float panicY = uGather * sin(uElapsed * 17.5 + aMeta.y) * 0.13;
    float rawY = aMeta.x + sin(uElapsed * (1.6 + fract(aMeta.y) * 0.9) + aMeta.y) * 0.042 + panicY;
    float floorY = approxFloorY(nx, nz) + 0.085;
    float ny = clamp(rawY, floorY, uWaterSurfaceY - 0.11);
    return vec3(nx, ny, nz);
  }
`;

export function createTankExhibit(options: TankOptions = {}): TankExhibit {
  const rand = options.random ?? createSeededRandom(202612);
  const group = new THREE.Group();
  group.name = 'exhibit-tank';

  const contentRoot = new THREE.Group();
  group.add(contentRoot);

  const disposables: Array<{ dispose: () => void }> = [];
  const track: TrackFn = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const width = 2.4;
  const height = 1.45;
  const depth = 0.95;
  const GLASS_CENTER_Y = height * 0.5 + 0.12;
  const WATER_SURFACE_Y = height + 0.04;

  const crackUvX = 0.52;
  const crackUvYFromTop = 0.48;
  const impactUv = new THREE.Vector2(crackUvX, 1.0 - crackUvYFromTop);
  const impactX = (crackUvX - 0.5) * width;
  const impactY = GLASS_CENTER_Y + (0.5 - crackUvYFromTop) * height;
  const impactLocal = new THREE.Vector3(impactX, impactY - GLASS_CENTER_Y, depth * 0.5);

  const getSandY = (x: number, z: number): number => {
    const backSlope = ((depth * 0.5 - z) / depth) * 0.12;
    const edgeMound = Math.pow(Math.abs(x) / (width * 0.5), 1.9) * 0.075;
    const ripple =
      Math.sin(x * 4.4 + z * 2.2) * 0.015 + Math.cos(x * 8.2 - z * 5.1) * 0.007;
    const frontDip =
      -Math.exp(-Math.pow((x - 0.12) / 0.55, 2) - Math.pow((z - 0.22) / 0.26, 2)) * 0.032;
    return THREE.MathUtils.clamp(0.2 + backSlope + edgeMound + ripple + frontDip, 0.18, 0.4);
  };

  // 共有テクスチャ（省VRAM）
  const causticsTex = track(createCausticsTexture(rand));

  // --- 1. 金属フレーム・金具・ボルト（1ドローコール） + シリコーン＆チューブ（1） + 銘板（1） + LED（1） ---
  const metalChunks: THREE.BufferGeometry[] = [];
  const addMetalBox = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z);
    metalChunks.push(g);
  };
  addMetalBox(width + 0.14, 0.12, depth + 0.14, 0, 0.06, 0);
  addMetalBox(width + 0.14, 0.12, depth + 0.14, 0, height + 0.18, 0);
  addMetalBox(width + 0.06, 0.022, depth + 0.06, 0, 0.131, 0);
  addMetalBox(width + 0.06, 0.022, depth + 0.06, 0, height + 0.109, 0);

  const siliconeChunks: THREE.BufferGeometry[] = [];
  const corners: Array<[number, number]> = [
    [-width / 2 - 0.02, -depth / 2 - 0.02],
    [width / 2 + 0.02, -depth / 2 - 0.02],
    [-width / 2 - 0.02, depth / 2 + 0.02],
    [width / 2 + 0.02, depth / 2 + 0.02],
  ];
  for (const [cx, cz] of corners) {
    addMetalBox(0.056, height + 0.04, 0.056, cx, GLASS_CENTER_Y, cz);
    addMetalBox(0.082, 0.066, 0.082, cx, 0.155, cz);
    addMetalBox(0.082, 0.066, 0.082, cx, height + 0.085, cz);
    if (cz > 0) {
      for (const by of [0.155, height + 0.085]) {
        const bolt = new THREE.CylinderGeometry(0.009, 0.009, 0.012, 8);
        bolt.rotateX(Math.PI / 2);
        bolt.translate(cx, by, cz + 0.044);
        metalChunks.push(bolt);
      }
    }
    const seam = new THREE.BoxGeometry(0.017, height - 0.02, 0.017);
    seam.translate(
      Math.sign(cx) * (width / 2 - 0.01),
      GLASS_CENTER_Y,
      Math.sign(cz) * (depth / 2 - 0.01)
    );
    siliconeChunks.push(seam);
  }

  const metalTex = track(createBrushedMetalTexture(rand));
  const frameMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: metalTex,
      roughness: 0.4,
      metalness: 0.78,
    })
  );
  contentRoot.add(new THREE.Mesh(track(mergeGeometries(metalChunks)), frameMat));

  const stoneX = 0.76;
  const stoneZ = -0.25;
  const stoneGroundY = getSandY(stoneX, stoneZ);
  const airTube = new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(stoneX + 0.11, stoneGroundY + 0.024, stoneZ),
      new THREE.Vector3(width / 2 - 0.14, stoneGroundY + 0.06, -depth / 2 + 0.08),
      new THREE.Vector3(width / 2 - 0.08, height * 0.65, -depth / 2 + 0.04),
      new THREE.Vector3(width / 2 - 0.07, height + 0.1, -depth / 2 + 0.04),
    ]),
    16,
    0.01,
    7,
    false
  );
  siliconeChunks.push(airTube);
  const siliconeMat = track(
    new THREE.MeshStandardMaterial({ color: 0x0d1216, roughness: 0.62, metalness: 0.06 })
  );
  contentRoot.add(new THREE.Mesh(track(mergeGeometries(siliconeChunks)), siliconeMat));

  // LEDバー＆非常赤灯（1ドローコール：aKind 0=昼光LED, 1=赤非常灯）
  const ledMain = new THREE.BoxGeometry(width - 0.36, 0.018, 0.11);
  ledMain.translate(0, height + 0.112, 0.02);
  attachConstAttr(ledMain, 'aKind', [0]);
  const alarmL = new THREE.BoxGeometry(0.24, 0.02, 0.042);
  alarmL.translate(-width * 0.38, height + 0.11, depth * 0.5 - 0.06);
  attachConstAttr(alarmL, 'aKind', [1]);
  const alarmR = new THREE.BoxGeometry(0.24, 0.02, 0.042);
  alarmR.translate(width * 0.38, height + 0.11, depth * 0.5 - 0.06);
  attachConstAttr(alarmR, 'aKind', [1]);

  const ledMat = track(
    new THREE.ShaderMaterial({
      uniforms: {
        uAlarm: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute float aKind;
        varying float vKind;
        void main() {
          vKind = aKind;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uAlarm;
        varying float vKind;
        void main() {
          vec3 col = vKind < 0.5
            ? mix(vec3(0.84, 0.98, 1.0), vec3(1.0, 0.32, 0.2), uAlarm * 0.85)
            : mix(vec3(0.16, 0.03, 0.03), vec3(1.0, 0.14, 0.06), uAlarm);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
  );
  contentRoot.add(
    new THREE.Mesh(
      track(mergeGeometries([ledMain, alarmL, alarmR], [{ name: 'aKind', itemSize: 1 }])),
      ledMat
    )
  );

  // 銘板（1ドローコール）
  const plaqueTex = track(createPlaqueTexture());
  const plaqueMat = track(
    new THREE.MeshStandardMaterial({ map: plaqueTex, roughness: 0.4, metalness: 0.62 })
  );
  const plaque = new THREE.Mesh(track(new THREE.BoxGeometry(0.46, 0.095, 0.016)), plaqueMat);
  plaque.position.set(0.76, 0.06, depth / 2 + 0.072);
  contentRoot.add(plaque);

  // --- 2. 背面パネル（1ドローコール：遠景＋LED光溜まり＋シマー＋警告カラー） ---
  const backdropTex = track(createBackdropTexture(rand));
  const backdropMat = track(
    new THREE.ShaderMaterial({
      uniforms: {
        uTex: { value: backdropTex },
        uTime: { value: 0 },
        uAlarm: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uTex;
        uniform float uTime;
        uniform float uAlarm;
        varying vec2 vUv;
        void main() {
          vec3 col = texture2D(uTex, vUv).rgb;
          float topDist = length(vec2((vUv.x - 0.5) * 1.1, (1.0 - vUv.y) * 1.45));
          float dome = exp(-topDist * topDist * 2.1);
          float shimmer = 0.035 * sin(vUv.x * 16.0 + uTime * 1.2) * smoothstep(0.35, 1.0, vUv.y);
          col += vec3(0.24, 0.62, 0.78) * dome * 0.55 + vec3(0.2, 0.6, 0.8) * shimmer;

          // 警告時は深紅の非常照明ムードへ
          vec3 alarmCol = vec3(dot(col, vec3(0.35, 0.5, 0.15))) * vec3(1.55, 0.25, 0.18) + vec3(0.18, 0.02, 0.02) * dome;
          col = mix(col, alarmCol, uAlarm * 0.78);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
  );
  const backdrop = new THREE.Mesh(
    track(new THREE.PlaneGeometry(width - 0.02, height - 0.01)),
    backdropMat
  );
  backdrop.position.set(0, GLASS_CENTER_Y, -depth / 2 + 0.012);
  contentRoot.add(backdrop);

  // --- 3. 起伏のある底砂（1ドローコール：手前断面層＋岩の接触AO影＋コースティクス直投影） ---
  const sandRaw = new THREE.BoxGeometry(width - 0.032, 0.12, depth - 0.032, 32, 2, 16);
  const sandGeo = track(sandRaw.toNonIndexed());
  sandRaw.dispose();
  const sPos = sandGeo.attributes.position;
  for (let i = 0; i < sPos.count; i++) {
    const sx = sPos.getX(i);
    const sy = sPos.getY(i);
    const sz = sPos.getZ(i);
    if (sy > 0.05) {
      sPos.setY(i, getSandY(sx, sz));
    } else if (sy < -0.05) {
      sPos.setY(i, 0.12);
    } else {
      sPos.setY(i, THREE.MathUtils.lerp(0.12, getSandY(sx, sz), 0.5));
    }
  }
  sPos.needsUpdate = true;
  sandGeo.computeVertexNormals();

  const sandTex = track(createSandTexture(rand));
  const sandMat = track(
    new THREE.ShaderMaterial({
      uniforms: {
        uSandTex: { value: sandTex },
        uCaustics: { value: causticsTex },
        uWaterPhase: { value: 0 },
        uAlarm: { value: 0 },
        uDepth: { value: depth },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        varying vec3 vLocalPos;
        varying vec3 vNormalW;
        varying vec3 vLocalN;
        void main() {
          vLocalPos = position;
          vLocalN = normal;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vNormalW = normalize((modelMatrix * vec4(normal, 0.0)).xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uSandTex;
        uniform sampler2D uCaustics;
        uniform float uWaterPhase;
        uniform float uAlarm;
        uniform float uDepth;
        varying vec3 vWorldPos;
        varying vec3 vLocalPos;
        varying vec3 vNormalW;
        varying vec3 vLocalN;

        void main() {
          if (vLocalN.y > 0.35) {
            // 上面：粒状砂＋LEDライティング＋岩下コンタクトAO＋2層コースティクス
            vec2 suv = vLocalPos.xz * 0.95 + 0.5;
            vec3 col = texture2D(uSandTex, suv).rgb;

            vec3 lightDir = normalize(vec3(0.08, 1.0, 0.18));
            float diff = 0.42 + 0.65 * max(dot(normalize(vNormalW), lightDir), 0.0);
            float centerBoost = 0.72 + 0.38 * exp(-dot(vLocalPos.xz, vLocalPos.xz) * 0.65);

            // 岩＆ガラス縁のソフト接触AO（シャドウマップ無しで接地感を出す）
            float aoL = 1.0 - 0.52 * exp(-(((vLocalPos.x + 0.68) * (vLocalPos.x + 0.68)) / 0.15 + ((vLocalPos.z + 0.18) * (vLocalPos.z + 0.18)) / 0.09));
            float aoR = 1.0 - 0.45 * exp(-(((vLocalPos.x - 0.64) * (vLocalPos.x - 0.64)) / 0.12 + ((vLocalPos.z + 0.21) * (vLocalPos.z + 0.21)) / 0.08));
            float edgeAO = 1.0 - 0.24 * smoothstep(0.95, 1.2, abs(vLocalPos.x)) - 0.2 * smoothstep(0.32, 0.47, abs(vLocalPos.z));

            col *= diff * centerBoost * min(aoL, aoR) * edgeAO;

            // 2層スクロールコースティクス
            float c1 = texture2D(uCaustics, vLocalPos.xz * 1.15 + vec2(uWaterPhase * 0.048, sin(uWaterPhase * 0.3) * 0.06)).r;
            float c2 = texture2D(uCaustics, vLocalPos.xz * 0.85 + vec2(-uWaterPhase * 0.036, uWaterPhase * 0.028)).r;
            float caust = clamp(c1 * 0.7 + c2 * 0.55, 0.0, 1.2);
            vec3 caustCol = mix(vec3(0.45, 0.88, 1.0), vec3(1.0, 0.28, 0.18), uAlarm * 0.8);
            col += caustCol * caust * 0.32 * min(aoL, aoR);

            // 奥の水中フォグ
            float fog = smoothstep(0.0, 1.0, (uDepth * 0.5 - vLocalPos.z) / uDepth) * 0.36;
            vec3 fogCol = mix(vec3(0.05, 0.24, 0.36), vec3(0.22, 0.04, 0.04), uAlarm * 0.72);
            col = mix(col, fogCol, fog);
            col = mix(col, col * vec3(1.25, 0.48, 0.4), uAlarm * 0.55);

            gl_FragColor = vec4(col, 1.0);
          } else {
            // 手前・左右ガラスから見える底砂の層状断面
            float hNorm = clamp((vLocalPos.y - 0.12) / 0.24, 0.0, 1.0);
            vec2 fuv = vec2(vLocalPos.x * 1.2 + vLocalPos.z * 1.2, vLocalPos.y * 3.8);
            vec3 grain = texture2D(uSandTex, fuv).rgb;
            float strata = 0.88 + 0.12 * sin(vLocalPos.y * 65.0 + vLocalPos.x * 4.0);
            vec3 col = grain * mix(0.36, 0.78, pow(hNorm, 0.65)) * strata;
            col = mix(col, col * vec3(1.2, 0.52, 0.44), uAlarm * 0.45);
            gl_FragColor = vec4(col, 1.0);
          }
        }
      `,
    })
  );
  contentRoot.add(new THREE.Mesh(sandGeo, sandMat));

  // --- 4. アクアスケープ：川石＋小石68個（1ドローコール） / 流木＋エアストーン（1ドローコール） ---
  const rockTex = track(createRockTexture(rand));
  const rockChunks: THREE.BufferGeometry[] = [];
  const rockConfigs: Array<{
    x: number; z: number; rx: number; ry: number; rz: number; ryRot: number; seed: number;
  }> = [
    { x: -0.72, z: -0.18, rx: 0.28, ry: 0.29, rz: 0.2, ryRot: 0.3, seed: 1.4 },
    { x: -0.44, z: -0.24, rx: 0.18, ry: 0.18, rz: 0.14, ryRot: 1.1, seed: 2.7 },
    { x: -0.88, z: 0.06, rx: 0.14, ry: 0.1, rz: 0.11, ryRot: -0.6, seed: 3.9 },
    { x: 0.66, z: -0.22, rx: 0.24, ry: 0.22, rz: 0.17, ryRot: -0.4, seed: 5.2 },
    { x: 0.42, z: -0.18, rx: 0.15, ry: 0.12, rz: 0.12, ryRot: 0.8, seed: 6.8 },
    { x: 0.08, z: -0.26, rx: 0.13, ry: 0.09, rz: 0.1, ryRot: 0.2, seed: 8.1 },
    { x: -0.28, z: -0.02, rx: 0.09, ry: 0.065, rz: 0.075, ryRot: 0.6, seed: 4.5 },
  ];
  for (const rc of rockConfigs) {
    const rg = createRockGeo(rc.rx, rc.ry, rc.rz, rc.seed);
    rg.rotateY(rc.ryRot);
    rg.translate(rc.x, getSandY(rc.x, rc.z) + rc.ry * 0.32, rc.z);
    attachConstAttr(rg, 'aMatType', [0]);
    attachConstAttr(rg, 'aSeed', [rc.seed]);
    rockChunks.push(rg);
  }

  // 小石68個（岩の周辺と谷の縁に自然に集中配置）
  const pebbleBase = createRockGeo(0.032, 0.018, 0.026, 9.4);
  for (let i = 0; i < 68; i++) {
    const cluster = i < 24 ? -0.62 : i < 42 ? 0.56 : 0;
    const spreadX = cluster === 0 ? (width - 0.26) : 0.72;
    const px = THREE.MathUtils.clamp(cluster + (rand() - 0.5) * spreadX, -width / 2 + 0.12, width / 2 - 0.12);
    const pz = (rand() - 0.5) * (depth - 0.22);
    const ps = 0.5 + rand() * 1.15;
    const pg = pebbleBase.clone();
    pg.scale(ps * (0.85 + rand() * 0.45), ps * (0.7 + rand() * 0.4), ps * (0.85 + rand() * 0.4));
    pg.rotateY(rand() * Math.PI * 2);
    pg.translate(px, getSandY(px, pz) + 0.004 * ps, pz);
    attachConstAttr(pg, 'aMatType', [1]);
    attachConstAttr(pg, 'aSeed', [rand()]);
    rockChunks.push(pg);
  }
  pebbleBase.dispose();

  const rockMat = track(
    new THREE.ShaderMaterial({
      uniforms: {
        uTex: { value: rockTex },
        uCaustics: { value: causticsTex },
        uWaterPhase: { value: 0 },
        uAlarm: { value: 0 },
        uDepth: { value: depth },
      },
      vertexShader: /* glsl */ `
        attribute float aMatType;
        attribute float aSeed;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vLocalPos;
        varying vec3 vWorldNormal;
        varying float vMatType;
        varying float vSeed;
        void main() {
          vUv = uv;
          vMatType = aMatType;
          vSeed = aSeed;
          vLocalPos = position;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize((modelMatrix * vec4(normal, 0.0)).xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uTex;
        uniform sampler2D uCaustics;
        uniform float uWaterPhase;
        uniform float uAlarm;
        uniform float uDepth;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vLocalPos;
        varying vec3 vWorldNormal;
        varying float vMatType;
        varying float vSeed;
        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 tex = texture2D(uTex, vUv * (vMatType < 0.5 ? 2.1 : 1.0)).rgb;
          vec3 baseCol = vMatType < 0.5
            ? tex
            : mix(vec3(0.32, 0.31, 0.28), vec3(0.66, 0.62, 0.54), vSeed) * (0.78 + 0.35 * tex.r);

          // 大きな岩の上面に自然なビロード苔
          if (vMatType < 0.5) {
            float mossNoise = sin(vLocalPos.x * 16.0 + vSeed) * cos(vLocalPos.z * 14.0) * 0.14;
            float moss = smoothstep(0.42, 0.82, N.y + mossNoise);
            baseCol = mix(baseCol, vec3(0.16, 0.34, 0.14), moss * 0.72);
          }

          vec3 L = normalize(vec3(0.12, 1.0, 0.22));
          float diff = 0.26 + 0.78 * max(dot(N, L), 0.0);
          vec3 V = normalize(cameraPosition - vWorldPos);
          vec3 H = normalize(L + V);
          float spec = pow(max(dot(N, H), 0.0), 22.0) * 0.18;
          vec3 col = baseCol * diff + vec3(0.55, 0.85, 0.96) * spec;

          // 上面に落ちるコースティクス
          float c1 = texture2D(uCaustics, vLocalPos.xz * 1.15 + vec2(uWaterPhase * 0.048, sin(uWaterPhase * 0.3) * 0.06)).r;
          vec3 caustCol = mix(vec3(0.48, 0.9, 1.0), vec3(1.0, 0.28, 0.18), uAlarm * 0.8);
          col += caustCol * c1 * max(N.y, 0.0) * 0.3;

          float fog = smoothstep(0.0, 1.0, (uDepth * 0.5 - vLocalPos.z) / uDepth) * 0.34;
          vec3 fogCol = mix(vec3(0.05, 0.24, 0.36), vec3(0.22, 0.04, 0.04), uAlarm * 0.72);
          col = mix(col, fogCol, fog);
          col = mix(col, col * vec3(1.25, 0.45, 0.38), uAlarm * 0.55);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
  );
  contentRoot.add(
    new THREE.Mesh(
      track(
        mergeGeometries(rockChunks, [
          { name: 'aMatType', itemSize: 1 },
          { name: 'aSeed', itemSize: 1 },
        ])
      ),
      rockMat
    )
  );

  // 流木（5本の枝が自然に絡む）＋セラミックエアストーン（1ドローコール）
  const woodTex = track(createWoodTexture(rand));
  const woodChunks: THREE.BufferGeometry[] = [];
  const branches: Array<[Array<[number, number, number]>, number, number, number, number, number]> = [
    [
      [[-0.96, getSandY(-0.96, -0.16) - 0.01, -0.16], [-0.64, 0.52, -0.1], [-0.22, 0.74, -0.14], [0.22, 0.88, -0.18]],
      0.074, 0.016, 20, 9, 1.2,
    ],
    [[[-0.56, 0.56, -0.1], [-0.44, 0.84, 0.03], [-0.35, 1.06, -0.04]], 0.036, 0.009, 12, 7, 4.3],
    [[[-0.18, 0.76, -0.15], [-0.06, 0.96, -0.05], [0.02, 1.08, -0.1]], 0.025, 0.007, 10, 7, 6.1],
    [[[-0.78, 0.44, -0.12], [-0.88, 0.62, -0.22], [-0.94, 0.78, -0.26]], 0.028, 0.008, 10, 7, 2.8],
    [[[-0.68, 0.48, -0.08], [-0.54, 0.34, 0.04], [-0.46, getSandY(-0.46, 0.04) - 0.02, 0.06]], 0.032, 0.014, 10, 7, 7.4],
  ];
  for (const [pts, r0, r1, tSeg, rSeg, seed] of branches) {
    const wg = createDriftwoodBranch(pts, r0, r1, tSeg, rSeg, seed);
    attachConstAttr(wg, 'aMatType', [0]);
    woodChunks.push(wg);
  }
  const stoneGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.22, 12);
  stoneGeo.rotateZ(Math.PI / 2);
  stoneGeo.translate(stoneX, stoneGroundY + 0.022, stoneZ);
  attachConstAttr(stoneGeo, 'aMatType', [1]);
  woodChunks.push(stoneGeo);

  const woodMat = track(
    new THREE.ShaderMaterial({
      uniforms: {
        uTex: { value: woodTex },
        uCaustics: { value: causticsTex },
        uWaterPhase: { value: 0 },
        uAlarm: { value: 0 },
        uDepth: { value: depth },
      },
      vertexShader: /* glsl */ `
        attribute float aMatType;
        varying vec2 vUv;
        varying vec3 vLocalPos;
        varying vec3 vWorldNormal;
        varying float vMatType;
        void main() {
          vUv = uv;
          vMatType = aMatType;
          vLocalPos = position;
          vWorldNormal = normalize((modelMatrix * vec4(normal, 0.0)).xyz);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uTex;
        uniform sampler2D uCaustics;
        uniform float uWaterPhase;
        uniform float uAlarm;
        uniform float uDepth;
        varying vec2 vUv;
        varying vec3 vLocalPos;
        varying vec3 vWorldNormal;
        varying float vMatType;
        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 baseCol = vMatType < 0.5
            ? texture2D(uTex, vUv * vec2(2.2, 1.0)).rgb
            : vec3(0.46, 0.72, 0.78) * (0.85 + 0.15 * sin(vLocalPos.x * 160.0));
          float diff = 0.25 + 0.78 * max(dot(N, normalize(vec3(0.1, 1.0, 0.2))), 0.0);
          vec3 col = baseCol * diff;

          float c1 = texture2D(uCaustics, vLocalPos.xz * 1.15 + vec2(uWaterPhase * 0.048, 0.0)).r;
          vec3 caustCol = mix(vec3(0.48, 0.9, 1.0), vec3(1.0, 0.28, 0.18), uAlarm * 0.8);
          col += caustCol * c1 * max(N.y, 0.0) * 0.26;

          float fog = smoothstep(0.0, 1.0, (uDepth * 0.5 - vLocalPos.z) / uDepth) * 0.34;
          vec3 fogCol = mix(vec3(0.05, 0.24, 0.36), vec3(0.22, 0.04, 0.04), uAlarm * 0.72);
          col = mix(col, fogCol, fog);
          col = mix(col, col * vec3(1.25, 0.45, 0.38), uAlarm * 0.55);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
  );
  contentRoot.add(
    new THREE.Mesh(
      track(mergeGeometries(woodChunks, [{ name: 'aMatType', itemSize: 1 }])),
      woodMat
    )
  );

  // --- 5. 水草約165枚（1ドローコール：GPU2次高調波しなり＋透過サブサーフェス光） ---
  const leafChunks: THREE.BufferGeometry[] = [];
  const ribbonBase = createCurvedBladeGeo(0.088, 0.9, 0.12);
  const broadBase = createCurvedBladeGeo(0.12, 0.25, 0.045);
  const rosetteBase = createCurvedBladeGeo(0.125, 0.21, 0.068);
  const pearlingPoints: Array<[number, number, number]> = [];

  const pushBlade = (
    base: THREE.BufferGeometry,
    panelIdx: number,
    mat4: THREE.Matrix4,
    phase: number,
    stiffness: number,
    tint: number,
    hRef: number,
    yBase: number
  ) => {
    const g = base.clone();
    remapUvRect(g, panelIdx / 3 + 0.008, (panelIdx + 1) / 3 - 0.008, 0.01, 0.99);
    g.applyMatrix4(mat4);
    const count = g.attributes.position.count;
    const sway = new Float32Array(count * 3);
    const pos = g.attributes.position;
    for (let i = 0; i < count; i++) {
      const t = THREE.MathUtils.clamp((pos.getY(i) - yBase) / Math.max(0.05, hRef), 0, 1);
      sway[i * 3] = t;
      sway[i * 3 + 1] = phase;
      sway[i * 3 + 2] = stiffness;
    }
    g.setAttribute('aSway', new THREE.BufferAttribute(sway, 3));
    attachConstAttr(g, 'aTint', [tint]);
    leafChunks.push(g);
  };

  const mTmp = new THREE.Matrix4();
  const qTmp = new THREE.Quaternion();
  const eTmp = new THREE.Euler();
  const vTmp = new THREE.Vector3();
  const sTmp = new THREE.Vector3();

  // 後景のリボン草（Vallisneria）
  for (const [tx, tz, count, hScale] of [
    [-0.96, -0.32, 9, 1.05],
    [-0.24, -0.34, 11, 0.98],
    [0.28, -0.33, 9, 0.95],
    [0.92, -0.32, 9, 1.02],
  ] as Array<[number, number, number, number]>) {
    const gy = getSandY(tx, tz) - 0.025;
    pearlingPoints.push([tx, gy + 0.52 * hScale, tz]);
    for (let i = 0; i < count; i++) {
      const scY = hScale * (0.68 + rand() * 0.44);
      eTmp.set(0, (rand() - 0.5) * 1.3, (rand() - 0.5) * 0.22);
      qTmp.setFromEuler(eTmp);
      vTmp.set(tx + (rand() - 0.5) * 0.18, gy, tz + (rand() - 0.5) * 0.1);
      sTmp.set(0.85 + rand() * 0.35, scY, 1);
      mTmp.compose(vTmp, qTmp, sTmp);
      pushBlade(ribbonBase, 0, mTmp, rand() * Math.PI * 2, 1.15, 0.85 + rand() * 0.3, 0.9 * scY, gy);
    }
  }

  // 中景の有茎草（葉付きブッシュ）
  for (const [cx, cz, stemH] of [
    [-0.58, -0.08, 0.62],
    [0.54, -0.06, 0.56],
    [0.86, 0.02, 0.48],
    [-0.08, -0.18, 0.5],
  ] as Array<[number, number, number]>) {
    const gy = getSandY(cx, cz) - 0.02;
    const ph = rand() * Math.PI * 2;
    pearlingPoints.push([cx, gy + stemH * 0.72, cz]);
    for (let li = 0; li < 12; li++) {
      const tH = 0.1 + (li / 12) * 0.86;
      const ly = gy + tH * stemH;
      const sc = 0.7 + (1 - Math.abs(tH - 0.5)) * 0.48;
      eTmp.set(0.55 + rand() * 0.24, li * 2.1 + rand() * 0.4, 0);
      qTmp.setFromEuler(eTmp);
      vTmp.set(cx + (rand() - 0.5) * 0.04, ly, cz + (rand() - 0.5) * 0.04);
      sTmp.set(sc, sc, sc);
      mTmp.compose(vTmp, qTmp, sTmp);
      pushBlade(broadBase, 1, mTmp, ph, 0.75, 0.88 + rand() * 0.28, stemH, gy);
    }
  }

  // 岩周り＋流木の枝に活着したアヌビアス・ロゼット草
  const rosetteSpots: Array<[number, number, number, number]> = [
    [-0.56, getSandY(-0.56, 0.02) - 0.015, 0.02, 0.88],
    [-0.84, getSandY(-0.84, -0.02) - 0.015, -0.02, 0.74],
    [0.34, getSandY(0.34, -0.04) - 0.015, -0.04, 0.82],
    [0.68, getSandY(0.68, -0.08) - 0.015, -0.08, 0.76],
    [0.02, getSandY(0.02, -0.1) - 0.015, -0.1, 0.7],
    // 流木上の活着アヌビアス
    [-0.58, 0.56, -0.09, 0.62],
    [-0.2, 0.72, -0.13, 0.54],
  ];
  for (const [rx, ry, rz, sc] of rosetteSpots) {
    const ph = rand() * Math.PI * 2;
    for (let k = 0; k < 7; k++) {
      eTmp.set(0.68 + rand() * 0.28, (k / 7) * Math.PI * 2 + rand() * 0.35, 0);
      qTmp.setFromEuler(eTmp);
      vTmp.set(rx, ry, rz);
      sTmp.set(sc, sc, sc);
      mTmp.compose(vTmp, qTmp, sTmp);
      pushBlade(rosetteBase, 2, mTmp, ph, 0.38, 0.82 + rand() * 0.26, 0.25 * sc, ry);
    }
  }
  ribbonBase.dispose();
  broadBase.dispose();
  rosetteBase.dispose();

  const leafAtlas = track(createLeafAtlasTexture());
  const plantMat = track(
    new THREE.ShaderMaterial({
      uniforms: {
        uAtlas: { value: leafAtlas },
        uPlantPhase: { value: 0 },
        uGather: { value: 0 },
        uAlarm: { value: 0 },
        uDepth: { value: depth },
      },
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec3 aSway; // x: t(0..1), y: phase, z: stiffness
        attribute float aTint;
        uniform float uPlantPhase;
        uniform float uGather;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vLocalPos;
        varying float vTint;
        varying float vTip;
        void main() {
          vUv = uv;
          vTint = aTint;
          vTip = aSway.x;
          vec3 p = position;
          float bend = aSway.x * aSway.x * aSway.z;
          float wave = sin(uPlantPhase + aSway.y + p.x * 2.4) * (0.045 + uGather * 0.095)
                     + sin(uPlantPhase * 2.1 + aSway.y * 1.7 + p.z * 3.0) * (0.015 + uGather * 0.04);
          p.x += wave * bend;
          p.z += cos(uPlantPhase * 0.88 + aSway.y) * 0.018 * bend;
          vLocalPos = p;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uAtlas;
        uniform float uAlarm;
        uniform float uDepth;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vLocalPos;
        varying float vTint;
        varying float vTip;
        void main() {
          vec4 tex = texture2D(uAtlas, vUv);
          if (tex.a < 0.42) discard;

          // 上端に向かってLEDが透過する明るいエメラルド発色
          float rootAO = 0.52 + 0.48 * smoothstep(0.0, 0.48, vTip);
          float sss = pow(vTip, 1.4) * 0.28;
          vec3 col = tex.rgb * vTint * rootAO + vec3(0.24, 0.48, 0.16) * sss;

          float fog = smoothstep(0.0, 1.0, (uDepth * 0.5 - vLocalPos.z) / uDepth) * 0.36;
          vec3 fogCol = mix(vec3(0.05, 0.26, 0.38), vec3(0.22, 0.04, 0.04), uAlarm * 0.7);
          col = mix(col, fogCol, fog);
          col = mix(col, col * vec3(1.25, 0.46, 0.38), uAlarm * 0.55);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
  );
  contentRoot.add(
    new THREE.Mesh(
      track(
        mergeGeometries(leafChunks, [
          { name: 'aSway', itemSize: 3 },
          { name: 'aTint', itemSize: 1 },
        ])
      ),
      plantMat
    )
  );

  // --- 6. 熱帯魚22匹（GPU完全駆動：不透明ボディ+3D目玉 1回 + 半透明ヒレ 1回） ---
  const fishCount = 22;
  const { bodyBase, finBase } = createFishGeometries();

  const orbitArr = new Float32Array(fishCount * 4);
  const metaArr = new Float32Array(fishCount * 4);
  const speciesArr = new Float32Array(fishCount);

  for (let i = 0; i < fishCount; i++) {
    orbitArr[i * 4] = (i / fishCount) * Math.PI * 2 + (rand() - 0.5) * 0.18;
    orbitArr[i * 4 + 1] = 0.44 + rand() * 0.34;
    orbitArr[i * 4 + 2] = 0.48 + (i % 5) * 0.115;
    orbitArr[i * 4 + 3] = 0.17 + (i % 3) * 0.072;

    metaArr[i * 4] = 0.58 + rand() * (WATER_SURFACE_Y - 0.74);
    metaArr[i * 4 + 1] = rand() * Math.PI * 2;
    metaArr[i * 4 + 2] = (rand() - 0.5) * 0.2;
    metaArr[i * 4 + 3] = 0.8 + rand() * 0.4;

    speciesArr[i] = i % 4;
  }

  const instOrbit = new THREE.InstancedBufferAttribute(orbitArr, 4);
  const instMeta = new THREE.InstancedBufferAttribute(metaArr, 4);
  const instSpecies = new THREE.InstancedBufferAttribute(speciesArr, 1);

  const makeInstancedFishGeo = (base: THREE.BufferGeometry): THREE.InstancedBufferGeometry => {
    const inst = new THREE.InstancedBufferGeometry();
    inst.instanceCount = fishCount;
    for (const key of Object.keys(base.attributes)) {
      inst.setAttribute(key, base.getAttribute(key));
    }
    inst.setAttribute('aOrbit', instOrbit);
    inst.setAttribute('aMeta', instMeta);
    inst.setAttribute('aSpecies', instSpecies);
    inst.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, GLASS_CENTER_Y, 0), 2.0);
    return inst;
  };

  const fishSharedUniforms = {
    uSwimPhase: { value: 0 },
    uSwimWavePhase: { value: 0 },
    uElapsed: { value: 0 },
    uGather: { value: 0 },
    uAnticipation: { value: 0 },
    uEyePop: { value: 1 },
    uAlarm: { value: 0 },
    uDepth: { value: depth },
    uWaterSurfaceY: { value: WATER_SURFACE_Y },
    uMaxX: { value: width * 0.5 - 0.22 },
    uMaxZ: { value: depth * 0.5 - 0.165 },
  };

  const fishAtlas = track(createFishAtlasTexture());
  const fishBodyMat = track(
    new THREE.ShaderMaterial({
      uniforms: {
        ...fishSharedUniforms,
        uAtlas: { value: fishAtlas },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aEyeLocal;
        varying vec3 vEyeLocal;
        ${FISH_VERTEX_TRANSFORM}
        void main() {
          vUv = uv;
          vSpecies = aSpecies;
          vPart = aPart;
          vEyeLocal = aEyeLocal;

          vec3 p = position * aMeta.w;
          vec3 n = normal;

          // 目玉の飛び出し＋ブルブル震え（驚いたときのコミカル演出）
          if (aPart > 3.5) {
            float side = aPart < 4.5 ? 1.0 : -1.0;
            vec3 eyeCenter = vec3(0.056, 0.014, side * 0.0215) * aMeta.w;
            p = eyeCenter + (p - eyeCenter) * uEyePop;
            if (uAnticipation > 0.5 || uGather > 0.05) {
              float jit = sin(uElapsed * 46.0 + aMeta.y) * 0.0032 * max(uAnticipation, uGather);
              p.y += jit * side;
              p.x += cos(uElapsed * 38.0 + aMeta.y) * 0.002 * max(uAnticipation, uGather);
            }
          }

          float ang = aOrbit.x + aOrbit.y * uSwimPhase;
          vec3 pos0 = computeOrbitPos(ang);
          vec3 pos1 = computeOrbitPos(ang + 0.045);
          vec3 fwd = normalize(pos1 - pos0);
          vec3 right0 = normalize(cross(fwd, vec3(0.0, 1.0, 0.0)));
          vec3 up0 = normalize(cross(right0, fwd));

          float bank = (0.12 + uGather * 0.24) * abs(cos(ang));
          vec3 upBank = normalize(up0 * cos(bank) + right0 * sin(bank));
          vec3 rightBank = normalize(cross(fwd, upBank));

          // ボディのS字うねり
          float bodyT = clamp((0.085 - position.x) / 0.26, 0.0, 1.0);
          float wiggle = sin(uSwimWavePhase + aMeta.y - bodyT * 4.4);
          p.z += wiggle * (0.008 + uGather * 0.016) * pow(bodyT, 1.65) * 3.0 * aMeta.w;

          vec3 lp = pos0 + fwd * p.x + upBank * p.y + rightBank * p.z;
          vec3 ln = normalize(fwd * n.x + upBank * n.y + rightBank * n.z);

          vLocalPos = lp;
          vec4 wp = modelMatrix * vec4(lp, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize((modelMatrix * vec4(ln, 0.0)).xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uAtlas;
        uniform float uGather;
        uniform float uAlarm;
        uniform float uDepth;
        varying vec2 vUv;
        varying float vSpecies;
        varying float vPart;
        varying vec3 vEyeLocal;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying vec3 vLocalPos;

        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          vec3 L = normalize(vec3(0.15, 1.0, 0.25));

          vec3 col;
          if (vPart > 3.5) {
            // くっきり高解像度ぎょろ目（白目＋琥珀虹彩＋黒瞳＋ハイライト2点）
            float side = vPart < 4.5 ? 1.0 : -1.0;
            vec3 eDir = normalize(vEyeLocal);
            vec3 pupilDir = normalize(vec3(0.46, 0.06, side * 0.88));
            vec3 glintDir = normalize(vec3(0.62, 0.44, side * 0.65));
            float dp = dot(eDir, pupilDir);
            float dg = dot(eDir, glintDir);

            vec3 sclera = vec3(0.95, 0.96, 0.98) * (0.68 + 0.36 * max(dot(N, L), 0.0));
            vec3 iris = mix(sclera, vec3(0.92, 0.68, 0.26), smoothstep(0.68, 0.74, dp));
            col = mix(iris, vec3(0.04, 0.04, 0.06), smoothstep(0.80, 0.85, dp));
            col = mix(col, vec3(1.0), smoothstep(0.965, 0.985, dg));
          } else {
            float vBand = (3.0 - vSpecies) * 0.25;
            vec2 fuv = vec2(vUv.x, vBand + clamp(vUv.y, 0.03, 0.97) * 0.25);
            vec3 skin = texture2D(uAtlas, fuv).rgb;

            float diff = 0.36 + 0.7 * max(dot(N, L), 0.0);
            vec3 H = normalize(L + V);
            float spec = pow(max(dot(N, H), 0.0), 28.0) * 0.42;
            float fres = pow(max(1.0 - abs(dot(N, V)), 0.0), 2.8);

            // カージナルテトラ種は視線角度で青緑メタリックに輝く
            vec3 irid = vSpecies > 0.5 && vSpecies < 1.5
              ? vec3(0.18, 0.92, 1.0) * fres * 0.65
              : vec3(0.28, 0.75, 0.92) * fres * 0.22;

            col = skin * diff + vec3(0.9, 0.98, 1.0) * spec + irid;
            // パニック時の熱い高揚赤ティント
            col = mix(col, vec3(1.0, 0.35, 0.14), uGather * 0.2);
          }

          float fog = smoothstep(0.0, 1.0, (0.475 - vLocalPos.z) / uDepth) * 0.3;
          vec3 fogCol = mix(vec3(0.05, 0.28, 0.44), vec3(0.28, 0.05, 0.05), uAlarm * 0.75);
          col = mix(col, fogCol, fog);
          col = mix(col, col * vec3(1.3, 0.56, 0.48), uAlarm * 0.45);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
  );

  const finRayTex = track(createFinRayTexture());
  const fishFinMat = track(
    new THREE.ShaderMaterial({
      uniforms: {
        ...fishSharedUniforms,
        uFinTex: { value: finRayTex },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        ${FISH_VERTEX_TRANSFORM}
        void main() {
          vUv = uv;
          vSpecies = aSpecies;
          vPart = aPart;

          vec3 p = position;
          vec3 n = normal;

          // 胸びれのパタパタ駆動（左右対称ミラー回転）
          if (aPart > 1.5) {
            float side = aPart < 2.5 ? 1.0 : -1.0;
            vec3 piv = vec3(0.022, -0.014, side * 0.026);
            vec3 rel = p - piv;
            float flap = sin(uSwimWavePhase * 1.35 + aMeta.y) * (0.46 + uGather * 0.28) * side;
            float cf = cos(flap);
            float sf = sin(flap);
            rel = vec3(rel.x * cf + rel.z * sf, rel.y, -rel.x * sf + rel.z * cf);
            p = piv + rel;
          }

          p *= aMeta.w;

          float ang = aOrbit.x + aOrbit.y * uSwimPhase;
          vec3 pos0 = computeOrbitPos(ang);
          vec3 pos1 = computeOrbitPos(ang + 0.045);
          vec3 fwd = normalize(pos1 - pos0);
          vec3 right0 = normalize(cross(fwd, vec3(0.0, 1.0, 0.0)));
          vec3 up0 = normalize(cross(right0, fwd));

          float bank = (0.12 + uGather * 0.24) * abs(cos(ang));
          vec3 upBank = normalize(up0 * cos(bank) + right0 * sin(bank));
          vec3 rightBank = normalize(cross(fwd, upBank));

          // 尾・背・尻びれはボディのS字波を隙間なく継承
          if (aPart < 1.5) {
            float bodyT = clamp((0.085 - position.x) / 0.26, 0.0, 1.0);
            float wiggle = sin(uSwimWavePhase + aMeta.y - bodyT * 4.4);
            p.z += wiggle * (0.008 + uGather * 0.016) * pow(bodyT, 1.65) * 3.0 * aMeta.w;
          }

          vec3 lp = pos0 + fwd * p.x + upBank * p.y + rightBank * p.z;
          vLocalPos = lp;
          vec4 wp = modelMatrix * vec4(lp, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize((modelMatrix * vec4(fwd * n.x + upBank * n.y + rightBank * n.z, 0.0)).xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uFinTex;
        uniform float uAlarm;
        varying vec2 vUv;
        varying float vSpecies;
        void main() {
          vec4 ray = texture2D(uFinTex, vUv);
          vec3 baseCol = vSpecies < 0.5
            ? mix(vec3(1.0, 0.55, 0.16), vec3(0.1, 0.07, 0.06), smoothstep(0.76, 0.96, vUv.x))
            : vSpecies < 1.5
              ? vec3(0.32, 0.8, 1.0)
              : vSpecies < 2.5
                ? vec3(0.98, 0.72, 0.26)
                : vec3(1.0, 0.44, 0.18);
          vec3 col = baseCol * (0.65 + 0.45 * ray.rgb);
          col = mix(col, vec3(1.0, 0.35, 0.25), uAlarm * 0.45);
          gl_FragColor = vec4(col, ray.a * 0.72);
        }
      `,
    })
  );

  const fishBodyMesh = new THREE.Mesh(track(makeInstancedFishGeo(bodyBase)), fishBodyMat);
  fishBodyMesh.frustumCulled = false;
  contentRoot.add(fishBodyMesh);

  const fishFinMesh = new THREE.Mesh(track(makeInstancedFishGeo(finBase)), fishFinMat);
  fishFinMesh.frustumCulled = false;
  fishFinMesh.renderOrder = 2;
  contentRoot.add(fishFinMesh);
  bodyBase.dispose();
  finBase.dispose();

  // --- 7. 泡96個（GPU完全駆動：エアストーン＋水草酸素微泡＋ひび割れ漏れ泡） ---
  const bubbleCount = 96;
  const bubbleBase = track(new THREE.SphereGeometry(0.015, 10, 8));
  const bubbleInstGeo = track(new THREE.InstancedBufferGeometry());
  bubbleInstGeo.instanceCount = bubbleCount;
  bubbleInstGeo.setIndex(bubbleBase.getIndex());
  bubbleInstGeo.setAttribute('position', bubbleBase.getAttribute('position'));
  bubbleInstGeo.setAttribute('normal', bubbleBase.getAttribute('normal'));

  const bData = new Float32Array(bubbleCount * 4);
  const bMeta = new Float32Array(bubbleCount * 2);
  const bBaseY = new Float32Array(bubbleCount);
  for (let i = 0; i < bubbleCount; i++) {
    const kind = i < 52 ? 0 : i < 76 ? 1 : 2;
    if (kind === 0) {
      bData[i * 4] = stoneX + (rand() - 0.5) * 0.22;
      bData[i * 4 + 1] = stoneZ + (rand() - 0.5) * 0.06;
      bData[i * 4 + 2] = 0.3 + rand() * 0.28;
      bMeta[i * 2] = 0.52 + rand() * 0.85;
      bBaseY[i] = stoneGroundY + 0.04;
    } else if (kind === 1) {
      const pp = pearlingPoints[i % pearlingPoints.length];
      bData[i * 4] = pp[0] + (rand() - 0.5) * 0.14;
      bData[i * 4 + 1] = pp[2] + (rand() - 0.5) * 0.08;
      bData[i * 4 + 2] = 0.13 + rand() * 0.14;
      bMeta[i * 2] = 0.3 + rand() * 0.4;
      bBaseY[i] = pp[1] - 0.12;
    } else {
      bData[i * 4] = impactX + (rand() - 0.5) * 0.055;
      bData[i * 4 + 1] = depth * 0.5 - 0.045;
      bData[i * 4 + 2] = 0.42 + rand() * 0.3;
      bMeta[i * 2] = 0.55 + rand() * 0.8;
      bBaseY[i] = impactY - 0.02;
    }
    bData[i * 4 + 3] = rand() * Math.PI * 2;
    bMeta[i * 2 + 1] = kind;
  }
  bubbleInstGeo.setAttribute('aBubbleData', new THREE.InstancedBufferAttribute(bData, 4));
  bubbleInstGeo.setAttribute('aBubbleMeta', new THREE.InstancedBufferAttribute(bMeta, 2));
  bubbleInstGeo.setAttribute('aBaseY', new THREE.InstancedBufferAttribute(bBaseY, 1));
  bubbleInstGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, GLASS_CENTER_Y, 0), 2.0);

  const bubbleMat = track(
    new THREE.ShaderMaterial({
      uniforms: {
        uBubblePhase: { value: 0 },
        uElapsed: { value: 0 },
        uGather: { value: 0 },
        uCracked: { value: 0 },
        uWaterSurfaceY: { value: WATER_SURFACE_Y },
        uAlarm: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute vec4 aBubbleData; // x: ox, y: oz, z: speed, w: phase
        attribute vec2 aBubbleMeta; // x: scale, y: kind(0/1/2)
        attribute float aBaseY;
        uniform float uBubblePhase;
        uniform float uElapsed;
        uniform float uGather;
        uniform float uCracked;
        uniform float uWaterSurfaceY;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        varying float vVisible;
        void main() {
          float isLeak = step(1.5, aBubbleMeta.y);
          vVisible = mix(1.0, uCracked, isLeak);

          float range = max(0.08, uWaterSurfaceY - 0.02 - aBaseY);
          float travel = mod(aBubbleData.w * 0.35 + uBubblePhase * aBubbleData.z, range);
          float ratio = travel / range;
          float curY = aBaseY + travel;
          float wobble = (0.014 + ratio * 0.028) * (1.0 + uGather * 0.5);
          vec3 center = vec3(
            aBubbleData.x + sin(uElapsed * (2.4 + uGather * 4.0) + aBubbleData.w + ratio * 7.0) * wobble,
            curY,
            aBubbleData.y + cos(uElapsed * 2.1 + aBubbleData.w) * wobble * 0.65
          );
          float sc = aBubbleMeta.x * (0.85 + ratio * 0.45 + uGather * 0.22) * vVisible;
          vec4 wp = modelMatrix * vec4(center + position * sc, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize((modelMatrix * vec4(normal, 0.0)).xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uAlarm;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        varying float vVisible;
        void main() {
          if (vVisible < 0.1) discard;
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float fres = pow(max(1.0 - abs(dot(N, V)), 0.0), 2.1);
          float spec = pow(max(dot(N, normalize(vec3(-0.35, 0.85, 0.4))), 0.0), 18.0);
          vec3 rim = mix(vec3(0.68, 0.96, 1.0), vec3(1.0, 0.52, 0.46), uAlarm * 0.6);
          vec3 col = rim * (0.45 + 0.55 * fres) + vec3(1.0) * spec;
          float alpha = clamp(0.14 + fres * 0.66 + spec * 0.72, 0.0, 0.92);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    })
  );
  const bubbleMesh = new THREE.Mesh(bubbleInstGeo, bubbleMat);
  bubbleMesh.frustumCulled = false;
  bubbleMesh.renderOrder = 4;
  contentRoot.add(bubbleMesh);

  // --- 8. 浮遊する水中塵・マイクロプランクトン80粒（1ドローコール） ---
  const moteCount = 80;
  const motePos = new Float32Array(moteCount * 3);
  const moteData = new Float32Array(moteCount * 3);
  for (let i = 0; i < moteCount; i++) {
    motePos[i * 3] = (rand() - 0.5) * (width - 0.18);
    motePos[i * 3 + 1] = 0.28 + rand() * (height - 0.22);
    motePos[i * 3 + 2] = (rand() - 0.5) * (depth - 0.16);
    moteData[i * 3] = rand() * Math.PI * 2;
    moteData[i * 3 + 1] = 0.9 + rand() * 1.4;
    moteData[i * 3 + 2] = 0.25 + rand() * 0.55;
  }
  const moteGeo = track(new THREE.BufferGeometry());
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  moteGeo.setAttribute('aMoteData', new THREE.BufferAttribute(moteData, 3));

  const moteMat = track(
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uAlarm: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aMoteData; // x: phase, y: size, z: speed
        uniform float uTime;
        varying float vTwinkle;
        void main() {
          vec3 p = position;
          p.x += sin(uTime * 0.28 * aMoteData.z + aMoteData.x) * 0.06;
          p.y += cos(uTime * 0.22 * aMoteData.z + aMoteData.x * 1.4) * 0.04;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = clamp(aMoteData.y * (115.0 / max(-mv.z, 0.5)), 1.5, 5.2);
          vTwinkle = 0.45 + 0.55 * sin(uTime * 1.5 + aMoteData.x);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uAlarm;
        varying float vTwinkle;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          if (d > 0.5) discard;
          float a = pow(1.0 - d * 2.0, 2.0) * 0.28 * vTwinkle;
          vec3 col = mix(vec3(0.62, 0.92, 1.0), vec3(1.0, 0.45, 0.35), uAlarm * 0.65);
          gl_FragColor = vec4(col, a);
        }
      `,
    })
  );
  const motes = new THREE.Points(moteGeo, moteMat);
  motes.renderOrder = 4;
  contentRoot.add(motes);

  // --- 9. ゴッドレイ6本（1ドローコール：GPU光の筋揺らぎ） ---
  const rayChunks: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const r = new THREE.PlaneGeometry(0.38, height - 0.12);
    r.rotateZ(-0.15 + (i - 2.5) * 0.03);
    r.rotateY((rand() - 0.5) * 0.2);
    r.translate((i - 2.5) * 0.38 + (rand() - 0.5) * 0.06, GLASS_CENTER_Y + 0.05, -0.09 + (i % 2) * 0.17);
    attachConstAttr(r, 'aRaySeed', [rand() * Math.PI * 2]);
    rayChunks.push(r);
  }
  const godRayMat = track(
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uAlarm: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float aRaySeed;
        uniform float uTime;
        varying vec2 vUv;
        varying float vSeed;
        void main() {
          vUv = uv;
          vSeed = aRaySeed;
          vec3 p = position;
          p.x += sin(uTime * 0.48 + aRaySeed) * (1.0 - uv.y) * 0.045;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uAlarm;
        varying vec2 vUv;
        varying float vSeed;
        void main() {
          float lat = smoothstep(0.0, 0.38, vUv.x) * smoothstep(1.0, 0.62, vUv.x);
          float vert = pow(vUv.y, 1.65);
          float stripe = 0.72 + 0.28 * sin(vUv.x * 14.0 + uTime * 0.9 + vSeed);
          vec3 col = mix(vec3(0.45, 0.88, 1.0), vec3(1.0, 0.24, 0.16), uAlarm * 0.82);
          float alpha = lat * vert * stripe * (0.14 + uAlarm * 0.08);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    })
  );
  const godRays = new THREE.Mesh(
    track(mergeGeometries(rayChunks, [{ name: 'aRaySeed', itemSize: 1 }])),
    godRayMat
  );
  godRays.renderOrder = 3;
  contentRoot.add(godRays);

  // --- 10. 波打つ水面（1ドローコール：GPUマルチウェーブ＋衝撃波＋LEDきらめき） ---
  const waterGeo = track(new THREE.PlaneGeometry(width - 0.024, depth - 0.024, 24, 10));
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = track(
    new THREE.ShaderMaterial({
      uniforms: {
        uWaterPhase: { value: 0 },
        uGather: { value: 0 },
        uShake: { value: 0 },
        uAlarm: { value: 0 },
        uRippleTime: { value: 10 },
        uImpactXZ: { value: new THREE.Vector2(impactX, depth * 0.5 - 0.05) },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        uniform float uWaterPhase;
        uniform float uGather;
        uniform float uShake;
        uniform float uRippleTime;
        uniform vec2 uImpactXZ;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vLocalPos;
        varying float vWave;
        void main() {
          vUv = uv;
          vec3 p = position;
          float amp = 0.011 + uGather * 0.028 + uShake * 0.02;
          float w = sin(p.x * 3.8 + uWaterPhase * 2.2) * amp * 0.65
                  + cos(p.z * 6.2 - uWaterPhase * 2.9) * amp * 0.45
                  + sin((p.x + p.z) * 7.5 + uWaterPhase * 3.5) * amp * 0.25;
          float dImp = length(p.xz - uImpactXZ);
          float shock = sin(dImp * 26.0 - uRippleTime * 18.0) * exp(-dImp * 2.4 - uRippleTime * 2.1) * 0.042;
          p.y += w + shock;
          vWave = w + shock;
          vLocalPos = p;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uAlarm;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vLocalPos;
        varying float vWave;
        void main() {
          vec3 V = normalize(cameraPosition - vWorldPos);
          float fres = pow(max(1.0 - abs(V.y), 0.0), 2.2);
          float edge = max(smoothstep(0.45, 0.5, abs(vUv.x - 0.5)), smoothstep(0.43, 0.5, abs(vUv.y - 0.5)));
          float sparkle = smoothstep(0.01, 0.032, vWave);
          vec3 col = mix(vec3(0.28, 0.78, 0.92), vec3(0.86, 0.98, 1.0), fres * 0.55 + sparkle * 0.4 + edge * 0.65);
          col = mix(col, vec3(1.0, 0.28, 0.2), uAlarm * 0.75);
          float alpha = clamp(0.28 + fres * 0.24 + edge * 0.35 + sparkle * 0.18, 0.0, 0.78);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    })
  );
  const waterSurface = new THREE.Mesh(waterGeo, waterMat);
  waterSurface.position.y = WATER_SURFACE_Y;
  waterSurface.renderOrder = 5;
  contentRoot.add(waterSurface);

  // --- 11. クリアガラス（1パス専用シェーダー：transmission廃止・小口青緑・斜め反射・メニスカス・衝撃波） ---
  const glassGeo = track(new THREE.BoxGeometry(width, height, depth));
  const glassMat = track(
    new THREE.ShaderMaterial({
      uniforms: {
        uAlarm: { value: 0 },
        uRippleTime: { value: 10 },
        uImpactLocal: { value: impactLocal },
        uTankHalf: { value: new THREE.Vector3(width * 0.5, height * 0.5, depth * 0.5) },
        uWaterLineLocalY: { value: WATER_SURFACE_Y - GLASS_CENTER_Y },
      },
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vLocal;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        void main() {
          vLocal = position;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize((modelMatrix * vec4(normal, 0.0)).xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uAlarm;
        uniform float uRippleTime;
        uniform vec3 uImpactLocal;
        uniform vec3 uTankHalf;
        uniform float uWaterLineLocalY;
        varying vec3 vLocal;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float fres = pow(max(1.0 - abs(dot(N, V)), 0.0), 3.0);

          // ガラス小口の厚み青緑エッジ（追加ジオメトリ0個）
          float eX = smoothstep(uTankHalf.x - 0.045, uTankHalf.x, abs(vLocal.x));
          float eY = smoothstep(uTankHalf.y - 0.032, uTankHalf.y, abs(vLocal.y));
          float eZ = smoothstep(uTankHalf.z - 0.045, uTankHalf.z, abs(vLocal.z));
          float cornerEdge = clamp(eX * eZ + eY * (eX + eZ) * 0.55, 0.0, 1.0);

          // 視点追従の斜め反射リボン
          float frontMask = smoothstep(0.5, 0.9, abs(N.z));
          float sCoord = vLocal.x * 0.72 + vLocal.y * 0.36 - V.x * 0.42;
          float s1 = (sCoord + 0.25) / 0.14;
          float s2 = (sCoord - 0.04) / 0.042;
          float sheen1 = exp(-(s1 * s1)) * 0.1;
          float sheen2 = exp(-(s2 * s2)) * 0.13;
          float sheen = (sheen1 + sheen2) * frontMask;

          // 水面のガラス際メニスカス線
          float men = (vLocal.y - uWaterLineLocalY) / 0.015;
          float meniscus = exp(-(men * men)) * 0.42;

          // タッチ地点から広がる二重の衝撃波リング
          float ripple = 0.0;
          if (vLocal.z > uTankHalf.z - 0.03 && uRippleTime < 1.3) {
            float d = length(vLocal.xy - uImpactLocal.xy);
            float r1 = uRippleTime * 1.45;
            float r2 = max(0.0, uRippleTime - 0.1) * 1.15;
            float d1 = (d - r1) / 0.032;
            float d2 = (d - r2) / 0.022;
            float ring1 = exp(-(d1 * d1)) * (1.0 - smoothstep(0.0, 1.15, uRippleTime));
            float ring2 = exp(-(d2 * d2)) * (1.0 - smoothstep(0.1, 1.25, uRippleTime));
            ripple = (ring1 + ring2 * 0.7) * 0.68;
          }

          vec3 glassCol = mix(vec3(0.45, 0.88, 0.96), vec3(1.0, 0.32, 0.26), uAlarm * 0.68);
          vec3 col = glassCol * (0.28 + fres * 0.55)
                   + vec3(0.28, 0.82, 0.8) * cornerEdge * 0.75
                   + vec3(0.92, 0.98, 1.0) * (sheen + meniscus + ripple);
          float alpha = clamp(0.055 + fres * 0.26 + cornerEdge * 0.3 + sheen + meniscus * 0.55 + ripple * 0.72, 0.0, 0.88);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    })
  );
  const glass = new THREE.Mesh(glassGeo, glassMat);
  glass.position.y = GLASS_CENTER_Y;
  glass.name = 'tank-glass';
  glass.renderOrder = 7;
  contentRoot.add(glass);

  // --- 12. ひび割れ＋外ガラスの水漏れ筋＆滴（2回目以降のみ表示・1ドローコール） ---
  const crackTex = track(createCrackTexture(rand, crackUvX, crackUvYFromTop));
  const crackMat = track(
    new THREE.ShaderMaterial({
      uniforms: {
        uCrackTex: { value: crackTex },
        uTime: { value: 0 },
        uAlarm: { value: 0 },
        uImpactUv: { value: impactUv },
      },
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uCrackTex;
        uniform float uTime;
        uniform float uAlarm;
        uniform vec2 uImpactUv;
        varying vec2 vUv;
        void main() {
          vec4 ck = texture2D(uCrackTex, vUv);

          // 打撃点より下を伝い落ちる5筋の水漏れトレイル＋滑る光沢水滴
          float leakAlpha = 0.0;
          float leakSpec = 0.0;
          if (vUv.y < uImpactUv.y + 0.01) {
            float below = uImpactUv.y - vUv.y;
            float spread = 0.018 + below * 0.04;
            for (int i = 0; i < 5; i++) {
              float fi = float(i) - 2.0;
              float wob = sin(vUv.y * 28.0 + fi * 2.1) * 0.004;
              float sx = uImpactUv.x + fi * spread * 0.52 + wob;
              float dist = abs(vUv.x - sx);
              float stream = exp(-pow(dist / 0.0045, 2.0)) * smoothstep(0.0, 0.02, below) * (1.0 - smoothstep(0.32 + abs(fi) * 0.05, 0.52, below));
              float dropY = uImpactUv.y - fract(uTime * (0.36 + float(i) * 0.06) + fi * 0.37) * 0.54;
              float dDrop = length(vec2((vUv.x - sx) * 2.4, (vUv.y - dropY) * 1.15));
              float drop = smoothstep(0.015, 0.003, dDrop);
              leakAlpha = max(leakAlpha, stream * 0.52 + drop * 0.85);
              leakSpec = max(leakSpec, drop * smoothstep(0.009, 0.001, dDrop));
            }
          }

          vec3 crackCol = mix(ck.rgb, vec3(1.0, 0.82, 0.8), uAlarm * 0.25);
          vec3 leakCol = vec3(0.82, 0.96, 1.0) + vec3(0.25) * leakSpec;
          float outA = clamp(max(ck.a * 0.95, leakAlpha), 0.0, 1.0);
          if (outA < 0.01) discard;
          vec3 outCol = mix(leakCol, crackCol, clamp(ck.a * 1.4, 0.0, 1.0));
          gl_FragColor = vec4(outCol, outA);
        }
      `,
    })
  );
  const crackMesh = new THREE.Mesh(
    track(new THREE.PlaneGeometry(width * 0.98, height * 0.98)),
    crackMat
  );
  crackMesh.position.set(0, GLASS_CENTER_Y, depth * 0.5 + 0.008);
  crackMesh.visible = false;
  crackMesh.renderOrder = 9;
  contentRoot.add(crackMesh);

  // --- 状態管理 ---
  let touchCount = 0;
  let elapsed = 0;
  let reactionTimer = 0;
  let reactionDuration = 3.0;
  let rippleTime = 10;
  let shakeAmount = 0;

  let swimPhase = 0;
  let swimWavePhase = 0;
  let plantPhase = 0;
  let bubblePhase = 0;
  let waterPhase = 0;
  let currentAlarm = 0;

  const onTouch = () => {
    touchCount += 1;
    reactionDuration = touchCount >= 2 ? 3.6 : 3.0;
    reactionTimer = reactionDuration;
    rippleTime = 0;
    shakeAmount = touchCount >= 2 ? 1.25 : 0.6;
    if (touchCount >= 2) {
      crackMesh.visible = true;
    }
  };

  const update = (dt: number) => {
    const safeDt = Math.min(Math.max(dt, 0), 0.05);
    elapsed += safeDt;
    if (reactionTimer > 0) reactionTimer = Math.max(0, reactionTimer - safeDt);
    if (rippleTime < 5) rippleTime += safeDt;

    const isCracked = touchCount >= 2;
    const isAnticipation = reactionTimer > reactionDuration - 0.16;
    const gather =
      reactionTimer <= 0 || isAnticipation
        ? 0
        : THREE.MathUtils.smoothstep(reactionTimer, 0.0, 2.3);
    const eyePop = isAnticipation ? 1.44 : 1.0 + gather * 0.24;

    // 連続位相を積み上げることで加減速しても魚・泡・水草が絶対にワープしない
    swimPhase += safeDt * (isAnticipation ? -0.45 : 1.0 + gather * 5.2);
    swimWavePhase += safeDt * (9.5 + gather * 26.0);
    plantPhase += safeDt * (1.45 + gather * 4.8);
    bubblePhase += safeDt * (1.0 + gather * 4.4);
    waterPhase += safeDt * (1.0 + gather * 3.8);

    // 1. 水槽ガタガタ揺れ（親のシーンの group.position を守るため contentRoot を揺らす）
    if (shakeAmount > 0.001) {
      contentRoot.position.x = Math.sin(elapsed * 62) * 0.042 * shakeAmount;
      contentRoot.position.y = Math.abs(Math.cos(elapsed * 46)) * 0.018 * shakeAmount;
      shakeAmount = Math.max(0, shakeAmount - safeDt * 2.1);
    } else {
      contentRoot.position.x = 0;
      contentRoot.position.y = 0;
    }

    // 2. 非常赤ストロボ遷移（PointLightゼロ・全シェーダーへ uAlarm 伝播）
    const targetAlarm = isCracked && reactionTimer > 0 ? (Math.sin(elapsed * 22) > 0 ? 1.0 : 0.15) : 0.0;
    currentAlarm = THREE.MathUtils.lerp(currentAlarm, targetAlarm, Math.min(1, safeDt * 18));

    // 3. スカラー uniform 更新のみ（CPUループ＆bufferSubData ゼロ！）
    ledMat.uniforms.uAlarm.value = currentAlarm;
    backdropMat.uniforms.uTime.value = elapsed;
    backdropMat.uniforms.uAlarm.value = currentAlarm;

    sandMat.uniforms.uWaterPhase.value = waterPhase;
    sandMat.uniforms.uAlarm.value = currentAlarm;

    rockMat.uniforms.uWaterPhase.value = waterPhase;
    rockMat.uniforms.uAlarm.value = currentAlarm;

    woodMat.uniforms.uWaterPhase.value = waterPhase;
    woodMat.uniforms.uAlarm.value = currentAlarm;

    plantMat.uniforms.uPlantPhase.value = plantPhase;
    plantMat.uniforms.uGather.value = gather;
    plantMat.uniforms.uAlarm.value = currentAlarm;

    fishSharedUniforms.uSwimPhase.value = swimPhase;
    fishSharedUniforms.uSwimWavePhase.value = swimWavePhase;
    fishSharedUniforms.uElapsed.value = elapsed;
    fishSharedUniforms.uGather.value = gather;
    fishSharedUniforms.uAnticipation.value = isAnticipation ? 1.0 : 0.0;
    fishSharedUniforms.uEyePop.value = eyePop;
    fishSharedUniforms.uAlarm.value = currentAlarm;

    bubbleMat.uniforms.uBubblePhase.value = bubblePhase;
    bubbleMat.uniforms.uElapsed.value = elapsed;
    bubbleMat.uniforms.uGather.value = gather;
    bubbleMat.uniforms.uCracked.value = isCracked ? 1.0 : 0.0;
    bubbleMat.uniforms.uAlarm.value = currentAlarm;

    moteMat.uniforms.uTime.value = elapsed;
    moteMat.uniforms.uAlarm.value = currentAlarm;

    godRayMat.uniforms.uTime.value = elapsed;
    godRayMat.uniforms.uAlarm.value = currentAlarm;

    waterMat.uniforms.uWaterPhase.value = waterPhase;
    waterMat.uniforms.uGather.value = gather;
    waterMat.uniforms.uShake.value = shakeAmount;
    waterMat.uniforms.uAlarm.value = currentAlarm;
    waterMat.uniforms.uRippleTime.value = rippleTime;

    glassMat.uniforms.uAlarm.value = currentAlarm;
    glassMat.uniforms.uRippleTime.value = rippleTime;

    if (isCracked) {
      crackMat.uniforms.uTime.value = elapsed;
      crackMat.uniforms.uAlarm.value = currentAlarm;
    }
  };

  const dispose = () => {
    disposables.forEach((d) => d.dispose());
  };

  return { id: 'tank', group, onTouch, update, dispose };
}