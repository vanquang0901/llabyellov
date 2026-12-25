# Hệ điều khiển

Bàn phím và chuột cho sân thử (`/playground`) và trận đấu (`/match`). Hai nơi dùng chung mọi thứ trong thư mục này. Máy chơi cũng ra lệnh qua đúng `PlayerControl` mà người chơi dùng.

## Bảng điều khiển

Các phím trong bảng dưới đổi được trong mục "Điều khiển" (trận đấu) hoặc tab "Phím" (sân thử), trừ `Esc` luôn là tạm dừng và `1`–`5` luôn là gọi bóng. Cài đặt được nhớ trong trình duyệt.

Cùng bảng đó có mục **Âm thanh**: ô "Tắt tiếng" (phím `M`, hoặc nút trên thanh công cụ của trận và sân thử) và thanh âm lượng. Tắt tiếng không đụng tới âm lượng, nên bật lại là về mức cũ; `getLoudness` trong `input/bindings.ts` là mức thật sự phát ra.

Mục **Đồ hoạ** có bốn mức Tự động, Thấp, Vừa, Cao và trần khung hình mỗi giây: 30, 60 (mặc định) hoặc theo màn hình. Thời gian GPU gần như tỉ lệ với số điểm ảnh nhân số khung hình, nên có ba thứ giữ máy mát: trần khung hình (màn hình 120 Hz chỉ phải vẽ một nửa ở mức 60, một phần tư ở mức 30); trần điểm ảnh của mức Tự động (`AUTO_MAX_PIXELS`, 3,4 triệu: cửa sổ kín màn hình Retina vẽ ở mật độ quanh 1,5 thay cho 2, nhưng không bao giờ dưới 1); và cảnh chỉ làm nền sau bảng xếp đội vẽ nhiều nhất 30 khung hình/giây (`BACKDROP_FPS`, `stage.setBackdrop`). Các mức cố định không có trần điểm ảnh. Mức Tự động bắt đầu ở mức cao; máy chậm kéo dài thì giảm độ phân giải trước, rồi tới bóng đổ, cuối cùng là hiệu ứng, và bảng ghi rõ đang giảm những gì. Mức Thấp thay bóng đổ bằng bóng tròn dưới chân, tắt khử răng cưa và vẽ mọi vận động viên bằng lưới ít tam giác; mức Vừa chỉ dùng lưới đó cho người ở xa camera. Chuyển sang hoặc rời mức Thấp thì khử răng cưa đổi sau khi tải lại trang. Nút "Đặt lại mặc định" đưa cả phím, chuột, âm lượng lẫn đồ hoạ về mặc định.

Mức Tự động chọn bậc theo nhịp khung hình (`createAutoQuality` trong `../arena/frame-budget.ts`, các hằng số ở đầu tệp):

- Cảnh vừa dựng thì chưa xét: bỏ 1,5 giây đầu, rồi chờ tới khi vẽ đều liền 3 giây (không có khung hình nào dài hơn 2,5 lần trung vị của giây đó). Khựng mãi không dứt thì sau 15 giây vẫn xét.
- Nhịp của mỗi giây là trung bình các khung hình không khựng, nên vài khung hình dài vì tải dữ liệu, biên dịch shader hay dọn bộ nhớ không làm hạ bậc. Chậm hơn mức cho phép 15 % liền ba giây thì hạ một bậc, rồi chờ 1,5 giây trước khi đo tiếp.
- Êm liền 30 giây thì thử lên một bậc. Lên rồi phải êm tiếp đúng bằng quãng vừa chờ; lại chậm trong lúc đó là thử hỏng và lần thử sau phải chờ gấp đôi, tới 10 phút. Tải nặng tới cách quãng thưa hơn thế vẫn làm đổi bậc qua lại, mỗi chu kỳ một lần.
- Mức cho phép ban đầu là 60 khung hình/giây, hoặc 30 nếu người chơi đặt trần 30 (nhịp đó là đúng ý, không phải máy chậm). Cảnh đang làm nền thì không đo. Hạ hết bậc mà vẫn chậm thì nhịp đo được ở bậc cuối thành mức cho phép mới; nếu hạ bậc không nhanh hơn chút nào (màn hình 50 Hz, trình duyệt tự giới hạn 30 khung hình/giây) thì quay lại bậc ban đầu.
- Bậc đang dùng và mức cho phép đã học nằm trong `graphicsSettings` (`autoStep`, `getAutoBudget`), giữ tới khi tải lại trang, nên cảnh mở sau không phải dò lại. Chọn mức khác rồi quay lại Tự động thì đo lại từ đầu; đổi trần khung hình thì giữ bậc nhưng bỏ mức đã học.

