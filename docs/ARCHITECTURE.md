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
| `npm run sim` | placeholder (in "not implemented", thoát 0) – tester/engine thay ở M1+ |
| `npm run build` | `vite build` → `client/dist`; esbuild → `server/dist/index.js` (inline `@rift/*`, external các gói khác) |
| `npm start` | `node server/dist/index.js`; phục vụ luôn `client/dist` tại `/`. Biến môi trường: `PORT` (mặc định 2567), `CLIENT_DIST` |

Client chọn URL server: `VITE_SERVER_URL` nếu có; dev → `http(s)://<hostname>:2567`; production → `location.origin`.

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
| 14 | `vision` | Bụi cỏ + sương mù → tập thực thể mỗi phe thấy |
| 15 | `victory` | Nhà chính vỡ → `phase = 'ended'`, `gameOver` |
| 16 | `sync` | Ghi World → schema, gửi event đã gom |

Sát thương trong một tick được **gom rồi áp ở bước 10**, nên thứ tự giữa các unit trong cùng tick không đổi kết quả (lặp lại được).

**Đã cài (T2.1)**: 1 `input` (lệnh attack/stopAttack xếp hàng, áp đầu tick, trước WASD) → 6 `movement` (WASD → tự đi tới mục tiêu khi không có WASD và ngoài tầm → đẩy mềm giữa tướng) → 7 `combat` → 8 `projectiles` → 10+11 `damage` (gom, áp, rồi mới xét chết; hồi máu đặc tính Đấu sĩ áp sau sát thương) → 12 `economy` (hồi sinh, suối). Số tinh chỉnh chưa có trong hợp đồng nằm ở `server/src/sim/tuning.ts` (bán kính suối 350px, leash windup 100px, đẩy mềm 25% chồng lấn/tick tối đa 6px).

Luật đánh thường (T2.1): tầm tính mép–mép; windup = `HeroDef.basicAttack.windupMs` hoặc 30% chu kỳ (tối đa 60%); WASD trong windup hủy đòn (hoàn bộ đếm); mục tiêu ra xa quá tầm + 100px trong windup cũng hủy; tướng không có HeroDef đánh xa khi tầm ≥ 300; đạn đánh thường đuổi mục tiêu 1200px/s, bỏ qua tường, mục tiêu chết thì đạn tan. Bộ đếm giữ thời điểm bắt đầu lẻ (không làm tròn theo tick) nên tốc đánh dài hạn đúng bằng `attackSpeed`.

## 5. Hợp đồng dữ liệu (`shared/src`)

- `types/common.ts`: `Team`, `WorldId`, `HeroClass`, `SkillSlot`, `Vec2`, `DamageType`, `UnitKind`, `Difficulty`, `Scalar`.
- `types/stats.ts`: `Stats` (maxHp, ad, ap, armor, mr, attackSpeed, attackRange, moveSpeed, cdr, lifesteal), `StatGrowth`, `StatBlock`, `StatMod`.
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

Tham số chung: `condition`, `everyNth` (bộ đếm riêng mỗi chủ), `cooldownMs` (nội tại có hồi), `effects[]`.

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

**Rex 3 – Súng máy: đứng yên xả 3s (×4 tốc đánh, −40% sát thương mỗi viên).** `channel` với `attackSpeedTicks: 4` → mỗi tick cách nhau `1000 / (tốc đánh × 4)` ms; `aim:'live'` để bắn theo con trỏ; mỗi viên 60% AD.
```ts
{
  id: 'rex_3', slot: 3, name: 'Súng máy', description: 'Đứng yên xả đạn 3s theo hướng con trỏ: ×4 tốc đánh, mỗi viên −40% sát thương.',
  maxRank: 2, cooldownMs: [70000, 55000], targeting: 'direction', castRange: 550,
  indicator: { shape: 'line', length: 550, width: 30 },
  actions: [{
    kind: 'channel', durationMs: 3000, rootSelf: true, interruptedBy: ['cc'], aim: 'live', attackSpeedTicks: 4,
    onTick: [{
      kind: 'projectile', speed: 1400, range: 550, radius: 10, filter: { team: 'enemy' },
      onHit: [{ type: 'damage', damageType: 'physical', amount: { adRatio: 0.6 } }],
    }],
  }],
}
```
Nội tại Rex (mỗi 5 phát → phát sau bắn chùm): `{ on:'onBasicAttack', everyNth: 6, replaceAttack: [{ kind:'cone', radius: 450, angleDeg: 40, filter:{team:'enemy'}, onHit:[{ type:'damage', damageType:'physical', isBasicAttack:true, amount:{ adRatio: 1 } }] }] }` (đếm 5 phát thường, phát thứ 6 là chùm).

