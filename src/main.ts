import * as THREE from 'three'
import { sfx, unlockAudio } from './audio'
import { DIRECTOR, ENEMIES, GRENADE, UPGRADES, WEAPONS, newMods, xpNeed, type EnemyType, type RunState } from './data'
import { Fx } from './fx'
import { input, pollInput, rumble } from './input'
import { MUZZLE, buildGuns, buildRig, cyl, furColor, toon, weld, type Rig } from './rig'
import { buildKnight } from './knight'
import { MODELS, loadModel, type Hero, type Motion } from './model'
import { GAS_SPOTS, N, buildWorld, clearPath, flowAt, flowNext, flowTo, mapImage, pickCell, pushOut, rayWorld } from './world'

const $ = (id: string) => document.getElementById(id)!
const { clamp, lerp, damp } = THREE.MathUtils
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
const angleTo = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))

// ---------- 장면 ----------

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
renderer.shadowMap.enabled = true
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.25
document.body.prepend(renderer.domElement)
const scene = new THREE.Scene()
scene.background = new THREE.Color(0x232a4d)
scene.fog = new THREE.Fog(0x232a4d, 14, 52)
const camera = new THREE.PerspectiveCamera(65, 1, 0.08, 90)
scene.add(new THREE.HemisphereLight(0x93a4e8, 0x4a3a44, 1.5))
const moon = new THREE.DirectionalLight(0xb9c8ff, 1.9)
moon.castShadow = true
moon.shadow.mapSize.set(1536, 1536)
Object.assign(moon.shadow.camera, { left: -17, right: 17, top: 17, bottom: -17, near: 1, far: 60 })
moon.shadow.normalBias = 0.04
scene.add(moon, moon.target)
const { cartLight, updateLamps } = buildWorld(scene)
const fx = new Fx(scene, $('fx'))

function resize() {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5))
  renderer.setSize(innerWidth, innerHeight)
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
}
addEventListener('resize', resize)
resize()

// ---------- 플레이어 ----------

let rig = buildKnight()
const guns = buildGuns()
for (const g of guns) g.rotation.x = -Math.PI / 2

/** 주인공을 바꾸고 총을 새 손에 쥐여 준다. */
function useRig(next: Hero) {
  scene.remove(rig.root)
  rig = next
  scene.add(rig.root)
  for (const g of guns) {
    g.position.set(0, -rig.grip, 0)
    rig.armR.add(g)
  }
}
useRig(rig)

const player = {
  pos: V(0, 0, 3.4), vel: V(), yaw: 0, pitch: 0, face: 0, turnLeft: 0,
  aim: 0, weapon: 0, cool: 0, reload: 0, reloadMax: 1, mag: [0, 0, 0],
  bloom: 0, kickT: 0, kicked: false, recoil: 0, step: 0, raise: 0, hurtT: 0, queued: 0, dead: false,
  punch: 0, throwT: 0,
}
const STILL: Motion = { speed: 0, dir: 0, turn: 0, aim: 0, kick: 0 }
let motion = STILL
let run: RunState
const magSize = (w: number) => Math.round(WEAPONS[w].mag * run.mods.mag)
/** 예비 탄약을 쓰지 않고 모든 총의 탄창을 채운다. */
function refillMags() {
  player.mag = WEAPONS.map((_, i) => magSize(i))
  player.reload = 0
}

function newRun() {
  run = { mods: newMods(), maxHp: 100, hp: 100, skills: { orbit: 0, zap: 0, pulse: 0 }, reserve: WEAPONS.map((w) => w.reserve), grenades: GRENADE.start }
  Object.assign(player, { yaw: 0, pitch: 0, face: 0, turnLeft: 0, weapon: 0, cool: 0, reload: 0, kickT: 0, bloom: 0, recoil: 0, punch: 0, throwT: 0, dead: false, mag: WEAPONS.map((w) => w.mag) })
  player.pos.set(0, 0, 3.4)
  player.vel.set(0, 0, 0)
  rig.body.rotation.set(0, 0, 0)
  rig.body.position.set(0, 0, 0)
}

// ---------- 적, 아이템, 가스통 ----------

interface Enemy {
  type: EnemyType; rig: Rig
  pos: THREE.Vector3; vel: THREE.Vector3
  hp: number; maxHp: number; yaw: number; stagger: number; hurt: number; flash: number
  windup: number; cool: number; step: number; dead: number; spin: number
  rise: number; orbitT: number
  flinch: number; twist: number; tilt: number
}
interface Nade { mesh: THREE.Mesh; pos: THREE.Vector3; vel: THREE.Vector3; fuse: number }
interface Shot { mesh: THREE.Mesh; pos: THREE.Vector3; vel: THREE.Vector3; dmg: number; life: number }
interface Pickup { mesh: THREE.Mesh; pos: THREE.Vector3; kind: number; life: number } // kind 0–2는 탄약, 3은 회복, 4는 수류탄, 5는 장전 속도, 6은 탄창 크기

let enemies: Enemy[] = []
let shots: Shot[] = []
let pickups: Pickup[] = []
let nades: Nade[] = []
const gas: { mesh: THREE.Mesh; pos: THREE.Vector3; live: boolean }[] = []

const gasGeo = weld([
  { g: cyl(0.22, 0.22, 0.75, 9), c: 0x9aa4ad, p: [0, 0.42, 0] },
  { g: cyl(0.225, 0.225, 0.16, 9), c: 0xe0402a, p: [0, 0.5, 0] },
  { g: cyl(0.1, 0.18, 0.12, 9), c: 0x9aa4ad, p: [0, 0.85, 0] },
  { g: cyl(0.12, 0.12, 0.12, 7), c: 0xe0402a, p: [0, 0.95, 0] },
])
for (const [x, z] of GAS_SPOTS) {
  const mesh = new THREE.Mesh(gasGeo, toon())
  mesh.position.set(x, 0, z)
  mesh.castShadow = true
  scene.add(mesh)
  gas.push({ mesh, pos: V(x, 0.5, z), live: true })
}

const PICK_COLORS = [0xffd23a, 0x6fd07a, 0xff6a4a, 0xffffff]
const pickGeos = PICK_COLORS.map((c, i) =>
  i < 3
    ? weld([
        { g: new THREE.BoxGeometry(0.34, 0.22, 0.24), c: 0x3a4436 },
        { g: new THREE.BoxGeometry(0.36, 0.08, 0.26), c },
      ])
    : weld([
        { g: cyl(0.17, 0.12, 0.26, 9), c: 0xe0402a },
        { g: cyl(0.175, 0.175, 0.03, 9), c: 0xfff3d8, p: [0, 0.14, 0] },
      ]),
)
const nadeGeo = weld([
  { g: new THREE.IcosahedronGeometry(0.09, 1), c: 0x4f6b3a, s: [1, 1.2, 1] },
  { g: cyl(0.035, 0.035, 0.07, 6), c: 0xb8bcc4, p: [0, 0.12, 0] },
  { g: new THREE.BoxGeometry(0.03, 0.13, 0.03), c: 0xd8b23a, p: [0.055, 0.08, 0] },
])
pickGeos.push(
  nadeGeo.clone().scale(2, 2, 2),
  // 장전 속도: 파란 용수철
  weld([0, 1, 2, 3].map((i) => ({ g: new THREE.TorusGeometry(0.13, 0.03, 5, 10), c: i % 2 ? 0xffffff : 0x4ab8ff, p: [0, i * 0.08 - 0.12, 0] as [number, number, number], r: [Math.PI / 2, 0, 0] as [number, number, number] }))),
  // 탄창 크기: 보라색 탄창과 총알
  weld([
    { g: new THREE.BoxGeometry(0.16, 0.36, 0.22), c: 0xb06aff },
    { g: new THREE.BoxGeometry(0.18, 0.05, 0.24), c: 0xffffff, p: [0, -0.18, 0] },
    { g: cyl(0.04, 0.05, 0.14, 7), c: 0xffd23a, p: [0, 0.24, 0] },
  ]),
)
const BLOOD = 0x6e0f18
const pickMat = new THREE.MeshBasicMaterial({ vertexColors: true })
// 토끼 좀비가 뱉는 독 덩어리
const shotGeo = weld([{ g: new THREE.IcosahedronGeometry(0.13, 1), c: 0x8fd84a }, { g: new THREE.IcosahedronGeometry(0.08, 0), c: 0xc8ff7a, p: [0.05, 0.08, 0.05] }])

const playerFlow = flowTo([[0, 3.4]])
let flowT = 0

const farCell = () => {
  const f = camera.getWorldDirection(V())
  return pickCell(playerFlow, 6, 12, (x, z) => {
    const dx = x - player.pos.x
    const dz = z - player.pos.z
    return dx * f.x + dz * f.z < 0 || !clearPath(player.pos.x, player.pos.z, x, z)
  })
}

