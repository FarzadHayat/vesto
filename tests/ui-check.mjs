/**
 * Walks through the whole app in a real browser, against the real server on a throwaway data folder.
 *
 *   pnpm check:ui            build first, then run at 1440, 768 and 375 pixels wide
 *   OUT_DIR=/some/folder     where the pictures of every screen go (default tmp/ui-shots)
 *   WIDTHS=375               only some widths
 *   VESTO_MODELS=/models     cut photos out for real when that folder already holds a cutout model
 *   CHROME_PATH=/usr/bin/x   the browser to use, instead of the one Playwright installed
 *
 * It never uses the network: the AI is a small local program that hands back a demo picture.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium } from 'playwright'
import sharp from 'sharp'
import { CUTOUT_MODELS } from '../server/images/models.ts'

const ROOT = resolve(import.meta.dirname, '..')
const DEMO = join(ROOT, 'demo/media')
const FAKES = join(import.meta.dirname, 'fakes')
const OUT = resolve(process.env.OUT_DIR || join(ROOT, 'tmp/ui-shots'))
const WIDTHS = (process.env.WIDTHS || '1440,768,375').split(',').map(Number)
const HEIGHTS = { 1440: 900, 768: 1024, 375: 812 }

const MODELS = process.env.VESTO_MODELS && resolve(process.env.VESTO_MODELS.replace(/^~(?=\/|$)/, homedir()))
/** The quickest installed model, or nothing. */
const model = MODELS && ['u2net', 'isnet-general-use', 'birefnet-general-lite', 'birefnet-general'].find((name) =>
  [`${name}.onnx`, `${name}/${name}.onnx`].some((file) => statSync(join(MODELS, file), { throwIfNoEntry: false })?.size === CUTOUT_MODELS[name].bytes),
)
const CUTOUT_MS = model ? 180_000 : 15_000

const problems = []
let where = ''
function check(ok, what) {
  if (ok) return
  problems.push(`${where}: ${what}`)
  console.log(`  FAIL ${what}`)
}

function findBrowser() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH
  if (existsSync(chromium.executablePath())) return undefined
  const cache = join(homedir(), '.cache/ms-playwright')
  const builds = existsSync(cache) ? readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => Number(b.slice(9)) - Number(a.slice(9))) : []
  const found = builds.flatMap((d) => ['chrome-linux64/chrome', 'chrome-linux/chrome'].map((f) => join(cache, d, f))).find(existsSync)
  if (!found) throw new Error('No browser found. Run "pnpm exec playwright install chromium", or set CHROME_PATH.')
  return found
}

const freePort = () =>
  new Promise((done, fail) => {
    const probe = createServer()
    probe.once('error', fail)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => done(port))
    })
  })

async function startServer() {
  const data = mkdtempSync(join(tmpdir(), 'vesto-ui-'))
  writeFileSync(join(data, 'config.json'), JSON.stringify({
    ...(model && { cutoutModel: model }),
    imageCommand: { label: 'Test painter', argv: [process.execPath, join(FAKES, 'image-command.mjs'), join(DEMO, 'look-gallery.webp'), '{output}'], timeoutSeconds: 30 },
  }))
  const port = await freePort()
  // Only what it needs, so no AI key from this shell can reach it
  const { PATH } = process.env
  const env = { PATH, HOME: data, VESTO_DATA: data, VESTO_PORT: String(port), ...(model && { VESTO_MODELS: MODELS, REAL_CUTOUTS: '1' }) }
  const preload = ['--import', join(FAKES, 'preload.mjs')]
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', ...preload, join(ROOT, 'server/main.ts')], { env, stdio: ['ignore', 'pipe', 'pipe'] })
  // Also when the check is stopped halfway
  const cleanUp = () => {
    child.kill()
    rmSync(data, { recursive: true, force: true })
  }
  process.once('exit', cleanUp)
  let log = ''
  child.stdout.on('data', (d) => { log += d })
  child.stderr.on('data', (d) => { log += d })
  const url = `http://127.0.0.1:${port}`
  for (let n = 0; ; n++) {
    if (await fetch(`${url}/api/health`).then((r) => r.ok, () => false)) break
    if (n > 100 || child.exitCode !== null) throw new Error(`The server did not start.\n${log}`)
    await sleep(100)
  }
  return {
    url,
    data,
    log: () => log,
    async stop() {
      const gone = new Promise((done) => child.once('exit', done))
      child.kill()
      await gone
      process.off('exit', cleanUp)
      cleanUp()
    },
  }
}

