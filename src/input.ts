// 키보드, 마우스, 게임패드 입력을 매 프레임 하나의 상태로 합친다.
import { triggersOn } from './dualsense'

/** 설정 화면에서 바꾸는 값 */
export const feel = { mouse: 1, pad: 1, flip: false, rumble: 1 }

export const input = {
  device: 'kbm' as 'kbm' | 'pad',
  moveX: 0,
  moveY: 0,
  lookX: 0,
  lookY: 0,
  aim: false,
  fire: false,
  sprint: false,
  // 아래 값은 누른 순간에만 true다.
  firePressed: false,
  reload: false,
  roll: false, // 구르기
  melee: false, // 근접 공격
  settings: false, // 설정 화면
  grenade: false,
  turn: false,
  pause: false,
  confirm: false,
  nav: 0,
  weapon: -1,
  dpad: -1, // 십자키 위, 오른쪽, 아래, 왼쪽이 0–3
  cycle: 0,
  navY: 0, // 메뉴에서 아래가 +
  use: false, // 말 걸기, 들어가기
  skill: false, // 고유 기술
  hold: false, // 기술 키를 누르고 있는 동안. 친구를 일으킨다.
  multi: false, // 같이 하기
  next: false, // 상점을 건너뛰고 다음 웨이브
  back: false,
  res: false, // 해상도 바꾸기
  filter: false, // 화면 필터 바꾸기
  shake: false, // 화면 흔들림 바꾸기
  power: false, // 적응형 트리거 세기 바꾸기
}

const keys = new Set<string>()
const pressed = new Set<string>()
const mouse = new Set<number>()
let mousePressed = false
let middlePressed = false
let mdx = 0
let mdy = 0
let wheel = 0
let prevPad: boolean[] = []
let padIndex = -1
let padSprint = false // L3를 누를 때마다 켜지고 꺼진다.
let stickIdle = 0

addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement && e.code !== 'Escape') return // 방 코드를 적는 중이다.
  if (e.code === 'Tab' || e.code === 'Space') e.preventDefault()
  if (!e.repeat) pressed.add(e.code)
  keys.add(e.code)
  input.device = 'kbm'
})
addEventListener('keyup', (e) => keys.delete(e.code))
addEventListener('mousedown', (e) => {
  input.device = 'kbm'
  if (!(e.target instanceof HTMLCanvasElement)) return // 메뉴 클릭이 발사로 이어지지 않게 한다.
  mouse.add(e.button)
  if (e.button === 0) mousePressed = true
  if (e.button === 1) {
    e.preventDefault() // 브라우저의 자동 스크롤을 막는다.
    middlePressed = true
  }
})
addEventListener('mouseup', (e) => mouse.delete(e.button))
addEventListener('contextmenu', (e) => e.preventDefault())
addEventListener('mousemove', (e) => {
  if (!document.pointerLockElement) return
  mdx += e.movementX
  mdy += e.movementY
})
addEventListener('wheel', (e) => (wheel = Math.sign(e.deltaY)), { passive: true })
addEventListener('blur', () => {
  keys.clear()
  mouse.clear()
})

const dead = (v: number) => (Math.abs(v) < 0.16 ? 0 : (v - Math.sign(v) * 0.16) / 0.84)
const curve = (v: number) => Math.sign(v) * Math.abs(v) ** 1.7

