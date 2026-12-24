# Rift Clash – Game Design (bản chốt v1)

MOBA 2D top-down, pixel art, 5v5 online trên trình duyệt (trước đây 3v3, đổi sang 5v5 để trận nhanh và nhiều giao tranh hơn). Tài liệu này là **nguồn sự thật** cho mọi agent. Muốn đổi thiết kế → sửa file này trước, rồi mới sửa code.

---

## 1. Bối cảnh – 5 thế giới

| Thế giới (id) | Phong cách | Màu chủ đạo (hex gợi ý) |
|---|---|---|
| Ánh Sáng (`light`) | Hiệp sĩ, thánh quang, học viện | `#F2C94C` vàng, `#FFFFFF`, `#2F80ED` |
| Đông Phương (`east`) | Kiếm hiệp, ninja, đạo sĩ | `#C0392B` đỏ son, `#16A085` ngọc, `#1B1B1B` |
| Thành phố Máy (`machine`) | Robot, súng năng lượng | `#7F8C8D` thép, `#00E5FF` cyan, `#FF8A00` cam |
| Rừng Hoang (`wild`) | Bộ lạc, thú, golem, elf | `#27AE60` lá, `#8D6E63` nâu, `#E1B866` |
| Vực Thẳm (`abyss`) | Quỷ, chiêu hồn, bóng tối | `#8E44AD` tím, `#111111`, `#8B0000` |

## 2. Đồ họa (pixel art, góc nhìn top-down 3/4)

### Góc nhìn 3/4 (oblique, kiểu Zelda / Stardew – không phải isometric)
- **Mặt đất vẽ phẳng, không méo**: 1 world px = 1 px màn hình (trước khi zoom). Vòng tròn trên đất vẫn là vòng tròn → logic, va chạm, chỉ báo chiêu giữ nguyên hệ tọa độ 2D.
- **Vật có chiều cao** (tường, đá, cây, trụ, nhà chính, tướng, lính, quái) vẽ **mặt trên + mặt trước hướng nam** nhô lên trên màn hình. Gốc vẽ (anchor) = chân/đáy vật, đặt đúng vị trí logic.
- **Tường**: ô `#` vẽ phần mặt trên; nếu ô ngay phía nam là ô đi được thì vẽ thêm **mặt tường đứng** cao 1 tile (48px) ở phía nam, tối hơn mặt trên. Cạnh tường giáp ô đi được có viền sáng (mép trên) và bóng đổ nhẹ trên nền ngay dưới chân tường.
- **Sắp lớp theo Y (Y-sort)**: mọi vật có chiều cao vẽ theo `depth = y chân`. Vật ở thấp hơn trên màn hình che vật ở cao hơn.
- **Bị che khuất**: khi tướng phe mình đứng sau vật cao (tường mặt đứng, cây, trụ) thì vật đó mờ 50% quanh tướng, hoặc vẽ bóng viền (silhouette) của tướng xuyên qua.
- **Bóng đổ**: elip tối mờ dưới chân mọi unit. Vòng đội là elip (dẹt 0.5) dưới chân.
- **Chọn mục tiêu bằng chuột**: vùng click của unit = thân hình đứng (không chỉ vòng chân), client tự đổi ra `targetId`.
- Đạn bay vẽ ở độ cao ~24px trên mặt đất (có bóng dưới đất) cho có chiều sâu; va chạm vẫn tính trên mặt đất.

### Thông số
- Tile 16×16 art, render ×3 → **1 tile = 48 world px**. Đơn vị trong code = world px.
- Tướng 32×32 (tank 40×40), lính 16–24, boss 64×64. 4 hướng (trái = lật phải).
- Animation: idle 4, walk 6, attack 4, cast 4, death 6 frame.
- Đội: vòng dưới chân + thanh máu (Xanh `#3B82F6` / Đỏ `#EF4444`). Chiêu địch viền đỏ.
- Giai đoạn đầu: **placeholder 3/4** = thân hình đứng (khối bo tròn cao ~1.4× bán kính, màu theo thế giới, chữ cái đầu tên tướng trên ngực) đứng trên bóng elip; trụ = khối cao 2 tile; nhà chính = khối 3×3 tile cao 2 tile. Asset pixel thật thay sau, không đổi logic.
- Phaser config: `pixelArt: true`, `roundPixels: true`.

## 3. Điều khiển

