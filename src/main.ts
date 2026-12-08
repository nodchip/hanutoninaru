import { GameAudio } from './audio'
import { Board, dotRadius } from './board'
import { dispatch } from './dispatch'
import { lightTime } from './feedback'
import { HEIGHT, inCircle, Puzzle, WIDTH } from './puzzle'
import { dutyTotals, emptySave, loadSaveData, recordStageClear, rememberAttempt, storeSaveData } from './save'
import { dutyStages, stages as protectedStages, stagesFor } from './stages'
import './style.css'

const app = document.querySelector<HTMLElement>('#app')!
const audio = new GameAudio()
let board: Board | undefined
let clearTimer: number | undefined
let quoteObserver: ResizeObserver | undefined
let revealTimers: number[] = []
const storage = (() => {
  try { return window.localStorage } catch { return undefined }
})()
let save = loadSaveData(storage)
audio.muted = save.muted === true
const firstTitle = 'はぬとになる'
const secondTitle = '人は死ぬと電柱になる'
const terminalTitle = '<span>人は死ぬと</span><wbr><span>電柱になる</span>'

const get = <T extends HTMLElement>(id: string) => app.querySelector<T>(`#${id}`)!
const number = (value: number) => String(value).padStart(2, '0')

function clearScreen() {
  board?.destroy()
  board = undefined
  quoteObserver?.disconnect()
  quoteObserver = undefined
  window.clearTimeout(clearTimer)
  revealTimers.forEach(timer => window.clearTimeout(timer))
  revealTimers = []
  audio.quiet()
  window.scrollTo(0, 0)
}

function bindMute() {
  const mute = get<HTMLButtonElement>('mute')
  const refresh = () => {
    mute.textContent = audio.muted ? '音なし' : '音あり'
    mute.setAttribute('aria-pressed', String(!audio.muted))
  }
  mute.onclick = () => {
    audio.toggleMute()
    if (audio.muted) save.muted = true
    else delete save.muted
    storeSaveData(storage, save)
    refresh()
  }
  refresh()
}

function theme(dark: boolean) {
  document.body.classList.toggle('terminal', dark)
  document.title = dark ? secondTitle : firstTitle
}

function startStage(index: number, selectedIds?: readonly number[]) {
  audio.unlock()
  playStage(index, selectedIds)
}

function stagePicker(terminal: boolean) {
  const records = save.records[save.activeLoop]
  return `
    <dialog id="stages" aria-labelledby="stages-heading">
      <div class="dialog-heading"><h2 id="stages-heading">${terminal ? '区画を選ぶ' : 'ステージ選択'}</h2><button id="close-stages">戻る</button></div>
      <div class="stage-grid">${stagesFor(save.activeLoop).map(stage => `
        <button class="stage-card" data-stage="${stage.id}">
          <small>${terminal ? '区画' : 'STAGE'} ${number(stage.id)} · ${records[stage.id]
            ? (terminal ? '給電済み' : 'クリア') : (terminal ? '未処理' : '未クリア')}</small>
          <strong>${terminal ? dispatch[stage.id - 1].district : stage.title}</strong>
          <span>${terminal ? '記録' : 'ベスト'} ${records[stage.id]?.bestClicks ?? '—'} ／ ${terminal ? '最少' : '最短'} ${stage.optimalClicks}</span>
        </button>`).join('')}</div>
    </dialog>`
}

function bindStagePicker() {
  const dialog = get<HTMLDialogElement>('stages')
  get('stage-select').onclick = () => dialog.showModal()
  get('close-stages').onclick = () => dialog.close()
  dialog.querySelectorAll<HTMLButtonElement>('[data-stage]').forEach(button => {
    button.onclick = () => { dialog.close(); startStage(Number(button.dataset.stage) - 1) }
  })
}

