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
  pierce?: boolean // 좀비를 뚫고 지나간다
  chain?: boolean // 맞은 좀비 둘레로 번개가 튄다
  range?: number // 불길이 닿는 거리
  volley?: number // 한 번에 쏘는 폭죽 수
}

export const WEAPONS: Weapon[] = [
  { name: '권총', dmg: 30, rate: 5.5, auto: false, mag: 12, reserve: Infinity, maxReserve: Infinity, pellets: 1, spread: 0.005, recoil: 0.022, reload: 1.1, knock: 2.5, shake: 0.22, pickup: 14 },
  { name: '돌격소총', dmg: 19, rate: 10, auto: true, mag: 30, reserve: 90, maxReserve: 210, pellets: 1, spread: 0.013, recoil: 0.013, reload: 1.7, knock: 1.6, shake: 0.17, pickup: 28 },
  { name: '샷건', dmg: 17, rate: 1.25, auto: false, mag: 6, reserve: 18, maxReserve: 42, pellets: 8, spread: 0.055, recoil: 0.07, reload: 2.1, knock: 3, shake: 0.55, pickup: 6 },
  { name: '사냥총', dmg: 150, rate: 1.15, auto: false, mag: 5, reserve: 20, maxReserve: 35, pellets: 1, spread: 0.002, recoil: 0.06, reload: 2, knock: 6, shake: 0.5, pickup: 5, pierce: true },
  { name: '가스 토치', dmg: 14, rate: 9, auto: true, mag: 60, reserve: 120, maxReserve: 240, pellets: 0, spread: 0.03, recoil: 0.002, reload: 1.9, knock: 0.5, shake: 0.04, pickup: 40 },
  { name: '폭죽 발사기', dmg: 170, rate: 1.5, auto: false, mag: 4, reserve: 12, maxReserve: 24, pellets: 0, spread: 0.01, recoil: 0.05, reload: 2.3, knock: 8, shake: 0.4, pickup: 4 },
]
export const TORCH = { range: 5.4, angle: 0.4 }
export const ROCKET = { radius: 3.4, speed: 21 }

export const ROLL = { time: 0.5, speed: 8.5, cool: 0.45 }
/** 근접 공격. 잽과 훅을 번갈아 친다. */
export const MELEE = {
  reach: 1.7, // 좀비 몸 둘레부터 잰 거리
  jab: { time: 0.4, hit: 0.13, dmg: 38, knock: 4.5, stun: 0.7 },
  hook: { time: 0.58, hit: 0.17, dmg: 65, knock: 9, stun: 1.3 },
}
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
  cash: number // 떨어뜨리는 돈. 난이도 배속만큼 곱한다.
  stagger: number // 누적 피해가 이 값을 넘으면 비틀거린다
  ranged?: boolean
}

export const ENEMIES: Record<string, EnemyType> = {
  thug: { key: 'thug', species: 'raccoon', hp: 60, speed: 2.35, dmg: 10, scale: 1, xp: 1, cash: 1000, score: 100, stagger: 50 },
  runner: { key: 'runner', species: 'cat', hp: 40, speed: 4.2, dmg: 7, scale: 0.88, xp: 1, cash: 1200, score: 130, stagger: 28 },
  thrower: { key: 'thrower', species: 'rabbit', hp: 55, speed: 2.3, dmg: 9, scale: 0.95, xp: 2, cash: 1500, score: 160, stagger: 40, ranged: true },
  tank: { key: 'tank', species: 'bear', hp: 300, speed: 1.95, dmg: 24, scale: 1.4, xp: 6, cash: 5000, score: 400, stagger: 170 },
  boss: { key: 'boss', species: 'bear', hp: 1500, speed: 2.5, dmg: 32, scale: 1.95, xp: 40, cash: 25000, score: 2000, stagger: 420 },
  king: { key: 'king', species: 'bear', hp: 2600, speed: 2.6, dmg: 36, scale: 2.2, xp: 40, cash: 0, score: 10000, stagger: 520 },
}

