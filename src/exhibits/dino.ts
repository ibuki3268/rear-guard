import * as THREE from 'three';

export interface DinoExhibit {
  id: 'dino';
  group: THREE.Group;
  onTouch: () => void;
  update: (dt: number) => void;
  dispose: () => void;
}

export interface DinoOptions {
  random?: () => number;
}

type TrackFn = <T extends { dispose: () => void }>(item: T) => T;

function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** ポリラインをX座標で線形補間するヘルパー */
function samplePolylineY(pts: Array<[number, number]>, x: number): number {
  const sorted = [...pts].sort((a, b) => a[0] - b[0]);
  if (x <= sorted[0][0]) return sorted[0][1];
  if (x >= sorted[sorted.length - 1][0]) return sorted[sorted.length - 1][1];
  for (let i = 0; i < sorted.length - 1; i++) {
    const [x0, y0] = sorted[i];
    const [x1, y1] = sorted[i + 1];
    if (x >= x0 && x <= x1) {
      const t = (x - x0) / Math.max(1e-5, x1 - x0);
      return THREE.MathUtils.lerp(y0, y1, t);
    }
  }
  return sorted[0][1];
}

/**
 * ジオメトリの三角形を一律に4分割（中点分割）して、3Dスカルプトが滑らかに入る密度に引き上げる
 * 連続関数で頂点変位する前提ならクラック（隙間）は発生しない
 */
function subdivideBufferGeometry(source: THREE.BufferGeometry, iterations: number): THREE.BufferGeometry {
  let geo = source.index ? source.toNonIndexed() : source.clone();
  for (let iter = 0; iter < iterations; iter++) {
    const posAttr = geo.attributes.position;
    const uvAttr = geo.attributes.uv;
    const triCount = Math.floor(posAttr.count / 3);
    const outPos = new Float32Array(triCount * 12 * 3);
    const outUv = uvAttr ? new Float32Array(triCount * 12 * 2) : null;

    let pOff = 0;
    let uOff = 0;
    const pushV = (x: number, y: number, z: number, u: number, v: number) => {
      outPos[pOff++] = x;
      outPos[pOff++] = y;
      outPos[pOff++] = z;
      if (outUv) {
        outUv[uOff++] = u;
        outUv[uOff++] = v;
      }
    };

    for (let t = 0; t < triCount; t++) {
      const i0 = t * 3;
      const i1 = i0 + 1;
      const i2 = i0 + 2;

      const x0 = posAttr.getX(i0), y0 = posAttr.getY(i0), z0 = posAttr.getZ(i0);
      const x1 = posAttr.getX(i1), y1 = posAttr.getY(i1), z1 = posAttr.getZ(i1);
      const x2 = posAttr.getX(i2), y2 = posAttr.getY(i2), z2 = posAttr.getZ(i2);

      const u0 = uvAttr ? uvAttr.getX(i0) : 0, v0 = uvAttr ? uvAttr.getY(i0) : 0;
      const u1 = uvAttr ? uvAttr.getX(i1) : 0, v1 = uvAttr ? uvAttr.getY(i1) : 0;
      const u2 = uvAttr ? uvAttr.getX(i2) : 0, v2 = uvAttr ? uvAttr.getY(i2) : 0;

      const x01 = (x0 + x1) * 0.5, y01 = (y0 + y1) * 0.5, z01 = (z0 + z1) * 0.5;
      const x12 = (x1 + x2) * 0.5, y12 = (y1 + y2) * 0.5, z12 = (z1 + z2) * 0.5;
      const x20 = (x2 + x0) * 0.5, y20 = (y2 + y0) * 0.5, z20 = (z2 + z0) * 0.5;

      const u01 = (u0 + u1) * 0.5, v01 = (v0 + v1) * 0.5;
      const u12 = (u1 + u2) * 0.5, v12 = (v1 + v2) * 0.5;
      const u20 = (u2 + u0) * 0.5, v20 = (v2 + v0) * 0.5;

      pushV(x0, y0, z0, u0, v0);
      pushV(x01, y01, z01, u01, v01);
      pushV(x20, y20, z20, u20, v20);

      pushV(x01, y01, z01, u01, v01);
      pushV(x1, y1, z1, u1, v1);
      pushV(x12, y12, z12, u12, v12);

      pushV(x20, y20, z20, u20, v20);
      pushV(x12, y12, z12, u12, v12);
      pushV(x2, y2, z2, u2, v2);

      pushV(x01, y01, z01, u01, v01);
      pushV(x12, y12, z12, u12, v12);
      pushV(x20, y20, z20, u20, v20);
    }

    const next = new THREE.BufferGeometry();
    next.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
    if (outUv) {
      next.setAttribute('uv', new THREE.BufferAttribute(outUv, 2));
    }
    geo.dispose();
    geo = next;
  }
  return geo;
}