| Phím | Chức năng |
|---|---|
| W A S D | Di chuyển (8 hướng) |
| Chuột | Ngắm hướng |
| Chuột trái | Đánh thường: click địch → khóa mục tiêu, tự áp sát trong tầm; click chỗ trống → đánh địch gần con trỏ nhất trong bán kính 120px |
| Giữ chuột trái | Đánh liên tục, tự đuổi theo mục tiêu |
| Shift + 1/2/3 (hoặc `!` `@` `#`, Ctrl + 1/2/3) | Nâng bậc chiêu – HUD hiện "Shift+N" khi có điểm |
| 1 / 2 / 3 | Tung chiêu về phía con trỏ (3 = chiêu cuối) |
| B | Về nhà (kênh 5s, trúng đòn/di chuyển là hủy) |
| P | Cửa hàng (chỉ khi ở nhà) |
| Tab | Bảng điểm |
| Space | Khóa/bỏ khóa camera |

**Luật khóa mục tiêu đánh thường:**
- Đang **giữ** chuột trái (client gửi lại mỗi 200ms): giữ khóa và tự đuổi theo mục tiêu.
- **Click một lần**: tự đuổi tới khi vào tầm (tối đa 3s), sau đó đánh tại chỗ khi mục tiêu còn trong tầm.
- **Đã thả chuột**: mục tiêu ra khỏi tầm đánh là **bỏ khóa ngay** – đi xa là hết bị đánh, quay lại cũng không tự đánh tiếp nếu đối phương không click lại.
- Đạn đánh thường đã bắn ra vẫn đuổi tới đích. Khiêu khích (taunt) ép khóa bất kể luật trên.

Chế độ tung chiêu (cài đặt): **Quick cast** (mặc định) hoặc **Hold to aim** (giữ hiện chỉ báo, thả để tung).
Chiêu lướt/nhảy đi **theo hướng con trỏ**. Chiêu bắn thẳng bay nhanh (≥ 900 px/s) vì WASD dễ né.

## 4. Cơ chế cốt lõi

- **Không mana**, chỉ hồi chiêu.
- **Cấp 1–10**, mỗi cấp +1 điểm chiêu. Chiêu 1: 4 bậc, chiêu 2: 4 bậc, chiêu 3 (ult): 2 bậc, mở ở cấp 4 và 8. Cấp 1 tự có 1 điểm.
- XP tích lũy để lên cấp: `[0, 280, 660, 1140, 1720, 2400, 3180, 4060, 5040, 6120]` (cấp 1→10).
- XP nhận: lính cận 60, lính xa 30 (chia cho tướng phe mình trong bán kính 1400px; mỗi tướng thêm vào chia +25% tổng XP, ví dụ 2 tướng mỗi người nhận 62.5%); quái rừng 80–150; boss 400 cả đội; hạ tướng `150 + 40 × max(0, cấpĐịch − cấpMình)`.
- **Vàng**: khởi đầu 500, +2/giây; lính 20 (cận) / 15 (xa) – chỉ người kết liễu; hạ tướng 300; trụ 150 cả đội.
- **Trang bị**: 16 món, tối đa 5 ô, mua khi ở nhà (bán kính 600px quanh nhà chính). Gồm 4 món hồi máu:

| Món | Giá | Chỉ số / nội tại |
|---|---|---|
| Nhẫn Sự Sống | 400 | +5 hồi máu/giây |
| Bình Linh Dược | 1000 | +120 máu, +8 hồi máu/giây |
| Giáp Rêu Cổ (đỡ đòn/đấu sĩ) | 2400 | +400 máu, +12 hồi máu/giây; không nhận sát thương 5s → hồi 2% máu tối đa mỗi giây |
| Nanh Hút Hồn (sát thủ/đấu sĩ) | 1700 | +40 sát thương, +3 hồi máu/giây; hạ gục tướng địch hồi ngay 10% máu tối đa |
- **Sát thương**: vật lý giảm theo giáp, phép giảm theo kháng phép: `dmg × 100 / (100 + resist)`.
- **Hồi sinh**: `6s + 1.5s × cấp` (cấp 1: 7.5s, cấp 10: 21s).
- **Đã chốt thêm (M0)**: bán đồ hoàn 50%; giảm hồi chiêu tối đa 40%; suối hồi 10% máu tối đa/giây; đợt lính đầu ở giây 15; trụ và lính đánh 1 phát/giây; trụ nhà dùng chỉ số trụ trong; lính giáp/kháng phép 0; chiêu chọn mục tiêu mà không chỉ định thì lấy địch gần con trỏ nhất trong 120px, không có ai thì không tung và không tính hồi chiêu.
- **Khống chế**: stun, root, slow, silence, knockback, pull, taunt. Đỡ đòn giảm 15% thời gian khống chế.

