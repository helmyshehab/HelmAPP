import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { appendFileSync } from 'node:fs';

const origin = 'https://helm-staging-api-ujqa.onrender.com';
const auth = 'https://fgogrdeoultnloykalnc.supabase.co';
const preview = 'https://helmyshehab.github.io/HelmAPP/';
const title = 'HELM Cairo browser canary fixture';
const checkIn = '2027-04-10';
const moveDay = '2027-04-13';
const checkOut = '2027-04-16';
const guid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const reservedBookings = new Set([
  '99752cd2-a5cf-4784-8755-17209a3bbae4',
  'ed4c08f1-5b58-4952-a850-db1038b35445',
]);
const reservedDraft = '83e859bf-d1da-4489-89b1-37427fe3c3f6';
const flightLegs = {
  'combo-flight-outbound': ['MS960', 'CAI', 'BKK',
    '2027-04-10T08:00:00+02:00', '2027-04-10T20:30:00+07:00'],
  'combo-flight-domestic': ['PG271', 'BKK', 'HKT',
    '2027-04-13T09:15:00+07:00', '2027-04-13T10:40:00+07:00'],
  'combo-flight-return': ['MS963', 'HKT', 'CAI',
    '2027-04-16T18:15:00+07:00', '2027-04-17T01:45:00+02:00'],
};

let phase = 'validate staging-only configuration';

function login(variable, name) {
  let value;
  try {
    value = JSON.parse(process.env[variable] ?? '')[name];
  } catch {
    throw Error('Set ' + variable + ' with the approved ' + name + ' login');
  }
  assert(value && guid.test(value.id ?? '') && typeof value.email === 'string' &&
    value.email && typeof value.password === 'string' && value.password &&
    !/[\r\n]/.test(value.email + value.password), 'Invalid ' + name + ' credential fields');
  for (const secret of [value.email, value.password]) {
    console.log('::add-mask::' + secret.replaceAll('%', '%25'));
  }
  return value;
}

