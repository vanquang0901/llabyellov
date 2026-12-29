import Link from "next/link";
import { ROUTES } from "@/config/routes";
import type { Account } from "./account";
import { LevelMeter } from "./level-meter";

const LINK = "font-semibold text-amber-300 underline underline-offset-4 outline-offset-2 hover:text-amber-200 focus-visible:outline-2";
const LOGIN_HREF = `${ROUTES.login}?next=${encodeURIComponent(ROUTES.match)}`;
const REGISTER_HREF = `${ROUTES.register}?next=${encodeURIComponent(ROUTES.match)}`;

/** Dải tài khoản ở màn chuẩn bị trận: cấp độ của người đã đăng nhập, hoặc lời nhắc đăng nhập để được tính điểm. */
export function AccountStrip({ account }: { account: Account }) {
  if (account.status === "loading") return <p className="text-white/65">Đang kiểm tra tài khoản…</p>;
  if (account.status === "ready") {
    return (
      <div className="flex flex-col gap-1">
        <LevelMeter xp={account.profile.xp} name={account.profile.displayName} />
        <p className="text-xs text-white/65">
          Đánh xong trận là được cộng điểm kinh nghiệm; thua thì nhận một nửa.{" "}
          <Link href={ROUTES.dashboard} className={LINK}>Hồ sơ</Link>
        </p>
      </div>
    );
  }
  if (account.status === "unavailable") return <p className="text-white/75">Chưa đọc được cấp độ của tài khoản. Trận đấu vẫn chơi được bình thường.</p>;
  return (
    <p className="text-white/85">
      Chưa đăng nhập: trận đấu không được tính điểm kinh nghiệm.{" "}
      <Link href={LOGIN_HREF} className={LINK}>Đăng nhập</Link> · <Link href={REGISTER_HREF} className={LINK}>Tạo tài khoản</Link>
    </p>
  );
}
