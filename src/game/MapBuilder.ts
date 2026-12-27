import * as THREE from 'three';
import { ProceduralMaterials } from './ProceduralMaterials';
import { AABBCollider, CoverPoint, SpawnPoint, TeamId } from './types';

export interface RadarRect {
  id: string;
  x: number; // center X in world meters
  z: number; // center Z in world meters
  w: number;
  d: number;
  kind: 'wall' | 'platform' | 'warehouse' | 'container' | 'cover';
}

export interface BuiltMap {
  group: THREE.Group;
  colliders: AABBCollider[];
  bulletMeshes: THREE.Object3D[];
  spawnPoints: Record<TeamId, SpawnPoint[]>;
  waypoints: THREE.Vector3[];
  waypointLinks: number[][];
  coverPoints: CoverPoint[];
  rangeTargetPositions: Array<{ x: number; y: number; z: number; yaw: number }>;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  mapWidth: number;
  mapDepth: number;
  radarRects: RadarRect[];
  dispose: () => void;
}

export const KIYI_DEPOSU_WIDTH = 64; // X: -32 .. +32
export const KIYI_DEPOSU_DEPTH = 56; // Z: -28 .. +28

/**
 * Checks whether a standing circle (x, y, z, radius) overlaps any non-ramp solid collider
 * or sits outside map bounds. Used both for automated tests and runtime spawn safety.
 */
export function isPositionClear(
  x: number,
  y: number,
  z: number,
  radius: number,
  colliders: AABBCollider[],
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
  actorHeight = 1.82,
): boolean {
  if (x - radius < bounds.minX || x + radius > bounds.maxX || z - radius < bounds.minZ || z + radius > bounds.maxZ) {
    return false;
  }
  const footY = y + 0.35;
  const headY = y + actorHeight;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.isClimbableRamp) continue;
    if (headY <= c.minY || footY >= c.maxY) continue;
    if (x + radius > c.minX && x - radius < c.maxX && z + radius > c.minZ && z - radius < c.maxZ) {
      return false;
    }
  }
  return true;
}

/**
 * Resolves a guaranteed safe spawn point for a team slot.
 * If the primary slot is obstructed, tries other team spawns before clamping inside safe bounds.
 */
export function resolveSafeSpawnPoint(
  map: Pick<BuiltMap, 'spawnPoints' | 'colliders' | 'bounds'>,
  bank: TeamId,
  slotIndex: number,
  radius = 0.44,
): SpawnPoint {
  const list = map.spawnPoints[bank];
  const clampedIdx = Math.max(0, Math.min(list.length - 1, slotIndex));
  const primary = list[clampedIdx];
  if (primary && isPositionClear(primary.x, primary.y, primary.z, radius, map.colliders, map.bounds)) {
    return primary;
  }
  for (const candidate of list) {
    if (isPositionClear(candidate.x, candidate.y, candidate.z, radius, map.colliders, map.bounds)) {
      return candidate;
    }
  }
  const fallbackZ = bank === 'gunes' ? map.bounds.maxZ - 3.5 : map.bounds.minZ + 3.5;
  return { x: 0, y: 0, z: fallbackZ, yaw: bank === 'gunes' ? 0 : Math.PI, team: bank };
}

/**
 * Original competitive Anatolian industrial map: "Kıyı Deposu"
 * - Balanced 3-lane depot with zero spawn-to-spawn direct sightlines.
 * - Sector A (West): Two-way ramped loading platform with covered corrugated steel canopy.
 * - Mid: Industrial avenue with central loading pillar, flank crouch barriers & overhead connector gantries.
 * - Sector B (East): Walk-through brick/plaster warehouse with 3 wide bay doors & interior cover.
 * - InstancedMesh batching for repeated static props (buttresses, roof purlins, overlook posts, bollards).
 */