const picture = async (name) => ({
  name: `${name}.jpg`,
  mimeType: 'image/jpeg',
  buffer: await sharp(join(DEMO, `${name}.webp`)).extend({ top: 60, bottom: 60, left: 60, right: 60, background: '#0000' }).flatten({ background: '#d9d4c8' }).jpeg().toBuffer(),
})
/** Already cut out, for when the workshop is a stand-in. */
const cutout = (name) => join(DEMO, `${name}.webp`)
const garmentPhotos = async (...names) => (model ? Promise.all(names.map(picture)) : names.map(cutout))

/** One browser window on one fresh server. */
async function visit(browser, width, name, walk) {
  const server = await startServer()
  const touch = width < 1000
  const context = await browser.newContext({ viewport: { width, height: HEIGHTS[width] ?? 812 }, hasTouch: touch, isMobile: touch, reducedMotion: 'no-preference' })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  where = `${name} at ${width}`
  console.log(`\n${where}`)
  page.on('console', (m) => { if (m.type() === 'error' && !(m.text().includes('422') && m.location().url.endsWith('/api/shop/find'))) check(false, `console: ${m.text()}`) })
  page.on('pageerror', (e) => check(false, `page error: ${e.message}`))
  try {
    await page.goto(server.url)
    await walk(helpers(page, width, server))
  } catch (err) {
    await page.screenshot({ path: join(OUT, `${width}-${name}-stuck.png`) }).catch(() => {})
    check(false, `stopped early: ${err.message}\n${server.log()}`)
  } finally {
    await context.close()
    await server.stop()
  }
}

function helpers(page, width, server) {
  const button = (name, options) => page.getByRole('button', { name, ...options })
  const dialog = () => page.locator('dialog[open]').last()

  const imagesLoaded = () =>
    page.evaluate(async () => {
      const images = [...document.querySelectorAll('img')]
      for (const image of images) image.loading = 'eager'
      await Promise.all(images.map((image) => image.decode().catch(() => {})))
    })

  /** Takes a picture of the screen and checks what must hold on every one. */
  async function look(name, { full = true } = {}) {
    await imagesLoaded()
    await page.waitForTimeout(450)
    const found = await page.evaluate((coarse) => {
      const top = [...document.querySelectorAll('dialog[open]')].at(-1)
      const scroller = top?.querySelector('.sheet-paper')
      const inView = (el) => el.checkVisibility({ visibilityProperty: true }) && !el.closest('.sr-only') && !el.closest('[inert]')
      const name = (el) => (el.getAttribute('aria-label') || el.textContent || el.id || el.className).trim().slice(0, 40)
      return {
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        sheetOverflow: scroller ? scroller.scrollWidth - scroller.clientWidth : 0,
        broken: [...document.querySelectorAll('img')].filter((i) => i.naturalWidth === 0).map((i) => i.getAttribute('src')),
        nameless: [...document.querySelectorAll('button, a[href], input, select, textarea')].filter((el) => inView(el) && !name(el) && !el.labels?.length).length,
        small: coarse
          ? [...(top ?? document).querySelectorAll('button, select, summary, input:not([type=checkbox]):not([type=radio]):not([type=file])')].filter(inView).flatMap((el) => {
              const { width, height } = el.getBoundingClientRect()
              return width < 43.5 || height < 43.5 ? [`${name(el)} (${Math.round(width)}x${Math.round(height)})`] : []
            })
          : [],
      }
    }, width < 1000)
    check(found.overflow <= 0, `${name}: the page is ${found.overflow}px too wide`)
    check(found.sheetOverflow <= 0, `${name}: the sheet is ${found.sheetOverflow}px too wide`)
    check(found.broken.length === 0, `${name}: broken pictures ${found.broken.slice(0, 5)}`)
    check(found.nameless === 0, `${name}: ${found.nameless} controls without a name`)
    check(found.small.length === 0, `${name}: small touch targets ${[...new Set(found.small)].slice(0, 6).join(', ')}`)
    const file = join(OUT, `${width}-${name}`)
    await page.screenshot({ path: `${file}.png` })
    if (full && !(await page.locator('dialog[open]').count())) await page.screenshot({ path: `${file}-full.png`, fullPage: true })
  }

  return {
    page,
    width,
    server,
    button,
    dialog,
    look,
    imagesLoaded,
    openTab: async (name) => {
      await page.locator('.chest').getByRole('button', { name: new RegExp(name) }).click()
      await page.waitForTimeout(150)
    },
    toast: (text) => page.locator('.toast').filter({ hasText: text }).waitFor(),
    focusIs: async (what, matches) => {
      await page.waitForTimeout(80)
      check(await page.evaluate((selector) => document.activeElement?.matches(selector) ?? false, matches),
        `${what}: focus went to ${await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 90))}`)
    },
    catalog: () => fetch(`${server.url}/api/catalog`).then((r) => r.json()),
    /** What is pressed on the rails, by slot. */
    worn: () => page.locator('.own-pick .bay').evaluateAll((bays) =>
      Object.fromEntries(bays.map((bay) => [bay.querySelector('h3').textContent, bay.querySelector('[aria-pressed=true]')?.title ?? null]))),
  }
}

