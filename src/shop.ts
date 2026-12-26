// 떡볶이 포차 상점: 파는 물건, 대사, 가게 안 모형
import * as THREE from 'three'
import { GRENADE, UPGRADES, WEAPONS, type RunState, type Upgrade } from './data'
import { box, cyl, toon, weld, type Piece } from './rig'
import { sign } from './world'

export const won = (n: number) => `${n.toLocaleString()}원`

// 사람 번호는 캐릭터 선택창의 순서와 같다.
export const [KNIGHT, RAVEN, CORDELIA, SUNNY, GOTH] = [0, 1, 2, 3, 4]
/** 자리를 비운 사람의 물건을 누가 대신 파는지 */
export const STAND_IN = [CORDELIA, KNIGHT, SUNNY, GOTH, RAVEN]

export interface Goods {
  icon: string
  name: string
  desc: string
  price: number
  gun?: number // 무기 번호
  keep?: boolean // 판이 끝날 때까지 남아서 레벨로 센다
  /** 살 수 없는 이유 */
  off?: (s: RunState) => string | false
  buy: (s: RunState) => void
}

const gun = (i: number, desc: string, price: number): Goods => ({
  icon: '무기', gun: i, name: WEAPONS[i].name, desc, price,
  off: (s) => s.owned[i] && '이미 샀다',
  buy: (s) => (s.owned[i] = true),
})
const full = (s: RunState) => s.hp >= s.maxHp && '체력이 가득하다'

const GOODS: Record<number, Goods[]> = {
  [KNIGHT]: [
    { icon: '방어', keep: true, name: '겹겹이 내복', desc: '받는 피해 -15%', price: 45000, buy: (s) => (s.mods.armor *= 0.85) },
    { icon: '체력', keep: true, name: '든든한 갑옷 안감', desc: '최대 체력 +25', price: 35000, buy: (s) => { s.maxHp += 25; s.hp += 25 } },
  ],
  [RAVEN]: [
    gun(1, '빠르게 이어 쏜다.', 30000),
    gun(2, '가까울수록 아프다.', 30000),
    gun(3, '줄지어 선 좀비를 모두 뚫는다.', 70000),
    gun(4, '가까운 좀비를 한꺼번에 태운다.', 80000),
    gun(5, '날아가 닿는 곳에서 터진다.', 90000),
    {
      icon: '탄약', name: '탄약 상자', desc: '모든 예비 탄약을 가득 채운다', price: 15000,
      off: (s) => WEAPONS.every((w, i) => !s.owned[i] || s.reserve[i] >= w.maxReserve) && '탄약이 가득하다',
      buy: (s) => WEAPONS.forEach((w, i) => (s.reserve[i] = w.maxReserve)),
    },
  ],
  [SUNNY]: [
    { icon: '회복', name: '떡볶이 한 접시', desc: '체력 +40', price: 10000, off: full, buy: (s) => (s.hp = Math.min(s.maxHp, s.hp + 40)) },
    { icon: '회복', name: '모둠 어묵 한 솥', desc: '체력 전부 회복', price: 22000, off: full, buy: (s) => (s.hp = s.maxHp) },
  ],
  [GOTH]: [
    { icon: '폭탄', name: '수류탄', desc: '수류탄 +1', price: 8000, off: (s) => s.grenades >= GRENADE.max && '더 못 든다', buy: (s) => (s.grenades += 1) },
    { icon: '부활', keep: true, name: '엄마의 부름', desc: '쓰러지면 체력 절반으로 한 번 일어난다', price: 70000, off: (s) => !!s.mods.revive && '이미 있다', buy: (s) => (s.mods.revive = 1) },
  ],
}

/** 상점이 열릴 때마다 코델리아의 강화 카드를 새로 뽑는다. */
export const rollStock = (s: RunState): Upgrade[] =>
  UPGRADES.filter((u) => !['탄약', '부활'].includes(u.icon) && (u.when?.(s) ?? true)).sort(() => Math.random() - 0.5).slice(0, 4)