function titleScreen() {
  clearScreen()
  audio.terminal(false)
  const terminal = save.activeLoop === 2
  theme(terminal)
  const stages = stagesFor(save.activeLoop)
  const records = save.records[save.activeLoop]
  const attempt = save.attempts?.[save.activeLoop]
  const next = stages.findIndex(stage => !records[stage.id])
  const pendingReveal = !save.loop2Unlocked && Boolean(records[protectedStages.length])
  const hasReport = terminal && Boolean(records[dutyStages.length])
  const startLabel = attempt ? `${terminal ? '区画' : 'ステージ'} ${number(attempt.stageId)} の続き`
    : pendingReveal ? 'つづきから'
    : next < 0 ? (terminal ? '最初から当直する' : 'はじめから')
      : Object.keys(records).length ? 'つづきから' : (terminal ? '当直に入る' : 'あそぶ')
  app.innerHTML = `
    <section class="title-screen">
      <header class="topbar"><span class="brand-mark" aria-hidden="true">${terminal ? '▦' : '✳'}</span><button id="mute" class="quiet"></button></header>
      <div class="title-layout">
        <div class="title-copy">
          <h1 aria-label="${terminal ? secondTitle : firstTitle}">${terminal ? terminalTitle : '<span class="protected-title">はぬとになる</span>'}</h1>
          <p class="title-description">${terminal ? '配電局　夜間当直' : '点をつないで、光を広げる。'}</p>
          ${save.loop2Unlocked ? `<div class="loop-switch" role="group" aria-label="端末の表示">
            <button id="loop1" aria-pressed="${!terminal}">保護表示</button>
            <button id="loop2" aria-pressed="${terminal}">夜間当直</button>
          </div>` : ''}
          <div class="title-actions">
            <button id="start" class="primary">${startLabel} <span aria-hidden="true">↗</span></button>
            <button id="stage-select">${terminal ? '区画を選ぶ' : 'ステージ選択'}</button>
            ${hasReport ? '<button id="duty-report">当直報告を見る</button>' : ''}
          </div>
        </div>
        <div class="title-art" aria-hidden="true">
          <span class="orbit orbit-a"></span><span class="orbit orbit-b"></span><span class="orbit orbit-c"></span>
          <span class="art-wire"></span><i></i><i></i><i></i><i></i><i></i>
        </div>
      </div>
      ${save.loop2Unlocked ? `
        <footer class="title-footer"><button id="reset-records" class="quiet">プレイ記録を消す</button></footer>
        <dialog id="reset-dialog" aria-labelledby="reset-heading" aria-describedby="reset-warning">
          <h2 id="reset-heading">プレイ記録を消しますか？</h2>
          <p id="reset-warning">このブラウザのプレイ記録がすべて消えます。<br>タイトルは初回の表示に戻ります。</p>
          <p id="reset-error" role="alert" hidden>記録を消せませんでした。</p>
          <form method="dialog" class="reset-actions">
            <button autofocus>戻る</button>
            <button id="confirm-reset" type="button">記録を消す</button>
          </form>
        </dialog>` : ''}
      ${stagePicker(terminal)}
    </section>`
  get('start').onclick = () => {
    if (attempt) startStage(attempt.stageId - 1, attempt.selectedIds)
    else if (pendingReveal) reveal()
    else startStage(next < 0 ? 0 : next)
  }
  if (hasReport) get('duty-report').onclick = ending
  if (save.loop2Unlocked) {
    const dialog = get<HTMLDialogElement>('reset-dialog')
    get('reset-records').onclick = () => {
      get('reset-error').hidden = true
      dialog.showModal()
    }
    get('confirm-reset').onclick = () => {
      const clean = emptySave()
      if (save.muted) clean.muted = true
      if (!storeSaveData(storage, clean)) {
        get('reset-error').hidden = false
        return
      }
      save = clean
      dialog.close()
      titleScreen()
      get('start').focus({ preventScroll: true })
    }
    for (const loop of [1, 2] as const) {
      const id = `loop${loop}`
      get(id).onclick = () => {
        if (loop === save.activeLoop) return
        save.activeLoop = loop
        storeSaveData(storage, save)
        titleScreen()
        get(id).focus()
      }
    }
  }
  bindStagePicker()
  bindMute()
}

