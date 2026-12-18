# Rift Clash – Kế hoạch triển khai bằng subagent

Thiết kế game: [GAME_DESIGN.md](GAME_DESIGN.md). Kiến trúc kỹ thuật: `docs/ARCHITECTURE.md` (agent `moba-architect` viết ở T0.2).

## 1. Đội agent

Định nghĩa nằm trong `.claude/agents/*.md`.

| Agent | Model | Vì sao chọn model này | Phạm vi |
|---|---|---|---|
| `moba-architect` | **opus** | Quyết định nền móng; sai ở đây thì mọi agent khác sai theo | Dựng project, hợp đồng dữ liệu (types, protocol), build và deploy |
| `moba-engine` | **opus** | Netcode, mô phỏng server, hệ thống chiêu, AI: logic khó, lỗi khó thấy | `server/src/**`, `client/src/net/**` |
| `moba-client` | sonnet | Vẽ, giao diện, input: nhiều nhưng ít rủi ro | `client/src/` (trừ `net/`) |
| `moba-content` | sonnet | Nhập dữ liệu tướng, đồ, quái theo khuôn có sẵn | `shared/src/heroes/**`, `shared/src/items.ts`, `shared/src/jungle.ts` |
| `moba-map` | sonnet | Dữ liệu bản đồ theo thông số đã chốt | `shared/src/map/**`, `tools/map/**` |
| `moba-tester` | sonnet | Viết test và bot giả lập, báo lỗi; không sửa code game | `tests/**`, `**/*.test.ts`, `tools/bots/**` |

**Điều phối** là phiên chính (Claude Code bạn đang nói chuyện): giao task, chạy song song các task không đụng nhau, gọi tester ở mỗi cổng kiểm tra, chuyển báo cáo lỗi về đúng agent sở hữu, commit khi cổng đạt.

### Quy tắc chung cho mọi agent
1. Đọc `CLAUDE.md`, `docs/GAME_DESIGN.md`, `docs/ARCHITECTURE.md` và task của mình trong file này trước khi làm.
2. **Chỉ sửa file trong phạm vi của mình.** Cần đổi hợp đồng chung (`shared/src/types/**`, `shared/src/protocol.ts`, `shared/src/constants.ts`) thì ghi vào mục "Đề nghị đổi hợp đồng" trong báo cáo, không tự sửa. Riêng `moba-engine` được *thêm* field mới (không đổi hay xóa field cũ) và phải ghi rõ trong báo cáo.
3. Trước khi báo xong: `npm run typecheck` và `npm test` phải sạch (với phần mình chạm vào).
4. Báo cáo cuối theo khung:
   ```
   ## Task <ID> – <xong | chưa xong>
   Đã làm: ...
   File đã sửa: ...
   Lệnh đã chạy + kết quả: ...
   Còn tồn đọng / rủi ro: ...
   Đề nghị đổi hợp đồng: ... (hoặc "không")
   ```
5. Không commit; điều phối commit sau mỗi cổng.

## 2. Stack và cấu trúc

- Node 22, npm workspaces, TypeScript strict.
- Client: Vite + Phaser 3. Server: Colyseus (bản ổn định mới nhất) + `@colyseus/schema`. Test: Vitest, `@colyseus/testing`, Playwright.

```
/shared/src
  types/        ← architect: Entity, Stats, HeroDef, SkillDef, EffectDef...
  protocol.ts   ← architect: message client↔server
  constants.ts  ← architect: tick, XP table, công thức từ GAME_DESIGN
  formulas.ts   ← architect: damage, level, respawn
  heroes/       ← content: 1 file/tướng + index.ts
  items.ts, jungle.ts ← content
  map/          ← map
/server/src
  index.ts, rooms/ (LobbyRoom, MatchRoom), schema/ (state Colyseus)
  sim/ (World, systems/: movement, combat, skills, status, xp, gold, minions, towers, jungle, vision, recall, bots)
/client/src
  net/          ← engine: kết nối, prediction, interpolation
  scenes/       ← client: Boot, Menu, Lobby, HeroSelect, Game, Hud, Result
  render/ input/ ui/ ← client
/tests          ← tester: e2e (Playwright), sim (bot headless)
/tools          ← map generator, bot runner
```

Script chuẩn (architect tạo ở T0.1):

| Lệnh | Tác dụng |
|---|---|
| `npm run dev` | Chạy server (2567) + client Vite (5173) cùng lúc |
| `npm run typecheck` | `tsc --noEmit` toàn bộ workspace |
| `npm test` | Vitest (unit + integration server) |
| `npm run test:e2e` | Playwright |
| `npm run sim -- --bots 6 --seconds 120` | Trận giả lập headless với bot client |
| `npm run build` / `npm start` | Bản production, server phục vụ luôn client |

## 3. Các mốc và task

Ký hiệu: **∥** = chạy song song được với task cùng mốc. Mỗi mốc kết thúc bằng một **cổng kiểm tra (G)** do `moba-tester` chạy.

