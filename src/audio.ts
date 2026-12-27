// 모든 효과음을 WebAudio로 합성한다. 오디오 파일은 없다.
let ctx: AudioContext | null = null
let out: AudioNode
let master: GainNode | null = null
let volume = 1
/** 전체 음량. 0에서 1 */
export function setVolume(v: number) {
  volume = v
  if (master) master.gain.value = 0.55 * v
}
let noiseBuf: AudioBuffer

export function unlockAudio() {
  if (ctx) {
    void ctx.resume()
    return
  }
  ctx = new AudioContext()
  const comp = ctx.createDynamicsCompressor()
  master = ctx.createGain()
  master.gain.value = 0.55 * volume
  master.connect(comp).connect(ctx.destination)
  out = master
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
  const d = noiseBuf.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1

  // 밤 골목의 낮은 바람 소리
  const wind = ctx.createBufferSource()
  wind.buffer = noiseBuf
  wind.loop = true
  const f = ctx.createBiquadFilter()
  f.type = 'lowpass'
  f.frequency.value = 180
  const g = ctx.createGain()
  g.gain.value = 0.12
  wind.connect(f).connect(g).connect(out)
  wind.start()
}

let far = 1
/** 멀리서 나는 소리. 0에서 1 사이로 작게 들린다. */
export function faint(k: number, play: () => void) {
  if (k < 0.04) return
  far = Math.min(1, k)
  play()
  far = 1
}

function env(gain: number, dur: number, at: number) {
  const g = ctx!.createGain()
  g.gain.setValueAtTime(gain * far, at)
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur)
  g.connect(out)
  return g
}

function noise(dur: number, freq: number, gain: number, type: BiquadFilterType = 'lowpass', delay = 0) {
  if (!ctx) return
  const at = ctx.currentTime + delay
  const s = ctx.createBufferSource()
  s.buffer = noiseBuf
  const f = ctx.createBiquadFilter()
  f.type = type
  f.frequency.setValueAtTime(freq, at)
  if (type === 'lowpass') f.frequency.exponentialRampToValueAtTime(Math.max(60, freq * 0.15), at + dur)
  s.connect(f).connect(env(gain, dur, at))
  s.start(at, Math.random() * 0.5, dur)
}

function tone(from: number, to: number, dur: number, gain: number, type: OscillatorType = 'sine', delay = 0) {
  if (!ctx) return
  const at = ctx.currentTime + delay
  const o = ctx.createOscillator()
  o.type = type
  o.frequency.setValueAtTime(from, at)
  o.frequency.exponentialRampToValueAtTime(to, at + dur)
  o.connect(env(gain, dur, at))
  o.start(at)
  o.stop(at + dur)
}

