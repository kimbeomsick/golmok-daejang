import * as THREE from 'three'
import { faint, setVolume, sfx, unlockAudio } from './audio'
import { BOSSES, CHARGE, DIRECTOR, DPAD, ENEMIES, EVENTS as SURPRISE, EVENT_NAMES, EVOS, GRENADE, KING_HINTS, MELEE, QUAKE, QUESTS, RAIN, ROCKET, ROLL, SKILLS, SLAM, TORCH, UPGRADES, WEAPONS, levelOf, newMods, nextLevel, ownedList, xpNeed, type BasicMove, type BossMove, type EnemyType, type EventKind, type RunState, type Upgrade } from './data'
import { OFF, askTriggers, buzz, click, initTriggers, resist, setTriggers, triggersOn, triggersSupported } from './dualsense'
import { Fx } from './fx'
import { blankInput, feel, input, pollInput, rumble } from './input'
import { MAX_PLAYERS, hostRoom, joinRoom, leaveNet, net, send, sendTo, type Msg } from './net'
import { BANK_RATE, CHAR_PRICE, PERKS, PERK_MAX, perkPrice, save, store } from './save'
import { FILTERS, RES, Retro } from './retro'
import { CORDELIA, GOTH, KNIGHT, RAVEN, ROOM, STALLS, STAND_IN, SUNNY, VOICES, buildRoom, goodsOf, nameSign, rollStock, won as wonText, type Goods } from './shop'
import { MUZZLE, buildGuns, buildRig, cone, cyl, furColor, toon, weld, type Rig } from './rig'
import { buildKnight } from './knight'
import { MODELS, loadModel, type Hero, type Motion } from './model'
import { clipSec, readZombie, type ClipName } from './play'
import { Settings, type Row } from './settings'
import { MAPS, N, buildLights, clearPath, flowAt, flowNext, flowTo, mapImage, pickCell, pushOut, rayWorld, useWorld } from './world'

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
const hemi = new THREE.HemisphereLight(0x93a4e8, 0x4a3a44, 1.5)
scene.add(hemi)
const moon = new THREE.DirectionalLight(0xb9c8ff, 1.9)
moon.castShadow = true
moon.shadow.mapSize.set(1536, 1536)
Object.assign(moon.shadow.camera, { left: -17, right: 17, top: 17, bottom: -17, near: 1, far: 60 })
moon.shadow.normalBias = 0.04
scene.add(moon, moon.target)

/** 0은 밤, 1은 클리어한 뒤의 아침 */
let dawn = 0
// 돌발 상황 때문에 어두워지거나 안개가 낀 정도. 0이면 평소와 같다.
let dark = 0
let mist = 0
let lit = ''
function updateLight() {
  const key = `${dawn},${dark},${mist}`
  if (key === lit) return
  lit = key
  const mix = (c: THREE.Color, night: number, day: number) => c.set(night).lerp(new THREE.Color(day), dawn)
  const fogColor = new THREE.Color(0x626b8c)
  for (const c of [scene.background as THREE.Color, scene.fog!.color]) mix(c, MAPS[mapSel].sky, 0xf6a978).multiplyScalar(1 - dark * 0.6).lerp(fogColor, mist)
  mix(hemi.color, 0x93a4e8, 0xffd9c0)
  mix(moon.color, 0xb9c8ff, 0xffc890)
  hemi.intensity = 1.5 * (1 - dark * 0.6)
  moon.intensity = (1.9 + dawn * 1.3) * (1 - dark * 0.7)
  Object.assign(scene.fog!, { near: lerp(14, 3, mist), far: lerp(52, 15, mist) })
}
let mapSel = clamp(Math.round(Number(localStorage.getItem('alley-map'))) || 0, 0, MAPS.length - 1)
let world = useWorld(mapSel, scene)
const { cartLight, updateLamps, resetLamps } = buildLights(scene)
resetLamps(MAPS[mapSel].lamp)
hemi.groundColor.set(MAPS[mapSel].ground)
const fx = new Fx(scene, $('fx'))

let settings: Settings | null = null // 아래에서 설정 줄을 다 모은 뒤에 만든다.
const retro = new Retro(renderer)
function resize() {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5))
  renderer.setSize(innerWidth, innerHeight)
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  retro.resize()
}
addEventListener('resize', resize)
function setLook(res: number, filter: number) {
  retro.res = res % RES.length
  retro.filter = filter % FILTERS.length
  localStorage.setItem('alley-look', JSON.stringify([retro.res, retro.filter]))
  settings?.refresh()
  resize()
}
const [res0, filter0] = JSON.parse(localStorage.getItem('alley-look') ?? '[0,0]')
setLook(res0, filter0)

let trigNote = ''
initTriggers(() => {
  trigNote = ''
  settings?.refresh()
})

/** 지금 든 총에 맞춰 적응형 트리거의 느낌을 바꾼다. */
function updateTriggers() {
  const p = player
  // 메뉴에서도 걸리게 해서 연결됐는지 바로 알 수 있다.
  if (!POWERS[power]) return setTriggers(OFF, OFF)
  const f = (v: number) => Math.max(1, Math.round((v * POWERS[power]) / 100))
  if (state === 'title' || state === 'pause' || state === 'settings') return setTriggers(OFF, click(2, 4, f(8)))
  if (state !== 'play' || inShop || p.dead) return setTriggers(OFF, OFF)
  const w = run.guns[p.weapon]
  const heavy = !w.auto && p.weapon > 0
  const aim = resist(2, f(heavy ? 4 : 2))
  // 탄창이 비었거나 장전하는 동안에는 방아쇠가 헐거워진다.
  if (p.mag[p.weapon] <= 0 || p.reload > 0) return setTriggers(aim, OFF)
  if (!w.auto) return setTriggers(aim, click(2, 4, f(heavy ? 8 : 5)))
  const torch = p.weapon === 4
  if (!input.fire) return setTriggers(aim, resist(3, f(torch ? 2 : 4)))
  setTriggers(aim, torch ? buzz(3, f(3), 40) : buzz(3, f(8), w.rate * run.mods.rate * (using(RAVEN) ? 1.6 : 1)))
}

// ---------- 플레이어 ----------

let rig = buildKnight()
const guns = buildGuns()
for (const g of guns) g.rotation.x = -Math.PI / 2

/** 주인공을 바꾸고 총을 새 손에 쥐여 준다. */
function useRig(next: Hero) {
  scene.remove(rig.root)
  rig.reset()
  rig = next
  rig.reset()
  scene.add(rig.root)
  for (const g of guns) {
    g.position.set(0, -rig.grip, 0)
    rig.hold.add(g)
  }
}
useRig(rig)

const player = {
  pos: V(0, 0, 3.4), vel: V(), yaw: 0, pitch: 0, face: 0, turnLeft: 0,
  aim: 0, weapon: 0, cool: 0, reload: 0, reloadMax: 1, mag: [0, 0, 0],
  bloom: 0, rollT: 0, rollCd: 0, rollDir: V(), dodged: false, recoil: 0, step: 0, drawT: 0, drawFrom: 0, pivotT: 0, pivotDir: 1, riseT: 0, hurtT: 0, queued: 0, dead: false,
  punch: 0, throwT: 0, safeT: 0, skillT: 0, skillCd: 0,
  meleeT: 0, meleeCd: 0, hook: false, chainT: 0, // chainT가 남아 있을 때 또 치면 훅이 나간다
}
const STILL: Motion = { speed: 0, dir: 0, turn: 0, aim: 0, pivot: 0 }
let motion = STILL
let run: RunState
const magSize = (w: number) => Math.round(run.guns[w].mag * run.mods.mag)
/** 예비 탄약을 쓰지 않고 모든 총의 탄창을 채운다. */
function refillMags() {
  player.mag = WEAPONS.map((_, i) => magSize(i))
  player.reload = 0
}

function newRun() {
  run = { mods: newMods(), maxHp: 100, hp: 100, skills: { orbit: 0, zap: 0, pulse: 0, trail: 0 }, guns: WEAPONS.map((w) => ({ ...w })), evolved: WEAPONS.map(() => false), picks: [], owned: WEAPONS.map((_, i) => i === 0 || i === SKILLS[charSel].gun), cash: 0, earned: 0, banked: 0, bought: 0, quest: null, reserve: WEAPONS.map((w) => w.reserve), grenades: GRENADE.start }
  Object.assign(player, { yaw: 0, pitch: 0, face: 0, turnLeft: 0, weapon: SKILLS[charSel].gun, cool: 0, reload: 0, rollT: 0, rollCd: 0, bloom: 0, recoil: 0, punch: 0, throwT: 0, safeT: 0, skillT: 0, skillCd: 0, meleeT: 0, meleeCd: 0, hook: false, chainT: 0, dead: false, mag: WEAPONS.map((w) => w.mag) })
  PERKS.forEach((p, i) => p.apply(run, save.perks[i]))
  for (const g of guns) (g.material as THREE.MeshToonMaterial).emissive.set(0)
  player.pos.set(0, 0, 3.4)
  player.vel.set(0, 0, 0)
  player.drawT = player.pivotT = player.riseT = 0
  rig.reset()
}

// ---------- 적, 아이템, 가스통 ----------

interface Enemy {
  id: number // 방장과 손님이 같은 좀비를 가리키는 번호
  frost: number // 냉기로 느려지는 비율
  goal: { x: number; y: number; z: number; yaw: number } | null // 손님 화면에서 따라갈 자리
  type: EnemyType; rig: Rig
  pos: THREE.Vector3; vel: THREE.Vector3
  hp: number; maxHp: number; yaw: number; stagger: number; hurt: number; flash: number
  windup: number; cool: number; step: number; dead: number; spin: number
  rise: number; orbitT: number
  flinch: number; twist: number; tilt: number; slow: number
  // 두목의 기술. on이 아니면 준비 동작이다.
  moves: BossMove[]; moveT: number; weak: number
  rage: boolean // 골목대장이 이미 화를 냈다
  move: { kind: BossMove; on: boolean; t: number; dir: THREE.Vector3; at: THREE.Vector3; last: THREE.Vector3; step: number; stuck: number; left?: number } | null // left는 이어서 할 횟수
}
interface Nade { ghost?: boolean; mesh: THREE.Mesh; pos: THREE.Vector3; vel: THREE.Vector3; fuse: number; dmg?: number } // dmg가 있으면 닿는 순간 터지는 폭죽이다.
interface Shot { mesh: THREE.Mesh; pos: THREE.Vector3; vel: THREE.Vector3; dmg: number; life: number }
interface Pickup { mesh: THREE.Mesh; pos: THREE.Vector3; kind: number; life: number } // kind 0–2는 탄약, 3은 회복, 4는 수류탄, 5는 장전 속도, 6은 탄창 크기, 7–9는 새 무기의 탄약
/** 탄약 아이템이면 무기 번호, 아니면 -1 */
const ammoOf = (kind: number) => (kind < 3 ? kind : kind > 6 ? kind - 4 : -1)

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
function placeGas() {
  for (const g of gas) scene.remove(g.mesh)
  gas.length = 0
  for (const [x, z] of world.gas) {
    const mesh = new THREE.Mesh(gasGeo, toon())
    mesh.position.set(x, 0, z)
    mesh.castShadow = true
    scene.add(mesh)
    gas.push({ mesh, pos: V(x, 0.5, z), live: true })
  }
}
placeGas()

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
  // 사냥총 탄약, 부탄가스, 폭죽
  weld([-0.1, 0, 0.1].map((x) => ({ g: cyl(0.035, 0.045, 0.34, 7), c: 0xe8b84a, p: [x, 0, 0] as [number, number, number] }))),
  weld([
    { g: cyl(0.11, 0.11, 0.34, 10), c: 0xe0402a },
    { g: cyl(0.113, 0.113, 0.09, 10), c: 0xfff3d8 },
    { g: cyl(0.04, 0.06, 0.06, 8), c: 0xd8b23a, p: [0, 0.2, 0] },
  ]),
  weld([-0.09, 0.09].flatMap((x, i) => [
    { g: cyl(0.06, 0.06, 0.3, 8), c: i ? 0x4ab8ff : 0xd8402f, p: [x, 0, 0] as [number, number, number] },
    { g: cone(0.08, 0.14, 8), c: 0xffd23a, p: [x, 0.21, 0] as [number, number, number] },
  ])),
)
const rocketGeo = weld([
  { g: cyl(0.06, 0.06, 0.3, 8), c: 0xd8402f, r: [Math.PI / 2, 0, 0] },
  { g: cone(0.08, 0.14, 8), c: 0xffd23a, p: [0, 0, 0.21], r: [Math.PI / 2, 0, 0] },
])
const BLOOD = 0x6e0f18
const pickMat = new THREE.MeshBasicMaterial({ vertexColors: true })
// 토끼 좀비가 뱉는 독 덩어리
const shotGeo = weld([{ g: new THREE.IcosahedronGeometry(0.13, 1), c: 0x8fd84a }, { g: new THREE.IcosahedronGeometry(0.08, 0), c: 0xc8ff7a, p: [0.05, 0.08, 0.05] }])

const playerFlow = flowTo([[0, 3.4]])
let flowT = 0

const farCell = () => {
  // 아무도 보고 있지 않은 곳을 고른다.
  return pickCell(playerFlow, 6, 12, (x, z) =>
    live.every((a) => (x - a.pos.x) * -Math.sin(a.yaw()) + (z - a.pos.z) * -Math.cos(a.yaw()) < 0 || !clearPath(a.pos.x, a.pos.z, x, z)),
  )
}

function spawn(key: string, cell = farCell()) {
  const type = ENEMIES[key]
  // 화면 밖이나 건물 뒤에서 땅을 뚫고 나온다.
  const [sx, sz] = cell
  // 사람이 많으면 그만큼 단단해진다. 두목은 더 많이 오른다.
  const hp = type.hp * DIRECTOR.hp(stage()) * (1 + mates.length * (key === 'boss' || key === 'king' ? 0.7 : 0.25))
  const e = addEnemy(++enemyId, key, sx + Math.random() - 0.5, sz + Math.random() - 0.5, hp)
  if (key === 'king') e.moves = [...bossOrder, 'quake', 'quake', 'rain', 'rain', 'call']
  if (key === 'boss') e.moves = [bossOrder[bossN % 3]]
}
let enemyId = 0
function addEnemy(id: number, key: string, x: number, z: number, hp: number) {
  const type = ENEMIES[key]
  const r = buildRig(type.species)
  r.root.scale.setScalar(type.scale)
  if (key === 'king') {
    const crown = new THREE.Mesh(crownGeo, pickMat)
    crown.position.set(0, 0.47, 0)
    r.head.add(crown)
  }
  scene.add(r.root)
  const e: Enemy = {
    id, frost: 0, goal: null,
    type, rig: r, pos: V(x, 0, z), vel: V(),
    hp, maxHp: hp, yaw: Math.random() * 6, stagger: 0, hurt: 0, flash: 0,
    windup: 0, cool: 0.5, step: Math.random() * 6, dead: 0, spin: 0, rise: 1, orbitT: 0,
    moves: [], moveT: 2.5, weak: 0, rage: false, move: null,
    flinch: 0, slow: 0, twist: 0, tilt: (Math.random() - 0.5) * 0.7,
  }
  enemies.push(e)
  if (Math.random() < 0.3) sfx.growl()
  return e
}

// 골목대장이 쓰는 금관
const crownGeo = weld([
  { g: cyl(0.3, 0.27, 0.14, 10), c: 0xffc42e },
  ...[0, 1, 2, 3, 4].map((i) => {
    const a = (i / 5) * Math.PI * 2
    return { g: new THREE.ConeGeometry(0.09, 0.24, 4), c: i % 2 ? 0xffd860 : 0xffc42e, p: [Math.cos(a) * 0.23, 0.17, Math.sin(a) * 0.23] as [number, number, number] }
  }),
])

function removeEnemy(e: Enemy) {
  scene.remove(e.rig.root)
  e.rig.mat.dispose()
}

// 경험치 구슬과 돈. 메시 하나씩으로 전부 그린다. 돈이면 xp가 금액이다.
interface Gem { pos: THREE.Vector3; cash: boolean; xp: number; pull: number; t: number }
const GEM_MAX = 400
let gems: Gem[] = []
const gemMesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.13), new THREE.MeshBasicMaterial(), GEM_MAX)
gemMesh.frustumCulled = false
gemMesh.count = 0
gemMesh.setColorAt(0, new THREE.Color())
const coinMesh = new THREE.InstancedMesh(weld([{ g: cyl(0.15, 0.15, 0.05, 10), c: 0xffffff, r: [Math.PI / 2, 0, 0] }, { g: new THREE.BoxGeometry(0.07, 0.14, 0.07), c: 0xc9a24a }]), new THREE.MeshBasicMaterial({ vertexColors: true }), GEM_MAX)
coinMesh.frustumCulled = false
coinMesh.count = 0
coinMesh.setColorAt(0, new THREE.Color())
scene.add(gemMesh, coinMesh)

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
  for (const e of state === 'play' || (online() && state === 'cards') ? enemies : []) {
    // 두목은 화면 위쪽에 따로 표시한다.
    if (e.dead || e.rise > 0 || isBoss(e) || n >= BAR_MAX) continue
    const w = 0.8 * e.type.scale
    const at = V(e.pos.x, e.pos.y + (e.type.species === 'rabbit' ? 2.5 : 2.2) * e.type.scale, e.pos.z).addScaledVector(right, -w / 2)
    barBack.setMatrixAt(n, m.compose(tmp.copy(at).addScaledVector(right, -0.03), camera.quaternion, tmp2.set(w + 0.06, 0.15, 1)))
    barFill.setMatrixAt(n, m.compose(tmp.copy(at).addScaledVector(front, 0.02), camera.quaternion, tmp2.set(Math.max(0.001, w * clamp(e.hp / e.maxHp, 0, 1)), 0.09, 1)))
    n++
  }
  barBack.count = barFill.count = n
  barBack.instanceMatrix.needsUpdate = barFill.instanceMatrix.needsUpdate = true
}

/** 골목대장은 체력이 절반 아래면 화가 나서 더 빠르고 거세진다. */
const raging = (e: Enemy) => e.type.key === 'king' && e.hp < e.maxHp / 2
const isBoss = (e: Enemy) => e.type.key === 'boss' || e.type.key === 'king'
const bossAlive = () => enemies.some((e) => isBoss(e) && !e.dead)
let bossHtml = ''
function updateBossHud() {
  const html = enemies
    .filter((e) => isBoss(e) && !e.dead)
    .map((e) => `<div>${e.type.key === 'king' ? (raging(e) ? '성난 골목대장' : '골목대장') : BOSSES[(e.moves[0] ?? 'charge') as BasicMove].name} ${Math.ceil(e.hp).toLocaleString()} / ${Math.ceil(e.maxHp).toLocaleString()}<div class="bar"><b style="width:${clamp(e.hp / e.maxHp, 0, 1) * 100}%"></b></div><small>${e.weak > 0 ? '지금이다! 피해 1.5배' : e.type.key === 'king' ? (e.move ? KING_HINTS[e.move.kind] : raging(e) ? '기술이 이어진다. 끝난 직후를 노려라' : '세 두목의 기술에 자기 기술까지 쓴다') : BOSSES[(e.moves[0] ?? 'charge') as BasicMove].hint}</small></div>`)
    .join('')
  if (html !== bossHtml) $('boss').innerHTML = bossHtml = html
}

const earn = (n: number) => {
  run.cash += n
  run.earned += n
}
function dropGem(at: THREE.Vector3, xp: number, cash = false) {
  if (gems.length >= GEM_MAX) {
    // 자리가 없으면 이미 떨어진 같은 종류에 합친다.
    const same = gems.filter((g) => g.cash === cash)
    if (same.length) return void (same[Math.floor(Math.random() * same.length)].xp += xp)
  }
  gems.push({ pos: V(at.x + (Math.random() - 0.5) * 0.9, 0.35, at.z + (Math.random() - 0.5) * 0.9), cash, xp, pull: 0, t: Math.random() * 6 })
}

function dropLoot(at: THREE.Vector3) {
  if (Math.random() > 0.17 * run.mods.loot) return
  const roll = Math.random()
  let kind = roll < 0.1 ? 4 : roll < 0.13 ? 5 : roll < 0.16 ? 6 : 3
  if (kind === 3 && Math.random() > (run.hp < run.maxHp * 0.5 ? 0.35 : 0.12)) {
    // 가장 모자란 총의 탄약이 더 잘 나온다.
    const need = WEAPONS.map((w, i) => (i && run.owned[i] ? 1.1 - run.reserve[i] / w.maxReserve : 0))
    let r = Math.random() * need.reduce((a, b) => a + b, 0)
    kind = need.findIndex((n) => (r -= n) <= 0)
    if (kind < 0) kind = 0
    if (kind > 2) kind += 4
  }
  const mesh = new THREE.Mesh(pickGeos[kind], pickMat)
  scene.add(mesh)
  pickups.push({ mesh, pos: V(at.x, 0.4, at.z), kind, life: 25 })
}

// ---------- 진행 상태 ----------