function spawn(key: string) {
  const type = ENEMIES[key]
  // 화면 밖이나 건물 뒤에서 땅을 뚫고 나온다.
  const [sx, sz] = farCell()
  const hp = type.hp * DIRECTOR.hp(stage())
  const r = buildRig(type.species)
  r.root.scale.setScalar(type.scale)
  scene.add(r.root)
  enemies.push({
    type, rig: r, pos: V(sx + Math.random() - 0.5, 0, sz + Math.random() - 0.5), vel: V(),
    hp, maxHp: hp, yaw: Math.random() * 6, stagger: 0, hurt: 0, flash: 0,
    windup: 0, cool: 0.5, step: Math.random() * 6, dead: 0, spin: 0, rise: 1, orbitT: 0,
    flinch: 0, twist: 0, tilt: (Math.random() - 0.5) * 0.7,
  })
  if (Math.random() < 0.3) sfx.growl()
}

function removeEnemy(e: Enemy) {
  scene.remove(e.rig.root)
  e.rig.mat.dispose()
}

// 경험치 구슬. 메시 하나로 전부 그린다.
interface Gem { pos: THREE.Vector3; xp: number; pull: number; t: number }
const GEM_MAX = 260
let gems: Gem[] = []
const gemMesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.13), new THREE.MeshBasicMaterial(), GEM_MAX)
gemMesh.frustumCulled = false
gemMesh.count = 0
gemMesh.setColorAt(0, new THREE.Color())
scene.add(gemMesh)

// 좀비 머리 위 체력 바. 바탕과 채움을 메시 하나씩으로 전부 그린다.
const BAR_MAX = 80
const barMesh = (color: number) => {
  const g = new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0) // 왼쪽 끝이 기준이다.
  const m = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color, toneMapped: false, fog: false }), BAR_MAX)
  m.frustumCulled = false
  m.count = 0
  scene.add(m)
  return m
}
const barBack = barMesh(0x14101c)
const barFill = barMesh(0xff4a3d)

function updateBars() {
  const m = new THREE.Matrix4()
  const right = V(1, 0, 0).applyQuaternion(camera.quaternion)
  const front = V(0, 0, 1).applyQuaternion(camera.quaternion)
  let n = 0
  for (const e of state === 'play' ? enemies : []) {
    // 두목은 화면 위쪽에 따로 표시한다.
    if (e.dead || e.rise > 0 || e.type.key === 'boss' || n >= BAR_MAX) continue
    const w = 0.8 * e.type.scale
    const at = V(e.pos.x, e.pos.y + (e.type.species === 'rabbit' ? 2.5 : 2.2) * e.type.scale, e.pos.z).addScaledVector(right, -w / 2)
    barBack.setMatrixAt(n, m.compose(tmp.copy(at).addScaledVector(right, -0.03), camera.quaternion, tmp2.set(w + 0.06, 0.15, 1)))
    barFill.setMatrixAt(n, m.compose(tmp.copy(at).addScaledVector(front, 0.02), camera.quaternion, tmp2.set(Math.max(0.001, w * clamp(e.hp / e.maxHp, 0, 1)), 0.09, 1)))
    n++
  }
  barBack.count = barFill.count = n
  barBack.instanceMatrix.needsUpdate = barFill.instanceMatrix.needsUpdate = true
}

let bossHtml = ''
function updateBossHud() {
  const html = enemies
    .filter((e) => e.type.key === 'boss' && !e.dead)
    .map((e) => `<div>두목 좀비 ${Math.ceil(e.hp).toLocaleString()} / ${Math.ceil(e.maxHp).toLocaleString()}<div class="bar"><b style="width:${clamp(e.hp / e.maxHp, 0, 1) * 100}%"></b></div></div>`)
    .join('')
  if (html !== bossHtml) $('boss').innerHTML = bossHtml = html
}

function dropGem(at: THREE.Vector3, xp: number) {
  if (gems.length >= GEM_MAX) {
    gems[Math.floor(Math.random() * GEM_MAX)].xp += xp
    return
  }
  gems.push({ pos: V(at.x + (Math.random() - 0.5) * 0.6, 0.35, at.z + (Math.random() - 0.5) * 0.6), xp, pull: 0, t: Math.random() * 6 })
}

function dropLoot(at: THREE.Vector3) {
  if (Math.random() > 0.17 * run.mods.loot) return
  const roll = Math.random()
  let kind = roll < 0.1 ? 4 : roll < 0.13 ? 5 : roll < 0.16 ? 6 : 3
  if (kind === 3 && Math.random() > (run.hp < run.maxHp * 0.5 ? 0.35 : 0.12)) {
    // 가장 모자란 총의 탄약이 더 잘 나온다.
    const need = WEAPONS.map((w, i) => (i ? 1.1 - run.reserve[i] / w.maxReserve : 0))
    let r = Math.random() * need.reduce((a, b) => a + b, 0)
    kind = need.findIndex((n) => (r -= n) <= 0)
    if (kind < 0) kind = 0
  }
  const mesh = new THREE.Mesh(pickGeos[kind], pickMat)
  scene.add(mesh)
  pickups.push({ mesh, pos: V(at.x, 0.4, at.z), kind, life: 25 })
}

// ---------- 진행 상태 ----------

type State = 'title' | 'select' | 'play' | 'pause' | 'cards' | 'over'
let state: State = 'title'
let elapsed = 0
let level = 1
let xp = 0
let xpStep = 0
let xpStepT = 0
let spawnT = 0
let swarmT = 0
let bossT = 0
let score = 0
let kills = 0
let heads = 0
let combo = 0
let comboT = 0
let bestCombo = 0
let clock = 0
let deathT = 0
// 난이도가 올라가는 배속. 기록은 배속마다 따로 남긴다.
let pace = 1
const stage = () => (elapsed * pace) / 60
const bestKey = () => (pace === 1 ? 'alley-best-2' : `alley-best-2-x${pace}`)
let best = { score: 0, time: 0 }
const clockText = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const showBest = () => ($('best').textContent = best.score ? `최고 기록 ${best.score.toLocaleString()}점, ${clockText(best.time)} 생존` : '')
function setPace(n: number) {
  pace = n
  localStorage.setItem('alley-pace', String(n))
  best = JSON.parse(localStorage.getItem(bestKey()) ?? 'null') ?? { score: 0, time: 0 }
  showBest()
  document.querySelectorAll<HTMLButtonElement>('.pace button').forEach((b) => b.setAttribute('aria-pressed', String(b.value === String(n))))
}
document.querySelectorAll<HTMLButtonElement>('.pace button').forEach((b) => (b.onclick = () => {
  setPace(Number(b.value))
  sfx.ui()
}))
setPace(clamp(Math.round(Number(localStorage.getItem('alley-pace'))) || 1, 1, 3))

function setState(s: State) {
  state = s
  for (const id of ['title', 'select', 'cards', 'pause', 'over']) $(id).classList.toggle('on', id === s)
  $('hud').classList.toggle('on', s !== 'title' && s !== 'select')
  if (s === 'play') lockMouse()
  else if (document.pointerLockElement) document.exitPointerLock()
}

function lockMouse() {
  if (input.device === 'pad' || document.pointerLockElement) return
  // ESC 직후에는 브라우저가 거절할 수 있다. 그때는 화면을 클릭하면 다시 잠근다.
  Promise.resolve(renderer.domElement.requestPointerLock()).catch(() => {})
}
renderer.domElement.addEventListener('mousedown', () => state === 'play' && lockMouse())
document.addEventListener('pointerlockchange', () => {
  if (!document.pointerLockElement && state === 'play' && input.device === 'kbm') setState('pause')
})
addEventListener('blur', () => state === 'play' && setState('pause'))

// ---------- 캐릭터 선택 ----------

const CHARS: { name: string; desc: string; load: () => Promise<Hero> }[] = [
  { name: '갑옷 기사', desc: '눈빛만 새어 나오는 철갑 덩어리', load: async () => knight },
  { name: '레이븐', desc: '폐허에서 돌아온 군인', load: () => loadModel(MODELS.raven) },
  { name: '코델리아', desc: '보라색 옷을 입은 마녀', load: () => loadModel(MODELS.cordelia) },
  { name: '써니', desc: '선글라스를 쓴 꼬리 소녀', load: () => loadModel(MODELS.sunny) },
  { name: '고스 엘프', desc: '망사 스타킹을 신은 엘프', load: () => loadModel(MODELS.goth) },
]
const knight = rig
const loaded: (Promise<Hero> | undefined)[] = []
let charSel = 0
let charReady = true
let selectAt = 0

async function pickChar(i: number) {
  charSel = i
  charReady = false
  localStorage.setItem('alley-char', String(i))
  const cards = [...$('chars').children]
  cards.forEach((c, k) => c.classList.toggle('sel', k === i))
  const note = cards[i].querySelector('span')!
  note.textContent = '불러오는 중'
  try {
    const next = await (loaded[i] ??= CHARS[i].load())
    note.textContent = CHARS[i].desc
    if (charSel !== i) return // 그사이 다른 캐릭터를 골랐다.
    useRig(next)
    charReady = true
  } catch (err) {
    console.error(err)
    loaded[i] = undefined
    note.textContent = '불러오지 못했다. 다시 눌러라'
  }
}
$('chars').replaceChildren(...CHARS.map((c, i) => {
  const b = document.createElement('button')
  b.className = 'card'
  b.append(Object.assign(document.createElement('strong'), { textContent: c.name }), Object.assign(document.createElement('span'), { textContent: c.desc }))
  b.onclick = () => {
    sfx.ui()
    void pickChar(i)
  }
  return b
}))
void pickChar(clamp(Math.round(Number(localStorage.getItem('alley-char'))) || 0, 0, CHARS.length - 1))

