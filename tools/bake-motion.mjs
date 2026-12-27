// Quaternius의 Universal Animation Library(CC0)에서 게임에 쓰는 동작만 뽑아 src/clips.ts를 만든다.
// 원본은 assets/motion에 풀어 둔다. 실행: node tools/bake-motion.mjs
import fs from 'node:fs'
import path from 'node:path'
import * as THREE from 'three'

const ROOT = path.resolve(import.meta.dirname, '..')
const lib = (n) => path.join(ROOT, 'assets/motion', n, n, 'Unreal-Godot')
const A = path.join(lib('Universal Animation Library[Standard]'), 'UAL1_Standard.glb')
const B = path.join(lib('Universal Animation Library 2[Standard]'), 'UAL2_Standard.glb')

/** 게임 이름: [파일, 원본 이름, 초당 프레임, 시작, 끝, 좌우 바꾸기] */
export const LIST = {
  roll: [A, 'Roll', 30, 0.07, 0.97],
  death: [A, 'Death01', 20, 0, 1.5],
  getup: [B, 'LayToIdle', 20],
  throw: [B, 'OverhandThrow', 30, 0.18, 0.95, true], // 오른손에는 총이 있어서 왼손으로 던진다.
  jab: [A, 'Punch_Jab', 30, 0.05, 0.75], // 왼손 주먹
  hook: [B, 'Melee_Hook', 30, 0, 0.47, true],
  hit: [A, 'Hit_Chest', 30],
  help: [A, 'Fixing_Kneeling', 10],
  sprint: [A, 'Sprint_Loop', 24],
  dance: [A, 'Dance_Loop', 20],
  fold: [B, 'Idle_FoldArms_Loop', 10],
  rail: [B, 'Idle_Rail_Loop', 10],
  call: [B, 'Idle_Rail_Call', 12],
  talk: [A, 'Idle_Talking_Loop', 12],
  no: [B, 'Idle_No_Loop', 12],
  yes: [B, 'Yes', 12],
}
export const ZOMBIE = { zwalk: [B, 'Zombie_Walk_Fwd_Loop', 15], zhit: [B, 'Zombie_Scratch', 20] }

const DOWN = new THREE.Vector3(0, -1, 0)
const FLIP = new THREE.Quaternion(0, 1, 0, 0) // 원본은 +Z, 게임은 -Z를 앞으로 본다.

export class Source {
  constructor(file) {
    const d = fs.readFileSync(file)
    const n = d.readUInt32LE(12)
    this.g = JSON.parse(d.subarray(20, 20 + n))
    this.bin = d.subarray(28 + n)
    const sk = this.g.skins[0]
    const ibm = this.read(sk.inverseBindMatrices)
    this.rest = {}
    sk.joints.forEach((j, i) => (this.rest[this.g.nodes[j].name] = new THREE.Matrix4().fromArray(ibm, i * 16).invert()))
    this.parent = {}
    this.g.nodes.forEach((o, i) => o.children?.forEach((c) => (this.parent[c] = i)))
    this.id = Object.fromEntries(this.g.nodes.map((o, i) => [o.name, i]))
  }
  read(i) {
    const a = this.g.accessors[i]
    const v = this.g.bufferViews[a.bufferView]
    const size = { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 }[a.type]
    if (a.componentType !== 5126 || v.byteStride) throw new Error('다루지 못하는 형식')
    const at = (v.byteOffset ?? 0) + (a.byteOffset ?? 0)
    return new Float32Array(this.bin.buffer.slice(this.bin.byteOffset + at, this.bin.byteOffset + at + a.count * size * 4))
  }
  clip(name) {
    const a = this.g.animations.find((o) => o.name === name)
    const tracks = {}
    let end = 0
    for (const c of a.channels) {
      const s = a.samplers[c.sampler]
      if (s.interpolation === 'CUBICSPLINE') throw new Error('다루지 못하는 보간')
      const t = this.read(s.input)
      end = Math.max(end, t[t.length - 1])
      ;(tracks[c.target.node] ??= {})[c.target.path] = { t, v: this.read(s.output), step: s.interpolation === 'STEP' }
    }
    return { tracks, end }
  }
  /** t초일 때 모든 뼈의 모델 기준 행렬 */
  pose(clip, t) {
    const memo = {}
    const val = (tr, n) => {
      let i = 0
      while (i < tr.t.length - 2 && tr.t[i + 1] <= t) i++
      const j = Math.min(i + 1, tr.t.length - 1)
      const k = tr.step || j === i ? 0 : Math.min(1, Math.max(0, (t - tr.t[i]) / (tr.t[j] - tr.t[i])))
      const a = tr.v.subarray(i * n, i * n + n)
      const b = tr.v.subarray(j * n, j * n + n)
      return n === 4 ? new THREE.Quaternion().fromArray(a).slerp(new THREE.Quaternion().fromArray(b), k) : new THREE.Vector3().fromArray(a).lerp(new THREE.Vector3().fromArray(b), k)
    }
    const get = (i) => {
      if (memo[i]) return memo[i]
      const o = this.g.nodes[i]
      const tr = clip.tracks[i] ?? {}
      const m = new THREE.Matrix4().compose(
        tr.translation ? val(tr.translation, 3) : new THREE.Vector3().fromArray(o.translation ?? [0, 0, 0]),
        tr.rotation ? val(tr.rotation, 4) : new THREE.Quaternion().fromArray(o.rotation ?? [0, 0, 0, 1]),
        new THREE.Vector3().fromArray(o.scale ?? [1, 1, 1]),
      )
      return (memo[i] = this.parent[i] === undefined ? m : get(this.parent[i]).clone().multiply(m))
    }
    return (name) => get(this.id[name])
  }
}