function playStage(index: number, selectedIds: readonly number[] = []) {
  const enteredByKeys = document.activeElement?.matches(':focus-visible')
  clearScreen()
  const loop = save.activeLoop
  const terminal = loop === 2
  const stages = stagesFor(loop)
  theme(terminal)
  audio.terminal(terminal)
  const stage = stages[index]
  const { district, note, people } = dispatch[index]
  const subtitle = terminal ? note : stage.hint
  const puzzle = new Puzzle(stage)
  selectedIds.forEach(id => puzzle.select(id))
  const result = `
          <section id="clear" class="clear" hidden aria-labelledby="clear-heading">
            <div class="result-card">
              <h2 id="clear-heading" tabindex="-1">${terminal ? '給電完了' : 'クリア'}</h2><p id="score"></p>
              <p id="record"></p>
              <div class="result-actions">
                <button id="advance" class="primary">${index + 1 < stages.length
                  ? (terminal ? '次の区画へ' : 'つぎへ') : (terminal ? '当直を終える' : 'つづきを見る')}</button>
                <button id="retry">${terminal ? 'やり直す' : 'もういちど'}</button>
              </div>
            </div>
          </section>`
  app.innerHTML = `
    <section class="game">
      <header class="topbar">
        <button id="home" class="quiet" aria-label="タイトルへ"><span class="brand-mark" aria-hidden="true">${terminal ? '▦' : '✳'}</span> ${terminal ? terminalTitle : firstTitle}</button>
        <button id="mute" class="quiet"></button>
      </header>
      <header class="stage-heading"><span class="stage-number">${terminal ? '区画' : 'STAGE'} ${number(stage.id)}</span>
        <h1>${terminal ? district : stage.title}</h1>
        ${subtitle ? `<p>${subtitle}</p>` : ''}</header>
      <div class="play-layout">
        <div class="board-shell">
          <div class="board-display">
            <canvas tabindex="0" aria-label="${terminal ? '配電図' : 'パズル盤面'}" aria-describedby="board-keys"></canvas>
            <p id="board-keys" class="sr-only">矢印キーで点を選び、EnterかSpaceで確定できます。</p>
            ${terminal ? '<div id="last-callout" class="last-callout" aria-hidden="true" hidden></div>' : ''}
          </div>
          ${terminal ? '' : result}
        </div>
        <aside class="sidebar">
          <p id="hud" class="sr-only" aria-live="polite"></p>
          <dl class="stats">
            <div><dt>${terminal ? '電柱化' : '手数'}</dt><dd id="moves"></dd></div>
            <div><dt>${terminal ? '最少' : '最短'}</dt><dd>${number(stage.optimalClicks)}</dd></div>
            <div><dt>${terminal ? '未給電' : '残り'}</dt><dd id="remaining"></dd></div>
          </dl>
          <p id="preview-status" class="preview-status" aria-live="polite"></p>
          <div class="tools">
            <button id="undo">${terminal ? '↶ 取り消す' : '↶ 1手戻す'}</button>
            <button id="reset">${terminal ? '↻ やり直す' : '↻ はじめから'}</button>
          </div>
          ${terminal ? `<section class="words-panel" aria-labelledby="words-heading">
            <h2 id="words-heading">最期の言葉 <span id="words-count" hidden></span></h2>
            <p id="words-empty">— 記録なし —</p>
            <ol id="words-log" aria-live="polite" aria-labelledby="words-heading"></ol>
          </section>` : ''}
          ${terminal ? result : ''}
        </aside>
      </div>
      <div class="legend">${terminal
        ? '<span><i></i>未給電</span><span><i></i>給電中</span><span><i></i>次に届く</span>'
        : '<span><i></i>消灯</span><span><i></i>点灯</span><span><i></i>光が届く点</span>'}</div>
    </section>`
  const clear = get('clear')
  const undo = get<HTMLButtonElement>('undo')
  const reset = get<HTMLButtonElement>('reset')
  const canvas = app.querySelector('canvas')!
  const previewStatus = get('preview-status')
  const callout = app.querySelector<HTMLElement>('#last-callout')
  const positionCallout = () => {
    const lastId = puzzle.selected.at(-1)
    if (!callout || lastId === undefined) return
    const point = stage.points.find(p => p.id === lastId)!
    const scale = canvas.clientWidth / WIDTH
    if (!scale) return
    callout.hidden = false
    const width = callout.offsetWidth
    const height = callout.offsetHeight
    const x = point.x * scale
    const y = point.y * canvas.clientHeight / HEIGHT
    const gap = 18 * scale + 5
    const clamp = (v: number, size: number, max: number) => Math.max(5, Math.min(v, max - size - 5))
    const candidates = [
      [x - width / 2, y - height - gap], [x - width / 2, y + gap],
      [x + gap, y - height / 2], [x - width - gap, y - height / 2],
    ]
    for (const [left, top] of candidates) {
      const cx = clamp(left, width, canvas.clientWidth)
      const cy = clamp(top, height, canvas.clientHeight)
      const covers = (px: number, py: number, inset: number) =>
        px >= cx - inset && px <= cx + width + inset && py >= cy - inset && py <= cy + height + inset
      if (covers(x, y, gap - 2)) continue
      if (stage.points.some(p => !puzzle.selected.includes(p.id)
        && covers(p.x * scale, p.y * canvas.clientHeight / HEIGHT, dotRadius(p) * scale + 2))) continue
      callout.style.left = `${cx}px`
      callout.style.top = `${cy}px`
      return
    }
    callout.hidden = true
  }
  if (callout) {
    quoteObserver = new ResizeObserver(positionCallout)
    quoteObserver.observe(canvas)
  }
  const updateLog = () => {
    const log = get<HTMLOListElement>('words-log')
    const entries = [...puzzle.selected].reverse().map(id => {
      const li = document.createElement('li')
      const name = document.createElement('strong')
      const words = document.createElement('p')
      name.textContent = people[id].name
      words.textContent = `「${people[id].words}」`
      li.append(name, words)
      return li
    })
    log.replaceChildren(...entries)
    log.scrollTop = 0
    if (log.scrollHeight > log.clientHeight) log.tabIndex = 0
    else log.removeAttribute('tabindex')
    const count = get('words-count')
    count.textContent = `${entries.length}件`
    count.hidden = entries.length < 2
    get('words-empty').hidden = entries.length > 0
    if (!callout) return
    callout.hidden = entries.length === 0
    if (!entries.length) return
    callout.replaceChildren(...Array.from(entries[0].children, child => child.cloneNode(true)))
    positionCallout()
  }
  const refresh = () => {
    const moves = puzzle.selected.length
    const remaining = stage.points.length - puzzle.result.covered.size
    get('moves').textContent = number(moves)
    get('remaining').textContent = number(remaining)
    get('hud').textContent = terminal
      ? `電柱化 ${moves}名 ／ 最少 ${stage.optimalClicks}名　未給電 ${remaining}名`
      : `${moves}手 ／ 最短 ${stage.optimalClicks}手　あと ${remaining}個`
    undo.disabled = moves === 0
    reset.disabled = moves === 0
    canvas.tabIndex = puzzle.result.cleared ? -1 : 0
    if (!puzzle.result.cleared) {
      clear.hidden = true
      reset.hidden = false
    }
    if (terminal) updateLog()
    board?.refresh()
  }
  const change = (action: () => void) => {
    const usedKeyboard = document.activeElement?.matches(':focus-visible')
    window.clearTimeout(clearTimer)
    board?.clearEffects()
    audio.quiet()
    action()
    rememberAttempt(save, loop, stage.id, puzzle.selected)
    storeSaveData(storage, save)
    refresh()
    if (usedKeyboard && !puzzle.selected.length) canvas.focus({ preventScroll: true })
  }
  const restart = () => change(() => puzzle.reset())
  board = new Board(canvas, puzzle, id => {
    const prediction = puzzle.preview(id)
    if (!prediction || !puzzle.select(id)) return
    const lights = [...prediction.newlyLit]
    const cleared = puzzle.result.cleared
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    const moves = puzzle.selected.length
    board?.celebrate(prediction.point, prediction.links, lights,
      cleared ? (moves === stage.optimalClicks ? 'PERFECT!' : 'CLEAR!') : '')
    audio.move(lights.length, prediction.links.length, puzzle.result.cleared)
    if (!terminal && !reduced) {
      for (const name of ['moves', 'remaining']) get(name).animate([
        { transform: 'scale(.91)' }, { transform: 'scale(1.28)', offset: .35 }, { transform: 'scale(1)' },
      ], { duration: 340, easing: 'ease-out' })
    }
    if (cleared) {
      const { improved, bestClicks } = recordStageClear(save, loop, stage.id, moves)
      get('score').textContent = terminal
        ? `電柱化 ${moves}名 ／ 最少 ${stage.optimalClicks}名`
        : moves === stage.optimalClicks
          ? `${moves}手でクリア。最短手数です。`
          : `${moves}手でクリア。最短は${stage.optimalClicks}手。`
      get('record').textContent = terminal
        ? `生存 ${stage.points.length - moves}名`
        : improved ? '自己ベスト更新' : `自己ベスト ${bestClicks}手`
      clearTimer = window.setTimeout(() => {
        clear.hidden = false
        if (terminal) reset.hidden = true
        get('clear-heading').focus({ preventScroll: true })
      }, terminal ? 430 : reduced ? 0 : Math.max(710, lightTime(lights.length) + 365))
    } else rememberAttempt(save, loop, stage.id, puzzle.selected)
    storeSaveData(storage, save)
    refresh()
  }, terminal, (prediction, touching, usingKeys) => {
    const remaining = stage.points.length - puzzle.result.covered.size
    if (prediction) {
      const progress = `${terminal ? '未給電' : '残り'} ${number(remaining)} → ${number(prediction.remaining)}`
      const blocked = prediction.blockedLinks.length
        ? terminal ? '壁で遮断' : prediction.links.length ? '壁で止まる線も' : '壁で線が止まる'
        : ''
      const linkOnly = stage.points.filter(point => prediction.newlyLit.has(point.id)
        && !inCircle(point, prediction.point, prediction.point.radius)).length
      const connection = prediction.links.length
        ? (terminal ? `接続 ${prediction.links.length}本` : `線だけで${linkOnly}点`)
        : !blocked && stage.reach && puzzle.selected.length ? '線が届かない' : ''
      const confirm = usingKeys ? 'Enterで決定' : touching ? '離すと決定' : ''
      const labels = [progress, connection, blocked, confirm].filter(Boolean)
      if (previewStatus.textContent !== labels.join(' ')) {
        const fragments = labels.flatMap((text, index) => {
          const label = document.createElement('span')
          label.textContent = text
          return index ? [' ', label] : [label]
        })
        previewStatus.replaceChildren(...fragments)
      }
    } else {
      previewStatus.textContent = usingKeys && !puzzle.result.cleared ? '矢印で点を選ぶ'
        : !terminal && stage.id === 1 ? 'すべての点が光ればクリア。手数は自由です。' : ''
    }
    previewStatus.classList.toggle('active', Boolean(prediction))
  })
  undo.onclick = () => change(() => puzzle.undo())
  reset.onclick = restart
  get('retry').onclick = restart
  get('advance').onclick = () => {
    if (index + 1 < stages.length) playStage(index + 1)
    else if (terminal) ending()
    else reveal()
  }
  get('home').onclick = titleScreen
  bindMute()
  refresh()
  if (enteredByKeys) canvas.focus({ preventScroll: true })
}

