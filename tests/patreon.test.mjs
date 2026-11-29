import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, createHmac } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { playRuntimeFixture } from './play-runtime-fixture.mjs';
import { Engine } from '../src/engine.js';
import { Patreon, membership, patreonReady, validSignature } from '../src/patreon.js';

const config = {
  PATREON_CLIENT_ID: 'app',
  PATREON_CLIENT_SECRET: 'fixture',
  PATREON_WEBHOOK_SECRET: 'fixture-hook',
  PATREON_CAMPAIGN_ID: '123',
  PATREON_PAGE_URL: 'https://www.patreon.com/amq-fixture',
};
const ref = { type: 'member', id: 'membership' };
function identity(amount = 100) {
  return {
    data: { id: 'supporter', type: 'user', relationships: { memberships: { data: [ref] } } },
    included: [
      {
        ...ref,
        attributes: {
          currently_entitled_amount_cents: amount,
          patron_status: 'active_patron',
          last_charge_status: 'Paid',
        },
        relationships: {
          campaign: { data: { type: 'campaign', id: '123' } },
          currently_entitled_tiers: { data: [{ type: 'tier', id: String(amount) }] },
        },
      },
      { type: 'tier', id: String(amount), attributes: { amount_cents: amount } },
    ],
  };
}
test('only active paid tiers from the AMQ campaign qualify', () => {
  for (const cents of [100, 500, 2000]) assert.equal(membership(identity(cents), '123').paid, true);
  const member = identity().included[0];
  for (const [field, value] of [
    ['currently_entitled_amount_cents', 0],
    ['patron_status', 'former_patron'],
    ['last_charge_status', 'Declined'],
  ]) {
    const data = identity();
    data.included[0].attributes[field] = value;
    assert.equal(membership(data, '123').paid, false);
  }
  assert.equal(membership(identity(), '456').paid, false);
  const freeTier = identity();
  freeTier.included[1].attributes.amount_cents = 0;
  assert.equal(membership(freeTier, '123').paid, false);
  const data = identity();
  data.included[0].relationships.currently_entitled_tiers.data = [];
  assert.equal(membership(data, '123').paid, false);
  delete member.relationships.campaign;
  assert.throws(() => membership({ ...identity(), included: [member] }, '123'));
  assert.ok(patreonReady(config));
  for (const key of Object.keys(config)) assert.equal(patreonReady({ ...config, [key]: '' }), false);
});
test('Patreon signatures cover the exact webhook body', async () => {
  const raw = Buffer.from('{"message":"감사합니다"}');
  const md5 = (b) => createHash('md5').update(b).digest();
  for (const secret of ['test', 'long'.repeat(30)]) {
    const mac = createHmac('md5', secret).update(raw).digest('hex');
    assert.equal(await validSignature(raw, mac, secret, md5), true);
    assert.equal(await validSignature(Buffer.concat([raw, Buffer.from(' ')]), mac, secret, md5), false);
    assert.equal(await validSignature(raw, null, secret, md5), false);
  }
});
test('linking is session-bound and single-use; signed updates reconcile only the linked account', async (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  let now = 1000000;
  const e = new Engine(
    (sql, ...args) => db.prepare(sql).all(...args),
    (fn) => {
      db.exec('BEGIN');
      try {
        const result = fn();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    () => now,
  );
  let data = identity(),
    calls = 0;
  const p = new Patreon(e, config, async (url) => {
    if (new URL(url).pathname.endsWith('/token')) {
      calls++;
      return Response.json({
        access_token: 'private-access',
        refresh_token: 'private-refresh',
        expires_in: 86400,
      });
    }
    return Response.json(data);
  });
  const start = (id) => new URL(p.start(id, id, 'play').url).searchParams.get('state');
  for (const id of ['player', 'another']) {
    e.run('INSERT INTO players(id,name) VALUES(?,?)', id, id);
    e.run('INSERT INTO sessions(token,player,expires) VALUES(?,?,?)', id, id, now + 999999999);
  }
  const body = { state: start('player'), code: 'once' };
  await assert.rejects(p.complete('player', 'other-session', body));
  assert.equal(calls, 0);
  assert.deepEqual(await p.complete('player', 'player', body), { paid: true, back: 'play' });
  await assert.rejects(p.complete('player', 'player', body));
  await assert.rejects(p.complete('another', 'another', { state: start('another'), code: 'other' }), {
    status: 409,
  });
  assert.equal(e.player('player').donator, true);
  assert.equal(e.publicRoles().player, 'Donator');
  assert.equal(e.player('another').donator, false);
  assert.ok(!e.one('SELECT tokens FROM patreon_links').tokens.includes('private-'));
  const notification = {
    data: {
      ...ref,
      relationships: { campaign: { data: { id: '123' } }, user: { data: { id: 'supporter' } } },
    },
  };
  p.webhook('members:delete', notification);
  await p.due();
  assert.equal(p.status('player').paid, true); // Delayed delete after a renewal.
  data.included[0].attributes.last_charge_status = 'Declined';
  assert.equal(p.webhook('members:delete', { data: ref }), true);
  await p.due();
  assert.equal(e.player('player').donator, false);
  e.run('UPDATE players SET donator_until=? WHERE id=?', now + 86400000, 'player');
  assert.equal(e.player('player').donator, true);
  assert.equal(p.status('player').paid, false);
  data = identity(1000);
  now += 86400000;
  await p.due();
  assert.equal(p.status('player').paid, true); // Missed webhook recovered without a login.
});

test('Worker links a signed-in profile, switches new checkout and authenticates real wire-format webhooks', async (t) => {
  const mf = await playRuntimeFixture({
    patreon: {
      env: config,
      send: async (request) => {
        const url = new URL(request.url);
        if (url.pathname === '/api/oauth2/token')
          return Response.json({
            access_token: 'test-only',
            refresh_token: 'test-refresh',
            expires_in: 7200,
          });
        assert.equal(url.pathname, '/api/oauth2/v2/identity');
        assert.equal(request.headers.get('Authorization'), 'Bearer test-only');
        return Response.json(identity());
      },
    },
  });
  t.after(() => mf.dispose());
  const api = 'https://amqtours.app/api/';
  const { cookie } = await (await mf.dispatchFetch(api + '__test-session?id=1')).json();
  const post = (path, body, headers = {}) =>
    mf.dispatchFetch(api + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie, ...headers },
      body: JSON.stringify(body),
    });
  assert.equal((await mf.dispatchFetch(api + 'patreon-status')).status, 401);
  const started = await post('patreon-start', { back: 'play' });
  const authorize = new URL((await started.json()).url);
  assert.equal(authorize.searchParams.get('scope'), 'identity');
  assert.equal(authorize.searchParams.get('redirect_uri'), 'https://amqtours.app/gacha/patreon-return');
  const done = await post('patreon-complete', {
    state: authorize.searchParams.get('state'),
    code: 'fixture',
  });
  assert.deepEqual(await done.json(), { paid: true, back: 'play' });
  const state = await (
    await mf.dispatchFetch(api + 'play-state', { headers: { Cookie: cookie } })
  ).json();
  assert.equal(state.patreonEnabled, true);
  assert.equal(state.me.donator, true);
  assert.equal((await post('paypal-donator-start', { kind: 'pass', amount: '1.00' })).status, 409);
  const body = { data: ref },
    signature = createHmac('md5', config.PATREON_WEBHOOK_SECRET)
      .update(JSON.stringify(body))
      .digest('hex');
  const hook = (sig) =>
    post('patreon-webhook', body, {
      Cookie: '',
      'Content-Type': 'application/vnd.api+json',
      'X-Patreon-Event': 'members:delete',
      'X-Patreon-Signature': sig,
    });
  assert.equal((await hook(signature)).status, 200);
  assert.equal((await hook('invalid')).status, 403);
});


