# Research: realtime room & presence stack for capped lobbies

Ticket: [#2](https://github.com/Aidonis/Caravanserai/issues/2) (child of wayfinder map [#1](https://github.com/Aidonis/Caravanserai/issues/1)). Researched 2026-12-08.

## Question

Which realtime backend gives the fastest solo setup for a client that switches between a private **Caravan** room (`caravan_<id>`, 6–12 members) and a capped regional **Station** room (`region_<zone>`, one **Courtyard** instance per 30–50 avatars), with minimal cold-start latency and free or low-cost hosting?

## Recommendation (one stack)

**Cloudflare Workers + Durable Objects through `partyserver` (server) and `partysocket` (client), deployed to our own Cloudflare account with `wrangler`, on the Workers Free plan.**

- Each room is one Durable Object, addressed by name. `caravan_<id>` gets one object. The Station gets `region_<zone>_<n>`, one object per Courtyard instance.
- Courtyard capping happens on the server, with no races. A Courtyard object counts `getConnections()` in `onConnect` and rejects the 51st connection. A small `region_<zone>` *directory* object hands out the least-full Courtyard instance name. A Durable Object is single-threaded, so the count is strongly consistent and two joins can't both take the last seat.
- Persistence sits next to presence. Every object has its own SQLite database (Caravan progress, gifts left for offline members, lanterns), and Workers Free covers it.
- Switching modes means closing one socket and opening another, or keeping both open. Either way it's one client library.
- Workers Free covers a hackathon demo: 100k DO requests/day, and incoming WebSocket messages are billed 20:1. If we outgrow it, Workers Paid costs \$5/month.
- Fallback if Cloudflare is blocked for any reason: **Colyseus on a Replit Reserved VM**. Its matchmaker gives the same room capping (`maxClients` + `joinOrCreate`), and Core credits partly cover the cost. The catch: you run and pay for an always-on VM and wire up persistence yourself.

## Comparison matrix

| Criterion | **Cloudflare PartyServer / Durable Objects** | **Supabase Realtime (Presence + Broadcast)** | **Liveblocks** | **Self-host (Colyseus / socket.io) on Replit Core** |
|---|---|---|---|---|
| Presence primitives | No built-in presence. You write it: the connection list plus `broadcast()`. `connection.setState()` stores per-connection state, and hibernation-safe. About 30 lines. | First-class: `channel.track()` plus `presence` sync/join/leave events. Movement goes over Broadcast. | First-class: `useOthers` / `useMyPresence` presence plus Storage CRDTs. Best DX for cursor-style presence. | Colyseus: schema-synced room state, so presence = state. socket.io: rooms, presence written by hand. |
| Room cap / Courtyard sharding (30–50) | **Strong.** Cap enforced in `onConnect` on a single-threaded object, so it's race-free. A directory DO allocates `region_<zone>_<n>`. | **Weak.** There's no server-side per-channel cap. Clients would check the presence count and then join, which races. Free plan has a hard ceiling of **200 concurrent connections per project**. | **Weak on Free.** **10 simultaneous connections per room on Free** (blocks both 12-person Caravans and 30–50-avatar Courtyards). Pro (\$25–30/mo) raises this to **50/room** (returns code `4005` on overflow), but offers no custom per-room cap or Courtyard sharding directory. | **Strong (Colyseus).** `maxClients` plus the `joinOrCreate` matchmaker spawns a new room when one is full. socket.io: manual. |
| Caravan (6–12) ↔ region room switching | Two named parties. `partysocket` connects by `room`, so switching is a reconnect, or keep both sockets. | One connection, many channels (up to 100 per connection). Subscribe and unsubscribe on the fly. Best switching ergonomics. | `enterRoom` / `leaveRoom`. Simple, but the region rooms hit the per-room cap above. | Colyseus: `leave()` then `joinById` / `joinOrCreate`. Simple. |
| Persistence alongside presence | Built in: per-object SQLite (10 GB/object; 1 GB/account on Free). | Built in: Postgres, the strongest querying (RLS, SQL). | Storage / Yjs documents per room. Not a general database. | Bring your own: Replit Postgres, or SQLite on the VM disk. |
| Cold start | No container cold start. DOs activate on demand. With hibernation, idle rooms keep their sockets but aren't billed for duration. | Hosted Realtime is always on. **But free projects pause after 7 days without database activity** (a demo-day risk). | Always-on SaaS. | **Reserved VM: none** (always on). Autoscale scales to zero and drops sockets, so it's unsuitable. |
| Free tier / cost | **Free:** 100k req/day (WS in = 1/20 req), 13k GB-s/day, 1 GB SQLite. Paid from \$5/mo. | **Free:** 200 concurrent, 100 msg/s, **20 presence msg/s**, 2 M msgs/mo. Pro from \$25/mo (500 concurrent). | **Free:** 500 monthly active rooms, **10 conns/room**. Pro \$30/mo (\$25/mo annual, 50/room); Team \$600/mo (\$500/mo annual, 100/room). | Core is \$20/mo, and its credits are shared with AI usage. Reserved VM: shared 0.5 vCPU/2 GiB at about **\$15/mo**. |
| Local dev | `wrangler dev` runs Workers and DOs locally (workerd). Offline, same runtime as production. | `supabase start` runs the full stack in Docker (heavier). Or develop against the hosted project. | Hosted only. Dev keys against the cloud. | Plain Node. `npm run dev` anywhere, or in the Replit workspace. |
| Deploy friction (one dev) | `wrangler deploy`: one command, one config file. The static client can deploy to the same Worker. | Dashboard project plus client keys. No server code for realtime. Lowest *server* effort. | Lowest effort overall, but requires a paid tier (\$25–30/mo) for >10/room and a separate backend for sharding/DB. | Click "Publish" on Replit. You own process restarts, scaling past one VM, and Redis if you go multi-process. |
| Verdict | **Recommended.** | Good for Caravans. Weak for capped Courtyards and the free-plan concurrency ceiling. | Ruled out on Free (10/room cap); Pro (\$25–30/mo) still lacks custom caps, sharding, and a general DB. | Viable fallback (Colyseus). Costs Core credits and needs ops work. |

## Findings by candidate

### Cloudflare Durable Objects + PartyServer (and PartyKit)

- Cloudflare acquired PartyKit in April 2024. `partyserver` is the Workers-native successor, maintained in `cloudflare/partykit`. It runs on *your own* Cloudflare account instead of the separate PartyKit-hosted platform. You subclass `Server` (one Durable Object per room name), route with `routePartykitRequest(request, env)`, and handle `onConnect` / `onMessage` / `onClose`. `this.getConnections()` and `this.broadcast()` give you the room's member list and fan-out. Sources: [cloudflare/partykit (GitHub)](https://github.com/cloudflare/partykit), [Cloudflare blog: Cloudflare acquires PartyKit](https://blog.cloudflare.com/cloudflare-acquires-partykit/).
- Durable Objects run on **both Workers Free and Paid**. Free gets the SQLite storage backend only. Free limits: **100,000 requests/day** (HTTP, RPC, WebSocket messages, alarms), **13,000 GB-s/day** duration, and operations fail until 00:00 UTC once a limit is exceeded. Paid: 1 M requests/month + \$0.15/M, 400k GB-s/month + \$12.50/M GB-s. Source: [DO pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/).
- **Incoming WebSocket messages are billed 20:1** (100 messages = 5 requests). Outgoing messages and protocol pings are free. With the **WebSocket Hibernation API**, idle objects aren't billed for duration while their sockets stay connected. Sources: [DO pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/), [WebSocket hibernation](https://developers.cloudflare.com/durable-objects/best-practices/websockets/).
- SQLite-backed object limits: 10 GB storage per object, unlimited objects; 1 GB total per account on Free. Source: [DO limits](https://developers.cloudflare.com/durable-objects/platform/limits/).
- Budget sketch: 50 avatars sending 1 position update/s for a 2-hour demo is 360k incoming messages, which bills as **18k requests**. That's well inside 100k/day. Throttle movement to about 2–4 Hz and send deltas only.
- Courtyard capping pattern: the `region_<zone>` directory DO keeps `{instance → count}`. A client asks it for a seat and gets `region_<zone>_<n>`. The Courtyard DO re-checks the cap in `onConnect` and closes the socket with an app close code when full. The client then asks the directory again.

### Supabase Realtime

- Presence is first-class (`track`, sync/join/leave). Broadcast handles ephemeral messages. One socket can join many channels, so Caravan ↔ Station switching is cheap. Source: [Realtime Presence](https://supabase.com/docs/guides/realtime/presence).
- **Free plan limits:** 200 concurrent connections, 100 messages/s, 100 channel joins/s, 100 channels/connection, **20 presence messages/s**, 10 presence keys per object, 5 presence calls per client per 30 s, 256 KB broadcast payload. Pro: 500 concurrent, 50 presence msg/s. Source: [Realtime limits](https://supabase.com/docs/guides/realtime/limits).
- So presence can't carry avatar movement (5 `track` calls per 30 s per client). Movement would go over Broadcast, and 50 movers already strain the 100 msg/s project-wide cap.
- There's **no server-enforced per-channel member cap**. Capping Courtyards would need an Edge Function or Postgres-row seat allocator, plus client cooperation. It's doable, but it isn't race-free with presence alone.
- **Free projects pause after 7 days of inactivity** (based on database activity). Source: [Supabase docs: pausing](https://supabase.com/docs/guides/platform/upgrading) (production checklist / FAQ).

### Liveblocks

- Best-in-class presence DX (React hooks, presence plus CRDT storage).
- **Free-tier blocker & paid trade-offs:** "Simultaneous connections per room": Free **10**, Pro **50**, Team **100**, Enterprise custom (reaching capacity returns WebSocket close code `4005`). Pricing: Pro \$30/mo (\$25/mo billed annually), Team \$600/mo (\$500/mo billed annually). Both a 12-member Caravan and a 30–50-avatar Courtyard exceed the Free cap of 10. Pro covers 50/room, but you still cannot set custom per-room caps (e.g. 12 vs. 30–50) or shard Courtyards without an external backend, and Liveblocks Storage is not a general relational database. Sources: [Liveblocks pricing](https://liveblocks.io/pricing), [Liveblocks limits](https://liveblocks.io/docs/platform/limits).

### Self-hosting on Replit Core (Colyseus or socket.io)

- Replit **Reserved VM** deployments are always on, with no scale-to-zero, so there's no cold start and sockets stay up. **Autoscale** deployments scale to zero when idle and suit request/response traffic, not long-lived WebSockets. Source: [Replit deployments docs](https://docs.replit.com/cloud-services/deployments/about-deployments).
- Pricing: Core is \$20/mo (\$18 billed yearly), and its included monthly credits are *shared* with AI model usage. Reserved VM shared 0.5 vCPU / 2 GiB is about \$15/mo, dedicated 1 vCPU / 4 GiB about \$35/mo. Deployment costs come out of plan credits first. Sources: [Replit pricing](https://replit.com/pricing), [Reserved VM docs](https://docs.replit.com/cloud-services/deployments/reserved-vm-deployments).
- **Colyseus** has the most game-shaped room model: `maxClients` per room, and `joinOrCreate` spawns a new instance when every matching room is full or locked. `filterBy([...])` partitions rooms by options (e.g. `zone`), so Courtyard sharding is built in. Multi-process scaling needs `RedisPresence`. Sources: [Colyseus matchmaker / room docs](https://docs.colyseus.io/server/room), [Colyseus scalability](https://docs.colyseus.io/deployment/scalability).
- **socket.io** has rooms but no capping or matchmaking. You'd write it all by hand. Source: [socket.io rooms](https://socket.io/docs/v4/rooms/).
- Persistence: bring your own (Replit's built-in Postgres or a file DB). You also own restarts, health checks, and state loss when the VM redeploys.

## Why PartyServer over the runners-up

1. **Capping is the hard requirement.** Only Durable Objects and Colyseus enforce custom, race-free per-instance caps on the server. Liveblocks caps Free at 10/room and requires Pro (\$25–30/mo) plus external sharding logic for 30–50-avatar Courtyards. Supabase needs a hand-built seat allocator, and its free plan stops at 200 concurrent connections total.
2. **Cost and ops for one developer.** DOs run free, without a VM to keep alive, and persistence sits inside each room. Colyseus on Replit uses Core credits that compete with AI usage, and adds process management.
3. **Local dev parity.** `wrangler dev` runs the same runtime locally.

## Risks and open items

- PartyServer has no ready-made presence API, so we write a small presence layer (join/leave/move/state snapshot). Worth a 1-hour spike in a prototype.
- Cloudflare free-limit failures are hard errors until 00:00 UTC. Throttle movement and add an alert, or flip to Workers Paid (\$5/mo) before demo day.
- Durable Object placement is near the first requester. That's fine for regional Stations, but note it for globally mixed Caravans.
- I didn't benchmark DO activation latency here. The claim is architectural: isolates instead of containers, plus hibernation. Measure it in the prototype.
