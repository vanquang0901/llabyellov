# Vận động viên

Nhân vật 3D dựng hoàn toàn bằng code, không có file model hay file animation. Thư mục này lo ba việc: bộ xương, hình dáng (thân, mặt, tóc, đồng phục) và 87 động tác. Phần quyết định lúc nào diễn động tác nào nằm ở `../gameplay/` (`actor-motion.ts`, `athlete-view.ts`).

## Nhân vật được dựng thế nào

| Việc | Tệp |
| --- | --- |
| Ngoại hình và đồng phục dưới dạng dữ liệu, bảng màu, sửa dữ liệu hỏng | `look.ts` |
| Bộ xương gameplay và xương tóc | `skeleton.ts` |
| Tỉ lệ cơ thể của từng dáng người, hai mức chi tiết | `body-shape.ts` |
| Gom các bộ phận thành một lưới có trọng số xương | `skin-builder.ts`, `body-geometry.ts` |
| Đầu và nét mặt, tóc, đồng phục | `face.ts`, `hair.ts`, `outfit.ts` |
| Texture riêng của từng người: hai mặt áo, số áo, bảng màu | `athlete-atlas.ts` |
| Tóc đung đưa | `hair-spring.ts` |
| Ghép tất cả thành một vận động viên | `create-athlete.ts` |
| Nhân vật người chơi đã chọn, bảng chọn | `character-store.ts`, `character-panel.tsx` |

```ts
const assets = createAthleteAssets();
const athlete = createAthlete(assets, { look, kit, number: 10, fontFamily: "sans-serif" });
scene.add(athlete.root);
athlete.update(delta); // mỗi khung hình, sau khi tư thế đã chốt: tóc đung đưa
athlete.setDetail("far");
athlete.setShadow(false);
athlete.dispose();     // trả texture, chất liệu, bộ xương của riêng người này
assets.dispose();      // trả hình học dùng chung
```

- Mỗi người là **một `SkinnedMesh`** tên `Body`, vẽ bằng một draw call, với một texture 512 px.
- **Hình học dùng chung.** `createAthleteAssets()` dựng mỗi tổ hợp dáng người × kiểu tóc × mức chi tiết đúng một lần. Mười hai người cùng dáng và kiểu tóc chỉ tốn một lưới.
- **Màu nằm trong texture.** Lưới chỉ trỏ UV vào các ô màu của `athlete-atlas.ts`, nên đổi màu da, tóc, áo, quần, giày hay số áo là vẽ lại texture, không đụng tới hình học.
- **Hai mức chi tiết**: `near` và `far` (`QUALITY` trong `body-shape.ts`). Bản xa bỏ ngón tay rời (bốn ngón gộp thành một khối găng), đốm sáng nhỏ trong mắt, lông mi, lưỡi gà và miếng gót màu trên giày, hai vạch trên má giày gộp thành một mảng; mắt có vòng mống, lông mày, miệng, sọc quần, đệm gối và mảng tóc vẫn che kín như bản gần. Bộ xương và texture giữ nguyên.
- **Dáng người hoạt hình.** Đầu kể cả tóc cao gần một phần tư người (`HEAD` trong `face.ts`: tâm sọ, bề cao phần trên, bề cao tới cằm, nửa bề ngang, bề dày trước và sau). Khớp vai cố định nên đầu to lên nhờ tóc: sọ chỉ rộng 35 cm để bắp tay giơ thẳng không cắt vào tai, còn tóc phồng ngang phía trên tai, dồn lên đỉnh và ra sau gáy. Hai bên đỉnh đầu và chéo sau đầu tóc phải mỏng (`ARM_ROOM` trong `hair.ts`) vì tay đập và tay phát bóng lướt qua đó. Áo dài tới hông và cổ áo dừng dưới cằm (`JERSEY` trong `body-shape.ts`).
- **Vai hẹp, tay chân mập tròn.** Khớp vai cũng cố định, nên vai hẹp lại nhờ trục ống tay ở vai nằm thấp hơn khớp 3 cm (`SHOULDER_DROP` trong `body-geometry.ts`): buông tay thì bắp tay thu vào trong, bề ngang hai vai (41 cm dáng nam, 40 cm dáng nữ) hẹp hơn đầu kể cả tóc (43,5 và 41,8 cm); giơ tay thì bắp tay xa đầu hơn. Bắp tay là khối cứng xoay quanh khớp, gốc của nó chui vào mỏm vai bám xương đòn và góc vai của thân áo. Bắp tay dáng nam dày 9 cm, gần bằng cổ, thuôn đều xuống cổ tay 6,5 cm; đùi 15 cm, to gấp rưỡi bắp chân dưới. Bàn tay kiểu găng rộng 11 cm, chỉ dày thêm về phía mu: mặt lòng bàn tay và đường cẳng tay phải nằm đúng chỗ `getContactPoint` đặt bóng.
- **Mặt.** Mắt bầu dục to và sẫm, có vòng mống nâu (ô màu `iris`) và đốm sáng trắng; miệng cười nhỏ, rộng chừng 23 % bề ngang mặt; tai to ngang tầm mắt. Tai chỉ vểnh ra tới chỗ bắp tay giơ sát đầu còn lách qua được: bài "đầu to không vướng tay và bóng" đo ống tay ngay trên lưới và cho phép má hay tai (cùng màu da với tay) tựa vào bắp tay dưới 1 cm, còn tóc thì không quá 3 mm.
- **Đồng phục** (`outfit.ts`). Quần đùi hộp: mỗi ống quần là một ống liền từ cạp tới gấu nên hai bên hông là một đường thẳng, mỗi bên có hai sọc trắng hẹp nằm lùi vào trong mép quần, giữa hai ống là khối đũng; `shortsHem` trong `BODY_SHAPES` là cao độ gấu quần. Đệm gối to bản, tất có một vạch màu dưới cổ tất, giày thể thao mập đế sẫm dày, má giày có hai vạch màu.
- **Tóc đung đưa theo gia tốc.** `hair-spring.ts` cho ngọn tóc đi cùng đầu; chỉ khi đầu đổi vận tốc (bật chạy, hãm lại, bật nhảy, vung đầu) tóc mới lệch đi rồi lắng về dáng gốc. Chạy đều thì tóc đứng yên. Nhân vật bị dời chỗ tức thời thì tóc về thẳng dáng gốc, không văng.
- **Bộ xương gameplay không được đổi.** `REST`, `BONE_NAMES`, `ARM`, `LEG` trong `skeleton.ts` quyết định tầm với, chỗ chạm bóng và khung va chạm. Xương tóc (`HAIR_REST`) nằm ngoài `BONE_NAMES` nên clip, IK và luật chơi không biết tới chúng.

