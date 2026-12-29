import Link from "next/link";
import { ROUTES } from "@/config/routes";
import { Key, KeyGuide } from "@/features/gameplay/hud/key-guide";
import type { Playground } from "./create-playground";
import { FEEDS } from "./feeds";

/** Tab chơi tự do: gọi bóng vào cuộc và hướng dẫn điều khiển. */
export function PlayPanel({ playground, onStart }: { playground: Playground; onStart: () => void }) {
  const run = (action: () => void) => () => {
    action();
    onStart();
  };
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 text-sm">
      <h2 className="py-2 font-semibold text-amber-300">Gọi bóng</h2>
      <ul>
        {FEEDS.map(({ id, key, label }) => (
          <li key={id}>
            <button
              type="button"
              onClick={run(() => playground.feed(id))}
              className="flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left -outline-offset-2 hover:bg-white/10 focus-visible:outline-2"
            >
              <Key>{key}</Key>
              {label}
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-2 px-2 text-white/75">
        Vòng báo điểm rơi chỉ hiện trong 1,5 giây đầu sau khi đối thủ chạm bóng rồi tắt. Hãy nhớ vị trí rồi chạy tới đón. Gọi đồng đội chuyền thì chạy lên lưới ngay.
      </p>

      <h2 className="mt-3 border-t border-white/15 pt-3 pb-2 font-semibold text-amber-300">Điều khiển</h2>
      <div className="px-2">
        <KeyGuide />
        <p className="mt-2 text-white/75">Bóng nằm gần thì bấm chuột để chạy tới nhặt.</p>
      </div>

      <button
        type="button"
        onClick={run(playground.reset)}
        className="mt-4 w-full rounded-md border border-white/30 py-1.5 outline-offset-2 hover:bg-white/10 focus-visible:outline-2"
      >
        Đặt lại sân
      </button>
      <Link href={ROUTES.arena} className="mt-3 block text-center underline underline-offset-4 opacity-80 hover:opacity-100">
        Xem nhà thi đấu
      </Link>
    </div>
  );
}
