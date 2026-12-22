import * as THREE from 'three';
import type { GameRegistryEntry } from '../games/registry';
import { prefersReducedMotion, subscribeReducedMotion } from '../styles/motion';
import { MOTION_TOKENS, type ThemeMode } from '../styles/tokens';
import {
  applyMicroTilt,
  computeFocusCameraPose,
  computeRestingCameraPose,
  type CameraPose,
} from './cameraFraming';
import { createFallback2DView } from './fallback2d';
import styles from './playroom.module.css';
import {
  acquirePlayroomRenderer,
  releasePlayroomRenderer,
  type RendererLeaseCallbacks,
} from './renderer';
import {
  buildPlayroomScene,
  type PlayroomEntryRig,
  type PlayroomPlaceholderRig,
} from './sceneBuilder';

export interface PlayroomMountOptions {
  readonly container: HTMLElement;
  readonly entries: readonly GameRegistryEntry[];
  readonly onEnter: (gameId: string) => void;
  readonly theme?: ThemeMode;
}

export interface PlayroomController {
  pause(): void;
  resume(): void;
  focusOn(entryId: string): Promise<void>;
  dispose(): void;
}

interface OverlayBinding {
  readonly entry: GameRegistryEntry;
  readonly rig: PlayroomEntryRig;
  readonly button: HTMLButtonElement;
  hovered: boolean;
  focused: boolean;
  pressed: boolean;
  lastLeft: number;
  lastTop: number;
  lastWidth: number;
  lastHeight: number;
}

const TAP_DRAG_THRESHOLD_PX = 10;
const SETTLE_EPSILON = 0.0006;
const FOCUS_SETTLE_DISTANCE = 0.04;
const FOCUS_SAFETY_TIMEOUT_MS = 450;
const MIN_OVERLAY_TOUCH_PX = 48;

const CORNER_TEMP = new THREE.Vector3();
const BOX_TEMP = new THREE.Box3();

function cls(...names: ReadonlyArray<string | undefined>): string {
  return names.filter(Boolean).join(' ');
}

function buildBrandMark(): HTMLElement {
  const header = document.createElement('header');
  header.className = cls(styles.brandMark);

  const code = document.createElement('h1');
  code.className = cls(styles.brandCode);
  code.style.margin = '0';
  code.textContent = 'VP';

  const sub = document.createElement('span');
  sub.className = cls(styles.brandSub);
  sub.textContent = 'Virtual Playroom';

  header.append(code, sub);
  return header;
}