export function pollInput(dt: number) {
  const k = (c: string) => (keys.has(c) ? 1 : 0)
  input.moveX = k('KeyD') - k('KeyA')
  input.moveY = k('KeyW') - k('KeyS')
  input.lookX = mdx * 0.0022 * feel.mouse
  input.lookY = mdy * 0.0022 * feel.mouse * (feel.flip ? -1 : 1)
  input.aim = mouse.has(2)
  input.fire = mouse.has(0)
  input.firePressed = mousePressed
  input.sprint = keys.has('ShiftLeft')
  input.reload = pressed.has('KeyR')
  input.roll = pressed.has('Space')
  input.melee = pressed.has('KeyF')
  input.settings = pressed.has('KeyO')
  input.grenade = pressed.has('KeyG') || middlePressed
  input.turn = pressed.has('KeyQ')
  input.pause = pressed.has('KeyP') || pressed.has('Escape')
  input.confirm = pressed.has('Enter') || pressed.has('Space')
  input.nav = (pressed.has('ArrowRight') ? 1 : 0) - (pressed.has('ArrowLeft') ? 1 : 0)
  input.weapon = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6'].findIndex((c) => pressed.has(c))
  input.cycle = wheel
  input.navY = (pressed.has('ArrowDown') ? 1 : 0) - (pressed.has('ArrowUp') ? 1 : 0)
  input.use = pressed.has('KeyE')
  input.skill = pressed.has('KeyE')
  input.hold = keys.has('KeyE')
  input.multi = pressed.has('KeyM')
  input.next = pressed.has('KeyN')
  input.back = pressed.has('Escape')
  input.res = pressed.has('KeyV')
  input.filter = pressed.has('KeyB')
  input.shake = pressed.has('KeyC')
  input.power = pressed.has('KeyT')
  input.dpad = -1

  // 패드가 여러 대면 지금 만지고 있는 패드를 쓴다. 쓰던 패드를 놓기 전에는 바꾸지 않는다.
  const pads = navigator.getGamepads().filter((p) => p?.connected && p.mapping === 'standard')
  const busy = (p: Gamepad | null | undefined) => !!p && (p.buttons.some((b) => b.value > 0.35) || p.axes.some(dead))
  const held = pads.find((p) => p?.index === padIndex)
  const pad = busy(held) ? held : (pads.find(busy) ?? held ?? pads[0])
  if (pad && pad.index !== padIndex) {
    padIndex = pad.index
    prevPad = []
    padSprint = false
  }
  if (pad) {
    const now = pad.buttons.map((b, i) => b.value > (i === 7 && triggersOn() ? 0.45 : 0.35)) // 적응형 트리거는 딸깍 걸리는 지점에서 쏜다.
    const hit = (i: number) => now[i] && !prevPad[i]
    const [lx, ly, rx, ry] = pad.axes.map(dead)
    // 스틱을 놓고 멈추면 달리기가 풀린다. 방향을 휙 바꿀 때 풀리지 않게 잠깐 기다린다.
    stickIdle = lx || ly ? 0 : stickIdle + dt
    if (hit(10)) padSprint = !padSprint
    else if (stickIdle > 0.3) padSprint = false
    if (now.some(Boolean) || lx || ly || rx || ry) input.device = 'pad'
    if (input.device === 'pad') {
      input.moveX = lx
      input.moveY = -ly
      input.lookX = curve(rx) * 3.4 * dt * feel.pad
      input.lookY = curve(ry) * 2.2 * dt * feel.pad * (feel.flip ? -1 : 1)
      input.aim = now[6]
      input.fire = now[7]
      input.firePressed = hit(7)
      input.sprint = padSprint
      input.melee = hit(1)
      input.reload = hit(2)
      input.roll = hit(0)
      input.grenade = hit(3)
      input.confirm = hit(0)
      input.turn = hit(11)
      input.pause = hit(9)
      input.navY = (hit(13) ? 1 : 0) - (hit(12) ? 1 : 0)
      input.use = hit(0)
      input.skill = hit(4)
      input.dpad = [12, 15, 13, 14].findIndex(hit)
      input.hold = now[4]
      input.multi = hit(8)
      input.next = hit(8)
      input.back = hit(1)
      input.nav = (hit(15) ? 1 : 0) - (hit(14) ? 1 : 0)
      input.cycle = (hit(5) ? 1 : 0) - (hit(4) ? 1 : 0)
    }
    prevPad = now
  }

  pressed.clear()
  mousePressed = middlePressed = false
  mdx = mdy = wheel = 0
}

export function rumble(strong: number, weak: number, ms: number) {
  if (input.device !== 'pad' || !feel.rumble) return
  for (const p of navigator.getGamepads())
    void p?.vibrationActuator
      ?.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong * feel.rumble, weakMagnitude: weak * feel.rumble })
      .catch(() => {})
}

/** 메뉴를 보는 동안에도 세상이 흐를 때 캐릭터가 멋대로 움직이지 않게 한다. */
export function blankInput() {
  Object.assign(input, { moveX: 0, moveY: 0, lookX: 0, lookY: 0, aim: false, fire: false, sprint: false, firePressed: false, reload: false, roll: false, melee: false, grenade: false, turn: false, weapon: -1, dpad: -1, cycle: 0, use: false, next: false, skill: false, hold: false })
}
