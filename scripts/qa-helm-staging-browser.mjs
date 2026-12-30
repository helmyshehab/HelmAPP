import assert from 'node:assert/strict';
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
  serviceWorkers: 'block',
});

const catalogPaths = {
  destinations: '/v1/destinations',
  packages: '/v1/packages',
  trips: '/v1/trips/demo-bookings',
};
const responses = new Map();
let loginStatus;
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
const findText = (text) => page.getByText(text).or(page.getByLabel(text)).first();
async function waitText(text, timeout = 20000) {
  await findText(text).waitFor({ state: 'attached', timeout });
}
async function openTab(index, label) {
  // Match the mobile navigation layout with a consistent viewport.
  await waitText(new RegExp('^' + label + '(?:\\s+Tab ' + (index + 1) + ' of 5)?$'));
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
async function typeProfileField(label, value) {
  const field = page.getByLabel(label).or(page.getByRole('textbox', { name: label })).first();
  await field.click({ timeout: 12000 });
  const hasTextInputFocus = await page.evaluate(() => {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    return active?.matches('input, textarea, [contenteditable=true]') ?? false;
  });
  assert(hasTextInputFocus, 'Profile field did not receive input focus');
  await page.keyboard.insertText(value);
}

try {
  let deployed = false;
  for (let attempt = 0; attempt < 10 && !deployed; attempt += 1) {
    responses.clear();
    await page.goto(staging + '?smoke=' + revision + '-' + attempt, {
      waitUntil: 'domcontentloaded', timeout: 45000,
    });
    const accessibility = page.locator('flt-semantics-placeholder');
    await accessibility.waitFor({ state: 'attached', timeout: 60000 });
    await accessibility.evaluate((node) => node.click());
    deployed = await waitText(new RegExp('Preview\\s*·\\s*' + revision), 14000)
      .then(() => true, () => false);
    if (!deployed) console.log('Waiting for the expected Pages revision.');
  }
  assert(deployed, 'Expected Flutter revision was not served.');
  console.log('Deployed Flutter revision: ' + revision);

  phase = 'Explore';
  const { items: destinations } = await apiItems(catalogPaths.destinations);
  assert(destinations.length > 0, 'Explore returned an empty staging catalog');
  await waitText(/More destinations|Surprise me|Search destinations|Bali, Indonesia|Thailand/i, 25000);
  assert.equal(await findText(/Could not load destinations/).count(), 0);
  console.log('Explore loaded in Chromium. Destinations HTTP 200, records: ' + destinations.length);

  phase = 'Packages';
  await openTab(2, 'Packages');
  const { items: packages } = await apiItems(catalogPaths.packages);
  await waitText(/Curated ideas you can customize into a private trip draft/);
  assert.equal(await findText(/Could not load packages/).count(), 0);
  if (packages.length > 0) {
    const title = packages.find((entry) => entry.titleEn)?.titleEn;
    assert(title, 'Packages API did not return a displayable title');
    await waitText(title);
  } else {
    await waitText(/No published packages yet/);
  }
  console.log('Packages loaded in Chromium. Packages HTTP 200, records: ' + packages.length);

  phase = 'Profile sign-in';
  await openTab(4, 'Profile');
  await waitText(/Sign in to save private trip drafts/);
  await typeProfileField(/^Email\b/, login.email);
  await typeProfileField(/^Password\b/, login.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click({ timeout: 15000 });
  await waitText(/^Sign out$/, 45000);
  assert.equal(loginStatus, 200, 'Supabase password sign-in did not return HTTP 200');
  console.log('Profile signed in with the disposable traveler.');

  phase = 'signed-in Trips';
  await openTab(3, 'Trips');
  const { response: tripsResponse, items: trips } = await apiItems(catalogPaths.trips);
  const tripHeaders = await tripsResponse.request().allHeaders();
  assert(/^Bearer /.test(tripHeaders.authorization ?? ''),
    'Trips did not send the traveler session');
  assert.equal(trips.length, 0, 'The disposable traveler should have no bookings');
  await waitText(/No paid trips yet/);
  assert.equal(await findText(/Retry loading trips|Sign in from Profile/).count(), 0);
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