### Chỉ số gốc theo hệ (cấp 1 / mỗi cấp thêm)

| Hệ | HP | Công (AD) | Giáp | Kháng phép | Tốc đánh | Tầm | Tốc chạy | Hồi máu/giây |
|---|---|---|---|---|---|---|---|---|
| Đỡ đòn `tank` | 650 / +95 | 55 / +3 | 35 / +4 | 32 / +2 | 0.65 | 125 | 330 | 2.0 / +0.25 |
| Đấu sĩ `fighter` | 580 / +85 | 62 / +4 | 30 / +3.5 | 30 / +1.5 | 0.70 | 135 | 340 | 1.6 / +0.2 |
| Sát thủ `assassin` | 520 / +75 | 66 / +4 | 25 / +3 | 30 / +1.5 | 0.72 | 125 | 350 | 1.2 / +0.15 |
| Pháp sư `mage` | 500 / +70 | 50 / +3 | 20 / +3 | 30 / +1 | 0.65 | 500 | 330 | 1.0 / +0.12 |
| Xạ thủ `marksman` | 500 / +75 | 60 / +3 | 22 / +3 | 30 / +1 | 0.68 | 550 | 335 | 1.0 / +0.12 |

Tốc đánh = số đòn/giây. Tầm và tốc chạy tính bằng px và px/giây. Hồi máu = máu/giây khi còn sống (không vượt máu tối đa); đồ/buff có thể cộng thêm (`hpRegen`).

### Đặc tính hệ

| Hệ | Đặc tính |
|---|---|
| Đỡ đòn | −15% thời gian bị khống chế |
| Đấu sĩ | Đánh thường hồi 3% máu đã mất |
| Sát thủ | Ra khỏi giao tranh 3s → +20% tốc chạy |
| Pháp sư | Chiêu trúng tướng giảm 0.5s hồi chiêu các chiêu khác |
| Xạ thủ | +4% tốc đánh mỗi cấp |

## 5. Bản đồ 5v5 (3 đường)

- Kích thước 80×80 tile (3840×3840 px), hình vuông. Căn cứ **Xanh góc dưới-trái**, căn cứ **Đỏ góc trên-phải**.
- **Đối xứng qua đường chéo chính** (góc trên-trái → góc dưới-phải): ô (c, r) ↔ (r, c), điểm (x, y) ↔ (y, x). Phe Đỏ sinh ra từ phe Xanh bằng phép đối xứng này nên mỗi đường giữ nguyên tên cho cả hai phe (đường trên vẫn là đường trên). Phụ thêm: lưới ô còn đối xứng qua đường chéo phụ (ô (c, r) ↔ (79−r, 79−c)), nên đường trên và đường dưới là hai bản sao của nhau, khoảng cách từ nhà tới trụ ngoài/trụ trong hai đường đó bằng nhau.
- Phong cách thoáng: đường ≥ 6 ô rộng, sông trung lập ~5 ô, hành lang rừng ≥ 3 ô, đá chắn thưa.

### Ba đường (có lính)

| Đường | Lộ trình | Ghi chú |
|---|---|---|
| Trên (`top`) | Từ cổng bắc nhà Xanh đi lên dọc mép trái, rẽ phải dọc mép trên tới cổng tây nhà Đỏ | 6 ô rộng. Trụ Xanh nằm ở nhánh trái, trụ Đỏ ở nhánh trên |
| Dưới (`bot`) | Từ cổng đông nhà Xanh đi dọc mép dưới, rẽ lên dọc mép phải tới cổng nam nhà Đỏ | 6 ô rộng. Trụ Xanh nằm ở nhánh dưới, trụ Đỏ ở nhánh phải |
| Giữa (`mid`) | Đường chéo nối thẳng hai nhà (c + r = 79) qua trung tâm | Dải chéo rộng ~6.4 ô, không có tường hai bên, mở ra rừng |

### Sông trung lập

