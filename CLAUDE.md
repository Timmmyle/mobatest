# Rift Clash – MOBA 2D pixel art, 3v3 online trên web

- Thiết kế game (nguồn sự thật): `docs/GAME_DESIGN.md`
- Kế hoạch, task, phạm vi agent: `docs/PLAN.md`
- Kiến trúc kỹ thuật: `docs/ARCHITECTURE.md`

## Stack
Node 22, npm workspaces (`shared`, `server`, `client`), TypeScript strict. Client: Vite + Phaser 3. Server: Colyseus, có thẩm quyền, tick 20 Hz. Test: Vitest, Playwright.

## Lệnh
- `npm run dev` – server :2567 + client :5173
- `npm run typecheck`, `npm test`, `npm run test:e2e`
- `npm run sim -- --bots 6 --seconds 120` – trận giả lập headless

## Quy ước
- Đơn vị thế giới: px (1 tile = 48px). Thời gian trong sim: ms. Góc: radian.
- Logic game chỉ chạy ở server. Client không bao giờ tự quyết sát thương, máu, XP.
- Dữ liệu tướng, chiêu, đồ, quái là dữ liệu khai báo trong `shared/` – engine đọc, không hard-code theo tên tướng.
- Mọi số ngẫu nhiên trong sim đi qua RNG có seed (để test lặp lại được).
- Mỗi agent chỉ sửa file trong phạm vi được giao ở `docs/PLAN.md` §1.
- Comment và tên biến bằng tiếng Anh; tài liệu `docs/` bằng tiếng Việt.
