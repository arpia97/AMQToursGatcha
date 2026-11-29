import { fail } from './engine.js';

const site = 'https://amqtours.app',
  provider = 'https://www.patreon.com',
  day = 86400000;
export const returnUri = site + '/gacha/patreon-return';
const enc = new TextEncoder(),
  dec = new TextDecoder();
export function patreonReady(env) {
  if (
    !env.PATREON_CLIENT_ID ||
    !env.PATREON_CLIENT_SECRET ||
    !env.PATREON_WEBHOOK_SECRET ||
    !/^\d+$/.test(env.PATREON_CAMPAIGN_ID || '')
  )
    return false;
  try {
    return (
      ['www.patreon.com', 'patreon.com'].includes(new URL(env.PATREON_PAGE_URL).hostname) &&
      new URL(env.PATREON_PAGE_URL).protocol === 'https:'
    );
  } catch {
    return false;
  }
}
export function membership(identity, campaign) {
  if (
    identity.data?.type !== 'user' ||
    !identity.data.id ||
    !Array.isArray(identity.data.relationships?.memberships?.data)
  )
    fail('Patreon returned incomplete membership data.', 502);
  const members = identity.data.relationships.memberships.data;
  const member = (identity.included || []).find(
    (m) =>
      m.type === 'member' &&
      members.some((r) => r.type === 'member' && r.id === m.id) &&
      m.relationships?.campaign?.data?.id === campaign,
  );
  if (
    members.length &&
    !member &&
    !members.every((r) =>
      (identity.included || []).some(
        (m) => m.type === r.type && m.id === r.id && m.relationships?.campaign?.data?.id,
      ),
    )
  )
    fail('Patreon omitted the membership campaign.', 502);
  const a = member?.attributes;
  if (
    member &&
    (!a ||
      !Object.hasOwn(a, 'patron_status') ||
      !Object.hasOwn(a, 'last_charge_status') ||
      !Object.hasOwn(a, 'currently_entitled_amount_cents') ||
      !Array.isArray(member.relationships.currently_entitled_tiers?.data))
  )
    fail('Patreon omitted membership details.', 502);
  const paid =
    a?.patron_status === 'active_patron' &&
    a.last_charge_status === 'Paid' &&
    a.currently_entitled_amount_cents > 0 &&
    member.relationships.currently_entitled_tiers?.data?.length > 0;
  const tiers = new Map(
    (identity.included || [])
      .filter((item) => item.type === 'tier')
      .map((t) => [t.id, t.attributes?.amount_cents]),
  );
  const entitled = member?.relationships.currently_entitled_tiers?.data || [];
  if (paid && entitled.some((t) => !Number.isFinite(tiers.get(t.id))))
    fail('Patreon omitted tier prices.', 502);
  return {
    user: identity.data.id,
    memberId: member?.id || null,
    paid: !!paid && entitled.some((t) => tiers.get(t.id) > 0),
  };
}
export async function validSignature(
  bytes,
  signature,
  secret,
  md5 = (b) => crypto.subtle.digest('MD5', b),
) {
  if (!/^[a-f\d]{32}$/i.test(signature || '')) return false;
  let key = enc.encode(secret);
  if (key.length > 64) key = new Uint8Array(await md5(key));
  const hash = async (pad, data) => {
    const input = new Uint8Array(64 + data.length);
    input.fill(pad, 0, 64);
    key.forEach((b, i) => (input[i] ^= b));
    input.set(data, 64);
    return new Uint8Array(await md5(input));
  };
  const expected = await hash(0x5c, await hash(0x36, bytes));
  let diff = 0;
  expected.forEach((b, i) => (diff |= b ^ parseInt(signature.slice(2 * i, 2 * i + 2), 16)));
  return diff === 0;
}
const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b)));
const un64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export class Patreon {
  constructor(e, env, request = (url, options) => fetch(url, options)) {
    this.e = e;
    this.env = env;
    this.request = request;
    this.pending = new Map();
  }
  async cryptKey() {
    this.key ??= crypto.subtle
      .digest('SHA-256', enc.encode('amqtours/patreon/tokens/v1/' + this.env.PATREON_CLIENT_SECRET))
      .then((raw) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']));
    return this.key;
  }
  async seal(player, tokens) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    return (
      b64(iv) +
      '.' +
      b64(
        await crypto.subtle.encrypt(
          { name: 'AES-GCM', iv, additionalData: enc.encode(player) },
          await this.cryptKey(),
          enc.encode(JSON.stringify(tokens)),
        ),
      )
    );
  }
  async unseal(row) {
    const [iv, data] = row.tokens.split('.').map(un64);
    return JSON.parse(
      dec.decode(
        await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv, additionalData: enc.encode(row.player) },
          await this.cryptKey(),
          data,
        ),
      ),
    );
  }
  async tokens(fields) {
    const r = await this.request(provider + '/api/oauth2/token', {
      method: 'POST',
      body: new URLSearchParams({
        ...fields,
        client_id: this.env.PATREON_CLIENT_ID,
        client_secret: this.env.PATREON_CLIENT_SECRET,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) {
      const why = await r.json().catch(() => ({}));
      const err = new Error('Patreon authorization could not be renewed.');
      err.status = 502;
      err.invalidGrant = why.error === 'invalid_grant';
      throw err;
    }
    const j = await r.json();
    if (!j.access_token || !(j.refresh_token || fields.refresh_token))
      fail('Patreon authorization is incomplete.', 502);
    return {
      access: j.access_token,
      refresh: j.refresh_token || fields.refresh_token,
      until: this.e.now() + Number(j.expires_in || 0) * 1000,
    };
  }
  async identity(access) {
    const q = new URLSearchParams({
      include: 'memberships,memberships.campaign,memberships.currently_entitled_tiers',
      'fields[member]': 'patron_status,last_charge_status,currently_entitled_amount_cents',
      'fields[tier]': 'amount_cents',
      'fields[campaign]': 'url',
    });
    const r = await this.request(provider + '/api/oauth2/v2/identity?' + q, {
      headers: { Authorization: 'Bearer ' + access },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) {
      const err = new Error('Patreon membership could not be verified.');
      err.status = 502;
      err.unauthorized = r.status === 401;
      throw err;
    }
    return membership(await r.json(), this.env.PATREON_CAMPAIGN_ID);
  }
  start(player, session, back) {
    const state = crypto.randomUUID(),
      now = this.e.now();
    this.e.run('DELETE FROM patreon_oauth WHERE expires<=?', now);
    this.e.run(
      'INSERT OR REPLACE INTO patreon_oauth(player,state,session,expires,back) VALUES(?,?,?,?,?)',
      player,
      state,
      session,
      now + 600000,
      back === 'play' ? 'play' : 'gacha',
    );
    const q = new URLSearchParams({
      response_type: 'code',
      client_id: this.env.PATREON_CLIENT_ID,
      redirect_uri: returnUri,
      scope: 'identity',
      state,
    });
    return { url: provider + '/oauth2/authorize?' + q };
  }
  async complete(player, session, b) {
    const e = this.e,
      attempt = e.one(
        'SELECT * FROM patreon_oauth WHERE player=? AND session=? AND state=? AND expires>?',
        player,
        session,
        String(b.state || ''),
        e.now(),
      );
    if (!attempt || typeof b.code !== 'string' || !b.code || b.code.length > 2048)
      fail('The Patreon link request expired. Start again from your profile.', 400);
    e.run('DELETE FROM patreon_oauth WHERE player=?', player);
    const t = await this.tokens({
        grant_type: 'authorization_code',
        code: b.code,
        redirect_uri: returnUri,
      }),
      m = await this.identity(t.access),
      sealed = await this.seal(player, t);
    e.tx(() => {
      if (
        !e.one(
          'SELECT 1 FROM sessions WHERE token=? AND player=? AND expires>?',
          session,
          player,
          e.now(),
        )
      )
        fail('Sign in again to link Patreon.', 401);
      const existing = e.one('SELECT player FROM patreon_links WHERE uid=?', m.user);
      if (existing && existing.player !== player)
        fail('This Patreon account is already linked to another player.', 409);
      if (e.one('SELECT 1 FROM patreon_links WHERE player=? AND uid<>?', player, m.user))
        fail('A different Patreon account is already linked to this player.', 409);
      e.run(
        'INSERT INTO patreon_links(player,uid,member_id,tokens,valid_until,due) VALUES(?,?,?,?,?,?) ON CONFLICT(player) DO UPDATE SET member_id=coalesce(excluded.member_id,member_id),tokens=excluded.tokens,valid_until=excluded.valid_until,due=excluded.due',
        player,
        m.user,
        m.memberId,
        sealed,
        m.paid ? e.now() + 2 * day : 0,
        e.now() + day,
      );
    });
    return { paid: m.paid, back: attempt.back };
  }
  status(player) {
    const row = this.e.one(
      'SELECT valid_until,tokens IS NOT NULL AS authorized FROM patreon_links WHERE player=?',
      player,
    );
    const legacy = this.e.one(
      "SELECT 1 FROM paypal_donator_links l WHERE l.player=? AND l.kind='monthly' AND l.closed=0 AND EXISTS(SELECT 1 FROM paypal_donator_sales s WHERE s.link=l.ref AND s.revoked=0)",
      player,
    );
    return {
      linked: !!row,
      authorized: !!row?.authorized,
      paid: !!row && row.valid_until > this.e.now(),
      page: this.env.PATREON_PAGE_URL,
      legacyMonthly: !!legacy,
    };
  }
  async sync(row) {
    if (this.pending.has(row.player)) return this.pending.get(row.player);
    const task = this.check(row).finally(() => this.pending.delete(row.player));
    this.pending.set(row.player, task);
    return task;
  }
  async check(row) {
    const e = this.e;
    const save = (fields, ...args) =>
      e.run(
        'UPDATE patreon_links SET ' + fields + ' WHERE player=? AND tokens=?',
        ...args,
        row.player,
        row.tokens,
      );
    const retryAt = e.now() + 15 * 60000;
    save('due=?', retryAt);
    const renew = async (t) => {
      const fresh = await this.tokens({ grant_type: 'refresh_token', refresh_token: t.refresh }),
        sealed = await this.seal(row.player, fresh);
      save('tokens=?', sealed);
      row.tokens = sealed;
      return fresh;
    };
    try {
      let t = await this.unseal(row);
      if (t.until <= e.now() + 60000) t = await renew(t);
      let m;
      try {
        m = await this.identity(t.access);
      } catch (err) {
        if (!err.unauthorized) throw err;
        t = await renew(t);
        m = await this.identity(t.access);
      }
      if (m.user !== row.uid) fail('Reconnect Patreon to verify your account.', 409);
      save(
        'member_id=coalesce(?,member_id),valid_until=?,due=CASE WHEN due=? THEN ? ELSE due END',
        m.memberId,
        m.paid ? e.now() + 2 * day : 0,
        retryAt,
        e.now() + day,
      );
    } catch (err) {
      if (err.invalidGrant) save('tokens=NULL,valid_until=0');
      else throw err;
    }
  }
  next() {
    return (
      this.e.one('SELECT due FROM patreon_links WHERE tokens IS NOT NULL ORDER BY due LIMIT 1')?.due ??
      Infinity
    );
  }
  async due() {
    const row = this.e.one(
      'SELECT * FROM patreon_links WHERE tokens IS NOT NULL AND due<=? ORDER BY due LIMIT 1',
      this.e.now(),
    );
    if (row)
      try {
        await this.sync(row);
      } catch {
        /* The persisted retry time survives a provider outage. */
      }
  }
  webhook(event, body) {
    const member = body?.data,
      rel = member?.relationships;
    if (
      ![
        'members:create',
        'members:update',
        'members:delete',
        'members:pledge:create',
        'members:pledge:update',
        'members:pledge:delete',
      ].includes(event) ||
      member?.type !== 'member'
    )
      return false;
    const campaign = rel?.campaign?.data?.id;
    if (campaign && campaign !== this.env.PATREON_CAMPAIGN_ID) return false;
    // Re-read current provider state; even a delayed delete cannot undo a later renewal.
    return !!this.e.one(
      'UPDATE patreon_links SET due=? WHERE tokens IS NOT NULL AND (member_id=? OR uid=?) RETURNING player',
      this.e.now(),
      member.id || null,
      campaign === this.env.PATREON_CAMPAIGN_ID ? rel?.user?.data?.id || null : null,
    );
  }
}
