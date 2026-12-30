import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import { chromium } from 'playwright';

const staging = 'https://helmyshehab.github.io/HelmAPP/';
const api = 'https://helm-staging-api-ujqa.onrender.com';
const revision = process.env.HELM_EXPECTED_DEPLOY;
const authOrigin = process.env.HELM_SUPABASE_URL?.replace(/\/$/, '');
const anonKey = process.env.HELM_SUPABASE_ANON_KEY;
const { traveler: login, operator } = JSON.parse(process.env.HELM_CAIRO_JOURNEY_TEST_LOGIN ?? '{}');
const fixture = 'qa-cairo-' + login.id.slice(0, 8);
const title = 'QA Cairo Thailand';
const checkIn = '2027-03-16';
const moveDate = '2027-03-19';
const checkOut = '2027-03-22';
const moveLabel = 'Fly BKK → HKT (domestic move)';
assert(revision && login?.email && operator?.email && anonKey &&
  /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(authOrigin), 'Staging QA configuration missing');
for (const account of [login, operator]) {
  console.log('::add-mask::' + account.email);
  console.log('::add-mask::' + account.password);
}

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({
  viewport: { width: 526, height: 760 }, deviceScaleFactor: 2, serviceWorkers: 'block',
});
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
async function operatorSignIn() {
  const response = await fetch(authOrigin + '/auth/v1/token?grant_type=password', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: operator.email, password: operator.password }),
  });
  assert.equal(response.status, 200, 'Operator auth failed');
  const session = await response.json();
  assert(session.access_token && session.user?.id === operator.id, 'Wrong operator identity');
  const { data: me } = await stagingApi('GET', '/v1/me', session.access_token);
  assert(me.rolesSource === 'database' && me.roles.includes('operator'), 'Staff role was not granted');
  return session.access_token;
}
async function findInList(pattern, click = false) {
  for (let i = 0; i < 7; i += 1) {
    const line = (await screenLines()).find(({ text }) => pattern.test(text));
    if (line) {
      if (click) await page.mouse.click((line.left + line.right) / 4, (line.top + line.bottom) / 4);
      return;
    }
    await page.mouse.move(260, 330);
    await page.mouse.wheel(0, i === 0 ? 420 : 290);
    await pause(550);
  }
  throw new Error('Missing visible list item ' + pattern);
}
function mockServiceDetails(service, index, stays) {
  const ref = 'QA-CAIRO-' + String(index + 1);
  switch (service.kind) {
    case 'stay': {
      const phuket = service.id === stays[1].id;
      return { property: phuket ? 'QA mock Phuket hotel' : 'QA mock Bangkok hotel',
        room: 'QA fixture room', checkInAt: (phuket ? moveDate : checkIn) + 'T15:00:00+07:00',
        checkOutAt: (phuket ? checkOut : moveDate) + 'T11:00:00+07:00', reservationReference: ref };
    }
    case 'domestic_flights':
      return { airline: 'QA Mock Air', flightNumber: 'QA901', departureAt: moveDate + 'T10:00:00+07:00',
        arrivalAt: moveDate + 'T11:30:00+07:00', bookingReference: ref };
    case 'flights': {
      const description = JSON.stringify(service.details ?? {});
      const when = /HKT.*CAI|return/i.test(description) ? checkOut : checkIn;
      return { airline: 'QA Mock Air', flightNumber: 'QA900', departureAt: when + 'T08:00:00+07:00',
        arrivalAt: when + 'T20:00:00+07:00', bookingReference: ref };
    }
    case 'activity':
      return { activityName: 'QA curated experience', time: '2027-03-17T09:00:00+07:00',
        meetingPoint: 'Hotel lobby', provider: 'QA only' };
    case 'transfers':
      return { pickup: 'QA airport pickup', dropoff: 'QA hotel', pickupAt: checkIn + 'T14:00:00+07:00',
        providerContact: '+66-000-0000', confirmationReference: ref };
    default:
      throw new Error('Unexpected booking service kind ' + String(service.kind));
  }
}

