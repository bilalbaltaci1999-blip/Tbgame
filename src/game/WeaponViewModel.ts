import * as THREE from 'three';
import { ProceduralMaterials } from './ProceduralMaterials';
import { WeaponId } from './types';

export interface WeaponAnimState {
  weaponId: WeaponId;
  adsProgress: number;     // 0..1
  reloadProgress: number;  // 0..1 (0 = not reloading)
  reloading: boolean;
  switchProgress: number;  // 0..1 (1 = fully raised)
  switching: boolean;
  inspectProgress: number; // 0..1
  inspecting: boolean;
  moveSpeedNorm: number;   // 0..1
  sprinting: boolean;
  grounded: boolean;
  motionScale: number;     // user setting 0..1
  time: number;
  muzzleBlocked?: boolean;
}

/**
 * First-person composite 3D weapon viewmodel controller.
 * Each weapon is assembled from 10+ distinct PBR sub-components with realistic
 * material contrast (gunmetal vs polymer vs coyote tan vs brushed steel).
 */
export class WeaponViewModel {
  readonly root = new THREE.Group();
  private readonly models: Record<WeaponId, THREE.Group>;
  private readonly magazines: Record<WeaponId, THREE.Object3D>;
  private readonly slides: Record<WeaponId, THREE.Object3D>;
  private readonly muzzlePoints: Record<WeaponId, THREE.Object3D>;
  private readonly muzzleFlash: THREE.Group;
  private readonly muzzleLight: THREE.PointLight;
  private flashTimer = 0;
  private kickBack = 0;
  private kickUp = 0;
  private swayX = 0;
  private swayY = 0;
  private activeId: WeaponId = 'mpt76k';
  private geometries: THREE.BufferGeometry[] = [];
  private flashMat: THREE.MeshBasicMaterial;

  // Base resting & ADS offsets (in camera-local coordinates)
  private readonly hipPos: Record<WeaponId, THREE.Vector3> = {
    mpt76k: new THREE.Vector3(0.24, -0.22, -0.44),
    k9: new THREE.Vector3(0.2, -0.2, -0.36),
  };
  private readonly adsPos: Record<WeaponId, THREE.Vector3> = {
    mpt76k: new THREE.Vector3(0.0, -0.148, -0.3),
    k9: new THREE.Vector3(0.0, -0.132, -0.28),
  };