Trong game không ai gọi `createAthlete` trực tiếp. `../gameplay/athlete-view.ts` bọc nó thành một hình biết diễn động tác, còn `../gameplay/athlete-cast.ts` giữ cả dàn người của một cảnh: `cast.dress(danhSách)` chỉ dựng lại những người có ngoại hình, đồng phục hoặc số áo vừa đổi và huỷ hình cũ của họ. Sân thử và trận đấu đều dùng dàn này.

### Ngoại hình là dữ liệu

```ts
type Look = { body: "male" | "female"; hair: HairId; hairColor: string; skin: string; shoes: string };
type Kit = { jersey: string; shorts: string };
```

Màu luôn là `#rrggbb` chữ thường. `parseLook` và `parseKit` sửa dữ liệu lạ thành dữ liệu hợp lệ và không bao giờ ném lỗi; bản lưu trong trình duyệt đi qua hai hàm này. Tin nhắn đội hình khi đấu qua mạng (`../match/net/messages.ts`) nghiêm hơn: tin nào mà hai hàm này phải sửa (ngoài việc đổi chữ hoa thành chữ thường) thì bị từ chối.

- `randomLook(random, body)` tạo ngoại hình cho cầu thủ máy. Cùng dãy số ngẫu nhiên thì ra cùng một người. Màu tóc bốc theo `odds` trong `HAIR_COLORS` (mặc định 1): các màu tự nhiên chiếm phần lớn, tóc bạch kim hiếm gặp. Khi xếp đội (`match/lineup.ts`), màu có `odds` dưới 0,5 chỉ một cầu thủ máy mỗi đội được mang; người sau trùng màu thì rút lại màu tóc.
- `getContrastingKit(kit, other)` trả lại chính `kit`, hoặc bộ đầu tiên trong `KIT_COLORS` đủ khác màu áo đối thủ. Nhờ vậy hai đội không bao giờ mặc giống nhau.

### Nhân vật của người chơi

`character-store.ts` nhớ nhân vật trong trình duyệt (khoá `llabyellov:character:v1`): ngoại hình, màu áo và quần của đội mình, số áo từ 1 tới 99. Dữ liệu hỏng thì phần sai quay về mặc định, phần đúng được giữ. `CharacterPanel` là bảng chọn, đặt trong tab "Nhân vật" của sân thử và mục "Người chơi" của màn hình thiết lập trận; mỗi thay đổi được lưu ngay và hiện ngay trên nhân vật 3D.

