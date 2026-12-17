import {
  AQUARIUM_SPECIES,
  AQUARIUM_SPECIES_MAP,
  drawCrabSignText,
  resolveAquariumThemeByClock,
  type AquariumDockSide,
  type AquariumFishEntry,
  type AquariumSpeciesId,
  type AquariumTimeTheme,
} from './aquariumTypes';

const TAU = Math.PI * 2;
const STRIP_COUNT = 24;

interface Swimmer {
  uid: string;
  speciesId: AquariumSpeciesId;
  entry: AquariumFishEntry;
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetX: number;
  targetY: number;
  facing: number; // +1 right, -1 left (source sprites face left, so flip when facing > 0)
  dirScale: number; // smoothed -1..+1 horizontal scale for gentle turning
  swimPhase: number;
  bobPhase: number;
  pauseTimer: number;
  puffAmount: number;
  pokeGlow: number;
  hopOffset: number;
  hopVel: number;
  entering: number; // 1 -> 0 splash arrival arc
  enterStartX: number;
  enterStartY: number;
  enterEndX: number;
  enterEndY: number;
}

interface AmbientBubble {
  x: number;
  y: number;
  r: number;
  vy: number;
  wobblePhase: number;
  wobbleFreq: number;
  color: string;
  alpha: number;
}

interface WaterSplash {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  color: string;
}

interface PlantBlade {
  xRatio: number;
  heightRatio: number;
  widthPx: number;
  phase: number;
  freq: number;
  hueShift: number;
  leaves: number;
}

interface Pebble {
  xRatio: number;
  yOffsetPx: number;
  rx: number;
  ry: number;
  rot: number;
  tone: string;
}

export interface AquariumEngineOptions {
  canvas: HTMLCanvasElement;
  locale: () => string;
  onFishClicked?: (entry: AquariumFishEntry, screenX: number, screenY: number) => void;
}