| Phím mặc định | Tác dụng |
| --- | --- |
| `W A S D`, phím mũi tên | Di chuyển theo góc nhìn. Lùi về cuối sân thì nhân vật quay hẳn người lại chạy, nhanh như lúc lên lưới; đang giữ chuột lấy lực hoặc hạ thấp người thì vẫn nhìn bóng và đi giật lùi chậm |
| `Shift` | Chạy nước rút, tốn thể lực nhanh gấp ba chạy thường |
| `Cách` | Nhảy. Đang cầm bóng thì giữ để phát bóng nhảy |
| `Ctrl` hoặc `X` | Hạ thấp người, đỡ bóng thấp |
| `Ctrl` + `A` / `D` | Lao sang trái, phải |
| `Tab` | Đổi sang đồng đội gần bóng nhất, bấm tiếp để qua người khác (chỉ trong trận). Không nhận đồng đội đang phát bóng |
| `C` | Đổi góc nhìn |
| `Esc` hoặc `P` | Tạm dừng. Trận qua mạng không tạm dừng được |
| Rê chuột | Chọn chỗ bóng rơi |
| Chuột trái | Giữ để lấy lực, thả để ra đòn chính |
| Chuột phải | Đòn phụ. Bấm lúc đang lấy lực thì bỏ đòn |
| Con lăn | Đang lấy lực: thêm bớt xoáy. Lúc khác: phóng to, thu nhỏ |
| Kéo chuột giữa | Xoay góc nhìn (chuột phải cũng xoay được khi không có đòn phụ) |
| `1`–`5` | Gọi bóng (chỉ ở sân thử) |

Không giữ phím nào thì chuột trái là đòn máy chọn hộ theo tình huống. Giữ thêm một phím thì tự chọn đòn:

| Tình huống | Nút | Không phím | Q | E | R | T | F | G |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Trên sàn | Trái | Theo ngữ cảnh | Chuyền cao tay | Chuyền nhanh | Chuyền ngược | Cứu bóng một tay | Lao cứu bóng | Cứu sát sàn |
| | Phải | – | Chuyền bóng cao | Chuyền cứu bóng | Đỡ bóng cao | Đỡ khẩn cấp | Trượt cứu bóng | Đỡ tư thế quỳ |
| Hạ thấp | Trái | Đỡ bóng thấp | như trên sàn | | | | | |
| Đang nhảy | Trái | Đập hoặc chắn | Nhảy chuyền | Bỏ nhỏ | Đánh xoáy qua tay chắn | Bỏ bóng qua lưới | Đập nhẹ | Chuyền một tay |
| | Phải | Nhảy chắn | Đập chéo sân | Chắn giảm lực | Đập dọc biên | (Nhảy chắn) | Đập thẳng | (Nhảy chắn) |
| Cầm bóng | Trái | Phát cao tay | Phát không xoáy | Phát thấp tay | Phát nhảy không xoáy | Phát nhảy uy lực | Tung bóng | (Phát cao tay) |
| | Phải | – | – | – | – | – | – | Thả bóng (chỉ ở sân thử) |
| Bóng đã tung | Trái | Đập phát bóng | (Đập phát bóng) | | | | | |

Ô trong ngoặc là tổ hợp không có đòn riêng: nút chuột đó ra đòn "không phím" của cùng tình huống. Ô `–` là không ra đòn nào. `Cách` khi cầm bóng là "Phát bóng nhảy". Chắn đôi và chắn ba không có phím riêng: đồng đội giơ tay sát bên thì cú chắn tự thành chắn đôi, chắn ba. Đang giơ tay thì giữ `A` / `D` để lái sang bên.

**Phát bóng** bấm hai lần: giữ và thả để chọn lực rồi tung bóng, bấm lần nữa khi bóng rơi tới tay.

**Đập bóng**: `Cách` để nhảy, giữ chuột trái lấy lực, thả khi bóng tới tay. Trên không lực đầy sau 0,3 giây giữ chuột (`POWER_CONFIG.chargeSeconds`). Chạy đà về phía lưới rồi mới nhảy thì đà chạy được cộng thẳng vào lực, tới nửa thanh lực khi chạy hết đà (`HUMAN_ASSIST.runUp`): chạy đà, nhảy, gõ chuột một cái là đã vào mức Mạnh; giữ thêm chừng 0,15 giây là đầy. Đứng nhảy tại chỗ thì phải giữ chuột đủ lâu. Phần cộng này chỉ dành cho người ngồi trước máy và chỉ cho cú đập, không cho nhảy chuyền hay bỏ nhỏ.

