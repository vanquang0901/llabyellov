# Volleyball

Next.js 16.5 (App Router, `src/`), pnpm, Supabase, deploy trên Vercel.

## Chạy local

Cần Node 24 và pnpm 12.

```bash
pnpm install
cp .env.example .env.local   # điền URL và publishable key của Supabase
pnpm dev
```

App chưa có trang đăng ký. Tạo user trong Supabase Dashboard > Authentication > Users.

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
  app/(public)/         Trang chủ, /login
  app/(private)/        Trang cần đăng nhập
  app/apis/             API, prefix /apis
  features/arena/       Nhà thi đấu 3D (three.js), xem tại /arena
  features/ball/        Quả bóng: thông số, mô phỏng vật lý, model
  features/player/      Vận động viên: bộ xương, nhân vật nam và nữ, 87 động tác, chọn nhân vật
  features/gameplay/    Hệ điều khiển: phím, chuột, ngắm, lực, kỹ năng, chỉ số, HUD
  features/audio/       Âm thanh tạo bằng Web Audio, không cần file
  features/playground/  Sân thử động tác và bóng, xem tại /playground
  features/match/       Trận đấu: luật, máy xếp đội và đánh, đấu qua mạng, xem tại /match
  features/vfx/         Hiệu ứng: bụi, vệt bóng, chớp chạm bóng, rung camera
  lib/api/              publicRoute, privateRoute, ok, ApiError
  lib/auth/             requireUser, signIn, signOut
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

Tab "Chơi" có các nút gọi bóng, cũng bấm được bằng phím `1`–`5`: đối thủ phát, đối thủ đập, đối thủ đưa bóng bổng, đồng đội chuyền, lấy bóng để phát. Tab "Nhân vật" chọn nhân vật (nam hoặc nữ, kiểu tóc, màu tóc, màu da, màu áo, quần, giày, số áo), đổi vai và chỉ số. Tab "Phím" đổi phím, độ nhạy, âm lượng và mức đồ hoạ.

Nhân vật đã chọn được nhớ trong trình duyệt và dùng cho cả sân thử lẫn trận đấu. Ở sân thử, đồng đội mặc đồng phục của bạn và đối thủ mặc bộ khác hẳn màu; ai cũng cùng là nam hoặc nữ như nhân vật của bạn, năm đồng đội chia nhau đủ các kiểu tóc và không có hai người trùng cả kiểu tóc, màu tóc lẫn màu da (`playground/identities.ts`). Cách nhân vật được dựng, cách thêm kiểu tóc, màu, động tác và cảm xúc xem [features/player/README.md](src/features/player/README.md).

| Thao tác | Tác dụng |
| --- | --- |
| `W A S D`, `Shift` | Di chuyển, chạy nước rút |
| Rê chuột | Chọn chỗ bóng rơi |
| Giữ rồi thả chuột trái | Lấy lực rồi ra đòn, máy tự chọn đòn hợp với bóng |
| Chuột phải | Đòn phụ như chắn; bấm lúc đang lấy lực thì bỏ đòn |
| `Q E R T F G` kèm chuột | Tự chọn đòn, xem bảng ở cuối màn hình |
| `Cách` | Nhảy |
| `Ctrl` hoặc `X`, thêm `A` / `D` | Hạ thấp người, lao sang bên |
| `Tab`, `C`, `Esc` | Đổi người (chỉ trong trận), đổi góc nhìn, tạm dừng |
| `M` | Tắt, bật tiếng; cũng có nút trên thanh công cụ và ô "Tắt tiếng" trong phần cài đặt. Lựa chọn được nhớ, âm lượng giữ nguyên |

Bảng đầy đủ, kiến trúc và cách chỉnh thông số nằm trong [features/gameplay/README.md](src/features/gameplay/README.md). Vòng báo điểm rơi của bóng đối thủ chỉ hiện trong 1,5 giây đầu sau khi họ chạm bóng (`LANDING_HINT_SECONDS` trong `gameplay/court.ts`).

- **Vật lý bóng** nằm trong `ball/ball-simulation.ts`, chạy bước cố định 1/240 s và không dùng số ngẫu nhiên, nên cùng một cú đánh luôn cho cùng kết quả. Thông số ở `ball/ball-config.ts`.
- **Động tác** là dữ liệu trong `player/clips/`, mỗi nhóm một file. Mỗi động tác gồm các tư thế theo mốc thời gian, `contact` (thời điểm và bộ phận chạm bóng) và `shot` (hướng bóng đi). Thêm động tác mới vào đúng file nhóm là nó tự có trong danh sách và được test; nhớ sửa số lượng trong `clips.test.ts`.
- **Luật chơi thử** nằm trong `PlaygroundWorld` và `PlayerControl`, không phụ thuộc three.js renderer hay React nên test được không cần trình duyệt.
- **Kỹ năng** là bảng dữ liệu trong `gameplay/skills.ts`: tổ hợp phím, động tác, tầm với, khoảng lực. Cách chấm canh giờ và tính hướng bóng nằm trong `gameplay/strike.ts`.
- **Hiệu ứng** nằm trong `features/vfx/`, chỉ đọc sự kiện từ luật chơi và không bao giờ đổi vị trí bóng hay nhân vật. Mọi thông số ở `vfx-config.ts`, chọn chất lượng trong tab "Cài đặt". Cách thêm và chỉnh hiệu ứng xem [features/vfx/README.md](src/features/vfx/README.md).
- **Đồ hoạ** có bốn mức: Tự động, Thấp, Vừa, Cao, cùng trần khung hình mỗi giây: 30, 60 (mặc định) hoặc theo màn hình (`gameplay/graphics-settings.ts`). Để máy mát, mức Tự động không vẽ quá 3,4 triệu điểm ảnh (cửa sổ kín màn hình Retina thì hạ mật độ điểm ảnh xuống quanh 1,5), và trận máy đấu làm nền ở màn hình xếp đội chỉ vẽ 30 khung hình/giây. Mức Tự động bắt đầu ở mức cao; máy chậm kéo dài thì giảm độ phân giải trước, rồi tới bóng đổ, cuối cùng là hiệu ứng. Nó chỉ bắt đầu xét khi cảnh đã vẽ đều được vài giây và không tính những khung hình khựng lẻ loi, nên lúc tải cảnh và biên dịch shader không làm máy nhanh bị giảm chất lượng (`arena/frame-budget.ts`). Bậc đang dùng và nhịp khung hình đã học được giữ tới khi tải lại trang hoặc chọn mức khác. Mức đồ hoạ cũng là trần cho chất lượng hiệu ứng.

