/** Các bài thử bóng, kèm điều cần quan sát theo mục kiểm thử trong tài liệu. */
export const EXPERIMENTS = [
  { id: "drop", label: "Thả rơi 2 m", note: "Nảy lên khoảng 0,8–0,9 m rồi thấp dần tới khi nằm yên." },
  { id: "flat", label: "Không xoáy", note: "Đường bóng mốc để so với ba cú xoáy." },
  { id: "topspin", label: "Topspin", note: "Cắm xuống sớm hơn cú không xoáy và nảy vọt tới." },
  { id: "backspin", label: "Backspin", note: "Bay lâu hơn, chạm sàn thì chậm lại." },
  { id: "sidespin", label: "Sidespin", note: "Đường bóng cong sang một bên." },
  { id: "float", label: "Float", note: "Không xoáy, đổi hướng nhẹ khi bay nhưng lần nào cũng giống nhau." },
  { id: "net", label: "Vào lưới", note: "Lưới phồng ra, hút hết lực rồi bóng rơi xuống, không bật như tường." },
  { id: "tape", label: "Mép lưới", note: "Chạm mép trên, có thể lăn qua hoặc rơi lại." },
  { id: "post", label: "Cột lưới", note: "Bật ra khỏi đệm cột." },
  { id: "antenna", label: "Ăng-ten", note: "Chạm ăng-ten là lỗi, bóng đổi hướng." },
  { id: "roll", label: "Lăn trên sàn", note: "Từ trượt sang lăn, chậm dần rồi dừng." },
  { id: "stand", label: "Lên khán đài", note: "Nảy trên các bậc bê tông." },
  { id: "max", label: "Tốc độ tối đa", note: "Bắn 40 m/s vào lưới, bóng không được xuyên qua." },
] as const;

export type ExperimentId = (typeof EXPERIMENTS)[number]["id"];
