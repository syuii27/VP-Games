import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { LIGHT_PRESETS, type ThemeMode } from '../styles/tokens';
import { createPlayroomMaterials, type PlayroomMaterials } from './materials';

export interface PlayroomEntryRig {
  readonly entryId: string;
  readonly root: THREE.Group;
  readonly liftGroup: THREE.Group;
  readonly leftPageGroup: THREE.Group;
  readonly rightPageGroup: THREE.Group;
  readonly ribbonMesh: THREE.Mesh;
  readonly contactShadow: THREE.Mesh;
  readonly pickTargets: readonly THREE.Object3D[];
  /** Fixed local-space resting bounding corners prevent AABB wobble during hover lift. */
  readonly localBoundsCorners: readonly THREE.Vector3[];
  readonly focusTarget: THREE.Vector3;
  readonly focusCameraOffset: THREE.Vector3;
  readonly baseShadowScaleX: number;
  readonly baseShadowScaleZ: number;
  baseShadowOpacity: number;
  hoverAmount: number;
  pressAmount: number;
}

export interface SpringState {
  value: number;
  velocity: number;
}

export interface LampPropRig {
  readonly kind: 'lamp';
  readonly id: 'desk-lamp';
  readonly action: 'toggle-theme';
  readonly upperGroup: THREE.Group;
  readonly headGroup: THREE.Group;
  readonly restHeadRotZ: number;
  readonly restHeadRotX: number;
  readonly pickTargets: readonly THREE.Object3D[];
  hovered: boolean;
  pressed: boolean;
  hoverAmount: number;
  pressAmount: number;
  readonly spring: SpringState;
}

export interface PlantLeafJoint {
  readonly mesh: THREE.Mesh;
  readonly restTiltX: number;
  readonly phaseBias: number;
}

export interface PlantPropRig {
  readonly kind: 'plant';
  readonly id: 'potted-plant';
  readonly action: 'playful';
  readonly scaleGroup: THREE.Group;
  readonly foliageGroup: THREE.Group;
  readonly leaves: readonly PlantLeafJoint[];
  readonly pickTargets: readonly THREE.Object3D[];
  hovered: boolean;
  pressed: boolean;
  hoverAmount: number;
  pressAmount: number;
  readonly spring: SpringState;
}

export interface ShelfPropRig {
  readonly kind: 'shelf';
  readonly id: 'shelf-trinkets';
  readonly action: 'playful';
  readonly tallBookPivot: THREE.Group;
  readonly leanBookPivot: THREE.Group;
  readonly clockPivot: THREE.Group;
  readonly clockHourPivot: THREE.Group;
  readonly clockMinutePivot: THREE.Group;
  readonly restLeanRotZ: number;
  readonly pickTargets: readonly THREE.Object3D[];
  hovered: boolean;
  pressed: boolean;
  hoverAmount: number;
  pressAmount: number;
  readonly spring: SpringState;
}

export type PlayroomPlaceholderRig = LampPropRig | PlantPropRig | ShelfPropRig;

export interface BuiltPlayroomScene {
  readonly scene: THREE.Scene;
  readonly entries: ReadonlyMap<string, PlayroomEntryRig>;
  readonly placeholders: readonly PlayroomPlaceholderRig[];
  applyTheme(theme: ThemeMode): void;
  updateClock(now: Date): void;
  dispose(): void;
}

/**
 * Computes clockwise Z-rotation angles (in radians) for analog hour and minute hands
 * pointing along local +Y in Three.js right-handed space for the given local Date.
 */
export function computeClockHandAngles(now: Date): {
  readonly hourRad: number;
  readonly minuteRad: number;
} {
  const minutes = now.getMinutes() + now.getSeconds() / 60;
  const hours = (now.getHours() % 12) + minutes / 60;
  return {
    hourRad: -(hours / 12) * Math.PI * 2,
    minuteRad: -(minutes / 60) * Math.PI * 2,
  };
}

class GeometryTracker {
  private readonly items: THREE.BufferGeometry[] = [];

  track<T extends THREE.BufferGeometry>(geometry: T): T {
    this.items.push(geometry);
    return geometry;
  }

  dispose(): void {
    for (const geometry of this.items) {
      geometry.dispose();
    }
    this.items.length = 0;
  }
}

function enableShadows(object: THREE.Object3D, cast = true, receive = true): void {
  object.traverse((node) => {
    if (node instanceof THREE.Mesh) {
      node.castShadow = cast;
      node.receiveShadow = receive;
    }
  });
}

function createCloudSilhouetteShape(width: number, height: number): THREE.Shape {
  const hw = width / 2;
  const r = height * 0.45;
  const shape = new THREE.Shape();
  // Flat rounded base with two soft overlapping domes merged into a single clean contour.
  shape.moveTo(-hw + r, 0);
  shape.lineTo(hw - r, 0);
  shape.absarc(hw - r, r, r, -Math.PI / 2, Math.PI / 2, false);
  shape.quadraticCurveTo(hw * 0.25, height * 1.15, -hw * 0.04, height * 1.28);
  shape.quadraticCurveTo(-hw * 0.48, height * 1.32, -hw + r * 1.1, height * 0.88);
  shape.absarc(-hw + r, r, r, Math.PI / 2, (Math.PI * 3) / 2, false);
  shape.closePath();
  return shape;
}

function createCrescentMoonShape(
  outerRadius: number,
  innerRadius: number,
  offsetX: number,
  offsetY: number,
): THREE.Shape {
  // Compute exact circle-circle intersections for a crisp matte crescent silhouette.
  const d = Math.hypot(offsetX, offsetY);
  const phi = Math.atan2(offsetY, offsetX);
  const cosAlpha = THREE.MathUtils.clamp(
    (outerRadius * outerRadius + d * d - innerRadius * innerRadius) / (2 * outerRadius * d),
    -1,
    1,
  );
  const alpha = Math.acos(cosAlpha);

  const a1 = phi + alpha;
  const a2 = phi - alpha;
  const p1x = outerRadius * Math.cos(a1);
  const p1y = outerRadius * Math.sin(a1);
  const p2x = outerRadius * Math.cos(a2);
  const p2y = outerRadius * Math.sin(a2);

  const b1 = Math.atan2(p1y - offsetY, p1x - offsetX);
  const b2 = Math.atan2(p2y - offsetY, p2x - offsetX);

  const shape = new THREE.Shape();
  shape.moveTo(p1x, p1y);
  // Outer arc wraps around the lit left/lower crescent belly from p1 to p2 (CCW).
  shape.absarc(0, 0, outerRadius, a1, a2 + Math.PI * 2, false);
  // Inner arc returns along the cutout circle from p2 back to p1 (CW).
  shape.absarc(offsetX, offsetY, innerRadius, b2, b1, true);
  shape.closePath();
  return shape;
}