function openSelect() {
  unlockAudio()
  sfx.ui()
  clearField()
  selectAt = performance.now()
  setState('select')
}
function confirmChar() {
  // 시작 버튼을 누른 입력이 바로 확정으로 이어지지 않게 한다.
  if (charReady && performance.now() - selectAt > 250) startGame()
}

function clearField() {
  enemies.forEach(removeEnemy)
  shots.forEach((s) => scene.remove(s.mesh))
  pickups.forEach((p) => scene.remove(p.mesh))
  nades.forEach((n) => scene.remove(n.mesh))
  nades = []
  enemies = []
  shots = []
  pickups = []
  gems = []
  score = kills = heads = combo = bestCombo = elapsed = xp = 0
  level = 1
  comboT = spawnT = xpStep = 0
  swarmT = DIRECTOR.swarmEvery
  bossT = DIRECTOR.bossEvery
  orbitMeshes.forEach((m) => (m.visible = false))
  for (const g of gas) g.live = g.mesh.visible = true
  gemMesh.count = 0
  newRun()
}

function startGame() {
  unlockAudio()
  sfx.ui()
  clearField()
  flowTo([[player.pos.x, player.pos.z]], playerFlow)
  setState('play')
  message('살아남아라')
  sfx.wave()
}

let cardSel = 0
let cardPicks: typeof UPGRADES = []
let cardAt = 0
function openCards() {
  cardAt = performance.now()
  sfx.clear()
  cardPicks = [...UPGRADES].sort(() => Math.random() - 0.5).slice(0, 3)
  cardSel = 0
  $('row').replaceChildren(
    ...cardPicks.map((u, i) => {
      const b = document.createElement('button')
      b.className = 'card'
      const tag = document.createElement('em')
      tag.textContent = u.icon
      const name = document.createElement('strong')
      name.textContent = u.name
      const desc = document.createElement('span')
      desc.textContent = u.desc
      b.append(tag, name, desc)
      b.onclick = () => chooseCard(i)
      b.onmouseenter = () => selectCard(i)
      return b
    }),
  )
  setState('cards')
  selectCard(0)
}
function selectCard(i: number) {
  cardSel = i
  ;[...$('row').children].forEach((c, k) => c.classList.toggle('sel', k === i))
}
function chooseCard(i: number) {
  // 쏘던 중에 카드가 떠서 잘못 눌리는 것을 막는다.
  if (state !== 'cards' || performance.now() - cardAt < 450) return
  cardPicks[i].apply(run)
  refillMags() // 탄창 카드를 골랐으면 늘어난 만큼 채운다.
  sfx.pickup()
  // 카드를 고른 직후 포위당하지 않게 둘레를 밀쳐 낸다.
  shove(3.2, 0, 6)
  setState('play')
}

function gameOver() {
  const record = score > best.score
  if (record) {
    best = { score, time: elapsed }
    localStorage.setItem(bestKey(), JSON.stringify(best))
    showBest()
  }
  $('overt').textContent = record ? '신기록!' : player.dead ? '골목에서 쓰러졌다' : '여기까지'
  $('stats').textContent = ''
  const lines = [`${score.toLocaleString()}점, ${clockText(elapsed)} 생존, 레벨 ${level}, 난이도 x${pace}`, `처치 ${kills}, 헤드샷 ${heads}, 최고 콤보 ${bestCombo}`]
  if (!record) lines.push(`최고 기록까지 ${(best.score - score).toLocaleString()}점`)
  for (const l of lines) $('stats').append(Object.assign(document.createElement('div'), { textContent: l }))
  setState('over')
}

function lose() {
  if (player.dead) return
  player.dead = true
  deathT = 1.6
  fx.slowmo(1.2, 0.25)
  sfx.over()
}

$('start').onclick = $('change').onclick = openSelect
$('quit').addEventListener('click', gameOver)
$('again').onclick = startGame
$('go').onclick = confirmChar
$('resume').onclick = () => setState('play')

let msgT = 0
function message(t: string) {
  $('msg').textContent = t
  msgT = 2
}

// ---------- 전투 ----------

const tmp = V()
const tmp2 = V()

function hurtEnemy(e: Enemy, dmg: number, dir: THREE.Vector3, knock: number, kind: '' | 'head' | 'kick' | 'auto', at: THREE.Vector3) {
  if (e.dead) return
  e.hp -= dmg
  e.hurt += dmg * (kind === 'head' ? 1.7 : 1)
  e.flash = 1
  const big = kind === 'head' || kind === 'kick'
  const k = knock / e.type.scale ** 2
  e.vel.x += dir.x * k
  e.vel.z += dir.z * k
  // 맞은 순간 움찔하며 걸음이 끊긴다. 덩치가 크면 덜 밀린다.
  e.flinch = 0.2 / e.type.scale
  e.twist = (Math.random() < 0.5 ? -1 : 1) * (0.35 + Math.random() * 0.3)
  // 맞은 자리의 피와 등 뒤로 뚫고 나가는 피
  fx.burst(at, big ? 12 : 5, BLOOD, 2.6, 0.08, 0.55, 11, tmp2.copy(dir).multiplyScalar(-0.35))
  fx.burst(at, big ? 16 : 6, BLOOD, big ? 6 : 4.5, 0.1, 0.7, 12, tmp2.copy(dir).multiplyScalar(0.9))
  fx.burst(at, 3, furColor(e.type.species), 3, 0.08, 0.8, 7)
  fx.number(at, String(Math.round(dmg)), kind)
  if (e.hp <= 0) return killEnemy(e, dir, kind)
  if (e.hurt >= e.type.stagger && e.stagger <= 0) {
    e.hurt = 0
    e.stagger = 1.7
    e.windup = 0
    sfx.growl()
  }
}

function killEnemy(e: Enemy, dir: THREE.Vector3, kind: string) {
  e.dead = 0.001
  const big = kind === 'head' || kind === 'kick'
  dropGem(e.pos, e.type.xp)
  e.spin = (Math.random() < 0.5 ? -1 : 1) * (5 + Math.random() * 6)
  const f = kind === 'kick' ? 13 : 6
  e.vel.set(dir.x * f, kind === 'kick' ? 6.5 : 4.2, dir.z * f)
  kills++
  combo++
  comboT = 4
  bestCombo = Math.max(bestCombo, combo)
  if (kind === 'head') {
    heads++
    // 머리가 터진다.
    e.rig.head.getWorldPosition(tmp)
    e.rig.head.visible = false
    fx.burst(tmp, 26, BLOOD, 5.5, 0.14, 0.9, 12)
    fx.burst(tmp, 7, 0xe6dcbc, 5, 0.09, 1, 12)
    fx.burst(tmp, 8, furColor(e.type.species), 4.5, 0.12, 0.9, 11)
  }
  const pts = Math.round(e.type.score * (big ? 1.5 : 1) * (1 + Math.min(combo - 1, 20) * 0.1))
  score += pts
  $('combo').animate([{ transform: 'scale(1.6)' }, { transform: 'scale(1)' }], 160)
  sfx.kill(combo)
  // 자동 공격으로 잡을 때는 화면을 멈추지 않는다.
  if (kind !== 'auto') {
    fx.hitstop(big ? 0.08 : 0.045)
    fx.shake(big ? 0.25 : 0.12)
  }
  rumble(0.5, 0.6, 90)
  if (run.mods.leech) run.hp = Math.min(run.maxHp, run.hp + run.mods.leech)
  dropLoot(e.pos)
  if (kind === 'head' && run.mods.boom) explode(tmp.copy(e.pos).setY(1).clone(), 2.6, 45 * run.mods.boom, false)
}

function explode(at: THREE.Vector3, radius: number, dmg: number, hurtsPlayer: boolean) {
  sfx.boom()
  fx.shake(0.8)
  fx.hitstop(0.06)
  rumble(1, 1, 260)
  fx.ring(at, radius, 0xffc060)
  fx.burst(at, 40, 0xff8a2a, 9, 0.24, 0.6, 5)
  fx.burst(at, 24, 0x55505c, 5, 0.32, 1.1, -1)
  fx.muzzle(at, 6)
  for (const e of enemies) {
    const d = Math.hypot(e.pos.x - at.x, e.pos.z - at.z)
    if (d > radius || e.dead) continue
    hurtEnemy(e, dmg * (1 - (d / radius) * 0.5), V(e.pos.x - at.x, 0, e.pos.z - at.z).normalize(), 8, '', V(e.pos.x, 1.2, e.pos.z))
  }
  if (hurtsPlayer) {
    const d = Math.hypot(player.pos.x - at.x, player.pos.z - at.z)
    if (d < radius * 0.75) hurtPlayer(22)
  }
  for (const g of gas) if (g.live && g.pos.distanceTo(at) < radius) popGas(g)
}

function popGas(g: (typeof gas)[number]) {
  g.live = g.mesh.visible = false
  explode(g.pos.clone(), 4.6, 230, true)
}

