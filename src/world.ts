// 한국 골목 맵, 충돌 상자, 길찾기 격자.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { box, cyl, toon, weld, type Piece } from './rig'
import { buildSchool } from './school'

export interface Box {
  x0: number
  x1: number
  z0: number
  z1: number
  h: number
  nav: boolean // true면 적도 막히고 길찾기에서 빠진다
}

/** 맵 하나가 가진 것 전부. 한 번 만들면 남겨 두고 다시 쓴다. */
export interface World {
  group: THREE.Group
  boxes: Box[]
  floor: Uint8Array<ArrayBuffer>
  blocked: Uint8Array<ArrayBuffer>
  gas: [number, number][] // 가스통 자리
  lamps: THREE.Vector3[]
}
export const MAPS = [
  { key: '', name: '밤골목', desc: '좁은 골목을 뱅뱅 돈다', win: '골목을 되찾았다', sky: 0x232a4d, ground: 0x4a3a44, lamp: 0xffb765 },
  { key: '-school', name: '밤의 학교', desc: '넓은 운동장, 교실, 체육관', win: '학교를 되찾았다', sky: 0x1b2f3d, ground: 0x3f4438, lamp: 0xe6efd0 },
]

export const N = 41
export const MID = 20
// 지금 쓰는 맵. useWorld가 바꿔 끼운다.
let boxes: Box[] = []
let floor = new Uint8Array(N * N)
let blocked = new Uint8Array(N * N)
let lamps: THREE.Vector3[] = []
export const CART: Box = { x0: -1.5, x1: 1.5, z0: -0.8, z1: 0.8, h: 2.3, nav: true }

// ---------- 충돌과 광선 ----------

export interface RayHit {
  t: number
  nx: number
  ny: number
  nz: number
}

export function rayWorld(o: THREE.Vector3, d: THREE.Vector3, max: number): RayHit | null {
  let best: RayHit | null = null
  if (d.y < -1e-5) {
    const t = -o.y / d.y
    if (t >= 0 && t < max) best = { t, nx: 0, ny: 1, nz: 0 }
  }
  for (const b of boxes) {
    let t0 = 0
    let t1 = best ? best.t : max
    let axis = -1
    const lo = [b.x0, 0, b.z0]
    const hi = [b.x1, b.h, b.z1]
    const oo = [o.x, o.y, o.z]
    const dd = [d.x, d.y, d.z]
    let ok = true
    for (let i = 0; i < 3; i++) {
      if (Math.abs(dd[i]) < 1e-8) {
        if (oo[i] < lo[i] || oo[i] > hi[i]) ok = false
        continue
      }
      let a = (lo[i] - oo[i]) / dd[i]
      let c = (hi[i] - oo[i]) / dd[i]
      if (a > c) [a, c] = [c, a]
      if (a > t0) {
        t0 = a
        axis = i
      }
      t1 = Math.min(t1, c)
      if (t0 > t1) ok = false
    }
    if (ok && axis >= 0) {
      const s = -Math.sign(dd[axis])
      best = { t: t0, nx: axis === 0 ? s : 0, ny: axis === 1 ? s : 0, nz: axis === 2 ? s : 0 }
    }
  }
  return best
}

/** 원을 상자 밖으로 밀어낸다. */
export function pushOut(p: THREE.Vector3, r: number, navOnly: boolean) {
  for (const b of boxes) {
    if (navOnly && !b.nav) continue
    if (p.y > b.h) continue
    const cx = Math.max(b.x0, Math.min(p.x, b.x1))
    const cz = Math.max(b.z0, Math.min(p.z, b.z1))
    const dx = p.x - cx
    const dz = p.z - cz
    const d2 = dx * dx + dz * dz
    if (d2 >= r * r) continue
    if (d2 > 1e-9) {
      const d = Math.sqrt(d2)
      p.x = cx + (dx / d) * r
      p.z = cz + (dz / d) * r
    } else {
      const l = p.x - b.x0, R = b.x1 - p.x, n = p.z - b.z0, f = b.z1 - p.z
      const m = Math.min(l, R, n, f)
      if (m === l) p.x = b.x0 - r
      else if (m === R) p.x = b.x1 + r
      else if (m === n) p.z = b.z0 - r
      else p.z = b.z1 + r
    }
  }
}

// ---------- 길찾기 ----------

const toCell = (v: number) => Math.max(0, Math.min(N - 1, Math.round(v / 2) + MID))
const cellAt = (x: number, z: number) => toCell(z) * N + toCell(x)

