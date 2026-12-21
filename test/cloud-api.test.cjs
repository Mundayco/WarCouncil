const test = require('node:test');
const assert = require('node:assert/strict');
const { CloudApi, validateConfig } = require('../src/cloud-api.js');

const url = 'https://abcde12345.supabase.co';
const key = 'sb_publishable_this_is_test_public_only';
const uuid = '11111111-2222-4333-8444-555555555555';
const json = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body) });

test('accetta URL progetto e publishable key', () => {
  assert.deepEqual(validateConfig(url, key), { url, key });
});
test('non permette HTTP, indirizzi custom, secret key e servizio admin', () => {
  assert.throws(() => validateConfig('http://abcde12345.supabase.co', key));
  assert.throws(() => validateConfig('https://localhost:54321', key));
  assert.throws(() => validateConfig(url, 'sb_secret_do_not_put_in_electron'));
  assert.throws(() => validateConfig(url, 'service_role_this_is_very_sensitive'));
});
test('login, lista gilde, versione iniziale, aggiornamento condizionale e logout', async () => {
  const calls = [];
  const fetcher = async (target, options) => {
    calls.push({ target, options });
    if (target.includes('/auth/v1/token?grant_type=password')) return json({
      access_token: 'access', refresh_token: 'refresh', expires_in: 3600,
      user: { email: 'officer@example.com' }
    });
    if (target.includes('/warcouncil_guilds?')) return json([{ id: uuid, name: 'Parabellum' }]);
    if (target.includes('/warcouncil_snapshots?')) return json([{ revision: 3, state: { members: [], raids: {} } }]);
    if (target.includes('/rpc/warcouncil_save_snapshot')) return json(4);
    throw new Error('Unexpected request: ' + target);
  };
  const api = new CloudApi(fetcher);
  api.configure(url, key);
  assert.equal(await api.login('officer@example.com', 'password'), 'officer@example.com');
  assert.equal((await api.listGuilds())[0].name, 'Parabellum');
  assert.equal((await api.snapshot(uuid)).revision, 3);
  assert.equal(await api.save(uuid, 3, { members: [], raids: {} }), 4);
  const save = calls.find(call => call.target.includes('/rpc/warcouncil_save_snapshot'));
  assert.equal(save.options.headers.apikey, key);
  assert.equal(save.options.headers.Authorization, 'Bearer access');
  assert.equal(JSON.parse(save.options.body).p_expected_revision, 3);
  assert.equal(JSON.parse(save.options.body).p_guild_id, uuid);
  api.logout();
  await assert.rejects(() => api.listGuilds(), /Effettua l’accesso/);
});
test('access token scaduto viene rinnovato prima della scrittura', async () => {
  const calls = [];
  const api = new CloudApi(async (target, options) => {
    calls.push({ target, options });
    if (target.includes('refresh_token')) return json({ access_token: 'NEW', refresh_token: 'NEXT', expires_in: 3600 });
    return json([]);
  });
  api.configure(url, key);
  api.setSession({ access_token: 'OLD', refresh_token: 'PREV', expires_in: 1 });
  await api.listGuilds();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].options.headers.Authorization, 'Bearer NEW');
});
test('conflitto di revisione viene segnalato e non nascosto', async () => {
  const api = new CloudApi(async () => json({ message: 'REVISION_CONFLICT', code: 'P0001' }, 400));
  api.configure(url, key);
  api.setSession({ access_token: 'test', refresh_token: 'test', expires_in: 3600 });
  await assert.rejects(() => api.save(uuid, 3, { members: [], raids: {} }), /REVISION_CONFLICT/);
});
test('non accetta id gilda o revisione malformati', async () => {
  const api = new CloudApi();
  api.configure(url, key);
  await assert.rejects(() => api.save('not-a-uuid', 0, {}), /Versione cloud/);
  await assert.rejects(() => api.save(uuid, -1, {}), /Versione cloud/);
});

test('sessione: login e refresh notificano il token ruotato, logout lo cancella', async () => {
  let n = 0;
  const fetcher = async target => {
    if (target.includes('grant_type=password')) return json({ access_token: 'a1', refresh_token: 'r1', expires_in: 3600, user: { email: 'o@example.com' } });
    if (target.includes('grant_type=refresh_token')) { n++; return json({ access_token: 'a' + (n + 1), refresh_token: 'r' + (n + 1), expires_in: 3600, user: { email: 'o@example.com' } }); }
    throw new Error('Unexpected request: ' + target);
  };
  const client = new CloudApi(fetcher);
  client.configure(url, key);
  const seen = [];
  client.onSession = data => seen.push(data);
  await client.login('o@example.com', 'pw');
  assert.equal(await client.resume('r1'), 'o@example.com');
  client.logout();
  assert.deepEqual(seen, [{ url, refresh: 'r1' }, { url, refresh: 'r2' }, null]);
  assert.ok(!JSON.stringify(seen).includes('pw'));
});
test('sessione: token scaduto rifiutato con stato 400', async () => {
  const client = new CloudApi(async () => json({ error: 'invalid_grant', error_description: 'Invalid Refresh Token' }, 400));
  client.configure(url, key);
  await assert.rejects(client.resume('old'), error => error.status === 400);
  await assert.rejects(client.resume(''), /non valida/);
});
