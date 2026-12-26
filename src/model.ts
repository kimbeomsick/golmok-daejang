// 외부 GLB 캐릭터를 게임의 Rig에 연결한다. 게임은 rig.armR 같은 빈 관절만 돌리고, sync가 그 회전을 진짜 뼈에 옮긴다.
import * as THREE from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { IDLE, RUN, STRIDE, WALK } from './motion'
import { outlineMat, toon, type Rig } from './rig'

/** 주인공이 지금 어떻게 움직이는지. 걸음걸이를 고르는 데 쓴다. */
export interface Motion {
  speed: number
  /** 바라보는 쪽을 기준으로 움직이는 방향(왼쪽이 +) */
  dir: number
  /** 몸이 도는 속도(rad/s) */
  turn: number
  /** 0에서 1. 조준할 때는 상체 흔들림을 줄인다. */
  aim: number
  /** 발차기로 다리를 뻗은 정도 */
  kick: number
}
export interface Hero extends Rig {
  /** 어깨에서 총을 쥔 손까지의 길이 */
  grip: number
  /** 왼손이 총열을 받치도록 왼팔을 안쪽으로 모으는 각도 */
  cross: number
  sync: (dt: number, m: Motion) => void
}

export interface Bones {
  hips: string
  spine: string
  head: string
  arms: [string, string, string][] // 왼쪽, 오른쪽의 위팔, 아래팔, 손
  legs: [string, string, string][] // 왼쪽, 오른쪽의 허벅지, 정강이, 발
  tail?: string
  elbow: number // 팔이 몸을 뚫지 않게 팔꿈치를 바깥으로 벌리는 각도
}
interface ModelDef extends Bones {
  url: string
  scale: number
  line: number // 외곽선 두께(m)
}

export const MODELS: Record<'raven' | 'cordelia' | 'sunny' | 'goth', ModelDef> = {
  raven: {
    url: 'models/raven.glb', scale: 1.02, line: 0.006, elbow: 0.3, hips: 'Hips', spine: 'Spine02', head: 'Head',
    arms: [['LeftArm', 'LeftForeArm', 'LeftHand'], ['RightArm', 'RightForeArm', 'RightHand']],
    legs: [['LeftUpLeg', 'LeftLeg', 'LeftFoot'], ['RightUpLeg', 'RightLeg', 'RightFoot']],
  },
  cordelia: {
    url: 'models/cordelia.glb', scale: 0.0049, line: 0.004, elbow: 0.75, hips: 'spine', spine: 'spine001', head: 'spine006',
    arms: [['upper_armL', 'forearmL', 'handL'], ['upper_armR', 'forearmR', 'handR']],
    legs: [['thighL', 'shinL', 'footL'], ['thighR', 'shinR', 'footR']],
  },
  sunny: {
    url: 'models/sunny.glb', scale: 1.68, line: 0.007, elbow: 0.35, hips: 'Hips', spine: 'Spine', head: 'Head', tail: 'Tail',
    arms: [['UpperArmL', 'ForearmL', 'HandL'], ['UpperArmR', 'ForearmR', 'HandR']],
    legs: [['ThighL', 'ShinL', 'FootL'], ['ThighR', 'ShinR', 'FootR']],
  },
  goth: {
    url: 'models/goth.glb', scale: 1.68, line: 0.007, elbow: 0.35, hips: 'Hips', spine: 'Spine', head: 'Head',
    arms: [['UpperArmL', 'ForearmL', 'HandL'], ['UpperArmR', 'ForearmR', 'HandR']],
    legs: [['ThighL', 'ShinL', 'FootL'], ['ThighR', 'ShinR', 'FootR']],
  },
}

// 겹쳐 있는 안쪽 면의 외곽선이 옷 위로 비치지 않게 살짝 뒤로 민다.
const lineMat = outlineMat.clone()
lineMat.polygonOffset = true
lineMat.polygonOffsetUnits = 8000