function buildWallAndArchedWindow(
  scene: THREE.Scene,
  materials: PlayroomMaterials,
  geos: GeometryTracker,
  initialTheme: ThemeMode,
): { dayGroup: THREE.Group; nightGroup: THREE.Group } {
  const wallGroup = new THREE.Group();
  wallGroup.name = 'architecture-wall';

  const wallWidth = 28;
  const wallBottom = 0;
  const wallTop = 12.0;
  const wallDepth = 0.56;
  const wallFrontZ = -2.2;

  const winCenterX = -0.68;
  const winWidth = 1.94;
  const winHalfW = winWidth / 2;
  const winSillY = 1.1;
  const winSpringY = 2.4;
  const archRadius = winHalfW;

  const wallShape = new THREE.Shape();
  wallShape.moveTo(-wallWidth / 2, wallBottom);
  wallShape.lineTo(wallWidth / 2, wallBottom);
  wallShape.lineTo(wallWidth / 2, wallTop);
  wallShape.lineTo(-wallWidth / 2, wallTop);
  wallShape.closePath();

  const archHole = new THREE.Path();
  archHole.moveTo(winCenterX - winHalfW, winSillY);
  archHole.lineTo(winCenterX + winHalfW, winSillY);
  archHole.lineTo(winCenterX + winHalfW, winSpringY);
  archHole.absarc(winCenterX, winSpringY, archRadius, 0, Math.PI, false);
  archHole.lineTo(winCenterX - winHalfW, winSillY);
  wallShape.holes.push(archHole);

  const wallGeo = geos.track(
    new THREE.ExtrudeGeometry(wallShape, {
      depth: wallDepth,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.035,
      bevelSegments: 2,
      curveSegments: 20,
    }),
  );
  const wallMesh = new THREE.Mesh(wallGeo, materials.wall);
  wallMesh.position.z = wallFrontZ - wallDepth;
  wallMesh.castShadow = true;
  wallMesh.receiveShadow = true;
  wallGroup.add(wallMesh);

  // Separate lower wall below desk height (y <= 0) keeps the same matte lighting as the
  // upper wall while preventing tabletop props from casting ghost shadows through the desk slab.
  const lowerWallGeo = geos.track(new THREE.PlaneGeometry(wallWidth, 12));
  const lowerWallMesh = new THREE.Mesh(lowerWallGeo, materials.wall);
  lowerWallMesh.position.set(0, -6, wallFrontZ + 0.035);
  lowerWallMesh.castShadow = false;
  lowerWallMesh.receiveShadow = false;
  wallGroup.add(lowerWallMesh);

  // Subtle ambient shadow fade along the lower wall right where the sightline clears the
  // cantilevered desk overhang (~y = -2.9..-4.1 on both mobile and desktop), fading cleanly
  // back to unshaded wall above the bottom gallery footer.
  const lowerWallAoGeo = geos.track(new THREE.PlaneGeometry(wallWidth, 1.3));
  const lowerWallAo = new THREE.Mesh(lowerWallAoGeo, materials.aoStrip);
  lowerWallAo.position.set(0, -3.5, wallFrontZ + 0.041);
  wallGroup.add(lowerWallAo);

  // Clean recessed arched window perimeter frame with no interior crossbars,
  // leaving the sky, day clouds, and night moon completely unobstructed.
  const frameZ = wallFrontZ - wallDepth + 0.14;
  const archFrameOuter = new THREE.Shape();
  archFrameOuter.moveTo(-winHalfW, 0);
  archFrameOuter.lineTo(winHalfW, 0);
  archFrameOuter.lineTo(winHalfW, winSpringY - winSillY);
  archFrameOuter.absarc(0, winSpringY - winSillY, archRadius, 0, Math.PI, false);
  archFrameOuter.closePath();

  const frameInset = 0.068;
  const archFrameInner = new THREE.Path();
  archFrameInner.moveTo(-winHalfW + frameInset, frameInset);
  archFrameInner.lineTo(winHalfW - frameInset, frameInset);
  archFrameInner.lineTo(winHalfW - frameInset, winSpringY - winSillY);
  archFrameInner.absarc(0, winSpringY - winSillY, archRadius - frameInset, 0, Math.PI, false);
  archFrameInner.closePath();
  archFrameOuter.holes.push(archFrameInner);

  const archFrameGeo = geos.track(
    new THREE.ExtrudeGeometry(archFrameOuter, {
      depth: 0.085,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2,
      curveSegments: 20,
    }),
  );
  const archFrameMesh = new THREE.Mesh(archFrameGeo, materials.windowFrame);
  archFrameMesh.position.set(winCenterX, winSillY, frameZ - 0.04);
  archFrameMesh.castShadow = true;
  archFrameMesh.receiveShadow = true;
  wallGroup.add(archFrameMesh);

  const sillGeo = geos.track(
    new RoundedBoxGeometry(winWidth + 0.32, 0.11, wallDepth + 0.24, 3, 0.025),
  );
  const sillMesh = new THREE.Mesh(sillGeo, materials.desk);
  sillMesh.position.set(winCenterX, winSillY - 0.045, wallFrontZ - wallDepth / 2 + 0.08);
  sillMesh.castShadow = true;
  sillMesh.receiveShadow = true;
  wallGroup.add(sillMesh);

  const sillAoGeo = geos.track(new THREE.PlaneGeometry(winWidth + 0.24, 0.22));
  const sillAo = new THREE.Mesh(sillAoGeo, materials.aoStrip);
  sillAo.position.set(winCenterX, winSillY - 0.21, wallFrontZ + 0.041);
  wallGroup.add(sillAo);

  const skyGeo = geos.track(new THREE.PlaneGeometry(5.6, 5.6));
  const skyMesh = new THREE.Mesh(skyGeo, materials.sky);
  skyMesh.position.set(winCenterX, winSillY + 1.85, wallFrontZ - wallDepth - 0.72);
  wallGroup.add(skyMesh);

  // Day sky: two single-silhouette matte clouds (zero alpha-overlap seams) inside the open arch.
  const dayGroup = new THREE.Group();
  const skyZ = wallFrontZ - wallDepth - 0.5;

  const cloudAGeo = geos.track(new THREE.ShapeGeometry(createCloudSilhouetteShape(0.84, 0.23), 24));
  const cloudA = new THREE.Mesh(cloudAGeo, materials.skyCloud);
  cloudA.position.set(winCenterX - 0.22, winSpringY + 0.14, skyZ);
  dayGroup.add(cloudA);

  const cloudBGeo = geos.track(new THREE.ShapeGeometry(createCloudSilhouetteShape(0.64, 0.18), 24));
  const cloudB = new THREE.Mesh(cloudBGeo, materials.skyCloud);
  cloudB.position.set(winCenterX + 0.3, winSpringY - 0.46, skyZ + 0.02);
  dayGroup.add(cloudB);

  dayGroup.visible = initialTheme === 'day';
  wallGroup.add(dayGroup);

  // Night crescent moon and subtle distant stars framed cleanly inside the unobstructed arch.
  const nightGroup = new THREE.Group();
  const moonShape = createCrescentMoonShape(0.24, 0.205, 0.12, 0.085);
  const moonGeo = geos.track(new THREE.ShapeGeometry(moonShape, 30));
  const moonMesh = new THREE.Mesh(moonGeo, materials.skyMoon);
  moonMesh.position.set(winCenterX - 0.24, winSpringY + 0.24, wallFrontZ - wallDepth - 0.48);
  nightGroup.add(moonMesh);

  const starPositions: ReadonlyArray<readonly [number, number, number]> = [
    [winCenterX + 0.34, winSpringY + 0.34, 0.028],
    [winCenterX + 0.16, winSpringY + 0.04, 0.02],
    [winCenterX - 0.56, winSpringY - 0.3, 0.022],
    [winCenterX + 0.44, winSpringY - 0.44, 0.024],
    [winCenterX - 0.08, winSpringY - 0.54, 0.018],
  ];
  for (const [sx, sy, radius] of starPositions) {
    const starGeo = geos.track(new THREE.CircleGeometry(radius, 12));
    const starMesh = new THREE.Mesh(starGeo, materials.skyStar);
    starMesh.position.set(sx, sy, wallFrontZ - wallDepth - 0.5);
    nightGroup.add(starMesh);
  }
  nightGroup.visible = initialTheme === 'night';
  wallGroup.add(nightGroup);

  scene.add(wallGroup);
  return { dayGroup, nightGroup };
}