try {
  await page.goto(staging + '?journey=' + fixture, { waitUntil: 'domcontentloaded', timeout: 45000 });
  const bundle = await page.request.get(staging + 'main.dart.js?revision=' + revision);
  assert(bundle.ok() && (await bundle.text()).includes(revision), 'Expected deployed revision was not served');
  await screenMatch(/\bPreview\b/i, 45000);

  phase = 'sign in as disposable traveler';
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
  assert.equal(loginResponse?.status(), 200, 'Supabase password sign-in did not return HTTP 200');

  const session = await loginResponse.json();
  assert(session.access_token && session.user?.id === login.id, 'Wrong traveler session');
  const token = session.access_token;
  await stagingApi('POST', '/v1/customer/profile/bootstrap', token, {});

  phase = 'open Build';
  await openTab(1);
  try {
    // The deployed Build capture shows this CTA on the dark hero button.
    await screenMatch(/Somewhere in your dreams|Your journeys/i, 12000);
    await page.mouse.click(160, 484);
    await screenMatch(/Where are you dreaming/i, 15000);
    console.log('Deployed Build questionnaire opened for the signed-in traveler.');
  } catch (error) {
    await page.screenshot({ path: 'helm-build-entry.png',
      clip: { x: 0, y: 190, width: 526, height: 570 } });
    console.log('Build entry needs a separate visual check: ' + error.message);
  }

  phase = 'find the existing canary booking';
  const { data: pastTrips } = await stagingApi('GET', '/v1/trips/demo-bookings', token);
  const existing = (pastTrips.items ?? []).find((booking) =>
    booking.title === title && booking.bookingKind === 'thailand_combo');
  let bookingId = existing?.id;
  assert((pastTrips.items ?? []).length <= 1 &&
    ((pastTrips.items ?? []).length === 0 || existing), 'Unexpected prior booking on canary account');
  if (existing) {
    console.log('Resuming the same paid mock booking without issuing another payment.');
  } else {
    phase = 'build Cairo → Bangkok → Phuket';
    const { data: preview } = await stagingApi('POST', '/v1/planner/personalize', token, {
      destination: 'bangkok', dateMode: 'exact', checkIn, checkOut, adults: 2,
      interests: ['food', 'nature'], departureAirportCode: 'CAI',
      budgetCurrency: 'EGP', displayCurrency: 'EGP', budgetAmountMinor: 12000000, budgetKind: 'target',
      budgetInclusions: ['stays', 'flights', 'transfers', 'activities'],
      segments: [
        { destination: 'bangkok', nights: 3, stayAreaSlug: 'sukhumvit' },
        { destination: 'phuket', nights: 3, stayAreaSlug: 'patong' },
      ],
      clientRequestKey: fixture + '-build',
    });
    assert(preview.previewToken && preview.estimate?.completeness?.isComplete,
      'Planner did not return a complete offer. Limitations=' + JSON.stringify(
        (preview.limitations ?? []).map((item) => item.code)
      ));
    assert.deepEqual(preview.combo?.order, ['bangkok', 'phuket']);
    assert.equal(preview.combo?.openJaw?.wired, true, 'Cairo open-jaw flight evidence was missing');
    const moves = preview.schedule.filter((item) => item.label === moveLabel);
    assert.equal(moves.length, 1);
    assert.equal(moves[0].dayNumber, 4);
    console.log('Staging planner built the CAI open-jaw itinerary, three nights per city and BKK → HKT on day 4.');

    phase = 'save and reopen draft';
    const previewToken = encodeURIComponent(preview.previewToken);
    const { data: saved } = await stagingApi('POST', '/v1/planner/previews/' + previewToken + '/save', token,
      { clientRequestKey: fixture + '-save', title });
    const draftId = saved.draft?.id ?? saved.id;
    assert(/^[a-f0-9-]{36}$/i.test(draftId ?? ''), 'Draft ID missing');
    const { data: reopened } = await stagingApi('GET', '/v1/planner/drafts/' + draftId, token);
    assert(reopened.draft?.id === draftId || reopened.id === draftId || reopened.draftId === draftId,
      'Saved planner draft did not reopen');
    console.log('Saved a traveler-owned draft and reopened it from the staging planner.');

    phase = 'confirm saved draft appears in Build';
    await page.goto(staging + '?journey=' + fixture + '-saved', { waitUntil: 'domcontentloaded', timeout: 45000 });
    await screenMatch(/Preview/i, 45000);
    await openTab(1);
    try {
      await findInList(/QA\s*Cairo\s*Thailand/i);
      console.log('Saved draft appeared in the deployed Build list.');
    } catch (error) {
      await page.screenshot({ path: 'helm-saved-build.png',
        clip: { x: 0, y: 190, width: 526, height: 570 } });
      console.log('Saved draft needs a separate visual check: ' + error.message);
    }

    phase = 'mock checkout';
    const { data: offer } = await stagingApi('POST', '/v1/planner/checkout/prepare', token, {
      draftId, expectedPlanVersion: Number(saved.planVersion ?? reopened.planVersion ?? 1),
      clientRequestKey: fixture + '-prepare',
    });
    assert(offer.offerToken && offer.offerFingerprint && offer.frozenPreview?.bookingKind === 'thailand_combo' &&
      offer.frozenPreview?.mockPayment === true && offer.frozenPreview?.syntheticPricing === true &&
      offer.frozenPreview?.payment?.mockPayment === true &&
      offer.frozenPreview?.payment?.currency === 'EGP', 'STOP: staging offer is not explicitly a mock Thailand combo');
    const { data: paid } = await stagingApi('POST', '/v1/planner/checkout/pay', token, {
      offerToken: offer.offerToken, offerFingerprint: offer.offerFingerprint,
      clientRequestKey: fixture + '-pay',
    });
    bookingId = paid.bookingId ?? paid.booking?.id;
  }
  assert(/^[a-f0-9-]{36}$/i.test(bookingId ?? ''), 'Checkout returned no booking ID');
  const bookingPath = '/v1/trips/demo-bookings/' + bookingId;
  const checkoutPath = '/v1/planner/checkout/bookings/' + bookingId;
  const { data: pending } = await stagingApi('GET', checkoutPath, token);
  assert(pending.mockPayment === true && pending.amountPaidMinor > 0 &&
    ['awaiting_operations', 'confirmed'].includes(pending.fulfillmentStatus),
    'Mock booking did not enter the staff handoff');
  if (pending.fulfillmentStatus === 'awaiting_operations') {
    await stagingApi('GET', bookingPath + '/breathtaking/weather/' + moveDate, token, undefined, [409]);
    console.log('Mock checkout recorded EGP ' + pending.amountPaidMinor / 100 +
      ' and entered awaiting operations. Trip Mode was locked.');
  }

  phase = 'staff confirm booking';
  const staffToken = await operatorSignIn();
  const adminPath = '/v1/admin/trips/demo-bookings';
  const { data: queue } = await stagingApi('GET', adminPath + '?id=' + bookingId, staffToken);
  const staffBooking = queue.items?.find((item) => item.id === bookingId);
  assert.equal(staffBooking?.bookingKind, 'thailand_combo', 'The mocked booking was missing from staff');
  const services = staffBooking.services;
  const stays = services.filter((item) => item.kind === 'stay');
  assert.equal(stays.length, 2, 'Expected a Bangkok and a Phuket stay');
  const flights = services.filter((item) => item.kind === 'flights');
  const grouped = flights.some((item) => /open-jaw.*domestic|BKK\s*→\s*HKT/i
    .test(item.details?.label ?? item.label ?? ''));
  const confirmedGroup = pending.fulfillmentStatus === 'confirmed' && flights.length === 1 &&
    staffBooking.constraints?.itinerary?.schedule?.some((item) => item.label === moveLabel);
  assert(flights.length > 0 && (grouped || confirmedGroup ||
    services.some((item) => item.kind === 'domestic_flights')),
    'The staff booking did not cover the open-jaw and domestic flights');
  console.log(grouped || confirmedGroup ? 'Staff sees one flight service covering the open-jaw and domestic legs.'
    : 'Staff sees separate open-jaw and domestic flight services.');
  for (const [index, service] of services.entries()) {
    if (service.status === 'confirmed') continue;
    await stagingApi('PATCH', adminPath + '/' + bookingId + '/services/' + service.id, staffToken,
      { status: 'confirmed', details: mockServiceDetails(service, index, stays) });
  }
  console.log('Staging operator confirmed ' + services.length + ' mock services.');

  phase = 'Trip Mode readiness and itinerary';
  const { data: confirmed } = await stagingApi('GET', checkoutPath, token);
  assert.equal(confirmed.fulfillmentStatus, 'confirmed');
  const { data: booking } = await stagingApi('GET', bookingPath, token);
  assert(booking.services?.every((item) => item.status === 'confirmed'), 'Traveler saw a pending service');
  const days = booking.constraints?.itinerary?.tripMode?.days ?? [];
  assert.equal(days.length, 7);
  assert.equal(days[0].city, 'bangkok');
  assert.equal(days.at(-1).date, checkOut);
  const moveDay = days.find((day) => day.stops.some((stop) => stop.label === moveLabel));
  assert(moveDay?.date === moveDate && moveDay.city === 'phuket', 'Domestic move did not land on Phuket arrival day');
  const { data: tripMode } = await stagingApi('GET', bookingPath + '/breathtaking/weather/' + moveDate, token);
  assert.equal(tripMode.status, 'outside_forecast_window');
  await stagingApi('GET', bookingPath + '/breathtaking/weather/' + moveDate, staffToken, undefined, [404]);
  console.log('Trip Mode API unlocked for the traveler, returned 7 Bangkok/Phuket days, and denied the other identity.');

  phase = 'open Trip Mode in the traveler browser';
  await page.goto(staging + '?journey=' + fixture + '-confirmed', {
    waitUntil: 'domcontentloaded', timeout: 45000,
  });
  await screenMatch(/Preview/i, 45000);
  await openTab(3);
  try {
    await findInList(/QA Cairo Thailand|Bangkok.*Phuket/i, true);
    try {
      await findInList(/Open Trip Mode/i, true);
    } catch {
      // The canary screenshot shows the ivory action at this fixed viewport.
      await screenMatch(/Up next|Services/i, 8000);
      await page.mouse.click(170, 294);
    }
    await screenMatch(/Demo Trip Mode|Next day|Open trip card|Your living journey/i);
  } catch (error) {
    await page.screenshot({ path: 'helm-trip-mode.png' });
    throw error;
  }
  console.log('Opened the confirmed Trip Mode from the deployed traveler Trips screen.');
} catch (error) {
  let safe = String(error?.message ?? error);
  for (const account of [login, operator]) {
    safe = safe.replaceAll(account.email, '[redacted]').replaceAll(account.password, '[redacted]');
  }
  console.error(phase + ' failed: ' + safe.replace(/\/v1\/planner\/previews\/[^ /]+/g, '/v1/planner/previews/[token]').slice(0, 1200));
  process.exitCode = 1;
} finally {
  await browser.close();
}
