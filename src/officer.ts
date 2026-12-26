// 예전 주인공 고양이 경찰관. 지금은 쓰지 않는다. 턴어라운드 시트의 앞, 옆, 뒤를 기준으로 만든다.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { PartName } from './rig'
import { blob, clamp01, ellipsoid, finish, lathe, lockShape, paint, smin, surface, sweep, taper, v, type Paint, type Sdf, type V3 } from './shape'

const C = {
  fur: 0xddd2d4, inner: 0xd98a98, hair: 0xdc6489, hairDeep: 0xb8436c, blue: 0x2259a4, blueDeep: 0x17407c,
  black: 0x1b1c25, gold: 0xd99a2a, ink: 0x2a1a26,
}

/** 겉면을 살짝 둥글린 납작한 상자. 주머니, 버클, 견장에 쓴다. */
const slab = (p: V3, size: V3, c: Paint, rot: V3 = [0, 0, 0]) => {
  const g = new THREE.SphereGeometry(1, 16, 12)
  const a = g.attributes.position
  const sq = (n: number) => Math.sign(n) * Math.abs(n) ** 0.35
  for (let i = 0; i < a.count; i++) a.setXYZ(i, sq(a.getX(i)) * size[0], sq(a.getY(i)) * size[1], sq(a.getZ(i)) * size[2])
  g.computeVertexNormals()
  g.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot))).translate(...p)
  return paint(g, c)
}

// ---------- 머리 ----------

const hollow = (x: number, y: number, z: number) =>
  taper(x, y, (z + 0.05) * 1.25, [0.19, 0.3, 0.02], [0.312, 0.49, 0.03], 0.064, 0.006)

const headSdf: Sdf = (sx, y, z) => {
  const x = Math.abs(sx)
  let d = ellipsoid(x, y, z, [0, 0.2, 0], [0.195, 0.185, 0.185])
  d = smin(d, ellipsoid(x, y, z, [0.085, 0.115, -0.08], [0.095, 0.075, 0.09]), 0.06)
  d = smin(d, ellipsoid(x, y, z, [0, 0.115, -0.165], [0.062, 0.045, 0.05]), 0.05)
  d = smin(d, taper(x, y, z, [0, -0.09, 0.015], [0, 0.1, 0.02], 0.058, 0.07), 0.04)
  d = smin(d, taper(x, y, z, [0.14, 0.12, -0.03], [0.222, 0.06, -0.01], 0.05, 0.004), 0.03)
  let ear = taper(x, y, z * 1.25, [0.175, 0.28, 0.02], [0.33, 0.535, 0.035], 0.1, 0.006)
  ear = Math.max(ear, -hollow(x, y, z))
  return smin(d, ear, 0.025)
}
/** 얼굴 앞면의 z 좌표. 눈, 코, 입을 표면에 붙일 때 쓴다. */
const faceZ = (x: number, y: number) => {
  let z = -0.35
  while (headSdf(x, y, z) > 0 && z < 0) z += 0.002
  return z
}

