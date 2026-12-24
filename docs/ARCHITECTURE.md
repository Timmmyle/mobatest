# Rift Clash – Kiến trúc kỹ thuật

Tài liệu của `moba-architect` (T0.1, T0.2). Thiết kế game: [GAME_DESIGN.md](GAME_DESIGN.md). Kế hoạch: [PLAN.md](PLAN.md).
Muốn đổi hợp đồng chung (`shared/src/types/**`, `protocol.ts`, `constants.ts`) → ghi "Đề nghị đổi hợp đồng" trong báo cáo (PLAN §1 quy tắc 2).

---

## 1. Phiên bản thư viện (chốt ở M0, 2026-12-18)

| Gói | Phiên bản | Ghi chú |
|---|---|---|
| Node | 22.14 (yêu cầu ≥ 22.12) | Vite 8 / Vitest 5 / Colyseus 0.18 cần ≥ 22.12 |
| npm | 10.9 | workspaces |
| TypeScript | 7.1.2 | Bản native (Go). Chỉ dùng để typecheck (`noEmit`); transpile do Vite/tsx/esbuild làm |
| Phaser | **3.90.0** | Bản 3.x mới nhất. Phaser 4.3 đã ra nhưng PLAN chốt Phaser 3 |
| Vite | 8.4.4 | client dev server + build |
| @colyseus/core | 0.18.30 | server (không cài meta-package `colyseus` để tránh kéo redis/monitor) |
| @colyseus/ws-transport | 0.18.5 | |
| @colyseus/schema | 5.0.53 | dùng `schema()` + `t.*`, **không dùng decorator** |
| @colyseus/sdk | 0.18.10 | client SDK (thay cho `colyseus.js` cũ, chỉ hỗ trợ tới 0.16) |
| @colyseus/testing | 0.18.6 | test tích hợp room |
| express | 5.3.0 | route `/health` + phục vụ `client/dist` ở production |
| Vitest | 5.1.2 | một lần chạy cho mọi workspace (`projects`) |
| @playwright/test | 1.66.1 | chromium |
| tsx | 4.23.16 | chạy server dev (`tsx watch`) |
| esbuild | 0.28.2 | bundle server production |
| concurrently | 10.1.0 | `npm run dev` |

`npm audit` báo 7 lỗi mức moderate, tất cả cùng một gốc: `semver` (ReDoS) qua `@pm2/io` ← `@colyseus/core`. Không ảnh hưởng runtime game; chờ Colyseus cập nhật.

## 2. Cấu trúc thư mục và chủ sở hữu

```
package.json            root: workspaces + script        (architect)
tsconfig.base.json      strict, moduleResolution Bundler (architect)
tsconfig.json           typecheck file config + tests/   (architect)
vitest.config.ts        projects: shared, server, client, tests (architect)
playwright.config.ts    tự bật server + client           (architect)
shared/                 @rift/shared – chỉ TS thuần, không phụ thuộc gì
  src/index.ts          barrel: export * mọi thứ dưới đây
  src/types/            common, stats, effects, skills, hero, item, jungle, map (architect)
  src/protocol.ts       message client↔server             (architect)
  src/constants.ts      số liệu GAME_DESIGN               (architect)
  src/formulas.ts       công thức thuần + formulas.test.ts (architect)
  src/heroes/           1 file/tướng + index.ts           (content)
  src/items.ts, jungle.ts                                 (content)
  src/map/                                                (map)
server/                 @rift/server
  src/index.ts          đọc PORT, listen                  (engine sau T0)
  src/app.ts            createGameServer(): rooms + express (engine sau T0)
  src/rooms/MatchRoom.ts                                  (engine)
  src/schema/           state Colyseus (khung: architect; mở rộng: engine)
  src/sim/              World + systems/                  (engine, T1.1+)
  test/                 test tích hợp room                (tester/engine)
  scripts/build.mjs     esbuild bundle → server/dist      (architect)
client/                 @rift/client
  index.html, vite.config.ts                              (architect → client)
  src/main.ts           Phaser.Game (pixelArt, roundPixels) (client)
  src/net/              kết nối, prediction, interpolation (engine)
  src/scenes/ render/ input/ ui/                          (client)
tests/                  e2e/ (Playwright), sim/, unit/    (tester)
tools/                  map/, bots/                       (map, tester)
```

### Cách `server` và `client` import `@rift/shared`
- `shared/package.json` có `"exports": { ".": "./src/index.ts" }` → trỏ thẳng vào **mã nguồn TS**, không có bước build riêng cho shared.
- npm workspaces tạo symlink `node_modules/@rift/shared → shared/`. `server` và `client` khai báo `"@rift/shared": "*"`.
- Vite (client), tsx (server dev), Vitest và esbuild (server prod) đều đọc TS trực tiếp. `tsc` dùng `moduleResolution: "Bundler"` nên hiểu `exports`.
- Luôn import từ gốc: `import { TICK_MS, type HeroDef } from '@rift/shared'`. Không import đường dẫn sâu `@rift/shared/src/...`.
- Import nội bộ không cần đuôi file (`'./rooms/MatchRoom'`). `verbatimModuleSyntax` bật → type phải import bằng `import type` / `type X`.

### Script

| Lệnh | Làm gì |
|---|---|
| `npm run dev` | concurrently: `tsx watch server/src/index.ts` (:2567) + `vite` (:5173) |
| `npm run typecheck` | `tsc --noEmit` cho root config + từng workspace |
| `npm test` | `vitest run` toàn repo (`*.test.ts` trong `shared/src`, `server/src`, `server/test`, `client/src`, `tests/unit`, `tests/sim`) |
| `npm run test:e2e` | Playwright; `webServer` tự bật server + client rồi tắt khi xong |
| `npm run sim` | bot client qua mạng (`--mode random`, `fight`, `skills`) hoặc `--mode bots`: trận headless trong tiến trình (World + bot server, không mạng), in tiến độ mỗi phút, trụ bị phá, thời gian tick |
| `npm run build` | `build:client` (`vite build` → `client/dist`) + `build:server` (esbuild → `server/dist/index.js`, inline `@rift/*`, external các gói khác). Shared không có bước build riêng |
| `npm start` | `node --enable-source-maps server/dist/index.js`; phục vụ luôn `client/dist` tại `/` nếu có. Biến môi trường: `PORT` (mặc định 2567), `HOST` (production mặc định `0.0.0.0`), `NODE_ENV`, `ALLOWED_ORIGINS`, `CLIENT_DIST` |

Client chọn URL server (`client/src/net/connection.ts`, `resolveServerUrl`): `VITE_SERVER_URL` nếu có (trang https tự nâng `ws://`/`http://` lên `wss://`/`https://`); dev → `http(s)://<hostname>:2567`; production không có biến → `location.origin`.

### Triển khai (T6.3) – chi tiết từng bước ở `docs/DEPLOY.md`

- **Client tĩnh trên Vercel** (`vercel.json`): `npm ci` → `npm run build:client` → `client/dist`; biến build `VITE_SERVER_URL=wss://<server>`.
- **Server trên Render free, Singapore** (`render.yaml`): `npm ci --include=dev && npm run build:server`, `npm start`, health `/health`, `NODE_ENV=production`.
- **Docker** (`Dockerfile`, node:22-slim, 2 stage): một container phục vụ cả client lẫn server (cùng origin) – cho Fly.io / Oracle / VPS.
- **CORS** (`server/src/cors.ts`): `ALLOWED_ORIGINS` (phẩy, hỗ trợ `https://*.domain`) áp cho route matchmake của Colyseus (`matchMaker.controller.getCorsHeaders`) và `/health`; trống = cho phép tất cả. Origin bị từ chối không lấy được seat reservation nên cũng không vào được WebSocket.
- **Server ngủ** (Render free ngủ sau 15 phút): `client/src/net/wakeup.ts` – Menu gọi `/health` một lần để đánh thức sớm; Boot chờ `/health` (thử lại 1→2→4→8 s, tối đa 90 s) và hiện "Server đang khởi động, có thể mất ~1 phút..." trước khi `joinMatch`.

## 3. Luồng dữ liệu

```
 Client (Phaser)                                     Server (Colyseus, có thẩm quyền)
 input/ ─► GameNet.setInput/cast/attack ──msg──►  MatchRoom.onMessage → hàng đợi lệnh theo hero
                                                     │  setSimulationInterval(TICK_MS = 50)
                                                     ▼
                                                   sim/World.step()  (thứ tự §4)
                                                     │ ghi kết quả vào schema MatchState
                                                     │ + đẩy sự kiện (S2C.damage, castFx, ...)
 GameNet.snapshot() ◄─ patch state (20 Hz) ─────────┘   (lọc sương mù theo phe: StateView, M5)
   • hero mình: prediction từ input chưa ack (lastInputSeq) + reconcile
   • thực thể khác: nội suy trễ INTERPOLATION_DELAY_MS = 100
 scenes/render ◄─ Snapshot (object thuần) mỗi frame
```

Nguyên tắc:
1. **Server quyết mọi thứ** (sát thương, máu, XP, vàng, hồi chiêu). Client chỉ gửi ý định và vẽ.
2. **State** (schema) = thứ cần vẽ liên tục. **Event** (`S2C`) = chuyện một lần (số sát thương, hiệu ứng chiêu, thông báo).
3. Sim không phụ thuộc Colyseus: `sim/World` là class thuần (test được không cần mạng), Room chỉ là lớp vỏ: nhận message → `world.enqueue(...)`, mỗi tick `world.step()` → đồng bộ sang schema.
4. Mọi số ngẫu nhiên trong sim dùng RNG có seed của World.
5. Thời gian trong sim: `world.timeMs` (ms trận đấu), không dùng `Date.now()`.

## 4. Thứ tự system trong một tick (`World.step`, 50 ms)

| # | System | Việc chính |
|---|---|---|
| 1 | `input` | Lấy lệnh đã xếp hàng: hướng đi, aim, attack/stopAttack, cast, levelSkill, recall, buy/sell. Cập nhật `lastInputSeq` |
| 2 | `status` | Hết hạn status/buff/shield/mark (mark → `onExpire`), dot tick, hồi chiêu nội tại |
| 3 | `stats` | Tính lại chỉ số: class base theo cấp + đồ + buff + aura + `statMods` + đặc tính hệ |
| 4 | `ai` | Bot tướng, lính, quái, trụ, summon chọn mục tiêu / ý định |
| 5 | `skills` | Kiểm tra & bắt đầu cast (cooldown, silence, stun, tầm), chạy tiếp các script đang dở (delay, channel, dash) |
| 6 | `movement` | Di chuyển 8 hướng, dash/knockback/pull, va chạm lưới tường + đẩy nhẹ giữa unit |
| 7 | `combat` | Đánh thường: tầm, windup, hook `onBasicAttack`, tạo đạn (ranged) hoặc gây sát thương (melee) |
| 8 | `projectiles` | Bay, va chạm tường/unit/zone chặn đạn, `onHit`, `explode`, `onEnd` |
| 9 | `zones` | Tick vùng, onEnter/whileInside, bẫy kích hoạt, hết hạn |
| 10 | `damage` | Áp hàng đợi sát thương: hook `onBeforeDamage` → giảm giáp → khiên → máu → `undying` → chết |
| 11 | `death` | Chết: XP/vàng/assist, `onKill`, `onUnitDeathNearby`, zone `onUnitDeath`, đặt `respawnAt` |
| 12 | `economy` | Vàng thụ động, hồi sinh, về nhà (recall), suối hồi máu, lên cấp |
| 13 | `spawners` | Đợt lính, quái rừng, buff, boss, sứ giả |
| 14 | `vision` | Bụi cỏ + sương mù → tập thực thể mỗi phe thấy (`world.vision`, `sim/systems/vision.ts`, M5). Room dùng để lọc dữ liệu gửi đi; AI (bot, lính, trụ, summon, Sứ giả, quái) và lệnh attack / cast chỉ nhắm được thứ phe mình thấy (§8 "AI theo tầm nhìn"). Tính **hai lần mỗi tick**: đầu tick (trước bước 0 bot, cho AI + kiểm lệnh) và ở bước 14 (cho room) |
| 15 | `victory` | Nhà chính vỡ → `phase = 'ended'`, `gameOver` |
| 16 | `sync` | Ghi World → schema, gửi event đã gom |

Sát thương trong một tick được **gom rồi áp ở bước 10**, nên thứ tự giữa các unit trong cùng tick không đổi kết quả (lặp lại được).

**Đã cài (T2.1)**: 1 `input` (lệnh attack/stopAttack xếp hàng, áp đầu tick, trước WASD) → 6 `movement` (WASD → tự đi tới mục tiêu khi không có WASD và ngoài tầm → đẩy mềm giữa tướng) → 7 `combat` → 8 `projectiles` → 10+11 `damage` (gom, áp, rồi mới xét chết; hồi máu đặc tính Đấu sĩ áp sau sát thương) → 12 `economy` (hồi sinh, suối). Số tinh chỉnh chưa có trong hợp đồng nằm ở `server/src/sim/tuning.ts` (bán kính suối 350px, leash windup 100px, đẩy mềm 25% chồng lấn/tick tối đa 6px).

**Đã cài (T3.1)** – thứ tự thật trong `World.step()`:
1 `input` (attack/stopAttack/levelSkill áp đầu tick; WASD chỉ đặt `movedByInput` khi tướng đi được, `pressedMove` luôn đặt khi có phím) → 2 `status` (hết hạn status/khiên/buff/mark → `onExpire`; dot; cờ bụi/rừng + `onEnterBush`; hook `onTick`; taunt ép khóa mục tiêu) → 3 `stats` (aura → chỉ số) → 4 `ai` (summon) → 5 `skills` (cast trong hàng đợi → cast time → channel → script đang chờ delay) → 6 `movement` (motion dash/leap/knockback/pull trước, rồi WASD, tự áp sát, đẩy mềm) → 7 `combat` → 8 `projectiles` (đạn đánh thường rồi đạn chiêu) → 9 `zones` → 10+11 `damage`/death (nhiều vòng tối đa 8 nếu hook gây thêm sát thương) → 12 `economy`. Code: `server/src/sim/systems/*`, `server/src/sim/skills/*` (cast, runner, effects, hooks, motion, geometry), `server/src/sim/custom/` (registry rỗng).

**Đã cài (T4.1, M4 + phần trụ của T5.1)** – thêm vào thứ tự trên: 2 `status` hết hạn cả buff rừng (`timedPassives`) → 3 `stats` cộng `statMods` của buff rừng → 4 `ai` = summon → **trụ** (`systems/structures.ts`: cờ `invulnerable` theo thứ tự bảo vệ + bắn) → **quái rừng** (`systems/jungle.ts`) → … → 6 `movement` (trụ/nhà chính còn sống là vật cản tròn) → … → 10+11 `damage`/death (bỏ qua unit `invulnerable`; ghi cặp tướng-đánh-tướng cho trụ; quái bị đánh → cả bãi nổi giận; thưởng XP/vàng; trụ vỡ → vàng cả đội; nhà chính vỡ → `World.endMatch`) → 12 `economy` (+ vàng thụ động) → 13 `spawners` (bãi quái). Khi `World.phase = 'ended'` thì `step()` không làm gì nữa. Chi tiết: §6.11.

