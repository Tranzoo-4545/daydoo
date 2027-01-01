// Drives the built app in Chrome against a stand-in server. Parts can run side by side:
// npm run build, then node scripts/e2e.mjs <main|return|moments|goals|extras> <screenshot folder>
import { chromium, firefox } from 'playwright-core'
import { preview } from 'vite'
import sharp from 'sharp'
import assert from 'node:assert/strict'
const part = process.argv[2], out = process.argv[3]
const port = 4180 + ['main', 'return', 'moments', 'goals', 'extras'].indexOf(part) * 2 + (process.env.FIREFOX ? 1 : 0)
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
  await ctx.route('https://ws.audioscrobbler.com/**', r => {
    const q = new URL(r.request().url()).searchParams, json = b => r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(b) })
    if (q.get('api_key') !== 'good') return json({ error: 10, message: 'Invalid API key' })
    const names = [['Radiohead', 'In Rainbows', 'Nude'], ['Björk', 'Homogenic', 'Jóga'], ['Radiohead', 'In Rainbows', 'Reckoner']], track = []
    for (let t = Math.floor(Date.now() / 1000) - 60, i = 0; i < 300; i++, t -= 7200) if (t >= +(q.get('from') ?? 0) && t < +(q.get('to') ?? 9e9)) { const [a, b, n] = names[i % 3]; track.push({ artist: { '#text': a }, album: { '#text': b }, name: n, date: { uts: String(t) } }) }
    return json({ recenttracks: { track, '@attr': { totalPages: '1' } } })
  })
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
  await p.getByRole('link', { name: 'Settings' }).tap(); await p.getByRole('button', { name: 'Add activity' }).tap()
  await p.getByLabel('Name', { exact: true }).fill('Reading'); await p.getByLabel('Find an icon').fill('book'); await shot(p, '4a-icon-search'); await p.getByRole('button', { name: '📖' }).tap(); await p.getByLabel('Find an icon').fill('')
  await p.getByRole('button', { name: 'An amount' }).tap(); await p.getByLabel('Unit').fill('min'); await p.getByLabel('Usual amount').fill('20')
  await noOverflow(p); await shot(p, '4-habit-form')
  await p.getByRole('button', { name: 'Save activity' }).tap(); await p.getByText('Reading', { exact: false }).first().waitFor(); await shot(p, '5-settings')
  await p.getByRole('link', { name: 'Today' }).tap(); await p.getByRole('button', { name: /^Reading/ }).tap(); await p.getByText('✓ 20 min').waitFor()
  await p.getByRole('region', { name: 'Activities' }).getByRole('button', { name: /^Reading/ }).waitFor(); assert.equal(await p.getByRole('region', { name: 'Habits' }).getByRole('button', { name: /^Reading/ }).count(), 0)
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
  await d.getByRole('link', { name: 'Dashboard' }).click(); await d.getByRole('heading', { name: 'Activities' }).waitFor(); await d.waitForTimeout(300); await shot(d, '10-dashboard')
  await d.getByRole('link', { name: 'Timeline', exact: true }).click(); await d.getByRole('button', { name: 'Calendar' }).click(); await d.getByRole('button', { name: /^Today, Great, První sníh, Exercise, Meditation, Reading$/ }).waitFor(); await d.getByText('1 day, 40 min').waitFor()
  await d.getByRole('link', { name: 'Settings' }).click(); await d.getByRole('button', { name: 'Add activity' }).waitFor(); await shot(d, '11-settings')
  await d.getByRole('button', { name: 'Add activity' }).click(); await d.getByLabel('Find an icon').waitFor(); await d.waitForTimeout(300); await shot(d, '12-icons')
  await d.getByRole('dialog').getByLabel('Any other emoji').click(); await d.keyboard.press('End'); await d.keyboard.insertText('🦊'); assert.equal(await d.getByRole('dialog').getByLabel('Any other emoji').inputValue(), '🦊')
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
  await d.locator('button.goal', { hasText: '20 concerts' }).click(); await button('Drop').click(); await button('Drop goal').click(); await d.getByText('Archive (2)').waitFor(); await button('Undo').click(); await d.getByText('Archive (1)').waitFor()
  await d.getByRole('link', { name: 'Dashboard' }).click(); await button('Log Exercise').click(); await d.getByText('1 of 3 this week').waitFor(); await d.waitForTimeout(400); await noOverflow(d)
  if (out) await d.screenshot({ path: out + '/g5-dashboard-' + port + '.png', fullPage: true })
  await d.getByRole('link', { name: 'Today', exact: true }).click(); await d.getByRole('heading', { name: 'Next steps' }).waitFor(); await d.getByLabel('First song').click(); await d.getByLabel('Play for friends').waitFor()
  await d.getByRole('link', { name: 'Dashboard' }).click(); await button('Arrange').click(); await d.getByRole('checkbox', { name: 'In numbers' }).click(); await button('Move Goals up').click(); await button('Close').click()
  assert.equal(await d.getByRole('heading', { name: 'In numbers' }).count(), 0); assert.deepEqual((await d.locator('.card h2').allInnerTexts()).slice(0, 3), ['Your day', 'Goals', 'This week'])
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
  await c.getByRole('link', { name: 'Timeline', exact: true }).click(); await c.getByRole('button', { name: /Lucie/ }).waitFor(); await c.locator('.moment img').waitFor()
  await c.getByRole('link', { name: 'Goals', exact: true }).click(); await c.getByText('1 of 2 concerts').waitFor()
  // phone
  const ph = await open({ viewport: { width: 412, height: 860 }, deviceScaleFactor: 2 }), p = await ph.newPage(); watch(p); await p.goto(url); await signIn(p, 'right'); await p.getByLabel('Best thing today').waitFor()
  await p.getByRole('link', { name: 'Dashboard' }).click(); await p.locator('.latest img').waitFor(); await p.waitForTimeout(300); await noOverflow(p); if (out) await p.screenshot({ path: out + '/g7-phone-' + port + '.png', fullPage: true })
  } else if (part === 'extras') {
  const iso = n => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(Date.now() - n * 864e5)
  const at = () => new Date(clock++).toISOString()
  store.measures = new Map([['starter-weight', { id: 'starter-weight', name: 'Weight', unit: 'kg', sort_order: 0, status: 'active', deleted: false, updated_at: at() }]]); store.measure_logs = new Map()
  for (let i = 1; i < 120; i++) if (i % 9) { const id = 'starter-weight:' + iso(i); store.measure_logs.set(id, { id, measure_id: 'starter-weight', date: iso(i), value: Math.round((82 + Math.sin(i / 11) + ((i * 7919) % 13) / 9 - 0.7 + (i === 20 ? 2.5 : 0)) * 10) / 10, deleted: false, updated_at: at() }) }
  for (const [i, v] of [[1, 82], [2, 82.6], [3, 85], [4, 82.2]]) store.measure_logs.get('starter-weight:' + iso(i)).value = v
  const desk = await open({ viewport: { width: 1280, height: 1000 } }), d = await desk.newPage(); watch(d); d.on('dialog', x => x.accept())
  const button = (name, exact = true) => d.getByRole('button', { name, exact })
  await d.goto(url); await signIn(d, 'right'); const w = d.getByLabel('Weight (kg)'); await w.waitFor()
  assert.equal(await d.getByText('Decisions').count(), 0)
  await w.fill('82,4'); await w.press('Enter'); await d.getByText('82.8', { exact: true }).waitFor(); await d.getByText('82.4', { exact: true }).waitFor()
  await d.getByLabel('Best thing today').fill('Bruslení'); await button('Good').click(); await d.getByText('Saved ✓').waitFor(); await d.waitForTimeout(400); await noOverflow(d)
  if (out) await d.screenshot({ path: out + '/x1-dashboard-' + port + '.png', fullPage: true })
  await w.fill('abc'); await d.getByText('Numbers only').waitFor(); await w.fill('82,4'); await w.press('Enter'); await d.waitForTimeout(900)
  assert.equal(store.measure_logs.get('starter-weight:' + iso(0)).value, 82.4); assert.equal([...store.day_entries.values()][0].best, 'Bruslení')
  await d.getByRole('link', { name: 'Measurements' }).click(); const chart = d.locator('.chart svg'); await chart.waitFor(); const bb = await chart.boundingBox(); await d.mouse.move(bb.x + bb.width * 0.7, bb.y + 90); await d.locator('.tooltip').waitFor(); await shot(d, 'x2-chart-' + port)
  await d.mouse.move(5, 5); await d.locator('.chart').focus(); await d.keyboard.press('ArrowLeft'); await d.locator('.tooltip', { hasText: '82.4 kg' }).waitFor()
  await button('All').click(); await d.getByText('Show as a table').click(); await d.getByRole('row', { name: /^Today 82.4 82.8 82.4/ }).waitFor()
  // an earlier day from Today, then clearing it
  await d.getByRole('link', { name: 'Today', exact: true }).click(); await button('Previous day').click(); assert.equal(await w.inputValue(), '82'); await w.fill(''); await w.press('Enter'); await d.waitForTimeout(1000); assert.equal(store.measure_logs.get('starter-weight:' + iso(1)).deleted, true); await shot(d, 'x3-today-' + port)
  // decisions
  await d.getByRole('link', { name: 'Goals', exact: true }).click(); await button('Decisions').click(); await button('Add decision').click(); await d.getByLabel('What do you need to decide?').fill('New laptop?'); await d.getByLabel('Options').fill('Buy, Repair,'); await d.getByLabel('Decide by').fill(iso(-10)); await button('Save decision').click()
  await d.getByRole('button', { name: /New laptop/ }).click(); await d.getByLabel('New thought').fill('Baterie drží hodinu'); await button('Add').click(); await d.getByText('Baterie drží hodinu').first().waitFor(); await button('Close').click()
  await d.getByRole('link', { name: 'Dashboard' }).click(); await d.getByText('due in 10 days').waitFor(); await button('New laptop?').click(); await button('I have decided').click(); await button('Repair').click(); await d.getByLabel('Why?').fill('Levnější'); await shot(d, 'x4-deciding-' + port); await button('Save my decision').click()
  await d.getByRole('main').getByText('due in 10 days').waitFor({ state: 'detached' })
  await d.getByRole('link', { name: 'Timeline', exact: true }).click(); await d.getByLabel('Search').fill('levnejsi'); await d.getByRole('button', { name: /Decided: New laptop/ }).waitFor(); await d.waitForTimeout(1200)
  const dec = [...store.decisions.values()][0]; assert.equal(dec.status, 'decided'); assert.equal(dec.thoughts.length, 1); assert.ok(dec.look_back_on > iso(-85))
  // three months later it asks once
  dec.look_back_on = iso(0); dec.updated_at = at(); await d.reload(); await d.getByRole('link', { name: 'Dashboard' }).click(); await d.getByText('You chose: Repair').waitFor(); await button('New laptop?').click(); await d.getByLabel('How did it turn out?').fill('Dobře'); await button('Save').click(); await button('Close').click(); await d.getByRole('main').getByText('You chose: Repair').waitFor({ state: 'detached' })
  // a second measurement
  await d.getByRole('link', { name: 'Settings' }).click(); await button('Add measurement').click(); await d.getByLabel('Name', { exact: true }).fill('Sleep'); await d.getByLabel('Unit').fill('hours'); await button('Save measurement').click(); await d.getByRole('link', { name: 'Dashboard' }).click(); await d.getByLabel('Sleep (hours)').waitFor()
  // music: a wrong key is explained, then the card, the calendar and the switch
  assert.equal(await d.getByRole('heading', { name: 'Music' }).count(), 0); await d.getByRole('link', { name: 'Settings' }).click(); await d.getByLabel('Last.fm username').fill('me'); await d.getByLabel('API key').fill('bad'); await button('Connect').click(); await d.getByText('does not accept this API key').waitFor()
  await d.getByLabel('API key').fill('good'); await button('Connect').click(); await d.getByText('Last.fm connected').waitFor(); await d.getByLabel('Show music in the calendar').waitFor(); await shot(d, 'x6-music-settings-' + port)
  await d.getByRole('link', { name: 'Dashboard' }).click(); const mc = d.locator('.music'); await button('Previous week').click(); await mc.getByText('Last week').waitFor(); await mc.getByRole('progressbar', { name: 'Radiohead' }).waitFor(); assert.equal(await mc.getByRole('link', { name: 'Radiohead' }).first().getAttribute('href'), 'https://www.last.fm/music/Radiohead'); await mc.getByText('Powered by AudioScrobbler and Last.fm').waitFor(); await mc.getByText('The week before: 84.').waitFor(); await mc.scrollIntoViewIfNeeded(); await d.waitForTimeout(300); await shot(d, 'x7-music-' + port)
  await d.getByRole('link', { name: 'Timeline', exact: true }).click(); await button('Calendar').click(); await d.locator('.cal-music').first().waitFor(); await d.waitForTimeout(300); await shot(d, 'x8-music-calendar-' + port)
  await d.locator('.date.now').click(); await d.getByRole('dialog').getByText(/🎧/).waitFor(); await button('Close').click()
  await d.getByRole('link', { name: 'Settings' }).click(); await d.getByLabel('Show music in the calendar').click(); await d.getByRole('link', { name: 'Timeline', exact: true }).click(); await button('Calendar').click(); await d.waitForTimeout(400); assert.equal(await d.locator('.cal-music').count(), 0); await d.waitForTimeout(1000); assert.equal(store.app_settings.get('lastfm').value.calendar, false)
  const ph = await open({ viewport: { width: 412, height: 860 }, deviceScaleFactor: 2, colorScheme: 'dark' }), p = await ph.newPage(); watch(p); await p.goto(url); await signIn(p, 'right'); await p.getByLabel('Weight (kg)').waitFor(); await noOverflow(p)
  await p.goto(url + '#/measures'); await p.locator('.chart svg').first().waitFor(); await p.waitForTimeout(300); await noOverflow(p); await shot(p, 'x5-phone-' + port)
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
  await d.getByRole('link', { name: 'Timeline', exact: true }).click(); const card = d.getByRole('button', { name: /Sparta/ }); await card.waitFor(); await d.getByText('✓ Exercise').waitFor(); await d.waitForTimeout(400)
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
  await p.goto(url); await signIn(p, 'right'); await p.getByRole('link', { name: 'Timeline', exact: true }).click(); await p.locator('.moment img').waitFor(); await p.waitForTimeout(300)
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