Trong trận, cả đội cùng dáng nam hoặc nữ với người chơi và mặc bộ người chơi chọn. Cầu thủ máy nhận ngoại hình suy ra từ số áo và chỉ số của họ (`getBotLook` trong `../match/lineup.ts`), nên cùng một đội hình luôn ra cùng những gương mặt. Đồng đội máy trùng số áo với người chơi thì đổi sang số khác. Trên bảng điểm, chấm màu cạnh tên mỗi đội là màu áo đội đó đang mặc trên sân (`getWornKits` trong `../match/create-match.ts`), có viền sáng để áo đen vẫn thấy.

Ở sân thử, `../playground/identities.ts` cho mọi người cùng dáng với người chơi; đồng đội mặc bộ của người chơi, đối thủ mặc bộ khác màu. Năm đồng đội lần lượt nhận các kiểu tóc của dáng đó, còn màu tóc, màu da, giày thì bốc bằng `randomLook` từ một hạt giống cố định, bốc lại nếu trùng cả kiểu tóc, màu tóc lẫn màu da với người đứng trước.

## Thêm lựa chọn

**Thêm một màu** (tóc, da, giày, quần): thêm một dòng vào `HAIR_COLORS`, `SKIN_TONES`, `SHOE_COLORS` hoặc `SHORTS_COLORS` trong `look.ts`. Bảng chọn, cầu thủ máy và bài kiểm thử tự nhận. Màu tóc nhận thêm `odds` nếu muốn cầu thủ máy ít hay nhiều người có màu đó; người chơi vẫn chọn được mọi màu.

**Thêm một màu áo**: thêm một dòng vào `KIT_COLORS`. `color` là màu áo hiện trong bảng chọn; `kit` là cả bộ áo quần mà đội kia mặc khi phải đổi màu cho khỏi lẫn. Thứ tự trong bảng là thứ tự ưu tiên khi đổi.

**Thêm một kiểu tóc** cần hai chỗ:

1. `look.ts`: thêm mã vào `HairId` và một dòng `{ id, label }` vào `HAIR_STYLES` của dáng người dùng kiểu đó.
2. `hair.ts`: thêm một mục vào `HAIR` với hàm `build` dựng tóc từ các khối có sẵn (`addCap` lớp tóc nền, `addLocks` lọn hình lá bám sọ, `addCrests` chỏm dựng trên đỉnh, `addBangs` tóc mái, `addSideStrands` lọn mai, `addTail` đuôi ngựa) và `moves`, danh sách xương tóc mà kiểu này cho đung đưa. Để trống `moves` thì tóc đứng yên. Bài kiểm thử "đầu to không vướng tay và bóng" soát kiểu mới với các động tác tay lướt sát đầu; tóc nhô vào đường tay thì bài này báo.

**Thêm một nhân vật** (một dáng người mới):

1. `look.ts`: thêm mã vào `BodyType`, nhãn vào `BODY_LABELS`, danh sách kiểu tóc vào `HAIR_STYLES`, ngoại hình mặc định vào `DEFAULT_LOOKS`.
2. `body-shape.ts`: thêm tỉ lệ cơ thể vào `BODY_SHAPES`.

TypeScript báo lỗi nếu thiếu chỗ nào. Bảng chọn, bản lưu và tin nhắn qua mạng tự nhận dáng mới. Dáng mới vẫn dùng chung bộ xương, nên mọi động tác chạy được ngay.

**Thêm một món đồ** (ví dụ băng tay): viết một hàm `add…` trong `outfit.ts` rồi gọi trong `addOutfit`. Cần màu riêng thì thêm tên ô vào `SWATCHES` và màu của nó vào `getPalette` trong `athlete-atlas.ts`.

Đấu qua mạng: máy chạy bản cũ không biết kiểu tóc hay dáng người mới sẽ từ chối đội hình có chúng. Thêm kiểu tóc hoặc dáng người thì tăng `PROTOCOL` trong `../match/net/messages.ts` để hai máy khác bản không vào chung phòng.

## Động tác

### Từ dữ liệu tới màn hình

```
clips/*.ts ──> solve-pose.ts ──> bake-clip.ts ──> gameplay/clip-library.ts
(tư thế mốc)   (IK ra góc khớp)  (AnimationClip)   (nhớ lại kết quả)
                                                          │
            gameplay/actor-motion.ts ─────────────────────┤
            (lúc này diễn clip nào, trọng số bao nhiêu)    ▼
                                              gameplay/athlete-view.ts
                                              (trộn, chuyển tiếp, các lớp phụ)
```

