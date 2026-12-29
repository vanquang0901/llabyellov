# Hiệu ứng hình ảnh (VFX)

Bụi, vệt, chớp, rung camera và phần ăn mừng trong sân. Hệ thống này **chỉ đọc**: nhận sự kiện của luật chơi, đọc xương và bóng mỗi khung hình rồi vẽ. Nó không đổi vị trí bóng, nhân vật, thời gian hay điểm số.

## Dự án đang dùng gì

| Mục | Thực tế | Ảnh hưởng tới hiệu ứng |
| --- | --- | --- |
| Nền tảng | Web: Next.js 16, React 19, TypeScript | Không có Niagara hay VFX Graph, mọi kho hạt tự viết |
| Vẽ hình | three.js 0.188 (WebGL), `NeutralToneMapping`, không có thư viện hậu kỳ | Không có bloom; shader phải tự gọi tone mapping |
| Động tác | Clip viết bằng mã, giải ra vị trí khớp mỗi khung hình | Bước chân, nhảy, lao người được suy ra từ xương, không cần đánh dấu trong clip |
| Vật lý bóng | Tự viết, bước cố định 1/240 giây | Điểm và tốc độ va chạm lấy đúng từ bước vật lý |
| Tài nguyên | Không có ảnh hay mô hình cho hiệu ứng | Ảnh hạt dựng bằng số trong `sprites.ts` |

## Kiến trúc

```
luật chơi ──hit / ballContact / feedback──┐
xương, bóng, camera ──update(frame)───────┤
                                          ▼
                                    create-vfx.ts ──► camera đọc `shake`
             ┌───────────────┬────────────┴───┬─────────────────┐
     contact-effects    actor-effects     ball-trails    feedback-effects
             └───────────────┴──────┬─────────┴─────────────────┘
                              effect-pools.ts   (mức chất lượng, khoảng cách, trần số hạt)
```

| Tệp | Việc |
| --- | --- |
| `create-vfx.ts` | Cửa vào duy nhất: nhận sự kiện, công tắc, đổi mức chất lượng |
| `events.ts` | Hợp đồng dữ liệu với luật chơi |
| `vfx-config.ts` | Mọi con số, bảng màu, các mức chất lượng |
| `effect-pools.ts` | Các kho dùng chung; nơi duy nhất tính số hạt theo mức và khoảng cách |
| `detail-meter.ts` | Khoảng cách tới camera → phần số hạt được phát |
| `contact-effects.ts` | Tay chạm bóng; bóng chạm sàn, lưới, vật cản |
| `actor-effects.ts` | Bụi chân, nhảy, lao người, vệt tay, vòng báo trước cú đập |
| `motion-sensor.ts` | Đọc xương, phát ra bước chân, phanh, nhảy, tiếp đất, lao, chạm sàn, trượt |
| `ball-trails.ts` | Vệt bóng, nét xoáy, luồng khí bóng float |
| `feedback-effects.ts` | Ba bậc ăn mừng |
| `particles.ts`, `pulse-pool.ts`, `quad-pool.ts` | Kho hạt và kho nhịp chớp, cấp phát một lần |
| `floor-marks.ts`, `impact-flash.ts`, `spin-arcs.ts`, `sprites.ts` | Hình vẽ của từng loại |
| `trail.ts`, `ribbon.ts` | Dải vệt nhiều sợi bám theo một điểm |
| `ball-clearance.ts` | Làm mờ mọi thứ ở chỗ che bóng |
| `camera-shake.ts` | Rung camera theo thời gian thật |
| `blob-shadows.ts` | Bóng tròn dưới chân người và dưới bóng, thay bóng đổ thật khi cài đặt đồ hoạ tắt nó |
| `test-rally.ts` | Sân tập giả dùng chung cho các bài kiểm tra |

## Tên sự kiện trong đề bài và trong mã

Sự kiện cơ thể do `motion-sensor.ts` tự nhận ra từ xương, luật chơi không phải gọi.

| Đề bài | Trong mã |
| --- | --- |
| OnFootstep | `footstep`, có thêm hướng, tốc độ và phần lệch hông |
| OnJumpTakeoff, OnLanding | `takeoff`, `land` (kèm tốc độ thẳng đứng) |
| OnDiveStart | `dive` |
| OnBodyGroundContact, OnSliding | `bodyImpact`, `slide` |
| Dừng gấp, đổi hướng | `stop` |
| OnSpikeContact, OnBallSpike | `vfx.hit({ kind: "spike" })` |
| OnBlockContact | `vfx.hit({ kind: "block" })` |
| OnBallServe | `vfx.hit({ kind: "serve" })` |
| OnBallHit | `vfx.hit(...)` với các `kind` còn lại |
| OnBallBounce | `vfx.ballContact({ surface: "floor" })` |
| OnBallNetCollision | `vfx.ballContact({ surface: "net" })` |
| OnBallPlayerCollision | `vfx.ballContact({ surface: "player" })` |
| OnBallOutOfBounds | `inBounds: false` trong `ballContact`; không có hiệu ứng riêng |
| OnBallSpinChanged | Không có sự kiện: `frame.ball.spin` được đọc mỗi khung hình |
| OnPerfectReceive, OnSuccessfulBlock, OnAce, OnPointScored, OnMatchVictory | `vfx.feedback({ id })` với `perfectReceive`, `successfulBlock`, `ace`, `pointScored`, `matchVictory` |