const pos = (m) => new THREE.Vector3().setFromMatrixPosition(m)
const rot = (m) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(m))
const face = (q) => FLIP.clone().multiply(q).multiply(FLIP.clone().invert())
const mirror = (q) => new THREE.Quaternion(q.x, -q.y, -q.z, q.w)

// 골반, 가슴, 머리, 왼쪽 위팔·아래팔, 오른쪽 위팔·아래팔, 왼쪽 허벅지·정강이·발, 오른쪽 허벅지·정강이·발
const limb = (s) => [[`upperarm_${s}`, `lowerarm_${s}`], [`lowerarm_${s}`, `hand_${s}`]]
const leg = (s) => [[`thigh_${s}`, `calf_${s}`], [`calf_${s}`, `foot_${s}`], [`foot_${s}`]]
const JOINTS = [['pelvis'], ['spine_03'], ['Head'], ...limb('l'), ...limb('r'), ...leg('l'), ...leg('r')]
const SWAP = [0, 1, 2, 5, 6, 3, 4, 10, 11, 12, 7, 8, 9]

/** 주인공용. 프레임마다 골반 이동 3개(다리 길이 기준)와 관절 13개의 회전. 팔다리는 똑바로 아래로 뻗은 자세가 기준이다. */
export function bake(src, clip, t, flip) {
  const at = src.pose(clip, t)
  const rest = (n) => src.rest[n]
  const legLen = pos(rest('thigh_l')).distanceTo(pos(rest('calf_l'))) + pos(rest('calf_l')).distanceTo(pos(rest('foot_l')))
  const move = pos(at('pelvis')).sub(pos(rest('pelvis'))).divideScalar(legLen).applyQuaternion(FLIP)
  let qs = JOINTS.map(([a, b]) => {
    const q = rot(at(a)).multiply(rot(rest(a)).invert())
    if (b) q.multiply(new THREE.Quaternion().setFromUnitVectors(pos(rest(b)).sub(pos(rest(a))).normalize(), DOWN).invert())
    return face(q)
  })
  if (flip) {
    move.x *= -1
    qs = SWAP.map((i) => mirror(qs[i]))
  }
  return [...move.toArray(), ...qs.flatMap((q) => q.toArray())]
}

/** 좀비용. 팔다리가 통짜라 어깨에서 손, 골반에서 발까지의 방향만 쓴다. 몸통, 머리, 두 팔(몸통 기준), 두 다리 */
export function bakeZombie(src, clip, t) {
  const at = src.pose(clip, t)
  const spin = (n) => face(rot(at(n)).multiply(rot(src.rest[n]).invert()))
  const dir = (a, b) => new THREE.Quaternion().setFromUnitVectors(DOWN, pos(at(b)).sub(pos(at(a))).applyQuaternion(FLIP).normalize())
  const torso = spin('spine_03')
  const inv = torso.clone().invert()
  const qs = [torso, spin('Head'), ...['l', 'r'].map((s) => inv.clone().multiply(dir(`upperarm_${s}`, `hand_${s}`))), ...['l', 'r'].map((s) => dir(`thigh_${s}`, `foot_${s}`))]
  return qs.flatMap((q) => q.toArray())
}

const files = {}
export const open = (f) => (files[f] ??= new Source(f))
function run([file, name, fps, from = 0, to, flip], make) {
  const src = open(file)
  const clip = src.clip(name)
  const end = Math.min(to ?? clip.end, clip.end)
  const n = Math.max(2, Math.round((end - from) * fps) + 1)
  const rows = Array.from({ length: n }, (_, i) => make(src, clip, from + ((end - from) * i) / (n - 1), flip))
  // 이웃한 프레임의 부호를 맞춰 그대로 섞어도 되게 한다.
  const skip = make === bake ? 3 : 0
  for (let i = 1; i < n; i++)
    for (let k = skip; k < rows[i].length; k += 4)
      if ([0, 1, 2, 3].reduce((s, j) => s + rows[i][k + j] * rows[i - 1][k + j], 0) < 0) for (let j = 0; j < 4; j++) rows[i][k + j] *= -1
  const data = Int16Array.from(rows.flat(), (v) => Math.round(THREE.MathUtils.clamp(v, -3.2, 3.2) * 10000))
  return { sec: +(end - from).toFixed(3), n, data: Buffer.from(data.buffer).toString('base64') }
}

if (process.argv[1] === import.meta.filename) {
  const part = (list, make) => Object.entries(list).map(([k, v]) => {
    const c = run(v, make)
    return `  ${k}: { sec: ${c.sec}, n: ${c.n}, data: '${c.data}' },`
  }).join('\n')
  const out = `// tools/bake-motion.mjs가 만든 파일이다. 손으로 고치지 않는다.
// 원본: Universal Animation Library 1, 2 (Quaternius, CC0)
export interface Raw { sec: number; n: number; data: string }
/** 주인공의 동작 */
export const CLIPS = {
${part(LIST, bake)}
} satisfies Record<string, Raw>
/** 좀비의 동작 */
export const ZCLIPS = {
${part(ZOMBIE, bakeZombie)}
} satisfies Record<string, Raw>
`
  fs.writeFileSync(path.join(ROOT, 'src/clips.ts'), out)
  console.log(`src/clips.ts ${(out.length / 1024).toFixed(0)}KB`)
}
