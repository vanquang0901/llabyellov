# Volleyball

Next.js 16.5 (App Router, `src/`), pnpm, Supabase, deploy trên Vercel.

## Chạy local

Cần Node 24 và pnpm 12.

```bash
pnpm install
cp .env.example .env.local   # điền URL và publishable key của Supabase
pnpm dev
```

Người chơi tự đăng ký bằng email ở `/register`. Tài khoản, cấp độ và điểm kinh nghiệm cần database đã chạy migration, xem mục [Tài khoản và cấp độ](#tài-khoản-và-cấp-độ).

| Lệnh | Tác dụng |
| --- | --- |
| `pnpm lint` / `pnpm typecheck` / `pnpm test` / `pnpm build` | Kiểm tra trước khi push |
| `pnpm db:start` / `pnpm db:stop` | Bật/tắt Supabase local (cần Docker) |
| `pnpm supabase migration new <tên>` | Tạo migration trong `supabase/migrations` |
| `pnpm db:types` | Sinh lại `database.types.ts` từ database local |

## Cấu trúc

```
src/
  proxy.ts              Refresh session, chuyển hướng public/private
  config/routes.ts      Danh sách trang public và nhánh private
  config/site.ts        Tên, mô tả, domain dùng cho SEO
  app/(public)/         Trang chủ, /login, /register
  app/(private)/        Trang cần đăng nhập: /dashboard là hồ sơ người chơi
  app/auth/confirm/     Nơi đường dẫn trong thư xác nhận email quay về
  app/apis/             API, prefix /apis
  features/arena/       Nhà thi đấu 3D (three.js), xem tại /arena
  features/ball/        Quả bóng: thông số, mô phỏng vật lý, model
  features/player/      Vận động viên: bộ xương, nhân vật nam và nữ, 87 động tác, chọn nhân vật
  features/gameplay/    Hệ điều khiển: phím, chuột, ngắm, lực, kỹ năng, chỉ số, HUD
  features/audio/       Âm thanh tạo bằng Web Audio, không cần file
  features/playground/  Sân thử động tác và bóng, xem tại /playground
  features/match/       Trận đấu: luật, máy xếp đội và đánh, đấu qua mạng, xem tại /match
  features/progress/    Cấp độ và điểm kinh nghiệm theo tài khoản
  features/vfx/         Hiệu ứng: bụi, vệt bóng, chớp chạm bóng, rung camera
  lib/api/              publicRoute, privateRoute, ok, ApiError
  lib/auth/             requireUser, signIn, signUp, signOut
  lib/supabase/         Supabase client cho browser, server, proxy
```

### Nhà thi đấu 3D

`createArena()` trong `features/arena/create-arena.ts` trả về một `Group` dựng hoàn toàn bằng code, không cần file model. Nó không phụ thuộc React nên thêm được vào scene bất kỳ của game:

```ts
const arena = createArena({ fontFamily: "sans-serif" });
scene.add(arena.root);
arena.setNetHeight("women"); // 2,24 m
arena.root.getObjectByName("Net_System");
```

Đơn vị là mét, gốc toạ độ ở giữa sân, X dọc sân, Z ngang sân. Kích thước nằm trong `dimensions.ts`, vật liệu trong `materials.ts`, mỗi nhóm asset là một file trong `assets/`: `Arena_Structure`, `Volleyball_Court`, `Concrete_Bleachers`, `Net_System`, `Referee_Stand`, `Scoreboard`, `Arena_Lighting`, `Arena_Props`.

### Sân thử động tác

`/playground` có một nhân vật và một quả bóng để thử 87 động tác (`A01`–`E14`) và 13 bài thử bóng. Khi có bóng, máy tự tính đường bóng tới sao cho bóng gặp tay đúng thời điểm chạm.

Tab "Chơi" có các nút gọi bóng, cũng bấm được bằng phím `1`–`5`: đối thủ phát, đối thủ đập, đối thủ đưa bóng bổng, đồng đội chuyền, lấy bóng để phát. Tab "Nhân vật" chọn nhân vật (nam hoặc nữ, kiểu tóc, màu tóc, màu da, màu áo, quần, giày, số áo), đổi vai và chỉnh tám chỉ số. Chỉ số của người chơi có giới hạn chung: tổng không quá 520 điểm và không chỉ số nào cao hơn chỉ số thấp nhất quá 20 điểm; mỗi thanh kéo ghi sẵn khoảng còn được phép (`ATTRIBUTE_BUDGET` trong `gameplay/attributes.ts`). Tab "Phím" đổi phím, độ nhạy, âm lượng và mức đồ hoạ.

Tab "Tập" là chỗ tập riêng từng đòn: 33 bài chia năm nhóm (phát bóng, đỡ và cứu bóng, chuyền, tấn công, chắn), mỗi đòn trong bảng kỹ năng một bài. Chọn một bài thì thẻ hướng dẫn ghi tổ hợp phím theo đúng phím đang gán và các bước làm; bóng được giao liên tục, người chơi được đặt sẵn vào chỗ bóng tới vừa tầm tay (mỗi quả lệch đi một chút) nên chỉ còn việc bấm đúng phím, đúng nhịp. Mỗi lần được chấm ngay: đạt kèm mức nhịp, sai đòn (chạm bóng bằng đòn khác), hụt (kèm lý do sớm, muộn hay ngoài tầm), hoặc bóng ra ngoài hay không sang được sân đối phương. Phát, đập và chắn phải đưa bóng rơi trong sân đối phương; đỡ, chuyền và chắn giảm lực chỉ cần giữ được bóng trong sân. Số lần đạt, chuỗi đạt và mười lần gần nhất hiện cả trên thẻ lẫn ở góc màn hình. "Xem mẫu" cho nhân vật diễn động tác rồi bấm "Tập tiếp"; tự gọi bóng ở tab "Chơi" hoặc đặt lại sân thì bài kết thúc. Danh sách bài nằm trong `playground/exercises.ts`, người giao bóng và chấm điểm trong `playground/coach.ts`.

Nhân vật đã chọn được nhớ trong trình duyệt và dùng cho cả sân thử lẫn trận đấu. Ở sân thử, đồng đội mặc đồng phục của bạn và đối thủ mặc bộ khác hẳn màu; ai cũng cùng là nam hoặc nữ như nhân vật của bạn, năm đồng đội chia nhau đủ các kiểu tóc và không có hai người trùng cả kiểu tóc, màu tóc lẫn màu da (`playground/identities.ts`). Cách nhân vật được dựng, cách thêm kiểu tóc, màu, động tác và cảm xúc xem [features/player/README.md](src/features/player/README.md).

| Thao tác | Tác dụng |
| --- | --- |
| `W A S D`, `Shift` | Di chuyển, chạy nước rút. Lùi về cuối sân thì nhân vật quay người lại chạy chứ không đi giật lùi |
| Rê chuột | Chọn chỗ bóng rơi |
| Giữ rồi thả chuột trái | Lấy lực rồi ra đòn, máy tự chọn đòn hợp với bóng |
| Chuột phải | Đòn phụ như chắn; bấm lúc đang lấy lực thì bỏ đòn |
| `Q E R T F G` kèm chuột | Tự chọn đòn, xem bảng ở cuối màn hình |
| `F` + chuột trái khi cầm bóng | Tự tung bóng (giữ lâu thì bổng và xa, về phía con trỏ), rồi chạy đà, `Cách` để nhảy và bấm chuột trái đập: cú phát mạnh và xoáy nhất |
| `Cách` | Nhảy. Chạy đà về phía lưới rồi nhảy thì cú đập mạnh hơn hẳn: gõ chuột một cái cũng ra bóng mạnh |
| `Ctrl` hoặc `X`, thêm `A` / `D` | Hạ thấp người, lao sang bên |
| `Tab`, `C`, `Esc` | Đổi người (chỉ trong trận), đổi góc nhìn, tạm dừng |
| `M` | Tắt, bật tiếng; cũng có nút trên thanh công cụ và ô "Tắt tiếng" trong phần cài đặt. Lựa chọn được nhớ, âm lượng giữ nguyên |

Bảng đầy đủ, kiến trúc và cách chỉnh thông số nằm trong [features/gameplay/README.md](src/features/gameplay/README.md). Bóng chạm sàn thì để lại vệt trên sân tới lượt phát sau: vệt còn chạm vạch là bóng trong sân (vòng xanh), nằm hẳn ngoài vạch là ngoài sân (vòng đỏ); bóng ra ngoài hoặc sát vạch thì mép trên màn hình có khung "Vệt bóng" nói rõ cách vạch bao xa, sát vạch thì kèm hình soi cận cảnh. Đội mình mất điểm vì lỗi của mình thì khung đó báo "Bóng lỗi" và ai lỗi.

Thể lực: bóng đang trong cuộc thì cứ chạy, nhảy, ra đòn là vơi dần, mỗi động tác một mức, và không hồi lại. Thể lực vơi tới đâu thì chạy chậm, phản xạ kém, nhảy thấp và đánh lệch tới đó. Có đội ghi điểm là cả hai đội đầy lại. Vòng báo điểm rơi của bóng đối thủ chỉ hiện trong 1,5 giây đầu sau khi họ chạm bóng (`LANDING_HINT_SECONDS` trong `gameplay/court.ts`).

- **Vật lý bóng** nằm trong `ball/ball-simulation.ts`, chạy bước cố định 1/240 s và không dùng số ngẫu nhiên, nên cùng một cú đánh luôn cho cùng kết quả. Thông số ở `ball/ball-config.ts`.
- **Động tác** là dữ liệu trong `player/clips/`, mỗi nhóm một file. Mỗi động tác gồm các tư thế theo mốc thời gian, `contact` (thời điểm và bộ phận chạm bóng) và `shot` (hướng bóng đi). Thêm động tác mới vào đúng file nhóm là nó tự có trong danh sách và được test; nhớ sửa số lượng trong `clips.test.ts`.
- **Luật chơi thử** nằm trong `PlaygroundWorld` và `PlayerControl`, không phụ thuộc three.js renderer hay React nên test được không cần trình duyệt.
- **Kỹ năng** là bảng dữ liệu trong `gameplay/skills.ts`: tổ hợp phím, động tác, tầm với, khoảng lực. Cách chấm canh giờ và tính hướng bóng nằm trong `gameplay/strike.ts`.
- **Hiệu ứng** nằm trong `features/vfx/`, chỉ đọc sự kiện từ luật chơi và không bao giờ đổi vị trí bóng hay nhân vật. Mọi thông số ở `vfx-config.ts`, chọn chất lượng trong tab "Cài đặt". Cách thêm và chỉnh hiệu ứng xem [features/vfx/README.md](src/features/vfx/README.md).
- **Đồ hoạ** có bốn mức: Tự động, Thấp, Vừa, Cao, cùng trần khung hình mỗi giây: 30, 60 (mặc định) hoặc theo màn hình (`gameplay/graphics-settings.ts`). Để máy mát, mức Tự động không vẽ quá 3,4 triệu điểm ảnh (cửa sổ kín màn hình Retina thì hạ mật độ điểm ảnh xuống quanh 1,5), và trận máy đấu làm nền ở màn hình xếp đội chỉ vẽ 30 khung hình/giây. Mức Tự động bắt đầu ở mức cao; máy chậm kéo dài thì giảm độ phân giải trước, rồi tới bóng đổ, cuối cùng là hiệu ứng. Nó chỉ bắt đầu xét khi cảnh đã vẽ đều được vài giây và không tính những khung hình khựng lẻ loi, nên lúc tải cảnh và biên dịch shader không làm máy nhanh bị giảm chất lượng (`arena/frame-budget.ts`). Bậc đang dùng và nhịp khung hình đã học được giữ tới khi tải lại trang hoặc chọn mức khác. Mức đồ hoạ cũng là trần cho chất lượng hiệu ứng.

### Trận đấu

`/match` có ba chế độ: đấu với máy, đấu với bạn qua mạng và xem máy đấu. Mỗi đội 2, 3, 4 hoặc 6 người. Máy tự xếp đội: mỗi người trong danh sách có tám chỉ số, máy chọn người và vai sao cho tổng độ hợp cao nhất. Người chơi tự chỉnh chỉ số của mình ở màn chuẩn bị trận trong cùng giới hạn như sân thử (tổng 520 điểm, chênh nhau không quá 20 điểm); năm kiểu vận động viên dựng sẵn đều dùng vừa hết 520 điểm. Cầu thủ máy có chỉ số ngẫu nhiên và không theo giới hạn này. Cách điều khiển giống sân thử động tác, thêm phím `Tab` để đổi người.

Cầu thủ máy nào cũng có tên, suy ra từ số áo và chỉ số nên cùng một đội hình thì tên không đổi, và trong một đội không ai trùng tên (`match/names.ts`, `match/lineup.ts`). Bảng "Đội hình do máy xếp" ghi tên cạnh vai trò. Trong trận, tên nổi trên đầu mọi người của cả hai đội (`match/name-tags.ts`), mép trái nhãn tô màu áo để nhìn tên là biết người của đội nào; trận xem máy đấu cũng vậy. Người đang được điều khiển không có nhãn vì đã có vòng dưới chân, và khi bạn đổi sang người khác thì nhân vật cũ của bạn mang nhãn theo số áo. Ở trận qua mạng, người chơi bên kia mang nhãn "Đối thủ".

Mục "Người chơi" của màn hình thiết lập chọn nhân vật; trận đấu thử phía sau bảng mặc ngay ngoại hình vừa chọn và camera tới gần nhân vật của bạn. Camera cận cảnh luôn đứng ở nửa sân nhà nên lưới không bao giờ chắn giữa nó và nhân vật: người đứng xa lưới được nhìn từ phía trước mặt, càng gần lưới thì camera càng vòng sang bên cạnh. Nhân vật được đặt vào giữa phần màn hình bên phải bảng thiết lập; cửa sổ hẹp tới mức bảng phủ kín bề ngang thì giữ góc truyền hình (`match/camera-modes.ts`). Cả đội cùng là nam hoặc nữ theo nhân vật của bạn và mặc bộ đồng phục bạn chọn; đồng đội máy trùng số áo thì đổi số khác. Hai đội trùng hoặc gần màu áo thì đội kia tự đổi sang bộ khác hẳn (đấu qua mạng: đội của chủ phòng giữ bộ đã chọn, đội khách đổi, và cả hai máy thấy cùng một kết quả); chấm màu cạnh tên mỗi đội trên bảng điểm là màu áo đội đó đang mặc trên sân. Sau mỗi điểm, đội thắng ăn mừng và đội thua tỏ ra thất vọng trong lúc chờ về đội hình; hết trận có động tác thắng và thua.

Đấu với bạn: một người bấm "Tạo phòng" rồi gửi mã 6 ký tự hoặc đường dẫn mời. Mỗi người điều khiển một đội, mỗi lúc một cầu thủ, những người còn lại là máy.

- **Luật** nằm trong `match-rules.ts` (điểm, set, xoay vòng) và `rally-rules.ts` (chạm bóng, lỗi). `MatchWorld` ghép luật, bóng và người thành một trận, không phụ thuộc trình duyệt nên test được cả trận. Chưa bắt lỗi chạm lưới và sai vị trí. Hàng sau định chắn hoặc đập từ trong vạch 3 m thì đòn bị chặn ngay lúc bấm, kèm lý do (`gameplay/action-rules.ts`). Đội hình trong trận chưa có libero; luật của libero thử được ở sân thử.
- **Máy chơi** bấm đúng những nút mà người chơi có: `BotTeam` quyết định ai làm gì, `BotAthlete` chạy tới và canh giờ. Trình độ là bảng số trong `bot-levels.ts`.
- **Đấu qua mạng** dùng Supabase Broadcast, không cần tạo bảng. Mỗi máy tự tính cả trận và là trọng tài cho nửa sân của mình; `net/match-relay.ts` chỉ gửi tư thế người, cú chạm bóng và phán quyết. Phán quyết mang theo cả vệt bóng trên sàn, nên hai máy luôn vẽ cùng một vệt và cùng một kết luận trong hay ngoài. Hai máy dùng chung một hệ toạ độ sân và một cách đánh số đội: chủ phòng là đội 0 ở nửa sân +X, khách là đội 1 ở nửa sân −X, nên toạ độ bóng, số đội và tỉ số đi trên dây không phải lật. Chỉ camera là khác: máy của đội 1 nhìn từ đầu sân bên kia (`turnShot` trong `camera-modes.ts`), còn bảng điểm luôn xếp đội mình bên trái. Ngoại hình, tên và đồng phục của mỗi đội đi kèm đội hình lúc vào phòng; màu áo tính theo số đội nên ai cũng thấy mỗi đội mặc cùng một bộ. Động tác ăn mừng không được gửi đi: mỗi máy tự cho diễn từ phán quyết điểm. Đổi cấu trúc tin trong `net/messages.ts` thì tăng `PROTOCOL` (hiện là 8); hai máy khác bản không vào chung phòng được. Đội hình gửi lên mà người chơi có chỉ số vượt giới hạn chung thì bị từ chối ngay lúc đọc tin (`aFairMember`), nên không ai mang chỉ số tự sửa vào phòng được. Hai bên cùng chạm một quả bóng trước khi nghe tin của nhau thì cú chạm ở chỗ sớm hơn trên đường bóng được giữ (`n` trong tin `hit` và `turn`), bên còn lại bỏ cú của mình; chỉ khi trùng đúng một bước mới giữ cú của chủ phòng. Phòng mở cho bất kỳ ai có mã, nên đừng gửi thông tin cá nhân qua kênh này.
- **Lưu lượng**: mỗi người gửi khoảng 12 tin một giây trong lúc đấu. Kiểm tra hạn mức Realtime của gói Supabase trước khi mở cho nhiều người.

### Tài khoản và cấp độ

Đăng ký ở `/register` bằng tên hiển thị, email và mật khẩu (ít nhất 8 ký tự). Mỗi tài khoản có một hồ sơ: tên hiển thị, tổng điểm kinh nghiệm, số trận đã đấu và đã thắng. Cấp độ không được lưu mà tính từ tổng điểm (`features/progress/levels.ts`): cấp 1 lên cấp 2 cần 100 điểm, mỗi cấp sau cần nhiều hơn cấp trước và mức tăng cũng lớn dần (`100 + 40·(cấp − 1) + (cấp − 1)²`), cấp tối đa là 100 với tổng cộng 522.489 điểm. Cấp độ chỉ để ghi nhận, không làm nhân vật mạnh lên: chỉ số vẫn theo giới hạn chung.

Điểm kinh nghiệm chỉ đến từ những trận **đánh trọn** ở `/match`, cho tài khoản đang đăng nhập (`features/progress/match-xp.ts`):

| Phần | Cách tính |
| --- | --- |
| Độ dài trận | 2 điểm cho mỗi điểm số của cả hai đội, nên trận nhiều set hay set giằng co thì được nhiều hơn |
| Thành tích của người chơi | Ghi điểm 6, phát ăn điểm 10, chắn ăn điểm 8, mỗi cú chạm bóng hợp lệ 1, nhịp hoàn hảo thêm 1, mỗi lỗi trừ 3. Không âm và không vượt phần độ dài trận |
| Loại trận | Đấu với người 100%, đấu với máy Khó 80%, Vừa 60%, Dễ 40%. Xem máy đấu không có điểm |
| Kết quả | Thắng nhận đủ, thua nhận một nửa |

Ví dụ: thắng một set 15–10 với máy mức Vừa, không tính thành tích, được `2 × 25 × 60% = 30` điểm; thua đúng trận đó được 15. Bỏ trận giữa chừng hoặc đối thủ rời phòng thì không có điểm. Thành tích chỉ tính cho cầu thủ bạn đang điều khiển lúc chạm bóng (`MatchWorld.stats`); điểm do đồng đội máy ghi không tính cho bạn.

Trận xong, trình duyệt gửi tỉ số từng set và thành tích lên hàm `record_match` trong database. Hàm này tự tính lại điểm, nên con số trình duyệt hiện trước chỉ để xem. Nó từ chối tỉ số không phải một trận đã xong theo đúng thể thức, thành tích không khớp nổi với tỉ số, trận gửi lặp (mỗi mã trận chỉ được cộng một lần) và trận kết thúc quá sát trận trước (mỗi điểm số ít nhất 5 giây). Người chơi chỉ đọc được hồ sơ và lịch sử trận của chính mình, chỉ sửa được tên hiển thị; điểm kinh nghiệm chỉ đổi qua hàm này.

> Mỗi máy tự mô phỏng trận đấu, nên máy chủ không chứng minh được một trận đã thật sự diễn ra: nó chỉ chặn số liệu vô lý và giới hạn tốc độ kiếm điểm. Nếu sau này cấp độ có giá trị thật (xếp hạng, phần thưởng) thì cần một máy chủ làm trọng tài.

Công thức có ở hai nơi: `XP_RULES` trong `match-xp.ts` và các hằng số `c_*` trong migration. `match-xp.test.ts` so hai bên với nhau, nên đổi một bên mà quên bên kia thì test báo. Đổi công thức trên máy chủ bằng một migration mới chứa lại cả hàm `record_match`.

**Cài đặt Supabase** (làm một lần cho mỗi project):

1. Chạy migration trong `supabase/migrations`: `pnpm supabase link --project-ref <mã project>` rồi `pnpm supabase db push`, hoặc dán nội dung file vào SQL Editor. Tài khoản tạo từ trước cũng được cấp hồ sơ.
2. Authentication > Sign In / Providers: bật Email. Bật "Confirm email" thì người đăng ký phải bấm đường dẫn trong thư rồi mới chơi có điểm; tắt thì đăng ký xong là vào luôn.
3. Authentication > URL Configuration: đặt Site URL là domain chính thức. Chạy local hoặc dùng domain xem thử thì thêm vào Redirect URLs, ví dụ `http://localhost:3000/**`. Thư xác nhận dẫn người dùng về `/auth/confirm`.
4. Dịch vụ gửi thư có sẵn của Supabase chỉ gửi cho thành viên của tổ chức và giới hạn vài thư mỗi giờ. Mở đăng ký cho người ngoài thì cấu hình SMTP riêng ở Authentication > Emails.

Chạy local với `pnpm db:start` thì migration tự chạy và không cần xác nhận email (`supabase/config.jsonc`). Sửa bảng thì chạy `pnpm db:types` để sinh lại `database.types.ts`.

### Thêm trang

- **Private**: đặt trong `app/(private)/` và gọi `await requireUser()` trong component bọc bởi `<Suspense>`. Nếu là nhánh mới (ví dụ `/teams`), thêm vào `PRIVATE_PREFIXES` để robots.txt chặn crawler.
- **Public**: đặt trong `app/(public)/` và thêm đường dẫn vào `PUBLIC_PAGES`. Trang sẽ tự có trong sitemap.xml. Nếu quên bước này, trang bị coi là private.
- **Server Action** private phải tự gọi `requireUser()`, vì `proxy.ts` không chặn POST.

### Thêm API

```ts
// src/app/apis/teams/[id]/route.ts  ->  GET /apis/teams/:id
import { privateRoute } from "@/lib/api/handler";
import { ApiError, ok } from "@/lib/api/response";

export const GET = privateRoute<RouteContext<"/apis/teams/[id]">>(
  async (_request, { params, supabase }) => {
    const { id } = await params;
    const { data, error } = await supabase
      .from("teams").select().eq("id", id).maybeSingle();
    if (error) throw error;
    if (!data) throw new ApiError(404, "not_found", "Không tìm thấy đội.");
    return ok(data);
  },
);
```

Thành công trả `{ data }`, lỗi trả `{ error: { code, message } }`. API có sẵn: `GET /apis/health` (public) và `GET /apis/me` (private).

Publishable key là key công khai, nên mọi bảng phải bật Row Level Security.

## Deploy lên Vercel

1. Push repo lên GitHub rồi import vào Vercel.
2. Thêm Environment Variables:

   | Biến | Giá trị |
   | --- | --- |
   | `NEXT_PUBLIC_SUPABASE_URL` | URL của project Supabase |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable key |
   | `SITE_URL` | Domain chính thức. Bỏ trống thì dùng domain production của Vercel |
   | `ENABLE_EXPERIMENTAL_COREPACK` | `1`, để Vercel dùng đúng pnpm 12 trong `packageManager` |

3. Deploy, rồi mở `/apis/health` để kiểm tra kết nối Supabase.

Biến `NEXT_PUBLIC_*` được gắn vào lúc build, nên đổi giá trị thì phải redeploy.
