// 외부 GLB 캐릭터를 게임의 Rig에 연결한다. 게임은 rig.armR 같은 빈 관절만 돌리고, sync가 그 회전을 진짜 뼈에 옮긴다.
import * as THREE from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { outlineMat, toon, type Rig } from './rig'

interface ModelDef {
  url: string
  scale: number
  line: number // 외곽선 두께(m)
  spine: string
  head: string
  arms: [string, string, string][] // 왼쪽, 오른쪽의 위팔, 아래팔, 손
  legs: [string, string][] // 왼쪽, 오른쪽의 허벅지, 정강이
  tail?: string
  elbow: number // 팔이 몸을 뚫지 않게 팔꿈치를 바깥으로 벌리는 각도
}

export const MODELS: Record<'raven' | 'cordelia' | 'sunny' | 'goth', ModelDef> = {
  raven: {
    url: 'models/raven.glb', scale: 1.02, line: 0.006, elbow: 0.3, spine: 'Spine02', head: 'Head',
    arms: [['LeftArm', 'LeftForeArm', 'LeftHand'], ['RightArm', 'RightForeArm', 'RightHand']],
    legs: [['LeftUpLeg', 'LeftLeg'], ['RightUpLeg', 'RightLeg']],
  },
  cordelia: {
    url: 'models/cordelia.glb', scale: 0.0049, line: 0.004, elbow: 0.75, spine: 'spine001', head: 'spine006',
    arms: [['upper_armL', 'forearmL', 'handL'], ['upper_armR', 'forearmR', 'handR']],
    legs: [['thighL', 'shinL'], ['thighR', 'shinR']],
  },
  sunny: {
    url: 'models/sunny.glb', scale: 1.68, line: 0.007, elbow: 0.35, spine: 'Spine', head: 'Head', tail: 'Tail',
    arms: [['UpperArmL', 'ForearmL', 'HandL'], ['UpperArmR', 'ForearmR', 'HandR']],
    legs: [['ThighL', 'ShinL'], ['ThighR', 'ShinR']],
  },
  goth: {
    url: 'models/goth.glb', scale: 1.68, line: 0.007, elbow: 0.35, spine: 'Spine', head: 'Head',
    arms: [['UpperArmL', 'ForearmL', 'HandL'], ['UpperArmR', 'ForearmR', 'HandR']],
    legs: [['ThighL', 'ShinL'], ['ThighR', 'ShinR']],
  },
}

// 겹쳐 있는 안쪽 면의 외곽선이 옷 위로 비치지 않게 살짝 뒤로 민다.
const lineMat = outlineMat.clone()
lineMat.polygonOffset = true
lineMat.polygonOffsetUnits = 8000

const DOWN = new THREE.Vector3(0, -1, 0)
const X = new THREE.Vector3(1, 0, 0)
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

export async function loadModel(def: ModelDef): Promise<Rig> {
  const { scene: model } = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + def.url)
  const group = (parent: THREE.Object3D) => {
    const g = new THREE.Group()
    parent.add(g)
    return g
  }
  const root = new THREE.Group()
  const body = group(root)
  const torso = group(body)
  const [head, armL, armR, tail] = [group(torso), group(torso), group(torso), group(torso)]
  const [legL, legR] = [group(body), group(body)]

  model.scale.setScalar(def.scale)
  model.rotation.y = Math.PI // 원본은 +Z를, 게임은 -Z를 앞으로 본다.
  body.add(model)
  root.updateMatrixWorld(true)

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

  const bone = (n: string) => {
    const b = model.getObjectByName(n)
    if (!b) throw new Error(`뼈를 찾지 못했다: ${n}`)
    return b
  }
  const at = (n: string) => bone(n).getWorldPosition(new THREE.Vector3())
  torso.position.copy(at(def.spine))
  head.position.copy(at(def.head)).sub(torso.position)
  ;[armL, armR].forEach((g, i) => g.position.copy(at(def.arms[i][0])).sub(torso.position))
  ;[legL, legR].forEach((g, i) => g.position.copy(at(def.legs[i][0])))

  /** body를 기준으로 한 회전. 늘고 줄어드는 크기의 영향을 받지 않게 회전만 곱한다. */
  const chain = (o: THREE.Object3D, out: THREE.Quaternion) => {
    out.identity()
    for (let p: THREE.Object3D | null = o; p && p !== body; p = p.parent) out.premultiply(p.quaternion)
    return out
  }
  interface Joint { bone: THREE.Object3D; from: THREE.Object3D; rest: THREE.Quaternion; bend: THREE.Quaternion }
  const joints: Joint[] = []
  /** 처음 자세가 axis 방향이면 똑바로 아래를 보게 맞춘다. */
  const joint = (name: string, from: THREE.Object3D, axis?: THREE.Vector3) => {
    const rest = chain(bone(name), new THREE.Quaternion())
    if (axis) rest.premultiply(new THREE.Quaternion().setFromUnitVectors(axis.normalize(), DOWN))
    const j: Joint = { bone: bone(name), from, rest, bend: new THREE.Quaternion() }
    joints.push(j)
    return j
  }
  joint(def.spine, torso)
  joint(def.head, head)
  if (def.tail) joint(def.tail, tail)
  ;[armL, armR].forEach((g, i) => {
    const [a, b, c] = def.arms[i].map(at)
    const out = def.elbow * (i ? 1 : -1)
    joint(def.arms[i][0], g, b.clone().sub(a)).bend.setFromAxisAngle(Z, out)
    // 손은 어깨에서 곧게 뻗은 선 위로 돌아온다.
    joint(def.arms[i][1], g, c.clone().sub(b)).bend.setFromAxisAngle(Z, -Math.asin(Math.min(1, (Math.sin(out) * a.distanceTo(b)) / b.distanceTo(c))))
  })
  const legs = [legL, legR].map((g, i) => {
    joint(def.legs[i][0], g)
    return { g, shin: joint(def.legs[i][1], g), last: 0, knee: 0 }
  })
  const [a, b, c] = def.arms[1].map(at)

  const q = new THREE.Quaternion()
  const upper = a.distanceTo(b)
  const lower = b.distanceTo(c)
  const side = Math.sin(def.elbow) * upper
  const grip = Math.cos(def.elbow) * upper + Math.sqrt(Math.max(0, lower ** 2 - side ** 2)) + 0.05
  return {
    root, body, torso, head, armL, armR, legL, legR, tail, mat,
    grip,
    cross: Math.atan((armR.position.x - armL.position.x) / (grip + 0.2)),
    bounce: 0.35,
    detail: () => {},
    sync: (dt) => {
      // 다리가 앞으로 나갈 때 무릎을 굽힌다.
      for (const l of legs) {
        const v = dt > 0 ? (l.g.rotation.x - l.last) / dt : 0
        l.last = l.g.rotation.x
        l.knee = THREE.MathUtils.damp(l.knee, THREE.MathUtils.clamp(v * 0.13, 0, 1.3), 16, dt)
        l.shin.bend.setFromAxisAngle(X, -l.knee)
      }
      for (const j of joints) {
        chain(j.from, q).multiply(j.bend).multiply(j.rest)
        j.bone.quaternion.copy(chain(j.bone.parent!, new THREE.Quaternion()).invert().multiply(q))
      }
    },
  }
}