### Trận đấu

`/match` có ba chế độ: đấu với máy, đấu với bạn qua mạng và xem máy đấu. Mỗi đội 2, 3, 4 hoặc 6 người. Máy tự xếp đội: mỗi người trong danh sách có tám chỉ số, máy chọn người và vai sao cho tổng độ hợp cao nhất. Cách điều khiển giống sân thử động tác, thêm phím `Tab` để đổi người.

Cầu thủ máy nào cũng có tên, suy ra từ số áo và chỉ số nên cùng một đội hình thì tên không đổi, và trong một đội không ai trùng tên (`match/names.ts`, `match/lineup.ts`). Bảng "Đội hình do máy xếp" ghi tên cạnh vai trò. Trong trận, tên đồng đội nổi trên đầu họ (`match/name-tags.ts`); người đang được điều khiển không có nhãn vì đã có vòng dưới chân, và khi bạn đổi sang người khác thì nhân vật của bạn mang nhãn "Bạn". Đối thủ và trận xem máy đấu không có nhãn.

Mục "Người chơi" của màn hình thiết lập chọn nhân vật; trận đấu thử phía sau bảng mặc ngay ngoại hình vừa chọn và camera tới gần nhân vật của bạn. Camera cận cảnh luôn đứng ở nửa sân nhà nên lưới không bao giờ chắn giữa nó và nhân vật: người đứng xa lưới được nhìn từ phía trước mặt, càng gần lưới thì camera càng vòng sang bên cạnh. Nhân vật được đặt vào giữa phần màn hình bên phải bảng thiết lập; cửa sổ hẹp tới mức bảng phủ kín bề ngang thì giữ góc truyền hình (`match/camera-modes.ts`). Cả đội cùng là nam hoặc nữ theo nhân vật của bạn và mặc bộ đồng phục bạn chọn; đồng đội máy trùng số áo thì đổi số khác. Hai đội trùng hoặc gần màu áo thì đội kia tự đổi sang bộ khác hẳn; chấm màu cạnh tên mỗi đội trên bảng điểm là màu áo đội đó đang mặc trên sân. Sau mỗi điểm, đội thắng ăn mừng và đội thua tỏ ra thất vọng trong lúc chờ về đội hình; hết trận có động tác thắng và thua.

Đấu với bạn: một người bấm "Tạo phòng" rồi gửi mã 6 ký tự hoặc đường dẫn mời. Mỗi người điều khiển một đội, mỗi lúc một cầu thủ, những người còn lại là máy.

- **Luật** nằm trong `match-rules.ts` (điểm, set, xoay vòng) và `rally-rules.ts` (chạm bóng, lỗi). `MatchWorld` ghép luật, bóng và người thành một trận, không phụ thuộc trình duyệt nên test được cả trận. Chưa bắt lỗi chạm lưới và sai vị trí. Hàng sau định chắn hoặc đập từ trong vạch 3 m thì đòn bị chặn ngay lúc bấm, kèm lý do (`gameplay/action-rules.ts`). Đội hình trong trận chưa có libero; luật của libero thử được ở sân thử.
- **Máy chơi** bấm đúng những nút mà người chơi có: `BotTeam` quyết định ai làm gì, `BotAthlete` chạy tới và canh giờ. Trình độ là bảng số trong `bot-levels.ts`.
- **Đấu qua mạng** dùng Supabase Broadcast, không cần tạo bảng. Mỗi máy tự tính cả trận và là trọng tài cho nửa sân của mình; `net/match-relay.ts` chỉ gửi tư thế người, cú chạm bóng và phán quyết. Ngoại hình, tên và đồng phục của mỗi đội đi kèm đội hình lúc vào phòng; mỗi người thấy đội mình mặc bộ mình chọn. Động tác ăn mừng không được gửi đi: mỗi máy tự cho diễn từ phán quyết điểm. Đổi cấu trúc tin trong `net/messages.ts` thì tăng `PROTOCOL` (hiện là 4); hai máy khác bản không vào chung phòng được. Phòng mở cho bất kỳ ai có mã, nên đừng gửi thông tin cá nhân qua kênh này.
- **Lưu lượng**: mỗi người gửi khoảng 12 tin một giây trong lúc đấu. Kiểm tra hạn mức Realtime của gói Supabase trước khi mở cho nhiều người.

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
