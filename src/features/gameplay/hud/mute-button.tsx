import { controlSettings, getKeyLabel, useControlSettings } from "../input/settings-store";

/**
 * Nút tắt, bật tiếng. Chữ trên nút là việc sẽ xảy ra khi bấm, giống nút tạm dừng; hình cái loa cho biết
 * tình trạng hiện tại: đang tắt thì loa bị gạch chéo.
 */
export function MuteButton({ className }: { className: string }) {
  const { isMuted, bindings } = useControlSettings();
  const key = bindings.mute.map(getKeyLabel).at(0);
  return (
    <button
      type="button"
      title={key ? `Phím ${key}` : undefined}
      onClick={controlSettings.toggleMuted}
      className={`inline-flex items-center gap-1.5 ${className}`}
    >
      <svg viewBox="0 0 16 16" aria-hidden className="size-4 shrink-0 fill-none stroke-current" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M2 6h2.5L8 3v10L4.5 10H2z" className="fill-current" />
        {isMuted ? <path d="M11 6l3.5 4M14.5 6L11 10" /> : <path d="M10.5 5.8a3.2 3.2 0 0 1 0 4.4M12.6 3.8a6 6 0 0 1 0 8.4" />}
      </svg>
      {isMuted ? "Bật tiếng" : "Tắt tiếng"}
    </button>
  );
}
