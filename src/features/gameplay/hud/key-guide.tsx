import type { ReactNode } from "react";
import type { ActionId } from "../input/bindings";
import { getKeyLabel, useControlSettings } from "../input/settings-store";
import { getMouseSide, SIDE_LABELS } from "./mouse-icon";

/** Một phím hoặc nút chuột trong lời hướng dẫn. */
export const Key = ({ children }: { children: ReactNode }) => (
  <kbd className="rounded border border-white/30 px-1.5 py-0.5 font-sans text-xs whitespace-nowrap">{children}</kbd>
);

/**
 * Cách điều khiển, luôn ghi đúng phím mà người chơi đang gán. `canSwitch` là có đồng đội để đổi sang;
 * `canPause` là trận này tạm dừng được (trận qua mạng thì không, nên không nhắc phím đó).
 */
export function KeyGuide({ canSwitch = false, canPause = true }: { canSwitch?: boolean; canPause?: boolean }) {
  const { bindings, isMouseSwapped } = useControlSettings();
  const getKeys = (...actions: ActionId[]) => actions.map((action) => getKeyLabel(bindings[action][0]));
  const [main, other] = (["primary", "secondary"] as const).map((button) => SIDE_LABELS[getMouseSide(button, isMouseSwapped)]);
  const [left, right] = getKeys("left", "right");

  const rows: { keys: string[]; label: string }[] = [
    { keys: getKeys("forward", "left", "back", "right"), label: "Di chuyển theo góc nhìn. Lùi về cuối sân thì quay người lại chạy" },
    { keys: getKeys("sprint"), label: "Giữ để chạy nước rút, tốn thể lực" },
    { keys: getKeys("jump"), label: "Nhảy; chạy đà rồi nhảy thì đập mạnh hơn. Đang cầm bóng thì giữ để phát bóng nhảy" },
    { keys: getKeys("crouch"), label: `Hạ thấp người để đỡ bóng thấp; kèm ${left} hoặc ${right} để lao sang bên` },
    { keys: ["Rê chuột"], label: "Chọn chỗ bóng rơi" },
    { keys: [main], label: "Giữ để lấy lực, thả khi bóng vừa tới tay. Máy tự chọn đòn hợp với bóng" },
    { keys: [other], label: "Đòn phụ như chuyền, chắn; bấm lúc đang lấy lực để bỏ đòn" },
    { keys: getKeys("skillQ", "skillE", "skillR", "skillT", "skillF", "skillG"), label: "Giữ kèm nút chuột để tự chọn đòn" },
    { keys: ["Con lăn"], label: "Đang lấy lực thì thêm bớt xoáy, lúc khác thì phóng to thu nhỏ" },
    { keys: ["Chuột giữa"], label: "Kéo để xoay góc nhìn" },
    ...(canSwitch ? [{ keys: getKeys("switchPlayer"), label: "Đổi sang đồng đội gần bóng nhất, bấm tiếp để qua người khác" }] : []),
    { keys: getKeys("camera"), label: "Đổi góc nhìn" },
    { keys: getKeys("mute"), label: "Tắt, bật tiếng" },
    ...(canPause ? [{ keys: bindings.pause.map(getKeyLabel), label: "Tạm dừng" }] : []),
  ];
  return (
    <div className="text-sm">
      <p className="hidden pb-2 text-white/75 pointer-coarse:block">Phần này cần chuột và bàn phím.</p>
      <dl className="space-y-2">
        {rows.map(({ keys, label }) => (
          <div key={label}>
            <dt className="flex flex-wrap gap-1">{keys.map((key) => <Key key={key}>{key}</Key>)}</dt>
            <dd className="mt-0.5 text-white/85">{label}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-white/75">
        Phát bóng: giữ {main.toLowerCase()} để lấy lực, thả ra để tung, bấm lần nữa khi bóng rơi tới tay.
      </p>
    </div>
  );
}