type State = 'settings' | 'title' | 'select' | 'play' | 'pause' | 'cards' | 'talk' | 'over' | 'lobby'
let state: State = 'title'
let setFrom: State = 'title' // 설정을 닫으면 돌아갈 화면
let elapsed = 0
let level = 1
let xp = 0
let xpStep = 0
let xpStepT = 0
let spawnT = 0
let swarmT = 0
let bossT = 0
let bossN = 0 // 지금까지 나온 두목 수
let won = false // 골목대장을 쓰러뜨렸다.
let endless = false // 클리어한 뒤 이어서 하는 중이다.
let winT = 0 // 클리어 화면이 뜰 때까지 남은 시간
let popT = 0
let runPace = 1
let overAt = 0
const winning = () => won && !endless
let wave = 1
let rest = false // 웨이브가 끝나 상점이 열려 있다.
let inShop = false
let bossOrder: BossMove[] = []
let event: EventKind | null = null
let eventT = 0 // 돌발 상황이 시작되거나 끝날 때까지 남은 시간
let eventBag: EventKind[] = []
let bonusCards = 0 // 의뢰를 끝내고 받을 카드 수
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
const bestKey = () => (pace === 1 ? 'alley-best-2' : `alley-best-2-x${pace}`) + MAPS[mapSel].key
/** 클리어 도장의 이름. 맵마다 따로 찍는다. */
const clearKey = (n: number | string) => `${n}${MAPS[mapSel].key}`
let best = { score: 0, time: 0 }
const clockText = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const showBest = () => ($('best').textContent = best.score ? `최고 기록 ${best.score.toLocaleString()}점, ${clockText(best.time)} 생존` : '')
// 클리어 도장. 배속마다 가장 빠른 클리어 시간을 남긴다.
const clears: Record<string, number> = JSON.parse(localStorage.getItem('alley-clear') ?? '{}')
function showStamps() {
  document.querySelectorAll<HTMLButtonElement>('.pace:not(.maps) button').forEach((b) => {
    b.textContent = `x${b.value}`
    const t = clears[clearKey(b.value)]
    if (t) b.append(Object.assign(document.createElement('em'), { textContent: `클리어 ${clockText(t)}` }))
  })
}
function setPace(n: number, keep = true) {
  pace = n
  if (keep) localStorage.setItem('alley-pace', String(n))
  showStamps()
  best = JSON.parse(localStorage.getItem(bestKey()) ?? 'null') ?? { score: 0, time: 0 }
  showBest()
  document.querySelectorAll<HTMLButtonElement>('.pace:not(.maps) button').forEach((b) => b.setAttribute('aria-pressed', String(b.value === String(n))))
}
document.querySelectorAll<HTMLButtonElement>('.pace:not(.maps) button').forEach((b) => (b.onclick = () => {
  setPace(Number(b.value))
  if (state === 'lobby') sendRoom()
  sfx.ui()
}))
setPace(clamp(Math.round(Number(localStorage.getItem('alley-pace'))) || 1, 1, 3))

// ---------- 얻은 것 보기 ----------

function el(tag: string, text = '', cls = '') {
  const e = document.createElement(tag)
  e.textContent = text
  e.className = cls
  return e
}
function chipsOf() {
  return ownedList(run).map((o) => {
    const c = el('span', o.icon, `${o.auto ? 'auto' : ''} ${o.lv === '사용함' ? 'used' : ''}`)
    if (o.lv) c.append(el('b', o.lv))
    return c
  })
}
/** 카드 화면과 결과 화면에 얻은 것을 띄운다. 없으면 제목까지 숨긴다. */
function showMine(id: string) {
  const box = $(id).querySelector<HTMLElement>('.mine')!
  const chips = chipsOf()
  box.hidden = !chips.length
  box.querySelector('.chips')!.replaceChildren(...chips)
}
/** 일시정지 화면의 자세한 목록 */
function showBuild() {
  const all = ownedList(run)
  const skill = SKILLS[charSel]
  const part = (title: string, list: { name: string; desc: string; lv: string }[]) => {
    const ul = el('ul')
    ul.append(...list.map((o) => {
      const li = el('li', o.name)
      li.append(el('b', o.lv), el('small', o.desc))
      return li
    }))
    return [el('h3', title), list.length ? ul : el('p', '아직 없다. 레벨을 올리거나 상점에서 얻는다')]
  }
  $('build').replaceChildren(
    ...part('능력', [{ name: skill.name, desc: skill.desc, lv: '고유' }, ...all.filter((o) => o.auto)]),
    ...part('강화', all.filter((o) => !o.auto)),
  )
  $('build').scrollTop = 0
}

function toggleHelp() {
  $('help').hidden = !$('help').hidden
  sfx.ui()
}
const showPurse = () => ($('purse').textContent = save.bank ? `저금통 ${wonText(save.bank)}` : '')
showPurse()
function setState(s: State) {
  state = s
  if (s === 'title') showPurse()
  if (s === 'pause') {
    showBuild()
    $('pauset').textContent = online() ? '같이 하는 중에는 멈추지 않는다' : '일시정지'
  }
  if (s === 'cards' || s === 'over') showMine(s)
  for (const id of ['title', 'settings', 'select', 'lobby', 'cards', 'talk', 'pause', 'over']) $(id).classList.toggle('on', id === s)
  $('hud').classList.toggle('on', !['title', 'settings', 'select', 'lobby', 'talk', 'pause'].includes(s) && !(s === 'over' && winning()))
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

async function loadChar(i: number) {
  try {
    return await (loaded[i] ??= CHARS[i].load())
  } catch (err) {
    loaded[i] = undefined // 다음에 다시 받아 본다.
    throw err
  }
}
async function pickChar(i: number) {
  charSel = i
  charReady = false
  selectItem(i)
  if (save.open[i]) localStorage.setItem('alley-char', String(i))
  showSelect()
  const note = $('chars').children[i].querySelector('span')!
  note.textContent = '불러오는 중'
  try {
    const next = await loadChar(i)
    note.textContent = charNote(i)
    if (charSel !== i) return // 그사이 다른 캐릭터를 골랐다.
    useRig(next)
    charReady = true
  } catch (err) {
    console.error(err)
    note.textContent = '불러오지 못했다. 다시 눌러라'
  }
}
const charNote = (i: number) => (save.open[i] ? CHARS[i].desc : `저금 ${wonText(CHAR_PRICE[i])}으로 연다`)

// 선택창에서 고른 칸. 앞쪽은 캐릭터, 뒤쪽은 영구 강화다.
let itemSel = 0
let wantRoom = false // 캐릭터를 고르면 혼자 시작하지 않고 대기실로 간다.
function selectItem(i: number) {
  itemSel = i
  ;[...$('chars').children, ...$('perks').children].forEach((c, k) => c.classList.toggle('sel', k === i || k === charSel))
}
function showSelect() {
  const skill = SKILLS[charSel]
  $('charinfo').textContent = `시작 무기: 권총, ${WEAPONS[skill.gun].name}\n${skill.name}: ${skill.desc}`
  $('bank').textContent = `저금통 ${wonText(save.bank)}. 한 판에서 번 돈의 10%가 쌓인다`
  $('go').textContent = save.open[charSel] ? (wantRoom ? '이 캐릭터로 같이 하기 (Enter / A)' : '이 캐릭터로 시작 (Enter / A)') : `${wonText(CHAR_PRICE[charSel])}으로 열기 (Enter / A)`
  ;[...$('chars').children].forEach((c, i) => c.classList.toggle('lock', !save.open[i]))
  ;[...$('perks').children].forEach((b, i) => {
    const n = save.perks[i]
    b.replaceChildren(`${PERKS[i].name} ${n}/${PERK_MAX}`, Object.assign(document.createElement('small'), { textContent: `${PERKS[i].desc}${n < PERK_MAX ? `, ${wonText(perkPrice(n))}` : ', 끝까지 올렸다'}` }))
    b.classList.toggle('full', n >= PERK_MAX || save.bank < perkPrice(n))
  })
}
/** 저금으로 산다. 모자라면 false */
function spend(price: number) {
  if (save.bank < price) {
    sfx.empty()
    return false
  }
  save.bank -= price
  sfx.pickup()
  return true
}
function buyPerk(i: number) {
  if (save.perks[i] >= PERK_MAX) return sfx.empty()
  if (!spend(perkPrice(save.perks[i]))) return
  save.perks[i]++
  store()
  showSelect()
}
$('chars').replaceChildren(...CHARS.map((c, i) => {
  const b = document.createElement('button')
  b.className = 'card'
  b.append(Object.assign(document.createElement('strong'), { textContent: c.name }), Object.assign(document.createElement('span'), { textContent: charNote(i) }))
  b.onclick = () => {
    b.blur() // Enter가 이 버튼을 다시 누르지 않게 한다.
    sfx.ui()
    void pickChar(i)
  }
  return b
}))
$('perks').replaceChildren(...PERKS.map((_, i) => {
  const b = document.createElement('button')
  b.onclick = () => {
    b.blur()
    selectItem(CHARS.length + i)
    buyPerk(i)
  }
  return b
}))
const lastChar = clamp(Math.round(Number(localStorage.getItem('alley-char'))) || 0, 0, CHARS.length - 1)
void pickChar(save.open[lastChar] ? lastChar : 0)

function openSelect() {
  unlockAudio()
  sfx.ui()
  clearField()
  selectAt = performance.now()
  selectItem(charSel)
  showSelect()
  setState('select')
}
function confirmChar() {
  // 시작 버튼을 누른 입력이 바로 확정으로 이어지지 않게 한다.
  if (!charReady || performance.now() - selectAt < 250) return
  if (save.open[charSel]) return wantRoom ? openLobby() : startGame()
  if (!spend(CHAR_PRICE[charSel])) return
  save.open[charSel] = true
  store()
  localStorage.setItem('alley-char', String(charSel))
  $('chars').children[charSel].querySelector('span')!.textContent = charNote(charSel)
  showSelect()
}

function clearField() {
  enemies.forEach(removeEnemy)
  shots.forEach((s) => scene.remove(s.mesh))
  pickups.forEach((p) => scene.remove(p.mesh))
  nades.forEach((n) => scene.remove(n.mesh))
  clearHazards()
  nades = []
  enemies = []
  shots = []
  pickups = []
  gems = []
  flames = []
  score = kills = heads = combo = bestCombo = elapsed = xp = 0
  level = 1
  comboT = spawnT = xpStep = 0
  swarmT = DIRECTOR.swarmEvery
  bossT = DIRECTOR.bossEvery
  bossN = 0
  won = endless = false
  dawn = 0
  event = null
  eventT = SURPRISE.at
  eventBag = []
  bossOrder = (Object.keys(BOSSES) as BossMove[]).sort(() => Math.random() - 0.5)
  orbitMeshes.forEach((m) => (m.visible = false))
  for (const g of gas) g.live = g.mesh.visible = true
  gemMesh.count = coinMesh.count = 0
  closeShop()
  rest = ready = false
  wipeT = 0
  wave = 1
  bonusCards = 0
  newRun()
}

function startGame() {
  if (net.role === 'host') {
    net.open = false
    send({ t: 'start', pace, map: mapSel })
  }
  unlockAudio()
  sfx.ui()
  clearField()
  if (online()) player.pos.x = [0, 1.3, -1.3, 2.6][net.slot]
  for (const m of mates) Object.assign(m, { dead: false, ready: false, hp: 100 })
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
  // 재료를 모은 무기가 있으면 첫 칸에 진화 카드를 넣는다.
  const evo = wave > 1 ? EVOS.findIndex((v, i) => run.owned[i] && !run.evolved[i] && run.picks.includes(v.need)) : -1
  const evoCard: Upgrade[] = evo < 0 ? [] : [{ icon: '진화', name: EVOS[evo].name, desc: `${WEAPONS[evo].name} 진화. ${EVOS[evo].desc}`, apply: () => evolve(evo) }]
  cardPicks = [...evoCard, ...UPGRADES.filter((u) => u.when?.(run) ?? true).sort(() => Math.random() - 0.5)].slice(0, 3)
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
      const lv = nextLevel(run, u)
      if (lv) tag.after(el('b', lv, 'lv'))
      const mat = EVOS.findIndex((v, k) => v.need === u.name && run.owned[k] && !run.evolved[k])
      if (mat >= 0 && !run.picks.includes(u.name)) b.append(Object.assign(document.createElement('small'), { textContent: `${WEAPONS[mat].name} 진화 재료` }))
      b.onclick = () => chooseCard(i)
      b.onmouseenter = () => selectCard(i)
      return b
    }),
  )
  setState('cards')
  selectCard(0)
}
function evolve(i: number) {
  run.evolved[i] = true
  Object.assign(run.guns[i], EVOS[i].stats, { name: EVOS[i].name })
  ;(guns[i].material as THREE.MeshToonMaterial).emissive.set(0x5a3600) // 금빛으로 달아오른다.
  player.weapon = i
  message(EVOS[i].name)
}
function selectCard(i: number) {
  cardSel = i
  ;[...$('row').children].forEach((c, k) => c.classList.toggle('sel', k === i))
}
function chooseCard(i: number) {
  // 쏘던 중에 카드가 떠서 잘못 눌리는 것을 막는다.
  if (state !== 'cards' || performance.now() - cardAt < 450) return
  cardPicks[i].apply(run)
  if (cardPicks[i].icon !== '진화') run.picks.push(cardPicks[i].name)
  refillMags() // 탄창 카드를 골랐으면 늘어난 만큼 채운다.
  sfx.pickup()
  // 카드를 고른 직후 포위당하지 않게 둘레를 밀쳐 낸다.
  shove(3.2, 0, 6)
  setState('play')
}

function gameOver() {
  const clear = winning()
  const record = score > best.score
  if (record) {
    best = { score, time: elapsed }
    localStorage.setItem(bestKey(), JSON.stringify(best))
    showBest()
  }
  // 무한 모드로 이어 가면 두 번 불리므로 아직 저금하지 않은 만큼만 넣는다.
  const saved = Math.floor(((run.earned - run.banked) * BANK_RATE) / 100) * 100
  run.banked = run.earned
  save.bank += saved
  store()
  $('over').classList.toggle('clear', clear)
  $('again').hidden = net.role === 'guest'
  $('endless').hidden = net.role === 'guest'
  $('change').textContent = online() ? '방 나가기 (G / Y)' : '캐릭터 바꾸기 (G / Y)'
  net.open = true
  $('overt').textContent = clear ? MAPS[mapSel].win : record ? '신기록!' : player.dead ? '골목에서 쓰러졌다' : '여기까지'
  $('stats').textContent = ''
  const lines = [`${score.toLocaleString()}점, ${clockText(elapsed)} ${clear ? '만에 클리어' : '생존'}, 레벨 ${level}, 난이도 x${pace}${endless ? ', 무한 모드' : ''}`, `처치 ${kills}, 헤드샷 ${heads}, 최고 콤보 ${bestCombo}`]
  if (!record) lines.push(`최고 기록까지 ${(best.score - score).toLocaleString()}점`)
  else if (clear) lines.push('신기록!')
  const next = [2, 3].find((n) => !clears[clearKey(n)])
  if (clear) lines.push(next ? `다음 도전은 난이도 x${next}` : '모든 난이도를 클리어했다')
  for (const l of lines) $('stats').append(Object.assign(document.createElement('div'), { textContent: l }))
  $('stats').append(Object.assign(document.createElement('div'), { textContent: `저금통 +${wonText(saved)}, 모두 ${wonText(save.bank)}` }))
  if (net.role === 'guest') $('stats').append(Object.assign(document.createElement('div'), { textContent: '방장이 다시 시작하기를 기다리는 중' }))
  overAt = performance.now()
  setState('over')
}

/** 골목대장이 쓰러졌다. 남은 좀비가 차례로 터지고 해가 뜬 뒤 클리어 화면으로 간다. */
function win(at: THREE.Vector3) {
  won = true
  winT = 4.5
  clearHazards()
  if (player.dead) getUp()
  if (net.role === 'host') send({ t: 'win', x: at.x, z: at.z })
  popT = 0.7
  runPace = pace
  clears[clearKey(pace)] = Math.min(clears[clearKey(pace)] ?? Infinity, elapsed)
  localStorage.setItem('alley-clear', JSON.stringify(clears))
  showStamps()
  message('골목대장을 쓰러뜨렸다')
  fx.slowmo(1.5, 0.22)
  fx.shake(1)
  fx.ring(at, 9, 0xffd23a)
  fx.burst(V(at.x, 1.6, at.z), 60, 0xffc42e, 9, 0.16, 1.4, 6)
  sfx.boom()
  sfx.clear()
  rumble(1, 1, 500)
}
/** 남은 좀비를 가까운 순서로 터뜨린다. */
function popEnemies(real: number) {
  popT -= real
  while (popT <= 0) {
    popT += 0.05
    const e = enemies.filter((o) => !o.dead).sort((a, b) => a.pos.distanceTo(player.pos) - b.pos.distanceTo(player.pos))[0]
    if (!e) break
    fx.burst(V(e.pos.x, 1, e.pos.z), 14, BLOOD, 6, 0.13, 0.9, 10)
    killEnemy(e, V(e.pos.x - player.pos.x, 0, e.pos.z - player.pos.z).normalize(), 'auto')
  }
}
function updateWin(real: number) {
  if (net.role !== 'guest') popEnemies(real)
  if ((winT -= real) <= 0) gameOver()
}
function goEndless() {
  if (!winning()) return
  if (net.role === 'host') {
    net.open = false
    send({ t: 'endless' })
  }
  setPace(runPace, false) // 클리어 화면에서 배속을 바꿨어도 하던 판은 그대로 잇는다.
  endless = true
  wave++
  eventT = SURPRISE.at
  bossT = DIRECTOR.bossEvery
  rig.reset()
  setState('play')
  message('무한 모드')
  sfx.wave()
}

function lose() {
  if (player.dead) return
  player.dead = true
  deathT = 2.3
  rig.play('death', { speed: 1.2, hold: true })
  sfx.over()
  // 같이 할 때는 친구가 일으켜 줄 때까지 누워서 기다린다.
  if (online()) return message('쓰러졌다')
  fx.slowmo(0.7, 0.35)
}
/** 친구가 일으켜 주거나 웨이브가 끝나서 다시 일어난다. */
function getUp() {
  player.dead = false
  run.hp = run.maxHp / 2
  player.safeT = 2.5
  player.riseT = 0.75 // 일어나는 동안에는 발이 묶인다.
  rig.play('getup', { speed: 1.7 })
  message('다시 일어났다')
  sfx.clear()
}
function again() {
  if (net.role !== 'guest') startGame()
}
/** 이번 판을 끝낸다. 같이 하는 중이면 방에서도 나간다. */
function quitRun() {
  if (online()) leaveRoom()
  gameOver()
}

$('start').onclick = () => {
  wantRoom = false
  openSelect()
}
$('multi').onclick = openMulti
$('change').onclick = changeChar
$('quit').onclick = quitRun
$('again').onclick = again
$('endless').onclick = goEndless
$('go').onclick = confirmChar
$('keys').onclick = () => {
  $('keys').blur()
  toggleHelp()
}
$('resume').onclick = () => setState('play')

function openSettings() {
  unlockAudio()
  sfx.ui()
  setFrom = state
  $('help').hidden = true
  setState('settings')
  settings!.refresh()
}
function closeSettings() {
  sfx.ui()
  setState(setFrom)
}
document.querySelectorAll<HTMLElement>('.toset').forEach((b) => (b.onclick = () => {
  b.blur()
  openSettings()
}))
$('setdone').onclick = closeSettings

const SHAKES = [0, 25, 50, 75, 100, 150]
/** 화면 흔들림 세기를 SHAKES의 i번째로 바꾼다. */
function setShake(i: number) {
  fx.shakeScale = SHAKES[i] / 100
  localStorage.setItem('alley-shake', String(SHAKES[i]))
  settings?.refresh()
}
const shakeNow = () => SHAKES.indexOf(Math.round(fx.shakeScale * 100))
const nextShake = () => setShake((shakeNow() + 1) % SHAKES.length)
const POWERS = [0, 25, 50, 75, 100]
let power = 4
const powerText = () => `트리거 세기 ${POWERS[power] ? `${POWERS[power]}%` : '끔'}`
/** 적응형 트리거의 저항과 진동 세기를 POWERS의 i번째로 바꾼다. */
function setPower(i: number) {
  power = i
  localStorage.setItem('alley-trigger', String(POWERS[i]))
  settings?.refresh()
}
const power0 = POWERS.indexOf(Number(localStorage.getItem('alley-trigger') ?? 100))
setPower(power0 < 0 ? 4 : power0)
const shake0 = SHAKES.indexOf(Number(localStorage.getItem('alley-shake') ?? 100))
setShake(shake0 < 0 ? 4 : shake0)

// 나머지 설정은 한데 모아 저장한다.
const PREFS = { volume: 100, mouse: 100, pad: 100, aim: 55, flip: false, rumble: 100 }
const prefs = { ...PREFS, ...JSON.parse(localStorage.getItem('alley-set') ?? '{}') as Partial<typeof PREFS> }
function applyPrefs() {
  setVolume(prefs.volume / 100)
  Object.assign(feel, { mouse: prefs.mouse / 100, pad: prefs.pad / 100, flip: prefs.flip, rumble: prefs.rumble / 100 })
  localStorage.setItem('alley-set', JSON.stringify(prefs))
}
applyPrefs()
/** 숫자를 lo에서 hi까지 by씩 바꾸는 줄 */
const dial = (part: string, name: string, key: 'volume' | 'mouse' | 'pad' | 'aim' | 'rumble', [lo, hi, by]: number[], note: string, after = () => {}): Row => ({
  part, name, note,
  value: () => (prefs[key] ? `${prefs[key]}%` : '끔'),
  fill: () => (prefs[key] - lo) / (hi - lo),
  step: (d) => {
    prefs[key] = clamp(prefs[key] + d * by, lo, hi)
    applyPrefs()
    after()
  },
})
const turn = (n: number, d: number, count: number) => (n + d + count) % count
settings = new Settings([
  { part: '화면', name: '해상도', note: '낮추면 옛날 게임처럼 보이고 더 가볍다. 게임 중에는 V', value: () => RES[retro.res].name, step: (d) => setLook(turn(retro.res, d, RES.length), retro.filter) },
  { part: '화면', name: '화면 필터', note: '화면에 씌우는 효과. 게임 중에는 B', value: () => FILTERS[retro.filter], step: (d) => setLook(retro.res, turn(retro.filter, d, FILTERS.length)) },
  { part: '화면', name: '화면 흔들림', note: '총을 쏘거나 맞을 때 화면이 흔들리는 세기. 멀미가 나면 낮춘다', value: () => (shakeNow() ? `${SHAKES[shakeNow()]}%` : '끔'), fill: () => shakeNow() / (SHAKES.length - 1), step: (d) => setShake(clamp(shakeNow() + d, 0, SHAKES.length - 1)) },
  dial('소리', '전체 음량', 'volume', [0, 100, 10], '모든 소리의 크기', () => sfx.coin()),
  dial('조작', '마우스 감도', 'mouse', [10, 300, 10], '마우스를 움직일 때 시점이 도는 빠르기'),
  dial('조작', '스틱 감도', 'pad', [30, 250, 10], '오른쪽 스틱을 기울일 때 시점이 도는 빠르기'),
  dial('조작', '조준할 때 감도', 'aim', [20, 100, 5], '조준하는 동안 감도를 평소의 몇 %로 낮출지'),
  { part: '조작', name: '위아래 뒤집기', note: '켜면 위로 밀 때 아래를 본다', value: () => (prefs.flip ? '켬' : '끔'), step: () => { prefs.flip = !prefs.flip; applyPrefs() } },
  dial('게임패드', '진동 세기', 'rumble', [0, 100, 25], '맞거나 쏠 때 패드가 떨리는 세기', () => rumble(0.8, 0.8, 200)),
  { part: '게임패드', name: '트리거 세기', note: '듀얼센스 방아쇠가 걸리는 세기. 이 화면에서 R2를 눌러 바로 느껴 본다', hidden: () => !triggersSupported, value: () => (POWERS[power] ? `${POWERS[power]}%` : '끔'), fill: () => POWERS[power] / 100, step: (d) => setPower(clamp(power + d, 0, POWERS.length - 1)) },
  {
    part: '게임패드', name: '듀얼센스 트리거', note: '처음 한 번은 브라우저 창에서 듀얼센스를 골라 허락해야 한다. 마우스로 눌러라', press: true, hidden: () => !triggersSupported,
    value: () => trigNote || (triggersOn() ? `${triggersOn()}대 켜짐 (더 연결)` : '눌러서 연결'),
    step: () => void askTriggers().catch((e) => {
      console.warn('듀얼센스를 연결하지 못했다', e)
      trigNote = '연결 실패, 다시 누르기'
      settings!.refresh()
    }),
  },
], [...$('setcols').children] as HTMLElement[], $('setnote'))
function resetSettings() {
  Object.assign(prefs, PREFS)
  applyPrefs()
  setLook(0, 0)
  setShake(4)
  setPower(4)
  sfx.pickup()
}
$('setreset').onclick = () => {
  $('setreset').blur()
  resetSettings()
}
function updateSettings() {
  if (input.navY) settings!.move(input.navY)
  if (input.nav && !settings!.press) settings!.change(input.nav)
  if (input.navY || input.nav) sfx.ui()
  if (input.confirm && settings!.press) settings!.change(1)
  else if (input.reload) resetSettings()
  else if (input.back || input.pause || input.settings) closeSettings()
}