/** First run without a demo: skip everything, then add clothes and see one look on. */
async function fromNothing({ page, width, server, button, dialog, look, openTab, toast, focusIs, catalog, worn }) {
  check((statSync(join(server.data, 'vesto.sqlite')).mode & 0o077) === 0, 'other users can read the database')

  await page.getByRole('heading', { name: 'Make this wardrobe yours' }).waitFor()
  await look('setup-1-welcome')
  await button('Set up my wardrobe').click()
  await look('setup-2-photo')
  await button('Skip for now').click()
  await page.getByText('Test painter is ready.').waitFor()
  await look('setup-3-ai')
  await page.getByRole('radio', { name: 'Google Gemini' }).check()
  await look('setup-3-ai-key')
  await page.reload()
  await page.getByRole('heading', { name: 'Your AI' }).waitFor()
  await button('Next', { exact: true }).click()
  await look('setup-4-clothes')
  await button('Skip and open my wardrobe').click()

  await page.getByRole('heading', { name: 'The wardrobe is empty' }).waitFor()
  await look('empty-tryon')
  await openTab('Trips')
  await look('empty-trips')
  await page.reload()
  await page.getByRole('heading', { name: 'The wardrobe is empty' }).waitFor()

  // Clothes from photos
  await button('Add clothes').click()
  await look('add-photos')
  await page.locator('#photo-category').selectOption('tops')
  await dialog().locator('.drop-zone input').setInputFiles(await garmentPhotos('striped-shirt'))
  await page.getByText('1 added').waitFor({ timeout: CUTOUT_MS })
  await page.locator('#photo-category').selectOption('bottoms')
  await dialog().locator('.drop-zone input').setInputFiles(await garmentPhotos('indigo-jeans'))
  await page.getByText('2 added').waitFor({ timeout: CUTOUT_MS })
  await look('add-photos-done')
  await dialog().getByRole('button', { name: /^Check/ }).first().click()
  await page.locator('#g-name').fill('Striped shirt')
  await look('drawer-new')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  check((await catalog()).garments.some((g) => g.name === 'Striped shirt'), 'a name typed before Escape was not saved')
  await page.keyboard.press('Escape')
  await focusIs('closing Add clothes', 'main, main *')

  // By hand, first without a name
  await button('Add item').click()
  await dialog().getByRole('button', { name: 'By hand' }).click()
  await dialog().getByRole('button', { name: 'Add to wardrobe' }).click()
  await page.getByText('Give it a name.').waitFor()
  await focusIs('a missing name', '#add-name')
  await look('add-by-hand')
  await page.locator('#add-name').fill('Floral dress')
  await page.locator('#add-category').selectOption('dresses')
  await page.locator('#add-photos').setInputFiles(await garmentPhotos('floral-dress'))
  await dialog().getByRole('button', { name: 'Add to wardrobe' }).click()
  await page.locator('dialog[aria-label="Floral dress"]').waitFor({ timeout: CUTOUT_MS })
  await page.keyboard.press('Escape')
  await focusIs('closing the drawer of a new piece', '.cornice .btn-primary')

  // A dress takes the place of a top and a bottom, and the other way around
  await openTab('Try on')
  const pick = (name) => page.locator('.own-pick .piece', { hasText: name }).click()
  await pick('Striped shirt')
  await pick('New item')
  check(JSON.stringify(await worn()) === JSON.stringify({ Top: 'Striped shirt', Bottom: 'New item', Dress: null }), `shirt and jeans: ${JSON.stringify(await worn())}`)
  await look('tryon-pair')
  await pick('Floral dress')
  check(JSON.stringify(await worn()) === JSON.stringify({ Top: null, Bottom: null, Dress: 'Floral dress' }), `dress: ${JSON.stringify(await worn())}`)
  await look('tryon-dress', { full: false })
  await pick('Striped shirt')
  await pick('New item')
  check((await worn()).Dress === null, 'the dress stayed on under a shirt')

  // Seeing it on without a photo of oneself leads to where it is added
  const seeIt = () => (width < 1180 ? page.locator('.dress-bar') : page.locator('.mirror-ledge')).getByRole('button', { name: 'See it on me' }).click()
  await seeIt()
  await focusIs('a missing photo', '#settings-you')
  await look('settings-photo-needed')
  await dialog().locator('.person-photo input[type=file]').setInputFiles(await garmentPhotos('person'))
  await dialog().locator('.person-preview img').waitFor({ timeout: CUTOUT_MS })
  await look('settings-photo-added')
  await dialog().getByRole('button', { name: 'Close' }).click()
  await page.getByText('Your photo and these clothes go to Test painter.').waitFor()
  await seeIt()
  await page.getByText('Getting you dressed').waitFor()
  await look('tryon-being-made', { full: false })
  await toast('Your photo is ready')
  await page.locator('.glass > img').waitFor()
  await look('tryon-made')
  const { outfits } = await catalog()
  check(outfits.length === 1 && outfits[0].items.length === 2, 'the finished look was not saved with both pieces')
  await button('Remove photo').click()
  await toast('Photo removed')
  await page.waitForTimeout(200)
  check(readdirSync(join(server.data, 'media/renders')).length === 0, 'the picture of a removed look is still on disk')
}

