# Rift Clash – Đưa game lên mạng để chơi thử

Mô hình: **client tĩnh trên Vercel** + **server Colyseus trên Render (gói free, Singapore)**.
Vercel chỉ phục vụ file tĩnh/serverless nên không giữ được kết nối WebSocket lâu dài; server game phải chạy ở nơi có tiến trình Node chạy liên tục (Render).

```
Trình duyệt ──https──▶ Vercel (client/dist: HTML + JS)
     │
     └──wss / https──▶ Render (server/dist/index.js: matchmaking HTTP + WebSocket trận đấu)
```

Không có secret nào trong repo. Hai biến môi trường duy nhất là URL công khai.

## 0. Thử bản production trên máy trước (tùy chọn)

```bash
npm ci
npm run build          # client → client/dist, server → server/dist/index.js
PORT=2590 NODE_ENV=production npm start     # PowerShell: $env:PORT=2590; $env:NODE_ENV="production"; npm start
```

Mở `http://localhost:2590` – server tự phục vụ luôn client (cùng origin, không cần `VITE_SERVER_URL`).
Kiểm tra: `http://localhost:2590/health` trả `{"ok":true}`. Tắt bằng Ctrl+C.
(Dùng cổng khác 2567 nếu đang chạy `npm run dev`.)

## 1. Đẩy code lên GitHub

1. Tạo một repo **riêng** trên GitHub (private cũng được – Render và Vercel đều đọc được repo private sau khi cấp quyền).
2. Trong thư mục dự án:
   ```bash
   git remote add origin https://github.com/<tài-khoản>/<tên-repo>.git
   git push -u origin master
   ```
   (Nhánh mặc định đang là `master`; nếu đổi sang `main` thì chọn đúng nhánh ở bước 2 và 3.)
3. Kiểm tra trên GitHub đã có `render.yaml`, `vercel.json`, `package-lock.json` ở thư mục gốc. Không đẩy file `.env*` (đã có trong `.gitignore`).

## 2. Tạo server trên Render (Blueprint)

1. Đăng ký <https://render.com> (đăng nhập bằng GitHub cho nhanh), cấp quyền đọc repo vừa tạo.
2. Dashboard → **New → Blueprint** → chọn repo → Render đọc `render.yaml` và đề xuất service `rift-clash-server`
   (Node, region **Singapore**, plan **Free**, health check `/health`).
3. Render hỏi giá trị `ALLOWED_ORIGINS` (đánh dấu `sync: false`): **để trống** lúc này (cho phép mọi origin), điền sau ở bước 4.
4. Bấm **Apply / Deploy Blueprint**. Lần build đầu mất vài phút:
   - build: `npm ci --include=dev && npm run build:server`
   - start: `npm start` → `node --enable-source-maps dist/index.js` (trong `server/`)
   - biến có sẵn: `NODE_ENV=production` (tắt lệnh dev), `NODE_VERSION=22`. `PORT` do Render cấp, server tự đọc và lắng nghe `0.0.0.0`.
5. Khi trạng thái là **Live**, lấy URL dạng `https://rift-clash-server.onrender.com` (tên có thể khác nếu bị trùng).
   Mở `https://<tên>.onrender.com/health` → phải thấy `{"ok":true}`.

Render free hỗ trợ WebSocket sẵn, không cần cấu hình thêm (không cần sticky session vì chỉ có 1 instance).

## 3. Tạo client trên Vercel

1. Đăng ký <https://vercel.com> bằng GitHub → **Add New → Project** → Import repo.
2. Cấu hình project:
   - **Root Directory**: để mặc định (thư mục gốc repo – `vercel.json` nằm ở đó).
   - **Framework Preset**: Other (đã ghi trong `vercel.json`; install/build/output cũng lấy từ file này:
     `npm ci` → `npm run build:client` → thư mục `client/dist`).
   - **Environment Variables**: thêm
     | Tên | Giá trị |
     |---|---|
     | `VITE_SERVER_URL` | `wss://<tên>.onrender.com` (URL Render ở bước 2, đổi `https` thành `wss`, **không** có `/` cuối) |

     Chọn cho cả Production và Preview.
3. **Deploy**. Xong sẽ có URL dạng `https://<project>.vercel.app`.

`VITE_SERVER_URL` được nhúng **lúc build**: sửa biến này thì phải **Redeploy** (Deployments → ⋯ → Redeploy) mới có hiệu lực.
Lỡ ghi `ws://` hay `https://` cũng không sao: trang https tự nâng lên `wss://`.

**Ảnh xem trước khi chia sẻ link (Open Graph).** Facebook, Zalo và Discord cần URL tuyệt đối cho ảnh `og-image.png`.
Trên Vercel, build tự lấy tên miền production (`VERCEL_PROJECT_PRODUCTION_URL`), nên không phải làm gì thêm.
Nếu dùng tên miền riêng, thêm biến `VITE_SITE_URL` = `https://ten-mien-cua-ban.com` (không có `/` cuối) rồi Redeploy.
Kiểm tra bằng cách dán link vào <https://developers.facebook.com/tools/debug/> hoặc gửi link trong Discord.