  constructor(mats: ProceduralMaterials) {
    const rifleBuilt = this.buildMPT76K(mats);
    const pistolBuilt = this.buildSarsilmazK9(mats);

    this.models = {
      mpt76k: rifleBuilt.group,
      k9: pistolBuilt.group,
    };
    this.magazines = {
      mpt76k: rifleBuilt.magazine,
      k9: pistolBuilt.magazine,
    };
    this.slides = {
      mpt76k: rifleBuilt.chargingHandle,
      k9: pistolBuilt.slide,
    };
    this.muzzlePoints = {
      mpt76k: rifleBuilt.muzzlePoint,
      k9: pistolBuilt.muzzlePoint,
    };

    this.root.add(this.models.mpt76k);
    this.root.add(this.models.k9);
    this.models.k9.visible = false;

    // Shared muzzle flash group
    this.flashMat = new THREE.MeshBasicMaterial({
      color: '#ffce6e',
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.muzzleFlash = new THREE.Group();
    const coneGeo = this.trackGeo(new THREE.ConeGeometry(0.055, 0.24, 6));
    coneGeo.rotateX(-Math.PI / 2);
    const cone = new THREE.Mesh(coneGeo, this.flashMat);
    cone.position.z = -0.12;
    this.muzzleFlash.add(cone);

    const starGeo = this.trackGeo(new THREE.OctahedronGeometry(0.06, 0));
    const star = new THREE.Mesh(starGeo, this.flashMat);
    this.muzzleFlash.add(star);
    this.muzzleFlash.visible = false;

    this.muzzleLight = new THREE.PointLight('#ffbb55', 0, 5.5, 2);
    this.muzzleFlash.add(this.muzzleLight);
    this.muzzlePoints.mpt76k.add(this.muzzleFlash);
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private buildMPT76K(mats: ProceduralMaterials) {
    const group = new THREE.Group();

    // 1. Upper receiver (gunmetal)
    const upper = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.062, 0.068, 0.34)), mats.weaponGunmetal);
    upper.position.set(0, 0.02, -0.04);
    group.add(upper);

    // 2. Lower receiver (coyote tan tactical finish)
    const lower = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.058, 0.052, 0.22)), mats.weaponCoyoteTan);
    lower.position.set(0, -0.032, 0.03);
    group.add(lower);

    // 3. Handguard / M-LOK shroud
    const handguard = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.056, 0.062, 0.3)), mats.weaponCoyoteTan);
    handguard.position.set(0, 0.018, -0.34);
    group.add(handguard);

    // 4. Top Picatinny rail
    const rail = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.032, 0.012, 0.56)), mats.weaponPolymer);
    rail.position.set(0, 0.06, -0.18);
    group.add(rail);

    // 5. Barrel (brushed dark steel)
    const barrelGeo = this.trackGeo(new THREE.CylinderGeometry(0.012, 0.014, 0.28, 12));
    barrelGeo.rotateX(Math.PI / 2);
    const barrel = new THREE.Mesh(barrelGeo, mats.weaponBrushedSteel);
    barrel.position.set(0, 0.022, -0.56);
    group.add(barrel);

    // 6. Muzzle brake / flash hider
    const brakeGeo = this.trackGeo(new THREE.CylinderGeometry(0.019, 0.017, 0.065, 8));
    brakeGeo.rotateX(Math.PI / 2);
    const brake = new THREE.Mesh(brakeGeo, mats.weaponGunmetal);
    brake.position.set(0, 0.022, -0.69);
    group.add(brake);

    // 7. Holographic sight housing + optic glass + red dot
    const opticGroup = new THREE.Group();
    opticGroup.position.set(0, 0.088, -0.05);
    const opticBase = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.044, 0.018, 0.095)), mats.weaponPolymer);
    const opticHoodL = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.008, 0.042, 0.07)), mats.weaponGunmetal);
    opticHoodL.position.set(-0.02, 0.024, 0);
    const opticHoodR = opticHoodL.clone();
    opticHoodR.position.x = 0.02;
    const opticHoodT = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.048, 0.008, 0.07)), mats.weaponGunmetal);
    opticHoodT.position.set(0, 0.046, 0);
    const lens = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(0.036, 0.036)), mats.weaponOpticGlass);
    lens.position.set(0, 0.026, -0.02);
    const dot = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.0022, 6, 6)), mats.weaponReticleGlow);
    dot.position.set(0, 0.026, -0.018);
    opticGroup.add(opticBase, opticHoodL, opticHoodR, opticHoodT, lens, dot);
    group.add(opticGroup);

    // 8. Front backup iron sight
    const frontPost = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.014, 0.032, 0.018)), mats.weaponPolymer);
    frontPost.position.set(0, 0.078, -0.45);
    group.add(frontPost);

    // 9. Magazine (animated on reload)
    const magazine = new THREE.Group();
    magazine.position.set(0, -0.055, -0.08);
    const magBody = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.034, 0.145, 0.068)), mats.weaponPolymer);
    magBody.position.set(0, -0.065, -0.01);
    magBody.rotation.x = 0.16;
    const magBase = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.038, 0.016, 0.074)), mats.weaponRubber);
    magBase.position.set(0, -0.14, -0.024);
    magBase.rotation.x = 0.16;
    magazine.add(magBody, magBase);
    group.add(magazine);

    // 10. Pistol grip
    const grip = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.036, 0.12, 0.052)), mats.weaponRubber);
    grip.position.set(0, -0.095, 0.11);
    grip.rotation.x = 0.28;
    group.add(grip);

    // 11. Angled foregrip
    const foregrip = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.032, 0.075, 0.04)), mats.weaponRubber);
    foregrip.position.set(0, -0.042, -0.32);
    foregrip.rotation.x = -0.18;
    group.add(foregrip);

    // 12. Adjustable stock & buttpad
    const bufferTube = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.016, 0.016, 0.22, 8)).rotateX(Math.PI / 2),
      mats.weaponGunmetal,
    );
    bufferTube.position.set(0, 0.015, 0.23);
    const stockBody = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.046, 0.105, 0.18)), mats.weaponCoyoteTan);
    stockBody.position.set(0, -0.01, 0.28);
    const buttPad = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.048, 0.115, 0.022)), mats.weaponRubber);
    buttPad.position.set(0, -0.01, 0.375);
    group.add(bufferTube, stockBody, buttPad);

    // 13. Charging handle (recoils slightly)
    const chargingHandle = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.078, 0.016, 0.022)), mats.weaponBrushedSteel);
    chargingHandle.position.set(0, 0.032, 0.06);
    group.add(chargingHandle);

    // Muzzle point
    const muzzlePoint = new THREE.Object3D();
    muzzlePoint.position.set(0, 0.022, -0.73);
    group.add(muzzlePoint);

    return { group, magazine, chargingHandle, muzzlePoint };
  }

  private buildSarsilmazK9(mats: ProceduralMaterials) {
    const group = new THREE.Group();

    // 1. Frame (polymer)
    const frame = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.034, 0.034, 0.21)), mats.weaponPolymer);
    frame.position.set(0, -0.004, -0.05);
    group.add(frame);

    // 2. Slide (brushed stainless steel contrast — animated blowback!)
    const slide = new THREE.Group();
    slide.position.set(0, 0.026, -0.05);
    const slideBody = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.036, 0.036, 0.22)), mats.weaponBrushedSteel);
    const rearSightL = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.008, 0.01, 0.012)), mats.weaponPolymer);
    rearSightL.position.set(-0.011, 0.021, 0.095);
    const rearSightR = rearSightL.clone();
    rearSightR.position.x = 0.011;
    const frontSight = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.006, 0.01, 0.012)), mats.weaponReticleGlow);
    frontSight.position.set(0, 0.021, -0.098);
    const ejectionPort = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.006, 0.018, 0.045)), mats.weaponGunmetal);
    ejectionPort.position.set(0.017, 0.006, -0.005);
    slide.add(slideBody, rearSightL, rearSightR, frontSight, ejectionPort);
    group.add(slide);

    // 3. Exposed barrel tip
    const barrelGeo = this.trackGeo(new THREE.CylinderGeometry(0.008, 0.008, 0.06, 10));
    barrelGeo.rotateX(Math.PI / 2);
    const barrel = new THREE.Mesh(barrelGeo, mats.weaponGunmetal);
    barrel.position.set(0, 0.024, -0.175);
    group.add(barrel);

    // 4. Grip
    const grip = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.032, 0.13, 0.054)), mats.weaponRubber);
    grip.position.set(0, -0.072, 0.032);
    grip.rotation.x = 0.24;
    group.add(grip);

    // 5. Trigger guard
    const guard = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.016, 0.028, 0.052)), mats.weaponPolymer);
    guard.position.set(0, -0.03, -0.035);
    group.add(guard);

    // 6. Magazine (animated on reload)
    const magazine = new THREE.Group();
    magazine.position.set(0, -0.08, 0.035);
    const magBody = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.024, 0.11, 0.042)), mats.weaponGunmetal);
    magBody.rotation.x = 0.24;
    const magFloor = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.03, 0.012, 0.05)), mats.weaponRubber);
    magFloor.position.set(0, -0.058, 0.012);
    magFloor.rotation.x = 0.24;
    magazine.add(magBody, magFloor);
    group.add(magazine);

    // Muzzle point
    const muzzlePoint = new THREE.Object3D();
    muzzlePoint.position.set(0, 0.026, -0.21);
    group.add(muzzlePoint);

    return { group, magazine, slide, muzzlePoint };
  }

  setActiveWeapon(id: WeaponId): void {
    if (this.activeId === id) return;
    this.activeId = id;
    this.models.mpt76k.visible = id === 'mpt76k';
    this.models.k9.visible = id === 'k9';
    this.muzzlePoints[id].add(this.muzzleFlash);
  }

  triggerFire(kickBack: number, kickUp: number): void {
    this.kickBack = Math.min(0.11, this.kickBack + kickBack);
    this.kickUp = Math.min(0.09, this.kickUp + kickUp);
    this.flashTimer = 0.048;
    this.muzzleFlash.visible = true;
    this.muzzleFlash.rotation.z = Math.random() * Math.PI * 2;
    const scale = this.activeId === 'mpt76k' ? 1.0 : 0.72;
    this.muzzleFlash.scale.setScalar(scale * (0.85 + Math.random() * 0.35));
    this.muzzleLight.intensity = this.activeId === 'mpt76k' ? 4.2 : 2.6;
  }

  addLookSway(dx: number, dy: number): void {
    this.swayX = THREE.MathUtils.clamp(this.swayX - dx * 0.0005, -0.035, 0.035);
    this.swayY = THREE.MathUtils.clamp(this.swayY + dy * 0.0004, -0.028, 0.028);
  }

  getMuzzleWorldPosition(target: THREE.Vector3): THREE.Vector3 {
    this.muzzlePoints[this.activeId].getWorldPosition(target);
    return target;
  }

  update(dt: number, state: WeaponAnimState): void {
    this.setActiveWeapon(state.weaponId);

    // Decay fire kick & sway smoothly
    this.kickBack = THREE.MathUtils.damp(this.kickBack, 0, 18, dt);
    this.kickUp = THREE.MathUtils.damp(this.kickUp, 0, 16, dt);
    this.swayX = THREE.MathUtils.damp(this.swayX, 0, 12, dt);
    this.swayY = THREE.MathUtils.damp(this.swayY, 0, 12, dt);

    // Muzzle flash timer
    if (this.flashTimer > 0) {
      this.flashTimer = Math.max(0, this.flashTimer - dt);
      if (this.flashTimer <= 0) {
        this.muzzleFlash.visible = false;
        this.muzzleLight.intensity = 0;
      }
    }

    // Interpolate base position between hip and ADS
    const hip = this.hipPos[state.weaponId];
    const ads = this.adsPos[state.weaponId];
    const tAds = state.adsProgress;

    let posX = THREE.MathUtils.lerp(hip.x, ads.x, tAds);
    let posY = THREE.MathUtils.lerp(hip.y, ads.y, tAds);
    let posZ = THREE.MathUtils.lerp(hip.z, ads.z, tAds);

    // Subtle walk/sprint bob
    const bobAmp = (1 - tAds * 0.8) * state.motionScale * (state.grounded ? state.moveSpeedNorm : 0.15);
    const freq = state.sprinting ? 11.5 : 7.8;
    const bobX = Math.sin(state.time * freq * 0.5) * 0.011 * bobAmp;
    const bobY = Math.abs(Math.cos(state.time * freq * 0.5)) * -0.012 * bobAmp;

    posX += bobX + this.swayX * (1 - tAds * 0.65);
    posY += bobY + this.swayY * (1 - tAds * 0.65);
    posZ += this.kickBack;

    let rotX = this.kickUp;
    let rotY = 0;
    let rotZ = 0;

    // Sprint carry angle
    if (state.sprinting && tAds < 0.2 && !state.reloading) {
      rotY += 0.22;
      rotX -= 0.09;
      posX += 0.02;
      posY -= 0.025;
    }

    // Weapon switch lower/raise
    if (state.switching) {
      const drop = 1 - Math.sin(Math.min(1, state.switchProgress) * Math.PI * 0.5);
      posY -= drop * 0.28;
      rotX -= drop * 0.55;
    }

    // Reload animation & magazine drop/insert
    const mag = this.magazines[state.weaponId];
    if (state.reloading) {
      const p = state.reloadProgress;
      const tilt = Math.sin(p * Math.PI);
      rotZ -= tilt * 0.48;
      rotX += tilt * 0.18;
      posY -= tilt * 0.045;

      // Mag drops out from 0.1..0.42, returns 0.55..0.85
      if (p < 0.45) {
        const outT = THREE.MathUtils.clamp((p - 0.1) / 0.3, 0, 1);
        mag.position.y = (state.weaponId === 'mpt76k' ? -0.055 : -0.08) - outT * 0.22;
      } else if (p < 0.85) {
        const inT = THREE.MathUtils.clamp((p - 0.5) / 0.3, 0, 1);
        mag.position.y = (state.weaponId === 'mpt76k' ? -0.055 : -0.08) - (1 - inT) * 0.22;
      } else {
        mag.position.y = state.weaponId === 'mpt76k' ? -0.055 : -0.08;
      }
    } else {
      mag.position.y = state.weaponId === 'mpt76k' ? -0.055 : -0.08;
    }

    // Inspect weapon tilt
    if (state.inspecting) {
      const p = state.inspectProgress;
      const wave = Math.sin(p * Math.PI);
      rotY += wave * 0.72;
      rotZ += wave * 0.32;
      posX -= wave * 0.08;
    }

    // Close-wall muzzle obstruction pullback (prevents barrel clipping into cover)
    if (state.muzzleBlocked) {
      posZ += 0.16;
      posY -= 0.06;
      rotX += 0.42;
      rotY -= 0.16;
    }

    // Slide / charging handle recoil blowback
    const slide = this.slides[state.weaponId];
    if (state.weaponId === 'mpt76k') {
      slide.position.z = 0.06 + this.kickBack * 1.4;
    } else {
      slide.position.z = -0.05 + this.kickBack * 1.5;
    }

    this.root.position.set(posX, posY, posZ);
    this.root.rotation.set(rotX, rotY, rotZ);
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    this.flashMat.dispose();
    this.geometries.length = 0;
  }
}