### 6.9 Bảng tra nhanh: mọi chiêu khác ghép từ khối nào
| Tướng | Nội tại | 1 | 2 | 3 |
|---|---|---|---|---|
| Gorrum | onTick + condition casterStationaryMs 2000 → shield key | projectile → stun 750 | self: shield + buff moveSpeed pct −0.3 | circle caster r300 → stun 1250 |
| Atlas-7 | onBasicHit everyNth 4 → stun 500 | projectile → status pull (origin caster) | zone rect acrossAim, followCaster, offset, blocksProjectiles 'enemy', 3s | dash aim 700, onHitAlongPath → airborne 1000 |
| Thiết Ngưu | auras r500 ally armor +10 | self shield + circle caster r250 → taunt 1000 | dash aim 350, onHitAlongPath → knockback | circle caster r400 → silence 1500 |
| Kharzul | statMods attackSpeed pct 0.6 scaleBy missingHpPct | cone: damage + heal to caster lastDamagePct 0.4 | circle caster r350, onCaster heal perHit | self: status undying 3000 |
| Kage | onBeforeDamage condition fromBehind, damageMult 1.2 | projectile 700 | self: stealth 2000 + buff moveSpeed 0.15 | blink behindTarget (unit 600) + target damage multiplierIf targetHpBelowPct 0.3 ×2 |
| Vesk | onTick 1000 condition casterInBush → heal casterMaxHpPct 0.01 | cone ngắn | (ví dụ trên) | (ví dụ trên) |
| Ion | (ví dụ trên) | line 600 (xuyên) | zone trap (ví dụ trên) | (ví dụ trên) |
| Pyra | onSkillHit → dot targetMaxHpPct 0.02/1000ms 3s | projectile 800 explode r120 | zone rect acrossAim length 400, 4s | delay 1000 telegraph r250 + circle point r250 |
| Nguyệt Cơ | onSkillHit → mark maxStacks 3 atMaxStacks stun 1000 fx freeze | projectile → slow 0.25 | delay 1000 telegraph r200 + circle point r200 → stun fx freeze | zone r450 4s: onTick damage + whileInside slow 0.4 |
| Mor'Ghul | onUnitDeathNearby r500 enemy minion → heal caster casterMaxHpPct 0.02 | target: damage + heal to caster lastDamagePct 0.5 | self summon 2 | (ví dụ trên) |
| Elara | statMods moveSpeed pct 0.15 condition casterInJungle | circle point r220 | dash awayFromAim 350 + self buff moveSpeed 0.25 2000 | projectile 2500 (kinds hero) → root 1500 |
| Rex | (ví dụ trên) | cone 450 | projectile explode r180 → knockback origin center | (ví dụ trên) |
| Lumen | onBasicHit → heal to nearestAlly r500 excludeSelf, targetMaxHpPct 0.02 | line 900 | circle caster r500 ally includeSelf → buff attackSpeed pct 0.3 4000 | channel 1500 rootSelf → onComplete line 4000 |

Không chiêu nào cần `custom`. Nếu content thấy thiếu khối → ghi vào báo cáo, không tự thêm type.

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

