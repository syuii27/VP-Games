import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GAME_REGISTRY } from '../src/games/registry';
import {
  applyMicroTilt,
  computeFocusCameraPose,
  computeRestingCameraPose,
} from '../src/playroom/cameraFraming';
import { buildPlayroomScene, computeClockHandAngles } from '../src/playroom/sceneBuilder';

describe('playroom camera framing', () => {
  it('pulls camera further back in portrait to keep core desk width visible', () => {
    const portrait = computeRestingCameraPose(375, 812);
    const desktop = computeRestingCameraPose(1280, 800);

    const portraitDist = portrait.position.distanceTo(portrait.target);
    const desktopDist = desktop.position.distanceTo(desktop.target);

    expect(portraitDist).toBeGreaterThan(desktopDist);
    expect(portrait.target.y).toBeGreaterThan(desktop.target.y);
  });

  it('transitions camera targetY and focus framing smoothly across aspect ratios without step jumps', () => {
    const belowAspect = computeRestingCameraPose(849, 1000);
    const aboveAspect = computeRestingCameraPose(851, 1000);
    expect(Math.abs(belowAspect.target.y - aboveAspect.target.y)).toBeLessThan(0.01);
    expect(belowAspect.position.distanceTo(aboveAspect.position)).toBeLessThan(0.05);

    const entryTarget = new THREE.Vector3(-0.06, 0.1, 0.62);
    const offset = new THREE.Vector3(0.08, 2.35, 1.85);
    const focusBelow = computeFocusCameraPose(entryTarget, offset, 699, 1000);
    const focusAbove = computeFocusCameraPose(entryTarget, offset, 701, 1000);
    expect(focusBelow.position.distanceTo(focusAbove.position)).toBeLessThan(0.02);
  });

  it('clamps micro-tilt to restrained angles even for extreme inputs', () => {
    const base = computeRestingCameraPose(1280, 800);
    const tilted = applyMicroTilt(base, { x: 10, y: -10 });
    const clamped = applyMicroTilt(base, { x: 1, y: -1 });

    expect(tilted.position.distanceTo(clamped.position)).toBeLessThan(1e-6);

    const baseDir = base.position.clone().sub(base.target).normalize();
    const tiltDir = tilted.position.clone().sub(tilted.target).normalize();
    const angleDeg = THREE.MathUtils.radToDeg(baseDir.angleTo(tiltDir));
    expect(angleDeg).toBeGreaterThan(0.5);
    expect(angleDeg).toBeLessThan(3.5);
  });

  it('computes a closer focus pose over the target entry', () => {
    const rest = computeRestingCameraPose(1280, 800);
    const entryTarget = new THREE.Vector3(-0.06, 0.1, 0.62);
    const offset = new THREE.Vector3(0.08, 2.35, 1.85);

    const focused = computeFocusCameraPose(entryTarget, offset, 1280, 800);
    expect(focused.position.distanceTo(focused.target)).toBeLessThan(
      rest.position.distanceTo(rest.target),
    );
    expect(focused.target.equals(entryTarget)).toBe(true);
  });
});

describe('playroom 3D scene builder', () => {
  it('builds registered entry rigs, placeholder rigs, and directional sunlight in day mode', () => {
    const built = buildPlayroomScene('day');
    try {
      for (const entry of GAME_REGISTRY) {
        const rig = built.entries.get(entry.entryId);
        expect(rig).toBeDefined();
        expect(rig?.pickTargets.length).toBeGreaterThan(0);
      }
      expect(built.placeholders.length).toBeGreaterThanOrEqual(3);
      for (const prop of built.placeholders) {
        expect(prop.pickTargets.length).toBeGreaterThan(0);
      }

      const lights = built.scene.children.filter((obj) => obj instanceof THREE.Light);
      expect(lights.some((l) => l instanceof THREE.DirectionalLight)).toBe(true);
      expect(lights.some((l) => l instanceof THREE.HemisphereLight)).toBe(true);

      // Lifting notebook relies on dynamic contactShadow (no shadow-map casting) to keep
      // hover/unhover smooth and prevent stale self-shadowing on entry glides, while still
      // receiving key lights and shadows; static desk pencil keeps shadow casting.
      const notebookRig = built.entries.get('notebook-cs-guess');
      expect(notebookRig).toBeDefined();
      const liftMeshes: THREE.Mesh[] = [];
      notebookRig!.liftGroup.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          liftMeshes.push(obj);
        }
      });
      expect(liftMeshes.length).toBeGreaterThan(20);
      expect(liftMeshes.every((mesh) => !mesh.castShadow && mesh.receiveShadow)).toBe(true);
      expect(notebookRig!.pickTargets.length).toBe(5);

      const rootShadowCasters: THREE.Mesh[] = [];
      notebookRig!.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.castShadow) {
          rootShadowCasters.push(obj);
        }
      });
      expect(rootShadowCasters.length).toBeGreaterThan(0);
    } finally {
      built.dispose();
    }
  });

  it('builds the same scene structure with warm desk-lamp spotlight and non-shadow room fill in night mode', () => {
    const built = buildPlayroomScene('night');
    try {
      for (const entry of GAME_REGISTRY) {
        expect(built.entries.get(entry.entryId)).toBeDefined();
      }
      let lights = built.scene.children.filter((obj) => obj instanceof THREE.Light);
      const nightSpot = lights.find((l) => l instanceof THREE.SpotLight);
      const nightDirFill = lights.find((l) => l instanceof THREE.DirectionalLight);
      expect(nightSpot?.castShadow).toBe(true);
      expect(lights.some((l) => l instanceof THREE.HemisphereLight)).toBe(true);
      // Night retains a gentle room fill from daytime angle without casting competing shadows.
      expect(nightDirFill?.castShadow).toBe(false);

      built.applyTheme('day');
      lights = built.scene.children.filter((obj) => obj instanceof THREE.Light);
      const dayDir = lights.find((l) => l instanceof THREE.DirectionalLight);
      expect(dayDir?.castShadow).toBe(true);
      expect(lights.some((l) => l instanceof THREE.SpotLight)).toBe(false);

      built.applyTheme('night');
      lights = built.scene.children.filter((obj) => obj instanceof THREE.Light);
      expect(lights.some((l) => l instanceof THREE.SpotLight)).toBe(true);
    } finally {
      built.dispose();
    }
  });

  it('computes accurate clockwise analog hand angles for local timezone times', () => {
    const noon = computeClockHandAngles(new Date(2026, 0, 1, 12, 0, 0));
    expect(noon.hourRad).toBeCloseTo(0, 5);
    expect(noon.minuteRad).toBeCloseTo(0, 5);

    const three = computeClockHandAngles(new Date(2026, 0, 1, 3, 0, 0));
    expect(three.hourRad).toBeCloseTo(-Math.PI / 2, 5);
    expect(three.minuteRad).toBeCloseTo(0, 5);

    const nineThirty = computeClockHandAngles(new Date(2026, 0, 1, 21, 30, 0));
    expect(nineThirty.hourRad).toBeCloseTo(-(9.5 / 12) * Math.PI * 2, 5);
    expect(nineThirty.minuteRad).toBeCloseTo(-Math.PI, 5);
  });
});
