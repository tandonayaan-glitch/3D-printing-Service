/* End-to-end walkthrough against the real server and the built-in simulator.
 * Usage (Playwright installed globally):
 *   A1STUDIO_DATA_DIR=$(mktemp -d) python3 run.py --port 8768 &
 *   node frontend/e2e/walkthrough.cjs http://127.0.0.1:8768 ./shots
 * The data directory must be fresh. Nothing here can reach a real printer. */
const fs = require('fs');
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://127.0.0.1:8768';
const shots = process.argv[3] || 'shots';
const PAGES = [['/', 'Dashboard'], ['/live', 'Live view'], ['/ams', 'AMS lite'], ['/monitoring', 'Monitoring'], ['/control', 'Printer Control'], ['/movement', 'XYZ Movement'], ['/filament', 'Extruder & Filament'],
  ['/nozzles', 'Nozzle Management'], ['/colour', 'Colour Studio'], ['/library', 'Library'], ['/upload', 'Prepare / Upload'], ['/queue', 'Print Queue'],
  ['/history', 'Print History'], ['/analytics', 'Analytics'], ['/recovery', 'Smart Recovery'], ['/maintenance', 'Maintenance'],
  ['/connectivity', 'Printer Connectivity'], ['/console', 'Advanced Console'], ['/settings', 'Settings']];

