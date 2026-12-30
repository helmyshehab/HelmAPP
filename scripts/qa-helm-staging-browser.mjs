import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import { chromium } from 'playwright';

const login = JSON.parse(process.env.HELM_STAGING_SMOKE_LOGIN ?? '{}');
const revision = process.env.HELM_EXPECTED_DEPLOY;
const staging = 'https://helmyshehab.github.io/HelmAPP/';
const api = 'https://helm-staging-api-ujqa.onrender.com';
assert(login.email && login.password && revision, 'Staging smoke configuration missing');
console.log('::add-mask::' + login.email);
console.log('::add-mask::' + login.password);

const browser = await chromium.launch({
  args: ['--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({
  viewport: { width: 526, height: 760 },
  deviceScaleFactor: 2,
  serviceWorkers: 'block',
});

const catalogPaths = {
  destinations: '/v1/destinations',
  packages: '/v1/packages',
  trips: '/v1/trips/demo-bookings',
};
const responses = new Map();
let loginStatus;
let loginRequests = 0;
page.on('request', (request) => {
  if (new URL(request.url()).pathname === '/auth/v1/token' && request.method() === 'POST') {
    loginRequests += 1;
  }
});
page.on('response', (response) => {
  const url = new URL(response.url());
  const method = response.request().method();
  if (url.pathname === '/auth/v1/token' && method === 'POST') {
    loginStatus = response.status();
  }
  if (
    url.origin === api &&
    method === 'GET' &&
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
async function clickText(pattern, timeout) {
  const match = await screenMatch(pattern, timeout);
  await page.mouse.click((match.left + match.right) / 4, (match.top + match.bottom) / 4);
  return match;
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
async function typeProfileField(label, value) {
  const field = await clickText(label);
  await page.keyboard.insertText(value);
  return field;
}

try {
  await page.goto(staging + '?smoke=' + revision, {
    waitUntil: 'domcontentloaded', timeout: 45000,
  });
  const bundle = await page.request.get(staging + 'main.dart.js?revision=' + revision);
  assert(bundle.ok() && (await bundle.text()).includes(revision),
    'The expected Flutter bundle was not served.');
  await screenMatch(/\bPreview\b/i, 45000);
  console.log('Deployed Flutter revision: ' + revision);

  phase = 'Explore';
  const { items: destinations } = await apiItems(catalogPaths.destinations);
  assert(destinations.length > 0, 'Explore returned an empty staging catalog');
  await screenMatch(/Explore with HELM|More destinations/i);
  console.log('Explore loaded in Chromium. Destinations HTTP 200, records: ' + destinations.length);

  phase = 'Packages';
  await openTab(2);
  const { items: packages } = await apiItems(catalogPaths.packages);
  await screenMatch(/Curated ideas you can customize/i);
  if (packages.length === 0) await screenMatch(/No published packages yet/i);
  console.log('Packages loaded in Chromium. Packages HTTP 200, records: ' + packages.length);

  phase = 'Profile sign-in';
  await openTab(4);
  await screenMatch(/Sign in to save private trip drafts/i);
  await typeProfileField(/^Email$/i, login.email);
  const passwordField = await typeProfileField(/^Password$/i, login.password);
  const button = (await screenLines()).find(({ text }) => /^\W*Sign\s*in\W*$/i.test(text));
  if (button) {
    await page.mouse.click((button.left + button.right) / 4, (button.top + button.bottom) / 4);
  } else {
    // The submit button follows Password in the form's keyboard focus order.
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
  }
  for (let attempt = 0; attempt < 8 && loginRequests === 0; attempt += 1) {
    await pause(250);
  }
  if (loginRequests === 0) {
    // Flutter's filled submit button is centered below the 56px password field.
    const { width } = page.viewportSize();
    await page.mouse.click(width / 2, (passwordField.top + passwordField.bottom) / 4 + 67);
  }
  await screenMatch(/Sign\s*out|My trips/i, 45000);
  assert.equal(loginStatus, 200, 'Supabase password sign-in did not return HTTP 200');
  console.log('Profile signed in with the disposable traveler.');

  phase = 'signed-in Trips';
  await openTab(3);
  const { response: tripsResponse, items: trips } = await apiItems(catalogPaths.trips);
  const tripHeaders = await tripsResponse.request().allHeaders();
  assert(/^Bearer /.test(tripHeaders.authorization ?? ''),
    'Trips did not send the traveler session');
  assert.equal(trips.length, 0, 'The disposable traveler should have no bookings');
  await screenMatch(/No paid trips yet/i);
  console.log('Signed-in Trips loaded in Chromium. Authenticated HTTP 200 and empty-trips screen.');
} catch (error) {
  const safe = String(error?.message ?? error)
    .replaceAll(login.email, '[redacted]')
    .replaceAll(login.password, '[redacted]');
  console.error(phase + ' failed: ' + safe.slice(0, 1200));
  process.exitCode = 1;
} finally {
  await browser.close();
}
