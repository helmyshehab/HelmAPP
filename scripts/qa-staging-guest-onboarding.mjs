import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';

const staging = 'https://helmyshehab.github.io/HelmAPP/';
const api = 'https://helm-staging-api-ujqa.onrender.com';
const revision = process.env.HELM_EXPECTED_DEPLOY;
const authOrigin = process.env.HELM_SUPABASE_URL?.replace(/\/$/, '');
const anonKey = process.env.HELM_SUPABASE_ANON_KEY;
const loginJson = process.env.HELM_CAIRO_JOURNEY_TEST_LOGIN;
const guid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
assert(/^[a-f0-9]{40}$/i.test(revision ?? ''), 'A full deployed web SHA is required');
assert(anonKey && /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(authOrigin),
  'Staging authentication configuration is missing');
assert(loginJson, 'Set HELM_CAIRO_JOURNEY_TEST_LOGIN for the authorized traveler who owns QA194');
let login;
try {
  ({ traveler: login } = JSON.parse(loginJson));
} catch {
  throw new Error('The staging traveler login secret must be valid JSON');
}
assert(typeof login?.email === 'string' && login.email &&
  typeof login?.password === 'string' && login.password && guid.test(login.id ?? ''),
  'The staging traveler secret must include id, email, and password');
for (const value of [login.email, login.password]) console.log('::add-mask::' + value);

const runKey = 'guest-onboarding-' + randomUUID();
const { chromium } = await import('playwright');
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
const context = await browser.newContext({
  viewport: { width: 720, height: 900 }, deviceScaleFactor: 2, serviceWorkers: 'block',
});
const page = await context.newPage();
const unpaidDrafts = new Set();
let token;
let phase = 'launch staging browser';
let loginResponse;
let loginRequests = 0;
page.on('request', (request) => {
  const url = new URL(request.url());
  if (url.origin === authOrigin && url.pathname === '/auth/v1/token' && request.method() === 'POST') {
    loginRequests += 1;
  }
});
page.on('response', (response) => {
  const url = new URL(response.url());
  if (url.origin === authOrigin && url.pathname === '/auth/v1/token' &&
      response.request().method() === 'POST') loginResponse = response;
});

async function screenLines() {
  let result;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const image = await page.screenshot({ scale: 'device', timeout: 10000 });
    result = spawnSync('tesseract', ['stdin', 'stdout', '--psm', '11', 'tsv'], {
      input: image, encoding: 'utf8', timeout: 10000,
      env: { ...process.env, OMP_THREAD_LIMIT: '1' },
    });
    if (result.error?.code !== 'ETIMEDOUT') break;
  }
  assert.equal(result.status, 0,
    'Could not read the Flutter canvas (' +
    (result.error?.code ?? result.signal ?? 'exit ' + result.status) + ').');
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
async function clickText(pattern, timeout) {
  const match = await screenMatch(pattern, timeout);
  await page.mouse.click((match.left + match.right) / 4, (match.top + match.bottom) / 4);
  return match;
}
async function typeProfileField(label, value) {
  const field = await clickText(label);
  await page.keyboard.insertText(value);
  return field;
}

