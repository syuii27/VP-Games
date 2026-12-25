import * as THREE from 'three';
import type { GameRegistryEntry } from '../games/registry';
import { renderChevronRightSvg, renderThemeIconSvg } from '../styles/icons';
import { prefersReducedMotion, subscribeReducedMotion } from '../styles/motion';
import { getTheme, setTheme, subscribeTheme, toggleTheme } from '../styles/theme';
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
  type SpringState,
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
  setTheme(theme: ThemeMode): void;
  dispose(): void;
}

interface OverlayBinding {
  readonly entry: GameRegistryEntry;
  readonly rig: PlayroomEntryRig;
  readonly button: HTMLButtonElement;
  readonly footerButton: HTMLButtonElement;
  overlayHovered: boolean;
  overlayFocused: boolean;
  overlayPressed: boolean;
  footerHovered: boolean;
  footerFocused: boolean;
  footerPressed: boolean;
  lastLeft: number;
  lastTop: number;
  lastWidth: number;
  lastHeight: number;
}

interface CameraTransition {
  readonly fromPos: THREE.Vector3;
  readonly fromTarget: THREE.Vector3;
  readonly toPos: THREE.Vector3;
  readonly toTarget: THREE.Vector3;
  readonly durationSec: number;
  readonly handoffProgress: number;
  readonly revealOverlayProgress: number | null;
  elapsedSec: number;
  handoffFired: boolean;
  overlayRevealed: boolean;
}

const TAP_DRAG_THRESHOLD_PX = 10;
const SETTLE_EPSILON = 0.0005;
const MIN_OVERLAY_TOUCH_PX = 48;
const FOCUS_GLIDE_DURATION_SEC = 0.42;
const FOCUS_HANDOFF_PROGRESS = 0.72;
const RETURN_GLIDE_DURATION_SEC = 0.44;
const RETURN_OVERLAY_REVEAL_PROGRESS = 0.62;
const FOCUS_SAFETY_TIMEOUT_MS = 550;

// Critically-damped spring constants for smooth clay-toy prop feel (zero harsh bounce).
const PROP_SPRING_STIFFNESS = 140;
const PROP_SPRING_DAMPING = 22;

const POINT_TEMP = new THREE.Vector3();

function cls(...names: ReadonlyArray<string | undefined>): string {
  return names.filter(Boolean).join(' ');
}

/**
 * Smooth ease-in-out S-curve (zero initial velocity snap, velvety cushioned landing)
 * so full-screen 3D camera glides feel unhurried and natural rather than rushed.
 */