- Dải chéo c = r nối **góc đường trên** (trên-trái) với **góc đường dưới** (dưới-phải) qua trung tâm, rộng ~5 ô (tile `~`, đi được).
- Không thuộc phe nào, **không dẫn vào nhà nào**, **không có lính**. Chỉ là lối xoay vòng cho tướng: đi từ đường trên sang đường dưới, hoặc cắt ngang để bắt lẻ.
- Cắt đường giữa ở quảng trường trung tâm (khoảng (39.5, 39.5)).

### Hố Boss

- Boss Vết Nứt nằm trên trục sông nhưng **lệch khỏi tâm** về phía góc trên-trái, tại (28.5, 28.5): phòng tròn bán kính ~5 ô, vòng tường dày 2 ô, **bốn cửa** (hai cửa dọc sông, hai cửa ngang dẫn ra rừng Xanh và rừng Đỏ). Mỗi cửa có bụi cỏ để mai phục.
- Lý do lệch: tâm boss cách tim đường giữa ~15.6 ô (747px), lớn hơn `JUNGLE_LEASH_RANGE` (700px). Lính đường giữa đi qua không bị kéo, tướng đánh boss rút chạy cũng không dắt boss ra đường giữa. Vì đối xứng, cả hai phe cách boss như nhau.
- Phòng đối xứng thứ hai ở (51.5, 51.5) (phía dưới-phải) **không có boss**: chỗ xoay vòng/phục kích cho tuyến dưới, bù lại việc boss nằm phía trên.

### Tường chắn và lối vào rừng

- Mỗi đường (trên, dưới) có tường dày 2 ô ngăn với rừng, mở **3 lối vào rộng 4 ô** mỗi cạnh (cạnh trái + cạnh trên của đường trên; cạnh dưới + cạnh phải của đường dưới), mỗi lối mở vào một vùng rừng khác nhau. Đường giữa và sông mở thẳng ra rừng nên rừng tiếp cận được từ mọi đường: gank, đánh hai gọng, xoay vòng đều khả thi.
- Hai đầu sông xuyên qua tường ở hai góc đường.

### Rừng: 4 góc phần tư

Đường giữa và sông chia rừng thành 4 phần: **Tây** và **Nam** thuộc nửa Xanh, **Bắc** và **Đông** thuộc nửa Đỏ. Mỗi phe (xét phe Xanh; phe Đỏ là ảnh đối xứng):
- Góc phía đường trên (Tây): **Buff Xanh** (19.5, 45.5) + 2 bãi thường (15.5, 28.5) và (27.5, 40.5).
- Góc phía đường dưới (Nam): **Buff Đỏ** (34.5, 60.5) + 2 bãi thường (51.5, 64.5) và (39.5, 52.5).
- Tổng cộng: 4 buff (2 Xanh, 2 Đỏ), 8 bãi thường (hồi 60s), 1 boss. Mỗi bãi có vùng trống 5×5 ô.
- Đá rải thưa trong từng góc để có đường vòng, cột đá ở bốn mép quảng trường trung tâm.
- Buff Đỏ: đánh thường thiêu đốt + làm chậm 15%. Buff Xanh: −20% hồi chiêu (buff 90s, hồi 120s).
- **Boss Vết Nứt** (xuất hiện phút 8, hồi 240s): đội hạ được nhận 1 "Sứ giả Vết Nứt" đẩy đường trong 60s.

### Công trình

- Mỗi phe: 2 trụ mỗi đường (ngoài + trong) × 3 đường + 1 trụ nhà chính = 7 trụ, cộng nhà chính. Dùng lại các tầng `outer`, `inner`, `nexus`.
- Trụ Xanh: đường trên (5.5, 30.5) ngoài / (5.5, 48.5) trong; đường giữa (27.5, 52.5) ngoài / (19.5, 60.5) trong; đường dưới (49.5, 74.5) ngoài / (31.5, 74.5) trong; trụ nhà (12.5, 67.5). Nhà chính Xanh (9.5, 70.5), nhà chính Đỏ (70.5, 9.5). Trụ Đỏ là ảnh đối xứng.
- Mỗi nhà có 5 điểm hồi sinh tướng, suối ở góc, ba cổng ra đường (bắc = đường trên, đông = đường dưới, góc đông-bắc = đường giữa).
- Lính: mỗi 30s, mỗi đường 3 cận + 1 xa. Đi theo waypoint, đánh mục tiêu gần nhất.

