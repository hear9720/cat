import type { KuroCatEngine3D } from './catEngine3d';
import { CatCafeController3D } from './catCafe3d';
import { LatteArtStudioOverlay } from './catCafeLatteArt';
import {
  CAFE_DRINKS,
  getCafeDrinkSpec,
  type CafeAmbientMode,
  type CafeDrinkId,
  type CafeDrinkSpec,
  type CafeRuntimeSnapshot,
} from './catCafeTypes';

export interface DesktopCafeCallbacks {
  onExitRequested(): void;
  onDragWindowRequested?(): void;
  isSoundMuted(): boolean;
  getSoundVolume(): number;
  isPrivacyActive(): boolean;
  onSnapshotChange?(snap: CafeRuntimeSnapshot): void;
}

const AMBIENT_META: Record<CafeAmbientMode, { icon: string; label: string }> = {
  off: { icon: '🔇', label: '静音' },
  rain: { icon: '🌧️', label: '细雨' },
  purr: { icon: '🐱', label: '呼噜' },
  fire: { icon: '🔥', label: '壁炉' },
};

/**
 * Transparent Desktop 3D Cat Café Mode wrapper (Fishing-style seamless desktop scene):
 * - Replaces the desktop keyboard with a cozy 3D wooden café counter directly on the desktop.
 * - Finished drinks slide onto a right-side 3-cup wooden tray; click ANY cup to make the cat drink it, then resume brewing.
 * - 5 signature drinks feature vivid 3D latte art + an optional zoomed-in interactive Latte Art Studio when clicked!
 */
export class DesktopCafeController {
  private readonly controller: CatCafeController3D;
  private readonly latteStudio: LatteArtStudioOverlay | null = null;
  private active = false;
  private disposed = false;
  private menuOpen = false;

  private statusFillEl: HTMLSpanElement | null = null;
  private statusTextEl: HTMLSpanElement | null = null;
  private latteBtnEl: HTMLButtonElement | null = null;
  private cupsBtnEl: HTMLButtonElement | null = null;
  private ambientBtnEl: HTMLButtonElement | null = null;
  private menuPopoverEl: HTMLDivElement | null = null;

  private readonly onHudPointerDown = (ev: PointerEvent) => {
    if (!this.active || ev.button !== 0) return;
    if (this.latteStudio?.isOpen()) return;
    const rect = this.hudCanvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    if (this.menuOpen) {
      this.setMenuOpen(false);
      return;
    }
    const nx = (ev.clientX - rect.left) / rect.width;
    const ny = (ev.clientY - rect.top) / rect.height;
    this.controller.onDesktopClick(nx, ny);
  };

  private readonly onHudPointerMove = (ev: PointerEvent) => {
    if (!this.active || this.latteStudio?.isOpen()) return;
    const rect = this.hudCanvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = (ev.clientX - rect.left) / rect.width;
    const ny = (ev.clientY - rect.top) / rect.height;
    this.controller.onDesktopPointerMove(nx, ny);
  };

  private readonly onHudPointerLeave = () => {
    this.controller.clearPointerHover();
  };

  constructor(
    engine3d: KuroCatEngine3D,
    private readonly hudCanvas: HTMLCanvasElement,
    private readonly topBarEl: HTMLElement,
    private readonly callbacks: DesktopCafeCallbacks,
  ) {
    this.controller = new CatCafeController3D(engine3d, hudCanvas);
    this.controller.isPrivacyActive = () => this.callbacks.isPrivacyActive();
    this.controller.onSnapshot = (snap) => {
      this.renderToolbar(snap);
      this.callbacks.onSnapshotChange?.(snap);
    };

    const studioHost = document.getElementById('cafe-latte-studio');
    if (studioHost) {
      this.latteStudio = new LatteArtStudioOverlay(studioHost, {
        onStrokeSound: () => {
          this.syncAudioSettings();
          this.controller.audio.playPourDrop();
        },
        onComplete: (customCanvas, drewManually) => {
          document.documentElement.classList.remove('cafe-latte-open');
          this.controller.applyInteractiveLatteArt(customCanvas, drewManually);
        },
        onCancel: () => {
          document.documentElement.classList.remove('cafe-latte-open');
          this.controller.setInteractiveLattePaused(false);
        },
      });
    }

    this.controller.onOpenLatteStudio = (drink: CafeDrinkSpec) => {
      this.openInteractiveLatteStudio(drink);
    };

    this.buildToolbar();
    this.hudCanvas.addEventListener('pointerdown', this.onHudPointerDown);
    this.hudCanvas.addEventListener('pointermove', this.onHudPointerMove);
    this.hudCanvas.addEventListener('pointerleave', this.onHudPointerLeave);
  }

  public isActive(): boolean {
    return this.active;
  }

  public syncAudioSettings(): void {
    this.controller.audio.setVolume(this.callbacks.getSoundVolume(), this.callbacks.isSoundMuted());
  }

