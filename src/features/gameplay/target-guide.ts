import { Color, DoubleSide, GreaterDepth, Group, MathUtils, Mesh, ShaderMaterial, type PerspectiveCamera, type Vector3 } from "three";
import { createQuadPool } from "@/features/vfx/quad-pool";
import type { TargetState } from "./play-state";
import { getPowerStage, type PowerStage } from "./power";

type Point = { x: number; z: number };

/** Viền tối quanh mọi nét, để đọc được trên cả sàn cam, sàn xanh lẫn áo hai đội. */
const EDGE_COLOR = new Color("#0a1626");
const AIM_COLOR = new Color("#ffffff");
const CLAMPED_COLOR = new Color("#ffc21f");
const IN_COLOR = new Color("#5dff9b");
const OUT_COLOR = new Color("#ff4a5c");

/** Càng mạnh thì đường bóng càng nóng màu và càng dày. `width` là nửa bề dày, mét. */
const PATH_STYLES: Record<PowerStage["id"], { color: Color; width: number }> = {
  low: { color: new Color("#d8f4ff"), width: 0.026 },
  medium: { color: new Color("#ffe04a"), width: 0.032 },
  high: { color: new Color("#ff9d2e"), width: 0.039 },
  max: { color: new Color("#ff4fa0"), width: 0.047 },
};

/** Cao hơn mọi dấu khác trên sàn: vạch sân 0,008, bụi 0,01, vòng dưới chân 0,011, điểm rơi 0,012. */
const HEIGHT = 0.015;
/** Camera ở xa hơn mức này thì vòng ngắm to lên và nét đứt giãn ra cho dễ thấy, mét. */
const FULL_SIZE_DISTANCE = 11;
const MAX_ENLARGE = 2;
const AIM_OPACITY = 0.65;
/** Đường bóng hiện dần trong ngần này giây. */
const FADE_SECONDS = 0.12;

export const MAX_DASHES = 64;
/** Một nét và khoảng trống sau nó dài chừng này mét khi nhìn gần. */
const DASH_PERIOD = 0.42;
const DASH_SHARE = 0.6;
/** Các nét trôi từ tay về phía điểm rơi, số nhịp mỗi giây. */
const FLOW_SPEED = 1.1;
/** Đoạn sát tay mờ dần để không che tay và bóng, mét. */
const HAND_FADE = { from: 0.15, to: 1.1 };
/** Độ đậm của phần đường bóng bị người hoặc vật che khuất. */
const HIDDEN_OPACITY = 0.4;

/** Khớp với các nhánh trong `floorFragmentShader`. */
const MARKS = { aim: 0, clamped: 1, in: 2, out: 3 };

/** `cover` phủ một lớp màu lên trên lớp đã có. */
const blendGlsl = /* glsl */ `
const vec3 EDGE = vec3(${EDGE_COLOR.toArray().map((channel) => channel.toFixed(5)).join(", ")});

vec4 cover(vec4 base, vec3 color, float alpha) {
  float total = alpha + base.a * (1.0 - alpha);
  return vec4(mix(base.rgb, color, alpha / max(total, 0.0001)), total);
}
`;

/** Trục y của hình luôn chỉ ra xa camera, nên hình nhìn như nhau ở mọi góc. */
const floorVertexShader = /* glsl */ `
attribute vec3 aSpot;
attribute vec2 aFacing;
attribute vec3 aShape;
attribute vec4 aColor;
varying vec2 vPoint;
varying vec3 vShape;
varying vec4 vColor;

void main() {
  vec2 local = position.xy * 2.0 * aSpot.z;
  vec2 offset = vec2(-aFacing.y, aFacing.x) * local.x + aFacing * local.y;
  vPoint = local / aShape.y;
  vShape = aShape;
  vColor = aColor;
  gl_Position = projectionMatrix * viewMatrix * vec4(aSpot.x + offset.x, ${HEIGHT}, aSpot.y + offset.y, 1.0);
}
`;

/**
 * `stroke` trả độ phủ của nét và của viền tối quanh nét; nhìn xiên từ xa thì nét vẫn dày ít nhất vài
 * điểm ảnh. Bốn nhánh lần lượt là: vòng hở bốn phía, hình thoi có gạch ngang, vòng kín có chấm
 * giữa và vòng kín có dấu nhân. Vòng tròn sai số vẽ đúng cỡ thật dưới các nét đó; điểm rơi ngoài sân
 * thì viền của nó đứt quãng thành 16 đoạn. Bán kính 0 (`vShape.z`) là không có vòng sai số.
 */
