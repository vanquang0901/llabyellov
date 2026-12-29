import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from "three";
import { seededRandom } from "@/lib/random";

// Mọi bề mặt dùng số ngẫu nhiên có seed để giống hệt nhau ở mọi lần tải.
export { seededRandom };

export const BRAND = { blue: "#0d3b8c", orange: "#f59a1b", sky: "#6cb9e8" };

export function createCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Trình duyệt không hỗ trợ canvas 2D.");
  return { canvas, context };
}

export function toTexture(canvas: HTMLCanvasElement, { repeat = false } = {}) {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  if (repeat) texture.wrapS = texture.wrapT = RepeatWrapping;
  return texture;
}

/** Value noise lặp liền mạch ở hai mép. */
function addTiledNoise(target: Float32Array, size: number, cells: number, amount: number, random: () => number) {
  const lattice = Float32Array.from({ length: cells * cells }, () => random() - 0.5);
  const step = cells / size;
  // Phần theo x giống nhau ở mọi hàng nên tính một lần, không lặp lại cho cả triệu điểm ảnh.
  const [left, right, blend] = [new Int32Array(size), new Int32Array(size), new Float64Array(size)];
  for (let x = 0; x < size; x++) {
    const fx = x * step;
    left[x] = Math.floor(fx);
    right[x] = (left[x] + 1) % cells;
    blend[x] = (fx - left[x]) ** 2 * (3 - 2 * (fx - left[x]));
  }
  for (let y = 0; y < size; y++) {
    const fy = y * step;
    const y0 = Math.floor(fy);
    const ty = (fy - y0) ** 2 * (3 - 2 * (fy - y0));
    const row0 = y0 * cells;
    const row1 = ((y0 + 1) % cells) * cells;
    for (let x = 0; x < size; x++) {
      const tx = blend[x];
      const top = lattice[row0 + left[x]] * (1 - tx) + lattice[row0 + right[x]] * tx;
      const bottom = lattice[row1 + left[x]] * (1 - tx) + lattice[row1 + right[x]] * tx;
      target[y * size + x] += (top * (1 - ty) + bottom * ty) * amount;
    }
  }
}

/** Tô ảnh xám vuông; `getLevel` trả độ sáng 0–1 của từng điểm ảnh, gọi lần lượt từ trái sang, trên xuống. */
function paintGray(context: CanvasRenderingContext2D, size: number, getLevel: (index: number) => number) {
  const image = context.createImageData(size, size);
  const { data } = image;
  for (let i = 0, offset = 0; i < size * size; i++, offset += 4) {
    const level = getLevel(i) * 255;
    data[offset] = data[offset + 1] = data[offset + 2] = level;
    data[offset + 3] = 255;
  }
  context.putImageData(image, 0, 0);
}

/** `contrast` thấp cho bề mặt phẳng mịn, cao cho bê tông thô. */
function drawConcrete(size: number, contrast: number) {
  const { canvas, context } = createCanvas(size, size);
  const random = seededRandom(7);
  const values = new Float32Array(size * size).fill(0.9);
  for (const [cells, amount] of [[4, 0.1], [9, 0.09], [24, 0.06], [80, 0.05]] as const) {
    addTiledNoise(values, size, cells, amount * contrast, random);
  }

  paintGray(context, size, (i) => values[i] + (random() - 0.5) * 0.05);

  // Lỗ rỗ li ti của bê tông.
  context.fillStyle = "rgba(40,38,36,0.35)";
  for (let i = 0; i < 260; i++) {
    context.beginPath();
    context.arc(random() * size, random() * size, 0.6 + random() * 1.4, 0, Math.PI * 2);
    context.fill();
  }
  return { canvas, context, random };
}

export function createConcreteTexture() {
  return toTexture(drawConcrete(1024, 0.8).canvas, { repeat: true });
}

/** Tấm bê tông 2 × 2 m có mạch ghép và lỗ ty, dùng cho tường. */
export function createPanelTexture() {
  const size = 1024;
  const { canvas, context, random } = drawConcrete(size, 0.45);
  const panel = size / 2;
  for (let row = 0; row < 2; row++) {
    for (let column = 0; column < 2; column++) {
      const x = column * panel;
      const y = row * panel;
      context.fillStyle = `rgba(30,28,26,${random() * 0.1})`;
      context.fillRect(x, y, panel, panel);
      context.fillStyle = "rgba(35,33,31,0.55)";
      context.fillRect(x, y, panel, 5);
      context.fillRect(x, y, 5, panel);
      context.fillStyle = "rgba(255,255,255,0.18)";
      context.fillRect(x, y + 5, panel, 2);
      context.fillStyle = "rgba(35,33,31,0.5)";
      for (const [u, v] of [[0.2, 0.25], [0.8, 0.25], [0.2, 0.75], [0.8, 0.75]]) {
        context.beginPath();
        context.arc(x + panel * u, y + panel * v, 5, 0, Math.PI * 2);
        context.fill();
      }
    }
  }
  return toTexture(canvas, { repeat: true });
}

