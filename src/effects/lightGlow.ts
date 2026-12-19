// 光の中の埃を光らせる仕掛け（B7）。
// PointsMaterial の描画（シェーダー）に少し足して、1粒ごとに「窓の光の筋」か「展示物のスポットの円錐」の
// 中にいるかを判定し、中にいる粒だけ明るく・大きく・ときどきキラッと瞬かせる。
// 光の位置は src/three/（room.ts / lighting.ts）の値をそのまま使うので、照明と必ず一致する。
import * as THREE from 'three'
import { SPOT_ANGLE, SUN_DIRECTION } from '../three/lighting'
import { SPOTS, WINDOWS } from '../three/room'

export interface GlowLook {
  /** 光の中で色を何倍まで明るくするか（1 = そのまま） */
  readonly brighten: number
  /** 光の外での不透明度の倍率。小さいほど、光の外の粒が見えなくなる */
  readonly alphaOutside: number
  /** 光の中での不透明度の倍率 */
  readonly alphaInside: number
  /** 光の中で粒を何倍まで大きくするか（0 = 変えない） */
  readonly grow: number
  /** キラッと瞬く強さ（0 = 瞬かない） */
  readonly twinkle: number
}

export interface GlowOptions {
  /** true なら、ジオメトリの aSize（粒ごとの大きさの倍率）を掛ける */
  readonly perParticleSize?: boolean
}

export interface LightGlow {
  /** 毎フレーム呼ぶ。瞬きを動かす */
  setTime(seconds: number): void
}

/** スポットの円錐の中で光る強さ（窓の光より控えめ） */
const SPOT_WEIGHT = 0.75
/** 光の筋・円錐のふちを、どれくらいの幅でぼかすか m */
const EDGE_SOFTNESS = 0.15

const f = (v: number) => (Number.isInteger(v) ? `${v}.0` : `${v}`)
const vec3 = ([x, y, z]: readonly [number, number, number]) => `vec3(${f(x)}, ${f(y)}, ${f(z)})`

/** 光の位置を GLSL の定数にして、判定の関数を作る */
function glowFunctions(): string {
  const windows = WINDOWS.map((w) => `vec4(${f(w.planeX)}, ${f(w.centerZ)}, ${f(w.sillY)}, ${f(w.width / 2)})`)
  const rectH = WINDOWS[0]?.rectH ?? 0
  const spotFrom = SPOTS.map((s) => vec3(s.from))
  const spotDir = SPOTS.map((s) => {
    const d = new THREE.Vector3(...s.target).sub(new THREE.Vector3(...s.from))
    return { dir: d.clone().normalize(), length: d.length() }
  })

  return /* glsl */ `
    uniform float uGlowTime;
    attribute float aPhase;
    varying float vGlow;

    const vec3 SUN_DIR = ${vec3(SUN_DIRECTION)};
    const vec4 WIN[${windows.length}] = vec4[${windows.length}](${windows.join(', ')});
    const float WIN_RECT = ${f(rectH)};
    const vec3 SPOT_FROM[${SPOTS.length}] = vec3[${SPOTS.length}](${spotFrom.join(', ')});
    const vec3 SPOT_DIR[${SPOTS.length}] = vec3[${SPOTS.length}](${spotDir.map((s) => vec3([s.dir.x, s.dir.y, s.dir.z])).join(', ')});
    const float SPOT_LEN[${SPOTS.length}] = float[${SPOTS.length}](${spotDir.map((s) => f(s.length)).join(', ')});
    const float SPOT_COS_EDGE = ${f(Math.cos(SPOT_ANGLE))};
    const float SPOT_COS_CORE = ${f(Math.cos(SPOT_ANGLE * 0.55))};

    // 窓の光の筋の中なら 1 に近づく。窓の面まで光の向きを逆にたどり、窓の形の内側に入るかで決める
    float sunGlow(vec3 p) {
      float g = 0.0;
      for (int i = 0; i < ${windows.length}; i++) {
        vec4 w = WIN[i];
        float t = (w.x - p.x) / SUN_DIR.x; // 窓からここまで進んだ距離（光は窓から入るので負になる）
        if (t > 0.0) continue;
        vec3 q = p + SUN_DIR * t;
        float dz = q.z - w.y;
        float dy = q.y - w.z;
        float edge = min(w.w - abs(dz), dy);
        if (dy > WIN_RECT) edge = min(edge, w.w - length(vec2(dz, dy - WIN_RECT)));
        float inside = smoothstep(0.0, ${f(EDGE_SOFTNESS)}, edge);
        // 窓のすぐそばと床の近くは弱める（ここで粒が折り返すので、見えないようにする）
        float travel = -t;
        float ends = smoothstep(0.0, 0.5, travel) * smoothstep(0.0, 0.3, p.y);
        // 遠くへ行くほど少し弱まる
        float fade = clamp(1.0 - travel * 0.06, 0.45, 1.0);
        g = max(g, inside * ends * fade);
      }
      return g;
    }

    // 展示物のスポットの円錐の中なら 1 に近づく
    float spotGlow(vec3 p) {
      float g = 0.0;
      for (int i = 0; i < ${SPOTS.length}; i++) {
        vec3 v = p - SPOT_FROM[i];
        float along = dot(v, SPOT_DIR[i]);
        if (along <= 0.0) continue;
        float c = along / max(length(v), 1e-4);
        float inside = smoothstep(SPOT_COS_EDGE, SPOT_COS_CORE, c);
        float reach = 1.0 - smoothstep(SPOT_LEN[i] * 1.3, SPOT_LEN[i] * 1.7, along); // 光は照らす点の先、床まで届く
        g = max(g, inside * reach);
      }
      return g;
    }
  `
}

