import { routePartykitRequest } from "partyserver";

import { DEFAULT_STATION_ID } from "../shared/constants";
import type { CourtyardJoin } from "../shared/types";
import { CaravanDO } from "./caravan-do";
import { CourtyardDO } from "./courtyard-do";
import { COURTYARD_PARTY } from "./courtyard-do";
import type { Env } from "./env";
import { jsonResponse } from "./http";
import { StationDO } from "./station-do";

export { CaravanDO, CourtyardDO, StationDO };

interface StationAllocation {
  stationId: string;
  courtyardId: string;
  occupancy: number;
  capacity: number;
}

function readStationId(url: URL): string {
  // The Station selector sends stationId; "station" stays for older links.
  const station = (url.searchParams.get("stationId") ?? url.searchParams.get("station"))?.trim();
  if (!station) return DEFAULT_STATION_ID;
  return station.slice(0, 64);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return jsonResponse({ ok: true, service: "caravan", mode: env.AUTH_EMAIL_MODE });
    }

    if (url.pathname === "/api/courtyard/join") {
      const stationId = readStationId(url);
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
          wsPath: `/parties/${COURTYARD_PARTY}/${encodeURIComponent(allocation.courtyardId)}?station=${encodeURIComponent(allocation.stationId)}`,
        };
        return jsonResponse(join);
      } catch {
        return jsonResponse({ ok: false, error: "station_unavailable" }, 502);
      }
    }

    const partyResponse = await routePartykitRequest(request, env);
    if (partyResponse) return partyResponse;

    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