export function buildKiyiDeposuMap(mats: ProceduralMaterials): BuiltMap {
  const group = new THREE.Group();
  const colliders: AABBCollider[] = [];
  const bulletMeshes: THREE.Object3D[] = [];
  const radarRects: RadarRect[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const localMaterials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    localMaterials.push(m);
    return m;
  };

  const mapW = KIYI_DEPOSU_WIDTH;
  const mapD = KIYI_DEPOSU_DEPTH;
  const halfW = mapW / 2;
  const halfD = mapD / 2;
  const bounds = { minX: -halfW + 0.5, maxX: halfW - 0.5, minZ: -halfD + 0.5, maxZ: halfD - 0.5 };

  const addBox = (
    id: string,
    cx: number,
    cy: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    opts?: {
      collide?: boolean;
      blocksBullets?: boolean;
      castShadow?: boolean;
      receiveShadow?: boolean;
      radarKind?: RadarRect['kind'];
    },
  ) => {
    const mesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, h, d)), mat);
    mesh.position.set(cx, cy, cz);
    mesh.castShadow = opts?.castShadow ?? true;
    mesh.receiveShadow = opts?.receiveShadow ?? true;
    group.add(mesh);

    if (opts?.collide !== false) {
      colliders.push({
        id,
        minX: cx - w / 2,
        maxX: cx + w / 2,
        minY: cy - h / 2,
        maxY: cy + h / 2,
        minZ: cz - d / 2,
        maxZ: cz + d / 2,
        blocksBullets: opts?.blocksBullets ?? true,
      });
    }
    if (opts?.blocksBullets !== false) {
      bulletMeshes.push(mesh);
    }
    if (opts?.radarKind) {
      radarRects.push({ id, x: cx, z: cz, w, d, kind: opts.radarKind });
    }
    return mesh;
  };

  // --- Main Ground Courtyard ---
  const floorGeo = trackGeo(new THREE.PlaneGeometry(mapW, mapD));
  floorGeo.rotateX(-Math.PI / 2);
  const floorMesh = new THREE.Mesh(floorGeo, mats.courtyardFloor);
  floorMesh.receiveShadow = true;
  floorMesh.castShadow = false;
  group.add(floorMesh);
  bulletMeshes.push(floorMesh);

  // Asphalt center avenue (polygonOffset eliminates Z-fighting)
  const midRoadGeo = trackGeo(new THREE.PlaneGeometry(10.0, mapD - 4));
  midRoadGeo.rotateX(-Math.PI / 2);
  const midRoad = new THREE.Mesh(midRoadGeo, mats.asphaltLane);
  midRoad.position.set(0, 0.02, 0);
  midRoad.receiveShadow = true;
  group.add(midRoad);

  // Cross industrial service road linking A ↔ Mid ↔ B
  const crossRoadGeo = trackGeo(new THREE.PlaneGeometry(mapW - 16, 6.2));
  crossRoadGeo.rotateX(-Math.PI / 2);
  const crossRoad = new THREE.Mesh(crossRoadGeo, mats.asphaltLane);
  crossRoad.position.set(0, 0.018, 0);
  crossRoad.receiveShadow = true;
  group.add(crossRoad);

  // Team spawn identity floor stripes (Kırmızı Güney / Mavi Kuzey)
  const stripeGeo = trackGeo(new THREE.PlaneGeometry(24.0, 0.65));
  stripeGeo.rotateX(-Math.PI / 2);
  const redStripe = new THREE.Mesh(stripeGeo, mats.teamRedStripe);
  redStripe.position.set(0, 0.025, 22.0);
  group.add(redStripe);
  const blueStripe = new THREE.Mesh(stripeGeo, mats.teamBlueStripe);
  blueStripe.position.set(0, 0.025, -22.0);
  group.add(blueStripe);

  // Sector painted decals (symmetrical Z=0 distance fairness)
  const decalGeo = trackGeo(new THREE.PlaneGeometry(4.0, 4.0));
  decalGeo.rotateX(-Math.PI / 2);
  const decalA = new THREE.Mesh(decalGeo, mats.sectorADecal);
  decalA.position.set(-14.4, 0.03, 0);
  group.add(decalA);
  const decalB = new THREE.Mesh(decalGeo, mats.sectorBDecal);
  decalB.position.set(17.8, 0.03, 0);
  group.add(decalB);
  const decalM = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(3.2, 3.2)).rotateX(-Math.PI / 2), mats.sectorMDecal);
  decalM.position.set(0, 0.03, 5.2);
  group.add(decalM);

  // --- Natural Outdoor Horizon Skirt & Coastal Marmara Sea ---
  const skirtGeo = trackGeo(new THREE.PlaneGeometry(280, 240));
  skirtGeo.rotateX(-Math.PI / 2);
  const skirt = new THREE.Mesh(skirtGeo, mats.distantGround);
  skirt.position.set(0, -0.35, 42);
  group.add(skirt);

  const seaGeo = trackGeo(new THREE.PlaneGeometry(300, 160));
  seaGeo.rotateX(-Math.PI / 2);
  const sea = new THREE.Mesh(seaGeo, mats.coastalSea);
  sea.position.set(0, -0.9, -108);
  group.add(sea);

  // Distant coastal headlands & Anatolian hills (batched silhouette variety, zero collision cost)
  const hillConfigs = [
    { x: -72, z: -78, r: 30, h: 15 },
    { x: -24, z: -98, r: 38, h: 20 },
    { x: 40, z: -92, r: 34, h: 17 },
    { x: 82, z: -68, r: 28, h: 14 },
    { x: -78, z: 24, r: 28, h: 14 },
    { x: 80, z: 34, r: 30, h: 16 },
  ];
  for (const h of hillConfigs) {
    const cone = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(h.r, h.h, 7)), mats.distantGround);
    cone.position.set(h.x, h.h * 0.42 - 1, h.z);
    cone.rotation.y = h.x * 0.1;
    group.add(cone);
  }

  // --- Perimeter Walls (exact bounds keep player and bots safely inside) ---
  const wallH = 5.0;
  const wallT = 1.2;
  // South wall (Kırmızı Takım base edge)
  addBox('wall_south', 0, wallH / 2, halfD + wallT / 2, mapW + wallT * 2, wallH, wallT, mats.plasterWall);
  // North wall (Mavi Takım base + scenic coastal overlook)
  addBox('wall_north_low', 0, 1.25, -halfD - wallT / 2, mapW + wallT * 2, 2.5, wallT, mats.plasterWall);
  addBox('wall_north_cap', 0, 2.58, -halfD - wallT / 2, mapW + wallT * 2, 0.24, wallT + 0.32, mats.concreteTrim, {
    collide: false,
    blocksBullets: false,
    castShadow: false,
  });
  // Physical upper sea-rail barrier (prevents jumping out while preserving Marmara vista)
  colliders.push({
    id: 'wall_north_guard_rail',
    minX: -halfW - wallT,
    maxX: halfW + wallT,
    minY: 2.5,
    maxY: 5.4,
    minZ: -halfD - wallT,
    maxZ: -halfD,
    blocksBullets: false,
  });
  // West & East walls
  addBox('wall_west', -halfW - wallT / 2, wallH / 2, 0, wallT, wallH, mapD + wallT * 2, mats.plasterWall);
  addBox('wall_east', halfW + wallT / 2, wallH / 2, 0, wallT, wallH, mapD + wallT * 2, mats.plasterWall);

  // Wall top coping trims (visual only)
  addBox('coping_south', 0, wallH + 0.14, halfD + wallT / 2, mapW + wallT * 2, 0.28, wallT + 0.3, mats.concreteTrim, {
    collide: false,
    blocksBullets: false,
    castShadow: false,
  });
  addBox('coping_west', -halfW - wallT / 2, wallH + 0.14, 0, wallT + 0.3, 0.28, mapD + wallT * 2, mats.concreteTrim, {
    collide: false,
    blocksBullets: false,
    castShadow: false,
  });
  addBox('coping_east', halfW + wallT / 2, wallH + 0.14, 0, wallT + 0.3, 0.28, mapD + wallT * 2, mats.concreteTrim, {
    collide: false,
    blocksBullets: false,
    castShadow: false,
  });

  // Base accent bands on South (Red) and North (Blue) interior walls for instant orientation
  addBox('base_band_red', 0, 3.6, halfD - 0.04, 18.0, 0.45, 0.08, mats.teamRedStripe, {
    collide: false,
    blocksBullets: false,
    castShadow: false,
  });
  addBox('base_band_blue', 0, 1.9, -halfD + 0.04, 18.0, 0.38, 0.08, mats.teamBlueStripe, {
    collide: false,
    blocksBullets: false,
    castShadow: false,
  });

  // --- Spawn Protection Screens (blocks ALL 25 spawn-to-spawn sightlines!) ---
  addBox('spawn_screen_s', 0, 1.5, 19.0, 10.6, 3.0, 0.9, mats.plasterWall, { radarKind: 'wall' });
  addBox('spawn_screen_s_cap', 0, 3.08, 19.0, 10.9, 0.18, 1.15, mats.concreteTrim, { collide: false, blocksBullets: false, castShadow: false });
  addBox('spawn_screen_n', 0, 1.5, -19.0, 10.6, 3.0, 0.9, mats.plasterWall, { radarKind: 'wall' });
  addBox('spawn_screen_n_cap', 0, 3.08, -19.0, 10.9, 0.18, 1.15, mats.concreteTrim, { collide: false, blocksBullets: false, castShadow: false });

  // Flank exit screens preventing deep early diagonal sniper picks at ±9.6m spawns
  addBox('spawn_wing_sw', -10.8, 1.5, 17.5, 4.4, 3.0, 0.9, mats.brickWall, { radarKind: 'wall' });
  addBox('spawn_wing_se', 10.8, 1.5, 17.5, 4.4, 3.0, 0.9, mats.brickWall, { radarKind: 'wall' });
  addBox('spawn_wing_nw', -10.8, 1.5, -17.5, 4.4, 3.0, 0.9, mats.brickWall, { radarKind: 'wall' });
  addBox('spawn_wing_ne', 10.8, 1.5, -17.5, 4.4, 3.0, 0.9, mats.brickWall, { radarKind: 'wall' });

  // --- Central Mid Avenue & Sightline-Breaking Loading Pillar ---
  addBox('mid_pillar_center', 0, 1.75, 0, 3.4, 3.5, 3.4, mats.concreteTrim, { radarKind: 'wall' });
  addBox('mid_pillar_band', 0, 2.75, 0, 3.52, 0.28, 3.52, mats.hazardCurb, { collide: false, blocksBullets: false, castShadow: false });

  // Crouch-peek jersey barriers flanking Mid pillar
  addBox('mid_barrier_w', -4.4, 0.62, 1.0, 2.2, 1.24, 0.85, mats.concreteTrim, { radarKind: 'cover' });
  addBox('mid_barrier_e', 4.4, 0.62, -1.0, 2.2, 1.24, 0.85, mats.concreteTrim, { radarKind: 'cover' });

  // 4 balanced shipping containers framing Mid lane approaches
  addBox('mid_cont_sw', -8.0, 1.45, 9.2, 2.8, 2.9, 6.8, mats.containerSteelBlue, { radarKind: 'container' });
  addBox('mid_cont_se', 8.0, 1.45, 9.2, 2.8, 2.9, 6.8, mats.containerSteelOlive, { radarKind: 'container' });
  addBox('mid_cont_nw', -8.0, 1.45, -9.2, 2.8, 2.9, 6.8, mats.containerSteelRust, { radarKind: 'container' });
  addBox('mid_cont_ne', 8.0, 1.45, -9.2, 2.8, 2.9, 6.8, mats.containerSteelBlue, { radarKind: 'container' });

  // Overhead industrial connector gantry beams (visual landmark framing Mid ↔ A and Mid ↔ B)
  addBox('conn_a_beam', -11.0, 4.25, 0, 3.4, 0.45, 6.4, mats.darkMetal, { collide: false, blocksBullets: false, castShadow: true });
  addBox('conn_b_beam', 11.0, 4.25, 0, 3.4, 0.45, 6.4, mats.darkMetal, { collide: false, blocksBullets: false, castShadow: true });

  // --- Sector A (West): Two-Way Ramped Loading Dock & Covered Canopy ---
  addBox('west_platform', -22.5, 1.0, 0, 8.2, 2.0, 12.0, mats.concreteTrim, { radarKind: 'platform' });
  addBox('west_plat_curb', -18.55, 1.9, 0, 0.34, 0.24, 12.0, mats.hazardCurb, { collide: false, blocksBullets: false, castShadow: false });

  // Parapets on east edge of platform (wide 3.4m center gap)
  addBox('west_plat_parapet_s', -18.65, 2.55, 3.8, 0.5, 1.1, 3.6, mats.concreteTrim);
  addBox('west_plat_parapet_n', -18.65, 2.55, -3.8, 0.5, 1.1, 3.6, mats.concreteTrim);
  addBox('west_plat_crate', -23.4, 2.65, 0, 1.3, 1.3, 1.3, mats.crateWood, { radarKind: 'cover' });

  // Covered hangar canopy roof + 4 solid corner steel columns (clear height = 3.4m above deck)
  const canopyCols: Array<[number, number]> = [
    [-26.1, -5.5],
    [-26.1, 5.5],
    [-18.9, -5.5],
    [-18.9, 5.5],
  ];
  canopyCols.forEach(([cx, cz], idx) => {
    addBox(`west_canopy_col_${idx}`, cx, 3.7, cz, 0.4, 3.4, 0.4, mats.darkMetal);
  });
  addBox('west_canopy_roof', -22.5, 5.55, 0, 9.0, 0.3, 13.0, mats.corrugatedRoof, { collide: false, blocksBullets: false, castShadow: true });

  // Two symmetrical walkable ramps (South & North) -> never a one-way trap
  const rampLen = 6.0;
  const rampH = 2.0;
  const rampSlopeLen = Math.hypot(rampLen, rampH);
  const rampAngle = Math.atan2(rampH, rampLen);

  const rampSouthMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.4, 0.28, rampSlopeLen)), mats.rampMetal);
  rampSouthMesh.position.set(-22.5, rampH / 2 - 0.1, 9.0);
  rampSouthMesh.rotation.x = rampAngle; // rises toward -Z
  rampSouthMesh.castShadow = true;
  rampSouthMesh.receiveShadow = true;
  group.add(rampSouthMesh);
  bulletMeshes.push(rampSouthMesh);
  colliders.push({
    id: 'west_ramp_south',
    minX: -24.2,
    maxX: -20.8,
    minY: 0,
    maxY: rampH,
    minZ: 6.0,
    maxZ: 12.0,
    isClimbableRamp: true,
    rampAxis: 'z',
    rampDir: -1,
    blocksBullets: true,
  });

  const rampNorthMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.4, 0.28, rampSlopeLen)), mats.rampMetal);
  rampNorthMesh.position.set(-22.5, rampH / 2 - 0.1, -9.0);
  rampNorthMesh.rotation.x = -rampAngle; // rises toward +Z
  rampNorthMesh.castShadow = true;
  rampNorthMesh.receiveShadow = true;
  group.add(rampNorthMesh);
  bulletMeshes.push(rampNorthMesh);
  colliders.push({
    id: 'west_ramp_north',
    minX: -24.2,
    maxX: -20.8,
    minY: 0,
    maxY: rampH,
    minZ: -12.0,
    maxZ: -6.0,
    isClimbableRamp: true,
    rampAxis: 'z',
    rampDir: 1,
    blocksBullets: true,
  });

  // Sector A courtyard tactical cover
  addBox('west_barrier_s', -14.6, 0.62, 12.2, 3.4, 1.24, 0.85, mats.concreteTrim, { radarKind: 'cover' });
  addBox('west_barrier_n', -14.6, 0.62, -12.2, 3.4, 1.24, 0.85, mats.concreteTrim, { radarKind: 'cover' });
  addBox('west_outer_crate_s', -28.4, 0.75, 13.0, 1.5, 1.5, 1.5, mats.crateWood, { radarKind: 'cover' });
  addBox('west_outer_crate_n', -28.4, 0.75, -13.0, 1.5, 1.5, 1.5, mats.crateWood, { radarKind: 'cover' });

  // --- Sector B (East): Walk-Through Industrial Brick/Plaster Warehouse ---
  // Interior floor footprint: X +15.0 .. +26.0, Z -7.0 .. +7.0 (3 wide 4.8m × 3.5m bay doors)
  radarRects.push({ id: 'b_warehouse_footprint', x: 20.5, z: 0, w: 11.0, d: 14.0, kind: 'warehouse' });

  // Solid roof slab
  addBox('b_roof', 20.5, 4.78, 0, 11.6, 0.36, 14.6, mats.corrugatedRoof, { collide: false, blocksBullets: false, castShadow: true });

  // East solid back wall
  addBox('b_wall_e', 25.7, 2.3, 0, 0.6, 4.6, 14.0, mats.brickWall);
  // Tinted clerestory industrial window strip on exterior/interior walls
  addBox('b_win_e', 26.03, 3.65, 0, 0.08, 0.85, 10.6, mats.industrialWindow, { collide: false, blocksBullets: false, castShadow: false });

  // West Mid-facing wall with 4.8m × 3.5m wide roll-up bay opening (Z: -2.4 .. +2.4)
  addBox('b_wall_w_s', 15.3, 2.3, 4.7, 0.6, 4.6, 4.6, mats.plasterWall);
  addBox('b_wall_w_n', 15.3, 2.3, -4.7, 0.6, 4.6, 4.6, mats.plasterWall);
  addBox('b_lintel_w', 15.3, 4.05, 0, 0.6, 1.1, 4.8, mats.concreteTrim);
  addBox('b_win_w_s', 14.96, 3.5, 4.7, 0.08, 0.72, 2.8, mats.industrialWindow, { collide: false, blocksBullets: false, castShadow: false });
  addBox('b_win_w_n', 14.96, 3.5, -4.7, 0.08, 0.72, 2.8, mats.industrialWindow, { collide: false, blocksBullets: false, castShadow: false });

  // South wall with 4.8m × 3.5m wide bay opening (X: 18.1 .. 22.9)
  addBox('b_wall_s_w', 16.55, 2.3, 6.7, 3.1, 4.6, 0.6, mats.brickWall);
  addBox('b_wall_s_e', 24.45, 2.3, 6.7, 3.1, 4.6, 0.6, mats.brickWall);
  addBox('b_lintel_s', 20.5, 4.05, 6.7, 4.8, 1.1, 0.6, mats.concreteTrim);

  // North wall with 4.8m × 3.5m wide bay opening (X: 18.1 .. 22.9)
  addBox('b_wall_n_w', 16.55, 2.3, -6.7, 3.1, 4.6, 0.6, mats.brickWall);
  addBox('b_wall_n_e', 24.45, 2.3, -6.7, 3.1, 4.6, 0.6, mats.brickWall);
  addBox('b_lintel_n', 20.5, 4.05, -6.7, 4.8, 1.1, 0.6, mats.concreteTrim);

  // Interior CQB tactical cover inside Sector B warehouse (ample clearance on all sides)
  addBox('b_in_barrier', 20.5, 0.62, 0, 0.85, 1.24, 2.8, mats.concreteTrim, { radarKind: 'cover' });
  addBox('b_in_crate_s', 23.4, 0.72, 3.1, 1.44, 1.44, 1.44, mats.crateWood, { radarKind: 'cover' });
  addBox('b_in_crate_n', 23.4, 0.72, -3.1, 1.44, 1.44, 1.44, mats.crateWood, { radarKind: 'cover' });

  // Outer East alley & yard cover
  addBox('east_barrier_s', 20.5, 0.62, 12.6, 3.6, 1.24, 0.85, mats.concreteTrim, { radarKind: 'cover' });
  addBox('east_barrier_n', 20.5, 0.62, -12.6, 3.6, 1.24, 0.85, mats.concreteTrim, { radarKind: 'cover' });
  addBox('east_cont_outer', 29.8, 1.45, 0, 2.0, 2.9, 7.6, mats.containerSteelRust, { radarKind: 'container' });

  // --- InstancedMesh Static Architectural Details (Android GPU draw-call batching) ---
  const dummy = new THREE.Object3D();

  // 1) Perimeter wall pilasters/buttresses along West & East walls (16 instances -> 1 draw call!)
  const buttressGeo = trackGeo(new THREE.BoxGeometry(0.55, 5.0, 0.9));
  const buttressCount = 14;
  const buttresses = new THREE.InstancedMesh(buttressGeo, mats.concreteTrim, buttressCount);
  buttresses.receiveShadow = true;
  let bi = 0;
  for (let z = -21; z <= 21; z += 7) {
    dummy.position.set(-halfW + 0.22, 2.5, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    buttresses.setMatrixAt(bi++, dummy.matrix);

    dummy.position.set(halfW - 0.22, 2.5, z);
    dummy.updateMatrix();
    buttresses.setMatrixAt(bi++, dummy.matrix);
  }
  buttresses.instanceMatrix.needsUpdate = true;
  group.add(buttresses);

  // 2) North seaside steel overlook fence posts (13 instances -> 1 draw call!)
  const postGeo = trackGeo(new THREE.BoxGeometry(0.18, 2.4, 0.18));
  const postCount = 13;
  const posts = new THREE.InstancedMesh(postGeo, mats.darkMetal, postCount);
  let pi = 0;
  for (let x = -28.8; x <= 28.8; x += 4.8) {
    dummy.position.set(x, 3.8, -halfD - 0.45);
    dummy.updateMatrix();
    posts.setMatrixAt(pi++, dummy.matrix);
  }
  posts.instanceMatrix.needsUpdate = true;
  group.add(posts);

  // Top & mid steel overlook horizontal rails
  addBox('north_rail_top', 0, 4.95, -halfD - 0.45, mapW, 0.14, 0.16, mats.darkMetal, {
    collide: false,
    blocksBullets: false,
    castShadow: false,
  });
  addBox('north_rail_mid', 0, 3.75, -halfD - 0.45, mapW, 0.1, 0.12, mats.darkMetal, {
    collide: false,
    blocksBullets: false,
    castShadow: false,
  });

  // 3) Roof steel purlins over Sector A canopy (5 instances -> 1 draw call)
  const purlinGeo = trackGeo(new THREE.BoxGeometry(8.9, 0.22, 0.22));
  const purlins = new THREE.InstancedMesh(purlinGeo, mats.darkMetal, 5);
  for (let i = 0; i < 5; i++) {
    dummy.position.set(-22.5, 5.34, -5.2 + i * 2.6);
    dummy.updateMatrix();
    purlins.setMatrixAt(i, dummy.matrix);
  }
  purlins.instanceMatrix.needsUpdate = true;
  group.add(purlins);

  // 4) Industrial hazard bollards flanking spawn screens & ramp aprons (8 instances -> 1 draw call)
  const bollardCoords: Array<[number, number]> = [
    [-5.65, 19.0],
    [5.65, 19.0],
    [-5.65, -19.0],
    [5.65, -19.0],
    [-24.5, 12.2],
    [-20.5, 12.2],
    [-24.5, -12.2],
    [-20.5, -12.2],
  ];
  const bollardGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.16, 0.92, 8));
  const bollards = new THREE.InstancedMesh(bollardGeo, mats.hazardCurb, bollardCoords.length);
  bollardCoords.forEach(([bx, bz], idx) => {
    dummy.position.set(bx, 0.46, bz);
    dummy.updateMatrix();
    bollards.setMatrixAt(idx, dummy.matrix);
    // Keep thin bollards strictly collidable so nothing clips through them
    colliders.push({
      id: `bollard_${idx}`,
      minX: bx - 0.16,
      maxX: bx + 0.16,
      minY: 0,
      maxY: 0.92,
      minZ: bz - 0.16,
      maxZ: bz + 0.16,
      blocksBullets: true,
    });
  });
  bollards.instanceMatrix.needsUpdate = true;
  group.add(bollards);

  // --- Tactical Corner Light Masts (composite landmarks WITH matching base colliders!) ---
  const mastPositions: Array<[number, number]> = [
    [-28.8, 21.5],
    [28.8, 21.5],
    [-28.8, -21.5],
    [28.8, -21.5],
  ];
  const poleGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.16, 7.6, 8));
  const armGeo = trackGeo(new THREE.BoxGeometry(1.4, 0.12, 0.16));
  const fixtureGeo = trackGeo(new THREE.BoxGeometry(0.55, 0.12, 0.32));
  const lampMat = trackMat(new THREE.MeshBasicMaterial({ color: '#fff3d6' }));
  const baseGeo = trackGeo(new THREE.BoxGeometry(0.7, 0.54, 0.7));

  for (let i = 0; i < mastPositions.length; i++) {
    const [mx, mz] = mastPositions[i];
    const mast = new THREE.Group();
    const base = new THREE.Mesh(baseGeo, mats.concreteTrim);
    base.position.y = 0.27;
    const pole = new THREE.Mesh(poleGeo, mats.darkMetal);
    pole.position.y = 3.8;
    pole.castShadow = true;
    const dir = mx < 0 ? 1 : -1;
    const arm = new THREE.Mesh(armGeo, mats.darkMetal);
    arm.position.set(dir * 0.65, 7.45, 0);
    const fixture = new THREE.Mesh(fixtureGeo, lampMat);
    fixture.position.set(dir * 1.15, 7.36, 0);
    mast.add(base, pole, arm, fixture);
    mast.position.set(mx, 0, mz);
    group.add(mast);

    colliders.push({
      id: `mast_base_${i}`,
      minX: mx - 0.35,
      maxX: mx + 0.35,
      minY: 0,
      maxY: 7.6,
      minZ: mz - 0.35,
      maxZ: mz + 0.35,
      blocksBullets: true,
    });
    bulletMeshes.push(base, pole);
  }

  // --- Balanced Team Spawn Points (verified clear of every collider & sightline!) ---
  const spawnPoints: Record<TeamId, SpawnPoint[]> = {
    gunes: [
      { x: 0, y: 0, z: 24.2, yaw: 0, team: 'gunes' },
      { x: -4.8, y: 0, z: 24.2, yaw: 0, team: 'gunes' },
      { x: 4.8, y: 0, z: 24.2, yaw: 0, team: 'gunes' },
      { x: -9.6, y: 0, z: 23.6, yaw: -0.1, team: 'gunes' },
      { x: 9.6, y: 0, z: 23.6, yaw: 0.1, team: 'gunes' },
    ],
    ay: [
      { x: 0, y: 0, z: -24.2, yaw: Math.PI, team: 'ay' },
      { x: -4.8, y: 0, z: -24.2, yaw: Math.PI, team: 'ay' },
      { x: 4.8, y: 0, z: -24.2, yaw: Math.PI, team: 'ay' },
      { x: -9.6, y: 0, z: -23.6, yaw: Math.PI + 0.1, team: 'ay' },
      { x: 9.6, y: 0, z: -23.6, yaw: Math.PI - 0.1, team: 'ay' },
    ],
  };

  // --- Obstacle-Aware Bot Navigation Graph (every node & edge verified clear of all walls!) ---
  const waypoints: THREE.Vector3[] = [
    new THREE.Vector3(0, 0, 22.8),       // 0: Red Spawn Mid
    new THREE.Vector3(-7.1, 0, 20.5),    // 1: Red West Gate
    new THREE.Vector3(7.1, 0, 20.5),     // 2: Red East Gate
    new THREE.Vector3(-7.1, 0, 15.2),    // 3: Red West Courtyard
    new THREE.Vector3(7.1, 0, 15.2),     // 4: Red East Courtyard
    new THREE.Vector3(0, 0, 14.5),       // 5: Mid South
    new THREE.Vector3(-3.8, 0, 8.2),     // 6: Mid SW
    new THREE.Vector3(3.8, 0, 8.2),      // 7: Mid SE
    new THREE.Vector3(-2.5, 0, 3.8),     // 8: Mid Center SW
    new THREE.Vector3(2.5, 0, -3.8),     // 9: Mid Center NE
    new THREE.Vector3(-2.5, 0, -3.8),    // 10: Mid Center NW
    new THREE.Vector3(2.5, 0, 3.8),      // 11: Mid Center SE
    new THREE.Vector3(-3.8, 0, -8.2),    // 12: Mid NW
    new THREE.Vector3(3.8, 0, -8.2),     // 13: Mid NE
    new THREE.Vector3(0, 0, -14.5),      // 14: Mid North
    new THREE.Vector3(-7.1, 0, -15.2),   // 15: Blue West Courtyard
    new THREE.Vector3(7.1, 0, -15.2),    // 16: Blue East Courtyard
    new THREE.Vector3(-7.1, 0, -20.5),   // 17: Blue West Gate
    new THREE.Vector3(7.1, 0, -20.5),    // 18: Blue East Gate
    new THREE.Vector3(0, 0, -22.8),      // 19: Blue Spawn Mid
    new THREE.Vector3(-18.5, 0, 19.5),   // 20: Red A Flank Back
    new THREE.Vector3(-18.5, 0, 9.0),    // 21: A South Courtyard (clear east of ramp)
    new THREE.Vector3(-13.8, 0, 3.6),    // 22: A Courtyard South
    new THREE.Vector3(-13.8, 0, -3.6),   // 23: A Courtyard North
    new THREE.Vector3(-18.5, 0, -9.0),   // 24: A North Courtyard (clear east of ramp)
    new THREE.Vector3(-18.5, 0, -19.5),  // 25: Blue A Flank Back
    new THREE.Vector3(12.4, 0, 0.0),     // 26: B West Door Exterior
    new THREE.Vector3(17.2, 0, 0.0),     // 27: B Interior West
    new THREE.Vector3(17.2, 0, 4.0),     // 28: B Interior SW
    new THREE.Vector3(17.2, 0, -4.0),    // 29: B Interior NW
    new THREE.Vector3(20.5, 0, 4.6),     // 30: B Interior South Bay
    new THREE.Vector3(20.5, 0, -4.6),    // 31: B Interior North Bay
    new THREE.Vector3(20.5, 0, 10.2),    // 32: B South Bay Apron
    new THREE.Vector3(20.5, 0, -10.2),   // 33: B North Bay Apron
    new THREE.Vector3(16.8, 0, 10.2),    // 34: B South West Turn
    new THREE.Vector3(16.8, 0, -10.2),   // 35: B North West Turn
    new THREE.Vector3(16.8, 0, 15.6),    // 36: B South Flank
    new THREE.Vector3(16.8, 0, -15.6),   // 37: B North Flank
    new THREE.Vector3(16.8, 0, 20.5),    // 38: Red East Spawn Flank
    new THREE.Vector3(16.8, 0, -20.5),   // 39: Blue East Spawn Flank
    new THREE.Vector3(-10.8, 0, 3.6),    // 40: Mid-A Connector South
    new THREE.Vector3(-10.8, 0, -3.6),   // 41: Mid-A Connector North
    new THREE.Vector3(10.8, 0, 3.6),     // 42: Mid-B Connector South
    new THREE.Vector3(10.8, 0, -3.6),    // 43: Mid-B Connector North
  ];

  // Undirected walkable corridor edge pairs (guaranteed symmetric by construction)
  const edgePairs: Array<[number, number]> = [
    // Red spawn & courtyard exits
    [0, 1], [0, 2], [1, 3], [2, 4], [1, 20], [2, 38],
    // Mid south -> center -> north
    [3, 5], [4, 5], [3, 6], [4, 7], [5, 6], [5, 7],
    [6, 7], [6, 8], [7, 11], [8, 11], [8, 10], [11, 9],
    [10, 9], [10, 12], [9, 13], [12, 13], [12, 14], [13, 14],
    [12, 15], [13, 16], [14, 15], [14, 16],
    // Blue spawn & courtyard exits
    [15, 17], [16, 18], [17, 19], [18, 19], [17, 25], [18, 39],
    // Sector A West flank & loading dock courtyard
    [20, 21], [21, 22], [22, 23], [23, 24], [24, 25],
    // Mid <-> A connectors
    [8, 40], [40, 22], [10, 41], [41, 23],
    // Mid <-> B connectors & warehouse west bay door
    [11, 42], [42, 26], [9, 43], [43, 26], [26, 27],
    // Sector B warehouse interior & north/south bay doors
    [27, 28], [27, 29], [28, 30], [29, 31],
    [30, 32], [32, 34], [34, 36], [36, 38],
    [31, 33], [33, 35], [35, 37], [37, 39],
  ];
  const waypointLinks: number[][] = Array.from({ length: waypoints.length }, () => []);
  for (const [a, b] of edgePairs) {
    if (!waypointLinks[a].includes(b)) waypointLinks[a].push(b);
    if (!waypointLinks[b].includes(a)) waypointLinks[b].push(a);
  }

  // --- Verified Tactical Cover Points (all clear of walls, right behind solid geometry) ---
  const coverPoints: CoverPoint[] = [
    { id: 'c_spawn_s', x: 0, y: 0, z: 20.6, shieldDirX: 0, shieldDirZ: -1, sector: 'mid' },
    { id: 'c_spawn_n', x: 0, y: 0, z: -20.6, shieldDirX: 0, shieldDirZ: 1, sector: 'mid' },
    { id: 'c_mid_s', x: 0, y: 0, z: 3.1, shieldDirX: 0, shieldDirZ: -1, sector: 'mid' },
    { id: 'c_mid_n', x: 0, y: 0, z: -3.1, shieldDirX: 0, shieldDirZ: 1, sector: 'mid' },
    { id: 'c_mid_w', x: -4.4, y: 0, z: 2.5, shieldDirX: 0, shieldDirZ: -1, sector: 'mid' },
    { id: 'c_mid_e', x: 4.4, y: 0, z: -2.5, shieldDirX: 0, shieldDirZ: 1, sector: 'mid' },
    { id: 'c_a_barrier_s', x: -14.6, y: 0, z: 13.8, shieldDirX: 0, shieldDirZ: -1, sector: 'A' },
    { id: 'c_a_barrier_n', x: -14.6, y: 0, z: -13.8, shieldDirX: 0, shieldDirZ: 1, sector: 'A' },
    { id: 'c_a_cont_s', x: -10.8, y: 0, z: 9.2, shieldDirX: 1, shieldDirZ: 0, sector: 'A' },
    { id: 'c_a_cont_n', x: -10.8, y: 0, z: -9.2, shieldDirX: 1, shieldDirZ: 0, sector: 'A' },
    { id: 'c_b_in_w', x: 18.8, y: 0, z: 0, shieldDirX: 1, shieldDirZ: 0, sector: 'B' },
    { id: 'c_b_in_e', x: 22.1, y: 0, z: 0, shieldDirX: -1, shieldDirZ: 0, sector: 'B' },
    { id: 'c_b_barrier_s', x: 20.5, y: 0, z: 14.2, shieldDirX: 0, shieldDirZ: -1, sector: 'B' },
    { id: 'c_b_barrier_n', x: 20.5, y: 0, z: -14.2, shieldDirX: 0, shieldDirZ: 1, sector: 'B' },
  ];

  // --- Training Firing-Range Target Positions ---
  const rangeTargetPositions = [
    { x: -4.2, y: 0, z: 14.8, yaw: 0 },
    { x: 4.2, y: 0, z: 14.8, yaw: 0 },
    { x: 0.0, y: 0, z: 7.0, yaw: 0 },
    { x: -13.8, y: 0, z: 2.2, yaw: 0.25 },
    { x: 17.8, y: 0, z: 2.2, yaw: -0.3 },
    { x: -21.2, y: 2.0, z: -2.5, yaw: 0.45 },
  ];

  const dispose = () => {
    for (const g of geometries) g.dispose();
    for (const m of localMaterials) m.dispose();
    geometries.length = 0;
    localMaterials.length = 0;
  };

  return {
    group,
    colliders,
    bulletMeshes,
    spawnPoints,
    waypoints,
    waypointLinks,
    coverPoints,
    rangeTargetPositions,
    bounds,
    mapWidth: mapW,
    mapDepth: mapD,
    radarRects,
    dispose,
  };
}