/** 1024px 化石テクスチャ（胴体・頭蓋骨ともに同じ暗褐色トーンで統一し、頭蓋骨は凹凸密度と暗部溝のみ強化） */
function createFossilTextures(
  rand: () => number,
  baseHex: string,
  warmHex: string,
  dustHex: string,
  style: 'skull' | 'body'
) {
  const size = 1024;
  const cCanvas = document.createElement('canvas');
  cCanvas.width = size;
  cCanvas.height = size;
  const cCtx = cCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  const bCanvas = document.createElement('canvas');
  bCanvas.width = size;
  bCanvas.height = size;
  const bCtx = bCanvas.getContext('2d')!;

  cCtx.fillStyle = baseHex;
  cCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = style === 'skull' ? '#bebebe' : '#b4b4b4';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  const blotchCount = style === 'skull' ? 300 : 180;
  for (let i = 0; i < blotchCount; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 18 + rand() * (style === 'skull' ? 92 : 105);
    const grad = cCtx.createRadialGradient(x, y, 2, x, y, rad);
    const pick = rand();
    if (pick > 0.68) {
      // 明るい埃ハイライトは頭も胴体と同程度に抑えて色浮きを防ぐ
      grad.addColorStop(0, `${dustHex}${style === 'skull' ? '34' : '44'}`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
    } else if (pick > 0.34) {
      grad.addColorStop(0, `${warmHex}42`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
    } else {
      grad.addColorStop(0, style === 'skull' ? 'rgba(9, 5, 3, 0.56)' : 'rgba(14, 8, 4, 0.46)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
    }
    cCtx.fillStyle = grad;
    cCtx.beginPath();
    cCtx.arc(x, y, rad, 0, Math.PI * 2);
    cCtx.fill();

    if (style === 'skull') {
      const bGrad = bCtx.createRadialGradient(x, y, 2, x, y, rad * 0.78);
      if (pick > 0.52) {
        bGrad.addColorStop(0, 'rgba(208, 208, 208, 0.24)');
      } else {
        bGrad.addColorStop(0, 'rgba(28, 28, 28, 0.32)');
      }
      bGrad.addColorStop(1, 'rgba(128, 128, 128, 0)');
      bCtx.fillStyle = bGrad;
      bCtx.beginPath();
      bCtx.arc(x, y, rad * 0.78, 0, Math.PI * 2);
      bCtx.fill();
    }
  }

  // 骨繊維の筋
  const streakCount = style === 'skull' ? 540 : 900;
  for (let i = 0; i < streakCount; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const h = 36 + rand() * 140;
    const w = 1 + rand() * (style === 'skull' ? 2.2 : 3.2);
    const light = rand() > 0.56;
    if (style === 'body') {
      cCtx.fillStyle = light ? 'rgba(142, 102, 70, 0.08)' : 'rgba(14, 8, 5, 0.16)';
      cCtx.fillRect(x, y, w, h);
      bCtx.fillStyle = light ? 'rgba(175,175,175,0.2)' : 'rgba(55,55,55,0.22)';
      bCtx.fillRect(x, y, w, h);
    } else {
      cCtx.fillStyle = light ? 'rgba(156, 114, 78, 0.065)' : 'rgba(10, 6, 4, 0.22)';
      cCtx.fillRect(x, y, h * 0.42, w);
      bCtx.fillStyle = light ? 'rgba(196,196,196,0.22)' : 'rgba(38,38,38,0.34)';
      bCtx.fillRect(x, y, h * 0.42, w);
    }
  }

  // 多孔質クレーター凹凸（明るさ差ではなく暗部ピット＋バンプで質感を出す）
  const poreCount = style === 'skull' ? 28000 : 14000;
  for (let i = 0; i < poreCount; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.65 + rand() * (style === 'skull' ? 4.2 : 3.2);
    const dark = rand() > (style === 'skull' ? 0.42 : 0.42);
    cCtx.fillStyle = dark
      ? style === 'skull'
        ? 'rgba(10, 6, 4, 0.48)'
        : 'rgba(12, 7, 4, 0.36)'
      : style === 'skull'
        ? 'rgba(148, 108, 76, 0.16)'
        : 'rgba(148, 108, 76, 0.14)';
    cCtx.beginPath();
    cCtx.arc(x, y, r, 0, Math.PI * 2);
    cCtx.fill();

    const rv = Math.floor(dark ? 204 + rand() * 48 : 118 + rand() * 60);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(x, y, r * 1.4, r * 1.4);

    const bv = Math.floor(dark ? (style === 'skull' ? 16 : 65) + rand() * 34 : 182 + rand() * 72);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, r, r);
  }

  // 微細クラック・縫合線らしい折れ割れ
  cCtx.lineCap = 'round';
  bCtx.lineCap = 'round';
  const crackCount = style === 'skull' ? 210 : 95;
  for (let i = 0; i < crackCount; i++) {
    let x = rand() * size;
    let y = rand() * size;
    const lw = 0.65 + rand() * (style === 'skull' ? 2.2 : 1.7);
    cCtx.strokeStyle = `rgba(8, 4, 3, ${style === 'skull' ? 0.56 + rand() * 0.38 : 0.4 + rand() * 0.38})`;
    cCtx.lineWidth = lw;
    bCtx.strokeStyle = 'rgba(8, 8, 8, 0.94)';
    bCtx.lineWidth = lw + 1.0;
    cCtx.beginPath();
    bCtx.beginPath();
    cCtx.moveTo(x, y);
    bCtx.moveTo(x, y);
    const steps = 4 + Math.floor(rand() * 8);
    for (let s = 0; s < steps; s++) {
      x += (rand() - 0.5) * 44;
      y += (rand() - 0.5) * 30;
      cCtx.lineTo(x, y);
      bCtx.lineTo(x, y);
    }
    cCtx.stroke();
    bCtx.stroke();
  }

  const map = new THREE.CanvasTexture(cCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;

  const bumpMap = new THREE.CanvasTexture(bCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;

  return { map, roughnessMap, bumpMap };
}

/** 牙用グラデーションテクスチャ（暗い口内でも1本ずつ立体的に浮かぶ琥珀褐色〜艶黒エナメル） */
function createToothEnamelTexture() {
  const w = 256;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0.0, '#9e754a');
  grad.addColorStop(0.24, '#704b2a');
  grad.addColorStop(0.5, '#3b2618');
  grad.addColorStop(0.76, '#1f1510');
  grad.addColorStop(1.0, '#0f0b09');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(255, 224, 184, 0.09)';
  for (let y = 0; y < h; y += 5) {
    ctx.fillRect(0, y, w, 1.5);
  }
  ctx.fillStyle = 'rgba(10, 6, 4, 0.25)';
  for (let y = 2; y < h; y += 9) {
    ctx.fillRect(0, y, w * 0.65, 1.2);
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

/** 博物館の段差付き石灰岩（ライムストーン）台座テクスチャ（眩しすぎない落ち着きトーン） */
function createLimestoneTexture(rand: () => number) {
  const size = 512;
  const cCanvas = document.createElement('canvas');
  cCanvas.width = size;
  cCanvas.height = size;
  const cCtx = cCanvas.getContext('2d')!;

  const bCanvas = document.createElement('canvas');
  bCanvas.width = size;
  bCanvas.height = size;
  const bCtx = bCanvas.getContext('2d')!;

  cCtx.fillStyle = '#b6aa96';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 5) {
    const shade = 158 + Math.floor((rand() - 0.5) * 32);
    cCtx.fillStyle = `rgb(${shade + 8}, ${shade}, ${shade - 16})`;
    cCtx.fillRect(0, y, size, 3 + rand() * 5);
    const bv = 95 + Math.floor(rand() * 55);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(0, y, size, 3 + rand() * 5);
  }

  cCtx.strokeStyle = 'rgba(72, 62, 48, 0.25)';
  bCtx.strokeStyle = 'rgba(30, 30, 30, 0.5)';
  for (let i = 0; i < 16; i++) {
    const y = rand() * size;
    cCtx.lineWidth = 1 + rand() * 1.4;
    bCtx.lineWidth = 2;
    cCtx.beginPath();
    bCtx.beginPath();
    cCtx.moveTo(0, y);
    bCtx.moveTo(0, y);
    cCtx.lineTo(size, y + (rand() - 0.5) * 14);
    bCtx.lineTo(size, y + (rand() - 0.5) * 14);
    cCtx.stroke();
    bCtx.stroke();
  }

  for (let i = 0; i < 5000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 1 + rand() * 3.5;
    cCtx.fillStyle = rand() > 0.5 ? 'rgba(84, 72, 58, 0.18)' : 'rgba(232, 224, 210, 0.14)';
    cCtx.fillRect(x, y, r, r);
  }

  const map = new THREE.CanvasTexture(cCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;

  const bumpMap = new THREE.CanvasTexture(bCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;

  return { map, bumpMap };
}

/** 台座正面のブロンズ銘板テクスチャ */
function createPlaqueTexture() {
  const w = 512;
  const h = 112;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#2a2219');
  grad.addColorStop(0.5, '#3b2e21');
  grad.addColorStop(1, '#201912');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#b49260';
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  ctx.fillStyle = '#e0c28f';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 34px serif';
  ctx.fillText('TYRANNOSAURUS REX', w * 0.5, h * 0.42);

  ctx.fillStyle = '#b99c6e';
  ctx.font = '18px sans-serif';
  ctx.fillText('Late Cretaceous · 68–66 Ma', w * 0.5, h * 0.74);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

interface SculptedBoneParams {
  length: number;
  rTop: number;
  rMid: number;
  rBot: number;
  topFlareX?: number;
  topFlareZ?: number;
  botFlareX?: number;
  botFlareZ?: number;
  topGroove?: number;
  botGroove?: number;
  bowX?: number;
  bowZ?: number;
  capBump?: number;
  radialSegs?: number;
  heightSegs?: number;
  rugosity?: number;
  seed?: number;
}

/** くびれ・二股コンディル（顆）・湾曲・凹凸を持つ本格的な恐竜長骨ジオメトリ */
function createSculptedBoneGeometry(p: SculptedBoneParams, track: TrackFn): THREE.BufferGeometry {
  const radialSegs = p.radialSegs ?? 16;
  const heightSegs = p.heightSegs ?? 16;
  const geo = track(new THREE.CylinderGeometry(1, 1, p.length, radialSegs, heightSegs, false));
  const pos = geo.attributes.position;

  const topFX = p.topFlareX ?? 1.0;
  const topFZ = p.topFlareZ ?? 1.0;
  const botFX = p.botFlareX ?? 1.0;
  const botFZ = p.botFlareZ ?? 1.0;
  const topGroove = p.topGroove ?? 0;
  const botGroove = p.botGroove ?? 0;
  const bowX = p.bowX ?? 0;
  const bowZ = p.bowZ ?? 0;
  const capBump = p.capBump ?? p.rMid * 0.25;
  const rugosity = p.rugosity ?? 0.08;
  const seed = p.seed ?? 1.7;

  for (let i = 0; i < pos.count; i++) {
    const x0 = pos.getX(i);
    const y0 = pos.getY(i);
    const z0 = pos.getZ(i);

    const t = THREE.MathUtils.clamp((y0 + p.length * 0.5) / p.length, 0, 1);
    const r0 = Math.hypot(x0, z0);
    const theta = Math.atan2(z0, x0);

    const endLerp = THREE.MathUtils.lerp(p.rBot, p.rTop, t);
    const waistBell = Math.sin(t * Math.PI);
    const baseR = THREE.MathUtils.lerp(endLerp, p.rMid, Math.pow(waistBell, 0.72));

    const topBump = Math.exp(-Math.pow((t - 0.93) / 0.13, 2));
    const botBump = Math.exp(-Math.pow((t - 0.07) / 0.13, 2));

    const zAlign = r0 > 0.001 ? Math.abs(z0 / r0) : 0;
    const xAlign = 1 - zAlign;
    const grooveFactor =
      1 -
      (botGroove * botBump + topGroove * topBump) * Math.pow(xAlign, 1.8) +
      (botGroove * botBump + topGroove * topBump) * 0.45 * Math.pow(zAlign, 2.0);

    const sx = baseR * (1 + topBump * (topFX - 1) + botBump * (botFX - 1)) * grooveFactor;
    const sz = baseR * (1 + topBump * (topFZ - 1) + botBump * (botFZ - 1)) * grooveFactor;

    const noise =
      1 +
      rugosity *
        (0.55 * Math.sin(theta * 3 + t * 5.2 + seed) +
          0.3 * Math.cos(theta * 5 - t * 8.1 + seed * 1.9) +
          0.15 * Math.sin(theta * 2 + seed * 3.1));

    let nx = x0 * sx * noise;
    let nz = z0 * sz * noise;
    let ny = y0;

    const bow = Math.sin(t * Math.PI);
    nx += bow * bowX;
    nz += bow * bowZ;

    if (r0 < 0.99 && (t > 0.99 || t < 0.01)) {
      const dome = Math.cos(r0 * Math.PI * 0.5) * capBump;
      ny += t > 0.5 ? dome : -dome;
    }

    pos.setXYZ(i, nx, ny, nz);
  }

  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** 関節両端が糸巻き状滑車（双顆 ginglymus）になり、側面に靭帯付着窪みがある趾骨ジオメトリ */
function createPhalanxGeometry(
  length: number,
  rProx: number,
  rMid: number,
  rDist: number,
  track: TrackFn
): THREE.BufferGeometry {
  const geo = track(new THREE.CylinderGeometry(1, 1, length, 16, 12, false));
  const pos = geo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    const x0 = pos.getX(i);
    const y0 = pos.getY(i);
    const z0 = pos.getZ(i);
    const t = THREE.MathUtils.clamp((y0 + length * 0.5) / length, 0, 1);
    const r0 = Math.hypot(x0, z0);

    const endR = THREE.MathUtils.lerp(rDist, rProx, t);
    const waist = Math.sin(t * Math.PI);
    const baseR = THREE.MathUtils.lerp(endR, rMid, Math.pow(waist, 0.78));

    const proxBump = Math.exp(-Math.pow((t - 0.92) / 0.14, 2));
    const distBump = Math.exp(-Math.pow((t - 0.08) / 0.15, 2));

    const zAbs = r0 > 0.001 ? Math.abs(z0 / r0) : 0;
    const pulley = distBump * (0.28 * Math.pow(zAbs, 1.5) - 0.24 * Math.pow(1 - zAbs, 2.0));
    const pitZone = Math.exp(-Math.pow((t - 0.16) / 0.085, 2)) * Math.pow(zAbs, 2.2) * (1 - Math.abs(x0) * 0.5);
    const sx = baseR * (1 + proxBump * 0.22 + distBump * 0.24 - distBump * 0.14 * Math.pow(1 - zAbs, 2));
    const sz = baseR * (1 + proxBump * 0.28 + pulley - pitZone * 0.26);

    let ny = y0;
    if (r0 < 0.99 && (t > 0.99 || t < 0.01)) {
      ny += (t > 0.5 ? 1 : -1) * Math.cos(r0 * Math.PI * 0.5) * 0.008;
    }
    const arch = Math.sin(t * Math.PI) * 0.006;
    pos.setXYZ(i, x0 * sx + arch, ny, z0 * sz);
  }
  pos.needsUpdate = true;
  geo.rotateZ(Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/** 関節顆（大腿骨内側顆・外側顆・腓骨顆など）の有機彫刻ブロブ */
function createCondyleBlobGeometry(
  rx: number,
  ry: number,
  rz: number,
  seed: number,
  track: TrackFn
): THREE.BufferGeometry {
  const geo = track(new THREE.SphereGeometry(1, 18, 14));
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const rug =
      1 +
      0.08 * Math.sin(x * 4.5 + y * 3.8 + seed) +
      0.055 * Math.cos(z * 5.2 - x * 4.1 + seed * 1.6);
    const flat = y < -0.35 ? 0.88 : 1.0;
    pos.setXYZ(i, x * rx * rug, y * ry * rug * flat, z * rz * rug);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** 弧を描いて鋭く尖る鉤爪・牙ジオメトリ */
function createCurvedClawGeometry(
  pts: Array<[number, number, number]>,
  rBase: number,
  rTip: number,
  lateralScale: number,
  tubularSegs: number,
  radialSegs: number,
  track: TrackFn
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const geo = track(new THREE.TubeGeometry(curve, tubularSegs, 1.0, radialSegs, false));
  const pos = geo.attributes.position;

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    const center = curve.getPointAt(t);
    const rScale = THREE.MathUtils.lerp(rBase, rTip, Math.pow(t, 1.15));
    for (let j = 0; j <= radialSegs; j++) {
      const idx = i * (radialSegs + 1) + j;
      const dx = pos.getX(idx) - center.x;
      const dy = pos.getY(idx) - center.y;
      const dz = pos.getZ(idx) - center.z;
      pos.setXYZ(
        idx,
        center.x + dx * rScale,
        center.y + dy * rScale,
        center.z + dz * rScale * lateralScale
      );
    }
  }

  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** 断面が扁平で先端へ向かって細くなる肋骨・腹肋骨ジオメトリ */
function createTaperedRibGeometry(
  pts: Array<[number, number, number]>,
  rTop: number,
  rTip: number,
  flatX: number,
  flatZ: number,
  tubularSegs: number,
  radialSegs: number,
  track: TrackFn
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const geo = track(new THREE.TubeGeometry(curve, tubularSegs, 1.0, radialSegs, false));
  const pos = geo.attributes.position;

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    const center = curve.getPointAt(t);
    const rScale = THREE.MathUtils.lerp(rTop, rTip, Math.pow(t, 0.82));
    const blade = THREE.MathUtils.lerp(1.28, 0.78, t);
    for (let j = 0; j <= radialSegs; j++) {
      const idx = i * (radialSegs + 1) + j;
      const dx = pos.getX(idx) - center.x;
      const dy = pos.getY(idx) - center.y;
      const dz = pos.getZ(idx) - center.z;
      pos.setXYZ(
        idx,
        center.x + dx * rScale * flatX * blade,
        center.y + dy * rScale,
        center.z + dz * rScale * flatZ
      );
    }
  }

  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** 頭頂部〜鼻先にかけて左右の頭蓋壁と滑らかに融合する鼻骨ドーム（ギザギザを廃し重厚なカーブに修正） */
function createDorsalVaultGeometry(
  spinePts: Array<[number, number]>,
  halfWidthAt: (x: number, y: number) => number,
  archDropAt: (u: number) => number,
  halfThickAt: (u: number, s: number) => number,
  segU: number,
  ringSegs: number,
  track: TrackFn
): THREE.BufferGeometry {
  const spine = new THREE.CatmullRomCurve3(spinePts.map(([x, y]) => new THREE.Vector3(x, y, 0)));

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const lat = new THREE.Vector3(0, 0, 1);
  const p = new THREE.Vector3();
  const tU = new THREE.Vector3();
  const nUp = new THREE.Vector3();
  const ends: THREE.Vector3[] = [];

  for (let i = 0; i <= segU; i++) {
    const u = i / segU;
    spine.getPointAt(u, p);
    spine.getTangentAt(u, tU).normalize();
    nUp.crossVectors(lat, tU).normalize();

    if (i === 0 || i === segU) ends.push(p.clone());

    const hw = halfWidthAt(p.x, p.y);
    const drop = archDropAt(u);

    for (let j = 0; j <= ringSegs; j++) {
      const theta = (j / ringSegs) * Math.PI * 2;
      const s = -Math.cos(theta);
      const faceSign = Math.sin(theta);

      const z = s * hw;
      const archOff = -drop * Math.pow(Math.abs(s), 2.1);
      const ht = halfThickAt(u, s);

      let crest = 0;
      if (faceSign > 0) {
        // 滑らかな双隆起と浅い中央縫合溝＋ごく控えめな骨質ラフネス（ギザギザ解消）
        const nasalZone = Math.exp(-Math.pow((u - 0.62) / 0.28, 2));
        const twinRidge = Math.exp(-Math.pow((Math.abs(s) - 0.34) / 0.24, 2));
        const groove = Math.exp(-Math.pow(s / 0.14, 2));
        const subtleRug =
          0.0045 * Math.sin(u * 26 + Math.abs(s) * 8) +
          0.003 * Math.cos(u * 41 - s * 10);
        crest = nasalZone * (twinRidge * 0.02 - groove * 0.014 + subtleRug * (1 - s * s * 0.5));
      }

      const offN = archOff + faceSign * ht + (faceSign > 0 ? crest * faceSign : 0);
      const vx = p.x + nUp.x * offN;
      const vy = p.y + nUp.y * offN;
      positions.push(vx, vy, z);
      uvs.push(vx * 1.15 + 0.5, z * 1.15 + vy * 0.35 + 0.5);
    }
  }

  const stride = ringSegs + 1;
  for (let i = 0; i < segU; i++) {
    for (let j = 0; j < ringSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = i * stride + (j + 1);
      const d = (i + 1) * stride + (j + 1);
      indices.push(a, c, b, c, d, b);
    }
  }

  const startCapIdx = positions.length / 3;
  positions.push(ends[0].x - 0.018, ends[0].y - 0.008, 0);
  uvs.push(0, 0.5);
  for (let j = 0; j < ringSegs; j++) {
    indices.push(startCapIdx, j + 1, j);
  }

  const endCapIdx = positions.length / 3;
  const lastRing = segU * stride;
  positions.push(ends[1].x + 0.014, ends[1].y - 0.015, 0);
  uvs.push(1.4, 0.5);
  for (let j = 0; j < ringSegs; j++) {
    indices.push(endCapIdx, lastRing + j, lastRing + j + 1);
  }

  const geo = track(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** 頭蓋骨の3D横幅プロファイル関数（鼻先U字合流＋目の下ワイド＋頭頂へ内傾する立体視シルエット） */
function skullHullZ(x: number, y: number): number {
  const u = THREE.MathUtils.clamp((x + 0.34) / 1.36, 0, 1);
  let baseW: number;
  if (u < 0.24) {
    baseW = THREE.MathUtils.lerp(0.362, 0.354, u / 0.24);
  } else if (u < 0.52) {
    baseW = THREE.MathUtils.lerp(0.354, 0.242, (u - 0.24) / 0.28);
  } else if (u < 0.82) {
    baseW = THREE.MathUtils.lerp(0.242, 0.164, (u - 0.52) / 0.3);
  } else {
    const st = (u - 0.82) / 0.18;
    baseW = 0.164 * Math.pow(Math.max(0.0, 1 - Math.pow(st, 2.05)), 0.52);
  }

  const v = THREE.MathUtils.clamp((y + 0.14) / 0.52, 0, 1);
  const snoutRelax = THREE.MathUtils.clamp((u - 0.72) / 0.25, 0, 1);
  const dorsalTaper = 1.0 - THREE.MathUtils.lerp(0.32, 0.08, snoutRelax) * Math.pow(v, 1.32);

  const cheekFlare =
    Math.exp(-Math.pow((x + 0.08) / 0.19, 2)) *
    Math.exp(-Math.pow((y + 0.055) / 0.135, 2)) *
    0.04;

  const premaxBulge =
    Math.exp(-Math.pow((x - 0.91) / 0.11, 2)) *
    Math.exp(-Math.pow((y - 0.02) / 0.1, 2)) *
    0.018;

  return Math.max(0.012, baseW * dorsalTaper + cheekFlare + premaxBulge);
}

/** 頭蓋骨左右の一体成型メイン骨シェル（丸い三角型前眼窩窓・鍵穴眼窩・ガウス窪み窩） */
function createSculptedSkullSideGeometry(side: number, track: TrackFn): THREE.BufferGeometry {
  // 1. 外周シルエット（後頭から鼻先まで丸みと張りを保った本物のTレックス輪郭）
  const outer = new THREE.Shape();
  outer.moveTo(-0.292, -0.126);
  outer.lineTo(-0.326, -0.02);
  outer.quadraticCurveTo(-0.34, 0.12, -0.322, 0.258);
  outer.quadraticCurveTo(-0.298, 0.352, -0.21, 0.356);
  outer.lineTo(-0.085, 0.344);
  outer.quadraticCurveTo(-0.032, 0.362, 0.005, 0.325);
  outer.quadraticCurveTo(0.068, 0.382, 0.142, 0.372); // 涙骨ホーンの重厚な丸山
  outer.quadraticCurveTo(0.205, 0.36, 0.245, 0.312);
  outer.quadraticCurveTo(0.46, 0.296, 0.675, 0.252);
  outer.quadraticCurveTo(0.855, 0.206, 0.962, 0.128);
  outer.quadraticCurveTo(1.028, 0.062, 1.022, -0.016);
  outer.quadraticCurveTo(1.012, -0.062, 0.945, -0.075);
  outer.quadraticCurveTo(0.885, -0.078, 0.858, -0.064); // 前上顎〜上顎のくびれ
  outer.quadraticCurveTo(0.715, -0.132, 0.525, -0.124); // 力強くカーブする上顎歯槽縁
  outer.quadraticCurveTo(0.355, -0.106, 0.22, -0.072);
  outer.quadraticCurveTo(0.072, -0.064, -0.045, -0.108);
  outer.quadraticCurveTo(-0.115, -0.118, -0.165, -0.095); // 頬骨突起
  outer.quadraticCurveTo(-0.215, -0.078, -0.258, -0.128);
  outer.closePath();

  // 2. 外鼻孔（斜めに流れる滑らかなアーモンド型）
  const naris = new THREE.Path();
  naris.moveTo(0.768, 0.13);
  naris.quadraticCurveTo(0.77, 0.088, 0.812, 0.068);
  naris.quadraticCurveTo(0.885, 0.048, 0.916, 0.076);
  naris.quadraticCurveTo(0.922, 0.116, 0.868, 0.148);
  naris.quadraticCurveTo(0.798, 0.168, 0.768, 0.13);
  outer.holes.push(naris);

  // 3. 上顎窓（小さく丸みのある涙滴型・前眼窩窩の中に配置）
  const maxFen = new THREE.Path();
  maxFen.moveTo(0.58, 0.146);
  maxFen.quadraticCurveTo(0.576, 0.098, 0.625, 0.09);
  maxFen.quadraticCurveTo(0.672, 0.096, 0.665, 0.148);
  maxFen.quadraticCurveTo(0.625, 0.184, 0.58, 0.146);
  outer.holes.push(maxFen);

  // 4. 前眼窩窓（四角っぽさを解消した、前へすぼまる丸三角形／涙滴型）
  const antFen = new THREE.Path();
  antFen.moveTo(0.514, 0.038);
  antFen.quadraticCurveTo(0.49, 0.148, 0.422, 0.206);
  antFen.quadraticCurveTo(0.352, 0.242, 0.296, 0.222);
  antFen.quadraticCurveTo(0.268, 0.125, 0.292, 0.024);
  antFen.quadraticCurveTo(0.398, -0.022, 0.514, 0.038);
  outer.holes.push(antFen);

  // 5. 眼窩（縦長の鍵穴型：後眼窩突起 suborbital process でくびれる）
  const orbit = new THREE.Path();
  orbit.moveTo(0.034, 0.232);
  orbit.quadraticCurveTo(0.002, 0.155, 0.062, 0.108); // ← suborbital process の絞り
  orbit.quadraticCurveTo(0.025, 0.072, 0.055, 0.03);
  orbit.quadraticCurveTo(0.095, -0.006, 0.145, 0.034);
  orbit.quadraticCurveTo(0.19, 0.135, 0.168, 0.224);
  orbit.quadraticCurveTo(0.102, 0.266, 0.034, 0.232);
  outer.holes.push(orbit);

  // 6. 下側頭窓（後ろから突起が張り出して絞られた砂時計スロット）
  const itf = new THREE.Path();
  itf.moveTo(-0.232, 0.222);
  itf.quadraticCurveTo(-0.245, 0.148, -0.165, 0.105);
  itf.quadraticCurveTo(-0.162, 0.052, -0.226, -0.006);
  itf.quadraticCurveTo(-0.162, -0.044, -0.088, -0.028);
  itf.quadraticCurveTo(-0.058, 0.015, -0.104, 0.074);
  itf.quadraticCurveTo(-0.072, 0.135, -0.082, 0.222);
  itf.quadraticCurveTo(-0.15, 0.262, -0.232, 0.222);
  outer.holes.push(itf);

  const halfDepth = 0.032;
  const bevelT = 0.02;
  const raw = new THREE.ExtrudeGeometry(outer, {
    depth: halfDepth * 2,
    bevelEnabled: true,
    bevelThickness: bevelT,
    bevelSize: 0.009,
    bevelSegments: 2,
    curveSegments: 10,
  });
  raw.translate(0, 0, -halfDepth);

  const geo = track(subdivideBufferGeometry(raw, 1));
  raw.dispose();

  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const maxExt = halfDepth + bevelT;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z0 = pos.getZ(i);
    const s = THREE.MathUtils.clamp(z0 / maxExt, -1, 1);
    const outerS = side * s;
    const outMask = THREE.MathUtils.clamp((outerS + 0.3) / 1.3, 0, 1);

    const hz = skullHullZ(x, y);
    const localHalfThick =
      (x > 0.72 ? 0.044 : x > 0.2 ? 0.048 : 0.052) *
      (1 + 0.2 * Math.exp(-Math.pow((y + 0.08) / 0.1, 2)));

    // 滑らかなガウス減衰の前眼窩窩（角張った四角影を完全に撤廃）
    const antFossa =
      -0.026 * Math.exp(-Math.pow((x - 0.45) / 0.21, 2) - Math.pow((y - 0.115) / 0.125, 2));

    // 涙骨ホーン（角を丸めつつ立体的に張り出す）
    const lacrimalHorn =
      0.038 *
      Math.exp(-Math.pow((x - 0.12) / 0.085, 2)) *
      Math.exp(-Math.pow((y - 0.325) / 0.068, 2));

    // 後眼窩眉稜
    const poBrow =
      0.032 *
      Math.exp(-Math.pow((x + 0.055) / 0.062, 2)) *
      Math.exp(-Math.pow((y - 0.305) / 0.062, 2));

    // 頬骨突起
    const jugalBoss =
      0.042 *
      Math.exp(-Math.pow((x + 0.075) / 0.1, 2)) *
      Math.exp(-Math.pow((y + 0.085) / 0.055, 2));

    // 歯槽縁の微細な歯根リッジ
    const toothMarginMask =
      THREE.MathUtils.clamp((x - 0.25) / 0.15, 0, 1) *
      Math.exp(-Math.pow((y + 0.085) / 0.058, 2));
    const rootRidges = toothMarginMask * (0.008 + 0.006 * Math.sin(x * 54));

    // 前上顎骨〜上顎骨の自然な縦縫合溝
    const sutureGroove =
      -0.012 *
      Math.exp(-Math.pow((x - 0.855) / 0.025, 2)) *
      THREE.MathUtils.clamp((0.18 - y) / 0.25, 0, 1);

    // 穏やかな化石表面の凹凸
    const rug =
      0.0065 * Math.sin(x * 30 + y * 24 + side * 2.1) +
      0.004 * Math.cos(x * 52 - y * 39 + side * 1.4);

    const relief =
      (antFossa + lacrimalHorn + poBrow + jugalBoss + rootRidges + sutureGroove + rug) *
      outMask;

    const zNew = side * (hz + relief) + s * localHalfThick;
    const yBump = lacrimalHorn > 0.012 || poBrow > 0.012 ? 0.005 * Math.sin(x * 48 + side) : 0;

    pos.setXYZ(i, x, y + yBump, zNew);
    if (uv) {
      uv.setXY(i, x * 1.18 + 0.5, y * 1.18 + 0.5);
    }
  }
  pos.needsUpdate = true;
  if (uv) uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** 下顎の3D横幅プロファイル関数 */
function mandibleHullZ(x: number, y: number): number {
  const u = THREE.MathUtils.clamp((x + 0.085) / 1.31, 0, 1);
  let baseW: number;
  if (u < 0.28) {
    baseW = THREE.MathUtils.lerp(0.368, 0.32, u / 0.28);
  } else if (u < 0.62) {
    baseW = THREE.MathUtils.lerp(0.32, 0.192, (u - 0.28) / 0.34);
  } else if (u < 0.88) {
    baseW = THREE.MathUtils.lerp(0.192, 0.114, (u - 0.62) / 0.26);
  } else {
    const st = (u - 0.88) / 0.12;
    baseW = 0.114 * Math.pow(Math.max(0.0, 1 - Math.pow(st, 2.0)), 0.52);
  }
  const bellyCurve = 1.0 - 0.12 * Math.exp(-Math.pow((y + 0.18) / 0.08, 2));
  const surangularBulge =
    Math.exp(-Math.pow((x - 0.24) / 0.18, 2)) *
    Math.exp(-Math.pow((y + 0.055) / 0.13, 2)) *
    0.032;
  return Math.max(0.012, baseW * bellyCurve + surangularBulge);
}

/** 左右一体の下顎骨シェル（バランスを整えた船底の上角骨・角骨、下顎窓、後上角骨孔付き） */
function createSculptedMandibleSideGeometry(side: number, track: TrackFn): THREE.BufferGeometry {
  const outer = new THREE.Shape();
  outer.moveTo(-0.085, -0.04);
  outer.lineTo(-0.04, 0.018);
  outer.quadraticCurveTo(0.072, 0.08, 0.215, 0.09);
  outer.quadraticCurveTo(0.36, 0.092, 0.452, 0.032);
  outer.lineTo(0.545, -0.005);
  outer.lineTo(0.76, -0.022);
  outer.lineTo(0.995, -0.03);
  outer.lineTo(1.188, -0.026);
  outer.quadraticCurveTo(1.232, -0.056, 1.22, -0.104);
  outer.quadraticCurveTo(1.19, -0.148, 1.11, -0.16);
  outer.lineTo(0.94, -0.168);
  outer.quadraticCurveTo(0.68, -0.178, 0.49, -0.2);
  outer.quadraticCurveTo(0.32, -0.214, 0.175, -0.188);
  outer.quadraticCurveTo(0.045, -0.145, -0.036, -0.088);
  outer.lineTo(-0.085, -0.064);
  outer.closePath();

  // 下顎窓
  const mFen = new THREE.Path();
  mFen.moveTo(0.382, -0.072);
  mFen.quadraticCurveTo(0.376, -0.11, 0.464, -0.122);
  mFen.quadraticCurveTo(0.556, -0.115, 0.56, -0.074);
  mFen.quadraticCurveTo(0.468, -0.046, 0.382, -0.072);
  outer.holes.push(mFen);

  // 後上角骨孔
  const psForamen = new THREE.Path();
  psForamen.moveTo(0.168, 0.006);
  psForamen.quadraticCurveTo(0.162, -0.024, 0.192, -0.032);
  psForamen.quadraticCurveTo(0.226, -0.028, 0.228, 0.004);
  psForamen.quadraticCurveTo(0.198, 0.028, 0.168, 0.006);
  outer.holes.push(psForamen);

  const halfDepth = 0.03;
  const bevelT = 0.017;
  const raw = new THREE.ExtrudeGeometry(outer, {
    depth: halfDepth * 2,
    bevelEnabled: true,
    bevelThickness: bevelT,
    bevelSize: 0.009,
    bevelSegments: 2,
    curveSegments: 10,
  });
  raw.translate(0, 0, -halfDepth);

  const geo = track(subdivideBufferGeometry(raw, 1));
  raw.dispose();

  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const maxExt = halfDepth + bevelT;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z0 = pos.getZ(i);
    const s = THREE.MathUtils.clamp(z0 / maxExt, -1, 1);
    const outerS = side * s;
    const outMask = THREE.MathUtils.clamp((outerS + 0.3) / 1.3, 0, 1);

    const hz = mandibleHullZ(x, y);
    const ht = x > 0.5 ? 0.04 : 0.046;

    const sutureX = 0.49 - (y + 0.08) * 0.45;
    const sutureGroove = -0.014 * Math.exp(-Math.pow((x - sutureX) / 0.028, 2));
    const shelf =
      0.024 *
      Math.exp(-Math.pow((x - 0.19) / 0.16, 2)) *
      Math.exp(-Math.pow((y - 0.062) / 0.034, 2));
    const toothRidge =
      THREE.MathUtils.clamp((x - 0.55) / 0.12, 0, 1) *
      Math.exp(-Math.pow((y + 0.03) / 0.042, 2)) *
      (0.007 + 0.005 * Math.sin(x * 54));

    const rug =
      0.006 * Math.sin(x * 30 + y * 26 + side * 1.7) +
      0.0038 * Math.cos(x * 56 - y * 40 + side);

    const zNew = side * (hz + (sutureGroove + shelf + toothRidge + rug) * outMask) + s * ht;
    pos.setXYZ(i, x, y, zNew);
    if (uv) uv.setXY(i, x * 1.2 + 0.5, y * 1.2 + 0.5);
  }
  pos.needsUpdate = true;
  if (uv) uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** 頭蓋後端と滑らかに一体化する有機アーチ型後頭稜クレスト（板状の飛び出しを撤廃） */
function createOrganicNuchalCrestGeometry(track: TrackFn): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.34, -0.085);
  shape.quadraticCurveTo(-0.33, 0.02, -0.18, 0.088);
  shape.quadraticCurveTo(0.0, 0.12, 0.18, 0.088);
  shape.quadraticCurveTo(0.33, 0.02, 0.34, -0.085);
  shape.quadraticCurveTo(0.0, -0.02, -0.34, -0.085);
  shape.closePath();

  const geo = track(
    new THREE.ExtrudeGeometry(shape, {
      depth: 0.056,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.014,
      bevelSegments: 2,
      curveSegments: 10,
    })
  );
  geo.translate(0, 0, -0.028);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = x / 0.34;
    const forwardCurve = 0.115 * nx * nx;
    const topPinch =
      y > 0.02 ? THREE.MathUtils.lerp(1.0, 0.65, THREE.MathUtils.clamp((y - 0.02) / 0.1, 0, 1)) : 1.0;
    const rug = 0.005 * Math.sin(x * 24 + y * 30);
    pos.setXYZ(i, x, y + rug * 0.5, z * topPinch + forwardCurve + rug * 0.4);
  }
  pos.needsUpdate = true;

  const uv = geo.attributes.uv;
  if (uv) {
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * 1.8, uv.getY(i) * 1.8);
    }
    uv.needsUpdate = true;
  }

  geo.computeVertexNormals();
  geo.rotateY(Math.PI * 0.5);
  return geo;
}

/** 博物館実物標本準拠・一体成型スカルプト頭蓋骨（抜ける窓・有機後頭稜・太く迫力ある牙） */
function buildIntimidatingRexHead(
  skullMat: THREE.Material,
  darkSkullMat: THREE.Material,
  ochreSkullMat: THREE.Material,
  toothMat: THREE.Material,
  foramenMat: THREE.Material,
  eyeGlowMat: THREE.Material,
  eyeHaloMat: THREE.Material,
  track: TrackFn
) {
  const headGroup = new THREE.Group();

  // --- 1. 左右の一体成型スカルプト顔面シェル ---
  for (const side of [-1, 1]) {
    headGroup.add(new THREE.Mesh(createSculptedSkullSideGeometry(side, track), skullMat));
  }

  // --- 2. 滑らかな鼻骨アーチ〜頭頂ドーム ---
  const dorsalVaultGeo = createDorsalVaultGeometry(
    [
      [-0.295, 0.292],
      [-0.14, 0.324],
      [0.06, 0.318],
      [0.24, 0.298],
      [0.46, 0.278],
      [0.68, 0.236],
      [0.85, 0.174],
      [0.955, 0.098],
      [1.002, 0.006],
    ],
    (x, y) => Math.max(0.064, skullHullZ(x, y) + 0.015),
    (u) => THREE.MathUtils.lerp(0.06, 0.04, u),
    (u, s) => {
      const base = u > 0.85 ? 0.048 : 0.042;
      return base * (0.48 + 0.52 * Math.sqrt(Math.max(0, 1 - s * s * 0.88)));
    },
    36,
    22,
    track
  );
  headGroup.add(new THREE.Mesh(dorsalVaultGeo, skullMat));

  // --- 3. 鼻先ブリッジ・脳函・有機後頭稜・内部口蓋骨支柱（四角い遮蔽壁を廃止） ---
  const muzzleCore = new THREE.Mesh(track(new THREE.SphereGeometry(0.11, 18, 14)), skullMat);
  muzzleCore.scale.set(0.84, 1.0, 1.1);
  muzzleCore.position.set(0.922, 0.014, 0);
  headGroup.add(muzzleCore);

  const brainGeo = track(new THREE.SphereGeometry(1, 24, 18));
  const brPos = brainGeo.attributes.position;
  for (let i = 0; i < brPos.count; i++) {
    const x = brPos.getX(i);
    const y = brPos.getY(i);
    const z = brPos.getZ(i);
    const rearFlare = x < 0 ? 1 + Math.abs(x) * 0.25 : 0.82;
    const rug = 1 + 0.042 * (Math.sin(x * 7 + y * 5) + Math.cos(z * 6 - y * 4));
    brPos.setXYZ(
      i,
      x * 0.175 * rug,
      y * (y > 0 ? 0.215 : 0.195) * rug,
      z * 0.254 * rearFlare * rug
    );
  }
  brPos.needsUpdate = true;
  brainGeo.computeVertexNormals();
  const braincase = new THREE.Mesh(brainGeo, darkSkullMat);
  braincase.position.set(-0.205, 0.095, 0);
  headGroup.add(braincase);

  // 後頭稜（頭蓋後端にすっと馴染ませて板感を排除）
  const nuchalCrest = new THREE.Mesh(createOrganicNuchalCrestGeometry(track), darkSkullMat);
  nuchalCrest.position.set(-0.29, 0.228, 0);
  nuchalCrest.rotation.z = 0.14;
  headGroup.add(nuchalCrest);

  // 滑らかな矢状隆起（Box廃止 → 低く馴染む流線ドーム）
  const sagCrest = new THREE.Mesh(createCondyleBlobGeometry(0.14, 0.028, 0.036, 4.1, track), ochreSkullMat);
  sagCrest.position.set(-0.18, 0.33, 0);
  sagCrest.rotation.z = -0.05;
  headGroup.add(sagCrest);

  // 薄い口蓋アーチと鼻中隔バー（窓を塞がずリアルな骨格の抜け・奥行きを作る）
  const palate = new THREE.Mesh(track(new THREE.BoxGeometry(0.72, 0.032, 0.2)), darkSkullMat);
  palate.position.set(0.39, -0.038, 0);
  headGroup.add(palate);

  const vomerGeo = createSculptedBoneGeometry(
    { length: 0.68, rTop: 0.012, rMid: 0.016, rBot: 0.012, capBump: 0.004, rugosity: 0.06, seed: 3.1 },
    track
  );
  vomerGeo.rotateZ(Math.PI * 0.5);
  const vomer = new THREE.Mesh(vomerGeo, darkSkullMat);
  vomer.position.set(0.42, 0.04, 0);
  vomer.rotation.z = -0.14;
  headGroup.add(vomer);

  const palBarGeo = createTaperedRibGeometry(
    [
      [-0.08, -0.015, 0.09],
      [0.14, 0.02, 0.135],
      [0.42, -0.02, 0.09],
    ],
    0.018,
    0.014,
    1.0,
    1.0,
    10,
    7,
    track
  );
  for (const side of [-1, 1]) {
    const pb = new THREE.Mesh(palBarGeo, darkSkullMat);
    pb.scale.z = side;
    headGroup.add(pb);
  }

  // 方形骨の太い顎関節ナックル
  for (const side of [-1, 1]) {
    const condyle = new THREE.Mesh(
      createCondyleBlobGeometry(0.08, 0.06, 0.076, side * 3.1, track),
      darkSkullMat
    );
    condyle.position.set(-0.262, -0.118, side * 0.36);
    headGroup.add(condyle);

    const innerQuad = new THREE.Mesh(track(new THREE.BoxGeometry(0.12, 0.22, 0.046)), darkSkullMat);
    innerQuad.position.set(-0.24, 0.015, side * 0.235);
    innerQuad.rotation.y = side * -0.42;
    headGroup.add(innerQuad);
  }

  // --- 4. 眼窩の発光赤目（待機時非表示・2回目タッチ時のみ点灯） ---
  const eyeGeo = track(new THREE.SphereGeometry(0.042, 16, 16));
  const haloGeo = track(new THREE.SphereGeometry(0.074, 16, 16));
  const eyeMeshes: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(eyeGeo, eyeGlowMat);
    eye.position.set(0.104, 0.168, side * 0.252);
    eye.renderOrder = 1;
    eye.visible = false;
    headGroup.add(eye);
    eyeMeshes.push(eye);

    const halo = new THREE.Mesh(haloGeo, eyeHaloMat);
    halo.position.set(0.104, 0.168, side * 0.252);
    halo.renderOrder = 2;
    halo.visible = false;
    headGroup.add(halo);
    eyeMeshes.push(halo);
  }

  // --- 5. 上顎歯槽縁の神経孔（foramina） ---
  const upperRimPts: Array<[number, number]> = [
    [0.22, -0.072],
    [0.355, -0.106],
    [0.525, -0.124],
    [0.715, -0.126],
    [0.858, -0.064],
    [0.945, -0.075],
    [1.018, -0.056],
  ];
  const foramenGeo = track(new THREE.SphereGeometry(0.009, 8, 6));
  foramenGeo.scale(1.15, 0.72, 0.55);
  for (let i = 0; i < 11; i++) {
    const fx = 0.28 + i * 0.062;
    const fy = samplePolylineY(upperRimPts, fx) + 0.036 + (i % 2) * 0.012;
    const fz = skullHullZ(fx, fy) + 0.037;
    for (const side of [-1, 1]) {
      const f = new THREE.Mesh(foramenGeo, foramenMat);
      f.position.set(fx, fy, side * fz);
      f.rotation.y = side * 0.22;
      headGroup.add(f);
    }
  }

  // --- 6. 上の牙（太く重厚なバナナ状杭牙＋生え替わりの短牙混在） ---
  const upperToothGeo = createCurvedClawGeometry(
    [
      [0, 0.028, 0],
      [0, -0.028, 0],
      [-0.01, -0.078, 0],
      [-0.028, -0.128, 0],
    ],
    0.031,
    0.0032,
    0.78,
    12,
    10,
    track
  );

  const upperToothSpecs: Array<[number, number, number]> = [
    [0.84, 0.88, 0.04],
    [0.772, 1.32, 0.02],
    [0.708, 1.48, -0.01],
    [0.646, 0.74, 0.03],
    [0.584, 1.54, 0.02],
    [0.522, 1.34, -0.02],
    [0.464, 1.16, 0.01],
    [0.408, 0.78, 0.03],
    [0.354, 1.02, -0.02],
    [0.302, 0.82, 0.02],
    [0.256, 0.64, -0.01],
  ];
  for (const [tx, scale, pitch] of upperToothSpecs) {
    const ty = samplePolylineY(upperRimPts, tx) + 0.006;
    const tz = Math.max(0.06, skullHullZ(tx, ty) - 0.008);
    for (const side of [-1, 1]) {
      const tooth = new THREE.Mesh(upperToothGeo, toothMat);
      tooth.position.set(tx, ty, side * tz);
      tooth.scale.setScalar(scale);
      tooth.rotation.z = pitch;
      tooth.rotation.x = side * 0.08;
      headGroup.add(tooth);
    }
  }
  // 前上顎歯（正面U字の4本）
  for (const pz of [-0.078, -0.026, 0.026, 0.078]) {
    const px = 0.996 - Math.abs(pz) * 0.62;
    const tooth = new THREE.Mesh(upperToothGeo, toothMat);
    tooth.position.set(px, -0.062, pz);
    tooth.scale.set(0.68, 0.76, 0.68);
    tooth.rotation.z = 0.08;
    headGroup.add(tooth);
  }

  // --- 7. 重厚な一体成型下顎 ---
  const jawPivot = new THREE.Group();
  jawPivot.position.set(-0.26, -0.118, 0);
  headGroup.add(jawPivot);

  const jawMeshGroup = new THREE.Group();
  jawMeshGroup.rotation.z = -0.05;
  jawPivot.add(jawMeshGroup);

  for (const side of [-1, 1]) {
    jawMeshGroup.add(new THREE.Mesh(createSculptedMandibleSideGeometry(side, track), skullMat));
  }

  const chinBridge = new THREE.Mesh(track(new THREE.SphereGeometry(0.086, 16, 12)), darkSkullMat);
  chinBridge.scale.set(1.04, 0.88, 1.06);
  chinBridge.position.set(1.132, -0.094, 0);
  jawMeshGroup.add(chinBridge);

  const innerJawFloor = new THREE.Mesh(track(new THREE.BoxGeometry(0.58, 0.044, 0.22)), foramenMat);
  innerJawFloor.position.set(0.45, -0.135, 0);
  jawMeshGroup.add(innerJawFloor);

  const lowerRimPts: Array<[number, number]> = [
    [0.545, -0.005],
    [0.76, -0.022],
    [0.995, -0.03],
    [1.188, -0.026],
  ];

  // 下顎の神経孔
  for (let i = 0; i < 8; i++) {
    const fx = 0.62 + i * 0.072;
    const fy = samplePolylineY(lowerRimPts, fx) - 0.046 - (i % 2) * 0.014;
    const fz = mandibleHullZ(fx, fy) + 0.032;
    for (const side of [-1, 1]) {
      const f = new THREE.Mesh(foramenGeo, foramenMat);
      f.position.set(fx, fy, side * fz);
      f.rotation.y = side * 0.22;
      jawMeshGroup.add(f);
    }
  }

  // 下の牙（太め・生え替わりの短牙混在）
  const lowerToothGeo = createCurvedClawGeometry(
    [
      [0, -0.024, 0],
      [0, 0.026, 0],
      [-0.009, 0.072, 0],
      [-0.024, 0.118, 0],
    ],
    0.026,
    0.0028,
    0.78,
    10,
    9,
    track
  );
  const lowerToothSpecs: Array<[number, number, number]> = [
    [1.112, 0.72, -0.08],
    [1.042, 0.94, -0.02],
    [0.972, 1.18, 0.02],
    [0.902, 0.76, -0.02],
    [0.832, 1.14, 0.02],
    [0.764, 0.96, -0.01],
    [0.698, 0.84, 0.01],
    [0.638, 0.72, 0.0],
    [0.582, 0.62, -0.01],
  ];
  for (const [tx, scale, pitch] of lowerToothSpecs) {
    const ty = samplePolylineY(lowerRimPts, tx) - 0.006;
    const tz = Math.max(0.052, mandibleHullZ(tx, ty) - 0.006);
    for (const side of [-1, 1]) {
      const tooth = new THREE.Mesh(lowerToothGeo, toothMat);
      tooth.position.set(tx, ty, side * tz);
      tooth.scale.setScalar(scale * 0.94);
      tooth.rotation.z = pitch;
      tooth.rotation.x = side * -0.09;
      jawMeshGroup.add(tooth);
    }
  }

  return { headGroup, jawPivot, eyeMeshes };
}

/** 後ろ足1本を組む（股関節頭/転子・双顆の膝＆脛骨稜・距骨上行突起＆踵骨・挟足中足骨・滑車趾骨） */
function buildHindLeg(
  side: number,
  hipPos: THREE.Vector3,
  thighAbs: number,
  shinAbs: number,
  metaAbs: number,
  boneMat: THREE.Material,
  darkBoneMat: THREE.Material,
  ochreBoneMat: THREE.Material,
  jointDarkMat: THREE.Material,
  clawMat: THREE.Material,
  track: TrackFn
) {
  const leg = new THREE.Group();
  leg.position.copy(hipPos);

  const shinLocal = shinAbs - thighAbs;
  const metaLocal = metaAbs - shinAbs;

  // --- A. 大腿骨（Femur）＋ 股関節 ---
  const thighLen = 0.78;
  const thighPivot = new THREE.Group();
  thighPivot.rotation.z = thighAbs;
  leg.add(thighPivot);

  const femurGeo = createSculptedBoneGeometry(
    {
      length: thighLen,
      rTop: 0.104,
      rMid: 0.072,
      rBot: 0.098,
      topFlareX: 1.3,
      topFlareZ: 1.18,
      botFlareX: 1.18,
      botFlareZ: 1.46,
      botGroove: 0.42,
      bowX: 0.044,
      capBump: 0.024,
      rugosity: 0.11,
      seed: side * 2.1,
    },
    track
  );
  const femur = new THREE.Mesh(femurGeo, boneMat);
  femur.position.y = -thighLen * 0.5;
  thighPivot.add(femur);

  const femNeckGeo = createSculptedBoneGeometry(
    {
      length: 0.14,
      rTop: 0.068,
      rMid: 0.056,
      rBot: 0.074,
      capBump: 0.018,
      rugosity: 0.09,
      seed: 4.3 + side,
    },
    track
  );
  const femNeck = new THREE.Mesh(femNeckGeo, boneMat);
  femNeck.position.set(0.012, 0.012, side * -0.052);
  femNeck.rotation.x = side * (Math.PI * 0.45);
  thighPivot.add(femNeck);

  const femHead = new THREE.Mesh(
    createCondyleBlobGeometry(0.088, 0.076, 0.082, side * 1.9, track),
    darkBoneMat
  );
  femHead.position.set(0.015, 0.028, side * -0.102);
  thighPivot.add(femHead);

  const greaterTroch = new THREE.Mesh(
    createCondyleBlobGeometry(0.078, 0.068, 0.054, side * 4.7, track),
    ochreBoneMat
  );
  greaterTroch.position.set(-0.022, -0.012, side * 0.052);
  thighPivot.add(greaterTroch);

  const lesserShape = new THREE.Shape();
  lesserShape.moveTo(0, -0.08);
  lesserShape.lineTo(0.072, -0.055);
  lesserShape.lineTo(0.068, 0.075);
  lesserShape.lineTo(0.01, 0.095);
  lesserShape.lineTo(-0.018, 0.03);
  lesserShape.closePath();
  const lesserGeo = track(
    new THREE.ExtrudeGeometry(lesserShape, {
      depth: 0.026,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.006,
      bevelSegments: 2,
    })
  );
  lesserGeo.translate(0, 0, -0.013);
  const lesserTroch = new THREE.Mesh(lesserGeo, boneMat);
  lesserTroch.position.set(0.06, -0.115, side * 0.022);
  lesserTroch.rotation.y = side * -0.18;
  thighPivot.add(lesserTroch);

  const fourthShape = new THREE.Shape();
  fourthShape.moveTo(0.015, -0.125);
  fourthShape.quadraticCurveTo(-0.082, -0.055, -0.078, 0.06);
  fourthShape.quadraticCurveTo(-0.042, 0.135, 0.015, 0.12);
  fourthShape.closePath();
  const fourthGeo = track(
    new THREE.ExtrudeGeometry(fourthShape, {
      depth: 0.028,
      bevelEnabled: true,
      bevelThickness: 0.009,
      bevelSize: 0.007,
      bevelSegments: 2,
    })
  );
  fourthGeo.translate(0, 0, -0.014);
  const fourthTroch = new THREE.Mesh(fourthGeo, ochreBoneMat);
  fourthTroch.position.set(-0.056, -0.285, side * -0.012);
  fourthTroch.rotation.z = -0.12;
  thighPivot.add(fourthTroch);

  const medCondyle = new THREE.Mesh(
    createCondyleBlobGeometry(0.095, 0.082, 0.064, side * 6.2, track),
    darkBoneMat
  );
  medCondyle.position.set(-0.026, -thighLen + 0.045, side * -0.066);
  thighPivot.add(medCondyle);

  const latCondyle = new THREE.Mesh(
    createCondyleBlobGeometry(0.088, 0.078, 0.062, side * 7.5, track),
    darkBoneMat
  );
  latCondyle.position.set(-0.016, -thighLen + 0.048, side * 0.064);
  thighPivot.add(latCondyle);

  const fibCondyle = new THREE.Mesh(
    createCondyleBlobGeometry(0.056, 0.058, 0.048, side * 8.3, track),
    ochreBoneMat
  );
  fibCondyle.position.set(-0.072, -thighLen + 0.068, side * 0.088);
  thighPivot.add(fibCondyle);

  const kneeShadow = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.052, 0.052, 0.145, 12)),
    jointDarkMat
  );
  kneeShadow.rotation.x = Math.PI * 0.5;
  kneeShadow.position.set(0.005, -thighLen, 0);
  thighPivot.add(kneeShadow);

  // --- B. 脛骨（Tibia）・腓骨（Fibula）・滑らかな脛骨稜 ---
  const shinLen = 0.74;
  const shinPivot = new THREE.Group();
  shinPivot.position.y = -thighLen;
  shinPivot.rotation.z = shinLocal;
  thighPivot.add(shinPivot);

  const tibiaGeo = createSculptedBoneGeometry(
    {
      length: shinLen,
      rTop: 0.092,
      rMid: 0.053,
      rBot: 0.078,
      topFlareX: 1.44,
      topFlareZ: 1.24,
      botFlareX: 0.96,
      botFlareZ: 1.54,
      topGroove: 0.28,
      botGroove: 0.34,
      bowX: -0.022,
      capBump: 0.018,
      rugosity: 0.1,
      seed: side * 5.7,
    },
    track
  );
  const tibia = new THREE.Mesh(tibiaGeo, boneMat);
  tibia.position.set(0, -shinLen * 0.5, 0);
  shinPivot.add(tibia);

  const tibPlateauMed = new THREE.Mesh(
    createCondyleBlobGeometry(0.082, 0.048, 0.068, side * 9.1, track),
    ochreBoneMat
  );
  tibPlateauMed.position.set(-0.02, -0.028, side * -0.052);
  shinPivot.add(tibPlateauMed);

  const tibPlateauLat = new THREE.Mesh(
    createCondyleBlobGeometry(0.078, 0.046, 0.064, side * 9.9, track),
    ochreBoneMat
  );
  tibPlateauLat.position.set(-0.02, -0.028, side * 0.054);
  shinPivot.add(tibPlateauLat);

  const cnemialShape = new THREE.Shape();
  cnemialShape.moveTo(-0.02, -0.185);
  cnemialShape.quadraticCurveTo(0.058, -0.155, 0.092, -0.075);
  cnemialShape.quadraticCurveTo(0.118, -0.01, 0.092, 0.04);
  cnemialShape.quadraticCurveTo(0.038, 0.055, -0.02, 0.015);
  cnemialShape.closePath();
  const cnemialGeo = track(
    new THREE.ExtrudeGeometry(cnemialShape, {
      depth: 0.048,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.012,
      bevelSegments: 2,
    })
  );
  cnemialGeo.translate(0, 0, -0.024);
  const cnemial = new THREE.Mesh(cnemialGeo, boneMat);
  cnemial.position.set(0.034, -0.038, side * 0.01);
  cnemial.rotation.y = side * -0.12;
  shinPivot.add(cnemial);

  const fibulaGeo = createSculptedBoneGeometry(
    {
      length: shinLen * 0.96,
      rTop: 0.04,
      rMid: 0.019,
      rBot: 0.028,
      topFlareX: 1.48,
      topFlareZ: 0.85,
      botFlareX: 1.24,
      bowX: -0.016,
      capBump: 0.009,
      rugosity: 0.09,
      seed: 8.1 + side,
    },
    track
  );
  const fibula = new THREE.Mesh(fibulaGeo, darkBoneMat);
  fibula.position.set(-0.022, -shinLen * 0.495, side * 0.074);
  fibula.rotation.z = -0.02;
  shinPivot.add(fibula);

  const fibHead = new THREE.Mesh(
    createCondyleBlobGeometry(0.068, 0.044, 0.034, side * 10.4, track),
    darkBoneMat
  );
  fibHead.position.set(-0.028, -0.025, side * 0.084);
  shinPivot.add(fibHead);

  // --- C. 足首関節（距骨 Astragalus＋三角上行突起 ＋ 踵骨 Calcaneum） ---
  const astBody = new THREE.Mesh(
    createCondyleBlobGeometry(0.068, 0.046, 0.105, side * 11.2, track),
    darkBoneMat
  );
  astBody.position.set(0.012, -shinLen + 0.012, side * -0.01);
  shinPivot.add(astBody);

  const ascShape = new THREE.Shape();
  ascShape.moveTo(-0.072, 0);
  ascShape.lineTo(0.072, 0);
  ascShape.quadraticCurveTo(0.052, 0.1, 0.012, 0.195);
  ascShape.quadraticCurveTo(-0.032, 0.095, -0.072, 0);
  const ascGeo = track(
    new THREE.ExtrudeGeometry(ascShape, {
      depth: 0.022,
      bevelEnabled: true,
      bevelThickness: 0.007,
      bevelSize: 0.005,
      bevelSegments: 2,
    })
  );
  ascGeo.translate(0, 0, -0.011);
  ascGeo.rotateY(Math.PI * 0.5);
  const ascProc = new THREE.Mesh(ascGeo, ochreBoneMat);
  ascProc.position.set(0.056, -shinLen + 0.032, side * -0.008);
  ascProc.rotation.z = 0.08;
  shinPivot.add(ascProc);

  const calcaneum = new THREE.Mesh(
    createCondyleBlobGeometry(0.054, 0.044, 0.034, side * 12.1, track),
    darkBoneMat
  );
  calcaneum.position.set(-0.002, -shinLen + 0.014, side * 0.086);
  shinPivot.add(calcaneum);

  const ankleShadow = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.034, 0.034, 0.172, 12)),
    jointDarkMat
  );
  ankleShadow.rotation.x = Math.PI * 0.5;
  ankleShadow.position.set(0.004, -shinLen - 0.012, 0);
  shinPivot.add(ankleShadow);

  // --- D. 中足骨（挟足型 arctometatarsalian） ---
  const metaLen = 0.4;
  const metaPivot = new THREE.Group();
  metaPivot.position.y = -shinLen;
  metaPivot.rotation.z = metaLocal;
  shinPivot.add(metaPivot);

  const tarsalPad = new THREE.Mesh(
    createCondyleBlobGeometry(0.055, 0.016, 0.082, side * 13.0, track),
    darkBoneMat
  );
  tarsalPad.position.set(0.002, -0.014, 0);
  metaPivot.add(tarsalPad);

  const metaSpecs: Array<{
    mz: number;
    mx: number;
    rTop: number;
    rMid: number;
    rBot: number;
    mat: THREE.Material;
  }> = [
    { mz: -0.046, mx: 0.004, rTop: 0.038, rMid: 0.025, rBot: 0.036, mat: boneMat },
    { mz: 0, mx: -0.01, rTop: 0.014, rMid: 0.022, rBot: 0.044, mat: darkBoneMat },
    { mz: 0.046, mx: 0.004, rTop: 0.038, rMid: 0.025, rBot: 0.036, mat: boneMat },
  ];
  metaSpecs.forEach((ms, idx) => {
    const mGeo = createSculptedBoneGeometry(
      {
        length: metaLen,
        rTop: ms.rTop,
        rMid: ms.rMid,
        rBot: ms.rBot,
        topFlareX: idx === 1 ? 1.0 : 1.28,
        botFlareX: 1.32,
        botFlareZ: 1.22,
        botGroove: 0.28,
        capBump: 0.01,
        rugosity: 0.08,
        seed: idx * 3.3 + side,
      },
      track
    );
    const m = new THREE.Mesh(mGeo, ms.mat);
    m.position.set(ms.mx, -metaLen * 0.5, ms.mz);
    metaPivot.add(m);
  });

  // --- E. 足趾（滑車関節＋靭帯付着窪み＋関節隙間＋爪根元の骨質リング） ---
  const footPivot = new THREE.Group();
  footPivot.position.y = -metaLen;
  footPivot.rotation.z = -(thighAbs + shinLocal + metaLocal);
  metaPivot.add(footPivot);

  const toeSpecs: Array<[number, number, number]> = [
    [-0.105, -0.35, 0.92],
    [0, 0, 1.15],
    [0.105, 0.35, 0.92],
  ];

  const phal1Geo = createPhalanxGeometry(0.135, 0.038, 0.023, 0.033, track);
  const phal2Geo = createPhalanxGeometry(0.102, 0.031, 0.019, 0.026, track);
  const jointPinGeo = track(new THREE.CylinderGeometry(0.014, 0.014, 0.042, 10));
  jointPinGeo.rotateX(Math.PI * 0.5);

  const ungualLipGeo = createCondyleBlobGeometry(0.02, 0.032, 0.024, 3.3, track);

  const talonGeo = createCurvedClawGeometry(
    [
      [0, 0, 0],
      [0.068, 0.012, 0],
      [0.142, -0.01, 0],
      [0.195, -0.046, 0],
    ],
    0.03,
    0.0022,
    0.62,
    12,
    8,
    track
  );

  for (const [tz, yaw, scale] of toeSpecs) {
    const toe = new THREE.Group();
    toe.position.set(0.02, 0.03, tz);
    toe.rotation.y = yaw;
    toe.scale.setScalar(scale);

    const j0 = new THREE.Mesh(jointPinGeo, jointDarkMat);
    j0.position.set(0.006, 0.018, 0);
    toe.add(j0);

    const p1 = new THREE.Mesh(phal1Geo, boneMat);
    p1.position.set(0.064, 0.012, 0);
    p1.rotation.z = -0.14;
    toe.add(p1);

    const j1 = new THREE.Mesh(jointPinGeo, jointDarkMat);
    j1.position.set(0.122, 0.004, 0);
    j1.scale.setScalar(0.84);
    toe.add(j1);

    const p2 = new THREE.Mesh(phal2Geo, boneMat);
    p2.position.set(0.168, 0.002, 0);
    p2.rotation.z = -0.04;
    toe.add(p2);

    const ungualLip = new THREE.Mesh(ungualLipGeo, ochreBoneMat);
    ungualLip.position.set(0.205, 0.004, 0);
    toe.add(ungualLip);

    const talon = new THREE.Mesh(talonGeo, clawMat);
    talon.position.set(0.204, 0.004, 0);
    toe.add(talon);

    footPivot.add(toe);
  }

  const meta1 = new THREE.Mesh(
    createSculptedBoneGeometry(
      { length: 0.13, rTop: 0.012, rMid: 0.015, rBot: 0.022, capBump: 0.006, rugosity: 0.08, seed: 5.2 },
      track
    ),
    darkBoneMat
  );
  meta1.position.set(-0.022, 0.215, side * -0.044);
  meta1.rotation.z = -0.34;
  footPivot.add(meta1);

  const dewClaw = new THREE.Mesh(
    createCurvedClawGeometry(
      [
        [0, 0, 0],
        [-0.048, -0.026, 0],
        [-0.088, -0.076, 0],
      ],
      0.019,
      0.002,
      0.65,
      8,
      7,
      track
    ),
    clawMat
  );
  dewClaw.position.set(-0.042, 0.17, side * -0.045);
  footPivot.add(dewClaw);

  return leg;
}

