import { Color, DoubleSide, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial } from "three";
import {
  createBannerTexture,
  createConcreteTexture,
  createNetTexture,
  createPanelTexture,
  createScoreboardTexture,
  createSignTexture,
  createVinylTexture,
} from "./textures";

/** Bộ vật liệu dùng chung, tạo một lần cho cả nhà thi đấu để giảm draw call. */
export function createMaterials(fontFamily: string) {
  const concrete = createConcreteTexture();
  const panel = createPanelTexture();
  const vinyl = createVinylTexture();
  const net = createNetTexture();

  return {
    concrete: new MeshStandardMaterial({
      color: "#9f9895",
      map: concrete,
      bumpMap: concrete,
      bumpScale: 0.6,
      roughness: 0.92,
      vertexColors: true,
    }),
    wall: new MeshStandardMaterial({
      color: "#c9c3c1",
      map: panel,
      bumpMap: panel,
      bumpScale: 0.8,
      roughness: 0.9,
      vertexColors: true,
    }),
    // Giảm phản xạ gương để ánh đèn không làm bạc màu sàn.
    freeZone: new MeshPhysicalMaterial({ color: "#1292aa", map: vinyl, roughness: 0.32, specularIntensity: 0.35 }),
    court: new MeshPhysicalMaterial({ color: "#fa8f6b", map: vinyl, roughness: 0.36, specularIntensity: 0.35 }),
    line: new MeshStandardMaterial({ color: "#ffffff", roughness: 0.5 }),
    paddedBlue: new MeshStandardMaterial({ color: "#1448b0", roughness: 0.48 }),
    barrier: new MeshStandardMaterial({ color: "#1448b0", roughness: 0.55, vertexColors: true }),
    netBand: new MeshStandardMaterial({ color: "#f4f4f2", roughness: 0.8 }),
    netMesh: new MeshStandardMaterial({
      map: net,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      roughness: 1,
    }),
    antennaRed: new MeshStandardMaterial({ color: "#d8232a", roughness: 0.5 }),
    steel: new MeshStandardMaterial({ color: "#4a4c51", roughness: 0.55, metalness: 0.4 }),
    roof: new MeshStandardMaterial({ color: "#2c2d31", roughness: 0.95 }),
    rail: new MeshStandardMaterial({ color: "#3a3c40", roughness: 0.4, metalness: 0.6 }),
    dark: new MeshBasicMaterial({ color: "#17181b" }),
    // Sáng hơn 1.0 để đèn vẫn rực khi phản chiếu xuống sàn qua environment map.
    lamp: new MeshBasicMaterial({ color: new Color(8, 8, 8) }),
    screenFrame: new MeshStandardMaterial({ color: "#0c0e12", roughness: 0.5 }),
    screen: new MeshBasicMaterial({ map: createScoreboardTexture(fontFamily) }),
    banner: new MeshStandardMaterial({ map: createBannerTexture(fontFamily), roughness: 0.85 }),
    sign: new MeshBasicMaterial({ map: createSignTexture(fontFamily) }),
  };
}

export type ArenaMaterials = ReturnType<typeof createMaterials>;
