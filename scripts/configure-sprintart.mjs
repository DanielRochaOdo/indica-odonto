// Run only in a trusted local/server environment. Never print credentials.
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { activateOidcSigning, readSigningKeys, supportsOidcSigning, OAUTH_TOKEN_AUTH_METHOD } from './sprintart-oidc.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stateFile = path.join(root, 'output', 'sprintart-integration.local');
const projects = { indicators: 'biallwebhahoglhlzsan', sprintart: 'jnpgelrbnjsiwmzzdqzh' };
const accessToken = process.env.SUPABASE_ACCESS_TOKEN;
if (!accessToken) throw new Error('Configure SUPABASE_ACCESS_TOKEN ou use o script PowerShell com a sessão existente da CLI.');
async function management(path, options = {}) {
  const response = await fetch('https://api.supabase.com/v1/' + path, {
    ...options, headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(30_000),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(`Supabase ${response.status} em ${path}: ${data.message ?? data.error ?? 'operação não concluída'}`);
  return data;
}
if (process.argv.includes('--activate-oidc-signing')) {
  if (process.argv.includes('--project=indicators')) throw new Error('A ativação OIDC se aplica somente ao projeto Sprint Art.');
  await activateOidcSigning({
    management, ref: projects.sprintart, log: (event) => console.log(JSON.stringify(event)),
    readJwks: async () => {
      const response = await fetch(`https://${projects.sprintart}.supabase.co/auth/v1/.well-known/jwks.json`, { signal: AbortSignal.timeout(30_000) });
      if (!response.ok) throw new Error(`Falha ao consultar JWKS do Sprint Art: HTTP ${response.status}.`);
      return response.json();
    },
  });
} else if (process.argv.includes('--verify-oidc')) {
  const state = JSON.parse(await readFile(stateFile, 'utf8'));
  if (state.projects?.sprintart !== projects.sprintart || state.projects?.indicators !== projects.indicators || !state.oauthClient?.id || !state.oauthClient.secret)
    throw new Error('O estado local não corresponde aos projetos da integração.');
  const issuer = `https://${projects.sprintart}.supabase.co/auth/v1`;
  // Deliberately invalid grant: verifies client authentication without creating
  // a user, session, project or sending an email. Never print request credentials.
  const formEncode = (value) => new URLSearchParams({ value }).toString().slice('value='.length);
  const basic = Buffer.from(`${formEncode(state.oauthClient.id)}:${formEncode(state.oauthClient.secret)}`).toString('base64');
  const response = await fetch(`${issuer}/oauth/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: `Basic ${basic}` },
    body: new URLSearchParams({ grant_type: 'authorization_code',
      redirect_uri: `https://${projects.indicators}.supabase.co/auth/v1/callback`, code: 'diagnostic-nonexistent-code', code_verifier: randomBytes(48).toString('base64url') }),
    signal: AbortSignal.timeout(30_000),
  });
  const result = await response.json();
  if (response.status !== 400 || result.error !== 'invalid_grant')
    throw new Error(`A autenticação do cliente não passou na verificação: HTTP ${response.status}, código ${result.error_code ?? result.error ?? 'ausente'}, mensagem ${result.msg ?? result.error_description ?? 'ausente'}.`);
  console.log(JSON.stringify({ action: 'oidc_client_auth_verified', method: OAUTH_TOKEN_AUTH_METHOD }));
  const keys = await readSigningKeys(management, projects.sprintart);
  const current = keys.find((key) => key.status === 'in_use');
  if (!supportsOidcSigning(current)) throw new Error('A assinatura OIDC ainda não está ativa.');
  const jwksResponse = await fetch(`${issuer}/.well-known/jwks.json`, { signal: AbortSignal.timeout(30_000) });
  if (!jwksResponse.ok) throw new Error(`Falha ao validar JWKS: HTTP ${jwksResponse.status}.`);
  const jwks = await jwksResponse.json();
  if (!Array.isArray(jwks.keys) || !jwks.keys.some((key) => key.kid === current.id && key.alg === current.algorithm))
    throw new Error('A chave de assinatura ativa não está disponível no JWKS público.');
  console.log(JSON.stringify({ verified: true, client: state.oauthClient.id, authentication_method: OAUTH_TOKEN_AUTH_METHOD, signing_algorithm: current.algorithm, jwks_key: current.id, diagnostic: 'Cliente autenticado; código sintético recusado como invalid_grant. Login real não foi simulado.' }));
} else if (process.argv.includes('--auth-errors')) {
  const end = new Date();
  const start = new Date(end.getTime() - 60 * 60 * 1000);
  const selected = process.argv.find((arg) => arg.startsWith('--project='))?.split('=')[1] ?? 'all';
  if (selected !== 'all' && !Object.hasOwn(projects, selected))
    throw new Error('Projeto inválido. Use --project=all, --project=indicators ou --project=sprintart.');
  for (const [name, ref] of Object.entries(projects)) {
    if (selected !== 'all' && name !== selected) continue;
    const params = new URLSearchParams({
      sql: "select timestamp, log_attributes['status'] as status, log_attributes['error_code'] as error_code, log_attributes['error'] as error, log_attributes['path'] as path from logs where source = 'auth_logs' and (log_attributes['status'] in ('400','401','403','500') or log_attributes['error'] != '') order by timestamp desc limit 20",
      iso_timestamp_start: start.toISOString(), iso_timestamp_end: end.toISOString(),
    });
    const result = await management(`projects/${ref}/analytics/endpoints/logs?${params}`);
    if (result.error) throw new Error(`Falha na consulta de logs de ${name}: ${JSON.stringify(result.error)}`);
    console.log(JSON.stringify({ project: name, start, end, result }));
  }
} else if (process.argv.includes('--inspect')) {
  for (const [name, ref] of Object.entries(projects)) {
    const selected = process.argv.find((arg) => arg.startsWith('--project='))?.split('=')[1] ?? 'all';
    if (selected !== 'all' && name !== selected) continue;
    const config = await management(`projects/${ref}/config/auth`);
    const signingKeys = await readSigningKeys(management, ref);
    console.log(JSON.stringify({ project: name, ref, site_url: config.site_url, disable_signup: config.disable_signup, redirect_urls: config.uri_allow_list, oauth: Object.fromEntries(Object.entries(config).filter(([key]) => key.startsWith('oauth_server_'))), signup_hook: { enabled: config.hook_before_user_created_enabled, uri: config.hook_before_user_created_uri }, signing_keys: signingKeys.map(({ id, algorithm, status, created_at }) => ({ id, algorithm, status, created_at })) }));
  }
} else {
  if (!process.argv.includes('--configure')) throw new Error('Use --inspect, --auth-errors, --activate-oidc-signing, --configure ou --verify-oidc.');
  const [indicatorsConfig, sprintConfig] = await Promise.all([
    management(`projects/${projects.indicators}/config/auth`), management(`projects/${projects.sprintart}/config/auth`),
  ]);
  const hookUri = 'pg-functions://postgres/public/hook_sprintart_existing_users';
  if (indicatorsConfig.hook_before_user_created_uri && indicatorsConfig.hook_before_user_created_uri !== hookUri)
    throw new Error('Já existe um hook de cadastro no painel. Incorpore a regra do Sprint Art nesse hook antes de configurar o provedor.');
  if (sprintConfig.oauth_server_enabled && sprintConfig.oauth_server_authorization_path !== '/oauth/consent')
    throw new Error('O Sprint Art já possui um servidor OAuth com outra tela de autorização. Revise a configuração existente.');
  const signingKeys = await readSigningKeys(management, projects.sprintart);
  if (!supportsOidcSigning(signingKeys.find((key) => key.status === 'in_use')))
    throw new Error('O Sprint Art precisa de assinatura ES256 ou RS256 para emitir tokens OIDC. Execute --activate-oidc-signing antes de configurar o provedor.');
  const clients = {};
  const adminKeys = {};
  for (const [name, ref] of Object.entries(projects)) {
    const keys = await management(`projects/${ref}/api-keys`);
    const serviceKey = keys.find((key) => key.name === 'service_role')?.api_key;
    if (!serviceKey) throw new Error(`Chave administrativa não disponível para ${name}.`);
    adminKeys[name] = serviceKey;
    clients[name] = createClient(`https://${ref}.supabase.co`, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  const check = (result, step) => {
    if (result.error) throw new Error(`${step}: ${result.error.message}`);
    return result.data;
  };
  const authRequest = async (name, endpoint, options = {}) => {
    const response = await fetch(`https://${projects[name]}.supabase.co/auth/v1/admin/${endpoint}`, {
      ...options, headers: { apikey: adminKeys[name], Authorization: `Bearer ${adminKeys[name]}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(30_000),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(`Auth ${name} ${response.status} em ${endpoint}: ${data.msg ?? data.message ?? data.error_description ?? 'operação não concluída'}`);
    return data;
  };
  // Verify the migration exists before enabling an Auth hook that depends on it.
  const hookProbe = await management(`projects/${projects.indicators}/database/query`, { method: 'POST', body: JSON.stringify({ query: `SELECT public.hook_sprintart_existing_users('{"user":{"app_metadata":{"provider":"custom:sprintart"}}}'::jsonb) AS result` }) });
  if (hookProbe[0]?.result?.error?.http_code !== 403) throw new Error('O hook do painel não confirmou a restrição de cadastro.');
  let state;
  try { state = JSON.parse(await readFile(stateFile, 'utf8')); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    state = { version: 1, projects, integrationSecret: randomBytes(48).toString('base64url') };
  }
  if (state.version !== 1 || state.projects.indicators !== projects.indicators || state.projects.sprintart !== projects.sprintart || typeof state.integrationSecret !== 'string' || state.integrationSecret.length < 32)
    throw new Error('Estado local da integração inválido. Revise output/sprintart-integration.local.');
  const save = async () => {
    await mkdir(path.dirname(stateFile), { recursive: true });
    await writeFile(stateFile, JSON.stringify(state, null, 2) + '\n', { mode: 0o600 });
  };
  await save();
  const oauthSettings = {
    site_url: 'https://sprintart.odontoart.com', oauth_server_enabled: true,
    oauth_server_allow_dynamic_registration: false, oauth_server_authorization_path: '/oauth/consent',
  };
  if (Object.entries(oauthSettings).some(([key, value]) => sprintConfig[key] !== value))
    await management(`projects/${projects.sprintart}/config/auth`, { method: 'PATCH', body: JSON.stringify(oauthSettings) });
  const registered = [];
  for (let page = 1; ; page++) {
    // Auth's OpenAPI makes "clients" optional; an empty registry is serialized as {}.
    // Recognize that documented representation explicitly, not a failed request.
    const data = await authRequest('sprintart', `oauth/clients?page=${page}&per_page=100`);
    if (data && Object.keys(data).length === 0) {
      console.log(`Cadastro OAuth sem clientes na página ${page} (campo opcional omitido pelo Auth).`);
      break;
    }
    if (!Array.isArray(data?.clients)) throw new Error(`Resposta inesperada ao listar clientes OAuth. Campos retornados: ${Object.keys(data).join(',')}.`);
    registered.push(...data.clients);
    if (data.clients.length < 100) break;
  }
  const name = 'Painel de Indicadores Odontoart';
  const matching = registered.filter((client) => client.client_name === name);
  if (matching.length > 1) throw new Error('Há vários clientes OAuth do painel. Revise os registros antes de continuar.');
  const callback = `https://${projects.indicators}.supabase.co/auth/v1/callback`;
  let client = matching[0];
  if (!client) {
    if (state.oauthClient) throw new Error('O cliente OAuth salvo localmente não existe mais no servidor. Revise antes de recriar.');
    client = check(await clients.sprintart.auth.admin.oauth.createClient({ client_name: name, client_uri: 'https://rmr.odontoart.com', redirect_uris: [callback], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], scope: 'openid email profile', token_endpoint_auth_method: OAUTH_TOKEN_AUTH_METHOD }), 'Criar cliente OAuth');
    if (!client.client_secret) throw new Error('O servidor não retornou o segredo do novo cliente OAuth.');
    state.oauthClient = { id: client.client_id, secret: client.client_secret };
    await save();
  }
  if (client.redirect_uris.length !== 1 || client.redirect_uris[0] !== callback || client.token_endpoint_auth_method !== OAUTH_TOKEN_AUTH_METHOD)
    throw new Error('O cliente OAuth existente possui configuração diferente da integração. Revise antes de alterar.');
  const existing = check(await clients.indicators.auth.admin.customProviders.listProviders(), 'Consultar provedores do painel').providers.find((provider) => provider.identifier === 'custom:sprintart');
  if (existing && existing.client_id !== client.client_id) throw new Error('O provedor Sprint Art existente aponta para outro cliente OAuth.');
  const redirects = [...new Set([...(indicatorsConfig.uri_allow_list ? indicatorsConfig.uri_allow_list.split(',') : []), 'https://rmr.odontoart.com/auth-callback', 'https://indica-odonto.vercel.app/auth-callback', 'http://localhost:8080/auth-callback'])].join(',');
  const indicatorSettings = {
    uri_allow_list: redirects, hook_before_user_created_enabled: true, hook_before_user_created_uri: hookUri,
  };
  if (Object.entries(indicatorSettings).some(([key, value]) => indicatorsConfig[key] !== value))
    await management(`projects/${projects.indicators}/config/auth`, { method: 'PATCH', body: JSON.stringify(indicatorSettings) });
  const provider = { name: 'Sprint Art', client_id: client.client_id, issuer: `https://${projects.sprintart}.supabase.co/auth/v1`, scopes: ['openid', 'email', 'profile'], pkce_enabled: true, skip_nonce_check: false, email_optional: false, enabled: true };
  if (existing) {
    check(await clients.indicators.auth.admin.customProviders.updateProvider(existing.identifier, provider), 'Atualizar provedor Sprint Art');
  } else {
    if (state.oauthClient?.id !== client.client_id || !state.oauthClient.secret) throw new Error('O segredo do cliente OAuth não está disponível localmente. Não será criado um cliente duplicado.');
    check(await clients.indicators.auth.admin.customProviders.createProvider({ ...provider, provider_type: 'oidc', identifier: 'custom:sprintart', client_secret: state.oauthClient.secret }), 'Criar provedor Sprint Art');
  }
  await writeFile(path.join(root, 'output', 'sprintart-secrets.local'), `SPRINTART_INTEGRATION_SECRET=${state.integrationSecret}\nPROJECTS_ALLOWED_ORIGINS=https://sprintart.odontoart.com,https://sprint-art-one.vercel.app,https://rmr.odontoart.com,https://indica-odonto.vercel.app,http://localhost:5173,http://localhost:8080\n`, { mode: 0o600 });
  console.log(JSON.stringify({ configured: true, provider: 'custom:sprintart', oauthClient: client.client_id, signup: 'Somente contas já cadastradas no painel', secretsFile: 'output/sprintart-secrets.local' }));
}
