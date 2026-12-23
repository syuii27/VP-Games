import * as THREE from 'three';

export interface RendererLeaseCallbacks {
  readonly onContextLost: () => void;
  readonly onContextRestored: () => void;
  readonly onRevoked?: () => void;
}

export interface AcquiredRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly isContextLost: () => boolean;
}

// Module-level singleton keeps WebGL context count at 1 across React StrictMode
// double mounts and home <-> game view transitions.
let sharedRenderer: THREE.WebGLRenderer | null = null;
let webglUnavailable = false;
let activeCallbacks: RendererLeaseCallbacks | null = null;
let contextListenersBound = false;

function handleContextLost(event: Event): void {
  event.preventDefault();
  activeCallbacks?.onContextLost();
}

function handleContextRestored(): void {
  activeCallbacks?.onContextRestored();
}

function bindContextListeners(canvas: HTMLCanvasElement): void {
  if (contextListenersBound) {
    return;
  }
  canvas.addEventListener('webglcontextlost', handleContextLost, false);
  canvas.addEventListener('webglcontextrestored', handleContextRestored, false);
  contextListenersBound = true;
}

export function isWebGLAvailable(): boolean {
  if (webglUnavailable) {
    return false;
  }
  if (typeof document === 'undefined') {
    return false;
  }
  if (sharedRenderer) {
    return true;
  }
  try {
    const probe = document.createElement('canvas');
    const gl =
      probe.getContext('webgl2') ??
      probe.getContext('webgl') ??
      probe.getContext('experimental-webgl');
    if (gl && 'getExtension' in gl) {
      const loseContext = (gl as WebGLRenderingContext).getExtension('WEBGL_lose_context');
      loseContext?.loseContext();
    }
    return gl !== null;
  } catch {
    return false;
  }
}

export function acquirePlayroomRenderer(
  callbacks: RendererLeaseCallbacks,
): AcquiredRenderer | null {
  if (webglUnavailable || typeof window === 'undefined') {
    return null;
  }

  if (!sharedRenderer) {
    try {
      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'default',
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.NeutralToneMapping;
      renderer.toneMappingExposure = 1.06;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = true;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.touchAction = 'none';
      bindContextListeners(renderer.domElement);
      sharedRenderer = renderer;
    } catch {
      webglUnavailable = true;
      return null;
    }
  }

  if (activeCallbacks && activeCallbacks !== callbacks) {
    activeCallbacks.onRevoked?.();
  }
  activeCallbacks = callbacks;
  sharedRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  const rendererRef = sharedRenderer;
  return {
    renderer: rendererRef,
    isContextLost: () => {
      try {
        return rendererRef.getContext().isContextLost();
      } catch {
        return true;
      }
    },
  };
}

export function releasePlayroomRenderer(callbacks: RendererLeaseCallbacks): void {
  if (activeCallbacks === callbacks) {
    activeCallbacks = null;
  }
  if (sharedRenderer && sharedRenderer.domElement.parentElement) {
    sharedRenderer.domElement.parentElement.removeChild(sharedRenderer.domElement);
  }
}
