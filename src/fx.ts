// 게임주스: 파티클, 예광탄, 화면 흔들림, 히트스톱, 피해 숫자.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const MAX = 500
interface P {
  x: number; y: number; z: number
  vx: number; vy: number; vz: number
  life: number; max: number; size: number; grav: number; spin: number
}

export class Fx {
  trauma = 0
  shakeScale = 1 // 설정에서 고른 화면 흔들림 세기
  private stop = 0
  private slow = 0
  private slowScale = 1
  private parts: P[] = []
  private next = 0
  private mesh: THREE.InstancedMesh
  private tracers: { m: THREE.Mesh; life: number }[] = []
  private tNext = 0
  private flash: THREE.Mesh
  private flashLight: THREE.PointLight
  private flashT = 0
  private nums: { el: HTMLElement; pos: THREE.Vector3; t: number }[] = []
  private nNext = 0
  private holes: THREE.InstancedMesh
  private hNext = 0
  private rings: { m: THREE.Mesh; t: number; size: number }[] = []

  constructor(private scene: THREE.Scene, layer: HTMLElement) {
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), MAX)
    this.mesh.frustumCulled = false
    const zero = new THREE.Matrix4().makeScale(0, 0, 0)
    for (let i = 0; i < MAX; i++) {
      this.parts.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 0, grav: 0, spin: 0 })
      this.mesh.setMatrixAt(i, zero)
      this.mesh.setColorAt(i, new THREE.Color(1, 1, 1))
    }
    scene.add(this.mesh)
    this.holes = new THREE.InstancedMesh(
      new THREE.CircleGeometry(0.055, 7),
      new THREE.MeshBasicMaterial({ color: 0x15121a, polygonOffset: true, polygonOffsetFactor: -2 }),
      80,
    )
    this.holes.frustumCulled = false
    for (let i = 0; i < 80; i++) this.holes.setMatrixAt(i, zero)
    scene.add(this.holes)
    const tg = new THREE.BoxGeometry(0.03, 0.03, 1)
    tg.translate(0, 0, 0.5)
    for (let i = 0; i < 24; i++) {
      const m = new THREE.Mesh(tg, new THREE.MeshBasicMaterial({ color: 0xffe6a0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }))
      m.visible = false
      scene.add(m)
      this.tracers.push({ m, life: 0 })
    }
    // 여러 갈래로 터지는 총구 화염
    const spikes = [0, 1, 2, 3, 4].map((i) => {
      const g = new THREE.ConeGeometry(0.055, i ? 0.34 : 0.6, 4)
      g.translate(0, i ? 0.15 : 0.28, 0)
      g.rotateX(-Math.PI / 2)
      if (i) g.rotateX(0.9)
      return g.rotateZ((i * Math.PI) / 2)
    })
    this.flash = new THREE.Mesh(mergeGeometries([new THREE.IcosahedronGeometry(0.1).deleteAttribute('uv'), ...spikes.map((g) => g.toNonIndexed().deleteAttribute('uv'))]), new THREE.MeshBasicMaterial({ color: 0xfff0b0 }))
    this.flash.visible = false
    this.flashLight = new THREE.PointLight(0xffc060, 0, 12, 1.6)
    scene.add(this.flash, this.flashLight)
    for (let i = 0; i < 28; i++) {
      const el = document.createElement('div')
      el.className = 'dmg'
      layer.appendChild(el)
      this.nums.push({ el, pos: new THREE.Vector3(), t: 0 })
    }
  }

  shake(v: number) {
    this.trauma = Math.min(1, this.trauma + v)
  }
  hitstop(sec: number) {
    this.stop = Math.max(this.stop, sec)
  }
  slowmo(sec: number, scale: number) {
    this.slow = sec
    this.slowScale = scale
  }
  /** 실제 시간을 받아서 게임 시간 배율을 돌려준다. */
  timeScale(real: number) {
    if (this.stop > 0) {
      this.stop -= real
      return 0.03
    }
    if (this.slow > 0) {
      this.slow -= real
      return this.slowScale
    }
    return 1
  }

  burst(at: THREE.Vector3, n: number, color: number, speed: number, size: number, life = 0.6, grav = 12, dir?: THREE.Vector3) {
    const c = new THREE.Color()
    for (let i = 0; i < n; i++) {
      const p = this.parts[this.next]
      p.x = at.x; p.y = at.y; p.z = at.z
      const s = speed * (0.3 + Math.random() * 0.7)
      const a = Math.random() * Math.PI * 2
      const u = Math.random() * 2 - 1
      const r = Math.sqrt(1 - u * u)
      p.vx = Math.cos(a) * r * s + (dir ? dir.x * speed : 0)
      p.vy = u * s + (dir ? dir.y * speed : speed * 0.35)
      p.vz = Math.sin(a) * r * s + (dir ? dir.z * speed : 0)
      p.life = p.max = life * (0.6 + Math.random() * 0.6)
      p.size = size * (0.5 + Math.random() * 0.8)
      p.grav = grav
      p.spin = Math.random() * 20 - 10
      this.mesh.setColorAt(this.next, c.set(color).multiplyScalar(0.75 + Math.random() * 0.45))
      this.next = (this.next + 1) % MAX
    }
    this.mesh.instanceColor!.needsUpdate = true
  }

  tracer(a: THREE.Vector3, b: THREE.Vector3) {
    const t = this.tracers[this.tNext]
    this.tNext = (this.tNext + 1) % this.tracers.length
    t.m.position.copy(a)
    t.m.lookAt(b)
    t.m.scale.set(1, 1, a.distanceTo(b))
    t.m.visible = true
    t.life = 0.07
  }

  /** 벽에 남는 총알 자국. */
  hole(at: THREE.Vector3, n: THREE.Vector3) {
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n)
    const m = new THREE.Matrix4().compose(at.clone().addScaledVector(n, 0.012), q, new THREE.Vector3().setScalar(0.7 + Math.random() * 0.6))
    this.holes.setMatrixAt(this.hNext, m)
    this.holes.instanceMatrix.needsUpdate = true
    this.hNext = (this.hNext + 1) % 80
  }

  clearHoles() {
    const zero = new THREE.Matrix4().makeScale(0, 0, 0)
    for (let i = 0; i < 80; i++) this.holes.setMatrixAt(i, zero)
    this.holes.instanceMatrix.needsUpdate = true
  }

  muzzle(at: THREE.Vector3, big: number, dir?: THREE.Vector3) {
    this.flash.position.copy(at)
    this.flash.scale.setScalar(big * (0.8 + Math.random() * 0.5))
    if (dir) this.flash.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), dir)
    this.flash.rotateZ(Math.random() * 6)
    this.flash.visible = true
    this.flashLight.position.copy(at)
    this.flashLight.intensity = 13 * big
    this.flashT = 0.045
  }

  ring(at: THREE.Vector3, size: number, color: number) {
    const m = new THREE.Mesh(
      new THREE.RingGeometry(0.8, 1, 28),
      new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, depthWrite: false }),
    )
    m.rotation.x = -Math.PI / 2
    m.position.set(at.x, 0.08, at.z)
    this.scene.add(m)
    this.rings.push({ m, t: 0, size })
  }

  number(at: THREE.Vector3, text: string, cls: string) {
    const n = this.nums[this.nNext]
    this.nNext = (this.nNext + 1) % this.nums.length
    n.pos.copy(at)
    n.pos.x += (Math.random() - 0.5) * 0.4
    n.pos.y += Math.random() * 0.3
    n.t = 0.7
    n.el.textContent = text
    n.el.className = 'dmg ' + cls
  }

  update(dt: number, real: number, cam: THREE.PerspectiveCamera) {
    this.trauma = Math.max(0, this.trauma - real * 1.7)
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const e = new THREE.Euler()
    const v = new THREE.Vector3()
    const s = new THREE.Vector3()
    for (let i = 0; i < MAX; i++) {
      const p = this.parts[i]
      if (p.max === 0) continue
      p.life -= dt
      if (p.life <= 0) {
        p.max = 0
        this.mesh.setMatrixAt(i, m.makeScale(0, 0, 0))
        continue
      }
      p.vy -= p.grav * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.z += p.vz * dt
      if (p.y < 0.03) {
        p.y = 0.03
        p.vy *= -0.4
        p.vx *= 0.6
        p.vz *= 0.6
      }
      const a = p.life * p.spin
      m.compose(v.set(p.x, p.y, p.z), q.setFromEuler(e.set(a, a * 0.7, 0)), s.setScalar(p.size * Math.min(1, (p.life / p.max) * 2)))
      this.mesh.setMatrixAt(i, m)
    }
    this.mesh.instanceMatrix.needsUpdate = true

    for (const t of this.tracers) {
      if (!t.m.visible) continue
      t.life -= dt
      ;(t.m.material as THREE.MeshBasicMaterial).opacity = Math.max(0, t.life / 0.07)
      if (t.life <= 0) t.m.visible = false
    }
    if (this.flashT > 0) {
      this.flashT -= real
      if (this.flashT <= 0) {
        this.flash.visible = false
        this.flashLight.intensity = 0
      }
    }
    this.rings = this.rings.filter((r) => {
      r.t += dt * 3
      r.m.scale.setScalar(r.size * (1 - (1 - Math.min(1, r.t)) ** 3))
      const mat = r.m.material as THREE.MeshBasicMaterial
      mat.opacity = Math.max(0, 1 - r.t)
      if (r.t < 1) return true
      this.scene.remove(r.m)
      r.m.geometry.dispose()
      mat.dispose()
      return false
    })
    for (const n of this.nums) {
      if (n.t <= 0) continue
      n.t -= real
      n.pos.y += real * 1.1
      v.copy(n.pos).project(cam)
      const show = n.t > 0 && v.z < 1
      n.el.style.opacity = show ? String(Math.min(1, n.t * 3)) : '0'
      const pop = 1 + Math.max(0, n.t - 0.55) * 5
      n.el.style.transform = `translate(${((v.x + 1) / 2) * innerWidth}px,${((1 - v.y) / 2) * innerHeight}px) translate(-50%,-50%) scale(${pop})`
    }
  }
}
