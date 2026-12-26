// 퍼리 캐릭터를 기본 도형으로 조립한다. 부위마다 메시 하나로 합쳐서 드로우콜을 줄인다.
import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'

export type Zombie = 'raccoon' | 'cat' | 'rabbit' | 'bear'

interface Look {
  fur: number
  belly: number
  dark: number
  top: number
  stripe: number
  pants: number
  eye: number
  ears: 'point' | 'round' | 'long'
  tail: 'bushy' | 'thin' | 'stub'
}

const LOOKS: Record<Zombie, Look> = {
  raccoon: { fur: 0x5f7d45, belly: 0x82935c, dark: 0x333a2c, top: 0x3f5a48, stripe: 0x9a9a84, pants: 0x35463c, eye: 0xffe14a, ears: 'round', tail: 'bushy' },
  cat: { fur: 0x455c4a, belly: 0x6d8064, dark: 0x28302b, top: 0x7a2f33, stripe: 0x9a8f80, pants: 0x4a2a2e, eye: 0xff4a2a, ears: 'point', tail: 'thin' },
  rabbit: { fur: 0x7d9458, belly: 0x98a56c, dark: 0x6b5a4c, top: 0x5b4470, stripe: 0x9d95a0, pants: 0x3a3148, eye: 0x9dff4a, ears: 'long', tail: 'stub' },
  bear: { fur: 0x4a5a30, belly: 0x707a48, dark: 0x2f3322, top: 0x2c2d33, stripe: 0x8f7a3a, pants: 0x26272c, eye: 0xff5a1a, ears: 'round', tail: 'stub' },
}

const ramp = new THREE.DataTexture(new Uint8Array([90, 175, 255]), 3, 1, THREE.RedFormat)
ramp.minFilter = ramp.magFilter = THREE.NearestFilter
ramp.needsUpdate = true

export const toon = () => new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: ramp })

type V3 = [number, number, number]
export interface Piece {
  g: THREE.BufferGeometry
  c: number
  p?: V3
  r?: V3
  s?: V3
}

export const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d)
export const ball = (r: number) => new THREE.IcosahedronGeometry(r, 1)
export const cyl = (a: number, b: number, h: number, n = 7) => new THREE.CylinderGeometry(a, b, h, n)
export const cone = (r: number, h: number, n = 4) => new THREE.ConeGeometry(r, h, n)

/** 조각들을 색이 칠해진 플랫 셰이딩 메시 하나로 합친다. */
export function weld(pieces: Piece[]): THREE.BufferGeometry {
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const e = new THREE.Euler()
  const col = new THREE.Color()
  return mergeGeometries(
    pieces.map(({ g, c, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1] }) => {
      const geo = g.index ? g.toNonIndexed() : g.clone()
      geo.deleteAttribute('uv')
      m.compose(new THREE.Vector3(...p), q.setFromEuler(e.set(...r)), new THREE.Vector3(...s))
      geo.applyMatrix4(m)
      geo.computeVertexNormals()
      const n = geo.attributes.position.count
      const a = new Float32Array(n * 3)
      col.set(c)
      for (let i = 0; i < n; i++) col.toArray(a, i * 3)
      geo.setAttribute('color', new THREE.BufferAttribute(a, 3))
      return geo
    }),
  )
}

export const outlineMat = new THREE.MeshBasicMaterial({ color: 0x0d0a12, side: THREE.BackSide })

export function outlineOf(geo: THREE.BufferGeometry, w: number) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', geo.attributes.position.clone())
  if (geo.index) g.setIndex(geo.index.clone())
  const o = mergeVertices(g, 1e-3)
  o.computeVertexNormals()
  const p = o.attributes.position
  const n = o.attributes.normal
  for (let i = 0; i < p.count; i++)
    p.setXYZ(i, p.getX(i) + n.getX(i) * w, p.getY(i) + n.getY(i) * w, p.getZ(i) + n.getZ(i) * w)
  return o
}

