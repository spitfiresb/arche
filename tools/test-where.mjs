import assert from 'node:assert/strict';
import { test } from 'node:test';
import { onRequestPost } from '../functions/api/where.js';

const TOKEN = 'test-token';

function setup() {
  const writes = [];
  const db = {
    prepare: (sql) => ({
      bind: (...args) => ({ run: async () => { writes.push({ sql, args }); return {}; } }),
      run: async () => { writes.push({ sql, args: [] }); return { meta: { changes: 1 } }; },
    }),
  };
  const send = async (body, token = TOKEN) => {
    const response = await onRequestPost({
      request: new Request('https://example.test/api/where', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
      env: { PULSE_DB: db, WHERE_TOKEN: TOKEN },
    });
    return { status: response.status, body: await response.json() };
  };
  return { send, writes };
}

test('a phone check-in saves the venue without a map lookup', async (t) => {
  const lookup = t.mock.method(globalThis, 'fetch', async () => { throw new Error('no network'); });
  const { send, writes } = setup();
  const result = await send({ venue: '  Example\n Coffee ', city: 'Hoboken' });
  assert.equal(result.status, 200);
  assert.deepEqual(writes[0].args, ['Example Coffee', 'Hoboken', null]);
  assert.equal(lookup.mock.callCount(), 0);
});

test('boroughs are published as New York', async () => {
  for (const city of ['Manhattan', 'Brooklyn', 'Queens', 'Bronx', 'Staten Island', 'New York']) {
    const { send, writes } = setup();
    await send({ venue: 'Example Coffee', city });
    assert.equal(writes[0].args[1], 'New York');
  }
});

test('the city is optional and never repeats the venue', async () => {
  const { send, writes } = setup();
  await send({ venue: 'Example Coffee' });
  await send({ venue: 'New York Coffee Co.', city: 'Brooklyn' });
  assert.deepEqual(writes.map((w) => w.args[1]), [null, null]);
});

test('bad names and wrong tokens write nothing', async () => {
  const { send, writes } = setup();
  for (const venue of ['', '   ', null, 42, ['a'], 'x'.repeat(81)]) {
    assert.equal((await send({ venue, city: 'New York' })).status, 400);
  }
  assert.equal((await send({ venue: 'Example Coffee' }, 'wrong')).status, 403);
  assert.equal(writes.length, 0);
});

test('a coordinate still goes through the lookup and its rules', async (t) => {
  const cafe = { type: 'node', lat: 40.7, lon: -74, tags: { name: 'Example Coffee', amenity: 'cafe' } };
  const answer = (elements) => async () => new Response(JSON.stringify({ elements }));
  const lookup = t.mock.method(globalThis, 'fetch', answer([cafe]));
  const { send, writes } = setup();
  assert.equal((await send({ lat: 40.7, lon: -74 })).body.published, true);
  assert.equal(writes[0].args[0], 'Example Coffee');
  lookup.mock.mockImplementation(answer([cafe, { type: 'way', tags: { building: 'apartments' } }]));
  assert.equal((await send({ lat: 40.7, lon: -74 })).body.published, false);
  assert.equal(writes.length, 1);
});