- **Clip là dữ liệu.** Mỗi clip (`ClipDef` trong `clip-types.ts`) gồm các tư thế mốc theo thời gian. Tác giả chỉ đặt chậu, thân, bàn tay và bàn chân (`pose.ts`); góc khuỷu và gối do IK trong `solve-pose.ts` tính ra. Clip không đặt `elbow` thì khuỷu chĩa xuống và ra sau khi tay thấp, ra trước và ra ngoài khi tay giơ cao, lên trên và ra sau khi tay vung ra sau lưng. Kèm theo là quãng đi (`travel`), góc xoay (`turn`), cú nhảy (`jumps`), lúc và bộ phận chạm bóng (`ball.contact`), hướng bóng đi (`ball.shot`).
- **`CLIPS`** là 87 động tác theo tài liệu (`A01`–`E14`). **`HELPER_CLIPS`** là 11 clip phụ trợ không hiện trên danh sách: chạy nước rút, chạy chéo, bước ngang sang phải, đổi chân xoay người, đứng dậy từ tư thế ngồi và ba hướng xoay vòng đội hình.
- **`ActorMotion`** không biết three.js. Mỗi nhịp vật lý nó cho ra chỗ đứng và danh sách clip kèm trọng số: dáng đi trộn theo vận tốc, chuỗi động tác của một đòn, động tác lặp, động tác cảm xúc.
- **`createAthleteView`** trộn các clip đó bằng `AnimationMixer` rồi thêm các lớp: chuyển tiếp theo quán tính khi đổi động tác, tư thế lấy lực, vung mạnh nhẹ theo lực, cầm bóng, thở và ngả người theo gia tốc, giật mình, đưa mắt theo bóng. Nó cũng cập nhật khung va chạm của thân, đầu và tay chân; khung của đầu lấy theo hộp sọ đang vẽ (`HEAD` trong `face.ts`). Cú giật mình chỉ để nhìn, không bao giờ lọt vào tư thế dùng cho luật chơi. Giới hạn quay đầu, nhịp riêng của từng người và cách dáng chạy giữ đà xem [gameplay/README.md](../gameplay/README.md).

### Thêm một động tác

1. Viết một `ClipDef` trong file nhóm của nó ở `clips/` (ví dụ `attack.ts`). Mã `id` không được trùng.
2. Clip thuộc 87 mã thì thêm vào mảng nhóm đó, danh sách ở sân thử tự có nó; sửa số 87 trong `clips.test.ts`. Clip phụ trợ thì thêm vào `HELPER_CLIPS` trong `clips/index.ts` và vào danh sách mã trong `clips.test.ts`.
3. Chạy `npx vitest run src/features/player`. `clips.test.ts` kiểm tra mọi clip: tay chân với tới đích mà không bị kéo giãn, không khớp nào lún xuống sàn, chuyển động liên tục, khớp tay không quay nhanh hơn 38 rad/s giữa hai khung hình 60 Hz, điểm chạm bóng nằm trong clip, clip nối tiếp khớp tư thế. Khớp tay vượt mức đó là tay đang đi qua một điểm kỳ dị của IK: lòng bàn tay (`palm`) gần song song cẳng tay, hoặc cổ tay lướt sát khớp vai. Thêm một tư thế mốc dẫn tay vòng qua chỗ đó, hoặc đổi hướng `palm`.
4. Clip mới chưa có dòng trong `clips.contract.json`, nên bài kiểm thử hợp đồng chưa canh nó. Ghi nó vào bằng lệnh ở mục dưới, rồi xem diff của file JSON: chỉ được có thêm clip mới, không dòng cũ nào đổi.

Muốn clip thành một đòn đánh thì thêm một dòng vào `SKILLS` trong `../gameplay/skills.ts`, xem [gameplay/README.md](../gameplay/README.md).

### Bài kiểm thử hợp đồng

Lối chơi dựa vào vài con số của mỗi clip: dài bao lâu, lúc nào chạm bóng và tâm bóng ở đâu lúc đó, chỗ cầm bóng, người đi được bao xa, nhảy lúc nào, hướng thân ở cuối clip. `clips.contract.json` ghi lại các con số ấy cho mọi clip, và `clips.contract.test.ts` so clip hiện tại với bảng đó.

Sửa dáng người cho đẹp hơn thì thoải mái, miễn bài này còn xanh. Bài này đỏ nghĩa là tầm với, nhịp bấm hoặc đường bóng đã đổi. Khi cố ý đổi:

```bash
UPDATE_CLIP_CONTRACT=1 npx vitest run src/features/player/clips.contract.test.ts
```

rồi chạy lại các bài kiểm thử lối chơi (`src/features/playground`, `src/features/match`).

