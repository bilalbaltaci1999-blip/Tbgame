import * as THREE from 'three';
import { TargetHitMeta } from './BotManager';
import { DamageSystem } from './DamageSystem';

export interface HitResult {
  kind: 'actor' | 'world' | 'none';
  point: THREE.Vector3;
  normal: THREE.Vector3;
  distance: number;
  targetMeta?: TargetHitMeta;
  muzzleBlocked: boolean;
}

const _raycaster = new THREE.Raycaster();
const _vForward = new THREE.Vector3();
const _vRight = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vUp = new THREE.Vector3(0, 1, 0);
const _ndcCenter = new THREE.Vector2(0, 0);
const _defaultNormal = new THREE.Vector3(0, 1, 0);

/**
 * Competitive hitscan hit detector with:
 * - Camera-center aim ray + controlled deterministic spread
 * - Close-range muzzle obstruction check (prevents firing straight through thin cover directly against the barrel)
 * - Exact range clamping & wall-blocks-target priority
 * - Zero per-call geometry allocations (returns copied target vectors safely)
 */
export class HitDetection {
  private readonly outPoint = new THREE.Vector3();
  private readonly outNormal = new THREE.Vector3();

  /**
   * Returns true if a solid world mesh sits strictly within `checkOffset` meters
   * in front of the camera — used to pull back the barrel and flag muzzle obstruction.
   */
  isMuzzleBlocked(
    camera: THREE.PerspectiveCamera,
    worldMeshes: THREE.Object3D[],
    checkOffset: number,
  ): boolean {
    _raycaster.setFromCamera(_ndcCenter, camera);
    _raycaster.near = 0.01;
    _raycaster.far = Math.max(0.15, checkOffset);
    const hits = _raycaster.intersectObjects(worldMeshes, false);
    return hits.length > 0;
  }

  castShot(
    camera: THREE.PerspectiveCamera,
    spreadDeg: number,
    maxRange: number,
    muzzleCheckOffset: number,
    worldMeshes: THREE.Object3D[],
    actorHitboxes: THREE.Object3D[],
    damageSystem: DamageSystem,
    attackerId: string,
    rng: () => number = Math.random,
  ): HitResult {
    _raycaster.setFromCamera(_ndcCenter, camera);
    _vForward.copy(_raycaster.ray.direction).normalize();
    _vRight.crossVectors(_vForward, _vUp);
    if (_vRight.lengthSq() < 1e-6) {
      _vRight.set(1, 0, 0);
    } else {
      _vRight.normalize();
    }

    const spreadRad = THREE.MathUtils.degToRad(Math.max(0, spreadDeg));
    const angle = rng() * Math.PI * 2;
    const radius = rng() * spreadRad;
    _vDir.copy(_vForward);
    _vDir.addScaledVector(_vRight, Math.cos(angle) * radius);
    _vDir.addScaledVector(_vUp, Math.sin(angle) * radius);
    _vDir.normalize();

    _raycaster.set(camera.position, _vDir);
    _raycaster.near = 0.01;
    _raycaster.far = Math.max(0.5, maxRange);

    const worldHits = _raycaster.intersectObjects(worldMeshes, false);
    const worldDist = worldHits.length > 0 ? worldHits[0].distance : Infinity;
    const muzzleBlocked = worldDist < muzzleCheckOffset;

    const actorHits = _raycaster.intersectObjects(actorHitboxes, false);
    let bestActor: THREE.Intersection | null = null;
    let bestMeta: TargetHitMeta | undefined;

    for (let i = 0; i < actorHits.length; i++) {
      const h = actorHits[i];
      if (h.distance >= worldDist) break; // Wall is closer than this target
      const meta = h.object.userData.hitMeta as TargetHitMeta | undefined;
      if (!meta || meta.entityId === attackerId) continue; // Never self-hit
      const entity = damageSystem.getEntity(meta.entityId);
      if (!entity || !entity.alive) continue;
      bestActor = h;
      bestMeta = meta;
      break;
    }

    if (bestActor && bestMeta) {
      this.outPoint.copy(bestActor.point);
      if (bestActor.face) {
        this.outNormal.copy(bestActor.face.normal).transformDirection(bestActor.object.matrixWorld).normalize();
      } else {
        this.outNormal.copy(_defaultNormal);
      }
      return {
        kind: 'actor',
        point: this.outPoint,
        normal: this.outNormal,
        distance: bestActor.distance,
        targetMeta: bestMeta,
        muzzleBlocked,
      };
    }

    if (worldHits.length > 0) {
      const w = worldHits[0];
      this.outPoint.copy(w.point);
      if (w.face) {
        this.outNormal.copy(w.face.normal).transformDirection(w.object.matrixWorld).normalize();
      } else {
        this.outNormal.copy(_defaultNormal);
      }
      return {
        kind: 'world',
        point: this.outPoint,
        normal: this.outNormal,
        distance: w.distance,
        muzzleBlocked,
      };
    }

    this.outPoint.copy(camera.position).addScaledVector(_vDir, Math.min(75, maxRange));
    this.outNormal.copy(_defaultNormal);
    return {
      kind: 'none',
      point: this.outPoint,
      normal: this.outNormal,
      distance: Math.min(75, maxRange),
      muzzleBlocked: false,
    };
  }
}
