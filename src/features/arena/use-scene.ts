import { useEffect, useEffectEvent, useRef, useState } from "react";

type Scene = { dispose(): void };
type SceneFactory<T extends Scene> = (container: HTMLElement, options: { fontFamily: string }) => T;

/**
 * Gắn cảnh three.js vào một thẻ div. `load` nên là dynamic import để three.js
 * chỉ tải sau khi trang đã hiện. `onReady` khôi phục lựa chọn cũ khi quay lại
 * trang, vì Next.js giữ state còn cảnh 3D thì dựng lại từ đầu.
 */
export function useScene<T extends Scene>(load: () => Promise<SceneFactory<T>>, onReady: (scene: T) => void) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<T | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const loadFactory = useEffectEvent(load);
  const restore = useEffectEvent(onReady);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    let created: T | null = null;

    async function start(target: HTMLDivElement) {
      const { fontFamily } = getComputedStyle(target);
      const [createScene] = await Promise.all([
        loadFactory(),
        document.fonts.load(`800 62px ${fontFamily}`, "VOLLEYBALL"),
      ]);
      if (cancelled) return;
      created = createScene(target, { fontFamily });
      restore(created);
      setScene(created);
    }

    start(container).catch((error) => {
      console.error("Không dựng được cảnh 3D", error);
      if (!cancelled) setHasFailed(true);
    });

    return () => {
      cancelled = true;
      created?.dispose();
      setScene(null);
    };
  }, []);

  return { containerRef, scene, hasFailed };
}