const DOWN = new THREE.Vector3(0, -1, 0)
const X = new THREE.Vector3(1, 0, 0)
const Y = new THREE.Vector3(0, 1, 0)
const Z = new THREE.Vector3(0, 0, 1)

/** 법선 방향으로 부풀린 뒷면 메시. 같은 뼈대를 쓴다. */
function outline(m: THREE.SkinnedMesh, w: number) {
  const src = m.geometry
  const g = new THREE.BufferGeometry()
  const pos = src.attributes.position
  g.setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: pos.count * 3 }, (_, i) => pos.getComponent(Math.floor(i / 3), i % 3)), 3))
  g.setAttribute('skinIndex', src.attributes.skinIndex.clone())
  g.setAttribute('skinWeight', src.attributes.skinWeight.clone())
  if (src.index) g.setIndex(src.index.clone())
  const o = mergeVertices(g, 1e-4)
  o.computeVertexNormals()
  const p = o.attributes.position
  const n = o.attributes.normal
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + n.getX(i) * w, p.getY(i) + n.getY(i) * w, p.getZ(i) + n.getZ(i) * w)
  const line = new THREE.SkinnedMesh(o, lineMat)
  line.bind(m.skeleton, m.bindMatrix)
  line.frustumCulled = false
  return line
}

/** 뼈대까지 거친 뒤 메시가 몇 배로 커지는지 잰다. 파일마다 뼈와 메시의 단위가 달라서 직접 잰다. */
function skinScale(m: THREE.SkinnedMesh) {
  const size = (b: THREE.Box3) => b.getSize(new THREE.Vector3()).length()
  return size(new THREE.Box3().setFromObject(m, true)) / size(new THREE.Box3().setFromBufferAttribute(m.geometry.attributes.position as THREE.BufferAttribute))
}

export async function loadModel(def: ModelDef): Promise<Hero> {
  const { scene: model } = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + def.url)
  model.scale.setScalar(def.scale)
  model.rotation.y = Math.PI // 원본은 +Z를, 게임은 -Z를 앞으로 본다.
  model.updateMatrixWorld(true)

  const mat = toon()
  mat.vertexColors = false
  const skins: THREE.SkinnedMesh[] = []
  model.traverse((o) => {
    if (o instanceof THREE.SkinnedMesh) skins.push(o)
  })
  for (const m of skins) {
    const old = m.material as THREE.MeshStandardMaterial
    // 가장 큰 텍스처를 쓰는 몸통 재질이 피격 때 번쩍인다.
    const own = old.map && !old.alphaTest ? mat : mat.clone()
    own.map = old.map
    own.color.copy(old.color)
    own.alphaTest = old.alphaTest
    m.material = own
    m.castShadow = true
    m.frustumCulled = false
    if (!old.alphaTest) m.parent!.add(outline(m, def.line / skinScale(m)))
  }
  return bindHero(model, def, mat)
}

/** 동작 데이터의 한 순간을 out에 weight만큼 더한다. t는 0에서 1까지 도는 위상이다. */
function sample(clip: number[], t: number, weight: number, out: Float32Array) {
  if (weight < 0.001) return
  const n = clip.length / STRIDE
  const f = (((t % 1) + 1) % 1) * n
  const a = Math.floor(f) % n
  const b = (a + 1) % n
  const k = f - Math.floor(f)
  for (let i = 0; i < STRIDE; i++) out[i] += (clip[a * STRIDE + i] * (1 - k) + clip[b * STRIDE + i] * k) * 0.001 * weight
}