Server → client (`room.onMessage(S2C.x, cb)`): `damage`, `heal`, `death`, `respawn`, `levelUp`, `gold` (chỉ chủ), `castFx`, `castFailed` (chỉ người cast), `announce`, `gameOver`. Payload xem file.

`joinOrCreate(ROOM_MATCH, JoinOptions)` với `JoinOptions = { name?, heroId?, team?, devClass? }`. `devClass` (T2.1): hệ dùng khi `heroId` chưa có HeroDef (mặc định fighter); khi đó `defId = 'dev-<class>'`.

## 8. State Colyseus (`server/src/schema/MatchState.ts`)

Dùng `schema({...}, 'Name')` + `t.*` của `@colyseus/schema` 5 (không decorator; toolchain Vite/esbuild không cần cấu hình gì). Mọi trường nguyên thủy có `.default(...)` (không có thì là `undefined` → `NaN`).

- `MatchState`: `phase`, `timeMs`, `tick`, `winner`, `heroes: map<HeroState>`, `units: map<UnitState>`, `zones: map<ZoneState>`.
- `UnitState`: id, kind, defId, team, x, y, facing, hp, maxHp, shield, dead, statuses[].
- `HeroState = UnitState.extend(...)`: sessionId, name, level, xp, gold, skillPoints, skillRanks[], cooldownEnds[], items[], kills, deaths, assists, respawnAt, lastInputSeq, connected, isBot.
- `ZoneState`: hình vùng chiêu tồn tại lâu.

Engine thêm trường ở **cuối** schema. Đạn chiêu bay nhanh không đưa vào state: client vẽ từ `castFx` (có `speed`, `from`, `to`).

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
`EntityView`/`HeroView`/`ZoneView`/`ProjectileView` là object thuần trùng tên trường với schema (xem file). `Snapshot.projectiles` nội suy trễ 100ms như unit; đạn đã bị xóa khỏi state vẫn được vẽ tới khi thời điểm vẽ vượt mẫu cuối. Tướng mình đứng yên và đang khóa mục tiêu → `facing` hướng về mục tiêu. Prediction bỏ qua tự đi tới mục tiêu và đẩy mềm; reconciliation làm mờ phần lệch. Scene vẽ theo `Snapshot`, không giữ tham chiếu qua frame.

## 10. Giá trị TBD (chưa có trong GAME_DESIGN, architect tạm đặt)

| Hằng số | Giá trị tạm | Ở đâu |
|---|---|---|
| `SELL_REFUND_RATIO` | 0.5 | bán đồ |
| `MAX_CDR` | 0.4 | trần giảm hồi chiêu |
| `FOUNTAIN_HEAL_PCT_PER_SEC` | 10% máu tối đa/giây | suối |
| `TOWER_STATS.*.attackSpeed` | 1 phát/giây | trụ |
| `TOWER_STATS.nexus` | như trụ trong (3500/170/700) | trụ nhà |
| `MINION_STATS.*.attackSpeed` | 1 | lính |
| `MINION_FIRST_WAVE_MS` | 15 000 | đợt lính đầu |
| Giáp/kháng phép lính | 0 | lính |
| `mitigate()` với resist âm | coi như 0 | công thức |

Chốt giá trị nào thì sửa GAME_DESIGN trước rồi sửa `constants.ts`.

## 11. Test

- Unit: `*.test.ts` cạnh file nguồn (`shared/src`, `client/src`) hoặc `server/test/`, `tests/unit/`.
- Tích hợp room: `@colyseus/testing` – `boot(createGameServer(), <port riêng>)`, `createRoom`, `connectTo`, `room.waitForNextPatch()`. Xem `server/test/matchRoom.test.ts` (port 2568 để không đụng dev server).
- E2E: `tests/e2e/*.spec.ts`. Chữ trên canvas Phaser không đọc được bằng locator → client phản chiếu trạng thái cần kiểm ra DOM (`data-testid`, ví dụ `net-status`).
- Playwright `reuseExistingServer` bật khi không có `CI`: nếu đang chạy `npm run dev` thì e2e dùng luôn.