/** 목표 지점에서 퍼져 나가는 거리 지도. */
export function flowTo(seeds: [number, number][], dist: Int16Array = new Int16Array(N * N)) {
  dist.fill(-1)
  const q: number[] = []
  for (const [x, z] of seeds) {
    const c = cellAt(x, z)
    if (dist[c] < 0) {
      dist[c] = 0
      q.push(c)
    }
  }
  for (let i = 0; i < q.length; i++) {
    const c = q[i]
    const cx = c % N
    for (const n of [cx > 0 ? c - 1 : -1, cx < N - 1 ? c + 1 : -1, c - N, c + N]) {
      if (n < 0 || n >= N * N || blocked[n] || dist[n] >= 0) continue
      dist[n] = dist[c] + 1
      q.push(n)
    }
  }
  return dist
}

/** 거리 지도를 따라 다음에 갈 칸의 중심을 out에 쓴다. */
export function flowNext(dist: Int16Array, x: number, z: number, out: THREE.Vector3) {
  const cx = toCell(x)
  const cz = toCell(z)
  const here = dist[cz * N + cx]
  let best = here < 0 ? 1e9 : here
  let bx = cx
  let bz = cz
  const at = (a: number, b: number) => (a < 0 || b < 0 || a >= N || b >= N ? -1 : dist[b * N + a])
  for (let dz = -1; dz <= 1; dz++)
    for (let dx = -1; dx <= 1; dx++) {
      const d = at(cx + dx, cz + dz)
      if (d < 0 || d >= best) continue
      if (dx && dz && (at(cx + dx, cz) < 0 || at(cx, cz + dz) < 0)) continue
      best = d
      bx = cx + dx
      bz = cz + dz
    }
  out.set((bx - MID) * 2, 0, (bz - MID) * 2)
}

/** 플레이어에게서 걸어서 lo–hi칸 떨어진 바닥 하나를 고른다. ok가 거절하면 다시 뽑는다. */
export function pickCell(dist: Int16Array, lo: number, hi: number, ok: (x: number, z: number) => boolean): [number, number] {
  const cells: number[] = []
  for (let c = 0; c < dist.length; c++) if (dist[c] >= lo && dist[c] <= hi) cells.push(c)
  let at: [number, number] = [0, 0]
  for (let i = 0; i < 14; i++) {
    const c = cells[Math.floor(Math.random() * cells.length)]
    at = [((c % N) - MID) * 2, (Math.floor(c / N) - MID) * 2]
    if (ok(...at)) break
  }
  return at
}
export const flowAt = (dist: Int16Array, x: number, z: number) => dist[cellAt(x, z)]

/** 미니맵에 쓸 골목 그림. 한 칸이 4픽셀이다. */
export function mapImage() {
  const cv = document.createElement('canvas')
  cv.width = cv.height = N * 4
  const c = cv.getContext('2d')!
  for (let i = 0; i < N * N; i++) {
    c.fillStyle = floor[i] ? (blocked[i] ? '#8a5a3c' : '#5c6284') : '#191b30'
    c.fillRect((i % N) * 4, Math.floor(i / N) * 4, 4, 4)
  }
  return cv
}

export function clearPath(ax: number, az: number, bx: number, bz: number) {
  const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.5)
  for (let i = 1; i < n; i++) if (blocked[cellAt(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n)]) return false
  return true
}

export function addBox(b: Box) {
  boxes.push(b)
  if (!b.nav) return
  for (let r = 0; r < N; r++)
    for (let c = 0; c < N; c++) {
      const x = (c - MID) * 2
      const z = (r - MID) * 2
      if (b.x0 < x + 0.7 && b.x1 > x - 0.7 && b.z0 < z + 0.7 && b.z1 > z - 0.7) blocked[r * N + c] = 1
    }
}

// ---------- 맵 생성 ----------

type Rect = [number, number, number, number] // c0, r0, c1, r1

let seed = 7
const rnd = () => {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}

/**
 * 땅을 골목으로 계속 쪼갠다. 모든 건물의 네 면이 골목이라 어디로 뛰어도 막다른 길이 없다.
 * 큰길은 3칸, 보통 골목은 2칸, 샛길은 1칸이다.
 */
