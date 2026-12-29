import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { ClipDef } from "./clip-types";
import { CLIPS, HELPER_CLIPS } from "./clips";
import { createPoseSolver, getContactPoint } from "./solve-pose";

/**
 * Lối chơi dựa vào vài con số của mỗi động tác: dài bao lâu, lúc nào chạm bóng và tâm bóng ở đâu
 * lúc đó, người đi được bao xa, nhảy lúc nào. Bảng `clips.contract.json` ghi lại các con số ấy.
 * Sửa dáng người cho đẹp hơn thì thoải mái, nhưng các con số này đổi là tầm với, nhịp bấm và
 * đường bóng đổi theo. Cố ý đổi thì chạy `UPDATE_CLIP_CONTRACT=1 npx vitest run src/features/player/clips.contract.test.ts`
 * rồi xem lại các bài kiểm thử lối chơi.
 */
const FILE = fileURLToPath(new URL("./clips.contract.json", import.meta.url));
const SAMPLES = 8;
const round = (value: number) => Math.round(value * 1e5) / 1e5;

function describeClip(def: ClipDef) {
  const solver = createPoseSolver(def);
  const times = Array.from({ length: SAMPLES + 1 }, (_, i) => (i / SAMPLES) * def.duration);
  const touch = (by: NonNullable<ClipDef["ball"]>["contact"] extends infer C ? (C extends { by: infer B } ? B : never) : never, time: number) =>
    getContactPoint(solver.solve(time), by).toArray().map(round);
  const { contact, hold } = def.ball ?? {};
  return {
    duration: def.duration,
    loop: def.loop ?? false,
    starts: def.starts ?? "stand",
    ends: def.ends ?? "stand",
    velocity: def.velocity ?? null,
    jumps: def.jumps ?? [],
    root: times.map((time) => Object.values(solver.getRoot(time)).map(round)),
    lift: times.map((time) => round(solver.getLift(time))),
    contact: contact ? { ...contact, point: touch(contact.by, contact.at) } : null,
    hold: hold ? { ...hold, start: touch(hold.by, 0), release: hold.release === undefined ? null : touch(hold.by, hold.release) } : null,
    endPelvisYaw: round(solver.solve(def.duration).rotations.hips.y),
  };
}

const current = Object.fromEntries([...CLIPS, ...HELPER_CLIPS].map((def) => [def.id, describeClip(def)]));
if (process.env.UPDATE_CLIP_CONTRACT || !existsSync(FILE)) writeFileSync(FILE, `${JSON.stringify(current, null, 1)}\n`);
const contract = JSON.parse(readFileSync(FILE, "utf8")) as typeof current;

describe("hợp đồng giữa động tác và lối chơi", () => {
  it.each(Object.keys(contract))("%s giữ nguyên thời lượng, lúc chạm bóng, chỗ chạm bóng, quãng đi và cú nhảy", (id) => {
    expect(current[id], `${id} đã bị xoá`).toBeDefined();
    const [now, before] = [current[id], contract[id]];
    const numbers = (value: unknown): number[] => (typeof value === "number" ? [value] : Array.isArray(value) ? value.flatMap(numbers) : value && typeof value === "object" ? Object.values(value).flatMap(numbers) : []);
    const words = (value: unknown) => JSON.stringify(value, (_key, item) => (typeof item === "number" ? 0 : item));
    expect(words(now)).toBe(words(before));
    numbers(now).forEach((value, i) => expect(value).toBeCloseTo(numbers(before)[i], 4));
  });
});
