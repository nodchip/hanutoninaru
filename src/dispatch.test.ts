import { expect, it } from 'vitest'
import { dispatch } from './dispatch'
import { dutyStages } from './stages'

it('gives every district a field note and every point a distinct, nonempty final line', () => {
  expect(dispatch).toHaveLength(dutyStages.length)
  const lines = new Set<string>()
  for (const [index, stage] of dutyStages.entries()) {
    const { district, note, people } = dispatch[index]
    expect(district.trim()).not.toBe('')
    expect(note.trim()).not.toBe('')
    expect(people).toHaveLength(stage.points.length)
    for (const { id } of stage.points) {
      expect(people[id].name.trim()).not.toBe('')
      const words = people[id].words.trim()
      expect(words).not.toBe('')
      expect(lines.has(words)).toBe(false)
      lines.add(words)
    }
  }
})