  public onTypingActivity(): void {
    if (!this.active) return;
    this.controller.onTypingActivity();
  }

  public getSnapshot(): CafeRuntimeSnapshot {
    return this.controller.getSnapshot();
  }

  private openInteractiveLatteStudio(drink: CafeDrinkSpec): void {
    if (!this.latteStudio) return;
    this.setMenuOpen(false);
    this.controller.setInteractiveLattePaused(true);
    document.documentElement.classList.add('cafe-latte-open');
    this.latteStudio.show(drink);
  }

  public start(): void {
    if (this.disposed || this.active) return;
    this.active = true;
    this.menuOpen = false;
    this.syncAudioSettings();

    document.documentElement.classList.add('cafe-mode-active');
    this.hudCanvas.classList.remove('hidden');
    this.hudCanvas.style.pointerEvents = 'auto';
    this.topBarEl.classList.remove('hidden');

    this.controller.start();
    this.renderToolbar(this.controller.getSnapshot());

    const q = new URLSearchParams(window.location.search);
    if (q.get('cafeMenu') === '1') {
      this.setMenuOpen(true);
    }
    if (q.get('cafeStudio') === '1') {
      this.openInteractiveLatteStudio(getCafeDrinkSpec('kuro_matcha'));
    }
  }

  public stop(): void {
    if (!this.active) return;
    this.active = false;
    this.setMenuOpen(false);
    document.documentElement.classList.remove('cafe-latte-open');
    this.latteStudio?.close(true);

    this.controller.stop();
    document.documentElement.classList.remove('cafe-mode-active');
    this.hudCanvas.classList.add('hidden');
    this.hudCanvas.style.pointerEvents = '';
    this.topBarEl.classList.add('hidden');
  }

  public dispose(): void {
    if (this.disposed) return;
    this.stop();
    this.disposed = true;
    this.hudCanvas.removeEventListener('pointerdown', this.onHudPointerDown);
    this.hudCanvas.removeEventListener('pointermove', this.onHudPointerMove);
    this.hudCanvas.removeEventListener('pointerleave', this.onHudPointerLeave);
    this.topBarEl.innerHTML = '';
    this.controller.dispose();
  }

  private setMenuOpen(open: boolean): void {
    this.menuOpen = open;
    if (this.menuPopoverEl) {
      this.menuPopoverEl.classList.toggle('hidden', !open);
      if (open) this.renderDrinkPopover();
    }
  }

