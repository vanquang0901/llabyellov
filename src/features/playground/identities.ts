import type { Identity } from "@/features/gameplay/athlete-cast";
import type { Character } from "@/features/player/character-store";
import { AWAY_KIT, getContrastingKit, HAIR_STYLES, randomLook, type BodyType, type Look } from "@/features/player/look";
import { seededRandom } from "@/lib/random";
import { MAX_PARTNERS } from "./playground-world";

const PARTNER_NUMBERS = [1, 7, 4, 12, 9];
/** Số áo dự phòng: đồng đội nào trùng số với người chơi thì nhường và mặc số này. */
const SPARE_NUMBER = 10;
const RIVAL_NUMBER = 8;
/** Rút lại ngoại hình nhiều nhất từng này lần khi trùng với người trước. */
const REDRAWS = 8;

const isTwin = (a: Look, b: Look) => a.hair === b.hair && a.hairColor === b.hairColor && a.skin === b.skin;

/**
 * Ngoại hình các đồng đội. Kiểu tóc chia lần lượt nên kiểu nào cũng có mặt; màu tóc, màu da và giày rút
 * ngẫu nhiên theo thứ tự của từng người, rút lại nếu trông giống hệt một người đứng trước.
 */
function getPartnerLooks(body: BodyType) {
  const styles = HAIR_STYLES[body];
  const looks: Look[] = [];
  for (let i = 0; i < MAX_PARTNERS; i++) {
    // Nhân với một số lẻ lớn để các seed liền nhau không cho ra những người gần giống nhau.
    const random = seededRandom(Math.imul(i + 1, 0x9e3779b1));
    // Bắt đầu từ kiểu thứ hai: kiểu đầu là kiểu mặc định của người chơi, không nên là kiểu đông nhất.
    const draw = (): Look => ({ ...randomLook(random, body), hair: styles[(i + 1) % styles.length].id });
    let look = draw();
    for (let tries = 0; tries < REDRAWS && looks.some((other) => isTwin(look, other)); tries++) look = draw();
    looks.push(look);
  }
  return looks;
}

/**
 * Ngoại hình của mọi người trên sân thử, theo thứ tự `world.actors`: người chơi, các đồng đội rồi đối thủ.
 * Đồng đội mặc đồng phục của người chơi, đối thủ mặc bộ khác hẳn màu; ai cũng cùng là nam hoặc nữ như
 * người chơi, mỗi người một vẻ cố định.
 */
export function getIdentities({ look, kit, number }: Character): Identity[] {
  const partners = PARTNER_NUMBERS.slice(0, MAX_PARTNERS).map((partner) => (partner === number ? SPARE_NUMBER : partner));
  const looks = getPartnerLooks(look.body);
  return [
    { look, kit, number },
    ...partners.map((partner, i) => ({ look: looks[i], kit, number: partner })),
    { look: randomLook(seededRandom(RIVAL_NUMBER), look.body), kit: getContrastingKit(AWAY_KIT, kit), number: RIVAL_NUMBER },
  ];
}