/** 시간(분)에 따른 등장 규칙. */
export const DIRECTOR = {
  alive: (min: number) => Math.min(42, 7 + min * 6),
  interval: (min: number) => Math.max(0.28, 1.15 - min * 0.13),
  hp: (min: number) => 1 + min * 0.16,
  speed: (min: number) => Math.min(1.3, 1 + min * 0.025),
  swarmEvery: 60,
  bossEvery: 180,
  kingAt: 3, // 몇 번째 두목이 골목대장인지. 쓰러뜨리면 클리어다.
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
  roll: number // 구르는 거리와 다시 구를 수 있는 빠르기
  speed: number
  loot: number
  leech: number
  boom: number
  magnet: number
  regen: number // 초당 회복량
  armor: number // 받는 피해 배율
  crit: number // 두 배 피해가 날 확률
  frost: number // 맞은 좀비가 느려지는 비율
  xp: number
  revive: number // 남은 부활 횟수
}

export const newMods = (): Mods => ({
  dmg: WEAPONS.map(() => 1), rate: 1, mag: 1, reload: 1, head: 2.2, roll: 1, speed: 1, loot: 1, leech: 0, boom: 0, magnet: 1,
  regen: 0, armor: 1, crit: 0, frost: 0, xp: 1, revive: 0,
})

export interface RunState {
  mods: Mods
  maxHp: number
  hp: number
  /** 자동으로 공격하는 능력의 단계. 0이면 아직 없다. */
  skills: { orbit: number; zap: number; pulse: number; trail: number }
  /** 이번 판의 무기 수치. 진화하면 바뀐다. */
  guns: Weapon[]
  evolved: boolean[]
  /** 고른 강화 카드의 이름 */
  picks: string[]
  /** 무기를 가지고 있는지 */
  owned: boolean[]
  cash: number
  /** 이번 판에 번 돈과, 그중 이미 저금한 만큼 */
  earned: number
  banked: number
  /** 상점에서 산 강화 카드 수 */
  bought: number
  /** 갑옷 기사의 의뢰 */
  quest: { kind: 'head' | 'dodge' | 'combo'; need: number; have: number } | null
  reserve: number[]
  grenades: number
}

export interface Upgrade {
  icon: string
  name: string
  desc: string
  apply: (s: RunState) => void
  /** 카드가 나올 조건 */
  when?: (s: RunState) => boolean
}

export const UPGRADES: Upgrade[] = [
  { icon: '권총', name: '문방구 특제 탄', desc: '권총 피해 +40%', apply: (s) => (s.mods.dmg[0] *= 1.4) },
  { icon: '소총', name: '예비군의 기억', desc: '돌격소총 피해 +30%', when: (s) => s.owned[1], apply: (s) => (s.mods.dmg[1] *= 1.3) },
  { icon: '샷건', name: '왕소금 산탄', desc: '샷건 피해 +35%', when: (s) => s.owned[2], apply: (s) => (s.mods.dmg[2] *= 1.35) },
  { icon: '연사', name: '빨리빨리', desc: '모든 총 연사 속도 +18%', apply: (s) => (s.mods.rate *= 1.18) },
  { icon: '탄창', name: '대용량 탄창', desc: '탄창 크기 +35%', apply: (s) => (s.mods.mag *= 1.35) },
  { icon: '장전', name: '손은 눈보다 빠르다', desc: '장전 속도 +35%', apply: (s) => (s.mods.reload *= 1.35) },
  { icon: '머리', name: '매의 눈', desc: '헤드샷 피해 +35%', apply: (s) => (s.mods.head *= 1.35) },
  { icon: '회피', name: '낙법 유단자', desc: '구르는 거리 +12%, 다시 구르기까지 걸리는 시간 -30%', apply: (s) => (s.mods.roll *= 1.12) },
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
  { icon: '회복', name: '할머니 보약', desc: '체력이 1초에 0.6씩 회복된다', apply: (s) => (s.mods.regen += 0.6) },
  { icon: '방어', name: '겹겹이 내복', desc: '받는 피해 -15%', apply: (s) => (s.mods.armor *= 0.85) },
  { icon: '치명', name: '한 방 인생', desc: '모든 공격이 12% 확률로 두 배 피해를 준다', when: (s) => s.mods.crit < 0.6, apply: (s) => (s.mods.crit += 0.12) },
  { icon: '냉기', name: '팥빙수', desc: '맞은 좀비가 1.5초 동안 25% 느려진다', when: (s) => s.mods.frost < 0.7, apply: (s) => (s.mods.frost += 0.25) },
  { icon: '공부', name: '야간 자율 학습', desc: '경험치 +20%', apply: (s) => (s.mods.xp *= 1.2) },
  { icon: '부활', name: '엄마의 부름', desc: '쓰러지면 체력 절반으로 한 번 일어난다', when: (s) => !s.mods.revive, apply: (s) => (s.mods.revive = 1) },
  { icon: '불길', name: '쥐불놀이', desc: '지나간 자리에 불길이 남는다. 고를수록 뜨겁고 오래 탄다', apply: (s) => (s.skills.trail += 1) },
  { icon: '사냥총', name: '멧돼지 사냥꾼', desc: '사냥총 피해 +35%', when: (s) => s.owned[3], apply: (s) => (s.mods.dmg[3] *= 1.35) },
  { icon: '토치', name: '화력 조절 실패', desc: '가스 토치 피해 +35%', when: (s) => s.owned[4], apply: (s) => (s.mods.dmg[4] *= 1.35) },
  { icon: '폭죽', name: '불꽃 축제', desc: '폭죽 발사기 피해 +35%', when: (s) => s.owned[5], apply: (s) => (s.mods.dmg[5] *= 1.35) },
]

