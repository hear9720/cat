import type { Group } from 'three';

export interface StudioAnimal {
  /** Local origin at the center of the model. The swim controller owns this transform. */
  root: Group;
  /** Wrapped swim and breathing phases in radians, touch envelope and night blend in [0,1]. */
  animate: (phase: number, bob: number, poke: number, night: number) => void;
}
