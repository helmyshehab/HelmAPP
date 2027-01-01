import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';

const staging = 'https://helmyshehab.github.io/HelmAPP/';
const api = 'https://helm-staging-api-ujqa.onrender.com';
const revision = process.env.HELM_EXPECTED_DEPLOY;
const fixtureBookingId = process.env.HELM_CAIRO_CANARY_BOOKING_ID;
const authOrigin = process.env.HELM_SUPABASE_URL?.replace(/\/$/, '');
const anonKey = process.env.HELM_SUPABASE_ANON_KEY;
const loginJson = process.env.HELM_CAIRO_JOURNEY_TEST_LOGIN;
const guid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
assert(/^[a-f0-9]{40}$/i.test(revision ?? ''), 'A full deployed web SHA is required');
assert(guid.test(fixtureBookingId ?? ''), 'Set the dedicated rehearsal booking ID');
assert(!['99752cd2-a5cf-4784-8755-17209a3bbae4', 'ed4c08f1-5b58-4952-a850-db1038b35445']
  .includes(fixtureBookingId), 'The demo and original QA194 are excluded from this rehearsal');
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

const runKey = 'qa194-canary-' + randomUUID();
const draftTitle = 'QA194 Refresh ' + runKey.slice(-8);
const { chromium } = await import('playwright');
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({
  viewport: { width: 720, height: 900 }, deviceScaleFactor: 2, serviceWorkers: 'block',
});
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

async function openSavedDraftRow(pattern) {
  await enableFlutterSemantics();
  await expectFlutterText(/Your journeys/i);
  await page.mouse.move(430, 540);
  await page.mouse.wheel(0, -5000);
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const row = page.getByRole('button', { name: pattern }).filter({ visible: true }).first();
    if (await row.count() === 1 && await row.isEnabled()) {
      await row.dispatchEvent('click', { detail: 0 });
      return;
    }
    const semanticRow = (await flutterTextRegions()).find(({ label }) => pattern.test(label));
    if (semanticRow) {
      await page.mouse.click(semanticRow.x, semanticRow.y);
      return;
    }
    const paintedRow = (await screenLines()).find(({ text }) => pattern.test(text));
    if (paintedRow) {
      await page.mouse.click((paintedRow.left + paintedRow.right) / 4,
        (paintedRow.top + paintedRow.bottom) / 4);
      return;
    }
    await page.mouse.wheel(0, 320);
    await pause(350);
  }
  throw new Error('Build returned the exact draft ID but its saved row was not visible');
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

async function openConfirmedTripMode() {
  await enableFlutterSemantics();
  await page.mouse.move(430, 380);
  await page.mouse.wheel(0, -5000);
  if (await activateFlutterButton('Open Trip Mode')) {
    try {
      await expectFlutterText(/Demo Trip Mode/i, 6500);
      return;
    } catch {
      // A focused element may only be usable as a pointer target in this engine.
      const button = page.getByRole('button', { name: 'Open Trip Mode', exact: true });
      if (await button.count() === 1) {
        await button.click({ force: true, timeout: 5000 });
        await expectFlutterText(/Demo Trip Mode/i);
        return;
      }
    }
  }
  await findInList(/Open\s*Trip\s*Mode/i, true);
  await expectFlutterText(/Demo Trip Mode/i);
}

async function findInList(pattern, click = false) {
  for (let i = 0; i < 12; i += 1) {
    const line = (await screenLines()).find(({ text }) => pattern.test(text));
    if (line) {
      if (click) await page.mouse.click((line.left + line.right) / 4, (line.top + line.bottom) / 4);
      return line;
    }
    await page.mouse.move(430, 540);
    await page.mouse.wheel(0, 340);
    await pause(420);
  }
  throw new Error('Missing visible list item ' + pattern);
}

async function openShellTab(label) {
  await page.goto(staging + '?journey=' + runKey, {
    waitUntil: 'domcontentloaded', timeout: 45000,
  });
  await screenMatch(/Preview/i, 45000);
  await clickText(label);
}

