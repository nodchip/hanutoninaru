import { describe, expect, it } from 'vitest'
import { evaluateCoverage, inCapsule, inCircle, intersects, Puzzle, solve } from './puzzle'
import { dutyStages, stages } from './stages'

const p = (x: number, y: number) => ({ x, y })
const horizontal = { a: p(0, 0), b: p(10, 0) }

describe('geometry', () => {
  it('includes circle boundaries and rejects points outside', () => {
    expect(inCircle(p(3, 4), p(0, 0), 5)).toBe(true)
    expect(inCircle(p(3, 4.01), p(0, 0), 5)).toBe(false)
  })

  it('includes the capsule sides and rounded caps', () => {
    expect(inCapsule(p(4, 2), horizontal, 2)).toBe(true)
    expect(inCapsule(p(-2, 0), horizontal, 2)).toBe(true)
    expect(inCapsule(p(-2, 1), horizontal, 2)).toBe(false)
    expect(inCapsule(p(0, 2), { a: p(0, 0), b: p(0, 0) }, 2)).toBe(true)
  })

  it('blocks crossings, touching endpoints and collinear overlaps', () => {
    expect(intersects(horizontal, { a: p(5, -1), b: p(5, 1) })).toBe(true)
    expect(intersects(horizontal, { a: p(10, 0), b: p(11, 1) })).toBe(true)
    expect(intersects(horizontal, { a: p(5, 0), b: p(11, 0) })).toBe(true)
    expect(intersects(horizontal, { a: p(11, 0), b: p(12, 0) })).toBe(false)
    expect(intersects(horizontal, { a: p(0, 1), b: p(10, 1) })).toBe(false)
  })
})

describe('puzzle', () => {
  const stage = stages[3]
  it.each(dutyStages)('solves stage $id in exactly its stated minimum', stage => {
    const solution = solve(stage)
    expect(solution.length).toBeGreaterThan(0)
    expect(solution).toHaveLength(stage.optimalClicks)
    expect(evaluateCoverage(stage, solution).cleared).toBe(true)
    expect(evaluateCoverage(stage, [...solution].reverse()).covered).toEqual(evaluateCoverage(stage, solution).covered)
  })

  it('introduces links, wall detours and differing radii in order', () => {
    expect(stages).toHaveLength(12)
    expect(dutyStages).toHaveLength(18)
    expect(dutyStages.slice(0, stages.length)).toEqual(stages)
    for (const stage of stages.slice(0, 3)) expect(stage.reach).toBe(0)
    for (const stage of dutyStages.slice(3)) {
      expect(solve({ ...stage, reach: 0 }).length).toBeGreaterThan(stage.optimalClicks)
    }
    for (const stage of dutyStages.slice(6)) {
      const allIds = stage.points.map(point => point.id)
      const open = evaluateCoverage({ ...stage, walls: [] }, allIds)
      expect(open.links.length).toBeGreaterThan(evaluateCoverage(stage, allIds).links.length)
    }
    for (const i of [9, 10, 11, 15, 16, 17]) {
      expect(new Set(dutyStages[i].points.map(point => point.radius)).size).toBeGreaterThan(1)
    }
  })

  it('previews the new links and restores coverage on undo and reset', () => {
    const puzzle = new Puzzle(stage)
    expect(puzzle.result.cleared).toBe(false)
    const [first, second] = solve(stage)
    expect(puzzle.select(first)).toBe(true)
    expect(puzzle.select(first)).toBe(false)
    expect(puzzle.preview(second)?.links).toHaveLength(1)
    expect(puzzle.preview(second)?.newlyLit).toEqual(new Set([2, 3, 5]))
    expect(puzzle.preview(second)?.remaining).toBe(0)
    expect(puzzle.selected).toEqual([first])
    puzzle.select(second)
    expect(puzzle.result.cleared).toBe(true)
    puzzle.undo()
    expect(puzzle.selected).toEqual([first])
    expect(puzzle.result.links).toHaveLength(0)
    expect(puzzle.result.cleared).toBe(false)
    puzzle.reset()
    expect(puzzle.result.covered.size).toBe(0)
  })

  it('blocks a link across a wall without changing the circles', () => {
    const blocked = { ...stage, walls: [{ a: p(350, 100), b: p(350, 350) }] }
    const result = evaluateCoverage(blocked, solve(stage))
    expect(result.covered.size).toBe(4)
    expect(result.links).toHaveLength(0)
    expect(result.cleared).toBe(false)
  })

  it('marks a stopped candidate at the wall and leaves out-of-range candidates blank', () => {
    const wallStage = stages[6]
    const puzzle = new Puzzle(wallStage)
    puzzle.select(0)
    const blocked = puzzle.preview(1)
    expect(blocked?.links).toHaveLength(0)
    expect(blocked?.blockedLinks.map(link => link.b)).toEqual([p(360, 267)])
    puzzle.select(2)
    const around = puzzle.preview(1)
    expect(around?.links).toHaveLength(1)
    expect(around?.blockedLinks).toHaveLength(1)

    const shortReach = new Puzzle({ ...wallStage, reach: 100 })
    shortReach.select(0)
    expect(shortReach.preview(1)?.blockedLinks).toHaveLength(0)
  })
})