async function stagingApi(method, path, token, body, expected = [200, 201]) {
  assert(path.startsWith('/v1/'), 'Unexpected API path');
  const response = await fetch(api + path, {
    method, redirect: 'error', signal: AbortSignal.timeout(85000),
    headers: {
      Accept: 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!expected.includes(response.status)) {
    const detail = typeof data.detail === 'string' ? data.detail.slice(0, 400) : '';
    throw new Error(method + ' ' + path + ' returned HTTP ' + response.status +
      (detail ? ' (' + detail + ')' : ''));
  }
  return { status: response.status, data };
}
async function enableFlutterSemantics() {
  const accessibility = page.getByRole('button', {
    name: 'Enable accessibility', exact: true, includeHidden: true,
  });
  if (await accessibility.count() === 1) {
    await accessibility.dispatchEvent('click');
  }
}

async function flutterTextRegions() {
  return page.locator('flt-semantics').evaluateAll((nodes) => nodes.flatMap((node) => {
    const { top, bottom, left, right, width, height } = node.getBoundingClientRect();
    if (width <= 0 || height <= 0 || top >= innerHeight || bottom <= 0 ||
        left >= innerWidth || right <= 0 || node.getAttribute('aria-hidden') === 'true') return [];
    const label = node.getAttribute('aria-label') ?? node.textContent;
    return label ? [{
      label: label.replace(/\s+/g, ' ').trim(),
      x: Math.min(innerWidth - 1, Math.max(0, (left + right) / 2)),
      y: Math.min(innerHeight - 1, Math.max(0, (top + bottom) / 2)),
    }] : [];
  }));
}

async function flutterLabels() {
  return (await flutterTextRegions()).map(({ label }) => label);
}

async function expectFlutterText(pattern, timeout = 25000) {
  const deadline = Date.now() + timeout;
  do {
    if ((await flutterLabels()).some((label) => pattern.test(label))) return;
    if ((await screenLines()).some(({ text }) => pattern.test(text))) return;
    await pause(350);
  } while (Date.now() < deadline);
  throw new Error('Expected visible Flutter text was not rendered: ' + pattern);
}

async function activateFlutterButton(name) {
  const button = page.getByRole('button', { name, exact: typeof name === 'string' })
    .filter({ visible: true }).first();
  try {
    await button.waitFor({ state: 'visible', timeout: 5000 });
    if (!(await button.isEnabled())) return false;
    // Flutter interprets a detail-zero click as an assistive activation.
    await button.dispatchEvent('click', { detail: 0 });
    return true;
  } catch {
    return false;
  }
}


async function signIn() {
  loginRequests = 0;
  loginResponse = undefined;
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
  for (let attempt = 0; attempt < 140 && !loginResponse; attempt += 1) {
    await pause(250);
  }
  assert.equal(loginResponse?.status(), 200, 'Supabase password sign-in did not return HTTP 200');

  const session = await loginResponse.json();
  assert(session.access_token && session.user?.id === login.id, 'Wrong traveler session');
  token = session.access_token;

}

const pendingKey = 'helm.pending-build.v1';
const draftListPath = '/v1/trips/drafts';
const draftSavePattern = /^\/v1\/(?:trips\/drafts|planner\/previews\/[^/]+\/save)$/;
const safeError = (error) => String(error?.message ?? error)
  .replaceAll(login.email, '[redacted]').replaceAll(login.password, '[redacted]')
  .replace(/\/v1\/planner\/previews\/[^ /]+/g, '/v1/planner/previews/[token]').slice(0, 300);

async function openPreview() {
  await page.goto(staging + '?onboarding=' + runKey, {
    waitUntil: 'domcontentloaded', timeout: 45000,
  });
  await screenMatch(/\bPreview\b/i, 45000);
}

async function button(pattern) {
  await enableFlutterSemantics();
  if (!(await activateFlutterButton(pattern))) await clickText(pattern);
}

async function findAndClick(pattern, within = { x: 370, y: 560 }, click = true) {
  await enableFlutterSemantics();
  for (let attempt = 0; attempt < 15; attempt += 1) {
    const semantic = (await flutterTextRegions()).find(({ label }) => pattern.test(label));
    if (semantic) {
      if (click) await page.mouse.click(semantic.x, semantic.y);
      return semantic.y;
    }
    const painted = (await screenLines()).find(({ text }) => pattern.test(text));
    if (painted) {
      const y = (painted.top + painted.bottom) / 4;
      if (click) await page.mouse.click((painted.left + painted.right) / 4, y);
      return y;
    }
    await page.mouse.move(within.x, within.y);
    await page.mouse.wheel(0, 300);
    await pause(300);
  }
  throw new Error('Could not locate ' + pattern);
}

async function guestRefresh(expected) {
  await screenMatch(/Sign in to continue the trip you started/i);
  const intent = await page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)), pendingKey);
  if (revision === 'eb6a2f7a36407c63e695643c1a706be4c756ff0f') {
    assert.equal(intent, null, 'The original build unexpectedly had a stored intent');
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 45000 });
    await screenMatch(/\bPreview\b/i, 45000);
    await clickText(/^Profile$/i);
    await screenMatch(/Sign in to save private trip drafts/i);
    const labels = await screenLines();
    assert(!labels.some(({ text }) => /Sign in to continue the trip you started/i.test(text)),
      'The original build unexpectedly restored the handoff after reload');
    console.log('Reproduced the original guest handoff loss after reload: ' + expected.kind);
    return false;
  }
  for (const [key, value] of Object.entries(expected)) assert.equal(intent?.[key], value);
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 45000 });
  await screenMatch(/\bPreview\b/i, 45000);
  await screenMatch(/Sign in to continue the trip you started/i);
  assert.deepEqual(await page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)), pendingKey), intent);
  await signIn();
  await page.waitForFunction((key) => sessionStorage.getItem(key) === null, pendingKey, { timeout: 30000 });
  return true;
}

function apiResponse(response, path) {
  const url = new URL(response.url());
  return url.origin === api && path.test(url.pathname);
}