**Đã cài (T5.1 phần lính + T6.1 phần bot)** – thêm: **0 `bots`** (trước bước 1: mỗi bot tướng nghĩ rồi gọi `enqueueInput/Attack/StopAttack/Cast/LevelSkill` như client – bước 1 xử lý như lệnh người chơi) → … → 4 `ai` = summon → **lính** (`systems/minions.ts`, chạy trước trụ vì cả hai đọc `World.heroHits` của bước damage tick trước, trụ xóa nó) → trụ → quái → … → 6 `movement` (thêm: motion knockback/pull của **mọi npc** – lính, quái – trước đây quái bị đẩy lùi sẽ kẹt) → … → 11 death (lính chết → vàng/XP) → 13 `spawners` = bãi quái → **đợt lính**. Chi tiết: §6.12.

**Đã cài (M5: cửa hàng, về nhà, Sứ giả, bảng điểm)** – thêm vào thứ tự trên: 1 `input` xử lý thêm lệnh `buy`/`sell` (cả khi chết) và `recall` (lệnh `attack` hủy về nhà) → 3 `stats` cộng chỉ số đồ + `statMods`/aura của nội tại đồ, kẹp `cdr ≤ MAX_CDR` → 4 `ai` lính chạy cả **Sứ giả** (hết hạn thì biến mất) → 5 `skills` cast thành công hủy về nhà → 10 `damage` hút máu (lifesteal) đánh thường → 11 death: hỗ trợ (sát thương **hoặc khống chế** trong 10s) + vàng hỗ trợ, CS khi kết liễu lính/quái, hạ Boss → sinh Sứ giả → 12 `economy`: vàng thụ động → **về nhà** (`systems/recall.ts`: hủy hoặc hoàn tất) → hồi sinh → suối. Chi tiết: §6.13.

**Đã cài (đợt tướng mới, §6.14)** – thứ tự không đổi; thêm: 4 `ai` lính/quái/summon bị `taunt` đánh nguồn khiêu khích (được đi tới nó) → 12 `economy`: sau suối là **hồi máu** `Stats.hpRegen` (tướng + summon còn sống).

Luật đánh thường (T2.1): tầm tính mép–mép; windup = `HeroDef.basicAttack.windupMs` hoặc 30% chu kỳ (tối đa 60%); WASD trong windup hủy đòn (hoàn bộ đếm); mục tiêu ra xa quá tầm + 100px trong windup cũng hủy; tướng không có HeroDef đánh xa khi tầm ≥ 300; đạn đánh thường đuổi mục tiêu 1200px/s, bỏ qua tường, mục tiêu chết thì đạn tan. Bộ đếm giữ thời điểm bắt đầu lẻ (không làm tròn theo tick) nên tốc đánh dài hạn đúng bằng `attackSpeed`.

## 5. Hợp đồng dữ liệu (`shared/src`)

- `types/common.ts`: `Team`, `WorldId`, `HeroClass`, `SkillSlot`, `Vec2`, `DamageType`, `UnitKind`, `Difficulty`, `Scalar`.
- `types/stats.ts`: `Stats` (maxHp, ad, ap, armor, mr, attackSpeed, attackRange, moveSpeed, cdr, lifesteal, `hpRegen?` – §6.14), `StatGrowth`, `StatBlock`, `StatMod`.
- `types/effects.ts`: `StatusType`, `CC_STATUSES`, `ValueDef`, `Recipient`, `Condition`, `TargetFilter`, `EffectDef` (union).
- `types/skills.ts`: `SkillAction` (union khối), `PassiveHook`, `HookEvent`, `PassiveDef`, `SkillDef`, `IndicatorDef`.
- `types/hero.ts`: `HeroDef`, `BasicAttackDef`, `SummonDef`. `types/item.ts`: `ItemDef`. `types/jungle.ts`: `JungleCampDef`, `MonsterDef`, `CampReward`. `types/map.ts`: `MapDef`, `TileChar`, `BaseDef`, `LaneDef`, `TowerPlacement`, `CampPlacement`.
- `constants.ts`: mọi số của GAME_DESIGN (tick, tile, XP, vàng, hồi sinh, tầm nhìn, chỉ số 5 hệ, đặc tính hệ, trụ, lính, rừng). Giá trị ghi **TBD** là chưa có trong GAME_DESIGN (xem §10).
- `formulas.ts`: `mitigate`, `statsAtLevel`, `heroStatsAtLevel`, `levelFromXp`, `xpToNextLevel`, `respawnTimeMs`, `heroKillXp`, `ccDuration`, `towerDamage`, `scalarAt`, `skillPointsAtLevel`, `canLevelSkill`, `cooldownAfterCdr`. Có test trong `formulas.test.ts`.
- `protocol.ts`: `C2S` + payload, `S2C` + payload, `ClientMessages`, `ServerEvents`, `JoinOptions`.

Chỉ số tướng = `CLASS_BASE_STATS[heroClass]` + `HeroDef.statOverrides` (cộng phẳng), tính bằng `heroStatsAtLevel()`. Xạ thủ: tốc đánh = gốc × (1 + 4% × (cấp − 1)) – đã nằm trong hàm.

## 6. Đặc tả `SkillDef` (khối ghép)

### 6.1 Ý tưởng
Một chiêu là **một kịch bản nhỏ**: `actions` chạy lần lượt. Mỗi action là một khối: hình dạng (gây hiệu ứng lên unit trúng), di chuyển, thời gian. Hiệu ứng (`EffectDef`) là thứ xảy ra với **một** unit. Engine đọc dữ liệu, **không** viết code theo tên tướng (trừ `custom`).

### 6.2 Ngữ cảnh khi chạy chiêu (`SkillContext`)
| Biến | Ý nghĩa |
|---|---|
| `origin` | vị trí caster (luôn cập nhật) |
| `dir` | vector đơn vị caster → con trỏ, **khóa lúc cast** (channel `aim:'live'` thì cập nhật) |
| `point` | điểm con trỏ, kẹp trong `castRange`. Bị **ghi đè** khi projectile dừng (`onEnd`), dash/blink tới nơi (`onArrive`) |
| `target` | unit được chọn (targeting `unit`): `targetId` trong `CastMsg` nếu hợp lệ, không thì unit hợp lệ gần con trỏ nhất trong `UNIT_TARGET_PICK_RADIUS`. Không có → cast thất bại (`castFailed: noTarget`), **không** tính hồi chiêu |
| `rank` | bậc chiêu (1-based) để đọc `Scalar` bằng `scalarAt()` |

`Anchor` = `'caster' | 'point' | 'target'` chọn tâm cho hình dạng.

### 6.3 Khối (`SkillAction.kind`)
| Nhóm | kind | Tham số chính |
|---|---|---|
| Hình dạng | `projectile` | speed, range, radius, pierce, stopAtWalls, explode{radius,filter,onHit}, onEnd[] |
| | `line` | length, width, from (tức thời, bị tường cắt) |
| | `circle` | radius, at |
| | `cone` | radius, angleDeg (góc mở toàn phần) |
| | `self` | effects[] lên caster |
| | `target` | filter, effects[] lên `ctx.target` |
| Di chuyển | `dash` | to: `aim`/`awayFromAim`/`point`, distance, speed, filter+onHitAlongPath, stopOnHit, untargetable, onArrive[] |
| | `blink` | to: `aim`/`behindTarget`, distance, onArrive[] |
| | `leapToTarget` | speed, untargetable (mặc định true), onLand[], landArea |
| Thời gian | `delay` | ms, telegraph{radius,at} |
| | `channel` | durationMs, rootSelf, interruptedBy, aim, tickMs hoặc attackSpeedTicks, onTick[], onComplete[] |
| | `zone` | shape (circle / rect along/across aim), at, offset, followCaster, durationMs, tickMs, groups[], blocksProjectiles, hiddenFromEnemies, trigger, maxActive, onUnitDeath |
| Thoát hiểm | `custom` | id, params – engine viết tay, **hạn chế** |

Mọi hình dạng gây hit có: `filter` (`TargetFilter`: team enemy/ally/any, includeSelf, kinds), `onHit[]`, `onCaster[]` (áp 1 lần lên caster sau khi tính hit, dùng được `ValueDef.perHit`), `maxTargets`, `fx` (gợi ý hình ảnh). **Mặc định `kinds` bỏ qua trụ và nhà chính.** `team: 'self'` = chỉ caster.

Bị `root` thì không dùng được `dash`/`blink`/`leapToTarget` (`castFailed: rooted`). `stun`/`airborne`/`silence` chặn mọi chiêu.

### 6.4 Hiệu ứng (`EffectDef.type`)
| type | Tham số | Ghi chú |
|---|---|---|
| `damage` | damageType, amount: ValueDef, isBasicAttack, multiplierIf[] | giảm bằng `mitigate()`; `true` không giảm |
| `heal` | amount | |
| `shield` | amount, durationMs, key | cùng key → thay khiên cũ |
| `status` | status, durationMs, power, distance, origin, fx | `slow.power` = tỉ lệ giảm; `nearsight.power` = bán kính nhìn; knockback/pull dùng `distance`, `origin` |
| `dot` | damageType, amountPerTick, tickMs, durationMs, key | cùng key cùng caster → làm mới |
| `buff` | mods[{stat,mode,value}], durationMs, key, maxStacks | `pct` nhân, `flat` cộng |
| `mark` | markId, durationMs, maxStacks, exclusive, trackDamage, atMaxStacks{effects,consume}, onExpire[] | dấu vô hình cho nội tại/combo |
| `cooldown` | slots: [..] / `'all'` / `'others'`, reduceMs, reset | luôn áp lên caster |
| `summon` | summonId, count, durationMs, at | `SummonDef` nằm trong `HeroDef.summons` |
| `custom` | id, params | |

Mọi hiệu ứng có `to?: Recipient` (`'target'` mặc định, `'caster'`, `{ nearestAlly: { radius, excludeSelf } }`) và `condition?: Condition`.

**`ValueDef`** (cộng tất cả các trường; trường nào cũng là `Scalar`): `base`, `adRatio`, `apRatio`, `casterMaxHpPct`, `casterMissingHpPct`, `targetMaxHpPct`, `targetMissingHpPct`, `targetCurrentHpPct`, `lastDamagePct`, `perHit`, `trackedDamagePct`. Quy ước: `target*` = **unit nhận hiệu ứng** (sau khi giải `to`). `lastDamagePct` = % sát thương sau giảm của hiệu ứng `damage` đứng ngay trước trong cùng danh sách (hút máu).

**`Scalar`** = số (mọi bậc như nhau) hoặc mảng theo bậc (`[60, 95, 130, 165]`, phần tử 0 = bậc 1, độ dài = `maxRank`).

### 6.5 Nội tại và hook
`PassiveDef` = `hooks[]` + `statMods[]` (chỉ số có điều kiện, tính mỗi tick) + `auras[]`. Dùng cho nội tại tướng, đồ, buff rừng, và `SkillDef.hooks` (hook gắn với chiêu khi đã học).

| HookEvent | Khi nào | `'target'` là |
|---|---|---|
| `onBasicAttack` | trước khi đòn đánh thường bắn ra; hỗ trợ `damageMult`, `replaceAttack` | mục tiêu đòn đánh |
| `onBasicHit` | đòn đánh thường trúng | unit trúng |
| `onSkillHit` | hiệu ứng của chiêu gây sát thương lên unit; `oncePerCast` | unit trúng |
| `onBeforeDamage` | mọi sát thương sắp áp; `damageMult`, `damagePerMarkStack`, `source` | nạn nhân |
| `onKill` | chủ hook kết liễu | nạn nhân |
| `onDamaged` | chủ hook nhận sát thương | kẻ tấn công |
| `onTick` | định kỳ `intervalMs` | chủ hook |
| `onEnterBush` | vào bụi | chủ hook |
| `onUnitDeathNearby` | unit khớp `unitFilter` chết trong `radius` | unit chết |

Tham số chung: `condition`, `everyNth` (bộ đếm riêng mỗi chủ), `cooldownMs` (nội tại có hồi), `cooldownGroup` (chung hồi nội tại, §6.14), `effects[]`. `Condition` có thêm `casterNotDamagedMs`, `anyOf` (§6.14).

### 6.6 Quy tắc engine cần giữ
- Hồi chiêu bắt đầu khi cast **thành công** (sau khi chọn được mục tiêu), tính `cooldownAfterCdr()`.
- `castTimeMs`: caster đứng yên, bị CC trong lúc này → hủy, **vẫn** tính hồi chiêu.
- Một unit chỉ trúng một lần mỗi hình dạng (projectile xuyên, dash path, line...).
- `projectile` dừng khi trúng unit đầu tiên (trừ `pierce`), chạm tường (trừ `stopAtWalls:false`) hoặc hết `range`; `ctx.point` = chỗ dừng.
- `zone.whileInside`: áp lại mỗi tick khi unit trong vùng, gỡ ngay khi ra (thời lượng trong effect bị bỏ qua).
- Đặc tính hệ (`CLASS_TRAITS`) engine viết tay, không nằm trong `HeroDef`.
- Khiên: nhiều khiên cộng dồn, sát thương trừ khiên sắp hết hạn trước.
- Slow: nhiều slow lấy cái mạnh nhất. Stun/root: lấy thời gian còn lại dài nhất.

### 6.7 Ví dụ chuẩn – Aldric (mẫu cho agent content)

> Số liệu sát thương/hồi chiêu dưới đây là **ví dụ** minh họa cấu trúc; content tự cân bằng khi điền thật (GAME_DESIGN §6). Các con số có trong GAME_DESIGN (300px, 100°, 25%…) thì phải giữ đúng.

```ts
import type { HeroDef } from '../types';

export const aldric: HeroDef = {
  id: 'aldric', name: 'Aldric', title: 'Hiệp sĩ thánh',
  world: 'light', heroClass: 'fighter', difficulty: 'easy',
  spriteSize: 32, collisionRadius: 22,
  basicAttack: { type: 'melee', windupMs: 250 },
  passive: {
    id: 'aldric_p', name: 'Nhát thứ ba', description: 'Đòn đánh thường thứ 3 +50% sát thương.',
    hooks: [{ on: 'onBasicAttack', everyNth: 3, damageMult: 1.5 }],
  },
  skills: [
    {
      id: 'aldric_1', slot: 1, name: 'Chém vòng cung', description: 'Chém hình nón 100°, 250px.',
      maxRank: 4, cooldownMs: [7000, 6500, 6000, 5500],
      targeting: 'direction', castRange: 250, castTimeMs: 150,
      indicator: { shape: 'cone', radius: 250, angleDeg: 100 },
      actions: [{
        kind: 'cone', radius: 250, angleDeg: 100, filter: { team: 'enemy' },
        onHit: [{ type: 'damage', damageType: 'physical', amount: { base: [60, 95, 130, 165], adRatio: 0.8 } }],
      }],
    },
    {
      id: 'aldric_2', slot: 2, name: 'Xung phong', description: 'Lướt 300px theo hướng con trỏ rồi nhận khiên nhỏ.',
      maxRank: 4, cooldownMs: [12000, 11000, 10000, 9000],
      targeting: 'direction', castRange: 300,
      indicator: { shape: 'line', length: 300, width: 44 },
      actions: [
        { kind: 'dash', to: 'aim', distance: 300, speed: 1200 },
        { kind: 'self', effects: [{
          type: 'shield', key: 'aldric_2', durationMs: 2000,
          amount: { base: [60, 90, 120, 150], casterMaxHpPct: 0.05 },
        }] },
      ],
    },
    {
      id: 'aldric_3', slot: 3, name: 'Phán xét',
      description: 'Nhảy lên mục tiêu, gây sát thương + 25% máu đã mất của mục tiêu.',
      maxRank: 2, cooldownMs: [60000, 45000],
      targeting: 'unit', castRange: 550,
      indicator: { shape: 'unit', range: 550 },
      actions: [{
        kind: 'leapToTarget', speed: 1400, untargetable: true,
        onLand: [{ type: 'damage', damageType: 'physical',
          amount: { base: [150, 250], adRatio: 1.0, targetMissingHpPct: 0.25 } }],
      }],
    },
  ],
};
```