/** 湾曲した肩甲骨・幅広い烏口骨プレート＋内向き2本指のTレックス前足 */
function buildForeArm(
  side: number,
  skeletonRoot: THREE.Group,
  boneMat: THREE.Material,
  darkBoneMat: THREE.Material,
  ochreBoneMat: THREE.Material,
  clawMat: THREE.Material,
  track: TrackFn
) {
  const scapShape = new THREE.Shape();
  scapShape.moveTo(0.0, 0.0);
  scapShape.quadraticCurveTo(0.11, 0.08, 0.065, 0.24);
  scapShape.quadraticCurveTo(0.045, 0.5, 0.125, 0.76);
  scapShape.lineTo(-0.045, 0.78);
  scapShape.quadraticCurveTo(-0.02, 0.5, -0.035, 0.24);
  scapShape.quadraticCurveTo(-0.14, 0.11, -0.1, -0.06);
  scapShape.quadraticCurveTo(-0.04, -0.13, 0.055, -0.08);
  scapShape.closePath();

  const scapGeo = track(
    new THREE.ExtrudeGeometry(scapShape, {
      depth: 0.036,
      bevelEnabled: true,
      bevelThickness: 0.013,
      bevelSize: 0.01,
      bevelSegments: 2,
    })
  );
  scapGeo.translate(0, 0, -0.018);
  const scap = new THREE.Mesh(scapGeo, boneMat);
  scap.position.set(1.13, 0.94, side * 0.31);
  scap.rotation.z = 0.74;
  scap.rotation.y = side * -0.14;
  skeletonRoot.add(scap);

  const coracoid = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.105, 0.09, 0.03, 14)),
    darkBoneMat
  );
  coracoid.position.set(1.15, 0.87, side * 0.25);
  coracoid.rotation.x = Math.PI * 0.5;
  coracoid.rotation.z = side * 0.22;
  coracoid.rotation.y = side * -0.35;
  skeletonRoot.add(coracoid);

  const arm = new THREE.Group();
  arm.position.set(1.15, 0.9, side * 0.32);
  arm.rotation.y = side * 0.16;

  const humLen = 0.28;
  const humerusGeo = createSculptedBoneGeometry(
    {
      length: humLen,
      rTop: 0.044,
      rMid: 0.025,
      rBot: 0.035,
      topFlareX: 1.32,
      botFlareZ: 1.32,
      botGroove: 0.22,
      bowX: -0.015,
      capBump: 0.01,
      rugosity: 0.09,
      seed: side * 3.1,
    },
    track
  );
  const humerusPivot = new THREE.Group();
  humerusPivot.rotation.z = -0.34;
  arm.add(humerusPivot);

  const humerus = new THREE.Mesh(humerusGeo, boneMat);
  humerus.position.y = -humLen * 0.5;
  humerusPivot.add(humerus);

  const forePivot = new THREE.Group();
  forePivot.position.set(-0.005, -humLen + 0.015, 0);
  forePivot.rotation.z = 1.5;
  humerusPivot.add(forePivot);

  const ulnaLen = 0.24;
  const ulnaGeo = createSculptedBoneGeometry(
    {
      length: ulnaLen,
      rTop: 0.026,
      rMid: 0.015,
      rBot: 0.02,
      topFlareX: 1.42,
      capBump: 0.006,
      rugosity: 0.07,
      seed: 1.1,
    },
    track
  );
  const ulna = new THREE.Mesh(ulnaGeo, ochreBoneMat);
  ulna.position.set(-0.012, -0.095, 0);
  forePivot.add(ulna);

  const radiusBone = new THREE.Mesh(
    createSculptedBoneGeometry(
      {
        length: 0.21,
        rTop: 0.016,
        rMid: 0.011,
        rBot: 0.015,
        capBump: 0.004,
        rugosity: 0.07,
        seed: 2.2,
      },
      track
    ),
    boneMat
  );
  radiusBone.position.set(0.016, -0.102, 0.006);
  forePivot.add(radiusBone);

  const handPivot = new THREE.Group();
  handPivot.position.set(0.002, -0.205, 0);
  handPivot.rotation.z = -0.44;
  forePivot.add(handPivot);

  const carpal = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.064, 0.044, 0.036)),
    darkBoneMat
  );
  carpal.position.y = -0.012;
  handPivot.add(carpal);

  const fingerGeo = createSculptedBoneGeometry(
    {
      length: 0.088,
      rTop: 0.014,
      rMid: 0.009,
      rBot: 0.012,
      capBump: 0.004,
      rugosity: 0.06,
      seed: 6.4,
    },
    track
  );
  const fingerClawGeo = createCurvedClawGeometry(
    [
      [0, 0, 0],
      [-0.014, -0.048, 0],
      [-0.044, -0.092, 0],
    ],
    0.012,
    0.0018,
    0.62,
    9,
    7,
    track
  );

  for (const [fx, lenScale, pitchZ] of [
    [0.018, 0.86, 0.08],
    [-0.018, 1.05, -0.06],
  ]) {
    const f = new THREE.Group();
    f.position.set(fx, -0.024, 0);
    f.rotation.z = pitchZ;
    f.scale.setScalar(lenScale);

    const phal = new THREE.Mesh(fingerGeo, boneMat);
    phal.position.y = -0.042;
    f.add(phal);

    const claw = new THREE.Mesh(fingerClawGeo, clawMat);
    claw.position.set(0, -0.082, 0);
    f.add(claw);

    handPivot.add(f);
  }

  skeletonRoot.add(arm);
}

