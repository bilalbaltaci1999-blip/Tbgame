import * as THREE from 'three';

/**
 * Procedural PBR CanvasTexture library.
 * Zero external image/file dependencies (zero 404s).
 * Sets SRGBColorSpace on albedo maps and max anisotropy for sharp grazing angles.
 */
export class ProceduralMaterials {
  private textures: THREE.Texture[] = [];
  private materials: THREE.Material[] = [];
  private maxAnisotropy: number;

  // Map surfaces
  readonly courtyardFloor: THREE.MeshStandardMaterial;
  readonly asphaltLane: THREE.MeshStandardMaterial;
  readonly plasterWall: THREE.MeshStandardMaterial;
  readonly concreteTrim: THREE.MeshStandardMaterial;
  readonly crateWood: THREE.MeshStandardMaterial;
  readonly containerSteelBlue: THREE.MeshStandardMaterial;
  readonly containerSteelRust: THREE.MeshStandardMaterial;
  readonly containerSteelOlive: THREE.MeshStandardMaterial;
  readonly darkMetal: THREE.MeshStandardMaterial;
  readonly hazardCurb: THREE.MeshStandardMaterial;
  readonly rampMetal: THREE.MeshStandardMaterial;
  readonly distantGround: THREE.MeshStandardMaterial;
  readonly coastalSea: THREE.MeshStandardMaterial;
  readonly sectorADecal: THREE.MeshStandardMaterial;
  readonly sectorBDecal: THREE.MeshStandardMaterial;
  readonly sectorMDecal: THREE.MeshStandardMaterial;
  readonly brickWall: THREE.MeshStandardMaterial;
  readonly corrugatedRoof: THREE.MeshStandardMaterial;
  readonly industrialWindow: THREE.MeshStandardMaterial;
  readonly teamRedStripe: THREE.MeshStandardMaterial;
  readonly teamBlueStripe: THREE.MeshStandardMaterial;
  readonly contactShadow: THREE.MeshBasicMaterial;
  readonly targetSteel: THREE.MeshStandardMaterial;
  readonly targetBullseye: THREE.MeshStandardMaterial;
  readonly targetFrame: THREE.MeshStandardMaterial;

  // Weapon PBR materials
  readonly weaponGunmetal: THREE.MeshStandardMaterial;
  readonly weaponPolymer: THREE.MeshStandardMaterial;
  readonly weaponCoyoteTan: THREE.MeshStandardMaterial;
  readonly weaponBrushedSteel: THREE.MeshStandardMaterial;
  readonly weaponRubber: THREE.MeshStandardMaterial;
  readonly weaponOpticGlass: THREE.MeshStandardMaterial;
  readonly weaponReticleGlow: THREE.MeshBasicMaterial;

  constructor(renderer: THREE.WebGLRenderer) {
    this.maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);