/** Everything else, with the demo wardrobe. */
async function withDemo({ page, width, server, button, dialog, look, openTab, toast, focusIs, catalog, imagesLoaded }) {
  await button('Look around with a demo wardrobe').click()
  await page.locator('.mirror').waitFor()
  await look('demo-tryon')
  await button('My measurements').click()
  await page.locator('#m-chestCm').fill('92')
  await page.locator('#m-waistCm').fill('74')
  await look('measurements')
  await dialog().getByRole('button', { name: 'Save measurements' }).click()
  await toast('Measurements saved')
  if (width > 1000) await slideRows(page, imagesLoaded)
  await page.getByRole('group', { name: 'Occasion' }).getByRole('button', { name: 'Beach' }).click()
  await look('demo-tryon-beach', { full: false })

  await shopping({ page, server, button, look, openTab, toast, focusIs, catalog })

  // Library
  await openTab('Library')
  await look('demo-library')
  const piece = page.locator('.piece').first()
  await piece.click()
  await look('demo-drawer')
  await dialog().locator('.sheet-paper').evaluate((el) => el.scrollTo(0, el.scrollHeight))
  await look('demo-drawer-end')
  await dialog().getByRole('button', { name: 'Delete item' }).click()
  await look('demo-drawer-delete')
  await dialog().getByRole('button', { name: 'Cancel' }).click()
  await focusIs('keeping a piece', '.btn-danger')
  await page.keyboard.press('Escape')
  await focusIs('closing the drawer', '.piece')
  await page.getByRole('searchbox').fill('nothing like this')
  await look('library-no-match')
  await button('Clear filters').click()

  // Trips: look, edit, pack, bring more, make a second one, delete it
  await openTab('Trips')
  await look('demo-trip')
  await button('Edit trip').click()
  await look('trip-edit')
  await page.locator('#trip-place').fill('Porto, Portugal')
  await dialog().getByRole('button', { name: 'Save trip' }).click()
  await page.locator('.luggage-tag', { hasText: 'Porto' }).waitFor()
  await focusIs('saving a trip', '.filters .btn')
  const packedNow = async () => (await catalog()).collections.find((t) => t.id === 'demo-lisbon').items.filter((i) => i.packed).length
  const before = await packedNow()
  await page.locator('.pack-btn').first().click()
  await focusIs('packing a piece', '.pack-btn')
  await page.waitForTimeout(300)
  check((await packedNow()) === before + 1, 'packing one piece was not saved')
  await page.locator('.packed-piece').first().click()
  await page.waitForTimeout(300)
  check((await packedNow()) === before, 'taking one piece out was not saved')
  await button('Choose more clothes').click()
  await look('trip-choose')
  await button('Done choosing').click()

  await button('New trip').click()
  await focusIs('a new trip', '#trip-title')
  await page.locator('#trip-title').fill('   ')
  await dialog().getByRole('button', { name: 'Add trip' }).click()
  await page.getByText('Give it a name.').waitFor()
  await page.locator('#trip-title').fill('Cabin weekend')
  await page.locator('#trip-start').fill('2030-02-01')
  await page.locator('#trip-end').fill('2030-02-03')
  await look('trip-new')
  await dialog().getByRole('button', { name: 'Add trip' }).click()
  await page.getByRole('heading', { name: 'Cabin weekend' }).waitFor()
  await look('trip-empty')
  await button('Edit trip').click()
  await dialog().getByRole('button', { name: 'Delete trip' }).click()
  await dialog().getByRole('button', { name: 'Cancel' }).click()
  await focusIs('keeping a trip', '.btn-danger')
  await dialog().getByRole('button', { name: 'Delete trip' }).click()
  await look('trip-delete')
  await dialog().getByRole('button', { name: 'Delete for good' }).click()
  await page.getByRole('heading', { name: 'Long weekend in Lisbon' }).waitFor()
  await focusIs('deleting a trip', '.filters .btn')

  // Trim
  await openTab('Trim')
  await look('demo-trim')
  await page.locator('.rail .switch').first().getByRole('button', { name: 'Donate' }).click()
  await toast('To donate')
  await page.getByRole('button', { name: /^Duplicates/ }).click()
  await look('demo-trim-duplicates')
  await page.getByRole('button', { name: /^In the boxes/ }).click()
  await look('demo-trim-boxes')
  await page.getByRole('button', { name: /^Wrong size/ }).click()
  await look('demo-trim-sizes', { full: false })

  // Settings
  await button('Settings').click()
  await look('settings')
  await dialog().getByRole('button', { name: "Women's sizes" }).click()
  await dialog().locator('.save-status', { hasText: 'Saved' }).waitFor()
  await dialog().getByRole('heading', { name: 'AI', exact: true }).scrollIntoViewIfNeeded()
  await dialog().locator('summary', { hasText: 'Add a key' }).first().click()
  await look('settings-ai')
  await dialog().locator('summary', { hasText: 'Night out' }).click()
  await dialog().locator('#night-out-name').fill('Late night')
  await look('settings-occasion')
  await page.keyboard.press('Escape')
  await focusIs('closing the settings', '.gear')
  await page.waitForTimeout(300)
  check((await catalog()).settings.occasions.some((o) => o.label === 'Late night'), 'an occasion renamed before Escape was not saved')
  await button('Settings').click()
  await dialog().getByRole('button', { name: 'Remove demo clothes' }).click()
  await dialog().getByRole('button', { name: 'Remove', exact: true }).click()
  await toast('Demo removed')
  const left = await catalog()
  check(left.garments.length + left.outfits.length + left.collections.length === 0 && left.person === null, 'some of the demo is still there')
  await page.keyboard.press('Escape')
  await look('after-demo')
}

