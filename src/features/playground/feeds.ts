/** Các cách đưa bóng vào cuộc để tập: ba của đối thủ, một của đồng đội. */
export const FEEDS = [
  { id: "serve", key: "1", label: "Đối thủ phát bóng" },
  { id: "spike", key: "2", label: "Đối thủ đập bóng" },
  { id: "free", key: "3", label: "Đối thủ đưa bóng bổng" },
  { id: "set", key: "4", label: "Đồng đội chuyền để đập" },
  { id: "ball", key: "5", label: "Lấy bóng để phát" },
] as const;
export type FeedId = (typeof FEEDS)[number]["id"];