### Bụi cỏ

- Ở trong bụi thì địch ngoài bụi không thấy – áp cho **cả** người chơi lẫn lính, trụ, quái và bot: không tấn công và chưa bị ai thấy trước khi vào bụi thì không bị lộ, không bị nhắm. Bị lộ khi địch vào cùng bụi, đứng sát (≤ 100px), hoặc mình gây sát thương (lộ 1s). Bot vừa thấy mình lẩn vào bụi có thể nhớ chỗ ~2s và vào kiểm tra; quái rừng bị đánh từ bụi rồi mất dấu (~2.5s không bị đánh) thì bỏ cuộc về chỗ. Đặt có chủ đích: cạnh các lối vào rừng (phía đường và phía rừng), dải ngoài mép đường (phía sau lưng đường), bốn cửa hố boss, dọc/trong sông, quanh bãi quái, mép đường giữa gần quảng trường.
- Sương mù: mỗi phe chỉ thấy vùng trong tầm nhìn của tướng (1200px), lính (800px), trụ (1000px) phe mình.
- Thắng: phá nhà chính địch.
- Đánh thường trúng tướng địch làm chậm 45% trong 0,5 giây (mọi tướng như nhau; nhiều người đánh không cộng dồn, chỉ làm mới thời gian).
- Thông báo hạ gục ở giữa phía trên màn hình cho cả hai đội, cùng cỡ: "A đã hạ B", kèm Máu đầu tiên, Double / Triple / Quadra / Penta Kill (các mạng cách nhau tối đa 10 giây).
- Điểm xếp hạng trong trận = 2 × hạ − chết + hỗ trợ. Bảng Tab xếp theo điểm, có hạng trong cả trận; cuối trận hiện top 3 của mỗi đội.

### Chỉ số công trình / lính (gợi ý, tinh chỉnh sau)

| Đối tượng | HP | Sát thương | Tầm | Ghi chú |
|---|---|---|---|---|
| Trụ ngoài | 2200 | 150 (+25%/đòn liên tiếp vào tướng; lính chỉ nhận 60%) | 550 | Ưu tiên lính, chuyển sang tướng nếu tướng đó đánh tướng phe trụ |
| Trụ trong | 2700 | 170 (lính chỉ nhận 60%) | 550 | Chỉ đánh được khi trụ ngoài cùng đường đã vỡ |
| Nhà chính | 4000 | 190 (+25%/đòn liên tiếp vào tướng; lính chỉ nhận 60%) | 550 | Bắn trả theo cùng luật với trụ. Chỉ đánh được khi trụ nhà vỡ |

Công trình có 25 giáp / 25 kháng phép. Lính đường gây ×2 sát thương lên trụ và nhà chính (Sứ giả cũng ×2). Mục tiêu: một đợt lính kèm 1 tướng phá được trụ ngoài trong khoảng 2 đợt.
| Lính cận | 450 | 12 | 110 | Tốc chạy 300 |
| Lính xa | 300 | 22 | 500 | Tốc chạy 300 |

## 6. Tướng – 15 tướng, 5 hệ × 3

Chiêu đánh số **1 / 2 / 3** (3 = ult). Mỗi tướng có nội tại.

### Đỡ đòn
| id | Tên (thế giới) | Nội tại | 1 | 2 | 3 (ult) |
|---|---|---|---|---|---|
| `gorrum` | Gorrum – Golem đá (wild) | Bị tướng địch đánh hoặc máu < 40% (hoặc đứng yên 2s) → khiên 10% máu tối đa 3s, hồi 8s. Gốc +120 máu, +8 giáp, +6 kháng phép | Ném đá to (r=65, 1800px/s), choáng 0.75s | Hóa đá: khiên lớn, +15% tốc chạy 2s, làm chậm 30% địch quanh mình (r=300) 1.75s | Động đất: choáng mọi địch quanh mình (r=375) 1.25s, ra đòn 0.15s |
| `atlas7` | Atlas-7 – Robot hộ vệ (machine) | Đòn thứ 4 choáng 0.5s | Móc kéo: kéo địch đầu tiên trúng | Lá chắn năng lượng phía trước chặn đạn 3s | Ép xung: lao 700px, hất tung địch trên đường 1s |
| `thietnguu` | Thiết Ngưu – Võ tăng (east) | Đồng minh trong 500px +10 giáp | Kim chung tráo: khiên + khiêu khích địch r=250 1s | Húc 350px, đẩy lùi | Sư tử hống: câm lặng r=400 1.5s |

