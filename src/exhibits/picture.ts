import * as THREE from 'three';

export interface PaintingExhibit {
  id: 'painting';
  group: THREE.Group;
  onTouch: () => void;
  update: (dt: number) => void;
  dispose: () => void;
}

export interface PaintingOptions {
  random?: () => number;
  /** true（既定）で美術館のイーゼル付き・床置き（y=0接地）。false で壁掛け用フレームのみ */
  withStand?: boolean;
}

type TrackFn = <T extends { dispose: () => void }>(item: T) => T;

const CW = 2.52; // キャンバス内寸 幅
const CH = 1.76; // キャンバス内寸 高さ
const WATERLINE_Y = -0.34; // 海面のローカルY
const WATER_HEIGHT = WATERLINE_Y + CH * 0.5; // 前景海面の高さ (0.54)
const FRAME_THICK = 0.17; // 額縁の幅
const FRAME_DEPTH = 0.36; // シャドーボックスの総奥行（z: -0.22 ～ +0.14）
const BACK_Z = -0.22; // 額縁背面基準（裏板前面もここ）
const WATER_Z = 0.02; // 前景海面の位置

function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** キャンバス布目の凹凸テクスチャ（油絵感） */
function createCanvasWeaveBump(rand: () => number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < size; i += 4) {
    const shade = 110 + Math.floor(rand() * 35);
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.fillRect(0, i, size, 2);
    ctx.fillStyle = `rgba(170,170,170,0.4)`;
    ctx.fillRect(i, 0, 2, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 4);
  return tex;
}

/** 油絵風の筆致を散らすヘルパー */
function paintBrushStrokes(
  ctx: CanvasRenderingContext2D,
  rand: () => number,
  x0: number,
  y0: number,
  w: number,
  h: number,
  count: number,
  palette: string[],
  maxLen: number,
  alpha: number
) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const sx = x0 + rand() * w;
    const sy = y0 + rand() * h;
    const len = 8 + rand() * maxLen;
    const ang = (rand() - 0.5) * 0.14;
    ctx.strokeStyle = palette[Math.floor(rand() * palette.length)];
    ctx.lineWidth = 3 + rand() * 8;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
    ctx.stroke();
  }
  ctx.restore();
}

