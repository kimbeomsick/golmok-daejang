// 주인공 여우. 회색 후드티와 청바지를 입은 카툰 스타일이다.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { tail } from './fox'
import type { PartName } from './rig'
import { blob, clamp01, ellipsoid, finish, lathe, lockShape, paint, rib, smin, surface, sweep, taper, v, zig, type Paint, type Sdf, type V3 } from './shape'

const C = {
  fur: 0xdd6218, furDeep: 0xb84610, light: 0xeee0cc, dark: 0x3d2220, ink: 0x21161a,
  gray: 0x586274, grayDeep: 0x404959, jean: 0x2c5698, jeanDeep: 0x1f3f74, jeanLight: 0x7fa0cc,
  white: 0xd9d9d6, sole: 0xc9c5bd,
}
const { smoothstep, lerp } = THREE.MathUtils

// ---------- 머리 ----------

const hollow = (x: number, y: number, z: number) =>
  taper(x, y, (z + 0.045) * 1.2, [0.112, 0.31, 0.02], [0.168, 0.5, 0.035], 0.062, 0.008)

const headSdf: Sdf = (sx, y, z) => {
  const x = Math.abs(sx)
  let d = ellipsoid(x, y, z, [0, 0.195, 0], [0.172, 0.158, 0.165])
  d = smin(d, ellipsoid(x, y, z, [0.088, 0.125, -0.045], [0.095, 0.08, 0.09]), 0.06)
  // 길고 뾰족한 주둥이와 아래턱
  d = smin(d, taper(x, y, z, [0, 0.128, -0.12], [0, 0.118, -0.235], 0.066, 0.04), 0.06)
  d = smin(d, taper(x, y, z, [0, 0.085, -0.1], [0, 0.078, -0.195], 0.045, 0.026), 0.02)
  d = smin(d, taper(x, y, z, [0, -0.12, 0.03], [0, 0.1, 0.02], 0.082, 0.085), 0.05)
  // 볼 털
  d = smin(d, taper(x, y, z, [0.12, 0.14, 0], [0.242, 0.075, 0.03], 0.062, 0.006), 0.03)
  d = smin(d, taper(x, y, z, [0.11, 0.095, 0], [0.195, 0.0, 0.02], 0.055, 0.006), 0.025)
  let ear = taper(x, y, z * 1.2, [0.105, 0.28, 0.025], [0.178, 0.56, 0.05], 0.088, 0.008)
  ear = Math.max(ear, -hollow(x, y, z))
  return smin(d, ear, 0.03)
}
const faceZ = (x: number, y: number) => {
  let z = -0.36
  while (headSdf(x, y, z) > 0 && z < 0) z += 0.002
  return z
}
const sideX = (y: number, z: number) => {
  let x = 0.2
  while (headSdf(x, y, z) > 0 && x > 0) x -= 0.0015
  return x
}

function head() {
  const parts = [
    paint(surface(headSdf, [-0.28, -0.18, -0.32], [0.28, 0.6, 0.21], 0.011), (sx, y, z) => {
      const x = Math.abs(sx)
      if (y > 0.29) {
        if (hollow(x, y, z) < 0.006) return C.light
        return y > 0.43 + Math.sin(z * 120) * 0.012 ? C.dark : C.fur
      }
      // 주둥이 아래, 볼, 목 앞쪽은 하얗다.
      const line = 0.118 + smoothstep(x, 0.05, 0.13) * 0.045 + Math.sin(x * 110) * 0.006
      if (y < line - Math.max(0, z + 0.05) * 1.1) return C.light
      return C.fur
    }),
    blob([0, 0.15, -0.27], [0.036, 0.026, 0.024], C.ink),
    blob([0.01, 0.164, -0.288], [0.011, 0.006, 0.005], 0xcfc6c8),
  ]
  // 귀 안쪽 털
  for (const s of [-1, 1])
    for (let i = 0; i < 4; i++)
      parts.push(sweep([[s * (0.078 + i * 0.022), 0.31, -0.03], [s * (0.092 + i * 0.021), 0.37, -0.052], [s * (0.115 + i * 0.016), 0.44 - Math.abs(i - 1) * 0.015, -0.03]], lockShape(0.017), C.light, 6, 6))
  // 뒤통수와 목덜미를 덮는 털 결
  for (const [row, y0, n, reach] of [[0, 0.2, 5, 1.2], [1, 0.1, 6, 1.6]])
    for (let i = 0; i < n; i++) {
      const a = ((i + (row % 2) * 0.5) / (n - 1) * 2 - 1) * reach
      if (Math.abs(a) > 1.75) continue
      const x = Math.sin(a), z = Math.cos(a)
      const r = [0.155, 0.14][row]
      const j = ((i * 53 + row * 29) % 10) / 10
      parts.push(sweep([
        [x * r * 0.86, y0 + 0.045, z * r * 0.92],
        [x * (r + 0.004), y0, 0.006 + z * (r + 0.004)],
        [x * (r + 0.035) + (j - 0.5) * 0.02, y0 - 0.095 - j * 0.02, 0.012 + z * (r + 0.04)],
      ], lockShape(0.05), C.fur, 10, 8))
    }
  // 정수리 털
  for (const k of [-1, 0, 1]) parts.push(sweep([[k * 0.02, 0.335, -0.05], [k * 0.04, 0.385, -0.045], [k * 0.07, 0.415 - Math.abs(k) * 0.02, -0.005]], lockShape(0.026), C.fur, 7, 6))
  return parts
}

