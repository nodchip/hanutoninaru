import { dutyStages, stagesFor } from './stages'
import { evaluateCoverage } from './puzzle'

export const SAVE_KEY = 'hanutoninaru.save'
export type Loop = 1 | 2

interface StageRecord {
  cleared: true
  bestClicks: number
  lastClicks: number
}

type Records = Partial<Record<number, StageRecord>>
interface Attempt {
  stageId: number
  selectedIds: number[]
}

export interface SaveData {
  loop2Unlocked: boolean
  activeLoop: Loop
  records: Record<Loop, Records>
  attempts?: Partial<Record<Loop, Attempt>>
  muted?: true
}

export function emptySave(): SaveData {
  return { loop2Unlocked: false, activeLoop: 1, records: { 1: {}, 2: {} } }
}

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {}
}

export function loadSaveData(storage?: Pick<Storage, 'getItem'>): SaveData {
  const save = emptySave()
  try {
    const data = object(JSON.parse(storage?.getItem(SAVE_KEY) ?? '{}'))
    save.loop2Unlocked = data.loop2Unlocked === true
    save.activeLoop = save.loop2Unlocked && data.activeLoop === 2 ? 2 : 1
    if (data.muted === true) save.muted = true
    const records = object(data.records)
    const attempts = object(data.attempts)
    for (const loop of [1, 2] as const) {
      if (loop === 2 && !save.loop2Unlocked) continue
      const entries = object(records[loop])
      for (const stage of stagesFor(loop)) {
        const record = object(entries[stage.id])
        const { bestClicks } = record
        if (record.cleared !== true || typeof bestClicks !== 'number' || !Number.isInteger(bestClicks)
          || bestClicks < stage.optimalClicks || bestClicks > stage.points.length) continue
        const { lastClicks } = record
        save.records[loop][stage.id] = {
          cleared: true,
          bestClicks,
          lastClicks: typeof lastClicks === 'number' && Number.isInteger(lastClicks)
            && lastClicks >= bestClicks && lastClicks <= stage.points.length ? lastClicks : bestClicks,
        }
      }
      const { stageId, selectedIds } = object(attempts[loop])
      const stage = typeof stageId === 'number' ? stagesFor(loop)[stageId - 1] : undefined
      if (stage && Array.isArray(selectedIds) && selectedIds.length > 0 && selectedIds.length <= stage.points.length
        && new Set(selectedIds).size === selectedIds.length
        && selectedIds.every(id => stage.points.some(point => point.id === id))
        && !evaluateCoverage(stage, selectedIds).cleared) {
        rememberAttempt(save, loop, stage.id, selectedIds)
      }
    }
  } catch {
    // Saving can be unavailable in a restricted browser session.
  }
  return save
}

export function storeSaveData(storage: Pick<Storage, 'setItem'> | undefined, save: SaveData) {
  try {
    if (!storage) return false
    storage.setItem(SAVE_KEY, JSON.stringify(save))
    return true
  } catch {
    // The current session can continue with its in-memory progress.
    return false
  }
}

export function recordStageClear(save: SaveData, loop: Loop, stageId: number, clicks: number) {
  if (stagesFor(loop)[stageId - 1]?.id !== stageId) throw new RangeError('Stage is outside this mode')
  const previous = save.records[loop][stageId]
  const bestClicks = Math.min(previous?.bestClicks ?? Infinity, clicks)
  save.records[loop][stageId] = { cleared: true, bestClicks, lastClicks: clicks }
  rememberAttempt(save, loop, stageId, [])
  return { bestClicks, improved: !previous || bestClicks < previous.bestClicks }
}

export function rememberAttempt(save: SaveData, loop: Loop, stageId: number, selectedIds: readonly number[]) {
  if (selectedIds.length) {
    save.attempts ??= {}
    save.attempts[loop] = { stageId, selectedIds: [...selectedIds] }
  } else if (save.attempts?.[loop]?.stageId === stageId) {
    delete save.attempts[loop]
    if (!Object.keys(save.attempts).length) delete save.attempts
  }
}

export function dutyTotals(save: SaveData) {
  let converted = 0
  let survivors = 0
  let districts = 0
  for (const stage of dutyStages) {
    const record = save.records[2][stage.id]
    if (!record) continue
    districts++
    converted += record.lastClicks
    survivors += stage.points.length - record.lastClicks
  }
  return { converted, survivors, districts }
}
