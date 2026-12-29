import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  MathUtils,
  Mesh,
  ShaderMaterial,
  Vector3,
  type Camera,
  type ColorRepresentation,
} from "three";
import { createBallClearance, type ClearanceOptions } from "./ball-clearance";

/** Một sợi của dải. Cả dải chung một đường đi và một lệnh vẽ, các sợi chỉ lệch nhau sang bên. */
export type Strand = {
  /** Lệch sang bên so với đường đi, mét; luôn nằm ngang theo mắt nhìn nên góc camera nào cũng thấy tách nhau. */
  offset: number;
  /** Nhân với bề ngang của dải. */
  width: number;
  /** Nhân với chiều dài của dải, 0–1. */
  reach: number;
  /** Nhân với độ đậm của dải, 0–1. */
  strength: number;
  /** Lấy màu nhấn thay cho màu chính. */
  isAccent?: boolean;
};
const SINGLE: readonly Strand[] = [{ offset: 0, width: 1, reach: 1, strength: 1 }];
/** Các sợi chụm dần về đường đi, ở đuôi chỉ còn lệch bằng ngần này so với đầu. */
const CONVERGE = 0.6;

type RibbonOptions = {
  /** Số đốt của dải, cố định suốt đời dải. */
  segments: number;
  strands?: readonly Strand[];
  /** Bề ngang ở đầu dải, mét. */
  width: number;
  /** Bề ngang còn lại ở đuôi so với đầu, 0–1. */
  tail: number;
  color: ColorRepresentation;
  /** Độ đậm ở đầu dải khi `strength` bằng 1. */
  opacity: number;
  clearance: ClearanceOptions;
};

const { clamp, lerp } = MathUtils;

const vertexShader = /* glsl */ `
attribute float aSide;
attribute float aAlpha;
attribute float aAccent;
varying float vSide;
varying float vAlpha;
varying float vAccent;

void main() {
  vSide = aSide;
  vAlpha = aAlpha;
  vAccent = aAccent;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
`;

const fragmentShader = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uAccent;
uniform float uOpacity;
varying float vSide;
varying float vAlpha;
varying float vAccent;

