import { useRef, useState, useSyncExternalStore } from "react";
import { Key } from "@/features/gameplay/hud/key-guide";
import { getMouseSide, SIDE_LABELS } from "@/features/gameplay/hud/mouse-icon";
import { getKeyLabel, useControlSettings } from "@/features/gameplay/input/settings-store";
import type { Playground } from "./create-playground";
import { ExerciseStatus } from "./exercise-status";
import { describeExercise, EXERCISE_GROUP_IDS, EXERCISE_GROUPS, EXERCISES, findExercise, type KeyLabels } from "./exercises";

const BUTTON = "rounded-md border border-white/30 px-2.5 py-1.5 whitespace-nowrap outline-offset-2 hover:bg-white/10 focus-visible:outline-2";
const MAIN_BUTTON = "rounded-md bg-amber-300 px-2.5 py-1.5 font-semibold whitespace-nowrap text-slate-900 outline-offset-2 hover:bg-amber-200 focus-visible:outline-2";

/**
 * Tab tập: chọn một đòn trong bảng kỹ năng để tập riêng. Bóng được giao liên tục tới vừa tầm tay, mỗi lần được chấm
 * theo đòn đã dùng, nhịp chạm và chỗ bóng rơi. `onDemo` cho nhân vật diễn mẫu động tác, `onStart` báo sân vừa đổi việc.
 */
export function ExercisePanel({ playground, onStart, onDemo }: { playground: Playground; onStart: () => void; onDemo: (clipId: string) => void }) {
  const { coach } = useSyncExternalStore(playground.subscribe, playground.getHud, playground.getHud);
  const { bindings, isMouseSwapped } = useControlSettings();
  const [chosenId, setChosenId] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const keys: KeyLabels = {
    getKey: (action) => getKeyLabel(bindings[action][0]),
    getMouse: (button) => SIDE_LABELS[getMouseSide(button, isMouseSwapped)],
  };
  // Bài đang chạy trên sân luôn là bài được mở; sân dừng bài rồi thì vẫn giữ bài vừa chọn để tập lại.
  const exercise = findExercise(coach?.id ?? chosenId ?? "");
  const state = coach && coach.id === exercise?.id ? coach : null;
  const start = (id: string) => {
    setChosenId(id);
    playground.startExercise(id);
    onStart();
    // Thẻ hướng dẫn nằm ở đầu bảng; chọn một đòn ở cuối danh sách thì cuộn lên cho thấy.
    listRef.current?.scrollTo({ top: 0 });
  };

  return (
    // Thẻ hướng dẫn chen vào đầu bảng; không neo cuộn thì trình duyệt mới không tự đẩy nó ra khỏi tầm nhìn.
    <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 text-sm [overflow-anchor:none]">
      {exercise ? (
        <section aria-label={`Bài tập ${exercise.skill.label}`} className="rounded-md bg-white/10 p-3">
          <h2 className="font-semibold text-amber-300">{exercise.skill.label}</h2>
          <p className="mt-1.5 flex flex-wrap items-center gap-1">
            {describeExercise(exercise, keys).combo.map((key, i) => <Key key={i}>{key}</Key>)}
          </p>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-white/90">
            {describeExercise(exercise, keys).steps.map((step) => <li key={step}>{step}</li>)}
          </ol>
          <p className="mt-2 text-white/75">{describeExercise(exercise, keys).goal}</p>
          {state && <div className="mt-2 border-t border-white/15 pt-2"><ExerciseStatus state={state} /></div>}
          <div className="mt-3 flex flex-wrap gap-1.5">
            {state && !state.isPaused ? (
              <button type="button" onClick={playground.nextBall} className={MAIN_BUTTON}>Giao quả khác</button>
            ) : (
              <button type="button" onClick={() => start(exercise.id)} className={MAIN_BUTTON}>{state ? "Tập tiếp" : "Bắt đầu tập"}</button>
            )}
            <button type="button" onClick={() => onDemo(exercise.skill.clips[0])} className={BUTTON}>Xem mẫu</button>
            {state && <button type="button" onClick={playground.stopExercise} className={BUTTON}>Dừng tập</button>}
          </div>
        </section>
      ) : (
        <p className="py-2 text-white/85">
          Chọn một đòn để tập riêng. Bóng sẽ được giao liên tục tới vừa tầm tay, bạn chỉ cần bấm đúng phím và đúng nhịp; mỗi lần đều được chấm ngay.
        </p>
      )}

      {EXERCISE_GROUP_IDS.map((group) => (
        <section key={group} aria-label={EXERCISE_GROUPS[group]}>
          <h2 className="mt-3 border-t border-white/15 pt-3 pb-1 font-semibold text-amber-300">{EXERCISE_GROUPS[group]}</h2>
          <ul>
            {EXERCISES.filter((item) => item.group === group).map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  aria-pressed={item.id === exercise?.id}
                  onClick={() => start(item.id)}
                  className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left -outline-offset-2 hover:bg-white/10 focus-visible:outline-2 aria-pressed:bg-white/20"
                >
                  <span>{item.skill.label}</span>
                  <span className="flex shrink-0 gap-1">{describeExercise(item, keys).combo.map((key, i) => <Key key={i}>{key}</Key>)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <p className="mt-3 px-2 text-white/75">
        Rê chuột để chọn chỗ bóng rơi. Tự gọi bóng ở tab Chơi hoặc đặt lại sân thì bài đang tập kết thúc.
      </p>
    </div>
  );
}
