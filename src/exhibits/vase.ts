import * as THREE from 'three';

export interface VaseExhibit {
  id: 'vase';
  group: THREE.Group;
  onTouch: () => void;
  update: (dt: number) => void;
  dispose: () => void;
}

export interface VaseOptions {
  random?: () => number;
}

function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createVaseTextures(rand: () => number) {
  const size = 1024;
  const cCanvas = document.createElement('canvas');
  cCanvas.width = size;
  cCanvas.height = size;
  const cCtx = cCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  const grad = cCtx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, '#16354d');
  grad.addColorStop(0.35, '#1e4d6b');
  grad.addColorStop(0.75, '#2b6b88');
  grad.addColorStop(1, '#183244');
  cCtx.fillStyle = grad;
  cCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = '#484848';
  rCtx.fillRect(0, 0, size, size);

  // 釉薬ムラ・汚れ
  for (let i = 0; i < 6000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 1 + rand() * 3.5;
    cCtx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.05)';
    cCtx.beginPath();
    cCtx.arc(x, y, r, 0, Math.PI * 2);
    cCtx.fill();

    const rv = Math.floor(55 + rand() * 65);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(x, y, r * 2, r * 2);
  }

  // 金帯
  cCtx.fillStyle = '#d4af37';
  cCtx.fillRect(0, size * 0.22, size, 18);
  cCtx.fillRect(0, size * 0.62, size, 24);
  cCtx.fillStyle = '#b8942a';
  cCtx.fillRect(0, size * 0.66, size, 8);

  // 連続ひし形模様
  cCtx.strokeStyle = 'rgba(235, 210, 130, 0.8)';
  cCtx.lineWidth = 4;
  const count = 16;
  const step = size / count;
  for (let i = 0; i < count; i++) {
    const cx = i * step + step / 2;
    const cy = size * 0.44;
    cCtx.beginPath();
    cCtx.moveTo(cx, cy - 28);
    cCtx.lineTo(cx + 22, cy);
    cCtx.lineTo(cx, cy + 28);
    cCtx.lineTo(cx - 22, cy);
    cCtx.closePath();
    cCtx.stroke();
  }

  // 怪しいお触り禁止シール風マークを焼き込み
  cCtx.fillStyle = 'rgba(210, 40, 40, 0.9)';
  cCtx.beginPath();
  cCtx.arc(size * 0.5, size * 0.44, 42, 0, Math.PI * 2);
  cCtx.fill();
  cCtx.strokeStyle = '#fff';
  cCtx.lineWidth = 6;
  cCtx.beginPath();
  cCtx.moveTo(size * 0.5 - 26, size * 0.44 - 26);
  cCtx.lineTo(size * 0.5 + 26, size * 0.44 + 26);
  cCtx.stroke();

  const map = new THREE.CanvasTexture(cCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;

  return { map, roughnessMap };
}