async function saveAndReopen(verifyEdit, previewHeading = /Trip preview/i) {
  const { data: before } = await stagingApi('GET', draftListPath, token);
  const previousIds = new Set(before.items.map(({ id }) => id));
  const savedResponse = page.waitForResponse((response) =>
    response.request().method() === 'POST' && apiResponse(response, draftSavePattern), { timeout: 35000 });
  const [response] = await Promise.all([savedResponse, button(/^Save for later$/i)]);
  assert(response.ok(), 'Save returned HTTP ' + response.status());
  const saved = await response.json();
  const draft = saved.draft ?? saved;
  assert(guid.test(draft.id ?? '') && !previousIds.has(draft.id), 'Save did not create a new draft');
  unpaidDrafts.add(draft.id);
  assert(draft.title, 'The new draft has no title');
  verifyEdit(saved);
  await openPreview();
  await button(/^Build$/i);
  await expectFlutterText(/Your journeys/i);
  const { data: after } = await stagingApi('GET', draftListPath, token);
  assert.deepEqual(after.items.filter(({ id }) => !previousIds.has(id)).map(({ id }) => id), [draft.id]);
  const escapedTitle = draft.title.split('').map((char) => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0')).join('');
  await findAndClick(new RegExp(escapedTitle, 'i'));
  await expectFlutterText(previewHeading, 45000);
  const path = (saved.draft ? '/v1/planner/drafts/' : draftListPath + '/') + draft.id;
  const { data } = await stagingApi('GET', path, token);
  assert.equal((data.draft ?? data).id, draft.id);
  verifyEdit(data);
}

async function packageDefaults() {
  const { data } = await stagingApi('GET', '/v1/packages', null);
  const idea = data.items.find(({ titleEn }) => /Ubud culture escape/i.test(titleEn));
  assert(idea?.slug && idea.content, 'Ubud package is not published');
  return idea;
}

async function packagesFlow() {
  const published = await packageDefaults();
  const originalHotel = published.content.selections?.hotelSlug;
  assert.equal(originalHotel, 'ubud-capella-ubud');
  await openPreview();
  await button(/^Packages$/i);
  await findAndClick(/Ubud culture escape/i, undefined, false);
  await page.mouse.move(350, 565);
  await page.mouse.wheel(0, 1800);
  await pause(450);
  const controls = (await flutterTextRegions()).filter(({ label }) => /^Customize in Build$/i.test(label));
  if (controls.length) {
    const { x, y } = controls.at(-1);
    await page.mouse.click(x, y);
  } else {
    const customize = (await screenLines()).filter(({ text }) => /Customize in Build/i.test(text)).at(-1);
    assert(customize, 'Could not locate the last package card action');
    await page.mouse.click((customize.left + customize.right) / 4, (customize.top + customize.bottom) / 4);
  }
  if (!(await guestRefresh({ kind: 'package', package: published.slug }))) return;
  console.log('Packages: guest refresh and sign-in restored the Ubud intent.');
  await expectFlutterText(/Trip preview/i);
  await findAndClick(/^Stays$/i);
  await findAndClick(/Ubud Village Hotel/i);
  await saveAndReopen((draft) => {
    assert.equal(draft.constraints?.selections?.hotelSlug, 'ubud-village-hotel');
  });
  assert.deepEqual((await packageDefaults()).content, published.content);
  console.log('Packages: one edited private draft saved and reopened. Published defaults matched.');
}

async function enterBudget() {
  await enableFlutterSemantics();
  const input = page.getByRole('textbox').filter({ visible: true }).first();
  if (await input.count()) {
    await input.click({ force: true });
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText('95000');
    return;
  }
  const field = await screenMatch(/Enter.*(?:budget|amount)|^0 EGP$|^0$/i);
  await page.mouse.click((field.left + field.right) / 4, (field.top + field.bottom) / 4);
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText('95000');
}

async function openPhuketBuild() {
  await enableFlutterSemantics();
  const target = page.getByRole('button', { name: /^Build my journey$/i }).first();
  for (let i = 0; i < 12; i += 1) {
    if ((await target.count()) && await target.isEnabled()) {
      await target.dispatchEvent('click', { detail: 0 });
      await pause(400);
      if ((await flutterLabels()).some((label) => /Sign in to continue the trip you started/i.test(label))) {
        return;
      }
    }
    const lines = await screenLines();
    if (lines.some(({ text }) => /Sign in to continue the trip you started/i.test(text))) return;
    const printed = lines.find(({ text }) => /Build my journey/i.test(text));
    if (printed) {
      await page.mouse.click((printed.left + printed.right) / 4, (printed.top + printed.bottom) / 4);
      await pause(550);
    } else {
      await page.mouse.move(38, 380);
      await page.mouse.wheel(0, 300);
      await pause(350);
    }
  }
  throw new Error('The Phuket Build button did not open Profile');
}

async function exploreFlow() {
  await openPreview();
  await clickText(/Find your next destination/i);
  await page.keyboard.insertText('Phuket');
  const heading = await screenMatch(/^Destinations$/i, 40000);
  const row = (await screenLines()).find(({ text, top }) =>
    /^Phuket$/i.test(text) && top > heading.bottom);
  assert(row, 'Could not locate the Phuket search result below Destinations');
  const overview = page.waitForResponse((response) =>
    response.request().method() === 'GET' &&
    apiResponse(response, /^[/]v1[/]destinations[/]phuket$/), { timeout: 25000 });
  await page.mouse.click((row.left + row.right) / 4, (row.top + row.bottom) / 4);
  assert((await overview).ok(), 'The Phuket overview did not load');
  await openPhuketBuild();
  if (!(await guestRefresh({ kind: 'destination', area: 'phuket', group: 'thailand' }))) return;
  await expectFlutterText(/Phuket/i);
  console.log('Explore: guest refresh and sign-in restored the Phuket intent.');
  await findAndClick(/^Continue$/i);
  // Stay in Phuket and use a changed budget with Cairo departure.
  await findAndClick(/^Flexible$/i);
  const nightsY = await findAndClick(/^Nights$/i, undefined, false);
  for (let night = 0; night < 3; night += 1) {
    await page.mouse.click(page.viewportSize().width - 59, nightsY);
    await pause(120);
  }
  await findAndClick(/^Continue$/i);
  await findAndClick(/^Continue$/i);
  await enterBudget();
  const departure = await findAndClick(/^Departure city$/i, { x: 35, y: 650 }, false);
  await page.mouse.click(page.viewportSize().width / 2, departure + 10);
  const search = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return apiResponse(response, /^[/]v1[/]geo[/]cities$/) &&
      url.searchParams.get('q')?.toLowerCase() === 'cairo';
  }, { timeout: 25000 });
  await page.keyboard.insertText('Cairo');
  assert((await search).ok(), 'Cairo city lookup did not load');
  await expectFlutterText(/Cairo.*Egypt/i);
  await page.keyboard.press('Enter');
  await expectFlutterText(/Selected: Cairo/i);
  console.log('Explore: set the budget to EGP 95,000 and selected Cairo.');
  await findAndClick(/^Continue$/i);
  await findAndClick(/^Continue$/i);
  await findAndClick(/^See trip preview$/i);
  const phuketPreview = /Your days in Phuket/i;
  await expectFlutterText(phuketPreview, 45000);
  await saveAndReopen((draft) => {
    const answers = draft.content?.answers ??
      draft.draft?.constraints?.answers ?? draft.constraints?.answers;
    assert.equal(answers?.destination, 'phuket');
    assert.equal(answers?.budgetAmountMinor, 9500000);
    assert.equal(answers?.departureAirportCode, 'CAI');
  }, phuketPreview);
  console.log('Explore: one edited Phuket draft saved and reopened.');
}