function hurtPlayer(d: number) {
  if (player.kickT > 0 || player.hurtT > 0 || player.dead) return // 발차기 중이거나 방금 맞았으면 무적이다.
  run.hp -= d
  player.hurtT = 0.35
  fx.shake(0.45)
  sfx.hurt()
  rumble(0.9, 0.4, 180)
  if (run.hp <= 0) lose()
}

function raySphere(o: THREE.Vector3, d: THREE.Vector3, c: THREE.Vector3, r: number) {
  const x = c.x - o.x, y = c.y - o.y, z = c.z - o.z
  const b = x * d.x + y * d.y + z * d.z
  const q = x * x + y * y + z * z - b * b
  if (b < 0 || q > r * r) return -1
  return b - Math.sqrt(r * r - q)
}

interface Target { t: number; enemy?: Enemy; head?: boolean; gas?: (typeof gas)[number]; n?: THREE.Vector3 }
function castShot(o: THREE.Vector3, d: THREE.Vector3, max: number, pad = 1): Target {
  const w = rayWorld(o, d, max)
  let best: Target = { t: w ? w.t : max, n: w ? V(w.nx, w.ny, w.nz) : undefined }
  for (const e of enemies) {
    if (e.dead || e.rise > 0.6) continue
    const s = e.type.scale
    if (raySphere(o, d, tmp.set(e.pos.x, e.pos.y + s, e.pos.z), 1.5 * s) < 0 && o.distanceTo(tmp) > 1.5 * s) continue
    e.rig.head.getWorldPosition(tmp)
    tmp.y += 0.22 * s
    const h = raySphere(o, d, tmp, 0.32 * s * pad)
    let b = -1
    for (const [y, r] of [[1.08, 0.36], [0.75, 0.3], [0.35, 0.28]]) {
      const t = raySphere(o, d, tmp.set(e.pos.x, e.pos.y + y * s, e.pos.z), r * s * pad)
      if (t > 0 && (b < 0 || t < b)) b = t
    }
    const head = h > 0 && (b < 0 || h < b + 0.12)
    const t = head ? h : b
    if (t > 0 && t < best.t) best = { t, enemy: e, head }
  }
  for (const g of gas) {
    if (!g.live) continue
    const t = raySphere(o, d, g.pos, 0.38)
    if (t > 0 && t < best.t) best = { t, gas: g }
  }
  return best
}

const muzzlePos = V()
function fire() {
  const i = player.weapon
  const w = WEAPONS[i]
  player.mag[i]--
  player.cool = 1 / (w.rate * run.mods.rate)
  guns[i].updateWorldMatrix(true, false)
  guns[i].localToWorld(muzzlePos.set(0, 0.06, MUZZLE[i]))
  const eye = tmp.copy(player.pos).setY(1.5).clone()
  const fwd = camera.getWorldDirection(V())
  // 카메라와 캐릭터 사이에 있는 것은 건너뛴다.
  const start = camera.position.clone().addScaledVector(fwd, camera.position.distanceTo(eye) * 0.85)
  const point = start.clone().addScaledVector(fwd, castShot(start, fwd, 60).t)
  const base = point.sub(eye).normalize()
  const spread = w.spread * (player.aim > 0.6 ? 1 : 2.6) + player.bloom * 0.03
  let hit = false
  let headHit = false
  const total = new Map<Enemy, { dmg: number; head: boolean; at: THREE.Vector3 }>()
  for (let p = 0; p < w.pellets; p++) {
    const a = Math.random() * Math.PI * 2
    const r = Math.sqrt(Math.random()) * spread
    const right = V(-base.z, 0, base.x).normalize()
    const up = V().crossVectors(right, base)
    const d = base.clone().addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize()
    const t = castShot(eye, d, 60)
    const end = eye.clone().addScaledVector(d, t.t)
    fx.tracer(muzzlePos, end)
    if (t.enemy) {
      const fall = i === 2 ? clamp(1.25 - t.t / 16, 0.25, 1) : 1
      const dmg = w.dmg * run.mods.dmg[i] * fall * (t.head ? run.mods.head : 1)
      const cur = total.get(t.enemy) ?? { dmg: 0, head: false, at: end }
      cur.dmg += dmg
      cur.head ||= !!t.head
      total.set(t.enemy, cur)
    } else if (t.gas) {
      if (t.gas.live) popGas(t.gas)
    } else if (t.n) {
      fx.hole(end, t.n)
      fx.burst(end, i === 2 ? 2 : 5, 0xffd9a0, 3.5, 0.045, 0.35, 12, t.n.multiplyScalar(0.7))
      fx.burst(end, 2, 0x9a938c, 1.4, 0.12, 0.6, 1, t.n)
    }
  }
  for (const [e, h] of total) {
    hit = true
    headHit ||= h.head
    hurtEnemy(e, h.dmg, V(base.x, 0, base.z).normalize(), w.knock * (i === 2 ? h.dmg / 40 : 1), h.head ? 'head' : '', h.at)
  }
  if (hit) {
    ;(headHit ? sfx.head : sfx.hit)()
    const m = $('hitm')
    m.style.setProperty('--c', headHit ? '#ffd23a' : '#fff')
    m.animate([{ opacity: 1, transform: `scale(${headHit ? 1.8 : 1.3})` }, { opacity: 0, transform: 'scale(.9)' }], 220)
    fx.hitstop(headHit ? 0.05 : [0.028, 0.014, 0.065][i])
    fx.shake(headHit ? 0.16 : 0.08)
  }
  sfx.shoot(i)
  fx.shake(w.shake)
  fx.muzzle(muzzlePos, i === 2 ? 1.6 : 1, base)
  fx.burst(muzzlePos, i === 2 ? 5 : 2, 0xb8b4b0, 1, 0.07, 0.5, -1.5, base.clone().multiplyScalar(1.2))
  const side = V(Math.cos(player.yaw), 0, -Math.sin(player.yaw))
  fx.burst(muzzlePos.clone().addScaledVector(base, -0.4), 1, i === 2 ? 0xd8402f : 0xe8b84a, 2.4, 0.06, 1.3, 11, side.multiplyScalar(0.9))
  player.pitch += w.recoil * (0.8 + Math.random() * 0.4)
  player.yaw += (Math.random() - 0.5) * w.recoil * 0.7
  player.recoil = 1
  player.punch = Math.min(1.6, player.punch + [0.75, 0.42, 1.6][i])
  player.bloom = Math.min(1, player.bloom + (i === 1 ? 0.13 : 0.35))
  rumble(i === 2 ? 1 : 0.35, 0.7, i === 2 ? 170 : 60)
}

function throwGrenade() {
  run.grenades--
  player.throwT = 0.4
  player.reload = 0
  player.face = player.yaw
  const dir = camera.getWorldDirection(V())
  const mesh = new THREE.Mesh(nadeGeo, toon())
  mesh.castShadow = true
  scene.add(mesh)
  // 벽 너머로 새지 않도록 몸 안쪽에서 출발한다.
  const pos = V(player.pos.x, 1.55, player.pos.z)
  const vel = dir.multiplyScalar(10).add(V(player.vel.x * 0.5, 3.2, player.vel.z * 0.5))
  nades.push({ mesh, pos, vel, fuse: GRENADE.fuse })
  sfx.pin()
  sfx.whoosh()
}

function updateNades(dt: number) {
  nades = nades.filter((n) => {
    n.fuse -= dt
    n.vel.y -= 15 * dt
    let step = n.vel.length() * dt
    const d = tmp.copy(n.vel).normalize().clone()
    const h = step > 1e-5 ? rayWorld(n.pos, d, step + 0.09) : null
    if (h) {
      step = Math.max(0, h.t - 0.09)
      const nor = V(h.nx, h.ny, h.nz)
      if (n.vel.length() > 2.5) sfx.bounce()
      n.vel.addScaledVector(nor, -1.42 * n.vel.dot(nor)).multiplyScalar(0.72)
    }
    n.pos.addScaledVector(d, step)
    // 좀비 몸에 맞으면 그 발밑에 떨어진다.
    if (Math.hypot(n.vel.x, n.vel.z) > 2 && enemies.some((e) => !e.dead && n.pos.y < 1.9 * e.type.scale && Math.hypot(e.pos.x - n.pos.x, e.pos.z - n.pos.z) < 0.45 * e.type.scale)) {
      n.vel.x *= -0.12
      n.vel.z *= -0.12
      sfx.bounce()
    }
    n.pos.y = Math.max(0.09, n.pos.y)
    n.mesh.position.copy(n.pos)
    n.mesh.rotation.x += n.vel.length() * dt * 2
    ;(n.mesh.material as THREE.MeshToonMaterial).emissive.setRGB(Math.sin(n.fuse * 38) > 0 ? 0.7 : 0, 0, 0)
    if (n.fuse > 0) return true
    scene.remove(n.mesh)
    ;(n.mesh.material as THREE.Material).dispose()
    explode(n.pos.clone(), GRENADE.radius, GRENADE.dmg, true)
    return false
  })
}

