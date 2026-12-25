---
name: party-game
description: Use when extending the 烛光小聚 lobby, editing prompts or deploying to Northflank.
---

- Write original Chinese copy, artwork and cards. Keep the 18+ notice, warm dark palette, cream cards and serif headings.
- Preserve GameNest attribution under Apache-2.0. Keep LICENSE and NOTICE intact, including in the container.
- Show 真心话大冒险 as playable and 飞行棋、国王游戏、色心成双、心跳拍卖行 as coming soon. Retain upstream modules.
- Edit `games/truthdare.json`. Each card needs a unique stable `id`, `type` (truth/dare), `intensity` (light/medium/heavy) and Chinese `text`. Keep both types in every level and at least 60 cards. Draw on the server.
- Deploy this repo as a Northflank Sandbox combined service in Europe-West with the root Dockerfile. Use one in-memory instance, runtime `PORT=3000`, public HTTP port 3000, generated HTTPS domain and HTTP health check `/healthz`.

### Acceptance

- [ ] Run `npm ci`, `npm ci --prefix mcp`, `npm test` and `npm start`. Check GET /healthz returns 200.
- [ ] Verify five cards on mobile, one playable. Create and join by QR or code in separate browser profiles.
- [ ] Set intensity as host, ready up and start. Check both screens show the same truth and dare within that level. Reload and confirm seat recovery.