Lực quyết định tốc độ bóng, và cú đập mạnh phải ra bóng mạnh (`DRIVE` trong `strike.ts`). Lực Nhẹ (tới 30%): bóng rơi đúng chỗ ngắm, không qua được lưới ở tốc độ đó thì đi chậm và bổng hơn. Lực càng quá mức đó thì bóng càng được rơi sâu hơn chỗ ngắm, theo đúng hướng đã ngắm, để giữ nguyên tốc độ; từ 60% trở lên thì được lùi sâu tới sát vạch cuối sân (chừa lại bằng bán kính lệch, ít nhất 0,5 m). Chỉ khi rơi sâu hết mức mà vẫn không qua được lưới, bóng mới phải chậm lại. Vì vậy ngắm gần lưới mà đập hết lực thì bóng không thành quả bổng 27 km/h như trước mà đi 112 km/h và rơi sâu hơn; muốn bóng rơi ngắn thì đập nhẹ hoặc dùng bỏ nhỏ. Đường bóng và vòng sai số trên sân vẽ đúng chỗ bóng sẽ rơi theo lực đang giữ. Máy chịu cùng luật này.

**Tự tung bóng rồi nhảy đập** (`F` + chuột trái khi cầm bóng) là cú phát nặng và xoáy nhất, nhưng mọi nhịp đều do người chơi tự canh:

1. Giữ `F`, giữ chuột trái để chọn quả tung: giữ càng lâu bóng càng bổng (đỉnh từ 3,4 tới 6,6 m) và rơi càng xa (0,5 tới 2,8 m) về phía con trỏ. Con trỏ ở gần hơn tầm đó thì bóng rơi đúng chỗ con trỏ, nên muốn tung bổng mà gần thì chỉ sát chân. Đường bóng tung và chỗ rơi hiện ngay trên sân.
2. Thả chuột để tung. Bóng rời tay thì chạy đà theo nó (`W A S D`, `Shift`); phần đường bóng còn lại vẫn hiện trên sân.
3. `Cách` để nhảy, rồi giữ và thả chuột trái như một cú đập: thả đúng lúc bóng rơi ngang tầm tay thì được chấm Hoàn hảo.

Chạy đà càng nhanh về phía lưới lúc giậm nhảy thì cú đập càng nặng, càng xoáy và nhảy càng cao; đứng nhảy tại chỗ chỉ còn 82% (`FREE_TOSS` trong `player-control.ts`). Trong trận, chân chưa rời sàn thì chưa được bước qua vạch cuối sân, mỗi quả tung chỉ được nhảy một lần, và không đập trúng thì bóng rơi xuống là lỗi phát bóng. Máy không dùng cú phát này.

Trình duyệt giữ riêng vài tổ hợp với `Ctrl` mà trang web không chặn được: `Ctrl + W` (đóng tab) và `Ctrl + T` (mở tab) trên Windows và Linux, `Ctrl + Tab` (đổi tab) trên mọi máy. Khi cần hạ thấp người kèm một phím khác thì dùng `X` thay cho `Ctrl`.

Libero chỉ chọn được ở sân thử (tab "Nhân vật"); đội hình trong trận chưa có libero. Con lăn không có tác dụng với hai cú phát không xoáy.

Vài điều về lúc phím và chuột không ra đòn:

- Đang lấy lực mà cửa sổ mất tiêu điểm, hoặc thả nút trong lúc tạm dừng, thì đòn bị bỏ chứ không tự bắn ra.
- Hết trận, đang tạm dừng hoặc chỉ xem máy đấu thì các phím chơi (kể cả `Tab`, mũi tên, `Cách`) được trả lại cho trang để bấm nút và cuộn bảng; chỉ tạm dừng và đổi góc nhìn còn ăn.
- Trận qua mạng không tạm dừng được nên `Tab` luôn là đổi người; các nút trên thanh công cụ lúc đó bấm bằng chuột.
- Tới lượt mình phát mà hết giờ về đội hình thì máy dắt người phát ra vạch; trong mấy giây đó nhảy, lao và chuột chưa có tác dụng.

## Kiến trúc

```
bàn phím, chuột ──> input/ ──> PlayerControl ──> Court (sân thử hoặc trận đấu) ──> bóng
                                   │  ▲
                        PlayState, │  │ luật, nhắm, lực, thể lực, chỉ số
                      TargetState  ▼
                       HUD, vòng ngắm, âm thanh
```