function expectFixtureLeg(booking, key, from, to, flightNumber, departureAt, arrivalAt) {
  const rows = (booking.services ?? []).filter((item) => item.serviceKey === key);
  assert.equal(rows.length, 1, 'Expected exactly one service for ' + key);
  const [leg] = rows;
  assert.equal(leg.status, 'confirmed');
  assert.equal(leg.details?.departureAirport, from);
  assert.equal(leg.details?.arrivalAirport, to);
  assert.equal(leg.details?.flightNumber, flightNumber);
  assert.equal(leg.details?.departureAt, departureAt);
  assert.equal(leg.details?.arrivalAt, arrivalAt);
}

function plannerRequest() {
  const start = new Date(Date.now() + 70 * 24 * 60 * 60 * 1000);
  const end = new Date(start.getTime() + 6 * 24 * 60 * 60 * 1000);
  return {
    destination: 'bangkok', dateMode: 'exact', checkIn: start.toISOString().slice(0, 10),
    checkOut: end.toISOString().slice(0, 10), adults: 2, interests: ['food', 'nature'],
    departureAirportCode: 'CAI', budgetCurrency: 'EGP', displayCurrency: 'EGP',
    budgetAmountMinor: 12000000, budgetKind: 'target',
    budgetInclusions: ['stays', 'flights', 'transfers', 'activities'],
    segments: [
      { destination: 'bangkok', nights: 3, stayAreaSlug: 'sukhumvit' },
      { destination: 'phuket', nights: 3, stayAreaSlug: 'patong' },
    ],
    clientRequestKey: runKey + '-preview',
  };
}

function isApiResponse(response, path) {
  const url = new URL(response.url());
  return url.origin === api && url.pathname === path;
}

function rememberUnpaidDraft(id, fixtureDraftId) {
  assert(guid.test(id ?? '') && id !== fixtureDraftId, 'Expected a disposable unpaid draft ID');
  unpaidDrafts.add(id);
}