function startReload() {
  const i = player.weapon
  if (player.reload > 0 || player.mag[i] >= magSize(i) || run.reserve[i] <= 0) return
  player.reload = player.reloadMax = WEAPONS[i].reload / run.mods.reload
  sfx.reloadOut()
}

const kickRange = () => 2.4 * Math.sqrt(run.mods.kick)
const kickable = () =>
  enemies.find((e) => !e.dead && e.stagger > 0 && Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z) < kickRange() + e.type.scale * 0.2)

function doKick() {
  sfx.whoosh()
  const fw = V(-Math.sin(player.face), 0, -Math.cos(player.face))
  let hit = false
  let strong = false
  for (const e of enemies) {
    if (e.dead) continue
    const d = V(e.pos.x - player.pos.x, 0, e.pos.z - player.pos.z)
    const len = d.length()
    d.normalize()
    if (len > kickRange() + e.type.scale * 0.2 || (len > 0.9 && d.dot(fw) < 0.1)) continue
    const s = e.stagger > 0
    strong ||= s
    hit = true
    hurtEnemy(e, (s ? 120 : 24) * run.mods.kick, d, s ? 13 : 7, 'kick', V(e.pos.x, 1.2 * e.type.scale, e.pos.z))
  }
  if (!hit) return
  sfx.kick()
  fx.shake(strong ? 0.75 : 0.4)
  fx.hitstop(strong ? 0.13 : 0.06)
  fx.ring(player.pos, kickRange(), 0xfff0c0)
  rumble(1, 0.8, 200)
}

// ---------- 자동 공격 능력 ----------

const orbitGeo = weld([
  { g: cyl(0.015, 0.015, 0.9, 5), c: 0xd9b27a },
  { g: new THREE.BoxGeometry(0.2, 0.16, 0.07), c: 0xe0a05a, p: [0, 0.28, 0] },
  { g: new THREE.BoxGeometry(0.2, 0.16, 0.07), c: 0xc98440, p: [0, 0.08, 0] },
  { g: new THREE.BoxGeometry(0.2, 0.16, 0.07), c: 0xe0a05a, p: [0, -0.12, 0] },
])
const orbitMeshes = Array.from({ length: 8 }, () => {
  const m = new THREE.Mesh(orbitGeo, pickMat)
  m.visible = false
  m.scale.setScalar(1.25)
  scene.add(m)
  return m
})
let zapT = 0
let pulseT = 0

/** 둘레의 좀비를 밀쳐 낸다. dmg가 0이면 밀기만 한다. */
function shove(radius: number, dmg: number, knock: number) {
  for (const e of enemies) {
    const d = V(e.pos.x - player.pos.x, 0, e.pos.z - player.pos.z)
    if (e.dead || d.length() > radius) continue
    d.normalize()
    if (dmg) hurtEnemy(e, dmg, d, knock, 'auto', V(e.pos.x, 1, e.pos.z))
    else {
      e.vel.addScaledVector(d, knock / e.type.scale)
      e.windup = 0
    }
  }
  fx.ring(player.pos, radius, 0xff5a3a)
}

function updateSkills(dt: number) {
  if (player.dead) return
  const { orbit, zap, pulse } = run.skills
  const blades = orbit ? Math.min(8, orbit + 1) : 0
  const reach = 1.75 + orbit * 0.08
  orbitMeshes.forEach((m, i) => {
    m.visible = i < blades
    if (!m.visible) return
    const a = clock * 3 + (i / blades) * Math.PI * 2
    m.position.set(player.pos.x + Math.cos(a) * reach, 1, player.pos.z + Math.sin(a) * reach)
    m.rotation.set(0, -a, -0.5)
    for (const e of enemies) {
      if (e.dead || e.orbitT > 0 || Math.hypot(e.pos.x - m.position.x, e.pos.z - m.position.z) > 0.4 + 0.35 * e.type.scale) continue
      e.orbitT = 0.45
      hurtEnemy(e, 20 + orbit * 7, V(e.pos.x - player.pos.x, 0, e.pos.z - player.pos.z).normalize(), 2.5, 'auto', m.position.clone())
    }
  })
  if (zap && (zapT -= dt) <= 0) {
    zapT = 2.4
    const near = enemies
      .filter((e) => !e.dead && e.rise <= 0)
      .map((e) => ({ e, d: Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z) }))
      .filter((o) => o.d < 10)
      .sort((a, b) => a.d - b.d)
      .slice(0, zap + 1)
    for (const { e } of near) {
      // 지그재그로 꺾이는 번개
      let from = V(e.pos.x + 0.6, 7, e.pos.z)
      for (let i = 1; i <= 4; i++) {
        const to = V(e.pos.x + (i < 4 ? (Math.random() - 0.5) * 1.1 : 0), 7 - i * 1.5, e.pos.z + (i < 4 ? (Math.random() - 0.5) * 1.1 : 0))
        fx.tracer(from, to)
        from = to
      }
      fx.burst(from, 8, 0x9fd8ff, 5, 0.07, 0.35, 4)
      hurtEnemy(e, 55 + zap * 18, V(0, 0, 0), 0, 'auto', from)
    }
    if (near.length) sfx.zap()
  }
  if (pulse && (pulseT -= dt) <= 0) {
    pulseT = 3.4
    const radius = 2.6 + pulse * 0.4
    fx.burst(V(player.pos.x, 0.4, player.pos.z), 22, 0xe0391e, radius * 2.2, 0.13, 0.5, 6)
    shove(radius, 22 + pulse * 14, 8)
    sfx.whoosh()
  }
}

function updateGems(dt: number) {
  const reach = 2.7 * run.mods.magnet
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const c = new THREE.Color()
  if ((xpStepT -= dt) <= 0) xpStep = 0
  gems = gems.filter((g) => {
    g.t += dt
    const dx = player.pos.x - g.pos.x
    const dz = player.pos.z - g.pos.z
    const d = Math.hypot(dx, dz)
    if (d < reach || g.pull > 0) {
      g.pull = Math.min(22, g.pull + dt * 34)
      const k = Math.min(d, g.pull * dt) / (d || 1)
      g.pos.x += dx * k
      g.pos.z += dz * k
    }
    if (d > 0.55) return true
    xp += g.xp
    sfx.xp(xpStep++)
    xpStepT = 0.6
    return false
  })
  gems.forEach((g, i) => {
    q.setFromEuler(new THREE.Euler(0, g.t * 3, 0))
    m.compose(tmp.set(g.pos.x, 0.38 + Math.sin(g.t * 4) * 0.07, g.pos.z), q, tmp2.set(1, 1.35, 1).multiplyScalar(g.xp > 5 ? 1.7 : g.xp > 1 ? 1.25 : 1))
    gemMesh.setMatrixAt(i, m)
    gemMesh.setColorAt(i, c.set(g.xp > 5 ? 0xff5a7a : g.xp > 1 ? 0xffd23a : 0x58e0ff))
  })
  gemMesh.count = gems.length
  gemMesh.instanceMatrix.needsUpdate = true
  if (gemMesh.instanceColor) gemMesh.instanceColor.needsUpdate = true
  if (xp >= xpNeed(level) && !player.dead) {
    xp -= xpNeed(level)
    level++
    refillMags()
    openCards()
  }
}

// ---------- 갱신 ----------