| Việc | Tệp |
| --- | --- |
| Phím, chuột, đổi phím, độ nhạy | `input/` (`bindings.ts` là bảng phím mặc định, `settings-store.ts` lưu cài đặt) |
| Giao diện giữa nhập liệu và nhân vật | `input/controllable.ts` |
| Di chuyển, chạy, quay người | `actor-motion.ts` |
| Chọn đòn theo ngữ cảnh, luật cho phép | `action-rules.ts` |
| Bảng đòn | `skills.ts` |
| Ngắm, vùng hợp lệ, độ lệch | `targeting.ts` |
| Lấy lực, bốn mức lực | `power.ts` |
| Động tác mạnh nhẹ theo lực | `swing-ease.ts` |
| Canh giờ và vận tốc đánh bóng | `strike.ts`, `shot.ts` |
| Đường bóng dự đoán | `flight-path.ts` |
| Chỉ số, kiểu vận động viên, thể lực | `attributes.ts`, `player-styles.ts`, `stamina.ts` |
| Ghép tất cả cho một người | `player-control.ts` |
| Giao diện | `hud/`, `target-guide.ts` |
| Mức đồ hoạ, bậc của chế độ tự động | `graphics-settings.ts` |
| Chế độ tự động chọn bậc theo nhịp khung hình, trần khung hình | `../arena/frame-budget.ts` |
| Hiển thị một người: trộn động tác, chuyển tiếp, giật mình, khung va chạm | `athlete-view.ts` |
| Cả dàn người của một cảnh: đổi ngoại hình, mức chi tiết, bóng đổ | `athlete-cast.ts` |
| Nhân vật: hình dáng, động tác, chọn nhân vật | `../player/` ([README](../player/README.md)) |
| Âm thanh | `../audio/` |

Nhập liệu không biết luật: nó chỉ gọi `press`, `release`, `startJump`, `dive`… trên một `Controllable`. `PlayerControl` không biết trình duyệt nên test được không cần chuột thật. `Court` là phần mà sân thử và trận đấu tự cài đặt.

### Một cú đánh đi qua những bước nào

1. Bấm chuột: `getSkill` chọn đòn, `getBlockReason` kiểm tra luật. Không được phép thì báo lý do, không vung tay. Đòn máy chọn hộ (`pickByContext`) luôn là đòn đứng; chỉ khi bóng ở sân mình, đứng không tới mà lao thì kịp, nó mới chọn lao người. Cú lao không chỉ hướng về lưới: `getStrikeFacings` trong `player-control.ts` cho người quay thẳng về chỗ bóng rơi xuống tầm tay (`getChasePoint`), nên bóng rơi sau lưng hay chéo sau lưng (đồng đội chuyền hỏng, bóng bật ra sau) vẫn lao theo cứu được; bóng cứu lên vẫn bay theo hướng ngắm. Bóng ở sau lưng quá `CHASE_BEHIND` thì thử hướng đó trước, còn lại thử lao về lưới trước. Đang nhảy mà luật cấm cả đập lẫn chắn (hàng sau, libero) thì đòn mặc định là nhảy chuyền.
2. Giữ chuột: lực tăng đều. Mỗi khung hình, `getTarget()` đưa con trỏ về vùng hợp lệ rồi chạy thử cú đánh bằng chính `BallSimulation` để vẽ đường bóng. Chỗ ngắm xa hơn tầm của đòn thì thanh lực ghi "Quá tầm" (`isOutOfRange`). Bóng sẽ vòng ra ngoài cọc giới hạn thì báo luôn là ra ngoài.

   Thanh lực (`hud/power-meter.tsx`) là một dải nhỏ để không che sân: bốn đoạn ứng với bốn mức lực, đoạn càng cao thì mức càng mạnh, và phần đã đầy đổi màu theo mức đang đạt. Vạch trắng là lực vừa đủ để bóng tới chỗ ngắm; đoạn có sọc chéo là vùng bóng dễ lệch. Quá tầm thì vạch đổi sang màu cam và nằm ở cuối thanh. Bên phải là mức xoáy (mũi tên và con số) và phần trăm lực. Mọi thông tin đó cũng được đọc thành chữ cho trình đọc màn hình.
3. Thả chuột: đòn do máy chọn mà với không tới bóng thì đổi sang đòn cứu bóng còn kịp (`RESCUES`).
4. Đúng bước vật lý tay chạm bóng, `planShot` tính vận tốc phóng từ lực, chỗ ngắm, chỗ chạm, chỉ số và xoáy. Bóng nhận vận tốc và xoáy đó, không bao giờ bị đặt sang chỗ khác.
5. Thu người, đứng dậy. Trong lúc đó chưa ra đòn tiếp được, kể cả nhảy lại ngay lúc vừa chạm đất.