/** From a link, from a screenshot and from the phone's share sheet, then bought or not. */
async function shopping({ page, server, button, look, openTab, toast, focusIs, catalog }) {
  const finds = async () => (await catalog()).garments.filter((g) => !g.owned)
  await openTab('Shop')
  await look('shop-empty')
  await page.locator('#shop-link').fill('closed.example.com/shirt')
  await button('Find it').click()
  await page.getByText('does not let Vesto open').waitFor()
  await look('shop-refused')

  await page.locator('#shop-link').fill('https://shop.example.com/striped-shirt')
  await button('Find it').click()
  await page.locator('.find-picture').first().waitFor()
  check((await page.locator('#find-name').inputValue()) === 'Riviera Striped Shirt', 'the name was not read from the page')
  check((await page.locator('#find-category').inputValue()) === 'tops', 'a shirt was not taken for a top')
  await page.locator('.find-picture').nth(1).click()
  await page.locator('#find-size').fill('M')
  await look('shop-found')
  await button('See it on me').click()
  await page.locator('.mirror').waitFor({ timeout: CUTOUT_MS })
  await toast('Your photo is ready')
  const [shirt] = await finds()
  check(shirt?.price === '€79.00' && shirt.size === 'M' && shirt.shopUrl === 'https://shop.example.com/striped-shirt', `the shirt was saved as ${JSON.stringify(shirt)}`)
  check((await catalog()).outfits[0].items.some((i) => i.garmentId === shirt.id), 'the photo does not show the shirt')
  await look('shop-on-me')

  // A shared picture, by way of the service worker
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await page.waitForFunction(() => navigator.serviceWorker.controller)
  const shared = (await sharp(join(DEMO, 'indigo-jeans.webp')).flatten({ background: '#fff' }).png().toBuffer()).toString('base64')
  await page.evaluate((data) => {
    const form = Object.assign(document.createElement('form'), { method: 'post', action: '/share', enctype: 'multipart/form-data' })
    const input = Object.assign(document.createElement('input'), { type: 'file', name: 'picture' })
    const files = new DataTransfer()
    files.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], 'shot.png', { type: 'image/png' }))
    input.files = files.files
    form.append(input)
    document.body.append(form)
    form.submit()
  }, shared)
  await page.locator('.find-only').waitFor()
  check(new URL(page.url()).search === '', 'the address still says shared')
  await button('Just add it').click()
  await page.getByText('Choose what it is.').waitFor()
  await focusIs('a missing category', '#find-category')
  await page.locator('#find-category').selectOption('bottoms')
  await page.locator('#find-name').fill('Shop jeans')
  await look('shop-shared')
  await button('Just add it').click()
  await page.getByRole('heading', { name: 'Shop jeans' }).waitFor({ timeout: CUTOUT_MS })
  await look('shop-two')
  check((await page.locator('.ideas > li').count()) > 1, 'nothing in the wardrobe goes with the jeans')

  await button('Details', { exact: true }).click()
  await look('shop-drawer')
  await page.keyboard.press('Escape')
  await openTab('Library')
  check((await page.locator('.piece', { hasText: 'Shop jeans' }).count()) === 0, 'the wardrobe shows jeans that were not bought')
  await openTab('Shop')
  await button('I bought it').click()
  await toast('Added to your wardrobe')
  await focusIs('buying', 'main')
  await openTab('Library')
  check((await page.locator('.piece', { hasText: 'Shop jeans' }).count()) === 1, 'the bought jeans are not in the wardrobe')

  await openTab('Shop')
  await button('Remove', { exact: true }).click()
  await look('shop-remove', { full: false })
  await page.locator('.confirm').getByRole('button', { name: 'Remove' }).click()
  await toast('Removed')
  // Bought is bought: it would stay when the demo is removed
  await fetch(`${server.url}/api/items/shop-jeans`, { method: 'DELETE' })
  await page.reload()
  const after = await catalog()
  check((await finds()).length === 0 && !after.outfits.some((o) => o.id.startsWith('look-')), 'the shirt or a photo of it stayed behind')
}

