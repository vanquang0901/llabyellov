"use client";

import { useEffect, useEffectEvent, useId, useState } from "react";
import {
  DEFAULT_GRAPHICS, GRAPHICS_LEVELS, graphicsSettings, useGraphicsSettings, type FrameRate, type GraphicsProfile, type GraphicsQuality,
} from "@/features/gameplay/graphics-settings";
import { ACTION_LABELS, DEFAULT_CONTROL_SETTINGS, type ActionId, type Bindings } from "./bindings";
import {
  ACTION_IDS, controlSettings, findKeyOwner, getKeyLabel, getKeyProblem, rebind, SETTING_RANGES, useControlSettings, type RangeSetting,
} from "./settings-store";

type Slot = { action: ActionId; slot: number };

const SLOT_LABELS = ["Phím chính", "Phím phụ"];
const formatPercent = (value: number) => `${Math.round(value * 100)}%`;
const formatTimes = (value: number) => `${value.toLocaleString("vi-VN")}×`;

type Slider = { id: RangeSetting; label: string; note?: string; step: number; format(value: number): string };
const MOUSE_SLIDERS: Slider[] = [
  { id: "aimSpeed", label: "Tốc độ vòng ngắm", note: "Để thấp thì vòng ngắm trôi êm theo chuột", step: 0.1, format: formatPercent },
  { id: "orbitSpeed", label: "Tốc độ xoay góc nhìn", step: 0.25, format: formatTimes },
  { id: "zoomSpeed", label: "Tốc độ phóng to, thu nhỏ", step: 0.25, format: formatTimes },
];
const VOLUME_SLIDER: Slider = { id: "volume", label: "Âm lượng", step: 0.05, format: formatPercent };

const GRAPHICS_OPTIONS: { id: GraphicsQuality; label: string; note: string }[] = [
  { id: "auto", label: "Tự động", note: "Bắt đầu ở mức cao, cửa sổ lớn thì vẽ vừa đủ nét cho máy mát; máy chậm thì giảm độ phân giải trước, rồi tới bóng đổ, cuối cùng là hiệu ứng" },
  { id: "low", label: "Thấp", note: "Nhẹ nhất: bóng tròn dưới chân thay bóng đổ, không khử răng cưa, hiệu ứng tối thiểu" },
  { id: "medium", label: "Vừa", note: "Bóng đổ và hiệu ứng vừa phải, người ở xa ít chi tiết hơn" },
  { id: "high", label: "Cao", note: "Đầy đủ: độ phân giải của màn hình, bóng đổ nét, mọi hiệu ứng. Nặng máy nhất" },
];

const FRAME_RATE_OPTIONS: { id: FrameRate; label: string; note: string }[] = [
  { id: 30, label: "30", note: "Máy mát nhất và đỡ tốn pin nhất, hình kém mượt hơn" },
  { id: 60, label: "60", note: "Mượt và mát vừa phải" },
  { id: "display", label: "Theo màn hình", note: "Mượt nhất trên màn hình 120 Hz trở lên, máy nóng hơn nhiều" },
];

/** Chế độ tự động đang chạy ở mức nào, để người chơi hiểu vì sao hình vừa đổi. */
function describeAuto({ resolutionScale, shadowMapSize, effects }: GraphicsProfile, autoStep: number) {
  if (autoStep === 0) return "Đang chạy ở mức cao nhất.";
  const cuts = [`độ phân giải còn ${formatPercent(resolutionScale)}`];
  if (shadowMapSize === 0) cuts.push("tắt bóng đổ");
  else if (shadowMapSize < GRAPHICS_LEVELS.high.shadowMapSize) cuts.push("bóng đổ gọn hơn");
  if (effects === "low") cuts.push("hiệu ứng tối thiểu");
  return `Máy đang nặng nên đã giảm: ${cuts.join(", ")}.`;
}

/** Kể lại phím vừa gán, kèm chuyện gì xảy ra với hành động đang dùng phím đó. */
function describeChange(before: Bindings, after: Bindings, { action }: Slot, code: string) {
  const [key, name] = [getKeyLabel(code), ACTION_LABELS[action]];
  const owner = findKeyOwner(before, code);
  if (after === before) {
    return owner === action
      ? `${name}: đã dùng sẵn phím ${key}.`
      : `${key} là phím duy nhất của “${owner && ACTION_LABELS[owner]}”, hãy đổi phím đó trước.`;
  }
  const done = `${name}: đã nhận phím ${key}.`;
  if (!owner || owner === action) return done;
  const [rest] = after[owner];
  return `${done} ${ACTION_LABELS[owner]}: ${before[owner].includes(rest) ? "còn" : "chuyển sang"} phím ${getKeyLabel(rest)}.`;
}