void main() {
  gl_FragColor = vec4(mix(uColor, uAccent, vAccent), uOpacity * vAlpha * (1.0 - vSide * vSide));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/**
 * Dải mờ thuôn đuôi bám theo một điểm đang chuyển động. Dải ghi lại quãng đường
 * theo thời gian rồi chia đều theo tuổi, nên dài ngắn như nhau ở mọi tốc độ khung hình.
 */
export function createRibbon({ segments, strands = SINGLE, width, tail, color, opacity, clearance: options }: RibbonOptions) {
  const rows = segments + 1;
  const vertices = rows * strands.length * 2;
  const positions = new BufferAttribute(new Float32Array(vertices * 3), 3).setUsage(DynamicDrawUsage);
  const alphas = new BufferAttribute(new Float32Array(vertices), 1).setUsage(DynamicDrawUsage);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", positions);
  geometry.setAttribute("aAlpha", alphas);
  geometry.setAttribute("aSide", new BufferAttribute(Float32Array.from({ length: vertices }, (_, i) => (i % 2 === 0 ? -1 : 1)), 1));
  // Đỉnh xếp hết sợi này tới sợi kia, mỗi đốt của một sợi là hai tam giác.
  const accents = strands.flatMap(({ isAccent }) => Array<number>(rows * 2).fill(isAccent ? 1 : 0));
  geometry.setAttribute("aAccent", new BufferAttribute(new Float32Array(accents), 1));
  const quads = strands.flatMap((_, strand) => Array.from({ length: segments }, (_, row) => (strand * rows + row) * 2));
  geometry.setIndex(quads.flatMap((first) => [0, 1, 2, 1, 3, 2].map((corner) => first + corner)));
  geometry.setDrawRange(0, 0);
  const material = new ShaderMaterial({
    uniforms: { uColor: { value: new Color(color) }, uAccent: { value: new Color(color) }, uOpacity: { value: opacity } },
    vertexShader,
    fragmentShader,
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = "Vfx_Ribbon";
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;

  // ───── Quãng đường đã đi ─────
  // Mẫu cách nhau ít nhất một đốt, thêm vài mẫu để đuôi cong đều tới điểm cuối.
  const capacity = segments + 3;
  const points = new Float32Array(capacity * 3);
  const times = new Float64Array(capacity);
  const source = new Vector3();
  let [clock, count, newest] = [0, 0, 0];
  let [strength, length, maxDistance] = [1, 0.1, Infinity];
  let isFed = false;

  /** Mẫu thứ `back` tính từ mẫu mới nhất. */
  const slot = (back: number) => (newest - back + capacity) % capacity;
  const write = () => {
    source.toArray(points, newest * 3);
    times[newest] = clock;
  };
  const advance = () => {
    newest = (newest + 1) % capacity;
    count = Math.min(capacity, count + 1);
  };
  /** Mẫu mới nhất chạy theo nguồn, đủ xa mẫu trước nó thì mới chốt lại. */
  const record = () => {
    if (count < 2 || times[newest] - times[slot(1)] >= length / segments) advance();
    write();
  };

  /** Lùi từ đầu dải bao nhiêu giây thì vừa đủ `maxDistance` mét. */
  const measureReach = () => {
    let left = maxDistance;
    for (let back = 0; back < count - 1; back++) {
      const newer = slot(back);
      const older = slot(back + 1);
      const [a, b] = [newer * 3, older * 3];
      const gap = Math.hypot(points[a] - points[b], points[a + 1] - points[b + 1], points[a + 2] - points[b + 2]);
      if (gap > left) return clock - lerp(times[newer], times[older], left / gap);
      left -= gap;
    }
    return count < 2 ? 0 : clock - times[slot(count - 1)];
  };

  // ───── Dựng dải ─────
  const centers = new Float32Array(rows * 3);
  /** Đường cong Hermite qua các mẫu cách nhau không đều, để cú vung tay nhanh không bị gãy khúc. */
  const placeCenter = (row: number, back: number, time: number) => {
    const newer = slot(back);
    const older = slot(back + 1);
    const after = back > 0 ? slot(back - 1) : newer;
    const before = back + 2 < count ? slot(back + 2) : older;
    const span = times[newer] - times[older];
    const t = clamp((time - times[older]) / span, 0, 1);
    const blend = t * t * (3 - 2 * t);
    const leave = (t * (1 - t) ** 2 * span) / (times[newer] - times[before]);
    const arrive = (t * t * (t - 1) * span) / (times[after] - times[older]);
    for (let axis = 0; axis < 3; axis++) {
      const a = points[older * 3 + axis];
      const b = points[newer * 3 + axis];
      centers[row * 3 + axis] = a + (b - a) * blend + (b - points[before * 3 + axis]) * leave + (points[after * 3 + axis] - a) * arrive;
    }
  };

  const center = new Vector3();
  const behind = new Vector3();
  const along = new Vector3();
  const toEye = new Vector3();
  const across = new Vector3();
  const side = new Vector3(0, 1, 0);
  const clearance = createBallClearance(options);
  /** `progress` là vị trí của đốt, từ 0 ở đầu dải tới 1 ở đuôi. */
  const placeEdges = (row: number, progress: number, isClearing: boolean, eye: Vector3) => {
    center.fromArray(centers, row * 3);
    along.fromArray(centers, Math.max(0, row - 1) * 3).sub(behind.fromArray(centers, Math.min(segments, row + 1) * 3));
    across.crossVectors(along, toEye.subVectors(eye, center));
    // Nguồn đứng yên hoặc bay thẳng vào mắt thì không có hướng ngang: giữ hướng của đốt trước.
    if (across.lengthSq() > 1e-10) side.copy(across.normalize().multiplyScalar(across.dot(side) < 0 ? -1 : 1));
    const spread = lerp(1, CONVERGE, progress);
    for (let i = 0; i < strands.length; i++) {
      const strand = strands[i];
      const fade = Math.max(0, 1 - progress / strand.reach);
      const halfWidth = (width / 2) * strand.width * lerp(tail, 1, fade);
      const middle = strand.offset * spread;
      // Đo riêng từng sợi, tính từ mép sợi: bóng bay thẳng ra xa che mất đường đi nhưng không che hai sợi chạy dọc mép bóng.
      const visible = isClearing ? clearance.fade(center.x + side.x * middle, center.y + side.y * middle, center.z + side.z * middle, halfWidth) : 1;
      for (let edge = 0; edge < 2; edge++) {
        const vertex = (i * rows + row) * 2 + edge;
        const offset = middle + (edge === 0 ? -halfWidth : halfWidth);
        positions.setXYZ(vertex, center.x + side.x * offset, center.y + side.y * offset, center.z + side.z * offset);
        // Tan chậm ở nửa đầu: dải mảnh mà nhạt đều từ đầu tới đuôi thì đứng xa chỉ thấy một mẩu.
        alphas.setX(vertex, strength * strand.strength * fade * (2 - fade) * visible);
      }
    }
  };

  const cut = () => {
    count = 0;
    isFed = false;
  };

  return {
    mesh,
    /** Vị trí hiện tại của nguồn, gọi mỗi khung hình trước `update`. Ngừng gọi thì dải tự tan. */
    push(position: Vector3) {
      source.copy(position);
      isFed = true;
      if (count > 0) return;
      advance();
      write();
    },
    /** `accent` là màu của các sợi có `isAccent`, bỏ trống thì cả dải một màu. */
    setColor(value: Color, accent = value) {
      material.uniforms.uColor.value.copy(value);
      material.uniforms.uAccent.value.copy(accent);
    },
    setStrength(value: number) {
      strength = clamp(value, 0, 1);
    },
    /** Dải dài bằng quãng đường nguồn đi được trong ngần ấy giây, nhưng không quá `metres` mét. */
    setLength(seconds: number, metres = Infinity) {
      length = seconds;
      maxDistance = metres;
    },
    /** Truyền `ballPosition` để dải mờ đi ở chỗ che bóng; bỏ trống với nét vẽ nằm trên chính quả bóng. */
    update(delta: number, camera: Camera, ballPosition?: Vector3) {
      clock += delta;
      if (isFed && delta > 0) record();
      isFed = false;
      const headAge = clock - times[newest];
      if (headAge >= length) cut();
      // Dải mới sinh thì đuôi thuôn về đúng điểm xuất phát thay vì bị cắt cụt.
      const reach = Math.min(length, measureReach());
      const isShown = strength > 0 && headAge < reach;
      geometry.setDrawRange(0, isShown ? quads.length * 6 : 0);
      if (!isShown) return;

      for (let row = 0, back = 0; row < rows; row++) {
        const time = clock - lerp(headAge, reach, row / segments);
        while (back < count - 2 && times[slot(back + 1)] > time) back++;
        placeCenter(row, back, time);
      }
      if (ballPosition) clearance.aim(camera, ballPosition);
      for (let row = 0; row < rows; row++) {
        placeEdges(row, lerp(headAge, reach, row / segments) / reach, ballPosition !== undefined, camera.position);
      }
      positions.needsUpdate = true;
      alphas.needsUpdate = true;
    },
    /** Bỏ quãng đường cũ khi nguồn bị dời chỗ hoặc bắt đầu đường bay mới. */
    cut,
    clear() {
      cut();
      geometry.setDrawRange(0, 0);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

export type Ribbon = ReturnType<typeof createRibbon>;