(async () => {
  fs.mkdirSync(shots, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark', acceptDownloads: true });
  const errors = [], external = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/409|401/.test(m.text()) && errors.push(m.text()));
  page.on('request', (r) => { if (!r.url().startsWith(base) && !/^(data|blob):/.test(r.url())) external.push(r.url()); });
  const ok = (text) => console.log('OK', text);
  const shot = (name) => page.screenshot({ path: `${shots}/${name}.png` });
  const go = async (path) => {
    await page.evaluate((to) => { history.pushState({}, '', to); dispatchEvent(new PopStateEvent('popstate')); }, path);
    await page.getByRole('heading', { level: 1, name: PAGES.find((p) => p[0] === path)[1] }).waitFor();
    await page.waitForTimeout(700);
  };
  const button = (name, exact = true) => page.getByRole('button', { name, exact }).first();
  const yes = async () => { const b = page.getByRole('alertdialog').getByRole('button', { name: 'Yes, continue' }); if (await b.isVisible().catch(() => false)) await b.click(); };
  const dialogYes = async () => { await page.getByRole('alertdialog').waitFor(); await yes(); };
  const scenario = async (name) => { await button('Scenarios'); await button('Scenarios').click(); await page.getByRole('button', { name: new RegExp('^' + name) }).click(); await page.waitForTimeout(600); await button('Close simulator').click(); };

  await page.goto(base);
  await page.getByLabel('Username').fill('admin');
  await page.getByLabel('Password (10+ characters)').fill('correct-horse-battery');
  await page.getByLabel('Repeat password').fill('correct-horse-battery');
  await button('Create account').click();
  await page.getByRole('heading', { name: 'Welcome to A1 Studio' }).waitFor();
  if (await button('Preheat PLA').count()) throw new Error('controls shown before a printer is set up');
  await shot('01-welcome'); ok('new install shows the set-up steps and no made-up readings');

  await button('Start simulator').click();
  await page.getByText('SIMULATION', { exact: true }).waitFor(); ok('simulator connected and labelled');
  await button('Scenarios').click();
  await page.getByText('10×', { exact: true }).click(); await page.waitForTimeout(500); await button('Start the sample print').click();
  await page.getByText('Simulated print started').waitFor();
  await button('Close simulator').click();
  await page.getByRole('heading', { name: /Simulator sample/ }).waitFor();
  await page.getByText('Printing', { exact: true }).first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(9000);
  await shot('02-dashboard-printing'); ok('sample print running on the dashboard');
  await button('Pause').click(); await button('Resume').waitFor(); ok('paused');
  await button('Resume').click(); await button('Pause').waitFor(); ok('resumed');

  await scenario('Filament runs out');
  await go('/recovery'); await page.getByRole('heading', { name: /Waiting for confirmation|Paused/ }).waitFor();
  await shot('03-recovery-runout'); ok('filament runout reaches recovery');
  await button('Resume after checking').click(); await dialogYes();
  await page.getByRole('heading', { name: /Printing|Recovered/ }).waitFor({ timeout: 15000 }); ok('resumed from recovery');

  await scenario('Power cut');
  await page.getByRole('heading', { name: /Reconnecting|offline/i }).first().waitFor(); ok('power cut detected');
  await scenario('Power returns');
  await page.getByRole('heading', { name: 'Waiting for confirmation' }).waitFor();
  await shot('04-recovery-power'); ok('idle printer after power cut waits for a person');
  await scenario('Resume on printer screen');
  await page.getByRole('heading', { name: /Printing|Recovered/ }).waitFor({ timeout: 30000 }); ok('job picked up again');

  await go('/library');
  await page.getByText('Simulator sample - twisted vase').first().waitFor();
  await shot('05-library-grid');
  await button('List').click().catch(() => page.getByRole('tab', { name: 'List' }).click());
  await page.getByRole('tab', { name: 'Grid' }).click();
  await page.getByRole('button', { name: /Simulator sample/ }).first().click();
  await page.getByRole('dialog').waitFor(); await page.waitForTimeout(400); await shot('06-library-details');
  await button('Add to queue').click(); await page.getByText('Added to queue').waitFor(); await button('Close details').click(); ok('library grid, list, details and queueing');
  await go('/queue'); await page.getByText(/1 left/).waitFor(); await shot('07-queue'); ok('queue shows the job');

  await go('/colour');
  await page.getByText(/triangles\./).waitFor();
  const box = await page.locator('canvas').boundingBox(), cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await button('Stripes by height').click();
  await page.getByRole('button', { name: /^Filament 4/ }).click();
  await page.mouse.move(cx - 30, cy); await page.mouse.down(); for (let i = 0; i <= 16; i++) await page.mouse.move(cx - 30 + i * 4, cy + Math.sin(i / 3) * 20); await page.mouse.up();
  await page.mouse.move(cx + 10, cy - 20);
  await shot('08-studio-paint');
  await page.keyboard.press('Control+z'); await page.keyboard.press('Control+y'); ok('paint, undo, redo');
  await button('Top view').click(); await button('Fit view').click();
  await button('Save project').click(); await page.getByText('Project saved in this browser').waitFor();
  await button('Cube').click(); await page.getByText(/Cube \(practice shape\)/).first().waitFor();
  await page.getByRole('button', { name: /^Open project Vase/ }).click(); await page.getByText(/Vase \(practice shape\)/).first().waitFor();
  if ((await page.locator('li', { hasText: /^Filament \d:/ }).count()) < 4) throw new Error('project lost its paint'); ok('project saved and reopened with its paint');
  const [download] = await Promise.all([page.waitForEvent('download'), button('Save painted 3MF').click()]);
  await download.saveAs(`${shots}/painted.3mf`);
  await page.locator('input[accept=".stl,.3mf"]').setInputFiles(`${shots}/painted.3mf`);
  await page.getByText('painted.3mf').first().waitFor();
  if ((await page.locator('li', { hasText: /^Filament \d:/ }).count()) < 4) throw new Error('export lost the paint'); ok('3MF exported and reopened with its paint');
  await page.getByRole('button', { name: /^Hide / }).first().click(); await page.getByRole('button', { name: /^Show / }).first().click(); ok('object hide and show');
  await page.getByRole('tab', { name: 'Print preview' }).click(); await page.getByText(/paths/).waitFor(); await page.waitForTimeout(1500); await shot('09-studio-preview'); ok('toolpath preview');
  await page.getByRole('tab', { name: 'AMS lite' }).click(); await page.getByText('locked while a print is running').waitFor(); await shot('10-studio-ams');

  await button('Stop print').click(); await dialogYes(); await page.getByRole('button', { name: 'Stop print' }).waitFor({ state: 'detached' }); ok('stopped with confirmation');
  await button('Sync with printer').click(); await page.getByText(/Synced with printer: 0.4 mm nozzle, 4 AMS slots/).first().waitFor(); ok('sync with printer');
  await page.getByRole('button', { name: 'Slot 2', exact: true }).click(); await page.getByText('What is in AMS slot 2?').waitFor(); await button('Cancel').click(); ok('AMS drawing opens a slot');
  await go('/control'); await button('Preheat PLA').click(); await dialogYes(); await page.getByText('Preheating for PLA').waitFor();
  await button('Cool down').click(); await page.getByText('Heaters and fan off').waitFor(); ok('preheat (confirmed) and cool down');
  await go('/colour'); await page.getByRole('tab', { name: 'AMS lite' }).click(); await shot('10b-ams-lite');
  await go('/ams'); await page.getByText(/is loaded|Nothing is loaded/).first().waitFor();
  await button('Load').first().click(); await dialogYes(); await page.getByText('Loading on printer').first().waitFor();
  await page.getByText(/Slot \d is loaded/).waitFor(); await shot('12-ams');
  await button('Unload').first().click(); await dialogYes(); await page.getByText('Nothing is loaded').waitFor(); ok('AMS page loads and unloads a slot');
  await button('Scenarios').click(); await button('Run every control once').click(); await page.getByText(/(\d+) of \1 passed/).waitFor({ timeout: 30000 }); ok('self-test passes');
  await page.getByText('10×', { exact: true }).click(); await page.waitForTimeout(500); await button('Start the sample print').click(); await page.getByRole('button', { name: 'Close simulator' }).click();
  await go('/live'); await page.getByText('Your sliced file, drawn to the reported layer').waitFor(); await page.waitForTimeout(2500); await shot('13-live'); ok('live view follows the job file');
  await button('Stop print').click(); await dialogYes(); await page.getByRole('button', { name: 'Stop print' }).waitFor({ state: 'detached' });
  await go('/settings'); await button('Find my printer').click(); await page.getByText('Nothing heard').waitFor({ timeout: 20000 }); ok('printer search reports when nothing answers');
  await go('/movement'); await button('Home').click(); await dialogYes(); await page.getByText('X 128 mm · Y 128 mm · Z 100 mm').waitFor();
  await page.waitForTimeout(1000); await shot('14-motion'); ok('motion diagram follows the position');
  await page.getByText('Ready', { exact: true }).waitFor({ timeout: 70000 });
  await button('Clear bed').click(); await page.getByRole('textbox', { name: 'Model height in millimetres' }).fill('12'); await shot('15-bed-clear');
  await button('Dry run (touches nothing)').click(); await dialogYes(); await page.getByText('Dry run started').first().waitFor();
  await button('Close').click(); ok('bed clear dry run on the simulator');
  await go('/colour'); await page.getByRole('tab', { name: 'AMS lite' }).click();
  await page.getByRole('button', { name: 'Set colour' }).first().click(); await button('Purple').click();
  await button('Save to printer').click(); await page.getByText('Saved to printer').waitFor(); ok('slot colour saved');

  await page.keyboard.press('Control+k'); await page.getByRole('dialog', { name: 'Command menu' }).waitFor();
  await page.getByLabel('Search pages').fill('mainten'); await page.keyboard.press('Enter');
  await page.getByRole('heading', { level: 1, name: 'Maintenance' }).waitFor(); ok('command menu');
  await button('Collapse sidebar').click(); await shot('11-collapsed'); await button('Expand sidebar').click(); ok('sidebar collapses');
  await button('Notifications').click(); await page.getByText('Activity').first().waitFor(); await button('Notifications').click({ force: true }).catch(() => {}); await page.mouse.click(5, 500); ok('notifications');

  // Layout and accessibility audit: every page, three widths, both themes.
  const problems = [];
  for (const [width, height] of [[1440, 900], [1024, 768], [390, 844]]) {
    await page.setViewportSize({ width, height });
    for (const theme of ['dark', 'light']) {
      await page.evaluate((t) => document.documentElement.classList.toggle('dark', t === 'dark'), theme);
      for (const [path, name] of PAGES) {
        await go(path);
        const found = await page.evaluate(() => {
          const out = [];
          if (document.documentElement.scrollWidth > innerWidth + 1) out.push('page scrolls sideways');
          for (const el of document.querySelectorAll('main .card, main button, main input, main select, main a.btn, header button, header a')) {
            const r = el.getBoundingClientRect();
            if (r.width && (r.right > innerWidth + 1 || r.left < -1) && !el.closest('.overflow-x-auto, .overflow-auto')) out.push('off screen: ' + el.tagName + ' ' + el.textContent.trim().slice(0, 30));
            if (el.matches('.card') && el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflowX === 'visible') out.push('content spills: ' + el.textContent.trim().slice(0, 40));
          }
          for (const el of document.querySelectorAll('button, input, select, textarea, a')) {
            const named = el.getAttribute('aria-label') || el.textContent.trim() || el.labels?.length || el.title || el.placeholder;
            if (!named && el.type !== 'hidden') out.push('unnamed ' + el.tagName + ' ' + el.className.toString().slice(0, 30));
          }
          return [...new Set(out)].slice(0, 6);
        });
        found.forEach((f) => problems.push(`${width} ${theme} ${name}: ${f}`));
        const file = name.replace(/\W+/g, '_');
        if (width === 1440) await shot(`page-${theme}-${file}`);
        if (width === 390 && theme === 'dark') await shot(`phone-${file}`);
        if (width === 1024 && theme === 'light') await shot(`tablet-${file}`);
      }
    }
  }
  console.log('layout problems', problems.length); problems.slice(0, 60).forEach((p) => console.log(' ', p));
  console.log('page errors', errors.length); errors.slice(0, 8).forEach((e) => console.log(' ', e));
  console.log('external requests', external.length, external.slice(0, 3).join(' '));
  await browser.close();
  if (problems.length || errors.length || external.length) process.exit(1);
})().catch((e) => { console.error('FAILED', e.message.split('\n').slice(0, 6).join('\n')); process.exit(1); });
