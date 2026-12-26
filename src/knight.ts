// 주인공 기사. 맨살이 한 군데도 안 보이는 두툼한 판금 갑옷이고, 각진 로우폴리 스타일이다.
import * as THREE from 'three'
import { bindHero, type Bones, type Hero } from './model'
import { ball, box, cone, cyl, outlineMat, outlineOf, toon, weld, type Piece } from './rig'

const C = {
  steel: 0x76869c, plate: 0x536277, shade: 0x3d485a, mail: 0x2a303d,
  brass: 0xd8a03a, cloth: 0x2b50a0, plume: 0xb3262a, leather: 0x5c3a24,
}

/** 투구 틈으로 새어 나오는 눈빛. 조명을 받지 않는다. */
const face = () =>
  weld([-1, 1].map((s): Piece => ({ g: box(0.075, 0.03, 0.02), c: 0xffc23a, p: [s * 0.075, 0.232, -0.25], r: [0, 0, s * 0.16] })))

function head(): Piece[] {
  const turn: [number, number, number] = [0, Math.PI / 8, 0] // 팔각기둥의 넓은 면이 앞을 보게 한다.
  const list: Piece[] = [
    // 얼굴까지 막힌 통투구
    { g: cyl(0.25, 0.265, 0.34, 8), c: C.steel, p: [0, 0.17, 0], r: turn },
    { g: cyl(0.11, 0.25, 0.12, 8), c: C.plate, p: [0, 0.4, 0], r: turn },
    { g: cyl(0.262, 0.262, 0.035, 8), c: C.brass, p: [0, 0.33, 0], r: turn },
    { g: cyl(0.278, 0.285, 0.045, 8), c: C.brass, p: [0, 0.01, 0], r: turn },
    // 눈 틈
    { g: box(0.23, 0.06, 0.03), c: 0x08090d, p: [0, 0.232, -0.23] },
    { g: box(0.035, 0.35, 0.035), c: C.brass, p: [0, 0.165, -0.248] },
    { g: box(0.2, 0.03, 0.035), c: C.brass, p: [0, 0.18, -0.24] },
  ]
  for (const s of [-1, 1]) {
    list.push({ g: box(0.12, 0.06, 0.03), c: 0x08090d, p: [s * 0.15, 0.232, -0.178], r: [0, -s * Math.PI / 4, 0] })
    // 숨구멍과 옆면 경첩
    for (const [x, y] of [[0.045, 0.12], [0.08, 0.12], [0.045, 0.075], [0.08, 0.075]]) list.push({ g: box(0.017, 0.022, 0.02), c: 0x08090d, p: [s * x, y, -0.238] })
    list.push({ g: cyl(0.045, 0.045, 0.03, 6), c: C.brass, p: [s * 0.245, 0.2, 0], r: [0, 0, Math.PI / 2] })
  }
  // 붉은 깃 장식
  for (let i = 0; i < 5; i++) {
    const a = 0.62 - i * 0.42
    list.push({ g: box(0.06, 0.13 - Math.abs(i - 2) * 0.012, 0.14), c: i % 2 ? 0x8f1c22 : C.plume, p: [0, 0.22 + Math.cos(a) * 0.29, 0.02 - Math.sin(a) * 0.29], r: [-a, 0, 0] })
  }
  return list
}

function torso(): Piece[] {
  const flat: [number, number, number] = [1.24, 1, 0.98]
  const list: Piece[] = [
    // 겹겹이 두른 배 갑옷
    { g: cyl(0.2, 0.185, 0.09, 8), c: C.steel, p: [0, 0.16, 0], s: flat },
    { g: cyl(0.193, 0.19, 0.09, 8), c: C.shade, p: [0, 0.085, 0], s: flat },
    { g: cyl(0.235, 0.175, 0.32, 8), c: C.plate, p: [0, 0.31, 0], s: flat },
    { g: ball(0.18), c: C.steel, p: [0, 0.33, -0.12], s: [1.3, 0.95, 0.75] }, // 가슴판
    { g: box(0.3, 0.13, 0.05), c: C.steel, p: [0, 0.385, 0.215], r: [0.12, 0, 0] }, // 등판 두 장
    { g: box(0.24, 0.13, 0.05), c: C.steel, p: [0, 0.25, 0.195], r: [0.2, 0, 0] },
    { g: box(0.035, 0.3, 0.04), c: C.brass, p: [0, 0.32, 0.23], r: [0.15, 0, 0] },
    { g: cyl(0.14, 0.215, 0.09, 8), c: C.steel, p: [0, 0.5, 0], s: flat },
    { g: cyl(0.135, 0.15, 0.09, 8), c: C.mail, p: [0, 0.56, 0] },
    { g: cyl(0.2, 0.205, 0.055, 8), c: C.leather, p: [0, 0.03, 0], s: flat },
    { g: box(0.08, 0.07, 0.03), c: C.brass, p: [0, 0.03, -0.205] },
    // 허리 아래로 겹친 치마판
    { g: cyl(0.2, 0.232, 0.08, 8), c: C.steel, p: [0, -0.03, 0], s: flat },
    { g: cyl(0.225, 0.252, 0.07, 8), c: C.plate, p: [0, -0.09, 0], s: flat },
    // 앞에 늘어뜨린 파란 천과 문장
    { g: box(0.16, 0.25, 0.025), c: C.cloth, p: [0, -0.12, -0.25], r: [0.1, 0, 0] },
    { g: box(0.16, 0.025, 0.03), c: C.brass, p: [0, -0.237, -0.262], r: [0.1, 0, 0] },
    { g: box(0.055, 0.055, 0.03), c: C.brass, p: [0, -0.12, -0.258], r: [0.1, 0, Math.PI / 4] },
  ]
  return list
}