function projectRigBoundsToViewport(
  rig: PlayroomEntryRig,
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number,
): { left: number; top: number; boxW: number; boxH: number } | null {
  rig.root.updateWorldMatrix(true, true);
  BOX_TEMP.setFromObject(rig.boundsTarget);
  if (BOX_TEMP.isEmpty()) {
    return null;
  }

  const { min, max } = BOX_TEMP;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (let ix = 0; ix < 2; ix++) {
    const x = ix === 0 ? min.x : max.x;
    for (let iy = 0; iy < 2; iy++) {
      const y = iy === 0 ? min.y : max.y;
      for (let iz = 0; iz < 2; iz++) {
        const z = iz === 0 ? min.z : max.z;
        CORNER_TEMP.set(x, y, z).project(camera);
        const sx = (CORNER_TEMP.x * 0.5 + 0.5) * width;
        const sy = (-CORNER_TEMP.y * 0.5 + 0.5) * height;
        if (sx < minX) minX = sx;
        if (sx > maxX) maxX = sx;
        if (sy < minY) minY = sy;
        if (sy > maxY) maxY = sy;
      }
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return null;
  }

  const pad = 6;
  const rawLeft = minX - pad;
  const rawTop = minY - pad;
  const rawW = Math.max(MIN_OVERLAY_TOUCH_PX, maxX - minX + pad * 2);
  const rawH = Math.max(MIN_OVERLAY_TOUCH_PX, maxY - minY + pad * 2);

  const clampedW = Math.min(rawW, Math.max(MIN_OVERLAY_TOUCH_PX, width - 16));
  const clampedH = Math.min(rawH, Math.max(MIN_OVERLAY_TOUCH_PX, height - 16));
  const left = THREE.MathUtils.clamp(rawLeft, 8, Math.max(8, width - clampedW - 8));
  const top = THREE.MathUtils.clamp(rawTop, 8, Math.max(8, height - clampedH - 34));

  return {
    left: Math.round(left),
    top: Math.round(top),
    boxW: Math.round(clampedW),
    boxH: Math.round(clampedH),
  };
}

export function mountPlayroom(options: PlayroomMountOptions): PlayroomController {
  const { container, entries, onEnter, theme = 'day' } = options;
  container.replaceChildren();

  const stage = document.createElement('div');
  stage.className = cls(styles.stage);
  stage.dataset.playroomStage = 'true';

  const brandMark = buildBrandMark();
  stage.appendChild(brandMark);
  container.appendChild(stage);

  let fallbackEl: HTMLElement | null = null;
  let disposed = false;
  let paused = false;
  let contextLost = false;
  let reducedMotion = prefersReducedMotion();

  const showFallback = (reason: 'unavailable' | 'context-lost'): void => {
    if (fallbackEl) {
      return;
    }
    fallbackEl = createFallback2DView({ entries, onEnter, reason });
    stage.appendChild(fallbackEl);
    stage.dataset.playroomMode = 'fallback-2d';
    stage.dataset.renderState = 'idle';
  };

  const hideFallback = (): void => {
    if (!fallbackEl) {
      return;
    }
    fallbackEl.remove();
    fallbackEl = null;
    stage.dataset.playroomMode = 'webgl';
  };

  let onContextLostHandler: (() => void) | null = null;
  let onContextRestoredHandler: (() => void) | null = null;
  let onRevokedHandler: (() => void) | null = null;

  const leaseCallbacks: RendererLeaseCallbacks = {
    onContextLost: () => {
      contextLost = true;
      onContextLostHandler?.();
      showFallback('context-lost');
    },
    onContextRestored: () => {
      contextLost = false;
      hideFallback();
      onContextRestoredHandler?.();
    },
    onRevoked: () => {
      onRevokedHandler?.();
    },
  };

  const acquired = acquirePlayroomRenderer(leaseCallbacks);
  if (!acquired) {
    showFallback('unavailable');
    return {
      pause() {},
      resume() {},
      async focusOn() {},
      dispose() {
        disposed = true;
        container.replaceChildren();
      },
    };
  }

  const { renderer } = acquired;
  const built = buildPlayroomScene(theme);

  const canvasLayer = document.createElement('div');
  canvasLayer.className = cls(styles.canvasLayer);
  canvasLayer.appendChild(renderer.domElement);

  const grainLayer = document.createElement('div');
  grainLayer.className = cls(styles.grainLayer);
  grainLayer.setAttribute('aria-hidden', 'true');

  const overlayLayer = document.createElement('div');
  overlayLayer.className = cls(styles.overlayLayer);
  overlayLayer.setAttribute('role', 'region');
  overlayLayer.setAttribute('aria-label', '桌面游戏入口');

  stage.insertBefore(canvasLayer, brandMark);
  stage.insertBefore(grainLayer, brandMark);
  stage.appendChild(overlayLayer);
  stage.dataset.playroomMode = 'webgl';

  let viewportWidth = Math.max(1, stage.clientWidth || window.innerWidth || 375);
  let viewportHeight = Math.max(1, stage.clientHeight || window.innerHeight || 667);

  let restingPose: CameraPose = computeRestingCameraPose(viewportWidth, viewportHeight);
  const camera = new THREE.PerspectiveCamera(
    restingPose.fov,
    viewportWidth / viewportHeight,
    0.1,
    60,
  );
  const currentCamPos = restingPose.position.clone();
  const currentCamTarget = restingPose.target.clone();
  camera.position.copy(currentCamPos);
  camera.lookAt(currentCamTarget);

  renderer.setSize(viewportWidth, viewportHeight, false);

  let targetTiltX = 0;
  let targetTiltY = 0;
  let currentTiltX = 0;
  let currentTiltY = 0;
  let focusedEntryId: string | null = null;
  let pendingFocusResolvers: Array<() => void> = [];
  let focusSafetyTimer: number | null = null;

  let rafId: number | null = null;
  let lastFrameTime = 0;
  let renderedFrames = 0;

  const resolvePendingFocus = (): void => {
    if (focusSafetyTimer !== null) {
      window.clearTimeout(focusSafetyTimer);
      focusSafetyTimer = null;
    }
    if (pendingFocusResolvers.length === 0) {
      return;
    }
    const resolvers = pendingFocusResolvers;
    pendingFocusResolvers = [];
    for (const resolve of resolvers) {
      resolve();
    }
  };

  // Build transparent DOM overlay buttons synced to each registered 3D entry rig.
  const overlayBindings: OverlayBinding[] = [];
  const overlayByEntryId = new Map<string, OverlayBinding>();

  for (const entry of entries) {
    const rig = built.entries.get(entry.entryId);
    if (!rig) {
      continue;
    }

    const button = document.createElement('button');
    button.type = 'button';
    button.className = cls(styles.entryOverlayButton);
    button.dataset.entryId = entry.entryId;
    button.setAttribute('aria-label', `进入游戏：${entry.name}`);

    const tag = document.createElement('span');
    tag.className = cls(styles.entryTag);
    tag.setAttribute('aria-hidden', 'true');

    const dot = document.createElement('span');
    dot.className = cls(styles.entryDot);

    const label = document.createElement('span');
    label.className = cls(styles.entryLabel);
    label.textContent = entry.name;

    const chevron = document.createElement('span');
    chevron.className = cls(styles.entryChevron);
    chevron.textContent = '›';

    tag.append(dot, label, chevron);
    button.appendChild(tag);
    overlayLayer.appendChild(button);

    const binding: OverlayBinding = {
      entry,
      rig,
      button,
      hovered: false,
      focused: false,
      pressed: false,
      lastLeft: -1,
      lastTop: -1,
      lastWidth: -1,
      lastHeight: -1,
    };
    overlayBindings.push(binding);
    overlayByEntryId.set(entry.entryId, binding);
  }

  const syncOverlayBoxes = (): void => {
    camera.updateMatrixWorld();
    for (const binding of overlayBindings) {
      const box = projectRigBoundsToViewport(
        binding.rig,
        camera,
        viewportWidth,
        viewportHeight,
      );
      if (!box) {
        continue;
      }
      if (
        box.left !== binding.lastLeft ||
        box.top !== binding.lastTop ||
        box.boxW !== binding.lastWidth ||
        box.boxH !== binding.lastHeight
      ) {
        binding.lastLeft = box.left;
        binding.lastTop = box.top;
        binding.lastWidth = box.boxW;
        binding.lastHeight = box.boxH;
        binding.button.style.transform = `translate3d(${box.left}px, ${box.top}px, 0)`;
        binding.button.style.width = `${box.boxW}px`;
        binding.button.style.height = `${box.boxH}px`;
      }
    }
  };

  const getDesiredCameraPose = (): CameraPose => {
    if (focusedEntryId) {
      const rig = built.entries.get(focusedEntryId);
      if (rig) {
        return computeFocusCameraPose(
          rig.focusTarget,
          rig.focusCameraOffset,
          viewportWidth,
          viewportHeight,
        );
      }
    }
    if (reducedMotion) {
      return restingPose;
    }
    return applyMicroTilt(restingPose, { x: currentTiltX, y: currentTiltY });
  };

  const applyRigTransforms = (rig: PlayroomEntryRig): void => {
    const netLift = rig.hoverAmount * 0.085 - rig.pressAmount * 0.032;
    const netTiltX = rig.hoverAmount * 0.048 - rig.pressAmount * 0.015;
    const scale = 1 - rig.pressAmount * 0.014;

    rig.liftGroup.position.y = netLift;
    rig.liftGroup.rotation.x = netTiltX;
    rig.liftGroup.scale.setScalar(scale);

    // Subtle bookmark ribbon response paired with lift.
    rig.ribbonMesh.rotation.x = -rig.hoverAmount * 0.08 + rig.pressAmount * 0.04;

    // Contact shadow softens & widens on lift, tightens & deepens on press.
    const shadowScale = 1 + rig.hoverAmount * 0.045 - rig.pressAmount * 0.03;
    rig.contactShadow.scale.set(
      rig.baseShadowScaleX * shadowScale,
      rig.baseShadowScaleZ * shadowScale,
      1,
    );
    if (rig.contactShadow.material instanceof THREE.MeshBasicMaterial) {
      rig.contactShadow.material.opacity = THREE.MathUtils.clamp(
        rig.baseShadowOpacity * (1 - rig.hoverAmount * 0.22 + rig.pressAmount * 0.18),
        0.08,
        0.55,
      );
    }
  };

  const applyPlaceholderTransform = (rig: PlayroomPlaceholderRig): void => {
    // Single calm-damped nod/sway arc (zero rebound/overshoot).
    const offset = Math.sin(rig.nudgePhase * Math.PI) * rig.amplitude;
    if (rig.axis === 'x') {
      rig.animatedGroup.rotation.x = rig.restRotationX + offset;
    } else {
      rig.animatedGroup.rotation.z = rig.restRotationZ + offset;
    }
  };

  const stepAndRender = (dt: number, snap: boolean): boolean => {
    let needsMoreFrames = false;

    // 1. Update subtle micro-tilt state.
    const effectiveTiltX = reducedMotion || focusedEntryId ? 0 : targetTiltX;
    const effectiveTiltY = reducedMotion || focusedEntryId ? 0 : targetTiltY;
    if (snap) {
      currentTiltX = effectiveTiltX;
      currentTiltY = effectiveTiltY;
    } else {
      currentTiltX = THREE.MathUtils.damp(currentTiltX, effectiveTiltX, 7.5, dt);
      currentTiltY = THREE.MathUtils.damp(currentTiltY, effectiveTiltY, 7.5, dt);
      if (
        Math.abs(currentTiltX - effectiveTiltX) > SETTLE_EPSILON ||
        Math.abs(currentTiltY - effectiveTiltY) > SETTLE_EPSILON
      ) {
        needsMoreFrames = true;
      } else {
        currentTiltX = effectiveTiltX;
        currentTiltY = effectiveTiltY;
      }
    }

    // 2. Damp camera position & look target.
    const desiredPose = getDesiredCameraPose();
    const camLambda = MOTION_TOKENS.dampLambda;
    if (snap) {
      currentCamPos.copy(desiredPose.position);
      currentCamTarget.copy(desiredPose.target);
    } else {
      currentCamPos.x = THREE.MathUtils.damp(currentCamPos.x, desiredPose.position.x, camLambda, dt);
      currentCamPos.y = THREE.MathUtils.damp(currentCamPos.y, desiredPose.position.y, camLambda, dt);
      currentCamPos.z = THREE.MathUtils.damp(currentCamPos.z, desiredPose.position.z, camLambda, dt);
      currentCamTarget.x = THREE.MathUtils.damp(currentCamTarget.x, desiredPose.target.x, camLambda, dt);
      currentCamTarget.y = THREE.MathUtils.damp(currentCamTarget.y, desiredPose.target.y, camLambda, dt);
      currentCamTarget.z = THREE.MathUtils.damp(currentCamTarget.z, desiredPose.target.z, camLambda, dt);

      const posDist = currentCamPos.distanceTo(desiredPose.position);
      const targetDist = currentCamTarget.distanceTo(desiredPose.target);
      if (posDist > SETTLE_EPSILON || targetDist > SETTLE_EPSILON) {
        needsMoreFrames = true;
      } else {
        currentCamPos.copy(desiredPose.position);
        currentCamTarget.copy(desiredPose.target);
      }

      if (
        focusedEntryId &&
        posDist <= FOCUS_SETTLE_DISTANCE &&
        targetDist <= FOCUS_SETTLE_DISTANCE
      ) {
        resolvePendingFocus();
      }
    }

    camera.position.copy(currentCamPos);
    camera.lookAt(currentCamTarget);

    // 3. Damp interactive entry rigs (hover / focus / press).
    for (const binding of overlayBindings) {
      const { rig } = binding;
      const targetHover = focusedEntryId ? 0 : binding.hovered || binding.focused ? 1 : 0;
      const targetPress = focusedEntryId ? 0 : binding.pressed ? 1 : 0;

      if (snap) {
        rig.hoverAmount = targetHover;
        rig.pressAmount = targetPress;
      } else {
        rig.hoverAmount = THREE.MathUtils.damp(
          rig.hoverAmount,
          targetHover,
          MOTION_TOKENS.dampLambda,
          dt,
        );
        // Faster lambda (~24) matches 80-100ms tactile press timing.
        rig.pressAmount = THREE.MathUtils.damp(rig.pressAmount, targetPress, 24, dt);

        if (
          Math.abs(rig.hoverAmount - targetHover) > SETTLE_EPSILON ||
          Math.abs(rig.pressAmount - targetPress) > SETTLE_EPSILON
        ) {
          needsMoreFrames = true;
        } else {
          rig.hoverAmount = targetHover;
          rig.pressAmount = targetPress;
        }
      }
      applyRigTransforms(rig);
    }

    // 4. Damp placeholder tap nudges.
    for (const placeholder of built.placeholders) {
      if (placeholder.nudgePhase > 0) {
        if (snap || reducedMotion) {
          placeholder.nudgePhase = 0;
        } else {
          placeholder.nudgePhase = THREE.MathUtils.damp(placeholder.nudgePhase, 0, 7.2, dt);
          if (placeholder.nudgePhase > SETTLE_EPSILON) {
            needsMoreFrames = true;
          } else {
            placeholder.nudgePhase = 0;
          }
        }
        applyPlaceholderTransform(placeholder);
      }
    }

    renderer.render(built.scene, camera);
    renderedFrames += 1;

    if (!focusedEntryId) {
      syncOverlayBoxes();
    }

    if (snap && focusedEntryId) {
      resolvePendingFocus();
    }

    return needsMoreFrames;
  };

  const stopLoop = (): void => {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    stage.dataset.renderState = 'idle';
    stage.dataset.renderCount = String(renderedFrames);
  };

  const scheduleFrame = (): void => {
    if (disposed || paused || contextLost || rafId !== null) {
      return;
    }
    stage.dataset.renderState = 'active';
    lastFrameTime = performance.now();
    const tick = (now: number): void => {
      rafId = null;
      if (disposed || paused || contextLost) {
        stage.dataset.renderState = 'idle';
        stage.dataset.renderCount = String(renderedFrames);
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
      lastFrameTime = now;
      const keepGoing = stepAndRender(dt, reducedMotion);
      if (keepGoing) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        stage.dataset.renderState = 'idle';
        stage.dataset.renderCount = String(renderedFrames);
      }
    };
    rafId = window.requestAnimationFrame(tick);
  };

  const renderImmediate = (snap = false): void => {
    if (disposed || paused || contextLost) {
      return;
    }
    const keepGoing = stepAndRender(1 / 60, snap || reducedMotion);
    if (keepGoing) {
      scheduleFrame();
    } else {
      stopLoop();
    }
  };

  onContextLostHandler = () => {
    stopLoop();
    resolvePendingFocus();
  };

  onContextRestoredHandler = () => {
    if (!disposed && !paused) {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(viewportWidth, viewportHeight, false);
      renderImmediate(true);
    }
  };

  // Wire transparent DOM overlay button interactions (hover, focus, press, drag guard).
  const overlayCleanups: Array<() => void> = [];
  for (const binding of overlayBindings) {
    const { button, entry } = binding;
    let downX = 0;
    let downY = 0;
    let suppressNextClick = false;

    const onPointerEnter = (e: PointerEvent): void => {
      if (e.pointerType === 'mouse') {
        binding.hovered = true;
        scheduleFrame();
      }
    };
    const onPointerLeave = (): void => {
      binding.hovered = false;
      binding.pressed = false;
      scheduleFrame();
    };
    const onPointerDown = (e: PointerEvent): void => {
      downX = e.clientX;
      downY = e.clientY;
      suppressNextClick = false;
      binding.pressed = true;
      scheduleFrame();
    };
    const onPointerUp = (e: PointerEvent): void => {
      const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (moved > TAP_DRAG_THRESHOLD_PX) {
        suppressNextClick = true;
      }
      binding.pressed = false;
      scheduleFrame();
    };
    const onPointerCancel = (): void => {
      binding.pressed = false;
      scheduleFrame();
    };
    const onFocus = (): void => {
      binding.focused = true;
      scheduleFrame();
    };
    const onBlur = (): void => {
      binding.focused = false;
      binding.pressed = false;
      scheduleFrame();
    };
    const onClick = (e: MouseEvent): void => {
      // Allow keyboard activation (detail === 0) unconditionally; guard touch/mouse drags.
      if (e.detail !== 0 && suppressNextClick) {
        suppressNextClick = false;
        e.preventDefault();
        return;
      }
      suppressNextClick = false;
      if (!focusedEntryId) {
        onEnter(entry.id);
      }
    };

    button.addEventListener('pointerenter', onPointerEnter);
    button.addEventListener('pointerleave', onPointerLeave);
    button.addEventListener('pointerdown', onPointerDown);
    button.addEventListener('pointerup', onPointerUp);
    button.addEventListener('pointercancel', onPointerCancel);
    button.addEventListener('focus', onFocus);
    button.addEventListener('blur', onBlur);
    button.addEventListener('click', onClick);

    overlayCleanups.push(() => {
      button.removeEventListener('pointerenter', onPointerEnter);
      button.removeEventListener('pointerleave', onPointerLeave);
      button.removeEventListener('pointerdown', onPointerDown);
      button.removeEventListener('pointerup', onPointerUp);
      button.removeEventListener('pointercancel', onPointerCancel);
      button.removeEventListener('focus', onFocus);
      button.removeEventListener('blur', onBlur);
      button.removeEventListener('click', onClick);
    });
  }

  // Raycast helper for canvas picking (placeholder nudges + backup entry silhouette hits).
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const allPickables: THREE.Object3D[] = [];
  const pickToEntry = new Map<THREE.Object3D, OverlayBinding>();
  const pickToPlaceholder = new Map<THREE.Object3D, PlayroomPlaceholderRig>();

  for (const binding of overlayBindings) {
    for (const mesh of binding.rig.pickTargets) {
      allPickables.push(mesh);
      pickToEntry.set(mesh, binding);
    }
  }
  for (const placeholder of built.placeholders) {
    for (const mesh of placeholder.pickTargets) {
      allPickables.push(mesh);
      pickToPlaceholder.set(mesh, placeholder);
    }
  }

  const pickAtClientPoint = (
    clientX: number,
    clientY: number,
  ):
    | { kind: 'entry'; binding: OverlayBinding }
    | { kind: 'placeholder'; rig: PlayroomPlaceholderRig }
    | null => {
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return null;
    }
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(allPickables, false);
    const first = hits[0];
    if (!first) {
      return null;
    }
    const entryHit = pickToEntry.get(first.object);
    if (entryHit) {
      return { kind: 'entry', binding: entryHit };
    }
    const placeholderHit = pickToPlaceholder.get(first.object);
    if (placeholderHit) {
      return { kind: 'placeholder', rig: placeholderHit };
    }
    return null;
  };

  // Stage-level subtle micro-tilt on desktop pointer move + restrained touch drag tilt.
  let activeDragPointerId: number | null = null;
  let canvasDownX = 0;
  let canvasDownY = 0;
  let canvasDownHit: ReturnType<typeof pickAtClientPoint> = null;

  const updateTiltFromClientPoint = (clientX: number, clientY: number): void => {
    if (reducedMotion || focusedEntryId) {
      return;
    }
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return;
    }
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((clientY - rect.top) / rect.height) * 2 - 1;
    targetTiltX = THREE.MathUtils.clamp(nx, -1, 1);
    targetTiltY = THREE.MathUtils.clamp(ny, -1, 1);
    scheduleFrame();
  };

  const onStagePointerMove = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse') {
      updateTiltFromClientPoint(e.clientX, e.clientY);
    } else if (activeDragPointerId === e.pointerId) {
      const dx = (e.clientX - canvasDownX) / Math.max(120, viewportWidth * 0.45);
      const dy = (e.clientY - canvasDownY) / Math.max(120, viewportHeight * 0.45);
      targetTiltX = THREE.MathUtils.clamp(-dx, -1, 1);
      targetTiltY = THREE.MathUtils.clamp(-dy, -1, 1);
      scheduleFrame();
    }
  };

  const onStagePointerLeave = (): void => {
    if (targetTiltX !== 0 || targetTiltY !== 0) {
      targetTiltX = 0;
      targetTiltY = 0;
      scheduleFrame();
    }
  };

  const onCanvasPointerDown = (e: PointerEvent): void => {
    if (focusedEntryId) {
      return;
    }
    activeDragPointerId = e.pointerId;
    canvasDownX = e.clientX;
    canvasDownY = e.clientY;
    canvasDownHit = pickAtClientPoint(e.clientX, e.clientY);
    if (canvasDownHit?.kind === 'entry') {
      canvasDownHit.binding.pressed = true;
      scheduleFrame();
    }
  };

  const onCanvasPointerUp = (e: PointerEvent): void => {
    if (activeDragPointerId === e.pointerId) {
      activeDragPointerId = null;
      if (e.pointerType !== 'mouse') {
        targetTiltX = 0;
        targetTiltY = 0;
        scheduleFrame();
      }
    }
    const downHit = canvasDownHit;
    canvasDownHit = null;
    if (downHit?.kind === 'entry') {
      downHit.binding.pressed = false;
      scheduleFrame();
    }
    if (!downHit || focusedEntryId) {
      return;
    }
    const moved = Math.hypot(e.clientX - canvasDownX, e.clientY - canvasDownY);
    if (moved > TAP_DRAG_THRESHOLD_PX) {
      return;
    }
    if (downHit.kind === 'entry') {
      onEnter(downHit.binding.entry.id);
    } else if (downHit.kind === 'placeholder' && !reducedMotion) {
      downHit.rig.nudgePhase = 1;
      scheduleFrame();
    }
  };

  const onCanvasPointerCancel = (): void => {
    activeDragPointerId = null;
    if (canvasDownHit?.kind === 'entry') {
      canvasDownHit.binding.pressed = false;
    }
    canvasDownHit = null;
    targetTiltX = 0;
    targetTiltY = 0;
    scheduleFrame();
  };

  stage.addEventListener('pointermove', onStagePointerMove);
  stage.addEventListener('pointerleave', onStagePointerLeave);
  renderer.domElement.addEventListener('pointerdown', onCanvasPointerDown);
  renderer.domElement.addEventListener('pointerup', onCanvasPointerUp);
  renderer.domElement.addEventListener('pointercancel', onCanvasPointerCancel);

  // Responsive viewport resize handling.
  const handleResize = (): void => {
    if (disposed || !stage.isConnected) {
      return;
    }
    const nextW = stage.clientWidth;
    const nextH = stage.clientHeight;
    if (nextW <= 0 || nextH <= 0) {
      return;
    }
    if (nextW === viewportWidth && nextH === viewportHeight) {
      return;
    }
    viewportWidth = nextW;
    viewportHeight = nextH;
    restingPose = computeRestingCameraPose(viewportWidth, viewportHeight);
    camera.fov = restingPose.fov;
    camera.aspect = viewportWidth / viewportHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(viewportWidth, viewportHeight, false);
    if (!paused && !contextLost) {
      renderImmediate(true);
    }
  };

  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(stage);
  }
  window.addEventListener('resize', handleResize);

  const unsubscribeMotion = subscribeReducedMotion((nextReduced) => {
    reducedMotion = nextReduced;
    if (reducedMotion) {
      targetTiltX = 0;
      targetTiltY = 0;
      renderImmediate(true);
    }
  });

  if (acquired.isContextLost()) {
    contextLost = true;
    showFallback('context-lost');
  } else {
    // Render initial settled frame synchronously and schedule one post-attach paint
    // so singleton canvas re-attachment always composites freshly before settling idle.
    renderImmediate(true);
    scheduleFrame();
  }

  const disposeSession = (releaseRenderer: boolean): void => {
    if (disposed) {
      return;
    }
    disposed = true;
    paused = true;
    stopLoop();
    resolvePendingFocus();
    unsubscribeMotion();
    resizeObserver?.disconnect();
    window.removeEventListener('resize', handleResize);
    stage.removeEventListener('pointermove', onStagePointerMove);
    stage.removeEventListener('pointerleave', onStagePointerLeave);
    renderer.domElement.removeEventListener('pointerdown', onCanvasPointerDown);
    renderer.domElement.removeEventListener('pointerup', onCanvasPointerUp);
    renderer.domElement.removeEventListener('pointercancel', onCanvasPointerCancel);
    for (const cleanup of overlayCleanups) {
      cleanup();
    }
    built.dispose();
    if (releaseRenderer) {
      releasePlayroomRenderer(leaseCallbacks);
      container.replaceChildren();
    }
  };

  onRevokedHandler = () => {
    disposeSession(false);
  };

  return {
    pause() {
      paused = true;
      stopLoop();
      resolvePendingFocus();
    },
    resume() {
      if (disposed) {
        return;
      }
      paused = false;
      const wasFocused = focusedEntryId !== null;
      focusedEntryId = null;
      const hiddenCls = styles.overlayLayerHidden;
      if (hiddenCls) {
        overlayLayer.classList.remove(hiddenCls);
      }
      for (const binding of overlayBindings) {
        binding.hovered = false;
        binding.pressed = false;
      }
      handleResize();
      if (!contextLost) {
        if (wasFocused && !reducedMotion) {
          scheduleFrame();
        } else {
          renderImmediate(true);
        }
      }
    },
    focusOn(entryId: string): Promise<void> {
      if (disposed || paused || contextLost) {
        return Promise.resolve();
      }
      if (!built.entries.has(entryId)) {
        return Promise.resolve();
      }
      focusedEntryId = entryId;
      const hiddenCls = styles.overlayLayerHidden;
      if (hiddenCls) {
        overlayLayer.classList.add(hiddenCls);
      }

      const binding = overlayByEntryId.get(entryId);
      if (binding) {
        binding.hovered = false;
        binding.pressed = false;
      }

      if (reducedMotion) {
        renderImmediate(true);
        return Promise.resolve();
      }

      return new Promise<void>((resolve) => {
        pendingFocusResolvers.push(resolve);
        if (focusSafetyTimer !== null) {
          window.clearTimeout(focusSafetyTimer);
        }
        focusSafetyTimer = window.setTimeout(() => {
          resolvePendingFocus();
        }, FOCUS_SAFETY_TIMEOUT_MS);
        scheduleFrame();
      });
    },
    dispose() {
      disposeSession(true);
    },
  };
}