const floorFragmentShader = /* glsl */ `
varying vec2 vPoint;
varying vec3 vShape;
varying vec4 vColor;
${blendGlsl}
vec2 stroke(float offset, float halfWidth) {
  float pixel = fwidth(offset);
  float inner = max(halfWidth, 1.4 * pixel);
  float outer = inner + max(0.02, 1.2 * pixel);
  return 1.0 - smoothstep(vec2(inner, outer) - 0.5 * pixel, vec2(inner, outer) + 0.5 * pixel, vec2(abs(offset)));
}

vec2 disc(vec2 point, float radius) {
  return stroke(length(point), radius);
}

void main() {
  float r = length(vPoint);
  vec2 ink;
  if (vShape.x < 0.5) {
    float gap = smoothstep(0.06, 0.08, min(abs(vPoint.x), abs(vPoint.y)));
    ink = max(stroke(r - 0.36, 0.028) * gap, disc(vPoint, 0.035));
  } else if (vShape.x < 1.5) {
    ink = stroke((abs(vPoint.x) + abs(vPoint.y)) * 0.7071 - 0.31, 0.034);
    ink = max(ink, disc(vec2(max(abs(vPoint.x) - 0.11, 0.0), vPoint.y), 0.04));
  } else if (vShape.x < 2.5) {
    ink = max(stroke(r - 0.2, 0.03), disc(vPoint, 0.05));
  } else {
    float inside = 1.0 - smoothstep(0.28, 0.29, r);
    ink = max(stroke((vPoint.x + vPoint.y) * 0.7071, 0.03), stroke((vPoint.x - vPoint.y) * 0.7071, 0.03)) * inside;
    ink = max(ink, stroke(r - 0.29, 0.024));
  }

  vec4 color = vec4(0.0);
  if (vShape.z > 0.0) {
    float offset = r * vShape.y - vShape.z;
    float pixel = fwidth(offset);
    color = cover(color, mix(vColor.rgb, vec3(1.0), 0.35), 0.3 * (1.0 - smoothstep(-pixel, pixel, offset)));
    vec2 rim = stroke(offset, 0.012);
    if (vShape.x > 2.5) rim *= smoothstep(0.1, 0.16, abs(fract(atan(vPoint.y, vPoint.x) * 2.5465) - 0.5));
    color = cover(color, EDGE, 0.35 * rim.y);
    color = cover(color, vColor.rgb, 0.8 * rim.x);
  }
  color = cover(color, EDGE, 0.6 * ink.y);
  color = cover(color, vColor.rgb, ink.x);
  gl_FragColor = vec4(color.rgb, color.a * vColor.a);
  #include <colorspace_fragment>
}
`;

/**
 * Mỗi nét là một viên thuốc luôn quay mặt về camera, nên đường bóng bay thẳng ra xa vẫn đọc được. Hai đầu
 * thụt vào nửa bề dày để đầu tròn không lấp mất khoảng trống. Độ dài trên màn hình tính bằng nửa chiều cao
 * khung hình; nét ở sát hoặc sau lưng camera thì bỏ.
 */
const pathVertexShader = /* glsl */ `
attribute vec3 aFrom;
attribute vec3 aTo;
attribute float aAlpha;
uniform float uWidth;
varying vec2 vPoint;
varying vec2 vFrom;
varying vec2 vTo;
varying float vHalfWidth;
varying float vAlpha;

void main() {
  vec4 from = projectionMatrix * viewMatrix * vec4(aFrom, 1.0);
  vec4 to = projectionMatrix * viewMatrix * vec4(aTo, 1.0);
  vAlpha = aAlpha;
  if (min(from.w, to.w) < 0.5) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec2 frame = vec2(projectionMatrix[1][1] / projectionMatrix[0][0], 1.0);
  vFrom = from.xy / from.w * frame;
  vTo = to.xy / to.w * frame;
  vHalfWidth = clamp(uWidth * projectionMatrix[1][1] / (0.5 * (from.w + to.w)), 0.0042, 0.014);
  vec2 along = vTo - vFrom;
  float size = length(along);
  along = size > 0.00001 ? along / size : vec2(1.0, 0.0);
  float inset = min(vHalfWidth, 0.5 * size);
  vFrom += along * inset;
  vTo -= along * inset;
  float reach = vHalfWidth + 0.006;
  vPoint = mix(vFrom, vTo, position.x + 0.5) + (along * sign(position.x) + vec2(-along.y, along.x) * sign(position.y)) * reach;
  gl_Position = vec4(vPoint / frame, mix(from.z / from.w, to.z / to.w, position.x + 0.5), 1.0);
}
`;