  private buildToolbar(): void {
    this.topBarEl.innerHTML = '';

    const popover = document.createElement('div');
    popover.className = 'kc-cafe-popover hidden';
    this.menuPopoverEl = popover;
    this.topBarEl.appendChild(popover);

    const bar = document.createElement('div');
    bar.className = 'kc-cafe-topbar-inner';

    // 1) Drag Handle
    const dragBtn = document.createElement('button');
    dragBtn.type = 'button';
    dragBtn.className = 'kc-cafe-pill-btn kc-cafe-drag-btn';
    dragBtn.title = '拖动咖啡厅位置';
    dragBtn.textContent = '✥';
    dragBtn.addEventListener('mousedown', (ev) => {
      if (ev.button !== 0) return;
      ev.stopPropagation();
      this.callbacks.onDragWindowRequested?.();
    });

    // 2) Live Brewing Progress Pill
    const statusBtn = document.createElement('button');
    statusBtn.type = 'button';
    statusBtn.className = 'kc-cafe-status-pill';
    statusBtn.title = '点击打开 12 款猫猫咖啡单';
    const fill = document.createElement('span');
    fill.className = 'kc-cafe-status-fill';
    const txt = document.createElement('span');
    txt.className = 'kc-cafe-status-txt';
    txt.textContent = '☕ 磨豆中…';
    statusBtn.append(fill, txt);
    statusBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.setMenuOpen(!this.menuOpen);
    });
    this.statusFillEl = fill;
    this.statusTextEl = txt;

    // 3) Interactive Zoomed Latte Art Button (pulses during frothing on the 5 latte-art drinks!)
    const latteBtn = document.createElement('button');
    latteBtn.type = 'button';
    latteBtn.className = 'kc-cafe-pill-btn kc-cafe-latte-btn hidden';
    latteBtn.title = '点击放大杯面，亲手介入一起拉花！';
    latteBtn.textContent = '🎨 拉花';
    latteBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (this.controller.canInterveneLatteArt()) {
        this.openInteractiveLatteStudio(this.controller.getSnapshot().currentDrink);
      }
    });
    this.latteBtnEl = latteBtn;

    // 4) Today's Cups Counter Button
    const cupsBtn = document.createElement('button');
    cupsBtn.type = 'button';
    cupsBtn.className = 'kc-cafe-pill-btn kc-cafe-cups-btn';
    cupsBtn.title = '查看特调菜单与今日出品';
    cupsBtn.textContent = '☕ 0杯';
    cupsBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.setMenuOpen(!this.menuOpen);
    });
    this.cupsBtnEl = cupsBtn;

    // 5) Ambient White-Noise Cycle Button
    const ambBtn = document.createElement('button');
    ambBtn.type = 'button';
    ambBtn.className = 'kc-cafe-pill-btn kc-cafe-amb-btn';
    ambBtn.title = '切换纯离线白噪音（静音 / 细雨 / 呼噜 / 壁炉）';
    ambBtn.textContent = '🔇';
    ambBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.syncAudioSettings();
      this.controller.cycleAmbientMode();
    });
    this.ambientBtnEl = ambBtn;

    // 6) Exit Café Button
    const exitBtn = document.createElement('button');
    exitBtn.type = 'button';
    exitBtn.className = 'kc-cafe-pill-btn kc-cafe-exit-btn';
    exitBtn.title = '退出咖啡厅，回到桌面打字';
    exitBtn.textContent = '✕';
    exitBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.callbacks.onExitRequested();
    });

    bar.append(dragBtn, statusBtn, latteBtn, cupsBtn, ambBtn, exitBtn);
    this.topBarEl.appendChild(bar);
  }

  private renderDrinkPopover(): void {
    const pop = this.menuPopoverEl;
    if (!pop) return;
    const p = this.controller.persisted;
    const unlocked = Object.keys(p.drinkCounts).length;

    pop.innerHTML = '';

    const head = document.createElement('div');
    head.className = 'kc-cafe-pop-head';
    head.innerHTML = `<span>☕ 咖啡单（${unlocked}/${CAFE_DRINKS.length} · 🎨可拉花）</span>`;
    const autoBtn = document.createElement('button');
    autoBtn.type = 'button';
    autoBtn.className = 'kc-cafe-auto-chip' + (p.selectedDrinkId === 'auto' ? ' active' : '');
    autoBtn.textContent = '随机特调';
    autoBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.controller.setSelectedDrink('auto');
      this.renderDrinkPopover();
    });
    head.appendChild(autoBtn);
    pop.appendChild(head);

    const grid = document.createElement('div');
    grid.className = 'kc-cafe-pop-grid';

    for (const dr of CAFE_DRINKS) {
      const cnt = Number(p.drinkCounts[dr.id] || 0);
      const isSelected = p.selectedDrinkId === dr.id;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className =
        'kc-cafe-drink-item' + (isSelected ? ' selected' : '') + (cnt > 0 ? ' unlocked' : '');
      const artTag = dr.latteArt ? `<span class="kc-cd-art" title="支持${dr.latteArtZh}拉花">🎨</span>` : '';
      const cntTag = cnt > 0 ? `<span class="kc-cd-cnt">×${cnt}</span>` : '';
      btn.innerHTML = `<span class="kc-cd-em">${dr.emoji}</span><span class="kc-cd-name">${dr.zhName}</span>${artTag}${cntTag}`;
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.controller.setSelectedDrink(dr.id as CafeDrinkId);
        this.setMenuOpen(false);
      });
      grid.appendChild(btn);
    }

    pop.appendChild(grid);
  }

  private renderToolbar(snap: CafeRuntimeSnapshot): void {
    if (this.statusFillEl) {
      this.statusFillEl.style.width = `${Math.round(snap.progress * 100)}%`;
    }
    if (this.statusTextEl) {
      if (snap.phase === 'sipping' && snap.sippingDrink) {
        this.statusTextEl.textContent = `${snap.sippingDrink.emoji} ${snap.sippingDrink.zhName} · 品尝中`;
      } else if (snap.phase === 'waiting') {
        this.statusTextEl.textContent = `☕ 已满3杯 · 点右边喝`;
      } else {
        const label =
          snap.phase === 'grinding'
            ? '磨豆中'
            : snap.phase === 'pouring'
              ? '手冲中'
              : snap.phase === 'frothing'
                ? snap.currentDrink.latteArt
                  ? '🎨拉花中'
                  : '打奶泡'
                : '出品啦';
        this.statusTextEl.textContent = `${snap.currentDrink.emoji} ${snap.currentDrink.zhName} · ${label}`;
      }
    }
    if (this.latteBtnEl) {
      const showLatteBtn = snap.phase === 'frothing' && Boolean(snap.currentDrink.latteArt);
      this.latteBtnEl.classList.toggle('hidden', !showLatteBtn);
      this.latteBtnEl.parentElement?.classList.toggle('has-latte-btn', showLatteBtn);
    }
    if (this.cupsBtnEl) {
      this.cupsBtnEl.textContent = `☕ ${snap.todayCups}杯`;
    }
    if (this.ambientBtnEl) {
      const meta = AMBIENT_META[snap.ambientMode] || AMBIENT_META.off;
      this.ambientBtnEl.textContent = meta.icon;
      this.ambientBtnEl.title = `白噪音：${meta.label}（点击切换）`;
      this.ambientBtnEl.classList.toggle('is-on', snap.ambientMode !== 'off');
    }
    if (this.menuOpen) {
      this.renderDrinkPopover();
    }
  }
}
