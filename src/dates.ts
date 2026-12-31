// Dates are plain 'YYYY-MM-DD' strings. All arithmetic is in UTC, so clock changes cannot shift a day.
const prague = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit',
})

export function today(now = new Date()): string {
  const p = Object.fromEntries(prague.formatToParts(now).map(x => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day}`
}
const ms = (d: string) => Date.parse(d + 'T00:00:00Z')
export const addDays = (d: string, n: number) => new Date(ms(d) + n * 864e5).toISOString().slice(0, 10)
export const daysBetween = (a: string, b: string) => Math.round((ms(b) - ms(a)) / 864e5)
export const weekStart = (d: string) => addDays(d, -((new Date(ms(d)).getUTCDay() + 6) % 7))
export const monthStart = (d: string) => d.slice(0, 8) + '01'
export const monthOf = (d: string) => Number(d.slice(5, 7))
/** The same day some months later, or the last day of a shorter month. */
export function addMonths(d: string, n: number): string {
  const [y, m, day] = d.split('-').map(Number)
  const last = new Date(Date.UTC(y, m + n, 0)).getUTCDate()
  return new Date(Date.UTC(y, m - 1 + n, Math.min(day, last))).toISOString().slice(0, 10)
}
export const lastDays = (d: string, n: number) => Array.from({ length: n }, (_, i) => addDays(d, i - n + 1))
export const format = (d: string, o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', { ...o, timeZone: 'UTC' }).format(new Date(ms(d)))
export function friendly(d: string, now: string): string {
  const n = daysBetween(d, now)
  return n === 0 ? 'Today' : n === 1 ? 'Yesterday' : format(d, { weekday: 'long', day: 'numeric', month: 'long' })
}
