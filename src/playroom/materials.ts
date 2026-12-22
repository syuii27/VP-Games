import * as THREE from 'three';
import { THEME_PALETTES, type ThemeMode, type TokenName } from '../styles/tokens';

export interface PlayroomMaterials {
  readonly wall: THREE.MeshStandardMaterial;
  readonly sky: THREE.MeshBasicMaterial;
  readonly skyCloud: THREE.MeshBasicMaterial;
  readonly skyMoon: THREE.MeshBasicMaterial;
  readonly skyStar: THREE.MeshBasicMaterial;
  readonly desk: THREE.MeshStandardMaterial;
  readonly deskBorder: THREE.MeshStandardMaterial;
  readonly windowFrame: THREE.MeshStandardMaterial;
  readonly boardFrame: THREE.MeshStandardMaterial;
  readonly boardSurface: THREE.MeshStandardMaterial;
  readonly slotRecessed: THREE.MeshStandardMaterial;
  readonly slotBorder: THREE.MeshStandardMaterial;
  readonly borderSubtle: THREE.MeshStandardMaterial;
  readonly placeholderA: THREE.MeshStandardMaterial;
  readonly placeholderB: THREE.MeshStandardMaterial;
  readonly lampDiffuser: THREE.MeshStandardMaterial;
  readonly lampInnerShade: THREE.MeshStandardMaterial;
  readonly pieceRed: THREE.MeshStandardMaterial;
  readonly pieceRedBorder: THREE.MeshStandardMaterial;
  readonly pieceAmber: THREE.MeshStandardMaterial;
  readonly pieceGreen: THREE.MeshStandardMaterial;
  readonly pieceBlue: THREE.MeshStandardMaterial;
  readonly textPrimary: THREE.MeshStandardMaterial;
  readonly contactShadowRadial: THREE.MeshBasicMaterial;
  readonly contactShadowRect: THREE.MeshBasicMaterial;
  readonly aoStrip: THREE.MeshBasicMaterial;
  readonly skyColor: THREE.Color;
  readonly backdropColor: THREE.Color;
  applyTheme(theme: ThemeMode): void;
  dispose(): void;
}

function createMatteMaterial(color: string, roughness = 0.92): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    roughness,
    metalness: 0,
  });
}

function createRadialShadowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, size * 0.08, half, half, half);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
  grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.42)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

function createRoundedRectShadowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const edge = 0.24;
  for (let y = 0; y < size; y++) {
    const ny = Math.abs((y + 0.5) / size - 0.5) * 2;
    for (let x = 0; x < size; x++) {
      const nx = Math.abs((x + 0.5) / size - 0.5) * 2;
      const dx = Math.max(0, nx - (1 - edge)) / edge;
      const dy = Math.max(0, ny - (1 - edge)) / edge;
      const dist = Math.min(1, Math.hypot(dx, dy));
      const smooth = 1 - dist * dist * (3 - 2 * dist);
      const idx = (y * size + x) * 4;
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = Math.round(smooth * 240);
    }
  }
  ctx.putImageData(img, 0, 0);

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

function createLinearAoTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }
  const grad = ctx.createLinearGradient(0, 0, 0, 64);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
  grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.32)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 16, 64);

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

function paintSkyGradient(
  canvas: HTMLCanvasElement,
  skyHex: string,
  backdropHex: string,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return;
  }
  const topColor = new THREE.Color(skyHex);
  const horizonColor = new THREE.Color(skyHex).lerp(new THREE.Color(backdropHex), 0.42);
  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  grad.addColorStop(0, topColor.getStyle());
  grad.addColorStop(0.75, horizonColor.getStyle());
  grad.addColorStop(1, horizonColor.getStyle());
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

function createSkyGradientTexture(
  skyHex: string,
  backdropHex: string,
): { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture } | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 128;
  paintSkyGradient(canvas, skyHex, backdropHex);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return { canvas, texture };
}

function computeShadowTint(theme: ThemeMode, token: (name: TokenName) => string): THREE.Color {
  // Always anchor contact shadow & AO tint to dark structural tokens in both day and night
  // (never text-primary in night mode, where text-primary inverts to light cream).
  return theme === 'day'
    ? new THREE.Color(token('text-primary')).lerp(new THREE.Color(token('env-desk-border')), 0.45)
    : new THREE.Color(token('env-sky')).lerp(new THREE.Color(token('env-desk-border')), 0.45);
}

