import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const artifactDir = resolve(process.argv[2] ?? process.env.VA_PROBE_DIR ?? '');
const mapPath = join(artifactDir, 'map.html');
const reportPath = join(artifactDir, 'report.html');

for (const path of [mapPath, reportPath]) {
  if (!existsSync(path)) {
    console.error(`browser-probe: missing artifact ${path}`);
    process.exit(2);
  }
}

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
});

async function open(file) {
  const page = await context.newPage();
  const errors = [];
  const external = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('request', (request) => {
    const url = request.url();
    if (!url.startsWith('file:') && !url.startsWith('data:'))
      external.push(url);
  });
  await page.goto(`file://${file}`);
  await page.waitForTimeout(300);
  return { page, errors, external };
}

{
  const { page, errors, external } = await open(mapPath);
  const nodes = page.locator('g.va-node');
  const nodeCount = await nodes.count();
  check('map renders project nodes', nodeCount > 50, `${nodeCount} nodes`);
  check('map has no script errors', errors.length === 0, errors.join(' | '));
  check(
    'map makes no external requests',
    external.length === 0,
    external.join(' | '),
  );

  const drawer = page.locator('aside.va-drawer');
  check('drawer starts hidden', await drawer.isHidden());
  await nodes.first().click();
  check('node click opens drawer', await drawer.isVisible());
  const heading = await page.locator('aside.va-drawer h2').textContent();
  check('drawer shows clicked project', Boolean(heading), heading ?? '');
  const focusOnClose = await page.evaluate(() =>
    document.activeElement?.getAttribute('aria-label'),
  );
  check(
    'drawer moves focus to close button',
    focusOnClose === 'Close project details',
    focusOnClose ?? 'none',
  );
  await page.keyboard.press('Escape');
  check('escape closes drawer', await drawer.isHidden());
  const focusRestored = await page.evaluate(() =>
    document.activeElement?.getAttribute('class'),
  );
  check(
    'escape restores node focus',
    (focusRestored ?? '').includes('va-node'),
    focusRestored ?? '',
  );

  const transform = page.locator('#va-root svg > g').first();
  const before = await transform.getAttribute('transform');
  await page.getByRole('button', { name: 'Zoom in' }).click();
  const afterZoom = await transform.getAttribute('transform');
  check(
    'zoom in changes transform',
    before !== afterZoom,
    `${before} -> ${afterZoom}`,
  );
  await page.getByRole('button', { name: 'Fit graph to view' }).click();
  const afterFit = await transform.getAttribute('transform');
  check('fit produces a transform', Boolean(afterFit), afterFit ?? '');

  const countLabel = page.locator('.va-count');
  const initialCount = await countLabel.textContent();
  await page.locator('input.va-search').fill('visual-artifacts');
  await page.waitForTimeout(200);
  const filteredCount = await countLabel.textContent();
  check(
    'search filters the graph',
    initialCount !== filteredCount,
    `${initialCount} -> ${filteredCount}`,
  );
  const visibleNodes = await page
    .locator('g.va-node:not(.va-node-dim)')
    .count();
  check(
    'search leaves only matching nodes undimmed',
    visibleNodes < nodeCount,
    `${visibleNodes} undimmed`,
  );

  const mobile = await context.newPage();
  await mobile.setViewportSize({ width: 390, height: 844 });
  await mobile.goto(`file://${mapPath}`);
  await mobile.waitForTimeout(300);
  const mapOverflow = await mobile.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  check(
    'map fits a 390px viewport without horizontal scroll',
    mapOverflow === false,
  );
  await mobile.close();

  await page.evaluate(() => document.activeElement?.blur());
  let reached = '';
  for (let index = 0; index < 12 && !reached.includes('va-node'); index += 1) {
    await page.keyboard.press('Tab');
    reached = await page.evaluate(() =>
      String(document.activeElement?.getAttribute('class') ?? ''),
    );
  }
  check(
    'keyboard tab reaches a graph node',
    reached.includes('va-node'),
    reached || 'none',
  );
  await page.keyboard.press('Enter');
  check('keyboard enter opens the drawer', await drawer.isVisible());
  await page.keyboard.press('Escape');
  await page.close();
}

{
  const { page, errors, external } = await open(reportPath);
  check('report has no script errors', errors.length === 0, errors.join(' | '));
  check(
    'report makes no external requests',
    external.length === 0,
    external.join(' | '),
  );
  const cards = page.locator('article.va-finding');
  const cardCount = await cards.count();
  check('report renders findings', cardCount > 0, `${cardCount} findings`);
  const count = page.locator('.va-result-count');
  check(
    'report count starts at all findings',
    (await count.textContent()) ===
      `${cardCount} of ${cardCount} findings shown.`,
  );
  check(
    'report names the findings section for assistive tech',
    (await page.locator('.va-section-title').first().textContent()) ===
      'Findings',
  );

  const severity = page.locator('.va-filter select').first();
  const severityCount = await severity.locator('option').count();
  if (severityCount > 1) {
    const option = await severity
      .locator('option')
      .nth(1)
      .getAttribute('value');
    await severity.selectOption(option);
    const visible = await page
      .locator('article.va-finding:not([hidden])')
      .count();
    check(
      'severity filter narrows the finding list',
      visible < cardCount,
      `${visible} of ${cardCount}`,
    );
    check(
      'severity filter updates the live count',
      (await count.textContent()) ===
        `${visible} of ${cardCount} findings shown.`,
    );
    await severity.selectOption('all');
  }

  const search = page.locator('.va-filter-search input');
  await search.fill('zzz-nothing');
  check('empty state appears', await page.locator('.va-empty').isVisible());
  check(
    'empty state message is specific',
    (await page.locator('.va-empty').textContent()) ===
      'No findings match the current filters.',
  );
  await search.fill('');
  await page.waitForTimeout(100);
  check(
    'clearing filters restores findings',
    (await count.textContent()) ===
      `${cardCount} of ${cardCount} findings shown.`,
  );

  const badgeColors = await page.evaluate(() => {
    const badge = document.querySelector(
      '.va-severity-critical, .va-severity-high',
    );
    return badge
      ? `${getComputedStyle(badge).backgroundColor} / ${getComputedStyle(badge).color}`
      : null;
  });
  check(
    'severity badge has explicit colors',
    Boolean(badgeColors),
    badgeColors ?? '',
  );

  const mobile = await context.newPage();
  await mobile.setViewportSize({ width: 390, height: 844 });
  await mobile.goto(`file://${reportPath}`);
  await mobile.waitForTimeout(300);
  const reportOverflow = await mobile.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  check(
    'report fits a 390px viewport without horizontal scroll',
    reportOverflow === false,
  );
  await mobile.close();
  await page.close();
}

await browser.close();
const failed = results.filter((result) => !result.ok);
console.log(
  `\n${results.length - failed.length}/${results.length} checks passed`,
);
if (failed.length > 0) process.exit(1);