export type PartName = 'torso' | 'head' | 'armL' | 'armR' | 'legL' | 'legR' | 'tail'

function buildParts(sp: Zombie): Record<PartName, Piece[]> {
  const L = LOOKS[sp]
  const bulk = sp === 'bear' ? 1.25 : 1
  const GORE = 0x470b12
  const BONE = 0xb8aa84
  const head: Piece[] = [
    { g: ball(0.27), c: L.fur, p: [0, 0.2, 0], s: [1.08, 0.95, 1] },
    { g: ball(0.14), c: L.belly, p: [0, 0.11, -0.24], s: [1, 0.72, 1.05] },
    { g: ball(0.045), c: 0x17100f, p: [0, 0.16, -0.38] },
    { g: ball(0.13), c: L.belly, p: [0.16, 0.1, -0.1], s: [0.8, 0.8, 1] },
    { g: ball(0.13), c: L.belly, p: [-0.16, 0.1, -0.1], s: [0.8, 0.8, 1] },
  ]
  if (sp === 'raccoon') head.push({ g: box(0.46, 0.12, 0.1), c: L.dark, p: [0, 0.24, -0.21] })
  // 벌어진 턱과 이빨, 드러난 두개골
  head.push(
    { g: box(0.2, 0.1, 0.12), c: 0x2a0a10, p: [0, 0.0, -0.27] },
    { g: box(0.22, 0.06, 0.2), c: L.fur, p: [0, -0.07, -0.24], r: [0.35, 0, 0] },
    { g: ball(0.11), c: GORE, p: [0.17, 0.33, -0.1] },
    { g: ball(0.07), c: BONE, p: [0.19, 0.37, -0.13] },
  )
  for (const x of [-0.07, -0.02, 0.04, 0.08]) head.push({ g: cone(0.018, 0.06), c: BONE, p: [x, -0.02, -0.33] })
  for (const x of [-1, 1]) {
    if (x === 1 && L.ears !== 'long') {
      head.push({ g: ball(0.06), c: GORE, p: [0.17, 0.43, 0.02] }) // 뜯겨 나간 귀
      continue
    }
    if (L.ears === 'point')
      head.push(
        { g: cone(0.12, 0.3), c: L.fur, p: [x * 0.17, 0.5, 0.02], r: [0, Math.PI / 4, -x * 0.2], s: [1, 1, 0.6] },
        { g: cone(0.06, 0.14), c: L.dark, p: [x * 0.195, 0.6, 0.02], r: [0, Math.PI / 4, -x * 0.2], s: [1.1, 1, 0.75] },
      )
    else if (L.ears === 'round')
      head.push(
        { g: ball(0.1), c: L.fur, p: [x * 0.2, 0.43, 0.02], s: [1, 1, 0.55] },
        { g: ball(0.055), c: L.dark, p: [x * 0.2, 0.43, -0.04], s: [1, 1, 0.5] },
      )
    else
      head.push(
        { g: cyl(0.05, 0.075, 0.46, 5), c: L.fur, p: [x * 0.13, 0.62, 0.05], r: [0.25, 0, -x * 0.16] },
        { g: cyl(0.025, 0.045, 0.34, 4), c: L.dark, p: [x * 0.13, 0.62, 0.0], r: [0.25, 0, -x * 0.16] },
      )
  }
  const torso: Piece[] = [
    { g: cyl(0.23, 0.2, 0.58, 8), c: L.top, p: [0, 0.31, 0], s: [1.12 * bulk, 1, 0.82 * bulk] },
    { g: box(0.07, 0.5, 0.05), c: L.stripe, p: [0, 0.32, -0.17 * bulk] },
    { g: cyl(0.215, 0.215, 0.07, 8), c: L.stripe, p: [0, 0.05, 0], s: [1.12 * bulk, 1, 0.86 * bulk] },
    { g: ball(0.15), c: L.belly, p: [0, 0.58, -0.05], s: [1.05, 0.6, 1] },
  ]
  // 찢어진 옷 사이로 보이는 갈비뼈와 핏자국
  torso.push({ g: box(0.2, 0.26, 0.08), c: GORE, p: [0.12, 0.3, -0.17 * bulk], r: [0, -0.3, 0.1] })
  for (let i = 0; i < 3; i++) torso.push({ g: box(0.18, 0.03, 0.05), c: BONE, p: [0.12, 0.22 + i * 0.075, -0.215 * bulk], r: [0, -0.3, 0.12] })
  torso.push({ g: box(0.14, 0.2, 0.06), c: GORE, p: [-0.08, 0.42, 0.17 * bulk], r: [0, 0, 0.4] })
  const arm = (x: number): Piece[] => [
    { g: cyl(0.1, 0.095, 0.2, 5), c: L.top, p: [0, -0.07, 0], r: [0, 0, x * 0.08] },
    { g: cyl(0.07, 0.06, 0.28, 6), c: L.fur, p: [0, -0.28, 0] },
    { g: box(0.05, 0.16, 0.05), c: x > 0 ? BONE : GORE, p: [x * 0.045, -0.3, -0.03] },
    { g: ball(0.09), c: GORE, p: [0, -0.44, 0] },
    ...[-0.05, 0, 0.05].map((k): Piece => ({ g: cone(0.018, 0.12), c: BONE, p: [k, -0.55, -0.02], r: [Math.PI, 0, 0] })),
  ]
  const leg = (x: number): Piece[] => [
    { g: cyl(0.115, 0.085, 0.62, 6), c: L.pants, p: [0, -0.3, 0] },
    { g: box(0.03, 0.55, 0.08), c: L.stripe, p: [x * 0.1, -0.3, 0] },
    { g: box(0.17, 0.13, 0.32), c: L.dark, p: [0, -0.69, -0.06] },
    { g: box(0.18, 0.04, 0.34), c: 0x111111, p: [0, -0.75, -0.06] },
  ]
  let tail: Piece[]
  if (L.tail === 'bushy')
    tail = [
      { g: ball(0.1), c: L.fur, p: [0, 0.02, 0.1] },
      { g: ball(0.17), c: sp === 'raccoon' ? L.dark : L.fur, p: [0, 0.1, 0.28], s: [1, 1, 1.35] },
      { g: ball(0.18), c: L.fur, p: [0, 0.24, 0.48], s: [1, 1.1, 1.25] },
      { g: ball(0.13), c: sp === 'raccoon' ? L.dark : L.belly, p: [0, 0.42, 0.62], s: [1, 1.3, 1] },
    ]
  else if (L.tail === 'thin')
    tail = [
      { g: cyl(0.035, 0.04, 0.4, 5), c: L.fur, p: [0, 0.05, 0.2], r: [1.2, 0, 0] },
      { g: cyl(0.03, 0.035, 0.36, 5), c: L.fur, p: [0, 0.26, 0.42], r: [0.4, 0, 0] },
    ]
  else tail = [{ g: ball(0.11), c: L.belly, p: [0, 0, 0.1] }]
  return { torso, head, armL: arm(-1), armR: arm(1), legL: leg(-1), legR: leg(1), tail }
}