/** のどかな晴天の空＋遠景＋海（背景キャンバス） */
function createCalmBackdropTexture(rand: () => number): THREE.CanvasTexture {
  const w = 1024;
  const h = 716;
  const horizonY = Math.round(h * ((CH * 0.5 - WATERLINE_Y) / CH));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // 晴天グラデーション
  const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
  skyGrad.addColorStop(0, '#3e84c6');
  skyGrad.addColorStop(0.5, '#7ec0e6');
  skyGrad.addColorStop(0.84, '#d9eef2');
  skyGrad.addColorStop(1, '#fbe6bd');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, horizonY + 4);

  paintBrushStrokes(
    ctx,
    rand,
    0,
    0,
    w,
    horizonY,
    260,
    ['#4f95cf', '#98d1ec', '#e5f2f0', '#fae7c0'],
    48,
    0.22
  );

  // やさしい太陽と光輪
  const sunX = w * 0.24;
  const sunY = horizonY * 0.36;
  const sunGlow = ctx.createRadialGradient(sunX, sunY, 12, sunX, sunY, 190);
  sunGlow.addColorStop(0, 'rgba(255, 250, 224, 0.95)');
  sunGlow.addColorStop(0.22, 'rgba(255, 232, 175, 0.6)');
  sunGlow.addColorStop(1, 'rgba(255, 232, 175, 0)');
  ctx.fillStyle = sunGlow;
  ctx.beginPath();
  ctx.arc(sunX, sunY, 190, 0, Math.PI * 2);
  ctx.fill();

  // 遠景の淡い岬
  ctx.fillStyle = 'rgba(116, 158, 178, 0.42)';
  ctx.beginPath();
  ctx.moveTo(0, horizonY);
  ctx.quadraticCurveTo(w * 0.12, horizonY - 26, w * 0.28, horizonY);
  ctx.lineTo(0, horizonY);
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(w * 0.72, horizonY);
  ctx.quadraticCurveTo(w * 0.87, horizonY - 34, w, horizonY - 8);
  ctx.lineTo(w, horizonY);
  ctx.fill();

  // 穏やかな海（水平線の下）
  const seaGrad = ctx.createLinearGradient(0, horizonY, 0, h);
  seaGrad.addColorStop(0, '#5fb5c8');
  seaGrad.addColorStop(0.4, '#2f82a8');
  seaGrad.addColorStop(1, '#1d5478');
  ctx.fillStyle = seaGrad;
  ctx.fillRect(0, horizonY, w, h - horizonY);

  paintBrushStrokes(
    ctx,
    rand,
    0,
    horizonY,
    w,
    h - horizonY,
    220,
    ['#7ecad4', '#3d99b8', '#226487', '#e8f4ed'],
    44,
    0.26
  );

  // 太陽の反射の道
  for (let y = horizonY + 4; y < h; y += 7) {
    const t = (y - horizonY) / (h - horizonY);
    const spread = 16 + t * 90;
    ctx.fillStyle = `rgba(255, 244, 200, ${0.42 - t * 0.22})`;
    ctx.fillRect(sunX - spread * (0.4 + rand() * 0.6), y, spread * (0.6 + rand() * 0.8), 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 怪しい嵐・渦巻く夜空（1回目〜2回目でクロスフェード） */
function createStormBackdropTexture(rand: () => number): THREE.CanvasTexture {
  const w = 1024;
  const h = 716;
  const horizonY = Math.round(h * ((CH * 0.5 - WATERLINE_Y) / CH));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
  skyGrad.addColorStop(0, '#090716');
  skyGrad.addColorStop(0.45, '#1d1236');
  skyGrad.addColorStop(0.82, '#3a1b47');
  skyGrad.addColorStop(1, '#1c444d');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, horizonY + 4);

  // 頭上に広がる不気味な渦雲
  const eyeX = w * 0.5;
  const eyeY = horizonY * 0.26;
  for (let i = 0; i < 18; i++) {
    const rx = 120 + i * 28;
    const ry = 36 + i * 11;
    ctx.strokeStyle =
      i % 3 === 0 ? 'rgba(130, 82, 205, 0.22)' : i % 2 === 0 ? 'rgba(40, 210, 195, 0.14)' : 'rgba(12, 8, 22, 0.4)';
    ctx.lineWidth = 10 + rand() * 14;
    ctx.beginPath();
    ctx.ellipse(eyeX + (rand() - 0.5) * 18, eyeY + (rand() - 0.5) * 10, rx, ry, (rand() - 0.5) * 0.08, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 雲の目の怪しい発光
  const coreGlow = ctx.createRadialGradient(eyeX, eyeY, 10, eyeX, eyeY, 210);
  coreGlow.addColorStop(0, 'rgba(170, 245, 255, 0.72)');
  coreGlow.addColorStop(0.32, 'rgba(155, 70, 255, 0.45)');
  coreGlow.addColorStop(1, 'rgba(20, 10, 38, 0)');
  ctx.fillStyle = coreGlow;
  ctx.beginPath();
  ctx.arc(eyeX, eyeY, 210, 0, Math.PI * 2);
  ctx.fill();

  paintBrushStrokes(
    ctx,
    rand,
    0,
    0,
    w,
    horizonY,
    240,
    ['#18102e', '#4b1f54', '#16454e', '#7e48ba'],
    56,
    0.26
  );

  // 嵐の海
  const seaGrad = ctx.createLinearGradient(0, horizonY, 0, h);
  seaGrad.addColorStop(0, '#2a334e');
  seaGrad.addColorStop(0.45, '#131428');
  seaGrad.addColorStop(1, '#080712');
  ctx.fillStyle = seaGrad;
  ctx.fillRect(0, horizonY, w, h - horizonY);

  paintBrushStrokes(
    ctx,
    rand,
    0,
    horizonY,
    w,
    h - horizonY,
    200,
    ['#285566', '#4a2868', '#0d0c1c', '#74e6dc'],
    42,
    0.22
  );

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 前景海面用の横長筆致テクスチャ */
function createWaterStripTexture(rand: () => number): THREE.CanvasTexture {
  const w = 512;
  const h = 160;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#6dc1d4');
  grad.addColorStop(0.35, '#3b8fb3');
  grad.addColorStop(1, '#1e5274');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  paintBrushStrokes(
    ctx,
    rand,
    0,
    0,
    w,
    h,
    200,
    ['#9be0e6', '#e8f7f5', '#2a6f92', '#52abc2'],
    40,
    0.3
  );

  // 波の白線ハイライト
  ctx.strokeStyle = 'rgba(240, 252, 255, 0.36)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 34; i++) {
    const x = rand() * w;
    const y = 8 + rand() * (h - 16);
    const len = 18 + rand() * 52;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + len * 0.5, y - 3, x + len, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

/** 怪しい光輪・魔法陣テクスチャ */
function createRunesGlowTexture(): THREE.CanvasTexture {
  const size = 512;
  const c = size * 0.5;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const glow = ctx.createRadialGradient(c, c, 20, c, c, c);
  glow.addColorStop(0, 'rgba(120, 255, 235, 0.35)');
  glow.addColorStop(0.55, 'rgba(155, 65, 255, 0.25)');
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(c, c, c, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(175, 255, 245, 0.9)';
  ctx.lineWidth = 4;
  for (const r of [222, 198, 138, 126]) {
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 外周の刻み文字風マーク
  ctx.lineWidth = 3;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const x1 = c + Math.cos(a) * 198;
    const y1 = c + Math.sin(a) * 198;
    const x2 = c + Math.cos(a) * 222;
    const y2 = c + Math.sin(a) * 222;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    if (i % 2 === 0) {
      const aMid = a + Math.PI / 24;
      const mx = c + Math.cos(aMid) * 210;
      const my = c + Math.sin(aMid) * 210;
      ctx.beginPath();
      ctx.moveTo(mx - 4, my - 5);
      ctx.lineTo(mx + 4, my);
      ctx.lineTo(mx - 4, my + 5);
      ctx.stroke();
    }
  }

  // 内側の六芒星
  ctx.strokeStyle = 'rgba(205, 130, 255, 0.85)';
  ctx.lineWidth = 3.5;
  for (let offset = 0; offset < 2; offset++) {
    ctx.beginPath();
    for (let i = 0; i <= 3; i++) {
      const a = (i / 3) * Math.PI * 2 + (offset * Math.PI) / 3 - Math.PI * 0.5;
      const x = c + Math.cos(a) * 188;
      const y = c + Math.sin(a) * 188;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 柔らかい放射グラデーション（発光・閃光・胞子用） */
function createSoftGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.48)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 額縁・イーゼル用の重厚な木目テクスチャ */
function createWoodTexture(rand: () => number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#3b2416';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 2) {
    const tone = Math.floor((rand() - 0.5) * 20);
    ctx.fillStyle = `rgb(${59 + tone}, ${36 + Math.floor(tone * 0.7)}, ${22 + Math.floor(tone * 0.4)})`;
    ctx.fillRect(0, y, size, 2 + rand() * 3);
  }
  ctx.strokeStyle = 'rgba(20, 10, 5, 0.35)';
  for (let i = 0; i < 42; i++) {
    ctx.lineWidth = 1 + rand() * 1.5;
    let y = rand() * size;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= size; x += 64) {
      y += (rand() - 0.5) * 8;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** 額縁下の真鍮プレート */
function createPlacardTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 112;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#c69e50');
  grad.addColorStop(0.5, '#e8cd82');
  grad.addColorStop(1, '#9b742c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#4a3513';
  ctx.lineWidth = 5;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  ctx.fillStyle = '#2c1e0a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 34px "Noto Serif JP", Georgia, serif';
  ctx.fillText('「静寂の孤島」', w * 0.5, h * 0.42);
  ctx.font = '18px Georgia, serif';
  ctx.fillText('Tranquil Isle  —  Oil on Canvas', w * 0.5, h * 0.76);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 頂点を少しうねらせて絵画・造形らしい柔らかさを出す */
function jitterGeometry(
  geo: THREE.BufferGeometry,
  amp: number,
  rand: () => number,
  scaleY = 1
): THREE.BufferGeometry {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const wave =
      Math.sin(x * 7.1 + y * 5.3) * 0.5 +
      Math.cos(z * 6.7 - x * 4.2) * 0.3 +
      (rand() - 0.5) * 0.4;
    pos.setXYZ(i, x + wave * amp, y + wave * amp * scaleY, z + wave * amp * 0.7);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** 2点間を結ぶ角材メッシュ（イーゼル用） */
function createBeamBetween(
  a: THREE.Vector3,
  b: THREE.Vector3,
  width: number,
  depth: number,
  mat: THREE.Material,
  track: TrackFn
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = Math.max(0.01, dir.length());
  const mesh = new THREE.Mesh(track(new THREE.BoxGeometry(width, len, depth)), mat);
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

interface BoltSegment {
  core: THREE.Mesh;
  glow: THREE.Mesh;
}

export function createPaintingExhibit(options: PaintingOptions = {}): PaintingExhibit {
  const rand = options.random ?? createSeededRandom(20261219);
  const withStand = options.withStand ?? true;

  const group = new THREE.Group();
  group.name = 'exhibit-painting';

  const disposables: Array<{ dispose: () => void }> = [];
  const track: TrackFn = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // --- テクスチャ生成 ---
  const weaveBump = track(createCanvasWeaveBump(rand));
  const calmTex = track(createCalmBackdropTexture(rand));
  const stormTex = track(createStormBackdropTexture(rand));
  const waterTex = track(createWaterStripTexture(rand));
  const runeTex = track(createRunesGlowTexture());
  const glowTex = track(createSoftGlowTexture());
  const woodTex = track(createWoodTexture(rand));
  const placardTex = track(createPlacardTexture());

  // --- マテリアル ---
  const woodMat = track(
    new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.62, metalness: 0.08 })
  );
  const goldMat = track(
    new THREE.MeshStandardMaterial({ color: 0xc99c45, roughness: 0.34, metalness: 0.78 })
  );
  const backMat = track(
    new THREE.MeshStandardMaterial({ color: 0x1b1512, roughness: 0.9, metalness: 0.02 })
  );
  const calmBackdropMat = track(
    new THREE.MeshStandardMaterial({
      map: calmTex,
      emissiveMap: calmTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.56,
      bumpMap: weaveBump,
      bumpScale: 0.008,
      roughness: 0.85,
    })
  );
  const stormBackdropMat = track(
    new THREE.MeshBasicMaterial({
      map: stormTex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
  );
  const waterMat = track(
    new THREE.MeshStandardMaterial({
      map: waterTex,
      emissiveMap: waterTex,
      emissive: new THREE.Color(0x88c8d8),
      emissiveIntensity: 0.4,
      color: new THREE.Color(0xffffff),
      bumpMap: weaveBump,
      bumpScale: 0.006,
      roughness: 0.42,
      metalness: 0.08,
    })
  );
  const sandMat = track(
    new THREE.MeshStandardMaterial({ color: 0xe6cf9a, roughness: 0.88, metalness: 0.02 })
  );
  const grassMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x5d9d4a,
      emissive: new THREE.Color(0x000000),
      emissiveIntensity: 0,
      roughness: 0.84,
      metalness: 0.02,
    })
  );
  const grassDarkMat = track(
    new THREE.MeshStandardMaterial({ color: 0x3b7638, roughness: 0.86, metalness: 0.02 })
  );
  const rockMat = track(
    new THREE.MeshStandardMaterial({ color: 0x5c5551, roughness: 0.92, metalness: 0.04 })
  );
  const trunkMat = track(
    new THREE.MeshStandardMaterial({ color: 0x5c3e2a, roughness: 0.9, metalness: 0.02 })
  );
  const wallMat = track(
    new THREE.MeshStandardMaterial({ color: 0xf4ead4, roughness: 0.82, metalness: 0.02 })
  );
  const roofMat = track(
    new THREE.MeshStandardMaterial({ color: 0xc25438, roughness: 0.72, metalness: 0.04 })
  );
  const whiteMat = track(
    new THREE.MeshStandardMaterial({ color: 0xf6f6f0, roughness: 0.7, metalness: 0.04 })
  );
  const windowMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffd27a,
      emissive: new THREE.Color(0xffaa33),
      emissiveIntensity: 0.45,
      roughness: 0.25,
    })
  );
  const veinMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x5ef8e8,
      transparent: true,
      opacity: 0,
    })
  );
  const runeMat = track(
    new THREE.MeshBasicMaterial({
      map: runeTex,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const cloudMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.25,
      roughness: 0.95,
    })
  );
  const picLightBarMat = track(
    new THREE.MeshBasicMaterial({ color: 0xfff0c8 })
  );
  const flashMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xe6e0ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const riftMat = track(
    new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0x55fff0,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const shockMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xd0aaff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const auraRimMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x9933ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );

  // --- 額縁本体とイーゼル（オプション） ---
  const frameHolder = new THREE.Group();
  const frameShakeGroup = new THREE.Group();
  frameHolder.add(frameShakeGroup);

  if (withStand) {
    const standGroup = new THREE.Group();
    const tiltGroup = new THREE.Group();
    tiltGroup.position.set(0, 0, 0.24);
    tiltGroup.rotation.x = -0.1;
    standGroup.add(tiltGroup);

    // 前脚2本（下から上へわずかにすぼまる）
    tiltGroup.add(
      createBeamBetween(
        new THREE.Vector3(-0.95, 0, 0),
        new THREE.Vector3(-0.56, 2.74, 0),
        0.075,
        0.075,
        woodMat,
        track
      )
    );
    tiltGroup.add(
      createBeamBetween(
        new THREE.Vector3(0.95, 0, 0),
        new THREE.Vector3(0.56, 2.74, 0),
        0.075,
        0.075,
        woodMat,
        track
      )
    );
    // 額を載せる横棚（前面に張り出す）
    const shelf = new THREE.Mesh(track(new THREE.BoxGeometry(2.38, 0.065, 0.42)), woodMat);
    shelf.position.set(0, 0.56, 0.16);
    tiltGroup.add(shelf);
    const shelfTrim = new THREE.Mesh(track(new THREE.BoxGeometry(2.42, 0.025, 0.04)), goldMat);
    shelfTrim.position.set(0, 0.57, 0.36);
    tiltGroup.add(shelfTrim);

    // 上部ストッパー横棒
    const topBar = new THREE.Mesh(track(new THREE.BoxGeometry(1.22, 0.06, 0.07)), woodMat);
    topBar.position.set(0, 2.5, 0);
    tiltGroup.add(topBar);

    // 後ろ脚（傾いた支柱の上部から床後方へ）
    const hingePos = new THREE.Vector3(0, 2.38, -0.04).applyAxisAngle(
      new THREE.Vector3(1, 0, 0),
      -0.1
    );
    hingePos.z += 0.24;
    const rearFoot = new THREE.Vector3(0, 0, -0.96);
    standGroup.add(createBeamBetween(rearFoot, hingePos, 0.075, 0.075, woodMat, track));

    // 開き止め横桟
    const tieA = new THREE.Vector3(0, 0.65, -0.02).applyAxisAngle(
      new THREE.Vector3(1, 0, 0),
      -0.1
    );
    tieA.z += 0.24;
    const tieB = new THREE.Vector3().lerpVectors(rearFoot, hingePos, 0.27);
    standGroup.add(createBeamBetween(tieA, tieB, 0.05, 0.03, goldMat, track));

    // 額縁を棚の上へセット（背面が前脚前面にピタッと沿う）
    frameHolder.position.set(0, 1.64, 0.26);
    tiltGroup.add(frameHolder);

    // 自動接地キャリブレーション（床 y = 0 ピッタリ）
    group.add(standGroup);
    group.updateMatrixWorld(true);
    const standBox = new THREE.Box3().setFromObject(standGroup);
    standGroup.position.y -= standBox.min.y;
  } else {
    frameHolder.position.set(0, 1.65, 0);
    group.add(frameHolder);
  }

  // --- シャドーボックス額縁 ---
  const outerW = CW + FRAME_THICK * 2;
  const outerH = CH + FRAME_THICK * 2;

  // 背板（木枠背面に密着・前面が BACK_Z = -0.22）
  const backBoard = new THREE.Mesh(
    track(new THREE.BoxGeometry(outerW - 0.02, outerH - 0.02, 0.04)),
    backMat
  );
  backBoard.position.z = BACK_Z - 0.02;
  frameShakeGroup.add(backBoard);

  // 上下左右の木枠
  const topBottomGeo = track(new THREE.BoxGeometry(outerW, FRAME_THICK, FRAME_DEPTH));
  const leftRightGeo = track(new THREE.BoxGeometry(FRAME_THICK, CH, FRAME_DEPTH));

  const topRail = new THREE.Mesh(topBottomGeo, woodMat);
  topRail.position.set(0, CH * 0.5 + FRAME_THICK * 0.5, BACK_Z + FRAME_DEPTH * 0.5);
  const bottomRail = new THREE.Mesh(topBottomGeo, woodMat);
  bottomRail.position.set(0, -CH * 0.5 - FRAME_THICK * 0.5, BACK_Z + FRAME_DEPTH * 0.5);
  const leftRail = new THREE.Mesh(leftRightGeo, woodMat);
  leftRail.position.set(-CW * 0.5 - FRAME_THICK * 0.5, 0, BACK_Z + FRAME_DEPTH * 0.5);
  const rightRail = new THREE.Mesh(leftRightGeo, woodMat);
  rightRail.position.set(CW * 0.5 + FRAME_THICK * 0.5, 0, BACK_Z + FRAME_DEPTH * 0.5);
  frameShakeGroup.add(topRail, bottomRail, leftRail, rightRail);

  // 内周の金モール（フィレット）と四隅飾り
  const goldHGeo = track(new THREE.BoxGeometry(CW + 0.08, 0.04, 0.06));
  const goldVGeo = track(new THREE.BoxGeometry(0.04, CH + 0.08, 0.06));
  const gTop = new THREE.Mesh(goldHGeo, goldMat);
  gTop.position.set(0, CH * 0.5 + 0.02, 0.13);
  const gBot = new THREE.Mesh(goldHGeo, goldMat);
  gBot.position.set(0, -CH * 0.5 - 0.02, 0.13);
  const gLeft = new THREE.Mesh(goldVGeo, goldMat);
  gLeft.position.set(-CW * 0.5 - 0.02, 0, 0.13);
  const gRight = new THREE.Mesh(goldVGeo, goldMat);
  gRight.position.set(CW * 0.5 + 0.02, 0, 0.13);
  frameShakeGroup.add(gTop, gBot, gLeft, gRight);

  const cornerGeo = track(new THREE.BoxGeometry(0.085, 0.085, 0.045));
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const rosette = new THREE.Mesh(cornerGeo, goldMat);
      rosette.position.set(sx * (CW * 0.5 + 0.085), sy * (CH * 0.5 + 0.085), 0.145);
      rosette.rotation.z = Math.PI * 0.25;
      frameShakeGroup.add(rosette);
    }
  }

  // 真鍮のタイトルプレート
  const placard = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.58, 0.125)),
    track(new THREE.MeshStandardMaterial({ map: placardTex, roughness: 0.32, metalness: 0.68 }))
  );
  placard.position.set(0, -CH * 0.5 - FRAME_THICK * 0.5, 0.148);
  frameShakeGroup.add(placard);

  // 額縁上のピクチャーライト（怪しい時に明滅・変色）
  const armGeo = track(new THREE.BoxGeometry(0.03, 0.03, 0.28));
  for (const sx of [-0.36, 0.36]) {
    const arm = new THREE.Mesh(armGeo, goldMat);
    arm.position.set(sx, CH * 0.5 + FRAME_THICK + 0.05, 0.06);
    frameShakeGroup.add(arm);
  }
  const lampTube = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.034, 0.034, 0.96, 12)),
    goldMat
  );
  lampTube.rotation.z = Math.PI * 0.5;
  lampTube.position.set(0, CH * 0.5 + FRAME_THICK + 0.05, 0.2);
  frameShakeGroup.add(lampTube);

  const lampStrip = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.84, 0.016, 0.025)),
    picLightBarMat
  );
  lampStrip.position.set(0, CH * 0.5 + FRAME_THICK + 0.02, 0.2);
  frameShakeGroup.add(lampStrip);

  // 内枠の怪しいオーラ縁取り（状態1・2で光る）
  const auraGlow = new THREE.Mesh(
    track(new THREE.PlaneGeometry(CW + 0.02, CH + 0.02)),
    auraRimMat
  );
  auraGlow.position.z = BACK_Z + 0.024;
  frameShakeGroup.add(auraGlow);

  // --- 背景レイヤー（裏板から 0.01 手前に出して Z-ファイティングを防止） ---
  const calmBg = new THREE.Mesh(track(new THREE.PlaneGeometry(CW, CH)), calmBackdropMat);
  calmBg.position.z = BACK_Z + 0.01;
  frameShakeGroup.add(calmBg);

  const stormBg = new THREE.Mesh(track(new THREE.PlaneGeometry(CW, CH)), stormBackdropMat);
  stormBg.position.z = BACK_Z + 0.018;
  frameShakeGroup.add(stormBg);

  // 怪しく浮かび上がる魔法陣
  const runeMesh = new THREE.Mesh(track(new THREE.PlaneGeometry(1.42, 1.42)), runeMat);
  runeMesh.position.set(0, 0.02, BACK_Z + 0.032);
  frameShakeGroup.add(runeMesh);

  // --- 雲レイヤー（穏やかに流れる → 嵐で暗く渦巻く） ---
  const clouds: Array<{ mesh: THREE.Group; baseX: number; speed: number; range: number; phase: number }> = [];
  const cloudPuffGeo = track(new THREE.SphereGeometry(1, 10, 8));
  const cloudSpecs: Array<[number, number, number, number, number]> = [
    [-0.78, 0.56, -0.14, 0.9, 0.045],
    [0.62, 0.6, -0.15, 1.05, 0.036],
    [0.05, 0.68, -0.16, 0.72, 0.028],
  ];
  for (let i = 0; i < cloudSpecs.length; i++) {
    const [cx, cy, cz, scale, speed] = cloudSpecs[i];
    const cGroup = new THREE.Group();
    const puffs: Array<[number, number, number, number]> = [
      [-0.14, 0, 0, 0.09],
      [0, 0.035, 0.01, 0.115],
      [0.14, 0, 0, 0.088],
      [0.06, -0.02, -0.01, 0.08],
    ];
    for (const [px, py, pz, pr] of puffs) {
      const m = new THREE.Mesh(cloudPuffGeo, cloudMat);
      m.position.set(px, py, pz);
      m.scale.set(pr * 1.35, pr * 0.72, pr * 0.45);
      cGroup.add(m);
    }
    cGroup.position.set(cx, cy, cz);
    cGroup.scale.setScalar(scale);
    frameShakeGroup.add(cGroup);
    clouds.push({ mesh: cGroup, baseX: cx, speed, range: 0.24, phase: i * 2.1 });
  }

  // --- のどかな島（浮遊する3Dジオラマ主体） ---
  const islandGroup = new THREE.Group();
  islandGroup.position.set(0, WATERLINE_Y, -0.09);
  frameShakeGroup.add(islandGroup);

  // 砂浜の縁
  const beachGeo = jitterGeometry(track(new THREE.CylinderGeometry(0.56, 0.6, 0.09, 20, 1)), 0.016, rand, 0.35);
  const beach = new THREE.Mesh(beachGeo, sandMat);
  beach.scale.set(1.02, 1, 0.34);
  beach.position.set(0, 0.03, 0);
  islandGroup.add(beach);

  // 緑の丘（2段）
  const hillMainGeo = jitterGeometry(
    track(new THREE.SphereGeometry(0.5, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.54)),
    0.022,
    rand,
    0.55
  );
  const hillMain = new THREE.Mesh(hillMainGeo, grassMat);
  hillMain.scale.set(0.95, 0.38, 0.33);
  hillMain.position.set(-0.06, 0.03, 0);
  islandGroup.add(hillMain);

  const hillRightGeo = jitterGeometry(
    track(new THREE.SphereGeometry(0.32, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.54)),
    0.018,
    rand,
    0.6
  );
  const hillRight = new THREE.Mesh(hillRightGeo, grassDarkMat);
  hillRight.scale.set(0.92, 0.54, 0.32);
  hillRight.position.set(0.28, 0.03, -0.01);
  islandGroup.add(hillRight);

  // 海岸の小さな岩
  const boulderGeo = track(new THREE.DodecahedronGeometry(0.055, 0));
  for (const [bx, by, bz, bs] of [
    [-0.44, 0.055, 0.04, 1.0],
    [-0.36, 0.045, 0.06, 0.68],
    [0.44, 0.055, 0.03, 0.9],
  ]) {
    const b = new THREE.Mesh(boulderGeo, rockMat);
    b.position.set(bx, by, bz);
    b.scale.set(bs * 1.2, bs * 0.72, bs * 0.85);
    islandGroup.add(b);
  }

  // 小さな白い家＋赤い三角屋根＋煙突
  const cottage = new THREE.Group();
  cottage.position.set(0.03, 0.16, 0.025);
  const houseBody = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 0.11, 0.11)), wallMat);
  houseBody.position.y = 0.055;
  cottage.add(houseBody);

  const roof = new THREE.Mesh(track(new THREE.ConeGeometry(0.155, 0.095, 4)), roofMat);
  roof.rotation.y = Math.PI * 0.25;
  roof.scale.set(1.08, 1, 0.78);
  roof.position.y = 0.155;
  cottage.add(roof);

  const chimney = new THREE.Mesh(track(new THREE.BoxGeometry(0.032, 0.065, 0.032)), rockMat);
  chimney.position.set(-0.045, 0.18, -0.01);
  cottage.add(chimney);

  const houseWinGeo = track(new THREE.PlaneGeometry(0.04, 0.042));
  const win1 = new THREE.Mesh(houseWinGeo, windowMat);
  win1.position.set(-0.042, 0.062, 0.058);
  const win2 = new THREE.Mesh(houseWinGeo, windowMat);
  win2.position.set(0.042, 0.062, 0.058);
  cottage.add(win1, win2);
  islandGroup.add(cottage);

  // 煙突ののどかな煙パフ
  const smokePuffs: Array<{ mesh: THREE.Mesh; offset: number }> = [];
  const smokeGeo = track(new THREE.SphereGeometry(0.024, 8, 8));
  const smokeMat = track(
    new THREE.MeshBasicMaterial({ color: 0xf4f2ec, transparent: true, opacity: 0.55 })
  );
  for (let i = 0; i < 3; i++) {
    const sm = new THREE.Mesh(smokeGeo, smokeMat);
    cottage.add(sm);
    smokePuffs.push({ mesh: sm, offset: i / 3 });
  }

  // 島のシンボルとなる大きな丸い木
  const bigTree = new THREE.Group();
  bigTree.position.set(-0.22, 0.14, 0.015);
  const bigTrunk = new THREE.Mesh(track(new THREE.CylinderGeometry(0.018, 0.03, 0.16, 7)), trunkMat);
  bigTrunk.position.y = 0.07;
  bigTrunk.rotation.z = 0.08;
  bigTree.add(bigTrunk);

  const leafGeo = track(new THREE.DodecahedronGeometry(0.095, 1));
  for (const [lx, ly, lz, ls, dark] of [
    [0, 0.19, 0.01, 1.0, false],
    [-0.07, 0.16, 0, 0.72, true],
    [0.065, 0.155, -0.01, 0.68, true],
  ] as Array<[number, number, number, number, boolean]>) {
    const lf = new THREE.Mesh(leafGeo, dark ? grassDarkMat : grassMat);
    lf.position.set(lx, ly, lz);
    lf.scale.set(ls * 1.15, ls * 0.9, ls * 0.78);
    bigTree.add(lf);
  }
  islandGroup.add(bigTree);

  // 小さな針葉樹2本
  const pineGeo = track(new THREE.ConeGeometry(0.052, 0.15, 6));
  for (const [tx, ty, tz, s] of [
    [-0.36, 0.14, -0.015, 0.85],
    [0.19, 0.19, -0.02, 0.78],
  ]) {
    const pine = new THREE.Mesh(pineGeo, grassDarkMat);
    pine.position.set(tx, ty + 0.04, tz);
    pine.scale.setScalar(s);
    islandGroup.add(pine);
  }

  // 右の岬に立つ小さな灯台
  const lighthouse = new THREE.Group();
  lighthouse.position.set(0.32, 0.18, -0.005);
  const lhBase = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.026, 0.042, 0.18, 10)),
    whiteMat
  );
  lhBase.position.y = 0.09;
  lighthouse.add(lhBase);
  const lhStripe = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.031, 0.035, 0.048, 10)),
    roofMat
  );
  lhStripe.position.y = 0.095;
  lighthouse.add(lhStripe);
  const lhBeacon = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.024, 0.024, 0.036, 8)),
    windowMat
  );
  lhBeacon.position.y = 0.198;
  lighthouse.add(lhBeacon);
  const lhRoof = new THREE.Mesh(track(new THREE.ConeGeometry(0.036, 0.045, 8)), roofMat);
  lhRoof.position.y = 0.236;
  lighthouse.add(lhRoof);
  islandGroup.add(lighthouse);

  // 浮上時に現れるゴツゴツした岩盤の底面＋光る鉱脈
  const undersideGroup = new THREE.Group();
  undersideGroup.visible = false;
  islandGroup.add(undersideGroup);

  const underConeGeo = jitterGeometry(
    track(new THREE.ConeGeometry(0.55, 0.4, 14, 4)),
    0.032,
    rand,
    0.6
  );
  underConeGeo.rotateX(Math.PI);
  const underCone = new THREE.Mesh(underConeGeo, rockMat);
  underCone.scale.set(1.0, 1.0, 0.34);
  underCone.position.set(0, -0.2, 0);
  undersideGroup.add(underCone);

  const crystalGeo = track(new THREE.OctahedronGeometry(0.042, 0));
  for (const [vx, vy, vz, vs] of [
    [-0.18, -0.14, 0.09, 0.9],
    [0.0, -0.32, 0.04, 1.35],
    [0.16, -0.17, 0.08, 0.85],
    [-0.08, -0.24, 0.08, 0.72],
  ]) {
    const cr = new THREE.Mesh(crystalGeo, veinMat);
    cr.position.set(vx, vy, vz);
    cr.scale.set(vs * 0.65, vs * 1.6, vs * 0.65);
    cr.rotation.z = (rand() - 0.5) * 0.6;
    undersideGroup.add(cr);
  }

  // --- 前景の海面と水面の裂け目・ヨット ---
  const waterStrip = new THREE.Mesh(
    track(new THREE.PlaneGeometry(CW, WATER_HEIGHT)),
    waterMat
  );
  waterStrip.position.set(0, WATERLINE_Y - WATER_HEIGHT * 0.5, WATER_Z);
  frameShakeGroup.add(waterStrip);

  // 島が抜けた水面に開く光の裂け目
  const riftGlow = new THREE.Mesh(track(new THREE.PlaneGeometry(1.38, 0.32)), riftMat);
  riftGlow.position.set(0, WATERLINE_Y - 0.01, WATER_Z + 0.015);
  frameShakeGroup.add(riftGlow);

  // のどかな小さなヨット
  const boat = new THREE.Group();
  const hull = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 0.045, 0.055)), trunkMat);
  hull.position.y = 0.015;
  boat.add(hull);
  const mast = new THREE.Mesh(track(new THREE.CylinderGeometry(0.006, 0.007, 0.17, 6)), trunkMat);
  mast.position.set(0.01, 0.1, 0);
  boat.add(mast);
  const sailShape = new THREE.Shape();
  sailShape.moveTo(0, 0);
  sailShape.lineTo(0.09, 0.01);
  sailShape.lineTo(0, 0.13);
  sailShape.closePath();
  const sail = new THREE.Mesh(track(new THREE.ShapeGeometry(sailShape)), whiteMat);
  sail.position.set(0.015, 0.045, 0.005);
  boat.add(sail);
  boat.position.set(-0.76, WATERLINE_Y - 0.11, WATER_Z + 0.06);
  frameShakeGroup.add(boat);

  // --- 浮遊する岩片（状態2で島の周りを公転） ---
  const debris: Array<{
    mesh: THREE.Mesh;
    angle: number;
    radiusX: number;
    radiusZ: number;
    yOff: number;
    speed: number;
  }> = [];
  const debrisGeo = track(new THREE.DodecahedronGeometry(0.042, 0));
  for (let i = 0; i < 8; i++) {
    const d = new THREE.Mesh(debrisGeo, i % 3 === 0 ? veinMat : rockMat);
    const s = 0.55 + rand() * 0.9;
    d.scale.set(s, s * 0.72, s * 0.8);
    d.visible = false;
    frameShakeGroup.add(d);
    debris.push({
      mesh: d,
      angle: (i / 8) * Math.PI * 2,
      radiusX: 0.42 + rand() * 0.36,
      radiusZ: 0.14 + rand() * 0.14,
      yOff: -0.26 + rand() * 0.28,
      speed: 0.9 + rand() * 0.7,
    });
  }

  // --- 不穏な胞子・光の粒子（Points） ---
  const moteCount = 64;
  const motePositions = new Float32Array(moteCount * 3);
  const moteSeeds = new Float32Array(moteCount);
  for (let i = 0; i < moteCount; i++) {
    motePositions[i * 3] = (rand() - 0.5) * 1.9;
    motePositions[i * 3 + 1] = WATERLINE_Y + rand() * 1.1;
    motePositions[i * 3 + 2] = 0.05 + rand() * 0.28;
    moteSeeds[i] = rand();
  }
  const moteGeo = track(new THREE.BufferGeometry());
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
  const moteMat = track(
    new THREE.PointsMaterial({
      map: glowTex,
      color: 0x86fff2,
      size: 0.075,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const motes = new THREE.Points(moteGeo, moteMat);
  frameShakeGroup.add(motes);

  // --- 3D分岐ライトニング（Cylinderプールで太さと発光を確実に描画） ---
  const boltGroup = new THREE.Group();
  boltGroup.visible = false;
  frameShakeGroup.add(boltGroup);

  const boltCoreGeo = track(new THREE.CylinderGeometry(1, 1, 1, 6));
  const boltCoreMat = track(new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const boltGlowMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xa266ff,
      transparent: true,
      opacity: 0.75,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );

  const makeSegment = (): BoltSegment => {
    const core = new THREE.Mesh(boltCoreGeo, boltCoreMat);
    const glow = new THREE.Mesh(boltCoreGeo, boltGlowMat);
    boltGroup.add(core, glow);
    return { core, glow };
  };

  const mainBoltSegs: BoltSegment[] = Array.from({ length: 9 }, makeSegment);
  const forkBoltSegs: BoltSegment[][] = [
    Array.from({ length: 4 }, makeSegment),
    Array.from({ length: 4 }, makeSegment),
    Array.from({ length: 4 }, makeSegment),
  ];
  const underArcSegs: BoltSegment[] = Array.from({ length: 4 }, makeSegment);

  // 落雷の衝撃波リングとキャンバスフラッシュ
  const shockRing = new THREE.Mesh(track(new THREE.RingGeometry(0.18, 0.25, 24)), shockMat);
  shockRing.position.set(0, 0.2, 0.25);
  frameShakeGroup.add(shockRing);

  const flashOverlay = new THREE.Mesh(track(new THREE.PlaneGeometry(CW, CH)), flashMat);
  flashOverlay.position.z = 0.28;
  frameShakeGroup.add(flashOverlay);

  // --- 共通一時ベクトル ---
  const upAxis = new THREE.Vector3(0, 1, 0);
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();

  const aimSegment = (seg: BoltSegment, a: THREE.Vector3, b: THREE.Vector3, coreR: number, glowR: number) => {
    tmpDir.subVectors(b, a);
    const len = Math.max(0.01, tmpDir.length());
    tmpDir.normalize();
    const midX = (a.x + b.x) * 0.5;
    const midY = (a.y + b.y) * 0.5;
    const midZ = (a.z + b.z) * 0.5;

    seg.core.position.set(midX, midY, midZ);
    seg.core.quaternion.setFromUnitVectors(upAxis, tmpDir);
    seg.core.scale.set(coreR, len, coreR);

    seg.glow.position.set(midX, midY, midZ);
    seg.glow.quaternion.copy(seg.core.quaternion);
    seg.glow.scale.set(glowR, len * 1.03, glowR);
  };

  const buildPolylineBolt = (
    segs: BoltSegment[],
    start: THREE.Vector3,
    end: THREE.Vector3,
    jitter: number,
    coreR: number,
    glowR: number
  ): THREE.Vector3[] => {
    const pts: THREE.Vector3[] = [];
    const n = segs.length;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const p = new THREE.Vector3().lerpVectors(start, end, t);
      if (i > 0 && i < n) {
        const env = Math.sin(t * Math.PI);
        p.x += (rand() - 0.5) * jitter * env;
        p.z += (rand() - 0.5) * jitter * 0.45 * env;
      }
      pts.push(p);
    }
    for (let i = 0; i < n; i++) {
      aimSegment(segs[i], pts[i], pts[i + 1], coreR * (1 - (i / n) * 0.3), glowR * (1 - (i / n) * 0.25));
    }
    return pts;
  };

  // --- 状態管理 ---
  let touchCount = 0;
  let elapsed = 0;
  let stormBlend = 0; // 0: のどか, 0.62: 怪しく光る, 1.0: 嵐＆浮遊
  let liftProgress = 0; // 0: 水面, 1: 完全浮上
  let flashTimer = 0;
  let strikeCooldown = 0;
  let shakeIntensity = 0;
  let shockAge = 1;

  const strikeTargets = [
    new THREE.Vector3(0.32, 0.41, 0), // 灯台
    new THREE.Vector3(-0.22, 0.34, 0.02), // 大木
    new THREE.Vector3(0.03, 0.32, 0.03), // 小さな家
  ];

  const triggerLightning = () => {
    flashTimer = 0.26;
    shakeIntensity = 0.065;
    shockAge = 0;
    strikeCooldown = 1.15 + rand() * 1.25;

    const targetLocal = strikeTargets[Math.floor(rand() * strikeTargets.length)];
    tmpA.set((rand() - 0.5) * 0.42, 0.72, -0.04);
    tmpB.copy(targetLocal).add(islandGroup.position);
    tmpB.z += 0.04;

    const mainPts = buildPolylineBolt(mainBoltSegs, tmpA, tmpB, 0.36, 0.015, 0.042);

    // 枝分かれライトニング3本
    for (let f = 0; f < forkBoltSegs.length; f++) {
      const origin = mainPts[Math.min(mainPts.length - 2, 2 + f * 2)];
      const forkEnd = origin.clone().add(
        new THREE.Vector3((f % 2 === 0 ? -1 : 1) * (0.24 + rand() * 0.2), -0.26 - rand() * 0.22, 0.04)
      );
      buildPolylineBolt(forkBoltSegs[f], origin, forkEnd, 0.14, 0.007, 0.022);
    }

    // 海面の裂け目から浮いた島の底面へ跳ねる逆放電
    const riftStart = new THREE.Vector3((rand() - 0.5) * 0.24, WATERLINE_Y + 0.01, WATER_Z + 0.03);
    const bottomTip = new THREE.Vector3(
      islandGroup.position.x,
      islandGroup.position.y - 0.34,
      islandGroup.position.z
    );
    buildPolylineBolt(underArcSegs, riftStart, bottomTip, 0.18, 0.009, 0.028);

    shockRing.position.copy(tmpB);
    shockRing.position.z += 0.04;
    boltGroup.visible = true;
  };

  const onTouch = () => {
    touchCount += 1;
    if (touchCount === 1) {
      shakeIntensity = 0.028;
      strikeCooldown = 0.8;
    } else {
      triggerLightning();
    }
  };

  // 色補間用の作業カラー
  const colWaterCalm = new THREE.Color(0xffffff);
  const colWaterOminous = new THREE.Color(0x525782);
  const colWaterStorm = new THREE.Color(0x282044);
  const colGrassCalm = new THREE.Color(0x5d9d4a);
  const colGrassStorm = new THREE.Color(0x2c4a46);
  const colCloudCalm = new THREE.Color(0xffffff);
  const colCloudOminous = new THREE.Color(0x5a4c78);
  const colCloudStorm = new THREE.Color(0x291e3c);
  const colWinWarm = new THREE.Color(0xffaa33);
  const colWinOminous = new THREE.Color(0xff2978);
  const colWinStorm = new THREE.Color(0x88fff2);
  const colLightCalm = new THREE.Color(0xfff0c8);
  const colLightOminous = new THREE.Color(0xc56bff);
  const tmpColor = new THREE.Color();

  const update = (dt: number) => {
    elapsed += dt;
    const isOminous = touchCount === 1;
    const isStorm = touchCount >= 2;
    const lerpK = Math.min(1, dt * 3.5);
    const fastLerpK = Math.min(1, dt * 5.2);

    // 嵐ブレンドと浮上進捗
    const targetStorm = isStorm ? 1.0 : isOminous ? 0.62 : 0;
    stormBlend = THREE.MathUtils.lerp(stormBlend, targetStorm, lerpK);

    const targetLift = isStorm ? 1.0 : 0;
    liftProgress = THREE.MathUtils.lerp(liftProgress, targetLift, isStorm ? Math.min(1, dt * 2.6) : lerpK);

    // 背景・海面・草木・雲の色シフト
    stormBackdropMat.opacity = stormBlend;
    waterTex.offset.x = (elapsed * (isStorm ? 0.08 : isOminous ? 0.032 : 0.015)) % 1;

    if (stormBlend <= 0.62) {
      const k = stormBlend / 0.62;
      waterMat.color.lerpColors(colWaterCalm, colWaterOminous, k);
      cloudMat.color.lerpColors(colCloudCalm, colCloudOminous, k);
    } else {
      const k = (stormBlend - 0.62) / 0.38;
      waterMat.color.lerpColors(colWaterOminous, colWaterStorm, k);
      cloudMat.color.lerpColors(colCloudOminous, colCloudStorm, k);
    }
    grassMat.color.lerpColors(colGrassCalm, colGrassStorm, stormBlend);
    grassMat.emissive.setHex(isStorm ? 0x260f3d : isOminous ? 0x1a3030 : 0x000000);
    grassMat.emissiveIntensity = stormBlend * (0.28 + Math.sin(elapsed * 5) * 0.08);

    // 島の浮上＋額縁前へのポップアウト
    const bob = isStorm ? Math.sin(elapsed * 2.4) * 0.045 : 0;
    const liftY = liftProgress * 0.44 + bob;
    const popT = THREE.MathUtils.smoothstep(liftProgress, 0.2, 1.0);
    islandGroup.position.y = WATERLINE_Y + liftY;
    islandGroup.position.z = THREE.MathUtils.lerp(-0.09, 0.2, popT);
    islandGroup.rotation.z = isStorm ? Math.sin(elapsed * 1.7) * 0.055 : 0;
    islandGroup.rotation.y = isStorm ? Math.sin(elapsed * 1.1) * 0.075 : 0;

    // 岩盤の底面は浮上に合わせて水面から引き抜かれるように出現
    const underVisible = liftProgress > 0.02;
    undersideGroup.visible = underVisible;
    if (underVisible) {
      undersideGroup.scale.y = Math.min(1, Math.max(0.05, liftY / 0.38));
    }

    // 鉱脈・魔法陣・水面裂け目・フレームオーラの脈動
    const pulse = 0.72 + Math.sin(elapsed * (isStorm ? 8.5 : 3.2)) * 0.28;
    veinMat.opacity = isStorm ? 0.85 * pulse : isOminous ? 0.5 * pulse : 0;
    runeMat.opacity = isStorm ? 0.88 * pulse : isOminous ? 0.54 * pulse : 0;
    runeMesh.rotation.z += dt * (isStorm ? 1.1 : isOminous ? 0.38 : 0.05);
    const runeScale = isStorm ? 1.06 + Math.sin(elapsed * 4) * 0.06 : 0.94;
    runeMesh.scale.setScalar(runeScale);

    riftMat.opacity = THREE.MathUtils.clamp(liftProgress * 0.92 * pulse, 0, 1);
    riftGlow.scale.set(0.85 + liftProgress * 0.4, 0.75 + liftProgress * 0.5, 1);

    auraRimMat.opacity = isStorm ? 0.34 * pulse : isOminous ? 0.22 * pulse : 0;

    // 窓・灯台・ピクチャーライトの変化
    if (isStorm) {
      windowMat.emissive.lerpColors(colWinOminous, colWinStorm, flashTimer > 0 ? 1 : 0.3 + 0.3 * Math.sin(elapsed * 9));
      windowMat.emissiveIntensity = flashTimer > 0 ? 4.2 : 1.8 + Math.sin(elapsed * 9) * 0.6;
      const flicker = Math.sin(elapsed * 29) > 0.25 ? 0.8 : 1.0;
      tmpColor.lerpColors(colLightOminous, colWinStorm, flashTimer > 0 ? 1 : 0);
      picLightBarMat.color.copy(tmpColor).multiplyScalar(flicker);
    } else if (isOminous) {
      windowMat.emissive.lerp(colWinOminous, fastLerpK);
      windowMat.emissiveIntensity = 1.65 + Math.sin(elapsed * 4.5) * 0.55;
      picLightBarMat.color.lerp(colLightOminous, fastLerpK);
    } else {
      windowMat.emissive.lerp(colWinWarm, fastLerpK);
      windowMat.emissiveIntensity = 0.45 + Math.sin(elapsed * 1.6) * 0.08;
      picLightBarMat.color.lerp(colLightCalm, fastLerpK);
    }

    // 煙突ののどかな煙パフ（嵐では薄く吹き飛ぶ）
    smokeMat.opacity = THREE.MathUtils.lerp(0.55, 0.12, stormBlend);
    for (const s of smokePuffs) {
      const t = (elapsed * (isStorm ? 1.4 : 0.32) + s.offset) % 1;
      s.mesh.position.set(
        -0.045 + Math.sin(t * 5) * 0.02 + t * (isStorm ? 0.22 : 0.06),
        0.22 + t * 0.22,
        -0.01
      );
      s.mesh.scale.setScalar(0.65 + t * 1.1);
    }

    // 雲とヨットのアニメーション
    for (const c of clouds) {
      const spd = c.speed * (isStorm ? 2.4 : isOminous ? 1.5 : 1);
      c.mesh.position.x = c.baseX + Math.sin(elapsed * spd * 4 + c.phase) * c.range;
    }
    const boatXBase = isStorm ? -0.88 : -0.76;
    boat.position.x = THREE.MathUtils.lerp(boat.position.x, boatXBase, lerpK);
    boat.position.y = WATERLINE_Y - 0.11 + Math.sin(elapsed * (isStorm ? 5.2 : 1.7)) * (isStorm ? 0.028 : 0.01);
    boat.rotation.z = Math.sin(elapsed * (isStorm ? 6.0 : 1.4)) * (isStorm ? 0.28 : 0.055);

    // 浮遊する岩片の公転
    for (const d of debris) {
      d.mesh.visible = liftProgress > 0.12;
      if (d.mesh.visible) {
        d.angle += dt * d.speed;
        d.mesh.position.set(
          islandGroup.position.x + Math.cos(d.angle) * d.radiusX * liftProgress,
          islandGroup.position.y + d.yOff + Math.sin(d.angle * 2.2) * 0.05,
          islandGroup.position.z + Math.sin(d.angle) * d.radiusZ
        );
        d.mesh.rotation.x += dt * 1.4;
        d.mesh.rotation.y += dt * 1.8;
      }
    }

    // 怪しい胞子／光の粒
    moteMat.opacity = isStorm ? 0.85 : isOminous ? 0.55 : 0;
    if (moteMat.opacity > 0.01) {
      const attr = moteGeo.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      const riseSpeed = isStorm ? 0.55 : 0.22;
      for (let i = 0; i < moteCount; i++) {
        arr[i * 3 + 1] += dt * riseSpeed * (0.6 + moteSeeds[i] * 0.8);
        arr[i * 3] += Math.sin(elapsed * 2 + moteSeeds[i] * 12) * dt * 0.08;
        if (arr[i * 3 + 1] > 0.78) {
          arr[i * 3 + 1] = WATERLINE_Y - 0.05;
          arr[i * 3] = (moteSeeds[i] - 0.5) * 1.65;
        }
      }
      attr.needsUpdate = true;
    }

    // 定期落雷
    if (isStorm) {
      strikeCooldown -= dt;
      if (strikeCooldown <= 0) {
        triggerLightning();
      }
    }

    // 落雷フラッシュとボルト表示
    if (flashTimer > 0) {
      flashTimer = Math.max(0, flashTimer - dt);
      const ratio = flashTimer / 0.26;
      boltGroup.visible = flashTimer > 0.08;
      boltGlowMat.opacity = ratio * 0.85;
      flashMat.opacity = Math.pow(ratio, 2.2) * 0.78;
      cloudMat.emissive.setHex(0xb39eff);
      cloudMat.emissiveIntensity = ratio * 1.6;
    } else {
      boltGroup.visible = false;
      flashMat.opacity = 0;
      cloudMat.emissive.setHex(isStorm ? 0x3b1f66 : 0xffffff);
      cloudMat.emissiveIntensity = isStorm ? 0.25 : isOminous ? 0.12 : 0.25;
    }

    // 衝撃波リング
    if (shockAge < 0.5) {
      shockAge += dt;
      const p = shockAge / 0.5;
      shockRing.scale.setScalar(0.3 + p * 2.4);
      shockMat.opacity = (1 - p) * 0.82;
    } else {
      shockMat.opacity = 0;
    }

    // 額縁のがたつき（rand() を消費しない決定論的な揺れ）
    if (shakeIntensity > 0.001) {
      frameShakeGroup.position.set(
        Math.sin(elapsed * 97.3) * shakeIntensity * 0.5,
        Math.cos(elapsed * 113.7) * shakeIntensity * 0.5,
        0
      );
      shakeIntensity *= Math.pow(0.015, dt);
    } else {
      frameShakeGroup.position.set(0, 0, 0);
      shakeIntensity = 0;
    }
  
  };

  const dispose = () => {
    disposables.forEach((d) => d.dispose());
  };

  return { id: 'painting', group, onTouch, update, dispose };
}