### Đấu sĩ
| id | Tên | Nội tại | 1 | 2 | 3 |
|---|---|---|---|---|---|
| `aldric` | Aldric – Hiệp sĩ thánh (light) | Đòn thứ 3 +50% sát thương | Chém vòng cung (nón 100°, 250px) | Chĩa kiếm lướt 300px, gây sát thương mọi địch trên đường (rộng 90px) + khiên nhỏ | Phán xét: nhảy lên mục tiêu, sát thương + 25% máu đã mất của mục tiêu |
| `ragna` | Ragna – Thợ săn bộ lạc (wild) | Trúng cùng mục tiêu liên tiếp +8% sát thương/lần (tối đa 5) | Đâm giáo thẳng 450px | Xoay giáo, làm chậm 30% r=250 | Phóng lao 900px rồi lao tới chỗ giáo cắm |
| `kharzul` | Kharzul – Kiếm quỷ (abyss) | Càng ít máu đánh càng nhanh (tối đa +60% tốc đánh) | Chém hút máu 40% | Gầm: hồi máu theo số địch trong r=350 | Bất tử 3s (máu không xuống dưới 1) |

### Sát thủ
| id | Tên | Nội tại | 1 | 2 | 3 |
|---|---|---|---|---|---|
| `kage` | Kage – Ninja (east) | Đánh từ phía sau +20% | Phi tiêu thẳng 700px | Ẩn thân 2s (+15% tốc chạy) | Ám sát: dịch chuyển sau lưng mục tiêu (tầm 600), ×2 nếu mục tiêu < 30% máu |
| `vesk` | Vesk – Bóng ma (abyss) | Đứng trong bụi hồi 1% máu/giây | Vuốt bóng tối (nón ngắn) | Blink 400px; hạ gục tướng → hồi ngay | Màn đêm: vùng r=500 6s, địch trong vùng mất tầm nhìn, Vesk +30% tốc chạy |
| `ion` | Ion – Android sát thủ (machine) | Đánh thường gắn dấu, 3 dấu → sát thương phép thêm | Lưỡi laser xuyên mục tiêu 600px | Đặt bẫy vô hình, trói 1s (tối đa 2 bẫy) | Quá tải: đánh dấu, 3s sau nổ thêm 30% tổng sát thương đã gây |

### Pháp sư
| id | Tên | Nội tại | 1 | 2 | 3 |
|---|---|---|---|---|---|
| `pyra` | Pyra – Hỏa pháp sư (light) | Chiêu thiêu đốt 2% máu tối đa/giây trong 3s | Cầu lửa 800px, nổ r=120 | Tường lửa 400px, 4s | Thiên thạch: rơi sau 1s, r=250, sát thương rất lớn |
| `nguyetco` | Nguyệt Cơ – Băng pháp sư (east) | Làm chậm cộng dồn, 3 lần → đóng băng 1s | Băng tiễn làm chậm 25% | Vòng băng r=200, đóng băng sau 1s | Bão tuyết r=450, 4s, chậm 40% + sát thương liên tục |
| `morghul` | Mor'Ghul – Chiêu hồn sư (abyss) | Lính địch chết gần (r=500) → hồi 2% máu | Hút hồn: sát thương + hồi 50% | Gọi 2 xương binh 10s | Lời nguyền r=350, 5s sát thương theo thời gian; địch chết trong vùng → xương binh phe mình |

### Xạ thủ
| id | Tên | Nội tại | 1 | 2 | 3 |
|---|---|---|---|---|---|
| `elara` | Elara – Cung thủ elf (wild) | Trong rừng +15% tốc chạy | Mưa tên r=220 | Nhảy lùi 350px + 25% tốc chạy 2s | Tên rừng thiêng: bay 2500px, trói mục tiêu đầu tiên 1.5s |
| `rex` | Rex – Lính đánh thuê (machine) | Mỗi 5 phát → phát sau bắn chùm | Bắn chùm hình nón 450px | Lựu đạn đẩy lùi r=180 | Đạn siêu thanh: đứng yên ngắm 1s rồi bắn một viên xuyên tường, xuyên mọi địch, bay hết bản đồ |
| `lumen` | Lumen – Xạ thủ thánh quang (light) | Tầm đánh thường 480 (xạ thủ khác 550). Đánh thường hồi 2% máu cho đồng minh gần nhất (r=500) | Tia sáng xuyên 900px | Ấn thánh: +30% tốc đánh bản thân & đồng minh r=500, 4s | Phán quyết: tụ 1.5s, tia sáng 4000px |