let msgT = 0
function message(t: string) {
  $('msg').textContent = t
  msgT = 2
}

// ---------- 상점 ----------

interface Npc { role: number; rig: Hero; sign: THREE.Mesh; x: number; z: number; ry: number }
let npcs: Npc[] = []
let shopReady = false
let shopId = 0 // 상점을 준비하는 사이에 새 판을 시작했는지 가린다.
let shopVisits = 0
let stock: typeof UPGRADES = []
let played = new Set<number>() // 이번 상점에서 이벤트를 한 사람
let gambles = 0
let discount = 1
const room = buildRoom()
room.visible = false
scene.add(room)
// 상점이 열렸다는 것을 멀리서도 알려 주는 빛기둥
const beacon = new THREE.Mesh(
  new THREE.CylinderGeometry(1.9, 1.9, 14, 20, 1, true).translate(0, 7, 0),
  new THREE.MeshBasicMaterial({ color: 0xffb23a, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
)
beacon.visible = false
scene.add(beacon)

// 지금 서 있는 곳에서 상점까지 가는 길. 바닥 화살표, 화면 위 화살표, 지도에 함께 쓴다.
let shopFlow = flowTo([[0, 2], [0, -2]])
let route: THREE.Vector3[] = []
const WAY_MAX = 14
const wayShape = new THREE.Shape([[0, 0.42], [0.42, -0.08], [0.42, -0.4], [0, 0.1], [-0.42, -0.4], [-0.42, -0.08]].map(([x, y]) => new THREE.Vector2(x, y)))
const wayMesh = new THREE.InstancedMesh(new THREE.ShapeGeometry(wayShape).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd23a, transparent: true, opacity: 0.85, depthWrite: false, fog: false }), WAY_MAX)
wayMesh.frustumCulled = false
wayMesh.count = 0
scene.add(wayMesh)
function updateRoute() {
  route = []
  wayMesh.count = 0
  $('way').hidden = !rest || inShop || ready
  if (!rest || inShop || ready) return
  const cells: THREE.Vector3[] = []
  let at = player.pos
  for (let i = 0; i < 200 && flowAt(shopFlow, at.x, at.z) > 0; i++) {
    const next = V()
    flowNext(shopFlow, at.x, at.z, next)
    cells.push(next)
    at = next
  }
  // 바로 보이는 데까지는 칸을 따라 꺾지 않고 곧장 간다.
  let skip = 0
  const wide = (to: THREE.Vector3) => {
    const side = tmp.set(to.z - player.pos.z, 0, player.pos.x - to.x).normalize().multiplyScalar(0.6) // 몸이 모서리에 걸리지 않을 너비
    return [-1, 1].every((k) => clearPath(player.pos.x + side.x * k, player.pos.z + side.z * k, to.x + side.x * k, to.z + side.z * k))
  }
  while (skip + 1 < Math.min(cells.length, 8) && wide(cells[skip + 1])) skip++
  route = [player.pos.clone().setY(0), ...cells.slice(skip)]
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  let total = 0
  let want = 1.3 + ((clock * 2) % 1.6) // 화살표가 가는 쪽으로 흐른다.
  let n = 0
  for (let i = 1; i < route.length; i++) {
    const [a, b] = [route[i - 1], route[i]]
    const len = a.distanceTo(b)
    for (; n < WAY_MAX && want < total + len; want += 1.6) {
      q.setFromAxisAngle(tmp2.set(0, 1, 0), Math.atan2(a.x - b.x, a.z - b.z))
      wayMesh.setMatrixAt(n++, m.compose(tmp.copy(a).lerp(b, (want - total) / len).setY(0.09), q, tmp2.set(1, 1, 1)))
    }
    total += len
  }
  wayMesh.count = n
  wayMesh.instanceMatrix.needsUpdate = true
  // 화면 위 화살표는 길을 따라 처음 꺾이는 곳을 가리킨다.
  const to = route[1] ?? V()
  const turn = angleTo(player.yaw, Math.atan2(player.pos.x - to.x, player.pos.z - to.z))
  $('wayarrow').style.transform = `rotate(${-turn}rad)`
  $('waytext').textContent = `상점 ${Math.max(1, Math.round(total))}m`
}

/** 두목이 쓰러져 웨이브가 끝났다. */
function startRest() {
  if (net.role === 'host') send({ t: 'rest' })
  if (player.dead) getUp()
  rest = true
  ready = false
  popT = 0.5
  message(`웨이브 ${wave} 완료`)
  fx.slowmo(0.7, 0.3)
  sfx.clear()
  if (run.quest) {
    run.quest = null
    fx.number(V(player.pos.x, 2.2, player.pos.z), '의뢰 실패', 'bad')
  }
  beacon.visible = true
  played = new Set()
  gambles = 0
  discount = 1
  stock = rollStock(run)
  void prepareShop()
}
/** 상점에서 기다리는 자세. 순서는 캐릭터 선택창과 같다. */
const NPC_IDLE: ClipName[] = ['fold', 'fold', 'talk', 'rail', 'call']
async function prepareShop() {
  const id = ++shopId
  shopReady = false
  const roles = CHARS.map((_, i) => i).filter((i) => i !== charSel)
  const rigs = await Promise.all(roles.map((i) => loadChar(i).catch(() => null)))
  if (id !== shopId) return
  npcs = roles.flatMap((role, k) => {
    const r = rigs[k]
    if (!r) return []
    const [x, z, ry] = STALLS[k]
    r.root.position.set(ROOM.x + x, 0, z)
    r.root.rotation.y = ry
    r.root.visible = true
    for (const g of [r.body, r.torso, r.head]) g.rotation.set(0, 0, 0)
    r.body.position.set(0, 0, 0)
    r.armR.rotation.set(0.12, 0, 0.1)
    r.armL.rotation.set(0.12, 0, -0.1)
    r.mat.emissive.set(0)
    r.reset()
    r.play(NPC_IDLE[role], { loop: true, fade: 0.01 })
    return [{ role, rig: r, sign: nameSign(CHARS[role].name, STALLS[k]), x: ROOM.x + x, z, ry }]
  })
  shopReady = true
}
function enterShop() {
  inShop = true
  shopVisits++
  // 아직 남아 있던 좀비를 치우고 바닥의 돈과 구슬을 챙긴다.
  if (net.role !== 'guest') {
    enemies.forEach(removeEnemy)
    enemies = []
  }
  for (const g of gems) g.cash ? earn(g.xp) : (xp += g.xp * run.mods.xp)
  gems = []
  room.visible = true
  for (const n of npcs) scene.add(n.rig.root, n.sign)
  player.pos.set(ROOM.x + [0, 1.2, -1.2, 2.4][net.slot], 0, 3)
  player.vel.set(0, 0, 0)
  player.yaw = player.face = player.pitch = player.reload = player.rollT = 0
  message('떡볶이 포차')
  sfx.pickup()
}
function closeShop() {
  shopId++
  for (const n of npcs) {
    scene.remove(n.rig.root, n.sign)
    n.rig.reset()
    const mat = n.sign.material as THREE.MeshBasicMaterial
    mat.map?.dispose()
    mat.dispose()
  }
  npcs = []
  inShop = room.visible = beacon.visible = false
}
function nextWave() {
  if (inShop) {
    player.pos.set(0, 0, 3.4)
    player.yaw = player.face = player.pitch = 0
  }
  closeShop()
  if (!online()) return beginWave()
  // 같이 할 때는 모두 준비되면 방장이 시작한다.
  ready = true
  sfx.pickup()
}
function beginWave() {
  if (net.role === 'host') send({ t: 'wave' })
  rest = ready = false
  wave++
  eventT = SURPRISE.at
  flowT = 0
  player.safeT = 2
  message(`웨이브 ${wave}`)
  sfx.wave()
}

/** 상점이 열려 있는 동안의 안내와 이동 */
function updateRest(real: number) {
  const key = input.device === 'pad' ? 'A' : 'E'
  let text = ''
  let act = () => {}
  const p = player.pos
  if (!inShop) {
    if (net.role !== 'guest') popEnemies(real)
    if (ready) {
      $('prompt').style.display = 'block'
      $('prompt').textContent = `친구를 기다리는 중 ${readyCount()}`
      return
    }
    if (input.next) return nextWave()
    if (Math.hypot(p.x, p.z) < 3.6) {
      text = shopReady ? `${key} 상점 들어가기` : '문 여는 중'
      if (shopReady) act = enterShop
    }
  } else {
    p.x = clamp(p.x, ROOM.x - ROOM.w + 0.3, ROOM.x + ROOM.w - 0.3)
    p.z = clamp(p.z, -ROOM.d + 0.3, ROOM.d - 0.1)
    const block = (x: number, z: number, r: number) => {
      const d = Math.hypot(p.x - x, p.z - z)
      if (d < r && d > 1e-4) {
        p.x = x + ((p.x - x) / d) * r
        p.z = z + ((p.z - z) / d) * r
      }
    }
    block(ROOM.x, -0.6, 0.95)
    for (const [x, z, ry] of STALLS) block(ROOM.x + x - Math.sin(ry) * 0.5, z - Math.cos(ry) * 0.5, 1.15)
    const near = npcs.map((n) => ({ n, d: Math.hypot(n.x - p.x, n.z - p.z) })).sort((a, b) => a.d - b.d)[0]
    if (near && near.d < 2.6) {
      text = `${key} ${CHARS[near.n.role].name}에게 말 걸기`
      act = () => openTalk(near.n)
    } else if (p.z > ROOM.d - 1.3 && Math.abs(p.x - ROOM.x) < 1.4) {
      text = `${key} 나가서 ${online() ? '준비하기' : '다음 웨이브 시작'}`
      act = nextWave
    }
  }
  $('prompt').style.display = text ? 'block' : 'none'
  $('prompt').textContent = text
  if (input.use) act()
}

// 의뢰
function questHit(kind: string) {
  const q = run.quest
  if (!q) return
  if (q.kind === 'combo') q.have = Math.max(q.have, combo)
  else if (q.kind === kind) q.have++
  if (q.have < q.need) return
  run.quest = null
  bonusCards++
  message('의뢰 성공')
}

// 대화창
interface Option { label: string; note?: string; price?: number; off?: string | false; goods?: Goods; run: () => void }
let talker: Npc | null = null
let options: Option[] = []
let optSel = 0
let talkTick: ((real: number) => void) | null = null
let chatN = 0

function say(text: string, opts: Option[], sel = 0) {
  options = opts
  const shop = opts.some((o) => o.goods)
  $('talk').classList.toggle('shop', shop)
  $('talkkeys').textContent = input.device === 'pad' ? `십자키 고르기, A ${shop ? '사기' : '정하기'}, B 나가기` : `방향키 고르기, Enter ${shop ? '사기' : '정하기'}, Esc 나가기`
  talkTick = null
  $('gauge').hidden = true
  $('talkname').textContent = CHARS[talker!.role].name
  $('talktext').textContent = text
  $('talkcash').textContent = wonText(run.cash)
  $('opts').replaceChildren(...opts.map((o, i) => {
    const b = document.createElement('button')
    const right = o.off || (o.price ? wonText(o.price) : '')
    const lv = o.goods?.keep && !o.off && nextLevel(run, o.goods)
    if (o.goods) b.append(el('i', o.goods.icon))
    b.append(el('span', o.label))
    if (lv) b.append(el('u', lv))
    b.append(el('em', right))
    if (o.note) b.append(el('small', o.note))
    b.classList.toggle('plain', !right)
    b.classList.toggle('off', !!o.off || (o.price ?? 0) > run.cash)
    b.onclick = () => choose(i)
    b.onmouseenter = () => selectOpt(i)
    return b
  }))
  selectOpt(Math.min(sel, opts.length - 1))
}
function selectOpt(i: number) {
  optSel = i
  ;[...$('opts').children].forEach((b, k) => b.classList.toggle('sel', k === i))
  if ($('talk').classList.contains('shop')) showDetail(options[i])
}
/** 상점 오른쪽 종이에 고른 물건을 자세히 적는다. */
function showDetail(o: Option) {
  const g = o.goods
  const rows = (list: [string, string | HTMLElement][], cls = '') => {
    const dl = el('dl', '', cls)
    for (const [k, v] of list) {
      const dd = el('dd')
      dd.append(v)
      dl.append(el('dt', k), dd)
    }
    return dl
  }
  if (!g) {
    const chips = el('div', '', 'chips')
    chips.append(...chipsOf())
    $('detail').replaceChildren(el('h4', '내 상태'), rows([['체력', `${Math.ceil(run.hp)} / ${run.maxHp}`], ['수류탄', `${run.grenades} / ${GRENADE.max}`], ['가진 돈', wonText(run.cash)]]), ...(chips.childElementCount ? [el('div', '지금까지 얻은 것'), chips] : []))
    return
  }
  const price = o.price ?? 0
  const parts: HTMLElement[] = [el('h4', g.name)]
  const lv = g.keep && nextLevel(run, g)
  if (lv && !o.off) parts.push(el('div', levelOf(run, g.name) ? lv : `${lv} (처음)`, 'lv'))
  parts.push(el('div', g.desc))
  if (g.gun !== undefined) {
    const w = run.guns[g.gun]
    const bar = (v: number) => {
      const box = el('div', '', 'gaugebar')
      const b = el('b')
      b.style.width = `${clamp(v, 0.04, 1) * 100}%`
      box.append(b)
      return box
    }
    parts.push(rows([['피해', bar((w.dmg * Math.max(1, w.pellets)) / 170)], ['연사', bar(w.rate / 10)], ['탄창', bar(w.mag / 60)]]))
    parts.push(el('div', input.device === 'pad' ? `십자키 ${'↑→↓←'[DPAD.findIndex((d) => d.includes(g.gun!))]}로 든다` : `${g.gun + 1}번 키로 든다`))
  }
  const cost = el('span', wonText(price))
  if (price < g.price) cost.prepend(el('s', wonText(g.price)))
  const lack = price - run.cash
  if (o.off) parts.push(el('div', o.off, 'why sum'))
  else parts.push(rows([['가격', cost], ['가진 돈', wonText(run.cash)], lack > 0 ? ['모자란 돈', el('span', wonText(lack), 'why')] : ['사고 나면', wonText(-lack)]], 'sum'))
  $('detail').replaceChildren(...parts)
}
function choose(i: number) {
  const o = options[i]
  if (!o || state !== 'talk') return
  if (o.off) return sfx.empty()
  if ((o.price ?? 0) > run.cash) {
    sfx.empty()
    $('talktext').textContent = VOICES[talker!.role].broke
    talker!.rig.play('no', { then: 'talk', speed: 1.3, fade: 0.2 })
    return
  }
  run.cash -= o.price ?? 0
  sfx.ui()
  o.run()
}
function openTalk(n: Npc) {
  talker = n
  const v = VOICES[n.role]
  n.rig.play('talk', { loop: true, fade: 0.3 })
  setState('talk')
  mainMenu(shopVisits % 2 ? v.to[charSel] : v.hello[(shopVisits >> 1) % v.hello.length])
}
function closeTalk() {
  talker?.rig.play(NPC_IDLE[talker.role], { loop: true, fade: 0.3 })
  talker = null
  talkTick = null
  setState('play')
}
function updateTalk(real: number) {
  talkTick?.(real)
  if (state !== 'talk') return
  const move = input.nav || input.navY
  if (move) {
    selectOpt(clamp(optSel + move, 0, options.length - 1))
    sfx.ui()
  }
  if (input.weapon >= 0) choose(input.weapon)
  else if (input.confirm || (input.use && input.device === 'kbm')) choose(optSel)
  else if (input.back) closeTalk()
}
const leave: Option = { label: '그만 이야기하기', run: closeTalk }
function mainMenu(text: string) {
  const role = talker!.role
  const v = VOICES[role]
  const event = EVENTS[role]
  say(text, [
    { label: '물건 보기', run: () => goodsMenu(v.sell) },
    { label: event.name, note: event.note, off: played.has(role) && '이번엔 끝났다', run: event.run },
    { label: '수다 떨기', run: () => mainMenu(v.chat[chatN++ % v.chat.length]) },
    leave,
  ])
}
function goodsMenu(text: string, sel = 0) {
  const me = talker!.role
  const here = (role: number) => npcs.some((n) => n.role === role)
  // 자리를 비운 사람의 물건은 대신 맡은 사람이 판다.
  const seller = (role: number): number => (here(role) ? role : seller(STAND_IN[role]))
  const list = CHARS.map((_, role) => role).filter((role) => seller(role) === me).flatMap((role) => goodsOf(role, run, stock).map((g) => ({ g, role })))
  const opts = list.map(({ g, role }, i): Option => ({
    label: g.name, goods: g, off: g.off?.(run), price: Math.round(g.price * (role === RAVEN ? discount : 1)),
    run: () => {
      const had = [...run.owned]
      g.buy(run)
      if (g.keep) run.picks.push(g.name)
      const got = run.owned.findIndex((o, k) => o && !had[k])
      if (got >= 0) player.weapon = got
      refillMags()
      sfx.pickup()
      talker!.rig.play('yes', { then: 'talk', speed: 1.3, fade: 0.2 })
      goodsMenu(VOICES[me].thanks, i)
    },
  }))
  say(text, [...opts, { label: '다른 이야기 하기', run: () => mainMenu(VOICES[me].more) }], sel)
}

const EVENTS: Record<number, { name: string; note: string; run: () => void }> = {
  [KNIGHT]: {
    name: '의뢰 받기', note: '다음 웨이브에 해내면 강화 카드 한 장',
    run: () => {
      const q = QUESTS[Math.floor(Math.random() * QUESTS.length)]
      say(`다음 웨이브가 끝나기 전에 ${q.ask} 주시오. 해내면 강화 카드를 한 장 주겠소.`, [
        { label: '맡겠다', run: () => { played.add(KNIGHT); run.quest = { kind: q.kind, need: q.need, have: 0 }; mainMenu('믿고 있겠소. 투구 끈을 단단히 매시오.') } },
        { label: '거절한다', run: () => { played.add(KNIGHT); mainMenu('솔직한 것도 용기요.') } },
      ])
    },
  },
  [RAVEN]: {
    name: '사격 내기', note: '5,000원을 걸고 세 발 중 두 발을 맞히면 무기와 탄약 30% 할인',
    run: () => say('바늘이 초록 칸에 왔을 때 쏴. 세 발 중 두 발이면 네가 이긴 거야.', [
      { label: '내기한다', price: 5000, run: () => { played.add(RAVEN); shootGame(0, 0) } },
      { label: '다음에 한다', run: () => mainMenu('겁먹었네.') },
    ]),
  },
  [CORDELIA]: {
    name: '저주 거래', note: '최대 체력을 바치고 힘을 얻는다',
    run: () => say('최대 체력 20을 줘. 대신 모든 총의 피해를 30% 올려 줄게. 되돌릴 수는 없어.', [
      {
        label: '거래한다', off: run.maxHp <= 40 && '체력이 모자란다',
        run: () => {
          played.add(CORDELIA)
          run.maxHp -= 20
          run.hp = Math.min(run.hp, run.maxHp)
          run.mods.dmg = run.mods.dmg.map((d) => d * 1.3)
          run.picks.push('저주 거래')
          sfx.zap()
          mainMenu('계약 성립. 조금 어지러운 건 정상이야.')
        },
      },
      { label: '거절한다', run: () => mainMenu('현명하네. 재미는 없지만.') },
    ]),
  },
  [SUNNY]: {
    name: '랜덤 떡볶이', note: '맛있거나, 평범하거나, 엄청 맵거나',
    run: () => say('오늘의 비밀 메뉴야! 뭐가 들었는지는 나도 몰라. 먹어 볼래?', [
      {
        label: '먹는다', price: 5000,
        run: () => {
          played.add(SUNNY)
          const roll = Math.floor(Math.random() * 3)
          if (roll === 0) {
            run.hp = run.maxHp
            sfx.clear()
            mainMenu('대박, 치즈 떡이다! 체력이 전부 찼어!')
          } else if (roll === 1) {
            run.hp = Math.min(run.maxHp, run.hp + 20)
            mainMenu('평범하게 맛있네. 체력이 20 찼어.')
          } else {
            run.hp = Math.max(1, run.hp - 20)
            run.mods.speed *= 1.1
            run.picks.push('불지옥 떡볶이')
            sfx.hurt()
            mainMenu('앗, 불지옥 맛이다! 체력이 20 깎였지만 발이 10% 빨라졌어!')
          }
        },
      },
      { label: '사양한다', run: () => mainMenu('에이, 겁쟁이!') },
    ]),
  },
  [GOTH]: { name: '홀짝', note: '맞히면 건 돈의 두 배, 한 번에 세 판까지', run: () => oddEven('구슬을 쥐었어. 홀일까, 짝일까?') },
}

