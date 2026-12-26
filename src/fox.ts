// 안경 쓴 여우. 지금 주인공(hoodie.ts)은 이 파일의 꼬리만 가져다 쓴다.
// 머리는 거리 함수로, 머리카락과 꼬리와 팔다리는 굵기가 변하는 관으로 매끈하게 만든다.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { PartName } from './rig'
import { blob, clamp01, ellipsoid, finish, lathe, lockShape, paint, rib, smin, surface, sweep, taper, v, zig, type Paint, type Sdf, type V3 } from './shape'

const C = {
  fur: 0xd9742c, light: 0xe6d3bb, dark: 0x3d2220, hair: 0xd8a262, hairDeep: 0xb0743c, inner: 0xc98f80,
  knit: 0x2c5272, knitDeep: 0x1d3c57, shorts: 0x23252f, trim: 0xf4efe6, sole: 0xd8503f, ink: 0x2a1a1e,
}

// ---------- 부위 ----------

function head() {
  const EAR_A: V3 = [0.115, 0.31, 0.035]
  const EAR_B: V3 = [0.205, 0.61, 0.07]
  const hollow = (x: number, y: number, z: number) =>
    taper(x, y, (z + 0.055) * 1.25, [0.12, 0.34, 0.035], [0.196, 0.55, 0.06], 0.062, 0.008)
  const f: Sdf = (sx, y, z) => {
    const x = Math.abs(sx)
    let d = ellipsoid(x, y, z, [0, 0.2, 0], [0.195, 0.185, 0.19])
    d = smin(d, ellipsoid(x, y, z, [0.09, 0.115, -0.075], [0.095, 0.08, 0.1]), 0.06)
    d = smin(d, taper(x, y, z, [0, 0.125, -0.13], [0, 0.1, -0.285], 0.082, 0.042), 0.07)
    d = smin(d, taper(x, y, z, [0, -0.1, 0.03], [0, 0.1, 0.02], 0.075, 0.08), 0.04)
    // 볼 옆으로 뻗은 털
    d = smin(d, taper(x, y, z, [0.14, 0.13, -0.03], [0.245, 0.055, 0.0], 0.055, 0.004), 0.03)
    d = smin(d, taper(x, y, z, [0.13, 0.09, -0.04], [0.205, -0.005, -0.02], 0.045, 0.004), 0.025)
    // 앞이 오목한 큰 귀
    let ear = taper(x, y, z * 1.25, EAR_A, EAR_B, 0.088, 0.006)
    ear = Math.max(ear, -hollow(x, y, z))
    return smin(d, ear, 0.03)
  }
  const g = paint(surface(f, [-0.29, -0.14, -0.35], [0.29, 0.66, 0.23], 0.0125), (sx, y, z) => {
    const x = Math.abs(sx)
    if (y > 0.33) {
      if (hollow(x, y, z) < 0.006) return C.inner
      return y > 0.53 + zig(z * 40, 2) * 0.03 ? C.dark : C.fur
    }
    if (z < -0.02 && y < 0.135 - Math.max(0, x - 0.03) * 0.12 + (z < -0.2 ? -0.02 : 0) + Math.sin(x * 90) * 0.008) return C.light
    return y < 0.06 ? C.light : C.fur
  })
  const parts = [g, blob([0, 0.125, -0.322], [0.028, 0.02, 0.02], C.ink)]
  // 귀 안쪽 털
  for (const s of [-1, 1])
    for (let i = 0; i < 4; i++)
      parts.push(sweep([[s * (0.085 + i * 0.022), 0.34, -0.03], [s * (0.1 + i * 0.02), 0.4, -0.05], [s * (0.125 + i * 0.016), 0.47 - Math.abs(i - 1) * 0.02, -0.03]], lockShape(0.015), C.light, 6, 6))
  // 머리카락 밑판
  const cap = blob([0, 0.235, 0.035], [0.212, 0.185, 0.19], C.hair)
  parts.push(cap)
  const shade = (deep: number) => (t: number) => (t > 0.72 || deep > 0.7 ? C.hairDeep : C.hair)
  // 뒤와 옆으로 떨어지는 머리카락. 두 겹이다.
  for (const [count, len, r, out] of [[11, 0.44, 0.066, 0.205], [9, 0.34, 0.058, 0.235]])
    for (let i = 0; i < count; i++) {
      const k = (i / (count - 1)) * 2 - 1
      const a = k * (len > 0.4 ? 1.85 : 1.6) // 0이 뒤통수다
      const jag = ((i * 37) % 10) / 10
      const x = Math.sin(a)
      const z = Math.cos(a)
      const end = 0.3 - len - jag * 0.07 + Math.abs(k) * 0.05
      parts.push(sweep([
        [x * 0.07, 0.4, 0.02 + z * 0.06],
        [x * out * 0.92, 0.31, 0.02 + z * out * 0.85],
        [x * (out + 0.02), 0.12, 0.02 + z * out],
        [x * (out - 0.02) + (jag - 0.5) * 0.05, end + 0.09, 0.02 + z * (out - 0.02)],
        [x * (out + 0.035) + (jag - 0.5) * 0.12, end, 0.02 + z * (out + 0.03)],
      ], lockShape(r), shade(jag), 16, 9))
    }
  // 앞머리
  for (let i = 0; i < 7; i++) {
    const k = i / 3 - 1
    const x = k * 0.165
    parts.push(sweep([
      [x * 0.25 + 0.03, 0.415, 0.0],
      [x * 0.75 + 0.015, 0.4, -0.12],
      [x, 0.325, -0.185 + Math.abs(k) * 0.045],
      [x * 1.12 - 0.02, 0.255 - Math.abs(k) * 0.05 + (i % 2) * 0.02, -0.2 + Math.abs(k) * 0.07],
    ], lockShape(0.047), shade(i % 3 === 2 ? 0.8 : 0), 12, 8))
  }
  // 정수리에서 삐친 머리
  parts.push(sweep([[0.02, 0.4, 0.02], [0.05, 0.47, 0.03], [0.1, 0.475, 0.07]], lockShape(0.018), C.hair, 8, 6))
  return parts
}