/** 커다란 만화 눈, 눈썹, 웃는 입. 조명을 받지 않는다. */
export function hoodieFace() {
  const parts: THREE.BufferGeometry[] = []
  for (const s of [-1, 1]) {
    const eye = new THREE.Matrix4().compose(v([s * 0.074, 0.222, faceZ(0.074, 0.222) + 0.006]), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.14, -s * 0.36, 0)), v([1, 1, 1]))
    const layer = (p: V3, r: V3, c: Paint) => parts.push(blob(p, r, c).applyMatrix4(eye))
    layer([0, 0, 0.004], [0.053, 0.064, 0.017], C.ink)
    layer([0, 0, -0.002], [0.047, 0.058, 0.0155], 0xfffdf6)
    layer([-s * 0.01, -0.006, -0.0085], [0.031, 0.042, 0.0125], (_x, y) => (y > 0.004 ? 0xc06a12 : 0xffb52e))
    layer([-s * 0.011, -0.004, -0.0135], [0.0185, 0.028, 0.0105], C.ink)
    layer([-s * 0.011 + 0.01, 0.014, -0.02], [0.0105, 0.013, 0.006], 0xffffff)
    layer([-s * 0.011 - 0.009, -0.02, -0.019], [0.0055, 0.006, 0.005], 0xffffff)
    // 자신만만한 눈썹
    parts.push(sweep(([[-0.04, 0.066, -0.012], [0, 0.088, -0.012], [0.05, 0.088, 0.004]] as V3[]).map((p): V3 => [p[0] * s, p[1], p[2]]), lockShape(0.0115), C.dark, 10, 7).applyMatrix4(eye))
    // 볼까지 올라가는 큰 웃음
    const lip = (y: number, z: number): V3 => [s * (sideX(y, z) + 0.001), y, z]
    parts.push(sweep([[0, 0.097, faceZ(0, 0.097) - 0.001], lip(0.087, -0.225), lip(0.09, -0.18), lip(0.108, -0.135), lip(0.128, -0.115)], () => 0.0042, C.ink, 18, 6))
  }
  parts.push(sweep([[0, 0.13, faceZ(0, 0.13) - 0.001], [0, 0.097, faceZ(0, 0.097) - 0.001]], () => 0.0036, C.ink, 4, 6))
  // 한쪽 송곳니
  parts.push(sweep([lipPoint(0.094, -0.2), lipPoint(0.076, -0.2)], (t) => 0.0085 * (1 - t), 0xffffff, 5, 7))
  return mergeGeometries(parts).scale(1.36, 1.36, 1.36)
}
const lipPoint = (y: number, z: number): V3 => [-(sideX(0.09, z) + 0.002), y, z]

// ---------- 후드티 ----------

