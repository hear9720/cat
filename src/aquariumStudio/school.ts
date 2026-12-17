import * as T from 'three';
import { AQUARIUM_SPECIES_MAP, type AquariumDockSide, type AquariumSpeciesId } from '../aquariumTypes';
import { buildRibbon } from './ribbon';
import { buildStars } from './stars';
import { buildReef } from './reef';
import { floorHeight, H, SURFACE, TAU, W } from './water';
import type { makeShadows } from './garden';

type Layout = [x: number, y: number, z: number, size: number, roam: number];
type Route = { id: AquariumSpeciesId; basic?: Layout; all: Layout; right?: boolean; pace: number };
const routes: Route[] = [
  { id: 'oarfish', basic: [-1.92, 1.39, 0, 3.16, 0.61], all: [-2.08, 1.47, -0.04, 2.97, 0.4], pace: 0.13 },
  { id: 'arowana', basic: [2.11, 1.39, 0.03, 2.63, 0.76], all: [1.96, 1.51, 0.05, 2.26, 0.93], pace: 0.18 },
  { id: 'narwhal', basic: [-1.9, 0.39, -0.19, 2.22, 0.59], all: [-2.55, 0.53, -0.42, 1.85, 0.55], pace: 0.2 },
  { id: 'manta', basic: [0.53, -0.02, 0.24, 2.19, 0.46], all: [0.3, 0.18, 0.25, 1.67, 0.46], pace: 0.17 },
  { id: 'turtle', basic: [2.79, -0.18, 0.22, 1.67, 0.47], all: [2.7, 0.22, -0.23, 1.25, 0.58], pace: 0.15 },
  { id: 'puffer', basic: [-2.73, -0.4, 0.24, 1.53, 0.44], all: [-2.75, -0.34, 0.4, 1.12, 0.32], pace: 0.22 },
  {
    id: 'angler',
    basic: [-1.08, -1.07, 0.29, 1.72, 0.6],
    all: [-1.32, -0.88, 0.43, 1.31, 0.42],
    right: true,
    pace: 0.19,
  },
  { id: 'crab', basic: [1.48, 0, 0.96, 1.58, 0.48], all: [1.06, 0, 0.98, 1.24, 0.45], pace: 0.24 },
  { id: 'koi', all: [-0.54, 0.99, -0.46, 1.58, 0.36], right: true, pace: 0.24 },
  { id: 'salmon', all: [2.43, -0.7, -0.55, 1.52, 0.69], right: true, pace: 0.26 },
  { id: 'lobster', all: [-2.67, 0, 0.23, 1.52, 0.43], pace: 0.17 },
  { id: 'octopus', all: [-0.12, -1.21, -0.54, 0.92, 0.19], pace: 0.26 },
];

function createAnimal(id: AquariumSpeciesId, locale: () => string) {
  switch (id) {
    case 'angler':
    case 'manta':
    case 'puffer':
      return buildStars(id);
    case 'crab':
    case 'turtle':
    case 'lobster':
    case 'octopus':
      return buildReef(id, locale);
    default:
      return buildRibbon(id);
  }
}

// As in the 2D tank, a tank docked to the cat's right receives fish from the left.
export const SPLASH_DELAY = 0.24;
export const splashX = (dockSide: AquariumDockSide) => (dockSide === 'right' ? -2.55 : 2.55);
const SETTLE_TIME = 0.78;