export class IllustratedAquariumEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly getLocale: () => string;
  private readonly onFishClicked?: (entry: AquariumFishEntry, screenX: number, screenY: number) => void;

  private width = 360;
  private height = 230;
  private dpr = 1;
  private rafId: number | null = null;
  private lastTs = 0;
  private destroyed = false;
  private windowVisible = true;

  private sprites = new Map<AquariumSpeciesId, HTMLImageElement>();
  private swimmers: Swimmer[] = [];
  private bubbles: AmbientBubble[] = [];
  private splashes: WaterSplash[] = [];
  private plants: PlantBlade[] = [];
  private pebbles: Pebble[] = [];

  private theme: AquariumTimeTheme = resolveAquariumThemeByClock();
  private lastThemeCheckMs = 0;
  private showLabels = true;
  private showCrownDecor = false;

  // Incremental phases (NEVER `elapsed * dynamicFreq`!)
  private surfacePhase = 0;
  private causticPhase = 0;
  private crownSparklePhase = 0;
  private bubbleSpawnAccum = 0;

  private resizeObserver: ResizeObserver | null = null;
  private readonly handleVisibilityBound: () => void;
  private readonly handleClickBound: (ev: MouseEvent) => void;

  constructor(opts: AquariumEngineOptions) {
    this.canvas = opts.canvas;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Aquarium 2D canvas context unavailable');
    }
    this.ctx = ctx;
    this.getLocale = opts.locale;
    this.onFishClicked = opts.onFishClicked;

    this.preloadSprites();
    this.initScenery();
    this.resizeToCanvas();

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        window.requestAnimationFrame(() => {
          if (!this.destroyed) this.resizeToCanvas();
        });
      });
      this.resizeObserver.observe(this.canvas);
    }

    this.handleVisibilityBound = () => {
      if (document.hidden || !this.windowVisible) {
        this.pauseLoop();
      } else {
        this.startLoop();
      }
    };
    this.handleClickBound = (ev: MouseEvent) => this.handleCanvasClick(ev);

    document.addEventListener('visibilitychange', this.handleVisibilityBound);
    this.canvas.addEventListener('click', this.handleClickBound);
    this.startLoop();
  }

  private preloadSprites(): void {
    for (const spec of AQUARIUM_SPECIES) {
      const img = new Image();
      img.decoding = 'async';
      img.src = spec.spriteUrl;
      this.sprites.set(spec.id, img);
    }
  }

  private initScenery(): void {
    // Graceful left & right aquascape plant clusters framing an open center swimming lane
    this.plants = [
      { xRatio: 0.06, heightRatio: 0.52, widthPx: 11, phase: 0.2, freq: 1.05, hueShift: -6, leaves: 5 },
      { xRatio: 0.11, heightRatio: 0.64, widthPx: 13, phase: 1.4, freq: 0.92, hueShift: 4, leaves: 6 },
      { xRatio: 0.17, heightRatio: 0.42, widthPx: 10, phase: 2.5, freq: 1.18, hueShift: 10, leaves: 4 },
      { xRatio: 0.23, heightRatio: 0.30, widthPx: 9, phase: 3.1, freq: 1.25, hueShift: -2, leaves: 3 },
      { xRatio: 0.78, heightRatio: 0.34, widthPx: 10, phase: 0.8, freq: 1.14, hueShift: 6, leaves: 4 },
      { xRatio: 0.85, heightRatio: 0.56, widthPx: 12, phase: 2.1, freq: 0.98, hueShift: -4, leaves: 5 },
      { xRatio: 0.92, heightRatio: 0.48, widthPx: 11, phase: 3.8, freq: 1.08, hueShift: 8, leaves: 5 },
    ];

    const pebbleTones = ['#8b7b66', '#6e6456', '#a4937c', '#5e5850', '#96866f', '#7a7063'];
    this.pebbles = [];
    for (let i = 0; i < 16; i += 1) {
      this.pebbles.push({
        xRatio: 0.04 + (i / 15) * 0.92 + ((i % 3) - 1) * 0.015,
        yOffsetPx: 4 + (i % 4) * 3.5,
        rx: 6 + (i % 5) * 3.2,
        ry: 3 + (i % 3) * 1.6,
        rot: ((i % 7) - 3) * 0.12,
        tone: pebbleTones[i % pebbleTones.length],
      });
    }

    this.bubbles = [];
    for (let i = 0; i < 14; i += 1) {
      this.bubbles.push({
        x: Math.random() * this.width,
        y: Math.random() * this.height,
        r: 1.2 + Math.random() * 2.4,
        vy: 14 + Math.random() * 18,
        wobblePhase: Math.random() * TAU,
        wobbleFreq: 1.6 + Math.random() * 1.4,
        color: '#e0f2fe',
        alpha: 0.22 + Math.random() * 0.32,
      });
    }
  }

  public resizeToCanvas(): void {
    const rect = this.canvas.getBoundingClientRect();
    const nextW = Math.max(180, Math.round(rect.width || this.width));
    const nextH = Math.max(120, Math.round(rect.height || this.height));
    const prevW = this.width;
    const prevH = this.height;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    if (
      this.canvas.width !== Math.round(nextW * this.dpr) ||
      this.canvas.height !== Math.round(nextH * this.dpr)
    ) {
      this.width = nextW;
      this.height = nextH;
      this.canvas.width = Math.round(nextW * this.dpr);
      this.canvas.height = Math.round(nextH * this.dpr);

      // Proportionally remap swimmer positions when the tank scales so fish never clump on one side
      if (prevW > 0 && prevH > 0 && (prevW !== nextW || prevH !== nextH)) {
        const sx = nextW / prevW;
        const sy = nextH / prevH;
        for (const sw of this.swimmers) {
          sw.x = Math.max(30, Math.min(nextW - 30, sw.x * sx));
          sw.y = Math.max(28, Math.min(nextH - 22, sw.y * sy));
          sw.targetX = Math.max(34, Math.min(nextW - 34, sw.targetX * sx));
          sw.targetY = Math.max(28, Math.min(nextH - 22, sw.targetY * sy));
        }
      }
    }
  }

  public setShowLabels(show: boolean): void {
    this.showLabels = show;
  }

  public setVisible(visible: boolean): void {
    this.windowVisible = visible;
    this.handleVisibilityBound();
  }

  public setShowCrownDecor(show: boolean): void {
    this.showCrownDecor = show;
  }

  public syncFishList(entries: AquariumFishEntry[]): void {
    const bySpecies = new Map<AquariumSpeciesId, Swimmer>();
    for (const sw of this.swimmers) {
      bySpecies.set(sw.speciesId, sw);
    }

    const nextSwimmers: Swimmer[] = [];
    for (let idx = 0; idx < entries.length; idx += 1) {
      const entry = entries[idx];
      const existing = bySpecies.get(entry.speciesId);
      if (existing) {
        existing.uid = entry.uid;
        existing.entry = entry;
        nextSwimmers.push(existing);
      } else {
        nextSwimmers.push(this.createSwimmer(entry, idx, entries.length));
      }
    }
    this.swimmers = nextSwimmers;
  }

  private createSwimmer(entry: AquariumFishEntry, idx: number, total: number): Swimmer {
    const spec = AQUARIUM_SPECIES_MAP[entry.speciesId];
    const laneFrac = total <= 1 ? 0.5 : (idx + 0.5) / Math.max(1, total);
    const x = this.width * (0.14 + ((laneFrac * 0.72 + (idx % 2) * 0.11) % 0.74));
    const yFrac = spec.isBottomWalker
      ? spec.layerMinY + (spec.layerMaxY - spec.layerMinY) * 0.5
      : spec.layerMinY + ((idx * 0.37) % 1) * (spec.layerMaxY - spec.layerMinY);
    const y = this.height * yFrac;
    const facing = idx % 2 === 0 ? 1 : -1;
    const sw: Swimmer = {
      uid: entry.uid,
      speciesId: entry.speciesId,
      entry,
      x,
      y,
      vx: facing * spec.swimSpeed * 0.45,
      vy: 0,
      targetX: x,
      targetY: y,
      facing,
      dirScale: facing > 0 ? -1 : 1,
      swimPhase: Math.random() * TAU,
      bobPhase: Math.random() * TAU,
      pauseTimer: 0.2 + Math.random() * 0.6,
      puffAmount: 0,
      pokeGlow: 0,
      hopOffset: 0,
      hopVel: 0,
      entering: 0,
      enterStartX: x,
      enterStartY: y,
      enterEndX: x,
      enterEndY: y,
    };
    this.pickTarget(sw);
    return sw;
  }

  /**
   * Plays a lively splash-in arrival arc for a newly caught fish!
   * When the aquarium is docked on the RIGHT of the cat, fish splashes in from the LEFT water edge
   * (and vice-versa when docked on the LEFT).
   */
  public splashInFish(entry: AquariumFishEntry, dockSide: AquariumDockSide): void {
    const spec = AQUARIUM_SPECIES_MAP[entry.speciesId];
    let sw = this.swimmers.find((s) => s.speciesId === entry.speciesId);
    if (!sw) {
      sw = this.createSwimmer(entry, 0, Math.max(1, this.swimmers.length + 1));
      this.swimmers.unshift(sw);
    } else {
      sw.uid = entry.uid;
      sw.entry = entry;
    }

    const fromLeft = dockSide === 'right';
    const startX = fromLeft ? this.width * 0.16 : this.width * 0.84;
    const startY = this.height * 0.09;
    const endX = fromLeft ? this.width * 0.44 : this.width * 0.56;
    const endY = this.height * ((spec.layerMinY + spec.layerMaxY) * 0.5);

    sw.entering = 1.0;
    sw.enterStartX = startX;
    sw.enterStartY = startY;
    sw.enterEndX = endX;
    sw.enterEndY = endY;
    sw.x = startX;
    sw.y = startY;
    sw.facing = fromLeft ? 1 : -1;
    sw.dirScale = sw.facing > 0 ? -1 : 1;
    sw.pokeGlow = 1.0;
    if (entry.speciesId === 'puffer') {
      sw.puffAmount = 0.85;
    }

    this.splashes.push({
      x: startX,
      y: this.height * 0.12,
      radius: 4,
      maxRadius: 34,
      alpha: 0.92,
      color: spec.bubbleColor,
    });
    this.spawnBubbleBurst(startX, startY + 12, 10, spec.bubbleColor);
  }

  public pokeSpecies(speciesId: AquariumSpeciesId): void {
    const sw = this.swimmers.find((s) => s.speciesId === speciesId);
    if (!sw) return;
    this.triggerSwimmerPoke(sw);
  }

  private triggerSwimmerPoke(sw: Swimmer): void {
    const spec = AQUARIUM_SPECIES_MAP[sw.speciesId];
    sw.pokeGlow = 1.0;
    if (sw.speciesId === 'puffer') {
      sw.puffAmount = 1.0;
    }
    if (spec.isBottomWalker) {
      sw.hopVel = -140;
    } else {
      sw.pauseTimer = 0;
      this.pickTarget(sw);
      sw.vx *= 1.65;
    }
    this.spawnBubbleBurst(sw.x, sw.y - 6, 7, spec.bubbleColor);
  }

  private spawnBubbleBurst(x: number, y: number, count: number, color: string): void {
    for (let i = 0; i < count; i += 1) {
      this.bubbles.push({
        x: x + (Math.random() - 0.5) * 26,
        y: y + (Math.random() - 0.5) * 14,
        r: 1.6 + Math.random() * 3.1,
        vy: 24 + Math.random() * 28,
        wobblePhase: Math.random() * TAU,
        wobbleFreq: 2.2 + Math.random() * 2.0,
        color,
        alpha: 0.65 + Math.random() * 0.3,
      });
    }
    if (this.bubbles.length > 64) {
      this.bubbles.splice(0, this.bubbles.length - 64);
    }
  }

  private pickTarget(sw: Swimmer): void {
    const spec = AQUARIUM_SPECIES_MAP[sw.speciesId];
    const marginX = Math.max(36, Math.min(this.width * 0.22, this.getSwimmerRenderWidth(sw) * 0.55));
    const minX = marginX;
    const maxX = Math.max(minX + 12, this.width - marginX);
    const minY = this.height * spec.layerMinY;
    const maxY = this.height * spec.layerMaxY;

    // Anti-clump sampling: test 4 candidates and choose the one farthest from other swimmers
    let bestX = minX + Math.random() * (maxX - minX);
    let bestY = minY + Math.random() * (maxY - minY);
    let bestScore = -1;

    for (let i = 0; i < 4; i += 1) {
      const cx = minX + Math.random() * (maxX - minX);
      const cy = minY + Math.random() * (maxY - minY);
      let nearestSq = Infinity;
      for (const other of this.swimmers) {
        if (other === sw) continue;
        const dx = cx - other.x;
        const dy = cy - other.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < nearestSq) nearestSq = d2;
      }
      const distFromSelf = Math.abs(cx - sw.x);
      const score = Math.min(nearestSq, 14000) + distFromSelf * 18;
      if (score > bestScore) {
        bestScore = score;
        bestX = cx;
        bestY = cy;
      }
    }

    sw.targetX = bestX;
    sw.targetY = spec.isBottomWalker ? this.height * 0.855 : bestY;
  }

  private getDensityScale(): number {
    const n = this.swimmers.length;
    const baseWidthRatio = Math.min(1.24, Math.max(0.72, this.width / 364));
    if (n <= 4) return baseWidthRatio * 1.02;
    if (n <= 8) return baseWidthRatio * 0.92;
    if (n <= 12) return baseWidthRatio * 0.82;
    return baseWidthRatio * 0.72;
  }

  private getSwimmerRenderWidth(sw: Swimmer): number {
    const spec = AQUARIUM_SPECIES_MAP[sw.speciesId];
    const puffMul = 1 + sw.puffAmount * 0.35;
    return spec.tankWidthPx * this.getDensityScale() * puffMul;
  }

  private handleCanvasClick(ev: MouseEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    const mx = ev.clientX - rect.left;
    const my = ev.clientY - rect.top;

    // Hit-test from top-most drawn swimmer backward
    for (let i = this.swimmers.length - 1; i >= 0; i -= 1) {
      const sw = this.swimmers[i];
      const rw = this.getSwimmerRenderWidth(sw);
      const img = this.sprites.get(sw.speciesId);
      const aspect = img && img.naturalWidth > 0 ? img.naturalHeight / img.naturalWidth : 0.62;
      const rh = Math.max(26, rw * aspect);
      const hitRx = Math.max(26, rw * 0.56);
      const hitRy = Math.max(22, rh * 0.62);
      const cy = sw.y + sw.hopOffset;
      const dx = (mx - sw.x) / hitRx;
      const dy = (my - cy) / hitRy;
      if (dx * dx + dy * dy <= 1.0) {
        this.triggerSwimmerPoke(sw);
        this.onFishClicked?.(sw.entry, mx, my);
        return;
      }
    }
  }

  private startLoop(): void {
    if (this.destroyed || this.rafId !== null || !this.windowVisible || document.hidden) return;
    this.lastTs = performance.now();
    const tick = (now: number) => {
      if (this.destroyed) return;
      const rawDt = (now - this.lastTs) / 1000;
      this.lastTs = now;
      const dt = Math.max(0.001, Math.min(0.05, rawDt));

      if (now - this.lastThemeCheckMs > 15000) {
        this.lastThemeCheckMs = now;
        this.theme = resolveAquariumThemeByClock();
      }

      this.update(dt);
      this.render();
      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private pauseLoop(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private update(dt: number): void {
    // Incremental phase accumulation (zero dynamic-frequency chirp bugs!)
    this.surfacePhase = (this.surfacePhase + dt * 1.45) % (TAU * 100);
    this.causticPhase = (this.causticPhase + dt * 0.72) % (TAU * 100);
    this.crownSparklePhase = (this.crownSparklePhase + dt * 2.1) % (TAU * 100);

    for (const p of this.plants) {
      p.phase = (p.phase + dt * p.freq) % (TAU * 100);
    }

    // Spawn ambient bubbles periodically
    this.bubbleSpawnAccum += dt;
    if (this.bubbleSpawnAccum > 0.45 && this.bubbles.length < 36) {
      this.bubbleSpawnAccum = 0;
      const side = Math.random() < 0.5 ? 0.12 + Math.random() * 0.14 : 0.74 + Math.random() * 0.16;
      this.bubbles.push({
        x: this.width * side,
        y: this.height * 0.88,
        r: 1.1 + Math.random() * 2.2,
        vy: 15 + Math.random() * 18,
        wobblePhase: Math.random() * TAU,
        wobbleFreq: 1.6 + Math.random() * 1.5,
        color: '#e0f2fe',
        alpha: 0.25 + Math.random() * 0.3,
      });
    }

    for (let i = this.bubbles.length - 1; i >= 0; i -= 1) {
      const b = this.bubbles[i];
      b.y -= b.vy * dt;
      b.wobblePhase = (b.wobblePhase + dt * b.wobbleFreq) % (TAU * 100);
      b.x += Math.sin(b.wobblePhase) * 9 * dt;
      if (b.y < this.height * 0.08) {
        this.bubbles.splice(i, 1);
      }
    }

    for (let i = this.splashes.length - 1; i >= 0; i -= 1) {
      const sp = this.splashes[i];
      sp.radius += (sp.maxRadius - sp.radius) * Math.min(1, dt * 6.5);
      sp.alpha -= dt * 1.65;
      if (sp.alpha <= 0.01) {
        this.splashes.splice(i, 1);
      }
    }

    // Update swimmers
    for (const sw of this.swimmers) {
      const spec = AQUARIUM_SPECIES_MAP[sw.speciesId];
      sw.pokeGlow = Math.max(0, sw.pokeGlow - dt * 1.1);
      sw.puffAmount = Math.max(0, sw.puffAmount - dt * 0.36);

      if (sw.hopOffset < 0 || sw.hopVel !== 0) {
        sw.hopOffset += sw.hopVel * dt;
        sw.hopVel += 420 * dt;
        if (sw.hopOffset >= 0) {
          sw.hopOffset = 0;
          sw.hopVel = 0;
        }
      }

      if (sw.entering > 0) {
        sw.entering = Math.max(0, sw.entering - dt * 1.55);
        const t = 1 - sw.entering;
        const ease = 1 - Math.pow(1 - t, 3);
        sw.x = sw.enterStartX + (sw.enterEndX - sw.enterStartX) * ease;
        sw.y = sw.enterStartY + (sw.enterEndY - sw.enterStartY) * ease - Math.sin(t * Math.PI) * 18;
        sw.swimPhase = (sw.swimPhase + dt * Math.max(3.5, spec.waveFreq * 1.35)) % (TAU * 100);
        if (sw.entering === 0) {
          this.pickTarget(sw);
        }
        continue;
      }

      const dx = sw.targetX - sw.x;
      const dy = sw.targetY - sw.y;
      const dist = Math.hypot(dx, dy);

      if (sw.pauseTimer > 0) {
        sw.pauseTimer = Math.max(0, sw.pauseTimer - dt);
        sw.vx *= Math.pow(0.18, dt);
        sw.vy *= Math.pow(0.18, dt);
        if (sw.pauseTimer === 0) {
          this.pickTarget(sw);
        }
      } else if (dist < 14) {
        sw.pauseTimer = spec.isBottomWalker ? 1.4 + Math.random() * 2.2 : 0.4 + Math.random() * 1.2;
      } else {
        const speedMul = 1 + sw.pokeGlow * 0.7;
        const desiredVx = (dx / dist) * spec.swimSpeed * speedMul;
        const desiredVy = spec.isBottomWalker ? 0 : (dy / dist) * spec.swimSpeed * 0.55 * speedMul;
        const blend = Math.min(1, dt * 2.8);
        sw.vx += (desiredVx - sw.vx) * blend;
        sw.vy += (desiredVy - sw.vy) * blend;
      }

      sw.x += sw.vx * dt;
      sw.y += sw.vy * dt;

      if (spec.isBottomWalker) {
        sw.y = this.height * 0.855;
      } else {
        const minY = this.height * Math.max(0.14, spec.layerMinY - 0.04);
        const maxY = this.height * Math.min(0.82, spec.layerMaxY + 0.04);
        sw.y = Math.max(minY, Math.min(maxY, sw.y));
      }

      const margin = 24;
      if (sw.x < margin) {
        sw.x = margin;
        sw.vx = Math.abs(sw.vx);
        this.pickTarget(sw);
      } else if (sw.x > this.width - margin) {
        sw.x = this.width - margin;
        sw.vx = -Math.abs(sw.vx);
        this.pickTarget(sw);
      }

      if (Math.abs(sw.vx) > 3.5) {
        sw.facing = sw.vx > 0 ? 1 : -1;
      }
      // Sprites are painted facing LEFT by default -> dirScale = +1 faces left, -1 flips right
      const targetDirScale = sw.facing > 0 ? -1 : 1;
      sw.dirScale += (targetDirScale - sw.dirScale) * Math.min(1, dt * 7.5);

      const speedRatio = Math.min(1.8, Math.hypot(sw.vx, sw.vy) / Math.max(12, spec.swimSpeed));
      const dynamicWaveFreq = spec.waveFreq * (0.65 + speedRatio * 0.55);
      sw.swimPhase = (sw.swimPhase + dt * dynamicWaveFreq) % (TAU * 100);
      sw.bobPhase = (sw.bobPhase + dt * 1.4) % (TAU * 100);
    }
  }

  private render(): void {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.clearRect(0, 0, w, h);

    this.drawWaterBackdrop(ctx, w, h);
    this.drawCaustics(ctx, w, h);
    this.drawBackPlants(ctx, w, h);
    this.drawSubstrateAndPebbles(ctx, w, h);
    if (this.showCrownDecor) {
      this.drawSunkenCrown(ctx, w, h);
    }

    // Pass 1: Swimming species (skip bottom walkers to avoid double-drawing!)
    const swimmersSorted = [...this.swimmers].sort((a, b) => a.y - b.y);
    for (const sw of swimmersSorted) {
      if (AQUARIUM_SPECIES_MAP[sw.speciesId].isBottomWalker) continue;
      this.drawSwimmer(ctx, sw);
    }

    // Pass 2: Seabed walkers (e.g. Slacking Crab) rendered cleanly on top of substrate
    for (const sw of swimmersSorted) {
      if (!AQUARIUM_SPECIES_MAP[sw.speciesId].isBottomWalker) continue;
      this.drawSwimmer(ctx, sw);
    }

    this.drawBubblesAndSplashes(ctx);
    this.drawWaterSurface(ctx, w, h);
    this.drawGlassSheen(ctx, w, h);

    if (this.showLabels && this.swimmers.length > 0) {
      this.drawAllFishNameplates(ctx, w, h);
    } else if (this.swimmers.length === 0) {
      this.drawEmptyHint(ctx, w, h);
    }

    ctx.restore();
  }

  private drawWaterBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    if (this.theme === 'day') {
      grad.addColorStop(0, 'rgba(30, 128, 174, 0.84)');
      grad.addColorStop(0.45, 'rgba(17, 88, 130, 0.88)');
      grad.addColorStop(1, 'rgba(10, 48, 78, 0.94)');
    } else if (this.theme === 'sunset') {
      grad.addColorStop(0, 'rgba(154, 92, 96, 0.84)');
      grad.addColorStop(0.35, 'rgba(54, 72, 114, 0.88)');
      grad.addColorStop(1, 'rgba(16, 34, 62, 0.95)');
    } else {
      grad.addColorStop(0, 'rgba(13, 38, 68, 0.88)');
      grad.addColorStop(0.5, 'rgba(9, 28, 54, 0.92)');
      grad.addColorStop(1, 'rgba(5, 16, 36, 0.96)');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle sunlight / moonlight shafts from top surface
    const rayColor =
      this.theme === 'day'
        ? 'rgba(186, 238, 255, 0.08)'
        : this.theme === 'sunset'
          ? 'rgba(253, 186, 116, 0.08)'
          : 'rgba(147, 197, 253, 0.05)';
    ctx.fillStyle = rayColor;
    for (let i = 0; i < 3; i += 1) {
      const sway = Math.sin(this.causticPhase + i * 2.1) * 16;
      const rx = w * (0.22 + i * 0.28) + sway;
      ctx.beginPath();
      ctx.moveTo(rx - 22, 0);
      ctx.lineTo(rx + 22, 0);
      ctx.lineTo(rx + 56, h * 0.86);
      ctx.lineTo(rx - 10, h * 0.86);
      ctx.closePath();
      ctx.fill();
    }
  }

  private drawCaustics(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const alpha = this.theme === 'day' ? 0.09 : this.theme === 'sunset' ? 0.07 : 0.04;
    ctx.strokeStyle = `rgba(224, 247, 255, ${alpha})`;
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 4; i += 1) {
      const y = h * (0.14 + i * 0.14);
      ctx.beginPath();
      for (let x = 0; x <= w; x += 24) {
        const wave = Math.sin(this.causticPhase * 1.4 + x * 0.028 + i * 1.5) * 4.5;
        if (x === 0) ctx.moveTo(x, y + wave);
        else ctx.lineTo(x, y + wave);
      }
      ctx.stroke();
    }
  }

  private drawBackPlants(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const baseY = h * 0.91;
    for (const p of this.plants) {
      const x = w * p.xRatio;
      const bladeH = h * p.heightRatio;
      const sway = Math.sin(p.phase) * 9.5;
      const tipX = x + sway;
      const tipY = baseY - bladeH;
      const color =
        this.theme === 'night'
          ? `hsl(${152 + p.hueShift}, 46%, 24%)`
          : this.theme === 'sunset'
            ? `hsl(${142 + p.hueShift}, 45%, 28%)`
            : `hsl(${146 + p.hueShift}, 52%, 34%)`;

      ctx.strokeStyle = color;
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x, baseY);
      ctx.quadraticCurveTo(x + sway * 0.45, baseY - bladeH * 0.52, tipX, tipY);
      ctx.stroke();

      ctx.fillStyle = color;
      for (let i = 1; i <= p.leaves; i += 1) {
        const t = i / (p.leaves + 0.5);
        const lx = x + sway * (t * t);
        const ly = baseY - bladeH * t;
        const side = i % 2 === 0 ? 1 : -1;
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(side * 0.52 + sway * 0.015);
        ctx.beginPath();
        ctx.ellipse(side * (p.widthPx * 0.48), 0, p.widthPx * 0.52, p.widthPx * 0.24, 0, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  private drawSubstrateAndPebbles(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const floorY = h * 0.875;
    const sandGrad = ctx.createLinearGradient(0, floorY - 8, 0, h);
    if (this.theme === 'night') {
      sandGrad.addColorStop(0, '#2a3748');
      sandGrad.addColorStop(1, '#1a2330');
    } else if (this.theme === 'sunset') {
      sandGrad.addColorStop(0, '#6a5b4f');
      sandGrad.addColorStop(1, '#433830');
    } else {
      sandGrad.addColorStop(0, '#968267');
      sandGrad.addColorStop(1, '#635340');
    }

    ctx.fillStyle = sandGrad;
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, floorY + 2);
    ctx.quadraticCurveTo(w * 0.25, floorY - 5, w * 0.5, floorY + 1);
    ctx.quadraticCurveTo(w * 0.78, floorY + 6, w, floorY - 2);
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    for (const pb of this.pebbles) {
      ctx.save();
      ctx.translate(w * pb.xRatio, floorY + pb.yOffsetPx);
      ctx.rotate(pb.rot);
      ctx.fillStyle = pb.tone;
      ctx.globalAlpha = this.theme === 'night' ? 0.52 : 0.76;
      ctx.beginPath();
      ctx.ellipse(0, 0, pb.rx, pb.ry, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawSunkenCrown(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const cx = w * 0.84;
    const cy = h * 0.855;
    const pulse = 0.7 + Math.sin(this.crownSparklePhase) * 0.3;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.1);

    // Warm golden seabed glow
    const glow = ctx.createRadialGradient(0, -4, 2, 0, -4, 28);
    glow.addColorStop(0, `rgba(250, 204, 21, ${0.42 * pulse})`);
    glow.addColorStop(1, 'rgba(250, 204, 21, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, -4, 28, 0, TAU);
    ctx.fill();

    // Crown silhouette
    const goldGrad = ctx.createLinearGradient(-12, -16, 12, 4);
    goldGrad.addColorStop(0, '#fef08a');
    goldGrad.addColorStop(0.5, '#f59e0b');
    goldGrad.addColorStop(1, '#b45309');
    ctx.fillStyle = goldGrad;
    ctx.beginPath();
    ctx.moveTo(-11, 2);
    ctx.lineTo(-13, -10);
    ctx.lineTo(-5, -4);
    ctx.lineTo(0, -14);
    ctx.lineTo(5, -4);
    ctx.lineTo(13, -10);
    ctx.lineTo(11, 2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 251, 235, 0.7)';
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // Tiny ruby center gem
    ctx.fillStyle = '#fb7185';
    ctx.beginPath();
    ctx.arc(0, -3, 2.2, 0, TAU);
    ctx.fill();

    // Twinkling sparkle star
    const sx = 9;
    const sy = -14;
    const starR = 2.8 * pulse;
    ctx.strokeStyle = `rgba(254, 249, 195, ${0.85 * pulse})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(sx - starR, sy);
    ctx.lineTo(sx + starR, sy);
    ctx.moveTo(sx, sy - starR);
    ctx.lineTo(sx, sy + starR);
    ctx.stroke();

    ctx.restore();
  }

  private drawSwimmer(ctx: CanvasRenderingContext2D, sw: Swimmer): void {
    const spec = AQUARIUM_SPECIES_MAP[sw.speciesId];
    const img = this.sprites.get(sw.speciesId);
    const rw = this.getSwimmerRenderWidth(sw);
    const bobY = spec.isBottomWalker ? 0 : Math.sin(sw.bobPhase) * 2.4;
    const cx = sw.x;
    const cy = sw.y + bobY + sw.hopOffset;

    ctx.save();
    ctx.translate(cx, cy);

    // Special ambient light effects behind sprite
    if (sw.speciesId === 'angler') {
      const lanternX = sw.dirScale * (-rw * 0.42);
      const lanternY = -rw * 0.16;
      const intensity = this.theme === 'night' ? 0.65 : this.theme === 'sunset' ? 0.48 : 0.34;
      const boost = intensity + sw.pokeGlow * 0.35;
      const glow = ctx.createRadialGradient(lanternX, lanternY, 2, lanternX, lanternY, rw * 0.62);
      glow.addColorStop(0, `rgba(254, 240, 138, ${Math.min(0.92, boost)})`);
      glow.addColorStop(0.42, `rgba(251, 191, 36, ${boost * 0.48})`);
      glow.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(lanternX, lanternY, rw * 0.62, 0, TAU);
      ctx.fill();
    } else if (sw.speciesId === 'narwhal' || sw.speciesId === 'manta' || sw.speciesId === 'oarfish' || sw.speciesId === 'arowana') {
      const auraAlpha = (this.theme === 'night' ? 0.24 : 0.14) + sw.pokeGlow * 0.28;
      const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, rw * 0.56);
      glow.addColorStop(0, this.hexToRgba(spec.rarityColor, auraAlpha));
      glow.addColorStop(1, this.hexToRgba(spec.rarityColor, 0));
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, rw * 0.56, 0, TAU);
      ctx.fill();
    } else if (sw.pokeGlow > 0.05) {
      const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, rw * 0.52);
      glow.addColorStop(0, this.hexToRgba(spec.bubbleColor, sw.pokeGlow * 0.36));
      glow.addColorStop(1, this.hexToRgba(spec.bubbleColor, 0));
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, rw * 0.52, 0, TAU);
      ctx.fill();
    }

    if (img && img.complete && img.naturalWidth > 0) {
      const aspect = img.naturalHeight / img.naturalWidth;
      const rh = rw * aspect;

      if (spec.isBottomWalker) {
        // Crabs walk sideways without horizontal mirror-flipping so the wooden sign NEVER flips backward!
        const moveRatio = sw.vx / Math.max(12, spec.swimSpeed);
        const waddle = Math.abs(sw.vx) > 2 ? Math.sin(sw.bobPhase * 4.2) * 0.055 : Math.sin(sw.bobPhase * 1.6) * 0.022;
        ctx.rotate(waddle + moveRatio * 0.04);
        ctx.drawImage(img, -rw * 0.5, -rh * 0.5, rw, rh);
        if (sw.speciesId === 'crab') {
          drawCrabSignText(ctx, rw, rh, this.getLocale());
        }
      } else {
        const pitch = Math.max(-0.22, Math.min(0.22, (sw.vy / Math.max(20, spec.swimSpeed)) * 0.28));
        ctx.rotate(pitch * (sw.dirScale < 0 ? 1 : -1));
        ctx.scale(sw.dirScale, 1);

        // 24-strip S-wave swimming deformation (head anchored near left, tail waves smoothly to right)
        const srcStripW = img.naturalWidth / STRIP_COUNT;
        const dstStripW = rw / STRIP_COUNT;
        const amp = spec.waveAmpPx * this.getDensityScale() * (1 + sw.pokeGlow * 0.55);

        for (let i = 0; i < STRIP_COUNT; i += 1) {
          const frac = i / (STRIP_COUNT - 1); // 0 = nose, 1 = tail tip
          const envelope = Math.pow(frac, 1.45);
          const waveY = Math.sin(sw.swimPhase - frac * 3.8) * amp * envelope;
          ctx.drawImage(
            img,
            i * srcStripW,
            0,
            srcStripW + 0.6,
            img.naturalHeight,
            -rw * 0.5 + i * dstStripW,
            -rh * 0.5 + waveY,
            dstStripW + 0.65,
            rh,
          );
        }
      }
    } else {
      // Lightweight fallback badge while image decodes on very first frame
      ctx.font = `${Math.round(rw * 0.36)}px "Segoe UI Emoji", "Apple Color Emoji", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(spec.emoji, 0, 0);
    }

    ctx.restore();
  }

  private drawBubblesAndSplashes(ctx: CanvasRenderingContext2D): void {
    for (const b of this.bubbles) {
      ctx.save();
      ctx.globalAlpha = b.alpha;
      ctx.strokeStyle = b.color;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, TAU);
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = b.alpha * 0.75;
      ctx.beginPath();
      ctx.arc(b.x - b.r * 0.3, b.y - b.r * 0.3, Math.max(0.5, b.r * 0.28), 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    for (const sp of this.splashes) {
      ctx.save();
      ctx.strokeStyle = this.hexToRgba(sp.color, sp.alpha);
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.ellipse(sp.x, sp.y, sp.radius, sp.radius * 0.32, 0, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawWaterSurface(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const surfaceY = h * 0.085;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(w, 0);
    ctx.lineTo(w, surfaceY);
    for (let x = w; x >= 0; x -= 16) {
      const wy = surfaceY + Math.sin(this.surfacePhase + x * 0.045) * 2.2;
      ctx.lineTo(x, wy);
    }
    ctx.closePath();
    ctx.fillStyle =
      this.theme === 'day'
        ? 'rgba(219, 244, 255, 0.20)'
        : this.theme === 'sunset'
          ? 'rgba(254, 215, 170, 0.16)'
          : 'rgba(147, 197, 253, 0.12)';
    ctx.fill();

    // Bright meniscus highlight line
    ctx.strokeStyle =
      this.theme === 'night'
        ? 'rgba(186, 230, 253, 0.36)'
        : 'rgba(240, 249, 255, 0.56)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 14) {
      const wy = surfaceY + Math.sin(this.surfacePhase + x * 0.045) * 2.2;
      if (x === 0) ctx.moveTo(x, wy);
      else ctx.lineTo(x, wy);
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawGlassSheen(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    // Diagonal ultra-clear ADA glass reflection
    ctx.save();
    const sheen = ctx.createLinearGradient(0, 0, w * 0.55, h * 0.7);
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.10)');
    sheen.addColorStop(0.28, 'rgba(255, 255, 255, 0.03)');
    sheen.addColorStop(0.6, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, w, h);

    // Subtle crisp glass inner rim
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.22)';
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
    ctx.restore();
  }

  /**
   * 2D anti-overlap clean floating nameplates: shows ONLY short species name + rarity color dot
   * (zero probability numbers!), automatically nudging colliding labels vertically/horizontally.
   */
  private drawAllFishNameplates(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const isEn = !this.getLocale().toLowerCase().startsWith('zh');
    ctx.save();
    ctx.font = '600 10.5px "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif';
    ctx.textBaseline = 'middle';

    interface PillBox {
      x: number;
      y: number;
      pw: number;
      ph: number;
      text: string;
      dotColor: string;
    }

    const boxes: PillBox[] = [];
    const ph = 18;

    for (const sw of this.swimmers) {
      const spec = AQUARIUM_SPECIES_MAP[sw.speciesId];
      const rw = this.getSwimmerRenderWidth(sw);
      const img = this.sprites.get(sw.speciesId);
      const aspect = img && img.naturalWidth > 0 ? img.naturalHeight / img.naturalWidth : 0.58;
      const rh = rw * aspect;

      const labelText = isEn ? spec.shortEn : spec.shortZh;
      const tw = ctx.measureText(labelText).width;
      const pw = Math.ceil(tw + 20);
      const desiredX = Math.max(6, Math.min(w - pw - 6, sw.x - pw * 0.5));
      const desiredY = Math.max(
        26,
        Math.min(h - ph - 8, sw.y + sw.hopOffset - rh * 0.52 - ph - 2),
      );

      boxes.push({
        x: desiredX,
        y: desiredY,
        pw,
        ph,
        text: labelText,
        dotColor: spec.rarityColor,
      });
    }

    // Simple 4-pass AABB separation solver so no two nameplates overlap
    for (let pass = 0; pass < 4; pass += 1) {
      for (let i = 0; i < boxes.length; i += 1) {
        for (let j = i + 1; j < boxes.length; j += 1) {
          const a = boxes[i];
          const b = boxes[j];
          const overlapX = Math.min(a.x + a.pw, b.x + b.pw) - Math.max(a.x, b.x) + 4;
          const overlapY = Math.min(a.y + a.ph, b.y + b.ph) - Math.max(a.y, b.y) + 3;
          if (overlapX > 0 && overlapY > 0) {
            const shiftY = overlapY * 0.55;
            if (a.y <= b.y) {
              a.y = Math.max(24, a.y - shiftY);
              b.y = Math.min(h - ph - 6, b.y + shiftY);
            } else {
              b.y = Math.max(24, b.y - shiftY);
              a.y = Math.min(h - ph - 6, a.y + shiftY);
            }
          }
        }
      }
    }

    for (const box of boxes) {
      this.fillRoundedRect(ctx, box.x, box.y, box.pw, box.ph, 9, 'rgba(9, 18, 32, 0.72)');
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 0.8;
      this.strokeRoundedRect(ctx, box.x, box.y, box.pw, box.ph, 9);

      ctx.fillStyle = box.dotColor;
      ctx.beginPath();
      ctx.arc(box.x + 8.5, box.y + box.ph * 0.5, 2.8, 0, TAU);
      ctx.fill();

      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'left';
      ctx.fillText(box.text, box.x + 14.5, box.y + box.ph * 0.5 + 0.5);
    }

    ctx.restore();
  }

  private drawEmptyHint(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const isEn = !this.getLocale().toLowerCase().startsWith('zh');
    const text = isEn ? 'Fish you catch will swim here 🎣' : '钓到的鱼儿会自动游进这里 🎣';
    ctx.save();
    ctx.font = '500 12px "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(text).width;
    const pw = tw + 24;
    const ph = 28;
    const x = (w - pw) * 0.5;
    const y = h * 0.48 - ph * 0.5;
    this.fillRoundedRect(ctx, x, y, pw, ph, 14, 'rgba(9, 20, 36, 0.56)');
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.22)';
    ctx.lineWidth = 1;
    this.strokeRoundedRect(ctx, x, y, pw, ph, 14);
    ctx.fillStyle = 'rgba(224, 242, 254, 0.88)';
    ctx.fillText(text, w * 0.5, h * 0.48 + 0.5);
    ctx.restore();
  }

  private fillRoundedRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    fill: string,
  ): void {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  }

  private strokeRoundedRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
  ): void {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.stroke();
  }

  private hexToRgba(hex: string, alpha: number): string {
    const clean = hex.replace('#', '');
    const num = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  public dispose(): void {
    this.destroyed = true;
    this.pauseLoop();
    this.resizeObserver?.disconnect();
    document.removeEventListener('visibilitychange', this.handleVisibilityBound);
    this.canvas.removeEventListener('click', this.handleClickBound);
  }
}
