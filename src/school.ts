// 밤의 학교 맵. 본관, 운동장, 체육관, 급식실.
// 벽은 칸 한가운데에 얇게 세운다. 그래야 길찾기 격자에서 벽 칸이 막히고 양옆 칸은 넓게 쓸 수 있다.
import * as THREE from 'three'
import { box, cyl, toon, weld, type Piece } from './rig'
import { MID, N, addBox, buildCart, canvasTex, sign, type World } from './world'

type Kind = 'main' | 'room' | 'gym' | 'fence'
const WALL: Record<Kind, { h: number; top: number; low: number }> = {
  main: { h: 4.4, top: 0xd9cdb0, low: 0xa8543f },
  room: { h: 4.4, top: 0xe4dfcf, low: 0x7fae9c },
  gym: { h: 7, top: 0xc9d0d6, low: 0x3f6fa8 },
  fence: { h: 2.4, top: 0xb9b4a6, low: 0x8f8a7c },
}
const T = 0.3 // 벽 두께
const at = (c: number) => (c - MID) * 2

export function buildSchool({ group, floor, gas, lamps }: World) {
  let seed = 11
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const solid: Piece[] = []
  const glow: Piece[] = []
  const flat: Piece[] = []
  const add = (w: number, h: number, d: number, c: number, x: number, y: number, z: number, ry = 0) =>
    void solid.push({ g: box(w, h, d), c, p: [x, y, z], r: [0, ry, 0] })
  const lit = (w: number, h: number, d: number, c: number, x: number, y: number, z: number) => void glow.push({ g: box(w, h, d), c, p: [x, y, z] })
  const block = (x: number, z: number, w: number, d: number, h: number, nav = true) => addBox({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, h, nav })
  const ground = (c0: number, r0: number, c1: number, r1: number, c: number) =>
    flat.push({ g: box((c1 - c0) * 2, 0.02, (r1 - r0) * 2), c, p: [at((c0 + c1) / 2), 0.01, at((r0 + r1) / 2)] })
  const line = (w: number, d: number, x: number, z: number, c = 0xe8e4d8, ry = 0) => flat.push({ g: box(w, 0.012, d), c, p: [x, 0.028, z], r: [0, ry, 0] })
  const board = (text: string, bg: string, fg: string, w: number, h: number, x: number, y: number, z: number, ry: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), sign(text, bg, fg))
    m.position.set(x, y, z)
    m.rotation.y = ry
    group.add(m)
  }

  // ---------- 벽 ----------
  const walls = new Map<number, Kind>()
  const put = (c: number, r: number, k: Kind) => walls.set(r * N + c, k)
  const outline = (c0: number, r0: number, c1: number, r1: number, k: Kind) => {
    for (let c = c0; c <= c1; c++) [r0, r1].forEach((r) => put(c, r, k))
    for (let r = r0; r <= r1; r++) [c0, c1].forEach((c) => put(c, r, k))
  }
  const door = (...cells: [number, number][]) => cells.forEach(([c, r]) => walls.delete(r * N + c))
  const ROOMS = [5, 11, 25, 31] // 교실의 왼쪽 끝 칸. 교실은 가로 5칸, 세로 4칸이다.
  outline(1, 1, 39, 39, 'fence')
  outline(4, 4, 36, 12, 'main')
  for (const c0 of ROOMS) for (let c = c0; c < c0 + 5; c++) put(c, 9, 'room')
  for (const c of [10, 16, 24, 30]) for (let r = 5; r <= 9; r++) put(c, r, 'room')
  for (const c0 of ROOMS) door([c0, 9], [c0 + 4, 9]) // 앞문과 뒷문. 교실이 막다른 길이 되지 않는다.
  door([19, 12], [20, 12], [21, 12], [19, 4], [20, 4], [21, 4], [7, 12], [33, 12], [4, 10], [4, 11], [36, 10], [36, 11])
  outline(4, 25, 14, 36, 'gym')
  door([9, 25], [10, 25], [14, 30], [14, 31], [8, 36], [4, 31])
  outline(26, 28, 36, 36, 'main')
  door([30, 28], [31, 28], [26, 32], [33, 36], [36, 31])

  floor.fill(1)
  for (const i of walls.keys()) floor[i] = 0
  for (let i = 0; i < N; i++) floor[i] = floor[(N - 1) * N + i] = floor[i * N] = floor[i * N + N - 1] = 0
  const has = (c: number, r: number) => walls.has(r * N + c)
  /** 이어진 벽 칸을 긴 벽 하나로 세운다. 문 옆에서는 문틀까지 벽을 늘린다. */
  const raise = (c: number, r: number, n: number, across: boolean, k: Kind) => {
    const w = WALL[k]
    const end = (i: number, d: number) => {
      const [cc, rr] = across ? [c + i, r] : [c, r + i]
      const corner = across ? has(cc, rr - 1) || has(cc, rr + 1) : has(cc - 1, rr) || has(cc + 1, rr)
      return at(across ? cc : rr) + d * (corner ? T / 2 : 1)
    }
    const [a, b] = [end(0, -1), end(n - 1, 1)]
    const [len, mid, side] = [b - a, (a + b) / 2, at(across ? r : c)]
    const slab = (h: number, thick: number, color: number, y: number) => (across ? add(len, h, thick, color, mid, y, side) : add(thick, h, len, color, side, y, mid))
    slab(w.h, T, w.top, w.h / 2)
    slab(1.1, T + 0.04, w.low, 0.55)
    if (k === 'fence') slab(0.14, T + 0.14, 0xd8d3c4, w.h)
    across ? block(mid, side, len, T, w.h) : block(side, mid, T, len, w.h)
  }
  for (const across of [true, false])
    for (let q = 0; q < N; q++)
      for (let p = 0; p < N; p++) {
        const cell = (i: number) => (across ? walls.get(q * N + i) : walls.get(i * N + q))
        const k = cell(p)
        if (!k) continue
        let n = 1
        while (p + n < N && cell(p + n) === k) n++
        if (n > 1) across ? raise(p, q, n, true, k) : raise(q, p, n, false, k)
        p += n - 1
      }

  // ---------- 바닥 ----------
  const sand = canvasTex(256, 256, (c) => {
    c.fillStyle = '#8b7a5e'
    c.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 3200; i++) {
      c.fillStyle = `rgba(${rnd() < 0.5 ? '52,42,30' : '200,184,150'},${rnd() * 0.2})`
      c.fillRect(rnd() * 256, rnd() * 256, 2, 2)
    }
  }, true)
  sand.repeat.set(24, 24)
  const land = new THREE.Mesh(new THREE.PlaneGeometry(130, 130), new THREE.MeshLambertMaterial({ map: sand }))
  land.rotation.x = -Math.PI / 2
  land.receiveShadow = true
  group.add(land)
  ground(1, 1, 39, 4, 0x6f7075)
  ground(1, 4, 4, 13, 0x6f7075)
  ground(36, 4, 39, 13, 0x6f7075)
  ground(4, 12, 36, 13.4, 0x85837e)
  ground(4, 9, 36, 12, 0x86958c) // 복도
  ground(16, 4, 24, 9, 0x86958c)
  for (const c of ROOMS) ground(c - 1, 4, c + 5, 9, 0x94693f)
  ground(4, 25, 14, 36, 0xb27c42)
  ground(26, 28, 36, 36, 0x8d959c)
  ground(18, 25, 22, 39, 0x85837e) // 교문으로 가는 길
  // 교실과 체육관의 마룻널
  for (const c of ROOMS) for (let i = 0; i < 9; i++) line(11.6, 0.03, at(c + 2), at(4.5 + i / 2), 0x6f4c2a)
  for (let i = 1; i < 21; i++) line(0.03, 21.6, at(4) + i, at(30.5), 0x94632f)

  // ---------- 본관 ----------
  const pane = (x: number, y: number, z: number, thick: number, on: boolean, across = true) => {
    const [w, d] = across ? [1.62, thick] : [thick, 1.62]
    const [gw, gd] = across ? [1.44, thick + 0.04] : [thick + 0.04, 1.44]
    add(w, 1.5, d, 0xe8e6de, x, y, z)
    on ? lit(gw, 1.32, gd, 0xf4e7ae, x, y, z) : add(gw, 1.32, gd, 0x223242, x, y, z)
    across ? add(0.06, 1.32, thick + 0.07, 0xe8e6de, x, y, z) : add(thick + 0.07, 1.32, 0.06, 0xe8e6de, x, y, z)
  }
  for (const [i, k] of walls) {
    const c = i % N
    const r = Math.floor(i / N)
    if (k === 'fence' || k === 'gym') continue
    const across = has(c - 1, r) || has(c + 1, r)
    if (across === (has(c, r - 1) || has(c, r + 1))) continue // 모서리
    if (k === 'room' && !across) continue // 교실 사이의 벽에는 칠판이 붙는다.
    pane(at(c), 2.2, at(r), T + 0.03, rnd() < 0.3, across)
  }
  const [bx, bz] = [at(20), at(8)]
  add(64.6, 7.2, 16.6, 0xd9cdb0, bx, 8, bz) // 2층과 3층
  for (const y of [4.5, 8, 11.6]) add(65, 0.34, 17, 0xb9ad92, bx, y, bz)
  for (let c = 4; c <= 36; c++)
    for (const y of [6.3, 9.9]) for (const s of [-1, 1]) if (c < 18 || c > 22 || s < 0) pane(at(c), y, bz + s * 8.3, 0.1, rnd() < 0.12)
  add(9.4, 10.2, 1, 0xa8543f, 0, 9.5, bz + 8.6) // 현관 위의 탑
  add(9.8, 0.4, 1.6, 0x7d3a2b, 0, 14.7, bz + 8.6)
  add(8.4, 0.24, 3, 0xb9ad92, 0, 4.3, bz + 9.9) // 현관 지붕
  for (const x of [-3.8, 3.8]) {
    add(0.34, 4.3, 0.34, 0xd9cdb0, x, 2.15, bz + 11)
    block(x, bz + 11, 0.34, 0.34, 4.3, false)
  }
  glow.push({ g: cyl(1.35, 1.35, 0.16, 24), c: 0xfff6d8, p: [0, 12.4, bz + 9.16], r: [Math.PI / 2, 0, 0] })
  add(0.12, 0.95, 0.06, 0x1c1c22, 0, 12.8, bz + 9.28) // 열두 시에서 멈춘 시계
  add(0.14, 0.7, 0.06, 0x1c1c22, 0.05, 12.7, bz + 9.28)
  board('골목고등학교', '#7d2b20', '#ffe9b8', 6.4, 1.3, 0, 9.4, bz + 9.13, 0)
  board('밤에는 들어오지 마시오', '#fff3d0', '#a01c1c', 3.6, 0.5, 0, 4.32, bz + 11.42, 0)

  // 교실
  const chalk = ['떠든 사람: 좀비', '오늘 급식: 뇌', '야간 자율 학습', '내일 시험 없음']
  ROOMS.forEach((c0, n) => {
    const wall = at(c0 - 1) + T / 2
    const z = at(6.5)
    add(0.08, 1.7, 5.4, 0x8a6a3e, wall + 0.05, 2.1, z)
    board(chalk[n], '#23513d', '#eef5e6', 5.1, 1.4, wall + 0.1, 2.1, z, Math.PI / 2)
    for (const c of [c0 + 1, c0 + 3])
      for (const r of [6, 7]) {
        for (const s of [-0.38, 0.38]) {
          const [x, zz] = [at(c), at(r) + s]
          add(0.5, 0.05, 0.66, 0xc79a5c, x, 0.74, zz)
          add(0.44, 0.14, 0.56, 0x8d8f98, x, 0.64, zz)
          for (const a of [-0.2, 0.2]) add(0.04, 0.72, 0.5, 0x5c616c, x + a, 0.36, zz)
          add(0.4, 0.05, 0.42, 0xb98848, x + 0.55, 0.45, zz) // 의자
          add(0.05, 0.42, 0.42, 0xb98848, x + 0.74, 0.7, zz)
          for (const a of [-0.16, 0.16]) add(0.04, 0.45, 0.36, 0x5c616c, x + 0.55 + a, 0.22, zz)
        }
        block(at(c) + 0.2, at(r), 1.2, 1.44, 0.76)
      }
    for (const c of [c0, c0 + 4]) for (const s of [-1, 1]) board(`${n + 1}반`, '#ffffff', '#1f3f6e', 0.8, 0.3, at(c), 3.1, at(9) + s * 0.02, s > 0 ? 0 : Math.PI)
    for (const c of [c0 + 1, c0 + 3]) lit(1.6, 0.08, 0.3, 0xf4fbe6, at(c), 4.32, z)
    lamps.push(new THREE.Vector3(at(c0 + 2), 3.7, z))
  })
  // 문 위의 벽
  for (const [i, k] of [[9, 'room'], [12, 'main'], [4, 'main']] as const)
    for (let c = 5; c < 36; c++) if (!has(c, i) && (i !== 9 || c < 17 || c > 23)) add(2.02, 1.7, T, WALL[k].top, at(c), 3.55, at(i))
  for (const c of [4, 36]) add(T, 1.7, 4.02, WALL.main.top, at(c), 3.55, at(10.5))
  for (let x = -28; x <= 28; x += 7) lit(1.8, 0.08, 0.28, 0xf4fbe6, x, 4.32, at(10.5))
  for (const x of [-28, -14, 0, 14, 28]) lamps.push(new THREE.Vector3(x, 3.7, at(10.5)))
  // 현관의 신발장과 게시판
  for (const s of [-1, 1]) {
    const x = s * 7.45
    add(0.5, 1.5, 5, 0x9c7a4c, x, 0.75, at(6.8))
    for (let i = 0; i < 9; i++) for (const y of [0.35, 0.8, 1.25]) add(0.06, 0.34, 0.44, i % 3 === (y > 1 ? 1 : 0) ? 0x33291c : 0xc9a878, x - s * 0.24, y, at(6.8) - 2.2 + i * 0.55)
    block(x, at(6.8), 0.5, 5, 1.5, false)
    board(s > 0 ? '복도에서 뛰지 마시오' : '분실물: 왼팔 한 개', '#e8d9a8', '#5a2a1a', 2.8, 0.7, x + s * 0.24, 2.4, at(6.8), -s * Math.PI / 2)
  }

  // ---------- 운동장 ----------
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2
    for (const [rx, rz] of [[23, 11.4], [20.4, 9.2]]) {
      const [x, z] = [Math.cos(a) * rx, Math.sin(a) * rz - 1]
      line(0.1, (Math.PI * 2 * Math.hypot(Math.sin(a) * rx, Math.cos(a) * rz)) / 72, x, z, 0xe8e4d8, Math.atan2(-Math.sin(a) * rx, Math.cos(a) * rz))
    }
  }
  for (const s of [-1, 1]) {
    // 축구 골대
    const x = s * 17.5
    for (const z of [-3, 1]) {
      add(0.12, 2.1, 0.12, 0xf2f2f2, x, 1.05, z)
      add(0.07, 2.4, 0.07, 0xc9ccd2, x + s * 0.55, 1, z, 0)
      block(x, z, 0.2, 0.2, 2.1, false)
    }
    add(0.12, 0.12, 4.12, 0xf2f2f2, x, 2.1, -1)
    for (let i = 1; i < 9; i++) add(0.025, 2.1, 0.025, 0xc9ccd2, x + s * 0.55, 1.05, -3 + i * 0.44)
    for (const y of [0.5, 1, 1.5, 2]) add(0.025, 0.025, 4, 0xc9ccd2, x + s * 0.55, y, -1)
  }
  // 조회대와 깃대
  add(5.4, 0.9, 1.6, 0xb9b4a6, at(12), 0.45, at(14))
  add(5.8, 0.14, 2.2, 0x3f6fa8, at(12), 3.3, at(14))
  for (const x of [-2.5, 2.5]) add(0.12, 2.4, 0.12, 0xd8dbe0, at(12) + x, 2.1, at(14) - 0.6)
  add(0.6, 1, 0.45, 0x8a5a34, at(12), 1.4, at(14) + 0.3)
  block(at(12), at(14), 5.4, 1.6, 0.9)
  for (const [i, x] of [-1.4, 0, 1.4].entries()) {
    solid.push({ g: cyl(0.05, 0.07, 9, 7), c: 0xd8dbe0, p: [at(28) + x, 4.5, at(14)] })
    add(1.1, 0.7, 0.04, [0x2f8f5a, 0xf2f2f2, 0xe0b92e][i], at(28) + x + 0.6, 8.4, at(14))
    block(at(28) + x, at(14), 0.2, 0.2, 9, false)
  }
  // 노란 통학 버스
  const [ux, uz] = [-27.5, -3]
  add(2.3, 1.5, 7.4, 0xf0b62a, ux, 1.25, uz)
  add(2.24, 0.95, 7, 0x1c2836, ux, 2.35, uz)
  add(2.3, 0.2, 7.4, 0xf0b62a, ux, 2.9, uz)
  for (let i = 0; i < 6; i++) add(2.3, 0.95, 0.14, 0xf0b62a, ux, 2.35, uz - 3.5 + i * 1.4)
  add(2.34, 0.16, 7.42, 0x1c1c22, ux, 1.1, uz)
  for (const x of [-1.05, 1.05]) for (const z of [-2.4, 2.3]) solid.push({ g: cyl(0.48, 0.48, 0.3, 12), c: 0x16161a, p: [ux + x, 0.48, uz + z], r: [0, 0, Math.PI / 2] })
  for (const x of [-0.75, 0.75]) lit(0.34, 0.24, 0.06, 0xffe9b0, ux + x, 0.85, uz + 3.72)
  board('골목고 통학 버스', '#f0b62a', '#1c1c22', 3.4, 0.5, ux + 1.17, 1.5, uz, Math.PI / 2)
  block(ux, uz, 2.3, 7.4, 3)
  // 미끄럼틀과 정글짐
  const [sx, sz] = [at(33), at(17)]
  add(1.5, 0.12, 1.5, 0x3f8fd0, sx, 1.7, sz - 1.6)
  for (const x of [-0.7, 0.7]) for (const z of [-2.3, -0.9]) add(0.1, 2.5, 0.1, 0xe0402a, sx + x, 1.25, sz + z)
  solid.push({ g: box(0.9, 0.08, 3.6), c: 0xf0c22e, p: [sx, 0.9, sz + 0.7], r: [0.48, 0, 0] })
  for (const x of [-0.5, 0.5]) solid.push({ g: box(0.08, 0.3, 3.6), c: 0xe0402a, p: [sx + x, 1, sz + 0.7], r: [0.48, 0, 0] })
  for (let i = 0; i < 5; i++) add(0.8, 0.06, 0.06, 0xd8dbe0, sx, 0.3 + i * 0.32, sz - 2.4)
  block(sx, sz - 0.2, 1.5, 4.6, 1.7)
  const [jx, jz] = [at(33), at(22)]
  for (let a = 0; a < 4; a++)
    for (let b = 0; b < 4; b++) {
      const c = [0xe0402a, 0x3f8fd0, 0xf0c22e][(a + b) % 3]
      add(0.07, 2.4, 0.07, c, jx - 1.2 + a * 0.8, 1.2, jz - 1.2 + b * 0.8)
      add(2.4, 0.06, 0.06, c, jx, (a + 1) * 0.6, jz - 1.2 + b * 0.8)
      add(0.06, 0.06, 2.4, c, jx - 1.2 + b * 0.8, (a + 1) * 0.6, jz)
    }
  block(jx, jz, 2.5, 2.5, 2.4)
  // 나무
  for (const [c, r] of [[9, 15], [24, 15], [30, 14], [37, 15], [37, 19], [37, 25], [28, 25], [3, 15], [3, 23], [17, 27], [23, 27], [17, 31], [23, 31], [17, 35], [23, 35]]) {
    const [x, z] = [at(c), at(r)]
    const k = 0.9 + rnd() * 0.35
    solid.push({ g: cyl(0.16, 0.26, 2.4 * k, 7), c: 0x5a4230, p: [x, 1.2 * k, z] })
    for (const [dx, y, dz, s] of [[0, 3.3, 0, 1.35], [0.7, 2.8, 0.3, 0.9], [-0.6, 2.9, -0.4, 1]])
      solid.push({ g: new THREE.IcosahedronGeometry(s * k, 1), c: rnd() < 0.5 ? 0x2f5a3c : 0x3a6a42, p: [x + dx, y * k, z + dz], r: [0, rnd() * 6, 0] })
    add(1.3, 0.16, 1.3, 0x9c9789, x, 0.08, z)
    block(x, z, 0.5, 0.5, 3)
  }
  // 화단
  for (const [a, b] of [[-31, -27.5], [-24.5, -4.6], [4.6, 24.5], [27.5, 31]]) {
    add(b - a, 0.3, 0.6, 0x9c5a48, (a + b) / 2, 0.15, at(12) + 0.55)
    for (let x = a + 0.3; x < b - 0.2; x += 0.55) solid.push({ g: new THREE.IcosahedronGeometry(0.24, 0), c: [0x3a6a42, 0x4a7a3f, 0xd8506a, 0xe8c23a][Math.floor(rnd() * 4)], p: [x, 0.4, at(12) + 0.55] })
    block((a + b) / 2, at(12) + 0.55, b - a, 0.6, 0.3, false)
  }

  // ---------- 체육관 ----------
  const [gx, gz] = [at(9), at(30.5)]
  add(20.8, 0.3, 22.8, 0x4a6a8c, gx, 7.1, gz)
  solid.push({ g: cyl(10.6, 10.6, 23, 20).scale(1, 1, 0.22), c: 0x3f5f86, p: [gx, 7.1, gz], r: [Math.PI / 2, 0, 0] })
  for (const z of [gz - 5, gz + 5]) for (const x of [gx - 5, gx + 5]) {
    lit(1.2, 0.1, 1.2, 0xf4fbe6, x, 6.9, z)
    lamps.push(new THREE.Vector3(x, 5.2, z))
  }
  for (const [c, r, w, d] of [[9.5, 25, 4.02, T], [8, 36, 2.02, T], [14, 30.5, T, 4.02], [4, 31, T, 2.02]]) add(w, 4.3, d, WALL.gym.top, at(c), 4.85, at(r))
  board('체육관', '#1f3f6e', '#ffffff', 3.4, 0.9, at(9.5), 4.2, at(25) - 0.17, Math.PI)
  board('체육관', '#1f3f6e', '#ffffff', 3.4, 0.9, at(14) + 0.17, 4.2, at(30.5), Math.PI / 2)
  line(0.08, 17, gx - 7, gz, 0xffffff)
  line(0.08, 17, gx + 7, gz, 0xffffff)
  for (const s of [-1, 0, 1]) line(14, 0.08, gx, gz + s * 8.5, 0xffffff)
  for (let i = 0; i < 24; i++) line(0.08, 0.5, gx + Math.cos((i / 24) * 6.283) * 1.8, gz + Math.sin((i / 24) * 6.283) * 1.8, 0xffffff, -(i / 24) * 6.283)
  for (const s of [-1, 1]) {
    const z = gz + s * 10.7
    add(1.8, 1.2, 0.08, 0xf4f4f4, gx - 2, 3.6, z - s * 0.5)
    add(0.7, 0.5, 0.02, 0xe0402a, gx - 2, 3.4, z - s * 0.55)
    add(0.14, 0.14, 0.6, 0x5c616c, gx - 2, 3.6, z - s * 0.2)
    solid.push({ g: new THREE.TorusGeometry(0.28, 0.03, 5, 12), c: 0xe0602a, p: [gx - 2, 3.1, z - s * 0.85], r: [Math.PI / 2, 0, 0] })
  }
  // 뜀틀과 매트 더미
  for (const [c, r, w, d, h, color] of [[6, 28, 1.3, 1, 1.1, 0xd8c08a], [12, 34, 1.6, 1.4, 0.6, 0x3f6fa8], [6, 34, 1.6, 1.4, 0.8, 0x3f8f63], [12, 28, 1.4, 1.2, 0.9, 0xc8443a]]) {
    add(w, h, d, color, at(c), h / 2, at(r))
    add(w + 0.06, 0.1, d + 0.06, 0xf2ecd8, at(c), h, at(r))
    add(w + 0.02, 0.05, d + 0.02, 0x2a2a30, at(c), h * 0.5, at(r))
    block(at(c), at(r), w, d, h)
  }

  // ---------- 급식실 ----------
  const [kx, kz] = [at(31), at(32)]
  add(20.8, 0.4, 16.8, 0x3f8f63, kx, 4.64, kz)
  add(20, 0.06, 16, 0xcfc9b8, kx, 4.41, kz)
  for (const x of [28.5, 33.5]) {
    lit(2.4, 0.08, 0.3, 0xf4fbe6, at(x), 4.36, kz)
    lamps.push(new THREE.Vector3(at(x), 3.7, kz))
  }
  for (const [c, r, w, d] of [[30.5, 28, 4.02, T], [33, 36, 2.02, T], [26, 32, T, 2.02], [36, 31, T, 2.02]]) add(w, 1.7, d, WALL.main.top, at(c), 3.55, at(r))
  board('급식실', '#2f7a4a', '#ffffff', 3, 0.8, at(30.5), 3.5, at(28) - 0.17, Math.PI)
  board('급식실', '#2f7a4a', '#ffffff', 1.8, 0.6, at(26) - 0.17, 3.5, at(32), -Math.PI / 2)
  for (const c of [29, 33])
    for (const r of [30, 32, 34]) {
      const [x, z] = [at(c), at(r)]
      add(5, 0.07, 0.8, 0xe8e2d0, x, 0.74, z)
      for (const a of [-2.2, 2.2]) add(0.08, 0.72, 0.6, 0x8d929c, x + a, 0.36, z)
      for (const s of [-0.62, 0.62]) add(5, 0.06, 0.3, 0x4f8fc0, x, 0.42, z + s)
      for (let i = 0; i < 4; i++) if (rnd() < 0.6) add(0.4, 0.04, 0.3, 0xc9ced6, x - 1.8 + i * 1.2, 0.8, z + (rnd() - 0.5) * 0.3, rnd())
      block(x, z, 5, 1.4, 0.78)
    }

  // ---------- 가로등, 교문, 담장 밖 ----------
  for (const [x, z] of [[-13, -10.6], [13.6, -10.6], [-12, 8], [12, 8], [28, -1], [-33.5, 4], [-3.4, 14], [3.4, 22], [-3.4, 32], [34.5, 14], [-34.5, 34], [34.5, 34.6], [-34.5, -35], [34.5, -35], [0, -35]]) {
    solid.push({ g: cyl(0.08, 0.12, 5.2, 7), c: 0x4c5560, p: [x, 2.6, z] })
    lit(0.6, 0.16, 0.6, 0xf4fbe6, x, 5.2, z)
    add(0.7, 0.08, 0.7, 0x3a424c, x, 5.32, z)
    block(x, z, 0.24, 0.24, 5.2, false)
    lamps.push(new THREE.Vector3(x, 4.8, z))
  }
  const gate = at(39)
  for (const x of [-3.2, 3.2]) add(0.8, 3.1, 0.8, 0xa8543f, x, 1.55, gate)
  for (let x = -2.6; x < 2.7; x += 0.4) add(0.07, 2.7, 0.4, 0x2c3440, x, 1.35, gate)
  board('골목고등학교 정문', '#7d2b20', '#ffe9b8', 3.4, 0.6, 0, 2.95, gate - 0.24, Math.PI)
  for (let i = 0; i < 14; i++) {
    const s = -46 + i * 7
    for (const [x, z] of [[s, -48], [s, 48], [-48, s], [48, s]]) {
      const h = 9 + Math.floor(rnd() * 5) * 2.6
      const across = Math.abs(z) === 48
      add(across ? 6.4 : 4, h, across ? 4 : 6.4, 0x2a3346, x, h / 2, z)
      for (let y = 5; y < h - 1; y += 2.6)
        for (const o of [-2, 0, 2]) if (rnd() < 0.3) lit(across ? 1 : 0.1, 1, across ? 0.1 : 1, 0xc9a860, x + (across ? o : -Math.sign(x) * 2.02), y, z + (across ? -Math.sign(z) * 2.02 : o))
    }
  }
  gas.push([-33.4, -20.4], [33.4, -20.4], [-6.6, -30.4], [6.6, -30.4], [-15.2, -14.6], [15.2, -14.6], [-11.2, 16], [11.2, 16.6], [-31, 21], [-13, 12.4], [31, 17.2], [13.2, 30.8], [-24.6, 3], [24.4, 8.4], [-10.8, 24.8], [30.6, 9.6], [-36.6, -6], [36.6, 4])

  buildCart(group, solid, glow, add)
  for (const s of [-1, 1]) {
    line(13, 0.1, 0, s * 6.5, 0xd8b23a)
    line(0.1, 13, s * 6.5, 0, 0xd8b23a)
  }
  const body = new THREE.Mesh(weld(solid), toon())
  body.castShadow = body.receiveShadow = true
  const paint = new THREE.Mesh(weld(flat), new THREE.MeshLambertMaterial({ vertexColors: true }))
  paint.receiveShadow = true
  group.add(body, paint, new THREE.Mesh(weld(glow), new THREE.MeshBasicMaterial({ vertexColors: true })))
}