export function createPlayroomMaterials(initialTheme: ThemeMode = 'day'): PlayroomMaterials {
  const palette = THEME_PALETTES[initialTheme];
  const token = (name: TokenName): string => palette[name];

  const radialShadowTex = createRadialShadowTexture();
  const rectShadowTex = createRoundedRectShadowTexture();
  const aoStripTex = createLinearAoTexture();
  const skyGrad = createSkyGradientTexture(token('env-sky'), token('env-backdrop'));
  const shadowTint = computeShadowTint(initialTheme, token);

  const materials: PlayroomMaterials = {
    wall: createMatteMaterial(token('env-backdrop'), 0.96),
    sky: new THREE.MeshBasicMaterial({
      color: skyGrad ? new THREE.Color(1, 1, 1) : new THREE.Color(token('env-sky')),
      map: skyGrad?.texture ?? null,
      toneMapped: false,
    }),
    skyCloud: new THREE.MeshBasicMaterial({
      color: new THREE.Color(token('board-surface')),
      transparent: true,
      opacity: initialTheme === 'day' ? 0.62 : 0,
      depthWrite: false,
      toneMapped: false,
    }),
    skyMoon: new THREE.MeshBasicMaterial({
      color: new THREE.Color(token('env-light-key')),
      transparent: true,
      opacity: initialTheme === 'night' ? 0.92 : 0,
      depthWrite: false,
      toneMapped: false,
    }),
    skyStar: new THREE.MeshBasicMaterial({
      color: new THREE.Color(token('text-primary')),
      transparent: true,
      opacity: initialTheme === 'night' ? 0.65 : 0,
      depthWrite: false,
      toneMapped: false,
    }),
    desk: createMatteMaterial(token('env-desk'), 0.91),
    deskBorder: createMatteMaterial(token('env-desk-border'), 0.93),
    windowFrame: createMatteMaterial(token('board-surface'), 0.94),
    boardFrame: createMatteMaterial(token('board-frame'), 0.89),
    boardSurface: createMatteMaterial(token('board-surface'), 0.95),
    slotRecessed: createMatteMaterial(token('slot-recessed'), 0.94),
    slotBorder: createMatteMaterial(token('slot-border'), 0.93),
    borderSubtle: createMatteMaterial(token('border-subtle'), 0.95),
    placeholderA: createMatteMaterial(token('placeholder-a'), 0.93),
    placeholderB: createMatteMaterial(token('placeholder-b'), 0.93),
    lampDiffuser: new THREE.MeshStandardMaterial({
      color: new THREE.Color(
        initialTheme === 'night' ? token('env-light-key') : token('slot-recessed'),
      ),
      emissive: new THREE.Color(token('env-light-key')),
      emissiveIntensity: initialTheme === 'night' ? 1.8 : 0,
      roughness: 0.85,
      metalness: 0,
    }),
    lampInnerShade: new THREE.MeshStandardMaterial({
      color: new THREE.Color(
        initialTheme === 'night' ? token('env-light-key') : token('slot-recessed'),
      ),
      emissive: new THREE.Color(token('env-light-key')),
      emissiveIntensity: initialTheme === 'night' ? 0.85 : 0,
      roughness: 0.9,
      metalness: 0,
      side: THREE.BackSide,
    }),
    pieceRed: createMatteMaterial(token('piece-red'), 0.87),
    pieceRedBorder: createMatteMaterial(token('piece-red-border'), 0.9),
    pieceAmber: createMatteMaterial(token('piece-amber'), 0.88),
    pieceGreen: createMatteMaterial(token('piece-green'), 0.88),
    pieceBlue: createMatteMaterial(token('piece-blue'), 0.88),
    textPrimary: createMatteMaterial(token('text-primary'), 0.94),
    contactShadowRadial: new THREE.MeshBasicMaterial({
      color: shadowTint.clone(),
      map: radialShadowTex,
      transparent: true,
      opacity: initialTheme === 'day' ? 0.18 : 0.38,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
    contactShadowRect: new THREE.MeshBasicMaterial({
      color: shadowTint.clone(),
      map: rectShadowTex,
      transparent: true,
      opacity: initialTheme === 'day' ? 0.22 : 0.42,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
    aoStrip: new THREE.MeshBasicMaterial({
      color: shadowTint.clone(),
      map: aoStripTex,
      transparent: true,
      opacity: initialTheme === 'day' ? 0.11 : 0.3,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
    skyColor: new THREE.Color(token('env-sky')),
    backdropColor: new THREE.Color(token('env-backdrop')),
    applyTheme(nextTheme: ThemeMode) {
      const nextPalette = THEME_PALETTES[nextTheme];
      const nextToken = (name: TokenName): string => nextPalette[name];

      materials.wall.color.set(nextToken('env-backdrop'));
      if (skyGrad) {
        paintSkyGradient(skyGrad.canvas, nextToken('env-sky'), nextToken('env-backdrop'));
        skyGrad.texture.needsUpdate = true;
      } else {
        materials.sky.color.set(nextToken('env-sky'));
      }
      materials.skyCloud.color.set(nextToken('board-surface'));
      materials.skyCloud.opacity = nextTheme === 'day' ? 0.62 : 0;
      materials.skyMoon.color.set(nextToken('env-light-key'));
      materials.skyMoon.opacity = nextTheme === 'night' ? 0.92 : 0;
      materials.skyStar.color.set(nextToken('text-primary'));
      materials.skyStar.opacity = nextTheme === 'night' ? 0.65 : 0;

      materials.desk.color.set(nextToken('env-desk'));
      materials.deskBorder.color.set(nextToken('env-desk-border'));
      materials.windowFrame.color.set(nextToken('board-surface'));
      materials.boardFrame.color.set(nextToken('board-frame'));
      materials.boardSurface.color.set(nextToken('board-surface'));
      materials.slotRecessed.color.set(nextToken('slot-recessed'));
      materials.slotBorder.color.set(nextToken('slot-border'));
      materials.borderSubtle.color.set(nextToken('border-subtle'));
      materials.placeholderA.color.set(nextToken('placeholder-a'));
      materials.placeholderB.color.set(nextToken('placeholder-b'));

      materials.lampDiffuser.color.set(
        nextTheme === 'night' ? nextToken('env-light-key') : nextToken('slot-recessed'),
      );
      materials.lampDiffuser.emissive.set(nextToken('env-light-key'));
      materials.lampDiffuser.emissiveIntensity = nextTheme === 'night' ? 1.8 : 0;

      materials.lampInnerShade.color.set(
        nextTheme === 'night' ? nextToken('env-light-key') : nextToken('slot-recessed'),
      );
      materials.lampInnerShade.emissive.set(nextToken('env-light-key'));
      materials.lampInnerShade.emissiveIntensity = nextTheme === 'night' ? 0.85 : 0;

      materials.pieceRed.color.set(nextToken('piece-red'));
      materials.pieceRedBorder.color.set(nextToken('piece-red-border'));
      materials.pieceAmber.color.set(nextToken('piece-amber'));
      materials.pieceGreen.color.set(nextToken('piece-green'));
      materials.pieceBlue.color.set(nextToken('piece-blue'));
      materials.textPrimary.color.set(nextToken('text-primary'));

      const nextShadowTint = computeShadowTint(nextTheme, nextToken);
      materials.contactShadowRadial.color.copy(nextShadowTint);
      materials.contactShadowRadial.opacity = nextTheme === 'day' ? 0.18 : 0.38;
      materials.contactShadowRect.color.copy(nextShadowTint);
      materials.contactShadowRect.opacity = nextTheme === 'day' ? 0.22 : 0.42;
      materials.aoStrip.color.copy(nextShadowTint);
      materials.aoStrip.opacity = nextTheme === 'day' ? 0.11 : 0.3;

      materials.skyColor.set(nextToken('env-sky'));
      materials.backdropColor.set(nextToken('env-backdrop'));
    },
    dispose() {
      const disposableMaterials: THREE.Material[] = [
        materials.wall,
        materials.sky,
        materials.skyCloud,
        materials.skyMoon,
        materials.skyStar,
        materials.desk,
        materials.deskBorder,
        materials.windowFrame,
        materials.boardFrame,
        materials.boardSurface,
        materials.slotRecessed,
        materials.slotBorder,
        materials.borderSubtle,
        materials.placeholderA,
        materials.placeholderB,
        materials.lampDiffuser,
        materials.lampInnerShade,
        materials.pieceRed,
        materials.pieceRedBorder,
        materials.pieceAmber,
        materials.pieceGreen,
        materials.pieceBlue,
        materials.textPrimary,
        materials.contactShadowRadial,
        materials.contactShadowRect,
        materials.aoStrip,
      ];
      for (const mat of disposableMaterials) {
        mat.dispose();
      }
      radialShadowTex?.dispose();
      rectShadowTex?.dispose();
      aoStripTex?.dispose();
      skyGrad?.texture.dispose();
    },
  };

  return materials;
}
