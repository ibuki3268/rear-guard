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

interface FishState {
  mesh: THREE.Group;
  tail: THREE.Mesh;
  angle: number;
  speed: number;
  baseRadius: number;
  baseHeight: number;
  phase: number;
  zOffset: number;
}

function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createSandTextures(rand: () => number) {
  const size = 1024;
  const cCanvas = document.createElement('canvas');
  cCanvas.width = size;
  cCanvas.height = size;
  const cCtx = cCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  cCtx.fillStyle = '#b9a684';
  cCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#d8d8d8';
  rCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 10000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 1 + rand() * 3.5;
    const shade = Math.floor(140 + (rand() - 0.5) * 70);
    cCtx.fillStyle = `rgb(${shade}, ${shade - 18}, ${shade - 45})`;
    cCtx.beginPath();
    cCtx.arc(x, y, r, 0, Math.PI * 2);
    cCtx.fill();

    const rv = Math.floor(170 + rand() * 80);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(x, y, r, r);
  }

  const map = new THREE.CanvasTexture(cCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  return { map, roughnessMap };
}

function createCrackTexture(rand: () => number): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.52;
  const cy = size * 0.48;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
  ctx.lineCap = 'round';
  ctx.shadowColor = 'rgba(180, 235, 255, 0.9)';
  ctx.shadowBlur = 5;

  const rays = 16;
  for (let i = 0; i < rays; i++) {
    let angle = (i / rays) * Math.PI * 2 + (rand() - 0.5) * 0.2;
    let x = cx;
    let y = cy;
    ctx.lineWidth = 3 + rand() * 2.5;
    ctx.beginPath();
    ctx.moveTo(x, y);

    const steps = 6 + Math.floor(rand() * 4);
    for (let s = 0; s < steps; s++) {
      const len = 38 + rand() * 58;
      angle += (rand() - 0.5) * 0.35;
      x += Math.cos(angle) * len;
      y += Math.sin(angle) * len;
      ctx.lineTo(x, y);

      if (s > 1 && rand() > 0.6) {
        const bAngle = angle + (rand() > 0.5 ? 0.5 : -0.5);
        ctx.stroke();
        ctx.beginPath();
        ctx.lineWidth = 1.4;
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(bAngle) * 60, y + Math.sin(bAngle) * 60);
        ctx.stroke();
        ctx.beginPath();
        ctx.lineWidth = 2.2;
        ctx.moveTo(x, y);
      }
    }
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
  ctx.beginPath();
  ctx.arc(cx, cy, 10, 0, Math.PI * 2);
  ctx.fill();

  return new THREE.CanvasTexture(canvas);
}