function updatePlayer(dt: number, real: number) {
  const p = player
  if (p.dead) {
    motion = STILL
    rig.body.rotation.x = damp(rig.body.rotation.x, Math.PI / 2, 5, dt)
    rig.body.position.y = damp(rig.body.position.y, 0.15, 5, dt)
    return
  }
  // 시점. 게임패드는 적 근처에서 조준이 느려진다.
  let sens = lerp(1, 0.55, p.aim)
  if (input.device === 'pad') {
    const f = camera.getWorldDirection(V())
    if (castShot(camera.position.clone().addScaledVector(f, 1), f, 30, 1.7).enemy) sens *= 0.5
  }
  p.yaw -= input.lookX * sens
  p.pitch = clamp(p.pitch - input.lookY * sens, -1.1, 1)
  if (input.turn && !p.turnLeft) p.turnLeft = Math.PI
  if (p.turnLeft) {
    const s = Math.min(p.turnLeft, real * 15)
    p.yaw += s
    p.turnLeft -= s
  }

  // 발차기
  const target = kickable()
  if (input.kick && p.kickT <= 0) {
    p.kickT = 0.5
    p.kicked = false
    p.reload = 0
    if (target) p.face = Math.atan2(p.pos.x - target.pos.x, p.pos.z - target.pos.z)
    else p.face = p.yaw
  }
  if (p.kickT > 0) {
    p.kickT -= dt
    if (!p.kicked && p.kickT < 0.32) {
      p.kicked = true
      doKick()
    }
  }

  // 무기
  p.throwT -= dt
  const busy = p.kickT > 0
  if (input.grenade && !busy && p.throwT <= 0) {
    if (run.grenades > 0) throwGrenade()
    else sfx.empty()
  }
  let nw = input.weapon >= 0 ? input.weapon : p.weapon
  if (input.cycle) nw = (p.weapon + input.cycle + 3) % 3
  if (nw !== p.weapon) {
    p.weapon = nw
    p.reload = 0
    p.cool = 0.22
    p.raise = 1
    sfx.reloadOut()
  }
  const w = WEAPONS[p.weapon]
  p.cool -= dt
  p.queued = input.firePressed ? 0.18 : p.queued - dt
  const aiming = !busy && (input.aim || input.fire)
  p.aim = damp(p.aim, input.aim && !busy ? 1 : 0, 14, real)
  if (input.reload) startReload()
  if (p.reload > 0) {
    p.reload -= dt
    if (p.reload <= 0) {
      const n = Math.min(magSize(p.weapon) - p.mag[p.weapon], run.reserve[p.weapon])
      p.mag[p.weapon] += n
      run.reserve[p.weapon] -= n
      sfx.reloadIn()
    }
  }
  if (!busy && p.throwT <= 0 && p.cool <= 0 && p.reload <= 0 && (w.auto ? input.fire : p.queued > 0)) {
    p.queued = 0
    if (p.mag[p.weapon] > 0) {
      p.face = p.yaw
      fire()
    } else {
      sfx.empty()
      p.cool = 0.25
      startReload()
    }
  }
  p.bloom = damp(p.bloom, 0, 5, dt)
  p.recoil = damp(p.recoil, 0, 16, dt)
  p.raise = damp(p.raise, 0, 10, dt)
  p.punch = damp(p.punch, 0, 13, dt)
  p.hurtT -= real

  // 이동
  const mv = V(input.moveX, 0, -input.moveY)
  if (mv.length() > 1) mv.normalize()
  mv.applyAxisAngle(V(0, 1, 0), p.yaw)
  const sprint = input.sprint && !aiming && mv.length() > 0.3
  const speed = (busy ? 0.6 : aiming ? 1.9 : sprint ? 5.6 : 3.4) * run.mods.speed
  p.vel.x = damp(p.vel.x, mv.x * speed, 12, dt)
  p.vel.z = damp(p.vel.z, mv.z * speed, 12, dt)
  p.pos.x += p.vel.x * dt
  p.pos.z += p.vel.z * dt
  pushOut(p.pos, 0.35, false)

  // 자세
  const sp = Math.hypot(p.vel.x, p.vel.z)
  const oldFace = p.face
  if (!busy) {
    const want = aiming ? p.yaw : sp > 0.4 ? Math.atan2(-p.vel.x, -p.vel.z) : p.face
    p.face += angleTo(p.face, want) * (1 - Math.exp(-(aiming ? 22 : 11) * dt))
  }
  p.step += sp * dt * 2.5
  rig.root.position.copy(p.pos)
  rig.root.rotation.y = p.face
  const kick = busy ? Math.sin(Math.min(1, (1 - p.kickT / 0.5) * 1.5) * Math.PI) : 0
  motion = {
    speed: sp,
    dir: sp > 0.3 ? angleTo(p.face, Math.atan2(-p.vel.x, -p.vel.z)) : 0,
    turn: dt > 0 ? angleTo(oldFace, p.face) / dt : 0,
    aim: aiming ? 1 : 0,
    kick,
  }
  rig.body.position.y = kick * 0.12

  // 상체. 목표 자세를 정하고 부드럽게 따라가게 한다. 다리와 허리는 rig.sync가 움직인다.
  const rel = p.reload > 0 ? Math.sin((1 - p.reload / p.reloadMax) * Math.PI) : 0
  const lift = (aiming ? Math.PI / 2 + p.pitch : 0.75 + Math.min(0.25, sp * 0.045) + Math.sin(p.step * 2) * Math.min(0.05, sp * 0.012)) + p.recoil * 0.14 - rel * 0.55 - p.raise * 0.8
  const armL: [number, number] = [lift - rel * 0.5 + (p.weapon === 0 ? 0 : 0.1), rig.cross + rel * 0.35]
  let bow = p.recoil * 0.08
  if (p.throwT > 0) {
    const t = 1 - p.throwT / 0.4
    armL[0] = lerp(3.4, 0.5, t)
    armL[1] = 0.1
    bow = lerp(0.25, -0.25, t)
  }
  if (busy) {
    armL[0] = -kick * 0.8
    armL[1] = -kick
    bow = kick * 0.35
  }
  const ease = (g: THREE.Object3D, x: number, y: number, z: number, k: number) => g.rotation.set(damp(g.rotation.x, x, k, dt), damp(g.rotation.y, y, k, dt), damp(g.rotation.z, z, k, dt))
  const quick = aiming || busy || p.throwT > 0 ? 26 : 12
  ease(rig.torso, bow, 0, 0, 18)
  ease(rig.head, aiming ? p.pitch * 0.6 : 0, aiming ? 0 : clamp(angleTo(p.face, p.yaw), -0.8, 0.8), 0, 14)
  ease(rig.armR, lift, 0, -0.12, quick)
  ease(rig.armL, armL[0], 0, armL[1], quick)
  rig.tail.rotation.set(Math.sin(clock * 3) * 0.12 + sp * 0.04, Math.sin(clock * 2.1 + p.step * 0.5) * (0.25 + sp * 0.05), 0)
  guns.forEach((g, i) => {
    g.visible = i === p.weapon
    g.position.y = -rig.grip + p.recoil * 0.13 // 반동으로 총이 뒤로 밀린다.
  })
  rig.mat.emissive.setRGB(Math.max(0, p.hurtT) * 1.6, 0, 0)

  const pr = $('prompt')
  pr.style.display = target && !busy ? 'block' : 'none'
  if (target) pr.textContent = input.device === 'pad' ? 'A 발차기' : 'F 발차기'
}

