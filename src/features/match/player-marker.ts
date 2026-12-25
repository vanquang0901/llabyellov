import { Color, Mesh, MeshBasicMaterial, RingGeometry } from "three";

const OWN_COLOR = new Color("#4de1ff");
const CALLED_COLOR = new Color("#ffd23f");
const PULSES_PER_SECOND = 2.4;

/** Vòng dưới chân để nhận ra mình giữa mười hai người; vàng và nhấp nháy khi bóng là của mình. */
export function createPlayerMarker() {
  const mesh = new Mesh(
    new RingGeometry(0.42, 0.5, 48).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false }),
  );
  mesh.name = "Player_Marker";
  mesh.visible = false;
  return {
    mesh,
    show(spot: { x: number; z: number } | null, isCalled: boolean, time: number) {
      mesh.visible = spot !== null;
      if (!spot) return;
      mesh.position.set(spot.x, 0.011, spot.z);
      const pulse = isCalled ? 0.5 + 0.5 * Math.sin(time * PULSES_PER_SECOND * 2 * Math.PI) : 0;
      mesh.scale.setScalar(1 + pulse * 0.25);
      mesh.material.color.copy(isCalled ? CALLED_COLOR : OWN_COLOR);
      mesh.material.opacity = isCalled ? 0.95 : 0.6;
    },
    dispose() {
      mesh.geometry.dispose();
      mesh.material.dispose();
    },
  };
}