function cap() {
  const tilt = new THREE.Matrix4().makeRotationX(0.06)
  const parts = [
    lathe([[0.214, 0.3], [0.219, 0.315], [0.219, 0.35], [0.214, 0.362]], 0.98, C.black),
    // 앞이 살짝 솟은 넓은 모자 윗부분
    lathe([[0.212, 0.355], [0.232, 0.385], [0.248, 0.425], [0.236, 0.46], [0.16, 0.487], [0.001, 0.497]], 0.98, C.blue,
      (a, y) => (y > 0.37 ? Math.max(0, -Math.sin(a)) * 0.05 : 0)),
    sweep(Array.from({ length: 13 }, (_, i): V3 => {
      const a = (i / 12) * Math.PI * 2
      return [Math.cos(a) * 0.248, 0.424, Math.sin(a) * 0.243 * (Math.sin(a) < 0 ? 1 - Math.sin(a) * 0.05 : 1)]
    }), () => 0.006, C.blueDeep, 48, 6),
  ]
  // 챙
  const visor = new THREE.SphereGeometry(1, 28, 10)
  const p = visor.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    const f = Math.max(0, -z)
    p.setXYZ(i, x * 0.2, 0.312 + y * 0.011 - f * f * 0.05 - x * x * 0.018, -0.12 - f * 0.2 + Math.max(0, z) * 0.04)
  }
  visor.computeVertexNormals()
  parts.push(paint(visor, C.black))
  parts.push(slab([0, 0.41, -0.268], [0.032, 0.036, 0.012], C.gold, [-0.35, 0, 0]), blob([0, 0.411, -0.281], [0.014, 0.017, 0.006], 0xf0c050, [-0.35, 0, 0]))
  parts.push(sweep([[-0.2, 0.325, -0.1], [-0.12, 0.322, -0.19], [0, 0.32, -0.226], [0.12, 0.322, -0.19], [0.2, 0.325, -0.1]], () => 0.0055, C.gold, 20, 6))
  return parts.map((g) => g.applyMatrix4(tilt))
}

function head() {
  const parts = [
    paint(surface(headSdf, [-0.38, -0.17, -0.26], [0.38, 0.58, 0.22], 0.0125), (sx, y, z) =>
      y > 0.29 && hollow(Math.abs(sx), y, z) < 0.006 ? C.inner : C.fur),
    blob([0, 0.225, 0.035], [0.208, 0.175, 0.182], C.hair),
    ...cap(),
  ]
  for (const s of [-1, 1])
    for (let i = 0; i < 3; i++)
      parts.push(sweep([[s * (0.175 + i * 0.018), 0.31, -0.045], [s * (0.205 + i * 0.018), 0.37, -0.06], [s * (0.24 + i * 0.014), 0.43 - i * 0.012, -0.045]], lockShape(0.013), C.fur, 6, 6))
  const shade = (deep: number) => (t: number) => (t > 0.76 || deep > 0.7 ? C.hairDeep : C.hair)
  // 목덜미를 덮고 끝이 바깥으로 뻗는 단발. 두 겹이다.
  for (const [count, len, r, out] of [[11, 0.36, 0.062, 0.2], [10, 0.27, 0.056, 0.228]])
    for (let i = 0; i < count; i++) {
      const k = (i / (count - 1)) * 2 - 1
      const a = k * (len > 0.3 ? 1.95 : 1.75)
      const jag = ((i * 37) % 10) / 10
      const x = Math.sin(a)
      const z = Math.cos(a)
      const end = 0.3 - len - jag * 0.05 + Math.abs(k) * 0.03
      const flick = 0.03 + Math.abs(k) * 0.06
      parts.push(sweep([
        [x * 0.07, 0.38, 0.02 + z * 0.06],
        [x * out * 0.92, 0.29, 0.02 + z * out * 0.85],
        [x * (out + 0.015), 0.14, 0.02 + z * out],
        [x * (out - 0.005), end + 0.075, 0.02 + z * (out - 0.02)],
        [x * (out + flick) + (jag - 0.5) * 0.08, end, 0.02 + z * (out + flick * 0.8)],
      ], lockShape(r), shade(jag), 16, 9))
    }
  // 앞머리
  for (let i = 0; i < 7; i++) {
    const k = i / 3 - 1
    const x = k * 0.16
    parts.push(sweep([
      [x * 0.6, 0.36, -0.1],
      [x * 0.9, 0.335, -0.165 + Math.abs(k) * 0.03],
      [x * 1.05, 0.285, -0.198 + Math.abs(k) * 0.05],
      [x * 1.12 + (i % 2 ? 0.02 : -0.015), 0.228 - Math.abs(k) * 0.075 + (i % 2) * 0.02, -0.196 + Math.abs(k) * 0.07],
    ], lockShape(0.042), shade(i % 3 === 1 ? 0.8 : 0), 12, 8))
  }
  parts.push(blob([0, 0.132, faceZ(0, 0.132) - 0.002], [0.013, 0.009, 0.008], C.inner))
  return parts
}

