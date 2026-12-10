/**
 * Shared runtime guard for untrusted JSON. Kept in shared/ so wire validators
 * (Ameen, lanterns, protocol, prayer clock) and Worker endpoints all use one
 * definition instead of carrying their own copies.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