/** 눈, 입, 안경. 조명을 받지 않는다. */
export function foxFace() {
  const parts: THREE.BufferGeometry[] = []
  for (const s of [-1, 1]) {
    const eye = new THREE.Matrix4().compose(v([s * 0.093, 0.198, -0.162]), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.05, -s * 0.42, 0)), v([1, 1, 1]))
    const layer = (p: V3, r: V3, c: Paint) => parts.push(blob(p, r, c).applyMatrix4(eye))
    layer([0, 0, 0], [0.043, 0.045, 0.02], 0xfffaf0)
    layer([-s * 0.004, -0.001, -0.008], [0.029, 0.038, 0.016], (_x, y) => (y > 0.006 ? 0xa8481c : 0xf2a52c))
    layer([-s * 0.004, 0, -0.0145], [0.013, 0.022, 0.0115], C.ink)
    layer([-s * 0.004 + 0.01, 0.014, -0.02], [0.0085, 0.0095, 0.007], 0xffffff)
    parts.push(
      sweep([[-0.046, 0.004, -0.012], [-0.025, 0.041, -0.018], [0.022, 0.043, -0.018], [0.05, 0.014, -0.01]].map((p) => [p[0] * s, p[1], p[2]] as V3), (t) => 0.0035 + t * 0.005, C.ink, 12, 6).applyMatrix4(eye),
      sweep([[-0.03, 0.073, -0.014], [0.005, 0.083, -0.018], [0.036, 0.072, -0.01]].map((p) => [p[0] * s, p[1], p[2]] as V3), lockShape(0.005), C.dark, 8, 5).applyMatrix4(eye),
    )
    // 안경
    const rim = paint(new THREE.TorusGeometry(0.066, 0.0042, 6, 32), C.ink)
    rim.applyMatrix4(new THREE.Matrix4().makeRotationY(-s * 0.2)).translate(s * 0.086, 0.19, -0.222)
    parts.push(rim, sweep([[s * 0.15, 0.2, -0.207], [s * 0.2, 0.21, -0.1], [s * 0.205, 0.22, 0.0]], () => 0.0035, C.ink, 6, 5))
    // 입꼬리
    parts.push(sweep([[0, 0.083, -0.318], [s * 0.022, 0.07, -0.292], [s * 0.05, 0.082, -0.235]], () => 0.0032, C.ink, 8, 5))
  }
  parts.push(sweep([[-0.022, 0.198, -0.232], [0, 0.206, -0.238], [0.022, 0.198, -0.232]], () => 0.004, C.ink, 6, 5))
  return mergeGeometries(parts)
}

function torso() {
  const wool = (x: number, y: number, z: number) => {
    const a = Math.atan2(z, x)
    return y < 0.075 ? rib(a, C.knit, C.knitDeep) : C.knit
  }
  return [
    // 품이 넉넉한 터틀넥 스웨터
    lathe([[0.165, -0.045], [0.178, 0.0], [0.176, 0.06], [0.212, 0.1], [0.202, 0.18], [0.188, 0.28], [0.198, 0.4], [0.186, 0.49], [0.13, 0.555], [0.07, 0.585]], 0.8, wool,
      (a, y) => (y > 0.08 && y < 0.5 ? Math.sin(a * 3 + y * 22) * 0.018 + Math.sin(a * 5 - y * 31) * 0.01 : 0)),
    lathe([[0.1, 0.53], [0.112, 0.56], [0.108, 0.6], [0.112, 0.635], [0.1, 0.655], [0.085, 0.64]], 0.95, (x, _y, z) => rib(Math.atan2(z, x), C.knit, C.knitDeep)),
    // 반바지 허리
    blob([0, -0.01, 0], [0.168, 0.1, 0.135], C.shorts),
  ]
}

