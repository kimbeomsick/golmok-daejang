// 구워 둔 동작(clips.ts)을 풀어서 재생한다.
import { CLIPS, ZCLIPS, type Raw } from './clips'

export type ClipName = keyof typeof CLIPS
interface Clip { sec: number; n: number; stride: number; data: Float32Array }
function open(r: Raw): Clip {
  const bytes = Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0))
  const data = Float32Array.from(new Int16Array(bytes.buffer), (v) => v / 10000)
  return { sec: r.sec, n: r.n, stride: data.length / r.n, data }
}
const clips = Object.fromEntries(Object.entries(CLIPS).map(([k, r]) => [k, open(r)])) as Record<ClipName, Clip>
const zclips = Object.fromEntries(Object.entries(ZCLIPS).map(([k, r]) => [k, open(r)])) as Record<keyof typeof ZCLIPS, Clip>
export const clipSec = (name: ClipName) => clips[name].sec

/** t초의 자세를 out에 적는다. */
function read(c: Clip, t: number, out: Float32Array) {
  const f = Math.min(1, Math.max(0, t / c.sec)) * (c.n - 1)
  const a = Math.min(c.n - 2, Math.floor(f))
  const k = f - a
  for (let i = 0; i < c.stride; i++) out[i] = c.data[a * c.stride + i] * (1 - k) + c.data[(a + 1) * c.stride + i] * k
}
export const readClip = (name: ClipName, t: number, out: Float32Array) => read(clips[name], t, out)
export const readZombie = (name: keyof typeof ZCLIPS, k: number, out: Float32Array) => read(zclips[name], k * zclips[name].sec, out)

export interface PlayOpts {
  speed?: number
  loop?: boolean
  hold?: boolean // 끝나면 마지막 자세로 멈춘다
  fade?: number // 이전 자세에서 넘어오는 시간
  then?: ClipName // 끝나면 이어서 되풀이할 동작
}
/** 동작 하나를 재생하는 층. weight만큼 원래 자세에 덮는다. */
export class Layer {
  name: ClipName | '' = ''
  weight = 0
  readonly now = new Float32Array(3 + 13 * 4)
  private from = new Float32Array(3 + 13 * 4)
  private t = 0
  private mix = 1
  private o: PlayOpts = {}

  play(name: ClipName, o: PlayOpts = {}) {
    // 다른 동작을 하던 중이면 그 자세에서 부드럽게 넘어간다.
    this.mix = this.weight > 0.01 ? 0 : 1
    this.from.set(this.now)
    this.name = name
    this.t = 0
    this.o = o
  }
  stop(now = false) {
    this.name = ''
    if (now) this.weight = 0
  }
  update(dt: number) {
    const fade = this.o.fade ?? 0.12
    this.weight = Math.min(1, Math.max(0, this.weight + (this.name ? dt : -dt) / fade))
    if (!this.name) return
    this.t += dt * (this.o.speed ?? 1)
    const sec = clips[this.name].sec
    if (this.t >= sec) {
      if (this.o.loop) this.t %= sec
      else if (this.o.then) this.play(this.o.then, { loop: true, fade: 0.25 })
      else if (!this.o.hold) return this.stop()
    }
    readClip(this.name as ClipName, this.t, this.now)
    if (this.mix >= 1) return
    this.mix = Math.min(1, this.mix + dt / fade)
    const [a, b, k] = [this.from, this.now, this.mix]
    for (let i = 0; i < 3; i++) b[i] = a[i] * (1 - k) + b[i] * k
    for (let i = 3; i < b.length; i += 4) {
      const s = a[i] * b[i] + a[i + 1] * b[i + 1] + a[i + 2] * b[i + 2] + a[i + 3] * b[i + 3] < 0 ? -1 : 1
      for (let j = i; j < i + 4; j++) b[j] = a[j] * (1 - k) + s * b[j] * k
    }
  }
}