const cache = new Map<Zombie, Record<PartName, [THREE.BufferGeometry, THREE.BufferGeometry]>>()

function partsFor(sp: Zombie) {
  let c = cache.get(sp)
  if (!c) {
    const parts = buildParts(sp)
    c = {} as Record<PartName, [THREE.BufferGeometry, THREE.BufferGeometry]>
    for (const k of Object.keys(parts) as PartName[]) {
      const g = weld(parts[k])
      c[k] = [g, outlineOf(g, 0.016)]
    }
    cache.set(sp, c)
  }
  return c
}

const eyeGeo = weld([
  { g: box(0.055, 0.08, 0.03), c: 0xffffff, p: [0.1, 0.25, -0.265] },
  { g: box(0.055, 0.08, 0.03), c: 0xffffff, p: [-0.1, 0.25, -0.265] },
])

export interface Rig {
  root: THREE.Group
  body: THREE.Group
  torso: THREE.Group
  head: THREE.Group
  armL: THREE.Group
  armR: THREE.Group
  legL: THREE.Group
  legR: THREE.Group
  tail: THREE.Group
  mat: THREE.MeshToonMaterial
  /** 멀리 있으면 외곽선과 그림자를 꺼서 부담을 줄인다. */
  detail: (on: boolean) => void
}