export function createTankExhibit(options: TankOptions = {}): TankExhibit {
  const rand = options.random ?? createSeededRandom(202612);
  const group = new THREE.Group();
  group.name = 'exhibit-tank';

  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const width = 2.4;
  const height = 1.45;
  const depth = 0.95;

  // フレーム
  const frameMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x26262b,
      roughness: 0.42,
      metalness: 0.65,
    })
  );
  const baseGeo = track(new THREE.BoxGeometry(width + 0.14, 0.12, depth + 0.14));
  const base = new THREE.Mesh(baseGeo, frameMat);
  base.position.y = 0.06;
  group.add(base);

  const top = new THREE.Mesh(baseGeo, frameMat);
  top.position.y = height + 0.18;
  group.add(top);

  const pillarGeo = track(new THREE.BoxGeometry(0.06, height + 0.04, 0.06));
  const corners = [
    [-width / 2 - 0.02, -depth / 2 - 0.02],
    [width / 2 + 0.02, -depth / 2 - 0.02],
    [-width / 2 - 0.02, depth / 2 + 0.02],
    [width / 2 + 0.02, depth / 2 + 0.02],
  ];
  for (const [cx, cz] of corners) {
    const p = new THREE.Mesh(pillarGeo, frameMat);
    p.position.set(cx, height / 2 + 0.12, cz);
    group.add(p);
  }

  // 底砂
  const sandTex = createSandTextures(rand);
  track(sandTex.map);
  track(sandTex.roughnessMap);
  const sandGeo = track(new THREE.BoxGeometry(width - 0.04, 0.12, depth - 0.04));
  const sandMat = track(
    new THREE.MeshStandardMaterial({
      map: sandTex.map,
      roughnessMap: sandTex.roughnessMap,
      roughness: 0.9,
    })
  );
  const sand = new THREE.Mesh(sandGeo, sandMat);
  sand.position.y = 0.18;
  group.add(sand);

  // 水草
  const weedMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x2f7d4b,
      roughness: 0.6,
      side: THREE.DoubleSide,
    })
  );
  const weedGeo = track(new THREE.PlaneGeometry(0.08, 0.55, 1, 4));
  weedGeo.translate(0, 0.275, 0);
  const weeds: Array<{ mesh: THREE.Mesh; phase: number; baseZ: number }> = [];
  for (let i = 0; i < 10; i++) {
    const w = new THREE.Mesh(weedGeo, weedMat);
    w.position.set(
      (rand() - 0.5) * (width - 0.5),
      0.22,
      (rand() - 0.5) * (depth - 0.4) - 0.1
    );
    w.rotation.y = rand() * Math.PI;
    w.scale.y = 0.65 + rand() * 0.7;
    weeds.push({ mesh: w, phase: rand() * Math.PI * 2, baseZ: (rand() - 0.5) * 0.12 });
    group.add(w);
  }

  // 魚14匹（目玉付きでちょいコミカルに）
  const fishBodyGeo = track(new THREE.SphereGeometry(0.06, 16, 12));
  fishBodyGeo.scale(1.4, 0.85, 0.5);
  const fishTailGeo = track(new THREE.ConeGeometry(0.045, 0.08, 8));
  fishTailGeo.rotateZ(Math.PI / 2);
  const eyeGeo = track(new THREE.SphereGeometry(0.012, 8, 8));
  const eyeMat = track(new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const pupilGeo = track(new THREE.SphereGeometry(0.006, 6, 6));
  const pupilMat = track(new THREE.MeshBasicMaterial({ color: 0x111111 }));

  const fishColors = [0xff8c42, 0xf7b267, 0xe85d04, 0x3a86ff];
  const fishMats = fishColors.map((c) =>
    track(
      new THREE.MeshStandardMaterial({
        color: c,
        roughness: 0.35,
        metalness: 0.1,
        emissive: new THREE.Color(0x000000),
        emissiveIntensity: 0,
      })
    )
  );

  const fishes: FishState[] = [];
  for (let i = 0; i < 14; i++) {
    const fish = new THREE.Group();
    const mat = fishMats[i % fishMats.length];
    const body = new THREE.Mesh(fishBodyGeo, mat);
    const tail = new THREE.Mesh(fishTailGeo, mat);
    tail.position.x = -0.1;

    // ぎょろ目
    const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
    eyeL.position.set(0.055, 0.015, 0.022);
    const pupilL = new THREE.Mesh(pupilGeo, pupilMat);
    pupilL.position.set(0.063, 0.015, 0.025);
    const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
    eyeR.position.set(0.055, 0.015, -0.022);
    const pupilR = new THREE.Mesh(pupilGeo, pupilMat);
    pupilR.position.set(0.063, 0.015, -0.025);

    fish.add(body, tail, eyeL, pupilL, eyeR, pupilR);
    fish.scale.setScalar(0.85 + rand() * 0.45);

    fishes.push({
      mesh: fish,
      tail,
      angle: (i / 14) * Math.PI * 2,
      speed: 0.55 + rand() * 0.35,
      baseRadius: 0.35 + (i % 5) * 0.14,
      baseHeight: 0.42 + rand() * (height - 0.55),
      phase: rand() * Math.PI * 2,
      zOffset: (rand() - 0.5) * 0.35,
    });
    group.add(fish);
  }

  // 泡（InstancedMesh）
  const bubbleCount = 32;
  const bubbleGeo = track(new THREE.SphereGeometry(0.018, 12, 12));
  const bubbleMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.55,
      roughness: 0.1,
    })
  );
  const bubbleInst = track(new THREE.InstancedMesh(bubbleGeo, bubbleMat, bubbleCount));
  const bubblePos = Array.from({ length: bubbleCount }, () => ({
    x: (rand() - 0.5) * (width - 0.3),
    y: 0.25 + rand() * (height - 0.2),
    z: (rand() - 0.5) * (depth - 0.3),
    speed: 0.22 + rand() * 0.25,
    scale: 0.6 + rand() * 0.9,
  }));
  group.add(bubbleInst);
  const dummy = new THREE.Object3D();

  // 厚みのあるガラス
  const glassGeo = track(new THREE.BoxGeometry(width, height, depth));
  const glassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xbce6f5,
      transparent: true,
      opacity: 0.22,
      roughness: 0.06,
      metalness: 0.0,
      transmission: 0.7,
      thickness: 0.18,
      ior: 1.5,
      depthWrite: false,
    })
  );
  const glass = new THREE.Mesh(glassGeo, glassMat);
  glass.position.y = height / 2 + 0.12;
  glass.name = 'tank-glass';
  group.add(glass);

  // 警告用ポイントライト（2回目以降のひび割れ時に赤く点滅）
  const alarmLight = new THREE.PointLight(0xff2200, 0, 5);
  alarmLight.position.set(0, height * 0.65, 0.2);
  group.add(alarmLight);

  // ひび割れ（2回目以降に表示）
  const crackTex = track(createCrackTexture(rand));
  const crackGeo = track(new THREE.PlaneGeometry(width * 0.92, height * 0.92));
  const crackMat = track(
    new THREE.MeshBasicMaterial({
      map: crackTex,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    })
  );
  const crackMesh = new THREE.Mesh(crackGeo, crackMat);
  crackMesh.position.set(0, height / 2 + 0.12, depth / 2 + 0.008);
  crackMesh.visible = false;
  group.add(crackMesh);

  let touchCount = 0;
  let elapsed = 0;
  let reactionTimer = 0;
  let shakeAmount = 0;

  const onTouch = () => {
    touchCount += 1;
    reactionTimer = 3.2;
    shakeAmount = touchCount >= 2 ? 1.2 : 0.55;
    if (touchCount >= 2) {
      crackMesh.visible = true;
    }
  };

  const update = (dt: number) => {
    elapsed += dt;
    if (reactionTimer > 0) reactionTimer = Math.max(0, reactionTimer - dt);

    const isAnticipation = reactionTimer > 3.05;
    const exciteFactor =
      reactionTimer <= 0
        ? 0
        : isAnticipation
          ? -0.4
          : THREE.MathUtils.clamp(reactionTimer / 2.4, 0, 1);

    // 水槽のガタガタ揺れ
    if (shakeAmount > 0.001) {
      group.position.x = Math.sin(elapsed * 60) * 0.045 * shakeAmount;
      group.position.y = Math.abs(Math.cos(elapsed * 45)) * 0.02 * shakeAmount;
      shakeAmount = Math.max(0, shakeAmount - dt * 2.1);
    } else {
      group.position.x = 0;
      group.position.y = 0;
    }

    // 2回目以降は赤い警告ライトがパチパチ光る
    if (touchCount >= 2 && reactionTimer > 0) {
      alarmLight.intensity = Math.sin(elapsed * 22) > 0 ? 4.0 : 0.4;
      glassMat.color.setHex(Math.sin(elapsed * 22) > 0 ? 0xffbbbb : 0xbce6f5);
    } else {
      alarmLight.intensity = THREE.MathUtils.lerp(alarmLight.intensity, 0, Math.min(1, dt * 5));
      glassMat.color.setHex(0xbce6f5);
    }

    // 魚たちの興奮＋集合
    const gather = Math.max(0, exciteFactor);
    const speedBoost = 1.0 + gather * 6.0;
    for (const mat of fishMats) {
      mat.emissive.setHex(0xff3300);
      mat.emissiveIntensity = gather * 0.45;
    }

    for (const f of fishes) {
      f.angle += f.speed * speedBoost * dt;
      const rx = Math.min(
        THREE.MathUtils.lerp(f.baseRadius * 1.45, 0.22, gather),
        width / 2 - 0.2
      );
      const rz = THREE.MathUtils.lerp(0.28, 0.14, gather);
      const panicY = gather * Math.sin(elapsed * 18 + f.phase) * 0.14;
      f.mesh.position.set(
        Math.cos(f.angle) * rx,
        f.baseHeight + Math.sin(elapsed * 2.5 + f.phase) * 0.05 + panicY,
        Math.sin(f.angle) * rz + f.zOffset * (1 - gather) + gather * 0.26
      );
      f.mesh.rotation.y = -f.angle - Math.PI / 2;
      f.tail.rotation.y = Math.sin(elapsed * (10 + gather * 28) + f.phase) * 0.55;
    }

    // 水草
    for (const w of weeds) {
      w.mesh.rotation.z = w.baseZ + Math.sin(elapsed * (1.4 + gather * 5) + w.phase) * (0.12 + gather * 0.25);
    }

    // 泡（興奮時はブクブク噴き上がる）
    const bubbleBoost = 1.0 + gather * 4.5;
    for (let i = 0; i < bubbleCount; i++) {
      const b = bubblePos[i];
      b.y += b.speed * bubbleBoost * dt;
      if (b.y > height + 0.08) b.y = 0.24;
      dummy.position.set(b.x + Math.sin(elapsed * (2 + gather * 6) + i) * 0.025, b.y, b.z);
      dummy.scale.setScalar(b.scale * (1 + gather * 0.4));
      dummy.updateMatrix();
      bubbleInst.setMatrixAt(i, dummy.matrix);
    }
    bubbleInst.instanceMatrix.needsUpdate = true;
  };

  const dispose = () => {
    disposables.forEach((d) => d.dispose());
  };

  return { id: 'tank', group, onTouch, update, dispose };
}