export function goodsOf(role: number, s: RunState, stock: Upgrade[]): Goods[] {
  if (role !== CORDELIA) return GOODS[role]
  const price = Math.round((30000 * 1.25 ** s.bought) / 1000) * 1000 // 살수록 비싸진다.
  return stock.map((u) => ({
    icon: u.icon, name: u.name, desc: u.desc, price, keep: true,
    off: () => !stock.includes(u) && '다 팔렸다',
    buy: () => {
      u.apply(s)
      s.bought++
      stock.splice(stock.indexOf(u), 1)
    },
  }))
}

export interface Voice {
  hello: string[]
  /** 주인공이 누구인지에 따라 달라지는 인사 */
  to: Record<number, string>
  chat: string[]
  sell: string
  more: string
  thanks: string
  broke: string
}
export const VOICES: Voice[] = [
  {
    hello: ['오, 살아 돌아왔군. 투구 안에 김이 서려서 잘 안 보이지만 반갑소.', '또 만났소. 이 의자는 갑옷을 입고 앉기엔 너무 작소.'],
    to: {
      [RAVEN]: '군인 양반, 그 조끼로 충분하오? 철판이 최고요.',
      [CORDELIA]: '마녀 아가씨, 그 모자는 투구로 쳐 줄 수가 없소.',
      [SUNNY]: '꼬리 아가씨, 밤인데 선글라스를 가지고 다니는 이유가 뭐요?',
      [GOTH]: '귀가 긴 친구, 그 부츠는 튼튼해 보이는군. 합격이오.',
    },
    chat: ['이 갑옷은 벗는 데 40분이 걸리오. 그래서 안 벗소.', '좀비는 뒤로 돌면 길을 헤매더군. 뱅뱅 도는 게 병법이오.', '골목대장의 금관은 원래 내 것이었소. 농담이오. 아마도.'],
    sell: '천천히 보시오. 전부 내가 두드려 본 물건이오.',
    more: '또 무엇이 궁금하오?',
    thanks: '탁월한 선택이오. 두드려 보시오, 소리부터 다르오.',
    broke: '명예로는 값을 치를 수 없소. 나도 해 봤소.',
  },
  {
    hello: ['왔네. 총부터 보여 줘. 관리 상태를 보면 사람을 알아.', '아직 두 발로 걷네. 좋아, 뭐가 필요해?'],
    to: {
      [KNIGHT]: '갑옷 아저씨, 걸을 때마다 소리 나는 거 알지? 잠입은 포기해.',
      [CORDELIA]: '마녀가 총을 쏘네. 이 동네에서 제일 정상적인 광경이야.',
      [SUNNY]: '써니, 오늘은 가게 안 봐? 손님으로 오니까 어색하네.',
      [GOTH]: '도박장 주인이 직접 나왔네. 외상은 안 돼.',
    },
    chat: ['장전은 숨을 곳을 찾은 다음에 해. 순서가 바뀌면 죽어.', '사냥총은 좁은 골목에서 꺼내. 한 줄로 세우고 한 발이면 끝이야.', '폐허에서 돌아왔더니 동네가 더 폐허더라.'],
    sell: '만지기 전에 안전장치부터 확인해.',
    more: '또 뭐가 필요해?',
    thanks: '잘 써. 고장 나면 네 탓이야.',
    broke: '돈이 모자라. 좀비 주머니를 더 털고 와.',
  },
  {
    hello: ['어머, 손님. 별이 네가 올 거라고 했어. 사실은 발소리가 컸어.', '후후, 또 왔네. 오늘 밤은 카드가 잘 섞였어.'],
    to: {
      [KNIGHT]: '철 덩어리 씨, 자석 마법 좀 시험해 봐도 될까?',
      [RAVEN]: '군인 아가씨, 총알에 마법을 걸어 줄까? 환불은 안 돼.',
      [SUNNY]: '써니, 네 떡볶이가 내 물약보다 독하다는 소문이 있어.',
      [GOTH]: '우리 옷 취향이 비슷하네. 검은색은 언제나 옳지.',
    },
    chat: ['이 모자 안에는 간식이 들어 있어. 마법보다 중요해.', '저주랑 축복은 포장지만 달라.', '골목대장은 덩치만 커. 덤벼들 때 옆으로 굴러 봐.'],
    sell: '마음이 끌리는 카드를 골라 봐. 카드도 너를 고를 거야.',
    more: '더 묻고 싶은 게 있니?',
    thanks: '좋은 거래야. 부작용은 내일 알려 줄게.',
    broke: '마음은 받을게. 하지만 돈도 받아야겠어.',
  },
  {
    hello: ['어서 와! 어묵 국물은 공짜야. 오늘만. 아니, 방금 끝났어.', '또 왔네! 역시 우리 집 떡볶이가 최고지?'],
    to: {
      [KNIGHT]: '아저씨, 그 투구로 떡볶이는 어떻게 먹어?',
      [RAVEN]: '레이븐, 오늘도 얼굴이 심각해. 튀김 하나 먹을래?',
      [CORDELIA]: '언니, 저번에 국물에 뭐 넣었어? 냄비가 말을 해.',
      [GOTH]: '창백한 게 배고파 보여. 앉아, 앉아.',
    },
    chat: ['선글라스는 멋이야. 앞이 안 보여도 괜찮아.', '좀비도 떡볶이 냄새를 맡고 오는 것 같아. 맛집 인정이지?', '뛰다가 힘들면 가스통 옆으로 유인해. 펑!'],
    sell: '뭐 먹을래? 다 맛있어!',
    more: '또 뭐 줄까?',
    thanks: '맛있게 먹어! 뛰기 전에 꼭꼭 씹고!',
    broke: '외상은 안 되는데. 설거지라도 할래?',
  },
  {
    hello: ['안녕. 운이 좋아 보이네. 나한테 좋은 뜻으로.', '또 왔어? 잃은 돈은 안 돌려줘.'],
    to: {
      [KNIGHT]: '그 갑옷, 전당포에 맡기면 얼마일까?',
      [RAVEN]: '군인은 침착해서 재미없어. 한 판만 하자.',
      [CORDELIA]: '점괘 보고 거는 건 반칙이야, 마녀 언니.',
      [SUNNY]: '써니, 떡볶이로는 못 걸어. 현금만 받아.',
    },
    chat: ['엘프는 오래 살아서 심심해. 그래서 도박을 해.', '수류탄은 던지고 나서 멀리 가. 다들 그걸 까먹더라.', '이 골목에서 지는 데 걸면 늘 땄어. 오늘은 네 쪽에 걸게.'],
    sell: '진짜야. 대부분은.',
    more: '또 할 말 있어?',
    thanks: '좋아. 살아서 또 돈 쓰러 와.',
    broke: '빈손이네. 나도 그런 날이 있었어. 300년쯤 전에.',
  },
]

