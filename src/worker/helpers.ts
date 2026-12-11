/** Shared JSON-request and invite helpers for Worker endpoints and CaravanDO. */

import { isRecord } from "../shared/validation";

// Worker code keeps importing the guard from here; the definition lives in
// shared/ so the client-side wire validators reuse exactly one copy.
export { isRecord };

export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const parsed: unknown = await request.json();
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Invite codes embed the Caravan id so a bare link can be routed without a lookup table. */
export function mintInviteCode(caravanId: string): string {
  return `${caravanId}.${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}
