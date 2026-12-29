import { Vector3, type Object3D } from "three";
import { createAthleteAssets, type AthleteOptions } from "@/features/player/create-athlete";
import type { HitEvent, HitKind, VfxActor } from "@/features/vfx/events";
import { createAthleteView, type AthleteView, type FlinchKind } from "./athlete-view";
import { getAthleteDetail, graphicsSettings, type AthleteDetail } from "./graphics-settings";

/** Ngoại hình, đồng phục và số áo của một người trên sân. */
export type Identity = Omit<AthleteOptions, "fontFamily">;

/** Bóng tới nhanh hơn mức này (m/s) thì cú đỡ hoặc chắn mới làm người giật. Chuyền và bóng bổng thì không. */
const HARD_HIT_SPEED = 11;
/** Bóng chậm hơn mức này (m/s) đụng vào người thì không ai giật mình, ví dụ bóng chết lăn tới chân. */
const BODY_HIT_SPEED = 4.5;
/** Bóng trúng người thì người đứng trong tầm này (m, tính trên mặt sân) là người bị trúng. */
const BODY_REACH = 1.3;
const HIT_FLINCH: Partial<Record<HitKind, FlinchKind>> = { receive: "receive", dive: "receive", block: "block" };

const isSame = (a: Identity, b: Identity) =>
  a.number === b.number && a.kit.jersey === b.kit.jersey && a.kit.shorts === b.kit.shorts
  && a.look.body === b.look.body && a.look.hair === b.look.hair && a.look.hairColor === b.look.hairColor
  && a.look.skin === b.look.skin && a.look.shoes === b.look.shoes;

/**
 * Dàn vận động viên của một cảnh 3D. Mọi người dùng chung một kho hình học; `dress` nhận danh sách
 * ngoại hình mới và chỉ dựng lại đúng những người có thay đổi, người cũ được dọn sạch. Dàn này cũng
 * tự theo cài đặt đồ hoạ (bóng đổ, lưới gần hay xa) và lo phần giật mình khi bóng đập vào người.
 * `onChange` chạy khi hình ảnh đổi ngoài vòng lặp khung hình.
 */
export function createAthleteCast(parent: Object3D, fontFamily: string, onChange: () => void) {
  const assets = createAthleteAssets();
  let views: AthleteView[] = [];
  let identities: Identity[] = [];
  let details: AthleteDetail[] = [];
  /** Cộng dồn số lần dời chỗ của những hình đã bị thay, để hiệu ứng biết người này vừa được dựng lại. */
  let relocations: number[] = [];
  let actors: VfxActor[] = [];
  let { profile } = graphicsSettings.getSnapshot();
  const from = new Vector3();

  const remove = (view: AthleteView) => {
    parent.remove(view.root, view.hitboxes);
    view.dispose();
  };
  const unsubscribe = graphicsSettings.subscribe(() => {
    const next = graphicsSettings.getSnapshot().profile;
    if (next.athleteShadows === profile.athleteShadows && next.athleteDetail === profile.athleteDetail) return;
    profile = next;
    views.forEach((view) => view.setShadow(profile.athleteShadows));
    onChange();
  });

  return {
    get views(): readonly AthleteView[] {
      return views;
    },
    /** Một phần tử cho mỗi người, dùng cho `VfxFrame.actors`; `syncActors` ghi lại `teleports` mỗi khung hình. */
    get actors(): readonly VfxActor[] {
      return actors;
    },
    /** Đổi dàn người theo danh sách mới. Trả về true khi có ít nhất một hình được dựng lại hoặc bỏ đi. */
    dress(next: readonly Identity[]) {
      const kept = views;
      let hasChanged = kept.length !== next.length;
      views = next.map((identity, i) => {
        const old = kept.at(i);
        if (old && isSame(identity, identities[i])) return old;
        hasChanged = true;
        const view = createAthleteView(assets, { ...identity, fontFamily });
        view.setShadow(profile.athleteShadows);
        if (old) {
          view.root.visible = old.root.visible;
          view.hitboxes.visible = old.hitboxes.visible;
          relocations[i] += old.teleports + 1;
          remove(old);
        }
        details[i] = "near";
        parent.add(view.root, view.hitboxes);
        return view;
      });
      kept.slice(next.length).forEach(remove);
      identities = [...next];
      details = next.map((_, i) => details[i] ?? "near");
      relocations = next.map((_, i) => relocations[i] ?? 0);
      if (hasChanged) {
        actors = views.map(({ bones }, index) => ({ index, bones, teleports: relocations[index], clip: null }));
        onChange();
      }
      return hasChanged;
    },
    /** Gọi mỗi khung hình sau khi đã đặt tư thế: chọn lưới gần hay xa cho từng người và chép số lần dời chỗ cho hiệu ứng. */
    sync(eye: Vector3) {
      for (let i = 0; i < views.length; i++) {
        const view = views[i];
        actors[i].teleports = relocations[i] + view.teleports;
        const detail = getAthleteDetail(profile.athleteDetail, eye.distanceTo(view.root.position), details[i]);
        if (detail === details[i]) continue;
        details[i] = detail;
        view.setDetail(detail);
      }
    },
    /** Đỡ hoặc chắn một quả bóng mạnh: người vừa chạm bóng giật nhẹ theo lực bóng. */
    flinchOnHit({ kind, actor, point, incoming }: HitEvent) {
      const flinch = HIT_FLINCH[kind];
      if (flinch && incoming.length() >= HARD_HIT_SPEED) views.at(actor)?.flinch(flinch, from.copy(point).sub(incoming));
    },
    /** Bóng đập vào người ngoài một cú chạm có chủ đích: người đứng gần chỗ chạm nhất co người lại. `velocity` là vận tốc bóng ngay trước đó. */
    flinchOnBody(point: Vector3, velocity: Vector3) {
      if (velocity.length() < BODY_HIT_SPEED) return;
      let [nearest, reach] = [null as AthleteView | null, BODY_REACH];
      for (const view of views) {
        const distance = Math.hypot(view.root.position.x - point.x, view.root.position.z - point.z);
        if (!view.root.visible || distance >= reach) continue;
        [nearest, reach] = [view, distance];
      }
      nearest?.flinch("body", from.copy(point).sub(velocity));
    },
    dispose() {
      unsubscribe();
      views.forEach(remove);
      views = [];
      assets.dispose();
    },
  };
}

export type AthleteCast = ReturnType<typeof createAthleteCast>;
