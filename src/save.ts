// 판이 끝나도 남는 것: 저금통, 영구 강화, 연 캐릭터
import type { RunState } from './data'

/** 한 판에서 번 돈 가운데 저금통에 들어가는 비율 */
export const BANK_RATE = 0.1
export const PERK_MAX = 5
export const perkPrice = (level: number) => 10000 * (level + 1)
export const PERKS: { name: string; desc: string; apply: (s: RunState, level: number) => void }[] = [
  { name: '튼튼한 몸', desc: '시작 체력 +5', apply: (s, n) => { s.maxHp += 5 * n; s.hp = s.maxHp } },
  { name: '손에 익은 총', desc: '모든 총 피해 +4%', apply: (s, n) => (s.mods.dmg = s.mods.dmg.map((d) => d * (1 + 0.04 * n))) },
  { name: '가벼운 발', desc: '이동 속도 +2%', apply: (s, n) => (s.mods.speed *= 1 + 0.02 * n) },
  { name: '빠른 눈치', desc: '경험치 +5%', apply: (s, n) => (s.mods.xp *= 1 + 0.05 * n) },
  { name: '비상금', desc: '시작 돈 +6,000원', apply: (s, n) => (s.cash += 6000 * n) },
]
/** 캐릭터를 여는 값. 0이면 처음부터 열려 있다. */
export const CHAR_PRICE = [0, 0, 20000, 30000, 40000]

const old = JSON.parse(localStorage.getItem('alley-save') ?? 'null')
export const save: { bank: number; perks: number[]; open: boolean[] } = old ?? {
  bank: 0,
  perks: PERKS.map(() => 0),
  // 저금통이 생기기 전에 쓰던 캐릭터는 열어 둔다.
  open: CHAR_PRICE.map((p, i) => !p || localStorage.getItem('alley-char') === String(i)),
}
export const store = () => localStorage.setItem('alley-save', JSON.stringify(save))