function easeInOutCalm(t: number): number {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

/** Advances a damped spring; returns true if still in motion. */
function stepSpring(spring: SpringState, dt: number): boolean {
  const force = -PROP_SPRING_STIFFNESS * spring.value - PROP_SPRING_DAMPING * spring.velocity;
  spring.velocity += force * dt;
  spring.value += spring.velocity * dt;
  if (Math.abs(spring.value) < 0.0006 && Math.abs(spring.velocity) < 0.002) {
    spring.value = 0;
    spring.velocity = 0;
    return false;
  }
  return true;
}

function buildBrandMark(): HTMLElement {
  const header = document.createElement('header');
  header.className = cls(styles.brandMark);

  const code = document.createElement('h1');
  code.className = cls(styles.brandCode);
  code.textContent = 'VP';

  const divider = document.createElement('span');
  divider.className = cls(styles.brandDivider);
  divider.setAttribute('aria-hidden', 'true');

  const sub = document.createElement('span');
  sub.className = cls(styles.brandSub);
  sub.textContent = 'Virtual Playroom';

  header.append(code, divider, sub);
  return header;
}

function buildThemeToggleButton(
  initialTheme: ThemeMode,
  onClick: () => void,
): { button: HTMLButtonElement; sync: (theme: ThemeMode) => void } {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = cls(styles.themeToggleButton);
  button.dataset.themeToggle = 'true';

  const sync = (theme: ThemeMode): void => {
    const label = theme === 'night' ? '切换日间模式' : '切换夜间模式';
    button.setAttribute('aria-label', label);
    button.title = label;
    button.innerHTML = renderThemeIconSvg(theme);
  };

  sync(initialTheme);
  button.addEventListener('click', onClick);
  return { button, sync };
}

interface ProjectedOverlay {
  readonly left: number;
  readonly top: number;
  readonly boxW: number;
  readonly boxH: number;
}

/**
 * Projects fixed local-space notebook corners using continuous subpixel coordinates
 * so pointer micro-tilt never induces integer pixel snapping on the 3D hitbox button.
 */
function projectRigOverlaySubpixel(
  rig: PlayroomEntryRig,
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number,
): ProjectedOverlay | null {
  rig.root.updateWorldMatrix(true, false);
  const matrix = rig.root.matrixWorld;

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const corner of rig.localBoundsCorners) {
    POINT_TEMP.copy(corner).applyMatrix4(matrix).project(camera);
    const sx = (POINT_TEMP.x * 0.5 + 0.5) * width;
    const sy = (-POINT_TEMP.y * 0.5 + 0.5) * height;
    if (sx < minX) minX = sx;
    if (sx > maxX) maxX = sx;
    if (sy < minY) minY = sy;
    if (sy > maxY) maxY = sy;
  }

  if (!Number.isFinite(minX)) {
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
  const top = THREE.MathUtils.clamp(rawTop, 8, Math.max(8, height - clampedH - 48));

  return {
    left,
    top,
    boxW: clampedW,
    boxH: clampedH,
  };
}

export function mountPlayroom(options: PlayroomMountOptions): PlayroomController {
  const { container, entries, onEnter } = options;
  let activeTheme: ThemeMode = options.theme ?? getTheme();
  container.replaceChildren();

  const stage = document.createElement('div');
  stage.className = cls(styles.stage);
  stage.dataset.playroomStage = 'true';

  const topBar = document.createElement('div');
  topBar.className = cls(styles.topBar);

  const brandMark = buildBrandMark();
  const themeToggle = buildThemeToggleButton(activeTheme, () => {
    toggleTheme();
  });

  topBar.append(brandMark, themeToggle.button);
  stage.appendChild(topBar);
  container.appendChild(stage);

  let fallbackEl: HTMLElement | null = null;
  let canvasLayerEl: HTMLDivElement | null = null;
  let grainLayerEl: HTMLDivElement | null = null;
  let overlayLayerEl: HTMLDivElement | null = null;
  let bottomBarEl: HTMLElement | null = null;
  let setOverlayVisibleHandler: ((visible: boolean) => void) | null = null;
  let isFocusedEntryHandler: (() => boolean) | null = null;
  let disposed = false;
  let paused = false;
  let contextLost = false;
  let reducedMotion = prefersReducedMotion();

  const showFallback = (reason: 'unavailable' | 'context-lost'): void => {
    if (canvasLayerEl) {
      canvasLayerEl.style.visibility = 'hidden';
    }
    if (grainLayerEl) {
      grainLayerEl.style.visibility = 'hidden';
    }
    if (overlayLayerEl) {
      overlayLayerEl.inert = true;
      overlayLayerEl.setAttribute('aria-hidden', 'true');
    }
    if (bottomBarEl) {
      bottomBarEl.inert = true;
      bottomBarEl.setAttribute('aria-hidden', 'true');
    }
    setOverlayVisibleHandler?.(false);
    if (fallbackEl) {
      return;
    }
    fallbackEl = createFallback2DView({ entries, onEnter, reason });
    stage.appendChild(fallbackEl);
    stage.dataset.playroomMode = 'fallback-2d';
    stage.dataset.renderState = 'idle';
  };

  const hideFallback = (): void => {
    if (fallbackEl) {
      fallbackEl.remove();
      fallbackEl = null;
    }
    if (canvasLayerEl) {
      canvasLayerEl.style.visibility = '';
    }
    if (grainLayerEl) {
      grainLayerEl.style.visibility = '';
    }
    if (overlayLayerEl) {
      overlayLayerEl.inert = false;
      overlayLayerEl.removeAttribute('aria-hidden');
    }
    if (bottomBarEl) {
      bottomBarEl.inert = false;
      bottomBarEl.removeAttribute('aria-hidden');
    }
    setOverlayVisibleHandler?.(!(isFocusedEntryHandler?.() ?? false));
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
    const unsubFallbackTheme = subscribeTheme((next) => {
      activeTheme = next;
      themeToggle.sync(next);
    });
    return {
      pause() {},
      resume() {},
      async focusOn() {},
      setTheme(next: ThemeMode) {
        setTheme(next);
        if (next !== activeTheme) {
          activeTheme = next;
          themeToggle.sync(next);
        }
      },
      dispose() {
        disposed = true;
        unsubFallbackTheme();
        container.replaceChildren();
      },
    };
  }

  const { renderer } = acquired;
  const built = buildPlayroomScene(activeTheme);

  const canvasLayer = document.createElement('div');
  canvasLayer.className = cls(styles.canvasLayer);
  canvasLayer.appendChild(renderer.domElement);
  canvasLayerEl = canvasLayer;

  const grainLayer = document.createElement('div');
  grainLayer.className = cls(styles.grainLayer);
  grainLayer.setAttribute('aria-hidden', 'true');
  grainLayerEl = grainLayer;

  const overlayLayer = document.createElement('div');
  overlayLayer.className = cls(styles.overlayLayer);
  overlayLayer.setAttribute('role', 'region');
  overlayLayer.setAttribute('aria-label', '桌面游戏入口');
  overlayLayerEl = overlayLayer;

  const bottomBar = document.createElement('nav');
  bottomBar.className = cls(styles.bottomBar);
  bottomBar.setAttribute('aria-label', '游戏目录');
  const bottomList = document.createElement('div');
  bottomList.className = cls(styles.bottomList);
  bottomBar.appendChild(bottomList);
  bottomBarEl = bottomBar;

  stage.insertBefore(canvasLayer, topBar);
  stage.insertBefore(grainLayer, topBar);
  stage.appendChild(overlayLayer);
  stage.appendChild(bottomBar);
  stage.dataset.playroomMode = 'webgl';

  let viewportWidth = Math.max(1, stage.clientWidth || window.innerWidth || 375);
  let viewportHeight = Math.max(1, stage.clientHeight || window.innerHeight || 667);
  let cachedStageRect = stage.getBoundingClientRect();

  const refreshStageRect = (): DOMRect => {
    cachedStageRect = stage.getBoundingClientRect();
    return cachedStageRect;
  };

  const getStageRect = (): DOMRect => {
    if (cachedStageRect.width <= 0 || cachedStageRect.height <= 0) {
      return refreshStageRect();
    }
    return cachedStageRect;
  };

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
  let activeTransition: CameraTransition | null = null;
  let pendingFocusResolvers: Array<() => void> = [];
  let focusSafetyTimer: number | null = null;

  let rafId: number | null = null;
  let lastFrameTime = 0;
  let renderedFrames = 0;
  let shadowDirty = true;
  let overlayBoxesDirty = true;
  const lastSyncCamPos = new THREE.Vector3(Number.NaN, Number.NaN, Number.NaN);
  const lastSyncCamTarget = new THREE.Vector3(Number.NaN, Number.NaN, Number.NaN);
  let clockTimerId: number | null = null;

  const markShadowDirty = (): void => {
    shadowDirty = true;
  };

  const setOverlayVisible = (visible: boolean): void => {
    const hiddenCls = styles.overlayLayerHidden;
    const footerHiddenCls = styles.bottomBarHidden;
    if (visible && !contextLost) {
      if (hiddenCls) overlayLayer.classList.remove(hiddenCls);
      if (footerHiddenCls) bottomBar.classList.remove(footerHiddenCls);
    } else {
      if (hiddenCls) overlayLayer.classList.add(hiddenCls);
      if (footerHiddenCls) bottomBar.classList.add(footerHiddenCls);
    }
  };
  setOverlayVisibleHandler = setOverlayVisible;
  isFocusedEntryHandler = () => focusedEntryId !== null;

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

  // Build transparent 3D hitbox buttons + symmetric frameless gallery footer entries.
  const overlayBindings: OverlayBinding[] = [];
  const overlayByEntryId = new Map<string, OverlayBinding>();

  let footerIndex = 0;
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
    overlayLayer.appendChild(button);

    if (footerIndex > 0) {
      const divider = document.createElement('span');
      divider.className = cls(styles.bottomDivider);
      divider.setAttribute('aria-hidden', 'true');
      bottomList.appendChild(divider);
    }
    footerIndex += 1;

    const footerButton = document.createElement('button');
    footerButton.type = 'button';
    footerButton.className = cls(styles.bottomEntryButton);
    footerButton.dataset.footerEntryId = entry.entryId;
    footerButton.setAttribute('aria-label', `进入游戏：${entry.name}`);

    const label = document.createElement('span');
    label.className = cls(styles.bottomEntryLabel);
    label.textContent = entry.name;

    const chevron = document.createElement('span');
    chevron.className = cls(styles.bottomEntryChevron);
    chevron.setAttribute('aria-hidden', 'true');
    chevron.innerHTML = renderChevronRightSvg();

    footerButton.append(label, chevron);
    bottomList.appendChild(footerButton);

    const binding: OverlayBinding = {
      entry,
      rig,
      button,
      footerButton,
      overlayHovered: false,
      overlayFocused: false,
      overlayPressed: false,
      footerHovered: false,
      footerFocused: false,
      footerPressed: false,
      lastLeft: Number.NaN,
      lastTop: Number.NaN,
      lastWidth: Number.NaN,
      lastHeight: Number.NaN,
    };
    overlayBindings.push(binding);
    overlayByEntryId.set(entry.entryId, binding);
  }

  const syncFooterActiveAttr = (binding: OverlayBinding): void => {
    const active =
      !focusedEntryId &&
      (binding.overlayHovered ||
        binding.overlayFocused ||
        binding.footerHovered ||
        binding.footerFocused);
    if (active) {
      binding.footerButton.dataset.active = 'true';
    } else {
      delete binding.footerButton.dataset.active;
    }
  };

  const syncOverlayBoxes = (): void => {
    camera.updateMatrixWorld();
    for (const binding of overlayBindings) {
      const box = projectRigOverlaySubpixel(
        binding.rig,
        camera,
        viewportWidth,
        viewportHeight,
      );
      if (!box) {
        continue;
      }
      const moved =
        Number.isNaN(binding.lastLeft) ||
        Math.abs(box.left - binding.lastLeft) > 0.004 ||
        Math.abs(box.top - binding.lastTop) > 0.004;

      if (moved) {
        binding.lastLeft = box.left;
        binding.lastTop = box.top;
        binding.button.style.transform = `translate3d(${box.left.toFixed(3)}px, ${box.top.toFixed(3)}px, 0)`;
      }
      if (
        Number.isNaN(binding.lastWidth) ||
        Math.abs(box.boxW - binding.lastWidth) > 0.5 ||
        Math.abs(box.boxH - binding.lastHeight) > 0.5
      ) {
        binding.lastWidth = box.boxW;
        binding.lastHeight = box.boxH;
        binding.button.style.width = `${box.boxW.toFixed(2)}px`;
        binding.button.style.height = `${box.boxH.toFixed(2)}px`;
      }
    }
  };

  const applyEntryRigTransforms = (rig: PlayroomEntryRig): void => {
    const netLift = rig.hoverAmount * 0.095 - rig.pressAmount * 0.03;
    const netTiltX = rig.hoverAmount * 0.048 - rig.pressAmount * 0.016;
    const scale = 1 - rig.pressAmount * 0.016;

    rig.liftGroup.position.y = netLift;
    rig.liftGroup.rotation.x = netTiltX;
    rig.liftGroup.scale.setScalar(scale);

    // Subtle open-page breathing response when hovering or pressing the notebook.
    const pageSpread = rig.hoverAmount * 0.02 - rig.pressAmount * 0.012;
    rig.leftPageGroup.rotation.z = -0.028 - pageSpread;
    rig.rightPageGroup.rotation.z = 0.028 + pageSpread;

    rig.ribbonMesh.rotation.x = -rig.hoverAmount * 0.09 + rig.pressAmount * 0.045;

    const shadowScale = 1 + rig.hoverAmount * 0.05 - rig.pressAmount * 0.032;
    rig.contactShadow.scale.set(
      rig.baseShadowScaleX * shadowScale,
      rig.baseShadowScaleZ * shadowScale,
      1,
    );
    if (rig.contactShadow.material instanceof THREE.MeshBasicMaterial) {
      rig.contactShadow.material.opacity = THREE.MathUtils.clamp(
        rig.baseShadowOpacity * (1 - rig.hoverAmount * 0.24 + rig.pressAmount * 0.2),
        0.08,
        0.55,
      );
    }
  };

  const applyPlaceholderTransforms = (rig: PlayroomPlaceholderRig): void => {
    const impulse = rig.spring.value;
    if (rig.kind === 'lamp') {
      // Hover lifts shade gently upward; press dips shade down toward the book; click nods smoothly.
      const headMotion = rig.pressAmount * 0.13 - rig.hoverAmount * 0.035 - impulse * 0.22;
      rig.headGroup.rotation.z = rig.restHeadRotZ + headMotion;
      rig.headGroup.rotation.x = rig.restHeadRotX;
      rig.upperGroup.rotation.z = rig.pressAmount * 0.04 - impulse * 0.055;
      return;
    }

    if (rig.kind === 'plant') {
      // Soft matte-clay squash on press + organic staggered leaf rustle on release.
      const squashY = 1 - rig.pressAmount * 0.065 + rig.hoverAmount * 0.015 + impulse * 0.035;
      const squashXZ = 1 + rig.pressAmount * 0.032 - rig.hoverAmount * 0.006 - impulse * 0.016;
      rig.scaleGroup.scale.set(squashXZ, squashY, squashXZ);
      rig.foliageGroup.rotation.z = impulse * 0.11;
      for (const leaf of rig.leaves) {
        leaf.mesh.rotation.x =
          leaf.restTiltX +
          rig.pressAmount * 0.06 * leaf.phaseBias -
          rig.hoverAmount * 0.03 * leaf.phaseBias +
          impulse * 0.14 * leaf.phaseBias;
      }
      return;
    }

    // Shelf books rock subtly without penetrating their neighbor; desk clock gives a grounded settle.
    const leanRock = Math.max(-0.08, -rig.pressAmount * 0.035 - rig.hoverAmount * 0.018 - Math.abs(impulse) * 0.09);
    rig.leanBookPivot.rotation.z = rig.restLeanRotZ + leanRock;
    rig.tallBookPivot.rotation.z = rig.pressAmount * 0.01 + impulse * 0.025;
    const clockSquashY = 1 - rig.pressAmount * 0.045 + impulse * 0.025;
    const clockSquashXZ = 1 + rig.pressAmount * 0.022 - impulse * 0.012;
    rig.clockPivot.scale.set(clockSquashXZ, clockSquashY, clockSquashXZ);
    rig.clockPivot.rotation.z = -impulse * 0.055;
  };

  let pendingHoverClientX = 0;
  let pendingHoverClientY = 0;
  let pendingHoverOnCanvas = false;
  let pendingHoverDirty = false;
  let flushHoverPick: (() => void) | null = null;

  const stepAndRender = (dt: number, snap: boolean): boolean => {
    if (pendingHoverDirty) {
      pendingHoverDirty = false;
      flushHoverPick?.();
    }

    let needsMoreFrames = false;
    let anyShadowCasterMoved = false;

    // 1. Update camera: either deterministic smooth transition glide or damped micro-tilt.
    if (activeTransition) {
      if (snap || reducedMotion) {
        currentCamPos.copy(activeTransition.toPos);
        currentCamTarget.copy(activeTransition.toTarget);
        if (!activeTransition.handoffFired) {
          activeTransition.handoffFired = true;
          resolvePendingFocus();
        }
        if (activeTransition.revealOverlayProgress !== null && !activeTransition.overlayRevealed) {
          activeTransition.overlayRevealed = true;
          setOverlayVisible(true);
        }
        activeTransition = null;
      } else {
        activeTransition.elapsedSec += dt;
        const rawProgress = Math.min(1, activeTransition.elapsedSec / activeTransition.durationSec);
        const eased = easeInOutCalm(rawProgress);

        currentCamPos.lerpVectors(activeTransition.fromPos, activeTransition.toPos, eased);
        currentCamTarget.lerpVectors(
          activeTransition.fromTarget,
          activeTransition.toTarget,
          eased,
        );

        if (!activeTransition.handoffFired && rawProgress >= activeTransition.handoffProgress) {
          activeTransition.handoffFired = true;
          resolvePendingFocus();
        }
        if (
          activeTransition.revealOverlayProgress !== null &&
          !activeTransition.overlayRevealed &&
          rawProgress >= activeTransition.revealOverlayProgress
        ) {
          activeTransition.overlayRevealed = true;
          setOverlayVisible(true);
        }

        if (rawProgress < 1) {
          needsMoreFrames = true;
        } else {
          currentCamPos.copy(activeTransition.toPos);
          currentCamTarget.copy(activeTransition.toTarget);
          activeTransition = null;
        }
      }
    } else {
      const effectiveTiltX = reducedMotion || focusedEntryId ? 0 : targetTiltX;
      const effectiveTiltY = reducedMotion || focusedEntryId ? 0 : targetTiltY;
      if (snap) {
        currentTiltX = effectiveTiltX;
        currentTiltY = effectiveTiltY;
      } else {
        currentTiltX = THREE.MathUtils.damp(currentTiltX, effectiveTiltX, 6.0, dt);
        currentTiltY = THREE.MathUtils.damp(currentTiltY, effectiveTiltY, 6.0, dt);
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

      const desiredPose = focusedEntryId
        ? (() => {
            const rig = built.entries.get(focusedEntryId);
            return rig
              ? computeFocusCameraPose(
                  rig.focusTarget,
                  rig.focusCameraOffset,
                  viewportWidth,
                  viewportHeight,
                )
              : restingPose;
          })()
        : reducedMotion
          ? restingPose
          : applyMicroTilt(restingPose, { x: currentTiltX, y: currentTiltY });

      if (snap) {
        currentCamPos.copy(desiredPose.position);
        currentCamTarget.copy(desiredPose.target);
      } else {
        currentCamPos.x = THREE.MathUtils.damp(currentCamPos.x, desiredPose.position.x, 10, dt);
        currentCamPos.y = THREE.MathUtils.damp(currentCamPos.y, desiredPose.position.y, 10, dt);
        currentCamPos.z = THREE.MathUtils.damp(currentCamPos.z, desiredPose.position.z, 10, dt);
        currentCamTarget.x = THREE.MathUtils.damp(currentCamTarget.x, desiredPose.target.x, 10, dt);
        currentCamTarget.y = THREE.MathUtils.damp(currentCamTarget.y, desiredPose.target.y, 10, dt);
        currentCamTarget.z = THREE.MathUtils.damp(currentCamTarget.z, desiredPose.target.z, 10, dt);

        if (
          currentCamPos.distanceTo(desiredPose.position) > SETTLE_EPSILON ||
          currentCamTarget.distanceTo(desiredPose.target) > SETTLE_EPSILON
        ) {
          needsMoreFrames = true;
        } else {
          currentCamPos.copy(desiredPose.position);
          currentCamTarget.copy(desiredPose.target);
        }
      }
    }

    camera.position.copy(currentCamPos);
    camera.lookAt(currentCamTarget);

    // 2. Damp interactive entry rigs (hover / focus / press).
    // Entry liftGroups use dynamic contact shadows rather than shadow map casting,
    // so hovering/sinking stays at full frame rate with zero shadow-map rebuilds.
    for (const binding of overlayBindings) {
      const { rig } = binding;
      const isHoveredOrFocused =
        binding.overlayHovered ||
        binding.overlayFocused ||
        binding.footerHovered ||
        binding.footerFocused;
      const isPressed = binding.overlayPressed || binding.footerPressed;
      const targetHover = focusedEntryId ? 0 : isHoveredOrFocused ? 1 : 0;
      const targetPress = focusedEntryId ? 0 : isPressed ? 1 : 0;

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
      applyEntryRigTransforms(rig);
    }

    // 3. Step tactile spring & hover/press states on desk lamp, potted plant, and shelf props.
    for (const prop of built.placeholders) {
      const prevHover = prop.hoverAmount;
      const prevPress = prop.pressAmount;
      const prevSpring = prop.spring.value;
      const targetHover = focusedEntryId || reducedMotion ? 0 : prop.hovered ? 1 : 0;
      const targetPress = focusedEntryId || reducedMotion ? 0 : prop.pressed ? 1 : 0;

      if (snap || reducedMotion) {
        prop.hoverAmount = targetHover;
        prop.pressAmount = targetPress;
        prop.spring.value = 0;
        prop.spring.velocity = 0;
      } else {
        prop.hoverAmount = THREE.MathUtils.damp(prop.hoverAmount, targetHover, 14, dt);
        prop.pressAmount = THREE.MathUtils.damp(prop.pressAmount, targetPress, 26, dt);

        const springActive = stepSpring(prop.spring, dt);
        if (
          springActive ||
          Math.abs(prop.hoverAmount - targetHover) > SETTLE_EPSILON ||
          Math.abs(prop.pressAmount - targetPress) > SETTLE_EPSILON
        ) {
          needsMoreFrames = true;
        } else {
          prop.hoverAmount = targetHover;
          prop.pressAmount = targetPress;
        }
      }
      if (
        (activeTheme !== 'night' || prop.kind !== 'shelf') &&
        (Math.abs(prop.hoverAmount - prevHover) > 0.0001 ||
          Math.abs(prop.pressAmount - prevPress) > 0.0001 ||
          Math.abs(prop.spring.value - prevSpring) > 0.0001)
      ) {
        anyShadowCasterMoved = true;
      }
      applyPlaceholderTransforms(prop);
    }

    // Refresh shadow map only when lighting changes or an actual shadow-casting prop moves;
    // never skip while a caster moves, preventing stale self-shadows during transitions.
    if (anyShadowCasterMoved) {
      shadowDirty = true;
    }
    if (shadowDirty) {
      renderer.shadowMap.needsUpdate = true;
      shadowDirty = false;
    }

    renderer.render(built.scene, camera);
    renderedFrames += 1;

    if (
      !focusedEntryId &&
      (overlayBoxesDirty ||
        lastSyncCamPos.distanceToSquared(currentCamPos) > 1e-10 ||
        lastSyncCamTarget.distanceToSquared(currentCamTarget) > 1e-10)
    ) {
      syncOverlayBoxes();
      lastSyncCamPos.copy(currentCamPos);
      lastSyncCamTarget.copy(currentCamTarget);
      overlayBoxesDirty = false;
    }

    return needsMoreFrames;
  };

  const stopLoop = (): void => {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    lastFrameTime = 0;
    stage.dataset.renderState = 'idle';
    stage.dataset.renderCount = String(renderedFrames);
  };

  const scheduleFrame = (): void => {
    if (disposed || paused || contextLost || rafId !== null) {
      return;
    }
    stage.dataset.renderState = 'active';
    lastFrameTime = 0;
    const tick = (now: number): void => {
      rafId = null;
      if (disposed || paused || contextLost) {
        lastFrameTime = 0;
        stage.dataset.renderState = 'idle';
        stage.dataset.renderCount = String(renderedFrames);
        return;
      }
      const dt =
        lastFrameTime === 0
          ? 1 / 60
          : Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
      lastFrameTime = now;
      const keepGoing = stepAndRender(dt, reducedMotion);
      if (keepGoing) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        lastFrameTime = 0;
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

  const applyPlayroomTheme = (next: ThemeMode): void => {
    activeTheme = next;
    themeToggle.sync(next);
    built.applyTheme(next);
    markShadowDirty();
    if (!disposed && !paused && !contextLost) {
      renderImmediate(false);
    }
  };

  onContextLostHandler = () => {
    clearClockTimer();
    stopLoop();
    resetAllInteractiveStates();
    resolvePendingFocus();
  };

  onContextRestoredHandler = () => {
    if (disposed) {
      return;
    }
    // Three.js restores shadowMap.needsUpdate = false on context restore, so mark dirty even while paused.
    markShadowDirty();
    if (!paused) {
      built.updateClock(new Date());
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(viewportWidth, viewportHeight, false);
      renderImmediate(true);
      scheduleNextClockTick();
    }
  };

  // Wire bidirectional interactions for both the transparent 3D hitbox and bottom gallery footer.
  const overlayCleanups: Array<() => void> = [];
  for (const binding of overlayBindings) {
    const { button, footerButton, entry } = binding;

    const bindInteractiveTarget = (
      target: HTMLButtonElement,
      kind: 'overlay' | 'footer',
    ): void => {
      let downX = 0;
      let downY = 0;
      let suppressNextClick = false;

      const setHovered = (v: boolean): void => {
        if (kind === 'overlay') binding.overlayHovered = v;
        else binding.footerHovered = v;
        syncFooterActiveAttr(binding);
      };
      const setFocused = (v: boolean): void => {
        if (kind === 'overlay') binding.overlayFocused = v;
        else binding.footerFocused = v;
        syncFooterActiveAttr(binding);
      };
      const setPressed = (v: boolean): void => {
        if (kind === 'overlay') binding.overlayPressed = v;
        else binding.footerPressed = v;
      };

      const onPointerEnter = (e: PointerEvent): void => {
        if (e.pointerType === 'mouse') {
          setHovered(true);
          scheduleFrame();
        }
      };
      const onPointerLeave = (): void => {
        setHovered(false);
        setPressed(false);
        scheduleFrame();
      };
      const onPointerDown = (e: PointerEvent): void => {
        if (e.pointerType === 'mouse' && e.button !== 0) {
          return;
        }
        downX = e.clientX;
        downY = e.clientY;
        suppressNextClick = false;
        setPressed(true);
        scheduleFrame();
      };
      const onPointerUp = (e: PointerEvent): void => {
        if (e.pointerType === 'mouse' && e.button !== 0) {
          return;
        }
        const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
        if (moved > TAP_DRAG_THRESHOLD_PX) {
          suppressNextClick = true;
        }
        setPressed(false);
        scheduleFrame();
      };
      const onPointerCancel = (): void => {
        setPressed(false);
        scheduleFrame();
      };
      const onFocus = (): void => {
        let focusVisible = false;
        try {
          focusVisible = target.matches(':focus-visible');
        } catch {
          focusVisible = false;
        }
        setFocused(focusVisible);
        if (focusVisible) {
          scheduleFrame();
        }
      };
      const onBlur = (): void => {
        setFocused(false);
        setPressed(false);
        scheduleFrame();
      };
      const onClick = (e: MouseEvent): void => {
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

      target.addEventListener('pointerenter', onPointerEnter);
      target.addEventListener('pointerleave', onPointerLeave);
      target.addEventListener('pointerdown', onPointerDown);
      target.addEventListener('pointerup', onPointerUp);
      target.addEventListener('pointercancel', onPointerCancel);
      target.addEventListener('focus', onFocus);
      target.addEventListener('blur', onBlur);
      target.addEventListener('click', onClick);

      overlayCleanups.push(() => {
        target.removeEventListener('pointerenter', onPointerEnter);
        target.removeEventListener('pointerleave', onPointerLeave);
        target.removeEventListener('pointerdown', onPointerDown);
        target.removeEventListener('pointerup', onPointerUp);
        target.removeEventListener('pointercancel', onPointerCancel);
        target.removeEventListener('focus', onFocus);
        target.removeEventListener('blur', onBlur);
        target.removeEventListener('click', onClick);
      });
    };

    bindInteractiveTarget(button, 'overlay');
    bindInteractiveTarget(footerButton, 'footer');
  }

  // Raycast helper for canvas picking (hover cursor, prop press/release, backup entry hit).
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const allPickables: THREE.Object3D[] = [];
  const placeholderPickables: THREE.Object3D[] = [];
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
      placeholderPickables.push(mesh);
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
    const rect = getStageRect();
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

  const pickPlaceholderAtClientPoint = (
    clientX: number,
    clientY: number,
  ): PlayroomPlaceholderRig | null => {
    const rect = getStageRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return null;
    }
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(placeholderPickables, false);
    const first = hits[0];
    return first ? (pickToPlaceholder.get(first.object) ?? null) : null;
  };

  let activeDragPointerId: number | null = null;
  let canvasDownX = 0;
  let canvasDownY = 0;
  let canvasDownHit: ReturnType<typeof pickAtClientPoint> = null;
  let hoveredPlaceholder: PlayroomPlaceholderRig | null = null;

  const clearCanvasDownHit = (): void => {
    if (canvasDownHit?.kind === 'entry') {
      canvasDownHit.binding.overlayPressed = false;
    } else if (canvasDownHit?.kind === 'placeholder') {
      canvasDownHit.rig.pressed = false;
    }
    canvasDownHit = null;
  };

  const resetAllInteractiveStates = (): void => {
    activeDragPointerId = null;
    pendingHoverDirty = false;
    pendingHoverOnCanvas = false;
    clearCanvasDownHit();
    hoveredPlaceholder = null;
    renderer.domElement.style.cursor = 'default';
    for (const binding of overlayBindings) {
      binding.overlayHovered = false;
      binding.overlayFocused = false;
      binding.overlayPressed = false;
      binding.footerHovered = false;
      binding.footerFocused = false;
      binding.footerPressed = false;
      syncFooterActiveAttr(binding);
    }
    for (const prop of built.placeholders) {
      prop.hovered = false;
      prop.pressed = false;
    }
  };

  const applyHoveredPlaceholder = (next: PlayroomPlaceholderRig | null): boolean => {
    if (hoveredPlaceholder === next) {
      return false;
    }
    if (hoveredPlaceholder) {
      hoveredPlaceholder.hovered = false;
    }
    hoveredPlaceholder = next;
    if (hoveredPlaceholder) {
      hoveredPlaceholder.hovered = true;
    }
    renderer.domElement.style.cursor = next ? 'pointer' : 'default';
    return true;
  };

  flushHoverPick = () => {
    if (pendingHoverOnCanvas && !focusedEntryId && !activeTransition && activeDragPointerId === null) {
      applyHoveredPlaceholder(
        pickPlaceholderAtClientPoint(pendingHoverClientX, pendingHoverClientY),
      );
    } else {
      applyHoveredPlaceholder(null);
    }
  };

  const setHoveredPlaceholder = (next: PlayroomPlaceholderRig | null): void => {
    if (applyHoveredPlaceholder(next)) {
      scheduleFrame();
    }
  };

  const updateTiltFromClientPoint = (clientX: number, clientY: number): void => {
    if (reducedMotion || focusedEntryId || activeTransition) {
      return;
    }
    const rect = getStageRect();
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
      if (reducedMotion) {
        if (!focusedEntryId && !activeTransition && activeDragPointerId === null) {
          applyHoveredPlaceholder(
            e.target === renderer.domElement
              ? pickPlaceholderAtClientPoint(e.clientX, e.clientY)
              : null,
          );
        }
        return;
      }
      updateTiltFromClientPoint(e.clientX, e.clientY);
      pendingHoverClientX = e.clientX;
      pendingHoverClientY = e.clientY;
      pendingHoverOnCanvas = !focusedEntryId && e.target === renderer.domElement;
      pendingHoverDirty = true;
      scheduleFrame();
    } else if (activeDragPointerId === e.pointerId && !reducedMotion) {
      const dx = (e.clientX - canvasDownX) / Math.max(120, viewportWidth * 0.45);
      const dy = (e.clientY - canvasDownY) / Math.max(120, viewportHeight * 0.45);
      targetTiltX = THREE.MathUtils.clamp(-dx, -1, 1);
      targetTiltY = THREE.MathUtils.clamp(-dy, -1, 1);
      scheduleFrame();
    }
  };

  const onStagePointerLeave = (): void => {
    pendingHoverDirty = false;
    pendingHoverOnCanvas = false;
    setHoveredPlaceholder(null);
    if (targetTiltX !== 0 || targetTiltY !== 0) {
      targetTiltX = 0;
      targetTiltY = 0;
      scheduleFrame();
    }
  };

  const onCanvasPointerDown = (e: PointerEvent): void => {
    if (focusedEntryId || activeDragPointerId !== null || (e.pointerType === 'mouse' && e.button !== 0)) {
      return;
    }
    clearCanvasDownHit();
    activeDragPointerId = e.pointerId;
    canvasDownX = e.clientX;
    canvasDownY = e.clientY;
    try {
      renderer.domElement.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic PointerEvents without active capture state.
    }
    canvasDownHit = pickAtClientPoint(e.clientX, e.clientY);
    if (canvasDownHit?.kind === 'entry') {
      canvasDownHit.binding.overlayPressed = true;
      scheduleFrame();
    } else if (canvasDownHit?.kind === 'placeholder') {
      canvasDownHit.rig.pressed = true;
      scheduleFrame();
    }
  };

  const onCanvasPointerUp = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) {
      return;
    }
    try {
      if (renderer.domElement.hasPointerCapture(e.pointerId)) {
        renderer.domElement.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore if capture was already released.
    }
    if (activeDragPointerId !== null && activeDragPointerId !== e.pointerId) {
      return;
    }
    if (activeDragPointerId === e.pointerId) {
      activeDragPointerId = null;
      if (e.pointerType !== 'mouse') {
        targetTiltX = 0;
        targetTiltY = 0;
        scheduleFrame();
      }
    }
    const downHit = canvasDownHit;
    clearCanvasDownHit();
    if (downHit) {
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
    } else if (downHit.kind === 'placeholder') {
      if (!reducedMotion) {
        // Launch smooth critically-damped release velocity from the pressed detent.
        downHit.rig.spring.velocity = downHit.rig.kind === 'lamp' ? -5.8 : 6.4;
        scheduleFrame();
      }
      if (downHit.rig.action === 'toggle-theme') {
        toggleTheme();
      }
    }
  };

  const onCanvasPointerCancel = (e: PointerEvent): void => {
    if (activeDragPointerId !== null && e.pointerId !== activeDragPointerId) {
      return;
    }
    try {
      if (renderer.domElement.hasPointerCapture(e.pointerId)) {
        renderer.domElement.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore if capture was already released.
    }
    activeDragPointerId = null;
    clearCanvasDownHit();
    setHoveredPlaceholder(null);
    targetTiltX = 0;
    targetTiltY = 0;
    scheduleFrame();
  };

  const onCanvasLostPointerCapture = (e: PointerEvent): void => {
    if (activeDragPointerId !== e.pointerId) {
      return;
    }
    activeDragPointerId = null;
    clearCanvasDownHit();
    if (e.pointerType !== 'mouse') {
      targetTiltX = 0;
      targetTiltY = 0;
    }
    scheduleFrame();
  };

  stage.addEventListener('pointermove', onStagePointerMove);
  stage.addEventListener('pointerleave', onStagePointerLeave);
  renderer.domElement.addEventListener('pointerdown', onCanvasPointerDown);
  renderer.domElement.addEventListener('pointerup', onCanvasPointerUp);
  renderer.domElement.addEventListener('pointercancel', onCanvasPointerCancel);
  renderer.domElement.addEventListener('lostpointercapture', onCanvasLostPointerCapture);

  const handleResize = (): void => {
    if (disposed || !stage.isConnected) {
      return;
    }
    const nextW = stage.clientWidth;
    const nextH = stage.clientHeight;
    if (nextW <= 0 || nextH <= 0) {
      return;
    }
    refreshStageRect();
    if (nextW === viewportWidth && nextH === viewportHeight) {
      return;
    }
    viewportWidth = nextW;
    viewportHeight = nextH;
    overlayBoxesDirty = true;
    restingPose = computeRestingCameraPose(viewportWidth, viewportHeight);
    camera.fov = restingPose.fov;
    camera.aspect = viewportWidth / viewportHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(viewportWidth, viewportHeight, false);
    if (activeTransition) {
      if (focusedEntryId) {
        const rig = built.entries.get(focusedEntryId);
        if (rig) {
          const nextFocusPose = computeFocusCameraPose(
            rig.focusTarget,
            rig.focusCameraOffset,
            viewportWidth,
            viewportHeight,
          );
          activeTransition.toPos.copy(nextFocusPose.position);
          activeTransition.toTarget.copy(nextFocusPose.target);
        }
      } else {
        activeTransition.toPos.copy(restingPose.position);
        activeTransition.toTarget.copy(restingPose.target);
      }
      if (!paused && !contextLost) {
        scheduleFrame();
      }
      return;
    }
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

  const unsubscribeTheme = subscribeTheme((nextTheme) => {
    if (nextTheme !== activeTheme) {
      applyPlayroomTheme(nextTheme);
    }
  });

  const clearClockTimer = (): void => {
    if (clockTimerId !== null) {
      window.clearTimeout(clockTimerId);
      clockTimerId = null;
    }
  };

  const scheduleNextClockTick = (): void => {
    clearClockTimer();
    if (disposed || paused || contextLost || document.visibilityState !== 'visible') {
      return;
    }
    const now = new Date();
    const msUntilNextMinute =
      (60 - now.getSeconds()) * 1000 - now.getMilliseconds() + 60;
    clockTimerId = window.setTimeout(() => {
      clockTimerId = null;
      if (disposed || paused || contextLost || document.visibilityState !== 'visible') {
        return;
      }
      built.updateClock(new Date());
      renderImmediate(false);
      scheduleNextClockTick();
    }, Math.max(250, msUntilNextMinute));
  };

  const onVisibilityChange = (): void => {
    if (document.visibilityState === 'visible' && !disposed && !paused && !contextLost) {
      built.updateClock(new Date());
      renderImmediate(false);
      scheduleNextClockTick();
    } else if (document.visibilityState !== 'visible') {
      clearClockTimer();
    }
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  if (acquired.isContextLost()) {
    contextLost = true;
    showFallback('context-lost');
  } else {
    built.updateClock(new Date());
    renderImmediate(true);
    scheduleNextClockTick();
  }

  const disposeSession = (releaseRenderer: boolean): void => {
    if (disposed) {
      return;
    }
    disposed = true;
    paused = true;
    clearClockTimer();
    document.removeEventListener('visibilitychange', onVisibilityChange);
    stopLoop();
    resolvePendingFocus();
    unsubscribeMotion();
    unsubscribeTheme();
    resizeObserver?.disconnect();
    window.removeEventListener('resize', handleResize);
    stage.removeEventListener('pointermove', onStagePointerMove);
    stage.removeEventListener('pointerleave', onStagePointerLeave);
    renderer.domElement.removeEventListener('pointerdown', onCanvasPointerDown);
    renderer.domElement.removeEventListener('pointerup', onCanvasPointerUp);
    renderer.domElement.removeEventListener('pointercancel', onCanvasPointerCancel);
    renderer.domElement.removeEventListener('lostpointercapture', onCanvasLostPointerCapture);
    renderer.domElement.style.cursor = 'default';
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
      clearClockTimer();
      activeTransition = null;
      stopLoop();
      resolvePendingFocus();
    },
    resume() {
      if (disposed) {
        return;
      }
      paused = false;
      resolvePendingFocus();
      built.updateClock(new Date());
      const wasFocused = focusedEntryId !== null;
      focusedEntryId = null;
      overlayBoxesDirty = true;
      targetTiltX = 0;
      targetTiltY = 0;
      currentTiltX = 0;
      currentTiltY = 0;
      resetAllInteractiveStates();
      refreshStageRect();
      handleResize();
      if (contextLost) {
        setOverlayVisible(false);
        return;
      }
      scheduleNextClockTick();
      if (wasFocused && !reducedMotion) {
        // Hold overlay tag briefly while pulling back, then reveal softly as book settles.
        setOverlayVisible(false);
        activeTransition = {
          fromPos: currentCamPos.clone(),
          fromTarget: currentCamTarget.clone(),
          toPos: restingPose.position.clone(),
          toTarget: restingPose.target.clone(),
          durationSec: RETURN_GLIDE_DURATION_SEC,
          handoffProgress: 1,
          revealOverlayProgress: RETURN_OVERLAY_REVEAL_PROGRESS,
          elapsedSec: 0,
          handoffFired: true,
          overlayRevealed: false,
        };
        scheduleFrame();
      } else {
        activeTransition = null;
        setOverlayVisible(true);
        renderImmediate(true);
      }
    },
    focusOn(entryId: string): Promise<void> {
      if (disposed || paused || contextLost) {
        return Promise.resolve();
      }
      const rig = built.entries.get(entryId);
      if (!rig) {
        return Promise.resolve();
      }
      focusedEntryId = entryId;
      setOverlayVisible(false);
      resetAllInteractiveStates();

      const focusPose = computeFocusCameraPose(
        rig.focusTarget,
        rig.focusCameraOffset,
        viewportWidth,
        viewportHeight,
      );

      if (reducedMotion) {
        activeTransition = null;
        currentCamPos.copy(focusPose.position);
        currentCamTarget.copy(focusPose.target);
        renderImmediate(true);
        return Promise.resolve();
      }

      activeTransition = {
        fromPos: currentCamPos.clone(),
        fromTarget: currentCamTarget.clone(),
        toPos: focusPose.position.clone(),
        toTarget: focusPose.target.clone(),
        durationSec: FOCUS_GLIDE_DURATION_SEC,
        handoffProgress: FOCUS_HANDOFF_PROGRESS,
        revealOverlayProgress: null,
        elapsedSec: 0,
        handoffFired: false,
        overlayRevealed: false,
      };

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
    setTheme(nextTheme: ThemeMode) {
      setTheme(nextTheme);
      if (nextTheme !== activeTheme) {
        applyPlayroomTheme(nextTheme);
      }
    },
    dispose() {
      disposeSession(true);
    },
  };
}
