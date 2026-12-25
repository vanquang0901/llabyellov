import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { Rules } from "./net/messages";
import { createRoomCode, Room, type Begin, type RoomState, type Squad } from "./net/room";

type Handlers = {
  getSquad(rules: Rules): Squad;
  onBegin(room: Room, begin: Begin): void;
};
/** `rules` là null khi vào phòng của người khác. */
type Ticket = { code: string; rules: Rules | null };

/** Giữ kết nối phòng đấu theo vòng đời của trang, và báo cho đối thủ khi mình chuyển tab hoặc đóng trang. */
export function useRoom({ getSquad, onBegin }: Handlers) {
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [state, setState] = useState<RoomState | null>(null);
  const roomRef = useRef<Room | null>(null);
  // Chạy từ sự kiện mạng nên phải đọc lựa chọn mới nhất, không phải lúc mở phòng.
  const begin = useEffectEvent(onBegin);
  const chooseSquad = useEffectEvent(getSquad);

  useEffect(() => {
    if (!ticket) return;
    const { code, rules } = ticket;
    let isCancelled = false;

    async function enter() {
      // Chỉ tải thư viện Supabase khi thật sự đấu qua mạng.
      const { createSupabaseTransport } = await import("./net/supabase-transport");
      if (isCancelled) return;
      const room = new Room({ code, rules, transport: createSupabaseTransport(code) });
      roomRef.current = room;
      room.subscribe(() => {
        if (!isCancelled) setState(room.getState());
      });
      room.setAway(document.hidden);
      room.open({ getSquad: (rules) => chooseSquad(rules), onBegin: (start) => begin(room, start) });
    }
    enter().catch((error) => {
      console.error("Không mở được phòng đấu", error);
      if (!isCancelled) setState({ phase: "closed", code, reason: "failed" });
    });

    const reportAway = () => roomRef.current?.setAway(document.hidden);
    const leave = () => roomRef.current?.leave();
    document.addEventListener("visibilitychange", reportAway);
    window.addEventListener("pagehide", leave);
    return () => {
      isCancelled = true;
      document.removeEventListener("visibilitychange", reportAway);
      window.removeEventListener("pagehide", leave);
      leave();
      roomRef.current = null;
    };
  }, [ticket]);

  // Rời trang thì Next.js chỉ ẩn trang và giữ nguyên state, còn phòng thì đã đóng: quay lại phải bắt đầu từ đầu.
  useEffect(() => () => {
    setTicket(null);
    setState(null);
  }, []);

  return {
    state,
    open(rules: Rules | null, code = createRoomCode()) {
      setState({ phase: "opening", code });
      setTicket({ code, rules });
    },
    /** Rời phòng, hoặc thôi không vào nữa khi còn đang kết nối. */
    close() {
      setTicket(null);
      setState(null);
    },
    requestRematch: () => roomRef.current?.requestRematch(),
  };
}