### 6.8 Năm chiêu khó (tự kiểm hợp đồng)
Các đoạn dưới đã được typecheck với `shared/src/types` lúc viết tài liệu.

**Ragna 3 – Phóng lao 900px rồi lao tới chỗ giáo cắm.** Projectile dừng ở unit đầu tiên hoặc tường hoặc hết tầm; `onEnd` chạy với `ctx.point` = chỗ dừng; `dash to:'point'` lao tới đó.
```ts
{
  id: 'ragna_3', slot: 3, name: 'Phóng lao', description: 'Phóng lao 900px rồi lao tới chỗ giáo cắm.',
  maxRank: 2, cooldownMs: [70000, 55000], targeting: 'direction', castRange: 900,
  indicator: { shape: 'line', length: 900, width: 50 },
  actions: [{
    kind: 'projectile', speed: 1600, range: 900, radius: 25, filter: { team: 'enemy' },
    onHit: [{ type: 'damage', damageType: 'physical', amount: { base: [200, 320], adRatio: 1.0 } }],
    onEnd: [{ kind: 'dash', to: 'point', speed: 1800 }],
  }],
}
```
Nội tại Ragna (cộng dồn trên cùng mục tiêu) dùng `mark` `exclusive` + `damagePerMarkStack`:
```ts
hooks: [
  { on: 'onBeforeDamage', source: 'any', damagePerMarkStack: { markId: 'ragna_hunt', pct: 0.08 } },
  { on: 'onBasicHit', effects: [{ type: 'mark', markId: 'ragna_hunt', durationMs: 4000, maxStacks: 5, exclusive: true }] },
  { on: 'onSkillHit', effects: [{ type: 'mark', markId: 'ragna_hunt', durationMs: 4000, maxStacks: 5, exclusive: true }] },
]
```