/** 눈, 입, 볼. 조명을 받지 않는다. */
export function officerFace() {
  const parts: THREE.BufferGeometry[] = []
  for (const s of [-1, 1]) {
    const eye = new THREE.Matrix4().compose(v([s * 0.09, 0.19, faceZ(0.09, 0.19) + 0.007]), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.05, -s * 0.4, 0)), v([1, 1, 1]))
    const layer = (p: V3, r: V3, c: Paint) => parts.push(blob(p, r, c).applyMatrix4(eye))
    layer([0, 0, 0], [0.041, 0.042, 0.018], 0xfffafc)
    layer([-s * 0.004, -0.002, -0.007], [0.029, 0.037, 0.0155], (_x, y) => (y > 0.004 ? 0x4a2a86 : 0x9a62dc))
    layer([-s * 0.004, 0, -0.0135], [0.012, 0.02, 0.0105], C.ink)
    layer([-s * 0.004 + 0.01, 0.014, -0.019], [0.0085, 0.0095, 0.007], 0xffffff)
    layer([-s * 0.004 - 0.009, -0.016, -0.018], [0.005, 0.005, 0.006], 0xe0c8ff)
    const mirror = (p: V3): V3 => [p[0] * s, p[1], p[2]]
    parts.push(
      sweep(([[-0.043, 0.004, -0.01], [-0.024, 0.037, -0.017], [0.022, 0.04, -0.017], [0.054, 0.018, -0.006]] as V3[]).map(mirror), (t) => 0.0035 + t * 0.0045, C.ink, 12, 6).applyMatrix4(eye),
      sweep(([[-0.026, 0.066, -0.012], [0.006, 0.073, -0.015], [0.034, 0.064, -0.008]] as V3[]).map(mirror), lockShape(0.0045), C.hairDeep, 8, 5).applyMatrix4(eye),
    )
    const on = (x: number, y: number): V3 => [s * x, y, faceZ(x, y) - 0.001]
    parts.push(sweep([on(0, 0.101), on(0.014, 0.092), on(0.03, 0.095), on(0.042, 0.107)], () => 0.0028, C.ink, 8, 5))
    parts.push(blob([s * 0.135, 0.138, faceZ(0.135, 0.138) + 0.004], [0.022, 0.011, 0.007], 0xf2a4b0, [0, -s * 0.7, 0]))
  }
  parts.push(sweep([[0, 0.125, faceZ(0, 0.125) - 0.001], [0, 0.101, faceZ(0, 0.101) - 0.001]], () => 0.0022, C.ink, 4, 5))
  return mergeGeometries(parts)
}

// ---------- 제복 상의 ----------

const SHIRT: [number, number][] = [[0.13, 0.08], [0.129, 0.13], [0.14, 0.2], [0.158, 0.28], [0.164, 0.35], [0.152, 0.42], [0.105, 0.475], [0.056, 0.505]]
const FLAT = 0.78
const shirtR = (y: number) => {
  for (let i = 1; i < SHIRT.length; i++)
    if (y <= SHIRT[i][1]) return THREE.MathUtils.mapLinear(y, SHIRT[i - 1][1], SHIRT[i][1], SHIRT[i - 1][0], SHIRT[i][0])
  return SHIRT[SHIRT.length - 1][0]
}
const chest = (a: number, y: number) => Math.max(0, -Math.sin(a)) * 0.14 * Math.exp(-(((y - 0.31) / 0.075) ** 2))
/** 상의 표면 위의 점. side가 -1이면 앞, 1이면 뒤다. */
const onShirt = (x: number, y: number, side: number, lift = 0): V3 => {
  const r = shirtR(y)
  const z = side * Math.sqrt(Math.max(0, r * r - x * x)) * FLAT
  return [x, y, z * (1 + chest(Math.atan2(z, x), y)) + side * lift]
}

