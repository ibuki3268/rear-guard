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

/** 1024px ダーク化石テクスチャ（色・粗さ・凹凸） */
function createFossilTextures(rand: () => number, baseHex: string, tintHex: string) {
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
  rCtx.fillStyle = '#bababa';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // 大きな色ムラ（化石の鉱物化・陰影）
  for (let i = 0; i < 180; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 28 + rand() * 90;
    const grad = cCtx.createRadialGradient(x, y, 2, x, y, rad);
    if (rand() > 0.48) {
      grad.addColorStop(0, `${tintHex}36`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
    } else {
      grad.addColorStop(0, 'rgba(18, 11, 7, 0.36)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
    }
    cCtx.fillStyle = grad;
    cCtx.beginPath();
    cCtx.arc(x, y, rad, 0, Math.PI * 2);
    cCtx.fill();
  }

  // 細かい多孔質・ザラつき・微細な凹凸
  for (let i = 0; i < 14000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.8 + rand() * 3.6;
    const dark = rand() > 0.42;
    cCtx.fillStyle = dark ? 'rgba(15, 9, 5, 0.25)' : 'rgba(162, 122, 80, 0.14)';
    cCtx.beginPath();
    cCtx.arc(x, y, r, 0, Math.PI * 2);
    cCtx.fill();

    const rv = Math.floor(dark ? 185 + rand() * 60 : 120 + rand() * 65);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(x, y, r * 1.4, r * 1.4);

    const bv = Math.floor(dark ? 70 + rand() * 45 : 145 + rand() * 60);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, r, r);
  }

  // 骨のひび割れ・筋
  cCtx.lineCap = 'round';
  bCtx.lineCap = 'round';
  for (let i = 0; i < 90; i++) {
    let x = rand() * size;
    let y = rand() * size;
    const lw = 0.7 + rand() * 1.8;
    cCtx.strokeStyle = `rgba(12, 7, 4, ${0.32 + rand() * 0.35})`;
    cCtx.lineWidth = lw;
    bCtx.strokeStyle = 'rgba(20, 20, 20, 0.7)';
    bCtx.lineWidth = lw + 0.6;
    cCtx.beginPath();
    bCtx.beginPath();
    cCtx.moveTo(x, y);
    bCtx.moveTo(x, y);
    const steps = 4 + Math.floor(rand() * 6);
    for (let s = 0; s < steps; s++) {
      x += (rand() - 0.5) * 44;
      y += (rand() - 0.5) * 26;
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

/** 博物館の段差付き石灰岩（ライムストーン）台座テクスチャ */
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

  cCtx.fillStyle = '#c4b9a6';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 5) {
    const shade = 172 + Math.floor((rand() - 0.5) * 34);
    cCtx.fillStyle = `rgb(${shade + 8}, ${shade}, ${shade - 16})`;
    cCtx.fillRect(0, y, size, 3 + rand() * 5);
    const bv = 95 + Math.floor(rand() * 55);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(0, y, size, 3 + rand() * 5);
  }

  // 目地・石の割り線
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
    cCtx.fillStyle = rand() > 0.5 ? 'rgba(88, 76, 62, 0.16)' : 'rgba(245, 238, 224, 0.16)';
    cCtx.fillRect(x, y, r, r);
  }

  const map = new THREE.CanvasTexture(cCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;

  const bumpMap = new THREE.CanvasTexture(bCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;

  return { map, bumpMap };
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
  const radialSegs = p.radialSegs ?? 14;
  const heightSegs = p.heightSegs ?? 14;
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

    // 上下の基本半径を滑らかに補間しつつ中央（骨幹）を絞る
    const endLerp = THREE.MathUtils.lerp(p.rBot, p.rTop, t);
    const waistBell = Math.sin(t * Math.PI);
    const baseR = THREE.MathUtils.lerp(endLerp, p.rMid, Math.pow(waistBell, 0.72));

    // 両端の関節顆（フレア）をガウス状に強調
    const topBump = Math.exp(-Math.pow((t - 0.93) / 0.13, 2));
    const botBump = Math.exp(-Math.pow((t - 0.07) / 0.13, 2));

    // Z方向中心にくぼみを入れて「双顆（2つのコブ）」構造を作る
    const zAlign = r0 > 0.001 ? Math.abs(z0 / r0) : 0;
    const xAlign = 1 - zAlign;
    const grooveFactor =
      1 -
      (botGroove * botBump + topGroove * topBump) * Math.pow(xAlign, 1.8) +
      (botGroove * botBump + topGroove * topBump) * 0.45 * Math.pow(zAlign, 2.0);

    const sx = baseR * (1 + topBump * (topFX - 1) + botBump * (botFX - 1)) * grooveFactor;
    const sz = baseR * (1 + topBump * (topFZ - 1) + botBump * (botFZ - 1)) * grooveFactor;

    // 筋・稜線のうねり（無菌な円柱感を消す）
    const noise =
      1 +
      rugosity *
        (0.55 * Math.sin(theta * 3 + t * 5.2 + seed) +
          0.3 * Math.cos(theta * 5 - t * 8.1 + seed * 1.9) +
          0.15 * Math.sin(theta * 2 + seed * 3.1));

    let nx = x0 * sx * noise;
    let nz = z0 * sz * noise;
    let ny = y0;

    // 骨全体の自然な弓なり
    const bow = Math.sin(t * Math.PI);
    nx += bow * bowX;
    nz += bow * bowZ;

    // 上下の蓋を少し丸く角張った関節面に膨らませる（縁との継ぎ目は一致）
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

/** ジオメトリの頂点を鼻先に向けて細く・丸みをつけるテーパー加工 */
function applySnoutTaper(
  geo: THREE.BufferGeometry,
  xStart: number,
  xEnd: number,
  minScaleZ: number,
  crownRound = 0.25
) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const t = THREE.MathUtils.clamp((x - xStart) / (xEnd - xStart), 0, 1);
    const scaleZ = THREE.MathUtils.lerp(1.0, minScaleZ, Math.pow(t, 1.28));
    const archY = y > 0.12 ? y - Math.abs(z) * crownRound : y;
    pos.setZ(i, z * scaleZ);
    pos.setY(i, archY);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
}

/** 迫力・彫刻ディテール重視の巨大Tレックス頭蓋骨 */
function buildIntimidatingRexHead(
  boneMat: THREE.Material,
  darkBoneMat: THREE.Material,
  ochreBoneMat: THREE.Material,
  eyeGlowMat: THREE.Material,
  eyeHaloMat: THREE.Material,
  track: TrackFn
) {
  const headGroup = new THREE.Group();

  // 牙用2色マテリアル（落ち着いた化石象牙）
  const toothRootMat = track(
    new THREE.MeshStandardMaterial({ color: 0x8b6a3b, roughness: 0.65, metalness: 0.05 })
  );
  const toothTipMat = track(
    new THREE.MeshStandardMaterial({ color: 0xcabfaa, roughness: 0.3, metalness: 0.1 })
  );

  // --- 1. 左右の厚い頭蓋プレート（眼窩・前眼窩窓・後側頭窓・鼻腔を抜く） ---
  const sideShape = new THREE.Shape();
  sideShape.moveTo(-0.27, -0.07);
  sideShape.lineTo(-0.25, 0.31);
  sideShape.quadraticCurveTo(-0.02, 0.38, 0.24, 0.31);
  sideShape.quadraticCurveTo(0.45, 0.26, 0.64, 0.18);
  sideShape.quadraticCurveTo(0.86, 0.1, 0.94, -0.03);
  sideShape.quadraticCurveTo(0.95, -0.1, 0.84, -0.13);
  sideShape.lineTo(0.32, -0.12);
  sideShape.lineTo(-0.12, -0.15);
  sideShape.closePath();

  // 眼窩（鋭い鍵穴型の穴）
  const orbitHole = new THREE.Path();
  orbitHole.moveTo(0.0, 0.23);
  orbitHole.quadraticCurveTo(0.11, 0.26, 0.14, 0.15);
  orbitHole.quadraticCurveTo(0.12, 0.02, 0.03, 0.04);
  orbitHole.quadraticCurveTo(-0.03, 0.11, 0.0, 0.23);
  orbitHole.closePath();
  sideShape.holes.push(orbitHole);

  // 前眼窩窓（大きな三角形の穴）
  const fenestraHole = new THREE.Path();
  fenestraHole.moveTo(0.24, -0.01);
  fenestraHole.lineTo(0.52, -0.03);
  fenestraHole.quadraticCurveTo(0.5, 0.15, 0.27, 0.16);
  fenestraHole.closePath();
  sideShape.holes.push(fenestraHole);

  // 後側頭窓
  const temporalHole = new THREE.Path();
  temporalHole.moveTo(-0.18, 0.22);
  temporalHole.quadraticCurveTo(-0.07, 0.23, -0.06, 0.06);
  temporalHole.quadraticCurveTo(-0.13, 0.02, -0.19, 0.09);
  temporalHole.closePath();
  sideShape.holes.push(temporalHole);

  // 鼻腔
  const nostrilHole = new THREE.Path();
  nostrilHole.absellipse(0.72, 0.045, 0.072, 0.036, -0.16, Math.PI * 2 - 0.16, true, 0);
  sideShape.holes.push(nostrilHole);

  const sideGeo = track(
    new THREE.ExtrudeGeometry(sideShape, {
      depth: 0.088,
      bevelEnabled: true,
      bevelThickness: 0.022,
      bevelSize: 0.014,
      bevelSegments: 2,
      curveSegments: 16,
    })
  );
  sideGeo.translate(0, 0, -0.044);

  for (const side of [-1, 1]) {
    const plate = new THREE.Mesh(sideGeo, boneMat);
    plate.position.z = side * 0.22;
    plate.rotation.y = side * 0.21;
    headGroup.add(plate);
  }

  // --- 2. 鼻骨アーチ（荒々しい凹凸の隆起を持つ分厚い天板） ---
  const bridgeGeo = track(new THREE.BoxGeometry(1.16, 0.115, 0.44, 16, 3, 6));
  bridgeGeo.translate(0.32, 0.285, 0);
  const bPos = bridgeGeo.attributes.position;
  for (let i = 0; i < bPos.count; i++) {
    const x = bPos.getX(i);
    const y = bPos.getY(i);
    const z = bPos.getZ(i);
    const t = THREE.MathUtils.clamp((x + 0.26) / 1.16, 0, 1);
    const ridgeBump =
      Math.sin(t * Math.PI * 6) * 0.016 * (1 - Math.min(1, Math.abs(z) * 4));
    const centerCrest = Math.abs(z) < 0.08 && y > 0.28 ? 0.022 * Math.sin(t * Math.PI) : 0;
    bPos.setY(i, y - Math.pow(t, 1.52) * 0.215 + ridgeBump + centerCrest);
  }
  applySnoutTaper(bridgeGeo, -0.26, 0.9, 0.32, 0.32);
  headGroup.add(new THREE.Mesh(bridgeGeo, boneMat));

  // --- 3. 鼻先（前上顎骨）— 角張ったU字マズル ---
  const premaxGeo = track(new THREE.BoxGeometry(0.18, 0.19, 0.21, 6, 6, 6));
  const pmPos = premaxGeo.attributes.position;
  for (let i = 0; i < pmPos.count; i++) {
    const x = pmPos.getX(i);
    const y = pmPos.getY(i);
    const z = pmPos.getZ(i);
    const frontRound = x > 0 ? 1 - Math.abs(z) * 2.2 : 1;
    const topSlope = y > 0 ? -Math.max(0, x) * 0.35 : 0;
    pmPos.setXYZ(i, x * frontRound + (y < -0.02 ? 0.018 : 0), y + topSlope, z * (x > 0 ? 0.78 : 1.0));
  }
  pmPos.needsUpdate = true;
  premaxGeo.computeVertexNormals();
  const premax = new THREE.Mesh(premaxGeo, darkBoneMat);
  premax.position.set(0.86, -0.02, 0);
  headGroup.add(premax);

  // --- 4. 後頭部の塊（脳函）— 眼窩の後ろに収めて目の穴を完全に開通させる ---
  const backShape = new THREE.Shape();
  backShape.moveTo(-0.2, -0.11);
  backShape.lineTo(-0.28, 0.12);
  backShape.lineTo(-0.18, 0.34);
  backShape.lineTo(0.0, 0.32);
  backShape.lineTo(-0.02, 0.06);
  backShape.lineTo(-0.08, -0.13);
  backShape.closePath();

  const backGeo = track(
    new THREE.ExtrudeGeometry(backShape, {
      depth: 0.34,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.015,
      bevelSegments: 2,
    })
  );
  backGeo.translate(0, 0, -0.17);
  const back = new THREE.Mesh(backGeo, darkBoneMat);
  headGroup.add(back);

  // --- 5. 怒った角張り涙骨ホーン・頬骨フランジ・蘇り用の発光瞳 ---
  const hornShape = new THREE.Shape();
  hornShape.moveTo(-0.12, 0.0);
  hornShape.lineTo(0.12, -0.04);
  hornShape.lineTo(0.22, -0.01);
  hornShape.lineTo(0.1, 0.085);
  hornShape.lineTo(-0.08, 0.075);
  hornShape.closePath();

  const hornGeo = track(
    new THREE.ExtrudeGeometry(hornShape, {
      depth: 0.072,
      bevelEnabled: true,
      bevelThickness: 0.014,
      bevelSize: 0.01,
      bevelSegments: 2,
    })
  );
  hornGeo.translate(0, 0, -0.036);

  const cheekShape = new THREE.Shape();
  cheekShape.moveTo(-0.18, -0.03);
  cheekShape.lineTo(0.16, -0.01);
  cheekShape.lineTo(0.2, 0.05);
  cheekShape.lineTo(-0.14, 0.07);
  cheekShape.closePath();
  const cheekGeo = track(
    new THREE.ExtrudeGeometry(cheekShape, {
      depth: 0.065,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.01,
      bevelSegments: 2,
    })
  );
  cheekGeo.translate(0, 0, -0.0325);

  const eyeGeo = track(new THREE.SphereGeometry(0.042, 14, 14));
  const haloGeo = track(new THREE.SphereGeometry(0.064, 14, 14));
  const eyeMeshes: THREE.Mesh[] = [];

  for (const side of [-1, 1]) {
    // 眉上のゴツい涙骨リッジ（前に向かって吊り下げて睨み顔に）
    const brow = new THREE.Mesh(hornGeo, ochreBoneMat);
    brow.position.set(0.08, 0.25, side * 0.235);
    brow.rotation.z = -0.18;
    brow.rotation.y = side * 0.21;
    headGroup.add(brow);

    // 頬骨（横に力強く張り出す角張ったアーチ）
    const cheek = new THREE.Mesh(cheekGeo, boneMat);
    cheek.position.set(-0.08, -0.06, side * 0.275);
    cheek.rotation.z = 0.14;
    cheek.rotation.y = side * 0.12;
    headGroup.add(cheek);

    // 眼窩のど真ん中で蘇り時のみ灯る目（待機時は非表示で空洞のまま）
    const eye = new THREE.Mesh(eyeGeo, eyeGlowMat);
    eye.position.set(0.068, 0.14, side * 0.21);
    eye.renderOrder = 1;
    eye.visible = false;
    headGroup.add(eye);
    eyeMeshes.push(eye);

    // 赤い発光の滲み（加算合成のハロー）
    const halo = new THREE.Mesh(haloGeo, eyeHaloMat);
    halo.position.set(0.068, 0.14, side * 0.21);
    halo.renderOrder = 2;
    halo.visible = false;
    headGroup.add(halo);
    eyeMeshes.push(halo);
  }

  // --- 6. 上の牙（後ろに反るバナナ状の曲線牙・2色） ---
  const upperRootGeo = track(new THREE.CylinderGeometry(0.018, 0.015, 0.055, 8));
  const upperTipGeo = createCurvedClawGeometry(
    [
      [0, 0, 0],
      [-0.008, -0.052, 0],
      [-0.026, -0.105, 0],
    ],
    0.016,
    0.002,
    0.65,
    8,
    7,
    track
  );

  const upperTeeth: Array<[number, number, number]> = [
    [0.9, 0.044, 0.72],
    [0.85, 0.074, 0.88],
    [0.76, 0.094, 1.12],
    [0.65, 0.105, 1.46],
    [0.54, 0.118, 1.54],
    [0.44, 0.134, 1.38],
    [0.34, 0.152, 1.18],
    [0.24, 0.168, 1.02],
    [0.14, 0.185, 0.85],
    [0.05, 0.2, 0.68],
  ];

  for (const [tx, tz, scale] of upperTeeth) {
    for (const side of [-1, 1]) {
      const tooth = new THREE.Group();
      const root = new THREE.Mesh(upperRootGeo, toothRootMat);
      root.position.y = -0.018;
      const tip = new THREE.Mesh(upperTipGeo, toothTipMat);
      tip.position.y = -0.04;
      tooth.add(root, tip);

      tooth.position.set(tx, -0.09, side * tz);
      tooth.scale.setScalar(scale);
      tooth.rotation.x = side * 0.08;
      headGroup.add(tooth);
    }
  }

  // --- 7. 下顎（重厚な左右プレート＋角張った顎関節＋反り返る下牙） ---
  const jawPivot = new THREE.Group();
  jawPivot.position.set(-0.2, -0.08, 0);
  headGroup.add(jawPivot);

  const jawShape = new THREE.Shape();
  jawShape.moveTo(-0.04, 0.05);
  jawShape.lineTo(0.92, -0.02);
  jawShape.quadraticCurveTo(0.99, -0.08, 0.86, -0.14);
  jawShape.lineTo(0.06, -0.165);
  jawShape.quadraticCurveTo(-0.09, -0.11, -0.04, 0.05);
  jawShape.closePath();

  const jawHole = new THREE.Path();
  jawHole.absellipse(0.32, -0.065, 0.115, 0.036, 0, Math.PI * 2, true, 0);
  jawShape.holes.push(jawHole);

  const jawSideGeo = track(
    new THREE.ExtrudeGeometry(jawShape, {
      depth: 0.072,
      bevelEnabled: true,
      bevelThickness: 0.016,
      bevelSize: 0.011,
      bevelSegments: 2,
    })
  );
  jawSideGeo.translate(0, 0, -0.036);

  const hingeGeo = track(new THREE.BoxGeometry(0.11, 0.085, 0.095));

  for (const side of [-1, 1]) {
    const jPlate = new THREE.Mesh(jawSideGeo, boneMat);
    jPlate.position.z = side * 0.22;
    jPlate.rotation.y = side * 0.2;
    jawPivot.add(jPlate);

    const hinge = new THREE.Mesh(hingeGeo, darkBoneMat);
    hinge.position.set(-0.02, 0.02, side * 0.215);
    hinge.rotation.z = 0.22;
    jawPivot.add(hinge);
  }

  // 顎先を角張ったブロックで閉じる
  const chinGeo = track(new THREE.BoxGeometry(0.14, 0.125, 0.14, 4, 4, 4));
  const cPos = chinGeo.attributes.position;
  for (let i = 0; i < cPos.count; i++) {
    const x = cPos.getX(i);
    const y = cPos.getY(i);
    const z = cPos.getZ(i);
    cPos.setXYZ(i, x * (y < 0 ? 0.85 : 1.0), y, z * (x > 0 ? 0.72 : 1.05));
  }
  cPos.needsUpdate = true;
  chinGeo.computeVertexNormals();
  const chin = new THREE.Mesh(chinGeo, darkBoneMat);
  chin.position.set(0.91, -0.078, 0);
  jawPivot.add(chin);

  // 下の牙（上向き＋少し後ろに反る）
  const lowerRootGeo = track(new THREE.CylinderGeometry(0.015, 0.017, 0.048, 8));
  const lowerTipGeo = createCurvedClawGeometry(
    [
      [0, 0, 0],
      [-0.008, 0.048, 0],
      [-0.024, 0.095, 0],
    ],
    0.014,
    0.002,
    0.65,
    8,
    7,
    track
  );

  const lowerTeeth: Array<[number, number, number]> = [
    [0.95, 0.04, 0.68],
    [0.88, 0.068, 0.86],
    [0.79, 0.085, 1.12],
    [0.69, 0.1, 1.24],
    [0.58, 0.116, 1.16],
    [0.47, 0.132, 1.0],
    [0.36, 0.148, 0.86],
    [0.25, 0.165, 0.72],
  ];

  for (const [tx, tz, scale] of lowerTeeth) {
    for (const side of [-1, 1]) {
      const tooth = new THREE.Group();
      const root = new THREE.Mesh(lowerRootGeo, toothRootMat);
      root.position.y = 0.016;
      const tip = new THREE.Mesh(lowerTipGeo, toothTipMat);
      tip.position.y = 0.036;
      tooth.add(root, tip);

      const jawTopY = 0.022 - (tx / 0.95) * 0.025;
      tooth.position.set(tx, jawTopY, side * tz);
      tooth.scale.setScalar(scale * 0.88);
      tooth.rotation.x = side * -0.09;
      jawPivot.add(tooth);
    }
  }

  return { headGroup, jawPivot, eyeMeshes };
}

/** 後ろ足1本を組む（球体ジョイント完全廃止・彫刻された双顆骨＆曲がった鉤爪） */
function buildHindLeg(
  side: number,
  hipPos: THREE.Vector3,
  thighAbs: number,
  shinAbs: number,
  metaAbs: number,
  boneMat: THREE.Material,
  darkBoneMat: THREE.Material,
  ochreBoneMat: THREE.Material,
  clawMat: THREE.Material,
  track: TrackFn
) {
  const leg = new THREE.Group();
  leg.position.copy(hipPos);

  const shinLocal = shinAbs - thighAbs;
  const metaLocal = metaAbs - shinAbs;

  // --- 1. 大腿骨（くびれた骨幹＋内側に曲がる大腿骨頭＋膝の双顆） ---
  const thighLen = 0.72;
  const thighPivot = new THREE.Group();
  thighPivot.rotation.z = thighAbs;
  leg.add(thighPivot);

  const femurGeo = createSculptedBoneGeometry(
    {
      length: thighLen,
      rTop: 0.098,
      rMid: 0.068,
      rBot: 0.092,
      topFlareX: 1.25,
      topFlareZ: 1.15,
      botFlareX: 1.12,
      botFlareZ: 1.38,
      botGroove: 0.34,
      bowX: 0.035,
      capBump: 0.024,
      rugosity: 0.1,
      seed: side * 2.1,
    },
    track
  );
  const femur = new THREE.Mesh(femurGeo, boneMat);
  femur.position.y = -thighLen * 0.5;
  thighPivot.add(femur);

  // 骨盤の寛骨臼に刺さる大腿骨頸・骨頭
  const neckGeo = createSculptedBoneGeometry(
    {
      length: 0.14,
      rTop: 0.068,
      rMid: 0.056,
      rBot: 0.066,
      capBump: 0.02,
      rugosity: 0.08,
      seed: 4.3,
    },
    track
  );
  const femHead = new THREE.Mesh(neckGeo, darkBoneMat);
  femHead.position.set(0.01, -0.02, side * -0.065);
  femHead.rotation.x = side * (Math.PI * 0.44);
  thighPivot.add(femHead);

  // 第四転子（大腿骨後ろ側の筋肉付着ブレード）
  const trochanter = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.055, 0.18, 0.028)),
    ochreBoneMat
  );
  trochanter.position.set(-0.07, -0.26, 0);
  trochanter.rotation.z = -0.15;
  thighPivot.add(trochanter);

  // --- 2. 脛骨（前方に張り出す脛骨稜）＋ 細い腓骨 ---
  const shinLen = 0.68;
  const shinPivot = new THREE.Group();
  shinPivot.position.y = -thighLen;
  shinPivot.rotation.z = shinLocal;
  thighPivot.add(shinPivot);

  const tibiaGeo = createSculptedBoneGeometry(
    {
      length: shinLen,
      rTop: 0.088,
      rMid: 0.052,
      rBot: 0.074,
      topFlareX: 1.42,
      topFlareZ: 1.18,
      botFlareX: 0.96,
      botFlareZ: 1.42,
      topGroove: 0.22,
      botGroove: 0.28,
      bowX: -0.018,
      capBump: 0.018,
      rugosity: 0.09,
      seed: side * 5.7,
    },
    track
  );
  const tibia = new THREE.Mesh(tibiaGeo, boneMat);
  tibia.position.set(0, -shinLen * 0.5, 0);
  shinPivot.add(tibia);

  // 膝の脛骨粗面（クネミアルクレスト）
  const crestGeo = track(new THREE.BoxGeometry(0.068, 0.16, 0.05));
  const cnemial = new THREE.Mesh(crestGeo, boneMat);
  cnemial.position.set(0.068, -0.085, 0);
  cnemial.rotation.z = 0.28;
  shinPivot.add(cnemial);

  // 外側を添う細い腓骨
  const fibulaGeo = createSculptedBoneGeometry(
    {
      length: shinLen * 0.95,
      rTop: 0.032,
      rMid: 0.018,
      rBot: 0.026,
      topFlareX: 1.25,
      botFlareX: 1.2,
      bowX: -0.012,
      capBump: 0.008,
      rugosity: 0.08,
      seed: 8.1,
    },
    track
  );
  const fibula = new THREE.Mesh(fibulaGeo, ochreBoneMat);
  fibula.position.set(-0.012, -shinLen * 0.5, side * 0.062);
  shinPivot.add(fibula);

  // 距骨・踵骨（角張った楔型の足首ブロック）
  const astragalusGeo = track(new THREE.BoxGeometry(0.115, 0.072, 0.165, 3, 2, 4));
  const aPos = astragalusGeo.attributes.position;
  for (let i = 0; i < aPos.count; i++) {
    const x = aPos.getX(i);
    const y = aPos.getY(i);
    const z = aPos.getZ(i);
    const pinch = 1 - 0.18 * (1 - Math.min(1, Math.abs(z) / 0.07));
    aPos.setXYZ(i, x * (y < 0 ? 1.12 : 0.92), y * pinch, z);
  }
  aPos.needsUpdate = true;
  astragalusGeo.computeVertexNormals();
  const astragalus = new THREE.Mesh(astragalusGeo, ochreBoneMat);
  astragalus.position.set(0.01, -shinLen + 0.015, 0);
  shinPivot.add(astragalus);

  // --- 3. 中足骨（アークトメタターサル） ---
  const metaLen = 0.36;
  const metaPivot = new THREE.Group();
  metaPivot.position.y = -shinLen;
  metaPivot.rotation.z = metaLocal;
  shinPivot.add(metaPivot);

  const metaSpecs: Array<[number, number, number]> = [
    [-0.044, 0.029, 0.032],
    [0, 0.018, 0.036],
    [0.044, 0.029, 0.032],
  ];
  metaSpecs.forEach(([mz, rTop, rBot], idx) => {
    const mGeo = createSculptedBoneGeometry(
      {
        length: metaLen,
        rTop,
        rMid: 0.021,
        rBot,
        botFlareX: 1.28,
        botFlareZ: 1.15,
        botGroove: 0.2,
        capBump: 0.01,
        rugosity: 0.08,
        seed: idx * 3.3 + side,
      },
      track
    );
    const m = new THREE.Mesh(mGeo, idx === 1 ? darkBoneMat : boneMat);
    m.position.set(0, -metaLen * 0.5, mz);
    metaPivot.add(m);
  });

  // --- 4. 地面と水平になる足先（多関節の指骨＋鋭く湾曲した鉤爪） ---
  const footPivot = new THREE.Group();
  footPivot.position.y = -metaLen;
  footPivot.rotation.z = -(thighAbs + shinLocal + metaLocal);
  metaPivot.add(footPivot);

  const toeSpecs: Array<[number, number, number]> = [
    [-0.1, -0.34, 0.9],
    [0, 0, 1.12],
    [0.1, 0.34, 0.9],
  ];

  const phal1Geo = createSculptedBoneGeometry(
    {
      length: 0.125,
      rTop: 0.034,
      rMid: 0.022,
      rBot: 0.03,
      topFlareZ: 1.25,
      botFlareZ: 1.22,
      botGroove: 0.22,
      capBump: 0.008,
      rugosity: 0.08,
      seed: 1.2,
    },
    track
  );
  phal1Geo.rotateZ(Math.PI * 0.5);

  const phal2Geo = createSculptedBoneGeometry(
    {
      length: 0.095,
      rTop: 0.028,
      rMid: 0.019,
      rBot: 0.024,
      topFlareZ: 1.18,
      botFlareZ: 1.18,
      capBump: 0.006,
      rugosity: 0.07,
      seed: 2.5,
    },
    track
  );
  phal2Geo.rotateZ(Math.PI * 0.5);

  const talonGeo = createCurvedClawGeometry(
    [
      [0, 0, 0],
      [0.065, 0.012, 0],
      [0.135, -0.008, 0],
      [0.185, -0.042, 0],
    ],
    0.028,
    0.002,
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

    const p1 = new THREE.Mesh(phal1Geo, boneMat);
    p1.position.set(0.06, 0.012, 0);
    p1.rotation.z = -0.14;
    toe.add(p1);

    const p2 = new THREE.Mesh(phal2Geo, boneMat);
    p2.position.set(0.155, 0.002, 0);
    p2.rotation.z = -0.04;
    toe.add(p2);

    const talon = new THREE.Mesh(talonGeo, clawMat);
    talon.position.set(0.19, 0.004, 0);
    toe.add(talon);

    footPivot.add(toe);
  }

  // 後ろの蹴爪（第1趾）
  const dewClaw = new THREE.Mesh(
    createCurvedClawGeometry(
      [
        [0, 0, 0],
        [-0.045, -0.025, 0],
        [-0.08, -0.07, 0],
      ],
      0.018,
      0.002,
      0.65,
      8,
      7,
      track
    ),
    clawMat
  );
  dewClaw.position.set(-0.04, 0.16, side * -0.04);
  footPivot.add(dewClaw);

  return leg;
}

