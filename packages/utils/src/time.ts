/**
 * Returns the current UTC timestamp in ISO-8601 format ending with `Z`.
 */
export function nowUtcIso(): string {
  return new Date().toISOString();
}