function torso() {
  const line = (pts: [number, number][], side: number, r = 0.0026, c: number = C.blueDeep) => sweep(pts.map(([x, y]) => onShirt(x, y, side, 0.003)), () => r, c, 14, 5)
  const parts = [
    lathe(SHIRT, FLAT, C.blue, (a, y) => chest(a, y) + Math.sin(a * 4 + y * 30) * 0.006),
    // 허리띠, 버클, 양옆 주머니
    lathe([[0.128, 0.085], [0.142, 0.09], [0.144, 0.112], [0.142, 0.134], [0.128, 0.139]], FLAT + 0.04, C.black),
    slab([0, 0.112, -0.121], [0.028, 0.024, 0.008], C.gold),
    slab([0, 0.112, -0.128], [0.016, 0.012, 0.005], C.black),
    // 뒤판 재봉선
    line([[-0.135, 0.385], [-0.06, 0.375], [0, 0.378], [0.06, 0.375], [0.135, 0.385]], 1),
    line([[-0.062, 0.375], [-0.058, 0.26], [-0.05, 0.15]], 1),
    line([[0.062, 0.375], [0.058, 0.26], [0.05, 0.15]], 1),
    // 넥타이
    sweep([onShirt(0, 0.475, -1, 0.012), onShirt(0, 0.4, -1, 0.008), onShirt(0, 0.31, -1, 0.006), onShirt(0, 0.19, -1, 0.008)], (t) => (t < 0.1 ? 0.015 : 0.009 + t * 0.016) * (t > 0.92 ? (1 - t) * 11 + 0.1 : 1), C.black, 24, 10),
    // 금색 이름표, 가슴 배지, 어깨 장식 끈
    slab(onShirt(0.07, 0.375, -1, 0.002), [0.024, 0.006, 0.005], C.gold, [0, -0.4, 0]),
    slab(onShirt(-0.072, 0.385, -1, 0.004), [0.02, 0.024, 0.007], C.gold, [0, 0.4, 0]),
    sweep([[0.15, 0.44, -0.03], onShirt(0.128, 0.37, -1, 0.012), onShirt(0.115, 0.28, -1, 0.012), onShirt(0.075, 0.32, -1, 0.012), onShirt(0.06, 0.345, -1, 0.006)], () => 0.0065, (t) => (Math.sin(t * 90) > 0 ? C.gold : 0xb87a1c), 40, 6),
  ]
  for (const s of [-1, 1]) {
    parts.push(
      slab([s * 0.142, 0.095, -0.012], [0.026, 0.042, 0.036], C.black),
      slab([s * 0.165, 0.112, -0.012], [0.005, 0.02, 0.03], 0x33343f),
      // 옷깃과 견장
      slab([s * 0.036, 0.478, -0.066], [0.034, 0.02, 0.007], C.blue, [0.5, -s * 0.45, -s * 0.55]),
      slab([s * 0.128, 0.468, 0], [0.042, 0.007, 0.026], C.black, [0, 0, -s * 0.5]),
      // 가슴 주머니
      line([[s * 0.04, 0.345], [s * 0.1, 0.345], [s * 0.098, 0.275], [s * 0.07, 0.262], [s * 0.043, 0.275], [s * 0.04, 0.345]], -1, 0.0022),
      slab(onShirt(s * 0.07, 0.338, -1, 0.001), [0.032, 0.009, 0.004], C.blueDeep, [0, -s * 0.4, 0]),
    )
  }
  parts.push(lathe([[0.066, 0.485], [0.07, 0.51], [0.063, 0.53], [0.055, 0.525]], 1, C.blue))
  return parts
}

// ---------- 팔, 다리, 꼬리 ----------