/** 湾曲した肩甲骨・烏口骨ブレード＋前方構え・内向き2本指のTレックス前足 */
function buildForeArm(
  side: number,
  bodyRoot: THREE.Group,
  boneMat: THREE.Material,
  darkBoneMat: THREE.Material,
  ochreBoneMat: THREE.Material,
  clawMat: THREE.Material,
  track: TrackFn
) {
  // 肩甲骨〜烏口骨を1枚の湾曲ブレードとして整形
  const scapShape = new THREE.Shape();
  scapShape.moveTo(0.0, 0.0);
  scapShape.quadraticCurveTo(0.09, 0.08, 0.06, 0.22);
  scapShape.quadraticCurveTo(0.04, 0.48, 0.11, 0.72);
  scapShape.lineTo(-0.04, 0.74);
  scapShape.quadraticCurveTo(-0.02, 0.48, -0.03, 0.22);
  scapShape.quadraticCurveTo(-0.1, 0.1, -0.07, -0.04);
  scapShape.quadraticCurveTo(-0.03, -0.1, 0.04, -0.06);
  scapShape.closePath();

  const scapGeo = track(
    new THREE.ExtrudeGeometry(scapShape, {
      depth: 0.034,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.009,
      bevelSegments: 2,
    })
  );
  scapGeo.translate(0, 0, -0.017);
  const scap = new THREE.Mesh(scapGeo, boneMat);
  scap.position.set(1.16, 0.96, side * 0.31);
  scap.rotation.z = 0.76;
  scap.rotation.y = side * -0.12;
  bodyRoot.add(scap);

  // 前足全体（少しだけ内側に抱え込む角度）
  const arm = new THREE.Group();
  arm.position.set(1.16, 0.93, side * 0.32);
  arm.rotation.y = side * 0.16;

  // 上腕骨：肩からやや後ろ斜め下に下げる
  const humLen = 0.28;
  const humerusGeo = createSculptedBoneGeometry(
    {
      length: humLen,
      rTop: 0.042,
      rMid: 0.024,
      rBot: 0.034,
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
  humerusPivot.rotation.z = -0.32;
  arm.add(humerusPivot);

  const humerus = new THREE.Mesh(humerusGeo, boneMat);
  humerus.position.y = -humLen * 0.5;
  humerusPivot.add(humerus);

  // 前腕ピボット：肘で前方斜め下へ曲げる
  const forePivot = new THREE.Group();
  forePivot.position.set(-0.005, -humLen + 0.015, 0);
  forePivot.rotation.z = 1.48;
  humerusPivot.add(forePivot);

  // 尺骨（肘頭を少し上に伸ばして上腕骨と隙間なく噛み合わせる）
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

  // 橈骨
  const radiusLen = 0.21;
  const radiusGeo = createSculptedBoneGeometry(
    {
      length: radiusLen,
      rTop: 0.016,
      rMid: 0.011,
      rBot: 0.015,
      capBump: 0.004,
      rugosity: 0.07,
      seed: 2.2,
    },
    track
  );
  const radiusBone = new THREE.Mesh(radiusGeo, boneMat);
  radiusBone.position.set(0.016, -0.102, 0.006);
  forePivot.add(radiusBone);

  // 手首〜手のひら（手のひら同士が向かい合う縦長配置）
  const handPivot = new THREE.Group();
  handPivot.position.set(0.002, -0.205, 0);
  handPivot.rotation.z = -0.42;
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
      [-0.044, -0.09, 0],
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

  bodyRoot.add(arm);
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

  // --- マテリアル（全骨に化石テクスチャ＋凹凸を統一適用） ---
  const darkTex = createFossilTextures(rand, '#433024', '#855a36');
  track(darkTex.map);
  track(darkTex.roughnessMap);
  track(darkTex.bumpMap);

  const boneMat = track(
    new THREE.MeshStandardMaterial({
      map: darkTex.map,
      roughnessMap: darkTex.roughnessMap,
      bumpMap: darkTex.bumpMap,
      bumpScale: 0.02,
      roughness: 0.74,
      metalness: 0.06,
    })
  );

  const darkBoneMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x887262,
      map: darkTex.map,
      roughnessMap: darkTex.roughnessMap,
      bumpMap: darkTex.bumpMap,
      bumpScale: 0.024,
      roughness: 0.8,
      metalness: 0.07,
    })
  );

  const ochreBoneMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xc99c72,
      map: darkTex.map,
      roughnessMap: darkTex.roughnessMap,
      bumpMap: darkTex.bumpMap,
      bumpScale: 0.018,
      roughness: 0.68,
      metalness: 0.08,
    })
  );

  const clawMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x221914,
      roughnessMap: darkTex.roughnessMap,
      roughness: 0.42,
      metalness: 0.2,
    })
  );

  const steelMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x18181b,
      roughness: 0.36,
      metalness: 0.86,
    })
  );

  // 待機時は完全に透明（空洞の眼窩）、2回目以降の蘇り演出のみ深紅に灯る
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

  // --- 段差のある石灰岩（ライムストーン）台座 ---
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

  // --- 骨格ルート（接地基準 Y = PLATFORM_TOP_Y） ---
  const bodyRoot = new THREE.Group();
  bodyRoot.position.y = PLATFORM_TOP_Y;
  group.add(bodyRoot);

  const skeletonRoot = new THREE.Group();
  bodyRoot.add(skeletonRoot);

  // --- 1. 骨盤（左右の彫刻腸骨ブレード＋恥骨ブーツ＋テーパー坐骨） ---
  const pelvisGroup = new THREE.Group();
  pelvisGroup.position.set(-0.22, 1.48, 0);
  skeletonRoot.add(pelvisGroup);

  const iliumShape = new THREE.Shape();
  iliumShape.moveTo(-0.46, 0.05);
  iliumShape.quadraticCurveTo(-0.14, 0.31, 0.34, 0.21);
  iliumShape.quadraticCurveTo(0.49, 0.09, 0.33, -0.06);
  iliumShape.lineTo(0.14, -0.07);
  iliumShape.quadraticCurveTo(0.0, 0.06, -0.14, -0.07);
  iliumShape.lineTo(-0.34, -0.05);
  iliumShape.closePath();

  const iliumGeo = track(
    new THREE.ExtrudeGeometry(iliumShape, {
      depth: 0.055,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.014,
      bevelSegments: 2,
    })
  );
  iliumGeo.translate(0, 0, -0.0275);
  for (const side of [-1, 1]) {
    const ilium = new THREE.Mesh(iliumGeo, boneMat);
    ilium.position.z = side * 0.185;
    ilium.rotation.y = side * -0.06;
    pelvisGroup.add(ilium);
  }

  const sacrum = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.68, 0.14, 0.32)),
    darkBoneMat
  );
  sacrum.position.set(-0.02, 0.08, 0);
  pelvisGroup.add(sacrum);

  const pubisGeo = createSculptedBoneGeometry(
    {
      length: 0.62,
      rTop: 0.054,
      rMid: 0.032,
      rBot: 0.048,
      topFlareX: 1.28,
      bowX: 0.02,
      capBump: 0.012,
      rugosity: 0.08,
      seed: 2.3,
    },
    track
  );
  for (const side of [-1, 1]) {
    const pubis = new THREE.Mesh(pubisGeo, boneMat);
    pubis.position.set(0.15, -0.34, side * 0.115);
    pubis.rotation.z = 0.2;
    pelvisGroup.add(pubis);
  }

  const bootShape = new THREE.Shape();
  bootShape.moveTo(-0.24, -0.04);
  bootShape.quadraticCurveTo(0.0, -0.08, 0.28, -0.03);
  bootShape.quadraticCurveTo(0.24, 0.04, 0.09, 0.075);
  bootShape.lineTo(-0.1, 0.075);
  bootShape.quadraticCurveTo(-0.26, 0.03, -0.24, -0.04);
  const bootGeo = track(
    new THREE.ExtrudeGeometry(bootShape, {
      depth: 0.16,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.016,
      bevelSegments: 2,
    })
  );
  bootGeo.center();
  const pubicBoot = new THREE.Mesh(bootGeo, darkBoneMat);
  pubicBoot.position.set(0.23, -0.66, 0);
  pelvisGroup.add(pubicBoot);

  const ischiumGeo = createSculptedBoneGeometry(
    {
      length: 0.54,
      rTop: 0.046,
      rMid: 0.025,
      rBot: 0.02,
      topFlareX: 1.3,
      capBump: 0.008,
      rugosity: 0.09,
      seed: 7.4,
    },
    track
  );
  for (const side of [-1, 1]) {
    const ischium = new THREE.Mesh(ischiumGeo, ochreBoneMat);
    ischium.position.set(-0.26, -0.21, side * 0.1);
    ischium.rotation.z = -0.82;
    pelvisGroup.add(ischium);
  }

  // --- 2. 背骨（砂時計型の椎体＋テーパー神経棘＋横突起） ---
  const spineCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.36, 1.5, 0),
    new THREE.Vector3(0.02, 1.51, 0),
    new THREE.Vector3(0.42, 1.5, 0),
    new THREE.Vector3(0.78, 1.48, 0),
    new THREE.Vector3(1.12, 1.48, 0),
    new THREE.Vector3(1.36, 1.58, 0),
    new THREE.Vector3(1.52, 1.72, 0),
  ]);

  const upAxis = new THREE.Vector3(0, 1, 0);
  const vertebraeCount = 15;
  const centrumGeo = createSculptedBoneGeometry(
    {
      length: 0.135,
      rTop: 0.088,
      rMid: 0.058,
      rBot: 0.088,
      capBump: 0.012,
      rugosity: 0.09,
      seed: 3.7,
    },
    track
  );

  const neuralShape = new THREE.Shape();
  neuralShape.moveTo(-0.028, 0);
  neuralShape.lineTo(0.028, 0);
  neuralShape.lineTo(0.042, 0.2);
  neuralShape.lineTo(-0.04, 0.21);
  neuralShape.closePath();
  const neuralGeo = track(
    new THREE.ExtrudeGeometry(neuralShape, {
      depth: 0.036,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.006,
      bevelSegments: 2,
    })
  );
  neuralGeo.translate(0, 0, -0.018);

  const transverseGeo = track(new THREE.BoxGeometry(0.038, 0.024, 0.24));

  for (let i = 0; i < vertebraeCount; i++) {
    const t = i / (vertebraeCount - 1);
    const pt = spineCurve.getPoint(t);
    const tan = spineCurve.getTangent(t);

    const vGroup = new THREE.Group();
    vGroup.position.copy(pt);
    vGroup.quaternion.setFromUnitVectors(upAxis, tan);

    const cScale = i > 11 ? 0.86 : i < 3 ? 1.08 : 1.0;
    const centrum = new THREE.Mesh(centrumGeo, i % 3 === 0 ? darkBoneMat : boneMat);
    centrum.scale.set(cScale, 1.0, cScale);
    vGroup.add(centrum);

    skeletonRoot.add(vGroup);

    const dorsal = new THREE.Mesh(neuralGeo, i % 3 === 0 ? darkBoneMat : boneMat);
    dorsal.position.copy(pt).add(new THREE.Vector3(0, 0.03, 0));
    dorsal.rotation.z = Math.atan2(tan.y, tan.x) - 0.18;
    dorsal.scale.y = i < 4 ? 1.18 : i > 11 ? 0.72 : 0.96;
    skeletonRoot.add(dorsal);

    if (i > 1 && i < vertebraeCount - 2) {
      const tr = new THREE.Mesh(transverseGeo, ochreBoneMat);
      tr.position.copy(pt).add(new THREE.Vector3(0, 0.02, 0));
      tr.rotation.z = Math.atan2(tan.y, tan.x);
      skeletonRoot.add(tr);
    }
  }

  // --- 3. 巨大な胸郭（肋骨12対 ＋ 腹肋骨ガストラリア） ---
  const ribGroup = new THREE.Group();
  ribGroup.position.set(0.48, 1.49, 0);
  skeletonRoot.add(ribGroup);

  const ribCount = 12;
  for (let i = 0; i < ribCount; i++) {
    const t = i / (ribCount - 1);
    const arch = Math.sin(Math.pow(t, 0.85) * Math.PI);
    const widthZ = 0.2 + arch * 0.25;
    const dropY = 0.36 + arch * 0.44;
    const ribCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.03, 0.03),
      new THREE.Vector3(0.02, -dropY * 0.2, widthZ * 0.96),
      new THREE.Vector3(0.05, -dropY * 0.65, widthZ * 0.82),
      new THREE.Vector3(0.09, -dropY, widthZ * 0.2),
    ]);
    const radius = 0.02 + (1 - Math.abs(t - 0.5)) * 0.011;
    const rGeo = track(new THREE.TubeGeometry(ribCurve, 16, radius, 8, false));

    for (const side of [-1, 1]) {
      const rib = new THREE.Mesh(rGeo, i % 4 === 1 ? ochreBoneMat : boneMat);
      rib.position.x = (t - 0.42) * 1.12;
      rib.scale.set(0.76, 1, side);
      ribGroup.add(rib);
    }
  }

  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    const gCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.0, -0.22),
      new THREE.Vector3(0.04, -0.09, 0),
      new THREE.Vector3(0, 0.0, 0.22),
    ]);
    const gGeo = track(new THREE.TubeGeometry(gCurve, 12, 0.013, 6, false));
    const gMesh = new THREE.Mesh(gGeo, ochreBoneMat);
    gMesh.position.set(-0.2 + t * 0.48, -0.68 - Math.sin(t * Math.PI) * 0.08, 0);
    gMesh.rotation.z = 0.12;
    ribGroup.add(gMesh);
  }

  // --- 4. 肩甲骨・烏口骨ブレード＋前足 ---
  for (const side of [-1, 1]) {
    buildForeArm(side, skeletonRoot, boneMat, darkBoneMat, ochreBoneMat, clawMat, track);
  }

  // --- 5. 迫力重視の巨大Tレックス頭部 ---
  const { headGroup, jawPivot, eyeMeshes } = buildIntimidatingRexHead(
    boneMat,
    darkBoneMat,
    ochreBoneMat,
    eyeGlowMat,
    eyeHaloMat,
    track
  );
  headGroup.position.set(1.52, 1.72, 0);
  headGroup.rotation.z = -0.17;
  headGroup.scale.setScalar(1.05);
  skeletonRoot.add(headGroup);

  // --- 6. 趾行性Z字スプリング姿勢の太い後ろ足 ---
  const legRight = buildHindLeg(
    1,
    new THREE.Vector3(-0.22, 1.4, 0.27),
    0.44,
    -0.34,
    0.38,
    boneMat,
    darkBoneMat,
    ochreBoneMat,
    clawMat,
    track
  );
  skeletonRoot.add(legRight);

  const legLeft = buildHindLeg(
    -1,
    new THREE.Vector3(-0.22, 1.4, -0.27),
    -0.18,
    -0.52,
    0.42,
    boneMat,
    darkBoneMat,
    ochreBoneMat,
    clawMat,
    track
  );
  skeletonRoot.add(legLeft);

  // --- 7. 長い尻尾（砂時計椎体＋テーパー神経棘＋横突起＋血道弓） ---
  const tailSegments: THREE.Group[] = [];
  let tailParent: THREE.Object3D = skeletonRoot;
  const tailSegCount = 10;
  for (let i = 0; i < tailSegCount; i++) {
    const segGroup = new THREE.Group();
    if (i === 0) {
      segGroup.position.set(-0.42, 1.5, 0);
    } else {
      segGroup.position.set(-0.22, -0.014, 0);
    }
    const rStart = 0.072 * (1 - i * 0.088);
    const rEnd = 0.072 * (1 - (i + 1) * 0.088);
    const segGeo = createSculptedBoneGeometry(
      {
        length: 0.24,
        rTop: Math.max(rEnd, 0.011),
        rMid: Math.max((rStart + rEnd) * 0.36, 0.008),
        rBot: rStart,
        capBump: 0.008,
        rugosity: 0.08,
        seed: i * 1.4,
      },
      track
    );
    segGeo.rotateZ(Math.PI * 0.5);
    const segMesh = new THREE.Mesh(segGeo, i % 3 === 1 ? darkBoneMat : boneMat);
    segMesh.position.x = -0.11;
    segGroup.add(segMesh);

    if (i < 8) {
      const spH = 0.16 * (1 - i * 0.1);
      const sp = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.05, spH, 0.026)),
        i % 2 === 0 ? boneMat : darkBoneMat
      );
      sp.position.set(-0.11, spH * 0.5 + rStart * 0.42, 0);
      sp.rotation.z = 0.28;
      segGroup.add(sp);
    }

    if (i < 6) {
      const tw = 0.24 * (1 - i * 0.12);
      const tr = new THREE.Mesh(track(new THREE.BoxGeometry(0.04, 0.02, tw)), ochreBoneMat);
      tr.position.set(-0.11, 0.01, 0);
      segGroup.add(tr);
    }

    if (i < 7) {
      const chH = 0.175 * (1 - i * 0.11);
      const chGeo = createSculptedBoneGeometry(
        {
          length: chH,
          rTop: 0.022,
          rMid: 0.014,
          rBot: 0.01,
          capBump: 0.004,
          rugosity: 0.07,
          seed: i * 2.7,
        },
        track
      );
      const ch = new THREE.Mesh(chGeo, ochreBoneMat);
      ch.position.set(-0.11, -chH * 0.5 - rStart * 0.28, 0);
      ch.rotation.z = -0.24;
      segGroup.add(ch);
    }

    tailParent.add(segGroup);
    tailSegments.push(segGroup);
    tailParent = segGroup;
  }

  // --- 8. 自動接地キャリブレーション ---
  bodyRoot.position.y = 0;
  bodyRoot.updateMatrixWorld(true);
  const rightBox = new THREE.Box3().setFromObject(legRight);
  const leftBox = new THREE.Box3().setFromObject(legLeft);
  const lowestFootLocalY = Math.min(rightBox.min.y, leftBox.min.y);
  skeletonRoot.position.y = -lowestFootLocalY;
  bodyRoot.position.y = PLATFORM_TOP_Y;
  group.updateMatrixWorld(true);

  // --- 9. 鉄支柱（骨の位置にU字クレードルで接続） ---
  const addFittedPole = (x: number, z: number, targetTopY: number) => {
    const baseY =
      x >= -1.7 && x <= 1.5 && Math.abs(z) <= 0.69
        ? PLATFORM_TOP_Y
        : x >= -2.13 && x <= 1.97 && Math.abs(z) <= 0.825
          ? BASE_MID_TOP
          : BASE_BOTTOM_TOP;

    const h = Math.max(0.2, targetTopY - baseY);
    const pole = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.015, 0.019, h, 10)),
      steelMat
    );
    pole.position.set(x, baseY + h * 0.5, z);
    group.add(pole);

    const flange = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.044, 0.048, 0.02, 12)),
      steelMat
    );
    flange.position.set(x, baseY + 0.01, z);
    group.add(flange);

    const cradle = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.052, 0.01, 8, 12, Math.PI)),
      steelMat
    );
    cradle.position.set(x, targetTopY + 0.028, z);
    cradle.rotation.z = Math.PI;
    cradle.rotation.y = Math.PI * 0.5;
    group.add(cradle);
  };

  const tmpPos = new THREE.Vector3();
  tailSegments[6].getWorldPosition(tmpPos);
  addFittedPole(tmpPos.x, tmpPos.z, tmpPos.y - 0.04);

  tailSegments[2].getWorldPosition(tmpPos);
  addFittedPole(tmpPos.x, tmpPos.z, tmpPos.y - 0.06);

  pubicBoot.getWorldPosition(tmpPos);
  addFittedPole(tmpPos.x, tmpPos.z, tmpPos.y - 0.075);

  ribGroup.getWorldPosition(tmpPos);
  addFittedPole(tmpPos.x + 0.28, 0, tmpPos.y - 0.72);

  // --- 状態管理（予備動作 → 威嚇ジャンプ・噛みつき → 余韻） ---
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
    const tailAmp = reactionTimer > 0 ? 0.11 : 0.042;
    tailSegments.forEach((seg, i) => {
      seg.rotation.y = Math.sin(elapsed * tailSpeed - i * 0.45) * tailAmp;
    });
    const breath = 1 + Math.sin(elapsed * 1.9) * 0.028;
    ribGroup.scale.set(1, breath, breath);

    if (reactionTimer > dur - 0.22) {
      bodyRoot.position.y = PLATFORM_TOP_Y;
      bodyRoot.scale.set(1.04, 0.88, 1.04);
      jawPivot.rotation.z = 0.05;
      headGroup.rotation.z = -0.24;
    } else if (reactionTimer > 0.001) {
      const jumpHeight = isReviving ? 0.72 : 0.46;
      const bounce =
        Math.abs(Math.sin(norm * Math.PI * (isReviving ? 3 : 2))) * jumpHeight * norm;
      bodyRoot.position.y = PLATFORM_TOP_Y + bounce;
      bodyRoot.scale.set(1, 1, 1);

      const chomp = isReviving
        ? 0.5 + Math.sin(elapsed * 22) * 0.32
        : 0.68 * Math.sin(norm * Math.PI);
      jawPivot.rotation.z = -Math.max(0, chomp);

      headGroup.rotation.z = -0.17 + Math.sin(elapsed * 15) * 0.1 * norm;
      headGroup.rotation.y = Math.sin(elapsed * 12) * 0.16 * norm;
    } else {
      bodyRoot.position.y = PLATFORM_TOP_Y;
      bodyRoot.scale.set(1, 1, 1);
      jawPivot.rotation.z = -0.24 - Math.sin(elapsed * 1.4) * 0.04;
      headGroup.rotation.z = -0.17;
      headGroup.rotation.y = Math.sin(elapsed * 0.7) * 0.06;
    }

    const lerpFactor = Math.min(1, dt * 8);
    const targetGlow = isReviving
      ? reactionTimer > 0
        ? 3.8 + Math.sin(elapsed * 18) * 1.5
        : 1.4
      : 0;
    const targetOpacity = isReviving ? 0.96 : 0;
    const targetHaloOpacity = isReviving
      ? reactionTimer > 0
        ? 0.42 + Math.sin(elapsed * 18) * 0.16
        : 0.2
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