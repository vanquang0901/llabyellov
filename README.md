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
  app/(public)/         Trang chủ, /login, /register, /forgot-password
  app/(private)/        Trang cần đăng nhập: /dashboard là hồ sơ người chơi, /reset-password đặt mật khẩu mới
  app/auth/confirm/     Nơi đường dẫn trong thư xác nhận email và thư đặt lại mật khẩu quay về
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
  lib/auth/             requireUser, signIn, signUp, signOut, requestPasswordReset, updatePassword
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

`/match` có ba chế độ: đấu với máy, đấu với bạn qua mạng và xem máy đấu. Mỗi đội 2, 3, 4 hoặc 6 người. Máy tự xếp đội: mỗi người trong danh sách có tám chỉ số, máy chọn người và vai sao cho tổng độ hợp cao nhất. Người chơi tự chỉnh chỉ số của mình ở màn chuẩn bị trận trong cùng giới hạn như sân thử (tổng 520 điểm, chênh nhau không quá 20 điểm); năm kiểu vận động viên dựng sẵn đều dùng vừa hết 520 điểm. Cầu thủ máy ở ba cấp Dễ, Vừa, Khó có chỉ số ngẫu nhiên và không theo giới hạn này; ở cấp Hell thì mỗi cầu thủ máy dùng đúng 520 điểm, chia theo vai của mình (xem [Máy chơi](#máy-chơi)). Cách điều khiển giống sân thử động tác, thêm phím `Tab` để đổi người.

Cầu thủ máy nào cũng có tên, suy ra từ số áo và chỉ số nên cùng một đội hình thì tên không đổi, và trong một đội không ai trùng tên (`match/names.ts`, `match/lineup.ts`). Bảng "Đội hình do máy xếp" ghi tên cạnh vai trò. Trong trận, tên nổi trên đầu mọi người của cả hai đội (`match/name-tags.ts`), mép trái nhãn tô màu áo để nhìn tên là biết người của đội nào; trận xem máy đấu cũng vậy. Người đang được điều khiển không có nhãn vì đã có vòng dưới chân, và khi bạn đổi sang người khác thì nhân vật cũ của bạn mang nhãn theo số áo. Ở trận qua mạng, người chơi bên kia mang nhãn "Đối thủ".

Mục "Người chơi" của màn hình thiết lập chọn nhân vật; trận đấu thử phía sau bảng mặc ngay ngoại hình vừa chọn và camera tới gần nhân vật của bạn. Camera cận cảnh luôn đứng ở nửa sân nhà nên lưới không bao giờ chắn giữa nó và nhân vật: người đứng xa lưới được nhìn từ phía trước mặt, càng gần lưới thì camera càng vòng sang bên cạnh. Nhân vật được đặt vào giữa phần màn hình bên phải bảng thiết lập; cửa sổ hẹp tới mức bảng phủ kín bề ngang thì giữ góc truyền hình (`match/camera-modes.ts`). Cả đội cùng là nam hoặc nữ theo nhân vật của bạn và mặc bộ đồng phục bạn chọn; đồng đội máy trùng số áo thì đổi số khác. Hai đội trùng hoặc gần màu áo thì đội kia tự đổi sang bộ khác hẳn (đấu qua mạng: đội của chủ phòng giữ bộ đã chọn, đội khách đổi, và cả hai máy thấy cùng một kết quả); chấm màu cạnh tên mỗi đội trên bảng điểm là màu áo đội đó đang mặc trên sân. Sau mỗi điểm, đội thắng ăn mừng và đội thua tỏ ra thất vọng trong lúc chờ về đội hình; hết trận có động tác thắng và thua.

Đấu với bạn: một người bấm "Tạo phòng" rồi gửi mã 6 ký tự hoặc đường dẫn mời. Mỗi người điều khiển một đội, mỗi lúc một cầu thủ, những người còn lại là máy.

- **Luật** nằm trong `match-rules.ts` (điểm, set, xoay vòng) và `rally-rules.ts` (chạm bóng, lỗi). `MatchWorld` ghép luật, bóng và người thành một trận, không phụ thuộc trình duyệt nên test được cả trận. Chưa bắt lỗi chạm lưới và sai vị trí. Hàng sau định chắn hoặc đập từ trong vạch 3 m thì đòn bị chặn ngay lúc bấm, kèm lý do (`gameplay/action-rules.ts`). Đội hình trong trận chưa có libero; luật của libero thử được ở sân thử.
- **Máy chơi** bấm đúng những nút mà người chơi có: `BotTeam` quyết định ai làm gì, `BotAthlete` chạy tới và canh giờ. Trình độ là bảng số trong `bot-levels.ts`; chi tiết ở mục [Máy chơi](#máy-chơi).
- **Đấu qua mạng** dùng Supabase Broadcast, không cần tạo bảng. Mỗi máy tự tính cả trận và là trọng tài cho nửa sân của mình; `net/match-relay.ts` chỉ gửi tư thế người, cú chạm bóng và phán quyết. Phán quyết mang theo cả vệt bóng trên sàn, nên hai máy luôn vẽ cùng một vệt và cùng một kết luận trong hay ngoài. Hai máy dùng chung một hệ toạ độ sân và một cách đánh số đội: chủ phòng là đội 0 ở nửa sân +X, khách là đội 1 ở nửa sân −X, nên toạ độ bóng, số đội và tỉ số đi trên dây không phải lật. Chỉ camera là khác: máy của đội 1 nhìn từ đầu sân bên kia (`turnShot` trong `camera-modes.ts`), còn bảng điểm luôn xếp đội mình bên trái. Ngoại hình, tên và đồng phục của mỗi đội đi kèm đội hình lúc vào phòng; màu áo tính theo số đội nên ai cũng thấy mỗi đội mặc cùng một bộ. Động tác ăn mừng không được gửi đi: mỗi máy tự cho diễn từ phán quyết điểm. Đổi cấu trúc tin trong `net/messages.ts`, hoặc đổi cách máy chơi (hai máy cùng mô phỏng cầu thủ máy, nên phải chơi giống hệt nhau), thì tăng `PROTOCOL` (hiện là 14); hai máy khác bản không vào chung phòng được. Đội hình gửi lên mà người chơi có chỉ số vượt giới hạn chung thì bị từ chối ngay lúc đọc tin (`aFairMember`), nên không ai mang chỉ số tự sửa vào phòng được. Hai bên cùng chạm một quả bóng trước khi nghe tin của nhau thì cú chạm ở chỗ sớm hơn trên đường bóng được giữ (`n` trong tin `hit` và `turn`), bên còn lại bỏ cú của mình; chỉ khi trùng đúng một bước mới giữ cú của chủ phòng. Phòng mở cho bất kỳ ai có mã, nên đừng gửi thông tin cá nhân qua kênh này.
- **Lưu lượng**: mỗi người gửi khoảng 12 tin một giây trong lúc đấu. Kiểm tra hạn mức Realtime của gói Supabase trước khi mở cho nhiều người.

### Máy chơi

Có bốn cấp: **Dễ**, **Vừa**, **Khó** và **Hell**. Cấp nào cũng dùng chung một bộ não (`match/bot-team.ts`), chỉ khác bảng số trong `bot-levels.ts`: phản xạ, độ lệch khi canh giờ và ngắm, tốc độ chạy, mức nhìn ra chỗ trống, mức lên chắn, `cover` (bám đội hình động tới đâu), `craft` (bao nhiêu phần quyết định được tính kỹ), `finish` (có đọc đường bóng trước khi đập không), `quick` (có chơi bài chuyền nhanh không), `net` (ở sân hai người có cử người giữ lưới không) và `reflex` (bao nhiêu phần số lần đỡ được bằng phản xạ cú đập bay thẳng vào người). `finish`, `quick` và `net` hiện chỉ Hell có; `reflex` cấp nào cũng có, cấp thấp thì hay bị bất ngờ hơn.

| Việc | Máy làm thế nào |
| --- | --- |
| Không bỏ bóng trước mặt | Mỗi quả bóng được giao cho người tới kịp nhất, kể cả khi không ai chắc kịp (không còn chuyện cả đội đứng nhìn). Người đang vung tay hoặc đang chạy đà đập thì giữ bóng của mình, không ai giành. Bóng xa thì chạy nước rút, có chừa lại thể lực; còn kịp thì đứng lại lấy lực, không kịp thì vừa chạy vừa đánh với lực nhỏ hơn. Canh giờ lệch tới đâu cũng không thả tay muộn tới mức vung trượt bóng dễ |
| Chuyền hai | Chọn người đập trước rồi mới chuyền: chỉ chuyền cho người kịp chạy đà tới điểm đập, chuyền sát hay xa lưới tuỳ chỗ họ đang đứng. Chỉ hàng trước được chuyền; hàng sau vẫn tự lên đập khi bóng rơi vào tầm, miễn là giậm nhảy sau vạch 3 m. Không ai kịp đập thì chuyền bổng cho đồng đội đưa bóng sang |
| Đập | Người đập lùi ra lấy đà nếu còn thời gian, rồi chỉnh tốc độ chạy theo bóng để điểm cao nhất của cú nhảy rơi đúng điểm đập. Nhắm vào chỗ xa người đỡ nhất; thấy sau tay chắn không có ai thì bỏ nhỏ. Riêng Hell chọn hướng theo cách khác, xem bên dưới |
| Đỡ cú đập bay thẳng vào người | Bóng vừa rời tay đập mà đường bóng đi qua tầm tay của một người đang đứng thì người đó đưa tay ra ngay, không chờ cả đội phân việc (Khó và Hell: lần nào cũng vậy; Vừa: 6 trên 10 lần; Dễ: 3 trên 10 lần): đệm bóng nếu bóng từ ngang hông trở xuống, đỡ cao tay nếu bóng ngang ngực, ngang đầu. Xem "Đỡ bằng phản xạ" bên dưới |
| Đội hình phòng thủ | `match/tactics.ts`: khi đối phương chuẩn bị đập, người không lên chắn dàn quanh điểm đập theo thứ tự chéo sân, dọc biên, cuối sân, sau tay chắn (bóng bỏ nhỏ), chéo gắt. Mỗi người nhận chỗ gần mình nhất sao cho cả đội chạy ít nhất (`assignSpots`), nên không ai chạy cắt mặt ai |
| Bọc lót | Đồng đội lên đập thì những người còn lại đứng thành vòng sau lưng người đập để cứu bóng bị chắn bật lại (`getCoverSpots`). Đồng đội đỡ bước một thì có một người lùi ra sau lưng họ (`getBackupSpot`) |
| Phát bóng | Cấp càng cao càng hay phát vào chỗ xa mọi người đỡ nhất |

Cấp thấp vẫn mắc lỗi, nhưng là lỗi của người mới chơi: phản xạ chậm, đánh lệch hướng, đứng chưa đúng chỗ, chứ không phải đứng nhìn bóng rơi.

**Hell** là cấp cao nhất: phản xạ nhanh nhất, `cover` và `craft` bằng 1 nên lúc nào cả đội cũng dịch theo bóng, và đội được tuyển riêng (`createEliteSquad` trong `match/lineup.ts`): mỗi cầu thủ dùng đúng 520 điểm, không chỉ số nào hơn chỉ số thấp nhất quá 20 điểm, tức đúng giới hạn của người chơi, và dồn điểm vào những mặt vai của mình cần (chuyền hai: kỹ thuật, chính xác; chủ công và đối chuyền: sức mạnh, bật nhảy; phụ công: bật nhảy, phản xạ). Chọn Hell ở "Đấu với máy" thì cả đối thủ lẫn đồng đội máy của bạn đều là cầu thủ cấp này; ở phòng đấu với bạn, đồng đội máy của hai bên cũng vậy.

Hell còn **đọc đường bóng trước khi đập** (`match/finishing.ts`), thay cho việc tìm chỗ sân đang trống:

- Từ lúc nhận đường chuyền, người đập chạy thử 18 hướng đập bằng đúng phép tính vẽ đường ngắm cho người chơi (`MatchWorld.preview`), mỗi nhịp vật lý một hướng để không dồn việc vào một khung hình.
- Khi đã ở trên không và nhìn thấy tay chắn, họ chấm điểm từng hướng bằng ba thứ nhân với nhau: phần vòng sai số còn trong sân, khả năng bóng lọt qua tay chắn (tính cả việc tay chắn nhảy lên khi đang chạy thì còn trôi ngang), và khả năng bóng xuống tới tầm đỡ trước khi có người kịp vung tay. Người đứng đúng đường bóng (bóng đi ngang họ trong vòng 0,8 m, từ sát sàn tới ngang đầu) thì được coi là kịp nếu bóng tới họ sau 0,18 giây, vì họ đỡ bằng phản xạ; người đập vì vậy tránh đập thẳng vào người, trừ người đứng sát lưới.
- Chuyền hai của Hell chuyền sát lưới hơn (0,9 m thay vì 1,2 m), vì chạm bóng càng gần lưới thì cú đập càng cắm và càng dễ vòng qua tay chắn mà bóng vẫn nhanh.
- Hell không bỏ nhỏ nữa: đo trên hơn 600 cú bỏ nhỏ giữa hai đội Hell thì gần như không cú nào ăn điểm, vì bóng bỏ nhỏ bay lâu gấp mấy lần cú đập.

Các ngưỡng trong `finishing.ts` lấy từ số đo: ở cấp Hell, cú đập xuống tới tầm đỡ sớm hơn chừng 0,25 giây thì không ai chạm kịp, ở mức 0,3 giây thì năm ăn năm thua, lâu hơn 0,4 giây thì luôn bị cứu; tay chắn chạm được bóng khi đứng cách đường bóng dưới 0,55 m và không chạm được khi cách từ 0,8 m. Một cầu thủ Hell không bị chắn vì vậy rất khó đỡ; muốn cản thì phải lên chắn.

**Đỡ bằng phản xạ** (`reflex` trong `bot-levels.ts`, `digByReflex` trong `bot-team.ts`, `findReflex` trong `bot-planning.ts`). Cú đập của Hell tới tầm tay người đỡ sau chừng 0,2 giây. Bình thường một đội phải nhận ra hướng bóng, thêm một nhịp đọc cú đập, rồi mới phân người đỡ: ở cấp Khó là 0,22–0,28 giây, tức là sau khi bóng đã đi qua. Trước đây vì vậy bóng Hell bay thẳng vào một người cấp Khó thì mười quả họ chỉ đỡ được một, phần lớn là đứng im.

- Bóng vừa rời tay đập, đội xét từng người đang đứng dưới sàn: đứng nguyên chỗ mà vung tay đúng nhịp thì tay có gặp bóng không, tính bằng đúng luật chạm bóng của người chơi (`findStrike`). "Đệm bóng" với được bóng cao 0,25–1,25 m, "Đỡ bóng cao" với được bóng 1,5–2 m. Hai người cùng với tới thì bóng là của người phải với ít hơn.
- Người đó giương tay ngay và thả đúng nhịp, nhưng không sớm hơn quãng phản xạ của cấp mình (Dễ 0,25–0,33 giây, Vừa 0,21–0,29 giây, Khó 0,14–0,2 giây, Hell 0,11–0,15 giây, mệt thì chậm hơn). Bóng tới sớm hơn thế thì họ vung trễ và bóng lọt: thời gian cứu rất ngắn, đỡ được hay không là ở nhịp.
- Không ai chen vào nhận bóng thay trong lúc đó; những người còn lại vẫn bọc lót sau lưng người đỡ.
- Người chơi không bị máy điều khiển hộ. Người cầm chuột đứng đúng đường bóng vẫn đỡ được cú đập của Hell nếu thả chuột trong khoảng 0,22–0,26 giây ngay sau khi tay đập chạm bóng (cú đập của Khó: 0,33 giây); thả trước lúc đó thì tay vung theo đường chuyền cũ và trượt.
- `reflex` là phần số lần phản xạ này bật lên: Khó và Hell là 1, Vừa 0,6, Dễ 0,3. Những lần còn lại là bị bất ngờ: không ai đưa tay, cả đội nhận ra hướng bóng rồi mới đỡ như trước, nên bóng nhanh thì vẫn đứng nhìn. Cấp thấp vì vậy vẫn thủng lưới kiểu người mới chơi, chỉ là ít hơn trước.

| Cú đập không gặp tay chắn, hai đội đấu nhau (4 cỡ đội, mỗi cỡ 3–8 trận) | Trước | Nay |
| --- | --- | --- |
| Hell đập, Khó đỡ: bóng sượt qua người dưới 0,4 m | đỡ được 11%, 72% là đứng im | đỡ được 40%, 2% đứng im, còn lại vung trễ |
| Hell đập, Khó đỡ: bóng cách người 0,4–0,8 m | 12% | 29% |
| Hell đập, Khó đỡ: mọi cú đập (kể cả cú gặp tay chắn) ăn điểm | 82% | 68% |
| Khó đập, Khó đỡ: bóng sượt qua người dưới 0,4 m | đỡ được 23% | 66% |
| Hell đập, Hell đỡ: bóng sượt qua người dưới 0,4 m | đỡ được 37% | 65% |
| Hell đập, Hell đỡ: phần cú đập sượt qua người dưới 0,4 m | 28% | 11% (người đập đã biết né) |
| Khó đập, Vừa đỡ: bóng sượt qua người dưới 0,4 m | đỡ được 5%, 89% là đứng im | đỡ được 15%, 48% đứng im |
| Khó đập, Vừa đỡ: mọi cú đập ăn điểm | 76% | 69% |
| Vừa đập, Vừa đỡ: bóng sượt qua người dưới 0,4 m | đỡ được 10%, 64% là đứng im | đỡ được 27%, 23% đứng im |
| Vừa đập, Dễ đỡ: bóng sượt qua người dưới 0,4 m | đỡ được 7%, 75% là đứng im | đỡ được 10%, 66% đứng im |
| Dễ đập, Dễ đỡ: bóng sượt qua người dưới 0,4 m | đỡ được 22%, 46% là đứng im | đỡ được 27%, 36% đứng im |

Hàng thủ cấp Khó đỡ tốt hơn nên pha bóng giữa hai đội Khó dài ra: 6,1 / 10,3 / 12,7 / 14,8 lần chạm mỗi điểm ở đội 2, 3, 4 và 6 người (trước: 5,4 / 7,7 / 9,2 / 12,9), và cú đập của Khó ăn điểm 70% / 39% / 34% / 21% (trước: 80% / 57% / 53% / 30%). Đã thử cho phản xạ nhanh hơn 20%: cấp Khó đỡ được 56% thay vì 40%, nhưng pha bóng giữa hai đội Hell ở đội 4 và 6 người dài thêm một phần tư, nên không dùng.

Ở hai cấp dưới, mức `reflex` được chọn sao cho độ khó gần như giữ nguyên:

- **Vừa đấu Vừa**: pha bóng dài hơn một chút, 5,8 / 6,1 / 6,9 / 8,4 lần chạm mỗi điểm (trước: 5,0 / 6,1 / 6,1 / 7,4), cú đập ăn điểm 78% / 69% / 67% / 48% (trước: 83% / 73% / 69% / 56%).
- **Dễ đấu Dễ**: không đổi ngoài sai số của phép đo, 4,7 / 5,1 / 5,4 / 5,7 lần chạm (trước: 5,1 / 5,2 / 5,2 / 5,9), cú đập ăn điểm 78% / 71% / 65% / 58% (trước: 78% / 69% / 64% / 60%). Cú đập của Dễ chậm, người đỡ vốn đã kịp nhận ra hướng bóng; phản xạ chỉ thêm được ít.
- **Thứ bậc giữa các cấp** không đổi (mỗi cặp 24 set, 6 set cho mỗi cỡ đội, đổi bên sân luân phiên): Vừa thắng Dễ 23/24 set, tỉ số trung bình 24,8–15,0 (trước: 23/24, 25,7–17,4); Khó thắng Vừa 24/24, 25–11,2 (trước: 25–10,1); Khó thắng Dễ 24/24, 25–7,5 (trước: 25–7,6); Hell thắng Vừa 24/24, 25–3,5 (trước: 25–3,1).
- Đã thử mức cao hơn (Dễ 0,5, Vừa 0,8): cấp Vừa không đỡ thêm được bao nhiêu, còn pha bóng của Dễ ở đội 6 người dài từ 5,9 lên 6,9 lần chạm và cú đập của Dễ chỉ còn ăn điểm 47%, tức là cấp Dễ khó ghi điểm hẳn lên, nên không dùng.

Ở đội 3, 4 và 6 người, Hell còn chơi **bài chuyền nhanh** (`quick` trong `bot-levels.ts`, `sendEarly` và `aimQuick` trong `bot-team.ts`). Đường chuyền thường bay 1,2–1,8 giây, đủ cho hàng chắn dựng xong:

- Chuyền hai có thêm kiểu "Chuyền nhanh" (phím E của người chơi): bóng chỉ nhô qua tầm tay đập vài phân và tới tay người đập sau khoảng 0,7 giây.
- Người đập không chờ thấy đường chuyền. Họ chạy đà và bật nhảy từ lúc bóng bước một còn đang bay tới chuyền hai, theo điểm hẹn và giờ hẹn mà chuyền hai đã tính bằng `MatchWorld.preview`. Bóng rời tay chuyền hai thì họ tính lại theo đường bóng thật (`follow`), lệch quá thì bỏ.
- Hàng chắn chỉ dựng khi thấy đường chuyền hai và cần gần một giây để chạy tới rồi nhảy, nên không tay chắn nào lên kịp.
- Chỉ chuyền nhanh khi chuyền hai kịp đứng dưới bóng và lấy đủ lực, và chỉ cho đồng đội máy: người chơi không bao giờ bị giao một quả bóng mà họ chưa kịp thấy. Chuyền hai do người chơi điều khiển thì tự chọn kiểu chuyền như trước.
- Đường chuyền này ngắn, chỉ tới được làn đập gần chuyền hai, nên đội càng ít người thì càng ít dịp dùng (bảng cuối mục này). Sân 2 người và ba cấp dưới không chơi bài này.

Ở sân 2 người, Hell cử một người **giữ lưới** (`net` trong `bot-levels.ts`, `pickKeeper` trong `bot-team.ts`). Ở cỡ sân này cả hai vốn cùng lùi sâu, cách lưới 5,6 m, nên không ai kịp chạy lên chắn: cấp nào cú đập cũng không gặp tay chắn và ăn điểm khoảng 80%, Hell biết đọc đường bóng thì tới 91%.

- Trong lúc bóng ở sân bên kia, người đang gần lưới nhất (người vừa đập xong, hoặc đồng đội của người phát) lên đứng cách lưới 1,3 m, trước mặt người sắp đập; ở sân 2 người đó là người vừa đỡ bước một. Người kia lùi về giữa nửa sau sân.
- Đối phương chuyền hai xong thì người giữ lưới nhảy chắn như ở các cỡ đội khác, người phía sau giữ đường chéo.
- Người chơi cũng được tính: bạn đang ở lưới thì đồng đội máy lùi về lo phía sau, bạn lùi sâu thì đồng đội máy lên giữ lưới. Máy không điều khiển nhân vật của bạn.
- Kết quả giữa hai đội Hell: 81% cú đập gặp tay chắn, và cú đập ăn điểm 67% thay vì 91%. Phần giảm chủ yếu nhờ tay chắn (14% cú đập chạm tay chắn, 10% đánh ra ngoài khi né tay chắn); một người thủ phía sau vẫn hiếm khi đỡ được cú đập đã lọt qua.

Các con số trong `bot-levels.ts`, `bot-team.ts` và `finishing.ts` được chỉnh bằng cách cho máy tự đấu với nhau hàng trăm set trong `MatchWorld` rồi đếm kết quả, không phải bằng học máy. `bot-quality.test.ts` giữ lại phép đo đó: tỉ lệ điểm mất vì bóng rơi trong sân dù có người kịp chạy tới phải dưới ngưỡng của từng cấp, Hell phải thắng Khó cách biệt, mỗi lần đập phải có người bọc sau lưng, pha bóng giữa hai đội Hell không được dài quá ngưỡng, ở đội 3, 4 và 6 người Hell phải có những cú đập sau đường chuyền nhanh mà không gặp tay chắn, ở sân 2 người phần lớn cú đập của đối phương phải gặp tay chắn của Hell, cú đập của Hell đi qua tầm tay một người cấp Khó thì họ phải đỡ được một phần đáng kể và không được đứng im, còn cấp Vừa trước cú đập của cấp Khó thì phần lớn số lần phải đưa tay ra nhưng vẫn có lúc bị bất ngờ.

| Bóng rơi dù có người kịp tới (% số điểm; mỗi ô là 4 set 25 điểm, hai đội cùng cấp) | 2 người | 3 người | 4 người | 6 người |
| --- | --- | --- | --- | --- |
| Dễ, trước → sau | 16,8 → 3,7 | 17,7 → 4,4 | 23,7 → 6,9 | 18,9 → 8,1 |
| Vừa, trước → sau | 13,5 → 0 | 5,9 → 2,7 | 9,6 → 1,6 | 9,8 → 2,2 |
| Khó, trước → sau | 22,3 → 0 | 5,9 → 0 | 14,1 → 1,1 | 10,1 → 0,5 |
| Hell | 0 | 0 | 1,1 | 0 |

Ở dòng Hell và dòng Khó, những quả còn bị tính là "rơi dù có người kịp tới" đều là cú đập chạm sàn sau chừng 0,3 giây ngay cạnh một người đỡ đã vung tay nhưng trễ. Trước khi có cú đỡ phản xạ, con số của Hell ở đội 6 người là 5,9%. Cột "sau" của dòng Dễ đo trên 10 set mỗi ô thay vì 4, vì ở cấp này 4 set cho kết quả lệch nhau tới 3–4 điểm phần trăm giữa hai lần đo; cũng 10 set đó mà tắt phản xạ thì ra 3,5 / 3,8 / 4,6 / 7,9, tức là phản xạ không làm cấp Dễ bỏ bóng nhiều hơn hay ít hơn ngoài sai số.

Bảng dưới là hai đội Hell đấu nhau qua bốn bản: **A** chưa đọc đường bóng, **B** đọc đường bóng và chuyền sát lưới, **C** thêm chuyền nhanh và giữ lưới, **D** là bản hiện nay (thêm đỡ bằng phản xạ, người đập né người đứng đúng đường bóng). A và B đo 3 set 25 điểm mỗi ô, C và D đo 4 set; chênh nhau dưới một phần mười thì coi như bằng.

| A → B → C → D | 2 người | 3 người | 4 người | 6 người |
| --- | --- | --- | --- | --- |
| Số lần chạm bóng mỗi điểm | 6,0 → 4,6 → 5,4 → 5,7 | 17,7 → 6,3 → 5,9 → 7,0 | 19,3 → 7,7 → 8,2 → 8,5 | 32,8 → 12,4 → 10,6 → 11,0 |
| Thời gian mỗi pha bóng, giây | 6,5 → 4,6 → 5,4 → 5,9 | 21,0 → 6,5 → 5,8 → 7,1 | 22,7 → 8,0 → 8,1 → 8,4 | 39,2 → 13,1 → 10,3 → 10,7 |
| Cú đập ăn điểm | 79% → 91% → 67% → 64% | 30% → 60% → 61% → 53% | 27% → 49% → 43% → 40% | 12% → 29% → 34% → 32% |
| Bản D: phần cú đập tới sau đường chuyền nhanh | không chơi | 15% | 22% | 35% |
| Bản D: cú đập sau chuyền nhanh / sau chuyền thường ăn điểm | – / 64% | 61% / 51% | 36% / 42% | 52% / 21% |

Bài chuyền nhanh có ích nhất ở đội 6 người, nơi cú đập sau đường chuyền thường gặp trung bình 1,3 tay chắn; ở đội 3 và 4 người hàng chắn vốn mỏng (0,4 và 0,9 tay) nên khác biệt nhỏ, có khi còn nằm trong sai số của phép đo. Không cú đập nào sau đường chuyền nhanh gặp tay chắn.

Những cách đã thử để cú đập không gặp tay chắn dễ đỡ hơn, đều bỏ:

- Chuyền cách lưới 1,2 m như ba cấp kia: ở đội 3 và 4 người cú đập không gặp tay chắn ăn điểm khoảng 70% thay vì 78–89%, nhưng pha bóng dài thêm khoảng 2 giây và sân 2 người không đổi.
- Cho người đập ước lượng sai người đỡ kịp hay không: cú không gặp tay chắn gần như không đổi, chỉ cú đập trước tay chắn kém đi.
- Giảm lực đập: phải giảm tới 0,8 mới thấy rõ, khi đó pha bóng 6 người dài hơn cả bản B và cú phát cũng yếu theo.
- Chỉ giảm lực khi không thấy tay chắn: những cú đó chạm bóng sát lưới nên vẫn ăn điểm 63–100%, cao hơn cả cú đánh hết lực.

Pha bóng của Hell ngắn hơn cấp Khó ở mọi cỡ đội (Khó: 6,6 / 12,0 / 14,7 / 17,1 giây), và số điểm kết thúc bằng một lần chạm ba không đưa nổi bóng sang lưới vẫn dưới 1%. Ở đội 6 người, khoảng 29% cú đập của Hell chạm tay chắn (bản B: khoảng 40%). Đã thử cho Hell chuyền cả cho hàng sau lên đập: máy đập hợp lệ nhưng hỏng bóng nhiều hơn hẳn, nên chưa dùng.

### Tài khoản và cấp độ

Đăng ký ở `/register` bằng tên hiển thị, email và mật khẩu (ít nhất 8 ký tự). Quên mật khẩu thì xin thư ở `/forgot-password`: đường dẫn trong thư đăng nhập người dùng rồi đưa họ tới `/reset-password` để đặt mật khẩu mới. Trang xin thư trả lời như nhau dù email có tài khoản hay không. Mỗi tài khoản có một hồ sơ: tên hiển thị, tổng điểm kinh nghiệm, số trận đã đấu và đã thắng. Cấp độ không được lưu mà tính từ tổng điểm (`features/progress/levels.ts`): cấp 1 lên cấp 2 cần 100 điểm, mỗi cấp sau cần nhiều hơn cấp trước và mức tăng cũng lớn dần (`100 + 40·(cấp − 1) + (cấp − 1)²`), cấp tối đa là 100 với tổng cộng 522.489 điểm. Cấp độ chỉ để ghi nhận, không làm nhân vật mạnh lên: chỉ số vẫn theo giới hạn chung.

Điểm kinh nghiệm chỉ đến từ những trận **đánh trọn** ở `/match`, cho tài khoản đang đăng nhập (`features/progress/match-xp.ts`):

| Phần | Cách tính |
| --- | --- |
| Độ dài trận | 2 điểm cho mỗi điểm số của cả hai đội, nên trận nhiều set hay set giằng co thì được nhiều hơn |
| Thành tích của người chơi | Ghi điểm 6, phát ăn điểm 10, chắn ăn điểm 8, mỗi cú chạm bóng hợp lệ 1, nhịp hoàn hảo thêm 1, mỗi lỗi trừ 3. Không âm và không vượt phần độ dài trận |
| Loại trận | Đấu với người 100%, đấu với máy Hell 100%, Khó 80%, Vừa 60%, Dễ 40%. Xem máy đấu không có điểm |
| Kết quả | Thắng nhận đủ, thua nhận một nửa |
| Treo máy | Cả trận không chạm bóng hợp lệ lần nào thì trận được 0 điểm, dù thắng hay thua. Trận vẫn vào lịch sử |

Ví dụ: thắng một set 15–10 với máy mức Vừa, không tính thành tích, được `2 × 25 × 60% = 30` điểm; thua đúng trận đó được 15. Bỏ trận giữa chừng hoặc đối thủ rời phòng thì không có điểm. Phát bóng cũng là một cú chạm, nên mức tối thiểu này (`XP_RULES.minTouches`) chỉ chặn người đứng yên chờ hết trận. Thành tích chỉ tính cho cầu thủ bạn đang điều khiển lúc chạm bóng (`MatchWorld.stats`); điểm do đồng đội máy ghi không tính cho bạn.

Trận xong, trình duyệt gửi tỉ số từng set và thành tích lên hàm `record_match` trong database. Hàm này tự tính lại điểm, nên con số trình duyệt hiện trước chỉ để xem. Nó từ chối tỉ số không phải một trận đã xong theo đúng thể thức, thành tích không khớp nổi với tỉ số, trận gửi lặp (mỗi mã trận chỉ được cộng một lần) và trận kết thúc quá sát trận trước (mỗi điểm số ít nhất 5 giây). Người chơi chỉ đọc được hồ sơ và lịch sử trận của chính mình, chỉ sửa được tên hiển thị; điểm kinh nghiệm chỉ đổi qua hàm này.

> Mỗi máy tự mô phỏng trận đấu, nên máy chủ không chứng minh được một trận đã thật sự diễn ra: nó chỉ chặn số liệu vô lý và giới hạn tốc độ kiếm điểm. Nếu sau này cấp độ có giá trị thật (xếp hạng, phần thưởng) thì cần một máy chủ làm trọng tài.

Công thức có ở hai nơi: `XP_RULES` trong `match-xp.ts` và các hằng số `c_*` trong migration. `match-xp.test.ts` so hai bên với nhau, nên đổi một bên mà quên bên kia thì test báo. Đổi công thức trên máy chủ bằng một migration mới chứa lại cả hàm `record_match`.

**Cài đặt Supabase** (làm một lần cho mỗi project):

1. Chạy mọi migration trong `supabase/migrations` theo thứ tự tên file: `pnpm supabase link --project-ref <mã project>` rồi `pnpm supabase db push`, hoặc dán nội dung từng file vào SQL Editor. Tài khoản tạo từ trước cũng được cấp hồ sơ. Mỗi lần có file mới thì chạy thêm file đó.
2. Authentication > Sign In / Providers: bật Email. Bật "Confirm email" thì người đăng ký phải bấm đường dẫn trong thư rồi mới chơi có điểm; tắt thì đăng ký xong là vào luôn.
3. Authentication > URL Configuration: đặt Site URL là domain chính thức. Chạy local hoặc dùng domain xem thử thì thêm vào Redirect URLs, ví dụ `http://localhost:3000/**`. Thư xác nhận và thư đặt lại mật khẩu đều dẫn người dùng về `/auth/confirm`.
4. Dịch vụ gửi thư có sẵn của Supabase chỉ gửi cho thành viên của tổ chức và giới hạn vài thư mỗi giờ. Mở đăng ký cho người ngoài thì cấu hình SMTP riêng ở Authentication > Emails.

Với mẫu thư mặc định của Supabase, đường dẫn trong thư chỉ dùng được trên đúng trình duyệt đã gửi yêu cầu. Mở trên máy khác thì thư xác nhận vẫn xác nhận được email (người dùng đăng nhập lại bằng mật khẩu), còn thư đặt lại mật khẩu thì phải xin lại. Muốn mở trên máy nào cũng được thì sửa mẫu thư ở Authentication > Emails để đường dẫn trỏ thẳng về ứng dụng: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=signup` cho thư xác nhận và `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/reset-password` cho thư đặt lại mật khẩu.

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