Nguyên tắc cân bằng: mỗi hệ có 1 tướng dễ chơi, 1 tướng chuyên biệt, 1 tướng khó nhưng thưởng lớn.
Số liệu sát thương/hồi chiêu chi tiết nằm trong `shared/src/heroes/*.ts` (agent nội dung điền).

**Đồ phải ảnh hưởng rõ lên chiêu**: chiêu 1 có hệ số khoảng 75–115% AD hoặc 100–105% AP, ult đánh một lần khoảng 75–175%; chiêu sát thương theo nhịp thì cộng tổng các nhịp. Khi tăng hệ số AD thì hạ sát thương gốc tương ứng, để tướng chưa có đồ giữ nguyên sức mạnh. 12 tướng ăn AD, 3 pháp sư ăn AP.

## 7. Online

**Huấn luyện (1 đấu 1):** một mình trên bản đồ thường với một tướng địch để thử tướng. Mua đồ miễn phí ở mọi nơi, chọn cấp 1–10 cho cả hai, đổi tướng địch, cho địch đứng yên hoặc đánh như bot, bật/tắt lính.

- Server có thẩm quyền: Node.js + Colyseus, tick **20 Hz** (50ms).
- Client gửi input, server tính, gửi state. Client nội suy thực thể khác (trễ 100ms), đoán trước di chuyển của chính mình và đối chiếu lại.
- Sảnh → phòng 10 chỗ (5v5) → chọn tướng (không trùng trong đội, 30s) → trận. Bot lấp chỗ trống.
- Không trùng tướng trong một đội: bot trùng tướng với người chơi thì đổi sang tướng khác. Người chơi trùng nhau: người vào sau được xếp sang đội kia nếu được, không thì nhận tướng khác cùng hệ; trong phòng chờ không đổi được sang đội đã có người chơi cùng tướng.
- Bot chia đường theo người chơi: bot nhìn người chơi thật sự đang đi đường nào rồi lấp các đường còn lại trước, sau đó mới đi rừng, rồi đi kèm. Người chơi chưa chọn đường hoặc bỏ đường thì bot vẫn giữ đủ 3 đường. Đội có ít bot hơn số đường trống thì mới có thể trống.
- Giao tranh tổng: từ 3 tướng trở lên đánh nhau ở một chỗ thì bot cùng đội còn khỏe (máu ≥ 60%), đang rảnh, cách tối đa 2600px sẽ tới hỗ trợ; không tới nếu vẫn bị áp đảo quân số hoặc chỗ đánh nằm trong tầm trụ địch. Ma Vương xuất hiện: 3–4 bot từ cấp 6 tập trung rồi cùng đánh; thấy đội kia tới thì gọi thêm người.
- Menu có 3 cách chơi: **Chơi với bot** (phòng riêng, bot lấp đủ 5v5), **Chơi online** (phòng chung, không bot), **Chơi cùng bạn** (phòng riêng có mã).
- **Chơi cùng bạn:** người tạo phòng là chủ phòng và nhận mã 5 ký tự (chữ in hoa và số, bỏ các ký tự dễ nhầm 0/O, 1/I/L). Bạn bè nhập mã để vào. Ở phòng chờ:
  - Chủ phòng thêm hoặc bớt bot cho từng đội.
  - Mỗi người tự chuyển đội. Nếu đội kia đủ người thì không chuyển được; nếu đội kia đầy nhưng có bot, bot đó đổi chỗ với mình.
  - Chủ phòng bấm **Bắt đầu**. Có thể bật "bot lấp chỗ trống" để đủ 5v5.
  - Chủ phòng rời đi thì người còn lại kế tiếp làm chủ phòng.
  - Trận đã bắt đầu thì bạn bè vẫn vào được bằng mã và thay chỗ một bot.
- Mất kết nối: giữ chỗ 60s.
- Sương mù lọc ở server: client không nhận thực thể nằm ngoài tầm nhìn phe mình.