function buildDesk(
  scene: THREE.Scene,
  materials: PlayroomMaterials,
  geos: GeometryTracker,
): void {
  const deskGroup = new THREE.Group();
  deskGroup.name = 'architecture-desk';

  const deskWidth = 20;
  // Compact diorama desk depth leaves a comfortable oak margin in front of the notebook
  // while revealing the beveled front slab edge, tucked under-apron, and clean lower wall.
  const deskDepth = 4.1;
  const deskThickness = 0.22;
  // Slightly fuller 4-segment bullnose bevel lets warm night grazing light wrap smoothly
  // around the wooden front lip instead of dropping off at a harsh flat corner.
  const deskGeo = geos.track(
    new RoundedBoxGeometry(deskWidth, deskThickness, deskDepth, 4, 0.055),
  );
  const deskMesh = new THREE.Mesh(deskGeo, materials.desk);
  deskMesh.position.set(0, -deskThickness / 2, -2.2 + deskDepth / 2);
  deskMesh.receiveShadow = true;
  deskMesh.castShadow = false;
  deskGroup.add(deskMesh);

  const apronHeight = 0.16;
  const apronRecess = 0.12;
  const apronGeo = geos.track(
    new RoundedBoxGeometry(deskWidth, apronHeight, deskDepth - apronRecess, 2, 0.02),
  );
  const apronMesh = new THREE.Mesh(apronGeo, materials.deskBorder);
  apronMesh.position.set(
    0,
    -deskThickness - apronHeight / 2 + 0.015,
    -2.2 + (deskDepth - apronRecess) / 2,
  );
  deskGroup.add(apronMesh);

  const moldingGeo = geos.track(new RoundedBoxGeometry(deskWidth, 0.09, 0.08, 2, 0.02));
  const moldingMesh = new THREE.Mesh(moldingGeo, materials.slotRecessed);
  moldingMesh.position.set(0, 0.045, -2.16);
  moldingMesh.receiveShadow = true;
  deskGroup.add(moldingMesh);

  const deskAoGeo = geos.track(new THREE.PlaneGeometry(deskWidth, 0.36));
  const deskAo = new THREE.Mesh(deskAoGeo, materials.aoStrip);
  deskAo.rotation.x = -Math.PI / 2;
  deskAo.position.set(0, 0.002, -1.96);
  deskGroup.add(deskAo);

  scene.add(deskGroup);
}

function buildFloatingShelf(
  scene: THREE.Scene,
  materials: PlayroomMaterials,
  geos: GeometryTracker,
): ShelfPropRig {
  const shelfGroup = new THREE.Group();
  shelfGroup.name = 'placeholder-shelf';
  const shelfX = 1.12;
  const shelfY = 1.88;
  const shelfZ = -1.91;
  const shelfWidth = 1.38;
  const shelfDepth = 0.46;

  const plankGeo = geos.track(new RoundedBoxGeometry(shelfWidth, 0.1, shelfDepth, 3, 0.025));
  const plankMesh = new THREE.Mesh(plankGeo, materials.desk);
  plankMesh.position.set(shelfX, shelfY, shelfZ);
  plankMesh.castShadow = true;
  plankMesh.receiveShadow = true;
  shelfGroup.add(plankMesh);

  const bracketGeo = geos.track(new RoundedBoxGeometry(0.08, 0.18, 0.24, 2, 0.018));
  for (const offsetX of [-0.44, 0.44]) {
    const bracket = new THREE.Mesh(bracketGeo, materials.deskBorder);
    bracket.position.set(shelfX + offsetX, shelfY - 0.13, shelfZ - 0.08);
    bracket.castShadow = true;
    bracket.receiveShadow = true;
    shelfGroup.add(bracket);
  }

  const shelfAoGeo = geos.track(new THREE.PlaneGeometry(shelfWidth + 0.08, 0.24));
  const shelfAo = new THREE.Mesh(shelfAoGeo, materials.aoStrip);
  shelfAo.position.set(shelfX, shelfY - 0.17, -2.159);
  shelfGroup.add(shelfAo);

  const plankTopY = shelfY + 0.05;

  // Two upright books standing solidly on the left end of the shelf.
  const tallBookPivot = new THREE.Group();
  tallBookPivot.position.set(shelfX - 0.46, plankTopY, shelfZ + 0.02);
  const book1Geo = geos.track(new RoundedBoxGeometry(0.11, 0.48, 0.26, 2, 0.016));
  const book1 = new THREE.Mesh(book1Geo, materials.placeholderA);
  book1.position.y = 0.24;
  tallBookPivot.add(book1);

  const book2Geo = geos.track(new RoundedBoxGeometry(0.1, 0.43, 0.25, 2, 0.015));
  const book2 = new THREE.Mesh(book2Geo, materials.slotRecessed);
  book2.position.set(0.106, 0.215, 0.004);
  tallBookPivot.add(book2);
  enableShadows(tallBookPivot, true, true);
  shelfGroup.add(tallBookPivot);

  // Leaning book physically resting against the right side of book2:
  // positive Z rotation tilts the top LEFT toward book2, while the bottom-left
  // fulcrum sits flush on the oak shelf surface.
  const leanW = 0.1;
  const leanH = 0.4;
  const restLeanRotZ = 0.24;
  const book2RightEdgeX = shelfX - 0.46 + 0.106 + 0.05;
  const leanFulcrumX = book2RightEdgeX + leanH * Math.sin(restLeanRotZ);

  const leanBookPivot = new THREE.Group();
  leanBookPivot.position.set(leanFulcrumX, plankTopY, shelfZ + 0.025);
  leanBookPivot.rotation.z = restLeanRotZ;
  const bookLeanGeo = geos.track(new RoundedBoxGeometry(leanW, leanH, 0.24, 2, 0.015));
  const bookLean = new THREE.Mesh(bookLeanGeo, materials.placeholderB);
  bookLean.position.set(leanW / 2, leanH / 2, 0);
  leanBookPivot.add(bookLean);
  enableShadows(leanBookPivot, true, true);
  shelfGroup.add(leanBookPivot);

  // Recognizable miniature rounded matte desk clock on the right side of the shelf.
  const clockPivot = new THREE.Group();
  clockPivot.position.set(shelfX + 0.34, plankTopY, shelfZ + 0.04);

  const footGeo = geos.track(new THREE.CylinderGeometry(0.022, 0.026, 0.06, 12));
  const leftFoot = new THREE.Mesh(footGeo, materials.deskBorder);
  leftFoot.position.set(-0.1, 0.03, 0);
  leftFoot.rotation.z = 0.32;
  clockPivot.add(leftFoot);

  const rightFoot = new THREE.Mesh(footGeo, materials.deskBorder);
  rightFoot.position.set(0.1, 0.03, 0);
  rightFoot.rotation.z = -0.32;
  clockPivot.add(rightFoot);

  const clockBodyGeo = geos.track(new THREE.CylinderGeometry(0.175, 0.175, 0.11, 22));
  clockBodyGeo.rotateX(Math.PI / 2);
  const clockBody = new THREE.Mesh(clockBodyGeo, materials.placeholderA);
  clockBody.position.y = 0.21;
  clockPivot.add(clockBody);

  const clockBezelGeo = geos.track(new THREE.TorusGeometry(0.168, 0.02, 6, 20));
  const clockBezel = new THREE.Mesh(clockBezelGeo, materials.placeholderB);
  clockBezel.position.set(0, 0.21, 0.05);
  clockPivot.add(clockBezel);

  const clockFaceGeo = geos.track(new THREE.CircleGeometry(0.148, 20));
  const clockFace = new THREE.Mesh(clockFaceGeo, materials.boardSurface);
  clockFace.position.set(0, 0.21, 0.056);
  clockPivot.add(clockFace);

  // Live analog clock hands pivoted cleanly around dial center (0, 0.21) for local timezone time.
  const clockHourPivot = new THREE.Group();
  clockHourPivot.position.set(0, 0.21, 0.064);
  const hourHandGeo = geos.track(new THREE.BoxGeometry(0.018, 0.072, 0.01));
  const hourHand = new THREE.Mesh(hourHandGeo, materials.deskBorder);
  hourHand.position.y = 0.032;
  clockHourPivot.add(hourHand);
  clockPivot.add(clockHourPivot);

  const clockMinutePivot = new THREE.Group();
  clockMinutePivot.position.set(0, 0.21, 0.067);
  const minHandGeo = geos.track(new THREE.BoxGeometry(0.013, 0.104, 0.01));
  const minHand = new THREE.Mesh(minHandGeo, materials.deskBorder);
  minHand.position.y = 0.048;
  clockMinutePivot.add(minHand);
  clockPivot.add(clockMinutePivot);

  const pinGeo = geos.track(new THREE.CylinderGeometry(0.016, 0.016, 0.014, 10));
  pinGeo.rotateX(Math.PI / 2);
  const pin = new THREE.Mesh(pinGeo, materials.deskBorder);
  pin.position.set(0, 0.21, 0.07);
  clockPivot.add(pin);

  // 12 minimalist hour markers (cardinal ticks slightly larger for easy reading).
  const cardinalTickGeo = geos.track(new THREE.BoxGeometry(0.012, 0.024, 0.004));
  const minorPipGeo = geos.track(new THREE.CircleGeometry(0.007, 8));
  const dialMarks: THREE.Mesh[] = [];
  for (let h = 0; h < 12; h++) {
    const angle = (h / 12) * Math.PI * 2;
    const radius = 0.122;
    const x = Math.sin(angle) * radius;
    const y = Math.cos(angle) * radius;
    if (h % 3 === 0) {
      const tick = new THREE.Mesh(cardinalTickGeo, materials.slotBorder);
      tick.position.set(x, 0.21 + y, 0.06);
      tick.rotation.z = -angle;
      clockPivot.add(tick);
      dialMarks.push(tick);
    } else {
      const pip = new THREE.Mesh(minorPipGeo, materials.slotBorder);
      pip.position.set(x, 0.21 + y, 0.06);
      clockPivot.add(pip);
      dialMarks.push(pip);
    }
  }

  enableShadows(clockPivot, true, true);
  clockFace.castShadow = false;
  hourHand.castShadow = false;
  minHand.castShadow = false;
  pin.castShadow = false;
  for (const mark of dialMarks) {
    mark.castShadow = false;
  }
  shelfGroup.add(clockPivot);

  scene.add(shelfGroup);

  const pickTargets: THREE.Object3D[] = [book1, book2, bookLean, clockBody, clockBezel, clockFace];

  return {
    kind: 'shelf',
    id: 'shelf-trinkets',
    action: 'playful',
    tallBookPivot,
    leanBookPivot,
    clockPivot,
    clockHourPivot,
    clockMinutePivot,
    restLeanRotZ,
    pickTargets,
    hovered: false,
    pressed: false,
    hoverAmount: 0,
    pressAmount: 0,
    spring: { value: 0, velocity: 0 },
  };
}