function layout(): { blocks: Rect[]; lots: Rect[] } {
  let leaves: Rect[] = []
  const split = (c0: number, r0: number, c1: number, r1: number, depth: number) => {
    const w = c1 - c0 + 1
    const h = r1 - r0 + 1
    const wide = w > h || (w === h && rnd() < 0.5)
    const len = wide ? w : h
    const gap = depth === 0 ? 3 : depth < 3 ? 2 : rnd() < 0.5 ? 1 : 2
    if (len < 4 + gap || (len < 7 && rnd() < 0.3)) {
      leaves.push([c0, r0, c1, r1])
      return
    }
    const room = len - gap - 4
    const k = 2 + Math.round(room * (0.25 + rnd() * 0.5))
    if (wide) {
      split(c0, r0, c0 + k - 1, r1, depth + 1)
      split(c0 + k + gap, r0, c1, r1, depth + 1)
    } else {
      split(c0, r0, c1, r0 + k - 1, depth + 1)
      split(c0, r0 + k + gap, c1, r1, depth + 1)
    }
  }
  split(5, 5, N - 6, N - 6, 0)
  // 가운데 광장(7x7칸)과 겹치는 건물은 겹친 부분만 잘라 낸다.
  const [p0, p1] = [MID - 3, MID + 3]
  leaves = leaves.flatMap(([c0, r0, c1, r1]): Rect[] => {
    if (c1 < p0 || c0 > p1 || r1 < p0 || r0 > p1) return [[c0, r0, c1, r1]]
    const parts: Rect[] = [
      [c0, r0, p0 - 1, r1], [p1 + 1, r0, c1, r1],
      [Math.max(c0, p0), r0, Math.min(c1, p1), p0 - 1], [Math.max(c0, p0), p1 + 1, Math.min(c1, p1), r1],
    ]
    return parts.filter(([a, b, c, d]) => c - a >= 1 && d - b >= 1)
  })
  // 넓은 블록 셋은 빈터로 남긴다.
  const lots = [...leaves].sort((a, b) => (b[2] - b[0] + 1) * (b[3] - b[1] + 1) - (a[2] - a[0] + 1) * (a[3] - a[1] + 1)).filter((_, i) => i % 3 === 1).slice(0, 3)
  const blocks = leaves.filter((l) => !lots.includes(l))
  // 맵 테두리를 두르는 건물
  for (let i = 0; i < N; i += 6) {
    const j = Math.min(N - 1, i + 5)
    blocks.push([i, 0, j, 2], [i, N - 3, j, N - 1])
    if (i > 2 && j < N - 3) blocks.push([0, i, 2, j], [N - 3, i, N - 1, j])
  }
  blocks.push([0, 3, 2, 5], [N - 3, 3, N - 1, 5], [0, 36, 2, 37], [N - 3, 36, N - 1, 37])
  floor.fill(1)
  for (const [c0, r0, c1, r1] of blocks) for (let q = r0; q <= r1; q++) for (let c = c0; c <= c1; c++) floor[q * N + c] = 0
  return { blocks, lots }
}

const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)]

export function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, repeat = false) {
  const cv = document.createElement('canvas')
  cv.width = w
  cv.height = h
  draw(cv.getContext('2d')!)
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 4
  return t
}

const FONT = '"Apple SD Gothic Neo","Malgun Gothic",sans-serif'

export function sign(text: string, bg: string, fg: string, vertical = false) {
  const [w, h] = vertical ? [64, 256] : [256, 64]
  const tex = canvasTex(w, h, (c) => {
    c.fillStyle = bg
    c.fillRect(0, 0, w, h)
    c.strokeStyle = fg
    c.lineWidth = 3
    c.strokeRect(4, 4, w - 8, h - 8)
    c.fillStyle = fg
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.font = `900 ${vertical ? 42 : 40}px ${FONT}`
    if (vertical) [...text].forEach((ch, i) => c.fillText(ch, w / 2, (h / text.length) * (i + 0.5)))
    else c.fillText(text, w / 2, h / 2 + 3, w - 20)
  })
  return new THREE.MeshBasicMaterial({ map: tex, color: 0xdddddd })
}

/** 여러 맵이 함께 쓰는 조명. 맵을 바꿔도 조명 수가 같아야 셰이더를 다시 만들지 않는다. */
export function buildLights(scene: THREE.Scene) {
  const cartLight = new THREE.PointLight(0xffc27a, 45, 13, 1.6)
  cartLight.position.set(0, 2.9, 0)
  scene.add(cartLight)
  // 진짜 조명은 4개만 두고, 플레이어와 가까운 가로등으로 옮겨 다니게 한다.
  const pool = [0, 1, 2, 3].map(() => {
    const light = new THREE.PointLight(0xffb765, 0, 16, 1.7)
    scene.add(light)
    return { light, lamp: -1 }
  })
  const updateLamps = (p: THREE.Vector3, dt: number, power: number) => {
    const near = lamps.map((l, i) => [i, (l.x - p.x) ** 2 + (l.z - p.z) ** 2]).sort((a, b) => a[1] - b[1]).slice(0, 4).map((a) => a[0])
    for (const s of pool) {
      const keep = near.includes(s.lamp)
      s.light.intensity = THREE.MathUtils.damp(s.light.intensity, keep ? 60 * power : 0, keep ? 4 : 9, dt)
      if (keep || s.light.intensity > 1.5) continue
      const free = near.find((i) => !pool.some((o) => o.lamp === i))
      if (free === undefined) continue
      s.lamp = free
      s.light.position.copy(lamps[free])
    }
  }
  const resetLamps = (color: number) => {
    for (const s of pool) {
      s.lamp = -1
      s.light.intensity = 0
      s.light.color.set(color)
    }
  }
  return { cartLight, updateLamps, resetLamps }
}

