import { BufferGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial, Quaternion, Vector3 } from "three";
import type { VfxConfig } from "./vfx-config";

type SpinLines = VfxConfig["spinLines"];

const UP = new Vector3(0, 1, 0);
const SEGMENTS = 18;

/**
 * Các nét cong nằm trên mặt cầu quanh trục +Y, đầu nét đậm và đuôi tan dần
 * ngược chiều xoáy. Mỗi nét một vĩ độ: nếu trùng nhau, bóng xoáy nhanh sẽ trông
 * như quay ngược.
 */
function buildGeometry({ count, spacing, radius, width, arc }: SpinLines) {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  for (let line = 0; line < count; line++) {
    const latitude = (line - (count - 1) / 2) * spacing;
    const head = (line / count) * Math.PI * 2;
    for (let i = 0; i <= SEGMENTS; i++) {
      const along = i / SEGMENTS;
      const angle = head - along * arc;
      const alpha = Math.min(1, along * 6) * (1 - along) ** 1.2;
      for (const side of [-1, 1]) {
        const tilt = latitude + (side * width * (1 - along * 0.6)) / (2 * radius);
        const reach = Math.cos(tilt) * radius;
        positions.push(Math.cos(angle) * reach, Math.sin(tilt) * radius, -Math.sin(angle) * reach);
        colors.push(1, 1, 1, alpha);
      }
      if (i === SEGMENTS) continue;
      const a = positions.length / 3 - 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 4));
  geometry.setIndex(indices);
  return geometry;
}

/** Nét xoáy ôm sát bóng: hướng của trục cho biết xoáy lên, xoáy xuống hay xoáy ngang. */
export function createSpinArcs(style: SpinLines) {
  const geometry = buildGeometry(style);
  geometry.setDrawRange(0, 0);
  const material = new MeshBasicMaterial({ color: style.color, vertexColors: true, transparent: true, depthWrite: false });
  const mesh = new Mesh(geometry, material);
  mesh.name = "Vfx_Spin_Arcs";
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;

  const axis = new Vector3();
  const twist = new Quaternion();
  let phase = 0;
  return {
    mesh,
    /** `strength` từ 0 tới 1; 0 là ẩn. */
    update(position: Vector3, spin: Vector3, strength: number, delta: number) {
      const speed = spin.length();
      const isShown = strength > 0 && speed > 0;
      geometry.setDrawRange(0, isShown ? Infinity : 0);
      if (!isShown) return;
      phase = (phase + speed * delta) % (Math.PI * 2);
      axis.copy(spin).divideScalar(speed);
      mesh.position.copy(position);
      mesh.quaternion.setFromUnitVectors(UP, axis).multiply(twist.setFromAxisAngle(UP, phase));
      material.opacity = style.opacity * strength;
    },
    clear() {
      geometry.setDrawRange(0, 0);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