export function buildSchool(
  scene: T.Scene,
  makeShadow: ReturnType<typeof makeShadows>,
  labels: HTMLElement = document.getElementById('labels')!,
  locale: () => string = () => 'zh-CN',
) {
  const animals = routes.map(({ id, basic, all, pace, right }, idx) => {
    const spec = AQUARIUM_SPECIES_MAP[id];
    const animal = createAnimal(id, locale);
    const root = animal.root;
    scene.add(root);
    root.name = id;
    const shadow = makeShadow(0, 0, 0, 1, 1, 0.2);
    const tag = document.createElement('span');
    let language = locale();
    const labelText = () => (language.toLowerCase().startsWith('zh') ? spec.shortZh : spec.shortEn);
    tag.textContent = labelText();
    tag.hidden = true;
    labels.append(tag);
    const isBottom = id === 'crab' || id === 'lobster';
    const dir = right ? 1 : -1;
    let phase = idx * 1.23,
      bob = idx * 2.42;
    // Stagger turns so we rarely see more than one animal head-on.
    let orbit = [0.18, 0.17, -0.24, 0.25, 0.64, -0.44, 0.29, -0.12, -0.2, 0.34, 0.12, 0.24][idx];
    let pulse = 0;
    let present = true;
    let entry: { time: number; x: number; rotation: T.Quaternion } | undefined;
    const hide = () => {
      root.visible = shadow.visible = false;
      if (!tag.hidden) tag.hidden = true;
    };
    return {
      root,
      spec,
      hasBasicLayout: !!basic,
      tag,
      setPresent(value: boolean) {
        present = value;
        if (!present) {
          hide();
          entry = undefined;
          pulse = 0;
        }
      },
      splash(side: AquariumDockSide) {
        const x = splashX(side);
        const front = id === 'crab' || id === 'octopus';
        const yaw = front ? 0 : x < 0 ? Math.PI - 0.32 : 0.32;
        const rotation = new T.Quaternion().setFromEuler(new T.Euler(0, yaw, front ? 0 : 0.43, 'YZX'));
        entry = { time: 0, x, rotation };
      },
      poke() {
        pulse = 1;
      },
      step(dt: number, full: boolean, night: number) {
        const layout = present && (full ? all : basic);
        if (!layout) {
          hide();
          return;
        }
        root.visible = shadow.visible = true;
        const next = locale();
        if (next !== language) {
          language = next;
          tag.textContent = labelText();
        }
        const [cx, cy, cz, width, a] = layout;
        const touch = Math.sin(Math.PI * pulse ** 2);
        pulse = Math.max(0, pulse - dt / 1.42);
        phase = (phase + dt * spec.waveFreq * (1 + touch * 0.63)) % TAU;
        bob = (bob + dt * (1.15 + pace * 1.6)) % TAU;
        orbit = (orbit + dt * pace * (1 + touch * 0.35)) % TAU;
        const x = cx + dir * a * Math.sin(orbit);
        const r =
          id === 'crab' ? 0.08 : id === 'oarfish' ? 0.25 : id === 'manta' ? 0.16 : width > 2 ? 0.31 : 0.34;
        const z = cz + dir * r * Math.cos(orbit);
        const bed = floorHeight(x, z);
        const y = isBottom
          ? bed + width * (id === 'crab' ? 0.45 : 0.18) + touch * 0.17
          : cy + 0.09 * Math.sin(bob) + 0.061 * Math.sin(orbit * 2) + touch * 0.086;
        root.position.set(x, y, z);
        root.scale.setScalar(width);
        // Wide animals turn in a shallow arc so their tail stays in the glass.
        let yaw = Math.atan2(-dir * r * Math.sin(orbit), -dir * a * Math.cos(orbit));
        if (id === 'crab' || id === 'octopus') yaw = 0.14 + 0.22 * Math.sin(orbit);
        if (id === 'lobster') yaw = 0.21 * Math.sin(orbit);
        if (id === 'manta') yaw = 0.98 + 0.12 * Math.sin(orbit);
        if (id === 'puffer' || id === 'angler') yaw += 0.61 * -dir * Math.cos(orbit);
        if (id === 'narwhal' || id === 'turtle') yaw += 0.35 * Math.cos(orbit);
        const bank =
          id === 'manta' ? 0.4 + 0.11 * Math.sin(phase) : id === 'turtle' ? 0.36 : 0.04 * Math.sin(bob);
        root.rotation.set(isBottom ? 0 : bank, yaw, isBottom ? 0 : 0.065 * Math.sin(bob - 0.9), 'YZX');
        animal.animate(phase, bob, touch, night);
        shadow.position.set(x, bed + 0.037, z);
        shadow.scale.set(width * (isBottom ? 1.24 : 1.06), 1, width * (isBottom ? 0.55 : 0.46));
        shadow.material.opacity = isBottom ? 0.45 : 0.19 / (1 + (y - bed) * 0.23);
        if (entry) {
          // Clear the rim, cross the surface at the splash point, then blend into
          // the live swim path so even a moving animal settles without snapping.
          entry.time += dt;
          const flight = Math.min(1, entry.time / SPLASH_DELAY);
          const dive = T.MathUtils.clamp((entry.time - SPLASH_DELAY) / SETTLE_TIME, 0, 1);
          const glide = 1 - (1 - dive) ** 2;
          const size = 0.34 + 0.28 * flight + 0.38 * glide;
          const edge = Math.sign(entry.x) * (W / 2 - 0.54);
          root.position.set(
            T.MathUtils.lerp(T.MathUtils.lerp(edge, entry.x, flight), x, glide),
            T.MathUtils.lerp(SURFACE, y, 1 - (1 - dive) ** 3) +
              (1 - flight) * (H / 2 + 0.04 - SURFACE + 0.82 * flight),
            z * glide,
          );
          root.quaternion.slerp(entry.rotation, 1 - T.MathUtils.smoothstep(dive, 0, 1));
          root.scale.multiplyScalar(size);
          const landing = floorHeight(root.position.x, root.position.z);
          shadow.position.set(root.position.x, landing + 0.037, root.position.z);
          shadow.scale.multiplyScalar(size);
          shadow.material.opacity *= glide;
          if (dive === 1) entry = undefined;
        }
      },
      lift:
        id === 'oarfish'
          ? 0.15
          : id === 'arowana' || id === 'narwhal' || id === 'salmon' || id === 'koi'
            ? 0.205
            : id === 'manta'
              ? 0.33
              : isBottom
                ? 0.49
                : 0.36,
    };
  });
  return animals;
}