/** 이름 붙은 뼈를 가진 모델을 게임이 다루는 관절에 연결한다. 모델은 이미 -Z를 보고 있어야 한다. */
export function bindHero(model: THREE.Object3D, def: Bones, mat: THREE.MeshToonMaterial): Hero {
  const group = (parent: THREE.Object3D) => {
    const g = new THREE.Group()
    parent.add(g)
    return g
  }
  const root = new THREE.Group()
  const body = group(root)
  const waist = group(body) // 걸음에 따라 상체 전체를 움직인다. 총도 함께 움직인다.
  const torso = group(waist)
  const [head, armL, armR, tail] = [group(torso), group(torso), group(torso), group(torso)]
  const [legL, legR] = [group(body), group(body)]
  body.add(model)
  root.updateMatrixWorld(true)

  const bone = (n: string) => {
    const b = model.getObjectByName(n)
    if (!b) throw new Error(`뼈를 찾지 못했다: ${n}`)
    return b
  }
  const at = (n: string) => bone(n).getWorldPosition(new THREE.Vector3())
  const base = at(def.spine)
  waist.position.copy(base)
  head.position.copy(at(def.head)).sub(base)
  ;[armL, armR].forEach((g, i) => g.position.copy(at(def.arms[i][0])).sub(base))

  /** body를 기준으로 한 회전. 크기의 영향을 받지 않게 회전만 곱한다. */
  const chain = (o: THREE.Object3D, out: THREE.Quaternion) => {
    out.identity()
    for (let p: THREE.Object3D | null = o; p && p !== body; p = p.parent) out.premultiply(p.quaternion)
    return out
  }
  interface Joint { bone: THREE.Object3D; rest: THREE.Quaternion; bend: THREE.Quaternion }
  /** 처음 자세가 axis 방향이면 똑바로 아래를 보게 맞춘다. */
  const joint = (name: string, axis?: THREE.Vector3): Joint => {
    const rest = chain(bone(name), new THREE.Quaternion())
    if (axis) rest.premultiply(new THREE.Quaternion().setFromUnitVectors(axis.normalize(), DOWN))
    return { bone: bone(name), rest, bend: new THREE.Quaternion() }
  }
  const inv = new THREE.Quaternion()
  const to = new THREE.Quaternion()
  /** 뼈가 body 기준으로 turn만큼 돌아간 자세가 되게 한다. 부모부터 차례로 불러야 한다. */
  const pose = (j: Joint, turn: THREE.Quaternion) => {
    to.copy(turn).multiply(j.bend).multiply(j.rest)
    j.bone.quaternion.copy(chain(j.bone.parent!, inv).invert().multiply(to))
  }

  const hips = joint(def.hips)
  const hipsRest = hips.bone.position.clone()
  const toHips = hips.bone.parent!.matrixWorld.clone().invert().setPosition(0, 0, 0)
  const spine = joint(def.spine)
  const skull = joint(def.head)
  const tailJ = def.tail ? joint(def.tail) : undefined
  const arms = [armL, armR].map((g, i) => {
    const [a, b, c] = def.arms[i].map(at)
    const out = def.elbow * (i ? 1 : -1)
    const up = joint(def.arms[i][0], b.clone().sub(a))
    const fore = joint(def.arms[i][1], c.clone().sub(b))
    up.bend.setFromAxisAngle(Z, out)
    // 손은 어깨에서 곧게 뻗은 선 위로 돌아온다.
    fore.bend.setFromAxisAngle(Z, -Math.asin(Math.min(1, (Math.sin(out) * a.distanceTo(b)) / b.distanceTo(c))))
    return { g, up, fore }
  })
  const legs = def.legs.map((names) => {
    const [a, b, c] = names.map(at)
    return [joint(names[0], b.clone().sub(a)), joint(names[1], c.clone().sub(b)), joint(names[2])]
  })
  const [ha, hb, hc] = def.legs[0].map(at)
  const legLen = ha.distanceTo(hb) + hb.distanceTo(hc)

  const [a, b, c] = def.arms[1].map(at)
  const upper = a.distanceTo(b)
  const lower = b.distanceTo(c)
  const side = Math.sin(def.elbow) * upper
  const grip = Math.cos(def.elbow) * upper + Math.sqrt(Math.max(0, lower ** 2 - side ** 2)) + 0.05

  const { damp, clamp, lerp } = THREE.MathUtils
  const buf = new Float32Array(STRIDE)
  const q = new THREE.Quaternion()
  const q2 = new THREE.Quaternion()
  const yaw = new THREE.Quaternion()
  const e = new THREE.Euler()
  const shift = new THREE.Vector3()
  const read = (i: number, out: THREE.Quaternion) => out.fromArray(buf, 3 + i * 4).normalize()
  let phase = 0
  let time = 0
  let moving = 0 // 0은 서 있음, 1은 걷거나 뜀
  let gait = 0 // 0은 걷기, 1은 달리기
  let way = 0 // 다리가 향하는 방향
  const lag = { x: 0, z: 0 } // 몸이 뒤늦게 따라오는 속도
  let roll = 0
  let calm = 0

  return {
    root, body, torso, head, armL, armR, legL, legR, tail, mat, grip,
    cross: Math.atan((armR.position.x - armL.position.x) / (grip + 0.2)),
    detail: () => {},
    sync: (dt, m) => {
      time += dt
      moving = damp(moving, clamp(m.speed / 1.1, 0, 1), 12, dt)
      gait = damp(gait, clamp((m.speed - 1.9) / 1.9, 0, 1), 9, dt)
      calm = damp(calm, m.aim, 12, dt)
      // 뒤로 갈 때는 걸음을 거꾸로 돌리고, 옆으로 갈 때는 다리만 그쪽으로 튼다.
      const back = Math.abs(m.dir) > 1.8
      const want = m.speed < 0.3 ? 0 : back ? m.dir - Math.sign(m.dir) * Math.PI : m.dir
      way = damp(way, want, 10, dt)
      // 한 걸음 길이를 속도에 맞춰 발이 미끄러지지 않게 한다.
      phase += ((m.speed * dt) / (lerp(1.8, 3.95, gait) * legLen)) * (back ? -1 : 1)

      buf.fill(0)
      sample(IDLE, time / 2.6, 1 - moving, buf)
      sample(WALK, phase, moving * (1 - gait), buf)
      sample(RUN, phase, moving * gait, buf)

      // 출발하고 멈출 때, 방향을 틀 때 몸이 기운다.
      const vx = -Math.sin(m.dir) * m.speed
      const vz = -Math.cos(m.dir) * m.speed
      lag.x = damp(lag.x, vx, 5, dt)
      lag.z = damp(lag.z, vz, 5, dt)
      roll = damp(roll, clamp(m.turn, -8, 8) * m.speed * 0.006, 8, dt)
      const loose = 1 - calm * 0.7

      shift.set(buf[0], buf[1], buf[2]).multiplyScalar(legLen)
      waist.position.copy(base).add(shift)
      hips.bone.position.copy(hipsRest).add(shift.applyMatrix4(toHips))
      waist.quaternion.identity().slerp(read(1, q), loose)
      waist.quaternion.premultiply(q.setFromEuler(e.set(clamp(vz - lag.z, -4, 4) * 0.05 * loose, 0, (roll - clamp(vx - lag.x, -4, 4) * 0.04) * loose)))

      yaw.setFromAxisAngle(Y, way * 0.5)
      pose(hips, read(0, q).premultiply(yaw))
      pose(spine, chain(torso, q))
      // 머리는 몸통 흔들림을 덜 받아 시선이 안정된다.
      pose(skull, q.copy(torso.quaternion).multiply(head.quaternion).premultiply(q2.identity().slerp(waist.quaternion, 0.25)))
      if (tailJ) pose(tailJ, chain(tail, q))
      for (const { g, up, fore } of arms) {
        chain(g, q)
        pose(up, q)
        pose(fore, q)
      }
      yaw.setFromAxisAngle(Y, way)
      const k = m.kick
      legs.forEach((leg, i) => leg.forEach((j, n) => {
        read(3 + i * 3 + n, q).premultiply(yaw)
        // 발차기: 무릎부터 들어 올린 뒤 정강이를 뻗는다.
        if (i === 1 && k > 0) q.slerp(q2.setFromAxisAngle(X, n === 0 ? 1.7 * Math.sqrt(k) : 1.7 * Math.sqrt(k) - 1.6 * (1 - k)), Math.min(1, k * 4))
        pose(j, q)
      }))
    },
  }
}