function reveal() {
  clearScreen()
  audio.terminal(false)
  audio.unlock()
  theme(false)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const records = protectedStages.flatMap(stage => {
    const record = save.records[1][stage.id]
    return record ? [record] : []
  })
  const converted = records.reduce((sum, record) => sum + record.lastClicks, 0)
  app.innerHTML = `
    <section class="reveal" data-phase="light">
      <svg class="reveal-scene" viewBox="0 0 1200 650" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
        <path class="reveal-ground" d="M0 555L112 544 251 568 394 548 502 560 655 542 806 561 927 550 1106 537 1200 549V650H0Z"/>
        <g class="reveal-cables" fill="none">
          <path d="M-30 115Q110 164 207 275Q323 338 465 215Q579 361 731 317Q879 345 1015 250Q1116 192 1240 168"/>
          <path d="M-30 136Q109 186 207 291Q323 355 465 232Q583 382 731 334Q875 359 1015 268Q1118 217 1240 182"/>
          <path d="M-30 161Q112 216 207 309Q328 372 465 248Q581 400 731 349Q879 379 1015 285Q1122 236 1240 208"/>
        </g>
        <g class="reveal-poles" fill="none">
          <path d="M207 570V252m-29 26h58m-52 15h46m-44 17h42"/>
          <path d="M465 566V182m-53 36h106m-47 0 34 26m-43 -25-36 26m-9 3h92"/>
          <path d="M731 573V293m-36 25h72m-65 17h57m-57 16h57"/>
          <path d="M1015 576V222m-46 31h92m-82 16h72m-66 17h60"/>
        </g>
      </svg>
      <div class="reveal-flash" aria-hidden="true"></div>
      <button id="mute" class="quiet"></button>
      <div class="reveal-core">
        <h1 id="reveal-title" tabindex="-1" aria-live="polite"><span><b hidden>人</b>は<b hidden>死</b>ぬと</span><wbr><span><b hidden>電柱</b>になる</span></h1>
        <div id="reveal-report" tabindex="-1" hidden>
          <p class="reveal-label">保護表示の処理記録</p>
          <p class="reveal-count-label">あなたが電柱に転換した住民</p>
          <p class="reveal-count"><strong id="reveal-total">${converted}</strong><small>名</small></p>
          ${records.length < protectedStages.length
            ? `<p class="reveal-partial">記録あり　${records.length} / ${protectedStages.length} ステージ</p>` : ''}
          <div class="reveal-notice" aria-live="polite">
            <p class="reveal-label" hidden>配電指令所　夜間当直への通達</p>
            <p hidden>市内の発電所が停止しています。</p>
            <p hidden>生命維持回線への給電を引き継いでください。</p>
            <p hidden>電柱に転換する人数は、給電に必要な最少数にとどめてください。</p>
          </div>
          <button id="begin-duty" class="primary" hidden disabled>当直に入る</button>
        </div>
      </div>
      <button id="reveal-record" hidden>処理記録を開く</button>
    </section>`
  const panel = app.querySelector<HTMLElement>('.reveal')!
  const title = get('reveal-title')
  const flash = app.querySelector<HTMLElement>('.reveal-flash')!
  const inserts = title.querySelectorAll('b')
  const notices = panel.querySelectorAll<HTMLParagraphElement>('.reveal-notice p')
  const report = get('reveal-report')
  const recordButton = get<HTMLButtonElement>('reveal-record')
  const begin = get<HTMLButtonElement>('begin-duty')
  const at = (time: number, action: () => void) => revealTimers.push(window.setTimeout(action, time))
  const ready = () => { begin.hidden = false; begin.disabled = false }
  const openReport = () => {
    const before = title.getBoundingClientRect()
    panel.dataset.phase = 'report'
    recordButton.hidden = true
    report.hidden = false
    if (reduced) {
      notices.forEach(line => { line.hidden = false })
      ready()
    } else {
      const after = title.getBoundingClientRect()
      const offset = before.top + before.height / 2 - after.top - after.height / 2
      title.animate([
        { transform: `translateY(${offset}px) scale(${before.height / after.height})` },
        { transform: 'none' },
      ], { duration: 920, easing: 'cubic-bezier(.16,1,.3,1)' })
      notices.forEach((line, i) => at(1000 + i * 740, () => { line.hidden = false }))
      at(3820, ready)
    }
    report.focus({ preventScroll: true })
  }
  recordButton.onclick = openReport
  bindMute()
  begin.onclick = () => {
    save.loop2Unlocked = true
    save.activeLoop = 2
    storeSaveData(storage, save)
    startStage(0)
  }
  if (reduced) {
    theme(true)
    panel.dataset.beat = '3'
    inserts.forEach(glyph => { glyph.hidden = false })
    openReport()
    return
  }
  title.focus({ preventScroll: true })
  at(500, () => { panel.dataset.phase = 'cut'; audio.transition('cut') })
  at(1600, () => { panel.dataset.phase = 'black'; audio.blackout() })
  at(2800, () => { panel.dataset.phase = 'return'; audio.terminal(true, .004) })
  const beats = [3270, 5170, 7320]
  inserts.forEach((glyph, i) => at(beats[i], () => {
    panel.dataset.beat = String(i + 1)
    glyph.hidden = false
    audio.transition('stamp', i)
    if (i === 2) {
      theme(true)
      audio.transition('breaker')
    }
    const travel = 6 + i * 3
    panel.animate([
      { transform: `translateY(${travel}px)` },
      { transform: `translateY(-${travel / 2}px)`, offset: .24 },
      { transform: 'none' },
    ], { duration: 465, easing: 'cubic-bezier(.18,.8,.27,1)' })
    flash.animate([{ opacity: .16 + i * .025 }, { opacity: 0 }],
      { duration: 310 + 40 * i, easing: 'ease-out' })
  }))
  at(9820, () => { recordButton.hidden = false })
}

