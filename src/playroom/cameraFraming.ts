import * as THREE from 'three';

export interface CameraPose {
  readonly position: THREE.Vector3;
  readonly target: THREE.Vector3;
  readonly fov: number;
}

export interface MicroTiltInput {
  /** Normalized pointer offset in [-1, 1] along horizontal axis. */
  readonly x: number;
  /** Normalized pointer offset in [-1, 1] along vertical axis. */
  readonly y: number;
}

const BASE_FOV_DEG = 29;
const CORE_MIN_WIDTH = 4.85;
const CORE_MIN_HEIGHT = 6.3;
const MAX_TILT_AZIMUTH_RAD = THREE.MathUtils.degToRad(1.65);
const MAX_TILT_PITCH_RAD = THREE.MathUtils.degToRad(0.85);

/**
 * Computes the resting oblique-diorama camera pose for any viewport aspect ratio.
 * Portrait mobile frames the arched window & shelf in the upper half and the
 * oak desk with the open notebook in the lower thumb zone; desktop widens
 * naturally across the desk without cropping or stretching core props.
 */
export function computeRestingCameraPose(width: number, height: number): CameraPose {
  const safeWidth = Math.max(1, width);
  const safeHeight = Math.max(1, height);
  const aspect = safeWidth / safeHeight;

  // Blend smoothly from portrait framing (aspect ~0.46) to desktop framing (aspect >= 1.25).
  const landscapeBlend = THREE.MathUtils.clamp((aspect - 0.48) / (1.25 - 0.48), 0, 1);

  const fov = BASE_FOV_DEG;
  const halfFovRad = THREE.MathUtils.degToRad(fov / 2);
  const tanHalfFov = Math.tan(halfFovRad);

  // Ensure core horizontal width fits in portrait and core vertical height fits in landscape.
  const distForHeight = CORE_MIN_HEIGHT / 2 / tanHalfFov;
  const distForWidth = CORE_MIN_WIDTH / 2 / (tanHalfFov * aspect);
  const distance = Math.max(distForHeight, distForWidth);

  // Subtle oblique right-front angle so the arched window recess and desk depth read clearly.
  const azimuthRad = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(7.5, 10.5, landscapeBlend));
  const elevationRad = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(24.5, 20.5, landscapeBlend));

  // Shift look target smoothly from portrait (1.32) to desktop (1.02) so the shortened
  // oak desk front edge and bottom backdrop footer frame cleanly across every aspect ratio.
  const targetY = THREE.MathUtils.lerp(
    1.32,
    1.02,
    THREE.MathUtils.smoothstep(landscapeBlend, 0, 1),
  );
  const targetZ = THREE.MathUtils.lerp(-0.42, -0.35, landscapeBlend);
  const target = new THREE.Vector3(0, targetY, targetZ);

  const horizDist = Math.cos(elevationRad) * distance;
  const position = new THREE.Vector3(
    target.x + Math.sin(azimuthRad) * horizDist,
    target.y + Math.sin(elevationRad) * distance,
    target.z + Math.cos(azimuthRad) * horizDist,
  );

  return { position, target, fov };
}

/**
 * Applies restrained pointer-driven micro-tilt around the resting camera pose
 * without exposing unrestricted orbit that would break the composition.
 */
export function applyMicroTilt(base: CameraPose, tilt: MicroTiltInput): CameraPose {
  const clampedX = THREE.MathUtils.clamp(tilt.x, -1, 1);
  const clampedY = THREE.MathUtils.clamp(tilt.y, -1, 1);

  const offset = base.position.clone().sub(base.target);
  const spherical = new THREE.Spherical().setFromVector3(offset);

  spherical.theta += clampedX * MAX_TILT_AZIMUTH_RAD;
  spherical.phi = THREE.MathUtils.clamp(
    spherical.phi + clampedY * MAX_TILT_PITCH_RAD,
    THREE.MathUtils.degToRad(42),
    THREE.MathUtils.degToRad(80),
  );

  const nextPos = new THREE.Vector3().setFromSpherical(spherical).add(base.target);
  return {
    position: nextPos,
    target: base.target.clone(),
    fov: base.fov,
  };
}

/**
 * Computes the close-up focus pose used when transitioning from a desktop entry
 * object into its 2D paper surface.
 */
export function computeFocusCameraPose(
  entryTarget: THREE.Vector3,
  cameraOffset: THREE.Vector3,
  width: number,
  height: number,
): CameraPose {
  const aspect = Math.max(1, width) / Math.max(1, height);
  // Pull smoothly farther back on narrow portrait viewports so the focused book fills nicely.
  const portraitFocusBlend = THREE.MathUtils.clamp((aspect - 0.55) / (0.85 - 0.55), 0, 1);
  const zoomScale = THREE.MathUtils.lerp(1.22, 1.0, THREE.MathUtils.smoothstep(portraitFocusBlend, 0, 1));
  return {
    position: entryTarget.clone().addScaledVector(cameraOffset, zoomScale),
    target: entryTarget.clone(),
    fov: BASE_FOV_DEG,
  };
}