function arm(s: number) {
  const paw = [
    blob([0, -0.445, 0], [0.047, 0.058, 0.05], C.dark),
    blob([-s * 0.038, -0.435, -0.025], [0.018, 0.034, 0.019], C.dark, [0.4, 0, s * 0.4]),
  ]
  for (const k of [-1, 0, 1]) paw.push(blob([k * 0.026, -0.492 + Math.abs(k) * 0.006, -0.012], [0.017, 0.028, 0.02], C.dark))
  const R = [0.07, 0.083, 0.078, 0.082, 0.094, 0.09, 0.057, 0.056]
  return [
    sweep([[-s * 0.03, 0.03, 0], [0, -0.03, 0], [s * 0.012, -0.2, 0.012], [0, -0.41, 0]], (t) => {
      const i = Math.min(6, Math.floor(t * 7))
      return THREE.MathUtils.lerp(R[i], R[i + 1], THREE.MathUtils.smoothstep(t * 7 - i, 0, 1)) * (1 + Math.sin(t * 34) * 0.02)
    }, (t, a) => (t > 0.85 ? rib(a / 2, C.knit, C.knitDeep) : C.knit), 26, 28),
    ...paw,
  ]
}

function leg(s: number) {
  return [
    sweep([[0, 0.02, 0], [0, -0.3, -0.012], [0, -0.5, 0.012], [0, -0.69, 0.01]], (t) => 0.088 - 0.04 * t + Math.sin(clamp01((t - 0.45) / 0.4) * Math.PI) * 0.012,
      (t, a) => (t > 0.5 + zig(a, 6) * 0.07 ? C.dark : C.fur), 26, 24),
    lathe([[0.112, -0.185], [0.108, -0.17], [0.104, -0.1], [0.1, 0.0], [0.07, 0.05]], 0.98, (_x, y) => (y < -0.166 ? C.trim : C.shorts)),
    // 운동화
    blob([0, -0.7, -0.045], [0.066, 0.05, 0.13], (_x, y, z) => (z < -0.12 && y < -0.69 ? C.trim : C.knit)),
    blob([0, -0.67, 0.02], [0.058, 0.055, 0.062], C.trim),
    blob([0, -0.745, -0.045], [0.074, 0.022, 0.142], (_x, y) => (y < -0.752 ? C.sole : C.trim)),
    sweep([[-0.035, -0.655, -0.08], [0, -0.642, -0.083], [0.035, -0.655, -0.08]], () => 0.007, C.trim, 6, 5),
    blob([s * 0.06, -0.695, -0.02], [0.012, 0.014, 0.05], C.sole),
  ]
}

export function tail(fur = C.fur, light = C.light) {
  const path: V3[] = [[0, 0, -0.02], [-0.04, -0.07, 0.16], [-0.15, -0.03, 0.33], [-0.27, 0.15, 0.4], [-0.3, 0.36, 0.36], [-0.24, 0.52, 0.28]]
  const R = (t: number) => 0.04 + 0.1 * Math.sin(Math.PI * clamp01(t * 0.9 + 0.02) ** 1.25) - 0.035 * clamp01((t - 0.9) * 10)
  const parts = [sweep(path, R, (t, a) => (t > 0.62 + zig(a, 7) * 0.09 ? light : fur), 48, 28)]
  // 꼬리 겉으로 삐져나온 털 뭉치
  const curve = new THREE.CatmullRomCurve3(path.map(v))
  const fr = curve.computeFrenetFrames(40)
  for (let i = 0; i < 22; i++) {
    const j = 9 + Math.floor((i / 22) * 30)
    const t = j / 40
    const a = i * 2.4
    const n = fr.normals[j].clone().multiplyScalar(Math.cos(a)).addScaledVector(fr.binormals[j], Math.sin(a))
    const c = curve.getPointAt(t)
    const at = (o: number, f: number): V3 => c.clone().addScaledVector(n, o).addScaledVector(fr.tangents[j], f).toArray() as V3
    const r = R(t)
    parts.push(sweep([at(r * 0.7, -0.03), at(r * 0.98, 0.045), at(r * 1.22, 0.125)], lockShape(0.034), t > 0.66 ? light : fur, 8, 7))
  }
  parts.push(sweep([path[4], path[5], [-0.17, 0.62, 0.23]], (t) => 0.085 * (1 - t) ** 0.7, light, 12, 12))
  return parts
}

export function foxParts(): Record<PartName, [THREE.BufferGeometry, THREE.BufferGeometry]> {
  return { torso: finish(torso()), head: finish(head()), armL: finish(arm(-1)), armR: finish(arm(1)), legL: finish(leg(-1)), legR: finish(leg(1)), tail: finish(tail()) }
}
