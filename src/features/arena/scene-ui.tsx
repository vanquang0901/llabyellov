/** Thông báo phủ lên vùng 3D trong lúc tải hoặc khi trình duyệt không hỗ trợ. */
export function SceneStatus({ hasFailed, loading }: { hasFailed: boolean; loading: string }) {
  return (
    <p role="status" className="absolute inset-0 grid place-items-center px-6 text-center">
      {hasFailed ? "Không hiển thị được cảnh 3D. Hãy kiểm tra trình duyệt có bật WebGL 2." : loading}
    </p>
  );
}

export function ButtonGroup<Id extends string | number>({
  label,
  options,
  selected,
  onSelect,
}: {
  label: string;
  options: { id: Id; label: string }[];
  selected: Id;
  onSelect: (id: Id) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="pointer-events-auto flex flex-wrap gap-1 rounded-lg bg-slate-900/80 p-1 text-sm"
    >
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={option.id === selected}
          onClick={() => onSelect(option.id)}
          className="rounded-md px-3 py-1.5 whitespace-nowrap outline-offset-2 hover:bg-white/15 focus-visible:outline-2 aria-pressed:bg-white aria-pressed:text-slate-900"
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