/** 카드가 아니어도 판이 끝날 때까지 남는 것. 카드처럼 이름을 picks에 넣는다. */
export const EXTRAS = [
  { icon: '체력', name: '든든한 갑옷 안감', desc: '최대 체력 +25' },
  { icon: '저주', name: '저주 거래', desc: '모든 총 피해 +30%, 최대 체력 -20' },
  { icon: '매운맛', name: '불지옥 떡볶이', desc: '이동 속도 +10%' },
  { icon: '장전', name: '장전 속도 아이템', desc: '장전 속도 +10%' },
  { icon: '탄창', name: '탄창 크기 아이템', desc: '탄창 크기 +10%' },
]
export const levelOf = (s: RunState, name: string) => s.picks.filter((n) => n === name).length
/** 여러 번 골라도 쌓이지 않아서 레벨을 매기지 않는 카드 */
const FLAT = ['탄약', '부활', '진화']
/** 이 카드를 고르면 몇 레벨이 되는지. 레벨이 없는 카드는 빈 글자다. */
export function nextLevel(s: RunState, u: { icon: string; name: string }) {
  const n = levelOf(s, u.name)
  return FLAT.includes(u.icon) ? '' : n ? `Lv ${n} → Lv ${n + 1}` : 'Lv 1'
}

export interface Owned { icon: string; name: string; desc: string; lv: string; auto: boolean }
/** 이번 판에 얻은 것 전부. 저절로 공격하는 능력과 무기 진화(auto)가 앞에 온다. */
export function ownedList(s: RunState): Owned[] {
  const evos = EVOS.flatMap((e, i) => (s.evolved[i] ? [{ icon: '진화', name: e.name, desc: e.desc, lv: '', auto: true }] : []))
  const cards = [...UPGRADES, ...EXTRAS].flatMap((u) => {
    const n = levelOf(s, u.name)
    if (!n || u.icon === '탄약') return []
    const lv = u.icon === '부활' ? (s.mods.revive ? '' : '사용함') : `Lv ${n}`
    return [{ icon: u.icon, name: u.name, desc: u.desc, lv, auto: ['꼬치', '번개', '국물', '불길'].includes(u.icon) }]
  })
  return [...evos, ...cards].sort((a, b) => +b.auto - +a.auto)
}

/** 게임패드 십자키의 위, 오른쪽, 아래, 왼쪽에 놓인 무기. 두 개면 한 번 더 눌러 바꾼다. */
export const DPAD = [[0], [1, 3], [2, 5], [4]]

export const QUESTS = [
  { kind: 'head', name: '헤드샷 처치', need: 12, ask: '헤드샷으로 좀비 열두 마리를 잡아' },
  { kind: 'dodge', name: '구르기로 피하기', need: 5, ask: '좀비의 공격을 구르기로 다섯 번 피해' },
  { kind: 'combo', name: '콤보', need: 25, ask: '25 콤보를 이어' },
] as const