### M0 – Nền móng
| ID | Agent | Phụ thuộc | Nội dung | Xong khi |
|---|---|---|---|---|
| T0.1 | architect | – | `git init`, `.gitignore`, npm workspaces, tsconfig base, Vite + Phaser, Colyseus server, Vitest, Playwright, các script ở bảng trên | `npm run dev` mở trang hiện "Connected to room"; `typecheck` và `test` chạy được |
| T0.2 | architect | T0.1 | Hợp đồng: types, `SkillDef` dạng khối (xem dưới), protocol, constants và formulas lấy từ GAME_DESIGN, schema state Colyseus khung, viết `docs/ARCHITECTURE.md` | Các agent khác có đủ type để làm song song; có test cho `formulas.ts` |

`SkillDef` phải biểu diễn được mọi chiêu trong GAME_DESIGN bằng **khối ghép**:
- Khối hình dạng: `projectile`, `line`, `circle`, `cone`, `self`, `target`.
- Khối di chuyển: `dash`, `blink`, `leap_to_target`.
- Khối thời gian: `delay`, `channel`, `zone` (tồn tại N giây, tick).
- Hiệu ứng: `damage` (phys/magic, base theo bậc + tỉ lệ AD/AP/%HP), `heal`, `shield`, `status` (stun, root, slow, silence, knockback, pull, taunt, stealth, undying, untargetable), `buff` (chỉ số), `summon`, `mark`.
- Nội tại: hook `onBasicHit`, `onSkillHit`, `onKill`, `onTick`, `onDamaged`, `onEnterBush`...

Hành vi quá đặc biệt cho phép `custom: '<id>'` để engine viết tay, nhưng phải hạn chế.

### M1 – Nhiều người cùng chạy trên bản đồ
| ID | Agent | Phụ thuộc | Nội dung | Xong khi |
|---|---|---|---|---|
| T1.1 | engine | T0.2 | `MatchRoom` 6 chỗ, vòng lặp 20 Hz, nhận input WASD + aim theo `seq`, di chuyển 8 hướng, va chạm tường (lưới nav từ map; trước khi có map dùng hình chữ nhật tạm), đồng bộ state | 6 client vào phòng, di chuyển không xuyên tường |
| T1.2 | engine | T1.1 | `client/src/net`: kết nối, gửi input 20 Hz, prediction + reconciliation cho tướng mình, bộ đệm nội suy 100ms cho thực thể khác. API gọn cho scene dùng | Mượt khi giả lập trễ 100ms |
| T1.3 ∥ | map | T0.2 | `shared/src/map/riftMap.ts`: kích thước, lưới va chạm, nhà chính, waypoint 2 đường, vị trí trụ, bãi quái, bụi cỏ, điểm hồi sinh. Script `tools/map/preview.ts` in bản đồ dạng ASCII | Đối xứng tâm; mọi điểm đi được nối với nhau (có test) |
| T1.4 ∥ | client | T0.2 | `GameScene`: vẽ map placeholder từ dữ liệu map, thực thể = tròn màu thế giới + chữ cái, vòng đội, thanh máu, camera theo tướng, Space khóa camera, `input/` thu WASD + chuột | Chạy với dữ liệu giả, sau đó nối vào `net/` |
| **G1** | tester | T1.1–T1.4 | Unit test di chuyển và va chạm; `tools/bots`: 6 bot client đi ngẫu nhiên 60s, không lỗi, không ra ngoài map; Playwright: 2 tab thấy nhau di chuyển | Báo cáo đạt hoặc danh sách lỗi |

### M2 – PvP cơ bản
| ID | Agent | Phụ thuộc | Nội dung | Xong khi |
|---|---|---|---|---|
| T2.1 | engine | G1 | Đánh thường (luật chọn mục tiêu ở GAME_DESIGN §3), bộ đếm tốc đánh, đạn cho tướng đánh xa, công thức sát thương, chết, hồi sinh, suối hồi máu | Hai tướng đánh nhau tới chết rồi hồi sinh |
| T2.2 ∥ | client | G1 | Hiển thị đánh thường, số sát thương bay lên, màn chết và đếm ngược hồi sinh, click trái chọn mục tiêu, giữ để đánh liên tục | – |
| **G2** | tester | T2.* | Test công thức, tầm đánh, tốc đánh; trận 1v1 bot có kết quả lặp lại được | – |

### M3 – Hệ thống chiêu + 3 tướng mẫu (Aldric, Pyra, Elara)
| ID | Agent | Phụ thuộc | Nội dung | Xong khi |
|---|---|---|---|---|
| T3.1 | engine | G2 | Bộ thực thi mọi khối `SkillDef`, hệ thống trạng thái (status), hồi chiêu, hook nội tại, đặc tính hệ | Mỗi khối có test tích hợp |
| T3.2 ∥ | content | T0.2 | Dữ liệu đầy đủ 3 tướng mẫu: chỉ số, nội tại, chiêu 1/2/3 với số liệu theo bậc | Typecheck đạt; không dùng `custom` |
| T3.3 ∥ | client | G2 | Chỉ báo chiêu (quick cast và hold-to-aim), HUD hồi chiêu 1/2/3, hiệu ứng placeholder theo loại khối, icon trạng thái trên đầu | – |
| **G3** | tester | T3.* | Kịch bản test cho từng chiêu của 3 tướng; e2e: bấm 1/2/3 trên trình duyệt | – |

