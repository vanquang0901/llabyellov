import type { BodyType } from "@/features/player/look";

/** Tên dài nhất được nhận, kể cả khi tên tới từ máy bên kia trong trận qua mạng. */
export const MAX_NAME_LENGTH = 12;

/** Tên gọi của cầu thủ máy theo dáng người. Chỉ dùng tên ngắn để nhãn trên đầu không che sân. */
export const BOT_NAMES: Record<BodyType, readonly string[]> = {
  male: [
    "An", "Bảo", "Cường", "Dũng", "Đạt", "Đức", "Hải", "Hiếu", "Hoàng", "Hùng", "Huy", "Khang",
    "Khoa", "Kiên", "Lâm", "Long", "Minh", "Nam", "Phúc", "Quân", "Sơn", "Thắng", "Tuấn", "Vũ",
  ],
  female: [
    "Anh", "Chi", "Diệp", "Giang", "Hà", "Hạnh", "Hương", "Lan", "Linh", "Mai", "My", "Ngân",
    "Ngọc", "Nhi", "Như", "Oanh", "Phương", "Quỳnh", "Thảo", "Thu", "Trang", "Trâm", "Vy", "Yến",
  ],
};

/** Tên hợp lệ: chỉ chữ, số, khoảng trắng và vài dấu nối, không quá `MAX_NAME_LENGTH` ký tự. Chuỗi rỗng là chưa có tên. */
export const isName = (value: unknown): value is string =>
  typeof value === "string" && value.length <= MAX_NAME_LENGTH && value === value.normalize("NFC").trim() && /^[\p{L}\p{N} .'-]*$/u.test(value);