function buildDeskLampPlaceholder(
  scene: THREE.Scene,
  materials: PlayroomMaterials,
  geos: GeometryTracker,
): LampPropRig {
  const lampRoot = new THREE.Group();
  lampRoot.name = 'placeholder-lamp';
  // Positioned back-right and oriented counter-clockwise (+0.74 rad) so its local -X axis
  // points directly forward-left toward the open notebook at (0.06, 0.08, 0.58).
  lampRoot.position.set(1.44, 0, -0.68);
  lampRoot.rotation.y = 0.74;

  const shadowGeo = geos.track(new THREE.PlaneGeometry(1.12, 1.12));
  const shadow = new THREE.Mesh(shadowGeo, materials.contactShadowRadial);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.004, 0);
  lampRoot.add(shadow);

  const baseGeo = geos.track(new THREE.CylinderGeometry(0.31, 0.36, 0.1, 24));
  const base = new THREE.Mesh(baseGeo, materials.placeholderA);
  base.position.y = 0.05;
  lampRoot.add(base);

  const baseCapGeo = geos.track(new THREE.CylinderGeometry(0.11, 0.15, 0.08, 18));
  const baseCap = new THREE.Mesh(baseCapGeo, materials.placeholderB);
  baseCap.position.set(0.04, 0.13, 0);
  lampRoot.add(baseCap);

  // Lower stem leans gently back (+X) to counterbalance the forward-reaching shade arm.
  const lowerArmGeo = geos.track(new THREE.CylinderGeometry(0.036, 0.042, 0.86, 14));
  const lowerArm = new THREE.Mesh(lowerArmGeo, materials.placeholderB);
  lowerArm.position.set(0.15, 0.53, 0);
  lowerArm.rotation.z = -0.25;
  lampRoot.add(lowerArm);

  const jointGeo = geos.track(new THREE.SphereGeometry(0.066, 12, 10));
  const elbow = new THREE.Mesh(jointGeo, materials.placeholderA);
  elbow.position.set(0.26, 0.94, 0);
  lampRoot.add(elbow);

  // Upper arm reaches forward-left (-X) directly toward the center notebook.
  const upperGroup = new THREE.Group();
  upperGroup.position.set(0.26, 0.94, 0);

  const upperArmGeo = geos.track(new THREE.CylinderGeometry(0.032, 0.036, 0.72, 14));
  const upperArm = new THREE.Mesh(upperArmGeo, materials.placeholderB);
  upperArm.position.set(-0.28, 0.22, 0);
  upperArm.rotation.z = 0.91;
  upperGroup.add(upperArm);

  // Negative Z rotation tilts the shade's open mouth (-Y) toward -X (~42 deg, matching the night spotlight cone axis).
  const restHeadRotZ = -0.74;
  const restHeadRotX = 0;
  const headGroup = new THREE.Group();
  headGroup.position.set(-0.56, 0.44, 0);
  headGroup.rotation.z = restHeadRotZ;
  headGroup.rotation.x = restHeadRotX;

  const capGeo = geos.track(new THREE.CylinderGeometry(0.095, 0.145, 0.14, 20));
  const cap = new THREE.Mesh(capGeo, materials.placeholderB);
  cap.position.y = 0.14;
  headGroup.add(cap);

  // Open-ended matte shade shell paired with a glowing inner lining in night mode.
  const shadeOuterGeo = geos.track(new THREE.CylinderGeometry(0.145, 0.365, 0.34, 24, 1, true));
  const shade = new THREE.Mesh(shadeOuterGeo, materials.placeholderA);
  shade.position.y = -0.07;
  headGroup.add(shade);

  const shadeInnerGeo = geos.track(new THREE.CylinderGeometry(0.138, 0.355, 0.33, 24, 1, true));
  const shadeInner = new THREE.Mesh(shadeInnerGeo, materials.lampInnerShade);
  shadeInner.position.y = -0.07;
  headGroup.add(shadeInner);

  const shadeRimGeo = geos.track(new THREE.TorusGeometry(0.36, 0.022, 6, 20));
  const shadeRim = new THREE.Mesh(shadeRimGeo, materials.placeholderA);
  shadeRim.rotation.x = Math.PI / 2;
  shadeRim.position.y = -0.24;
  headGroup.add(shadeRim);

  const diffuserGeo = geos.track(new THREE.SphereGeometry(0.115, 12, 10));
  const diffuser = new THREE.Mesh(diffuserGeo, materials.lampDiffuser);
  diffuser.position.y = -0.14;
  headGroup.add(diffuser);

  upperGroup.add(headGroup);
  lampRoot.add(upperGroup);
  enableShadows(lampRoot, true, true);
  shadow.castShadow = false;
  shadow.receiveShadow = false;
  shadeInner.castShadow = false;
  diffuser.castShadow = false;
  scene.add(lampRoot);

  return {
    kind: 'lamp',
    id: 'desk-lamp',
    action: 'toggle-theme',
    upperGroup,
    headGroup,
    restHeadRotZ,
    restHeadRotX,
    pickTargets: [base, baseCap, lowerArm, elbow, upperArm, cap, shade, shadeRim, diffuser],
    hovered: false,
    pressed: false,
    hoverAmount: 0,
    pressAmount: 0,
    spring: { value: 0, velocity: 0 },
  };
}