`feedback` còn có `perfectServe`, `powerfulSpike`, `divingSave`, `matchPoint`.

## Chỉnh cấu hình

Tất cả nằm trong `VFX_CONFIG` của `vfx-config.ts`. Khoảng `[a, b]` là giá trị ở mức nhẹ nhất và mạnh nhất.

| Nhóm trong đề bài | Chỗ chỉnh |
| --- | --- |
| BallTrailConfig | `ballTrail`: `speed` (Min/MaxSpeed), `length` (Min/MaxTrailLength), `lifetime`, `width`, `opacity`, `strands` |
| ImpactConfig | `hitFlash`, `softHit`, `block`, `floorHit`, `netHit`. Trong đó `count` là ParticleCount; `dust`/`grain` có `life`, `size`, `radius` + `outward` (SpreadRadius); `strength` là ImpactIntensity; `flash.life`, `ring.life` là EffectDuration |
| CharacterVFXConfig | `character`: `footstep`, `jump`, `landing`, `dive`, `spike`. 0 là tắt, 1 là mặc định |
| GlobalVFXConfig | `global`: `quality`, `isEnabled`, `hasShake`, `hasTrails`, `maxActiveParticles`, `distance` |
| Màu | `PALETTE`: trắng là chạm và bụi, xanh nhạt là chuyển động, cam là cú uy lực, vàng là hoàn hảo, xanh dương là phòng thủ. Cam và vàng chìm vào sàn cam: chỉ dùng trên không, hình vẽ trên sàn thì đặt `floorColor` |
| Bậc ăn mừng | `feedback.tiers` (thường, mạnh, hoàn hảo) và `feedback.moments` (khoảnh khắc nào thuộc bậc nào) |

Đổi khi đang chạy, chỉ cần ghi phần muốn đổi:

```ts
vfx.setQuality("ultra");
vfx.setShakeEnabled(false);
vfx.setTrailsEnabled(false);
vfx.configure({ character: { footstep: 0.5 }, global: { distance: { cull: 40 } } });
```

`setQuality` và `configure` dựng lại các kho nên hiệu ứng đang hiện sẽ mất; đừng gọi giữa pha bóng. Hai công tắc rung và vệt thì có tác dụng ngay.

`global.distance`: gần hơn `full` (20 m) thì đủ hạt, giảm dần tới `minDetail` (30 %) ở `cull` (55 m), xa hơn thì bỏ. Vệt bóng không bị cắt theo khoảng cách vì cần nó để theo dõi bóng.

## Mức chất lượng

| | Tắt | Thấp | Vừa | Cao (mặc định) | Rất cao |
| --- | --- | --- | --- | --- | --- |
| Số hạt | 0 | 35 % | 70 % | 100 % | 130 % |
| Vệt: số đốt / số sợi của vệt bóng | – | 8 / 1 | 14 / 1 | 24 / 3 | 40 / 5 |
| Chiều dài vệt | – | 60 % | 100 % | 100 % | 100 % |
| Nét xoáy, khí bóng float, vệt trượt sàn | – | – | có | có | có |
| Vệt nhoè chân | – | – | – | có | có |
| Bụi mỏng sau va chạm mạnh, lấy bớt từ bụi chính | – | – | – | – | có |
| Rung camera | – | 35 % | 80 % | 100 % | 100 % |

Độ phân giải không còn đi theo mức hiệu ứng: nó thuộc cài đặt đồ hoạ (`gameplay/graphics-settings.ts`). `createVfx` tự nghe cài đặt đó:

- Mức thật sự dùng là mức nhẹ hơn giữa `setQuality` của người chơi và `profile.effects` của mức đồ hoạ (`limitQuality`). Đồ hoạ "Thấp" giữ hiệu ứng ở mức thấp, "Vừa" ở mức vừa, "Cao" không giới hạn. Kho chỉ dựng lại khi mức thật sự dùng đổi.
- Khi mức đồ hoạ tắt bóng đổ (`profile.shadowMapSize === 0`), `blob-shadows.ts` vẽ một bóng tròn mờ dưới mỗi người và dưới quả bóng, tất cả trong một lệnh vẽ, kể cả khi hiệu ứng đang tắt. Vật càng cao thì bóng càng nhạt, càng to và càng lệch theo hướng đèn chính.