/** 가게가 놓인 자리. 골목에서 멀리 떨어져 있다. */
export const ROOM = { x: 400, w: 5, d: 4.4, h: 3.1 }
/** NPC가 서는 자리와 보는 방향 */
export const STALLS: [number, number, number][] = [
  [-3.9, -0.4, -Math.PI / 2],
  [-1.75, -3.4, Math.PI],
  [1.75, -3.4, Math.PI],
  [3.9, -0.4, Math.PI / 2],
]

export function buildRoom() {
  const g = new THREE.Group()
  g.position.x = ROOM.x
  const { w, d, h } = ROOM
  const solid: Piece[] = [{ g: box(w * 2 + 0.6, 0.1, d * 2 + 0.6), c: 0x7a5a44, p: [0, -0.05, 0] }]
  const stripe = (i: number) => (i % 2 ? 0xfff3d8 : 0xe8743a)
  for (let i = 0; i < 10; i++) {
    const x = -w + 0.5 + i
    solid.push({ g: box(1, h, 0.1), c: stripe(i), p: [x, h / 2, -d - 0.3] })
    if (i < 4 || i > 5) solid.push({ g: box(1, h, 0.1), c: stripe(i), p: [x, h / 2, d + 0.3] })
    solid.push({ g: box(1, 0.08, d * 2 + 0.7), c: stripe(i), p: [x, h + 0.04, 0] })
  }
  for (let i = 0; i < 10; i++)
    for (const s of [-1, 1]) solid.push({ g: box(0.1, h, 1), c: stripe(i), p: [s * (w + 0.3), h / 2, -4.5 + i] })
  // 나가는 문 앞 발판과 어두운 바깥
  solid.push({ g: box(2, h, 0.05), c: 0x1a1e38, p: [0, h / 2, d + 0.35] }, { g: box(1.8, 0.03, 0.8), c: 0x4a8a5a, p: [0, 0.015, d - 0.3] })
  // 가운데 떡볶이 화로
  solid.push(
    { g: cyl(0.55, 0.6, 0.7, 10), c: 0x596070, p: [0, 0.35, -0.6] },
    { g: cyl(0.62, 0.5, 0.16, 12), c: 0x2a2d36, p: [0, 0.78, -0.6] },
    { g: cyl(0.55, 0.55, 0.03, 12), c: 0xd8301e, p: [0, 0.86, -0.6] },
  )
  for (let i = 0; i < 9; i++) solid.push({ g: cyl(0.045, 0.045, 0.24, 6), c: i % 3 ? 0xf2dcb0 : 0xe0a05a, p: [Math.cos(i * 2.4) * 0.12 * Math.sqrt(i), 0.89, -0.6 + Math.sin(i * 2.4) * 0.12 * Math.sqrt(i)], r: [Math.PI / 2, 0, i * 1.7] })
  STALLS.forEach(([x, z, ry], i) => {
    // 진열대는 NPC 앞에 놓인다.
    const [fx, fz] = [-Math.sin(ry), -Math.cos(ry)]
    const [tx, tz] = [x + fx * 0.75, z + fz * 0.75]
    solid.push(
      { g: box(1.7, 0.72, 0.5), c: 0x8a4f2a, p: [tx, 0.36, tz], r: [0, ry, 0] },
      { g: box(1.8, 0.06, 0.6), c: 0xb8763f, p: [tx, 0.75, tz], r: [0, ry, 0] },
    )
    for (const s of [-0.6, 0.6]) {
      const [px, pz] = [tx + Math.cos(ry) * s, tz - Math.sin(ry) * s]
      solid.push(i % 2 ? { g: cyl(0.09, 0.11, 0.24, 8), c: [0x58e0ff, 0xd8402f][+(s > 0)], p: [px, 0.9, pz] } : { g: box(0.26, 0.2, 0.22), c: [0x4a5540, 0xffd23a][+(s > 0)], p: [px, 0.88, pz], r: [0, ry + 0.3, 0] })
    }
  })
  const mesh = new THREE.Mesh(weld(solid), toon())
  mesh.receiveShadow = true
  g.add(mesh)
  // 매달린 등
  const lamps: Piece[] = [[-3, -2], [3, -2], [-2.6, 2], [2.6, 2], [0, -0.6]].map(([x, z]) => ({ g: new THREE.IcosahedronGeometry(0.16, 1), c: 0xffe0a0, p: [x, 2.6, z] }))
  g.add(new THREE.Mesh(weld(lamps), new THREE.MeshBasicMaterial({ vertexColors: true })))
  const exit = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.375), sign('나가는 길', '#2e6b45', '#fff3d8'))
  exit.position.set(0, 2.5, d + 0.2)
  exit.rotation.y = Math.PI
  g.add(exit)
  return g
}

/** NPC 머리 위에 거는 이름표 */
export function nameSign(name: string, [x, z, ry]: [number, number, number]) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.325), sign(name, '#3a2430', '#ffd23a'))
  m.position.set(ROOM.x + x + Math.sin(ry) * 0.75, 2.62, z + Math.cos(ry) * 0.75)
  m.rotation.y = ry + Math.PI
  return m
}
