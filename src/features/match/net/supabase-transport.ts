import { createClient } from "@/lib/supabase/client";
import type { NetMessage } from "./messages";
import type { Transport } from "./room";

const EVENT = "m";

/**
 * Đường truyền qua Supabase Realtime Broadcast: tin đi thẳng giữa hai trình duyệt
 * đang ở cùng kênh, không ghi vào database và không cần bảng nào.
 */
export function createSupabaseTransport(code: string): Transport {
  const client = createClient();
  const channel = client.channel(`match:${code}`, { config: { broadcast: { self: false, ack: false } } });
  let isOpen = false;
  const transport: Transport = {
    onMessage: null,
    onFail: null,
    send(message: NetMessage) {
      // Chưa vào kênh thì thư viện sẽ gửi qua REST: chậm và sai thứ tự, nên bỏ hẳn.
      if (isOpen) void channel.send({ type: "broadcast", event: EVENT, payload: message });
    },
    connect(onOpen) {
      channel
        .on("broadcast", { event: EVENT }, ({ payload }) => transport.onMessage?.(payload))
        .subscribe((status) => {
          isOpen = status === "SUBSCRIBED";
          if (isOpen) onOpen();
          else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") transport.onFail?.();
        });
    },
    close() {
      isOpen = false;
      void client.removeChannel(channel);
    },
  };
  return transport;
}
