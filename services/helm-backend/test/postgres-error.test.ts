import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isAlreadyPresentMigrationError,
  migrationFailureMessage,
  postgresErrorFields,
} from '../src/common/errors/postgres-error.ts';

test('postgresErrorFields keeps the SQLSTATE and drops the driver query text', () => {
  const failure = Object.assign(new Error('Failed query: select password from secrets\nparams: secret'), {
    cause: Object.assign(new Error('relation "planner.activity_hotel_pickups" does not exist'), {
      code: '42P01',
      schema: 'planner',
      table: 'activity_hotel_pickups',
    }),
  });

  const fields = postgresErrorFields(failure);
  assert.equal(fields?.pgCode, '42P01');
  assert.equal(fields?.pgSchema, 'planner');
  assert.equal(fields?.pgTable, 'activity_hotel_pickups');
  assert.equal(fields?.pgMessage, 'relation "planner.activity_hotel_pickups" does not exist');
  assert.equal(JSON.stringify(fields).includes('password'), false);
  assert.equal(JSON.stringify(fields).includes('Failed query'), false);
});

test('duplicate objects are treated as already migrated', () => {
  const duplicate = Object.assign(new Error('policy "preview_sessions_owner_select" already exists'), {
    code: '42710',
  });
  assert.equal(isAlreadyPresentMigrationError(duplicate), true);
  assert.equal(isAlreadyPresentMigrationError(Object.assign(new Error('missing'), { code: '42P01' })), false);
});

test('migration failures name the file and SQLSTATE without query text', () => {
  const failure = Object.assign(new Error('Failed query: insert into secrets values ($1)'), {
    cause: Object.assign(new Error('relation "planner.preview_sessions" does not exist'), {
      code: '42P01',
    }),
  });
  const message = migrationFailureMessage('20261206122000_planner_personalization.sql', failure);
  assert.match(message, /20261206122000_planner_personalization\.sql/);
  assert.match(message, /42P01/);
  assert.equal(message.includes('secrets'), false);
  assert.equal(message.includes('Failed query'), false);
});