function arm(s: number) {
  const parts = [
    sweep([[-s * 0.03, 0.025, 0], [0, -0.02, 0], [s * 0.012, -0.1, 0], [s * 0.014, -0.175, 0]], (t) => 0.06 + 0.014 * Math.sin(t * 2.4), (t) => (t > 0.9 ? C.blueDeep : C.blue), 14, 20),
    sweep([[s * 0.01, -0.1, 0], [s * 0.012, -0.25, 0.006], [0, -0.42, 0]], (t) => 0.052 - 0.017 * t + Math.sin(clamp01((t - 0.4) / 0.6) * Math.PI) * 0.004, C.fur, 18, 18),
    blob([0, -0.445, 0], [0.038, 0.048, 0.03], C.fur),
    sweep([[-s * 0.02, -0.425, -0.02], [-s * 0.045, -0.452, -0.032], [-s * 0.047, -0.482, -0.036]], (t) => 0.0145 - t * 0.004, C.fur, 8, 8),
    // 팔꿈치 털
    sweep([[s * 0.02, -0.25, 0.03], [s * 0.03, -0.275, 0.055], [s * 0.032, -0.31, 0.066]], lockShape(0.018), C.fur, 8, 7),
  ]
  for (const k of [-1.5, -0.5, 0.5, 1.5])
    parts.push(sweep([[k * 0.017, -0.468, 0], [k * 0.02, -0.505, -0.004], [k * 0.02, -0.53 + Math.abs(k) * 0.008, -0.012]], (t) => 0.0135 - t * 0.005, C.fur, 8, 8))
  if (s > 0) parts.push(slab([0.078, -0.07, 0], [0.007, 0.032, 0.028], C.gold), slab([0.085, -0.068, 0], [0.004, 0.018, 0.015], C.blueDeep))
  return parts
}

/** 왼팔의 초록 완장. */
export function armband() {
  const cv = document.createElement('canvas')
  cv.width = 512
  cv.height = 96
  const c = cv.getContext('2d')!
  c.fillStyle = '#23754c'
  c.fillRect(0, 0, 512, 96)
  c.fillStyle = '#eef3ea'
  for (const y of [14, 38, 62]) c.fillRect(0, y, 512, 10)
  c.font = '900 70px "Apple SD Gothic Neo","Hiragino Sans","Noto Sans CJK JP",sans-serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  for (const x of [64, 192, 320, 448]) {
    c.fillStyle = '#23754c'
    c.fillRect(x - 38, 0, 76, 96)
    c.fillStyle = '#eef3ea'
    c.fillText('緑', x, 50)
  }
  const map = new THREE.CanvasTexture(cv)
  map.colorSpace = THREE.SRGBColorSpace
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.076, 0.079, 0.082, 28, 1, true), new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide }))
  m.position.set(-0.013, -0.135, 0)
  return m
}

function leg(s: number) {
  const parts = [
    sweep([[0, 0.02, 0], [0, -0.3, -0.01], [0, -0.45, 0.004], [0, -0.7, 0.012]], (t) => 0.071 - 0.022 * t + Math.sin(clamp01((t - 0.5) / 0.45) * Math.PI) * 0.01, C.fur, 26, 22),
    // 치마 안에 받쳐 입는 검은 반바지
    lathe([[0.074, -0.2], [0.075, -0.1], [0.074, 0], [0.05, 0.05]], 0.98, C.black),
    // 무릎 옆 털
    sweep([[s * 0.045, -0.4, 0.02], [s * 0.066, -0.43, 0.03], [s * 0.07, -0.47, 0.034]], lockShape(0.018), C.fur, 8, 7),
    // 부츠
    lathe([[0.058, -0.79], [0.062, -0.72], [0.066, -0.65], [0.07, -0.61]], 1.05, C.blue),
    lathe([[0.064, -0.628], [0.075, -0.622], [0.076, -0.6], [0.07, -0.588], [0.05, -0.592]], 1.05, C.black),
    blob([0, -0.785, -0.05], [0.062, 0.052, 0.115], (_x, _y, z) => (z < -0.095 ? C.black : C.blue)),
    blob([0, -0.79, 0.03], [0.06, 0.05, 0.055], C.black),
    blob([0, -0.836, -0.045], [0.071, 0.026, 0.135], C.black),
  ]
  for (let i = 0; i < 4; i++) {
    const y = -0.655 - i * 0.03
    const z = -0.066 - i * i * 0.005
    parts.push(sweep([[-0.028, y, z], [0, y - 0.006, z - 0.008], [0.028, y, z]], () => 0.0048, C.black, 6, 5))
  }
  return parts
}