function oddEven(text: string) {
  if (gambles >= 3) {
    played.add(GOTH)
    return mainMenu(`${text} 오늘은 여기까지. 더 하면 네가 울 것 같아.`)
  }
  const half = Math.floor(run.cash / 2000) * 1000
  const bet = (odd: boolean, stake: number): Option => ({
    label: `${odd ? '홀' : '짝'}에 건다`, price: stake,
    run: () => {
      gambles++
      const n = 1 + Math.floor(Math.random() * 10)
      const hit = (n % 2 === 1) === odd
      if (hit) run.cash += stake * 2
      ;(hit ? sfx.clear : sfx.over)()
      oddEven(`구슬은 ${n}개. ${hit ? `맞혔네. ${wonText(stake * 2)} 가져가.` : '틀렸어. 고마워.'}`)
    },
  })
  const big = half > 5000 ? [bet(true, half), bet(false, half)] : []
  say(text, [bet(true, 5000), bet(false, 5000), ...big, { label: '그만한다', run: () => { if (gambles) played.add(GOTH); mainMenu('잃기 전에 일어나는 것도 재주야.') } }])
}

function shootGame(shot: number, hits: number) {
  if (shot === 3) {
    if (hits >= 2) discount = 0.7
    ;(hits >= 2 ? sfx.clear : sfx.over)()
    return mainMenu(hits >= 2 ? `${hits}발 명중. 인정할게. 무기와 탄약은 30% 깎아 줄게.` : `${hits}발 명중. 연습 더 하고 와. 내기 돈은 잘 쓸게.`)
  }
  const width = 0.2 - shot * 0.035
  const from = 0.1 + Math.random() * (0.8 - width)
  let t = Math.random() * 6
  const at = () => 0.5 + 0.5 * Math.sin(t)
  say(`${shot + 1}번째 발. 지금까지 ${hits}발 명중.`, [{
    label: '쏜다',
    run: () => {
      const ok = at() >= from && at() <= from + width
      sfx.shoot(0)
      if (ok) sfx.head()
      shootGame(shot + 1, hits + +ok)
    },
  }])
  $('gauge').hidden = false
  const [zone, needle] = [...$('gauge').children] as HTMLElement[]
  zone.style.left = `${from * 100}%`
  zone.style.width = `${width * 100}%`
  talkTick = (real) => {
    t += real * (2.3 + shot * 0.7)
    needle.style.left = `${at() * 100}%`
  }
}

// ---------- 같이 하기 ----------

const SLOT_COLORS = ['#ffb23a', '#58e0ff', '#7df0a0', '#ff8ad0']
const online = () => net.role !== 'solo'
const round3 = (v: THREE.Vector3) => [v.x, v.y, v.z].map((n) => Math.round(n * 100) / 100)
const vec = (a: number[]) => V(Number(a[0]) || 0, Number(a[1]) || 0, Number(a[2]) || 0)

/** 매 프레임 주고받는 한 사람의 상태 */
interface Pose { p: number[]; f: number; y: number; q: number; v: number[]; w: number; a: boolean; o: boolean; h: number; m: number; d: boolean; s: boolean; r: boolean }
interface Mate {
  slot: number; char: number; rig: Hero | null; guns: THREE.Mesh[]; tag: THREE.Sprite
  pos: THREE.Vector3; goal: THREE.Vector3; face: number; pose: Pose | null
  hp: number; maxHp: number; dead: boolean; ready: boolean
  rollT: number; drawT: number; drawFrom: number; pivotT: number; pivotDir: number
}
let mates: Mate[] = []
let ready = false // 다음 웨이브로 갈 준비를 마쳤다.
let helping = false // 쓰러진 친구 곁에 있다.
let helpT = 0
let wipeT = 0 // 모두 쓰러진 뒤 지난 시간
let sendT = 0
let cardT = 0 // 카드를 열어 둔 시간

/** 좀비가 노릴 수 있는 사람. 쓰러졌거나 상점에 있으면 빠진다. */
interface Actor { pos: THREE.Vector3; mate: Mate | null; yaw: () => number; rolling: () => boolean }
const me: Actor = { pos: player.pos, mate: null, yaw: () => player.yaw, rolling: () => player.rollT > 0 }
let live: Actor[] = [me]
function refreshLive() {
  live = []
  if (!player.dead && !inShop) live.push(me)
  for (const m of mates) if (!m.dead && m.pos.x < 200) live.push({ pos: m.pos, mate: m, yaw: () => m.pose?.y ?? 0, rolling: () => !!m.pose?.o })
}
const anyAlive = () => !player.dead || mates.some((m) => !m.dead)
const preyOf = (e: Enemy) => live.reduce<Actor | null>((a, b) => (!a || b.pos.distanceToSquared(e.pos) < a.pos.distanceToSquared(e.pos) ? b : a), null)
function hurtActor(a: Actor, d: number, push = V()) {
  if (a.mate) return sendTo(a.mate.slot, { t: 'hurt', d, x: push.x, z: push.z })
  hurtPlayer(d)
  player.vel.add(push)
}
const readyCount = () => `${mates.filter((m) => m.ready).length + +ready}/${mates.length + 1}`

/** 내가 한 일을 모두에게 보여 준다. 방장은 손님이 보낸 것을 나머지에게 넘긴다. */
function share(m: Msg) {
  if (online()) send({ ...m, by: net.slot })
}
/** 모두의 화면에 알림을 띄운다. */
function announce(text: string, swarm = false) {
  message(text)
  sfx.wave()
  if (net.role === 'host') send({ t: 'note', text, swarm })
}
function refill() {
  for (const g of gas) g.live = g.mesh.visible = true
  run.grenades = Math.min(GRENADE.max, run.grenades + 1)
}

function addMate(slot: number, char: number): Mate {
  const cv = document.createElement('canvas')
  cv.width = 256
  cv.height = 64
  const c = cv.getContext('2d')!
  c.font = '900 38px "Apple SD Gothic Neo","Malgun Gothic",sans-serif'
  c.textAlign = 'center'
  c.lineWidth = 9
  c.lineJoin = 'round'
  c.strokeStyle = '#14101c'
  c.fillStyle = SLOT_COLORS[slot]
  const name = `${slot + 1}P ${CHARS[char].name}`
  c.strokeText(name, 128, 46)
  c.fillText(name, 128, 46)
  const map = new THREE.CanvasTexture(cv)
  map.colorSpace = THREE.SRGBColorSpace
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map, fog: false, depthTest: false }))
  tag.scale.set(1.3, 0.325, 1)
  const m: Mate = { slot, char, rig: null, guns: [], tag, pos: V(0, 0, 3.4), goal: V(0, 0, 3.4), face: 0, pose: null, hp: 100, maxHp: 100, dead: false, ready: false, rollT: 0, drawT: 0, drawFrom: 0, pivotT: 0, pivotDir: 1 }
  mates.push(m)
  mates.sort((a, b) => a.slot - b.slot)
  // 같은 캐릭터를 여럿이 고를 수 있으므로 몸을 새로 만든다.
  void (char === KNIGHT ? Promise.resolve(buildKnight()) : CHARS[char].load())
    .catch(() => buildKnight())
    .then((hero) => {
      if (!mates.includes(m)) return
      m.rig = hero
      m.guns = buildGuns()
      for (const g of m.guns) {
        g.rotation.x = -Math.PI / 2
        g.position.set(0, -hero.grip, 0)
        hero.hold.add(g)
      }
      hero.root.visible = tag.visible = false // 싸움이 시작되면 updateMates가 보여 준다.
      scene.add(hero.root, tag)
    })
  return m
}
function dropMate(m: Mate) {
  mates = mates.filter((o) => o !== m)
  if (m.rig) scene.remove(m.rig.root)
  scene.remove(m.tag)
  m.tag.material.map?.dispose()
  m.tag.material.dispose()
}
const mateAt = (slot: number) => mates.find((m) => m.slot === slot)

function takePose(m: Mate, p: Pose) {
  if (!Array.isArray(p?.p) || !p.p.every(Number.isFinite) || !Array.isArray(p.v)) return
  if (!m.pose || Math.hypot(p.p[0] - m.pos.x, p.p[1] - m.pos.z) > 6) m.pos.set(p.p[0], 0, p.p[1]) // 상점을 드나들 때는 곧바로 옮긴다.
  m.goal.set(p.p[0], 0, p.p[1])
  if (p.o && !m.pose?.o) {
    m.rollT = ROLL.time
    m.rig?.play('roll', { speed: clipSec('roll') / ROLL.time, fade: 0.09 })
  }
  if (p.d && !m.dead) m.rig?.play('death', { speed: 1.2, hold: true })
  if (!p.d && m.dead) m.rig?.play('getup', { speed: 1.7 })
  if (!p.d && p.h < m.hp - 0.5) m.rig?.flinch()
  if (m.pose && p.w !== m.pose.w && WEAPONS[p.w] && WEAPONS[m.pose.w]) Object.assign(m, { drawT: DRAW, drawFrom: m.pose.w })
  if (m.pose && !p.o && !p.d && Math.abs(angleTo(m.face, p.f)) > 2.1 && m.pivotT <= 0) Object.assign(m, { pivotT: PIVOT, pivotDir: Math.sign(angleTo(m.face, p.f)) })
  Object.assign(m, { pose: p, hp: p.h, maxHp: p.m, dead: p.d, ready: p.r })
}

/** 친구들의 몸을 움직이고, 쓰러진 친구를 일으킨다. */
function updateMates(dt: number) {
  for (const m of mates) {
    const r = m.rig
    const p = m.pose
    if (!r || !p) continue
    // 받은 자리를 속도만큼 앞서 가며 부드럽게 따라간다.
    m.goal.x += (p.v[0] || 0) * dt
    m.goal.z += (p.v[1] || 0) * dt
    m.pos.x = damp(m.pos.x, m.goal.x, 16, dt)
    m.pos.z = damp(m.pos.z, m.goal.z, 16, dt)
    const old = m.face
    m.face += angleTo(m.face, p.f) * (1 - Math.exp(-16 * dt))
    r.root.visible = m.tag.visible = m.pos.x < 200 === !inShop
    r.root.position.copy(m.pos)
    r.root.rotation.y = m.face
    m.tag.position.set(m.pos.x, m.dead ? 1.1 : 2.35, m.pos.z)
    m.rollT = m.dead ? 0 : Math.max(0, m.rollT - dt)
    m.drawT = Math.max(0, m.drawT - dt)
    m.pivotT = Math.max(0, m.pivotT - dt)
    const arms = gunArms(r, p.w, m.drawT, m.drawFrom, 0)
    const sp = m.dead ? 0 : Math.hypot(p.v[0], p.v[1])
    const lift = p.a ? Math.PI / 2 + p.q : 0.75 + clamp((sp - 4.2) / 1.2, 0, 1) * 0.5
    const turn = (g: THREE.Object3D, x: number, y: number, z: number) => g.rotation.set(damp(g.rotation.x, x, 18, dt), damp(g.rotation.y, y, 18, dt), damp(g.rotation.z, z, 18, dt))
    const [ar, al] = [arms.right(lift), arms.left(lift + 0.1)]
    turn(r.torso, p.a ? -0.06 : 0, 0, 0)
    turn(r.head, p.a ? p.q * 0.6 : 0, 0, p.a ? -0.13 : 0)
    turn(r.armR, ar[0], 0, ar[1])
    turn(r.armL, al[0], 0, al[1])
    r.mat.emissive.set(p.s ? 0x553a10 : 0)
    m.guns.forEach((g, i) => (g.visible = i === arms.gun))
    r.sync(dt, m.dead ? STILL : { speed: sp, dir: sp > 0.3 ? angleTo(m.face, Math.atan2(-p.v[0], -p.v[1])) : 0, turn: dt > 0 ? angleTo(old, m.face) / dt : 0, aim: p.a ? 1 : 0, pivot: pivotNow(m.pivotT, m.pivotDir) })
  }
  const down = player.dead ? undefined : mates.find((m) => m.dead && Math.hypot(m.pos.x - player.pos.x, m.pos.z - player.pos.z) < 2.2)
  helping = !!down
  helpT = down && input.hold ? helpT + dt : 0
  // 일으키는 동안 무릎을 꿇는다.
  const kneel = helpT > 0 && Math.hypot(player.vel.x, player.vel.z) < 0.6 && player.rollT <= 0
  if (kneel !== (rig.full.name === 'help')) kneel ? rig.play('help', { loop: true, fade: 0.25 }) : rig.full.stop()
  if (player.dead) {
    $('prompt').style.display = 'block'
    $('prompt').textContent = '친구가 일으켜 줄 때까지 기다려라'
  } else if (down) {
    $('prompt').style.display = 'block'
    $('prompt').textContent = helpT > 0 ? `일으키는 중 ${Math.min(99, Math.floor((helpT / 2.2) * 100))}%` : `${input.device === 'pad' ? 'LB' : 'E'} 누르고 있으면 일으킨다`
    if (helpT >= 2.2) {
      helpT = 0
      const m = { t: 'revive', to: down.slot }
      net.role === 'host' ? sendTo(down.slot, m) : send(m)
    }
  }
}

let matesHtml = ''
function updateMateHud() {
  const html = mates
    .map((m) => `<div style="--c:${SLOT_COLORS[m.slot]}">${m.slot + 1}P ${CHARS[m.char].name}${m.dead ? ' 쓰러짐' : rest && m.ready ? ' 준비' : ''}<div class="bar"><b style="width:${m.dead ? 0 : Math.round(clamp(m.hp / m.maxHp, 0, 1) * 100) || 0}%"></b></div></div>`)
    .join('')
  if (html !== matesHtml) $('mates').innerHTML = matesHtml = html
}

const r2 = (n: number) => Math.round(n * 100) / 100
const myPose = (): Pose => ({
  p: [r2(player.pos.x), r2(player.pos.z)], f: r2(player.face), y: r2(player.yaw), q: r2(player.pitch), v: [r2(player.vel.x), r2(player.vel.z)],
  w: player.weapon, a: motion.aim > 0, o: player.rollT > 0, h: Math.ceil(run.hp), m: run.maxHp, d: player.dead, s: player.skillT > 0, r: ready,
})
const KEYS = Object.keys(ENEMIES)

/** 1초에 스무 번 내 상태를 보낸다. 방장은 좀비 전체도 함께 보낸다. */
function syncNet(real: number) {
  if (net.role === 'host') {
    if (rest && ready && mates.every((m) => m.ready)) beginWave()
    wipeT = anyAlive() || winning() ? 0 : wipeT + real
    if (wipeT > 1.8) {
      send({ t: 'over' })
      return gameOver()
    }
  }
  if ((sendT -= real) > 0) return
  sendT = 0.05
  if (net.role === 'guest') return send({ t: 'me', p: myPose() })
  send({
    t: 'snap', el: r2(elapsed), bt: r2(bossT), bn: bossN, wv: wave, ev: event,
    pl: [[0, myPose()], ...mates.filter((m) => m.pose).map((m) => [m.slot, m.pose])],
    e: enemies.filter((e) => !e.dead).map((e) => [
      e.id, KEYS.indexOf(e.type.key), r2(e.pos.x), r2(e.pos.y), r2(e.pos.z), r2(e.yaw), Math.ceil(e.hp), Math.ceil(e.maxHp), r2(e.rise), r2(e.stagger), r2(e.windup), r2(e.cool), e.slow > 0 ? 1 : 0,
      ...(isBoss(e) ? [r2(e.weak), e.moves, e.move && { kind: e.move.kind, on: e.move.on, t: r2(e.move.t), dir: round3(e.move.dir), at: round3(e.move.at) }] : []),
    ]),
  })
}

/** 방장이 보낸 좀비 목록에 내 화면을 맞춘다. */
function takeSnap(s: Msg) {
  elapsed = s.el
  bossT = s.bt
  bossN = s.bn
  wave = s.wv
  event = s.ev
  for (const [slot, p] of s.pl) {
    const m = mateAt(slot)
    if (m) takePose(m, p)
  }
  const byId = new Map(enemies.map((e) => [e.id, e]))
  const seen = new Set<number>()
  for (const a of s.e) {
    const [id, key, x, y, z, yaw, hp, maxHp, rise, stagger, windup, cool, slow, weak, moves, move] = a
    seen.add(id)
    const e = byId.get(id) ?? addEnemy(id, KEYS[key], x, z, maxHp)
    if (e.dead) continue
    if (!e.goal || Math.hypot(x - e.pos.x, z - e.pos.z) > 5) e.pos.set(x, y, z) // 멀리서 다시 나온 좀비는 곧바로 옮긴다.
    e.goal = { x, y, z, yaw }
    if (weak > 0 && e.weak <= 0) {
      // 두목이 착지했거나 벽에 박았다.
      fx.ring(e.pos, SLAM.radius, 0xff7a3a)
      fx.shake(0.6)
      sfx.boom()
    }
    Object.assign(e, { hp, maxHp, rise, stagger, windup, cool, slow: slow ? 0.2 : 0, weak: weak ?? 0, moves: moves ?? [], move: move ? { ...move, dir: vec(move.dir), at: vec(move.at), last: V(), step: 0, stuck: 0 } : null })
  }
  enemies = enemies.filter((e) => {
    if (e.dead || seen.has(e.id)) return true
    removeEnemy(e)
    return false
  })
}
/** 손님 화면의 좀비는 스스로 생각하지 않고 방장이 알려 준 자리로 움직인다. */
function followHost(e: Enemy, dt: number) {
  const g = e.goal
  if (!g) return
  const [x, z] = [e.pos.x, e.pos.z]
  e.pos.x = damp(e.pos.x, g.x, 13, dt)
  e.pos.z = damp(e.pos.z, g.z, 13, dt)
  e.pos.y = damp(e.pos.y, g.y, 18, dt)
  e.yaw += angleTo(e.yaw, g.yaw) * (1 - Math.exp(-13 * dt))
  e.twist = damp(e.twist, 0, 7, dt)
  if (e.move) showWarn(e)
  if (e.rise > 0) {
    e.rig.root.position.copy(e.pos)
    e.rig.root.rotation.y = e.yaw
    e.rig.armL.rotation.x = e.rig.armR.rotation.x = 2.9
    return
  }
  poseEnemy(e, dt > 0 ? Math.min(8, Math.hypot(e.pos.x - x, e.pos.z - z) / dt) : 0, dt)
}

const loud = (at: THREE.Vector3) => 0.7 / (1 + at.distanceTo(player.pos) * 0.12)
/** 친구가 한 일을 화면에 보여 준다. */
function showShared(m: Msg) {
  const who = mateAt(m.by)
  if (!who) return
  if (m.t === 'nade' && !m.rocket) who.rig?.toss(1.7)
  if (m.t === 'melee') who.rig?.jab(m.hook ? 'hook' : 'jab')
  if (m.t === 'gas') {
    const g = gas[m.i]
    if (g?.live) popGas(g, true)
  } else if (m.t === 'nade') addNade(vec(m.p), vec(m.v), clamp(Number(m.fuse) || 1, 0.1, 3), m.rocket ? 1 : undefined, true)
  else if (m.t === 'bolt') {
    const e = enemies.find((o) => o.id === m.id)
    if (e) bolt(e, 0)
  } else if (m.t === 'skill') {
    fx.ring(who.pos, 5, 0xffd23a)
    fx.number(V(who.pos.x, 2.6, who.pos.z), SKILLS[who.char].name, 'good')
  } else if (m.t === 'shot' && WEAPONS[m.w]) {
    const at = vec(m.a)
    const dir = vec(m.d)
    for (const b of m.b.slice(0, 14)) fx.tracer(at, vec(b))
    if (m.w === 4) for (const color of [0xff8a2a, 0xffd23a]) fx.burst(at, 4, color, 2.6, 0.2, 0.55, -3, dir.multiplyScalar(3.4))
    else fx.muzzle(at, 1, dir)
    faint(loud(at), () => sfx.shoot(m.w))
  }
}