export const sfx = {
  shoot(weapon: number) {
    if (weapon === 4) return noise(0.16, 1500, 0.4, 'bandpass')
    if (weapon === 5) {
      tone(180, 60, 0.16, 0.9, 'sine')
      noise(0.45, 2600, 0.45, 'bandpass')
      return tone(700, 2100, 0.4, 0.1, 'sine', 0.05)
    }
    // 날카로운 파열음, 묵직한 저음, 골목 벽에 부딪혀 돌아오는 울림을 겹친다.
    const [crack, body, sub, tail] = [[0.95, 0.8, 0.9, 0.16], [0.8, 0.7, 0.8, 0.1], [1.2, 1.3, 1.5, 0.3], [1.4, 1.2, 1.3, 0.42]][weapon]
    noise(0.035, 3800, crack, 'highpass')
    noise(weapon === 2 ? 0.3 : 0.13, weapon === 2 ? 2600 : 3600, body)
    tone(weapon === 2 ? 150 : 210, 34, weapon === 2 ? 0.34 : 0.15, sub, 'sine')
    tone(420, 70, 0.05, body * 0.6, 'square')
    noise(0.3, 1300, tail, 'lowpass', 0.09)
    noise(0.4, 800, tail * 0.6, 'lowpass', 0.2)
    if (weapon === 2) {
      noise(0.06, 2400, 0.4, 'bandpass', 0.4)
      noise(0.06, 1800, 0.4, 'bandpass', 0.52)
    }
  },
  empty: () => noise(0.04, 3200, 0.3, 'bandpass'),
  reloadOut: () => noise(0.07, 1500, 0.5, 'bandpass'),
  reloadIn() {
    noise(0.06, 2400, 0.6, 'bandpass')
    noise(0.08, 3400, 0.5, 'bandpass', 0.11)
  },
  hit() {
    noise(0.09, 1100, 0.9)
    tone(170, 48, 0.1, 0.7)
    tone(1050, 700, 0.035, 0.12, 'square')
  },
  head() {
    tone(1700, 1200, 0.12, 0.25, 'square')
    noise(0.16, 1500, 1.1)
    tone(130, 38, 0.16, 0.9)
  },
  kill(combo: number) {
    // 연속 처치가 쌓일수록 음이 올라간다.
    const f = 330 * Math.pow(2, Math.min(combo, 14) / 12)
    tone(f, f, 0.12, 0.25, 'triangle')
    tone(f * 1.5, f * 1.5, 0.18, 0.22, 'triangle', 0.06)
  },
  whoosh: () => noise(0.18, 900, 0.4, 'bandpass'),
  punch(hook: boolean) {
    noise(0.05, 2600, 0.7, 'bandpass')
    noise(0.14, 700, 1.2)
    tone(hook ? 150 : 190, 42, hook ? 0.2 : 0.13, 1, 'sine')
  },
  roar() {
    tone(120, 48, 1.4, 0.4, 'sawtooth')
    tone(127, 44, 1.3, 0.3, 'square')
    noise(1.3, 700, 0.7, 'bandpass')
  },
  boom() {
    noise(0.9, 2200, 1.4)
    tone(90, 22, 0.8, 1.3, 'sine')
  },
  hurt() {
    tone(260, 90, 0.2, 0.5, 'sawtooth')
    noise(0.1, 900, 0.5)
  },
  xp(step: number) {
    const f = 700 * Math.pow(2, Math.min(step, 12) / 12)
    tone(f, f, 0.06, 0.09, 'triangle')
  },
  coin: () => tone(1320, 1760, 0.07, 0.08, 'triangle'),
  zap() {
    noise(0.16, 4200, 0.5, 'highpass')
    tone(1400, 120, 0.16, 0.25, 'sawtooth')
  },
  growl(gain = 1) {
    const f = 75 + Math.random() * 45
    tone(f, f * 0.7, 0.9, 0.13 * gain, 'sawtooth')
    tone(f * 1.04, f * 0.62, 0.8, 0.1 * gain, 'square')
    noise(0.8, 420, 0.22 * gain, 'bandpass')
  },
  pin() {
    noise(0.04, 5000, 0.4, 'bandpass')
    tone(2200, 1800, 0.06, 0.1, 'square', 0.03)
  },
  bounce: () => tone(900, 600, 0.05, 0.2, 'triangle'),
  pickup() {
    tone(660, 660, 0.07, 0.2, 'triangle')
    tone(990, 990, 0.1, 0.2, 'triangle', 0.06)
  },
  wave() {
    tone(82, 80, 1.3, 0.5, 'sawtooth')
    tone(123, 120, 1.3, 0.3, 'sawtooth', 0.12)
  },
  clear() {
    ;[523, 659, 784, 1046].forEach((f, i) => tone(f, f, 0.25, 0.22, 'triangle', i * 0.09))
  },
  over() {
    ;[392, 330, 262, 196].forEach((f, i) => tone(f, f * 0.97, 0.4, 0.3, 'triangle', i * 0.18))
  },
  ui: () => tone(520, 620, 0.05, 0.15, 'triangle'),
}
