import { useState, type FormEvent } from "react";
import { CODE_LENGTH, CODE_PATTERN, type CloseReason, type RoomState } from "./net/room";

const CLOSE_LABELS: Record<CloseReason, string> = {
  notFound: "Không tìm thấy phòng này. Kiểm tra lại mã, và chủ phòng phải đang mở trang.",
  full: "Phòng này đã đủ hai người.",
  left: "Đối thủ đã rời phòng.",
  failed: "Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.",
  version: "Hai máy đang mở hai phiên bản khác nhau. Cả hai hãy tải lại trang.",
};

const PRIMARY = "rounded-md bg-amber-300 px-4 py-2.5 font-semibold text-slate-900 outline-offset-2 hover:bg-amber-200 focus-visible:outline-2 disabled:opacity-50";
const SECONDARY = "rounded-md bg-white/10 px-4 py-2 outline-offset-2 hover:bg-white/20 focus-visible:outline-2 disabled:opacity-50";

type Pending = Extract<RoomState, { phase: "opening" | "waiting" | "joining" }>;

function getStatus(room: Pending) {
  if (room.phase === "opening") return "Đang kết nối…";
  if (room.phase === "joining") return `Đang vào phòng ${room.code}…`;
  if (!room.isOnline) return "Mất mạng, đang nối lại… Mã phòng vẫn giữ nguyên.";
  return "Gửi mã này cho bạn của bạn. Trận bắt đầu ngay khi họ vào phòng.";
}

function WaitingRoom({ room, onCancel }: { room: Pending; onCancel: () => void }) {
  /** Kết quả chép gắn với đúng mã phòng, vì phòng sau có đường dẫn khác. */
  const [copied, setCopied] = useState<{ code: string; isDone: boolean } | null>(null);
  const { phase, code } = room;
  const result = copied?.code === code ? copied : null;
  const copyLink = async () => {
    const link = new URL(window.location.pathname, window.location.origin);
    link.searchParams.set("room", code);
    try {
      await navigator.clipboard.writeText(link.href);
      setCopied({ code, isDone: true });
    } catch {
      setCopied({ code, isDone: false });
    }
  };
  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <p role="status">{getStatus(room)}</p>
      {phase === "waiting" && <p className="font-mono text-4xl font-bold tracking-[0.25em] text-amber-300">{code}</p>}
      {result?.isDone === false && <p role="alert">Không chép được đường dẫn. Bạn đọc mã phòng cho bạn của bạn nhé.</p>}
      <div className="flex gap-2">
        {phase === "waiting" && <button type="button" onClick={copyLink} className={SECONDARY}>{result?.isDone ? "Đã chép đường dẫn" : "Chép đường dẫn mời"}</button>}
        <button type="button" onClick={onCancel} className={SECONDARY}>Huỷ</button>
      </div>
    </div>
  );
}

type Props = {
  room: RoomState | null;
  /** Mã có sẵn trong đường dẫn mời. */
  invitedCode: string;
  onCreate: () => void;
  onJoin: (code: string) => void;
  onCancel: () => void;
};

/** Tạo phòng hoặc vào phòng bằng mã, rồi chờ đủ hai người. */
export function OnlineLobby({ room, invitedCode, onCreate, onJoin, onCancel }: Props) {
  const isInvited = CODE_PATTERN.test(invitedCode);
  const [code, setCode] = useState(isInvited ? invitedCode : "");

  if (room && room.phase !== "closed" && room.phase !== "playing") return <WaitingRoom room={room} onCancel={onCancel} />;

  const join = (event: FormEvent) => {
    event.preventDefault();
    onJoin(code);
  };
  const createButton = <button type="button" onClick={onCreate} className={isInvited ? SECONDARY : PRIMARY}>Tạo phòng{isInvited && " khác"}</button>;
  return (
    <div className="flex flex-col gap-3">
      {room?.phase === "closed" && <p role="alert" className="rounded-md bg-red-950 px-3 py-2 text-red-100">{CLOSE_LABELS[room.reason]}</p>}
      {isInvited && !room && <p>Bạn được mời vào phòng {invitedCode}.</p>}
      {!isInvited && createButton}
      <form onSubmit={join} className="flex gap-2">
        <label className="min-w-0 flex-1">
          <span className="sr-only">Mã phòng</span>
          <input
            value={code}
            onChange={({ target }) => setCode(target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, CODE_LENGTH))}
            placeholder="Mã phòng"
            autoComplete="off"
            spellCheck={false}
            className="w-full rounded-md bg-white/10 px-3 py-2 font-mono tracking-widest uppercase placeholder:font-sans placeholder:tracking-normal placeholder:normal-case"
          />
        </label>
        <button type="submit" disabled={!CODE_PATTERN.test(code)} className={isInvited ? PRIMARY : SECONDARY}>Vào phòng</button>
      </form>
      {isInvited && createButton}
    </div>
  );
}
