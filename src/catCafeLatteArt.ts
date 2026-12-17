import * as THREE from 'three';
import type { CafeDrinkSpec, CafeLatteArtStyle } from './catCafeTypes';

/**
 * Renders one of the 5 signature KuroCat Café latte art patterns onto a square 2D canvas.
 * High-contrast, chunky strokes ensure crystal-clear readability both on the 3D mug foam
 * and inside the zoomed-in interactive top-down latte-art studio.
 */
export function drawSignatureLatteArt(
  ctx: CanvasRenderingContext2D,
  size: number,
  style: CafeLatteArtStyle,
  opts: {
    liquidHex: string;
    foamHex: string;
    progress?: number; // 0..1 progressive bloom
    guideOnly?: boolean; // faint dashed guide template for interactive tracing
    includeBaseDisc?: boolean; // fill full circular coffee surface (for 2D loupe / zoomed canvas)
  },
): void {
  const { liquidHex, foamHex, progress = 1, guideOnly = false, includeBaseDisc = false } = opts;
  const r = size * 0.5;
  const cx = r;
  const cy = r;

  ctx.save();
  if (includeBaseDisc) {
    // Rich warm crema radial gradient inside the top-down cup
    const bg = ctx.createRadialGradient(cx, cy, size * 0.06, cx, cy, r);
    bg.addColorStop(0, liquidHex);
    bg.addColorStop(0.76, liquidHex);
    bg.addColorStop(1, '#3b2112');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Soft creamy rim ring
    ctx.strokeStyle = 'rgba(255, 246, 232, 0.28)';
    ctx.lineWidth = Math.max(2, size * 0.025);
    ctx.beginPath();
    ctx.arc(cx, cy, r - ctx.lineWidth * 0.6, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Scale coordinates cleanly around normalized [-1..1] unit circle
  ctx.translate(cx, cy);
  const s = r * 0.86;
  const p = Math.max(0.05, Math.min(1, progress));

  if (guideOnly) {
    ctx.strokeStyle = 'rgba(255, 245, 224, 0.48)';
    ctx.fillStyle = 'rgba(255, 245, 224, 0.14)';
    ctx.lineWidth = Math.max(2, size * 0.012);
    ctx.setLineDash([size * 0.028, size * 0.022]);
  } else {
    ctx.globalAlpha = Math.min(1, 0.25 + p * 0.75);
  }

  const drawShape = (fill: string, stroke?: string, strokeW = 0.03) => {
    if (guideOnly) {
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.fillStyle = fill;
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = s * strokeW;
        ctx.stroke();
      }
    }
  };

  const inkDark = '#4a2612';
  const creamWhite = foamHex || '#fff8ec';

  if (style === 'paw') {
    // 1) Bold, ultra-cute 3D Cat Paw Print (rich cocoa paw on bright creamy milk disc)
    if (!guideOnly) {
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.92 * Math.min(1, p * 1.15), 0, Math.PI * 2);
      ctx.fillStyle = creamWhite;
      ctx.fill();
    }
    const sc = 0.72 + 0.28 * p;
    ctx.save();
    ctx.scale(sc, sc);
    // Main plush palm pad
    ctx.beginPath();
    ctx.ellipse(0, s * 0.22, s * 0.40, s * 0.30, 0, 0, Math.PI * 2);
    drawShape('#6b3818', '#3c1d0b', 0.032);
    // 4 chubby toe beans
    const toes: Array<[number, number, number, number]> = [
      [-0.46, -0.14, 0.15, -0.25],
      [-0.17, -0.34, 0.165, -0.08],
      [0.17, -0.34, 0.165, 0.08],
      [0.46, -0.14, 0.15, 0.25],
    ];
    for (const [tx, ty, tr, rot] of toes) {
      ctx.beginPath();
      ctx.ellipse(s * tx, s * ty, s * tr * 0.92, s * tr * 1.12, rot, 0, Math.PI * 2);
      drawShape('#6b3818', '#3c1d0b', 0.028);
    }
    ctx.restore();
  } else if (style === 'kurocat') {
    // 2) Adorable KuroCat Face Latte Art (single unified cat-head + pointy-ears contour so neither solid rim nor dashed guide ever draws forehead seam lines!)
    const sc = 0.72 + 0.28 * p;
    ctx.save();
    ctx.scale(sc, sc);
    const rx = s * 0.64;
    const ry = s * 0.54;
    const ey = s * 0.08;
    // Angles along head ellipse (0 = right, PI/2 = bottom, PI = left, -PI/2 = top):
    // Right outer ear joins at -0.20*PI, right inner ear at -0.39*PI; symmetric on left (-0.61*PI to -0.80*PI).
    const aRightOuter = -0.20 * Math.PI;
    const aRightInner = -0.39 * Math.PI;
    const aLeftInner = -0.61 * Math.PI;
    const aLeftOuter = -0.80 * Math.PI;
    const ptOnHead = (ang: number): [number, number] => [Math.cos(ang) * rx, ey + Math.sin(ang) * ry];

    ctx.beginPath();
    // Lower face & cheeks sweep clockwise from right outer ear base around chin to left outer ear base
    ctx.ellipse(0, ey, rx, ry, 0, aRightOuter, Math.PI - aRightOuter, false);
    // Left pointy ear
    ctx.lineTo(-s * 0.54, -s * 0.72);
    const [lix, liy] = ptOnHead(aLeftInner);
    ctx.lineTo(lix, liy);
    // Forehead crown arc between left inner ear and right inner ear
    ctx.ellipse(0, ey, rx, ry, 0, aLeftInner, aRightInner, false);
    // Right pointy ear
    ctx.lineTo(s * 0.54, -s * 0.72);
    const [rox, roy] = ptOnHead(aRightOuter);
    ctx.lineTo(rox, roy);
    ctx.closePath();
    drawShape('#251d1a', creamWhite, 0.045);

    if (guideOnly) {
      // Subtle eye ovals in dashed tracing guide so user sees where KuroCat's eyes sit!
      for (const sx of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(sx * s * 0.23, s * 0.03, s * 0.11, s * 0.13, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else {
      // Iconic neon-lime KuroCat eyes + white glints!
      for (const sx of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(sx * s * 0.23, s * 0.03, s * 0.13, s * 0.15, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#c6f432';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(sx * s * 0.22, s * 0.04, s * 0.068, 0, Math.PI * 2);
        ctx.fillStyle = '#141414';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(sx * s * 0.19, s * 0.0, s * 0.028, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }
      // Cute pink nose + tiny smile
      ctx.beginPath();
      ctx.ellipse(0, s * 0.18, s * 0.055, s * 0.038, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#f48fb1';
      ctx.fill();
      // White milk-foam whiskers
      ctx.strokeStyle = creamWhite;
      ctx.lineWidth = s * 0.032;
      ctx.lineCap = 'round';
      for (const sx of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(sx * s * 0.42, s * 0.14);
        ctx.lineTo(sx * s * 0.76, s * 0.08);
        ctx.moveTo(sx * s * 0.42, s * 0.24);
        ctx.lineTo(sx * s * 0.74, s * 0.28);
        ctx.stroke();
      }
    }
    ctx.restore();
  } else if (style === 'heart') {
    // 3) Double Berry-Cream Layered Sweet Heart + Foam Pearl Halo
    const sc = 0.68 + 0.32 * p;
    ctx.save();
    ctx.scale(sc, sc);
    const drawHeart = (scale: number, yOff: number, fill: string, stroke?: string) => {
      ctx.save();
      ctx.translate(0, s * yOff);
      ctx.scale(scale, scale);
      ctx.beginPath();
      ctx.moveTo(0, s * 0.56);
      ctx.bezierCurveTo(-s * 0.88, s * 0.08, -s * 0.82, -s * 0.68, 0, -s * 0.24);
      ctx.bezierCurveTo(s * 0.82, -s * 0.68, s * 0.88, s * 0.08, 0, s * 0.56);
      ctx.closePath();
      drawShape(fill, stroke, 0.035);
      ctx.restore();
    };
    drawHeart(1.0, 0.04, creamWhite, '#e15b84');
    drawHeart(0.62, 0.06, '#f47299', '#fff5f8');
    if (!guideOnly) {
      drawHeart(0.30, 0.08, '#fff7fa');
      // Decorative milk pearl dots around heart
      ctx.fillStyle = creamWhite;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.35;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * s * 0.82, Math.sin(a) * s * 0.82, s * 0.055, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  } else if (style === 'tulip') {
    // 4) Classic Barista 3-Tier Stacked Tulip + Golden Osmanthus Petals
    const sc = 0.70 + 0.30 * p;
    ctx.save();
    ctx.scale(sc, sc);
    // 3 layered rosetta tulip tiers
    const tiers: Array<[number, number, number]> = [
      [0.34, 0.62, 0.34],
      [0.02, 0.50, 0.28],
      [-0.28, 0.34, 0.24],
    ];
    for (const [ty, rx, ry] of tiers) {
      ctx.beginPath();
      ctx.moveTo(0, s * (ty + ry * 0.75));
      ctx.bezierCurveTo(-s * rx, s * (ty + ry * 0.25), -s * rx * 0.9, s * (ty - ry * 1.0), 0, s * (ty - ry * 0.25));
      ctx.bezierCurveTo(s * rx * 0.9, s * (ty - ry * 1.0), s * rx, s * (ty + ry * 0.25), 0, s * (ty + ry * 0.75));
      ctx.closePath();
      drawShape(creamWhite, '#8a4c1d', 0.03);
    }
    // Espresso pull-through stem down the center
    if (!guideOnly) {
      ctx.strokeStyle = '#6f3812';
      ctx.lineWidth = s * 0.055;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.52);
      ctx.lineTo(0, s * 0.62);
      ctx.stroke();
      // Golden osmanthus blossoms sprinkled around
      ctx.fillStyle = '#fbbf24';
      for (const [ox, oy] of [[-0.56, -0.34], [0.58, -0.28], [-0.46, 0.44], [0.50, 0.40], [0.02, -0.68]]) {
        ctx.beginPath();
        ctx.arc(s * ox, s * oy, s * 0.075, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  } else {
    // 5) Secret Midnight Star-Moon Cat Latte Art (glowing golden crescent moon + stars + sitting cat!)
    const sc = 0.72 + 0.28 * p;
    ctx.save();
    ctx.scale(sc, sc);
    // Big bright crescent moon
    ctx.beginPath();
    ctx.arc(-s * 0.05, 0, s * 0.68, 0.28 * Math.PI, 1.72 * Math.PI, false);
    ctx.quadraticCurveTo(-s * 0.36, 0, -s * 0.05 + Math.cos(0.28 * Math.PI) * s * 0.68, Math.sin(0.28 * Math.PI) * s * 0.68);
    ctx.closePath();
    drawShape('#fef08a', '#f59e0b', 0.032);

    // Cute tiny cat silhouette perched inside the moon curve!
    ctx.beginPath();
    ctx.ellipse(s * 0.20, s * 0.16, s * 0.20, s * 0.24, 0, 0, Math.PI * 2);
    drawShape('#2c1c4d', '#ffffff', 0.024);
    ctx.beginPath();
    ctx.arc(s * 0.20, -s * 0.14, s * 0.16, 0, Math.PI * 2);
    drawShape('#2c1c4d', '#ffffff', 0.024);

    if (!guideOnly) {
      // Sparkling 4-point stars
      const drawStar = (x: number, y: number, rad: number, col: string) => {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(x, y - rad);
        ctx.quadraticCurveTo(x, y, x + rad, y);
        ctx.quadraticCurveTo(x, y, x, y + rad);
        ctx.quadraticCurveTo(x, y, x - rad, y);
        ctx.quadraticCurveTo(x, y, x, y - rad);
        ctx.fill();
      };
      drawStar(s * 0.46, -s * 0.44, s * 0.19, '#ffffff');
      drawStar(-s * 0.56, -s * 0.46, s * 0.13, '#c6f432');
      drawStar(s * 0.56, s * 0.34, s * 0.14, '#fef08a');
    }
    ctx.restore();
  }

  void inkDark;
  ctx.restore();
}

/** Creates a crisp 512x512 3D CanvasTexture for one of the 5 preset latte art styles. */
export function createPresetLatteArtTexture(
  drink: CafeDrinkSpec,
  maxAnisotropy = 8,
): THREE.CanvasTexture | null {
  if (!drink.latteArt) return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  drawSignatureLatteArt(ctx, 512, drink.latteArt, {
    liquidHex: drink.liquidHex,
    foamHex: drink.foamHex,
    progress: 1,
    includeBaseDisc: true,
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, Math.min(16, maxAnisotropy));
  tex.needsUpdate = true;
  return tex;
}

export interface LatteStudioCallbacks {
  onStrokeSound(): void;
  onComplete(customCanvas: HTMLCanvasElement, drewManually: boolean): void;
  onCancel(): void;
}

type BrushMode = 'foam' | 'cocoa';

/**
 * Zoomed-In Interactive Top-Down Latte Art Studio Overlay:
 * Opens directly over the desktop café so the user can pour velvety milk foam or cocoa art
 * onto a large crystal-clear top-down coffee cup — and then applies their EXACT drawing onto the 3D mug!
 */
export class LatteArtStudioOverlay {
  private open = false;
  private currentDrink: CafeDrinkSpec | null = null;
  private brush: BrushMode = 'foam';
  private drawing = false;
  private hasUserStrokes = false;
  private lastPt: { x: number; y: number } | null = null;
  private lastSoundMs = 0;

  private canvasEl!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D;
  private userLayer!: HTMLCanvasElement;
  private userCtx!: CanvasRenderingContext2D;
  private titleEl!: HTMLSpanElement;
  private hintEl!: HTMLSpanElement;
  private foamBtn!: HTMLButtonElement;
  private cocoaBtn!: HTMLButtonElement;

  private readonly canvasSize = 360;

  constructor(
    private readonly hostEl: HTMLElement,
    private readonly callbacks: LatteStudioCallbacks,
  ) {
    this.buildDom();
  }

  public isOpen(): boolean {
    return this.open;
  }

  private buildDom(): void {
    this.hostEl.innerHTML = '';

    const card = document.createElement('div');
    card.className = 'kc-latte-studio-card';

    // Header
    const head = document.createElement('div');
    head.className = 'kc-latte-head';
    const title = document.createElement('span');
    title.className = 'kc-latte-title';
    title.textContent = '🎨 放大拉花台';
    this.titleEl = title;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'kc-latte-close';
    closeBtn.title = '返回吧台';
    closeBtn.textContent = '✕';
    closeBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.close(false);
    });
    head.append(title, closeBtn);

    // Big Ceramic Top-Down Cup Rim + Interactive Canvas
    const cupWrap = document.createElement('div');
    cupWrap.className = 'kc-latte-cup-wrap';
    const cupRim = document.createElement('div');
    cupRim.className = 'kc-latte-cup-rim';

    const canvas = document.createElement('canvas');
    canvas.className = 'kc-latte-canvas';
    canvas.width = this.canvasSize;
    canvas.height = this.canvasSize;
    this.canvasEl = canvas;
    this.ctx = canvas.getContext('2d')!;

    this.userLayer = document.createElement('canvas');
    this.userLayer.width = this.canvasSize;
    this.userLayer.height = this.canvasSize;
    this.userCtx = this.userLayer.getContext('2d')!;

    cupRim.appendChild(canvas);
    const cupHandle = document.createElement('div');
    cupHandle.className = 'kc-latte-cup-handle';
    cupWrap.append(cupRim, cupHandle);

    // Gentle hint text
    const hint = document.createElement('span');
    hint.className = 'kc-latte-hint';
    hint.textContent = '按住拖动倒奶泡（可描模板也可自由画）';
    this.hintEl = hint;

    // Tool Row
    const tools = document.createElement('div');
    tools.className = 'kc-latte-tools';

    const makeBtnLabel = (ico: string, text: string) =>
      `<span class="kc-latte-btn-ico" aria-hidden="true">${ico}</span><span class="kc-latte-btn-txt">${text}</span>`;

    const foamBtn = document.createElement('button');
    foamBtn.type = 'button';
    foamBtn.className = 'kc-latte-tool-btn active';
    foamBtn.innerHTML = makeBtnLabel('🥛', '奶泡');
    foamBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.setBrush('foam');
    });
    this.foamBtn = foamBtn;

    const cocoaBtn = document.createElement('button');
    cocoaBtn.type = 'button';
    cocoaBtn.className = 'kc-latte-tool-btn';
    cocoaBtn.innerHTML = makeBtnLabel('🍫', '雕花');
    cocoaBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.setBrush('cocoa');
    });
    this.cocoaBtn = cocoaBtn;

    const autoBtn = document.createElement('button');
    autoBtn.type = 'button';
    autoBtn.className = 'kc-latte-tool-btn';
    autoBtn.innerHTML = makeBtnLabel('✨', '帮我拉');
    autoBtn.title = '一键示范拉出招牌图案';
    autoBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.stampSignatureTemplate();
    });

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'kc-latte-tool-btn';
    clearBtn.innerHTML = makeBtnLabel('🧹', '重来');
    clearBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.userCtx.clearRect(0, 0, this.canvasSize, this.canvasSize);
      this.hasUserStrokes = false;
      this.redrawComposite(true);
    });

    const doneBtn = document.createElement('button');
    doneBtn.type = 'button';
    doneBtn.className = 'kc-latte-done-btn';
    doneBtn.innerHTML = makeBtnLabel('✅', '出杯');
    doneBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.finishAndEmit();
    });

    tools.append(foamBtn, cocoaBtn, autoBtn, clearBtn, doneBtn);
    card.append(head, cupWrap, hint, tools);
    this.hostEl.appendChild(card);

    // Prevent clicks inside card from propagating to desktop canvas
    card.addEventListener('pointerdown', (ev) => ev.stopPropagation());

    // Smooth pointer drawing handlers on the zoomed-in coffee cup
    const getCanvasPt = (ev: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const x = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * this.canvasSize;
      const y = ((ev.clientY - rect.top) / Math.max(1, rect.height)) * this.canvasSize;
      return { x, y };
    };

    canvas.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || !this.open) return;
      ev.stopPropagation();
      canvas.setPointerCapture(ev.pointerId);
      this.drawing = true;
      const pt = getCanvasPt(ev);
      this.lastPt = pt;
      this.paintSegment(pt, pt);
      this.redrawComposite(true);
    });

    canvas.addEventListener('pointermove', (ev) => {
      if (!this.drawing || !this.open || !this.lastPt) return;
      ev.stopPropagation();
      const pt = getCanvasPt(ev);
      this.paintSegment(this.lastPt, pt);
      this.lastPt = pt;
      this.redrawComposite(true);
    });

    const endDraw = (ev: PointerEvent) => {
      if (!this.drawing) return;
      this.drawing = false;
      this.lastPt = null;
      try {
        canvas.releasePointerCapture(ev.pointerId);
      } catch {
        // ignore
      }
    };
    canvas.addEventListener('pointerup', endDraw);
    canvas.addEventListener('pointercancel', endDraw);
  }

  private setBrush(mode: BrushMode): void {
    this.brush = mode;
    this.foamBtn.classList.toggle('active', mode === 'foam');
    this.cocoaBtn.classList.toggle('active', mode === 'cocoa');
  }

  public show(drink: CafeDrinkSpec): void {
    this.currentDrink = drink;
    this.open = true;
    this.drawing = false;
    this.hasUserStrokes = false;
    this.lastPt = null;
    this.setBrush('foam');
    this.userCtx.clearRect(0, 0, this.canvasSize, this.canvasSize);

    this.titleEl.textContent = `🎨 ${drink.emoji} ${drink.zhName} · ${drink.latteArtZh || '自由拉花'}`;
    this.hintEl.textContent = '按住杯面画奶泡 / 雕花，画完点「出杯」直接印到 3D 杯子上！';

    this.redrawComposite(true);
    this.hostEl.classList.remove('hidden');
  }

  public close(silent = true): void {
    if (!this.open) return;
    this.open = false;
    this.drawing = false;
    this.hostEl.classList.add('hidden');
    if (!silent) {
      this.callbacks.onCancel();
    }
  }

  private stampSignatureTemplate(): void {
    const dr = this.currentDrink;
    if (!dr || !dr.latteArt) return;
    this.userCtx.clearRect(0, 0, this.canvasSize, this.canvasSize);
    drawSignatureLatteArt(this.userCtx, this.canvasSize, dr.latteArt, {
      liquidHex: dr.liquidHex,
      foamHex: dr.foamHex,
      progress: 1,
      includeBaseDisc: false,
    });
    this.hasUserStrokes = true;
    this.callbacks.onStrokeSound();
    this.redrawComposite(true);
  }

  private paintSegment(a: { x: number; y: number }, b: { x: number; y: number }): void {
    const dr = this.currentDrink;
    if (!dr) return;
    const ctx = this.userCtx;
    const r = this.canvasSize * 0.46;
    const cx = this.canvasSize * 0.5;
    const cy = this.canvasSize * 0.5;
    // Clip cleanly inside circular cup surface
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (this.brush === 'foam') {
      // Soft outer creamy crema halo
      ctx.strokeStyle = 'rgba(255, 245, 228, 0.34)';
      ctx.lineWidth = 28;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      // Velvety silky milk foam core
      ctx.strokeStyle = dr.foamHex || '#fffaf0';
      ctx.lineWidth = 17;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    } else {
      // Crisp dark espresso / chocolate carving needle
      ctx.strokeStyle = '#3b1d0d';
      ctx.lineWidth = 7.5;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.restore();

    this.hasUserStrokes = true;
    const now = performance.now();
    if (now - this.lastSoundMs > 180) {
      this.lastSoundMs = now;
      this.callbacks.onStrokeSound();
    }
  }

  private redrawComposite(showGuide: boolean): void {
    const dr = this.currentDrink;
    if (!dr) return;
    const s = this.canvasSize;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, s, s);

    // 1) Rich circular espresso / matcha / berry coffee base
    ctx.save();
    const cx = s * 0.5;
    const cy = s * 0.5;
    const bg = ctx.createRadialGradient(cx, cy, s * 0.05, cx, cy, s * 0.5);
    bg.addColorStop(0, dr.liquidHex);
    bg.addColorStop(0.76, dr.liquidHex);
    bg.addColorStop(1, '#3a2011');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(cx, cy, s * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 2) Faint tracing guide for the drink's signature latte art (hidden on final export)
    if (showGuide && dr.latteArt && !this.hasUserStrokes) {
      drawSignatureLatteArt(ctx, s, dr.latteArt, {
        liquidHex: dr.liquidHex,
        foamHex: dr.foamHex,
        progress: 1,
        guideOnly: true,
        includeBaseDisc: false,
      });
    } else if (showGuide && dr.latteArt) {
      ctx.save();
      ctx.globalAlpha = 0.22;
      drawSignatureLatteArt(ctx, s, dr.latteArt, {
        liquidHex: dr.liquidHex,
        foamHex: dr.foamHex,
        progress: 1,
        guideOnly: true,
        includeBaseDisc: false,
      });
      ctx.restore();
    }

    // 3) User's poured foam & chocolate art layer
    ctx.drawImage(this.userLayer, 0, 0);
  }

  private finishAndEmit(): void {
    const dr = this.currentDrink;
    if (!dr) return;
    // Build a clean 512x512 final texture (if user didn't draw anything, auto-render the crisp signature art!)
    const out = document.createElement('canvas');
    out.width = 512;
    out.height = 512;
    const octx = out.getContext('2d')!;
    if (!this.hasUserStrokes && dr.latteArt) {
      drawSignatureLatteArt(octx, 512, dr.latteArt, {
        liquidHex: dr.liquidHex,
        foamHex: dr.foamHex,
        progress: 1,
        includeBaseDisc: true,
      });
    } else {
      // Render coffee base + user artwork without dashed guide lines
      const bg = octx.createRadialGradient(256, 256, 24, 256, 256, 256);
      bg.addColorStop(0, dr.liquidHex);
      bg.addColorStop(0.76, dr.liquidHex);
      bg.addColorStop(1, '#3a2011');
      octx.fillStyle = bg;
      octx.beginPath();
      octx.arc(256, 256, 256, 0, Math.PI * 2);
      octx.fill();
      octx.drawImage(this.userLayer, 0, 0, 512, 512);
    }

    const drew = this.hasUserStrokes;
    this.open = false;
    this.drawing = false;
    this.hostEl.classList.add('hidden');
    this.callbacks.onComplete(out, drew);
  }
}