/** Sàn vinyl: gần như trắng để nhân với màu vật liệu, có mạch ghép mờ. */
export function createVinylTexture() {
  const size = 512;
  const { canvas, context } = createCanvas(size, size);
  const values = new Float32Array(size * size).fill(0.965);
  const random = seededRandom(21);
  addTiledNoise(values, size, 5, 0.05, random);
  addTiledNoise(values, size, 90, 0.025, random);
  paintGray(context, size, (i) => values[i]);
  context.fillStyle = "rgba(0,0,0,0.14)";
  context.fillRect(0, 0, size, 2);
  context.fillRect(0, 0, 2, size);
  return toTexture(canvas, { repeat: true });
}

/** Một mắt lưới 10 × 10 cm. */
export function createNetTexture() {
  const size = 128;
  const { canvas, context } = createCanvas(size, size);
  context.fillStyle = "#17191d";
  context.fillRect(0, 0, size, 9);
  context.fillRect(0, 0, 9, size);
  return toTexture(canvas, { repeat: true });
}

/** Quầng sáng quanh đèn. */
export function createGlowTexture() {
  const size = 128;
  const { canvas, context } = createCanvas(size, size);
  const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, "rgba(255,255,255,0.9)");
  gradient.addColorStop(0.18, "rgba(255,255,255,0.35)");
  gradient.addColorStop(0.5, "rgba(235,242,255,0.07)");
  gradient.addColorStop(1, "rgba(235,242,255,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);
  return toTexture(canvas);
}

/** Biểu tượng bóng chuyền: ba cụm múi xoáy quanh tâm. */
function drawBall(context: CanvasRenderingContext2D, x: number, y: number, radius: number, seam: string) {
  context.save();
  context.translate(x, y);
  context.scale(radius, radius);
  context.fillStyle = "#ffffff";
  context.beginPath();
  context.arc(0, 0, 1, 0, Math.PI * 2);
  context.fill();
  context.clip();

  context.strokeStyle = seam;
  context.lineWidth = 0.085;
  const rim = (degrees: number) => {
    const angle = (degrees * Math.PI) / 180;
    return [Math.cos(angle) * 1.05, Math.sin(angle) * 1.05] as const;
  };
  for (let i = 0; i < 3; i++) {
    context.beginPath();
    context.moveTo(0, 0);
    context.quadraticCurveTo(0.48, -0.42, ...rim(-90));
    context.moveTo(0.27, -0.4);
    context.quadraticCurveTo(0.62, -0.22, ...rim(8));
    context.moveTo(0.23, -0.72);
    context.quadraticCurveTo(0.6, -0.62, ...rim(-28));
    context.stroke();
    context.rotate((Math.PI * 2) / 3);
  }
  context.restore();
}

function drawWordmark(context: CanvasRenderingContext2D, x: number, y: number, size: number, fontFamily: string) {
  context.fillStyle = "#ffffff";
  context.font = `800 ${size}px ${fontFamily}`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText("VOLLEYBALL", x, y);
}

export function createBannerTexture(fontFamily: string) {
  const { canvas, context } = createCanvas(512, 1152);
  const gradient = context.createLinearGradient(0, 0, 0, 1152);
  gradient.addColorStop(0, "#0b3278");
  gradient.addColorStop(0.5, BRAND.blue);
  gradient.addColorStop(1, "#0b3278");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 512, 1152);
  drawBall(context, 256, 520, 132, BRAND.blue);
  drawWordmark(context, 256, 716, 62, fontFamily);
  return toTexture(canvas);
}

export function createScoreboardTexture(fontFamily: string) {
  const width = 1536;
  const height = 832;
  const { canvas, context } = createCanvas(width, height);
  const gradient = context.createRadialGradient(width / 2, height * 0.42, 60, width / 2, height / 2, width * 0.6);
  gradient.addColorStop(0, "#1450b4");
  gradient.addColorStop(1, "#0a2f78");
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);

  const polygon = (color: string, points: [number, number][]) => {
    context.fillStyle = color;
    context.beginPath();
    points.forEach(([x, y]) => context.lineTo(x * width, y * height));
    context.fill();
  };
  polygon(BRAND.orange, [[0, 0.38], [0, 0.62], [0.17, 1], [0.13, 1]]);
  polygon(BRAND.sky, [[0, 0.62], [0, 1], [0.13, 1]]);
  polygon("#ffffff", [[0, 0.605], [0, 0.635], [0.136, 1], [0.126, 1]]);
  polygon(BRAND.orange, [[1, 0.5], [1, 0.76], [0.8, 1], [0.67, 1]]);
  polygon(BRAND.sky, [[1, 0.79], [1, 1], [0.825, 1]]);

  drawBall(context, width / 2, height * 0.36, 178, "#1247a3");
  drawWordmark(context, width / 2, height * 0.71, 142, fontFamily);
  return toTexture(canvas);
}

export function createSignTexture(fontFamily: string) {
  const { canvas, context } = createCanvas(384, 112);
  context.fillStyle = "#1250b8";
  context.fillRect(0, 0, 384, 112);
  context.fillStyle = "#ffffff";
  context.font = `700 58px ${fontFamily}`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText("LỐI VÀO", 192, 60);
  return toTexture(canvas);
}