function buildPottedPlantPlaceholder(
  scene: THREE.Scene,
  materials: PlayroomMaterials,
  geos: GeometryTracker,
): PlantPropRig {
  const plantRoot = new THREE.Group();
  plantRoot.name = 'placeholder-plant';
  plantRoot.position.set(-1.46, 0, -0.76);

  const shadowGeo = geos.track(new THREE.PlaneGeometry(0.92, 0.92));
  const shadow = new THREE.Mesh(shadowGeo, materials.contactShadowRadial);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.004, 0);
  plantRoot.add(shadow);

  const scaleGroup = new THREE.Group();
  plantRoot.add(scaleGroup);

  const potGeo = geos.track(new THREE.CylinderGeometry(0.29, 0.22, 0.44, 22));
  const pot = new THREE.Mesh(potGeo, materials.placeholderA);
  pot.position.y = 0.22;
  scaleGroup.add(pot);

  const potRimGeo = geos.track(new THREE.TorusGeometry(0.29, 0.036, 6, 18));
  const potRim = new THREE.Mesh(potRimGeo, materials.placeholderA);
  potRim.rotation.x = Math.PI / 2;
  potRim.position.y = 0.43;
  scaleGroup.add(potRim);

  const soilGeo = geos.track(new THREE.CylinderGeometry(0.255, 0.255, 0.04, 18));
  const soil = new THREE.Mesh(soilGeo, materials.deskBorder);
  soil.position.y = 0.41;
  scaleGroup.add(soil);

  const foliageGroup = new THREE.Group();
  foliageGroup.position.set(0, 0.43, 0);

  const leafShape = new THREE.Shape();
  leafShape.moveTo(0, 0);
  leafShape.bezierCurveTo(0.15, 0.1, 0.17, 0.38, 0, 0.54);
  leafShape.bezierCurveTo(-0.17, 0.38, -0.15, 0.1, 0, 0);

  const leafGeo = geos.track(
    new THREE.ExtrudeGeometry(leafShape, {
      depth: 0.032,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.01,
      bevelSegments: 1,
      curveSegments: 8,
    }),
  );
  leafGeo.center();
  leafGeo.translate(0, 0.26, 0);

  const leafConfigs: ReadonlyArray<{
    readonly rotY: number;
    readonly tiltX: number;
    readonly scale: number;
    readonly offsetX: number;
    readonly offsetZ: number;
    readonly phaseBias: number;
  }> = [
    { rotY: 0.18, tiltX: 0.68, scale: 1.12, offsetX: 0.04, offsetZ: 0.03, phaseBias: 1.0 },
    { rotY: 1.24, tiltX: 0.78, scale: 1.04, offsetX: -0.02, offsetZ: 0.04, phaseBias: 0.85 },
    { rotY: 2.34, tiltX: 0.72, scale: 1.08, offsetX: -0.04, offsetZ: -0.02, phaseBias: 1.12 },
    { rotY: 3.45, tiltX: 0.76, scale: 0.98, offsetX: -0.01, offsetZ: -0.04, phaseBias: 0.92 },
    { rotY: 4.58, tiltX: 0.66, scale: 1.02, offsetX: 0.04, offsetZ: -0.02, phaseBias: 1.05 },
    { rotY: 5.55, tiltX: 0.54, scale: 0.9, offsetX: 0.03, offsetZ: 0.02, phaseBias: 0.78 },
    { rotY: 0.75, tiltX: 0.24, scale: 0.86, offsetX: 0.0, offsetZ: 0.0, phaseBias: 0.6 },
  ];

  const pickTargets: THREE.Object3D[] = [pot, potRim, soil];
  const leaves: PlantLeafJoint[] = [];
  for (const cfg of leafConfigs) {
    const pivot = new THREE.Group();
    pivot.position.set(cfg.offsetX, 0, cfg.offsetZ);
    pivot.rotation.y = cfg.rotY;
    const leafMesh = new THREE.Mesh(leafGeo, materials.placeholderB);
    leafMesh.rotation.x = cfg.tiltX;
    leafMesh.scale.setScalar(cfg.scale);
    pivot.add(leafMesh);
    foliageGroup.add(pivot);
    pickTargets.push(leafMesh);
    leaves.push({
      mesh: leafMesh,
      restTiltX: cfg.tiltX,
      phaseBias: cfg.phaseBias,
    });
  }

  scaleGroup.add(foliageGroup);
  enableShadows(plantRoot, true, true);
  shadow.castShadow = false;
  shadow.receiveShadow = false;
  scene.add(plantRoot);

  return {
    kind: 'plant',
    id: 'potted-plant',
    action: 'playful',
    scaleGroup,
    foliageGroup,
    leaves,
    pickTargets,
    hovered: false,
    pressed: false,
    hoverAmount: 0,
    pressAmount: 0,
    spring: { value: 0, velocity: 0 },
  };
}