const arm = (s: number): Piece[] => [
  // 겹친 어깨 갑옷
  { g: cyl(0.14, 0.16, 0.07, 7), c: C.plate, p: [s * 0.025, -0.075, 0], r: [0, 0, s * 0.2] },
  { g: ball(0.165), c: C.steel, p: [s * 0.02, 0.0, 0], s: [1.05, 0.8, 1.05] },
  { g: cyl(0.163, 0.168, 0.022, 7), c: C.brass, p: [s * 0.03, -0.112, 0], r: [0, 0, s * 0.2] },
  { g: cyl(0.09, 0.082, 0.16, 6), c: C.shade, p: [0, -0.16, 0] },
  { g: ball(0.092), c: C.steel, p: [0, -0.25, 0.005] },
  { g: cone(0.045, 0.08), c: C.brass, p: [s * 0.09, -0.25, 0.01], r: [0, 0, -s * Math.PI / 2] },
  { g: cyl(0.074, 0.086, 0.12, 6), c: C.plate, p: [0, -0.33, 0] },
  { g: cyl(0.112, 0.08, 0.07, 6), c: C.steel, p: [0, -0.385, 0] }, // 장갑 목
  { g: box(0.12, 0.1, 0.11), c: C.shade, p: [0, -0.45, 0] },
  { g: box(0.125, 0.06, 0.07), c: C.steel, p: [0, -0.5, -0.02], r: [0.3, 0, 0] },
  { g: box(0.035, 0.07, 0.045), c: C.shade, p: [-s * 0.072, -0.46, -0.035], r: [0.5, 0, 0] },
]

const leg = (s: number): Piece[] => [
  { g: cyl(0.115, 0.095, 0.3, 6), c: C.shade, p: [0, -0.14, 0] },
  { g: cyl(0.13, 0.112, 0.2, 6), c: C.plate, p: [s * 0.004, -0.16, -0.004] }, // 허벅지판
  { g: cyl(0.117, 0.117, 0.022, 6), c: C.brass, p: [s * 0.004, -0.262, -0.004] },
  { g: ball(0.103), c: C.steel, p: [0, -0.325, -0.018] },
  { g: cone(0.045, 0.07), c: C.brass, p: [0, -0.325, -0.128], r: [-Math.PI / 2, 0, 0] },
  { g: cyl(0.105, 0.085, 0.24, 6), c: C.steel, p: [0, -0.49, 0] },
  { g: box(0.028, 0.2, 0.03), c: C.plate, p: [0, -0.48, -0.092], r: [-0.08, 0, 0] },
  { g: box(0.17, 0.09, 0.22), c: C.plate, p: [0, -0.635, -0.01] },
  { g: box(0.16, 0.065, 0.14), c: C.steel, p: [0, -0.645, -0.14], r: [-0.12, 0, 0] },
  { g: box(0.18, 0.03, 0.32), c: C.mail, p: [0, -0.685, -0.05] },
]

const side = (s: number) => (s < 0 ? 'L' : 'R')
const BONES: Bones = {
  hips: 'Hips', spine: 'Spine', head: 'Head', elbow: 0.3,
  arms: [-1, 1].map((s) => ['UpperArm' + side(s), 'Forearm' + side(s), 'Hand' + side(s)]) as Bones['arms'],
  legs: [-1, 1].map((s) => ['Thigh' + side(s), 'Shin' + side(s), 'Foot' + side(s)]) as Bones['legs'],
}

/** 부위를 관절마다 나눠 조립한다. */
export function buildKnight(): Hero {
  const mat = toon()
  const model = new THREE.Group()
  /** 부모 좌표 (x, y)에 관절을 만들고, pieces를 off만큼 내려 붙인다. */
  const node = (name: string, parent: THREE.Object3D, x: number, y: number, pieces: Piece[], off = 0) => {
    const g = new THREE.Group()
    g.name = name
    g.position.set(x, y, 0)
    parent.add(g)
    if (pieces.length) {
      const geo = weld(pieces).translate(0, -off, 0)
      const mesh = new THREE.Mesh(geo, mat)
      mesh.castShadow = true
      g.add(mesh, new THREE.Mesh(outlineOf(geo, 0.011), outlineMat))
    }
    return g
  }
  const high = (y: number) => (p: Piece) => (p.p?.[1] ?? 0) > y
  const low = (y: number) => (p: Piece) => (p.p?.[1] ?? 0) <= y
  const hips = node('Hips', model, 0, 0.72, torso().filter(low(0.05)))
  const spine = node('Spine', hips, 0, 0, torso().filter(high(0.05)))
  const skull = node('Head', spine, 0, 0.56, head())
  skull.scale.setScalar(0.9) // 어깨 너머 시야를 넓힌다.
  skull.add(new THREE.Mesh(face(), new THREE.MeshBasicMaterial({ vertexColors: true })))
  for (const s of [-1, 1]) {
    const up = node('UpperArm' + side(s), spine, s * 0.285, 0.43, arm(s).filter(high(-0.24)))
    const fore = node('Forearm' + side(s), up, 0, -0.25, arm(s).filter(low(-0.24)), -0.25)
    node('Hand' + side(s), fore, 0, -0.2, [])
    const thigh = node('Thigh' + side(s), hips, s * 0.115, -0.02, leg(s).filter(high(-0.3)))
    const shin = node('Shin' + side(s), thigh, 0, -0.325, leg(s).filter((p) => low(-0.3)(p) && high(-0.6)(p)), -0.325)
    node('Foot' + side(s), shin, 0, -0.275, leg(s).filter(low(-0.6)), -0.6)
  }
  return bindHero(model, BONES, mat)
}