Người ngồi trước máy được nới vùng chạm bóng (`HUMAN_ASSIST` trong `player-control.ts`): tầm với của mọi đòn, kể cả bề ngang tay chắn, nhân 1,6; bóng được cao hơn hoặc thấp hơn tầm tay gấp rưỡi (0,36 m thay cho 0,24 m), tay chắn cũng cao và dài hơn gấp rưỡi. Nhịp thả chuột được nới 1,75 lần: thả sớm thì người đứng chờ bóng tới 0,52 giây (máy là 0,34 giây), thả muộn thì vung gấp trong 0,025 giây (máy là 0,04 giây), riêng lao và trượt phải diễn cả người nên không vung gấp hơn được. Lần bấm thứ hai khi phát được tính từ 0,56 giây trước tới 0,12 giây sau lúc tay chạm bóng (máy là 0,32 và 0,07 giây). Mốc chấm nhịp nới 1,6 lần (`grade`): lệch tới 0,08 giây vẫn là Hoàn hảo, tới 0,16 giây vẫn là Tốt (máy là 0,05 và 0,1 giây, chưa tính chỉ số phản xạ). Phần bóng đi dài, ngắn và lệch hướng vì lệch nhịp cũng tính trên độ lệch đã chia 1,6, nên cùng một độ lệch thì bóng của người chơi rơi gần chỗ ngắm hơn. Con số lệch nhịp báo trên màn hình vẫn là số thật. Phần nới đi theo người đang được điều khiển (`isAssisted`): bấm `Tab` thì người mới có, người cũ mất. Đồng đội máy và đối thủ máy không được nới, và đòn máy chọn hộ tính theo đúng tầm tay đã nới. Sân thử cũng nới như trong trận. Bóng vẫn chỉ nhận vận tốc tại chỗ nó đang bay, không bị kéo về tay.

Động tác đổi theo lực: lực càng nhẹ thì `swing-ease.ts` càng kéo tay và thân về tư thế chạm bóng của chính động tác đó trong đoạn lấy đà ngay trước lúc chạm và đoạn vung theo ngay sau (`POWER_CONFIG.softestSwing` là mức nhẹ nhất), nên đánh nhẹ thì lấy đà nông và vung ngắn, đánh mạnh thì vung trọn. Thời điểm chạm, chỗ chạm, bước chân và tư thế đúng lúc chạm bóng không đổi. Đệm bóng, đỡ bóng thấp và phần lấy đà của các cú chuyền vốn ít vung tay nên khác biệt giữa các mức lực rất nhỏ. Đội bên kia trong trận qua mạng luôn được vẽ ở mức vung trọn.

Phát bóng nhảy: đứng gần vạch cuối sân thì bước đà tự ngắn lại để giậm nhảy vẫn ở sau vạch; đường ngắm tính theo đúng quãng đà đã rút. Lao người dừng lại ở rào chắn quanh sân.

Đổi từ động tác này sang động tác khác thì `athlete-view.ts` chuyển tiếp theo quán tính: phần lệch giữa tư thế đang hiển thị và tư thế mới được giữ lại cùng vận tốc của nó rồi tắt dần, nên tay đang vung hay người đang hạ xuống vẫn đi tiếp theo đà chứ không khựng lại. Cú giật mình khi bóng đập vào người là một lớp cộng thêm chỉ để nhìn: nó không lọt vào tư thế dùng cho khung va chạm và chỗ chạm bóng. Bóng trúng người giữa lúc đang vung tay thì cú giật tắt dần và hết hẳn trước lúc tay chạm bóng (`clear` và `gone` trong `FLINCH`).

Rảnh tay mà lùi về cuối sân nhanh hơn `TURN_BACK_SPEED` thì nhân vật quay hẳn người theo hướng chạy (`getIdleFacing`), kể cả cầu thủ máy, và chạy với tốc độ như lên lưới (`SPEEDS.run`). Đang giữ chuột lấy lực thì dáng chạy đổi sang `guard`: mặt vẫn theo hướng ngắm, lùi là đi giật lùi tối đa 3 m/s. Hạ thấp người cũng không quay lưng lại bóng. Dừng lại thì quay về nhìn bóng.

Dáng chạy trộn theo vận tốc. Hãm đà hay đổi chiều thì vận tốc thật mất rất nhanh, nên `actor-motion.ts` giữ lại cho dáng chạy phần tốc độ vừa mất rồi cho nó tan dần (`MOMENTUM`): tư thế không sụp từ chạy về đứng trong vài khung hình, còn nhịp chân vẫn tính theo vận tốc thật. Rời dáng đi bộ cũng từ từ (`STROLL.response`), và đang chạy nước rút nhanh hơn `CUT.sprint` mà đổi hướng thì giữ nguyên nhịp chân. Lệnh mới cắt ngang một động tác cảm xúc thì chuyển tiếp dài ít nhất `REACTION_FADE`.