function buildDesktopSideProps(
  scene: THREE.Scene,
  materials: PlayroomMaterials,
  geos: GeometryTracker,
): void {
  const coasterGroup = new THREE.Group();
  coasterGroup.name = 'placeholder-side-mug';
  coasterGroup.position.set(-2.95, 0, 0.34);

  const mugShadowGeo = geos.track(new THREE.PlaneGeometry(0.86, 0.86));
  const mugShadow = new THREE.Mesh(mugShadowGeo, materials.contactShadowRadial);
  mugShadow.rotation.x = -Math.PI / 2;
  mugShadow.position.y = 0.004;
  coasterGroup.add(mugShadow);

  const coasterGeo = geos.track(new THREE.CylinderGeometry(0.32, 0.33, 0.036, 20));
  const coaster = new THREE.Mesh(coasterGeo, materials.slotRecessed);
  coaster.position.y = 0.018;
  coasterGroup.add(coaster);

  const mugBodyGeo = geos.track(new THREE.CylinderGeometry(0.2, 0.19, 0.36, 20));
  const mugBody = new THREE.Mesh(mugBodyGeo, materials.placeholderA);
  mugBody.position.y = 0.21;
  coasterGroup.add(mugBody);

  const mugHandleGeo = geos.track(new THREE.TorusGeometry(0.095, 0.026, 6, 14, Math.PI));
  const mugHandle = new THREE.Mesh(mugHandleGeo, materials.placeholderA);
  mugHandle.position.set(0.2, 0.21, 0);
  mugHandle.rotation.z = -Math.PI / 2;
  coasterGroup.add(mugHandle);

  enableShadows(coasterGroup, true, true);
  mugShadow.castShadow = false;
  mugShadow.receiveShadow = false;
  scene.add(coasterGroup);

  const rightBlocks = new THREE.Group();
  rightBlocks.name = 'placeholder-side-blocks';
  rightBlocks.position.set(2.96, 0, 0.56);
  rightBlocks.rotation.y = 0.22;

  const blockShadowGeo = geos.track(new THREE.PlaneGeometry(0.95, 0.72));
  const blockShadow = new THREE.Mesh(blockShadowGeo, materials.contactShadowRect);
  blockShadow.rotation.x = -Math.PI / 2;
  blockShadow.position.y = 0.004;
  rightBlocks.add(blockShadow);

  const lowerBlockGeo = geos.track(new RoundedBoxGeometry(0.62, 0.14, 0.44, 2, 0.025));
  const lowerBlock = new THREE.Mesh(lowerBlockGeo, materials.placeholderB);
  lowerBlock.position.y = 0.07;
  rightBlocks.add(lowerBlock);

  const upperBlockGeo = geos.track(new RoundedBoxGeometry(0.42, 0.12, 0.32, 2, 0.022));
  const upperBlock = new THREE.Mesh(upperBlockGeo, materials.placeholderA);
  upperBlock.position.set(-0.04, 0.2, 0.02);
  upperBlock.rotation.y = -0.18;
  rightBlocks.add(upperBlock);

  enableShadows(rightBlocks, true, true);
  blockShadow.castShadow = false;
  blockShadow.receiveShadow = false;
  scene.add(rightBlocks);
}