const mapOf = (v: unknown) => clamp(Math.round(Number(v)) || 0, 0, MAPS.length - 1)
const inRun = () => !(state === 'settings' && setFrom === 'title') && state !== 'title' && state !== 'select' && state !== 'lobby' && state !== 'over'
net.onMessage = (from, m) => {
  if (net.role === 'host') {
    const who = mateAt(from)
    if (m.t === 'hello') {
      if (who) return
      addMate(from, clamp(Math.round(Number(m.char)) || 0, 0, CHARS.length - 1))
      sfx.pickup()
      return sendRoom()
    }
    if (!who || !inRun()) return
    if (m.t === 'me') takePose(who, m.p)
    else if (m.t === 'hit') {
      const e = enemies.find((o) => o.id === m.id)
      if (e && [m.d, m.x, m.z, m.k].every(Number.isFinite)) applyHit(e, { d: Math.max(0, m.d), x: m.x, z: m.z, k: m.k, kind: String(m.kind), f: clamp(Number(m.f) || 0, 0, 0.9), s: clamp(Number(m.s) || 0, 0, 3) }, from)
    } else if (m.t === 'revive') m.to === 0 ? player.dead && getUp() : sendTo(m.to, { t: 'revive' })
    else if (['gas', 'nade', 'bolt', 'skill', 'shot', 'melee'].includes(m.t)) {
      const s = { ...m, by: from }
      send(s, from)
      showShared(s)
    }
    return
  }
  // 손님
  if (m.t === 'room') {
    if (m.pace !== pace) setPace(m.pace, false)
    if (!inRun() && state !== 'over') setMap(mapOf(m.map), false)
    const list: [number, number][] = m.list
    for (const o of [...mates]) if (!list.some(([slot]) => slot === o.slot)) dropMate(o)
    for (const [slot, char] of list) if (slot !== net.slot && !mateAt(slot)) addMate(slot, char)
    return showLobby()
  }
  if (m.t === 'start') {
    setMap(mapOf(m.map), false)
    setPace(m.pace, false)
    return startGame()
  }
  if (m.t === 'endless') return goEndless()
  if (!inRun()) return
  if (m.t === 'snap') takeSnap(m)
  else if (m.t === 'kill') {
    const e = enemies.find((o) => o.id === m.id) ?? addEnemy(m.id, m.key, m.at[0], m.at[1], 1)
    if (!e.dead) killEnemy(e, V(m.d[0], 0, m.d[1]), m.kind, m.by)
  } else if (m.t === 'hurt') {
    const safe = player.safeT > 0 || player.dead
    hurtPlayer(m.d)
    if (!safe) player.vel.add(V(m.x, 0, m.z))
  } else if (m.t === 'quake') addQuake(V(m.x, 0, m.z), 0)
  else if (m.t === 'rain') for (const [x, z, t] of m.s) addRain(x, z, t, 0)
  else if (m.t === 'spit') addShot(vec(m.p), vec(m.v), m.d)
  else if (m.t === 'note') {
    message(m.text)
    sfx.wave()
    if (m.swarm) refill()
  } else if (m.t === 'rest') startRest()
  else if (m.t === 'wave') beginWave()
  else if (m.t === 'win') win(V(m.x, 0, m.z))
  else if (m.t === 'over') gameOver()
  else if (m.t === 'revive') player.dead && getUp()
  else showShared(m)
}
net.onLeave = (slot) => {
  if (net.role === 'guest') {
    const playing = inRun()
    leaveRoom()
    if (playing) {
      gameOver()
      $('overt').textContent = '방장이 나갔다'
    } else if (state === 'over') gameOver()
    else openLobby('방장이 나갔다')
    return
  }
  const m = mateAt(slot)
  if (!m) return
  if (inRun()) announce(`${slot + 1}P가 나갔다`)
  dropMate(m)
  sendRoom()
}

// 대기실
let joining = false
function openMulti() {
  wantRoom = true
  openSelect()
}
function changeChar() {
  if (online()) leaveRoom()
  openSelect()
}
function leaveRoom() {
  leaveNet()
  for (const m of [...mates]) dropMate(m)
  ready = helping = false
}
function openLobby(text = '') {
  sfx.ui()
  setState('lobby')
  showLobby(text)
}
function sendRoom() {
  if (net.role === 'host') send({ t: 'room', pace, map: mapSel, list: [[0, charSel], ...mates.map((m) => [m.slot, m.char])] })
  if (state === 'lobby') showLobby()
}
function showLobby(text = '') {
  const inside = online()
  $('door').hidden = inside
  $('inside').hidden = !inside
  $('roomcode').textContent = net.code
  const host = net.role === 'host'
  $('depart').hidden = !host
  document.querySelectorAll<HTMLElement>('#lobby .pace').forEach((b) => (b.hidden = !host))
  const people = [{ slot: net.slot, char: charSel }, ...mates].sort((a, b) => a.slot - b.slot)
  $('party').replaceChildren(...people.map((o) => {
    const d = Object.assign(document.createElement('div'), { textContent: `${o.slot + 1}P ${CHARS[o.char].name}${o.slot === 0 ? ', 방장' : ''}${o.slot === net.slot ? ', 나' : ''}` })
    d.style.setProperty('--c', SLOT_COLORS[o.slot])
    return d
  }))
  $('lobbymsg').textContent = text || (!inside ? '아는 사람과 하자. 서로의 인터넷 주소로 직접 연결된다' : host ? (people.length < MAX_PLAYERS ? '친구에게 방 코드나 링크를 보내라' : '방이 꽉 찼다') : `${MAPS[mapSel].name}, 난이도 x${pace}. 방장이 시작하기를 기다리는 중`)
}
async function enter(work: () => Promise<unknown>) {
  if (joining) return
  joining = true
  $('lobbymsg').textContent = '연결하는 중'
  try {
    await work()
    if (net.role === 'guest') send({ t: 'hello', char: charSel })
    showLobby()
    sfx.pickup()
  } catch (err) {
    leaveRoom()
    if (state === 'lobby') showLobby(err instanceof Error ? err.message : '연결하지 못했다')
  }
  joining = false
}
function exitLobby() {
  leaveRoom()
  setState('title')
}
function updateLobby() {
  if (net.role === 'host') {
    const n = clamp(pace + input.nav, 1, 3)
    if (n !== pace) {
      setPace(n)
      sendRoom()
      sfx.ui()
    }
    turnMap(input.navY)
    if (input.confirm) startGame()
  }
  if (input.back) exitLobby()
}
$('make').onclick = () => void enter(hostRoom)
$('join').onsubmit = (e) => {
  e.preventDefault()
  const box = $('code') as HTMLInputElement
  box.blur()
  const code = box.value.trim().toUpperCase()
  if (code.length !== 5) return showLobby('방 코드는 다섯 글자다')
  void enter(() => joinRoom(code))
}
$('copy').onclick = () => {
  $('copy').blur()
  const url = `${location.origin}${location.pathname}#${net.code}`
  navigator.clipboard.writeText(url).then(() => showLobby('링크를 복사했다'), () => showLobby(url))
}
$('depart').onclick = () => {
  $('depart').blur()
  startGame()
}
$('leave').onclick = exitLobby
// 초대 링크로 들어왔으면 코드를 미리 적어 둔다.
if (/^#[A-Z0-9]{5}$/i.test(location.hash)) {
  ;($('code') as HTMLInputElement).value = location.hash.slice(1).toUpperCase()
  $('multi').textContent = '초대받은 방에 들어가기 (M / Back)'
}

// ---------- 전투 ----------

const tmp = V()
const tmp2 = V()

function hurtEnemy(e: Enemy, dmg: number, dir: THREE.Vector3, knock: number, kind: '' | 'head' | 'auto', at: THREE.Vector3) {
  if (e.dead) return
  const crit = Math.random() < run.mods.crit
  if (crit) dmg *= 2
  if (e.weak > 0) dmg *= 1.5
  if (using(GOTH)) {
    dmg *= 1.5
    run.hp = Math.min(run.maxHp, run.hp + Math.min(dmg, Math.max(0, e.hp)) * 0.03)
  }
  e.flash = 1
  const big = kind === 'head'
  // 맞은 순간 움찔하며 걸음이 끊긴다. 덩치가 크면 덜 밀린다.
  e.flinch = 0.2 / e.type.scale
  e.twist = (Math.random() < 0.5 ? -1 : 1) * (0.35 + Math.random() * 0.3)
  // 맞은 자리의 피와 등 뒤로 뚫고 나가는 피
  fx.burst(at, big ? 12 : 5, BLOOD, 2.6, 0.08, 0.55, 11, tmp2.copy(dir).multiplyScalar(-0.35))
  fx.burst(at, big ? 16 : 6, BLOOD, big ? 6 : 4.5, 0.1, 0.7, 12, tmp2.copy(dir).multiplyScalar(0.9))
  fx.burst(at, 3, furColor(e.type.species), 3, 0.08, 0.8, 7)
  fx.number(at, String(Math.round(dmg)), crit ? 'crit' : kind)
  strike(e, { d: dmg, x: dir.x, z: dir.z, k: knock, kind, f: run.mods.frost })
}

interface Hit { d: number; x: number; z: number; k: number; kind: string; f?: number; s?: number } // f는 냉기, s는 멈춰 세우는 시간
/** 좀비의 체력은 방장만 계산한다. 손님은 맞혔다고 알리기만 한다. */
function strike(e: Enemy, h: Hit) {
  if (net.role === 'guest') send({ t: 'hit', id: e.id, ...h })
  else applyHit(e, h, net.slot)
}
function applyHit(e: Enemy, h: Hit, by: number) {
  if (e.dead) return
  const k = h.k / e.type.scale ** 2
  e.vel.x += h.x * k
  e.vel.z += h.z * k
  if (h.s && !isBoss(e)) {
    e.stagger = Math.max(e.stagger, h.s)
    e.windup = 0
  }
  if (!h.d) {
    if (h.k) e.windup = 0
    return
  }
  if (h.f) {
    e.slow = 1.5
    e.frost = h.f
  }
  e.hp -= h.d
  e.hurt += h.d * (h.kind === 'head' ? 1.7 : 1)
  if (by !== net.slot) {
    e.flash = 1
    e.flinch = 0.2 / e.type.scale
    fx.burst(V(e.pos.x, 1.2 * e.type.scale, e.pos.z), 6, BLOOD, 3.5, 0.09, 0.6, 11)
  }
  if (e.hp <= 0) return killEnemy(e, V(h.x, 0, h.z), h.kind, by)
  if (h.kind === 'head' && (e.move?.kind === 'spit' || e.move?.kind === 'call') && !e.move.on) return stun(e, 2.6)
  if (e.hurt >= e.type.stagger && e.stagger <= 0 && e.move?.kind !== 'rage') {
    e.hurt = 0
    e.stagger = 1.7
    e.windup = 0
    sfx.growl()
  }
}

/** 약점을 찔린 두목은 비틀거리는 동안 더 아프게 맞는다. */
function stun(e: Enemy, sec: number) {
  e.stagger = e.weak = sec
  e.hurt = 0
  e.windup = 0
  e.move = null
  fx.number(V(e.pos.x, 2.4 * e.type.scale, e.pos.z), '기절', 'head')
  sfx.growl()
}

function killEnemy(e: Enemy, dir: THREE.Vector3, kind: string, by = net.slot) {
  if (net.role === 'host') send({ t: 'kill', id: e.id, key: e.type.key, at: [e.pos.x, e.pos.z], d: [dir.x, dir.z], kind, by })
  const mine = by === net.slot
  e.dead = 0.001
  const big = kind === 'head'
  if (!winning()) {
    dropGem(e.pos, e.type.xp)
    if (e.type.cash) dropGem(e.pos, e.type.cash * pace * (event ? SURPRISE.cash : 1), true)
  }
  e.spin = (Math.random() < 0.5 ? -1 : 1) * (5 + Math.random() * 6)
  e.vel.set(dir.x * 6, 4.2, dir.z * 6)
  if (mine) {
    kills++
    combo++
    comboT = 4
    bestCombo = Math.max(bestCombo, combo)
  }
  if (kind === 'head') {
    if (mine) heads++
    // 머리가 터진다.
    e.rig.head.getWorldPosition(tmp)
    e.rig.head.visible = false
    fx.burst(tmp, 26, BLOOD, 5.5, 0.14, 0.9, 12)
    fx.burst(tmp, 7, 0xe6dcbc, 5, 0.09, 1, 12)
    fx.burst(tmp, 8, furColor(e.type.species), 4.5, 0.12, 0.9, 11)
  }
  // 구슬과 돈은 모두에게 떨어지고, 점수와 콤보는 잡은 사람만 받는다.
  if (!winning()) dropLoot(e.pos)
  if (net.role !== 'guest') {
    if (e.type.key === 'king' && anyAlive()) win(e.pos)
    else if (isBoss(e) && anyAlive() && !rest && !winning() && !bossAlive()) startRest()
  }
  if (!mine) return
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
  questHit(kind)
  if (kind === 'head' && run.mods.boom) explode(tmp.copy(e.pos).setY(1).clone(), 2.6, 45 * run.mods.boom, false)
}

/** ghost는 친구가 터뜨린 것이라 눈과 귀에만 보이고 들린다. */
function explode(at: THREE.Vector3, radius: number, dmg: number, hurtsPlayer: boolean, ghost = false) {
  sfx.boom()
  fx.shake(0.8)
  fx.hitstop(0.06)
  rumble(1, 1, 260)
  fx.ring(at, radius, 0xffc060)
  fx.burst(at, 40, 0xff8a2a, 9, 0.24, 0.6, 5)
  fx.burst(at, 24, 0x55505c, 5, 0.32, 1.1, -1)
  fx.muzzle(at, 6)
  if (!ghost) for (const e of enemies) {
    const d = Math.hypot(e.pos.x - at.x, e.pos.z - at.z)
    if (d > radius || e.dead) continue
    hurtEnemy(e, dmg * (1 - (d / radius) * 0.5), V(e.pos.x - at.x, 0, e.pos.z - at.z).normalize(), 8, '', V(e.pos.x, 1.2, e.pos.z))
  }
  if (hurtsPlayer) {
    const d = Math.hypot(player.pos.x - at.x, player.pos.z - at.z)
    if (d < radius * 0.75) hurtPlayer(22)
  }
  if (!ghost) for (const g of gas) if (g.live && g.pos.distanceTo(at) < radius) popGas(g)
}

function popGas(g: (typeof gas)[number], ghost = false) {
  if (!ghost) share({ t: 'gas', i: gas.indexOf(g) })
  g.live = g.mesh.visible = false
  explode(g.pos.clone(), 4.6, 230, true, ghost)
}

function hurtPlayer(d: number) {
  if (player.hurtT > 0 || player.safeT > 0 || using(KNIGHT) || player.dead || rest || winning()) return // 방금 맞았으면 무적이다.
  if (player.rollT > 0) {
    // 구르는 동안에도 무적이다. 한 번 구를 때 한 번만 센다.
    if (player.dodged) return
    player.dodged = true
    fx.number(V(player.pos.x, 2, player.pos.z), '회피', 'good')
    return questHit('dodge')
  }
  run.hp -= d * run.mods.armor
  player.hurtT = 0.35
  rig.flinch()
  fx.shake(0.45)
  sfx.hurt()
  rumble(0.9, 0.4, 180)
  if (run.hp > 0) return
  if (!run.mods.revive) return lose()
  run.mods.revive = 0
  run.hp = run.maxHp / 2
  player.safeT = 2
  message('밥 먹고 다시 나왔다')
  fx.slowmo(0.5, 0.3)
  sfx.clear()
  shove(6, 0, 14)
}

function raySphere(o: THREE.Vector3, d: THREE.Vector3, c: THREE.Vector3, r: number) {
  const x = c.x - o.x, y = c.y - o.y, z = c.z - o.z
  const b = x * d.x + y * d.y + z * d.z
  const q = x * x + y * y + z * z - b * b
  if (b < 0 || q > r * r) return -1
  return b - Math.sqrt(r * r - q)
}