**Trang giới thiệu.** Mở `/` sẽ thấy trang giới thiệu có nút "Chơi ngay". Link `/?play` vào thẳng menu game
(dùng khi nhúng game, ví dụ trên itch.io). Ảnh trên trang nằm ở `client/public/landing/gameplay.png`, ảnh chia sẻ ở `client/public/og-image.png`.

## 4. Khóa origin (khuyên làm)

Render → service `rift-clash-server` → **Environment** → `ALLOWED_ORIGINS`:

```
https://<project>.vercel.app
```

Nhiều origin thì ngăn cách bằng dấu phẩy. Muốn cả các bản Preview của Vercel thì thêm `https://*.vercel.app`
(lưu ý: cho phép mọi trang `*.vercel.app`, kể cả của người khác). Lưu → Render tự khởi động lại.
Để trống = cho phép tất cả (giống dev).

## 5. Kiểm tra

1. `https://<tên>.onrender.com/health` → `{"ok":true}`.
2. Mở `https://<project>.vercel.app` → menu → nhập tên → **Chơi với bot** → chọn tướng → vào trận với 5 bot.
   Nếu server đang ngủ, màn hình hiện **"Server đang khởi động, có thể mất ~1 phút..."** và client tự thử lại (tối đa ~90 giây).
   Menu cũng gọi `/health` ngay khi mở để đánh thức server sớm.
3. Chơi online thật: mở trang ở **2 trình duyệt** (hoặc 1 cửa sổ thường + 1 ẩn danh, hoặc 2 máy) → cả hai chọn **Chơi online**
   → cùng vào một phòng công khai. Gửi link Vercel cho bạn bè để chơi cùng.
4. Lỗi kết nối: mở DevTools (F12) → Console/Network. Lỗi CORS → kiểm tra `ALLOWED_ORIGINS` khớp đúng URL Vercel (có `https://`, không `/` cuối).

## 6. Giới hạn gói free

**Render Free**
- Không có kết nối nào trong **15 phút** (không request HTTP, không tin nhắn WebSocket) → server **ngủ**; lần truy cập sau mất khoảng **1 phút** để khởi động. Trận đang chơi (có WebSocket gửi liên tục) không bị ngủ.
- **750 giờ chạy / tháng** cho cả workspace (một service chạy suốt tháng ≈ 744 giờ, vừa đủ; lúc ngủ không tính giờ).
- Máy yếu (0.1 CPU, 512 MB RAM): đủ cho vài phòng cùng lúc, không phải cho nhiều người.
- Server có thể bị khởi động lại bất kỳ lúc nào (deploy mới, bảo trì) → trận đang chơi mất. Không lưu gì xuống đĩa nên không mất dữ liệu nào khác.
- Một số người dùng báo WebSocket trên Render đôi khi bị ngắt; client tự kết nối lại (giữ chỗ 60 giây).

**Vercel Hobby**: miễn phí cho dự án cá nhân, phi thương mại; client chỉ là file tĩnh nên gần như không tốn hạn mức.

## 7. Xem log

- **Render**: service → tab **Logs** (log trực tiếp: dòng `[rift] server listening on 0.0.0.0:<port> (production; origins: ...)`, lỗi room). Tab **Events** cho lịch sử deploy / ngủ / thức.
- **Vercel**: project → **Deployments** → chọn bản → **Build Logs**. Client chạy trong trình duyệt nên lỗi lúc chơi xem ở DevTools (F12).

## 8. Cập nhật

`git push` lên nhánh đã chọn → Render và Vercel tự build lại.
Render chỉ build lại khi có thay đổi ở `server/`, `shared/`, `package*.json`, `render.yaml` (`buildFilter`).

## 9. Phương án khác: Docker (Fly.io, Oracle Cloud, VPS)

`Dockerfile` ở gốc build cả client lẫn server vào một image; server phục vụ luôn client (cùng origin, không cần Vercel, không cần `VITE_SERVER_URL`):

```bash
docker build -t rift-clash .
docker run -p 2567:2567 rift-clash          # http://localhost:2567
```

Biến môi trường: `PORT` (mặc định 2567), `ALLOWED_ORIGINS`, `HOST` (mặc định `0.0.0.0` khi `NODE_ENV=production`).
Trên VPS nên đặt sau reverse proxy có HTTPS (Caddy/nginx) để trình duyệt dùng `wss://`.

## Tóm tắt biến môi trường

| Biến | Đặt ở | Ý nghĩa |
|---|---|---|
| `VITE_SERVER_URL` | Vercel (lúc build) | URL server, ví dụ `wss://rift-clash-server.onrender.com`. Dev: để trống (dùng `ws://<host>:2567`) |
| `PORT` | Render tự cấp | Cổng lắng nghe (mặc định 2567) |
| `NODE_ENV` | `render.yaml` | `production` → tắt lệnh dev, lắng nghe `0.0.0.0` |
| `ALLOWED_ORIGINS` | Render dashboard | Origin được phép gọi matchmaking, phân cách bằng dấu phẩy; trống = tất cả |
| `HOST` | tùy chọn | Địa chỉ bind |
| `CLIENT_DIST` | tùy chọn | Thư mục client để server phục vụ tại `/` (mặc định `client/dist` nếu có) |