try {
  const bundle = await page.request.get(staging + 'main.dart.js?revision=' + revision);
  assert(bundle.ok() && (await bundle.text()).includes(revision), 'Expected deployed web revision was not served');
  console.log('Verified deployed web revision ' + revision);
  const flows = [['Packages', packagesFlow], ['Explore', exploreFlow]];
  const only = process.env.HELM_GUEST_FLOW || 'both';
  for (const [flow, run] of flows.filter(([name]) => only === 'both' || only === name.toLowerCase())) {
    try {
      await run();
    } catch (error) {
      console.error(flow + ' verification failed: ' + safeError(error));
      const labels = [...await flutterLabels().catch(() => []),
        ...(await screenLines().catch(() => [])).map(({ text }) => text)];
      console.error('Relevant visible controls: ' + [...new Set(labels)].filter((label) =>
        /Thailand|Phuket|Packages|Customize|Profile|Trip preview|Stays|Budget|When shall|Question [1-6]|Continue|journeys/i.test(label) &&
        !label.includes(login.email) && !label.includes(login.password)).slice(0, 14).join(' | '));
      process.exitCode = 1;
    } finally {
      for (const id of unpaidDrafts) {
        try {
          const path = draftListPath + '/' + id;
          await stagingApi('DELETE', path, token, undefined, [200, 204]);
          const { status } = await stagingApi('GET', path, token, undefined, [404]);
          assert.equal(status, 404);
          console.log(flow + ': removed this run’s disposable draft ' + id);
        } catch {
          console.error(flow + ': could not verify cleanup for draft ' + id);
          process.exitCode = 1;
        }
      }
      unpaidDrafts.clear();
      await context.clearCookies();
      if (page.url().startsWith(staging)) {
        await page.evaluate(() => {
          localStorage.clear();
          sessionStorage.clear();
        });
      }
    }
  }
} finally {
  await browser.close();
}