const BODY: [number, number][] = [[0.13, -0.045], [0.152, -0.04], [0.156, 0.0], [0.158, 0.025], [0.186, 0.06], [0.184, 0.14], [0.176, 0.25], [0.182, 0.36], [0.17, 0.44], [0.115, 0.505], [0.07, 0.53]]
const FLAT = 0.8
const bodyR = (y: number) => {
  for (let i = 1; i < BODY.length; i++) if (y <= BODY[i][1]) return THREE.MathUtils.mapLinear(y, BODY[i - 1][1], BODY[i][1], BODY[i - 1][0], BODY[i][0])
  return 0.07
}
const pocketHalf = (y: number) => lerp(0.108, 0.066, smoothstep(y, 0.105, 0.195))
const wrinkle = (a: number, y: number) => {
  const m = smoothstep(y, 0.03, 0.08) * (1 - smoothstep(y, 0.42, 0.48))
  // 밑단 위로 늘어진 옷감과 허리의 비스듬한 주름
  const low = Math.exp(-(((y - 0.1) / 0.07) ** 2))
  const pocket = Math.sin(a) < 0 && y > 0.045 && y < 0.2 && Math.abs(Math.cos(a) * bodyR(y)) < pocketHalf(y) ? 0.045 : 0
  return m * (Math.sin(a * 3 + y * 26) * 0.014 + Math.sin(a * 5 - y * 30) * low * 0.014) + pocket
}
const onBody = (x: number, y: number, side: number, lift: number): V3 => {
  const r = bodyR(y)
  const z = side * Math.sqrt(Math.max(0, r * r - x * x))
  return [x, y, z * FLAT * (1 + wrinkle(Math.atan2(z, x), y)) + side * lift]
}

function hood() {
  // 뒤로 젖힌 모자. 목을 감싸는 고리와 등에 늘어진 주머니를 잇는다.
  const f: Sdf = (x, y, z) => {
    const back = smoothstep(z, -0.08, 0.1)
    const cy = 0.512 + z * 0.3
    const ring = Math.hypot(Math.hypot(x, (z - 0.015) * 1.05) - 0.1, (y - cy) * 0.85) - lerp(0.027, 0.046, back)
    let d = smin(ring, ellipsoid(x, y, z, [0, 0.465, 0.135], [0.122, 0.105, 0.052]), 0.05)
    d = Math.max(d, -ellipsoid(x, y, z, [0, 0.6, 0.085], [0.078, 0.085, 0.066]))
    return d + Math.sin(x * 42 + y * 30) * 0.0022 * back
  }
  return paint(surface(f, [-0.19, 0.32, -0.16], [0.19, 0.63, 0.23], 0.011), (x, y, z) =>
    ellipsoid(x, y, z, [0, 0.6, 0.085], [0.078, 0.085, 0.066]) < 0.007 ? C.grayDeep : C.gray)
}

function torso() {
  const seam = (pts: [number, number][], side: number, c: number, r = 0.0024) => sweep(pts.map(([x, y]) => onBody(x, y, side, 0.003)), () => r, c, 18, 5)
  const parts = [
    lathe(BODY, FLAT, (x, y, z) => (y < 0.027 ? rib(Math.atan2(z, x), C.gray, C.grayDeep) : C.gray), wrinkle),
    hood(),
    // 캥거루 주머니 테두리
    seam([[-0.066, 0.197], [0, 0.198], [0.066, 0.197]], -1, C.grayDeep, 0.003),
    seam([[-0.066, 0.197], [-0.088, 0.15], [-0.108, 0.105]], -1, C.grayDeep, 0.004),
    seam([[0.066, 0.197], [0.088, 0.15], [0.108, 0.105]], -1, C.grayDeep, 0.004),
    // 청바지 허리와 엉덩이
    lathe([[0.02, -0.125], [0.1, -0.115], [0.15, -0.075], [0.162, -0.02], [0.15, 0.03]], 0.84, C.jean),
  ]
  for (const s of [-1, 1]) {
    // 후드 끈
    parts.push(
      sweep([[s * 0.04, 0.492, -0.112], [s * 0.046, 0.45, -0.148], [s * 0.043, 0.39, -0.163], [s * 0.05, 0.315, -0.158]], () => 0.0052, C.white, 16, 7),
      blob([s * 0.05, 0.308, -0.158], [0.0075, 0.013, 0.0075], C.white),
    )
  }
  return parts
}

