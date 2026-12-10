import { routePartykitRequest } from "partyserver";

import { ambientBotsEnabled } from "../shared/ambient-bots";
import { COURTYARD_WS_PARTY, DEFAULT_STATION_ID } from "../shared/constants";
import type { CourtyardJoin } from "../shared/types";
import { handleAuthRequest } from "./auth";
import { handleCaravanRequest } from "./caravans";
import { CaravanDO } from "./caravan-do";
import { CourtyardDO } from "./courtyard-do";
import type { Clock, EmailProvider, Env } from "./env";
import { createEmailProvider, systemClock } from "./env";
import { jsonResponse } from "./http";
import { StationDO } from "./station-do";

export { CaravanDO, CourtyardDO, StationDO };

interface StationAllocation {
  stationId: string;
  courtyardId: string;
  occupancy: number;
  capacity: number;
}

/** Boundaries that tests may inject: time and the transactional email sender. */
export interface WorkerDependencies {
  clock?: Clock;
  emailProvider?: EmailProvider;
}

function readStationId(url: URL): string {
  // The Station selector sends stationId; "station" stays for older links.
  const station = (url.searchParams.get("stationId") ?? url.searchParams.get("station"))?.trim();
  if (!station) return DEFAULT_STATION_ID;
  return station.slice(0, 64);
}

export function createWorker(deps: WorkerDependencies = {}) {
  const clock = deps.clock ?? systemClock;

  return {
    async fetch(request: Request, env: Env): Promise<Response> {
      const url = new URL(request.url);

      if (url.pathname === "/api/health") {
        return jsonResponse({ ok: true, service: "caravan", mode: env.AUTH_EMAIL_MODE });
      }

      const authResponse = await handleAuthRequest(request, env, {
        clock,
        emailProvider: deps.emailProvider ?? createEmailProvider(env, clock),
      });
      if (authResponse) return authResponse;

      const caravanResponse = await handleCaravanRequest(request, env, { clock });
      if (caravanResponse) return caravanResponse;

      if (url.pathname === "/api/courtyard/join") {
        const stationId = readStationId(url);
        const botsParam = url.searchParams.get("bots");
        const ambientBots = ambientBotsEnabled(env.AMBIENT_BOTS, botsParam);
        try {
          const station = env.Station.get(env.Station.idFromName(stationId));
          const response = await station.fetch("https://station/allocate", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: "{}",
          });
          if (!response.ok) {
            return jsonResponse({ ok: false, error: "station_unavailable" }, 502);
          }

          const allocation = (await response.json()) as StationAllocation;
          const join: CourtyardJoin = {
            stationId: allocation.stationId,
            courtyardId: allocation.courtyardId,
            capacity: allocation.capacity,
            // The client appends its own per-session ?bots= flag to the socket
            // query, so the join path stays a plain Station-addressed route.
            wsPath: `/parties/${COURTYARD_WS_PARTY}/${encodeURIComponent(allocation.courtyardId)}?station=${encodeURIComponent(allocation.stationId)}`,
            ambientBots,
          };
          return jsonResponse(join);
        } catch {
          return jsonResponse({ ok: false, error: "station_unavailable" }, 502);
        }
      }

      // StationDO is internal-only: the Worker and CourtyardDO reach it through
      // a Durable Object stub. Never route public clients to its lantern or
      // clock endpoints.
      if (url.pathname === "/parties/station" || url.pathname.startsWith("/parties/station/")) {
        return jsonResponse({ ok: false, error: "not_found" }, 404);
      }

      const partyResponse = await routePartykitRequest(request, env);
      if (partyResponse) return partyResponse;

      return env.ASSETS.fetch(request);
    },
  } satisfies ExportedHandler<Env>;
}

export default createWorker();