async function json(method, url, headers, body, label) {
  const response = await fetch(url, {
    method,
    headers: {
      Accept: 'application/json',
      ...headers,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(45_000),
  });
  // Responses can contain access tokens, traveler details and offer tokens.
  assert(response.ok, label + ' returned HTTP ' + response.status);
  return response.json();
}

async function signIn(user, label, anonKey) {
  const session = await json('POST', auth + '/auth/v1/token?grant_type=password',
    { apikey: anonKey }, { email: user.email, password: user.password }, label + ' sign-in');
  assert(session.user?.id === user.id && typeof session.access_token === 'string' &&
    session.access_token, label + ' did not authenticate the configured user');
  console.log('::add-mask::' + session.access_token);
  return session.access_token;
}

function api(method, path, token, body) {
  const label = method + ' ' + path.replace(/\/planner\/previews\/[^/]+/g, '/planner/previews/[token]');
  return json(method, origin + path, { Authorization: 'Bearer ' + token }, body, label);
}

function assertOwnedFixture(booking) {
  assert(guid.test(booking.id ?? '') && !reservedBookings.has(booking.id) &&
    guid.test(booking.draftId ?? '') && booking.draftId !== reservedDraft &&
    booking.title === title && booking.bookingKind === 'thailand_combo' &&
    booking.mockPayment === true, 'The booking is not the dedicated mock fixture');
}

function confirmation(service, stayIndex) {
  const leg = flightLegs[service.serviceKey];
  if (leg) {
    const [flightNumber, departureAirport, arrivalAirport, departureAt, arrivalAt] = leg;
    return {
      airline: 'HELM CI mock', flightNumber, departureAirport, arrivalAirport, departureAt, arrivalAt,
      bookingReference: 'QA-CI-' + departureAirport + '-' + arrivalAirport,
    };
  }
  if (service.kind === 'stay') {
    assert(stayIndex === 0 || stayIndex === 1, 'Unexpected stay in the fixture');
    const first = stayIndex === 0;
    return {
      property: first ? 'Mock Bangkok stay' : 'Mock Phuket stay',
      room: 'QA room',
      checkInAt: (first ? checkIn : moveDay) + 'T15:00:00+07:00',
      checkOutAt: (first ? moveDay : checkOut) + 'T11:00:00+07:00',
      reservationReference: first ? 'QA-CI-STAY-BKK' : 'QA-CI-STAY-HKT',
    };
  }
  if (service.kind === 'transfers') {
    return {
      pickup: 'Bangkok airport', dropoff: 'Bangkok mock stay',
      pickupAt: checkIn + 'T21:00:00+07:00', providerContact: 'HELM QA only',
      confirmationReference: 'QA-CI-TRANSFER',
    };
  }
  assert(service.kind === 'activity', 'Unexpected service kind in the fixture');
  return {
    activityName: 'HELM QA activity', time: '2027-04-11T09:00:00+07:00',
    meetingPoint: 'Mock hotel lobby', provider: 'HELM QA only',
  };
}

async function loadFixture(travelerToken, bookingId) {
  assert(guid.test(bookingId) && !reservedBookings.has(bookingId), 'Invalid dedicated fixture resume ID');
  const booking = await api('GET', '/v1/trips/demo-bookings/' + bookingId, travelerToken);
  assertOwnedFixture(booking);
  assert.equal(booking.id, bookingId);
  return booking;
}

function arrivalStayAreas(booking) {
  const days = booking.constraints?.itinerary?.tripMode?.days;
  assert(days?.length === 7 && days[0].city === 'bangkok' && days[3].city === 'phuket',
    'The fixture must have the expected Bangkok and Phuket arrival days');
  const areas = [days[0].zone, days[3].zone];
  assert(areas.every(Boolean) && areas[0] !== areas[1], 'The fixture does not identify two distinct stay areas');
  const stayAreas = booking.services.filter(({ kind }) => kind === 'stay').map(({ lodgingSlug }) => lodgingSlug);
  assert.deepEqual(stayAreas.sort(), [...areas].sort(), 'Booked lodging rows do not match the arrival-day areas');
  return areas;
}

async function prepareBooking(travelerToken, requestKey) {
  const resumeId = process.env.HELM_REHEARSAL_BOOKING_ID;
  if (resumeId) {
    const booking = await loadFixture(travelerToken, resumeId);
    console.log('Resumed the exact dedicated fixture without another checkout.');
    return booking;
  }
  const { items } = await api('GET', '/v1/trips/demo-bookings', travelerToken);
  assert(Array.isArray(items) && items.length <= 1, 'This is not a dedicated traveler account');
  if (items.length) {
    assertOwnedFixture(items[0]);
    return items[0];
  }

  await api('POST', '/v1/customer/profile/bootstrap', travelerToken, {});
  const plan = await api('POST', '/v1/planner/personalize', travelerToken, {
    destination: 'bangkok', dateMode: 'exact', checkIn, checkOut, adults: 2,
    interests: ['food', 'nature'], departureAirportCode: 'CAI',
    budgetCurrency: 'EGP', displayCurrency: 'EGP', budgetAmountMinor: 12_000_000,
    budgetKind: 'target', budgetInclusions: ['stays', 'flights', 'transfers', 'activities'],
    segments: [
      { destination: 'bangkok', nights: 3, stayAreaSlug: 'sukhumvit' },
      { destination: 'phuket', nights: 3, stayAreaSlug: 'patong' },
    ],
    clientRequestKey: requestKey + '-preview',
  });
  assert(typeof plan.previewToken === 'string' && plan.estimate?.completeness?.isComplete,
    'No complete Cairo mock preview');
  const saved = await api('POST', '/v1/planner/previews/' + encodeURIComponent(plan.previewToken) + '/save',
    travelerToken, { clientRequestKey: requestKey + '-save', title });
  const draftId = saved.draft?.id ?? saved.id;
  assert(guid.test(draftId ?? '') && draftId !== reservedDraft, 'Expected the dedicated fixture draft');
  const draft = await api('GET', '/v1/planner/drafts/' + draftId, travelerToken);
  assert(draft.content?.answers?.departureAirportCode === 'CAI', 'Saved draft lost Cairo');
  const version = draft.planVersion ?? draft.draft?.planVersion;
  assert(Number.isInteger(version) && version > 0, 'Expected a versioned fixture draft');

  const offer = await api('POST', '/v1/planner/checkout/prepare', travelerToken, {
    draftId, expectedPlanVersion: version, clientRequestKey: requestKey + '-prepare',
  });
  assert(offer.draftId === draftId && !offer.requiresAcceptance &&
    offer.payment?.mockPayment === true && offer.frozenPreview?.mockPayment === true &&
    offer.frozenPreview?.bookingKind === 'thailand_combo' &&
    offer.frozenPreview?.payment?.mockPayment === true &&
    typeof offer.offerToken === 'string' && typeof offer.offerFingerprint === 'string',
    'Stopped before payment because the dedicated mock offer was not proven');
  console.log('Verified the complete mock offer and saved Cairo draft before the deposit.');
  const payRequest = {
    offerToken: offer.offerToken, offerFingerprint: offer.offerFingerprint,
    clientRequestKey: requestKey + '-pay',
  };
  const payment = await api('POST', '/v1/planner/checkout/pay', travelerToken, payRequest);
  assert(payment.mockPayment === true && guid.test(payment.bookingId ?? '') &&
    !reservedBookings.has(payment.bookingId), 'Expected one new mock booking');
  const replay = await api('POST', '/v1/planner/checkout/pay', travelerToken, payRequest);
  assert(replay.bookingId === payment.bookingId && replay.mockPayment === true,
    'Payment retry did not reuse the dedicated mock booking');
  const booking = await api('GET', '/v1/trips/demo-bookings/' + payment.bookingId, travelerToken);
  assertOwnedFixture(booking);
  assert.equal(booking.draftId, draftId);
  console.log('Verified mock checkout and its idempotent retry.');
  return booking;
}

async function confirmFixture(booking, staffToken, travelerToken) {
  assertOwnedFixture(booking);
  const path = '/v1/admin/trips/demo-bookings';
  const { items } = await api('GET', path + '?id=' + booking.id, staffToken);
  assert(items?.length === 1 && items[0].id === booking.id && items[0].title === title,
    'Staff did not load the exact dedicated mock booking');
  const services = items[0].services;
  const flights = services.filter(({ kind }) => ['flights', 'domestic_flights'].includes(kind));
  assert.deepEqual(flights.map(({ serviceKey }) => serviceKey).sort(), Object.keys(flightLegs).sort());
  assert.equal(services.filter(({ kind }) => kind === 'stay').length, 2);
  assert(services.every(({ id }) => guid.test(id)), 'Invalid service identifier');
  const areas = arrivalStayAreas(booking);
  const confirmations = services.map((service) => ({
    service,
    details: confirmation(service, areas.indexOf(service.lodgingSlug)),
  }));
  for (const { service, details } of confirmations) {
    if (service.status !== 'confirmed') {
      await api('PATCH', path + '/' + booking.id + '/services/' + service.id, staffToken,
        { status: 'confirmed', details });
    }
  }
  const ready = await api('GET', '/v1/trips/demo-bookings/' + booking.id, travelerToken);
  assertOwnedFixture(ready);
  assert(ready.fulfillmentStatus === 'confirmed' && ready.services.every(({ status }) =>
    status === 'confirmed'), 'Fixture did not reach confirmed fulfillment');
  const days = ready.constraints?.itinerary?.tripMode?.days;
  assert(days?.length === 7 && days[0].city === 'bangkok' && days[3].city === 'phuket',
    'The confirmed itinerary does not have the expected seven days');
  console.log('Staff confirmed the mock itinerary and all three flight legs independently.');
}

async function verifySupport(booking, travelerToken, staffToken, requestKey) {
  assertOwnedFixture(booking);
  const travelerPath = '/v1/support/threads/by-booking/' + booking.id;
  const question = 'HELM checkout rehearsal. Can you confirm the Bangkok airport pickup?';
  const reply = 'HELM staging reply. The mock pickup appears in the Trip Brief.';
  const opened = await api('POST', travelerPath + '/messages', travelerToken,
    { body: question, clientRequestKey: requestKey + '-support-question' });
  assert(guid.test(opened.id ?? '') && opened.bookingId === booking.id,
    'Support did not attach to the dedicated booking');
  const staffPath = '/v1/admin/support/threads/' + opened.id;
  const thread = await api('GET', staffPath, staffToken);
  assert(thread.bookingId === booking.id && thread.messages?.some(({ body }) => body === question),
    'Staff cannot read the traveler message on the dedicated booking');
  await api('POST', staffPath + '/messages', staffToken,
    { body: reply, clientRequestKey: requestKey + '-support-reply' });
  const result = await api('GET', travelerPath, travelerToken);
  assert(result.bookingId === booking.id && result.messages.filter(({ body }) => body === question).length === 1 &&
    result.messages.filter(({ body }) => body === reply).length === 1,
    'Traveler did not receive one reply on the exact booking');
  console.log('Traveler and staff confirmed the booking-linked support exchange.');
}

try {
  const mode = process.env.HELM_REHEARSAL_MODE;
  assert(['credentials', 'fresh-and-canary'].includes(mode), 'Choose an explicit rehearsal mode');
  const revision = process.env.HELM_EXPECTED_DEPLOY;
  assert(/^[a-f0-9]{40}$/.test(revision ?? ''), 'Pass the full deployed Pages SHA');
  const anonKey = process.env.HELM_SUPABASE_ANON_KEY;
  assert(process.env.HELM_SUPABASE_URL?.replace(/\/$/, '') === auth && anonKey,
    'The configured Supabase project is not Helm staging');
  const traveler = login('HELM_CAIRO_JOURNEY_TEST_LOGIN', 'traveler');
  const hasStaff = Boolean(process.env.HELM_CAIRO_JOURNEY_TEST_STAFF_LOGIN);
  assert(mode === 'credentials' || hasStaff, 'Provide a separate authorized staging staff login before checkout');
  const staff = hasStaff ? login('HELM_CAIRO_JOURNEY_TEST_STAFF_LOGIN', 'staff') : null;
  assert(staff?.id !== traveler.id, 'Staff and traveler must be different users');

  phase = 'verify the published staging release';
  const bundle = await fetch(preview + 'main.dart.js?rehearsal=' + revision, {
    redirect: 'error', signal: AbortSignal.timeout(40_000),
  });
  assert(bundle.ok && (await bundle.text()).includes(revision), 'Staging does not serve the selected Pages SHA');

  phase = 'verify authorized staging identities';
  const travelerToken = await signIn(traveler, 'Traveler', anonKey);
  const me = await api('GET', '/v1/me', travelerToken);
  assert(me.userId === traveler.id && me.roles?.length === 1 && me.roles[0] === 'customer',
    'Expected a dedicated customer account with no staff privileges');
  let staffToken;
  if (staff) {
    staffToken = await signIn(staff, 'Staff', anonKey);
    const operator = await api('GET', '/v1/me', staffToken);
    assert(operator.userId === staff.id && operator.roles?.some((role) =>
      ['operator', 'administrator', 'super-administrator'].includes(role)), 'Staff authorization is missing');
    const result = await api('GET', '/v1/admin/trips/demo-bookings?id=' + randomUUID(), staffToken);
    assert(result.items?.length === 0, 'Staff isolation preflight did not return an empty exact lookup');
  }
  console.log(staffToken ? 'Traveler and staff credentials verified.' : 'Traveler credential verified. Staff was not supplied.');

  const fixtureId = process.env.HELM_REHEARSAL_BOOKING_ID;
  if (mode === 'credentials' && fixtureId) {
    phase = 'verify arrival-day areas for the retained mock fixture';
    const fixture = await loadFixture(travelerToken, fixtureId);
    arrivalStayAreas(fixture);
    console.log('The existing fixture has one matching Bangkok stay and one matching Phuket stay.');
  }

  if (mode === 'fresh-and-canary') {
    const key = 'helm-cairo-fixture-' + traveler.id;
    phase = 'create or resume the dedicated mock checkout';
    const booking = await prepareBooking(travelerToken, key);
    console.log('Dedicated mock fixture booking: ' + booking.id);
    phase = 'confirm independent services for the dedicated fixture';
    await confirmFixture(booking, staffToken, travelerToken);
    phase = 'verify the dedicated booking support exchange';
    await verifySupport(booking, travelerToken, staffToken, key);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'booking_id=' + booking.id + '\n');
  }
} catch (error) {
  // Assertion messages above are controlled. Never print raw auth or API payloads.
  const message = error?.name === 'AssertionError' ||
    /^Set HELM_CAIRO_JOURNEY_TEST_(?:STAFF_)?LOGIN/.test(error?.message ?? '')
    ? error.message
    : 'The staging request could not be completed.';
  console.error(phase + ': ' + message);
  process.exitCode = 1;
}