## Thêm một hiệu ứng

1. Thêm nhóm số vào kiểu `VfxConfig` và vào `VFX_CONFIG`. Màu lấy từ `PALETTE`.
2. Phát từ nhóm phù hợp (`contact-effects`, `actor-effects`, `ball-trails` hoặc `feedback-effects`) qua `pools`: `puff` cho bụi kèm vết sàn, `emitDust`, `emitGrain`, `addRing`, `addFlash`... Mức chất lượng, khoảng cách và trần số hạt được tính sẵn.
3. Hiệu ứng nền, lặp liên tục thì đặt `isMinor: true` để nhường chỗ cho va chạm khi kho đã đầy 60 %.
4. `ParticleStyle` phải là object cố định, đừng tạo mới mỗi lần phát: phần lẻ của số hạt được nhớ theo object.
5. Thêm bài kiểm tra bằng `createRally()` trong `test-rally.ts`: đúng chỗ, đúng lúc, tự tắt.

Thêm khoảnh khắc ăn mừng: thêm `id` vào `FeedbackId`, một dòng trong `feedback.moments` (màu cam hoặc vàng thì kèm `floorColor`), và nhãn trong `gameplay/hud/captions.tsx`.

## Gắn vào một cảnh khác

```ts
const vfx = createVfx();
scene.add(vfx.group);

world.onHit = vfx.hit;               // tay chạm bóng
world.onContact = vfx.ballContact;   // bóng chạm sàn, lưới, vật cản
vfx.feedback({ id: "ace", intensity: 1, point });

// Mỗi khung hình, sau khi đặt xương và bóng, ngay trước khi vẽ. Dùng lại cùng một `frame`.
frame.delta = isPaused ? 0 : seconds * playbackRate;
frame.realDelta = seconds;
frame.focus = controlledActorIndex;  // -1 khi không điều khiển ai
vfx.update(frame);
// Cộng `vfx.shake` vào camera lúc vẽ rồi trả lại.
```

- Tăng `ball.flight` mỗi khi bóng đổi đường bay, tăng `actor.teleports` khi dời chỗ nhân vật, nếu không vệt và bụi sẽ kéo ngang sân.
- `vfx.clear()` khi bắt đầu bài mới, `vfx.dispose()` khi rời cảnh.
- Ví dụ đầy đủ: `playground/create-playground.ts`.

## Kết quả đo

`npx vitest run src/features/vfx src/features/playground` phải đạt hết.

Pha bóng giả 5 phút, 12 người chạy clip liên tục, 1,5 cú chạm mỗi giây (dày hơn trận thật), Apple M4, Node 24. Thời gian là phần CPU của `vfx.update`, không gồm GPU, trung vị của 5 lượt đo lúc máy còn chạy việc khác.

| Mức | Hạt cùng lúc, nhiều nhất | Trung bình | CPU mỗi khung | p99 | Lệnh vẽ nhiều nhất |
| --- | --- | --- | --- | --- | --- |
| Thấp | 93 | 53 | 0,032 ms | 0,14 ms | 9 |
| Vừa | 181 | 108 | 0,040 ms | 0,19 ms | 11 |
| Cao | 251 | 154 | 0,051 ms | 0,23 ms | 11 |
| Rất cao | 332 | 197 | 0,057 ms | 0,25 ms | 11 |

- Lễ chiến thắng nhiều nhất 359 tờ giấy ở mức cao, 467 ở mức rất cao, trong kho 480 chỗ nên không tờ nào biến mất giữa chừng. Trần `maxActiveParticles` là 1000, bằng tổng sức chứa ba kho bụi, vụn và giấy.
- Số bụi mỗi cú ở mức cao và rất cao: bóng nảy 22 m/s 12 và 15, giậm nhảy đập bóng 8–9 và 10–11, tiếp đất 14–15 và 18–19.
- Số hạt phút thứ năm không cao hơn bốn phút đầu, bộ nhớ đệm không cấp phát lại, tối đa 12 cảm biến.
- Vệt bóng thường: 0,34 m ở 8 m/s, 0,70 m ở 16 m/s, 1,06 m từ 24 m/s; cú uy lực tới 1,2 m.
- Rung camera: đập 0,08–0,13 giây, chắn và tiếp đất 0,05–0,1 giây. Khung hình đầu tiên luôn là đỉnh, nên từ 24 tới 240 khung hình/giây đều lệch như nhau: nhiều nhất 16 mm mỗi trục với một cú, 25 mm khi nhiều cú cộng dồn.
- Vệt bóng nhìn từ sau lưng: cú phát nhảy còn thấy trong ít nhất 25 khung hình đầu ở mức cao và rất cao. Mức thấp và vừa chỉ có sợi giữa, bị chính quả bóng che gần hết.
- Trên `/playground` với một người, canvas 1296×1920, màn hình 120 Hz: mọi mức giữ 120 khung hình/giây (chạm trần màn hình). Một lượt đo đầu tiên tụt còn 72 ở mức cao và 36 ở mức rất cao, 20 lượt sau không lặp lại được và chưa rõ nguyên nhân. Chưa đo khung hình với 12 người trên trình duyệt hay trên máy yếu.