/** With a mouse: the arrows reach the end of every row, and dragging slides it without pressing what is under it. */
async function slideRows(page, imagesLoaded) {
  await imagesLoaded()
  const rows = page.locator('.sliding-row')
  for (let i = 0; i < (await rows.count()); i++) {
    const row = rows.nth(i)
    const list = row.locator('ul')
    const next = row.locator('.slide-on')
    for (let n = 0; n < 30 && (await next.isVisible()); n++) {
      await next.click()
      await page.waitForTimeout(600)
    }
    const { gap, slid } = await list.evaluate((ul) => ({ gap: ul.getBoundingClientRect().right - ul.lastElementChild.getBoundingClientRect().right, slid: ul.scrollLeft > 0 }))
    check(!(await next.isVisible()) && gap >= 0 && !(slid && gap > 20), `row ${i} did not slide cleanly to its end (${gap}px left)`)
    check(slid === (await row.locator('.slide-back').isVisible()), `row ${i} has the wrong back arrow`)
  }

  const pressed = () => page.locator('.dressing-room [aria-pressed=true]').allTextContents().then((t) => t.join('|'))
  let dragged = 0
  for (let i = 0; i < (await rows.count()); i++) {
    const list = rows.nth(i).locator('ul')
    const room = await list.evaluate((ul) => ul.scrollWidth - ul.clientWidth)
    if (room <= 20) continue
    dragged++
    await list.evaluate((ul) => {
      ul.scrollLeft = 0
      ul.scrollIntoView({ block: 'center' })
    })
    await page.waitForTimeout(200)
    const box = await list.boundingBox()
    const was = await pressed()
    const way = Math.min(300, room)
    const [x, y] = [box.x + box.width * 0.75, box.y + box.height * 0.4]
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x - way, y, { steps: 12 })
    const held = await list.evaluate((ul) => ul.scrollLeft)
    check(Math.abs(held - way) <= 2, `row ${i}: dragging ${way}px moved it ${held}px`)
    await page.mouse.up()
    await page.waitForTimeout(1200)
    check((await list.evaluate((ul) => ul.scrollLeft)) >= held - 1, `row ${i} slid back after letting go`)
    check((await pressed()) === was, `row ${i}: dragging pressed something`)
    check(!(await list.evaluate((ul) => ul.classList.contains('is-dragging'))), `row ${i} still thinks it is dragged`)
  }
  check(dragged > 0, 'there was no row to drag')
  await page.evaluate(() => window.scrollTo(0, 0))
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => process.exit(1))
if (!existsSync(join(ROOT, 'dist/index.html'))) throw new Error('Run "pnpm build" first')
rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
console.log(model ? `Photos are cut out with ${model}` : 'No cutout model on disk (VESTO_MODELS), so that step is a stand-in')
const browser = await chromium.launch({ executablePath: findBrowser() })
try {
  for (const width of WIDTHS) {
    await visit(browser, width, 'new', fromNothing)
    await visit(browser, width, 'demo', withDemo)
  }
} finally {
  await browser.close()
}
console.log(`\nPictures are in ${OUT}`)
if (problems.length > 0) {
  console.log(`${problems.length} problem(s):\n- ${problems.join('\n- ')}`)
  process.exitCode = 1
} else {
  console.log('Everything works.')
}