try {
  await page.goto(staging + '?journey=' + runKey, { waitUntil: 'domcontentloaded', timeout: 45000 });
  const bundle = await page.request.get(staging + 'main.dart.js?revision=' + revision);
  assert(bundle.ok() && (await bundle.text()).includes(revision), 'Expected deployed revision was not served');
  await screenMatch(/\bPreview\b/i, 45000);

  phase = 'sign in as the approved QA194 traveler';
  await clickText(/^Profile$/i);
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
  assert.equal(loginResponse?.status(), 200, 'Supabase password sign-in did not return HTTP 200');

  const session = await loginResponse.json();
  assert(session.access_token && session.user?.id === login.id, 'Wrong traveler session');
  token = session.access_token;

  phase = 'verify retained QA194 booking';
  const bookingPath = '/v1/trips/demo-bookings/' + fixtureBookingId;
  const { data: booking } = await stagingApi('GET', bookingPath, token);
  assert(booking.mockPayment === true && booking.bookingKind === 'thailand_combo',
    'The retained fixture must be a Thailand mock booking');
  assert.equal(booking.fulfillmentStatus, 'confirmed');
  expectFixtureLeg(booking, 'combo-flight-outbound', 'CAI', 'BKK', 'MS960',
    '2027-04-10T08:00:00+02:00', '2027-04-10T20:30:00+07:00');
  expectFixtureLeg(booking, 'combo-flight-domestic', 'BKK', 'HKT', 'PG271',
    '2027-04-13T09:15:00+07:00', '2027-04-13T10:40:00+07:00');
  expectFixtureLeg(booking, 'combo-flight-return', 'HKT', 'CAI', 'MS963',
    '2027-04-16T18:15:00+07:00', '2027-04-17T01:45:00+02:00');
  const days = booking.constraints?.itinerary?.tripMode?.days ?? [];
  assert.equal(days.length, 7);
  assert.equal(days[0].city, 'bangkok');
  assert.equal(days[3].city, 'phuket');

  phase = 'open retained Trip Brief';
  await openShellTab(/^Trips$/i);
  await findInList(new RegExp(booking.services.length + ' of ' + booking.services.length + ' services confirmed', 'i'), true);
  await screenMatch(/^Confirmed.*Balance due$|^Paid in full$/i);
  // Trip Brief renders from the list response. Refresh proves the browser
  // opened the retained booking even when two cards share a title.
  await Promise.all([
    page.waitForResponse((response) => isApiResponse(response, bookingPath) && response.ok(),
      { timeout: 45000 }),
    page.mouse.click(page.viewportSize().width - 24, 32),
  ]);
  // Confirm both clocks in Trip Brief before comparing the itinerary.
  await findInList(/Apr\s*13,?\s*2027.*9:15\s*AM.*Thailand time/i);
  await findInList(/Apr\s*13,?\s*2027.*10:40\s*AM.*Thailand time/i);

  phase = 'compare confirmed clocks in Trip Mode';
  await openConfirmedTripMode();
  for (let day = 1; day <= 7; day += 1) {
    const city = day < 4 ? 'Bangkok' : 'Phuket';
    await expectFlutterText(new RegExp('Day\\s*' + day + '\\s*in\\s*' + city + '\\s*of\\s*7', 'i'));
    if (day === 4) {
      await expectFlutterText(/BKK\s*[^A-Z0-9]*\s*HKT/i);
      await expectFlutterText(/9:15\s*AM.*Thailand time/i);
      await expectFlutterText(/10:40\s*AM.*Thailand time/i);
      assert(!(await screenLines()).some(({ text }) => /10:00\s*[-–—]\s*13:00/.test(text)),
        'Day 4 still shows the sample flight window');
    }
    if (day === 7) {
      await expectFlutterText(/HKT\s*[^A-Z0-9]*\s*CAI/i);
      await expectFlutterText(/6:15\s*PM.*Phuket time/i);
      assert(!(await screenLines()).some(({ text }) => /Return flight details pending/i.test(text)),
        'A confirmed return still shows pending copy');
    } else {
      if (!(await activateFlutterButton('Next day'))) await clickText(/Next day/i);
    }
  }
  console.log('Verified the retained booking: seven days, confirmed Day 4 clocks, and the Day 7 return.');

  phase = 'create a disposable unpaid planner draft';
  const request = plannerRequest();
  const { data: plan } = await stagingApi('POST', '/v1/planner/personalize', token, request);
  assert(plan.previewToken && plan.estimate?.completeness?.isComplete, 'Expected a complete mock preview');
  const { data: saved } = await stagingApi(
    'POST', '/v1/planner/previews/' + encodeURIComponent(plan.previewToken) + '/save', token,
    { clientRequestKey: runKey + '-save', title: draftTitle },
  );
  const draftId = saved.draft?.id ?? saved.id;
  rememberUnpaidDraft(draftId, booking.draftId);
  const { data: reopened } = await stagingApi('GET', '/v1/planner/drafts/' + draftId, token);
  assert.equal(reopened.content?.answers?.departureAirportCode, 'CAI');

  phase = 'refresh the saved Cairo draft from Build';
  const draftListResponse = page.waitForResponse((response) =>
    isApiResponse(response, '/v1/trips/drafts') && response.request().method() === 'GET' &&
    response.ok(), { timeout: 45000 });
  const [buildList] = await Promise.all([draftListResponse, openShellTab(/^Build$/i)]);
  assert((await buildList.json()).items?.some(({ id, title }) => id === draftId && title === draftTitle),
    'Build did not list the exact disposable Cairo draft');
  await openSavedDraftRow(new RegExp('QA194\\s*Refresh\\s+' + runKey.slice(-8), 'i'));
  await clickText(/^Details$/i);
  const refreshResponse = page.waitForResponse((response) =>
    isApiResponse(response, '/v1/planner/personalize') &&
    response.request().method() === 'POST', { timeout: 55000 });
  await Promise.all([refreshResponse, (async () => {
    if (reopened.refreshNeeded) {
      await findInList(/Review updated plan/i, true);
    } else {
      await findInList(/Edit answers/i, true);
      await clickText(/Update preview/i);
    }
  })()]);
  const refreshed = await refreshResponse;
  assert(refreshed.ok(), 'Saved draft refresh returned HTTP ' + refreshed.status());
  const refreshedPlan = await refreshed.json();
  assert(refreshedPlan.estimate?.completeness?.isComplete && refreshedPlan.outcome === 'validated_complete',
    'Saved Cairo refresh did not return a complete planner preview');
  const refreshRequest = refreshed.request().postDataJSON();
  assert.equal(refreshRequest.departureAirportCode, 'CAI');
  assert.equal(refreshRequest.adults, 2);
  assert.equal(refreshRequest.checkIn, request.checkIn);
  assert.equal(refreshRequest.checkOut, request.checkOut);
  assert.deepEqual(refreshRequest.segments.map(({ destination, nights }) => ({ destination, nights })),
    request.segments.map(({ destination, nights }) => ({ destination, nights })));
  if (reopened.refreshNeeded) {
    await clickText(/^Details$/i);
    await findInList(/Accept updated plan/i, true);
  }

  phase = 'verify mock checkout without a payment';
  const offerResponse = page.waitForResponse((response) =>
    isApiResponse(response, '/v1/planner/checkout/prepare') &&
    response.request().method() === 'POST', { timeout: 55000 });
  await enableFlutterSemantics();
  await Promise.all([offerResponse, (async () => {
    if (!(await activateFlutterButton(/Proceed to payment/i))) {
      await page.mouse.move(430, 540);
      await page.mouse.wheel(0, -5000);
      await findInList(/Proceed to payment/i, true);
    }
  })()]);
  const prepared = await offerResponse;
  assert(prepared.ok(), 'Checkout preparation returned HTTP ' + prepared.status());
  const offer = await prepared.json();
  rememberUnpaidDraft(offer.draftId, booking.draftId);
  assert.equal(offer.frozenPreview?.bookingKind, 'thailand_combo');
  assert.equal(offer.frozenPreview?.mockPayment, true);
  assert.equal(offer.frozenPreview?.payment?.mockPayment, true);
  await screenMatch(/Mock payment.*no real charge/i);
  console.log('Verified saved Cairo refresh and reached the mock checkout without recording a payment.');
} catch (error) {
  let safe = String(error?.message ?? error);
  for (const value of [login.email, login.password]) safe = safe.replaceAll(value, '[redacted]');
  if (phase === 'compare confirmed clocks in Trip Mode') {
    const diagnostics = [...await flutterLabels().catch(() => []),
      ...(await screenLines().catch(() => [])).map(({ text }) => text)];
    console.error('Visible itinerary text: ' + [...new Set(diagnostics)].filter((text) =>
      /Trip Mode|Day [1-7]|Bangkok|Phuket|Previous day|Next day/i.test(text) &&
      !text.includes(login.email) && !text.includes(login.password)).slice(0, 12).join(' | '));
  }
  if (phase === 'verify mock checkout without a payment') {
    const diagnostics = [...await flutterLabels().catch(() => []),
      ...(await screenLines().catch(() => [])).map(({ text }) => text)];
    console.error('Visible draft controls: ' + [...new Set(diagnostics)].filter((text) =>
      /Trip preview|Your journeys|Edit answers|Update preview|Accept updated plan|Proceed to payment|Mock payment|budget/i.test(text) &&
      !text.includes(login.email) && !text.includes(login.password)).slice(0, 12).join(' | '));
  }
  console.error(phase + ' failed: ' + safe.replace(/\/v1\/planner\/previews\/[^ /]+/g,
    '/v1/planner/previews/[token]').slice(0, 1000));
  process.exitCode = 1;
} finally {
  // Only drafts whose IDs came from this run's own save/prepare responses are eligible.
  for (const draftId of unpaidDrafts) {
    try {
      await stagingApi('DELETE', '/v1/trips/drafts/' + draftId, token, undefined, [200, 204, 404]);
    } catch {
      console.error('Cleanup failed for this run’s unpaid draft ' + draftId);
      process.exitCode = 1;
    }
  }
  await browser.close();
}
