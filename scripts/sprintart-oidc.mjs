// Administrative OIDC setup. Never exports, revokes or replaces an existing secret.
// Go's OAuth client tries Basic first. The POST error in the failed login was
// a second attempt after ID-token signing failed, not the original cause.
export const OAUTH_TOKEN_AUTH_METHOD = 'client_secret_basic';
export const supportsOidcSigning = (key) => ['ES256', 'RS256'].includes(key?.algorithm);
// Reviewed against this repository's browser calls. These functions are not
// invoked with a user session by the current apps; their legacy API keys remain
// accepted because the HS256 key is kept as previously_used, never revoked.
const retainedLegacyGateway = new Set([
  'sprint-note-email-dispatcher', 'send-email', 'sprint-note-email-notifier',
  'update-user-data', 'send-notification-email', 'create-user', 'quick-endpoint',
  'clever-handler', 'notification-email-dispatcher-interna', 'send-sprint-email',
  'notification-email-dispatcher',
]);

export async function readSigningKeys(management, ref) {
  const data = await management(`projects/${ref}/config/auth/signing-keys`);
  if (!Array.isArray(data?.keys)) throw new Error(`Resposta inválida ao consultar chaves de assinatura de ${ref}.`);
  return data.keys;
}

export async function activateOidcSigning({ management, ref, readJwks, log }) {
  const endpoint = `projects/${ref}/config/auth/signing-keys`;
  let keys = await readSigningKeys(management, ref);
  let current = keys.find((key) => key.status === 'in_use');
  if (supportsOidcSigning(current)) {
    log({ action: 'oidc_signing_already_active', id: current.id, algorithm: current.algorithm });
    return current;
  }
  // The legacy Edge gateway does not accept asymmetric user JWTs. Do not weaken
  // its validation automatically; a handler must validate identity before disabling it.
  const functions = await management(`projects/${ref}/functions`);
  if (!Array.isArray(functions)) throw new Error('Resposta inválida ao consultar Edge Functions.');
  const incompatible = functions.filter((fn) => fn.verify_jwt !== false && !retainedLegacyGateway.has(fn.slug));
  if (incompatible.length) throw new Error(`Revise a validação de JWT destas Functions antes de ativar OIDC: ${incompatible.map((fn) => fn.slug).join(',')}.`);
  log({ action: 'legacy_gateway_retained', functions: functions.filter((fn) => fn.verify_jwt !== false).map((fn) => fn.slug), legacy_key_revocation: false });
  if (keys.length === 0) {
    await management(`${endpoint}/legacy`, { method: 'POST' });
    log({ action: 'legacy_signing_registered', ref });
    keys = await readSigningKeys(management, ref);
    current = keys.find((key) => key.status === 'in_use');
  }
  if (keys.filter((key) => key.status === 'in_use').length !== 1 || current?.algorithm !== 'HS256')
    throw new Error('A chave atual não corresponde ao estado legado esperado. Revise as chaves antes de continuar.');
  const standby = keys.filter((key) => key.status === 'standby');
  if (standby.length > 1 || (standby.length === 1 && !supportsOidcSigning(standby[0])))
    throw new Error('Há uma preparação de chaves incompatível. Revise a chave em standby antes de continuar.');
  const candidate = standby[0] ?? await management(endpoint, {
    method: 'POST', body: JSON.stringify({ algorithm: 'ES256', status: 'standby' }),
  });
  if (!candidate?.id || candidate.status !== 'standby' || !supportsOidcSigning(candidate))
    throw new Error('O Supabase não confirmou uma chave assimétrica em standby.');
  log({ action: 'oidc_signing_prepared', id: candidate.id, algorithm: candidate.algorithm });
  const jwks = await readJwks();
  if (!Array.isArray(jwks?.keys) || !jwks.keys.some((key) => key.kid === candidate.id && key.alg === candidate.algorithm))
    throw new Error(`A chave ${candidate.id} ainda não está publicada no JWKS. Nenhuma chave foi ativada. Aguarde a propagação e execute novamente.`);
  await management(`${endpoint}/${candidate.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'in_use' }) });
  const verified = await readSigningKeys(management, ref);
  const activated = verified.find((key) => key.id === candidate.id);
  const previous = verified.find((key) => key.id === current.id);
  if (activated?.status !== 'in_use' || previous?.status !== 'previously_used')
    throw new Error('Não foi possível confirmar a ativação e a preservação da chave anterior. Revise as chaves no Supabase.');
  log({ action: 'oidc_signing_activated', id: activated.id, algorithm: activated.algorithm, previous_key: previous.id, previous_status: previous.status });
  return activated;
}
