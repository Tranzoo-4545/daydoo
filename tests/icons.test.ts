import { expect, test } from 'vitest'
import { findIcons, iconGroups } from '../src/icons'
import { emojisIn } from '../src/logic'

const flat = (g: typeof iconGroups) => g.flatMap(x => x[1])
test('every icon is one emoji with words to search, and none repeats', () => {
  const all = flat(iconGroups)
  for (const { icon, words } of all) { expect(emojisIn(icon)).toEqual([icon]); expect(words.length).toBeGreaterThan(0) }
  expect(all.map(i => i.icon).filter((x, n, a) => a.indexOf(x) !== n)).toEqual([])
})
test('search matches word starts in any order', () => {
  expect(flat(findIcons('')).length).toBe(flat(iconGroups).length)
  expect(flat(findIcons(' Video ')).map(i => i.icon)).toContain('🎮')
  expect(flat(findIcons('walk dog')).map(i => i.icon)).toEqual(['🐶', '🐕'])
  expect(findIcons('xyz')).toEqual([])
})