function arm(s: number) {
  const R = [0.072, 0.08, 0.074, 0.078, 0.086, 0.088, 0.053, 0.052]
  const parts = [
    sweep([[-s * 0.035, 0.03, 0], [0, -0.025, 0], [s * 0.012, -0.2, 0.012], [0, -0.4, 0]], (t) => {
      const i = Math.min(6, Math.floor(t * 7))
      // 팔꿈치와 소매 끝에 주름이 잡힌다.
      const fold = Math.sin(t * 40) * (0.004 + 0.035 * Math.exp(-(((t - 0.72) / 0.1) ** 2)) + 0.025 * Math.exp(-(((t - 0.47) / 0.07) ** 2)))
      return lerp(R[i], R[i + 1], smoothstep(t * 7 - i, 0, 1)) * (1 + (t < 0.84 ? fold : 0))
    }, (t, a) => (t > 0.86 ? rib(a / 2, C.gray, C.grayDeep) : C.gray), 40, 28),
    blob([-s * 0.02, 0.012, 0], [0.078, 0.07, 0.074], C.gray), // 어깨 끝을 막는다.
    // 장갑처럼 큼직한 손
    blob([0, -0.45, 0], [0.056, 0.06, 0.054], C.dark),
    sweep([[-s * 0.03, -0.425, -0.02], [-s * 0.06, -0.452, -0.036], [-s * 0.06, -0.485, -0.042]], (t) => 0.024 * Math.sqrt(clamp01((1 - t) * 6)), C.dark, 10, 9),
  ]
  for (const k of [-1, 0, 1])
    parts.push(sweep([[k * 0.03, -0.475, 0], [k * 0.034, -0.51, -0.012], [k * 0.032, -0.54 + Math.abs(k) * 0.008, -0.028]], (t) => 0.025 * Math.sqrt(clamp01((1 - t) * 6)), C.dark, 10, 9))
  return parts
}

// ---------- 청바지와 운동화 ----------

function leg(s: number) {
  const width = (t: number) => lerp(0.089, 0.068, smoothstep(t, 0, 0.55)) + smoothstep(t, 0.75, 1) * 0.006
  const fold = (t: number) => Math.sin(t * 44) * (0.0004 + 0.004 * Math.exp(-(((t - 0.52) / 0.06) ** 2)) + 0.006 * Math.exp(-(((t - 0.93) / 0.09) ** 2)))
  const path: V3[] = [[0, 0.035, 0], [0, -0.3, -0.01], [0, -0.45, 0.002], [0, -0.7, 0.008]]
  return [
    // 허벅지 앞은 물이 빠졌다.
    sweep(path, (t) => width(t) + fold(t), (t, a) => (t > 0.2 && t < 0.62 && zig(a, 1) > 0.72 + Math.abs(t - 0.4) ? 0x45648f : C.jean), 48, 28),
    // 접어 올린 밑단
    lathe([[0.07, -0.728], [0.081, -0.722], [0.083, -0.69], [0.08, -0.662], [0.07, -0.66]], 1, C.jeanLight),
    // 바깥쪽 박음질
    sweep([0.02, -0.15, -0.3, -0.45, -0.655].map((y): V3 => {
      const t = clamp01((0.035 - y) / 0.735)
      return [s * (width(t) + 0.002), y, lerp(0, 0.004, t)]
    }), () => 0.0025, C.jeanDeep, 24, 5),
    // 운동화
    blob([0, -0.765, -0.045], [0.06, 0.05, 0.118], (_x, y, z) => (z < -0.115 ? C.white : y < -0.775 ? C.white : C.grayDeep)),
    blob([0, -0.745, 0.028], [0.056, 0.052, 0.056], C.grayDeep),
    blob([0, -0.812, -0.042], [0.068, 0.028, 0.132], (_x, y) => (y < -0.822 ? C.sole : C.white)),
    ...[0, 1, 2].map((i) => sweep([[-0.028, -0.722 - i * 0.012, -0.07 - i * 0.022], [0, -0.712 - i * 0.012, -0.075 - i * 0.022], [0.028, -0.722 - i * 0.012, -0.07 - i * 0.022]], () => 0.0045, C.white, 6, 5)),
  ]
}

/** 머리는 크게, 다리는 짧고 통통하게 과장한다. rig.ts의 관절 위치와 짝을 이룬다. */
export function hoodieParts(): Record<PartName, [THREE.BufferGeometry, THREE.BufferGeometry]> {
  const part = (list: THREE.BufferGeometry[], x: number, y: number) => finish(list.map((g) => {
    g.scale(x, y, x)
    // 늘인 비율에 맞춰 법선을 바로잡는다.
    const n = g.attributes.normal
    const q = new THREE.Vector3()
    for (let i = 0; i < n.count; i++) {
      q.fromBufferAttribute(n, i).normalize()
      n.setXYZ(i, q.x, q.y, q.z)
    }
    return g
  }), 0.0105)
  return {
    torso: part(torso(), 1.02, 0.88), head: part(head(), 1.36, 1.36), armL: part(arm(-1), 1.08, 0.95), armR: part(arm(1), 1.08, 0.95),
    legL: part(leg(-1), 1.12, 0.74), legR: part(leg(1), 1.12, 0.74), tail: part(tail(C.fur, C.light), 0.92, 0.92),
  }
}
