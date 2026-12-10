
/** True when every named environment variable is set to a non-empty value. */
export function hasEnv(...names: string[]): boolean {
  return names.every((n) => !!process.env[n] && process.env[n]!.trim() !== '');
}

// Vercel KV and the Upstash Redis Marketplace integration name the same REST credentials
// differently; accept either pair.
export const kvUrl = () => (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').trim();
export const kvToken = () => (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
export const kvConfigured = () => Boolean(kvUrl() && kvToken());