**Mor'Ghul 3 – Lời nguyền r=350, 5s; địch chết trong vùng → xương binh phe mình.** `zone.onUnitDeath` với recipient = unit chết, `summon at:'target'` = sinh ra ở chỗ nó chết.
```ts
{
  id: 'morghul_3', slot: 3, name: 'Lời nguyền', description: 'Vùng r=350 trong 5s gây sát thương theo thời gian; địch chết trong vùng thành xương binh.',
  maxRank: 2, cooldownMs: [80000, 65000], targeting: 'point', castRange: 700,
  indicator: { shape: 'circle', radius: 350, range: 700 },
  actions: [{
    kind: 'zone', shape: { type: 'circle', radius: 350 }, at: 'point', durationMs: 5000, tickMs: 500,
    groups: [{ filter: { team: 'enemy' },
      onTick: [{ type: 'damage', damageType: 'magic', amount: { base: [30, 50], apRatio: 0.1 } }] }],
    onUnitDeath: {
      filter: { team: 'enemy', kinds: ['hero', 'minion', 'monster'] },
      effects: [{ type: 'summon', summonId: 'morghul_skeleton', count: 1, durationMs: 10000, at: 'target' }],
    },
  }],
}
```
(`morghul_skeleton` khai báo trong `HeroDef.summons` của Mor'Ghul; chiêu 2 dùng lại: `{ kind:'self', effects:[{ type:'summon', summonId:'morghul_skeleton', count:2, durationMs:10000, at:'caster' }] }`.)

**Vesk 2 – Blink 400px; hạ gục tướng → hồi ngay.** Hook gắn với chiêu (`SkillDef.hooks`).
```ts
{
  id: 'vesk_2', slot: 2, name: 'Bước bóng', description: 'Dịch chuyển 400px; hạ gục tướng thì hồi chiêu ngay.',
  maxRank: 4, cooldownMs: [14000, 13000, 12000, 11000], targeting: 'direction', castRange: 400,
  indicator: { shape: 'line', length: 400, width: 40 },
  actions: [{ kind: 'blink', to: 'aim', distance: 400 }],
  hooks: [{ on: 'onKill', condition: { targetKinds: ['hero'] },
    effects: [{ type: 'cooldown', slots: [2], reset: true }] }],
}
```
Vesk 3 (Màn đêm) cho tham khảo – `zone` r=500 6s đặt tại chỗ Vesk, hai nhóm hiệu ứng:
```ts
{ kind: 'zone', shape: { type: 'circle', radius: 500 }, at: 'caster', durationMs: 6000,
  groups: [
    { filter: { team: 'enemy', kinds: ['hero'] },
      whileInside: [{ type: 'status', status: 'nearsight', power: 150, durationMs: 0 }] },
    { filter: { team: 'self' },
      whileInside: [{ type: 'buff', key: 'vesk_3', durationMs: 0, mods: [{ stat: 'moveSpeed', mode: 'pct', value: 0.3 }] }] },
  ] }
```
(`nearsight.power` = bán kính nhìn còn lại, 150 là ví dụ.)

**Ion 3 – Quá tải: đánh dấu, 3s sau nổ thêm 30% tổng sát thương đã gây.** `mark.trackDamage` ghi lại sát thương Ion gây lên mục tiêu trong 3s; `onExpire` dùng `trackedDamagePct`.
```ts
{
  id: 'ion_3', slot: 3, name: 'Quá tải', description: 'Đánh dấu mục tiêu; sau 3s nổ thêm 30% tổng sát thương đã gây lên nó.',
  maxRank: 2, cooldownMs: [60000, 45000], targeting: 'unit', castRange: 500,
  indicator: { shape: 'unit', range: 500 },
  actions: [{
    kind: 'target', filter: { team: 'enemy', kinds: ['hero'] },
    effects: [{
      type: 'mark', markId: 'ion_overload', durationMs: 3000, trackDamage: true,
      onExpire: [{ type: 'damage', damageType: 'magic', amount: { trackedDamagePct: 0.3 } }],
    }],
  }],
}
```
Nội tại Ion: `{ on:'onBasicHit', effects:[{ type:'mark', markId:'ion_charge', durationMs:4000, maxStacks:3, atMaxStacks:{ consume:true, effects:[{ type:'damage', damageType:'magic', amount:{ base: 40, apRatio: 0.3 } }] } }] }`. Bẫy Ion (chiêu 2): `zone` + `trigger:{ filter:{team:'enemy', kinds:['hero','minion','monster']}, consume:true, armMs:500 }`, `hiddenFromEnemies:true`, `maxActive:2`, `groups:[{ filter:{team:'enemy'}, onEnter:[{ type:'status', status:'root', durationMs:1000 }] }]`.

**Rex 3 – Đạn siêu thanh: đứng yên ngắm 1s rồi bắn đúng một viên, bay xuyên tường tới hết bản đồ.** `channel` với `aim:'live'` (đổi hướng được tới lúc bắn), viên đạn nằm trong `onComplete` nên bị khống chế là mất. Đạn `stopAtWalls:false` vẫn dừng ở mép bản đồ. Khối `onTick` + `attackSpeedTicks` (xả đạn liên tục) engine vẫn hỗ trợ, hiện không tướng nào dùng.
```ts
{
  id: 'rex_3', slot: 3, name: 'Đạn siêu thanh',
  maxRank: 2, cooldownMs: [85000, 68000], targeting: 'direction', castRange: 5500,
  indicator: { shape: 'line', length: 5500, width: 80 },
  actions: [{
    kind: 'channel', durationMs: 1000, rootSelf: true, interruptedBy: ['cc'], aim: 'live',
    onComplete: [{
      kind: 'projectile', speed: 3200, range: 5500, radius: 40, pierce: true, stopAtWalls: false,
      filter: { team: 'enemy' }, fx: 'sonicBullet',
      onHit: [{ type: 'damage', damageType: 'physical', amount: { base: [190, 325], adRatio: 1.6 } }],
    }],
  }],
}
```
Nội tại Rex (mỗi 5 phát → phát sau bắn chùm): `{ on:'onBasicAttack', everyNth: 6, replaceAttack: [{ kind:'cone', radius: 450, angleDeg: 40, filter:{team:'enemy'}, onHit:[{ type:'damage', damageType:'physical', isBasicAttack:true, amount:{ adRatio: 1 } }] }] }` (đếm 5 phát thường, phát thứ 6 là chùm).

### 6.9 Bảng tra nhanh: mọi chiêu khác ghép từ khối nào
| Tướng | Nội tại | 1 | 2 | 3 |
|---|---|---|---|---|
| Gorrum | (bản cũ) onTick + condition casterStationaryMs 2000 → shield key; (bản mới) onDamaged + anyOf [targetKinds hero, casterHpBelowPct] + cooldownMs → shield to caster (§6.14) | projectile → stun 750 | self: shield + buff moveSpeed pct −0.3 | circle caster r300 → stun 1250 |
| Atlas-7 | onBasicHit everyNth 4 → stun 500 | projectile → status pull (origin caster) | zone rect acrossAim, followCaster, offset, blocksProjectiles 'enemy', 3s | dash aim 700, onHitAlongPath → airborne 1000 |
| Thiết Ngưu | auras r500 ally armor +10 | self shield + circle caster r250 → taunt 1000 | dash aim 350, onHitAlongPath → knockback origin aim | circle caster r400 → silence 1500 |
| Kharzul | statMods attackSpeed pct 0.6 scaleBy missingHpPct | cone: damage + heal to caster lastDamagePct 0.4 | circle caster r350, onCaster heal perHit | self: status undying 3000 |
| Kage | onBeforeDamage condition fromBehind, damageMult 1.2 | projectile 700 | self: stealth 2000 + buff moveSpeed 0.15 | blink behindTarget (unit 600) + target damage multiplierIf targetHpBelowPct 0.3 ×2 |
| Vesk | onTick 1000 condition casterInBush → heal casterMaxHpPct 0.01 | cone ngắn | (ví dụ trên) | (ví dụ trên) |
| Ion | (ví dụ trên) | line 600 (xuyên) | zone trap (ví dụ trên) | (ví dụ trên) |
| Pyra | onSkillHit → dot targetMaxHpPct 0.02/1000ms 3s | projectile 800 explode r120 | zone rect acrossAim length 400, 4s | delay 1000 telegraph r250 + circle point r250 |
| Nguyệt Cơ | mark maxStacks 3 atMaxStacks stun 1000 fx freeze đặt trong onHit/onEnter từng chiêu (§6.14) | projectile → slow 0.25 | delay 1000 telegraph r200 + circle point r200 → stun fx freeze | zone r450 4s: onTick damage + whileInside slow 0.4 |
| Mor'Ghul | onUnitDeathNearby r500 enemy minion → heal caster casterMaxHpPct 0.02 | target: damage + heal to caster lastDamagePct 0.5 | self summon 2 | (ví dụ trên) |
| Elara | statMods moveSpeed pct 0.15 condition casterInJungle | circle point r220 | dash awayFromAim 350 + self buff moveSpeed 0.25 2000 | projectile 2500 (kinds hero) → root 1500 |
| Rex | (ví dụ trên) | cone 450 | projectile explode r180 → knockback origin center | (ví dụ trên) |
| Lumen | onBasicHit → heal to nearestAlly r500 excludeSelf, targetMaxHpPct 0.02 | line 900 | circle caster r500 ally includeSelf → buff attackSpeed pct 0.3 4000 | channel 1500 rootSelf → onComplete line 4000 |

Không chiêu nào cần `custom`. Nếu content thấy thiếu khối → ghi vào báo cáo, không tự thêm type.

### 6.10 Hành vi engine đã cài (T3.1)

**Cast** (`skills/cast.ts`). Thứ tự kiểm: chết → `dead`; bậc 0 → `notLearned`; còn hồi → `cooldown`; stun/airborne/knockback/pull/**taunt** → `stunned`; silence → `silenced`; root + chiêu có `dash`/`blink`/`leapToTarget` ở cấp ngoài cùng → `rooted`; đang cast time / channel / dash / leap → `busy`; chiêu `unit`: `targetId` hợp lệ (khớp filter của khối `target` đầu tiên, mặc định địch; không untargetable; địch không tàng hình) hoặc unit gần con trỏ nhất trong 120px, không có hoặc mép–mép xa hơn `castRange` → `noTarget`. Thất bại: `castFailed` chỉ gửi người cast, không tính hồi chiêu. Thành công: hồi chiêu `cooldownAfterCdr(scalarAt(cooldownMs, bậc), cdr)` tính ngay; hủy windup đánh thường (giữ khóa mục tiêu); phá tàng hình; quay mặt theo `dir`. `point` = con trỏ kẹp trong `castRange` (chiêu `unit`: vị trí mục tiêu; `self`: vị trí caster) – **khóa lúc cast** (delay sau đó vẫn dùng điểm cũ).
`castTimeMs`: không đi, không đánh; bị CC ngắt (stun/airborne/knockback/pull/silence/taunt) → hủy, hồi chiêu vẫn tính.

**Script** (`skills/runner.ts`): chạy lần lượt; `delay` dừng script `ms`; `dash`/`leapToTarget` dừng tới khi tới nơi (bị motion khác thay thế → script hủy); `channel` dừng tới khi xong (bị ngắt → bỏ `onComplete` và phần còn lại); `projectile` không chặn (bay tiếp, `onEnd` chạy script con). Danh sách lồng (`onArrive`, `onEnd`, `onTick`, `onComplete`) chạy script con với bản sao ngữ cảnh.
- `projectile`: quét đoạn đi trong tick (không xuyên), trúng gần trước; `pierce:n` = xuyên n unit (dừng ở unit thứ n+1); tường cắt theo bước 8px (tâm đạn); zone `blocksProjectiles` hủy đạn (không nổ, không `onEnd`). Đạn chiêu nằm trong `MatchState.projectiles` với `fx = skillId`, `skillId`.
- `line`: đoạn dày `width` từ anchor theo `dir`, tường cắt độ dài (tâm). `circle`/`cone`: unit chạm (khoảng cách tâm ≤ bán kính + bán kính unit; nón cộng thêm góc `asin(r/d)`). `maxTargets` giữ unit gần nhất.
- `dash`: tốc `speed`, tường chặn (đi < 50% bước → dừng), trúng dọc đường mỗi unit 1 lần. `blink aim`: tối đa `distance`, không vượt con trỏ, lùi dần khỏi tường. `blink behindTarget`: sau lưng mục tiêu **theo hướng mặt của mục tiêu** (hợp với `fromBehind`). `leapToTarget`: bay qua tường, bám mục tiêu, chạm (mép–mép ≤ 30px) → `onLand`; tối đa 2.5s.
- `channel`: tick đầu ngay lúc bắt đầu; chu kỳ `tickMs` hoặc `1000/(tốc đánh × attackSpeedTicks)`; `interruptedBy`: `cc` = stun/airborne/knockback/pull/silence/taunt (root, slow không ngắt), `move` = có phím WASD, `damage` = bị sát thương. `rootSelf` mặc định true.
- `zone`: tâm = anchor + `offset`·dir; `followCaster` bám caster (có offset thì đặt trước mặt theo hướng mặt hiện tại); rect: `angle` (ZoneState/ZoneView) = **hướng cạnh dài `length`** (`acrossAim` = dir + 90°). Thành viên = hình tròn unit chạm vùng. `onEnter` 1 lần/unit/nhóm (kể cả unit có sẵn lúc tạo); `onTick` mỗi `tickMs` (lần đầu sau `tickMs`); `whileInside` áp lại mỗi tick với thời hạn 2 tick, khóa theo zone → rời vùng mất trong ≤ 1 tick. Bẫy: trơ tới khi unit khớp `trigger.filter` chạm (sau `armMs`), rồi `onEnter` mọi nhóm 1 lần, `consume` → biến mất. `maxActive` bỏ zone cũ nhất cùng khối của caster. `hiddenFromEnemies` → `ZoneState.hidden = true` (M5: server không bao giờ gửi vùng này cho client phe địch). `onUnitDeath`: unit khớp filter chết trong vùng → hiệu ứng với recipient = unit chết.
- `custom`: `server/src/sim/custom/index.ts` (`customActions`, `customEffects`); id chưa đăng ký → bỏ qua + cảnh báo 1 lần.

**Hiệu ứng** (`skills/effects.ts`): `damage` xếp hàng (áp ở bước 10) nhưng ước lượng sau giảm ngay để `lastDamagePct` dùng được; nhân `onBeforeDamage` của kẻ gây lúc xếp hàng. Bước 10: untargetable bỏ qua → giảm giáp/kháng → khiên (sắp hết hạn trước; `DamageEvent.absorbed`) → máu → `undying` giữ ≥ 1 → `trackDamage` → `onDamaged`. `heal` áp ngay (không quá máu tối đa). `shield` cùng key thay khiên cũ (mặc định key = skill id). `dot` cùng key + cùng caster → làm mới thời hạn, giữ nhịp tick; giá trị tính lại mỗi tick theo unit nhận. `buff` cùng key → làm mới + 1 stack (tới `maxStacks`), mod × stack. `mark` theo (markId, caster); `exclusive` gỡ dấu cùng loại của caster khỏi unit khác; đủ stack → `atMaxStacks` (chạy như nội tại, không gây `onSkillHit`). `summon`: `SummonDef` trong `HeroDef.summons` của chủ; AI `attackNearest` đánh địch gần nhất trong 600px quanh chủ, không có thì theo chủ; hết `durationMs` thì biến mất; đồng bộ qua `MatchState.units` (kind `summon`). Hạ gục bởi summon tính cho chủ.

**Trạng thái**: stun/airborne/knockback/pull chặn đi + đánh + chiêu; root chặn đi + dash/blink/leap; silence chặn chiêu; taunt chặn WASD + chiêu, ép đánh thường người khiêu khích (vẫn tự áp sát); stealth: địch không khóa/chọn được (chiêu diện rộng vẫn trúng), mất khi đánh thường, gây sát thương hoặc tung chiêu; undying: máu ≥ 1; untargetable: không bị chọn, không bị trúng, sát thương bỏ qua (leap tự untargetable). Knockback/pull = motion có tường chặn; thời gian = `durationMs` (0 → 1000/1200 px/s); pull không `distance` = kéo tới chạm caster (origin `center` → tới tâm). **Cộng dồn**: slow mỗi nguồn (caster hoặc zone) một bản, **lấy bản mạnh nhất** (không cộng); các loại khác một bản: thời hạn = dài nhất còn lại, `power` = mới nhất. **Đỡ đòn**: CC từ phe địch × (1 − 0.15) (`ccDuration`), không áp cho `whileInside`.

**Chỉ số** (bước 3): `(gốc + Σflat) × (1 + Σpct)` từ buff (× stack), `statMods` (điều kiện, `scaleBy`), aura nhận được, đặc tính Sát thủ (+20% tốc chạy khi 3s không gây/nhận sát thương liên quan tướng); sau đó tốc chạy × (1 − slow mạnh nhất). Máu tối đa tăng → máu hiện tại tăng theo; giảm → kẹp. Gán object mới vào `unit.stats` từ ngoài (test/dev) = thay chỉ số gốc. Đặc tính Pháp sư: chiêu (ngữ cảnh chiêu, không phải nội tại/dot) gây sát thương lên tướng địch → −0.5s các chiêu khác, 1 lần/cast. Đấu sĩ, Xạ thủ: như T2.1 / `heroStatsAtLevel`.

**Hook**: `fireHooks` kiểm `source` (onBeforeDamage), `oncePerCast`, `cooldownMs`, `condition` (caster = chủ hook, target = unit của sự kiện), rồi `everyNth` (bộ đếm chỉ tăng khi điều kiện đúng). Hook chiêu (`SkillDef.hooks`) chỉ chạy khi chiêu đã học; Scalar trong hook chiêu đọc theo bậc chiêu, trong nội tại theo bậc 1. Hiệu ứng của hook chạy với `source: 'passive'` → không kích `onSkillHit` (tránh vòng lặp). `onBasicHit` kích lúc đòn trúng được xếp hàng (cận chiến: lúc ra đòn; đạn: lúc chạm). `onTick` lần đầu ở tick đầu tiên rồi mỗi `intervalMs`. Cờ `casterInBush` (ô `"`), `casterInJungle` (ô `,`) tính từ tile dưới tâm unit mỗi tick.

**Điểm chiêu (từ M4)**: cấp L có `skillPointsAtLevel(L)` điểm (cấp 1 = 1 điểm, GD §4; `BONUS_SKILL_POINTS` = 0, chỉ còn là núm chỉnh); ult cần cấp 4/8 (`canLevelSkill`). Dùng `devSetLevel` để thử ult (đặt luôn XP về mốc đầu cấp đó).

**Lệnh dev** (chỉ khi `NODE_ENV !== 'production'`): `devTeleport {x,y}` (điểm trống gần nhất, hủy motion), `devSetLevel {level}` (1..10, chỉ số gốc theo cấp, điểm chiêu = tổng − đã dùng, giữ số máu đã mất), `devResetCooldowns {}`. Client: `GameNet.dev?.teleport(x,y) / setLevel(n) / resetCooldowns()`.

**Hiệu năng**: `server/src/sim/perf.test.ts` – 6 tướng spam chiêu mỗi tick (bỏ cast time) trên RIFT_MAP, ~50 zone sống: trung bình ~0.3ms/tick, p95 < 1ms.

### 6.11 Trụ, nhà chính, rừng, XP/vàng (T4.1)

**Trụ và nhà chính** (`systems/structures.ts`): sinh lúc tạo `World` từ `MapDef.towers` (id = id trong map, `defId` = tier) + mỗi phe một nhà chính `<team>-nexus` (kind `nexus`, `defId` = `core`) tại `BaseDef.nexus`. Mặc định chỉ sinh khi map có trụ (`WorldOptions.structures` để ép). Máu/sát thương/tầm/tốc đánh theo `TOWER_STATS`, nhà chính `NEXUS_HP` và không bắn. Giáp/kháng phép 40/40, bán kính trụ 24, nhà chính 64 (`tuning.ts`, TBD). Trụ/nhà chính còn sống là **vật cản tròn** (`World.obstacles`, `sim/obstacles.ts`; client dự đoán dùng bản sao `client/src/net/obstacles.ts` với danh sách lấy từ `units` kind tower/nexus còn sống). Vỡ rồi thì **không chặn nữa** (đổ nát vẫn ở trong state với `dead = true`). Tile của map không đổi.
- Bị đánh thường được; chiêu mặc định không trúng (bộ lọc `kinds` mặc định loại `tower`/`nexus`).
- **Thứ tự bảo vệ** (theo tier/lane, tính lại mỗi tick, đồng bộ `UnitState.invulnerable`): trụ ngoài luôn đánh được; trụ trong khi trụ ngoài cùng phe cùng đường đã vỡ; trụ nhà (tier `nexus`) khi **ít nhất một** trụ trong của phe đó vỡ (TBD); nhà chính khi trụ nhà vỡ. Sát thương vào unit `invulnerable` bị bỏ qua (không có event).
- **AI trụ** (1 phát/giây, đạn đuổi 1400px/s, `ProjectileState.fx = 'tower'`, event `damage.source = 'tower'`): (1) tướng địch gây sát thương lên tướng phe trụ ở bước damage của tick trước, cả hai trong tầm → chuyển sang tướng đó; (2) giữ mục tiêu hiện tại nếu còn hợp lệ và trong tầm; (3) unit không phải tướng gần nhất (lính, summon, sứ giả), rồi tướng gần nhất. Tầm tính mép–mép. Quái trung lập bị bỏ qua. Phát liên tiếp vào cùng một tướng: `towerDamage(dmg, n)` (+25%/phát), đổi mục tiêu → đếm lại. `UnitState.targetId` = mục tiêu hiện tại.
- Trụ vỡ: `TOWER_GOLD_TEAM` cho mọi tướng phe kia + `announce towerDestroyed`. Nhà chính vỡ: `World.endMatch(phe kia)` → `phase = 'ended'`, `winner`, event `gameOver`; room đồng bộ `MatchState.phase/winner`.

**Rừng** (`systems/jungle.ts`): `CampPlacement.campDefId` tra trong `JUNGLE_CAMPS` (`WorldOptions.campDefs` để thay, `{}` = tắt rừng). Quái: kind `monster` (bãi kind `boss` → kind `boss`), team `neutral` (địch của cả hai phe), id `m<n>`, `defId` = `MonsterDef.id`. Vị trí: `CampPlacement.spawns` hoặc con đầu ở tâm, các con sau trên vòng 70px.
- Sinh ở `firstSpawnMs`; cả bãi chết → sinh lại sau `respawnMs`. Boss sinh → `announce bossSpawned`.
- Đứng yên tới khi bị đánh. Mọi sát thương vào một con → kẻ gây (unit thật, summon cũng tính) vào danh sách thù của **cả bãi**; mỗi con đánh kẻ gần nhất trong danh sách (cận chiến có windup, `damage.source = 'monster'`). Một con ra xa tâm bãi quá `JUNGLE_LEASH_RANGE`, hoặc danh sách thù không còn ai hợp lệ (chết, tàng hình, untargetable) → **reset**: cả bãi đi về chỗ sinh nhanh hơn 1.5×, `invulnerable`, xóa trạng thái, về tới nơi thì đầy máu.
- Thưởng: XP + vàng của `MonsterDef` cho người kết liễu (summon → chủ). Bãi sạch: `reward.type = 'buff'` → `PassiveDef` gắn tạm `durationMs` cho người kết liễu (`SimUnit.timedPassives`; hook với `sourceId` = id passive, `statMods` cộng ở bước stats, `cdr` vẫn kẹp `MAX_CDR` lúc tính hồi chiêu), `announce buffTaken`, mất khi chết (TBD: GD không nói chuyển buff cho kẻ hạ); bãi boss → `BOSS_XP_TEAM` cho cả đội + `announce bossKilled`; `reward 'herald'` → đội hạ Boss nhận 1 Sứ giả (§6.13). Kết liễu quái → +1 CS.

**XP, cấp, vàng** (`systems/progression.ts`): `grantXp` cộng XP (cả khi chết), mỗi cấp lên gọi `World.setLevel(…, { keepXp: true })` → chỉ số cấp mới (giữ số máu đã mất), điểm chiêu = tổng − đã dùng, event `levelUp`. Hạ tướng: `heroKillXp` + `HERO_KILL_GOLD` cho người kết liễu (summon → chủ; trụ/quái kết liễu thì không ai nhận); hỗ trợ chia đều 50% `HERO_KILL_GOLD`, không XP (M5, TBD – §6.13). Vàng: khởi đầu `START_GOLD`, +`PASSIVE_GOLD_PER_SEC` mỗi giây trận (không gửi event), các khoản khác gửi `gold` chỉ cho chủ (`reason`: hero/tower/monster). `shareXpNear` (chia XP lính trong 1400px) – dùng cho lính từ T5.1 (§6.12).

### 6.12 Lính và bot tướng (T5.1 phần lính, T6.1 phần bot)

**Đợt lính** (`systems/minions.ts`, bước 13): đợt đầu lúc `MINION_FIRST_WAVE_MS`, sau đó mỗi `MINION_WAVE_INTERVAL_MS`. Mỗi đợt, mỗi đường (`MapDef.lanes`) mỗi phe (map rift: 3 đường `top` / `mid` / `bot`, cùng id cho cả hai phe → mỗi đợt 3 × 2 × 4 = 24 lính): `MINION_WAVE.melee` cận rồi `MINION_WAVE.ranged` xa, xếp hàng từ `BaseDef.minionSpawn[lane]` theo hướng đoạn đường đầu (cận đi trước, cách nhau 44px). Unit kind `minion`, `defId` = `melee` | `ranged`, id `n<k>`, chỉ số `MINION_STATS`, bán kính 18/16. Bật mặc định khi World sinh công trình và map có đường; `WorldOptions.minions` = `false` / `true` / danh sách phe (test). `World.waveCount`, `nextWaveAt`.
- **AI** (bước 4): (1) *gọi trợ giúp*: tướng địch vừa gây sát thương lên tướng phe mình trong 700px quanh lính, bản thân trong tầm phát hiện → đánh tướng đó 2s (`MINION_HELP_MS`, gia hạn khi nó đánh tiếp); (2) giữ mục tiêu lính/summon còn hợp lệ trong 850px; mục tiêu tướng/công trình được xét lại mỗi tick; (3) gần nhất trong `MINION_AGGRO_RANGE` = 700 (tâm lính → mép mục tiêu): lính/summon/sứ giả → tướng → trụ/nhà chính **không** `invulnerable` (nên tự theo thứ tự bảo vệ). Không đánh quái trung lập. Trong tầm (mép–mép) → windup 250/300ms rồi cận chiến gây sát thương / xa bắn đạn đuổi 900px/s (`ProjectileState.fx = 'minion_ranged'`); `damage.source = 'minion'`, tốc đánh theo `MINION_STATS` (1/s). Không mục tiêu → đi theo `lanes[].waypoints[team]` (tới trong 72px, hoặc đã vượt: trong 200px và điểm sau gần hơn → điểm tiếp). Đi thẳng, trượt theo tường (`moveCircle`) và vật cản trụ; đi < 12px trong 500ms → lách chéo 70° trong 600ms (`systems/walk.ts`). Lính đẩy nhau nhẹ (30% chồng lấn/tick, tối đa 4px), tướng đẩy lính (một chiều, không làm lệch dự đoán của client).
- **Trụ**: luật cũ (§6.11) áp cho lính thật: ưu tiên unit không phải tướng gần nhất; chuyển sang tướng đánh tướng phe trụ.
- **Thưởng** (bước 11): `MINION_GOLD` cho tướng kết liễu (summon → chủ; trụ/lính kết liễu → không ai), event `gold reason 'minion'`; `MINION_XP` chia đều tướng **phe kia** còn sống trong `XP_SHARE_RADIUS` (dù ai kết liễu). Lính chết bị xóa khỏi state ngay (như quái); client dùng event `death` (`unitKind: 'minion'`).
- Tinh chỉnh: `tuning.ts` (`MINION_*`, `WAYPOINT_*`, `STUCK_*`).

**Bot tướng** (`sim/bots/heroBot.ts`, `bots/nav.ts`, `bots/pathfind.ts`, `bots/camps.ts`): `World.addBot(heroId, { lane?, role? })` biến một tướng có sẵn thành bot; `World.bots`; `removeHero` gỡ bot. Bot chỉ ra lệnh qua `enqueue*` (tốc chạy, tầm, hồi chiêu, điểm chiêu do sim kiểm như người chơi). Mỗi bot có `Rng` riêng = seed trận XOR hash(id hero).
- **Vai trò** (`botRole`, theo `spawnIndex` trong đội): mỗi đường của map một người đi đường trước (thứ tự `MapDef.lanes`), rồi 1 người đi rừng (nếu map có bãi quái thường), người thừa vào đường từ cuối lên. Map rift 3 đường, đội 5: 0 trên, 1 giữa, 2 dưới, 3 rừng, 4 dưới (đội ít hơn: đường trước, rừng sau). `BotOptions.lane` → đi đường đó; `BotOptions.role` ghi đè. Người thật không được gán gì.
- **Điều phối đội** (`bots/team.ts`, `TeamPlanner` mỗi phe, chạy mỗi `BOT_TEAM_THINK_MS` trước khi bot nghĩ): `botRole` chỉ là việc ban đầu; planner theo dõi đường thật của từng người chơi (đứng gần đường ≥ 4s lần đầu, ≥ 12s để đổi đường, ≥ 20s trong rừng; chết hoặc về nhà không tính) rồi chia: đường không có người → rừng → đi kèm. Bot tạo với `lane` / `role` cho trước giữ nguyên việc. Mỗi phe có tối đa một **lời gọi** (`call`): `fight` (tướng hai phe đánh nhau, chỉ tính địch phe mình thấy) hoặc `boss` (tập trung, rồi cùng đánh). Bot trong lời gọi bỏ đường / bãi cho tới khi lời gọi kết thúc; rút lui hoặc chết thì ra khỏi lời gọi. Hằng số: `BOT_FIGHT_*`, `BOT_BOSS_*`, `BOT_HUMAN_*` trong `tuning.ts`. Bot rừng chỉ nhận lời gọi giao tranh từ cấp `BOT_FIGHT_JUNGLER_LEVEL` và khi không đang dọn dở bãi.
- **Di chuyển**: tiến độ trên polyline `[suối, ...waypoints phe mình]` của đường (chiếu vị trí lên đường → "tiến độ" s, đi theo góc của đường) cho ra điểm cần tới; góc đường trùng công trình (trụ đặt trên waypoint) → nhắm qua nó. Bước đi thật (`NavFollower`): đường thẳng thông (vòng tròn bán kính tướng không chạm tường/công trình, kiểm tối đa mỗi 250ms) → đi thẳng; không thì theo đường đi trên lưới (`NavGrid`: A* 8 hướng trên ô, không cắt góc, ô cạnh tường đắt hơn, ô trong tầm trụ địch (+120px) đắt hơn nhiều; công trình còn sống chặn ô (bán kính + 32px), dựng lại khi `World.obstacles` đổi; rồi kéo căng (string pulling) theo tầm nhìn thẳng). Mỗi bot lập lại đường khi mục tiêu dời > 72px, sau 4s, hoặc khi kẹt; toàn World tối đa 2 lần tìm đường mỗi tick (A* có trọng số heuristic 1.2; sau khởi động: trung bình ~0.3ms, tối đa ~1.4ms + kéo căng ≤ 0.6ms một lần). Kẹt (< 12px trong 500ms) → lách chéo 600ms + lập lại đường; `stats.stuck` / `stats.stuckLong` (muốn đi mà không rời 96px trong 5s).
- **Rừng** (`bots/camps.ts`, đọc dữ liệu bãi/quái, không theo id): bãi "của phe" = gần suối phe đó hơn (boss trung lập). Nhận bãi khi: có quái, không đang về chỗ (leash), không có tướng địch trong 1000px, tâm bãi ngoài tầm trụ địch + 350px, và ước lượng sát thương phải chịu khi đánh một mình (đánh con yếu trước, dps đánh thường × 1.3) còn chừa ≥ 30% máu (`BOT_CAMP_HP_RESERVE`). Đánh con ít máu nhất, dùng chiêu 1/2 lên quái (ult chỉ lên boss), vẫn đáp trả tướng địch đe dọa; bãi reset (leash) → bỏ ngay, không đụng bãi đó 10s (`stats.campResets`). *Đi rừng*: bãi phe mình gần nhất; bãi phe địch từ cấp 7; boss chỉ từ cấp 9, máu ≥ 80% và ≥ 2 đồng đội (máu ≥ 60%) trong 1600px quanh boss (không bao giờ đánh boss một mình); không bãi nào → đuổi tướng địch < 45% máu trong 1800px (gank), hoặc chờ ở bãi sắp hồi (≤ 15s), hoặc chơi đường gần nhất; máu < 60% mà bãi còn sống đều quá sức → về nhà. *Đi đường*: lấy bãi phe mình trong 1300px khi đường không có lính phe mình, máu ≥ 65%, không phải buff khi đội có bot đi rừng, không trùng bãi bot khác đang lấy; xong thì quay lại đường. `stats.camps` = số bãi đã dọn.
- **Vị trí**: sau lính phe mình xa nhất trên đường đó 120px (cận) / 230px (xa); không có lính → trước trụ ngoài cùng còn sống của mình trên đường 100px. Không bao giờ vào tầm trụ địch (+80px) trừ khi trụ đó đang bắn lính/summon phe mình **và** lính phe mình trong tầm còn đủ máu cho 3 phát trụ (`BOT_TOWER_TANK_SHOTS`); bị trụ nhắm → lùi 1.5s.
- **Mục tiêu** (trong tầm đánh + 350): tướng địch vừa đánh mình (3s) / ở gần (tầm + 150) / thấp máu (< 35%) – khi đủ "can đảm" (máu ≥ 45% hoặc địch ít máu hơn) → công trình an toàn trong tầm + 100 → lính máu thấp nhất trong tầm (last hit) hoặc gần nhất → công trình an toàn xa hơn → (máu ≥ 60%) tướng địch bất kỳ trong tầm. Bỏ mục tiêu khi **chỗ đứng để đánh nó** (trên đoạn mục tiêu → bot, cách mục tiêu tầm đánh) nằm trong tầm trụ nguy hiểm (trước đây xét vị trí mục tiêu: bản đầu, đường giữa có trụ ngoài cách tâm 645px nên bot cận chiến không bao giờ đánh lính ở tâm). Mục tiêu ngoài tầm mà bị tường chắn → giữ khóa đánh, đi theo đường lưới tới khi thông. Đánh = gửi `attack {targetId}` mỗi 200ms (giữ chuột), WASD = 0 để tự áp sát.
- **Chiêu** (đọc `SkillDef`, không theo tên tướng – `skillPlan()`): *offensive* = có `filter.team: 'enemy'` ở bất kỳ khối/hiệu ứng nào; *mobility* = khối cấp ngoài `dash` (`awayFromAim` → 'away'), `blink`/`leapToTarget` → 'toward'; tầm = `castRange` (chiêu `self`: bán kính circle/cone/zone đầu tiên). Thứ tự xét 3 → 1 → 2. Offensive: tướng địch trong 95% tầm (ít máu nhất; `unit` → `targetId`); không có tướng thì chiêu 1/2 (không ult) dùng vào lính khi ≥ 3 lính địch quanh mục tiêu trong 250px và máu > 50%. Không offensive (buff/khiên/lướt tới): dùng khi tướng địch trong tầm đánh + 250. 'away': chỉ dùng để chạy. Giữa hai lần thử cast: 350–900ms (RNG).
- **Nâng chiêu**: có điểm → ult nếu `canLevelSkill`, không thì chiêu 1/2 bậc thấp hơn (hòa → 1).
- **Rút lui**: máu < 30% → bỏ đánh; không có tướng địch (thấy được) trong 1000px (`BOT_RECALL_SAFE_RADIUS`, mép–mép) và 1.5s không bị sát thương (`BOT_RECALL_QUIET_MS`) → **về nhà (B)**, đứng yên trong lúc kênh; địch xuất hiện → đi bộ (WASD hủy kênh). Không thì đi bộ về suối (`NavFollower`, từ bất kỳ đâu kể cả trong rừng), có tướng địch trong 450px thì dùng chiêu 'away' (point = địch) hoặc chiêu lướt tới không offensive (point = hướng về nhà); trong 60% bán kính suối thì đứng hồi; ≥ 90% → quay lại đường. Chết → hồi sinh → đi lại (chế độ 'lane').
- **Mua đồ** (M5): trong vùng cửa hàng hoặc đang chết, mỗi 500ms (`BOT_SHOP_INTERVAL_MS`): danh sách = món có hệ của tướng trong `ITEM_CLASSES`, giày (món có `moveSpeed`) trước rồi rẻ trước, không mua trùng món; còn ô → mua món đầu danh sách nếu đủ vàng; đủ 3 ô → bán món rẻ nhất (không phải giày) để mua món đắt ≥ 1.5× (`BOT_UPGRADE_RATIO`) nếu vàng + tiền bán đủ. `HeroBot.stats` thêm `recalls`, `buys`, `sells`.
- **Room** (`MatchRoom`): `JoinOptions.fillBots: true` → giữ 3v3 (bot lấp mọi chỗ trống); `bots: N` → tối đa N bot (giới hạn bởi chỗ trống). Đọc ở `onCreate` **và** mỗi `onJoin` (phòng đã có thể được yêu cầu thêm bot, không giảm). Người thật vào phòng đủ 6 → thay một bot (ưu tiên phe người đó chọn), người thật rời → bot lấp lại (khi đang bật). Bot: id `bot_<n>`, tên `Bot <HeroDef.name>`, `HeroState.isBot = true`, `sessionId = ''`, tướng lấy luân phiên trong `HEROES` (id sắp xếp) tránh trùng trong đội. Client: `?bots` / `?bots=1` / `?bots=fill` → `fillBots`, `?bots=N` (N ≥ 2) → `bots: N` (`client/src/scenes/BootScene.ts`).
- **Headless**: `npm run sim -- --mode bots --bots 10 --seconds 900 [--seed N]` – in thêm số bãi dọn / quái hạ mỗi phe, số lần kẹt, vai trò từng bot, tick > 5ms.
- **Nhịp trận (ghi chú cân bằng)**: với số liệu lính/trụ hiện tại (GD §5), 3v3 bot cân nhau thường giằng co ở giữa đường 10–25 phút mà chưa phá trụ; một bên áp đảo (3 bot vs phe trống) phá trụ ngoài ở phút ~5–7, nhà chính ~13. Lính một mình (không ai cản) phá trụ ngoài sau ~7 phút.
- **5v5 bot trên map 3 đường** (`npm run sim -- --mode bots --bots 10 --seconds 900`, seed 3 / 7): 23–24 tướng chết, 2 trụ ngoài vỡ trong 15 phút, mỗi phe dọn ~38–45 bãi (gần hết do bot đi rừng, lên cấp tối đa ~phút 9; bot đi đường lấy 0–2 bãi), không ai đánh boss (chưa bao giờ đủ 2 đồng đội quanh boss), không lần kẹt dài nào; tick trung bình ~0.42ms, 4–5 tick > 5ms trên 18000 (khởi động JIT / GC).
- **Hiệu năng**: `perf.test.ts` – 6 bot + 40–57 lính + trụ + rừng: trung bình ~0.5ms/tick, p95 < 1ms.

### 6.13 Cửa hàng, về nhà, Sứ giả, bảng điểm (M5)

**Cửa hàng** (`systems/shop.ts`). `buy {itemId}` / `sell {slot}` kiểm dạng lúc nhận (`World.enqueueBuy/enqueueSell`), áp ở bước 1 theo thứ tự hàng đợi (kể cả khi chết). Đồ lấy từ `ITEMS` (`getItem`). `SimHero.items`: `ITEM_SLOTS` ô, `''` = trống; mua vào ô trống đầu tiên, bán để trống ô đó (không dồn).
- Vùng mua: trong `SHOP_RADIUS` quanh **nhà chính** phe mình (GD §4) **hoặc** trong suối (`FOUNTAIN_RADIUS`); **đang chết thì mua/bán ở đâu cũng được** (kiểu LoL, TBD).
- Từ chối (`ShopEvent.reason`): `unknownItem`, `range`, `duplicate` (đã có món đó và món đó có nội tại – nội tại không cộng dồn; món không nội tại mua trùng được), `slots`, `gold`; bán: `emptySlot`. Bán hoàn `floor(cost × SELL_REFUND_RATIO)` (event `gold reason 'sell'`). Mỗi yêu cầu → event `shop` chỉ gửi người mua (`ok`, `itemId`, `slot`, `gold` sau khi mua).
- Chỉ số: `ItemDef.stats` cộng **phẳng** ở bước 3 cùng buff (`(gốc + Σflat) × (1 + Σpct)`), riêng `attackSpeed` của đồ là **% tốc đánh gốc** (mô tả đồ ghi "+35% tốc đánh"; quyết định của engine). `passive.statMods` (vd. Trượng Tinh Vân +15% AP) đi chung pipeline `statMods` của nội tại tướng → pct sau flat. `passive.auras` gom cùng aura tướng. `cdr` của tướng bị kẹp ở `MAX_CDR` (cả đồ + buff xanh). Máu tối đa tăng → máu hiện tại tăng theo.
- Nội tại: hook của `passive.hooks` thêm vào `SimUnit.hooks` khi mua (`sourceId = 'item:<id>'`, bậc 1), gỡ khi bán. Cung Bão Tốc (`onBasicHit` → `damage` magic 25) gây sát thương thật (nguồn `passive`, không kích lại `onBasicHit`); Khiên Thành Trì (`onDamaged` + `casterHpBelowPct` + `cooldownMs`) – cùng `key` thì thay khiên cũ.
- **Hút máu** (`Stats.lifesteal`, nay mới cài): đòn đánh thường hồi `sát thương sau giảm × lifesteal`, áp sau vòng sát thương (như đặc tính Đấu sĩ).

**Về nhà** (`systems/recall.ts`). Lệnh `recall` (bước 1): bắt đầu nếu còn sống, chưa về nhà, không bị khống chế (stun/airborne/knockback/pull/silence/taunt), không đang cast/kênh/lướt; bỏ khóa đánh thường. `SimHero.recall = { startedAt, endsAt = startedAt + RECALL_MS }`. Hủy (bước 12, trước khi hoàn tất) khi: bấm WASD (`pressedMove`), bị sát thương (kể cả khiên đỡ hết), bắt đầu đánh thường (windup), dùng chiêu (cast thành công hủy ngay ở `cast.ts`), lệnh `attack`, bị motion (lướt/hất), bị khống chế, chết. Tick có `now + TICK_MS ≥ endsAt` → dịch chuyển về điểm sinh ở suối (`spawnPoint`), hủy motion/khóa mục tiêu. Đồng bộ `HeroState.recallStartAt/recallEndsAt` (0/0 = không về nhà) để vẽ thanh kênh; client tự snap vị trí (> `SNAP_DISTANCE`).

**Sứ giả Vết Nứt** (`minions.ts` `spawnHerald`, gọi từ `jungle.ts` khi bãi boss có `reward 'herald'` bị tướng (hoặc summon của tướng) hạ). Đội hạ Boss nhận 1 Sứ giả: kind `herald`, `defId 'herald'`, chỉ số `heraldStats`, bán kính 30, cận chiến windup 350ms; sinh ở `minionSpawn` của đường được chọn, `announce heraldSpawned` (`team`, `targetId` = id Sứ giả).
- **Chọn đường** (map 3 đường: trên / giữa / dưới): đường có **ít trụ địch còn sống nhất** (dễ đẩy nhất); hòa → RNG của trận. Quyết định engine, TBD.
- **AI**: dùng AI lính (đi waypoint, trượt tường, lách khi kẹt) nhưng mục tiêu ưu tiên **công trình** (không `invulnerable`) → lính/summon/sứ giả → tướng, trong `MINION_AGGRO_RANGE`; giữ mục tiêu là công trình/unit tới khi mất; không theo "gọi trợ giúp". Đòn vào trụ/nhà chính × `HERALD_STRUCTURE_DAMAGE_MULT` = 2 (TBD; không có thì Sứ giả một mình không kịp phá trụ trong 60s).
- Trụ và lính coi Sứ giả như lính (unit không phải tướng). Hết `durationMs` (`HERALD_DURATION_MS`) → biến mất (không event `death`). Bị hạ: không vàng/XP/CS (TBD).

**Bảng điểm**: `HeroState` có `kills`, `deaths`, `assists`, `cs` (mới), `items`, `level`, `gold`. **Hỗ trợ** = tướng địch (summon → chủ) đã gây sát thương **hoặc khống chế** (status trong `CC_STATUSES`, gồm cả slow theo GD §4) lên nạn nhân trong `ASSIST_WINDOW_MS` = 10s trước khi chết, trừ người kết liễu (TBD). Hỗ trợ nhận `ASSIST_GOLD_SHARE` = 50% `HERO_KILL_GOLD` chia đều (làm tròn), không XP (TBD). **CS** = lính địch do tướng kết liễu (lính bị trụ/lính kết liễu không tính) + quái rừng/boss do tướng kết liễu (summon → chủ). **Vàng**: gửi vàng của mọi tướng cho mọi client (đơn giản; LoL cũng hiện vàng đội địch qua đồ) – có thể giấu sau.

### 6.14 Hợp đồng bổ sung cho đợt tướng mới (hồi máu, Gorrum mới, Thiết Ngưu, Ragna, Vesk, Nguyệt Cơ, Rex)

Chỉ **thêm** field (không đổi nghĩa field cũ). Mẫu khai báo đầy đủ, đã chạy qua test: `server/src/sim/fixtures/nextHeroes.ts` (số liệu là ví dụ – content tự cân bằng). Test: `server/src/sim/heroMechanics.test.ts`, `server/src/sim/systems/regen.test.ts`, `server/src/sim/bots/heroBotMechanics.test.ts`.

**Mới trong hợp đồng**

| Chỗ | Field | Nghĩa |
|---|---|---|
| `Stats` | `hpRegen?: number` | Máu hồi mỗi giây khi còn sống, không vượt máu tối đa. Tùy chọn: lính/quái/trụ không có → không hồi. Tướng: `CLASS_BASE_STATS[hệ].base.hpRegen` + `growth.hpRegen` × (cấp − 1) (GD §4). Đồ (`ItemDef.stats.hpRegen`, cộng phẳng), buff/`statMods`/aura (`stat: 'hpRegen'`, flat hoặc pct) cộng như mọi chỉ số |
| `Condition` | `casterNotDamagedMs?: number` | Chủ hook không nhận sát thương từ **bất kỳ** nguồn nào (tướng, lính, trụ, quái, dot) trong N ms. Khác `casterOutOfCombatMs` (chỉ tính giao tranh liên quan tướng) |
| `Condition` | `anyOf?: Condition[]` | Nhóm HOẶC: ít nhất một điều kiện con đúng; AND với các field khác của cùng condition |
| `PassiveHook` | `cooldownGroup?: string` | Các hook cùng chủ, cùng nhóm dùng chung hồi nội tại: một hook kích → mọi hook trong nhóm chờ `cooldownMs` của chính nó |
| `StatusEffect.origin` | thêm `'aim'` | Đẩy lùi/kéo theo hướng chiêu (`ctx.dir`) bất kể vị trí tương đối – dùng cho lướt húc |

**Hành vi engine mới / làm rõ**
- **Hồi máu** chạy ở bước 12 `economy` (sau suối): tướng và summon còn sống, `hp += hpRegen × 0.05` mỗi tick, kẹp `maxHp`, **không** gửi event `heal` (thanh máu tự hiện). Hồi sinh → đầy máu như cũ.
- **`onDamaged`**: `'target'` = kẻ gây sát thương (summon là chính summon, trụ là trụ). Không có nguồn còn tồn tại (dot của caster đã rời trận…) → điều kiện về target (`targetKinds`…) **sai**, hiệu ứng mặc định `to: 'target'` bị bỏ (trước đây rơi về chính chủ hook). "Bị **tướng** địch đánh" = `condition: { targetKinds: ['hero'] }`. Hiệu ứng lên bản thân phải ghi `to: 'caster'`.
- **Khiêu khích** (`taunt`) nay áp cho cả **lính, quái, summon**: mục tiêu ép = nguồn khiêu khích (còn sống, đánh được), được đi tới nó dù `taunt` chặn di chuyển tự do; quái bị khiêu khích kéo cả bãi vào giao tranh với nguồn. Tướng: như cũ (§6.10).
- **Bot**: kênh `aim: 'live'` (Rex 3) → bot đứng yên, con trỏ bám tướng địch gần nhất trong `BOT_CHANNEL_AIM_RANGE` = 900px (không có thì mục tiêu đánh thường). Bot đang rút lui mà kênh hủy được bằng di chuyển thì bỏ kênh chạy về. Bị khiêu khích: lệnh của bot vẫn gửi nhưng sim ép khóa; hết khiêu khích bot chơi tiếp.

**Ví dụ khai báo ngắn**

Hồi máu theo hệ đã có sẵn; đồ hồi máu:
```ts
// +8 máu/giây
{ id: 'nhan_su_song', name: 'Nhẫn Sự Sống', description: '+8 hồi máu/giây', cost: 400, stats: { hpRegen: 8 } }
// Ra khỏi giao tranh 5s → hồi 2% máu tối đa mỗi giây
passive: { id: 'giap_reu_p', name: 'Rêu phục hồi', description: '…',
  hooks: [{ on: 'onTick', intervalMs: 1000, condition: { casterNotDamagedMs: 5000 },
    effects: [{ type: 'heal', amount: { casterMaxHpPct: 0.02 } }] }] }
// % máu tối đa/giây luôn bật (không cần stat riêng): onTick + heal casterMaxHpPct (không condition)
```

Gorrum mới – nội tại kích khi bị tướng địch đánh **hoặc** khi máu < 40%, hồi nội tại 8s:
```ts
passive: { id: 'gorrum_p', name: 'Da đá', description: '…',
  hooks: [{ on: 'onDamaged', cooldownMs: 8000,
    condition: { anyOf: [{ targetKinds: ['hero'] }, { casterHpBelowPct: 0.4 }] },
    effects: [{ type: 'shield', to: 'caster', key: 'gorrum_p', durationMs: 3000, amount: { casterMaxHpPct: 0.1 } }] }] }
```
Giữ thêm nhánh "đứng yên" mà không cộng dồn: thêm hook `onTick` + `casterStationaryMs` và đặt **cùng** `cooldownGroup: 'gorrum_p'` cho cả hai hook. Chiêu tự thân gây hiệu ứng lên địch quanh mình: `targeting: 'self'` + `{ kind: 'circle', at: 'caster', radius, filter: { team: 'enemy' }, onHit }` (bot dùng khi tướng địch trong bán kính).

Thiết Ngưu:
```ts
passive: { …, auras: [{ radius: 500, filter: { team: 'ally' }, mods: [{ stat: 'armor', mode: 'flat', value: 10 }] }] }
// 1: khiên + khiêu khích r250
actions: [{ kind: 'self', effects: [{ type: 'shield', amount: { base: [80, 120, 160, 200] }, durationMs: 3000 }] },
          { kind: 'circle', radius: 250, at: 'caster', filter: { team: 'enemy' }, onHit: [{ type: 'status', status: 'taunt', durationMs: 1000 }] }]
// 2: húc 350px, đẩy theo hướng húc
actions: [{ kind: 'dash', to: 'aim', distance: 350, speed: 1400, filter: { team: 'enemy' },
  onHitAlongPath: [{ type: 'damage', damageType: 'physical', amount: { base: 60, adRatio: 0.6 } },
                   { type: 'status', status: 'knockback', distance: 200, origin: 'aim', durationMs: 0 }] }]
// 3: câm lặng r400
actions: [{ kind: 'circle', radius: 400, at: 'caster', filter: { team: 'enemy' }, onHit: [{ type: 'status', status: 'silence', durationMs: 1500 }] }]
```
(`aura.filter: { team: 'ally' }` không gồm bản thân; muốn gồm thì `includeSelf: true`.)

Ragna: như §6.8 (nội tại `mark exclusive` + `damagePerMarkStack`; ult `projectile` + `onEnd: [{ kind: 'dash', to: 'point' }]` – trúng địch thì lao tới chỗ địch, trượt thì tới điểm giáo dừng: hết tầm hoặc chạm tường).

Vesk: như §6.8 (`onTick` + `casterInBush`; `SkillDef.hooks` `onKill` + `cooldown reset`; zone `whileInside` `nearsight` + buff tốc chạy). `nearsight` chỉ giảm bán kính nhìn của **chính** tướng bị dính (bước 14 vision); đồng đội của nó vẫn nhìn bình thường.

Nguyệt Cơ – **khuyến nghị** đặt dấu băng thẳng vào `onHit`/`onEnter` của từng chiêu (mỗi lần trúng chiêu = 1 tầng, đúng nghĩa "làm chậm cộng dồn"), thay vì hook `onSkillHit` (zone `onTick` cũng là sát thương chiêu → mỗi nhịp bão tuyết sẽ cộng 1 tầng):
```ts
const FROST = { type: 'mark', markId: 'frost', durationMs: 4000, maxStacks: 3,
  atMaxStacks: { consume: true, effects: [{ type: 'status', status: 'stun', durationMs: 1000, fx: 'freeze' }] } } as const;
// 1: onHit: [damage, { type: 'status', status: 'slow', power: 0.25, durationMs: 1500 }, FROST]
// 2: [{ kind: 'delay', ms: 1000, telegraph: { radius: 200, at: 'point' } }, { kind: 'circle', radius: 200, at: 'point', filter: { team: 'enemy' }, onHit: [stun 1000 fx freeze] }]
// 3: zone r450 4s: groups: [{ filter: { team: 'enemy' }, onEnter: [FROST], onTick: [damage], whileInside: [{ type: 'status', status: 'slow', power: 0.4, durationMs: 0 }] }]
```

Rex: như §6.8 (`onBasicAttack everyNth: 6 replaceAttack cone`; ult `channel` `aim: 'live'`, `attackSpeedTicks: 4`, mỗi viên `adRatio: 0.6`). Lựu đạn: `projectile` + `explode: { radius: 180, …, onHit: [{ type: 'status', status: 'knockback', distance: 150, origin: 'center', durationMs: 0 }] }`.

**Cơ chế đã có sẵn từ trước (chỉ thêm test)**: aura, taunt (tướng), knockback/pull, silence, circle tại caster, mark exclusive + `damagePerMarkStack`, projectile `onEnd` + dash tới điểm, blink, hook chiêu `onKill` + `cooldown reset`, `casterInBush`, zone `whileInside` (status/buff), `nearsight` trong vision, delay + telegraph, `atMaxStacks`, `everyNth` + `replaceAttack`, channel `attackSpeedTicks` + `aim: 'live'`. **Không cần `custom`** cho 5 tướng này.

**Còn thiếu / để sau**: client chưa hiện `hpRegen` (không có trong `HeroView`; ô chỉ số đồ ở `client/src/ui/shopLogic.ts` cần thêm nhãn "Hồi máu" để hiện `stats.hpRegen` của đồ); hồi nội tại (`cooldownMs` của hook) chưa đồng bộ cho client. (Bot, trụ, lính nay chọn mục tiêu theo tầm nhìn của phe – §8 "AI theo tầm nhìn"; `nearsight` làm phe bị dính thấy ít hơn nên cũng giới hạn bot.)

## 7. Protocol (`shared/src/protocol.ts`)

Client → server (`room.send(C2S.x, payload)`):
| Type | Payload | Ghi chú |
|---|---|---|
| `input` | `{ seq, move:{x,y} chuẩn hóa, aim:{x,y} world }` | 20 Hz; server ack `HeroState.lastInputSeq` |
| `attack` | `{ targetId? , point? }` | click địch → khóa; click đất → địch gần `point` nhất trong 120px; giữ chuột gửi lại mỗi ~200ms |
| `stopAttack` | `{}` | |
| `cast` | `{ slot: 1|2|3, point, targetId? }` | |
| `levelSkill` | `{ slot }` | Ctrl+1/2/3, kiểm bằng `canLevelSkill()` |
| `recall` | `{}` | B |
| `buy` / `sell` | `{ itemId }` / `{ slot }` | chỉ khi trong `SHOP_RADIUS` |
| `selectHero` | `{ heroId }` | pha chọn tướng (M6) |

**Phòng huấn luyện** (`JoinOptions.practice: true`, `server/src/sim/practice.ts`): phòng riêng 1 người, bản đồ thường, 1 tướng địch. `practice` (`PracticeMsg`): `level {who, level}`, `enemyHero {heroId}`, `fight {on}` (địch là bot / đứng yên), `minions {on}`, `bring`, `restore`; phòng khác bỏ qua. `World.practice = true`: người chơi mua đồ miễn phí ở mọi nơi, không ai nhận XP. Hạ cấp thì hoàn lại hết điểm chiêu. Hồi sinh sau 3 giây tại chỗ. State: `practice`, `practiceFight`, `practiceMinions`. Bảng điều khiển: `client/src/ui/PracticePanel.ts`.

Dev (T3.1, server bỏ qua khi `NODE_ENV=production`): `devTeleport {x,y}`, `devSetLevel {level}`, `devResetCooldowns {}`.

Server → client (`room.onMessage(S2C.x, cb)`): `damage`, `heal`, `death`, `respawn`, `levelUp`, `gold` (chỉ chủ), `castFx`, `castFailed` (chỉ người cast), `announce`, `gameOver`, `shop` (M5, chỉ người mua: `ShopEvent { heroId, action: 'buy'|'sell', ok, itemId, slot, gold, reason? }`). `AnnounceEvent.kind` thêm `heraldSpawned` (M5). Payload xem file.

`joinOrCreate(ROOM_MATCH, JoinOptions)` với `JoinOptions = { name?, heroId?, team?, devClass?, bots?, fillBots? }` (`bots`/`fillBots`: T6.1, §6.12). `devClass` (T2.1): hệ dùng khi `heroId` chưa có HeroDef (mặc định fighter); khi đó `defId = 'dev-<class>'`.

## 8. State Colyseus (`server/src/schema/MatchState.ts`)

Dùng `schema({...}, 'Name')` + `t.*` của `@colyseus/schema` 5 (không decorator; toolchain Vite/esbuild không cần cấu hình gì). Mọi trường nguyên thủy có `.default(...)` (không có thì là `undefined` → `NaN`).

- `MatchState`: `phase`, `timeMs`, `tick`, `winner`, `heroes: map<HeroState>`, `units: map<UnitState>`, `zones: map<ZoneState>`.
- `UnitState`: id, kind, defId, team, x, y, facing, hp, maxHp, shield, dead, statuses[].
- `HeroState` = các trường của UnitState (dựng từ `unitFields(HERO_POS_TAG)`, không dùng `extend` vì trường kế thừa không gắn view tag được) + sessionId, name, level, xp, gold, skillPoints, skillRanks[], cooldownEnds[], items[], kills, deaths, assists, respawnAt, lastInputSeq, connected, isBot.
- `ZoneState`: hình vùng chiêu tồn tại lâu.

M5: `HeroState.cs`, `recallStartAt`, `recallEndsAt` (cuối schema); `HeroState.items` nay được đồng bộ thật (`ITEM_SLOTS` phần tử, `''` = trống). `MatchState.units` chứa Sứ giả (kind `herald`, `defId 'herald'`, có `targetId`, `attackingAt`; bị xóa khi chết/hết hạn).

T5.1/T6.1: `MatchState.units` chứa lính (kind `minion`, `defId` `melee`|`ranged`, team, `targetId`, `attackingAt`; bị xóa khi chết); đạn lính xa trong `projectiles` với `fx = 'minion_ranged'`; `HeroState.isBot` nay được đặt (bot server).

T4.1 thêm: `UnitState.invulnerable`, `UnitState.targetId` (mục tiêu của trụ/quái), `UnitState.buffs: StatusState[]` (buff rừng: `type` = `'red' | 'blue'`, `endsAt`). `HeroState.xp`, `gold` nay được đồng bộ thật. `MatchState.units` chứa cả trụ (kind `tower`, `defId` = tier), nhà chính (kind `nexus`), quái (kind `monster`/`boss`, team `neutral`); trụ vỡ vẫn ở lại với `dead = true`, quái chết thì bị xóa. `MatchState.phase`/`winner` đổi khi nhà chính vỡ.

**Sương mù, bụi cỏ, ẩn thân (M5) – lọc ở server theo client (StateView)**. Mỗi client có `client.view = new StateView()` (đặt trong `onJoin`, giữ nguyên khi kết nối lại). Mỗi tick `World.step()` tính tầm nhìn ở đầu tick (`vision.update(world)`: tập cũ chuyển sang `prevVisible`; dùng cho AI + kiểm lệnh của tick) và chạy system 14 `vision` ở cuối (`update(world, false)`: tính lại tại chỗ theo vị trí cuối tick, `prevVisible` vẫn là tập cuối tick trước) → `world.vision.visible[team]` = id thực thể địch/trung lập phe đó thấy; rồi `MatchRoom.syncViews()` (trước `broadcastPatch()`) so với tập `seen` của từng client và `view.add/remove` phần thay đổi.

Luật tầm nhìn (`sim/systems/vision.ts`):
- Nguồn nhìn của một phe: tướng còn sống (`VISION_RADIUS.hero` 1200; status `nearsight` hạ xuống `power`), lính / Sứ giả / summon (`VISION_RADIUS.minion` 800), trụ + nhà chính còn sống (`VISION_RADIUS.tower` 1000), suối của phe (coi như trụ, 1000). Tường **không** chặn tầm nhìn (chỉ bán kính).
- Đơn vị phe mình: luôn thấy. Trụ / nhà chính địch (cả khi đã vỡ): **luôn thấy**, kể cả máu (công trình, kiểu LoL).
- Địch có status `stealth`: không bao giờ thấy (game chưa có "chân thị").
- Đứng trong bụi B (bụi = vùng ô `"` nối 4 hướng): phe kia chỉ thấy khi có đơn vị của phe đó đứng trong **cùng bụi B**, hoặc cách ≤ `BUSH_REVEAL_RANGE` (100px, tâm–tâm), hoặc đơn vị trong bụi vừa gây sát thương (đánh thường / chiêu, không tính dot) trong `BUSH_ATTACK_REVEAL_MS` (1s) – khi đó chỉ còn luật bán kính.
- Còn lại: thấy khi nằm trong bán kính của ít nhất một nguồn nhìn. Quái rừng trung lập theo cùng luật; **không** gửi riêng thông tin "bãi còn sống" (client chỉ biết quái khi thấy; thông báo `buffTaken`/`bossKilled` vẫn toàn cục).
- Cách tính: O(mục tiêu × nguồn) có thoát sớm (≈100 unit × ≈40 nguồn mỗi phe), không cần lưới: đo ~16–32 µs/tick cho cả hai phe.

Áp vào state:
- `MatchState.units`, `zones`, `projectiles` là collection gắn `.view()` (lọc **theo từng phần tử**): client chỉ nhận phần tử view đang giữ; ra khỏi tầm nhìn → client nhận lệnh xóa phần tử, vào lại → nhận lại toàn bộ giá trị hiện tại. Units: phe mình + trụ/nhà chính (luôn) + địch/quái phe mình thấy. Projectiles: phe mình luôn, còn lại khi điểm đạn nằm trong tầm nhìn (luật bụi áp cho điểm). Zones: phe mình luôn, của địch khi vùng chạm tầm nhìn (bán kính nguồn + bán kính vùng), `hiddenFromEnemies` (bẫy) **không bao giờ** gửi cho địch (`ZoneState.hidden` vẫn giữ để client vẽ bẫy của mình).
- `state.heroes` luôn có đủ mọi tướng (bảng điểm: tên, cấp, K/D/A, cs, đồ, dead, respawnAt, isBot, connected). Các trường "chỉ khi thấy" gắn `.view(HERO_POS_TAG)` (= 1): `x`, `y`, `facing`, `hp`, `shield`, `attackTargetId`, `castingUntil`, `castingSlot`, `channelUntil`, `recallStartAt`, `recallEndsAt` → tướng địch không thấy được thì các trường này decode thành `undefined` ở client. `maxHp`, `statuses`, `buffs` không gắn tag.
- Client vào sau / kết nối lại nhận full state đã lọc theo view của nó.

**Sự kiện theo phe** (`MatchRoom.sendEvents` / `eventVisibleTo`): `onlyTo` → chỉ client đó (gold, shop, castFailed). `damage` / `heal`: chỉ phe thấy **mục tiêu** (unit đã biến mất trong tick → tập thấy của tick trước, rồi điểm `x,y`). `death`: tướng / trụ / nhà chính → mọi client (bảng tin hạ gục, không có vị trí); lính, quái, Sứ giả, summon → phe thấy nó ở tick này hoặc tick trước. `castFx`: phe thấy người tung, hoặc (người tung không ẩn thân) thấy điểm `from` (ví dụ bẫy kích hoạt trong tầm nhìn). `respawn` (ở suối), `levelUp`, `announce`, `gameOver`: mọi client. Thấy được cả hai phe → `broadcast` một lần; không thì gửi từng client đúng phe.

**Kết nối lại (T6.1, GAME_DESIGN §7)**: `onDrop` (rớt mạng, không phải `leave()` chủ động) → `allowReconnection(client, RECONNECT_HOLD_MS/1000)`; trong lúc chờ tướng **do bot server tạm điều khiển** (`world.addBot`, `HeroState.connected = false`, `isBot` vẫn false; không tính là bot khi cân 3v3). `onReconnect` (cùng sessionId → đúng tướng, đúng phe, giữ vàng/đồ/cấp) → `world.releaseBot` (xóa lệnh bot đang chờ, đứng yên tới input kế tiếp), `connected = true`, view cũ được Colyseus chuyển sang client mới. Bot tạm dùng tiếp dãy `seq` input của tướng; client (`NetCore`) thấy `lastInputSeq` > seq của mình thì nhảy lên trên đó và reset dự đoán. Hết hạn hoặc `leave()` chủ động → `onLeave` → bot thay hẳn (`isBot = true`, `sessionId = `, giữ nguyên tướng, vàng, đồ; `botTarget` +1 để phòng không có bot cũng giữ bot này). Người mới vào phòng đầy vẫn lấy chỗ của bot như cũ. `MatchRoom.reconnectHoldMs` (static) chỉ để test rút ngắn; client không đổi được.

**AI theo tầm nhìn (sửa lỗi nấp bụi)** – trước đây trụ, lính, quái, bot chọn mục tiêu chỉ theo tầm nên vẫn "thấy" tướng trong bụi. Nay (`world.vision.canSeeUnit(team, u)`, tập đầu tick):
- **Lính, Sứ giả, trụ (cả trụ nhà chính), summon**: chỉ chọn / giữ mục tiêu phe mình đang thấy (sương mù, bụi, ẩn thân, `BUSH_REVEAL_RANGE`, lộ `BUSH_ATTACK_REVEAL_MS` sau khi gây sát thương). Mục tiêu ẩn đi → bỏ (lính quay lại đường); đạn đã bắn vẫn trúng. Khiêu khích (taunt) bỏ qua tầm nhìn.
- **Quái / boss** (trung lập, không có nguồn nhìn): chỉ nổi giận khi bị đánh. Kẻ tấn công đứng trong bụi, không bị lộ (`revealedUntil`), không có quái nào của bãi trong cùng bụi hay cách ≤ `BUSH_REVEAL_RANGE`, và đòn cuối vào bãi cũ hơn `MONSTER_BUSH_FORGET_MS` (2.5s; để tướng đánh xa chậm vẫn giữ được bãi) → bị xóa khỏi aggro (hết người → bãi reset như mất mục tiêu). `VisionState.hiddenInBushFrom`.
- **Bot tướng**: chỉ nhắm / đuổi / tung chiêu / sợ (đe dọa, an toàn để về nhà, tranh bãi) tướng phe mình thấy; `chooseTarget` bỏ mọi unit không thấy. Trí nhớ: tướng địch **đã được thấy** ở tick trước rồi biến mất cạnh / trong bụi (ô bụi ≤ ~1.5 ô quanh điểm thấy cuối, trong `BOT_BUSH_CHECK_RANGE` 700px) → `HeroBot.hunt` nhớ ô bụi đó `BOT_BUSH_MEMORY_MS` (2s); bot đủ máu (≥ `BOT_BUSH_CHECK_HP` 50%), không đang đánh bãi, điểm không trong tầm trụ nguy hiểm, không có tướng địch thấy được cần đáp trả → đi vào bụi kiểm tra (vào cùng bụi = lộ theo luật bụi). Tướng vào bụi khi **không ai thấy** thì bot không biết gì (không đọc vị trí tướng ẩn).
- **Lệnh người chơi** (chống hack sương mù): `attack` (targetId hoặc point) và chiêu chỉ định mục tiêu (`targeting: 'unit'`) chỉ nhận unit phe mình thấy (không thấy → bỏ qua / `castFailed noTarget`); khóa đánh thường tự rơi khi mục tiêu ẩn đi (trừ khi đang bị chính nó khiêu khích). Chiêu bắn theo hướng / vùng / điểm vẫn trúng mọi thứ chạm vào.
- Hiệu năng (`npm run sim -- --mode bots --bots 10 --seconds 600 --seed 3`): tick trung bình 0.57ms, vision (cả hai lần) trung bình ~49µs/tick.

Đo (máy dev, `server/test/fogRoom.test.ts`): 6 client 3v3 + 77 unit: step 0.56 ms, `syncViews` 0.10 ms, mã hóa + gửi patch 0.62 ms (≈0.10 ms/client), cả `update()` 1.28 ms/tick. `MatchRoom.lastSyncViewsMs`, `lastUpdateMs`, `World.lastVisionMs` để theo dõi.

Engine thêm trường ở **cuối** schema. (T3.1: đạn chiêu **có** trong `MatchState.projectiles`, `castFx` kind `projectile` vẫn gửi kèm `speed`, `from`, `to`.)

T3.1 thêm: `HeroState.heroId` (id HeroDef, '' cho tướng dev), `castingUntil`, `castingSlot`, `channelUntil`; đồng bộ `skillPoints`, `skillRanks`, `cooldownEnds`, `shield` (tổng khiên), `statuses` (mỗi loại 1 icon, thời hạn dài nhất; leap thêm `untargetable`). `HeroState.moveSpeed` = 0 khi WASD không đi được (stun, root, cast time, dash…) để client không dự đoán sai. `ZoneState.fx`, `hidden`, `armed`; `ProjectileState.skillId` (đạn chiêu: `fx = skillId`). Summon nằm trong `MatchState.units`. Sự kiện `castFx` mỗi khối có hình (kind = tên khối; `to` = điểm đích cho line/cone/dash/blink/leap/projectile, `durationMs` cho delay/zone/channel/dash), riêng bẫy kích hoạt có kind `zoneTrigger`. `castFailed` chỉ gửi người cast (`SimEvent.onlyTo`). Mỗi tick room gọi `broadcastPatch()` **trước** khi gửi sự kiện của tick → client luôn nhận state trước sự kiện tương ứng (ví dụ `death` đến khi state đã có `dead`, `deaths`).

T2.1 thêm: `UnitState.attackingAt` (ms bắt đầu windup gần nhất), `HeroState.attackTargetId`, `MatchState.projectiles: map<ProjectileState>` (đạn **đánh thường** đuổi mục tiêu: id, ownerId, team, x, y, angle, radius, fx = `basic_<class>`). Đạn trúng thì ở lại state thêm 1 lần đồng bộ tại điểm trúng rồi mới xóa.

## 9. API `client/src/net/` cho scene (`client/src/net/types.ts`)

Scene **chỉ** dùng `GameNet`, không đụng Colyseus. T0.1 có sẵn `connectToMatch()` (kết nối thô) và các interface; T1.2 (engine) cài đặt `joinMatch(options): Promise<GameNet>`. Client agent làm song song bằng một fake `GameNet` trả dữ liệu giả.

```ts
interface GameNet {
  readonly roomId: string; readonly sessionId: string; readonly team: Team | null; readonly pingMs: number;
  snapshot(): Snapshot;                         // gọi mỗi frame: đã nội suy + dự đoán, đã lọc sương mù
  setInput(move: Vec2, aim: Vec2): void;        // WASD chuẩn hóa + con trỏ world; net/ tự gửi 20 Hz kèm seq
  attack(msg: AttackMsg): void; stopAttack(): void;
  cast(msg: CastMsg): void; levelSkill(slot: SkillSlot): void;
  recall(): void; buy(itemId: string): void; sell(slot: number): void; selectHero(heroId: string): void;
  on<K extends keyof ServerEvents>(type: K, cb: (e: ServerEvents[K]) => void): () => void;
  onConnectionChange(cb: (s: 'connected' | 'reconnecting' | 'closed') => void): () => void;
  leave(): Promise<void>;
}
interface Snapshot {
  timeMs: number; phase: 'waiting'|'heroSelect'|'playing'|'ended'; winner: Team | '';
  local: HeroView | null; heroes: readonly HeroView[]; units: readonly EntityView[]; zones: readonly ZoneView[];
}
```
Kage (ẩn thân): `HeroView.stealthed?` (= statuses có `stealth`). `frame.ts` bỏ khỏi `heroes` mọi tướng mà server không gửi vị trí (x/y không hữu hạn: địch trong sương mù / bụi / ẩn thân) → `Snapshot.heroes` chỉ chứa tướng client được thấy; tướng ẩn còn trong snapshot luôn là mình/đồng đội → vẽ mờ. Buffer nội suy của tướng bị ẩn bị xóa nên lúc lộ diện không trượt từ chỗ cũ.
M5 sương mù: `Snapshot.units`, `projectiles`, `zones` cũng chỉ chứa thứ phe mình thấy – lính, quái, Sứ giả, summon, đạn, vùng chiêu của địch **xuất hiện / biến mất** khi vào / ra tầm nhìn (renderer phải chịu được, giống tướng); trụ/nhà chính địch luôn có. `Snapshot.roster?: RosterEntry[]` = mọi tướng của trận (cả địch đang bị che: id, sessionId, name, team, heroId, level, K/D/A, cs, items, dead, respawnAt, isBot, connected, isLocal, `visible`) cho bảng điểm (Tab) và tên trong bảng tin hạ gục – đừng lấy tên từ `heroes` nữa. Sự kiện của thứ mình không thấy không được gửi (ví dụ không có số sát thương / castFx của địch trong sương mù).
T6.1 kết nối lại: `type ConnState = connected | reconnecting | closed`, `GameNet.connection?` (trạng thái hiện tại) + `onConnectionChange`. Rớt mạng → `reconnecting` (SDK tự thử lại bằng reconnection token ~65s, khớp giữ chỗ 60s của server) → `connected` khi vào lại (đúng tướng, đúng phe) hoặc `closed`. Server khởi động lại / phòng không còn → server trả `FAILED_TO_RECONNECT` → `closed` ngay; server tắt êm (`SERVER_SHUTDOWN`) → `closed`. Không nhận state > `STALL_MS` (6s) khi đang `playing` → net/ tự đóng socket (không đồng ý rời) để thử nối lại (bắt trường hợp socket chết mà không báo). UI: `reconnecting` → "Đang kết nối lại…", `closed` → "Mất kết nối" + nút về menu. `HeroView.connected` / `RosterEntry.connected = false` khi đồng đội đang rớt mạng (bot tạm chơi).
T6.1: `HeroView.isBot?` (từ `HeroState.isBot`).
M5: `HeroView.cs?`, `recallStartAt?`, `recallEndsAt?` (thanh kênh về nhà = `(timeMs − start) / (end − start)` khi `end > 0`); `GameNet.recall()/buy(itemId)/sell(slot)` gửi `recall`/`buy`/`sell`; kết quả mua qua `on('shop', …)`.
T4.1: `EntityView.invulnerable?`, `targetId?`, `buffs?: BuffView[]` (`{ id, endsAt }`); `HeroView.xpToNext?`, `xpLevelStart?`, `xpLevelEnd?` (tính ở `frame.ts` từ `XP_TABLE`). Dự đoán di chuyển tính cả vật cản tròn trụ/nhà chính.
T3.1: `HeroView.heroId?`, `castingUntil?`, `castingSlot?`, `channelUntil?`; `ZoneView.fx?`, `hidden?`, `armed?`; `ProjectileView.skillId?`; `GameNet.dev?: DevCommands`.
`EntityView`/`HeroView`/`ZoneView`/`ProjectileView` là object thuần trùng tên trường với schema (xem file). `Snapshot.projectiles` nội suy trễ 100ms như unit; đạn đã bị xóa khỏi state vẫn được vẽ tới khi thời điểm vẽ vượt mẫu cuối. Tướng mình đứng yên và đang khóa mục tiêu → `facing` hướng về mục tiêu. Prediction bỏ qua tự đi tới mục tiêu và đẩy mềm; reconciliation làm mờ phần lệch. Scene vẽ theo `Snapshot`, không giữ tham chiếu qua frame.

## 10. Giá trị TBD (chưa có trong GAME_DESIGN, architect tạm đặt)

| Hằng số | Giá trị tạm | Ở đâu |
|---|---|---|
| `SELL_REFUND_RATIO` | 0.5 | bán đồ |
| `MAX_CDR` | 0.4 | trần giảm hồi chiêu |
| `FOUNTAIN_HEAL_PCT_PER_SEC` | 10% máu tối đa/giây | suối |
| `FOUNTAIN_RADIUS` | 350px quanh `BaseDef.fountain` | suối hồi máu + vùng mua đồ (`shared/src/constants.ts`, T6.3 chuyển từ `tuning.ts`) |
| `TOWER_STATS.*.attackSpeed` | 1 phát/giây | trụ |
| `TOWER_STATS.nexus` | như trụ trong (3500/170/700) | trụ nhà |
| `MINION_STATS.*.attackSpeed` | 1 | lính |
| `MINION_FIRST_WAVE_MS` | 15 000 | đợt lính đầu |
| Giáp/kháng phép lính | 0 | lính |
| `mitigate()` với resist âm | coi như 0 | công thức |
| Giáp/kháng phép trụ, nhà chính | 40 / 40 | `server/src/sim/tuning.ts` (T4.1) |
| Trụ nhà đánh được khi | ít nhất 1 trụ trong của phe đó vỡ | `structures.ts` (T4.1) |
| Buff rừng khi chết | mất, không chuyển cho kẻ hạ | `status.ts` (T4.1) |
| Hỗ trợ hạ tướng | sát thương hoặc khống chế trong 10s; chia đều 50% vàng hạ tướng, không XP | `damage.ts`, `tuning.ts` (M5) |
| Mua đồ khi chết | được, ở bất kỳ đâu | `shop.ts` (M5) |
| Vùng cửa hàng | `SHOP_RADIUS` quanh nhà chính **hoặc** trong suối | `shop.ts` (M5) |
| `ItemDef.stats.attackSpeed` | % tốc đánh gốc (không phải số đòn/giây phẳng) | `stats.ts` (M5) |
| Sứ giả: đường | ít trụ địch còn sống nhất, hòa → RNG | `minions.ts` (M5) |
| Sứ giả: sát thương lên công trình | × 2 | `tuning.ts` (M5) |
| Hạ Sứ giả | không vàng/XP/CS | `minions.ts` (M5) |
| Bot về nhà | máu < 30%, không có tướng địch trong 1000px, 1.5s không bị đánh | `tuning.ts` (M5) |
| Tầm phát hiện / giữ mục tiêu của lính | 700 / 850px | `tuning.ts` (T5.1) |
| Lính trợ giúp tướng phe mình | 700px quanh lính, 2s | `tuning.ts` (T5.1) |
| Windup lính cận / xa, tốc đạn lính xa | 250 / 300ms, 900px/s | `tuning.ts` (T5.1) |
| Vàng lính bị trụ/lính kết liễu | không ai nhận (XP vẫn chia) | `minions.ts` (T5.1) |
| Bot: rút lui / quay lại | < 30% / ≥ 90% máu | `tuning.ts` (T6.1) |
| Tường chặn tầm nhìn | không (chỉ bán kính) | `vision.ts` (M5) |
| Nguồn nhìn của summon, Sứ giả / suối | như lính (800) / như trụ (1000) | `vision.ts` (M5) |
| Thấy vào bụi khi đứng ngoài | ≤ `BUSH_REVEAL_RANGE` = 100px (tâm–tâm) | `tuning.ts` (M5) |
| Lộ diện khi đánh từ bụi | `BUSH_ATTACK_REVEAL_MS` = 1000ms sau mỗi lần gây sát thương (không tính dot) | `tuning.ts` (M5) |
| AI (lính, trụ, summon, bot) / lệnh attack, cast chỉ định | chỉ nhắm unit phe mình thấy; mục tiêu ẩn → bỏ | `vision.ts` + các system (sửa nấp bụi) |
| Bãi quái quên kẻ đánh rồi nấp bụi | `MONSTER_BUSH_FORGET_MS` = 2500ms kể từ đòn cuối vào bãi | `tuning.ts` |
| Bot nhớ tướng vừa lẩn vào bụi | `BOT_BUSH_MEMORY_MS` = 2000ms, trong 700px, khi máu ≥ 50% | `tuning.ts` |
| Trụ / nhà chính địch | luôn thấy (cả máu), kể cả đã vỡ | `MatchRoom.syncViews` (M5) |
| Quái rừng | chỉ thấy khi trong tầm nhìn; không gửi "bãi còn sống" | `vision.ts` (M5) |
| Tướng địch bị che | vẫn trong `state.heroes` (bảng điểm), ẩn vị trí, máu, khiên, mục tiêu, cast, về nhà | `MatchState.ts` (M5) |
| Đạn / castFx từ trong sương mù | đạn hiện khi bay vào tầm nhìn; castFx chỉ khi thấy người tung hoặc điểm `from` (người tung không ẩn thân) | `MatchRoom` (M5) |
| Trong 60s giữ chỗ | bot server tạm điều khiển tướng (không đứng yên ở suối) | `MatchRoom.onDrop` (T6.1) |
| Rời chủ động / quá 60s | bot thay hẳn ngay, giữ tướng + vàng + đồ | `MatchRoom.onLeave` (T6.1) |

Chốt giá trị nào thì sửa GAME_DESIGN trước rồi sửa `constants.ts`.

## 11. Test

- Unit: `*.test.ts` cạnh file nguồn (`shared/src`, `client/src`) hoặc `server/test/`, `tests/unit/`.
- Tích hợp room: `@colyseus/testing` – `boot(createGameServer(), <port riêng>)`, `createRoom`, `connectTo`, `room.waitForNextPatch()`. Xem `server/test/matchRoom.test.ts` (port 2568 để không đụng dev server).
- E2E: `tests/e2e/*.spec.ts`. Chữ trên canvas Phaser không đọc được bằng locator → client phản chiếu trạng thái cần kiểm ra DOM (`data-testid`, ví dụ `net-status`).
- Playwright `reuseExistingServer` bật khi không có `CI`: nếu đang chạy `npm run dev` thì e2e dùng luôn.

## Co giãn màn hình (client)

`client/src/render/display.ts`: canvas luôn có đúng số pixel thật của màn hình (kích thước CSS × `devicePixelRatio`), trình duyệt không phóng ảnh nên chữ không vỡ. Mọi scene tính vị trí theo "đơn vị UI" (`viewSize`, `uiPoint`), không dùng `scale.width` hay `pointer.x` trực tiếp; `display.scale` là số pixel cho một đơn vị (bước 0,25, tăng theo chiều cao màn hình), dùng cho cả camera HUD, camera trận đấu và độ phân giải của `Text`.

## Tướng ghép từ hình rời (client)

- Hình gốc ở `art/<id>/`, bản game dùng ở `client/public/heroes/<id>/parts/`: `head_*`, `body_*` (front, back, side; khung 64×64, chân ở y=61), `arm`, `foot`, tùy tướng thêm `weapon` (khung 64×64, chỗ cầm ở giữa) và `shield`. Hình ngang quay sang phải, game tự lật. Có 8 hướng: hướng chéo dùng `*_front_diag`, `*_back_diag`; tướng chưa có hình chéo thì trỏ tạm về 3 góc kia trong `RIGS.<id>.art`.
- `client/src/render/rigPose.ts`: dữ liệu khớp từng tướng (`RIGS`) và công thức dáng (đi, đánh, tung chiêu), không phụ thuộc Phaser. `heroRig.ts` nạp và ghép hình.
- Thêm tướng: chép hình vào `parts/`, thêm một mục trong `RIGS`. Thiếu file nào thì tướng đó tự quay về hình tạm.
- 1 pixel hình = 1.5 px thế giới. Chuyển động chỉ để hiển thị; sát thương và thời điểm trúng đòn vẫn do server quyết định.
- Vũ khí (`RIGS.<id>.weapon.style`): `slash` (Aldric, Kage, Kharzul, Ion), `spear` (Ragna), `gun` (Rex, Lumen), `staff` (Pyra, Nguyệt Cơ, Mor'Ghul), `bow` (Elara, cần thêm `arrow.png` và `weapon_drawn.png`, hiện khi giương cung). Hình đạn: `rock` (Gorrum), `dart` (Kage), `arrow` (Elara), `javelin` (Ragna), `ice_shard` (Nguyệt Cơ), `bullet`, `grenade` (Rex), `hook` (Atlas-7), `soul` (Mor'Ghul), `light_bolt` (Lumen); khai báo ở `BASIC_ART` / `SKILL_ART` trong `projectileRenderer.ts`. Bẫy của Ion: `trap`; xương binh: `skeleton`.
- Kage, Pyra, Elara được vẽ bằng `node art/tools/draw-heroes.mjs [id]`: mỗi ký tự là một pixel, sửa rồi chạy lại là hình trong game đổi theo. Lệnh này ghi đè `art/<id>/` và `parts/`; nếu thay bằng hình vẽ tay thì đừng chạy lại cho tướng đó.
- Dáng ngắm: khi người chơi giữ phím chiêu (`aimState`) hoặc tướng đang vận chiêu (`castingSlot`), tướng quay về hướng ngắm và vào thế của chiêu đó. `RIGS.<id>.ammo` là thứ cầm trên tay trước khi bắn (Kage cất kiếm, cầm `dart`). Dáng khi giữ phím chỉ người chơi đó thấy, không gửi lên server.
- Tường lửa của Pyra: `client/src/render/fireWall.ts`, ghép từ `flame1.png`, `flame2.png`; ngọn lửa luôn đứng thẳng và che nhau với tướng theo chiều sâu.
- Giáo của Ragna: `thrust` (đâm, chân bước dài), `spin` (cả người xoay hai vòng, `spinAt` cộng thêm góc nhìn), `hurl` (phóng lao, tay trống) rồi `fetch` (chạy tới chỗ giáo cắm, tới nơi mới cầm lại).
- Chiêu vận lâu (Đạn siêu thanh của Rex, Phán quyết của Lumen): `castFx` loại `channel` giữ dáng ngắm tới khi `channelUntil` hết, rồi tới động tác bắn.
- Tướng tay không (Gorrum, Thiết Ngưu, Vesk, Atlas-7) không có `weapon`. Động tác riêng: `ram` (húc, cúi đầu lao tới), `roar` (gầm, dang tay). `RIGS.<id>.tuck` kéo vai vào thân khi tay xoay, để cánh tay không rời khỏi người.
