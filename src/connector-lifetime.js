const day = 24 * 60 * 60;

export const ACCESS_SECONDS = 60 * 60;
export const IDLE_SECONDS = 30 * day;
export const MAX_SECONDS = 90 * day;

export function remainingConnectorSeconds(authorizedAt, now) {
  if (!Number.isSafeInteger(authorizedAt) || authorizedAt > now) return 0;
  return Math.max(0, authorizedAt + MAX_SECONDS - now);
}

export function connectorTokenLifetimes(authorizedAt, now) {
  const remaining = remainingConnectorSeconds(authorizedAt, now);
  if (remaining < 60) return null;
  return {
    accessTokenTTL: Math.min(ACCESS_SECONDS, remaining),
    refreshTokenTTL: Math.min(IDLE_SECONDS, remaining),
    refreshTokenIdleTTL: Math.min(IDLE_SECONDS, remaining),
  };
}
