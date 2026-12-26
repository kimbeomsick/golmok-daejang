// 듀얼센스의 적응형 트리거. 게임패드 API로는 다룰 수 없어서 WebHID로 직접 신호를 보낸다.

interface Report { reportId?: number }
interface HidDevice extends EventTarget {
  opened: boolean
  vendorId: number
  productId: number
  collections: { outputReports?: Report[] }[]
  open(): Promise<void>
  sendReport(id: number, data: Uint8Array): Promise<void>
  receiveFeatureReport(id: number): Promise<DataView>
}
interface Hid extends EventTarget {
  getDevices(): Promise<HidDevice[]>
  requestDevice(o: { filters: object[] }): Promise<HidDevice[]>
}
const hid = (navigator as Navigator & { hid?: Hid }).hid

const SONY = 0x054c
const PADS = [0x0ce6, 0x0df2] // 듀얼센스, 듀얼센스 엣지

/** 트리거 효과 하나. 첫 바이트가 종류이고 나머지는 설정값이다. */
export type Effect = number[]
export const OFF: Effect = [0x05]

/** 누르는 구간(0~9)마다 3비트씩 세기(1~8)를 채운다. */
function zones(from: number, force: number) {
  let on = 0
  let bits = 0
  for (let i = from; i < 10; i++) {
    on |= 1 << i
    bits |= (force - 1) << (i * 3)
  }
  return [on & 255, on >> 8, bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, (bits >>> 24) & 255]
}
/** from부터 끝까지 일정하게 뻑뻑하다. */
export const resist = (from: number, force: number): Effect => [0x21, ...zones(from, force)]
/** from(2~7)부터 걸리다가 to(from+1~8)에서 딸깍 풀린다. */
export const click = (from: number, to: number, force: number): Effect => {
  const on = (1 << from) | (1 << to)
  return [0x25, on & 255, on >> 8, force - 1]
}
/** from부터 1초에 hz번 떨린다. */
export const buzz = (from: number, force: number, hz: number): Effect => [0x26, ...zones(from, force), 0, 0, Math.min(255, Math.round(hz))]

/** 연결한 패드와 마지막으로 보낸 효과. 패드가 여러 대면 모두에 보낸다. */
interface Link { bluetooth: boolean; seq: number; sent: string }
const links = new Map<HidDevice, Link>()
let changed = () => {}

export const triggersOn = () => links.size
export const triggersSupported = !!hid

function crc32(bytes: Uint8Array) {
  let c = ~0
  for (const b of bytes) {
    c ^= b
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0)
  }
  return ~c >>> 0
}

function drop(d: HidDevice) {
  if (links.delete(d)) changed()
}

async function use(d: HidDevice) {
  if (links.has(d)) return
  if (!d.opened) await d.open()
  const bluetooth = d.collections.some((c) => c.outputReports?.some((r) => r.reportId === 0x31))
  // 블루투스는 이 값을 한 번 읽어야 확장 모드로 바뀌어 트리거 신호를 받는다.
  if (bluetooth) await d.receiveFeatureReport(0x05).catch(() => {})
  if (!links.has(d)) links.set(d, { bluetooth, seq: 0, sent: '' })
  changed()
}

/** 트리거 신호를 받는 게임패드 장치만 고른다. */
const ours = (d: HidDevice) => d.vendorId === SONY && PADS.includes(d.productId) && d.collections.some((c) => c.outputReports?.some((r) => r.reportId === 0x02 || r.reportId === 0x31))
async function reuse() {
  for (const d of (await hid?.getDevices()) ?? [])
    if (ours(d)) await use(d).catch((e) => console.warn('듀얼센스를 열지 못했다', e))
}

/** 전에 허락받은 패드가 있으면 다시 연결한다. 연결 상태가 바뀔 때마다 onChange를 부른다. */
export function initTriggers(onChange: () => void) {
  changed = onChange
  hid?.addEventListener('connect', () => void reuse())
  hid?.addEventListener('disconnect', (e) => drop((e as Event & { device: HidDevice }).device))
  addEventListener('pagehide', () => setTriggers(OFF, OFF))
  void reuse()
}

/** 브라우저의 기기 선택 창을 띄운다. 클릭이나 키 입력 안에서만 부를 수 있다. */
export async function askTriggers() {
  if (!hid) return
  const all = await hid.requestDevice({ filters: PADS.map((productId) => ({ vendorId: SONY, productId, usagePage: 1, usage: 5 })) })
  for (const d of all.filter(ours)) await use(d)
}

/** 두 트리거의 효과를 정한다. 매 프레임 불러도 바뀔 때만 보낸다. */
export function setTriggers(left: Effect, right: Effect) {
  const key = `${left}|${right}`
  for (const [d, link] of links) {
    if (key === link.sent) continue
    link.sent = key
    send(d, link, left, right)
  }
}

function send(d: HidDevice, link: Link, left: Effect, right: Effect) {
  const body = new Uint8Array(47)
  body[0] = 0x04 | 0x08 // 트리거 두 개만 바꾸고 진동과 불빛은 건드리지 않는다.
  body.set(right, 10)
  body.set(left, 21)
  let id = 0x02
  let data = body
  if (link.bluetooth) {
    id = 0x31
    data = new Uint8Array(77)
    data[0] = link.seq << 4
    data[1] = 0x10
    data.set(body, 2)
    link.seq = (link.seq + 1) & 15
    new DataView(data.buffer).setUint32(73, crc32(new Uint8Array([0xa2, id, ...data.subarray(0, 73)])), true)
  }
  d.sendReport(id, data).catch((e) => {
    console.warn('트리거 신호를 보내지 못했다', e)
    drop(d)
  })
}