### Cảm xúc

Có hai loại, đều chỉ để nhìn và không ảnh hưởng tới bóng hay luật.

**Động tác cảm xúc toàn thân** là clip có sẵn, gọi bằng `motion.react(kind, now)`:

| `kind` | Clip | Khi nào (trong trận) |
| --- | --- | --- |
| `celebrate` | `A16` hoặc `E08` | Đội vừa thắng điểm |
| `victory` | `E12` hoặc `A16` | Đội thắng trận |
| `disappointed` | `A17` hoặc `E13` | Đội vừa thua điểm hoặc thua trận |

Mỗi người chọn một trong hai clip theo chỗ đang đứng, để cả đội không diễn giống hệt nhau. `react` bỏ qua người đang bận, đang đi hoặc đang lấy lực. Động tác cảm xúc không tính là bận: lệnh đi, lấy lực, ra đòn hay chuỗi động tác mới đều cắt ngang nó, với một chuyển tiếp dài ít nhất `REACTION_FADE` để người đang mừng giữa không trung không bị giật xuống sàn.

`MatchWorld` (`../match/match-world.ts`) ra lệnh sau mỗi điểm: từng người bắt đầu lệch nhau một chút (`CHEER`), ai còn bận quá lâu thì thôi. Người chơi đang bấm phím di chuyển, đang lấy lực hay đang giữ phím đòn thì không bị ép diễn. Hết pha báo điểm, lúc cả đội đi về đội hình, mọi động tác cảm xúc bị cắt, nên đồng hồ trận, giờ phát bóng và lúc về đội hình không đổi so với khi không có cảm xúc. Đấu qua mạng thì mỗi máy tự cho cả hai đội diễn từ phán quyết điểm; không có tin nhắn nào chở động tác cảm xúc.

**Giật mình** là một lớp cộng thêm trong `athlete-view.ts`, gọi bằng `view.flinch(kind, from)` và dài 0,34 giây:

| `kind` | Khi nào |
| --- | --- |
| `receive` | Đỡ hoặc lao cứu một quả bóng tới với tốc độ từ 11 m/s |
| `block` | Chắn một quả bóng tới với tốc độ từ 11 m/s |
| `body` | Bóng nhanh từ 4,5 m/s đập vào người ngoài một cú đánh có chủ đích; người đứng gần chỗ bóng trúng nhất (trong 1,3 m) là người giật |

Các ngưỡng nằm trong `../gameplay/athlete-cast.ts` (`HARD_HIT_SPEED`, `BODY_HIT_SPEED`, `BODY_REACH`), hình dạng cú giật trong `FLINCH` và `FLINCH_PITCH` của `athlete-view.ts`.

**Thêm một cảm xúc toàn thân:** thêm tên vào kiểu `Reaction` và một dòng vào `REACTIONS` trong `../gameplay/actor-motion.ts` với mã các clip muốn dùng, rồi gọi `motion.react` ở nơi quyết định (trong trận là `startCheers` của `MatchWorld`). **Thêm một kiểu giật mình:** thêm tên vào `FlinchKind` và góc gập từng khớp vào `FLINCH_PITCH`; muốn một loại cú chạm bóng gây ra nó thì thêm vào `HIT_FLINCH` trong `athlete-cast.ts`.

## Kiểm thử

| Bài kiểm thử | Nội dung |
| --- | --- |
| `look.test.ts` | Bảng màu hợp lệ, sửa dữ liệu hỏng, ngoại hình ngẫu nhiên lặp lại được, hai đội luôn khác màu |
| `create-athlete.test.ts` | Một draw call, hình học dùng chung, texture, mức chi tiết, giải phóng tài nguyên, dáng người theo hình mẫu, đầu và tóc không vướng tay, bản xa che kín như bản gần, tóc đung đưa |
| `clips.test.ts`, `clips.contract.test.ts` | Mọi clip hợp lệ và giữ đúng các con số mà lối chơi dựa vào |
| `character-store.test.ts`, `character-panel.test.ts` | Bản lưu hỏng được sửa, bảng chọn có đủ nhóm, nhãn và ô số áo |
| `../gameplay/athlete-cast.test.ts` | Đổi ngoại hình chỉ dựng lại đúng người, không sót tài nguyên, theo cài đặt đồ hoạ, giật mình |
| `../gameplay/athlete-view.test.ts`, `../gameplay/actor-motion.test.ts` | Trộn động tác, chuyển tiếp, chân không trượt, cảm xúc |
| `../match/lineup.test.ts`, `../match/net/messages.test.ts` | Ngoại hình của đội, số áo trùng, tin nhắn đội hình |