interface Target { t: number; enemy?: Enemy; head?: boolean; gas?: (typeof gas)[number]; n?: THREE.Vector3 }
function castShot(o: THREE.Vector3, d: THREE.Vector3, max: number, pad = 1, skip?: Map<Enemy, unknown>): Target {
  const w = rayWorld(o, d, max)
  let best: Target = { t: w ? w.t : max, n: w ? V(w.nx, w.ny, w.nz) : undefined }
  for (const e of enemies) {
    if (e.dead || e.rise > 0.6 || skip?.has(e)) continue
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
  const w = run.guns[i]
  if (!using(RAVEN)) player.mag[i]--
  player.cool = 1 / (w.rate * run.mods.rate * (using(RAVEN) ? 1.6 : 1))
  guns[i].updateWorldMatrix(true, false)
  guns[i].localToWorld(muzzlePos.set(0, 0.06, MUZZLE[i]))
  const eye = tmp.copy(player.pos).setY(1.5).clone()
  const fwd = camera.getWorldDirection(V())
  // 카메라와 캐릭터 사이에 있는 것은 건너뛴다.
  const start = camera.position.clone().addScaledVector(fwd, camera.position.distanceTo(eye) * 0.85)
  const point = start.clone().addScaledVector(fwd, castShot(start, fwd, 60).t)
  const base = point.sub(eye).normalize()
  if (i === 4) torch(base)
  if (i === 5) for (let k = 0, n = w.volley ?? 1; k < n; k++) launch(eye, base.clone().applyAxisAngle(V(0, 1, 0), (k - (n - 1) / 2) * 0.16))
  const spread = w.spread * (player.aim > 0.6 ? 1 : 2.6) + player.bloom * 0.03
  let hit = false
  let headHit = false
  const ends: number[][] = []
  const total = new Map<Enemy, { dmg: number; head: boolean; at: THREE.Vector3 }>()
  for (let p = 0; p < w.pellets; p++) {
    const a = Math.random() * Math.PI * 2
    const r = Math.sqrt(Math.random()) * spread
    const right = V(-base.z, 0, base.x).normalize()
    const up = V().crossVectors(right, base)
    const d = base.clone().addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize()
    let t = castShot(eye, d, 60)
    // 관통탄은 벽에 닿을 때까지 맞은 좀비를 모두 기록한다.
    while (w.pierce && t.enemy) {
      total.set(t.enemy, { dmg: w.dmg * run.mods.dmg[i] * (t.head ? run.mods.head : 1), head: !!t.head, at: eye.clone().addScaledVector(d, t.t) })
      t = castShot(eye, d, 60, 1, total)
    }
    const end = eye.clone().addScaledVector(d, t.t)
    fx.tracer(muzzlePos, end)
    ends.push(round3(end))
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
    if (w.chain) for (const o of enemies.filter((o) => !total.has(o) && !o.dead && o.rise <= 0 && o.pos.distanceTo(e.pos) < 4).slice(0, 3)) bolt(o, h.dmg * 0.5)
  }
  if (hit) {
    ;(headHit ? sfx.head : sfx.hit)()
    const m = $('hitm')
    m.style.setProperty('--c', headHit ? '#ffd23a' : '#fff')
    m.animate([{ opacity: 1, transform: `scale(${headHit ? 1.8 : 1.3})` }, { opacity: 0, transform: 'scale(.9)' }], 220)
    fx.hitstop(headHit ? 0.05 : [0.028, 0.014, 0.065, 0.075][i])
    fx.shake(headHit ? 0.16 : 0.08)
  }
  share({ t: 'shot', w: i, a: round3(muzzlePos), b: ends, d: round3(base) })
  sfx.shoot(i)
  fx.shake(w.shake)
  fx.muzzle(muzzlePos, [1, 1, 1.6, 1.7, 0.5, 1.2][i], base)
  if (i < 4) fx.burst(muzzlePos, i === 2 ? 5 : 2, 0xb8b4b0, 1, 0.07, 0.5, -1.5, base.clone().multiplyScalar(1.2))
  const side = V(Math.cos(player.yaw), 0, -Math.sin(player.yaw))
  if (i < 4) fx.burst(muzzlePos.clone().addScaledVector(base, -0.4), 1, i === 2 ? 0xd8402f : 0xe8b84a, 2.4, 0.06, 1.3, 11, side.multiplyScalar(0.9))
  player.pitch += w.recoil * (0.8 + Math.random() * 0.4)
  player.yaw += (Math.random() - 0.5) * w.recoil * 0.7
  player.recoil = 1
  player.punch = Math.min(1.6, player.punch + [0.75, 0.42, 1.6, 1.6, 0.08, 1.2][i])
  player.bloom = Math.min(1, player.bloom + (w.auto ? 0.13 : 0.35))
  const heavy = i === 2 || i === 3 || i === 5
  rumble(heavy ? 1 : 0.35, 0.7, heavy ? 170 : 60)
}

/** 앞쪽 부채꼴 안의 좀비를 모두 태운다. */
function torch(dir: THREE.Vector3) {
  const flat = V(dir.x, 0, dir.z).normalize()
  const inside = (x: number, z: number) => {
    const to = V(x - player.pos.x, 0, z - player.pos.z)
    const d = to.length()
    return d < (run.guns[4].range ?? TORCH.range) && (d < 0.9 || to.angleTo(flat) < TORCH.angle) && clearPath(player.pos.x, player.pos.z, x, z)
  }
  for (const [n, color] of [[5, 0xff8a2a], [3, 0xffd23a], [1, 0xff4a1a]]) fx.burst(muzzlePos, n, color, 2.6, 0.2, 0.55, -3, dir.clone().multiplyScalar(run.evolved[4] ? 5.4 : 3.4))
  for (const e of enemies) {
    if (e.dead || e.rise > 0.6 || !inside(e.pos.x, e.pos.z)) continue
    hurtEnemy(e, run.guns[4].dmg * run.mods.dmg[4], flat, run.guns[4].knock, 'auto', V(e.pos.x, 1.1 * e.type.scale, e.pos.z))
    e.flash = 0.3 // 연속으로 맞아도 하얗게 뜨지 않게 한다.
  }
  for (const g of gas) if (g.live && inside(g.pos.x, g.pos.z)) popGas(g)
}

function launch(from: THREE.Vector3, dir: THREE.Vector3) {
  addNade(from.clone(), dir.clone().multiplyScalar(ROCKET.speed), 2.5, run.guns[5].dmg * run.mods.dmg[5])
}
function addNade(pos: THREE.Vector3, vel: THREE.Vector3, fuse: number, dmg?: number, ghost = false) {
  const mesh = new THREE.Mesh(dmg ? rocketGeo : nadeGeo, toon())
  mesh.castShadow = !dmg
  scene.add(mesh)
  nades.push({ mesh, pos, vel, fuse, dmg, ghost })
  if (!ghost) share({ t: 'nade', p: round3(pos), v: round3(vel), fuse, rocket: !!dmg })
}
function popRocket(n: Nade) {
  explode(n.pos.clone(), ROCKET.radius, n.dmg!, false, n.ghost)
  for (const c of [0xff5a7a, 0x58e0ff, 0xffd23a, 0x7df0a0]) fx.burst(n.pos, 14, c, 10, 0.12, 1, 5)
}

function throwGrenade() {
  run.grenades--
  player.throwT = 0.4
  rig.toss(1.7)
  player.reload = 0
  player.face = player.yaw
  const dir = camera.getWorldDirection(V())
  // 벽 너머로 새지 않도록 몸 안쪽에서 출발한다.
  const pos = V(player.pos.x, 1.55, player.pos.z)
  const vel = dir.multiplyScalar(10).add(V(player.vel.x * 0.5, 3.2, player.vel.z * 0.5))
  addNade(pos, vel, GRENADE.fuse)
  sfx.pin()
  sfx.whoosh()
}

function updateNades(dt: number) {
  nades = nades.filter((n) => {
    n.fuse -= dt
    if (n.dmg) {
      const dir = tmp.copy(n.vel).normalize().clone()
      const step = n.vel.length() * dt
      const t = castShot(n.pos, dir, step + 0.1, 1.3)
      const hit = t.t < step + 0.1 || t.enemy || enemies.some((e) => !e.dead && e.rise < 0.6 && n.pos.y < 2 * e.type.scale && Math.hypot(e.pos.x - n.pos.x, e.pos.z - n.pos.z) < 0.45 * e.type.scale)
      n.pos.addScaledVector(dir, hit ? Math.max(0, t.t - 0.1) : step)
      n.mesh.position.copy(n.pos)
      n.mesh.lookAt(tmp.copy(n.pos).add(dir))
      fx.burst(n.pos, 2, 0xffb23a, 1.2, 0.09, 0.4, 2)
      if (!hit && n.fuse > 0) return true
      scene.remove(n.mesh)
      ;(n.mesh.material as THREE.Material).dispose()
      popRocket(n)
      return false
    }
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
    explode(n.pos.clone(), GRENADE.radius, GRENADE.dmg, !n.ghost, n.ghost)
    return false
  })
}

/** 왼손으로 친다. 총은 그대로 들고 있고 장전도 끊기지 않는다. */
function startMelee() {
  const p = player
  p.hook = p.chainT > 0 && !p.hook
  const m = p.hook ? MELEE.hook : MELEE.jab
  p.meleeT = m.hit
  p.meleeCd = m.time
  p.chainT = m.time + 0.45
  p.face = p.yaw
  p.drawT = p.pivotT = 0
  rig.jab(p.hook ? 'hook' : 'jab')
  p.vel.add(V(-Math.sin(p.yaw), 0, -Math.cos(p.yaw)).multiplyScalar(p.hook ? 5 : 3.5)) // 한 발 내디딘다.
  share({ t: 'melee', hook: p.hook })
  sfx.whoosh()
}
/** 주먹이 닿는 순간. 앞쪽 부채꼴 안의 좀비를 모두 때린다. */
function landMelee() {
  const m = player.hook ? MELEE.hook : MELEE.jab
  let hit = false
  for (const e of [...enemies]) {
    const d = V(e.pos.x - player.pos.x, 0, e.pos.z - player.pos.z)
    const far = d.length()
    if (e.dead || e.rise > 0.6 || e.pos.y > 1.5 || far > MELEE.reach + 0.4 * e.type.scale) continue
    if (far > 0.7 && Math.abs(angleTo(player.yaw, Math.atan2(-d.x, -d.z))) > (player.hook ? 1.1 : 0.7)) continue
    if (!clearPath(player.pos.x, player.pos.z, e.pos.x, e.pos.z)) continue
    d.normalize()
    hit = true
    hurtEnemy(e, m.dmg * (1 + level * 0.06), d, m.knock, '', V(e.pos.x, 1.25 * e.type.scale, e.pos.z).addScaledVector(d, -0.3))
    strike(e, { d: 0, x: 0, z: 0, k: 0, kind: '', s: m.stun })
  }
  if (!hit) return
  sfx.punch(player.hook)
  fx.hitstop(player.hook ? 0.08 : 0.05)
  fx.shake(player.hook ? 0.4 : 0.22)
  rumble(player.hook ? 0.9 : 0.5, 0.5, 110)
}

function startReload() {
  const i = player.weapon
  if (player.reload > 0 || player.mag[i] >= magSize(i) || run.reserve[i] <= 0) return
  player.reload = player.reloadMax = run.guns[i].reload / run.mods.reload
  sfx.reloadOut()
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
// 쥐불놀이가 남긴 불길
let flames: { pos: THREE.Vector3; t: number }[] = []
let flameT = 0
let pulseT = 0

/** 둘레의 좀비를 밀쳐 낸다. dmg가 0이면 밀기만 한다. */
function shove(radius: number, dmg: number, knock: number) {
  for (const e of enemies) {
    const d = V(e.pos.x - player.pos.x, 0, e.pos.z - player.pos.z)
    if (e.dead || d.length() > radius) continue
    d.normalize()
    if (dmg) hurtEnemy(e, dmg, d, knock, 'auto', V(e.pos.x, 1, e.pos.z))
    else strike(e, { d: 0, x: d.x, z: d.z, k: knock * e.type.scale, kind: 'auto' })
  }
  fx.ring(player.pos, radius, 0xff5a3a)
}

/** 이 캐릭터의 기술이 켜져 있는지 */
const using = (role: number) => charSel === role && player.skillT > 0

/** 하늘에서 지그재그로 꺾여 떨어지는 번개 */
function bolt(e: Enemy, dmg: number) {
  let from = V(e.pos.x + 0.6, 7, e.pos.z)
  for (let i = 1; i <= 4; i++) {
    const to = V(e.pos.x + (i < 4 ? (Math.random() - 0.5) * 1.1 : 0), 7 - i * 1.5, e.pos.z + (i < 4 ? (Math.random() - 0.5) * 1.1 : 0))
    fx.tracer(from, to)
    from = to
  }
  fx.burst(from, 8, 0x9fd8ff, 5, 0.07, 0.35, 4)
  if (!dmg) return // 친구가 내린 번개는 보이기만 한다.
  share({ t: 'bolt', id: e.id })
  hurtEnemy(e, dmg, V(0, 0, 0), 0, 'auto', from)
}
/** 가까운 순서로 고른 좀비 */
const nearest = (reach: number, count: number) =>
  enemies
    .filter((e) => !e.dead && e.rise <= 0)
    .map((e) => ({ e, d: Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z) }))
    .filter((o) => o.d < reach)
    .sort((a, b) => a.d - b.d)
    .slice(0, count)
    .map((o) => o.e)

function useSkill() {
  if (player.skillCd > 0 || player.dead) return sfx.empty()
  const s = SKILLS[charSel]
  player.skillT = s.time
  player.skillCd = s.cool
  message(s.name)
  share({ t: 'skill' })
  sfx.clear()
  fx.ring(player.pos, 5, [0xc8d4ff, 0xffd23a, 0xb06aff, 0xff7a2a, 0xe0203a][charSel])
  if (charSel === RAVEN) refillMags()
  if (charSel !== CORDELIA) return
  for (const e of nearest(13, 10)) {
    bolt(e, 90 + level * 8)
    strike(e, { d: 0, x: 0, z: 0, k: 0, kind: 'auto', s: 2.5 })
  }
  fx.shake(0.5)
  sfx.zap()
}

function updateSkills(dt: number) {
  if (player.dead) return
  player.skillCd -= dt
  player.skillT -= dt
  if (input.skill && !rest && !helping) useSkill()
  if (using(KNIGHT))
    for (const e of nearest(1.9, 20)) {
      if (e.orbitT > 0) continue
      e.orbitT = 0.45
      hurtEnemy(e, 45, V(e.pos.x - player.pos.x, 0, e.pos.z - player.pos.z).normalize(), 12, 'auto', V(e.pos.x, 1, e.pos.z))
    }
  const { orbit, zap, pulse } = run.skills
  const trail = run.skills.trail + (using(SUNNY) ? 2 : 0)
  if (run.mods.regen) run.hp = Math.min(run.maxHp, run.hp + run.mods.regen * dt)
  if (trail || flames.length) {
    const last = flames.at(-1)
    if (trail && (!last || last.pos.distanceTo(player.pos) > 0.9)) flames.push({ pos: player.pos.clone(), t: 2 + trail * 0.5 })
    flames = flames.filter((f) => {
      if (Math.random() < dt * 22) fx.burst(V(f.pos.x + (Math.random() - 0.5) * 0.9, 0.12, f.pos.z + (Math.random() - 0.5) * 0.9), 1, Math.random() < 0.4 ? 0xffd23a : 0xff7a2a, 0.8, 0.22, 0.6, -4)
      return (f.t -= dt) > 0
    })
    if ((flameT -= dt) <= 0) {
      flameT = 0.5
      for (const e of enemies)
        if (!e.dead && e.rise <= 0 && flames.some((f) => Math.hypot(f.pos.x - e.pos.x, f.pos.z - e.pos.z) < 0.6 + 0.3 * e.type.scale))
          hurtEnemy(e, 9 + trail * 7, V(), 0, 'auto', V(e.pos.x, 0.6, e.pos.z))
    }
  }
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
    const near = nearest(10, zap + 1)
    for (const e of near) bolt(e, 55 + zap * 18)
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
    if (d < reach || g.pull > 0 || rest) {
      g.pull = Math.min(22, g.pull + dt * 34)
      const k = Math.min(d, g.pull * dt) / (d || 1)
      g.pos.x += dx * k
      g.pos.z += dz * k
    }
    if (d > 0.55) return true
    if (g.cash) {
      earn(g.xp)
      sfx.coin()
      return false
    }
    xp += g.xp * run.mods.xp
    sfx.xp(xpStep++)
    xpStepT = 0.6
    return false
  })
  let coins = 0
  let balls = 0
  gems.forEach((g) => {
    if (g.cash) {
      const big = g.xp >= 5000 * pace
      m.compose(tmp.set(g.pos.x, 0.3 + Math.sin(g.t * 4) * 0.05, g.pos.z), q.setFromEuler(new THREE.Euler(0, g.t * 4, 0)), tmp2.setScalar(big ? 1.9 : 1))
      coinMesh.setMatrixAt(coins, m)
      coinMesh.setColorAt(coins++, c.set(big ? 0x8df0a0 : 0xffd23a))
      return
    }
    const i = balls++
    q.setFromEuler(new THREE.Euler(0, g.t * 3, 0))
    m.compose(tmp.set(g.pos.x, 0.38 + Math.sin(g.t * 4) * 0.07, g.pos.z), q, tmp2.set(1, 1.35, 1).multiplyScalar(g.xp > 5 ? 1.7 : g.xp > 1 ? 1.25 : 1))
    gemMesh.setMatrixAt(i, m)
    gemMesh.setColorAt(i, c.set(g.xp > 5 ? 0xff5a7a : g.xp > 1 ? 0xffd23a : 0x58e0ff))
  })
  gemMesh.count = balls
  coinMesh.count = coins
  coinMesh.instanceMatrix.needsUpdate = true
  if (coinMesh.instanceColor) coinMesh.instanceColor.needsUpdate = true
  gemMesh.instanceMatrix.needsUpdate = true
  if (gemMesh.instanceColor) gemMesh.instanceColor.needsUpdate = true
  if (state !== 'play') return // 카드를 고르는 중에 또 열지 않는다.
  if (bonusCards && !player.dead && !winning()) {
    bonusCards--
    return openCards()
  }
  if (xp >= xpNeed(level) && !player.dead && !winning()) {
    xp -= xpNeed(level)
    level++
    refillMags()
    openCards()
  }
}

// ---------- 갱신 ----------

const DRAW = 0.34 // 총을 바꿔 드는 시간
const PIVOT = 0.36 // 발을 짚고 돌아서는 시간
const pivotNow = (t: number, dir: number) => (t > 0 ? Math.sin((1 - t / PIVOT) ** 0.7 * Math.PI) * dir : 0)
/** 발을 짚고 급히 돌아선다. */
function startPivot(dir: number) {
  player.pivotT = PIVOT
  player.pivotDir = dir
  fx.burst(V(player.pos.x, 0.1, player.pos.z), 6, 0x8a8490, 1.8, 0.12, 0.45, 2)
}
/** 총을 바꿔 들거나 장전할 때 두 팔이 갈 곳. 권총은 허리춤에서, 긴 총은 등 뒤에서 꺼낸다. */
function gunArms(r: Hero, weapon: number, drawT: number, from: number, reload: number) {
  const k = drawT > 0 ? 1 - drawT / DRAW : 1
  const swapped = k >= 0.42
  const gun = swapped ? weapon : from
  const away = drawT > 0 ? Math.sin(Math.min(1, swapped ? 0.5 + ((k - 0.42) / 0.58) * 0.5 : (k / 0.42) * 0.5) * Math.PI) : 0
  const [hx, hz] = gun === 0 ? [-0.35, 0.1] : [2.75, 0.3]
  // 왼손은 허리에서 탄창을 꺼내 와서 끼우고 마지막에 한 번 친다.
  const mag = reload > 0 ? (reload < 0.25 ? reload / 0.25 : reload < 0.5 ? 1 : Math.max(0, 1 - (reload - 0.5) / 0.25)) : 0
  const slap = reload > 0.8 ? Math.sin(((reload - 0.8) / 0.2) * Math.PI) * 0.22 : 0
  return {
    gun,
    right: (lift: number): [number, number] => [lerp(lift, hx, away) + slap * 0.4, lerp(-0.12, hz, away)],
    left: (lift: number): [number, number] => [lerp(lerp(lift, 0.55, away), 0.05, mag) - slap, lerp(lerp(r.cross, 0.15, away), -0.12, mag)],
  }
}
function updatePlayer(dt: number, real: number) {
  const p = player
  if (p.dead) {
    motion = STILL
    return
  }
  // 시점. 게임패드는 적 근처에서 조준이 느려진다.
  let sens = lerp(1, prefs.aim / 100, p.aim)
  if (input.device === 'pad') {
    const f = camera.getWorldDirection(V())
    if (castShot(camera.position.clone().addScaledVector(f, 1), f, 30, 1.7).enemy) sens *= 0.5
  }
  p.yaw -= input.lookX * sens
  p.pitch = clamp(p.pitch - input.lookY * sens, -1.1, 1)
  if (input.turn && !p.turnLeft) {
    p.turnLeft = Math.PI
    startPivot(1)
  }
  if (p.turnLeft) {
    const s = Math.min(p.turnLeft, real * 15)
    p.yaw += s
    p.turnLeft -= s
  }

  const mv = V(input.moveX, 0, -input.moveY)
  if (mv.length() > 1) mv.normalize()
  mv.applyAxisAngle(V(0, 1, 0), p.yaw)

  // 구르기. 움직이던 쪽으로, 서 있었으면 몸이 보는 쪽으로 구른다.
  p.rollT = Math.max(0, p.rollT - dt)
  p.rollCd -= dt
  if (input.roll && p.rollT <= 0 && p.rollCd <= 0) {
    p.rollT = ROLL.time
    p.drawT = p.pivotT = 0
    rig.play('roll', { speed: clipSec('roll') / ROLL.time, fade: 0.09 })
    p.meleeT = 0
    p.rollCd = ROLL.time + ROLL.cool / run.mods.roll ** 3
    p.dodged = false
    if (mv.length() > 0.2) p.rollDir.copy(mv).normalize()
    else p.rollDir.set(-Math.sin(p.face), 0, -Math.cos(p.face))
    p.face = Math.atan2(-p.rollDir.x, -p.rollDir.z)
    sfx.whoosh()
    fx.burst(V(p.pos.x, 0.15, p.pos.z), 8, 0x8a8490, 2.4, 0.14, 0.5, 2)
    rumble(0.2, 0.4, 90)
  }

  // 무기
  p.throwT -= dt
  const busy = p.rollT > 0
  if (input.grenade && !busy && p.throwT <= 0) {
    if (run.grenades > 0) throwGrenade()
    else sfx.empty()
  }
  // 근접 공격
  p.meleeCd -= dt
  p.chainT -= dt
  if (input.melee && !busy && p.meleeCd <= 0 && p.throwT <= 0 && p.riseT <= 0) startMelee()
  if (p.meleeT > 0 && (p.meleeT -= dt) <= 0) landMelee()
  const swinging = p.meleeCd > 0.12
  let nw = input.weapon >= 0 ? input.weapon : p.weapon
  if (input.dpad >= 0) {
    const own = DPAD[input.dpad].filter((k) => run.owned[k])
    if (own.length) nw = own[(own.indexOf(p.weapon) + 1) % own.length]
    else sfx.empty()
  }
  const cycle = input.device === 'pad' ? Math.max(0, input.cycle) : input.cycle // 패드의 LB는 고유 기술이다.
  if (cycle) do nw = (nw + cycle + WEAPONS.length) % WEAPONS.length
    while (!run.owned[nw])
  if (nw !== p.weapon && run.owned[nw]) {
    const old = p.weapon
    p.weapon = nw
    p.reload = 0
    p.cool = 0.22
    p.drawT = DRAW
    p.drawFrom = old
    sfx.reloadOut()
  }
  const w = run.guns[p.weapon]
  p.cool -= dt
  p.queued = input.firePressed ? 0.18 : p.queued - dt
  const aiming = !busy && (input.aim || input.fire || swinging)
  const gunUp = aiming && !swinging // 총을 겨눈 자세. 주먹을 칠 때는 총을 내린다.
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
  if (!busy && !swinging && p.throwT <= 0 && p.cool <= 0 && p.reload <= 0 && (w.auto ? input.fire : p.queued > 0)) {
    p.queued = 0
    if (p.mag[p.weapon] > 0) {
      p.face = p.yaw
      p.drawT = 0
      fire()
    } else {
      sfx.empty()
      p.cool = 0.25
      startReload()
    }
  }
  p.bloom = damp(p.bloom, 0, 5, dt)
  p.recoil = damp(p.recoil, 0, 16, dt)
  p.drawT = Math.max(0, p.drawT - dt)
  p.pivotT = Math.max(0, p.pivotT - dt)
  p.riseT -= dt
  p.punch = damp(p.punch, 0, 13, dt)
  p.hurtT -= real
  p.safeT -= dt

  // 이동
  const sprint = input.sprint && !aiming && mv.length() > 0.3
  const speed = (p.riseT > 0 ? 0.15 : 1) * (aiming ? 1.9 : sprint ? 5.6 : 3.4) * run.mods.speed * (using(SUNNY) ? 1.5 : 1)
  if (busy) {
    // 끝으로 갈수록 느려진다.
    p.vel.copy(p.rollDir).multiplyScalar(ROLL.speed * run.mods.roll * (0.55 + 0.45 * (p.rollT / ROLL.time)) * Math.sqrt(run.mods.speed))
  } else {
    p.vel.x = damp(p.vel.x, mv.x * speed, 12, dt)
    p.vel.z = damp(p.vel.z, mv.z * speed, 12, dt)
  }
  p.pos.x += p.vel.x * dt
  p.pos.z += p.vel.z * dt
  pushOut(p.pos, 0.35, false)

  // 자세
  const sp = Math.hypot(p.vel.x, p.vel.z)
  const oldFace = p.face
  if (!busy) {
    const want = aiming ? p.yaw : sp > 0.4 ? Math.atan2(-p.vel.x, -p.vel.z) : p.face
    // 달리던 쪽과 반대로 꺾으면 발을 짚고 돌아선다.
    const gap = angleTo(p.face, want)
    if (!aiming && sp > 1.2 && Math.abs(gap) > 2.1 && p.pivotT <= 0 && !p.turnLeft) startPivot(Math.sign(gap))
    p.face += angleTo(p.face, want) * (1 - Math.exp(-(aiming ? 22 : 11) * dt))
  }
  p.step += sp * dt * 2.5
  rig.root.position.copy(p.pos)
  rig.root.rotation.y = p.face
  motion = {
    speed: sp,
    dir: sp > 0.3 ? angleTo(p.face, Math.atan2(-p.vel.x, -p.vel.z)) : 0,
    turn: dt > 0 ? angleTo(oldFace, p.face) / dt : 0,
    aim: gunUp ? 1 : 0,
    pivot: pivotNow(p.pivotT, p.pivotDir),
  }
  // 이긴 뒤 가만히 있으면 춤을 춘다.
  const party = winning() && sp < 0.3 && !aiming && !busy
  if (party !== (rig.full.name === 'dance')) party ? rig.play('dance', { loop: true, fade: 0.3 }) : rig.full.stop()

  // 상체. 목표 자세를 정하고 부드럽게 따라가게 한다. 다리와 허리는 rig.sync가 움직인다.
  const rel = p.reload > 0 ? Math.sin((1 - p.reload / p.reloadMax) * Math.PI) : 0
  const arms = gunArms(rig, p.weapon, p.drawT, p.drawFrom, p.reload > 0 ? 1 - p.reload / p.reloadMax : 0)
  const lift = (gunUp ? Math.PI / 2 + p.pitch : (swinging ? 0.4 : 0.75) + Math.min(0.25, sp * 0.045) + Math.sin(p.step * 2) * Math.min(0.05, sp * 0.012)) + p.recoil * 0.14 + (gunUp ? -rel * 0.35 : rel * 0.45 + clamp((sp - 4.2) / 1.2, 0, 1) * 0.5) + Math.abs(motion.pivot) * 0.15
  const armL = arms.left(lift + (p.weapon === 0 ? 0 : 0.1))
  const armR = arms.right(lift)
  const bow = p.recoil * 0.08 - (gunUp ? 0.06 : 0) // 조준하면 어깨를 총에 붙이고 앞으로 기운다.
  const ease = (g: THREE.Object3D, x: number, y: number, z: number, k: number) => g.rotation.set(damp(g.rotation.x, x, k, dt), damp(g.rotation.y, y, k, dt), damp(g.rotation.z, z, k, dt))
  const quick = aiming || p.drawT > 0 || p.reload > 0 ? 26 : 12
  ease(rig.torso, bow, 0, 0, 18)
  ease(rig.head, aiming ? p.pitch * 0.6 : 0, aiming ? 0 : clamp(angleTo(p.face, p.yaw), -0.8, 0.8), aiming ? -0.13 : 0, 14)
  ease(rig.armR, armR[0], 0, armR[1], quick)
  ease(rig.armL, armL[0], 0, armL[1], quick)
  rig.tail.rotation.set(Math.sin(clock * 3) * 0.12 + sp * 0.04, Math.sin(clock * 2.1 + p.step * 0.5) * (0.25 + sp * 0.05), 0)
  guns.forEach((g, i) => {
    g.visible = i === arms.gun && !party
    g.position.y = -rig.grip + p.recoil * 0.13 // 반동으로 총이 뒤로 밀린다.
  })
  rig.mat.emissive.setRGB(Math.max(0, p.hurtT) * 1.6, 0, 0)
  if (p.skillT > 0) rig.mat.emissive.add(new THREE.Color([0x5566aa, 0x665510, 0, 0x803008, 0x700818][charSel]).multiplyScalar(0.6 + Math.sin(clock * 12) * 0.3))

  if (rest) return // 상점이 열려 있는 동안에는 updateRest가 안내를 띄운다.
  $('prompt').style.display = 'none'
}