function tail() {
  const path: V3[] = [[0, 0.01, -0.03], [-0.015, -0.03, 0.07], [-0.07, -0.16, 0.16], [-0.19, -0.25, 0.21], [-0.33, -0.2, 0.22], [-0.41, -0.07, 0.2]]
  const R = (t: number) => (0.03 + 0.026 * Math.sin(Math.PI * t ** 1.4 * 0.85)) * Math.sqrt(clamp01((1 - t) * 9))
  const parts = [sweep(path, R, C.fur, 40, 20)]
  const curve = new THREE.CatmullRomCurve3(path.map(v))
  const fr = curve.computeFrenetFrames(40)
  for (let i = 0; i < 14; i++) {
    const j = 14 + Math.floor((i / 14) * 24)
    const a = i * 2.4
    const n = fr.normals[j].clone().multiplyScalar(Math.cos(a)).addScaledVector(fr.binormals[j], Math.sin(a))
    const c = curve.getPointAt(j / 40)
    const at = (o: number, f: number) => c.clone().addScaledVector(n, o).addScaledVector(fr.tangents[j], f).toArray() as V3
    const r = R(j / 40)
    parts.push(sweep([at(r * 0.6, -0.02), at(r * 0.95, 0.03), at(r * 1.2, 0.075)], lockShape(0.02), C.fur, 8, 6))
  }
  return parts
}

// ---------- 치마 ----------

/** 다리를 따라 움직이는 치마. 원점은 골반 높이다. */
export function officerSkirt(mat: THREE.Material, outline: THREE.Material) {
  const LEN = 0.255
  const [geo, line] = finish([
    lathe([[0.165, -LEN], [0.166, -0.2], [0.17, -0.13], [0.173, -0.05], [0.166, 0.01], [0.142, 0.07], [0.128, 0.1]], 0.86,
      (x, y, z) => (y < -0.244 || (y < -0.17 && Math.abs(z) < 0.006 && Math.abs(x) > 0.1) ? C.blueDeep : C.blue), (a, y) => Math.sin(a * 5 + y * 26) * 0.005),
  ])
  const group = new THREE.Group()
  const mesh = new THREE.Mesh(geo, mat)
  mesh.castShadow = true
  group.add(mesh, new THREE.Mesh(line, outline))
  group.children.forEach((m) => (m.frustumCulled = false))
  const both = [geo, line].map((g) => ({ p: g.attributes.position as THREE.BufferAttribute, rest: g.attributes.position.array.slice() }))
  const { smoothstep, lerp, clamp } = THREE.MathUtils
  const update = (l: number, r: number) => {
    l = clamp(l, -0.9, 0.95)
    r = clamp(r, -0.9, 0.95)
    for (const { p, rest } of both) {
      for (let i = 0; i < p.count; i++) {
        const x = rest[i * 3]
        const y = rest[i * 3 + 1]
        const z = rest[i * 3 + 2]
        const own = lerp(l, r, smoothstep(x, -0.08, 0.08))
        // 앞면은 앞으로 나간 다리를, 뒷면은 뒤로 간 다리를 덮는다.
        const front = smoothstep(-z, -0.06, 0.06)
        const reach = lerp(Math.min(l, r), Math.max(l, r), front)
        const a = lerp(own, reach, 0.45) * smoothstep(-y, -0.03, LEN * 0.6)
        p.setXYZ(i, x, y * Math.cos(a) - z * Math.sin(a) * 0.4, y * Math.sin(a) + z * lerp(1, Math.cos(a), 0.5))
      }
      p.needsUpdate = true
    }
  }
  return { group, update }
}

export function officerParts(): Record<PartName, [THREE.BufferGeometry, THREE.BufferGeometry]> {
  return { torso: finish(torso()), head: finish(head()), armL: finish(arm(-1)), armR: finish(arm(1)), legL: finish(leg(-1)), legR: finish(leg(1)), tail: finish(tail()) }
}