// Place a name close to its owner, preferring the space above the animal.
// Hide a tag if a steep viewing angle leaves no free space for it.
export function labelSchool(
  school: ReturnType<typeof buildSchool>,
  camera: T.OrthographicCamera,
  w: number,
  h: number,
  desktop = false,
) {
  const scale = (h * camera.zoom) / (camera.top - camera.bottom);
  const projected = new T.Vector3();
  const visible = school
    .filter((a) => a.root.visible)
    .map((a) => {
      projected.copy(a.root.position).project(camera);
      const size = a.root.scale.x * scale;
      return {
        tag: a.tag,
        x: (projected.x + 1) * 0.5 * w,
        y: (1 - projected.y) * 0.5 * h,
        rx: size * 0.29,
        ry: size * a.lift,
      };
    });
  const occupied = visible.map((o) => ({ ...o, ry: o.ry * 0.73 }));
  for (const o of visible) {
    // Leave extra room for longer English names without forcing a layout
    // measurement after every DOM update in the animation loop.
    const long = (o.tag.textContent?.length ?? 0) >= 6;
    const rx = (w <= 690 ? 26 : 36) + (long ? 6 : 0),
      ry = w <= 690 ? 10 : 13;
    if (o.x < 0 || o.x > w || o.y < 0 || o.y > h) {
      if (!o.tag.hidden) o.tag.hidden = true;
      continue;
    }
    let placed = false;
    for (const [dx, dy] of [
      [0, -1],
      [0, 1],
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
      [0, -1.62],
    ]) {
      const x = T.MathUtils.clamp(o.x + dx * rx * 1.35, rx, w - rx),
        y = o.y + dy * (o.ry + ry + 3);
      if (
        y < ry ||
        (desktop && y - ry < 34 && (x - rx < 130 || x + rx > w - 163)) ||
        y > h - ry ||
        occupied.some((b) => Math.abs(x - b.x) < rx + b.rx && Math.abs(y - b.y) < ry + b.ry)
      )
        continue;
      placed = true;
      o.tag.style.transform = 'translate(' + x + 'px,' + y + 'px) translate(-50%,-50%)';
      occupied.push({ x, y, rx, ry, tag: o.tag });
      break;
    }
    if (o.tag.hidden === placed) o.tag.hidden = !placed;
  }
}