// 두목의 기술이 닿을 곳을 바닥에 미리 보여 준다.
const warnMat = new THREE.MeshBasicMaterial({ color: 0xff3020, transparent: true, opacity: 0.4, depthWrite: false, fog: false })
const warnLane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5), warnMat)
const warnSpot = new THREE.Mesh(new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2), warnMat)
warnLane.visible = warnSpot.visible = false
scene.add(warnLane, warnSpot)

/** 독 덩어리를 포물선으로 뱉는다. */
function spit(e: Enemy, to: THREE.Vector3, dmg: number) {
  const from = V(e.pos.x, 1.5 * e.type.scale, e.pos.z)
  const t = Math.max(0.35, from.distanceTo(to) / 11)
  const vel = to.clone().sub(from).divideScalar(t)
  vel.y += 4 * t
  addShot(from, vel, dmg)
  if (net.role === 'host') send({ t: 'spit', p: round3(from), v: round3(vel), d: dmg })
}
function addShot(pos: THREE.Vector3, vel: THREE.Vector3, dmg: number) {
  const mesh = new THREE.Mesh(shotGeo, pickMat)
  scene.add(mesh)
  shots.push({ mesh, pos, vel, dmg, life: 3 })
}
/** 두목의 기술이 닿을 곳을 바닥에 그린다. */
function showWarn(e: Enemy) {
  const m = e.move!
  if (m.kind === 'charge' && !m.on) {
    const far = CHARGE.speed * CHARGE.time
    warnLane.visible = true
    warnLane.position.set(e.pos.x, 0.07, e.pos.z)
    warnLane.rotation.y = Math.atan2(m.dir.x, m.dir.z)
    warnLane.scale.set(0.8 * e.type.scale, 1, rayWorld(V(e.pos.x, 1, e.pos.z), m.dir, far)?.t ?? far)
  } else if (m.kind === 'quake' && !m.on) {
    warnSpot.visible = true
    warnSpot.position.set(e.pos.x, 0.07, e.pos.z)
    warnSpot.scale.setScalar(lerp(5, 1, clamp(m.t, 0, 1)))
  } else if ((m.kind === 'call' || m.kind === 'rage') && Math.random() < 0.6) {
    const a = Math.random() * 7
    fx.burst(V(e.pos.x + Math.cos(a) * 1.4, 0.2, e.pos.z + Math.sin(a) * 1.4), 2, m.kind === 'call' ? 0x8fd84a : 0xff5a2a, 2.4, 0.16, 0.7, -3)
  } else if (m.kind === 'slam') {
    warnSpot.visible = true
    warnSpot.position.set(m.at.x, 0.07, m.at.z)
    warnSpot.scale.setScalar(SLAM.radius)
  } else if (m.kind === 'spit' && Math.random() < 0.5) fx.burst(V(e.pos.x, 1.6 * e.type.scale, e.pos.z), 2, 0x8fd84a, 1.6, 0.12, 0.5, 6, m.dir)
}

// ---------- 골목대장의 기술 ----------

interface Quake { at: THREE.Vector3; r: number; dmg: number; hit: Set<number>; mesh: THREE.Mesh }
interface Rain { at: THREE.Vector3; t: number; dmg: number; warn: THREE.Mesh; sign: THREE.Mesh }
let quakes: Quake[] = []
let rains: Rain[] = []
const quakeGeo = new THREE.CylinderGeometry(1, 1, 1, 56, 1, true).translate(0, 0.5, 0)
const rainGeo = weld([
  { g: new THREE.BoxGeometry(2, 0.75, 0.16), c: 0xd8402f },
  { g: new THREE.BoxGeometry(1.8, 0.55, 0.2), c: 0xfff3d8 },
  { g: new THREE.BoxGeometry(1.3, 0.16, 0.24), c: 0x1c1020, p: [0, 0.05, 0] },
  { g: new THREE.BoxGeometry(0.08, 0.6, 0.08), c: 0x8a8f9c, p: [-0.6, 0.6, 0] },
  { g: new THREE.BoxGeometry(0.08, 0.6, 0.08), c: 0x8a8f9c, p: [0.6, 0.6, 0] },
])
/** 바닥을 타고 퍼지는 충격파. dmg가 0이면 보이기만 한다. */
function addQuake(at: THREE.Vector3, dmg: number) {
  const mesh = new THREE.Mesh(quakeGeo, new THREE.MeshBasicMaterial({ color: 0xff6a2a, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }))
  mesh.position.set(at.x, 0, at.z)
  scene.add(mesh)
  quakes.push({ at: at.clone().setY(0), r: 1, dmg, hit: new Set(), mesh })
  fx.burst(V(at.x, 0.2, at.z), 20, 0x8a8490, 7, 0.2, 0.8, 9)
  fx.shake(0.6 * loud(at) + 0.2)
  faint(clamp(loud(at) * 1.6, 0, 1), () => sfx.boom())
}
/** 하늘에서 간판이 떨어진다. t는 떨어질 때까지 남은 시간이다. */
function addRain(x: number, z: number, t: number, dmg: number) {
  const warn = new THREE.Mesh(warnSpot.geometry, new THREE.MeshBasicMaterial({ color: 0xff3020, transparent: true, opacity: 0.2, depthWrite: false, fog: false }))
  warn.position.set(x, 0.08, z)
  const sign = new THREE.Mesh(rainGeo, pickMat)
  sign.rotation.set(Math.random(), Math.random() * 6, Math.random())
  sign.visible = false
  scene.add(warn, sign)
  rains.push({ at: V(x, 0, z), t, dmg, warn, sign })
}
function endRain(o: Rain) {
  scene.remove(o.warn, o.sign)
  ;(o.warn.material as THREE.Material).dispose()
}
function endQuake(q: Quake) {
  scene.remove(q.mesh)
  ;(q.mesh.material as THREE.Material).dispose()
}
function clearHazards() {
  quakes.forEach(endQuake)
  rains.forEach(endRain)
  quakes = []
  rains = []
}
function updateHazards(dt: number) {
  quakes = quakes.filter((q) => {
    q.r += QUAKE.speed * dt
    q.mesh.scale.set(q.r, 0.75 * (1 - q.r / QUAKE.reach) + 0.12, q.r)
    ;(q.mesh.material as THREE.MeshBasicMaterial).opacity = 0.65 * (1 - (q.r / QUAKE.reach) ** 3)
    const a = Math.random() * 7
    fx.burst(V(q.at.x + Math.cos(a) * q.r, 0.1, q.at.z + Math.sin(a) * q.r), 2, 0x9a938c, 2.4, 0.13, 0.5, 6)
    if (q.dmg) for (const o of live) {
      const slot = o.mate?.slot ?? net.slot
      if (q.hit.has(slot) || Math.hypot(o.pos.x - q.at.x, o.pos.z - q.at.z) > q.r + 0.2) continue
      q.hit.add(slot) // 한 사람에게 한 번만 닿는다. 건물 뒤에 있으면 막힌다.
      if (clearPath(q.at.x, q.at.z, o.pos.x, o.pos.z)) hurtActor(o, q.dmg)
    }
    if (q.r < QUAKE.reach) return true
    endQuake(q)
    return false
  })
  rains = rains.filter((o) => {
    o.t -= dt
    const k = clamp(1 - o.t / RAIN.fall, 0, 1)
    o.warn.scale.setScalar(RAIN.radius * (0.55 + 0.45 * k))
    ;(o.warn.material as THREE.MeshBasicMaterial).opacity = 0.18 + k * 0.4
    o.sign.visible = o.t < 0.55
    o.sign.position.set(o.at.x, 0.3 + Math.max(0, o.t) * 24, o.at.z)
    o.sign.rotation.x += dt * 5
    if (o.t > 0) return true
    fx.ring(o.at, RAIN.radius, 0xff7a3a)
    fx.burst(V(o.at.x, 0.3, o.at.z), 14, 0xd8402f, 5, 0.16, 0.7, 11)
    fx.burst(V(o.at.x, 0.3, o.at.z), 10, 0xfff3d8, 4.5, 0.13, 0.7, 11)
    fx.shake(0.35 * loud(o.at))
    faint(loud(o.at), () => sfx.boom())
    if (o.dmg) for (const a of live) if (Math.hypot(a.pos.x - o.at.x, a.pos.z - o.at.z) < RAIN.radius) hurtActor(a, o.dmg)
    endRain(o)
    return false
  })
}
/** 충격파를 내보내고 손님들에게도 보여 준다. */
function quake(e: Enemy) {
  addQuake(e.pos, e.type.dmg * QUAKE.dmg)
  if (net.role === 'host') send({ t: 'quake', x: r2(e.pos.x), z: r2(e.pos.z) })
}
/** 사람마다 발밑에 하나, 달려가는 앞쪽에 하나, 둘레에 몇 개를 떨어뜨린다. */
function dropSigns(e: Enemy) {
  const list: number[][] = []
  for (const a of live) {
    const v = a.mate ? V(a.mate.pose?.v[0], 0, a.mate.pose?.v[1]) : player.vel
    list.push([a.pos.x, a.pos.z], [a.pos.x + v.x * 0.9, a.pos.z + v.z * 0.9])
    for (let i = 0; i < (raging(e) ? 7 : 4); i++) {
      const [t, d] = [Math.random() * 7, 2.2 + Math.random() * 4]
      list.push([a.pos.x + Math.cos(t) * d, a.pos.z + Math.sin(t) * d])
    }
  }
  const spots = list.map(([x, z], i) => [r2(x), r2(z), r2(RAIN.fall + (i % 9) * 0.13)])
  for (const [x, z, t] of spots) addRain(x, z, t, e.type.dmg * RAIN.dmg)
  if (net.role === 'host') send({ t: 'rain', s: spots })
}
/** 부하를 부른다. 이미 많으면 조금만 부른다. */
function callGang(e: Enemy) {
  const room = 10 + mates.length * 3 - enemies.filter((o) => !o.dead).length
  const n = clamp((raging(e) ? 6 : 4) + mates.length, 0, Math.max(1, room))
  for (let i = 0; i < n; i++) spawn(raging(e) && i % 2 ? 'runner' : 'thug', pickCell(playerFlow, 2, 5, (x, z) => live.every((a) => Math.hypot(a.pos.x - x, a.pos.z - z) > 3)))
  fx.ring(e.pos, 6, 0x8fd84a)
}
const KING_WIND: Partial<Record<BossMove, number>> = { quake: 1, rain: 1.1, call: 1.8, rage: 1.5 }

/** 두목의 기술. 평소처럼 걸어야 하면 null, 아니면 이번에 움직일 방향과 속도를 돌려준다. */
function bossMove(e: Enemy, dt: number, dp: number, who: Actor | null): { x: number; z: number; speed: number } | null {
  const stay = { x: 0, z: 0, speed: 0 }
  const at = who?.pos ?? e.pos
  let m = e.move
  if (!m) {
    e.moveT -= dt
    const king = e.type.key === 'king'
    const angry = raging(e) && !e.rage
    const see = !!who && clearPath(e.pos.x, e.pos.z, at.x, at.z)
    // 골목대장은 건물 뒤에 숨어 있어도 간판을 떨어뜨리고 부하를 부른다.
    if (!angry && (e.moveT > 0 || e.windup > 0 || !who || dp > (king ? 18 : 14) || (!see && !king))) return null
    e.moveT = e.hp < e.maxHp / 2 ? 2.4 : 4 // 체력이 절반 아래면 더 자주 쓴다.
    const list = see && dp <= 14 ? e.moves : e.moves.filter((k) => k === 'rain' || k === 'call')
    const kind = angry ? 'rage' : list[Math.floor(Math.random() * list.length)]
    m = e.move = { kind, on: false, t: KING_WIND[kind] ?? 0.95, dir: V(), at: V(), last: V(), step: 0, stuck: 0, left: !raging(e) ? 0 : kind === 'charge' ? 2 : kind === 'quake' ? 2 : 0 }
    if (angry) {
      e.rage = true
      announce('골목대장이 화났다')
    }
    kind === 'rage' || kind === 'call' ? sfx.roar() : sfx.growl()
  }
  m.t -= dt
  if (!m.on) {
    // 끝나기 직전에는 방향이 굳어서 옆으로 피할 수 있다.
    if (m.t > 0.3 || !m.dir.lengthSq()) {
      m.dir.set(at.x - e.pos.x, 0, at.z - e.pos.z).normalize()
      m.at.copy(at)
      e.yaw += angleTo(e.yaw, Math.atan2(-m.dir.x, -m.dir.z)) * Math.min(1, dt * 12)
    }
    showWarn(e)
    if (m.t > 0) return stay
    m.on = true
    m.t = CHARGE.time
    m.last.copy(e.pos)
    sfx.whoosh()
    if (m.kind === 'slam') e.vel.set(m.at.x - e.pos.x, 7, m.at.z - e.pos.z) // 1초 뒤에 떨어진다.
    if (m.kind === 'spit') {
      for (let i = -2; i <= 2; i++) spit(e, V(at.x - m.dir.z * i * 1.7, 1.1, at.z + m.dir.x * i * 1.7), e.type.dmg * 0.5)
      e.move = null
    }
    if (m.kind === 'rain') dropSigns(e)
    if (m.kind === 'call') callGang(e)
    if (m.kind === 'rage') quake(e)
    if (m.kind === 'rain' || m.kind === 'call' || m.kind === 'rage') e.move = null
    if (m.kind === 'quake') e.vel.set(0, QUAKE.jump, 0) // 제자리에서 뛰었다가 내려찍는다.
    return stay
  }
  if (m.kind === 'quake') {
    if (e.pos.y > 0.001 || e.vel.y > 0) return stay
    quake(e)
    if (m.left!-- > 0) e.vel.set(0, QUAKE.jump, 0)
    else stun(e, 1.5)
    return stay
  }
  if (m.kind === 'slam') {
    showWarn(e)
    if (e.pos.y > 0.001 || m.t > CHARGE.time - 0.3) return stay
    e.vel.set(0, 0, 0)
    fx.ring(e.pos, SLAM.radius, 0xff7a3a)
    fx.burst(V(e.pos.x, 0.2, e.pos.z), 26, 0x8a8490, 7, 0.2, 0.8, 9)
    fx.shake(0.8)
    sfx.boom()
    for (const a of live) if (Math.hypot(a.pos.x - e.pos.x, a.pos.z - e.pos.z) < SLAM.radius) hurtActor(a, e.type.dmg)
    stun(e, SLAM.stun)
    return stay
  }
  // 돌진
  const hit = live.find((a) => Math.hypot(a.pos.x - e.pos.x, a.pos.z - e.pos.z) < 0.4 + 0.42 * e.type.scale)
  if (hit) {
    hurtActor(hit, e.type.dmg, m.dir.clone().multiplyScalar(14))
    e.move = null
    return stay
  }
  if (m.step && e.pos.distanceTo(m.last) < m.step * 0.4) m.stuck += dt
  else m.stuck = 0
  if (m.stuck > 0.07) {
    fx.shake(0.7)
    fx.burst(V(e.pos.x, 1.2, e.pos.z), 24, 0x9a938c, 6, 0.18, 0.8, 10)
    sfx.boom()
    stun(e, CHARGE.stun)
    return stay
  }
  if (m.t <= 0) {
    if (m.left!-- <= 0) e.move = null
    else {
      // 화가 났으면 다시 겨눠서 이어 돌진한다.
      Object.assign(m, { on: false, t: 0.6 })
      m.dir.set(0, 0, 0)
    }
    return stay
  }
  m.last.copy(e.pos)
  m.step = CHARGE.speed * dt
  return { x: m.dir.x, z: m.dir.z, speed: CHARGE.speed }
}

const zbuf = new Float32Array(24)
const zq = Array.from({ length: 6 }, () => new THREE.Quaternion())
const zinv = new THREE.Quaternion()
const ztwist = new THREE.Quaternion()
const zeuler = new THREE.Euler()
function poseEnemy(e: Enemy, speed: number, dt: number) {
  const r = e.rig
  e.step += speed * dt * 3.2
  const sw = speed ? Math.sin(e.step) : 0
  const runner = e.type.key === 'runner'
  r.root.position.copy(e.pos)
  r.root.rotation.y = e.yaw
  r.legL.rotation.set(sw * 0.75, 0, 0)
  r.legR.rotation.set(runner ? -sw * 0.75 : -sw * 0.28, 0, 0) // 한쪽 다리를 끈다.
  r.body.position.y = Math.abs(sw) * 0.05
  r.tail.rotation.y = Math.sin(clock * 4 + e.step) * 0.4
  if (e.stagger > 0) {
    r.torso.rotation.set(-0.55, Math.sin(clock * 9) * 0.15, Math.sin(clock * 7) * 0.2)
    r.head.rotation.set(-0.4, 0, Math.sin(clock * 11) * 0.3)
    r.armL.rotation.set(0.5, 0, 0)
    r.armR.rotation.set(0.5, 0, 0)
    return
  }
  const wind = e.windup > 0 || (e.move && !e.move.on) ? 1 : 0
  if (wind && Math.sin(clock * 50) > 0) r.mat.emissive.setRGB(0.6, 0.08, 0.02)
  if (e.type.ranged || e.move) {
    // 뱉거나 덮치기 전에는 두 팔을 치켜든다.
    const arm = wind ? 2.6 : 1.45
    r.torso.rotation.set(damp(r.torso.rotation.x, wind ? 0.3 : -0.12, 14, dt) + Math.abs(e.twist) * 0.35, e.twist, sw * 0.13 + e.tilt * 0.2)
    r.head.rotation.set(0.1 + Math.abs(e.twist) * 0.7, e.twist * 0.6, e.tilt + sw * 0.16)
    r.armR.rotation.set(damp(r.armR.rotation.x, arm + sw * 0.15, 16, dt), 0, 0)
    r.armL.rotation.set(damp(r.armL.rotation.x, (e.type.ranged && wind ? 1 : arm - e.tilt * 0.5) - sw * 0.15, 16, dt), 0, 0)
    return
  }
  // 할퀴기: 팔을 뒤로 뺐다가 피해가 들어가는 순간 휘두른다.
  if (wind) readZombie('zhit', lerp(0.33, 0.1, clamp(e.windup / 0.48, 0, 1)), zbuf)
  else if (e.cool > 0.25) {
    // 짧게 내려친 다음 천천히 몸을 일으킨다.
    const u = clamp((0.9 - e.cool) / 0.65, 0, 1)
    readZombie('zhit', u < 0.2 ? lerp(0.33, 0.45, u / 0.2) : lerp(0.45, 0.8, (u - 0.2) / 0.8), zbuf)
  }
  else readZombie('zwalk', (((e.step / (Math.PI * 2) + clock * 0.06 + 0.1) % 1) + 1) % 1, zbuf)
  zq.forEach((q, i) => q.fromArray(zbuf, i * 4).normalize())
  // 원본은 허리가 깊이 굽어 있다. 허리가 통짜인 몸에 맞게 덜 굽히고, 머리는 앞을 보게 한다.
  const [torso, head, armL, armR] = zq
  torso.slerp(zinv.identity(), 0.6)
  head.slerp(zinv.identity(), 0.65)
  zinv.copy(torso).invert()
  ztwist.setFromEuler(zeuler.set(Math.abs(e.twist) * 0.35 - (runner ? 0.2 : 0), e.twist, e.tilt * 0.2))
  const k = 1 - Math.exp(-(wind || e.cool > 0.25 ? 26 : 14) * dt)
  r.torso.quaternion.slerp(torso.premultiply(ztwist), k)
  r.head.quaternion.slerp(head.premultiply(zinv).multiply(ztwist.setFromEuler(zeuler.set(Math.abs(e.twist) * 0.7, e.twist * 0.6, e.tilt))), k)
  r.armL.quaternion.slerp(armL, k)
  r.armR.quaternion.slerp(armR, k)
}