    // Concrete plaza tiles
    const floorTex = this.makeCanvasTexture(512, 512, true, (ctx, w, h) => {
      ctx.fillStyle = '#aba69b';
      ctx.fillRect(0, 0, w, h);
      this.addGrain(ctx, w, h, 0.055, 22);
      ctx.strokeStyle = 'rgba(55, 52, 46, 0.35)';
      ctx.lineWidth = 3;
      const step = 128;
      for (let i = 0; i <= w; i += step) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i, h);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, i);
        ctx.lineTo(w, i);
        ctx.stroke();
      }
      // Subtle weathered patches
      for (let i = 0; i < 14; i++) {
        const x = (i * 97) % w;
        const y = (i * 173) % h;
        const r = 30 + (i % 5) * 14;
        const grad = ctx.createRadialGradient(x, y, 4, x, y, r);
        grad.addColorStop(0, i % 2 === 0 ? 'rgba(82,78,70,0.12)' : 'rgba(210,205,192,0.1)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
    });
    floorTex.repeat.set(14, 12);

    this.courtyardFloor = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: floorTex,
        roughness: 0.88,
        metalness: 0.04,
      }),
    );

    // Asphalt lane
    const asphaltTex = this.makeCanvasTexture(512, 512, true, (ctx, w, h) => {
      ctx.fillStyle = '#4f5358';
      ctx.fillRect(0, 0, w, h);
      this.addGrain(ctx, w, h, 0.08, 18);
      ctx.strokeStyle = 'rgba(30,32,36,0.28)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 8; i++) {
        const y = (i * 64) % h;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
    });
    asphaltTex.repeat.set(6, 10);
    this.asphaltLane = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: asphaltTex,
        roughness: 0.92,
        metalness: 0.03,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );

    // Warm Anatolian limestone/plaster wall
    const plasterTex = this.makeCanvasTexture(512, 512, true, (ctx, w, h) => {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#d7cbb8');
      grad.addColorStop(0.75, '#c8baa3');
      grad.addColorStop(1, '#9d917e'); // subtle ground grime
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      this.addGrain(ctx, w, h, 0.045, 16);
      // Subtle architectural seam lines
      ctx.fillStyle = 'rgba(95,84,70,0.16)';
      ctx.fillRect(0, Math.floor(h * 0.72), w, 6);
      ctx.fillRect(0, 0, w, 12);
      // Vertical weathering streaks
      for (let i = 0; i < 20; i++) {
        const x = (i * 67) % w;
        const ww = 6 + (i % 4) * 5;
        ctx.fillStyle = 'rgba(90, 80, 66, 0.05)';
        ctx.fillRect(x, 0, ww, h * (0.35 + (i % 3) * 0.15));
      }
    });
    plasterTex.repeat.set(2, 1);
    this.plasterWall = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: plasterTex,
        roughness: 0.86,
        metalness: 0.02,
      }),
    );

    // Concrete trim / barriers
    const concreteTex = this.makeCanvasTexture(256, 256, true, (ctx, w, h) => {
      ctx.fillStyle = '#8b8d8e';
      ctx.fillRect(0, 0, w, h);
      this.addGrain(ctx, w, h, 0.06, 20);
      ctx.strokeStyle = 'rgba(40,42,44,0.28)';
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, w - 4, h - 4);
    });
    this.concreteTrim = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: concreteTex,
        roughness: 0.82,
        metalness: 0.08,
      }),
    );

    // Wooden tactical crate
    const crateTex = this.makeCanvasTexture(256, 256, true, (ctx, w, h) => {
      ctx.fillStyle = '#9b774d';
      ctx.fillRect(0, 0, w, h);
      // Planks
      for (let y = 0; y < h; y += 32) {
        ctx.fillStyle = y % 64 === 0 ? 'rgba(65,44,24,0.14)' : 'rgba(215,180,128,0.09)';
        ctx.fillRect(0, y, w, 30);
        ctx.fillStyle = 'rgba(46,30,14,0.45)';
        ctx.fillRect(0, y + 30, w, 2);
      }
      // Outer frame & diagonal brace
      ctx.strokeStyle = '#6f5130';
      ctx.lineWidth = 18;
      ctx.strokeRect(9, 9, w - 18, h - 18);
      ctx.beginPath();
      ctx.moveTo(20, 20);
      ctx.lineTo(w - 20, h - 20);
      ctx.stroke();
      // Stencil mark
      ctx.fillStyle = 'rgba(34,26,18,0.55)';
      ctx.font = 'bold 26px sans-serif';
      ctx.fillText('TR-04', 28, h - 28);
      this.addGrain(ctx, w, h, 0.04, 14);
    });
    this.crateWood = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: crateTex,
        roughness: 0.78,
        metalness: 0.04,
      }),
    );

    // Corrugated steel shipping containers
    this.containerSteelBlue = this.makeContainerMaterial('#2f5268', '#223d4f');
    this.containerSteelRust = this.makeContainerMaterial('#9a4731', '#743220');
    this.containerSteelOlive = this.makeContainerMaterial('#4f5c43', '#3b4632');

    this.darkMetal = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#2c3238',
        roughness: 0.42,
        metalness: 0.82,
      }),
    );

    // Hazard stripe curb
    const hazardTex = this.makeCanvasTexture(256, 64, true, (ctx, w, h) => {
      ctx.fillStyle = '#d99a26';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#24272a';
      for (let x = -64; x < w + 64; x += 48) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + 24, 0);
        ctx.lineTo(x - 16, h);
        ctx.lineTo(x - 40, h);
        ctx.closePath();
        ctx.fill();
      }
      this.addGrain(ctx, w, h, 0.06, 12);
    });
    hazardTex.repeat.set(4, 1);
    this.hazardCurb = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: hazardTex,
        roughness: 0.74,
        metalness: 0.12,
      }),
    );

    // Diamond-plate ramp metal
    const rampTex = this.makeCanvasTexture(256, 256, true, (ctx, w, h) => {
      ctx.fillStyle = '#5f666c';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(220,228,235,0.2)';
      for (let y = 16; y < h; y += 32) {
        for (let x = 16; x < w; x += 32) {
          ctx.fillRect(x - 6, y - 2, 12, 4);
        }
      }
      this.addGrain(ctx, w, h, 0.05, 14);
    });
    rampTex.repeat.set(2, 3);
    this.rampMetal = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: rampTex,
        roughness: 0.56,
        metalness: 0.65,
      }),
    );

    // Distant coastal terrain & sea so map never looks like a floating box
    this.distantGround = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#8d8370',
        roughness: 0.96,
        metalness: 0.0,
      }),
    );
    this.coastalSea = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#2c5970',
        roughness: 0.3,
        metalness: 0.25,
      }),
    );

    this.sectorADecal = this.makeSectorDecal('A', '#d97a26');
    this.sectorBDecal = this.makeSectorDecal('B', '#3b82b6');
    this.sectorMDecal = this.makeSectorDecal('M', '#d9d3c7');

    // Anatolian weathered industrial terracotta brick facade
    const brickTex = this.makeCanvasTexture(256, 256, true, (ctx, w, h) => {
      ctx.fillStyle = '#8e553e';
      ctx.fillRect(0, 0, w, h);
      const bh = 24;
      const bw = 56;
      for (let row = 0; row * bh < h; row++) {
        const y = row * bh;
        const offset = (row % 2) * (bw / 2);
        for (let col = -1; col * bw < w + bw; col++) {
          const x = col * bw + offset;
          const shade = ((row * 7 + col * 13) & 3) * 6;
          ctx.fillStyle = `rgb(${142 + shade}, ${84 + Math.floor(shade * 0.55)}, ${62 + Math.floor(shade * 0.4)})`;
          ctx.fillRect(x + 2, y + 2, bw - 4, bh - 4);
        }
        ctx.fillStyle = 'rgba(195,186,170,0.48)';
        ctx.fillRect(0, y, w, 2);
      }
      this.addGrain(ctx, w, h, 0.045, 16);
    });
    brickTex.repeat.set(2, 1);
    this.brickWall = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: brickTex,
        roughness: 0.9,
        metalness: 0.03,
      }),
    );

    // Corrugated steel industrial roof sheet
    const roofTex = this.makeCanvasTexture(256, 256, true, (ctx, w, h) => {
      ctx.fillStyle = '#5c6368';
      ctx.fillRect(0, 0, w, h);
      for (let x = 0; x < w; x += 16) {
        ctx.fillStyle = 'rgba(32,36,40,0.34)';
        ctx.fillRect(x, 0, 6, h);
        ctx.fillStyle = 'rgba(210,218,224,0.12)';
        ctx.fillRect(x + 6, 0, 3, h);
      }
      this.addGrain(ctx, w, h, 0.05, 14);
    });
    roofTex.repeat.set(3, 2);
    this.corrugatedRoof = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: roofTex,
        roughness: 0.62,
        metalness: 0.52,
      }),
    );

    // Reflective tinted industrial clerestory window band
    this.industrialWindow = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#253947',
        roughness: 0.16,
        metalness: 0.86,
      }),
    );

    // Painted spawn zone floor identity stripes
    this.teamRedStripe = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#c94a3b',
        roughness: 0.82,
        metalness: 0.04,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    this.teamBlueStripe = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#347ec9',
        roughness: 0.82,
        metalness: 0.04,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );

    // Soft radial contact shadow decal
    const shadowTex = this.makeCanvasTexture(128, 128, true, (ctx, w, h) => {
      const grad = ctx.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2);
      grad.addColorStop(0, 'rgba(10,12,15,0.52)');
      grad.addColorStop(0.6, 'rgba(10,12,15,0.22)');
      grad.addColorStop(1, 'rgba(10,12,15,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    });
    shadowTex.wrapS = THREE.ClampToEdgeWrapping;
    shadowTex.wrapT = THREE.ClampToEdgeWrapping;
    this.contactShadow = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
      }),
    );

    // Target dummy materials
    this.targetSteel = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#d8d4cb',
        roughness: 0.55,
        metalness: 0.32,
      }),
    );
    this.targetBullseye = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#b83c2b',
        roughness: 0.65,
        metalness: 0.1,
      }),
    );
    this.targetFrame = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#343a40',
        roughness: 0.45,
        metalness: 0.78,
      }),
    );

    // Weapon materials with clear roughness/metalness contrast (>= 0.25 delta)
    this.weaponGunmetal = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#2d3238',
        roughness: 0.34,
        metalness: 0.88,
      }),
    );
    this.weaponPolymer = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#232629',
        roughness: 0.78,
        metalness: 0.08,
      }),
    );
    this.weaponCoyoteTan = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#8f7b58',
        roughness: 0.68,
        metalness: 0.12,
      }),
    );
    this.weaponBrushedSteel = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#a8b0b8',
        roughness: 0.24,
        metalness: 0.94,
      }),
    );
    this.weaponRubber = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#1b1d20',
        roughness: 0.92,
        metalness: 0.02,
      }),
    );
    this.weaponOpticGlass = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#7cd0ea',
        roughness: 0.08,
        metalness: 0.25,
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
      }),
    );
    this.weaponReticleGlow = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#ff4b36',
      }),
    );
  }

  private makeContainerMaterial(baseHex: string, darkHex: string): THREE.MeshStandardMaterial {
    const tex = this.makeCanvasTexture(512, 256, true, (ctx, w, h) => {
      ctx.fillStyle = baseHex;
      ctx.fillRect(0, 0, w, h);
      // Corrugated ribs
      for (let x = 0; x < w; x += 24) {
        ctx.fillStyle = darkHex;
        ctx.fillRect(x, 0, 8, h);
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillRect(x + 8, 0, 4, h);
      }
      // Top/bottom structural rail
      ctx.fillStyle = darkHex;
      ctx.fillRect(0, 0, w, 18);
      ctx.fillRect(0, h - 18, w, 18);
      // Subtle maritime stencil
      ctx.fillStyle = 'rgba(240,242,244,0.45)';
      ctx.font = 'bold 28px sans-serif';
      ctx.fillText('MARMARA · 76', 32, h - 38);
      this.addGrain(ctx, w, h, 0.05, 14);
    });
    return this.trackMat(
      new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.54,
        metalness: 0.58,
      }),
    );
  }

  private makeSectorDecal(letter: string, color: string): THREE.MeshStandardMaterial {
    const tex = this.makeCanvasTexture(256, 256, true, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = color;
      ctx.lineWidth = 14;
      ctx.strokeRect(20, 20, w - 40, h - 40);
      ctx.fillStyle = color;
      ctx.font = 'bold 148px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(letter, w / 2, h / 2 + 8);
    });
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return this.trackMat(
      new THREE.MeshStandardMaterial({
        map: tex,
        transparent: true,
        roughness: 0.85,
        metalness: 0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
  }

  private makeCanvasTexture(
    width: number,
    height: number,
    isColor: boolean,
    draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  ): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      draw(ctx, width, height);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = this.maxAnisotropy;
    tex.needsUpdate = true;
    this.textures.push(tex);
    return tex;
  }

  private addGrain(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    alpha: number,
    strength: number,
  ): void {
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (Math.random() - 0.5) * strength * (alpha * 18);
      d[i] = Math.max(0, Math.min(255, d[i] + n));
      d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
      d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
    }
    ctx.putImageData(img, 0, 0);
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  dispose(): void {
    for (const t of this.textures) t.dispose();
    for (const m of this.materials) m.dispose();
    this.textures.length = 0;
    this.materials.length = 0;
  }
}
