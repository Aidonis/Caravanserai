import { routePartykitRequest } from "partyserver";

import { DEFAULT_COURTYARD_ID, DEFAULT_STATION_ID } from "../shared/constants";
import type { CourtyardJoin } from "../shared/types";
import { CaravanDO } from "./caravan-do";
import { CourtyardDO } from "./courtyard-do";
import { COURTYARD_PARTY } from "./courtyard-do";
import type { Env } from "./env";
import { jsonResponse } from "./http";
import { StationDO } from "./station-do";

export { CaravanDO, CourtyardDO, StationDO };

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return jsonResponse({ ok: true, service: "caravan", mode: env.AUTH_EMAIL_MODE });
    }

    if (url.pathname === "/api/courtyard/join") {
      const join: CourtyardJoin = {
        stationId: DEFAULT_STATION_ID,
        courtyardId: DEFAULT_COURTYARD_ID,
        wsPath: `/parties/${COURTYARD_PARTY}/${DEFAULT_COURTYARD_ID}`,
      };
      return jsonResponse(join);
    }

    const partyResponse = await routePartykitRequest(request, env);
    if (partyResponse) return partyResponse;

    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;