function ending() {
  clearScreen()
  audio.terminal(false)
  theme(true)
  const { converted, survivors, districts } = dutyTotals(save)
  app.innerHTML = `
    <section class="report ending">
      <button id="mute" class="quiet"></button>
      <p class="report-label">配電局　夜間報告</p>
      <h1 tabindex="-1">当直終了</h1>
      <p class="ending-count">夜間当直の最新報告　${districts} / ${dutyStages.length} 区画</p>
      <dl class="ending-totals">
        <div><dt>電柱化</dt><dd id="converted">${converted}<small> 人</small></dd></div>
        <div><dt>生存者</dt><dd id="survivors">${survivors}<small> 人</small></dd></div>
      </dl>
      <p class="report-copy">朝番への申し送り。対岸の配給所から、炊き出しを始めたとの連絡がありました。</p>
      <div class="report-actions">
        <button id="end-home">タイトルへ戻る</button>
        <button id="restart-duty">最初から当直する</button>
        <button id="stage-select">区画を選ぶ</button>
      </div>
      ${stagePicker(true)}
    </section>`
  app.querySelector('h1')?.focus({ preventScroll: true })
  get('restart-duty').onclick = () => startStage(0)
  get('end-home').onclick = titleScreen
  bindStagePicker()
  bindMute()
}

app.addEventListener('click', () => audio.unlock(), { capture: true })
titleScreen()