const made: World[] = []
/** i번 맵으로 바꾼다. 처음 쓰는 맵은 이때 만든다. */
export function useWorld(i: number, scene: THREE.Scene): World {
  for (const w of made) if (w) w.group.visible = false
  const fresh = !made[i]
  const w = (made[i] ??= { group: new THREE.Group(), boxes: [], floor: new Uint8Array(N * N), blocked: new Uint8Array(N * N), gas: [], lamps: [] })
  ;({ boxes, floor, blocked, lamps } = w)
  if (fresh) {
    scene.add(w.group)
    i ? buildSchool(w) : buildAlley(w)
  }
  w.group.visible = true
  return w
}

type Add = (w: number, h: number, d: number, c: number, x: number, y: number, z: number, ry?: number) => void
/** 맵 한가운데의 포장마차 */
export function buildCart(scene: THREE.Group, solid: Piece[], glow: Piece[], add: Add) {
  for (const [x, z] of [[3.2, 1.8], [-3.1, 2], [2.6, 2.9], [-3.4, -1.6]]) {
    add(0.42, 0.06, 0.42, 0x2f6fd0, x, 0.42, z)
    for (const a of [-0.17, 0.17]) for (const b of [-0.17, 0.17]) add(0.05, 0.42, 0.05, 0x2f6fd0, x + a, 0.21, z + b)
  }

  // 광장 한가운데의 포장마차
  boxes.push(CART)
  for (const x of [-2, 0, 2]) blocked[cellAt(x, 0)] = 1
  add(3, 0.85, 1.5, 0xd8402f, 0, 0.55, 0)
  add(3.1, 0.08, 1.7, 0xd5d9de, 0, 1.02, 0)
  for (const x of [-1.4, 1.4]) for (const z of [-0.7, 0.7]) add(0.06, 1.3, 0.06, 0xb0b5bd, x, 1.65, z)
  for (let i = 0; i < 8; i++) add(0.43, 0.08, 2.1, i % 2 ? 0xf5f0e6 : 0xe2452f, -1.5 + i * 0.43, 2.35, 0)
  for (let i = 0; i < 8; i++) {
    add(0.43, 0.24, 0.05, i % 2 ? 0xf5f0e6 : 0xe2452f, -1.5 + i * 0.43, 2.2, 1.05)
    add(0.43, 0.24, 0.05, i % 2 ? 0xf5f0e6 : 0xe2452f, -1.5 + i * 0.43, 2.2, -1.05)
  }
  add(0.9, 0.12, 0.7, 0x8f959e, -0.8, 1.12, 0)
  add(0.8, 0.05, 0.6, 0xe0391e, -0.8, 1.18, 0) // 떡볶이
  for (let i = 0; i < 7; i++) add(0.24, 0.07, 0.08, 0xffd9b8, -1.05 + (i % 4) * 0.17, 1.22, -0.18 + Math.floor(i / 4) * 0.28, i)
  add(0.7, 0.18, 0.7, 0x8f959e, 0.5, 1.13, 0)
  for (let i = 0; i < 5; i++) {
    add(0.02, 0.5, 0.02, 0xd9b27a, 0.28 + i * 0.11, 1.4, 0.1)
    add(0.08, 0.2, 0.04, 0xe8b878, 0.28 + i * 0.11, 1.32, 0.1)
  }
  for (const x of [-1, 1]) for (const z of [-0.75, 0.75]) solid.push({ g: cyl(0.22, 0.22, 0.08, 9), c: 0x222226, p: [x, 0.22, z], r: [Math.PI / 2, 0, 0] })
  for (const x of [-0.9, 0, 0.9]) glow.push({ g: box(0.14, 0.2, 0.14), c: 0xffe9b0, p: [x, 2.1, 0] })
  for (const side of [1, -1]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.48), sign('떡볶이 오뎅', '#fff3d0', '#c42a1a'))
    m.position.set(0, 0.6, side * 0.77)
    m.rotation.y = side > 0 ? 0 : Math.PI
    scene.add(m)
  }
}

