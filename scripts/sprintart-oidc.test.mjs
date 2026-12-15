import test from 'node:test';
import assert from 'node:assert/strict';
import { activateOidcSigning } from './sprintart-oidc.mjs';

const legacy = { id: 'legacy-key', algorithm: 'HS256', status: 'in_use' };
const asymmetric = { id: 'oidc-key', algorithm: 'ES256', status: 'standby' };

function setup({ initialKeys = [], functions = [{ slug: 'projects-integration', verify_jwt: false }], publishKey = true } = {}) {
  let keys = structuredClone(initialKeys);
  const writes = [];
  const events = [];
  const management = async (path, options = {}) => {
    const method = options.method ?? 'GET';
    if (method !== 'GET') writes.push({ path, method, body: options.body && JSON.parse(options.body) });
    if (path.endsWith('/functions') && method === 'GET') return functions;
    if (path.endsWith('/signing-keys/legacy') && method === 'POST') {
      keys.push(structuredClone(legacy));
      return structuredClone(legacy);
    }
    if (path.endsWith('/signing-keys') && method === 'GET') return { keys: structuredClone(keys) };
    if (path.endsWith('/signing-keys') && method === 'POST') {
      assert.deepEqual(JSON.parse(options.body), { algorithm: 'ES256', status: 'standby' });
      keys.push(structuredClone(asymmetric));
      return structuredClone(asymmetric);
    }
    if (path.endsWith('/signing-keys/oidc-key') && method === 'PATCH') {
      assert.deepEqual(JSON.parse(options.body), { status: 'in_use' });
      keys = keys.map((key) => ({ ...key, status: key.id === 'oidc-key' ? 'in_use' : key.status === 'in_use' ? 'previously_used' : key.status }));
      return keys.find((key) => key.id === 'oidc-key');
    }
    throw new Error(`Unexpected management operation: ${method} ${path}`);
  };
  return {
    run: () => activateOidcSigning({ management, ref: 'sprint-test', readJwks: async () => ({ keys: publishKey ? [{ kid: 'oidc-key', alg: 'ES256' }] : [] }), log: (event) => events.push(event) }),
    writes, events, keys: () => keys,
  };
}

test('ativa OIDC sem revogar a chave que mantém válidas as sessões anteriores', async () => {
  const scenario = setup();
  assert.equal((await scenario.run()).status, 'in_use');
  assert.deepEqual(scenario.keys(), [{ ...legacy, status: 'previously_used' }, { ...asymmetric, status: 'in_use' }]);
  assert.deepEqual(scenario.writes.map(({ method }) => method), ['POST', 'POST', 'PATCH']);
  assert.equal(scenario.events.at(-1).previous_status, 'previously_used');
});

test('não gira novamente uma chave OIDC já ativa', async () => {
  const scenario = setup({ initialKeys: [{ ...asymmetric, status: 'in_use' }, { ...legacy, status: 'previously_used' }] });
  await scenario.run();
  assert.equal(scenario.writes.length, 0);
});

test('não ativa antes da publicação do JWKS e permite retomar sem duplicar chave', async () => {
  const scenario = setup({ initialKeys: [legacy, asymmetric], publishKey: false });
  await assert.rejects(scenario.run, /Nenhuma chave foi ativada/);
  assert.equal(scenario.writes.length, 0);
  assert.equal(scenario.keys()[0].status, 'in_use');
});

test('interrompe quando uma Function ainda depende do gateway JWT legado', async () => {
  const scenario = setup({ functions: [{ slug: 'legacy-function', verify_jwt: true }] });
  await assert.rejects(scenario.run, /legacy-function/);
  assert.equal(scenario.writes.length, 0);
});

test('não substitui uma chave incompatível preparada por outra operação', async () => {
  const scenario = setup({ initialKeys: [legacy, { id: 'other-key', algorithm: 'HS256', status: 'standby' }] });
  await assert.rejects(scenario.run, /preparação de chaves incompatível/);
  assert.equal(scenario.writes.length, 0);
});

test('não corrige silenciosamente um cadastro sem chave atual', async () => {
  const scenario = setup({ initialKeys: [{ ...legacy, status: 'revoked' }] });
  await assert.rejects(scenario.run, /estado legado esperado/);
  assert.equal(scenario.writes.length, 0);
});

test('preserva a validação dos serviços que continuam usando as chaves API legadas', async () => {
  const scenario = setup({ functions: [{ slug: 'send-sprint-email', verify_jwt: true }, { slug: 'sprint-follow', verify_jwt: false }] });
  await scenario.run();
  assert.equal(scenario.writes.some(({ path }) => path.endsWith('/functions')), false);
  assert.equal(scenario.keys().find((key) => key.id === legacy.id).status, 'previously_used');
});