## Chỗ cố ý làm khác đề bài

- **Vệt bóng tồn tại ngắn hơn 0,08 giây.** Ở 24 m/s, 0,08 giây đã là 1,9 m, vượt trần 1,2 m. Trần chiều dài được ưu tiên nên vệt chỉ dài bằng khoảng 0,045 giây bay. `lifetime` là trần thời gian, có tác dụng khi bóng bị cản chậm lại.
- **Vệt bóng có sợi phụ** chạy sát ngoài mép bóng ở mức cao trở lên. Mỗi sợi vẫn không rộng quá 0,045 m; chỉ một sợi như ở mức thấp thì từ camera sau lưng gần như không thấy.
- **Vệt cú uy lực chỉ cam ở hai sợi bên.** Sợi giữa giữ màu xanh nhạt, vì vệt cam chìm vào sàn đúng lúc bóng sắp chạm sàn. Mức thấp và vừa không có sợi bên nên vệt không đổi màu.
- **Kích thước hạt là lúc sinh ra**, sau đó hạt nở thêm khi tan. Từng hạt lệch 0,75–1,25 lần kích thước và 0,7–1,3 lần thời gian sống, nên cá biệt có hạt bụi chân sống 0,39 giây.
- **Mức thấp và vừa có ít hạt hơn khoảng gợi ý.** Các khoảng đó áp dụng cho mức cao và rất cao. Lớp bụi mỏng của mức rất cao được tính chung vào các khoảng đó, nhưng hạt của nó to và sống lâu hơn gợi ý (0,45 m, 0,5 giây): đó là nét riêng thấy được của mức này.
- **Không làm méo không khí.** Muốn méo hình phải vẽ cả cảnh ra một ảnh trung gian rồi đọc lại ở mỗi khung hình, quá đắt cho vài khung hình quanh cú đập. Vòng lan và chùm tia thay cho nó.
- **Không có hậu kỳ ở mức rất cao**, vì dự án không có thư viện hậu kỳ. Khác biệt với mức cao nằm ở lớp bụi mỏng và vệt bóng 5 sợi.
- **Hạt tính bằng CPU.** Chỉ vài trăm hạt, tốn chưa tới 0,1 ms; chuyển sang GPU không được lợi gì.
- **Chớp dùng cách trộn thường thay vì cộng sáng.** Vàng cộng lên nền xanh thành trắng, mất nghĩa của màu.
- **Đỡ bóng hoàn hảo có hai màu**: vòng ở chỗ chạm màu xanh vì là phòng thủ, phần ăn mừng màu vàng vì hoàn hảo.
- **Vòng lan và dải sáng trên sàn màu trắng** ở mọi khoảnh khắc cam và vàng. Màu của khoảnh khắc nằm ở chùm tia và vòng mảnh trên không.
- **Các khoảnh khắc bậc hoàn hảo mở đầu giống nhau**: chùm tia vàng, rồi tới vòng mảnh khi chùm tia đã tắt. Phân biệt chúng là việc của lời báo, màu vòng ở chỗ chạm, dải sáng và giấy.
- **Ghi điểm chỉ ở bậc thường** vì điểm nào cũng có. Dải sáng dành cho ace, điểm quyết định và chiến thắng; giấy chỉ cho ace và chiến thắng. Giấy dùng thêm màu của quả bóng.
- **Chỉ cú tiếp đất của người đang điều khiển mới rung camera**, nếu không 12 người nhảy sẽ rung liên tục.
- **Nét xoáy chỉ đọc được khi bóng ở gần.** Từ góc toàn sân nó nhỏ hơn một điểm ảnh; lúc đó hướng xoáy thấy qua các múi bóng đang quay.
- **Trần số hạt đặt bằng sức chứa của kho**, không đếm lúc đang chơi: kho đầy thì hạt mới lần lượt ghi đè hạt cũ, riêng hiệu ứng nền phải nhường.
