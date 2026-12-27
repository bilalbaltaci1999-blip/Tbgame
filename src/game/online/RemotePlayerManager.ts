import * as THREE from 'three';
import { normalizeAngleDiff, OnlinePlayerState } from './protocol';
import { TeamId, WeaponId } from '../types';

interface RemoteActor {
  id: string;
  name: string;
  team: TeamId;
  root: THREE.Group;
  bodyPivot: THREE.Group;
  weaponMesh: THREE.Mesh;
  nameSprite: THREE.Sprite;
  nameTex: THREE.CanvasTexture;
  targetPos: THREE.Vector3;
  targetYaw: number;
  targetCrouch: boolean;
  alive: boolean;
  connected: boolean;
  weaponId: WeaponId;
  reloading: boolean;
  currentCrouch: number;
  deathTilt: number;
  lastUpdateMs: number;
}

const _tmpPos = new THREE.Vector3();

/**
 * Renders real remote players connected to an online room with smooth snapshot
 * interpolation, team visual identity (Kırmızı vs Mavi), crouch/reload/death cues,
 * and deterministic cleanup on disconnect/dispose.
 */
export class RemotePlayerManager {
  readonly root = new THREE.Group();
  private actors = new Map<string, RemoteActor>();
  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];

  private readonly gunesVestMat: THREE.MeshStandardMaterial;
  private readonly gunesAccentMat: THREE.MeshStandardMaterial;
  private readonly ayVestMat: THREE.MeshStandardMaterial;
  private readonly ayAccentMat: THREE.MeshStandardMaterial;
  private readonly uniformDarkMat: THREE.MeshStandardMaterial;
  private readonly skinMat: THREE.MeshStandardMaterial;
  private readonly visorMat: THREE.MeshStandardMaterial;
  private readonly gunMat: THREE.MeshStandardMaterial;

  private readonly legGeo: THREE.BoxGeometry;
  private readonly torsoGeo: THREE.BoxGeometry;
  private readonly accentGeo: THREE.BoxGeometry;
  private readonly headGeo: THREE.BoxGeometry;
  private readonly helmetGeo: THREE.BoxGeometry;
  private readonly visorGeo: THREE.BoxGeometry;
  private readonly rifleGeo: THREE.BoxGeometry;
  private readonly pistolGeo: THREE.BoxGeometry;

  constructor() {
    this.gunesVestMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#4d3d3c', roughness: 0.78, metalness: 0.08 }));
    this.gunesAccentMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#dc4a3a', roughness: 0.44, metalness: 0.2 }));
    this.ayVestMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#33404f', roughness: 0.74, metalness: 0.12 }));
    this.ayAccentMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#3b8eea', roughness: 0.42, metalness: 0.22 }));
    this.uniformDarkMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#272b30', roughness: 0.86, metalness: 0.04 }));
    this.skinMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#c49d7a', roughness: 0.72, metalness: 0.0 }));
    this.visorMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#1b222a', roughness: 0.16, metalness: 0.85 }));
    this.gunMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#23282e', roughness: 0.42, metalness: 0.68 }));

    this.legGeo = this.trackGeo(new THREE.BoxGeometry(0.18, 0.76, 0.2));
    this.torsoGeo = this.trackGeo(new THREE.BoxGeometry(0.5, 0.62, 0.28));
    this.accentGeo = this.trackGeo(new THREE.BoxGeometry(0.52, 0.12, 0.3));
    this.headGeo = this.trackGeo(new THREE.BoxGeometry(0.28, 0.28, 0.28));
    this.helmetGeo = this.trackGeo(new THREE.BoxGeometry(0.32, 0.15, 0.32));
    this.visorGeo = this.trackGeo(new THREE.BoxGeometry(0.24, 0.08, 0.06));
    this.rifleGeo = this.trackGeo(new THREE.BoxGeometry(0.08, 0.12, 0.78));
    this.pistolGeo = this.trackGeo(new THREE.BoxGeometry(0.06, 0.09, 0.26));
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  private createNameSprite(name: string, team: TeamId): { sprite: THREE.Sprite; tex: THREE.CanvasTexture } {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 48;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = 'rgba(12, 16, 22, 0.78)';
      ctx.fillRect(16, 8, 224, 32);
      ctx.strokeStyle = team === 'gunes' ? '#dc4a3a' : '#3b8eea';
      ctx.lineWidth = 2;
      ctx.strokeRect(16, 8, 224, 32);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '600 18px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(name.slice(0, 16), 128, 25);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(1.45, 0.27, 1);
    sprite.position.set(0, 2.08, 0);
    return { sprite, tex };
  }

  private createActor(p: OnlinePlayerState): RemoteActor {
    const root = new THREE.Group();
    const bodyPivot = new THREE.Group();
    root.add(bodyPivot);

    const vestMat = p.team === 'gunes' ? this.gunesVestMat : this.ayVestMat;
    const accentMat = p.team === 'gunes' ? this.gunesAccentMat : this.ayAccentMat;

    const leftLeg = new THREE.Mesh(this.legGeo, this.uniformDarkMat);
    leftLeg.position.set(-0.14, 0.38, 0);
    const rightLeg = new THREE.Mesh(this.legGeo, this.uniformDarkMat);
    rightLeg.position.set(0.14, 0.38, 0);

    const torso = new THREE.Mesh(this.torsoGeo, vestMat);
    torso.position.set(0, 1.07, 0);

    const stripe = new THREE.Mesh(this.accentGeo, accentMat);
    stripe.position.set(0, 1.24, 0);

    const head = new THREE.Mesh(this.headGeo, this.skinMat);
    head.position.set(0, 1.54, 0);

    const helmet = new THREE.Mesh(this.helmetGeo, accentMat);
    helmet.position.set(0, 1.66, 0);

    const visor = new THREE.Mesh(this.visorGeo, this.visorMat);
    visor.position.set(0, 1.56, -0.15);

    const weaponMesh = new THREE.Mesh(
      p.weaponId === 'mpt76k' ? this.rifleGeo : this.pistolGeo,
      this.gunMat,
    );
    weaponMesh.position.set(0.27, 1.18, -0.36);

    bodyPivot.add(leftLeg, rightLeg, torso, stripe, head, helmet, visor, weaponMesh);

    const { sprite: nameSprite, tex: nameTex } = this.createNameSprite(p.name, p.team);
    root.add(nameSprite);

    root.position.set(p.x, p.y, p.z);
    root.rotation.y = p.yaw;
    this.root.add(root);

    return {
      id: p.id,
      name: p.name,
      team: p.team,
      root,
      bodyPivot,
      weaponMesh,
      nameSprite,
      nameTex,
      targetPos: new THREE.Vector3(p.x, p.y, p.z),
      targetYaw: p.yaw,
      targetCrouch: p.crouching,
      alive: p.alive,
      connected: p.connected,
      weaponId: p.weaponId,
      reloading: p.reloading,
      currentCrouch: p.crouching ? 1 : 0,
      deathTilt: p.alive ? 0 : 1,
      lastUpdateMs: performance.now(),
    };
  }

  applySnapshot(players: OnlinePlayerState[], localPlayerId: string | null): void {
    const present = new Set<string>();

    for (const p of players) {
      if (p.id === localPlayerId) continue;
      present.add(p.id);

      let actor = this.actors.get(p.id);
      if (!actor) {
        actor = this.createActor(p);
        this.actors.set(p.id, actor);
      } else {
        // Snap immediately on huge teleports (e.g. round reset / respawn)
        _tmpPos.set(p.x, p.y, p.z);
        const jumpDist = actor.targetPos.distanceTo(_tmpPos);
        actor.targetPos.set(p.x, p.y, p.z);
        if (jumpDist > 8.5) {
          actor.root.position.copy(actor.targetPos);
        }
        actor.targetYaw = p.yaw;
        actor.targetCrouch = p.crouching;
        actor.alive = p.alive;
        actor.connected = p.connected;
        actor.reloading = p.reloading;
        if (actor.weaponId !== p.weaponId) {
          actor.weaponId = p.weaponId;
          actor.weaponMesh.geometry = p.weaponId === 'mpt76k' ? this.rifleGeo : this.pistolGeo;
        }
        actor.lastUpdateMs = performance.now();
      }
      actor.nameSprite.visible = p.alive && p.connected;
      actor.root.visible = p.connected;
    }

    // Remove players who left permanently
    for (const [id, actor] of Array.from(this.actors.entries())) {
      if (!present.has(id)) {
        this.removeActor(id, actor);
      }
    }
  }

  getActorPosition(playerId: string, out: THREE.Vector3): boolean {
    const actor = this.actors.get(playerId);
    if (!actor) return false;
    out.copy(actor.root.position);
    return true;
  }

  update(dt: number): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    const lerpAlpha = 1 - Math.exp(-14 * safeDt);

    for (const actor of this.actors.values()) {
      actor.root.position.lerp(actor.targetPos, lerpAlpha);
      const yawDiff = normalizeAngleDiff(actor.targetYaw, actor.root.rotation.y);
      actor.root.rotation.y += yawDiff * lerpAlpha;

      const crouchTarget = actor.targetCrouch ? 1 : 0;
      actor.currentCrouch = THREE.MathUtils.lerp(actor.currentCrouch, crouchTarget, lerpAlpha);
      actor.bodyPivot.scale.y = THREE.MathUtils.lerp(1.0, 0.72, actor.currentCrouch);

      const deathTarget = actor.alive ? 0 : 1;
      actor.deathTilt = THREE.MathUtils.lerp(actor.deathTilt, deathTarget, 1 - Math.exp(-10 * safeDt));
      actor.bodyPivot.rotation.x = -actor.deathTilt * (Math.PI * 0.48);

      // Subtle weapon tilt cue while reloading
      actor.weaponMesh.rotation.x = actor.reloading ? -0.45 : 0;
    }
  }

  private removeActor(id: string, actor: RemoteActor): void {
    this.root.remove(actor.root);
    actor.nameTex.dispose();
    (actor.nameSprite.material as THREE.SpriteMaterial).dispose();
    this.actors.delete(id);
  }

  clear(): void {
    for (const [id, actor] of Array.from(this.actors.entries())) {
      this.removeActor(id, actor);
    }
  }

  dispose(): void {
    this.clear();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
  }
}