/** Trình duyệt không cho trang web chặn Ctrl + Tab, và trên Windows, Linux cả Ctrl + W, Ctrl + T, nên cần một phím hạ thấp người khác. */
function getCrouchNote(bindings: Bindings) {
  const isControl = (code: string) => code.startsWith("Control");
  const browser = "Trình duyệt giữ riêng Ctrl + Tab để chuyển tab, và trên Windows, Linux còn có Ctrl + W đóng tab, Ctrl + T mở tab mới; trang web không chặn được.";
  if (bindings.crouch.some(isControl)) {
    const spare = bindings.crouch.find((code) => !isControl(code));
    const advice = spare ? `dùng phím ${getKeyLabel(spare)}` : "gán thêm một phím khác";
    return `${browser} Hãy ${advice} để hạ thấp người mỗi khi bấm kèm phím khác.`;
  }
  // Ctrl gán cho việc khác thì vẫn vướng đúng những tổ hợp ấy.
  return Object.values(bindings).flat().some(isControl) ? `${browser} Tránh giữ Ctrl cùng các phím đó.` : null;
}

/** Cài đặt phím, chuột, âm lượng và đồ hoạ, dùng chung cho sân tập và trận đấu. */
export function ControlsPanel() {
  const settings = useControlSettings();
  const graphics = useGraphicsSettings();
  const graphicsName = useId();
  const frameRateName = useId();
  const { bindings, isMouseSwapped } = settings;
  const [capture, setCapture] = useState<Slot | null>(null);
  const [message, setMessage] = useState("");
  const crouchNote = getCrouchNote(bindings);

  const captureKey = useEffectEvent((event: KeyboardEvent) => {
    if (!capture) return;
    // Phím đang chọn không được lọt xuống sân hay bấm trúng nút khác.
    event.stopPropagation();
    if (event.metaKey || event.altKey) return setMessage(getKeyProblem("Meta") ?? "");
    event.preventDefault();
    if (event.repeat) return;
    // Vài trình duyệt bấm nút lúc nhả phím cách, thế thì lại mở ô vừa đóng.
    window.addEventListener("keyup", (up) => up.preventDefault(), { capture: true, once: true });
    if (event.code === "Escape") {
      setCapture(null);
      return setMessage("");
    }
    const problem = getKeyProblem(event.code);
    if (problem) return setMessage(`${problem} Hãy nhấn phím khác, hoặc Esc để thôi.`);
    const next = rebind(bindings, capture.action, capture.slot, event.code);
    controlSettings.update({ bindings: next });
    setMessage(describeChange(bindings, next, capture, event.code));
    setCapture(null);
  });
  const isCapturing = capture !== null;
  // Nghe ở cửa sổ vì bấm chuột xong thì tiêu điểm có thể đã được trả về sân.
  useEffect(() => {
    if (!isCapturing) return;
    const handleKey = (event: KeyboardEvent) => captureKey(event);
    const cancel = () => {
      setCapture(null);
      setMessage("");
    };
    window.addEventListener("keydown", handleKey, { capture: true });
    window.addEventListener("pointerdown", cancel, { capture: true });
    return () => {
      window.removeEventListener("keydown", handleKey, { capture: true });
      window.removeEventListener("pointerdown", cancel, { capture: true });
    };
  }, [isCapturing]);

  const renderSlider = ({ id, label, note, step, format }: Slider) => (
    <label key={id} className="mt-2 block px-1">
      <span className="flex justify-between gap-3">
        {label}
        <output className="tabular-nums">{format(settings[id])}</output>
      </span>
      <input
        type="range"
        {...SETTING_RANGES[id]}
        step={step}
        value={settings[id]}
        onChange={(event) => controlSettings.update({ [id]: Number(event.target.value) })}
        className="w-full rounded-sm accent-amber-300 outline-offset-2 focus-visible:outline-2"
      />
      {note && <span className="block text-xs text-white/65">{note}</span>}
    </label>
  );

  return (
    <div className="text-sm text-white">
      <h2 className="pt-2 font-semibold text-amber-300">Phím</h2>
      {/* Bảng phím dài nên lời báo bám ở mép trên, đổi phím cuối bảng vẫn thấy. */}
      <p role="status" className="sticky top-0 z-10 min-h-14 bg-slate-900 px-1 py-2 text-white/85">
        {message || (capture ? `Nhấn phím mới cho “${ACTION_LABELS[capture.action]}”, hoặc Esc để thôi.` : "Bấm vào một phím rồi nhấn phím mới để thay.")}
      </p>
      <table className="w-full table-fixed">
        <caption className="sr-only">Phím của từng hành động</caption>
        <thead>
          <tr className="text-left text-xs text-white/65">
            <th scope="col" className="px-1 pb-1 font-normal">Hành động</th>
            {SLOT_LABELS.map((label) => <th key={label} scope="col" className="w-22 px-1 pb-1 font-normal">{label}</th>)}
          </tr>
        </thead>
        <tbody>
          {ACTION_IDS.map((action) => (
            <tr key={action} className="border-t border-white/10">
              <th scope="row" className="px-1 py-1.5 text-left font-normal text-balance">{ACTION_LABELS[action]}</th>
              {SLOT_LABELS.map((slotLabel, slot) => {
                const code = bindings[action][slot];
                const label = code ? getKeyLabel(code) : "Trống";
                const isActive = capture?.action === action && capture.slot === slot;
                return (
                  <td key={slot} className="p-1">
                    {code === "Escape" ? (
                      <kbd className="block px-1 text-center font-sans text-white/85">{label}</kbd>
                    ) : (
                      <button
                        type="button"
                        aria-label={`${ACTION_LABELS[action]}, ${slotLabel.toLowerCase()}: ${isActive ? "đang chờ phím mới" : label}`}
                        onClick={() => {
                          setMessage("");
                          setCapture({ action, slot });
                        }}
                        className={`w-full rounded-md border px-1 py-1 outline-offset-2 focus-visible:outline-2 ${isActive ? "border-amber-300 bg-amber-300 text-slate-900" : `border-white/30 hover:bg-white/10 ${code ? "" : "text-white/65"}`}`}
                      >
                        {isActive ? "Nhấn…" : label}
                      </button>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {crouchNote && <p className="mt-2 px-1 text-xs text-white/65">{crouchNote}</p>}

      <h2 className="mt-3 border-t border-white/15 pt-3 pb-1 font-semibold text-amber-300">Chuột</h2>
      <label className="flex gap-3 rounded-md px-1 py-1.5 hover:bg-white/10">
        <input
          type="checkbox"
          checked={isMouseSwapped}
          onChange={(event) => controlSettings.update({ isMouseSwapped: event.target.checked })}
          className="mt-1 self-start outline-offset-2 focus-visible:outline-2"
        />
        <span>
          Đảo hai nút chuột
          <span className="block text-xs text-white/65">Chuột phải ra đòn chính, chuột trái ra đòn phụ và xoay góc nhìn</span>
        </span>
      </label>
      {MOUSE_SLIDERS.map(renderSlider)}

      <h2 className="mt-3 border-t border-white/15 pt-3 pb-1 font-semibold text-amber-300">Âm thanh</h2>
      <label className="flex gap-3 rounded-md px-1 py-1.5 hover:bg-white/10">
        <input
          type="checkbox"
          checked={settings.isMuted}
          onChange={(event) => controlSettings.update({ isMuted: event.target.checked })}
          className="mt-1 self-start outline-offset-2 focus-visible:outline-2"
        />
        <span>
          Tắt tiếng
          <span className="block text-xs text-white/65">Phím {bindings.mute.map(getKeyLabel).join(" hoặc ")}; âm lượng bên dưới vẫn được giữ</span>
        </span>
      </label>
      {renderSlider(VOLUME_SLIDER)}

      <h2 className="mt-3 border-t border-white/15 pt-3 pb-1 font-semibold text-amber-300">Đồ hoạ</h2>
      <fieldset>
        <legend className="sr-only">Mức đồ hoạ</legend>
        {GRAPHICS_OPTIONS.map(({ id, label, note }) => (
          <label key={id} className="flex gap-3 rounded-md px-1 py-1.5 hover:bg-white/10">
            <input
              type="radio"
              name={graphicsName}
              checked={graphics.quality === id}
              onChange={() => graphicsSettings.update({ quality: id })}
              className="mt-1 self-start accent-amber-300 outline-offset-2 focus-visible:outline-2"
            />
            <span>
              {label}
              <span className="block text-xs text-white/65">{note}</span>
              {id === "auto" && graphics.quality === "auto" && (
                <span role="status" className="block text-xs text-amber-200">{describeAuto(graphics.profile, graphics.autoStep)}</span>
              )}
            </span>
          </label>
        ))}
      </fieldset>
      <p className="px-1 pt-1 text-xs text-white/65">Chuyển sang hoặc rời mức Thấp thì khử răng cưa đổi sau khi tải lại trang.</p>
      <fieldset className="mt-2">
        <legend className="px-1 pb-1">Khung hình mỗi giây, nhiều nhất</legend>
        {FRAME_RATE_OPTIONS.map(({ id, label, note }) => (
          <label key={id} className="flex gap-3 rounded-md px-1 py-1.5 hover:bg-white/10">
            <input
              type="radio"
              name={frameRateName}
              checked={graphics.frameRate === id}
              onChange={() => graphicsSettings.update({ frameRate: id })}
              className="mt-1 self-start accent-amber-300 outline-offset-2 focus-visible:outline-2"
            />
            <span>
              {label}
              <span className="block text-xs text-white/65">{note}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <button
        type="button"
        onClick={() => {
          controlSettings.update(DEFAULT_CONTROL_SETTINGS);
          graphicsSettings.update(DEFAULT_GRAPHICS);
          setMessage("Đã đưa phím, chuột, âm lượng và đồ hoạ về mặc định.");
        }}
        className="mt-4 w-full rounded-md border border-white/30 py-1.5 outline-offset-2 hover:bg-white/10 focus-visible:outline-2"
      >
        Đặt lại mặc định
      </button>
    </div>
  );
}