function buildOpenNotebookEntry(
  scene: THREE.Scene,
  materials: PlayroomMaterials,
  geos: GeometryTracker,
): PlayroomEntryRig {
  const root = new THREE.Group();
  root.name = 'entry-notebook-cs-guess';
  root.position.set(0.06, 0, 0.58);
  root.rotation.y = -0.075;

  const shadowWidth = 2.26;
  const shadowDepth = 1.62;
  const shadowGeo = geos.track(new THREE.PlaneGeometry(shadowWidth, shadowDepth));
  const contactShadowMat = materials.contactShadowRect.clone();
  const contactShadow = new THREE.Mesh(shadowGeo, contactShadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.set(0.03, 0.004, 0.03);
  root.add(contactShadow);

  const liftGroup = new THREE.Group();
  root.add(liftGroup);

  const pageW = 0.86;
  const pageD = 1.18;
  const coverThickness = 0.042;
  const stackHeight = 0.068;

  const coverBoardGeo = geos.track(
    new RoundedBoxGeometry(pageW + 0.09, coverThickness, pageD + 0.1, 3, 0.016),
  );
  const leftCover = new THREE.Mesh(coverBoardGeo, materials.boardFrame);
  leftCover.position.set(-(pageW / 2 + 0.035), coverThickness / 2, 0);
  liftGroup.add(leftCover);

  const rightCover = new THREE.Mesh(coverBoardGeo, materials.boardFrame);
  rightCover.position.set(pageW / 2 + 0.035, coverThickness / 2, 0);
  liftGroup.add(rightCover);

  const spineGeo = geos.track(new RoundedBoxGeometry(0.14, 0.056, pageD + 0.1, 3, 0.022));
  const spine = new THREE.Mesh(spineGeo, materials.boardFrame);
  spine.position.set(0, 0.028, 0);
  liftGroup.add(spine);

  const stackGeo = geos.track(
    new RoundedBoxGeometry(pageW - 0.01, stackHeight, pageD - 0.01, 2, 0.012),
  );
  const leftStack = new THREE.Mesh(stackGeo, materials.slotRecessed);
  leftStack.position.set(-(pageW / 2 + 0.012), coverThickness + stackHeight / 2 - 0.004, 0);
  liftGroup.add(leftStack);

  const rightStack = new THREE.Mesh(stackGeo, materials.slotRecessed);
  rightStack.position.set(pageW / 2 + 0.012, coverThickness + stackHeight / 2 - 0.004, 0);
  liftGroup.add(rightStack);

  const topPageGeo = geos.track(
    new RoundedBoxGeometry(pageW - 0.02, 0.024, pageD - 0.02, 2, 0.008),
  );
  const leftPageGroup = new THREE.Group();
  leftPageGroup.position.set(-0.01, coverThickness + stackHeight, 0);
  leftPageGroup.rotation.z = -0.028;

  const leftPage = new THREE.Mesh(topPageGeo, materials.boardSurface);
  leftPage.position.set(-pageW / 2, 0.012, 0);
  leftPageGroup.add(leftPage);

  const headerBarGeo = geos.track(new THREE.BoxGeometry(0.64, 0.014, 0.085));
  const leftHeader = new THREE.Mesh(headerBarGeo, materials.boardFrame);
  leftHeader.position.set(-pageW / 2, 0.026, -0.39);
  leftPageGroup.add(leftHeader);

  const avatarFrameGeo = geos.track(new THREE.BoxGeometry(0.28, 0.014, 0.3));
  const avatarCard = new THREE.Mesh(avatarFrameGeo, materials.pieceBlue);
  avatarCard.position.set(-pageW / 2 - 0.17, 0.026, -0.11);
  leftPageGroup.add(avatarCard);

  const avatarHeadGeo = geos.track(new THREE.CylinderGeometry(0.05, 0.05, 0.01, 12));
  const avatarHead = new THREE.Mesh(avatarHeadGeo, materials.boardSurface);
  avatarHead.position.set(-pageW / 2 - 0.17, 0.036, -0.155);
  leftPageGroup.add(avatarHead);

  const avatarBodyGeo = geos.track(new THREE.BoxGeometry(0.15, 0.01, 0.09));
  const avatarBody = new THREE.Mesh(avatarBodyGeo, materials.boardSurface);
  avatarBody.position.set(-pageW / 2 - 0.17, 0.036, -0.045);
  leftPageGroup.add(avatarBody);

  const shortLineGeo = geos.track(new THREE.BoxGeometry(0.28, 0.012, 0.052));
  for (let i = 0; i < 3; i++) {
    const line = new THREE.Mesh(
      shortLineGeo,
      i === 0 ? materials.pieceRed : materials.slotBorder,
    );
    line.position.set(-pageW / 2 + 0.17, 0.026, -0.21 + i * 0.105);
    leftPageGroup.add(line);
  }

  const wideLineGeo = geos.track(new THREE.BoxGeometry(0.62, 0.012, 0.055));
  for (let i = 0; i < 3; i++) {
    const line = new THREE.Mesh(wideLineGeo, materials.slotRecessed);
    line.position.set(-pageW / 2, 0.026, 0.16 + i * 0.13);
    leftPageGroup.add(line);
  }
  liftGroup.add(leftPageGroup);

  const rightPageGroup = new THREE.Group();
  rightPageGroup.position.set(0.01, coverThickness + stackHeight, 0);
  rightPageGroup.rotation.z = 0.028;

  const rightPage = new THREE.Mesh(topPageGeo, materials.boardSurface);
  rightPage.position.set(pageW / 2, 0.012, 0);
  rightPageGroup.add(rightPage);

  const rightHeader = new THREE.Mesh(headerBarGeo, materials.slotRecessed);
  rightHeader.position.set(pageW / 2, 0.026, -0.39);
  rightPageGroup.add(rightHeader);

  const tileGeo = geos.track(new THREE.BoxGeometry(0.115, 0.016, 0.125));
  const cluePattern: ReadonlyArray<ReadonlyArray<'miss' | 'near' | 'hit'>> = [
    ['miss', 'near', 'miss', 'hit', 'miss'],
    ['near', 'hit', 'miss', 'hit', 'near'],
    ['hit', 'hit', 'near', 'hit', 'hit'],
    ['hit', 'hit', 'hit', 'hit', 'hit'],
  ];

  const colSpacing = 0.132;
  const rowSpacing = 0.155;
  const gridStartX = pageW / 2 - ((5 - 1) * colSpacing) / 2;
  const gridStartZ = -0.18;

  for (let r = 0; r < cluePattern.length; r++) {
    const row = cluePattern[r];
    if (!row) continue;
    for (let c = 0; c < row.length; c++) {
      const state = row[c];
      const mat =
        state === 'hit'
          ? materials.pieceGreen
          : state === 'near'
            ? materials.pieceAmber
            : materials.slotRecessed;
      const tile = new THREE.Mesh(tileGeo, mat);
      tile.position.set(gridStartX + c * colSpacing, 0.027, gridStartZ + r * rowSpacing);
      rightPageGroup.add(tile);
    }
  }
  liftGroup.add(rightPageGroup);

  const gutterGeo = geos.track(new THREE.BoxGeometry(0.022, 0.012, pageD - 0.04));
  const gutter = new THREE.Mesh(gutterGeo, materials.borderSubtle);
  gutter.position.set(0, coverThickness + stackHeight + 0.01, 0);
  liftGroup.add(gutter);

  const ribbonShape = new THREE.Shape();
  ribbonShape.moveTo(-0.075, 0);
  ribbonShape.lineTo(0.075, 0);
  ribbonShape.lineTo(0.075, 0.34);
  ribbonShape.lineTo(0, 0.26);
  ribbonShape.lineTo(-0.075, 0.34);
  ribbonShape.closePath();

  const ribbonGeo = geos.track(
    new THREE.ExtrudeGeometry(ribbonShape, {
      depth: 0.016,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.004,
      bevelSegments: 2,
    }),
  );
  ribbonGeo.rotateX(Math.PI / 2);
  const ribbonMesh = new THREE.Mesh(ribbonGeo, materials.pieceRed);
  ribbonMesh.position.set(0.02, coverThickness + 0.02, pageD / 2 - 0.02);
  ribbonMesh.rotation.y = 0.06;
  liftGroup.add(ribbonMesh);

  const tabGeo = geos.track(new THREE.BoxGeometry(0.075, 0.022, 0.22));
  const indexTab = new THREE.Mesh(tabGeo, materials.pieceRed);
  indexTab.position.set(pageW + 0.045, coverThickness + stackHeight * 0.65, -0.22);
  liftGroup.add(indexTab);

  const pencilGroup = new THREE.Group();
  // Rests on a flat hexagonal face (r * cos(30 deg) ~= 0.028) cleanly beside the notebook shadow.
  pencilGroup.position.set(1.19, 0.028, 0.14);
  pencilGroup.rotation.y = 0.14;

  const pencilShadowGeo = geos.track(new THREE.PlaneGeometry(0.11, 1.16));
  const pencilShadow = new THREE.Mesh(pencilShadowGeo, materials.contactShadowRect);
  pencilShadow.rotation.x = -Math.PI / 2;
  pencilShadow.position.set(0, -0.0245, -0.015);
  pencilGroup.add(pencilShadow);

  const pencilBodyGeo = geos.track(new THREE.CylinderGeometry(0.032, 0.032, 0.92, 6));
  pencilBodyGeo.rotateX(Math.PI / 2);
  pencilBodyGeo.rotateZ(Math.PI / 6);
  const pencilBody = new THREE.Mesh(pencilBodyGeo, materials.pieceAmber);
  pencilGroup.add(pencilBody);

  const pencilTipGeo = geos.track(new THREE.ConeGeometry(0.032, 0.11, 6));
  pencilTipGeo.rotateX(-Math.PI / 2);
  pencilTipGeo.rotateZ(Math.PI / 6);
  const pencilTip = new THREE.Mesh(pencilTipGeo, materials.deskBorder);
  pencilTip.position.z = -0.515;
  pencilGroup.add(pencilTip);

  const eraserGeo = geos.track(new THREE.CylinderGeometry(0.031, 0.031, 0.08, 12));
  eraserGeo.rotateX(Math.PI / 2);
  const eraser = new THREE.Mesh(eraserGeo, materials.pieceRed);
  eraser.position.z = 0.5;
  pencilGroup.add(eraser);

  root.add(pencilGroup);

  enableShadows(root, true, true);
  contactShadow.castShadow = false;
  contactShadow.receiveShadow = false;
  pencilShadow.castShadow = false;
  pencilShadow.receiveShadow = false;
  // The lifting notebook uses its dedicated dynamic contactShadow for desk grounding
  // and hover lift cues; keeping liftGroup off the shadow depth pass avoids both
  // per-frame full-scene shadow rebuilds on hover and stale self-shadowing on entry glide.
  enableShadows(liftGroup, false, true);

  scene.add(root);

  // Use primary structural slabs for backup canvas picking instead of ~30 flat surface details.
  const pickTargets: THREE.Object3D[] = [leftCover, rightCover, spine, leftPage, rightPage];

  const halfX = pageW + 0.08;
  const halfZ = pageD / 2 + 0.06;
  const maxY = coverThickness + stackHeight + 0.06;
  const localBoundsCorners: THREE.Vector3[] = [];
  for (const x of [-halfX, halfX]) {
    for (const y of [0, maxY]) {
      for (const z of [-halfZ, halfZ + 0.24]) {
        localBoundsCorners.push(new THREE.Vector3(x, y, z));
      }
    }
  }

  const focusTarget = new THREE.Vector3(root.position.x, 0.1, root.position.z + 0.04);
  const focusCameraOffset = new THREE.Vector3(0.06, 2.05, 1.55);

  return {
    entryId: 'notebook-cs-guess',
    root,
    liftGroup,
    leftPageGroup,
    rightPageGroup,
    ribbonMesh,
    contactShadow,
    pickTargets,
    localBoundsCorners,
    focusTarget,
    focusCameraOffset,
    baseShadowScaleX: 1,
    baseShadowScaleZ: 1,
    baseShadowOpacity: contactShadowMat.opacity,
    hoverAmount: 0,
    pressAmount: 0,
  };
}

interface LightRigBundle {
  readonly objects: THREE.Object3D[];
  dispose(): void;
}

function createThemeLights(theme: ThemeMode): LightRigBundle {
  const preset = LIGHT_PRESETS[theme];
  const dayKeyPos = LIGHT_PRESETS.day.key.position;
  const isCoarsePointer =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const shadowSize = isCoarsePointer ? 512 : 1024;

  if (preset.key.kind === 'directional') {
    const hemiLight = new THREE.HemisphereLight(
      new THREE.Color(preset.ambient.skyColor),
      new THREE.Color(preset.ambient.groundColor),
      preset.ambient.intensity * 2.5,
    );
    const dirLight = new THREE.DirectionalLight(
      new THREE.Color(preset.key.color),
      preset.key.intensity * 1.08,
    );
    dirLight.position.set(...preset.key.position);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.set(shadowSize, shadowSize);
    dirLight.shadow.camera.near = 2;
    dirLight.shadow.camera.far = 20;
    dirLight.shadow.camera.left = -3.8;
    dirLight.shadow.camera.right = 3.8;
    dirLight.shadow.camera.top = 3.8;
    dirLight.shadow.camera.bottom = -2.4;
    dirLight.shadow.bias = -0.0004;
    dirLight.shadow.normalBias = 0.011;
    dirLight.shadow.radius = 4.0;
    return {
      objects: [hemiLight, dirLight],
      dispose() {
        hemiLight.dispose();
        dirLight.dispose();
      },
    };
  }

  if (preset.key.kind === 'spot') {
    // Physical 3D surfaces retain their real daytime matte albedos, so cool twilight
    // ambient & directional room fill naturally tint the cream wall and oak desk into
    // deep cool indigo-slate while the warm desk lamp lights the cream paper naturally.
    const hemiLight = new THREE.HemisphereLight(
      new THREE.Color(preset.ambient.skyColor),
      new THREE.Color(preset.ambient.groundColor),
      preset.ambient.intensity * 2.1,
    );

    // Consistent soft cool room light from the exact same upper-left-front angle as daytime
    // (castShadow = false so only the desk lamp casts crisp shadows on the desk).
    const roomFill = new THREE.DirectionalLight(new THREE.Color(preset.ambient.skyColor), 1.65);
    roomFill.position.set(...dayKeyPos);
    roomFill.castShadow = false;

    const spotLight = new THREE.SpotLight(
      new THREE.Color(preset.key.color),
      preset.key.intensity * 5.6,
      5.8,
      1.14,
      1.0,
      2.0,
    );
    spotLight.position.set(...preset.key.position);
    const targetCoords = preset.key.target ?? [0.32, 0.04, 0.38];
    spotLight.target.position.set(...targetCoords);
    spotLight.castShadow = true;
    spotLight.shadow.mapSize.set(shadowSize, shadowSize);
    spotLight.shadow.camera.near = 0.25;
    spotLight.shadow.camera.far = 5.8;
    spotLight.shadow.bias = -0.0006;
    spotLight.shadow.normalBias = 0.009;
    spotLight.shadow.radius = 3.5;

    // Gentle short-range bulb bounce right beneath the shade rim to kiss the lamp base & arm.
    const bulbFill = new THREE.PointLight(
      new THREE.Color(preset.key.color),
      1.05,
      2.5,
      2.0,
    );
    bulbFill.position.set(
      preset.key.position[0] + 0.06,
      preset.key.position[1] + 0.04,
      preset.key.position[2] - 0.04,
    );

    return {
      objects: [hemiLight, roomFill, spotLight, spotLight.target, bulbFill],
      dispose() {
        hemiLight.dispose();
        roomFill.dispose();
        spotLight.dispose();
        bulbFill.dispose();
      },
    };
  }

  const hemiLight = new THREE.HemisphereLight(
    new THREE.Color(preset.ambient.skyColor),
    new THREE.Color(preset.ambient.groundColor),
    preset.ambient.intensity * 4.0,
  );
  const pointLight = new THREE.PointLight(
    new THREE.Color(preset.key.color),
    preset.key.intensity * 8.0,
    12,
    1.5,
  );
  pointLight.position.set(...preset.key.position);
  pointLight.castShadow = true;
  pointLight.shadow.mapSize.set(1024, 1024);
  pointLight.shadow.bias = -0.0008;
  pointLight.shadow.normalBias = 0.03;
  pointLight.shadow.radius = 3.5;
  return {
    objects: [hemiLight, pointLight],
    dispose() {
      hemiLight.dispose();
      pointLight.dispose();
    },
  };
}

export function buildPlayroomScene(initialTheme: ThemeMode = 'day'): BuiltPlayroomScene {
  const scene = new THREE.Scene();
  const materials = createPlayroomMaterials(initialTheme);
  const geos = new GeometryTracker();

  scene.background = materials.backdropColor;

  let activeLights = createThemeLights(initialTheme);
  for (const obj of activeLights.objects) {
    scene.add(obj);
  }

  const windowSkyGroups = buildWallAndArchedWindow(scene, materials, geos, initialTheme);
  buildDesk(scene, materials, geos);

  const shelfRig = buildFloatingShelf(scene, materials, geos);
  const lampRig = buildDeskLampPlaceholder(scene, materials, geos);
  const plantRig = buildPottedPlantPlaceholder(scene, materials, geos);
  buildDesktopSideProps(scene, materials, geos);

  const notebookRig = buildOpenNotebookEntry(scene, materials, geos);
  const entries = new Map<string, PlayroomEntryRig>([[notebookRig.entryId, notebookRig]]);
  const placeholders: PlayroomPlaceholderRig[] = [shelfRig, lampRig, plantRig];

  const updateClock = (now: Date): void => {
    const { hourRad, minuteRad } = computeClockHandAngles(now);
    shelfRig.clockHourPivot.rotation.z = hourRad;
    shelfRig.clockMinutePivot.rotation.z = minuteRad;
  };
  updateClock(new Date());

  return {
    scene,
    entries,
    placeholders,
    updateClock,
    applyTheme(nextTheme: ThemeMode) {
      materials.applyTheme(nextTheme);
      scene.background = materials.backdropColor;
      windowSkyGroups.dayGroup.visible = nextTheme === 'day';
      windowSkyGroups.nightGroup.visible = nextTheme === 'night';

      for (const rig of entries.values()) {
        if (rig.contactShadow.material instanceof THREE.MeshBasicMaterial) {
          rig.contactShadow.material.color.copy(materials.contactShadowRect.color);
          rig.baseShadowOpacity = materials.contactShadowRect.opacity;
          rig.contactShadow.material.opacity = rig.baseShadowOpacity;
        }
      }

      for (const obj of activeLights.objects) {
        scene.remove(obj);
      }
      activeLights.dispose();
      activeLights = createThemeLights(nextTheme);
      for (const obj of activeLights.objects) {
        scene.add(obj);
      }
    },
    dispose() {
      for (const obj of activeLights.objects) {
        scene.remove(obj);
      }
      activeLights.dispose();
      for (const rig of entries.values()) {
        if (rig.contactShadow.material instanceof THREE.Material) {
          rig.contactShadow.material.dispose();
        }
      }
      geos.dispose();
      materials.dispose();
      scene.clear();
    },
  };
}
