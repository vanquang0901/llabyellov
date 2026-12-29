import { BufferGeometry, Color, Float32BufferAttribute, MathUtils, Mesh, MeshStandardMaterial, Vector3 } from "three";
import { createCanvas, seededRandom, toTexture } from "@/features/arena/textures";

const COLORS = { blue: "#1746b8", yellow: "#ffc91f", white: "#f7f7f3" };
/** Mỗi mặt khối lập phương phồng thành ba múi song song; mặt kề nhau xoay 90 độ. */
const PANELS = [COLORS.yellow, COLORS.white, COLORS.blue];
const FACES: [normal: Vector3, across: Vector3][] = [
  [new Vector3(1, 0, 0), new Vector3(0, 1, 0)],
  [new Vector3(-1, 0, 0), new Vector3(0, 1, 0)],
  [new Vector3(0, 1, 0), new Vector3(0, 0, 1)],
  [new Vector3(0, -1, 0), new Vector3(0, 0, 1)],
  [new Vector3(0, 0, 1), new Vector3(1, 0, 0)],
  [new Vector3(0, 0, -1), new Vector3(1, 0, 0)],
];
const SEAM_WIDTH = 0.05;
const SEAM_DEPTH = 0.018;

/**
 * Các vạch chia một cạnh của múi, từ 0 tới 1. Hai ô sát mỗi mép rộng `1 / fine` để rãnh ghép lõm
 * và bắt sáng đúng hình; phần giữa chỉ là mặt cầu trơn nên chia thưa thành `coarse` ô.
 */
function getTicks(fine: number, coarse: number) {
  const edge = [0, 1 / fine, 2 / fine];
  const middle = Array.from({ length: coarse - 1 }, (_, i) => MathUtils.lerp(2 / fine, 1 - 2 / fine, (i + 1) / coarse));
  return [...edge, ...middle, ...edge.map((tick) => 1 - tick).reverse()];
}
/** Múi rộng 30° và dài 90°: ô ở giữa chừng 5–7°, lệch khỏi mặt cầu chưa tới 0,3 mm. */
const ACROSS = getTicks(14, 4);
const ALONG = getTicks(36, 12);

/** Da bóng: hạt li ti để tạo độ nhám khi nhìn gần. */
function createLeatherTexture() {
  const size = 128;
  const { canvas, context } = createCanvas(size, size);
  const random = seededRandom(5);
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, size, size);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      context.fillStyle = `rgba(0,0,0,${0.25 + random() * 0.2})`;
      context.beginPath();
      context.arc((x + 0.5 + (y % 2) * 0.5) * 8, (y + 0.5) * 8, 2.1, 0, Math.PI * 2);
      context.fill();
    }
  }
  return toTexture(canvas, { repeat: true });
}

/** Mặt cầu 18 múi, rãnh ghép lõm thật vào trong để bắt sáng khi bóng xoay. */
function buildGeometry(radius: number) {
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const [stepsAcross, stepsAlong] = [ACROSS.length - 1, ALONG.length - 1];
  const point = new Vector3();

  FACES.forEach(([normal, across], face) => {
    const along = new Vector3().crossVectors(normal, across);
    PANELS.forEach((_, strip) => {
      const color = new Color(PANELS[(strip + (face % 2) * 2) % 3]);
      const base = positions.length / 3;
      for (let i = 0; i <= stepsAcross; i++) {
        const u = -1 + ((strip + ACROSS[i]) * 2) / 3;
        for (let j = 0; j <= stepsAlong; j++) {
          const v = -1 + ALONG[j] * 2;
          const toSeam = Math.min(ACROSS[i] * (2 / 3), (1 - ACROSS[i]) * (2 / 3), 1 - Math.abs(v));
          const groove = Math.max(0, 1 - toSeam / SEAM_WIDTH) ** 2;
          point
            .copy(normal)
            .addScaledVector(across, Math.tan((u * Math.PI) / 4))
            .addScaledVector(along, Math.tan((v * Math.PI) / 4))
            .setLength(radius * (1 - groove * SEAM_DEPTH));
          positions.push(point.x, point.y, point.z);
          const shade = 1 - groove * 0.55;
          colors.push(color.r * shade, color.g * shade, color.b * shade);
          uvs.push(u * 3, v * 3);
          if (i < stepsAcross && j < stepsAlong) {
            const a = base + i * (stepsAlong + 1) + j;
            const b = a + stepsAlong + 1;
            indices.push(a, b, b + 1, a, b + 1, a + 1);
          }
        }
      }
    });
  });

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function createBallMesh(radius: number) {
  const leather = createLeatherTexture();
  const material = new MeshStandardMaterial({
    vertexColors: true,
    bumpMap: leather,
    bumpScale: 0.35,
    roughness: 0.52,
  });
  const mesh = new Mesh(buildGeometry(radius), material);
  mesh.name = "Volleyball";
  mesh.castShadow = true;
  return {
    mesh,
    dispose() {
      mesh.geometry.dispose();
      leather.dispose();
      material.dispose();
    },
  };
}