function buildAlley({ group: scene, gas, lamps }: World) {
  seed = 7
  const solid: Piece[] = []
  const glow: Piece[] = []
  const wallGeos: THREE.BufferGeometry[] = []
  const add = (w: number, h: number, d: number, c: number, x: number, y: number, z: number, ry = 0) =>
    solid.push({ g: box(w, h, d), c, p: [x, y, z], r: [0, ry, 0] })

  // 바닥
  const asphalt = canvasTex(256, 256, (c) => {
    c.fillStyle = '#62636c'
    c.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 2600; i++) {
      c.fillStyle = `rgba(${rnd() < 0.5 ? '20,20,30' : '170,170,185'},${rnd() * 0.22})`
      c.fillRect(rnd() * 256, rnd() * 256, 2, 2)
    }
    c.strokeStyle = 'rgba(25,25,35,.6)'
    c.lineWidth = 1.5
    for (let i = 0; i < 4; i++) {
      c.beginPath()
      let x = rnd() * 256
      let y = rnd() * 256
      c.moveTo(x, y)
      for (let j = 0; j < 7; j++) c.lineTo((x += (rnd() - 0.5) * 60), (y += (rnd() - 0.5) * 60))
      c.stroke()
    }
  }, true)
  asphalt.repeat.set(15, 15)
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), new THREE.MeshLambertMaterial({ map: asphalt }))
  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  scene.add(ground)

  // 건물
  const brick = canvasTex(128, 128, (c) => {
    c.fillStyle = '#8f8a86'
    c.fillRect(0, 0, 128, 128)
    for (let r = 0; r < 8; r++)
      for (let k = -1; k < 4; k++) {
        const v = 200 + Math.floor(rnd() * 55)
        c.fillStyle = `rgb(${v},${v},${v})`
        c.fillRect(k * 32 + (r % 2) * 16 + 1, r * 16 + 1, 30, 14)
      }
  }, true)
  const WALLS = [0xb0573f, 0xa34a38, 0xc07a55, 0xb9aa92, 0x9c5a48, 0xcdbfa6]
  const { blocks, lots } = layout()
  const isFloor = (x: number, z: number) => {
    const c = Math.round(x / 2) + MID
    const q = Math.round(z / 2) + MID
    return c >= 0 && q >= 0 && c < N && q < N && floor[q * N + c] === 1
  }

  const shops = [
    ['골목슈퍼', '#1c7a3d', '#fff3c4'], ['또와분식', '#d3372e', '#ffe9a8'], ['하얀세탁', '#2458b8', '#ffffff'],
    ['미소미용실', '#c23a7c', '#fff0f6'], ['행운부동산', '#e0a81c', '#3a1c08'], ['대박노래방', '#5a2bb0', '#7dfbe0'],
    ['왕갈비탕', '#8a1f1f', '#ffe08a'], ['우리철물', '#30343f', '#ffd34a'],
    ['달빛만화방', '#1f2a6b', '#ffe27a'], ['동네약국', '#ffffff', '#1c8a4a'], ['엄마손김밥', '#f08a1c', '#fff8e0'], ['번개수선', '#4a4f5c', '#ffffff'],
    ['별별오락실', '#c0206a', '#fff36a'], ['옛날통닭', '#f2c21a', '#a01c1c'], ['호호분식', '#e8502a', '#ffffff'], ['새벽인쇄', '#176a7a', '#ffffff'],
  ]
  const signMats = shops.map(([name, bg, fg]) => sign(name, bg, fg))
  let shopI = 0

  const face = (x: number, z: number, nx: number, nz: number, h: number) => {
    // 벽면 한 칸(폭 2m)을 꾸민다. (nx, nz)는 벽 바깥 방향이다.
    const ry = nx ? Math.PI / 2 : 0
    const at = (off: number, out: number): [number, number] => [x + nx * out + (nx ? 0 : off), z + nz * out + (nx ? off : 0)]
    const put = (w: number, hh: number, d: number, c: number, off: number, y: number, out: number, list = solid) => {
      const [px, pz] = at(off, out)
      list.push({ g: box(w, hh, d), c, p: [px, y, pz], r: [0, ry, 0] })
    }
    for (let y = 4.3; y < h - 1; y += 2.8) {
      if (rnd() < 0.2) continue
      const lit = rnd() < 0.38
      put(1.3, 1.15, 0.08, 0xd9d9d9, 0, y, 0.03)
      put(1.14, 1, 0.08, lit ? pick([0xffd98a, 0xffe9b8, 0xbfe3ff]) : 0x1d2536, 0, y, 0.06, lit ? glow : solid)
      put(0.05, 1, 0.05, 0xd9d9d9, 0, y, 0.1)
      if (rnd() < 0.5) for (let i = -2; i <= 2; i++) put(0.03, 1.1, 0.03, 0x8a8f9c, i * 0.26, y, 0.2)
      if (rnd() < 0.35) {
        put(0.8, 0.6, 0.34, 0xe2e2dc, 0.1, y - 1.1, 0.2)
        put(0.42, 0.42, 0.04, 0x55585f, 0, y - 1.1, 0.38)
      }
    }
    if (rnd() < 0.3) put(0.06, h - 0.6, 0.06, 0xd8b23a, 0.9, h / 2, 0.06) // 가스 배관
    const r = rnd()
    if (shopI < 34 && r < 0.2) {
      const mat = signMats[shopI++ % shops.length]
      put(1.8, 2.1, 0.08, shopI % 2 ? 0x9aa3ad : 0x5f7f92, 0, 1.05, 0.03)
      for (let i = 0; i < 6; i++) put(1.8, 0.03, 0.04, 0x6c747e, 0, 0.3 + i * 0.33, 0.08)
      for (let i = 0; i < 6; i++) put(0.32, 0.05, 0.8, i % 2 ? 0xf2f2f2 : 0xd3423a, -0.8 + i * 0.32, 2.3, 0.4)
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.6), mat)
      const [px, pz] = at(0, 0.16)
      m.position.set(px, 2.85, pz)
      m.rotation.y = Math.atan2(nx, nz)
      scene.add(m)
      put(2.2, 0.7, 0.12, 0x22242c, 0, 2.85, 0.06)
    } else if (r < 0.45) {
      put(1.2, 2.1, 0.1, 0x2d7a54, 0, 1.05, 0.03) // 초록 대문
      put(0.05, 2, 0.06, 0x1c5237, 0, 1.05, 0.08)
      put(1.5, 0.12, 0.5, 0x8d8d8d, 0, 2.3, 0.2)
    } else if (r < 0.7) {
      put(1.1, 0.7, 0.08, 0x1d2536, 0, 1.6, 0.04)
      for (let i = -2; i <= 2; i++) put(0.03, 0.8, 0.03, 0xaab0bc, i * 0.24, 1.6, 0.12)
    } else if (r < 0.85) {
      put(0.45, 0.4, 0.4, 0x2f3a34, -0.5, 0.2, 0.35) // 쓰레기봉투와 상자
      put(0.55, 0.45, 0.45, 0xb98d57, 0.2, 0.22, 0.35)
    }
  }

  for (const [c0, r0, c1, r1] of blocks) {
    const x0 = (c0 - MID) * 2 - 1
    const x1 = (c1 - MID) * 2 + 1
    const z0 = (r0 - MID) * 2 - 1
    const z1 = (r1 - MID) * 2 + 1
    const w = x1 - x0
    const d = z1 - z0
    const h = 6 + Math.floor(rnd() * 3) * 2
    const cx = (x0 + x1) / 2
    const cz = (z0 + z1) / 2
    addBox({ x0, x1, z0, z1, h: 40, nav: true })
    const g = box(w, h, d)
    const uv = g.attributes.uv
    const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]
    const col = new THREE.Color(pick(WALLS))
    const ca = new Float32Array(24 * 3)
    for (let i = 0; i < 24; i++) {
      const [a, b] = dims[Math.floor(i / 4)]
      uv.setXY(i, (uv.getX(i) * a) / 2, (uv.getY(i) * b) / 2)
      col.toArray(ca, i * 3)
    }
    g.setAttribute('color', new THREE.BufferAttribute(ca, 3))
    g.translate(cx, h / 2, cz)
    wallGeos.push(g)
    // 초록 방수 옥상, 난간, 물탱크
    add(w - 0.3, 0.1, d - 0.3, 0x3f8f63, cx, h + 0.03, cz)
    add(w + 0.2, 0.5, 0.2, 0xc9c2b4, cx, h + 0.1, z0)
    add(w + 0.2, 0.5, 0.2, 0xc9c2b4, cx, h + 0.1, z1)
    add(0.2, 0.5, d + 0.2, 0xc9c2b4, x0, h + 0.1, cz)
    add(0.2, 0.5, d + 0.2, 0xc9c2b4, x1, h + 0.1, cz)
    solid.push({ g: cyl(0.8, 0.8, 1.3, 9), c: pick([0x2f6fc0, 0xe0b92e]), p: [cx, h + 0.9, cz] })
    for (let x = x0 + 1; x < x1; x += 2) {
      if (isFloor(x, z0 - 1)) face(x, z0, 0, -1, h)
      if (isFloor(x, z1 + 1)) face(x, z1, 0, 1, h)
    }
    for (let z = z0 + 1; z < z1; z += 2) {
      if (isFloor(x0 - 1, z)) face(x0, z, -1, 0, h)
      if (isFloor(x1 + 1, z)) face(x1, z, 1, 0, h)
    }
  }

  const walls = new THREE.Mesh(mergeGeometries(wallGeos), new THREE.MeshLambertMaterial({ map: brick, vertexColors: true }))
  walls.castShadow = walls.receiveShadow = true
  scene.add(walls)

  // 전봇대, 전선, 가로등. 건물 모서리 가운데 여유가 있는 곳에 세운다.
  const poles: [number, number][] = []
  const poleDirs: [number, number][] = []
  for (const [c0, r0, c1, r1] of blocks)
    for (const [c, q, dx, dz] of [[c0, r0, -1, -1], [c1, r0, 1, -1], [c0, r1, -1, 1], [c1, r1, 1, 1]]) {
      const x = (c - MID) * 2 + dx * 1.32
      const z = (q - MID) * 2 + dz * 1.32
      const cx = (c - MID) * 2
      const cz = (q - MID) * 2
      if (!isFloor(cx + dx * 2, cz + dz * 2) || !isFloor(cx + dx * 4, cz) || !isFloor(cx, cz + dz * 4) || !isFloor(cx + dx * 2, cz) || !isFloor(cx, cz + dz * 2)) continue
      if (poles.some(([a, b]) => Math.hypot(a - x, b - z) < 9)) continue
      poles.push([x, z])
      poleDirs.push([dx, dz])
    }
  const wire: number[] = []
  for (const [i, [x, z]] of poles.entries()) {
    solid.push({ g: cyl(0.13, 0.18, 8.4, 8), c: 0x9b978f, p: [x, 4.2, z] })
    add(0.4, 0.35, 0.37, 0xe0d24a, x, 1.2, z)
    add(1.8, 0.1, 0.1, 0x6f6a62, x, 7.6, z)
    add(0.1, 0.1, 1.8, 0x6f6a62, x, 7.2, z)
    solid.push({ g: cyl(0.26, 0.26, 0.75, 8), c: 0x8b9199, p: [x + 0.4, 6.4, z] })
    addBox({ x0: x - 0.18, x1: x + 0.18, z0: z - 0.18, z1: z + 0.18, h: 8.4, nav: false })
    const lx = x + poleDirs[i][0] * 1.1
    const lz = z + poleDirs[i][1] * 1.1
    solid.push({ g: box(0.08, 0.08, 1.56), c: 0x555a63, p: [(x + lx) / 2, 5.3, (z + lz) / 2], r: [0, Math.atan2(lx - x, lz - z), 0] })
    glow.push({ g: box(0.5, 0.12, 0.5), c: 0xffe2a0, p: [lx, 5.22, lz] })
    lamps.push(new THREE.Vector3(lx, 4.9, lz))
  }
  const sag = (a: [number, number], b: [number, number], drop: number, y: number) => {
    for (let i = 0; i < 10; i++)
      for (const t of [i / 10, (i + 1) / 10])
        wire.push(a[0] + (b[0] - a[0]) * t, y - Math.sin(t * Math.PI) * drop, a[1] + (b[1] - a[1]) * t)
  }
  poles.forEach((a, i) => {
    const near = poles.filter((b, j) => j > i && Math.hypot(a[0] - b[0], a[1] - b[1]) < 24 && clearPath(a[0], a[1], b[0], b[1]))
    near.slice(0, 3).forEach((b) => {
      for (let k = 0; k < 4; k++) sag(a, b, 0.5 + k * 0.28, 7.6 - k * 0.2)
    })
  })
  const wg = new THREE.BufferGeometry()
  wg.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3))
  scene.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x0c0c14 })))

  // 파란 1톤 트럭
  const truck = (x: number, z: number, flip: number) => {
    const p = (w: number, h: number, d: number, c: number, y: number, dz: number, dx = 0) => add(w, h, d, c, x + dx, y, z + dz * flip)
    p(1.6, 1.25, 1.3, 0x2f62b5, 1.2, -1.55)
    p(1.45, 0.5, 0.06, 0x1a2434, 1.5, -2.21)
    p(1.64, 0.42, 0.7, 0x1a2434, 1.5, -1.6)
    p(1.6, 0.15, 3, 0x37507a, 0.75, 0.6)
    p(1.6, 0.35, 0.06, 0x2f62b5, 1, 2.1)
    p(0.06, 0.35, 3, 0x2f62b5, 1, 0.6, 0.77)
    p(0.06, 0.35, 3, 0x2f62b5, 1, 0.6, -0.77)
    p(1, 0.6, 1.1, 0xb98d57, 1.1, 0.9)
    for (const wx of [-0.7, 0.7]) for (const wz of [-1.5, 1.3]) p(0.22, 0.6, 0.6, 0x16161a, 0.3, wz, wx)
    addBox({ x0: x - 0.85, x1: x + 0.85, z0: z - 2.25, z1: z + 2.25, h: 1.9, nav: true })
  }
  // 빈터에는 트럭을 세워 둔다. 트럭 둘레로도 돌 수 있다.
  lots.forEach(([c0, r0, c1, r1], i) => truck(((c0 + c1) / 2 - MID) * 2, ((r0 + r1) / 2 - MID) * 2, i % 2 ? 1 : -1))

  // 오토바이, 자판기, 가스통, 라바콘. 폭이 2칸이 넘는 골목의 벽 쪽에만 놓는다.
  const prop = (x: number, z: number, w: number, d: number, h: number) =>
    addBox({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, h, nav: false })
  const placed: [number, number][] = [...poles]
  let kind = 0
  for (let tries = 0; tries < 900 && placed.length < poles.length + 60; tries++) {
    const c = 3 + Math.floor(rnd() * (N - 6))
    const q = 3 + Math.floor(rnd() * (N - 6))
    const [dx, dz] = pick([[1, 0], [-1, 0], [0, 1], [0, -1]])
    const cx = (c - MID) * 2
    const cz = (q - MID) * 2
    if (!isFloor(cx, cz) || isFloor(cx + dx * 2, cz + dz * 2) || !isFloor(cx - dx * 2, cz - dz * 2)) continue
    const x = cx + dx * 0.55
    const z = cz + dz * 0.55
    if (placed.some(([a, b]) => Math.hypot(a - x, b - z) < 4.5)) continue
    placed.push([x, z])
    const k = kind++ % 5
    if (k === 0 && dx) {
      add(0.3, 0.35, 1.2, 0xc8342e, x, 0.6, z)
      add(0.4, 0.5, 0.45, 0xf0f0f0, x, 1.05, z + 0.4)
      add(0.3, 0.6, 0.12, 0xc8342e, x, 0.8, z - 0.55)
      add(0.7, 0.05, 0.05, 0x222222, x, 1.15, z - 0.5)
      for (const o of [-0.6, 0.55]) solid.push({ g: cyl(0.26, 0.26, 0.12, 10), c: 0x18181c, p: [x, 0.26, z + o], r: [0, 0, Math.PI / 2] })
      prop(x, z, 0.5, 1.6, 1.2)
    } else if (k === 1) {
      const [w, d] = dx ? [0.75, 0.95] : [0.95, 0.75]
      add(w, 1.9, d, kind % 2 ? 0xc7352f : 0x2f62b5, x, 0.95, z)
      glow.push({ g: box(dx ? 0.06 : 0.8, 0.8, dx ? 0.8 : 0.06), c: 0xd8f2ff, p: [x - dx * 0.37, 1.35, z - dz * 0.37] })
      prop(x, z, w, d, 1.9)
    } else if (k === 2 || k === 4) gas.push([x, z])
    else
      solid.push(
        { g: cyl(0.05, 0.2, 0.6, 8), c: 0xf0602a, p: [x, 0.33, z] },
        { g: cyl(0.1, 0.14, 0.13, 8), c: 0xf5f5f5, p: [x, 0.38, z] },
        { g: box(0.45, 0.05, 0.45), c: 0xf0602a, p: [x, 0.03, z] },
      )
  }
  buildCart(scene, solid, glow, add)

  // 바닥 표시선
  const paint: Piece[] = []
  // 광장 테두리 선과 골목 곳곳의 맨홀
  for (const s of [-1, 1]) {
    paint.push({ g: box(13, 0.012, 0.1), c: 0xd8b23a, p: [0, 0.006, s * 6.5] })
    paint.push({ g: box(0.1, 0.012, 13), c: 0xd8b23a, p: [s * 6.5, 0.006, 0] })
  }
  for (let i = 0; i < 200; i++) {
    const x = (Math.floor(rnd() * N) - MID) * 2
    const z = (Math.floor(rnd() * N) - MID) * 2
    if (rnd() < 0.12 && isFloor(x, z)) paint.push({ g: cyl(0.42, 0.42, 0.014, 14), c: 0x3d3f47, p: [x, 0.007, z] })
  }

  const solidMesh = new THREE.Mesh(weld(solid), toon())
  solidMesh.castShadow = solidMesh.receiveShadow = true
  const paintMesh = new THREE.Mesh(weld(paint), new THREE.MeshLambertMaterial({ vertexColors: true }))
  paintMesh.receiveShadow = true
  scene.add(solidMesh, paintMesh, new THREE.Mesh(weld(glow), new THREE.MeshBasicMaterial({ vertexColors: true })))
}
