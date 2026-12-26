// 매끈한 캐릭터를 만드는 공용 도형: 거리 함수 곡면, 굵기가 변하는 관, 회전체, 공.
import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { outlineOf } from './rig'

export type V3 = [number, number, number]
export type Paint = number | ((x: number, y: number, z: number) => number)
export const v = (p: V3) => new THREE.Vector3(...p)
export const clamp01 = (t: number) => Math.max(0, Math.min(1, t))

export function paint(g: THREE.BufferGeometry, c: Paint) {
  const p = g.attributes.position
  const col = new THREE.Color()
  const a = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) {
    col.set(typeof c === 'number' ? c : c(p.getX(i), p.getY(i), p.getZ(i)))
    col.toArray(a, i * 3)
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3))
  g.deleteAttribute('uv')
  return g
}

// ---------- 거리 함수로 만든 곡면 ----------

export type Sdf = (x: number, y: number, z: number) => number

export const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k
  return Math.min(a, b) - h * h * k * 0.25
}
export const ellipsoid = (x: number, y: number, z: number, c: V3, r: V3) => {
  const a = x - c[0], b = y - c[1], d = z - c[2]
  const k0 = Math.hypot(a / r[0], b / r[1], d / r[2])
  const k1 = Math.hypot(a / r[0] ** 2, b / r[1] ** 2, d / r[2] ** 2)
  return k1 < 1e-9 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1
}
export const taper = (x: number, y: number, z: number, a: V3, b: V3, ra: number, rb: number) => {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const t = clamp01(((x - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2))
  return Math.hypot(x - a[0] - d[0] * t, y - a[1] - d[1] * t, z - a[2] - d[2] * t) - (ra + (rb - ra) * t)
}

/** 거리 함수의 표면을 삼각형으로 바꾼다(naive surface nets). */
export function surface(f: Sdf, lo: V3, hi: V3, h: number) {
  const n = lo.map((l, i) => Math.ceil((hi[i] - l) / h) + 1)
  const step = [1, n[0], n[0] * n[1]]
  const val = new Float32Array(n[0] * n[1] * n[2])
  for (let k = 0, i = 0; k < n[2]; k++)
    for (let j = 0; j < n[1]; j++) for (let q = 0; q < n[0]; q++, i++) val[i] = f(lo[0] + q * h, lo[1] + j * h, lo[2] + k * h)
  const id = new Int32Array(val.length).fill(-1)
  const pos: number[] = []
  const idx: number[] = []
  for (let k = 0; k < n[2] - 1; k++)
    for (let j = 0; j < n[1] - 1; j++)
      for (let q = 0; q < n[0] - 1; q++) {
        const i = q + j * step[1] + k * step[2]
        const s = [0, 0, 0]
        let cnt = 0
        for (let c = 0; c < 8; c++)
          for (let a = 0; a < 3; a++) {
            if (c & (1 << a)) continue
            const at = i + (c & 1) + (c & 2 ? step[1] : 0) + (c & 4 ? step[2] : 0)
            const v0 = val[at]
            const v1 = val[at + step[a]]
            if (v0 < 0 === v1 < 0) continue
            const t = v0 / (v0 - v1)
            for (let b = 0; b < 3; b++) s[b] += (c & (1 << b) ? 1 : 0) + (b === a ? t : 0)
            cnt++
          }
        if (!cnt) continue
        id[i] = pos.length / 3
        pos.push(lo[0] + (q + s[0] / cnt) * h, lo[1] + (j + s[1] / cnt) * h, lo[2] + (k + s[2] / cnt) * h)
        const c = [q, j, k]
        for (let a = 0; a < 3; a++) {
          const b = (a + 1) % 3
          const d = (a + 2) % 3
          if (!c[b] || !c[d] || val[i] < 0 === val[i + step[a]] < 0) continue
          const w = [id[i - step[b] - step[d]], id[i - step[d]], id[i], id[i - step[b]]]
          if (val[i] >= 0) w.reverse()
          idx.push(w[0], w[1], w[2], w[0], w[2], w[3])
        }
      }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

// ---------- 굵기가 변하는 관, 회전체, 공 ----------

/** pts를 지나는 관. radius(t)는 굵기, color(t, 각도)는 색이다. */
export function sweep(pts: V3[], radius: (t: number) => number, color: number | ((t: number, a: number) => number), seg = 14, sides = 10) {
  const curve = new THREE.CatmullRomCurve3(pts.map(v))
  const g = new THREE.TubeGeometry(curve, seg, 1, sides)
  const p = g.attributes.position
  const cols = new Float32Array(p.count * 3)
  const col = new THREE.Color()
  const c = new THREE.Vector3()
  const q = new THREE.Vector3()
  for (let j = 0; j <= seg; j++) {
    curve.getPointAt(j / seg, c)
    const r = Math.max(0.0005, radius(j / seg))
    for (let i = 0; i <= sides; i++) {
      const at = j * (sides + 1) + i
      q.fromBufferAttribute(p, at).sub(c).multiplyScalar(r).add(c)
      p.setXYZ(at, q.x, q.y, q.z)
      col.set(typeof color === 'number' ? color : color(j / seg, ((i % sides) / sides) * Math.PI * 2)).toArray(cols, at * 3)
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3))
  g.deleteAttribute('uv')
  return g
}

/** [반지름, 높이] 목록을 돌려 만든 몸통. */
export function lathe(profile: [number, number][], flat: number, c: Paint, bump: (a: number, y: number) => number = () => 0) {
  const pts = new THREE.SplineCurve(profile.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(36)
  let g: THREE.BufferGeometry = new THREE.LatheGeometry(pts, 56)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    const s = 1 + bump(Math.atan2(z, x), y)
    p.setXYZ(i, x * s, y, z * s * flat)
  }
  g.deleteAttribute('uv')
  g.deleteAttribute('normal')
  g = mergeVertices(g, 1e-4)
  g.computeVertexNormals()
  return paint(g, c)
}

export const blob = (p: V3, r: V3, c: Paint, rot: V3 = [0, 0, 0]) => {
  const g = new THREE.SphereGeometry(1, 20, 14)
  g.scale(...r)
  g.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)))
  g.translate(...p)
  return paint(g, c)
}

export const lockShape = (r: number) => (t: number) => r * Math.max(0, Math.sin(Math.PI * Math.min(1, 0.25 + t * 0.75))) ** 0.8
export const zig = (a: number, n: number) => Math.abs((((a / (Math.PI * 2)) * n) % 1) - 0.5) * 2
export const rib = (a: number, c0: number, c1: number) => (Math.sin(a * 28) > 0 ? c0 : c1)

type Pair = [THREE.BufferGeometry, THREE.BufferGeometry]
/** 조각을 합치고 외곽선 메시를 같이 만든다. */
export const finish = (list: THREE.BufferGeometry[], line = 0.0065): Pair => {
  const g = mergeGeometries(list)
  return [g, outlineOf(g, line)]
}