/**
 * PointsMaterial に光の判定を足す。ジオメトリには粒ごとの瞬きのずれ（aPhase、0〜1）が要る。
 * options.perParticleSize なら aSize も要る。
 * key は描画の作り分け用の名前（材質ごとに変える）
 */
export function applyLightGlow(
  material: THREE.PointsMaterial,
  look: GlowLook,
  key: string,
  options: GlowOptions = {},
): LightGlow {
  const time = { value: 0 }
  const functions = glowFunctions() + (options.perParticleSize ? '\nattribute float aSize;' : '')
  const sizeScale = options.perParticleSize ? ' * aSize' : ''

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGlowTime = time
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${functions}`)
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        {
          vec3 glowWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
          float glow = max(sunGlow(glowWorld), spotGlow(glowWorld) * ${f(SPOT_WEIGHT)});
          // 粒ごとにずらして、ときどき鋭く光る（sin の山を尖らせる）
          float sparkle = pow(abs(sin(uGlowTime * 1.3 + aPhase * 6.2831)), 8.0);
          vGlow = glow * (1.0 - ${f(look.twinkle)} * 0.5 + ${f(look.twinkle)} * sparkle);
        }`,
      )
      .replace(
        '#include <logdepthbuf_vertex>',
        `gl_PointSize *= (1.0 + vGlow * ${f(look.grow)})${sizeScale};\n#include <logdepthbuf_vertex>`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;')
      .replace(
        '#include <alphatest_fragment>',
        /* glsl */ `diffuseColor.rgb *= 1.0 + vGlow * ${f(look.brighten - 1)};
        diffuseColor.a = min(1.0, diffuseColor.a * mix(${f(look.alphaOutside)}, ${f(look.alphaInside)}, clamp(vGlow, 0.0, 1.0)));
        #include <alphatest_fragment>`,
      )
  }
  // 埃と粉で描画を作り分ける（同じ材質の種類でも、足した中身が違うため）
  material.customProgramCacheKey = () => `light-glow-${key}`
  material.needsUpdate = true

  return {
    setTime(seconds) {
      time.value = seconds
    },
  }
}