function updateEnemies(dt: number) {
  flowT -= dt
  if (flowT <= 0) {
    flowT = 0.25
    flowTo([[player.pos.x, player.pos.z]], playerFlow)
  }
  for (const e of enemies) {
    const r = e.rig
    const s = e.type.scale
    e.flash = damp(e.flash, 0, 14, dt)
    r.mat.emissive.setScalar(e.flash * 0.9)

    if (e.dead) {
      e.dead += dt
      e.vel.y -= 16 * dt
      e.pos.addScaledVector(e.vel, dt)
      if (e.pos.y < 0.15) {
        e.pos.y = 0.15
        e.vel.y *= -0.35
        e.vel.x *= 0.7
        e.vel.z *= 0.7
        e.spin *= 0.5
      }
      pushOut(e.pos, 0.3, true)
      r.body.rotation.x = damp(r.body.rotation.x, 1.5, 9, dt)
      r.root.rotation.y += e.spin * dt
      r.root.position.copy(e.pos)
      r.armL.rotation.x = r.armR.rotation.x = 2.6
      if (e.dead > 0.95) {
        fx.burst(V(e.pos.x, 0.5, e.pos.z), 16, furColor(e.type.species), 3, 0.15, 0.8, 7)
        fx.burst(V(e.pos.x, 0.5, e.pos.z), 12, BLOOD, 3, 0.13, 0.8, 9)
        removeEnemy(e)
      }
      continue
    }

    const dxp = player.pos.x - e.pos.x
    const dzp = player.pos.z - e.pos.z
    const dp = Math.hypot(dxp, dzp)
    r.detail(dp < 13)
    e.orbitT -= dt
    if (e.rise > 0) {
      // 땅에서 기어 나온다.
      e.rise -= dt * 1.5
      e.pos.y = -1.9 * s * Math.max(0, e.rise)
      r.root.position.copy(e.pos)
      r.root.rotation.y = e.yaw
      r.armL.rotation.x = r.armR.rotation.x = 2.9
      if (Math.random() < dt * 20) fx.burst(V(e.pos.x, 0.1, e.pos.z), 2, 0x6a6570, 2.5, 0.12, 0.5, 9)
      if (e.rise <= 0) e.pos.y = 0
      continue
    }
    // 너무 멀어진 좀비는 가까운 곳에서 다시 나온다.
    if (flowAt(playerFlow, e.pos.x, e.pos.z) > 19) {
      const [x, z] = farCell()
      e.pos.set(x, 0, z)
      e.rise = 1
      continue
    }
    e.flinch -= dt
    e.twist = damp(e.twist, 0, 7, dt)
    if (dp < 12 && Math.random() < dt * 0.1) sfx.growl(1 - dp / 14)
    e.cool -= dt
    e.hurt = Math.max(0, e.hurt - dt * e.type.stagger * 0.12)
    const reach = 0.95 + 0.4 * s
    let speed = 0
    let tx = 0
    let tz = 0
    const airborne = e.pos.y > 0.01

    if (e.stagger > 0) {
      e.stagger -= dt
    } else if (e.windup > 0) {
      e.windup -= dt
      e.yaw += angleTo(e.yaw, Math.atan2(-dxp, -dzp)) * Math.min(1, dt * 5)
      if (e.windup <= 0) {
        e.cool = e.type.ranged ? 2 : 0.9
        if (e.type.ranged) {
          const from = V(e.pos.x, 1.5 * s, e.pos.z)
          const to = V(player.pos.x, 1.1, player.pos.z)
          const t = Math.max(0.35, from.distanceTo(to) / 11)
          const vel = to.sub(from).divideScalar(t)
          vel.y += 4 * t
          const mesh = new THREE.Mesh(shotGeo, pickMat)
          scene.add(mesh)
          shots.push({ mesh, pos: from, vel, dmg: e.type.dmg, life: 3 })
          sfx.whoosh()
        } else if (dp < reach + 0.45) hurtPlayer(e.type.dmg)
        else sfx.whoosh()
      }
    } else if (!airborne) {
      const see = clearPath(e.pos.x, e.pos.z, player.pos.x, player.pos.z)
      const inRange = !player.dead && (e.type.ranged ? dp < 9 && see : dp < reach)
      if (inRange) {
        const a = Math.atan2(-dxp, -dzp)
        e.yaw += angleTo(e.yaw, a) * Math.min(1, dt * 9)
        if (e.cool <= 0) e.windup = e.type.ranged ? 0.75 : 0.48
      } else {
        if (see) tmp.set(player.pos.x, 0, player.pos.z)
        else flowNext(playerFlow, e.pos.x, e.pos.z, tmp)
        tx = tmp.x - e.pos.x
        tz = tmp.z - e.pos.z
        const l = Math.hypot(tx, tz) || 1
        tx /= l
        tz /= l
        speed = e.type.speed * DIRECTOR.speed(stage()) * (e.flinch > 0 ? 0.15 : 1)
        // 절뚝거리는 걸음
        if (e.type.key !== 'runner') speed *= 1 + Math.sin(e.step) * 0.45
        e.yaw += angleTo(e.yaw, Math.atan2(-tx, -tz)) * Math.min(1, dt * 8)
      }
    }

    // 서로 겹치지 않게 민다.
    for (const o of enemies) {
      if (o === e || o.dead) continue
      const ox = e.pos.x - o.pos.x
      const oz = e.pos.z - o.pos.z
      const d = Math.hypot(ox, oz)
      const min = 0.42 * (s + o.type.scale)
      if (d < min && d > 1e-4) {
        e.pos.x += (ox / d) * (min - d) * 0.5
        e.pos.z += (oz / d) * (min - d) * 0.5
      }
    }
    // 플레이어 몸을 통과하지 못한다.
    const body = 0.35 + 0.42 * s
    if (dp < body && dp > 1e-4 && !player.dead) {
      e.pos.x -= (dxp / dp) * (body - dp)
      e.pos.z -= (dzp / dp) * (body - dp)
    }
    if (airborne || e.vel.y > 0) {
      e.vel.y -= 14 * dt
      e.pos.y = Math.max(0, e.pos.y + e.vel.y * dt)
    } else {
      e.vel.y = 0
      e.vel.x = damp(e.vel.x, 0, 6, dt)
      e.vel.z = damp(e.vel.z, 0, 6, dt)
    }
    e.pos.x += (tx * speed + e.vel.x) * dt
    e.pos.z += (tz * speed + e.vel.z) * dt
    pushOut(e.pos, 0.38 * s, true)

    // 자세
    e.step += speed * dt * 3.2
    const sw = speed ? Math.sin(e.step) : 0
    r.root.position.copy(e.pos)
    r.root.rotation.y = e.yaw
    r.legL.rotation.x = sw * 0.75
    r.legR.rotation.x = e.type.key === 'runner' ? -sw * 0.75 : -sw * 0.28 // 한쪽 다리를 끈다.
    r.body.position.y = Math.abs(sw) * 0.05
    r.tail.rotation.y = Math.sin(clock * 4 + e.step) * 0.4
    if (e.stagger > 0) {
      r.torso.rotation.set(-0.55, Math.sin(clock * 9) * 0.15, Math.sin(clock * 7) * 0.2)
      r.head.rotation.set(-0.4, 0, Math.sin(clock * 11) * 0.3)
      r.armL.rotation.set(0.5, 0, 0)
      r.armR.rotation.set(0.5, 0, 0)
    } else {
      const wind = e.windup > 0 ? 1 : 0
      const hitPose = e.cool > 0.6 && !wind && !e.type.ranged ? 1 : 0
      const arm = wind ? 2.6 : hitPose ? 0.9 : 1.45
      r.torso.rotation.set(damp(r.torso.rotation.x, wind ? 0.3 : hitPose ? -0.5 : e.type.key === 'runner' ? -0.35 : -0.12, 14, dt) + Math.abs(e.twist) * 0.35, e.twist, sw * 0.13 + e.tilt * 0.2)
      r.head.rotation.set(0.1 + Math.abs(e.twist) * 0.7, e.twist * 0.6, e.tilt + sw * 0.16)
      r.armR.rotation.set(damp(r.armR.rotation.x, arm + sw * 0.15, 16, dt), 0, 0)
      r.armL.rotation.set(damp(r.armL.rotation.x, (e.type.ranged && wind ? 1 : arm - e.tilt * 0.5) - sw * 0.15, 16, dt), 0, 0)
      if (wind && Math.sin(clock * 50) > 0) r.mat.emissive.setRGB(0.6, 0.08, 0.02)
    }
  }
  enemies = enemies.filter((e) => e.dead <= 0.95)
}

function updateItems(dt: number) {
  shots = shots.filter((s) => {
    s.life -= dt
    s.vel.y -= 8 * dt
    s.pos.addScaledVector(s.vel, dt)
    s.mesh.position.copy(s.pos)
    s.mesh.rotation.x += dt * 14
    const hitP = Math.hypot(s.pos.x - player.pos.x, s.pos.z - player.pos.z) < 0.5 && s.pos.y < 1.9
    // 벽에 막히면 터진다.
    const wall = !clearPath(s.pos.x - s.vel.x * dt * 2, s.pos.z - s.vel.z * dt * 2, s.pos.x + s.vel.x * dt, s.pos.z + s.vel.z * dt)
    if (hitP) hurtPlayer(s.dmg)
    if (!hitP && !wall && s.pos.y > 0.05 && s.life > 0) return true
    fx.burst(s.pos, 12, 0x7fe08a, 4, 0.08)
    scene.remove(s.mesh)
    return false
  })
  pickups = pickups.filter((p) => {
    p.life -= dt
    const dx = player.pos.x - p.pos.x
    const dz = player.pos.z - p.pos.z
    const d = Math.hypot(dx, dz)
    const full = p.kind > 4 ? false : p.kind === 4 ? run.grenades >= GRENADE.max : p.kind < 3 ? run.reserve[p.kind] >= WEAPONS[p.kind].maxReserve : run.hp >= run.maxHp
    if (!full && d < 2.6 * run.mods.magnet) {
      p.pos.x += (dx / d) * dt * 9
      p.pos.z += (dz / d) * dt * 9
    }
    p.mesh.position.set(p.pos.x, 0.4 + Math.sin(clock * 4 + p.life) * 0.08, p.pos.z)
    p.mesh.rotation.y += dt * 2.5
    p.mesh.visible = p.life > 5 || Math.sin(p.life * 16) > 0
    const got = !full && d < 0.7
    if (got) {
      const at = V(player.pos.x, 2.2, player.pos.z)
      if (p.kind < 3) {
        const w = WEAPONS[p.kind]
        run.reserve[p.kind] = Math.min(w.maxReserve, run.reserve[p.kind] + w.pickup)
        fx.number(at, `${w.name} 탄약 +${w.pickup}`, 'good')
      } else if (p.kind === 4) {
        run.grenades++
        fx.number(at, '수류탄 +1', 'good')
      } else if (p.kind === 5) {
        run.mods.reload *= 1.1
        fx.number(at, '장전 속도 +10%', 'good')
      } else if (p.kind === 6) {
        run.mods.mag *= 1.1
        fx.number(at, '탄창 크기 +10%', 'good')
      } else {
        run.hp = Math.min(run.maxHp, run.hp + 25)
        fx.number(at, '떡볶이 +25', 'good')
      }
      sfx.pickup()
    }
    if (!got && p.life > 0) return true
    scene.remove(p.mesh)
    return false
  })
}

/** 시간에 맞춰 좀비를 내보낸다. */
function updateDirector(dt: number) {
  if (player.dead) return
  elapsed += dt
  const min = stage()
  const alive = enemies.filter((e) => !e.dead).length
  spawnT -= dt
  if (spawnT <= 0 && alive < DIRECTOR.alive(min)) {
    spawn(DIRECTOR.pick(min))
    spawnT = DIRECTOR.interval(min) * (0.6 + Math.random() * 0.8)
  }
  if ((swarmT -= dt * pace) <= 0) {
    swarmT = DIRECTOR.swarmEvery
    message('좀비 떼가 몰려온다')
    sfx.wave()
    for (let i = 0; i < 6 + Math.min(10, min * 1.5); i++) spawn(i % 3 ? 'thug' : 'runner')
    for (const g of gas) g.live = g.mesh.visible = true
    run.grenades = Math.min(GRENADE.max, run.grenades + 1)
  }
  if ((bossT -= dt * pace) <= 0) {
    bossT = DIRECTOR.bossEvery
    spawn('boss')
    message('두목이 냄새를 맡았다')
    sfx.wave()
  }
}