/** 발밑이 원점이고 -Z를 바라본다. */
export function buildRig(sp: Zombie): Rig {
  const parts = partsFor(sp)
  const mat = toon()
  const meshes: THREE.Mesh[] = []
  const lines: THREE.Mesh[] = []
  const mk = (k: PartName, parent: THREE.Object3D, x: number, y: number, z: number) => {
    const g = new THREE.Group()
    g.position.set(x, y, z)
    const mesh = new THREE.Mesh(parts[k][0], mat)
    mesh.castShadow = true
    const line = new THREE.Mesh(parts[k][1], outlineMat)
    meshes.push(mesh)
    lines.push(line)
    g.add(mesh, line)
    parent.add(g)
    return g
  }
  const root = new THREE.Group()
  const body = new THREE.Group()
  root.add(body)
  const w = sp === 'bear' ? 0.36 : 0.29
  const hip = 0.12
  const hipY = 0.77
  const armY = 0.52
  const torso = mk('torso', body, 0, 0.74, 0)
  const head = mk('head', torso, 0, 0.62, 0)
  head.add(new THREE.Mesh(eyeGeo, new THREE.MeshBasicMaterial({ color: LOOKS[sp].eye })))
  const armL = mk('armL', torso, -w, armY, 0)
  return {
    root,
    body,
    torso,
    head,
    armL,
    armR: mk('armR', torso, w, armY, 0),
    legL: mk('legL', body, -hip, hipY, 0),
    legR: mk('legR', body, hip, hipY, 0),
    tail: mk('tail', torso, 0, 0.08, 0.14),
    mat,
    detail: (on) => {
      for (const m of meshes) m.castShadow = on
      for (const l of lines) l.visible = on
    },
  }
}

export const furColor = (sp: Zombie) => LOOKS[sp].fur

