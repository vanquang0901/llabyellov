import { Vector3, type Camera } from "three";

/** Nhãn nằm trên khớp đầu chừng này mét, vừa qua khỏi mái tóc. */
const HEAD_ROOM = 0.42;
/** Điểm lệch khỏi khung hình quá mức này thì thôi vẽ; 1 là đúng mép. */
const MARGIN = 1.1;
const LAYER_CLASS = "pointer-events-none absolute inset-0 overflow-hidden";
const TAG_CLASS = "absolute top-0 left-0 rounded border-l-[3px] border-transparent bg-slate-950/65 px-1.5 py-px text-xs font-semibold whitespace-nowrap text-white will-change-transform";

const point = new Vector3();

/**
 * Chỗ đặt nhãn của một người trên khung hình rộng `width`, cao `height` pixel, gốc ở góc trên trái.
 * `head` là khớp đầu trong hệ trục sân. Ghi kết quả vào `out`; trả về false khi người đó ở sau lưng
 * camera hoặc ngoài khung hình. Ma trận của camera phải đã được cập nhật.
 */
export function projectTag(head: Vector3, camera: Camera, width: number, height: number, out: { x: number; y: number }) {
  point.copy(head).setY(head.y + HEAD_ROOM).project(camera);
  if (Math.abs(point.z) > 1 || Math.abs(point.x) > MARGIN || Math.abs(point.y) > MARGIN) return false;
  out.x = (point.x + 1) * 0.5 * width;
  out.y = (1 - point.y) * 0.5 * height;
  return true;
}

/**
 * Tên nổi trên đầu các vận động viên. Vẽ bằng HTML đè lên khung 3D chứ không phải bằng hình trong cảnh:
 * chữ nét ở mọi cỡ màn hình và không tốn thêm lượt vẽ nào. Lớp nhãn không nhận chuột và trình đọc màn hình bỏ qua nó.
 */
export function createNameTags(container: HTMLElement) {
  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.className = LAYER_CLASS;
  container.append(layer);
  const tags: { element: HTMLElement; name: string; color: string; isShown: boolean }[] = [];
  const spot = { x: 0, y: 0 };
  const add = () => {
    const element = document.createElement("div");
    element.className = TAG_CLASS;
    element.style.visibility = "hidden";
    layer.append(element);
    return { element, name: "", color: "", isShown: false };
  };

  return {
    /**
     * Gọi mỗi khung hình sau khi đã đặt tư thế: `names[i]` hiện trên khớp đầu `heads[i]`, mép trái nhãn tô màu áo
     * `colors[i]` để nhìn tên là biết người của đội nào. Nhãn thừa thì ẩn đi.
     */
    show(names: readonly string[], heads: readonly Vector3[], camera: Camera, colors: readonly string[] = []) {
      const [width, height] = [layer.clientWidth, layer.clientHeight];
      // Camera vừa được dời trong khung hình này, còn ma trận của nó thì tới lúc vẽ mới được tính lại.
      camera.updateMatrixWorld();
      for (let i = 0; i < Math.max(names.length, tags.length); i++) {
        const tag = (tags[i] ??= add());
        const isShown = i < names.length && projectTag(heads[i], camera, width, height, spot);
        if (isShown !== tag.isShown) {
          tag.isShown = isShown;
          tag.element.style.visibility = isShown ? "visible" : "hidden";
        }
        if (!isShown) continue;
        if (tag.name !== names[i]) tag.element.textContent = tag.name = names[i];
        const color = colors[i] ?? "";
        if (tag.color !== color) tag.element.style.borderLeftColor = tag.color = color;
        tag.element.style.transform = `translate(${spot.x.toFixed(1)}px, ${spot.y.toFixed(1)}px) translate(-50%, -100%)`;
      }
    },
    dispose() {
      layer.remove();
    },
  };
}