/** 무기 진화. 재료 카드를 고른 채 두 번째 웨이브에 들어가면 레벨업 카드로 나온다. */
export const EVOS: { need: string; name: string; desc: string; stats: Partial<Weapon> }[] = [
  { need: '빨리빨리', name: '쌍발 권총', desc: '한 번에 두 발씩, 누르고 있으면 계속 나간다', stats: { pellets: 2, auto: true, spread: 0.012, mag: 20 } },
  { need: '대용량 탄창', name: '골목 기관총', desc: '총알이 좀비를 뚫고, 피해와 탄창이 커진다', stats: { pierce: true, dmg: 25, mag: 60 } },
  { need: '낙법 유단자', name: '왕대포 샷건', desc: '산탄이 열네 발로 늘고 멀리 밀쳐 낸다', stats: { pellets: 14, knock: 6, mag: 8 } },
  { need: '매의 눈', name: '번개 사냥총', desc: '맞은 좀비 둘레로 번개가 튄다', stats: { chain: true, rate: 1.6 } },
  { need: '쥐불놀이', name: '용 숨결 토치', desc: '불길이 훨씬 멀리 닿고 뜨거워진다', stats: { range: 8.5, dmg: 21 } },
  { need: '가스 조심', name: '불꽃놀이 세트', desc: '폭죽이 세 발씩 부채꼴로 나간다', stats: { volley: 3, mag: 6 } },
]

/** 캐릭터마다 다른 시작 무기와 고유 기술. 순서는 캐릭터 선택창과 같다. time이 0이면 바로 끝나는 기술이다. */
export const SKILLS = [
  { gun: 2, name: '철벽 방패', desc: '4초 동안 다치지 않고 부딪힌 좀비를 날린다', time: 4, cool: 20 },
  { gun: 1, name: '집중 사격', desc: '5초 동안 탄약을 쓰지 않고 60% 빨리 쏜다', time: 5, cool: 22 },
  { gun: 4, name: '별똥 번개', desc: '가까운 좀비 열 마리에 번개를 내리고 멈춰 세운다', time: 0, cool: 18 },
  { gun: 5, name: '꼬리 질주', desc: '4초 동안 1.5배 빨리 달리며 불길을 남긴다', time: 4, cool: 16 },
  { gun: 3, name: '피의 계약', desc: '5초 동안 피해가 50% 늘고, 준 피해의 3%만큼 회복한다', time: 5, cool: 22 },
]

export type BasicMove = 'charge' | 'spit' | 'slam'
export type BossMove = BasicMove | 'quake' | 'rain' | 'call' | 'rage'
export const BOSSES: Record<BasicMove, { name: string; hint: string }> = {
  charge: { name: '돌진 두목', hint: '돌진을 피해 벽에 박게 하면 기절한다' },
  spit: { name: '독침 두목', hint: '입을 벌릴 때 머리를 쏘면 기절한다' },
  slam: { name: '점프 두목', hint: '착지한 직후에 쏘면 더 아프다' },
}
/** 골목대장이 기술을 준비하는 동안 띄우는 도움말 */
export const KING_HINTS: Record<BossMove, string> = {
  charge: '돌진! 벽에 박게 하면 기절한다',
  spit: '독침! 입을 벌릴 때 머리를 쏴라',
  slam: '점프! 빨간 원에서 벗어나라',
  quake: '땅울림! 충격파가 닿는 순간 굴러라',
  rain: '간판 세례! 멈추지 말고 움직여라',
  call: '부하를 부른다! 머리를 쏴서 막아라',
  rage: '골목대장이 화났다',
}
/** 땅울림: 충격파가 퍼지는 속도와 끝나는 거리. jump는 뛰는 힘이고, 다음 충격파까지 jump / 7초가 걸린다. 구르기의 대기 시간보다 길어야 다 피할 수 있다. */
export const QUAKE = { speed: 8.5, reach: 15, dmg: 0.65, jump: 7.4 }
/** 간판 세례: 떨어지는 시간과 맞는 거리 */
export const RAIN = { fall: 1.15, radius: 1.6, dmg: 0.7 }
export const CHARGE = { speed: 13, time: 1.1, stun: 2.8 }
export const SLAM = { radius: 3.2, stun: 1.7 }

/** 웨이브마다 하나씩 일어나는 돌발 상황 */
export const EVENTS = { at: 90, time: 20, cash: 2 }
export const EVENT_NAMES = { dark: '정전', fog: '짙은 안개', rush: '달리기 좀비 떼' }
export type EventKind = keyof typeof EVENT_NAMES