const pathFragmentShader = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vPoint;
varying vec2 vFrom;
varying vec2 vTo;
varying float vHalfWidth;
varying float vAlpha;
${blendGlsl}
void main() {
  vec2 along = vTo - vFrom;
  float t = clamp(dot(vPoint - vFrom, along) / max(dot(along, along), 0.0000001), 0.0, 1.0);
  float offset = length(vPoint - vFrom - along * t) - vHalfWidth;
  float pixel = fwidth(vPoint.y) + fwidth(vPoint.x);
  float core = 1.0 - smoothstep(-0.5 * pixel, 0.5 * pixel, offset);
  float edge = 1.0 - smoothstep(0.0015, 0.0045, offset);
  vec4 color = cover(vec4(EDGE, 0.55 * edge), uColor, core);
  gl_FragColor = vec4(color.rgb, color.a * vAlpha * uOpacity);
  #include <colorspace_fragment>
}
`;

const SHARED = { side: DoubleSide, transparent: true, depthWrite: false, toneMapped: false };

const writePoint = (a: Vector3, b: Vector3, t: number, out: Float32Array, index: number) => {
  out[index * 3] = MathUtils.lerp(a.x, b.x, t);
  out[index * 3 + 1] = MathUtils.lerp(a.y, b.y, t);
  out[index * 3 + 2] = MathUtils.lerp(a.z, b.z, t);
};

/**
 * Cắt đường bóng thành các nét cách đều nhau theo quãng đường, không theo thời gian: bóng nhanh
 * hay chậm thì nét vẫn đều. `spacing` là nhịp mong muốn, đường dài quá sức chứa thì giãn đều ra; `offset`
 * (0–1) là phần nhịp mà các nét đã trôi đi. Ghi hai đầu nét vào `from` và `to`, khoảng cách từ tay tới
 * giữa nét vào `distances`; trả về số nét.
 */
export function cutDashes(
  path: readonly Vector3[], spacing: number, offset: number, from: Float32Array, to: Float32Array, distances: Float32Array,
) {
  let length = 0;
  for (let i = 1; i < path.length; i++) length += path[i].distanceTo(path[i - 1]);
  if (length === 0) return 0;
  const period = Math.max(spacing, length / (MAX_DASHES - 1));

  let count = 0;
  let segment = 0;
  let walked = 0;
  let step = path[0].distanceTo(path[1]);
  // Nét đầu và nét cuối bị cắt ở hai đầu đường, nên nét mọc ra và tan đi dần thay vì nhảy.
  for (let start = (offset - 1) * period; start < length && count < MAX_DASHES; start += period) {
    const head = Math.max(0, start);
    const tail = Math.min(length, start + period * DASH_SHARE);
    if (tail <= head) continue;
    for (let end = 0; end < 2; end++) {
      const distance = end === 0 ? head : tail;
      while (walked + step < distance && segment < path.length - 2) {
        walked += step;
        segment++;
        step = path[segment].distanceTo(path[segment + 1]);
      }
      const t = step > 0 ? Math.min(1, (distance - walked) / step) : 0;
      writePoint(path[segment], path[segment + 1], t, end === 0 ? from : to, count);
    }
    distances[count++] = (head + tail) / 2;
  }
  return count;
}

/**
 * Phần ngắm trên sân: vòng ngắm luôn hiện nhưng kín đáo; khi lấy lực hoặc giơ tay chắn thì có thêm
 * đường bóng và điểm rơi. Cú lấy lực còn có vòng tròn cho biết bóng lệch tới đâu khi thả đúng nhịp;
 * cú chắn không có sai số nào nói trước được (`radius` bằng 0) nên không vẽ vòng đó. Tối đa ba lệnh vẽ.
 */
export function createTargetGuide() {
  const floor = createQuadPool({
    name: "Target_Floor",
    capacity: 2,
    attributes: { aSpot: 3, aFacing: 2, aShape: 3, aColor: 4 },
    state: {},
    material: new ShaderMaterial({ ...SHARED, vertexShader: floorVertexShader, fragmentShader: floorFragmentShader }),
  });
  const uniforms = { uColor: { value: new Color() }, uWidth: { value: 0 }, uOpacity: { value: 0 } };
  const pathShaders = { ...SHARED, vertexShader: pathVertexShader, fragmentShader: pathFragmentShader };
  const dashes = createQuadPool({
    name: "Target_Path",
    capacity: MAX_DASHES,
    attributes: { aFrom: 3, aTo: 3, aAlpha: 1 },
    state: { distance: 1 },
    material: new ShaderMaterial({ ...pathShaders, uniforms }),
  });
  // Vẽ lại đúng các nét đó ở phần bị che, mờ hơn: đường bóng không đứt quãng sau lưng cầu thủ.
  const hiddenUniforms = { uColor: uniforms.uColor, uWidth: uniforms.uWidth, uOpacity: { value: 0 } };
  const hidden = new Mesh(dashes.mesh.geometry, new ShaderMaterial({ ...pathShaders, uniforms: hiddenUniforms, depthFunc: GreaterDepth }));
  hidden.name = "Target_Path_Hidden";
  hidden.frustumCulled = false;

  // Vẽ sau tấm lưới trong suốt (0) để không bị lưới phủ mờ.
  floor.mesh.renderOrder = 1;
  hidden.renderOrder = 2;
  dashes.mesh.renderOrder = 3;
  const group = new Group();
  group.name = "Target_Guide";
  group.add(floor.mesh, hidden, dashes.mesh);

  let [flow, age] = [0, 0];

  const getEnlarge = (camera: PerspectiveCamera, { x, z }: Point) =>
    MathUtils.clamp(Math.hypot(x - camera.position.x, camera.position.y, z - camera.position.z) / FULL_SIZE_DISTANCE, 1, MAX_ENLARGE);
  const addMark = (kind: number, spot: Point, color: Color, opacity: number, camera: PerspectiveCamera, radius = 0) => {
    const i = floor.claim();
    const { x, z } = spot;
    const { aSpot, aFacing, aShape, aColor } = floor.data;
    const dx = x - camera.position.x;
    const dz = z - camera.position.z;
    const flat = Math.hypot(dx, dz);
    const scale = getEnlarge(camera, spot);
    aSpot[i * 3] = x;
    aSpot[i * 3 + 1] = z;
    aSpot[i * 3 + 2] = Math.max(0.5 * scale, radius) + 0.12 * scale;
    aFacing[i * 2] = flat > 0 ? dx / flat : 0;
    aFacing[i * 2 + 1] = flat > 0 ? dz / flat : -1;
    aShape[i * 3] = kind;
    aShape[i * 3 + 1] = scale;
    aShape[i * 3 + 2] = radius;
    color.toArray(aColor, i * 4);
    aColor[i * 4 + 3] = opacity;
  };

  return {
    group,
    /** Gọi mỗi khung hình. `null` là không có gì để ngắm (đang xem máy đấu, ngoài pha bóng). */
    show(target: TargetState | null, camera: PerspectiveCamera, delta: number) {
      const preview = target?.preview ?? null;
      age = preview ? age + delta : 0;
      flow = (flow + delta * FLOW_SPEED) % 1;
      floor.clear();
      dashes.clear();
      if (preview) {
        const strength = Math.min(1, age / FADE_SECONDS);
        const { path, landing, inBounds, radius, power } = preview;
        // Bán kính không dương (cú chắn) hoặc không phải số thì chỉ vẽ dấu điểm rơi, không vẽ vòng sai số.
        addMark(inBounds ? MARKS.in : MARKS.out, landing, inBounds ? IN_COLOR : OUT_COLOR, strength, camera, radius > 0 ? radius : 0);
        const { color, width } = PATH_STYLES[getPowerStage(power).id];
        uniforms.uColor.value.copy(color);
        uniforms.uWidth.value = width;
        uniforms.uOpacity.value = strength;
        hiddenUniforms.uOpacity.value = strength * HIDDEN_OPACITY;
        const { aFrom, aTo, aAlpha, distance } = dashes.data;
        const count = cutDashes(path, DASH_PERIOD * getEnlarge(camera, landing), flow, aFrom, aTo, distance);
        for (let i = 0; i < count; i++) aAlpha[dashes.claim()] = MathUtils.smoothstep(distance[i], HAND_FADE.from, HAND_FADE.to);
      }
      if (target) {
        const { target: spot, isClamped } = target;
        if (isClamped) addMark(MARKS.clamped, spot, CLAMPED_COLOR, 1, camera);
        else addMark(MARKS.aim, spot, AIM_COLOR, AIM_OPACITY, camera);
      }
      floor.upload();
      dashes.upload();
    },
    dispose() {
      floor.dispose();
      dashes.dispose();
      hidden.material.dispose();
    },
  };
}