function updateEnemies(dt: number) {
  warnLane.visible = warnSpot.visible = false
  flowT -= dt
  if (flowT <= 0 && net.role !== 'guest') {
    flowT = 0.25
    flowTo(live.map((a) => [a.pos.x, a.pos.z]), playerFlow) // 누구에게서든 가장 가까운 거리
  }
  for (const e of enemies) {
    const r = e.rig
    const s = e.type.scale
    e.flash = damp(e.flash, 0, 14, dt)
    r.mat.emissive.setScalar(e.flash * 0.9)
    e.slow -= dt
    e.weak -= dt
    if (e.weak > 0) r.mat.emissive.g += 0.25 + Math.sin(clock * 20) * 0.15
    if (e.slow > 0) r.mat.emissive.b += 0.35
    if (raging(e)) r.mat.emissive.r += 0.22 + Math.sin(clock * 9) * 0.1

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

    r.detail(Math.hypot(player.pos.x - e.pos.x, player.pos.z - e.pos.z) < 13)
    e.orbitT -= dt
    if (net.role === 'guest') {
      followHost(e, dt)
      continue
    }
    const who = preyOf(e)
    const goal = who?.pos ?? e.pos
    const dxp = goal.x - e.pos.x
    const dzp = goal.z - e.pos.z
    const dp = Math.hypot(dxp, dzp)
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
      e.move = null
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
    let act: ReturnType<typeof bossMove> = null

    if (e.stagger > 0) {
      e.stagger -= dt
      e.move = null
    } else if (e.moves.length && (act = bossMove(e, dt, dp, who))) {
      tx = act.x
      tz = act.z
      speed = act.speed
    } else if (e.windup > 0) {
      e.windup -= dt
      e.yaw += angleTo(e.yaw, Math.atan2(-dxp, -dzp)) * Math.min(1, dt * 5)
      if (e.windup <= 0) {
        e.cool = e.type.ranged ? 2 : 0.9
        if (e.type.ranged) {
          spit(e, V(goal.x, 1.1, goal.z), e.type.dmg)
          sfx.whoosh()
        } else if (who && dp < reach + 0.45) hurtActor(who, e.type.dmg)
        else sfx.whoosh()
      }
    } else if (!airborne) {
      const see = clearPath(e.pos.x, e.pos.z, goal.x, goal.z)
      const inRange = !!who && (e.type.ranged ? dp < 9 && see : dp < reach)
      if (inRange) {
        const a = Math.atan2(-dxp, -dzp)
        e.yaw += angleTo(e.yaw, a) * Math.min(1, dt * 9)
        if (e.cool <= 0) e.windup = e.type.ranged ? 0.75 : 0.48
      } else {
        if (see) tmp.set(goal.x, 0, goal.z)
        else flowNext(playerFlow, e.pos.x, e.pos.z, tmp)
        tx = tmp.x - e.pos.x
        tz = tmp.z - e.pos.z
        const l = Math.hypot(tx, tz) || 1
        tx /= l
        tz /= l
        speed = e.type.speed * DIRECTOR.speed(stage()) * (raging(e) ? 1.2 : 1) * (e.flinch > 0 ? 0.15 : 1)
        if (e.slow > 0) speed *= 1 - e.frost * (isBoss(e) ? 0.5 : 1)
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
    if (dp < body && dp > 1e-4 && who && !who.rolling()) { // 구를 때는 좀비 사이를 빠져나간다.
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

    poseEnemy(e, speed, dt)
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
    const ammo = ammoOf(p.kind)
    const full = ammo >= 0 ? run.reserve[ammo] >= WEAPONS[ammo].maxReserve : p.kind === 4 ? run.grenades >= GRENADE.max : p.kind === 3 && run.hp >= run.maxHp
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
      if (ammo >= 0) {
        const w = WEAPONS[ammo]
        run.reserve[ammo] = Math.min(w.maxReserve, run.reserve[ammo] + w.pickup)
        fx.number(at, `${w.name} 탄약 +${w.pickup}`, 'good')
      } else if (p.kind === 4) {
        run.grenades++
        fx.number(at, '수류탄 +1', 'good')
      } else if (p.kind === 5) {
        run.mods.reload *= 1.1
        run.picks.push('장전 속도 아이템')
        fx.number(at, '장전 속도 +10%', 'good')
      } else if (p.kind === 6) {
        run.mods.mag *= 1.1
        run.picks.push('탄창 크기 아이템')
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
  if (net.role === 'guest') {
    elapsed += dt // 방장이 보내는 시각에 다시 맞춘다.
    return
  }
  if (!live.length || rest || winning()) return
  elapsed += dt
  // 두목이 살아 있으면 좀비도, 좀비 떼도, 다음 두목도 나오지 않는다. 두목을 살려 두고 잡몹만 잡아 강해지는 것을 막는다.
  if (bossAlive()) return
  // 웨이브마다 한 번 돌발 상황이 일어난다. 배속이 높으면 그만큼 일찍 온다.
  if ((eventT -= event ? dt : dt * pace) <= 0) {
    if (event) {
      event = null
      eventT = Infinity
    } else {
      if (!eventBag.length) eventBag = (Object.keys(EVENT_NAMES) as EventKind[]).sort(() => Math.random() - 0.5)
      event = eventBag.pop()!
      eventT = SURPRISE.time
      announce(EVENT_NAMES[event])
    }
  }
  const min = stage()
  const alive = enemies.filter((e) => !e.dead).length
  spawnT -= dt
  if (spawnT <= 0 && alive < DIRECTOR.alive(min) * (1 + mates.length * 0.35)) {
    spawn(event === 'rush' ? 'runner' : DIRECTOR.pick(min))
    spawnT = (DIRECTOR.interval(min) / (1 + mates.length * 0.5)) * (event === 'rush' ? 0.45 : 1) * (0.6 + Math.random() * 0.8)
  }
  if ((swarmT -= dt * pace) <= 0) {
    swarmT = DIRECTOR.swarmEvery
    announce('좀비 떼가 몰려온다', true)
    for (let i = 0; i < 6 + Math.min(10, min * 1.5); i++) spawn(i % 3 ? 'thug' : 'runner')
    refill()
  }
  // 골목대장이 나온 뒤로는 다른 두목이 나오지 않는다. 무한 모드에서는 다시 나온다.
  if ((endless || bossN < DIRECTOR.kingAt) && (bossT -= dt * pace) <= 0) {
    bossT = DIRECTOR.bossEvery
    event = null
    const king = ++bossN === DIRECTOR.kingAt
    spawn(king ? 'king' : 'boss')
    announce(king ? '골목대장이 나타났다' : '두목이 냄새를 맡았다')
  }
}

const camPos = V()
function updateCamera(real: number) {
  // 물건을 고르는 동안에는 오른쪽 메뉴판에 가리지 않게 주인을 왼쪽으로 옮긴다.
  if (state === 'talk' && innerWidth > 900 && $('talk').classList.contains('shop')) camera.setViewOffset(innerWidth, innerHeight, innerWidth * 0.3, 0, innerWidth, innerHeight)
  else if (camera.view?.enabled) camera.clearViewOffset()
  if (['title', 'select', 'lobby'].includes(state === 'settings' ? setFrom : state)) {
    camera.position.set(0.7 + Math.sin(clock * 0.3) * 0.25, 1.35, 6.7)
    camera.lookAt(-0.95, 1.25, 3)
    camera.fov = 52
    camera.updateProjectionMatrix()
    return
  }
  if (state === 'talk' && talker) {
    const { x, z, ry } = talker
    camera.position.set(x - Math.sin(ry) * 2.1 + Math.cos(ry) * 0.35, 1.5, z - Math.cos(ry) * 2.1 - Math.sin(ry) * 0.35)
    camera.lookAt(x, 0.92, z)
    camera.fov = 48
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
  if (inShop) {
    camPos.x = clamp(camPos.x, ROOM.x - ROOM.w + 0.1, ROOM.x + ROOM.w - 0.1)
    camPos.z = clamp(camPos.z, -ROOM.d + 0.1, ROOM.d + 0.1)
    camPos.y = Math.min(camPos.y, ROOM.h - 0.3)
  }
  camera.position.copy(camPos)
  const s = fx.trauma ** 2 * fx.shakeScale
  const n = (k: number) => Math.sin(clock * 61 * k + k * 9) * Math.cos(clock * 37 * k)
  camera.quaternion.setFromEuler(e.set(aimPitch + n(1) * s * 0.055, p.yaw + n(1.3) * s * 0.055, n(0.8) * s * 0.07))
  const sprint = Math.hypot(p.vel.x, p.vel.z) > 4.6 ? 6 : 0
  camera.fov = damp(camera.fov, lerp(60 + sprint, 46, p.aim) + p.punch * 2.4, 18, real)
  camera.updateProjectionMatrix()
}

let mapSrc = mapImage()
const mapCtx = ($('map') as HTMLCanvasElement).getContext('2d')!
/** 싸우지 않을 때만 부른다. */
function setMap(i: number, keep = true) {
  if (keep) localStorage.setItem('alley-map', String(i))
  if (i !== mapSel) {
    mapSel = i
    world = useWorld(i, scene)
    resetLamps(MAPS[i].lamp)
    hemi.groundColor.set(MAPS[i].ground)
    lit = '' // 하늘색을 다시 칠한다.
    placeGas()
    fx.clearHoles()
    shopFlow = flowTo([[0, 2], [0, -2]])
    mapSrc = mapImage()
    setPace(pace, false) // 기록과 도장은 맵마다 다르다.
  }
  document.querySelectorAll<HTMLButtonElement>('.maps button').forEach((b) => b.setAttribute('aria-pressed', String(b.value === String(i))))
}
function pickMap(i: number) {
  if (net.role === 'guest' || i === mapSel) return
  setMap(i)
  sfx.ui()
  if (net.role === 'host') sendRoom()
}
const turnMap = (d: number) => d && pickMap((mapSel + d + MAPS.length) % MAPS.length)
document.querySelectorAll('.maps').forEach((box) => box.append(...MAPS.map((o, i) => {
  const b = Object.assign(document.createElement('button'), { value: String(i), textContent: o.name, title: o.desc })
  b.onclick = () => {
    b.blur()
    pickMap(i)
  }
  return b
})))
setMap(mapSel, false)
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
  for (const m of mates) if (m.pos.x < 200) dot(m.pos.x, m.pos.z, 1.8, SLOT_COLORS[m.slot])
  for (const p of pickups) dot(p.pos.x, p.pos.z, 1, '#7df0a0')
  for (const e of enemies) if (!e.dead) dot(e.pos.x, e.pos.z, isBoss(e) ? 2.4 : 1, '#ff5a4a')
  if (rest) {
    c.strokeStyle = '#ffd23a'
    c.lineWidth = 1
    c.beginPath()
    for (const p of route) c.lineTo(p.x, p.z)
    c.stroke()
    // 지도 밖에 있으면 가장자리에 붙여 방향만 보여 준다.
    const far = Math.hypot(player.pos.x, player.pos.z)
    const k = Math.min(1, 30 / (far || 1))
    dot(player.pos.x * (1 - k), player.pos.z * (1 - k), 3, '#ffd23a')
  }
  c.setTransform(1, 0, 0, 1, 90, 90)
  c.fillStyle = '#ffd23a'
  c.beginPath()
  c.moveTo(0, -8)
  c.lineTo(6, 7)
  c.lineTo(-6, 7)
  c.fill()
}

$('weps').append(...WEAPONS.map((w, i) => Object.assign(document.createElement('span'), { textContent: `${i + 1} ${w.name}` })))
$('dpad').append(...DPAD.map((list, d) => {
  const slot = el('div')
  slot.style.gridArea = 'urdl'[d]
  slot.innerHTML = `<svg viewBox="0 0 10 10" style="transform:rotate(${d * 90}deg)"><path d="M5 1l4 7H1z"/></svg>`
  const names = el('p')
  names.append(...list.map(() => el('span')))
  slot.append(names)
  return slot
}))
/** 십자키 모양의 무기 칸. 게임패드를 쓸 때만 보인다. */
function updateDpad() {
  DPAD.forEach((list, d) => {
    const slot = $('dpad').children[d]
    slot.classList.toggle('on', list.includes(player.weapon))
    slot.classList.toggle('none', !list.some((k) => run.owned[k]))
    list.forEach((k, n) => {
      const name = slot.querySelectorAll('span')[n]
      name.style.display = run.owned[k] ? '' : 'none'
      name.textContent = run.guns[k].name
      name.classList.toggle('on', k === player.weapon)
    })
  })
}
let chipKey = ''
function updateHud(real: number) {
  const key = `${run.picks}|${run.evolved}|${run.mods.revive}`
  if (key !== chipKey) {
    chipKey = key
    $('chips').replaceChildren(...chipsOf())
  }
  $('dpad').hidden = input.device !== 'pad'
  $('weps').style.display = input.device === 'pad' ? 'none' : ''
  if (input.device === 'pad') updateDpad()
  updateBossHud()
  updateRoute()
  updateMateHud()
  const p = player
  const i = p.weapon
  const gap = 5 + (run.guns[i].spread * (p.aim > 0.6 ? 1 : 2.6) + p.bloom * 0.03) * 420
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
  const left = clockText(Math.ceil((bossT + (DIRECTOR.kingAt - 1 - bossN) * DIRECTOR.bossEvery) / pace))
  $('goal').textContent = inShop ? '' : rest ? (ready ? `준비 ${readyCount()}` : `떡볶이 포차가 열렸다. 건너뛰려면 ${input.device === 'pad' ? 'Back' : 'N'}`) : won && !endless ? '' : `웨이브 ${wave}, ${bossAlive() ? `${!endless && bossN >= DIRECTOR.kingAt ? '골목대장' : '두목'}을 쓰러뜨려라` : event ? `${EVENT_NAMES[event]}! 돈 두 배` : endless ? '무한 모드' : `골목대장까지 ${left}`}`
  $('cash').textContent = wonText(run.cash)
  $('map').style.display = $('cross').style.display = inShop ? 'none' : ''
  $('xpb').style.width = `${clamp(xp / xpNeed(level), 0, 1) * 100}%`
  $('ammo').innerHTML = `${p.mag[i]} <small>/ ${i ? run.reserve[i] : '∞'}</small>`
  const pad = input.device === 'pad'
  $('skill').textContent = `${SKILLS[charSel].name} ${p.skillT > 0 ? '사용 중' : p.skillCd > 0 ? Math.ceil(p.skillCd) : pad ? 'LB' : 'E'}`
  $('skill').className = p.skillT > 0 ? 'on' : p.skillCd > 0 ? 'wait' : ''
  $('nade').textContent = `수류탄 ${run.grenades}`
  $('ammo').classList.toggle('low', p.mag[i] <= magSize(i) * 0.25)
  ;[...$('weps').children].forEach((el, k) => {
    el.classList.toggle('on', k === i)
    ;(el as HTMLElement).hidden = !run.owned[k]
    el.textContent = `${k + 1} ${run.guns[k].name}`
  })
  $('scoren').textContent = score.toLocaleString()
  $('combo').textContent = combo > 1 ? `${combo} 콤보` : ''
  $('combo').style.opacity = String(clamp(comboT, 0.25, 1))
  $('wave').innerHTML = `레벨 ${level}<br><small>처치 ${kills}${run.quest ? `<br>의뢰: ${QUESTS.find((o) => o.kind === run.quest!.kind)!.name} ${run.quest.have}/${run.quest.need}` : ''}</small>`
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
  // 키보드로는 설정을 열지 않고도 몇 가지를 바로 바꾼다.
  if (state === 'play' || state === 'title' || state === 'pause') {
    if (input.res) setLook(retro.res + 1, retro.filter)
    if (input.filter) setLook(retro.res, retro.filter + 1)
    if (input.power) setPower((power + 1) % POWERS.length)
    if (input.shake) nextShake()
    if (state === 'play') {
      if (input.res || input.filter) message(input.res ? `해상도 ${RES[retro.res].name}` : `필터 ${FILTERS[retro.filter]}`)
      if (input.power) message(powerText())
      if (input.shake) message(`화면 흔들림 ${shakeNow() ? `${SHAKES[shakeNow()]}%` : '끔'}`)
    }
  }
  if (state !== 'play') input.roll = input.melee = false // 메뉴에서 누른 버튼이 구르기나 주먹으로 이어지지 않게 한다.
  if (state === 'lobby') updateLobby()
  else if (state === 'settings') updateSettings()
  else if (state === 'title' || state === 'over') {
    const n = net.role === 'guest' ? pace : input.weapon >= 0 && input.weapon < 3 ? input.weapon + 1 : clamp(pace + input.nav, 1, 3)
    if (n !== pace) {
      setPace(n)
      sfx.ui()
    }
    // 싸우던 중에 누른 키로 결과 화면이 바로 넘어가지 않게 한다.
    const ready = state === 'title' || performance.now() - overAt > 500
    if (state === 'title') turnMap(input.navY)
    if (input.confirm && ready) state === 'title' ? $('start').click() : again()
    else if (state === 'title' && (input.settings || (input.device === 'pad' && input.grenade))) openSettings()
    else if (state === 'title' && input.reload) toggleHelp()
    else if (state === 'title' && input.multi) openMulti()
    else if (state === 'over' && ready && input.grenade) changeChar()
    else if (state === 'over' && ready && input.reload && net.role !== 'guest') goEndless()
  } else if (state === 'select') {
    // 캐릭터 다섯 칸과 강화 다섯 칸을 세 칸씩 놓인 순서대로 오간다.
    const count = CHARS.length + PERKS.length
    let n = input.weapon >= 0 && input.weapon < CHARS.length ? input.weapon : (itemSel + input.nav + count) % count
    if (input.navY) n = n < 3 || n >= 5 ? n + input.navY * (n < 3 && input.navY > 0 ? 3 : n >= 8 || input.navY > 0 ? 3 : 2) : n + input.navY * (input.navY > 0 ? 2 : 3)
    n = clamp(n, 0, count - 1)
    if (n !== itemSel) {
      sfx.ui()
      if (n < CHARS.length) void pickChar(n)
      else selectItem(n)
    }
    if (input.confirm) itemSel < CHARS.length ? confirmChar() : buyPerk(itemSel - CHARS.length)
    else if (input.reload) turnMap(1)
    else if (input.pause) setState('title')
  } else if (state === 'pause') {
    if (input.navY) $('build').scrollBy(0, input.navY * 90)
    if (input.confirm || input.pause) setState('play')
    else if (input.settings || (input.device === 'pad' && input.reload)) openSettings()
    else if (input.grenade) quitRun()
  } else if (state === 'cards') {
    if (input.nav) {
      selectCard((cardSel + input.nav + 3) % 3)
      sfx.ui()
    }
    if (input.weapon >= 0 && input.weapon < 3) chooseCard(input.weapon)
    else if (input.confirm) chooseCard(cardSel)
  } else if (state === 'talk') updateTalk(real)
  else if (input.pause) setState('pause')

  // 같이 할 때는 메뉴를 보는 동안에도 세상이 멈추지 않는다.
  const view = state === 'settings' ? setFrom : state // 설정은 열기 전 화면 위에 뜬다.
  const busy = online() && (view === 'pause' || state === 'cards' || state === 'talk')
  if (busy) {
    blankInput()
    // 고르는 동안 지켜 주되, 카드를 열어 둔 채 버티지는 못하게 한다.
    if (state === 'cards' && (cardT += real) < 8) player.safeT = Math.max(player.safeT, 0.6)
  }
  if (state !== 'cards') cardT = 0
  const playing = state === 'play' || busy
  if (playing || (view !== 'pause' && view !== 'cards')) {
    const scale = fx.timeScale(real)
    const dt = online() ? real : real * scale // 화면을 느리게 하면 친구와 시간이 어긋난다.
    clock += dt
    if (playing) {
      refreshLive()
      if (inShop) input.fire = input.firePressed = input.aim = input.roll = input.melee = input.grenade = false
      updatePlayer(dt, real)
      if (online()) updateMates(dt)
      if (!inShop || net.role === 'host') {
        updateEnemies(dt)
        updateItems(dt)
        updateNades(dt)
        updateHazards(dt)
        updateDirector(dt)
      }
      if (!inShop) {
        updateSkills(dt)
        updateGems(dt)
      }
      if (rest && state === 'play') updateRest(real)
      comboT -= dt
      if (comboT <= 0) combo = 0
      if (online()) syncNet(real)
      if (winning()) updateWin(real)
      else if (!online() && player.dead && (deathT -= real) <= 0) gameOver()
    } else if (view === 'title' || view === 'select' || view === 'lobby') {
      rig.root.position.copy(player.pos)
      rig.root.rotation.y = Math.PI + 0.45
      rig.tail.rotation.y = Math.sin(clock * 2.4) * 0.4
      rig.torso.rotation.set(0, 0, 0)
      rig.head.rotation.set(0, 0, 0)
      motion = STILL
      // 고른 캐릭터는 춤을 추고, 아직 열지 않은 캐릭터는 고개를 젓는다.
      const act: ClipName | '' = view === 'title' ? '' : save.open[charSel] ? 'dance' : 'no'
      if (rig.full.name !== act) act ? rig.play(act, { loop: true, fade: 0.3 }) : rig.full.stop()
      rig.armR.rotation.set(1, 0, -0.12)
      rig.armL.rotation.set(1, 0, rig.cross)
      guns.forEach((g, i) => (g.visible = i === 1 && !act))
    } else if (state === 'over') motion = STILL
    if (state === 'talk') motion = STILL
    rig.root.visible = state !== 'talk'
    rig.sync(dt, motion)
    if (inShop) for (const n of npcs) n.rig.sync(dt, STILL)
    dawn = winning() ? Math.min(1, dawn + real * 0.3) : Math.max(0, dawn - real * 0.5)
    const fade = (v: number, on: boolean) => clamp(v + (on ? real : -real) * 0.8, 0, 1)
    dark = fade(dark, event === 'dark')
    mist = fade(mist, event === 'fog')
    updateLight()
    updateCamera(real)
    updateBars()
    fx.update(dt, real, camera)
    if (playing) updateHud(real)
  }
  updateTriggers()
  updateLamps(player.pos, real, 1 - dark)
  cartLight.intensity = (1 - dark * 0.8) * 45 + Math.sin(clock * 13) * 2
  cartLight.position.x = inShop ? ROOM.x : 0
  moon.target.position.set(player.pos.x, 0, player.pos.z)
  moon.position.set(player.pos.x + 9, 26, player.pos.z + 7)
}

newRun()
let last = performance.now()
function step(now: number) {
  tick(Math.min(0.05, (now - last) / 1000))
  last = now
}
renderer.setAnimationLoop((now) => {
  step(now)
  retro.render(scene, camera)
})
// 다른 탭을 보는 동안에는 화면 갱신이 멈춘다. 같이 하는 중이면 워커의 시계로 계산을 이어 간다.
const ticker = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 33)'], { type: 'text/javascript' })))
ticker.onmessage = () => document.hidden && online() && step(performance.now())

if (import.meta.env.DEV)
  Object.assign(window, {
    game: {
      tick, player, camera, fx, renderer, spawn, lose, getUp, win, addMate, takePose, updateMates, showShared, startGame, chooseCard, openSelect, pickChar,
      get rig() { return rig },
      get state() { return state },
      drop(kind: number) {
        const mesh = new THREE.Mesh(pickGeos[kind], pickMat)
        scene.add(mesh)
        pickups.push({ mesh, pos: player.pos.clone().add(V(1.2, 0, -1.6)), kind, life: 25 })
      },
      openCards, get cards() { return cardPicks.map((c) => c.name) }, set level(v: number) { level = v },
      setMap, openSettings, settings, prefs, get world() { return world }, get quakes() { return quakes }, get rains() { return rains }, get mapSel() { return mapSel },
      hurtPlayer, startRest, enterShop, openTalk, goodsMenu, setState, input, save, evolve, net, hurtActor, openMulti, get mates() { return mates }, get kills() { return kills }, get inRunState() { return { ready, elapsed, wave, rest, won } }, get event() { return event }, set eventT(v: number) { eventT = v }, get bossOrder() { return bossOrder }, set wave(v: number) { wave = v }, get rest() { return rest }, get inShop() { return inShop }, get npcs() { return npcs }, get wave() { return wave },
      get flames() { return flames }, get nades() { return nades },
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
