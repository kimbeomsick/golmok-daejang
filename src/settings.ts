// 설정 화면. 줄 하나가 설정 하나이고, 키보드, 마우스, 게임패드로 똑같이 고른다.

export interface Row {
  part: string
  name: string
  note: string
  value: () => string
  /** 있으면 0에서 1까지의 막대를 그린다. */
  fill?: () => number
  /** 왼쪽은 -1, 오른쪽은 +1 */
  step: (d: number) => void
  hidden?: () => boolean
  /** 값을 고르는 대신 누르는 줄 */
  press?: boolean
}

export class Settings {
  private sel = 0
  private lines: HTMLElement[]

  constructor(private rows: Row[], columns: HTMLElement[], private note: HTMLElement) {
    this.lines = rows.map((r, i) => {
      const line = document.createElement('div')
      line.className = r.press ? 'set press' : 'set'
      const name = Object.assign(document.createElement('span'), { textContent: r.name })
      const value = document.createElement('b')
      const arrow = (d: number) => {
        const b = Object.assign(document.createElement('button'), { textContent: d < 0 ? '◀' : '▶', tabIndex: -1 })
        b.setAttribute('aria-label', `${r.name} ${d < 0 ? '이전' : '다음'}`)
        b.onclick = (e) => {
          e.stopPropagation()
          b.blur()
          this.select(i)
          this.change(d)
        }
        return b
      }
      if (r.press) {
        line.append(name, value)
        line.onclick = () => this.change(1)
      } else line.append(name, arrow(-1), value, arrow(1))
      if (r.fill) line.append(document.createElement('i'))
      line.onmouseenter = () => this.select(i)
      return line
    })
    const parts = [...new Set(rows.map((r) => r.part))]
    parts.forEach((p, k) => {
      const box = document.createElement('section')
      box.append(Object.assign(document.createElement('h3'), { textContent: p }), ...this.lines.filter((_, i) => rows[i].part === p))
      columns[k < parts.length / 2 ? 0 : 1].append(box)
    })
    this.refresh()
  }
  select(i: number) {
    this.sel = i
    this.refresh()
  }
  move(d: number) {
    let i = this.sel
    do i = (i + d + this.rows.length) % this.rows.length
    while (this.rows[i].hidden?.())
    this.select(i)
  }
  change(d: number) {
    this.rows[this.sel].step(d)
    this.refresh()
  }
  /** 고른 줄이 누르는 줄인지 */
  get press() {
    return !!this.rows[this.sel].press
  }
  refresh() {
    this.rows.forEach((r, i) => {
      const line = this.lines[i]
      line.hidden = !!r.hidden?.()
      line.classList.toggle('sel', i === this.sel)
      line.querySelector('b')!.textContent = r.value()
      const bar = line.querySelector('i')
      if (bar) bar.style.setProperty('--v', `${r.fill!() * 100}%`)
    })
    for (const s of new Set(this.lines.map((l) => l.parentElement!))) s.hidden = [...s.querySelectorAll<HTMLElement>('.set')].every((l) => l.hidden)
    this.note.textContent = this.rows[this.sel].note
  }
}
