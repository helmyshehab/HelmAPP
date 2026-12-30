import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import { chromium } from 'playwright';

const revision = process.env.HELM_EXPECTED_DEPLOY;
const staging = 'https://helmyshehab.github.io/HelmAPP/';
const api = 'https://helm-staging-api-ujqa.onrender.com';
const catalogPaths = {
  destinations: '/v1/destinations',
  packages: '/v1/packages',
};
assert(/^[a-f0-9]{40}$/.test(revision ?? ''), 'Expected a full staging revision.');

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({
  viewport: { width: 526, height: 760 },
  deviceScaleFactor: 2,
  serviceWorkers: 'block',
});
const responses = new Map();
page.on('response', (response) => {
  const url = new URL(response.url());
  if (
    url.origin === api &&
    response.request().method() === 'GET' &&
    Object.values(catalogPaths).includes(url.pathname)
  ) {
    responses.set(url.pathname, response);
  }
});

let phase = 'opening staging';
async function screenLines() {
  const image = await page.screenshot({ scale: 'device', timeout: 10000 });
  const result = spawnSync('tesseract', ['stdin', 'stdout', '--psm', '11', 'tsv'], {
    input: image, encoding: 'utf8', timeout: 10000,
  });
  assert.equal(result.status, 0, 'Could not read the Flutter canvas.');
  const lines = new Map();
  for (const row of result.stdout.split('\n').slice(1)) {
    const [level, pageNo, block, paragraph, line, , left, top, width, height, , word] =
      row.trimEnd().split('\t');
    if (level !== '5' || !word) continue;
    const key = [pageNo, block, paragraph, line].join('-');
    const bounds = lines.get(key) ?? {
      text: [], left: Number(left), top: Number(top), right: 0, bottom: 0,
    };
    bounds.text.push(word);
    bounds.right = Math.max(bounds.right, Number(left) + Number(width));
    bounds.bottom = Math.max(bounds.bottom, Number(top) + Number(height));
    lines.set(key, bounds);
  }
  return [...lines.values()].map(({ text, ...bounds }) => ({ ...bounds, text: text.join(' ') }));
}
async function screenMatch(pattern, timeout = 25000) {
  const deadline = Date.now() + timeout;
  do {
    const lines = await screenLines();
    const match = lines.find(({ text }) => pattern.test(text));
    if (match) return match;
    await pause(650);
  } while (Date.now() < deadline);
  throw new Error('Expected visible Flutter text was not rendered: ' + pattern);
}
async function openTab(index) {
  const { width, height } = page.viewportSize();
  await page.mouse.click(16 + (width - 32) * (index + 0.5) / 5, height - 52);
}
async function apiItems(path) {
  const response = responses.get(path) ?? await page.waitForResponse((candidate) => {
    const url = new URL(candidate.url());
    return url.origin === api && url.pathname === path &&
      candidate.request().method() === 'GET';
  }, { timeout: 85000 });
  assert.equal(response.status(), 200, path + ' did not return HTTP 200');
  const body = await response.json();
  assert(Array.isArray(body.items), path + ' did not return its items array');
  return { response, items: body.items };
}

try {
  const bundle = await page.request.get(staging + 'main.dart.js?verify=' + revision);
  assert(bundle.ok() && (await bundle.text()).includes(revision),
    'The expected Flutter bundle was not served.');
  const readiness = await page.request.get(api + '/v1/ready', { timeout: 90000 });
  assert.equal(readiness.status(), 200, 'Staging readiness must return HTTP 200');
  assert.equal((await readiness.json()).checks.database, 'ok');

  await page.goto(staging + '?demo=' + revision.slice(0, 7), {
    waitUntil: 'domcontentloaded', timeout: 45000,
  });
  await screenMatch(/\bPreview\b/i, 45000);
  console.log('Served staging bundle: ' + revision);

  phase = 'Explore';
  const { items: destinations } = await apiItems(catalogPaths.destinations);
  assert(destinations.length > 0, 'Explore returned an empty catalog');
  await screenMatch(/Explore with HELM|More destinations/i);
  await page.screenshot({ path: 'helm-demo-explore.png' });
  console.log('Explore renders on staging with a live catalog.');

  phase = 'Packages';
  await openTab(2);
  const { items: packages } = await apiItems(catalogPaths.packages);
  assert(packages.length > 0, 'Packages returned an empty catalog');
  await screenMatch(/Curated ideas you can customize/i);
  await screenMatch(/Customize in Build|Demo defaults/i);
  await page.screenshot({ path: 'helm-demo-packages.png' });
  console.log('Packages renders on staging with live package cards.');

  phase = 'Guest Build sign-in handoff';
  await openTab(1);
  await screenMatch(/Somewhere in your dreams/i);
  const signInHint = await screenMatch(/Sign in on Profile to save/i);
  await page.screenshot({ path: 'helm-demo-build.png' });
  // The Build action sits directly above this visible hint on the signed-out page.
  await page.mouse.click(page.viewportSize().width / 2, (signInHint.top + signInHint.bottom) / 4 - 36);
  await screenMatch(/Sign in to save private trip drafts/i);
  console.log('Build opens Profile sign-in for a guest.');

  phase = 'Guest Trips';
  await openTab(3);
  await screenMatch(/Sign in from Profile to see your trips/i);
  console.log('Trips tab renders for a guest.');
} catch (error) {
  await page.screenshot({ path: 'helm-demo-diagnostic.png' });
  console.error(phase + ' failed: ' + String(error?.message ?? error).slice(0, 1200));
  process.exitCode = 1;
} finally {
  await browser.close();
}
