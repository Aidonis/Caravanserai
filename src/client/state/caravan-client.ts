import type { CaravanSnapshot, InviteStatus } from "../../shared/types";

export type InvitePreview = { caravanName: string | null; status: InviteStatus };

export interface CurrentCaravan {
  caravan: CaravanSnapshot | null;
  /** One-shot calm departure copy for a member removed while away. */
  removedCaravanName: string | null;
}

export type CaravanResult<T> = { ok: true; value: T } | { ok: false; error: string };

export type JoinOutcome =
  | { status: "joined"; caravan: CaravanSnapshot }
  | { status: "confirm_switch"; currentCaravanName: string; targetCaravanName: string }
  | { status: "full"; caravanName?: string }
  | { status: "expired"; caravanName?: string }
  | { status: "error"; error: string };

export interface CaravanClient {
  create(name: string): Promise<CaravanResult<CaravanSnapshot>>;
  current(): Promise<CaravanResult<CurrentCaravan>>;
  preview(code: string): Promise<CaravanResult<InvitePreview>>;
  join(code: string, confirmSwitch?: boolean): Promise<JoinOutcome>;
  rename(name: string): Promise<CaravanResult<CaravanSnapshot>>;
  rotateInvite(): Promise<CaravanResult<CaravanSnapshot>>;
  revokeInvite(): Promise<CaravanResult<CaravanSnapshot>>;
  offerHandoff(targetUserId: string): Promise<CaravanResult<CaravanSnapshot>>;
  cancelHandoff(): Promise<CaravanResult<CaravanSnapshot>>;
  respondHandoff(accept: boolean): Promise<CaravanResult<CaravanSnapshot>>;
  removeMember(
    targetUserId: string,
    rotateInvite: boolean,
  ): Promise<CaravanResult<CaravanSnapshot>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function requestJson(
  path: string,
  init: RequestInit,
): Promise<{ status: number; body: Record<string, unknown> | null }> {
  const response = await fetch(path, {
    credentials: "same-origin",
    ...init,
    headers: {
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
  });

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  return { status: response.status, body: isRecord(body) ? body : null };
}

function readCaravan(value: unknown): CaravanSnapshot | null {
  if (!isRecord(value)) return null;
  if (typeof value.caravanId !== "string" || typeof value.name !== "string") return null;
  return value as unknown as CaravanSnapshot;
}

async function keeperAction(
  path: string,
  method: string,
  body?: Record<string, unknown>,
): Promise<CaravanResult<CaravanSnapshot>> {
  try {
    const { status, body: payload } = await requestJson(path, {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (status !== 200) {
      return {
        ok: false,
        error: typeof payload?.error === "string" ? payload.error : `http_${status}`,
      };
    }
    const caravan = readCaravan(payload?.caravan);
    return caravan ? { ok: true, value: caravan } : { ok: false, error: "invalid_response" };
  } catch {
    return { ok: false, error: "network_unavailable" };
  }
}

/** Thin same-origin client for the private Caravan lifecycle endpoints. */
export function createCaravanClient(): CaravanClient {
  return {
    async create(name) {
      try {
        const { status, body } = await requestJson("/api/caravans", {
          method: "POST",
          body: JSON.stringify({ name }),
        });
        if (status !== 200) {
          return {
            ok: false,
            error: typeof body?.error === "string" ? body.error : `http_${status}`,
          };
        }
        const caravan = readCaravan(body?.caravan);
        return caravan ? { ok: true, value: caravan } : { ok: false, error: "invalid_response" };
      } catch {
        return { ok: false, error: "network_unavailable" };
      }
    },

    async current() {
      try {
        const { status, body } = await requestJson("/api/caravans/current", { method: "GET" });
        if (status !== 200) return { ok: false, error: `http_${status}` };
        const caravan = body?.caravan == null ? null : readCaravan(body.caravan);
        if (body?.caravan != null && !caravan) {
          return { ok: false, error: "invalid_response" };
        }
        return {
          ok: true,
          value: {
            caravan,
            removedCaravanName:
              typeof body?.removedCaravanName === "string" ? body.removedCaravanName : null,
          },
        };
      } catch {
        return { ok: false, error: "network_unavailable" };
      }
    },

    async preview(code) {
      try {
        const { status, body } = await requestJson(
          `/api/invites/${encodeURIComponent(code)}`,
          { method: "GET" },
        );
        if (status !== 200) return { ok: false, error: `http_${status}` };
        const previewStatus = body?.status;
        const statusValue: InviteStatus =
          previewStatus === "open" || previewStatus === "full" || previewStatus === "expired"
            ? previewStatus
            : "expired";
        return {
          ok: true,
          value: {
            caravanName: typeof body?.caravanName === "string" ? body.caravanName : null,
            status: statusValue,
          },
        };
      } catch {
        return { ok: false, error: "network_unavailable" };
      }
    },

    async join(code, confirmSwitch = false) {
      try {
        const { body } = await requestJson(
          `/api/invites/${encodeURIComponent(code)}/join`,
          { method: "POST", body: JSON.stringify({ confirmSwitch }) },
        );
        if (!body) return { status: "error", error: "invalid_response" };

        if (body.status === "joined") {
          const caravan = readCaravan(body.caravan);
          if (!caravan) return { status: "error", error: "invalid_response" };
          return { status: "joined", caravan };
        }
        if (body.status === "confirm_switch") {
          return {
            status: "confirm_switch",
            currentCaravanName:
              typeof body.currentCaravanName === "string" ? body.currentCaravanName : "your Caravan",
            targetCaravanName:
              typeof body.targetCaravanName === "string" ? body.targetCaravanName : "this Caravan",
          };
        }
        if (body.status === "full" || body.status === "expired") {
          return {
            status: body.status,
            caravanName: typeof body.caravanName === "string" ? body.caravanName : undefined,
          };
        }
        return {
          status: "error",
          error: typeof body.error === "string" ? body.error : "invalid_response",
        };
      } catch {
        return { status: "error", error: "network_unavailable" };
      }
    },

    rename(name) {
      return keeperAction("/api/caravans/current/name", "PATCH", { name });
    },

    rotateInvite() {
      return keeperAction("/api/caravans/current/invite/rotate", "POST", {});
    },

    revokeInvite() {
      return keeperAction("/api/caravans/current/invite/revoke", "POST", {});
    },

    offerHandoff(targetUserId) {
      return keeperAction("/api/caravans/current/handoff", "POST", { targetUserId });
    },

    cancelHandoff() {
      return keeperAction("/api/caravans/current/handoff", "DELETE");
    },

    respondHandoff(accept) {
      return keeperAction("/api/caravans/current/handoff/respond", "POST", { accept });
    },

    removeMember(targetUserId, rotateInvite) {
      return keeperAction("/api/caravans/current/remove", "POST", {
        targetUserId,
        rotateInvite,
      });
    },
  };
}