test('membership uses the public Patreon page before account linking is configured', async t => {
  const {createDonatorCheckout, membershipSettings} = await import('../public/donator-checkout.js');
  const original = Object.getOwnPropertyDescriptor(globalThis, 'location');
  Object.defineProperty(globalThis, 'location', {configurable:true, value:{origin:'https://amqtours.app'}});
  t.after(() => original ? Object.defineProperty(globalThis,'location',original) : delete globalThis.location);
  let dialog;
  const checkout = createDonatorCheckout({
    account: () => ({id:'1'}), modal: html => {dialog=html;}, api: () => assert.fail('unexpected checkout request'),
  });
  await checkout.open();
  assert.match(dialog, /href="https:\/\/www\.patreon\.com\/cw\/arpia97"/);
  assert.doesNotMatch(dialog, /PayPal|approval/i);
  assert.match(membershipSettings(false,true), /on Patreon/);
  const mf = await playRuntimeFixture();
  t.after(() => mf.dispose());
  const api = 'https://amqtours.app/api/';
  const {cookie} = await (await mf.dispatchFetch(api+'__test-session?id=1')).json();
  for (const path of ['play-state','state?view=compact']) {
    const result=await (await mf.dispatchFetch(api+path,{headers:{Cookie:cookie}})).json();
    assert.equal(result.donatorCheckout,true);
    assert.equal(result.patreonEnabled,false);
  }
  const legacy = await mf.dispatchFetch(api+'paypal-donator-start', {method:'POST',headers:{Cookie:cookie,'Content-Type':'application/json'},body:'{}'});
  assert.equal(legacy.status,409);
});