export function createVaseExhibit(options: VaseOptions = {}): VaseExhibit {
  const rand = options.random ?? createSeededRandom(20261201);
  const group = new THREE.Group();
  group.name = 'exhibit-vase';

  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // 回転盤
  const turntable = new THREE.Group();
  group.add(turntable);

  const plateGeo = track(new THREE.CylinderGeometry(0.75, 0.82, 0.09, 48));
  const plateMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x3a2e25,
      roughness: 0.6,
      metalness: 0.15,
    })
  );
  const plate = new THREE.Mesh(plateGeo, plateMat);
  plate.position.y = 0.045;
  turntable.add(plate);

  const trimGeo = track(new THREE.TorusGeometry(0.77, 0.018, 16, 48));
  trimGeo.rotateX(Math.PI / 2);
  const trimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd4af37,
      roughness: 0.25,
      metalness: 0.85,
    })
  );
  const trim = new THREE.Mesh(trimGeo, trimMat);
  trim.position.y = 0.09;
  turntable.add(trim);

  // 壺（LatheGeometry 分割数48）
  const points = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.18, 0.0),
    new THREE.Vector2(0.24, 0.12),
    new THREE.Vector2(0.35, 0.38),
    new THREE.Vector2(0.32, 0.62),
    new THREE.Vector2(0.16, 0.84),
    new THREE.Vector2(0.13, 1.02),
    new THREE.Vector2(0.19, 1.15),
    new THREE.Vector2(0.16, 1.18),
    new THREE.Vector2(0.1, 1.02),
  ];
  const vaseGeo = track(new THREE.LatheGeometry(points, 48));
  const tex = createVaseTextures(rand);
  track(tex.map);
  track(tex.roughnessMap);

  const mainVaseMat = track(
    new THREE.MeshStandardMaterial({
      map: tex.map,
      roughnessMap: tex.roughnessMap,
      roughness: 0.32,
      metalness: 0.2,
      emissive: new THREE.Color(0x000000),
      emissiveIntensity: 0,
    })
  );

  const miniVaseMat = track(
    new THREE.MeshStandardMaterial({
      map: tex.map,
      roughnessMap: tex.roughnessMap,
      roughness: 0.35,
      metalness: 0.18,
    })
  );

  const mainVase = new THREE.Mesh(vaseGeo, mainVaseMat);
  mainVase.position.y = 0.09;
  mainVase.name = 'vase-main';
  turntable.add(mainVase);

  // 増えた小壺
  interface MiniVase {
    mesh: THREE.Mesh;
    spawnAnim: number;
    baseY: number;
    phase: number;
  }
  const miniVases: MiniVase[] = [];
  let touchCount = 0;
  let spinSpeed = 0.4;
  let reactionTimer = 0;
  let elapsed = 0;

  const spawnMiniVases = (count: number) => {
    for (let i = 0; i < count; i++) {
      // 安全上限（連打しすぎて重くならないように48個で打ち止め）
      if (miniVases.length >= 48) return;

      const mini = new THREE.Mesh(vaseGeo, miniVaseMat);
      const idx = miniVases.length;
      const perRing = 6;
      const layer = Math.floor(idx / perRing); // 6個ごとに上へ積む
      const indexInRing = idx % perRing;

      const angle = (indexInRing / perRing) * Math.PI * 2 + layer * 0.55;
      const radius = 0.52 + (layer % 2) * 0.12;
      const baseY = 0.09 + Math.floor(layer / 2) * 0.36;

      mini.position.set(Math.cos(angle) * radius, baseY, Math.sin(angle) * radius);
      mini.rotation.y = rand() * Math.PI * 2;
      mini.scale.setScalar(0.01);
      turntable.add(mini);

      miniVases.push({ mesh: mini, spawnAnim: 0, baseY, phase: rand() * Math.PI * 2 });
    }
  };

  const onTouch = () => {
    touchCount += 1;
    reactionTimer = 1.3;
    spinSpeed = Math.min(spinSpeed + 2.2, 14.0); // 連打で爆速回転

    if (touchCount === 1) {
      const add = Math.min(2, 6 - miniVases.length);
      if (add > 0) spawnMiniVases(add);
    } else {
      spawnMiniVases(2);
    }
  };

  const update = (dt: number) => {
    elapsed += dt;
    if (reactionTimer > 0) reactionTimer = Math.max(0, reactionTimer - dt);

    // 回転盤の爆速スピンと減衰
    turntable.rotation.y += spinSpeed * dt;
    const baseSpeed = touchCount > 0 ? 1.4 + Math.min(touchCount * 0.55, 5.0) : 0.4;
    spinSpeed = THREE.MathUtils.lerp(spinSpeed, baseSpeed, Math.min(1, dt * 0.9));

    // 怒り度に応じて親の壺が赤熱→黄金に光る
    const rage = Math.min(touchCount / 6, 1);
    if (rage > 0) {
      mainVaseMat.emissive.setHSL(THREE.MathUtils.lerp(0.02, 0.13, (Math.sin(elapsed * 8) + 1) * 0.5), 1, 0.45);
      mainVaseMat.emissiveIntensity = rage * (0.25 + (reactionTimer > 0 ? 0.55 : 0));
    }

    // 親の壺の3段反応（予備動作 → 本動作 → 余韻）
    if (reactionTimer > 1.16) {
      // 予備動作：グシャッと潰れる
      mainVase.scale.set(1.22, 0.72, 1.22);
      mainVase.position.y = 0.09;
      mainVase.rotation.z = 0;
    } else if (reactionTimer > 0.001) {
      // 本動作〜余韻：ビヨーンと伸びて跳ねる
      const t = reactionTimer / 1.16;
      const stretch = Math.sin(t * Math.PI * 5) * 0.22 * t;
      mainVase.scale.set(1 - stretch * 0.6, 1 + stretch, 1 - stretch * 0.6);
      mainVase.position.y = 0.09 + Math.abs(Math.sin(t * Math.PI * 3)) * 0.28 * t;
      mainVase.rotation.z = Math.sin(elapsed * 35) * 0.1 * t;
    } else {
      mainVase.scale.set(1, 1, 1);
      mainVase.position.y = 0.09;
      mainVase.rotation.z = 0;
    }

    // 小壺たちもポンッと生えて、テンション高く上下にピョコピョコ跳ねる
    for (const m of miniVases) {
      if (m.spawnAnim < 1) {
        m.spawnAnim = Math.min(1, m.spawnAnim + dt * 4.0);
        const overshoot = 1 + Math.sin(m.spawnAnim * Math.PI) * 0.4;
        m.mesh.scale.setScalar(0.3 * m.spawnAnim * overshoot);
      }
      const hop = Math.abs(Math.sin(elapsed * (3 + spinSpeed * 0.6) + m.phase)) * Math.min(spinSpeed * 0.025, 0.18);
      m.mesh.position.y = m.baseY + hop;
    }
  };

  const dispose = () => {
    disposables.forEach((d) => d.dispose());
  };

  return { id: 'vase', group, onTouch, update, dispose };
}