const camPos = V()
function updateCamera(real: number) {
  if (state === 'title' || state === 'select') {
    camera.position.set(0.7 + Math.sin(clock * 0.3) * 0.25, 1.35, 6.7)
    camera.lookAt(-0.95, 1.25, 3)
    camera.fov = 52
    camera.updateProjectionMatrix()
    return
  }
  const p = player
  const aimPitch = p.pitch + p.punch * 0.016
  const e = new THREE.Euler(aimPitch, p.yaw, 0, 'YXZ')
  const pivot = V(p.pos.x, 1.62, p.pos.z)
  const off = V(lerp(0.6, 0.7, p.aim), lerp(-0.1, 0, p.aim), lerp(2.1, 1.3, p.aim) + p.punch * 0.07).applyEuler(e)
  const len = off.length()
  const dir = off.divideScalar(len)
  const h = rayWorld(pivot, dir, len + 0.25)
  camPos.copy(pivot).addScaledVector(dir, h ? Math.max(0.25, h.t - 0.25) : len)
  camera.position.copy(camPos)
  const s = fx.trauma ** 2
  const n = (k: number) => Math.sin(clock * 61 * k + k * 9) * Math.cos(clock * 37 * k)
  camera.quaternion.setFromEuler(e.set(aimPitch + n(1) * s * 0.055, p.yaw + n(1.3) * s * 0.055, n(0.8) * s * 0.07))
  const sprint = Math.hypot(p.vel.x, p.vel.z) > 4.6 ? 6 : 0
  camera.fov = damp(camera.fov, lerp(60 + sprint, 46, p.aim) + p.punch * 2.4, 18, real)
  camera.updateProjectionMatrix()
}

const mapSrc = mapImage()
const mapCtx = ($('map') as HTMLCanvasElement).getContext('2d')!
/** 내가 보는 방향이 위쪽인 미니맵. */
function drawMap() {
  const c = mapCtx
  const px = 2.6 // 1m를 몇 픽셀로 그릴지
  c.setTransform(1, 0, 0, 1, 0, 0)
  c.fillStyle = '#191b30'
  c.fillRect(0, 0, 180, 180)
  c.translate(90, 90)
  c.rotate(player.yaw)
  c.scale(px, px)
  c.translate(-player.pos.x, -player.pos.z)
  c.imageSmoothingEnabled = false
  c.drawImage(mapSrc, -N, -N, N * 2, N * 2)
  const dot = (x: number, z: number, r: number, color: string) => {
    c.fillStyle = color
    c.beginPath()
    c.arc(x, z, r, 0, 7)
    c.fill()
  }
  for (const p of pickups) dot(p.pos.x, p.pos.z, 1, '#7df0a0')
  for (const e of enemies) if (!e.dead) dot(e.pos.x, e.pos.z, e.type.key === 'boss' ? 2.4 : 1, '#ff5a4a')
  c.setTransform(1, 0, 0, 1, 90, 90)
  c.fillStyle = '#ffd23a'
  c.beginPath()
  c.moveTo(0, -8)
  c.lineTo(6, 7)
  c.lineTo(-6, 7)
  c.fill()
}

function updateHud(real: number) {
  updateBossHud()
  const p = player
  const i = p.weapon
  const gap = 5 + (WEAPONS[i].spread * (p.aim > 0.6 ? 1 : 2.6) + p.bloom * 0.03) * 420
  ;[...$('cross').children].forEach((el, k) => {
    const v = k < 2
    const st = (el as HTMLElement).style
    st.width = v ? '2px' : '9px'
    st.height = v ? '9px' : '2px'
    st.left = `${v ? -1 : k === 2 ? -gap - 9 : gap}px`
    st.top = `${v ? (k === 0 ? -gap - 9 : gap) : -1}px`
  })
  const f = camera.getWorldDirection(V())
  $('cross').className = castShot(camera.position.clone().addScaledVector(f, 1), f, 40).enemy ? 'enemy' : ''
  $('hpt').textContent = `체력 ${Math.max(0, Math.ceil(run.hp))}`
  $('hpb').style.width = `${clamp(run.hp / run.maxHp, 0, 1) * 100}%`
  $('hpb').style.background = run.hp < run.maxHp * 0.35 ? '#ff5a4a' : '#59d98a'
  $('time').textContent = clockText(elapsed)
  $('xpb').style.width = `${clamp(xp / xpNeed(level), 0, 1) * 100}%`
  $('ammo').innerHTML = `${p.mag[i]} <small>/ ${i ? run.reserve[i] : '∞'}</small>`
  $('nade').textContent = `수류탄 ${run.grenades}`
  $('ammo').classList.toggle('low', p.mag[i] <= magSize(i) * 0.25)
  ;[...$('weps').children].forEach((el, k) => el.classList.toggle('on', k === i))
  $('scoren').textContent = score.toLocaleString()
  $('combo').textContent = combo > 1 ? `${combo} 콤보` : ''
  $('combo').style.opacity = String(clamp(comboT, 0.25, 1))
  $('wave').innerHTML = `레벨 ${level}<br><small>처치 ${kills}</small>`
  drawMap()
  msgT -= real
  $('msg').style.opacity = String(clamp(msgT * 2, 0, 1))
  $('msg').style.transform = `scale(${1 + Math.max(0, msgT - 1.8) * 4})`
  $('rel').style.display = p.reload > 0 ? 'block' : 'none'
  ;($('rel').firstElementChild as HTMLElement).style.width = `${(1 - p.reload / p.reloadMax) * 100}%`
  const low = run.hp < run.maxHp * 0.35 ? 0.12 + Math.sin(clock * 6) * 0.05 : 0
  $('vig').style.background = `rgba(210,20,20,${Math.max(low, p.hurtT)})`
}

function tick(real: number) {
  pollInput(real)
  if (state !== 'play') input.kick = false // 메뉴의 A 버튼이 발차기로 이어지지 않게 한다.
  if (state === 'title' || state === 'over') {
    const n = input.weapon >= 0 ? input.weapon + 1 : clamp(pace + input.nav, 1, 3)
    if (n !== pace) {
      setPace(n)
      sfx.ui()
    }
    if (input.confirm) state === 'title' ? openSelect() : startGame()
    else if (state === 'over' && input.grenade) openSelect()
  } else if (state === 'select') {
    const n = input.weapon >= 0 ? input.weapon : (charSel + input.nav + CHARS.length) % CHARS.length
    if (n !== charSel) {
      sfx.ui()
      void pickChar(n)
    }
    if (input.confirm) confirmChar()
    else if (input.pause) setState('title')
  } else if (state === 'pause') {
    if (input.confirm || input.pause) setState('play')
    else if (input.grenade) gameOver()
  } else if (state === 'cards') {
    if (input.nav) {
      selectCard((cardSel + input.nav + 3) % 3)
      sfx.ui()
    }
    if (input.weapon >= 0) chooseCard(input.weapon)
    else if (input.confirm) chooseCard(cardSel)
  } else if (input.pause) setState('pause')

  if (state !== 'pause' && state !== 'cards') {
    const dt = real * fx.timeScale(real)
    clock += dt
    if (state === 'play') {
      updatePlayer(dt, real)
      updateEnemies(dt)
      updateItems(dt)
      updateNades(dt)
      updateDirector(dt)
      updateSkills(dt)
      updateGems(dt)
      comboT -= dt
      if (comboT <= 0) combo = 0
      if (player.dead && (deathT -= real) <= 0) gameOver()
    } else if (state === 'title' || state === 'select') {
      rig.root.position.copy(player.pos)
      rig.root.rotation.y = Math.PI + 0.45
      rig.tail.rotation.y = Math.sin(clock * 2.4) * 0.4
      rig.torso.rotation.set(0, 0, 0)
      rig.head.rotation.set(0, 0, 0)
      motion = STILL
      rig.armR.rotation.set(1, 0, -0.12)
      rig.armL.rotation.set(1, 0, rig.cross)
      guns.forEach((g, i) => (g.visible = i === 1))
    }
    rig.sync(dt, motion)
    updateCamera(real)
    updateBars()
    fx.update(dt, real, camera)
    if (state === 'play') updateHud(real)
  }
  updateLamps(player.pos, real)
  cartLight.intensity = 45 + Math.sin(clock * 13) * 2
  moon.target.position.set(player.pos.x, 0, player.pos.z)
  moon.position.set(player.pos.x + 9, 26, player.pos.z + 7)
}

newRun()
let last = performance.now()
renderer.setAnimationLoop((now) => {
  tick(Math.min(0.05, (now - last) / 1000))
  last = now
  renderer.render(scene, camera)
})

if (import.meta.env.DEV)
  Object.assign(window, {
    game: {
      tick, player, fx, renderer, spawn, startGame, chooseCard, openSelect, pickChar,
      get rig() { return rig },
      get state() { return state },
      drop(kind: number) {
        const mesh = new THREE.Mesh(pickGeos[kind], pickMat)
        scene.add(mesh)
        pickups.push({ mesh, pos: player.pos.clone().add(V(1.2, 0, -1.6)), kind, life: 25 })
      },
      get run() { return run },
      get enemies() { return enemies },
      get level() { return level },
      get gems() { return gems },
      get elapsed() { return elapsed },
      set elapsed(v: number) { elapsed = v },
      get score() { return score },
      render: () => renderer.render(scene, camera),
    },
  })
