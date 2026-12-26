// 밸런스 수치는 전부 이 파일에 있다.
import type { Zombie } from './rig'

export interface Weapon {
  name: string
  dmg: number
  rate: number // 초당 발사 수
  auto: boolean
  mag: number
  reserve: number
  maxReserve: number
  pellets: number
  spread: number
  recoil: number
  reload: number
  knock: number
  shake: number
  pickup: number
}

export const WEAPONS: Weapon[] = [
  { name: '권총', dmg: 30, rate: 5.5, auto: false, mag: 12, reserve: Infinity, maxReserve: Infinity, pellets: 1, spread: 0.005, recoil: 0.022, reload: 1.1, knock: 2.5, shake: 0.22, pickup: 14 },
  { name: '돌격소총', dmg: 19, rate: 10, auto: true, mag: 30, reserve: 90, maxReserve: 210, pellets: 1, spread: 0.013, recoil: 0.013, reload: 1.7, knock: 1.6, shake: 0.17, pickup: 28 },
  { name: '샷건', dmg: 17, rate: 1.25, auto: false, mag: 6, reserve: 18, maxReserve: 42, pellets: 8, spread: 0.055, recoil: 0.07, reload: 2.1, knock: 3, shake: 0.55, pickup: 6 },
]

export const GRENADE = { start: 3, max: 5, fuse: 1.25, radius: 4.8, dmg: 280 }

export interface EnemyType {
  key: string
  species: Zombie
  hp: number
  speed: number
  dmg: number
  scale: number
  score: number
  xp: number
  stagger: number // 누적 피해가 이 값을 넘으면 비틀거린다
  ranged?: boolean
}

export const ENEMIES: Record<string, EnemyType> = {
  thug: { key: 'thug', species: 'raccoon', hp: 60, speed: 2.35, dmg: 10, scale: 1, xp: 1, score: 100, stagger: 50 },
  runner: { key: 'runner', species: 'cat', hp: 40, speed: 4.2, dmg: 7, scale: 0.88, xp: 1, score: 130, stagger: 28 },
  thrower: { key: 'thrower', species: 'rabbit', hp: 55, speed: 2.3, dmg: 9, scale: 0.95, xp: 2, score: 160, stagger: 40, ranged: true },
  tank: { key: 'tank', species: 'bear', hp: 300, speed: 1.95, dmg: 24, scale: 1.4, xp: 6, score: 400, stagger: 170 },
  boss: { key: 'boss', species: 'bear', hp: 1500, speed: 2.5, dmg: 32, scale: 1.95, xp: 40, score: 2000, stagger: 420 },
}

/** 시간(분)에 따른 등장 규칙. */
export const DIRECTOR = {
  alive: (min: number) => Math.min(42, 7 + min * 6),
  interval: (min: number) => Math.max(0.28, 1.15 - min * 0.13),
  hp: (min: number) => 1 + min * 0.16,
  speed: (min: number) => Math.min(1.3, 1 + min * 0.025),
  swarmEvery: 60,
  bossEvery: 180,
  pick(min: number) {
    const r = Math.random()
    if (min > 2.5 && r < 0.07) return 'tank'
    if (min > 1.5 && r < 0.17) return 'thrower'
    if (min > 0.6 && r < 0.42) return 'runner'
    return 'thug'
  },
}
export const xpNeed = (level: number) => Math.round(4 + level * 2.5 + level ** 1.6)

export interface Mods {
  dmg: number[]
  rate: number
  mag: number
  reload: number
  head: number
  kick: number
  speed: number
  loot: number
  leech: number
  boom: number
  magnet: number
}

export const newMods = (): Mods => ({
  dmg: [1, 1, 1], rate: 1, mag: 1, reload: 1, head: 2.2, kick: 1, speed: 1, loot: 1, leech: 0, boom: 0, magnet: 1,
})

export interface RunState {
  mods: Mods
  maxHp: number
  hp: number
  /** 자동으로 공격하는 능력의 단계. 0이면 아직 없다. */
  skills: { orbit: number; zap: number; pulse: number }
  reserve: number[]
  grenades: number
}

export interface Upgrade {
  icon: string
  name: string
  desc: string
  apply: (s: RunState) => void
}

export const UPGRADES: Upgrade[] = [
  { icon: '권총', name: '문방구 특제 탄', desc: '권총 피해 +40%', apply: (s) => (s.mods.dmg[0] *= 1.4) },
  { icon: '소총', name: '예비군의 기억', desc: '돌격소총 피해 +30%', apply: (s) => (s.mods.dmg[1] *= 1.3) },
  { icon: '샷건', name: '왕소금 산탄', desc: '샷건 피해 +35%', apply: (s) => (s.mods.dmg[2] *= 1.35) },
  { icon: '연사', name: '빨리빨리', desc: '모든 총 연사 속도 +18%', apply: (s) => (s.mods.rate *= 1.18) },
  { icon: '탄창', name: '대용량 탄창', desc: '탄창 크기 +35%', apply: (s) => (s.mods.mag *= 1.35) },
  { icon: '장전', name: '손은 눈보다 빠르다', desc: '장전 속도 +35%', apply: (s) => (s.mods.reload *= 1.35) },
  { icon: '머리', name: '매의 눈', desc: '헤드샷 피해 +35%', apply: (s) => (s.mods.head *= 1.35) },
  { icon: '발차기', name: '태권도 검은띠', desc: '발차기 피해 +60%, 범위 증가', apply: (s) => (s.mods.kick *= 1.6) },
  { icon: '이속', name: '삼선 슬리퍼', desc: '이동 속도 +12%', apply: (s) => (s.mods.speed *= 1.12) },
  { icon: '보급', name: '골목 인심', desc: '아이템이 나올 확률 +30%', apply: (s) => (s.mods.loot *= 1.3) },
  { icon: '흡수', name: '어묵 국물', desc: '적을 처치하면 체력 +0.5', apply: (s) => (s.mods.leech += 0.5) },
  { icon: '폭발', name: '가스 조심', desc: '헤드샷 처치 시 작은 폭발', apply: (s) => (s.mods.boom += 1) },
  { icon: '체력', name: '든든한 국밥', desc: '최대 체력 +25, 체력 전부 회복', apply: (s) => { s.maxHp += 25; s.hp = s.maxHp } },
  { icon: '꼬치', name: '회전 어묵꼬치', desc: '내 둘레를 도는 꼬치가 좀비를 때린다. 고를수록 늘어난다', apply: (s) => (s.skills.orbit += 1) },
  { icon: '번개', name: '끊어진 전깃줄', desc: '가까운 좀비에게 번개가 떨어진다. 고를수록 여러 마리를 친다', apply: (s) => (s.skills.zap += 1) },
  { icon: '국물', name: '매운 떡볶이 국물', desc: '주기적으로 사방의 좀비를 밀쳐 낸다. 고를수록 넓고 세진다', apply: (s) => (s.skills.pulse += 1) },
  { icon: '자석', name: '동네 마당발', desc: '구슬과 아이템을 끌어당기는 거리 +45%', apply: (s) => (s.mods.magnet *= 1.45) },
  { icon: '탄약', name: '탄약 상자', desc: '모든 예비 탄약을 가득 채운다', apply: (s) => WEAPONS.forEach((w, i) => (s.reserve[i] = w.maxReserve)) },
]
