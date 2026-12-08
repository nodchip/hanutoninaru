import { expect, it } from 'vitest'
import { dutyTotals, loadSaveData, recordStageClear, SAVE_KEY, storeSaveData } from './save'
import { dutyStages, stages } from './stages'

it('round-trips unlock, selected loop, clear status, best and latest moves', () => {
  const data = new Map<string, string>()
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value) },
  }
  const save = loadSaveData(storage)
  recordStageClear(save, 1, 1, 1)
  save.loop2Unlocked = true
  save.activeLoop = 2
  expect(recordStageClear(save, 2, 1, 2).improved).toBe(true)
  expect(recordStageClear(save, 2, 1, 1).improved).toBe(true)
  expect(recordStageClear(save, 2, 1, 2)).toEqual({ bestClicks: 1, improved: false })
  storeSaveData(storage, save)
  const restored = loadSaveData(storage)
  expect(restored).toEqual({
    loop2Unlocked: true, activeLoop: 2,
    records: {
      1: { 1: { cleared: true, bestClicks: 1, lastClicks: 1 } },
      2: { 1: { cleared: true, bestClicks: 1, lastClicks: 2 } },
    },
  })
  data.set(SAVE_KEY, 'broken JSON')
  expect(loadSaveData(storage)).toEqual(loadSaveData())
})

it('recovers valid records from a partial save and enforces loop access', () => {
  const entries = {
    1: { cleared: true, bestClicks: 1 },
    2: { cleared: true, bestClicks: 1 },
    3: { cleared: true, bestClicks: 2, lastClicks: 100 },
  }
  const storage = {
    getItem: () => JSON.stringify({ activeLoop: 2, records: { 1: entries, 2: entries } }),
  }
  expect(loadSaveData(storage)).toEqual({
    loop2Unlocked: false, activeLoop: 1,
    records: { 1: { 1: { cleared: true, bestClicks: 1, lastClicks: 1 },
      3: { cleared: true, bestClicks: 2, lastClicks: 2 } }, 2: {} },
  })
  const unavailable = () => { throw new Error('Storage denied') }
  expect(loadSaveData({ getItem: unavailable })).toEqual(loadSaveData())
  expect(() => storeSaveData({ setItem: unavailable }, loadSaveData())).not.toThrow()
})

it('counts each cleared second-loop district once using its latest clear', () => {
  const save = loadSaveData()
  recordStageClear(save, 1, 1, 1)
  recordStageClear(save, 2, 1, 1)
  recordStageClear(save, 2, 1, 2)
  recordStageClear(save, 2, 12, 7)
  expect(dutyTotals(save)).toEqual({
    converted: 9,
    survivors: stages[0].points.length + stages[11].points.length - 9,
    districts: 2,
  })
})

it('keeps the first twelve protected scores and all eighteen duty scores separate on reload', () => {
  const save = loadSaveData()
  save.loop2Unlocked = true
  save.activeLoop = 2
  for (const stage of stages) recordStageClear(save, 1, stage.id, stage.optimalClicks)
  for (const stage of dutyStages) recordStageClear(save, 2, stage.id, stage.optimalClicks)
  const forged = JSON.parse(JSON.stringify(save))
  forged.records[1][13] = forged.records[2][13]
  const restored = loadSaveData({ getItem: () => JSON.stringify(forged) })
  expect(restored).toEqual(save)
  expect(Object.keys(restored.records[1])).toHaveLength(12)
  expect(Object.keys(restored.records[2])).toHaveLength(18)
  expect(() => recordStageClear(restored, 1, 13, 6)).toThrow(RangeError)
  const converted = dutyStages.reduce((sum, stage) => sum + stage.optimalClicks, 0)
  const people = dutyStages.reduce((sum, stage) => sum + stage.points.length, 0)
  expect(dutyTotals(restored)).toEqual({ districts: 18, converted, survivors: people - converted })
})