export function createDinoExhibit(options: DinoOptions = {}): DinoExhibit {
  const rand = options.random ?? createSeededRandom(20261219);
  const group = new THREE.Group();
  group.name = 'exhibit-dino';

  const disposables: Array<{ dispose: () => void }> = [];
  const track: TrackFn = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // --- マテリアル（全身を統一した暗褐色の化石トーンに合わせ、白浮き・黄浮きを解消） ---
  const bodyTex = createFossilTextures(rand, '#2f2118', '#634229', '#886344', 'body');
  track(bodyTex.map);
  track(bodyTex.roughnessMap);
  track(bodyTex.bumpMap);

  const skullTex = createFossilTextures(rand, '#312218', '#664329', '#8f6746', 'skull');
  track(skullTex.map);
  track(skullTex.roughnessMap);
  track(skullTex.bumpMap);

  const toothTex = track(createToothEnamelTexture());

  const boneMat = track(
    new THREE.MeshStandardMaterial({
      map: bodyTex.map,
      roughnessMap: bodyTex.roughnessMap,
      bumpMap: bodyTex.bumpMap,
      bumpScale: 0.024,
      roughness: 0.74,
      metalness: 0.06,
    })
  );

  const darkBoneMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x806a5a,
      map: bodyTex.map,
      roughnessMap: bodyTex.roughnessMap,
      bumpMap: bodyTex.bumpMap,
      bumpScale: 0.028,
      roughness: 0.78,
      metalness: 0.06,
    })
  );

  const ochreBoneMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x927258,
      map: bodyTex.map,
      roughnessMap: bodyTex.roughnessMap,
      bumpMap: bodyTex.bumpMap,
      bumpScale: 0.02,
      roughness: 0.76,
      metalness: 0.05,
    })
  );

  const skullMat = track(
    new THREE.MeshStandardMaterial({
      map: skullTex.map,
      roughnessMap: skullTex.roughnessMap,
      bumpMap: skullTex.bumpMap,
      bumpScale: 0.044,
      roughness: 0.76,
      metalness: 0.05,
    })
  );

  const darkSkullMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x846e5d,
      map: skullTex.map,
      roughnessMap: skullTex.roughnessMap,
      bumpMap: skullTex.bumpMap,
      bumpScale: 0.046,
      roughness: 0.8,
      metalness: 0.05,
    })
  );

  const ochreSkullMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x9c7b60,
      map: skullTex.map,
      roughnessMap: skullTex.roughnessMap,
      bumpMap: skullTex.bumpMap,
      bumpScale: 0.04,
      roughness: 0.76,
      metalness: 0.05,
    })
  );

  const foramenMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x0c0806,
      roughness: 0.96,
      metalness: 0.0,
    })
  );

  const jointDarkMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x160f0b,
      roughness: 0.96,
      metalness: 0.0,
    })
  );

  const toothMat = track(
    new THREE.MeshStandardMaterial({
      map: toothTex,
      roughness: 0.24,
      metalness: 0.14,
    })
  );

  const clawMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1d1511,
      roughnessMap: bodyTex.roughnessMap,
      roughness: 0.38,
      metalness: 0.2,
    })
  );

  const steelMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x16161a,
      roughness: 0.34,
      metalness: 0.88,
    })
  );

  const eyeGlowMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xff1e00,
      emissive: new THREE.Color(0xff1e00),
      emissiveIntensity: 0,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      roughness: 0.2,
    })
  );

  const eyeHaloMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xff2a00,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );

  // --- 段差付き石灰岩台座＋ブロンズ銘板 ---
  const stoneTex = createLimestoneTexture(rand);
  track(stoneTex.map);
  track(stoneTex.bumpMap);

  const stoneMat = track(
    new THREE.MeshStandardMaterial({
      map: stoneTex.map,
      bumpMap: stoneTex.bumpMap,
      bumpScale: 0.016,
      roughness: 0.92,
      metalness: 0.02,
    })
  );

  const BASE_BOTTOM_TOP = 0.14;
  const BASE_MID_TOP = 0.24;
  const PLATFORM_TOP_Y = 0.32;

  const baseBottom = new THREE.Mesh(track(new THREE.BoxGeometry(4.8, 0.14, 2.0)), stoneMat);
  baseBottom.position.y = 0.07;
  group.add(baseBottom);

  const baseMid = new THREE.Mesh(track(new THREE.BoxGeometry(4.1, 0.1, 1.66)), stoneMat);
  baseMid.position.set(-0.08, 0.19, 0);
  group.add(baseMid);

  const baseTop = new THREE.Mesh(track(new THREE.BoxGeometry(3.2, 0.08, 1.38)), stoneMat);
  baseTop.position.set(-0.1, 0.28, 0);
  group.add(baseTop);

  const plaqueTex = track(createPlaqueTexture());
  const plaqueMat = track(
    new THREE.MeshStandardMaterial({
      map: plaqueTex,
      roughness: 0.42,
      metalness: 0.55,
    })
  );
  const plaque = new THREE.Mesh(track(new THREE.BoxGeometry(0.68, 0.115, 0.02)), plaqueMat);
  plaque.position.set(1.38, 0.072, 1.005);
  group.add(plaque);

  // --- 骨格ルート ---
  const bodyRoot = new THREE.Group();
  bodyRoot.position.y = PLATFORM_TOP_Y;
  group.add(bodyRoot);

  const SKEL_SCALE = 0.85;
  const skeletonRoot = new THREE.Group();
  skeletonRoot.scale.setScalar(SKEL_SCALE);
  skeletonRoot.position.x = 0.28;
  bodyRoot.add(skeletonRoot);

  const upAxis = new THREE.Vector3(0, 1, 0);

  // --- 1. 骨盤 ---
  const pelvisGroup = new THREE.Group();
  pelvisGroup.position.set(-0.22, 1.48, 0);
  skeletonRoot.add(pelvisGroup);

  const iliumShape = new THREE.Shape();
  iliumShape.moveTo(-0.5, 0.04);
  iliumShape.quadraticCurveTo(-0.18, 0.35, 0.34, 0.25);
  iliumShape.quadraticCurveTo(0.52, 0.11, 0.36, -0.07);
  iliumShape.lineTo(0.14, -0.08);
  iliumShape.quadraticCurveTo(0.0, 0.08, -0.14, -0.08);
  iliumShape.lineTo(-0.36, -0.06);
  iliumShape.closePath();

  const iliumGeo = track(
    new THREE.ExtrudeGeometry(iliumShape, {
      depth: 0.06,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.016,
      bevelSegments: 2,
    })
  );
  iliumGeo.translate(0, 0, -0.03);

  const hoodGeo = track(new THREE.TorusGeometry(0.12, 0.036, 12, 20, Math.PI * 1.15));
  const socketBackGeo = track(new THREE.CylinderGeometry(0.098, 0.098, 0.03, 18));
  socketBackGeo.rotateX(Math.PI * 0.5);
  const peduncleGeo = createCondyleBlobGeometry(0.056, 0.068, 0.05, 2.9, track);

  for (const side of [-1, 1]) {
    const ilium = new THREE.Mesh(iliumGeo, boneMat);
    ilium.position.z = side * 0.19;
    ilium.rotation.y = side * -0.07;
    pelvisGroup.add(ilium);

    const hood = new THREE.Mesh(hoodGeo, darkBoneMat);
    hood.position.set(0.0, -0.038, side * 0.232);
    hood.rotation.z = -0.08;
    hood.rotation.x = side * -0.16;
    pelvisGroup.add(hood);

    const recess = new THREE.Mesh(socketBackGeo, jointDarkMat);
    recess.position.set(0.0, -0.048, side * 0.188);
    pelvisGroup.add(recess);

    const pubicPed = new THREE.Mesh(peduncleGeo, ochreBoneMat);
    pubicPed.position.set(0.118, -0.078, side * 0.206);
    pelvisGroup.add(pubicPed);

    const ischialPed = new THREE.Mesh(peduncleGeo, ochreBoneMat);
    ischialPed.position.set(-0.118, -0.072, side * 0.206);
    pelvisGroup.add(ischialPed);
  }

  const sacrum = new THREE.Mesh(track(new THREE.BoxGeometry(0.74, 0.15, 0.34)), darkBoneMat);
  sacrum.position.set(-0.04, 0.09, 0);
  pelvisGroup.add(sacrum);

  const pubisGeo = createSculptedBoneGeometry(
    {
      length: 0.68,
      rTop: 0.056,
      rMid: 0.034,
      rBot: 0.052,
      topFlareX: 1.32,
      bowX: 0.024,
      capBump: 0.014,
      rugosity: 0.09,
      seed: 2.3,
    },
    track
  );
  for (const side of [-1, 1]) {
    const pubis = new THREE.Mesh(pubisGeo, boneMat);
    pubis.position.set(0.14, -0.34, side * 0.12);
    pubis.rotation.z = 0.22;
    pelvisGroup.add(pubis);
  }

  const bootShape = new THREE.Shape();
  bootShape.moveTo(-0.31, -0.045);
  bootShape.quadraticCurveTo(0.0, -0.095, 0.24, -0.045);
  bootShape.quadraticCurveTo(0.28, 0.035, 0.09, 0.09);
  bootShape.lineTo(-0.1, 0.09);
  bootShape.quadraticCurveTo(-0.33, 0.03, -0.31, -0.045);
  const bootGeo = track(
    new THREE.ExtrudeGeometry(bootShape, {
      depth: 0.18,
      bevelEnabled: true,
      bevelThickness: 0.022,
      bevelSize: 0.018,
      bevelSegments: 2,
    })
  );
  bootGeo.center();
  const pubicBoot = new THREE.Mesh(bootGeo, darkBoneMat);
  pubicBoot.position.set(0.22, -0.68, 0);
  pelvisGroup.add(pubicBoot);

  const ischiumGeo = createSculptedBoneGeometry(
    {
      length: 0.6,
      rTop: 0.048,
      rMid: 0.027,
      rBot: 0.022,
      topFlareX: 1.32,
      botFlareX: 1.25,
      capBump: 0.008,
      rugosity: 0.09,
      seed: 7.4,
    },
    track
  );
  for (const side of [-1, 1]) {
    const ischium = new THREE.Mesh(ischiumGeo, ochreBoneMat);
    ischium.position.set(-0.3, -0.22, side * 0.105);
    ischium.rotation.z = -0.84;
    pelvisGroup.add(ischium);
  }

  // --- 2. 背骨〜S字カーブの首 ---
  const spineCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.42, 1.5, 0),
    new THREE.Vector3(-0.08, 1.54, 0),
    new THREE.Vector3(0.34, 1.53, 0),
    new THREE.Vector3(0.76, 1.5, 0),
    new THREE.Vector3(1.08, 1.46, 0),
    new THREE.Vector3(1.34, 1.56, 0),
    new THREE.Vector3(1.54, 1.76, 0),
  ]);

  const vertebraeCount = 19;
  const centrumGeo = createSculptedBoneGeometry(
    {
      length: 0.118,
      rTop: 0.088,
      rMid: 0.056,
      rBot: 0.088,
      capBump: 0.011,
      rugosity: 0.1,
      seed: 3.7,
    },
    track
  );

  const neuralShape = new THREE.Shape();
  neuralShape.moveTo(-0.026, 0);
  neuralShape.lineTo(0.028, 0);
  neuralShape.lineTo(0.04, 0.225);
  neuralShape.lineTo(-0.036, 0.235);
  neuralShape.closePath();
  const neuralGeo = track(
    new THREE.ExtrudeGeometry(neuralShape, {
      depth: 0.038,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.006,
      bevelSegments: 2,
    })
  );
  neuralGeo.translate(0, 0, -0.019);

  const transverseGeo = track(new THREE.BoxGeometry(0.036, 0.024, 0.26));

  for (let i = 0; i < vertebraeCount; i++) {
    const t = i / (vertebraeCount - 1);
    const pt = spineCurve.getPoint(t);
    const tan = spineCurve.getTangent(t);

    const vGroup = new THREE.Group();
    vGroup.position.copy(pt);
    vGroup.quaternion.setFromUnitVectors(upAxis, tan);

    const cScale = i > 14 ? 0.88 : i < 4 ? 1.08 : 1.0;
    const centrum = new THREE.Mesh(centrumGeo, i % 3 === 0 ? darkBoneMat : boneMat);
    centrum.scale.set(cScale, 1.0, cScale);
    vGroup.add(centrum);
    skeletonRoot.add(vGroup);

    const dorsal = new THREE.Mesh(neuralGeo, i % 3 === 0 ? darkBoneMat : boneMat);
    dorsal.position.copy(pt).add(new THREE.Vector3(0, 0.025, 0));
    dorsal.rotation.z = Math.atan2(tan.y, tan.x) - (i > 13 ? 0.28 : 0.16);
    dorsal.scale.y = i < 5 ? 1.16 : i > 15 ? 0.84 : i > 12 ? 1.08 : 0.96;
    skeletonRoot.add(dorsal);

    if (i > 1 && i < vertebraeCount - 2) {
      const tr = new THREE.Mesh(transverseGeo, ochreBoneMat);
      tr.position.copy(pt).add(new THREE.Vector3(0, 0.02, 0));
      tr.rotation.z = Math.atan2(tan.y, tan.x);
      skeletonRoot.add(tr);
    }

    if (i >= 14 && i <= 17) {
      const cRibGeo = createTaperedRibGeometry(
        [
          [0, -0.02, 0.06],
          [-0.08, -0.1, 0.09],
          [-0.2, -0.16, 0.075],
        ],
        0.014,
        0.004,
        1.1,
        0.75,
        8,
        6,
        track
      );
      for (const side of [-1, 1]) {
        const cRib = new THREE.Mesh(cRibGeo, ochreBoneMat);
        cRib.position.copy(pt);
        cRib.scale.z = side;
        skeletonRoot.add(cRib);
      }
    }
  }

  // --- 3. 巨大な胸郭 ---
  const ribGroup = new THREE.Group();
  ribGroup.position.set(0.48, 1.49, 0);
  skeletonRoot.add(ribGroup);

  const ribCount = 14;
  for (let i = 0; i < ribCount; i++) {
    const t = i / (ribCount - 1);
    const arch = Math.sin(Math.pow(t, 0.88) * Math.PI);
    const widthZ = 0.21 + arch * 0.31;
    const dropY = 0.3 + arch * 0.56;
    const sweepBack = -0.06 - arch * 0.14;
    const rTop = 0.021 + arch * 0.01;
    const rGeo = createTaperedRibGeometry(
      [
        [0, 0.03, 0.03],
        [sweepBack * 0.3, -dropY * 0.2, widthZ * 0.96],
        [sweepBack * 0.72, -dropY * 0.62, widthZ * 0.86],
        [sweepBack, -dropY, widthZ * 0.2],
      ],
      rTop,
      0.009,
      1.25,
      0.72,
      16,
      8,
      track
    );

    for (const side of [-1, 1]) {
      const rib = new THREE.Mesh(rGeo, i % 4 === 1 ? ochreBoneMat : boneMat);
      rib.position.x = (t - 0.4) * 1.16;
      rib.scale.z = side;
      ribGroup.add(rib);
    }
  }

  const furculaGeo = createTaperedRibGeometry(
    [
      [0.02, 0.04, -0.22],
      [0.06, -0.06, 0],
      [0.02, 0.04, 0.22],
    ],
    0.019,
    0.019,
    1.1,
    0.85,
    12,
    7,
    track
  );
  const furcula = new THREE.Mesh(furculaGeo, ochreBoneMat);
  furcula.position.set(1.13, 0.85, 0);
  skeletonRoot.add(furcula);

  const gastCount = 10;
  for (let i = 0; i < gastCount; i++) {
    const t = i / (gastCount - 1);
    const gx = THREE.MathUtils.lerp(0.04, 0.84, t);
    const dip = Math.sin(t * Math.PI);
    const gy = THREE.MathUtils.lerp(0.8, 0.73, t) - dip * 0.145;
    const hw = 0.16 + dip * 0.18;
    const gGeo = createTaperedRibGeometry(
      [
        [0, 0.06, -hw],
        [0.055, -0.015, 0],
        [0, 0.06, hw],
      ],
      0.011,
      0.011,
      1.15,
      0.7,
      12,
      6,
      track
    );
    const gMesh = new THREE.Mesh(gGeo, i % 2 === 0 ? ochreBoneMat : boneMat);
    gMesh.position.set(gx, gy, 0);
    gMesh.rotation.z = 0.14;
    skeletonRoot.add(gMesh);
  }

  // --- 4. 肩甲骨・烏口骨ブレード＋前足 ---
  for (const side of [-1, 1]) {
    buildForeArm(side, skeletonRoot, boneMat, darkBoneMat, ochreBoneMat, clawMat, track);
  }

  // --- 5. 色調統一＆再彫刻Tレックス頭部 ---
  const { headGroup, jawPivot, eyeMeshes } = buildIntimidatingRexHead(
    skullMat,
    darkSkullMat,
    ochreSkullMat,
    toothMat,
    foramenMat,
    eyeGlowMat,
    eyeHaloMat,
    track
  );
  headGroup.position.set(1.5, 1.73, 0);
  headGroup.rotation.z = -0.18;
  headGroup.scale.setScalar(1.08);
  skeletonRoot.add(headGroup);

  // --- 6. 高精細関節の後ろ足 ---
  const legRight = buildHindLeg(
    1,
    new THREE.Vector3(-0.22, 1.4, 0.28),
    0.52,
    -0.36,
    0.28,
    boneMat,
    darkBoneMat,
    ochreBoneMat,
    jointDarkMat,
    clawMat,
    track
  );
  skeletonRoot.add(legRight);

  const legLeft = buildHindLeg(
    -1,
    new THREE.Vector3(-0.22, 1.4, -0.28),
    -0.24,
    -0.58,
    0.32,
    boneMat,
    darkBoneMat,
    ochreBoneMat,
    jointDarkMat,
    clawMat,
    track
  );
  skeletonRoot.add(legLeft);

  // --- 7. 長く密に並ぶ24節の尻尾 ---
  const tailSegments: THREE.Group[] = [];
  let tailParent: THREE.Object3D = skeletonRoot;
  const tailSegCount = 24;
  for (let i = 0; i < tailSegCount; i++) {
    const t = i / (tailSegCount - 1);
    const stepLen = THREE.MathUtils.lerp(0.155, 0.082, t);
    const segGroup = new THREE.Group();
    if (i === 0) {
      segGroup.position.set(-0.46, 1.5, 0);
      segGroup.rotation.z = 0.045;
    } else {
      segGroup.position.set(
        -THREE.MathUtils.lerp(0.155, 0.082, (i - 1) / (tailSegCount - 1)),
        0,
        0
      );
      segGroup.rotation.z = i <= 5 ? 0.012 : i <= 12 ? -0.016 : -0.018;
    }

    const rStart = 0.072 * Math.pow(1 - t * 0.92, 1.05);
    const rEnd = 0.072 * Math.pow(1 - Math.min(1, (i + 1) / tailSegCount) * 0.92, 1.05);
    const segGeo = createSculptedBoneGeometry(
      {
        length: stepLen * 1.08,
        rTop: Math.max(rEnd, 0.008),
        rMid: Math.max((rStart + rEnd) * 0.38, 0.006),
        rBot: Math.max(rStart, 0.009),
        capBump: 0.005,
        rugosity: 0.08,
        seed: i * 1.4,
      },
      track
    );
    segGeo.rotateZ(Math.PI * 0.5);
    const segMesh = new THREE.Mesh(segGeo, i % 3 === 1 ? darkBoneMat : boneMat);
    segMesh.position.x = -stepLen * 0.5;
    segGroup.add(segMesh);

    if (i < 20) {
      const spH = 0.165 * (1 - i * 0.045);
      const sp = new THREE.Mesh(
        track(new THREE.BoxGeometry(stepLen * 0.34, spH, 0.022 * (1 - t * 0.5))),
        i % 2 === 0 ? boneMat : darkBoneMat
      );
      sp.position.set(-stepLen * 0.45, spH * 0.5 + rStart * 0.42, 0);
      sp.rotation.z = 0.3 + t * 0.25;
      segGroup.add(sp);
    }

    if (i < 13) {
      const tw = 0.24 * (1 - i * 0.068);
      const tr = new THREE.Mesh(
        track(new THREE.BoxGeometry(stepLen * 0.3, 0.018, tw)),
        ochreBoneMat
      );
      tr.position.set(-stepLen * 0.5, 0.008, 0);
      segGroup.add(tr);
    }

    if (i < 18) {
      const chH = 0.185 * (1 - i * 0.048);
      const chGeo = createSculptedBoneGeometry(
        {
          length: chH,
          rTop: 0.018 * (1 - t * 0.4),
          rMid: 0.011 * (1 - t * 0.4),
          rBot: 0.007,
          capBump: 0.003,
          rugosity: 0.07,
          seed: i * 2.7,
        },
        track
      );
      const ch = new THREE.Mesh(chGeo, ochreBoneMat);
      ch.position.set(-stepLen * 0.42, -chH * 0.5 - rStart * 0.28, 0);
      ch.rotation.z = -0.26 - t * 0.18;
      segGroup.add(ch);
    }

    tailParent.add(segGroup);
    tailSegments.push(segGroup);
    tailParent = segGroup;
  }

  const chestAnchor = new THREE.Object3D();
  chestAnchor.position.set(0.58, 0.62, 0);
  skeletonRoot.add(chestAnchor);

  // --- 8. 自動接地キャリブレーション ---
  bodyRoot.position.y = 0;
  bodyRoot.updateMatrixWorld(true);
  const rightBox = new THREE.Box3().setFromObject(legRight);
  const leftBox = new THREE.Box3().setFromObject(legLeft);
  const lowestFootLocalY = Math.min(rightBox.min.y, leftBox.min.y);
  skeletonRoot.position.y = -lowestFootLocalY;
  bodyRoot.position.y = PLATFORM_TOP_Y;
  group.updateMatrixWorld(true);

  // --- 9. 鉄支柱（フランジは台座固定、支柱・U字クレードルは骨格追従） ---
  const supportPoles: Array<{
    pole: THREE.Mesh;
    cradle: THREE.Mesh;
    x: number;
    z: number;
    baseY: number;
    restTopY: number;
    restHeight: number;
  }> = [];
  const tmpPoleDir = new THREE.Vector3();

  const addFittedPole = (x: number, z: number, targetTopY: number) => {
    const baseY =
      x >= -1.7 && x <= 1.5 && Math.abs(z) <= 0.69
        ? PLATFORM_TOP_Y
        : x >= -2.13 && x <= 1.97 && Math.abs(z) <= 0.825
          ? BASE_MID_TOP
          : BASE_BOTTOM_TOP;

    const h = Math.max(0.2, targetTopY - baseY);
    const pole = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.013, 0.016, h, 10)),
      steelMat
    );
    pole.position.set(x, baseY + h * 0.5, z);
    group.add(pole);

    const flange = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.042, 0.046, 0.02, 12)),
      steelMat
    );
    flange.position.set(x, baseY + 0.01, z);
    group.add(flange);

    const cradle = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.044, 0.009, 8, 12, Math.PI)),
      steelMat
    );
    cradle.position.set(x, targetTopY + 0.024, z);
    cradle.rotation.z = Math.PI;
    cradle.rotation.y = Math.PI * 0.5;
    group.add(cradle);

    supportPoles.push({ pole, cradle, x, z, baseY, restTopY: targetTopY, restHeight: h });
  };

  const tmpPos = new THREE.Vector3();
  tailSegments[13].getWorldPosition(tmpPos);
  addFittedPole(tmpPos.x, tmpPos.z, tmpPos.y - 0.028 * SKEL_SCALE);

  tailSegments[5].getWorldPosition(tmpPos);
  addFittedPole(tmpPos.x, tmpPos.z, tmpPos.y - 0.05 * SKEL_SCALE);

  pubicBoot.getWorldPosition(tmpPos);
  addFittedPole(tmpPos.x, tmpPos.z, tmpPos.y - 0.072 * SKEL_SCALE);

  chestAnchor.getWorldPosition(tmpPos);
  addFittedPole(tmpPos.x, tmpPos.z, tmpPos.y - 0.01);

  // --- 状態管理（既存ギミック完全維持） ---
  let touchCount = 0;
  let elapsed = 0;
  let reactionTimer = 0;

  const onTouch = () => {
    touchCount += 1;
    reactionTimer = touchCount >= 2 ? 2.5 : 1.7;
  };

  const update = (dt: number) => {
    elapsed += dt;
    if (reactionTimer > 0) reactionTimer = Math.max(0, reactionTimer - dt);

    const isReviving = touchCount >= 2;
    const dur = isReviving ? 2.5 : 1.7;
    const norm = reactionTimer > 0 ? reactionTimer / dur : 0;

    const tailSpeed = reactionTimer > 0 ? 10 : 1.45;
    const tailAmp = reactionTimer > 0 ? 0.048 : 0.02;
    tailSegments.forEach((seg, i) => {
      seg.rotation.y = Math.sin(elapsed * tailSpeed - i * 0.24) * tailAmp;
    });

    const breath = 1 + Math.sin(elapsed * 1.9) * 0.028;
    ribGroup.scale.set(1, breath, breath);

    if (reactionTimer > dur - 0.22) {
      bodyRoot.position.y = PLATFORM_TOP_Y;
      bodyRoot.scale.set(1.04, 0.88, 1.04);
      jawPivot.rotation.z = 0.04;
      headGroup.rotation.z = -0.25;
    } else if (reactionTimer > 0.001) {
      const jumpHeight = isReviving ? 0.72 : 0.46;
      const bounce =
        Math.abs(Math.sin(norm * Math.PI * (isReviving ? 3 : 2))) * jumpHeight * norm;
      bodyRoot.position.y = PLATFORM_TOP_Y + bounce;
      bodyRoot.scale.set(1, 1, 1);

      const chomp = isReviving
        ? 0.48 + Math.sin(elapsed * 22) * 0.3
        : 0.66 * Math.sin(norm * Math.PI);
      jawPivot.rotation.z = -Math.max(0, chomp);

      headGroup.rotation.z = -0.18 + Math.sin(elapsed * 15) * 0.1 * norm;
      headGroup.rotation.y = Math.sin(elapsed * 12) * 0.16 * norm;
    } else {
      bodyRoot.position.y = PLATFORM_TOP_Y;
      bodyRoot.scale.set(1, 1, 1);
      jawPivot.rotation.z = -0.22 - Math.sin(elapsed * 1.4) * 0.04;
      headGroup.rotation.z = -0.18;
      headGroup.rotation.y = Math.sin(elapsed * 0.7) * 0.06;
    }

    const bodyOffsetY = bodyRoot.position.y - PLATFORM_TOP_Y;
    const scaleXZ = bodyRoot.scale.x;
    const scaleY = bodyRoot.scale.y;
    for (const s of supportPoles) {
      const curX = s.x * scaleXZ;
      const curZ = s.z * scaleXZ;
      const curTopY = PLATFORM_TOP_Y + bodyOffsetY + (s.restTopY - PLATFORM_TOP_Y) * scaleY;
      const dx = curX - s.x;
      const dy = curTopY - s.baseY;
      const dz = curZ - s.z;
      const len = Math.max(0.05, Math.hypot(dx, dy, dz));
      s.pole.position.set(s.x + dx * 0.5, s.baseY + dy * 0.5, s.z + dz * 0.5);
      s.pole.scale.set(1, len / s.restHeight, 1);
      tmpPoleDir.set(dx, dy, dz).normalize();
      s.pole.quaternion.setFromUnitVectors(upAxis, tmpPoleDir);
      s.cradle.position.set(curX, curTopY + 0.024 * scaleY, curZ);
    }

    const lerpFactor = Math.min(1, dt * 8);
    const targetGlow = isReviving
      ? reactionTimer > 0
        ? 4.0 + Math.sin(elapsed * 18) * 1.5
        : 1.5
      : 0;
    const targetOpacity = isReviving ? 0.96 : 0;
    const targetHaloOpacity = isReviving
      ? reactionTimer > 0
        ? 0.44 + Math.sin(elapsed * 18) * 0.16
        : 0.22
      : 0;

    eyeGlowMat.emissiveIntensity = THREE.MathUtils.lerp(
      eyeGlowMat.emissiveIntensity,
      targetGlow,
      lerpFactor
    );
    eyeGlowMat.opacity = THREE.MathUtils.lerp(eyeGlowMat.opacity, targetOpacity, lerpFactor);
    eyeHaloMat.opacity = THREE.MathUtils.lerp(eyeHaloMat.opacity, targetHaloOpacity, lerpFactor);

    const showEyes = eyeGlowMat.opacity > 0.02 || eyeHaloMat.opacity > 0.01;
    for (const eye of eyeMeshes) {
      eye.visible = showEyes;
    }
  };

  const dispose = () => {
    disposables.forEach((d) => d.dispose());
  };

  return { id: 'dino', group, onTouch, update, dispose };
}