/** 총구가 -Z를 향하는 총 모델 3종. */
export function buildGuns(): THREE.Mesh[] {
  const steel = 0x2a2d36
  const light = 0x596070
  const wood = 0x8a4f2a
  const defs: Piece[][] = [
    [
      { g: box(0.05, 0.075, 0.27), c: light, p: [0, 0.06, -0.1] },
      { g: box(0.045, 0.04, 0.25), c: steel, p: [0, 0.01, -0.09] },
      { g: box(0.045, 0.14, 0.07), c: steel, p: [0, -0.06, 0.01], r: [0.2, 0, 0] },
    ],
    [
      { g: box(0.06, 0.1, 0.42), c: steel, p: [0, 0.04, -0.14] },
      { g: box(0.05, 0.06, 0.26), c: 0x4a5540, p: [0, 0.04, -0.46] },
      { g: cyl(0.015, 0.015, 0.2, 6), c: light, p: [0, 0.05, -0.66], r: [Math.PI / 2, 0, 0] },
      { g: box(0.045, 0.2, 0.08), c: light, p: [0, -0.1, -0.24], r: [-0.25, 0, 0] },
      { g: box(0.045, 0.13, 0.06), c: steel, p: [0, -0.06, 0.02], r: [0.25, 0, 0] },
      { g: box(0.05, 0.1, 0.24), c: 0x4a5540, p: [0, 0.01, 0.18] },
      { g: box(0.03, 0.05, 0.14), c: steel, p: [0, 0.12, -0.14] },
    ],
    [
      { g: cyl(0.026, 0.026, 0.62, 7), c: light, p: [0, 0.07, -0.42], r: [Math.PI / 2, 0, 0] },
      { g: cyl(0.022, 0.022, 0.5, 7), c: steel, p: [0, 0.015, -0.38], r: [Math.PI / 2, 0, 0] },
      { g: box(0.07, 0.07, 0.2), c: wood, p: [0, 0.01, -0.4] },
      { g: box(0.06, 0.1, 0.26), c: steel, p: [0, 0.04, -0.05] },
      { g: box(0.055, 0.1, 0.32), c: wood, p: [0, -0.02, 0.2], r: [0.2, 0, 0] },
    ],
    // 사냥총
    [
      { g: cyl(0.02, 0.024, 0.8, 8), c: steel, p: [0, 0.06, -0.55], r: [Math.PI / 2, 0, 0] },
      { g: box(0.055, 0.07, 0.5), c: wood, p: [0, 0.015, -0.3] },
      { g: box(0.055, 0.09, 0.2), c: steel, p: [0, 0.05, -0.02] },
      { g: box(0.05, 0.11, 0.3), c: wood, p: [0, -0.02, 0.22], r: [0.2, 0, 0] },
      { g: cyl(0.032, 0.032, 0.26, 8), c: steel, p: [0, 0.15, -0.08], r: [Math.PI / 2, 0, 0] },
      { g: cyl(0.034, 0.034, 0.02, 8), c: 0x7fd0ff, p: [0, 0.15, -0.215], r: [Math.PI / 2, 0, 0] },
    ],
    // 가스 토치
    [
      { g: cyl(0.075, 0.075, 0.34, 10), c: 0xe0402a, p: [0, -0.03, -0.12], r: [Math.PI / 2, 0, 0] },
      { g: cyl(0.077, 0.077, 0.08, 10), c: 0xfff3d8, p: [0, -0.03, -0.12], r: [Math.PI / 2, 0, 0] },
      { g: box(0.05, 0.08, 0.12), c: steel, p: [0, 0.05, -0.3] },
      { g: cyl(0.02, 0.02, 0.26, 7), c: light, p: [0, 0.06, -0.44], r: [Math.PI / 2, 0, 0] },
      { g: cyl(0.03, 0.045, 0.09, 8), c: 0xd8b23a, p: [0, 0.06, -0.58], r: [Math.PI / 2, 0, 0] },
      { g: box(0.045, 0.14, 0.06), c: steel, p: [0, -0.08, 0.04], r: [0.2, 0, 0] },
    ],
    // 폭죽 발사기
    [
      { g: cyl(0.085, 0.085, 0.66, 10), c: 0xd8402f, p: [0, 0.07, -0.28], r: [Math.PI / 2, 0, 0] },
      { g: cyl(0.092, 0.092, 0.06, 10), c: 0xffd23a, p: [0, 0.07, -0.58], r: [Math.PI / 2, 0, 0] },
      { g: cyl(0.092, 0.092, 0.06, 10), c: 0xffd23a, p: [0, 0.07, -0.02], r: [Math.PI / 2, 0, 0] },
      { g: cyl(0.065, 0.065, 0.02, 10), c: 0x14101c, p: [0, 0.07, -0.615], r: [Math.PI / 2, 0, 0] },
      { g: box(0.045, 0.14, 0.06), c: steel, p: [0, -0.06, 0.01], r: [0.2, 0, 0] },
      { g: box(0.045, 0.12, 0.05), c: wood, p: [0, -0.06, -0.36] },
    ],
  ]
  return defs.map((d) => {
    const g = weld(d)
    const m = new THREE.Mesh(g, toon())
    m.add(new THREE.Mesh(outlineOf(g, 0.008), outlineMat))
    m.castShadow = true
    return m
  })
}
export const MUZZLE = [-0.26, -0.78, -0.75, -0.97, -0.64, -0.64]