Đầu và cổ quay theo bóng trong giới hạn `LOOK` của `athlete-view.ts`: sang mỗi bên 55°, cúi 30° và ngẩng 40° so với phương ngang, không ngửa quá 75° so với ngực; càng gần giới hạn thì quay càng chậm chứ không khựng lại, bóng ở hẳn sau lưng thì thôi nhìn. Clip tự đưa đầu ra ngoài giới hạn thì giữ nguyên. Khung va chạm của đầu là một capsule theo hộp sọ đang vẽ (`SKULL`, lấy từ `HEAD` trong `../player/face.ts`), vì đầu vẽ to hơn khung xương. Mỗi người thở và đung đưa theo nhịp riêng suy ra từ số áo và màu áo (`getRhythm`), nên hai đội không nhún cùng nhau.

Đường dự đoán và cú đánh thật dùng cùng một phép tính, có cả trọng lực, lực cản, xoáy và lưới. Vòng tròn sai số là mức lệch khi thả đúng nhịp; thả lệch nhịp (chỉ được chấm "Tốt", "Sớm" hay "Muộn") thì bóng lệch xa hơn vòng đó. Cú chắn có đường bóng dự đoán nhưng chỉ hiện trong khoảnh khắc từ lúc đối thủ đập tới lúc bóng chạm tay (khoảng 0,06 giây với cú đập mạnh), vì trước đó chưa biết bóng đi đường nào. Cú chắn chỉ có đường bóng dự đoán, không có vòng sai số, vì bóng bật ra tuỳ chỗ nó gặp tay.

Không cú nào chính xác tuyệt đối: chuyền, đỡ, phát và đập đúng nhịp, lực vừa phải, chỉ số trung bình thì bóng vẫn rơi lệch chỗ ngắm tới 0,5 m (`SCATTER`); bỏ nhỏ lệch tới 0,4 m, lao cứu bóng tới 0,7 m. Chỉ số chính xác, mức chấm nhịp, lực quá tay và độ mệt nhân thêm vào con số đó.

**Thể lực** (`stamina.ts`): bóng đang trong cuộc thì thể lực chỉ có vơi dần, không hồi lại. Mỗi động tác tốn một mức riêng (`STAMINA_CONFIG`): chạy thường 2,7% mỗi giây, chạy nước rút 9% mỗi giây, nhảy 6%, đập hết lực 10,5%, phát 9%, lao cứu bóng 15%, chắn và bỏ nhỏ 3%, đệm 2,25%, chuyền 1,5%; đánh nhẹ thì tốn ít hơn, chỉ số sức bền cao thì tốn ít hơn nữa. Thể lực vơi tới đâu thì người đó yếu đi tới đó, theo đúng tỉ lệ: cạn hẳn thì chạy chậm 30%, phản xạ kém 35% (người chơi: khoảng lệch nhịp còn được chấm hoàn hảo hẹp lại chừng đó; máy: nhận ra đường bóng muộn hơn), nhảy thấp 20% và bóng lệch thêm 60%; còn nửa thể lực thì bằng một nửa các mức này. Cạn thể lực thì không chạy nước rút được nữa. Có đội ghi điểm là mọi người của cả hai đội đầy lại ngay (`applyVerdict` trong `match/match-world.ts`). Ở sân thử, bóng chạm sàn là hết một pha nên cũng đầy lại; lúc không có bóng trong cuộc thì đứng nghỉ sẽ hồi dần, chỉ chạy nước rút mới tốn.

**Chỉ số** (`attributes.ts`): tám chỉ số, mỗi chỉ số từ 0 tới 100 điểm; 60 điểm là mức trung tính, các con số trong tài liệu này đều tính ở mức đó. Người chơi tự chia điểm trong một giới hạn chung (`ATTRIBUTE_BUDGET`): tổng không quá 520 điểm (trung bình 65 mỗi chỉ số) và không chỉ số nào cao hơn chỉ số thấp nhất quá 20 điểm, nên muốn một chỉ số thật cao thì phải kéo cả những chỉ số còn lại lên theo, và không ai vừa dồn hết vào một điểm mạnh vừa bỏ trắng điểm yếu. `getPointRange` cho biết một chỉ số còn kéo được trong khoảng nào khi giữ nguyên các chỉ số khác, `setAttribute` ghim giá trị vào khoảng đó, `isWithinBudget` kiểm cả bộ. Bảng chỉnh (`hud/attributes-panel.tsx`) ghi số điểm đã dùng, khoảng được phép của từng thanh và tô dải đó ngay dưới thanh kéo. Năm kiểu vận động viên dựng sẵn (`player-styles.ts`) đều dùng vừa hết 520 điểm với độ chênh đúng 20. Cầu thủ máy lấy chỉ số ngẫu nhiên (`match/lineup.ts`) và không theo giới hạn này; ở trận qua mạng, đội hình có người chơi vượt giới hạn bị từ chối (`match/net/messages.ts`).