### M4 – Lên cấp, vàng, rừng
| ID | Agent | Phụ thuộc | Nội dung |
|---|---|---|---|
| T4.1 | engine | G3 | XP, cấp, điểm chiêu (Ctrl+1/2/3), vàng, quái rừng (kéo quái tối đa 700px rồi về), Buff Đỏ/Xanh, Boss và Sứ giả |
| T4.2 ∥ | content | G3 | Chỉ số 4 bãi quái, buff, boss; 12 món đồ |
| T4.3 ∥ | client | G3 | Thanh XP, hiệu ứng lên cấp, nút nâng chiêu, vàng, cửa hàng (P), bảng điểm (Tab) |
| **G4** | tester | T4.* | Test bảng XP, chia XP, vàng; quái reset khi kéo xa; mua đồ chỉ khi ở nhà |

### M5 – Trận đấu hoàn chỉnh
| ID | Agent | Phụ thuộc | Nội dung |
|---|---|---|---|
| T5.1 | engine | G4 | Đợt lính và AI lính, luật chọn mục tiêu của trụ, thứ tự phá trụ, nhà chính, điều kiện thắng, về nhà (B), bụi cỏ, sương mù lọc ở server (StateView hoặc filter theo phe) |
| T5.2 ∥ | client | G4 | Vẽ sương mù, minimap, thanh kênh về nhà, màn thắng/thua |
| **G5** | tester | T5.* | Trận 6 bot headless tới khi có đội thắng; kiểm tra client phe A **không** nhận thực thể phe B nằm trong sương mù |

### M6 – Chơi online thật
| ID | Agent | Phụ thuộc | Nội dung |
|---|---|---|---|
| T6.1 | engine | G5 | `LobbyRoom`, danh sách phòng, pha chọn tướng 30s (không trùng trong đội), bot tướng (đi đường, đánh, dùng chiêu khi trong tầm, rút lui khi thấp máu), kết nối lại trong 60s |
| T6.2 ∥ | client | G5 | Các scene Menu, Lobby, HeroSelect; cài đặt (chế độ tung chiêu, âm lượng); giao diện kết nối lại |
| T6.3 ∥ | architect | G5 | Build production, server phục vụ file client, Dockerfile, biến môi trường, README hướng dẫn chơi LAN và đưa lên VPS |
| **G6** | tester | T6.* | 6 trình duyệt Playwright chơi một trận ngắn; ngắt mạng rồi vào lại; tải thử 5 phòng chạy cùng lúc |

### M7 – Đủ 15 tướng và hoàn thiện
| ID | Agent | Phụ thuộc | Nội dung |
|---|---|---|---|
| T7.1a–d ∥ | content ×4 | G6 | Mỗi agent một nhóm: (a) đỡ đòn ×3, (b) đấu sĩ Ragna + Kharzul và sát thủ Kage, (c) sát thủ Vesk + Ion và pháp sư Nguyệt Cơ, (d) pháp sư Mor'Ghul và xạ thủ Rex + Lumen. File tách riêng nên chạy song song được. Khối còn thiếu thì ghi vào báo cáo |
| T7.2 | engine | T7.1* | Viết các khối/`custom` mà content báo thiếu; đặc tính hệ còn lại |
| T7.3 ∥ | client | G6 | Nạp sprite từ Aseprite JSON, thay placeholder khi có asset, âm thanh, rung màn hình |
| **G7** | tester | T7.* | Kịch bản test cho cả 15 tướng; giả lập 50 trận bot và báo tỉ lệ thắng theo tướng (lệch > 60% thì đánh dấu cần cân bằng) |

## 4. Thứ tự chạy (điều phối)

```
T0.1 → T0.2 ─┬─ T1.1 → T1.2 ─┐
             ├─ T1.3 ∥        ├─ G1 → [T2.1 ∥ T2.2] → G2 → [T3.1 ∥ T3.3] → G3 → ...
             ├─ T1.4 ∥        │
             └─ T3.2 (sớm) ───┘ (dữ liệu 3 tướng mẫu làm sớm được vì chỉ phụ thuộc hợp đồng)
```

**Vòng sửa lỗi ở mỗi cổng:** tester báo lỗi → điều phối gửi từng lỗi cho agent sở hữu file → agent sửa → tester chạy lại cổng. Quá 3 vòng chưa đạt thì điều phối tự xem và báo bạn.

## 5. Ước lượng chi phí

- Opus: T0.*, T1.1–T1.2, T2.1, T3.1, T4.1, T5.1, T6.1, T7.2 (khoảng 10 lượt, phần đắt nhất).
- Sonnet: còn lại (khoảng 20 lượt task + 7 cổng test).
- Tiết kiệm thêm: nếu một task opus chỉ là sửa lỗi nhỏ do tester báo, điều phối có thể giao cho `moba-engine` chạy bằng sonnet (ghi đè `model`).
