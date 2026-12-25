import { BoxGeometry, Group, PlaneGeometry } from "three";
import { ROOM } from "../dimensions";
import { createMesh, DRAW_ORDER } from "../geometry";
import type { ArenaMaterials } from "../materials";

const WIDTH = 7;
const HEIGHT = 3.8;

/** Scoreboard: màn hình lớn giữa tường phía -X, đối diện Front View. */
export function createScoreboard(materials: ArenaMaterials) {
  const group = new Group();
  group.name = "Scoreboard";
  group.position.set(-ROOM.halfLength + 0.45, 7.05, 0);
  group.rotation.y = Math.PI / 2;

  const screen = createMesh("Scoreboard_Screen", new PlaneGeometry(WIDTH, HEIGHT), materials.screen, {
    cast: false,
    receive: false,
    order: DRAW_ORDER.stand,
  });
  screen.position.z = 0.11;
  group.add(
    createMesh("Scoreboard_Frame", new BoxGeometry(WIDTH + 0.16, HEIGHT + 0.16, 0.2), materials.screenFrame, { cast: false, order: DRAW_ORDER.stand }),
    screen,
  );
  return group;
}