Bóng chạm sàn thì để lại một vệt tròn bán kính 7 cm (`BALL_MARK_RADIUS` trong `ball/ball-simulation.ts`), và trong hay ngoài xét theo vệt đó chứ không theo tâm bóng: vệt còn chạm vạch, dù chỉ sượt mép ngoài, là bóng trong sân (`getLineGap`, `isInBounds`). Vệt được vẽ ngay trên sàn, to đúng bằng vệt dùng để xét, kèm một vòng xanh (trong sân) hoặc đỏ (ngoài sân) để nhìn từ xa vẫn thấy; camera càng xa thì vòng càng to, còn chấm sẫm ở giữa luôn giữ đúng cỡ thật (`ball-effects.ts`); nó ở lại tới lượt phát sau, ở sân thử thì tới cú đánh hay quả bóng kế tiếp. Ở trận qua mạng, vệt đi kèm phán quyết: máy nào phán quyết pha bóng thì gửi luôn chỗ bóng chạm sàn và kết luận trong hay ngoài của mình, máy kia dùng đúng vệt đó thay cho vệt tự tính, nên hai đội luôn xem cùng một vệt và đọc cùng một kết quả. Quả bóng ở máy nhận còn chưa xuống tới sàn thì vệt chờ nó chạm sàn rồi mới hiện (lâu nhất 0,6 giây). Máy không phán quyết thấy bóng chạm sàn trước khi nghe tin thì vệt của nó chỉ là tạm: bên kia báo đã cứu được bóng là vệt bị xoá.

Mép trên màn hình có khung "Vệt bóng" đọc kết luận thành lời, như "Trong sân: vệt bóng chạm vạch" hay "Ngoài sân: vệt bóng cách vạch 4 cm" (từ một mét trở lên thì đọc theo mét). Bóng ra ngoài thì xa vạch tới đâu cũng báo; bóng trong sân thì chỉ báo khi tâm vệt cách mép sân không quá 45 cm. Bóng sát vạch có thêm hình soi cận cảnh nhìn từ trên xuống, đúng tỉ lệ với vạch sân, xoay theo hướng camera đang nhìn (phía xa camera nằm trên) để khớp với hình trên sân (`ball-mark.ts`, `hud/ball-mark-panel.tsx`).

Đội của người chơi mất điểm vì lỗi của chính mình (đánh ra ngoài, phát hỏng, để bóng rơi trên sân mình...) thì khung đó đổi thành "Bóng lỗi" kèm ai lỗi và lỗi gì, ví dụ "Huy (số 7): đánh bóng ra ngoài" hay "Bạn: phát bóng hỏng"; vệt bóng chỉ còn là dòng chú thích bên dưới, sát vạch thì vẫn có hình soi. Đối thủ lỗi, đối thủ ghi điểm, hay đang ngồi xem trận thì vẫn là "Vệt bóng" để hai đội xác nhận. Người mắc lỗi là người của đội thua đã chạm bóng sau cùng, hoặc người phát khi bóng chưa được phát đi (`getCulprit` trong `match/match-world.ts`); không quy được cho ai, như bóng tự bật vào người rồi ra ngoài, thì báo theo đội. Dòng báo điểm cũng ghi số áo người đó.

Chắn trúng không phải là ăn điểm chắc. Bóng bật khỏi tay tuỳ lực của cú đập tới và chỗ nó gặp tay (`planBlock`, `BLOCK_REBOUND` trong `player-control.ts`): bóng tới chậm hơn 10 m/s mà trúng giữa tay thì bị đè cắm xuống cách chỗ chạm chừng 2,2 m; cú đập càng mạnh (tới 26 m/s là hết mức) hoặc trúng càng lệch thì bóng bật ra xa hơn (tới 5,2 m) và chậm hơn, đội vừa đập còn kịp cứu. Bóng bật ra còn lệch ngẫu nhiên 0,25 tới 0,75 m quanh hướng tay đẩy. Hai người hai đội cùng với tới bóng trong một bước vật lý thì người ở bên lưới đang có bóng chạm trước (`MatchWorld.tick`).

## Chỉnh thông số

