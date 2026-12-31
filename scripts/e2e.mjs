// Drives the built app in Chrome against a stand-in server. Parts can run side by side:
// npm run build, then node scripts/e2e.mjs <main|return|moments|goals> <screenshot folder>
import { chromium, firefox } from 'playwright-core'
import { preview } from 'vite'
import sharp from 'sharp'
import assert from 'node:assert/strict'
const part = process.argv[2], out = process.argv[3]
const port = 4180 + ['main', 'return', 'moments', 'goals'].indexOf(part) * 2 + (process.env.FIREFOX ? 1 : 0)
const server = await preview({ preview: { port, strictPort: true } })
const url = `http://localhost:${port}/daydoo/`
const store = {}, files = new Map()
let clock = Date.now()
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url')
const exp = Math.floor(Date.now() / 1000) + 3600
const user = { id: '00000000-0000-0000-0000-000000000001', aud: 'authenticated', email: 'a@b.c', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01' }
const session = { access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: user.id, exp })}.x`, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'r', user }
async function mock(ctx) {
  await ctx.route('https://*.supabase.co/**', async r => {
    const q = r.request(), u = new URL(q.url())
    const json = (status, body) => r.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) })
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 200, headers: cors })
    if (u.pathname.includes('/auth/')) {
      if (u.pathname.endsWith('/token')) return q.postDataJSON().password === 'right' ? json(200, session) : json(400, { code: 'invalid_credentials', msg: 'Invalid login credentials' })
      return json(200, {})
    }
    if (u.pathname.includes('/storage/')) {
      const path = u.pathname.split('/photos/')[1]
      if (u.pathname.includes('/object/sign/')) {
        if (q.method() === 'POST') return json(200, q.postDataJSON().paths.map(p => ({ path: p, error: files.has(p) ? null : 'missing', signedURL: files.has(p) ? '/object/sign/photos/' + p + '?token=x' : null })))
        return r.fulfill({ status: 200, headers: cors, contentType: 'image/jpeg', body: files.get(path) })
      }
      if (q.method() === 'DELETE') return json(200, [])
      const body = q.postDataBuffer(), start = body.indexOf(Buffer.from([0xff, 0xd8])), end = body.lastIndexOf(Buffer.from([0xff, 0xd9]))
      files.set(path, body.subarray(start, end + 2))
      return json(200, { Key: path, Id: path })
    }
    const t = (store[u.pathname.split('/').pop()] ??= new Map())
    if (q.method() === 'POST') { for (const x of q.postDataJSON()) t.set(x.id, { ...t.get(x.id), ...x, updated_at: new Date(clock++).toISOString() }); return json(201, null) }
    const since = u.searchParams.get('updated_at').slice(4), off = +(u.searchParams.get('offset') ?? 0)
    return json(200, [...t.values()].filter(x => x.updated_at >= since).sort((a, b) => a.updated_at < b.updated_at ? -1 : 1).slice(off, off + 500))
  })
}
// FIREFOX=1 runs the desktop part (return) in Firefox
const browser = process.env.FIREFOX ? await firefox.launch() : await chromium.launch({ channel: 'chrome' })
const problems = []
const watch = p => { p.on('pageerror', e => problems.push(e.message)); p.on('console', m => m.type() === 'error' && !/Failed to load resource|ERR_INTERNET/.test(m.text()) && problems.push(m.text())) }
const signIn = async (p, pw) => { await p.getByLabel('Email').fill('a@b.c'); await p.getByLabel('Password').fill(pw); await p.getByRole('button', { name: 'Log in' }).click() }
// A big screen opens on the Dashboard.
const signInToday = async (p, pw) => { await signIn(p, pw); await p.getByRole('heading', { name: 'In numbers' }).waitFor(); await p.getByRole('link', { name: 'Today', exact: true }).click() }
const shot = (p, n) => out && p.screenshot({ path: `${out}/${n}.png` })
const noOverflow = async p => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'page scrolls sideways')
const logs = () => [...(store.habit_logs?.values() ?? [])].filter(l => !l.deleted)
const open = async o => { const c = await browser.newContext(o); c.setDefaultTimeout(8000); await mock(c); return c }
try {
  if (part === 'main') {
  const ctx = await open({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
  const p = await ctx.newPage(); watch(p)
  p.on('dialog', d => d.accept())
  await p.goto(url)
  await p.getByLabel('Email').waitFor()
  assert.equal(await p.locator('nav').count(), 0)
  await shot(p, '1-login')
  await signIn(p, 'wrong'); await p.getByText('do not match').waitFor()
  await signIn(p, 'right')
  const ex = p.getByRole('button', { name: /^Exercise/ })
  await ex.waitFor()
  await shot(p, '2-today-empty')
  // one tap, then undo from the toast
  await ex.tap(); await p.getByText('1 of 3 this week').waitFor()
  await p.getByRole('button', { name: 'Undo', exact: true }).tap(); await p.getByText('1 of 3 this week').waitFor({ state: 'detached' })
  await ex.tap(); await p.getByText('1 of 3 this week').waitFor()
  // second tap offers undo or another
  await ex.tap(); await p.getByRole('dialog').waitFor(); await p.getByRole('button', { name: 'Add another' }).waitFor(); await shot(p, '3-second-tap')
  await p.getByRole('button', { name: 'Close' }).tap(); await p.getByRole('dialog').waitFor({ state: 'detached' })
  // long press
  const box = await p.getByRole('button', { name: /^Meditation/ }).boundingBox()
  await p.mouse.move(box.x + 40, box.y + 40); await p.mouse.down(); await p.waitForTimeout(600); await p.mouse.up()
  await p.getByRole('dialog').waitFor(); await p.waitForTimeout(150)
  await p.getByLabel('Note, if you like').fill('v lese'); await p.getByRole('button', { name: 'Log it' }).tap()
  await p.getByRole('dialog').waitFor({ state: 'detached' })
  await p.getByLabel('Best thing today').fill('První sníh'); await p.getByRole('button', { name: 'Great' }).tap()
  await p.waitForTimeout(1200)
  assert.equal(logs().length, 2); assert.equal([...store.day_entries.values()][0].best, 'První sníh')
  // add an amount habit
  await p.getByRole('link', { name: 'Settings' }).tap(); await p.getByRole('button', { name: 'Add habit' }).tap()
  await p.getByLabel('Name', { exact: true }).fill('Reading'); await p.getByRole('button', { name: '📖' }).tap()
  await p.getByRole('button', { name: 'An amount' }).tap(); await p.getByLabel('Unit').fill('min'); await p.getByLabel('Usual amount').fill('20')
  await noOverflow(p); await shot(p, '4-habit-form')
  await p.getByRole('button', { name: 'Save habit' }).tap(); await p.getByText('Reading', { exact: false }).first().waitFor(); await shot(p, '5-settings')
  await p.getByRole('link', { name: 'Today' }).tap(); await p.getByRole('button', { name: /^Reading/ }).tap(); await p.getByText('✓ 20 min').waitFor()
  await noOverflow(p); await shot(p, '6-today')
  await p.getByRole('link', { name: 'Last 7 days' }).tap(); await p.getByRole('button', { name: 'Exercise, Yesterday' }).tap(); await p.waitForTimeout(300)
  await noOverflow(p); await shot(p, '7-catch-up'); await p.waitForTimeout(1200)
  assert.equal(logs().length, 4)
  // offline, including a cold start
  await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(800)
  await ctx.setOffline(true); await p.goto(url); await p.getByText('You are offline').waitFor()
  await p.getByRole('button', { name: /^Reading/ }).tap(); await p.getByRole('button', { name: 'Add another' }).tap(); await p.getByRole('button', { name: 'Log it' }).tap()
  await p.getByText('1 change saved on this device').waitFor(); await shot(p, '8-offline')
  await p.getByRole('button', { name: 'Good' }).tap(); await p.getByText('will sync later').waitFor(); await p.getByRole('button', { name: 'Great' }).tap()
  assert.equal(logs().length, 4)
  await ctx.setOffline(false); await p.getByText('You are offline').waitFor({ state: 'detached' }); await p.waitForTimeout(1500)
  assert.equal(logs().length, 5)
  // a second device sees it all
  const desk = await open({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark' })
  const d = await desk.newPage(); watch(d); await d.goto(url); await signInToday(d, 'right'); await d.getByText('✓ 40 min').waitFor()
  await d.waitForFunction(() => [...document.querySelectorAll('input')].some(i => i.value === 'První sníh')); await d.waitForTimeout(400); await shot(d, '9-desktop')
  } else if (part === 'goals') {
  const desk = await open({ viewport: { width: 1280, height: 900 } }), d = await desk.newPage(); watch(d); d.on('dialog', x => x.accept())
  const button = (name, exact = true) => d.getByRole('button', { name, exact }), year = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(new Date()).slice(0, 4)
  await d.goto(url); await signIn(d, 'right'); await d.getByText('No goals yet').waitFor(); await d.waitForTimeout(300); await shot(d, 'g1-empty-' + port)
  // a counted goal that follows moments by type
  await button('Add the first one').click(); await d.getByLabel('What is the goal?').fill('20 concerts'); await d.getByLabel('Number to reach').fill('2'); await d.getByLabel('Of what?').fill('concerts')
  await button('🎶 Concert').click(); await button('All of ' + year).click(); await shot(d, 'g2-form-' + port); await button('Save goal').click(); await d.getByText('0 of 2 concerts').waitFor()
  await button('Add moment').click(); await d.getByLabel('What happened?').fill('Lucie'); await button('🎶 Concert').click()
  await d.getByLabel('Add photos').setInputFiles([{ name: 'a.jpg', mimeType: 'image/jpeg', buffer: await sharp({ create: { width: 900, height: 700, channels: 3, background: '#7a4fc0' } }).jpeg().toBuffer() }])
  await button('Remove photo').waitFor(); await button('Save moment').click(); await d.getByText('1 of 2 concerts').waitFor()
  await button('20 concerts').click(); await button('One more').click(); await button('You made it! Mark as done').waitFor(); await button('One less').click(); await button('Close').click()
  // long-term with steps
  await d.getByRole('link', { name: 'Goals', exact: true }).click(); await button('Add goal').click(); await d.getByLabel('What is the goal?').fill('Learn guitar'); await button('Bigger plan with steps').click(); await button('Save goal').click()
  for (const s of ['Buy a guitar', 'First song', 'Play for friends']) { await d.getByLabel('New step').fill(s); await d.getByLabel('New step').press('Enter'); await d.getByLabel(s + ' done').waitFor() }
  await button('Next').nth(1).click(); await d.getByLabel('Buy a guitar done').click(); await d.getByText('1 of 3 steps').first().waitFor(); await shot(d, 'g3-goal-' + port); await button('Close').click(); await d.getByText('Next: First song').waitFor()
  // one-off, finished, turned into a moment
  await button('Add goal').click(); await d.getByLabel('What is the goal?').fill('Swim in Mácháč'); await button('One single thing').click(); await d.getByLabel('Target date').fill(year + '-12-31'); await button('Save goal').click()
  await d.getByRole('button', { name: /Swim in/ }).waitFor(); await shot(d, 'g4-goals-' + port)
  await d.getByRole('button', { name: /Swim in/ }).click(); await button('Mark as done').click(); await button('Create a moment').click()
  assert.equal(await d.getByLabel('What happened?').inputValue(), 'Swim in Mácháč'); await button('Save moment').click(); await d.getByText('Archive (1)').waitFor()
  // drop, with undo
  await d.getByRole('button', { name: /20 concerts/ }).click(); await button('Drop').click(); await button('Drop goal').click(); await d.getByText('Archive (2)').waitFor(); await button('Undo').click(); await d.getByText('Archive (1)').waitFor()
  await d.getByRole('link', { name: 'Dashboard' }).click(); await button('Log Exercise').click(); await d.getByText('1 of 3 this week').waitFor(); await d.waitForTimeout(400); await noOverflow(d)
  if (out) await d.screenshot({ path: out + '/g5-dashboard-' + port + '.png', fullPage: true })
  await d.getByRole('link', { name: 'Today', exact: true }).click(); await d.getByRole('heading', { name: 'Next steps' }).waitFor(); await d.getByLabel('First song').click(); await d.getByLabel('Play for friends').waitFor()
  await d.getByRole('link', { name: 'Dashboard' }).click(); await button('Arrange').click(); await d.getByRole('checkbox', { name: 'In numbers' }).click(); await button('Move Goals up').click(); await button('Close').click()
  assert.equal(await d.getByRole('heading', { name: 'In numbers' }).count(), 0); assert.equal(await d.locator('.card h2').first().innerText(), 'Goals')
  await d.waitForTimeout(1200); assert.equal(await d.getByText('Uploading').count(), 0)
  // export, lose everything, restore on a clean device
  await d.getByRole('link', { name: 'Settings' }).click(); const [dl] = await Promise.all([d.waitForEvent('download'), button('Export everything').click()])
  assert.match(dl.suggestedFilename(), /^daydoo-.*\.zip$/); const file = await dl.path(); await d.getByText('with 1 photo.').waitFor(); await d.waitForTimeout(1000)
  const before = Object.fromEntries(Object.entries(store).map(([k, v]) => [k, v.size])); const pictures = files.size
  for (const k in store) store[k].clear(); files.clear()
  const clean = await open({ viewport: { width: 1280, height: 900 } }), c = await clean.newPage(); watch(c)
  await c.goto(url); await signIn(c, 'right'); await c.getByText('No goals yet').waitFor(); await c.getByRole('link', { name: 'Settings' }).click()
  await c.getByLabel('Restore from export').setInputFiles(file); await c.getByRole('dialog').waitFor(); await c.waitForTimeout(200); await shot(c, 'g6-restore-' + port)
  await c.getByRole('button', { name: 'Restore', exact: true }).click(); await c.getByText(/Restored \d+ items and 1 photo/).waitFor(); await c.waitForTimeout(1500)
  assert.deepEqual([store.goals.size, store.moments.size, store.habit_logs.size, store.photos.size, files.size], [before.goals, before.moments, before.habit_logs, before.photos, pictures])
  await c.getByRole('link', { name: 'Timeline' }).click(); await c.getByRole('button', { name: /Lucie/ }).waitFor(); await c.locator('.moment img').waitFor()
  await c.getByRole('link', { name: 'Goals', exact: true }).click(); await c.getByText('1 of 2 concerts').waitFor()
  // phone
  const ph = await open({ viewport: { width: 412, height: 860 }, deviceScaleFactor: 2 }), p = await ph.newPage(); watch(p); await p.goto(url); await signIn(p, 'right'); await p.getByLabel('Best thing today').waitFor()
  await p.getByRole('link', { name: 'Dashboard' }).click(); await p.locator('.latest img').waitFor(); await p.waitForTimeout(300); await noOverflow(p); if (out) await p.screenshot({ path: out + '/g7-phone-' + port + '.png', fullPage: true })
  } else if (part === 'moments') {
  const pic = async (name, w, h, a, b) => ({ name, mimeType: 'image/jpeg', buffer: await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><circle cx="70%" cy="35%" r="15%" fill="#fff8"/></svg>`)).jpeg().toBuffer() })
  const pics = [await pic('a.jpg', 4000, 3000, '#2a7f4f', '#bfe36b'), await pic('b.jpg', 1500, 3000, '#3b4cc0', '#f2a65a'), await pic('c.jpg', 800, 600, '#802040', '#ffc83d')]
  const desk = await open({ viewport: { width: 1280, height: 900 } }), d = await desk.newPage(); watch(d)
  d.on('dialog', x => x.accept())
  await d.goto(url); await signInToday(d, 'right'); await d.getByRole('button', { name: /^Exercise/ }).click()
  assert.equal(await d.getByText('Saved ✓').count(), 0); await d.getByLabel('Best thing today').fill('Ráno jsem běhal'); await d.getByText('Saved ✓').waitFor(); await d.getByRole('button', { name: 'Great' }).click(); await d.getByText('Saved ✓').waitFor(); await shot(d, 'saved-' + port)
  await d.getByRole('button', { name: 'Add moment' }).click()
  await d.getByLabel('What happened?').fill('Sparta – Slavia 2:1'); await d.getByRole('button', { name: '⚽ Football match' }).click()
  await d.getByLabel('Add photos').setInputFiles(pics)
  await d.getByRole('button', { name: 'Remove photo' }).nth(2).waitFor()
  await d.getByLabel('Short note').fill('Gól v poslední minutě')
  await d.getByText('More details').click(); await d.getByLabel('Place').fill('Letná')
  await d.getByLabel('People').fill('Pepa'); await d.getByLabel('People').press('Enter'); await d.getByLabel('Tags').fill('derby,')
  await d.getByRole('button', { name: '4 out of 5' }).click(); await d.waitForTimeout(200); await shot(d, 'm1-form-' + port)
  await d.getByRole('button', { name: 'Save moment' }).click(); await d.getByText('2:1 saved').waitFor()
  await d.waitForTimeout(1800)
  assert.equal(files.size, 6)
  const meta = await Promise.all([...files].filter(([k]) => !k.includes('thumb')).map(async ([, v]) => ({ ...(await sharp(v).metadata()), bytes: v.length })))
  assert.deepEqual(meta.map(m => `${m.width}x${m.height}`).sort(), ['1600x1200', '800x1600', '800x600']); assert.ok(meta.every(m => m.bytes < 330000))
  // timeline: search without diacritics, filters, calendar
  await d.getByRole('link', { name: 'Timeline' }).click(); const card = d.getByRole('button', { name: /Sparta/ }); await card.waitFor(); await d.getByText('✓ Exercise').waitFor(); await d.waitForTimeout(400)
  await noOverflow(d); await shot(d, 'm2-timeline-' + port)
  await d.getByLabel('Search').fill('behal'); await d.getByText('Ráno jsem běhal').waitFor(); assert.equal(await card.count(), 0)
  await d.getByLabel('Search').fill('letna gol'); await card.waitFor(); await d.getByRole('button', { name: 'Clear' }).click()
  await d.getByLabel('Any tag').selectOption('derby'); await card.waitFor(); assert.equal(await d.getByText('Ráno jsem běhal').count(), 0)
  await d.getByRole('button', { name: 'Clear' }).click(); await card.click(); await d.getByLabel('Next photo').click(); await d.getByAltText('Photo 2 of 3').waitFor(); await d.waitForTimeout(200); await shot(d, 'm3-view-' + port)
  // edit: remove a photo, change the cover
  await d.getByRole('button', { name: 'Edit', exact: true }).click(); await d.getByRole('button', { name: 'Remove photo' }).nth(0).click(); await d.getByRole('button', { name: 'Make this the cover' }).nth(1).click()
  await d.getByRole('button', { name: 'Save moment' }).click(); await d.getByAltText(/of 2/).waitFor()
  await d.getByRole('button', { name: 'Close' }).click(); await d.getByRole('button', { name: 'Calendar' }).click(); await d.waitForTimeout(300); await shot(d, 'm4-calendar-' + port)
  // a day window, and deleting with undo while that window is open
  await d.getByRole('button', { name: /^Today, Sparta/ }).click(); await d.getByLabel('Best thing today').waitFor(); await d.getByRole('dialog').getByRole('button', { name: /Sparta/ }).click()
  await d.getByRole('button', { name: 'Delete', exact: true }).click(); await d.getByRole('button', { name: 'Undo', exact: true }).click(); await d.getByRole('dialog').getByRole('button', { name: /Sparta/ }).waitFor()
  await d.getByRole('button', { name: 'Close' }).click(); await d.waitForTimeout(1500)
  assert.equal([...store.photos.values()].filter(x => !x.deleted).length, 2)
  // a phone gets the photos through signed links; a moment added there offline uploads later
  const ph = await open(process.env.FIREFOX ? { viewport: { width: 412, height: 860 } } : { viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }), p = await ph.newPage(); watch(p)
  await p.goto(url); await signIn(p, 'right'); await p.getByRole('link', { name: 'Timeline' }).click(); await p.locator('.moment img').waitFor(); await p.waitForTimeout(300)
  await noOverflow(p); await shot(p, 'm5-phone-' + port)
  await p.getByRole('button', { name: 'Calendar' }).click(); await noOverflow(p)
  await ph.setOffline(true); await p.getByRole('button', { name: 'Add moment' }).click(); await p.getByLabel('What happened?').fill('Koncert'); await p.getByLabel('Add photos').setInputFiles([pics[1]])
  await p.getByRole('button', { name: 'Remove photo' }).waitFor(); await shot(p, 'm6-phone-form-' + port); await p.getByRole('button', { name: 'Save moment' }).click(); await p.getByText('2 changes saved on this device').waitFor()
  const before = files.size; await ph.setOffline(false); await p.getByText('You are offline').waitFor({ state: 'detached' }); await p.waitForTimeout(1500)
  assert.equal(files.size, before + 2); assert.equal(store.moments.size, 2)
  // settings
  await d.getByRole('link', { name: 'Settings' }).click(); await d.getByRole('button', { name: 'derby' }).click(); await d.getByLabel('Name', { exact: true }).fill('Derby 2026'); await d.getByRole('button', { name: 'Save', exact: true }).click(); await d.getByRole('button', { name: 'Derby 2026' }).waitFor()
  await d.getByText('of 1024 MB used').waitFor(); await d.screenshot({ path: out + '/m7-settings-' + port + '.png', fullPage: true })
  } else {
  const desk = await open({ viewport: { width: 1280, height: 800 } }); const d = await desk.newPage(); watch(d)
  await d.goto(url); await signInToday(d, 'right'); await d.getByRole('button', { name: /^Exercise/ }).click(); await d.getByRole('button', { name: 'Undo', exact: true }).waitFor(); await d.waitForTimeout(400); await shot(d, process.env.FIREFOX ? 'undo-firefox' : 'undo-chrome'); await d.getByRole('button', { name: 'Undo Exercise' }).click(); await d.getByText('Exercise removed').waitFor(); await d.getByText('1 of 3 this week').waitFor({ state: 'detached' }); await d.getByRole('button', { name: 'Undo', exact: true }).click(); await d.getByText('1 of 3 this week').waitFor(); await d.getByRole('button', { name: 'Add emojis' }).click(); await d.getByRole('button', { name: '🎉', exact: true }).click(); await d.getByLabel('Any other emoji').fill('🦔'); await d.getByRole('button', { name: 'Remove 🦔' }).waitFor(); await shot(d, process.env.FIREFOX ? 'vibes-firefox' : 'vibes-chrome'); await d.getByRole('button', { name: 'Done' }).click(); await d.getByLabel('Best thing today').fill('x'); await d.waitForTimeout(1200)
  // fill in earlier days from Today
  const iso = n => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(Date.now() - n * 864e5)
  await d.getByRole('button', { name: 'Previous day' }).click(); await d.getByLabel('Best thing that day').waitFor()
  assert.equal(await d.getByLabel('Best thing that day').inputValue(), '')
  await d.getByRole('button', { name: /^Meditation/ }).click(); await d.getByText('Meditation logged for yesterday').waitFor(); await d.getByLabel('Best thing that day').fill('včera'); await d.getByText('Saved ✓').waitFor(); await shot(d, 'past-' + port)
  await d.getByLabel('Day', { exact: true }).fill(iso(40)); await d.getByText(/0 of 3 that week/).first().waitFor(); await d.getByRole('button', { name: 'Good' }).click(); await d.getByText('Saved ✓').waitFor()
  await d.getByRole('button', { name: 'Add moment' }).click(); assert.equal(await d.getByLabel('Date', { exact: true }).inputValue(), iso(40)); await d.getByRole('button', { name: 'Close' }).click()
  await d.getByRole('button', { name: 'Back to today' }).click(); await d.getByLabel('Best thing today').waitFor(); assert.equal(await d.getByLabel('Best thing today').inputValue(), 'x')
  assert.ok(await d.getByRole('button', { name: 'Next day' }).isDisabled())
  assert.deepEqual(logs().map(l => l.date).sort(), [iso(1), iso(0)]); assert.equal(store.day_entries.get(iso(1)).best, 'včera'); assert.equal(store.day_entries.get(iso(40)).mood, 4)
  assert.deepEqual([...store.day_entries.values()][0].vibes, ['🎉', '🦔'])
  assert.ok(store.app_settings.get('vibes').value.includes('🦔'))
  await d.getByRole('link', { name: 'Settings' }).click(); await d.getByRole('button', { name: 'Log out' }).click(); await d.getByLabel('Email').waitFor()
  // long gap: the offer appears once
  for (const l of store.habit_logs.values()) { l.date = '2026-01-05'; l.updated_at = new Date(clock++).toISOString() }
  for (const e of store.day_entries.values()) { e.deleted = true; e.updated_at = new Date(clock++).toISOString() }
  await signIn(d, 'right'); await d.getByText('Welcome back').waitFor(); await shot(d, '10-offer')
  await d.getByRole('button', { name: 'No thanks' }).click(); await d.reload(); await d.getByRole('button', { name: 'Log Exercise' }).waitFor()
  assert.equal(await d.getByText('Welcome back').count(), 0)
  }
  assert.deepEqual(problems, [])
  console.log(part, 'PASSED')
} catch (e) { process.exitCode = 1; console.log(part, 'FAILED', e.message, problems); for (const c of browser.contexts()) for (const p of c.pages()) await shot(p, `fail-${part}`) } finally { await browser.close(); await server.close(); process.exit() }