| Muốn chỉnh | Sửa ở đâu |
| --- | --- |
| Tốc độ nạp lực, mức bắt đầu khó kiểm soát, độ vung tay khi đánh nhẹ | `POWER_CONFIG` trong `power.ts` |
| Mốc bốn mức lực | `POWER_STAGES` trong `power.ts` |
| Độ lệch của từng loại đòn | `SCATTER`, `GRADE_SCATTER`, `LANE_SCATTER` trong `targeting.ts` |
| Từ mức lực nào cú đập giữ tốc độ và rơi sâu hơn chỗ ngắm | `DRIVE` trong `strike.ts` |
| Đà chạy cộng bao nhiêu lực cho cú đập của người chơi | `HUMAN_ASSIST.runUp` trong `player-control.ts` |
| Vệt bóng to bao nhiêu khi xét trong hay ngoài | `BALL_MARK_RADIUS` trong `ball/ball-simulation.ts` |
| Bóng bật khỏi tay chắn xa, nhanh và lệch tới đâu | `BLOCK` trong `skills.ts`, `BLOCK_REBOUND` trong `player-control.ts` |
| Quả bóng tự tung và phần thưởng của chạy đà | dòng "Tung bóng", "Đập phát bóng" trong `skills.ts`, `FREE_TOSS` trong `player-control.ts` |
| Mỗi chỉ số mạnh tới đâu | `SPREADS` trong `attributes.ts` |
| Người chơi được chia bao nhiêu điểm chỉ số, các chỉ số được chênh nhau bao nhiêu | `ATTRIBUTE_BUDGET` trong `attributes.ts` |
| Mỗi động tác tốn bao nhiêu thể lực, mệt thì chậm chân và kém phản xạ tới đâu | `STAMINA_CONFIG` trong `stamina.ts` |
| Tầm với, tầm bóng, tốc độ của một đòn | dòng của đòn đó trong `skills.ts` |
| Người chơi được nới vùng chạm bóng, nhịp thả chuột và mốc chấm nhịp bao nhiêu | `HUMAN_ASSIST` trong `player-control.ts` |
| Phím mặc định | `DEFAULT_BINDINGS` trong `input/bindings.ts` |
| Tiếng động | `../audio/sound-config.ts` |

**Thêm một đòn:** thêm một dòng vào `SKILLS` với tổ hợp phím chưa dùng và mã động tác trong `player/clips/`. Bảng đòn, luật, đường dự đoán và bài kiểm thử tự nhận đòn mới.

**Thêm một phím:** thêm vào `ACTION_LABELS` và `DEFAULT_BINDINGS`, rồi xử lý trong `input/keyboard.ts`. Bảng đổi phím tự có dòng mới.

## Kiểm thử

| Bài kiểm thử | Nội dung |
| --- | --- |
| `input/*.test.ts` | Phím, chuột, đổi phím, bấm chồng, mất tiêu điểm, cài đặt hỏng |
| `hud/play-hud.test.ts`, `target-guide.test.ts`, `ball-view.test.ts`, `../playground/play-panel.test.ts` | HUD, vòng ngắm, bóng trong tay, bảng hướng dẫn |
| `graphics-settings.test.ts`, `athlete-cast.test.ts`, `athlete-view.test.ts` | Mức đồ hoạ, đổi ngoại hình không sót tài nguyên, trộn động tác và giật mình |
| `../arena/frame-budget.test.ts`, `../arena/create-stage.test.ts` | Chế độ đồ hoạ tự động (lúc tải cảnh, khựng lẻ loi, máy chậm thật, tải nặng cách quãng, màn hình dưới 60 Hz), trần khung hình, cảnh chỉ vẽ lại khi có thay đổi |
| `../playground/control-system.test.ts` | Di chuyển, lao, ngắm, dự đoán, lực, ngữ cảnh, luật, chỉ số, bấm loạn |
| `../playground/gameplay.test.ts` | Từng đòn với bóng thật |
| `../playground/exercises.test.ts` | Tab Tập: mỗi đòn một bài, bấm đúng nhịp thì đạt, sai đòn, hụt, tạm ngưng và kết thúc bài |
| `attributes.test.ts`, `player-styles.test.ts` | Giới hạn chỉ số (tổng 520, chênh 20), kéo thanh nào cũng không vượt, kiểu vận động viên dựng sẵn |
| `../match/human-control.test.ts` | Đổi người, phát bóng, tự tung bóng rồi nhảy đập, chắn đôi, chắn ba, bóng bật khỏi tay chắn, luật chạm bóng, hàng trước hàng sau |
| `../match/net/match-relay.test.ts` | Hai máy đấu qua mạng giả: trễ, rớt tin, mất mạng, lệch tỉ số |
| `../audio/create-audio.test.ts` | Âm thanh |
