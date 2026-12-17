import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { mountAquariumView } from './aquariumView';
import {
  AQUARIUM_CHANNEL_NAME,
  AQUARIUM_MAX_SLOTS,
  AQUARIUM_SPECIES,
  AQUARIUM_SPECIES_MAP,
  calcAquariumTreatYield,
  loadAquariumState,
  normalizeAquariumState,
  saveAquariumState,
  type AquariumCatchEventPayload,
  type AquariumDockSide,
  type AquariumFishEntry,
  type AquariumState,
} from './aquariumTypes';
import {
  DEFAULT_FISHING_SNAPSHOT,
  loadFishingSnapshot,
  normalizeFishingSnapshot,
  type FishingSnapshot,
  type FishingTreatFlavor,
} from './fishingTypes';

const IS_TAURI = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
const IS_PREVIEW = !IS_TAURI && new URLSearchParams(location.search).get('demo') === '1';
const INSPECT_AUTO_CLOSE_MS = 4000;

interface DockInfoPayload {
  open: boolean;
  docked: boolean;
  dockSide: AquariumDockSide;
  x: number;
  y: number;
}

interface AquariumRectPayload {
  x: number;
  y: number;
  width: number;
  height: number;
  scaleFactor: number;
  docked: boolean;
  dockSide: AquariumDockSide;
  userScale: number;
  baseLogicalW: number;
  baseLogicalH: number;
}

const FLAVOR_LABEL_ZH: Record<FishingTreatFlavor, string> = {
  chicken: '🍗 鸡肉猫条',
  salmon: '🍣 三文鱼猫条',
  lobster: '🦞 龙虾猫条',
};

const FLAVOR_LABEL_EN: Record<FishingTreatFlavor, string> = {
  chicken: '🍗 Chicken Treat',
  salmon: '🍣 Salmon Treat',
  lobster: '🦞 Lobster Treat',
};

const FLAVOR_ICON: Record<FishingTreatFlavor, string> = {
  chicken: '🍗',
  salmon: '🍣',
  lobster: '🦞',
};

const QUALITY_ZH = ['普通', '银星', '金星', '幻彩'];
const QUALITY_EN = ['Normal', 'Silver', 'Gold', 'Prismatic'];

let currentLocaleTag = typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'zh-CN';
let currentLocale: 'zh' | 'en' = currentLocaleTag.toLowerCase().startsWith('zh') ? 'zh' : 'en';
let aquariumState: AquariumState = IS_PREVIEW ? normalizeAquariumState(null) : loadAquariumState();
let fishingSnapshot: FishingSnapshot = IS_PREVIEW ? normalizeFishingSnapshot(DEFAULT_FISHING_SNAPSHOT) : loadFishingSnapshot();
let activeDrawerTab: 'tank' | 'dex' = 'tank';
let drawerOpen = false;
let toastTimer: number | null = null;
let draggingWindow = false;
let desktopHudMode: 'auto' | 'always' | 'hidden' = 'auto';
let hudHotkey = 'Alt+Shift+H';
let aqHudLeaveTimer: number | null = null;
let aqHudIntroTimer: number | null = null;

// Inspect card auto-close state (4.0s countdown, pauses while hovered!)
let inspectedSpeciesId: AquariumFishEntry['speciesId'] | null = null;
let inspectRemainingMs = 0;
let inspectHovered = false;
let inspectLastTickMs = 0;
let inspectRafId: number | null = null;

// DOM refs
const tankWrapEl = document.querySelector('.aq-tank-wrap') as HTMLDivElement;
const statusTextEl = document.getElementById('aq-status-text') as HTMLSpanElement;
const closeTankBtn = document.getElementById('aq-btn-close-tank') as HTMLButtonElement;
const dragBtn = document.getElementById('aq-btn-drag') as HTMLButtonElement;
const snapBtn = document.getElementById('aq-btn-snap') as HTMLButtonElement;
const labelsBtn = document.getElementById('aq-btn-labels') as HTMLButtonElement;
const crownBtn = document.getElementById('aq-btn-crown') as HTMLButtonElement;
const manageBtn = document.getElementById('aq-btn-manage') as HTMLButtonElement;
const dupBadgeEl = document.getElementById('aq-dup-badge') as HTMLSpanElement;

const inspectCardEl = document.getElementById('aq-inspect-card') as HTMLDivElement;
const inspectImgEl = document.getElementById('aq-inspect-img') as HTMLImageElement;
const inspectNameEl = document.getElementById('aq-inspect-name') as HTMLDivElement;
const inspectCloseBtn = document.getElementById('aq-inspect-close') as HTMLButtonElement;
const inspectTagsEl = document.getElementById('aq-inspect-tags') as HTMLDivElement;
const inspectBioEl = document.getElementById('aq-inspect-bio') as HTMLDivElement;
const inspectFootEl = document.getElementById('aq-inspect-foot') as HTMLDivElement;
const inspectTimerFillEl = document.getElementById('aq-inspect-timer-fill') as HTMLDivElement;

const drawerEl = document.getElementById('aq-drawer') as HTMLDivElement;
const tabTankBtn = document.getElementById('aq-tab-tank') as HTMLButtonElement;
const tabDexBtn = document.getElementById('aq-tab-dex') as HTMLButtonElement;
const drawerCloseBtn = document.getElementById('aq-drawer-close') as HTMLButtonElement;
const drawerBodyEl = document.getElementById('aq-drawer-body') as HTMLDivElement;
const toastEl = document.getElementById('aq-toast') as HTMLDivElement;
const ctxMenuEl = document.getElementById('aq-ctx-menu') as HTMLDivElement | null;
const ctxToggleHudBtn = document.getElementById('aq-ctx-toggle-hud') as HTMLButtonElement | null;
const ctxToggleHudLabelEl = document.getElementById('aq-ctx-toggle-hud-label') as HTMLSpanElement | null;
const ctxToggleHudKbdEl = document.getElementById('aq-ctx-toggle-hud-kbd') as HTMLSpanElement | null;
const ctxManageBtn = document.getElementById('aq-ctx-manage') as HTMLButtonElement | null;
const ctxCloseBtn = document.getElementById('aq-ctx-close') as HTMLButtonElement | null;

const treatBtns: Record<FishingTreatFlavor, HTMLButtonElement> = {
  chicken: document.getElementById('aq-treat-chicken') as HTMLButtonElement,
  salmon: document.getElementById('aq-treat-salmon') as HTMLButtonElement,
  lobster: document.getElementById('aq-treat-lobster') as HTMLButtonElement,
};
const treatCntEls: Record<FishingTreatFlavor, HTMLSpanElement> = {
  chicken: document.getElementById('aq-cnt-chicken') as HTMLSpanElement,
  salmon: document.getElementById('aq-cnt-salmon') as HTMLSpanElement,
  lobster: document.getElementById('aq-cnt-lobster') as HTMLSpanElement,
};

const channel =
  !IS_PREVIEW && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(AQUARIUM_CHANNEL_NAME) : null;

function isEn(): boolean {
  return currentLocale === 'en';
}

function showToast(msg: string): void {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastEl.classList.remove('show');
    toastTimer = null;
  }, 2200);
}

function normalizeHudMode(raw?: string): 'auto' | 'always' | 'hidden' {
  return raw === 'always' || raw === 'hidden' ? raw : 'auto';
}

function syncAqContextMenuLabels(): void {
  if (ctxToggleHudLabelEl) {
    ctxToggleHudLabelEl.textContent =
      desktopHudMode === 'hidden'
        ? isEn()
          ? '👁 Show Buttons'
          : '👁 显示按钮'
        : isEn()
          ? '🙈 Hide Buttons'
          : '🙈 隐藏按钮';
  }
  if (ctxToggleHudKbdEl) {
    const clean = hudHotkey.trim();
    ctxToggleHudKbdEl.textContent = clean;
    ctxToggleHudKbdEl.classList.toggle('hidden', !clean);
  }
  if (ctxManageBtn) {
    ctxManageBtn.textContent = isEn() ? '⚙️ Manage Tank' : '⚙️ 管理鱼缸';
  }
  if (ctxCloseBtn) {
    ctxCloseBtn.textContent = isEn() ? '× Close Tank' : '× 收起鱼缸';
  }
}

function closeAqContextMenu(): void {
  if (!ctxMenuEl) return;
  ctxMenuEl.classList.add('hidden');
  document.documentElement.classList.remove('aq-context-open');
}

function openAqContextMenu(clientX: number, clientY: number): void {
  if (!ctxMenuEl) return;
  syncAqContextMenuLabels();
  ctxMenuEl.classList.remove('hidden');
  document.documentElement.classList.add('aq-context-open');
  const rect = ctxMenuEl.getBoundingClientRect();
  const maxX = Math.max(6, window.innerWidth - rect.width - 6);
  const maxY = Math.max(6, window.innerHeight - rect.height - 6);
  ctxMenuEl.style.left = `${Math.max(6, Math.min(maxX, clientX))}px`;
  ctxMenuEl.style.top = `${Math.max(6, Math.min(maxY, clientY))}px`;
}

function applyAqHudMode(mode: 'auto' | 'always' | 'hidden', nextHotkey?: string): void {
  desktopHudMode = normalizeHudMode(mode);
  if (typeof nextHotkey === 'string') {
    hudHotkey = nextHotkey.trim();
  }
  document.documentElement.dataset.hudMode = desktopHudMode;
  if (desktopHudMode === 'hidden') {
    if (aqHudLeaveTimer !== null) {
      window.clearTimeout(aqHudLeaveTimer);
      aqHudLeaveTimer = null;
    }
    if (aqHudIntroTimer !== null) {
      window.clearTimeout(aqHudIntroTimer);
      aqHudIntroTimer = null;
    }
    document.documentElement.classList.remove('aq-hud-hover', 'aq-hud-intro');
  }
  syncAqContextMenuLabels();
}

function triggerAqHudIntroReveal(durationMs = 2200): void {
  if (desktopHudMode !== 'auto') return;
  document.documentElement.classList.add('aq-hud-intro');
  if (aqHudIntroTimer !== null) window.clearTimeout(aqHudIntroTimer);
  aqHudIntroTimer = window.setTimeout(() => {
    aqHudIntroTimer = null;
    document.documentElement.classList.remove('aq-hud-intro');
  }, durationMs);
}

function setAqHudHovered(hovered: boolean): void {
  if (hovered) {
    if (aqHudLeaveTimer !== null) {
      window.clearTimeout(aqHudLeaveTimer);
      aqHudLeaveTimer = null;
    }
    document.documentElement.classList.add('aq-hud-hover');
    return;
  }
  if (draggingWindow || drawerOpen || tankWrapEl?.classList.contains('is-resizing')) return;
  if (aqHudLeaveTimer !== null) window.clearTimeout(aqHudLeaveTimer);
  aqHudLeaveTimer = window.setTimeout(() => {
    aqHudLeaveTimer = null;
    if (!draggingWindow && !drawerOpen && !tankWrapEl?.classList.contains('is-resizing')) {
      document.documentElement.classList.remove('aq-hud-hover');
    }
  }, 750);
}

function showAqHudToggledToast(mode: string, hotkey?: string): void {
  const hk = (hotkey ?? hudHotkey).trim();
  if (mode === 'hidden') {
    showToast(
      isEn()
        ? hk
          ? `Buttons hidden · ${hk} to show`
          : 'Buttons hidden · Right-click to show'
        : hk
          ? `已隐藏按钮 · 按 ${hk} 恢复`
          : '已隐藏按钮 · 右键可恢复',
    );
  } else if (mode === 'always') {
    showToast(isEn() ? 'Buttons: Always Show' : '按钮显示：始终显示');
  } else {
    showToast(isEn() ? 'Buttons: Show on Hover' : '按钮显示：悬停显示');
  }
}

applyAqHudMode(desktopHudMode, hudHotkey);
document.documentElement.addEventListener('pointerenter', () => setAqHudHovered(true));
document.documentElement.addEventListener('pointermove', () => setAqHudHovered(true), { passive: true });
document.documentElement.addEventListener('pointerleave', () => setAqHudHovered(false));
window.addEventListener('blur', () => {
  closeAqContextMenu();
  setAqHudHovered(false);
});
window.addEventListener('contextmenu', (ev) => {
  ev.preventDefault();
  openAqContextMenu(ev.clientX, ev.clientY);
});
window.addEventListener('pointerdown', (ev) => {
  if (ctxMenuEl && !ctxMenuEl.classList.contains('hidden') && !ctxMenuEl.contains(ev.target as Node)) {
    closeAqContextMenu();
  }
});
window.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') {
    closeAqContextMenu();
  }
});
ctxToggleHudBtn?.addEventListener('click', () => {
  closeAqContextMenu();
  if (IS_TAURI) {
    invoke<string>('toggle_desktop_hud_mode').catch(() => {});
  } else {
    const next = desktopHudMode === 'hidden' ? 'auto' : 'hidden';
    applyAqHudMode(next);
    showAqHudToggledToast(next);
  }
});
ctxManageBtn?.addEventListener('click', () => {
  closeAqContextMenu();
  drawerOpen = true;
  closeInspectCard();
  drawerEl.classList.add('open');
  document.documentElement.classList.add('aq-drawer-open');
  renderStaticChrome();
});
ctxCloseBtn?.addEventListener('click', () => {
  closeAqContextMenu();
  closeTankBtn.click();
});

function getTotalDuplicates(): number {
  return aquariumState.tankFish.reduce((sum, f) => sum + Math.max(0, f.extraCount || 0), 0);
}

function persistAquariumState(broadcast = true): void {
  aquariumState = normalizeAquariumState(aquariumState);
  if (IS_PREVIEW) return;
  saveAquariumState(aquariumState);
  if (broadcast) {
    channel?.postMessage({ type: 'state', state: aquariumState });
    if (IS_TAURI) {
      invoke('aquarium_sync_state', { snapshot: aquariumState }).catch(() => {});
    }
  }
}

function emitTreatDelta(deltas: Partial<Record<FishingTreatFlavor, number>>): void {
  const clean: Record<string, number> = {};
  for (const flv of ['chicken', 'salmon', 'lobster'] as const) {
    const n = Math.floor(Number(deltas[flv] ?? 0) || 0);
    if (n > 0) {
      clean[flv] = n;
      fishingSnapshot.treatBag[flv] = (fishingSnapshot.treatBag[flv] ?? 0) + n;
    }
  }
  if (Object.keys(clean).length === 0) return;
  renderTreatShelf();
  if (IS_TAURI) {
    invoke('aquarium_exchange_treat_delta', { deltas: clean }).catch(() => {});
  } else {
    channel?.postMessage({ type: 'treat-delta', deltas: clean });
  }
}

function renderStaticChrome(): void {
  const count = aquariumState.tankFish.length;
  const maxSlots = aquariumState.maxSlots || AQUARIUM_MAX_SLOTS;
  const dupTotal = getTotalDuplicates();

  statusTextEl.textContent = isEn()
    ? `Aquarium · ${count} / ${maxSlots}`
    : `鱼缸 · ${count} / ${maxSlots}`;

  snapBtn.classList.toggle('hidden', aquariumState.docked);
  snapBtn.textContent = isEn() ? '🧲 Dock' : '🧲 贴靠';
  labelsBtn.classList.toggle('active', aquariumState.showLabels);
  labelsBtn.textContent = isEn() ? '🏷️ Names' : '🏷️ 鱼名';

  const hasCrown = Boolean(
    fishingSnapshot.crownUnlocked ||
      (fishingSnapshot.dexCounts.crown ?? 0) > 0 ||
      fishingSnapshot.diamondCrownUnlocked ||
      (fishingSnapshot.dexCounts.diamond_crown ?? 0) > 0,
  );
  crownBtn.classList.toggle('hidden', !hasCrown);
  crownBtn.classList.toggle('active', aquariumState.showCrownDecor);
  crownBtn.textContent = isEn() ? '👑 Crown' : '👑 沉宝';

  manageBtn.classList.toggle('active', drawerOpen);
  const manageLabel = manageBtn.querySelector('span:first-child');
  if (manageLabel) manageLabel.textContent = isEn() ? '⚙️ Manage' : '⚙️ 管理';

  dupBadgeEl.classList.toggle('hidden', dupTotal <= 0);
  dupBadgeEl.textContent = String(dupTotal);

  tabTankBtn.textContent = isEn()
    ? `🐟 Tank (${count}/${maxSlots})`
    : `🐟 缸内 (${count}/${maxSlots})`;
  tabDexBtn.textContent = isEn() ? '📖 Fish Dex' : '📖 鱼类图鉴';
  syncAqContextMenuLabels();

  engine.update(aquariumState.tankFish, aquariumState.showLabels, hasCrown && aquariumState.showCrownDecor);
  renderTreatShelf();
  if (drawerOpen) {
    renderDrawerBody();
  }
}

function renderTreatShelf(): void {
  for (const flv of ['chicken', 'salmon', 'lobster'] as const) {
    const stock = Math.max(0, Math.floor(fishingSnapshot.treatBag?.[flv] ?? 0));
    treatCntEls[flv].textContent = String(stock);
    treatBtns[flv].disabled = stock <= 0;
    treatBtns[flv].title = isEn()
      ? `Feed ${FLAVOR_LABEL_EN[flv]} to KuroCat`
      : `给小猫喂 ${FLAVOR_LABEL_ZH[flv]}`;
  }
}

function closeInspectCard(): void {
  inspectedSpeciesId = null;
  inspectRemainingMs = 0;
  inspectCardEl.classList.remove('open');
  if (inspectRafId !== null) {
    window.cancelAnimationFrame(inspectRafId);
    inspectRafId = null;
  }
}

function startInspectCountdown(): void {
  if (inspectRafId !== null) window.cancelAnimationFrame(inspectRafId);
  inspectLastTickMs = performance.now();
  const step = (now: number) => {
    if (!inspectedSpeciesId) {
      inspectRafId = null;
      return;
    }
    const dtMs = Math.min(100, Math.max(0, now - inspectLastTickMs));
    inspectLastTickMs = now;
    if (!inspectHovered) {
      inspectRemainingMs = Math.max(0, inspectRemainingMs - dtMs);
    }
    const pct = Math.max(0, Math.min(1, inspectRemainingMs / INSPECT_AUTO_CLOSE_MS));
    inspectTimerFillEl.style.transform = `scaleX(${pct.toFixed(4)})`;
    if (inspectRemainingMs <= 0) {
      closeInspectCard();
      return;
    }
    inspectRafId = window.requestAnimationFrame(step);
  };
  inspectRafId = window.requestAnimationFrame(step);
}

function openInspectCard(entry: AquariumFishEntry): void {
  const spec = AQUARIUM_SPECIES_MAP[entry.speciesId];
  const dexCount = Math.max(
    1 + entry.extraCount,
    Math.floor(Number(fishingSnapshot.dexCounts?.[entry.speciesId] ?? 0) || 0),
  );
  const yieldInfo = calcAquariumTreatYield(entry.speciesId, entry.quality);

  inspectedSpeciesId = entry.speciesId;
  inspectRemainingMs = INSPECT_AUTO_CLOSE_MS;
  inspectHovered = false;
  inspectTimerFillEl.style.transform = 'scaleX(1)';

  inspectImgEl.src = spec.spriteUrl;
  inspectImgEl.alt = isEn() ? spec.nameEn : spec.nameZh;
  inspectNameEl.textContent = isEn() ? spec.nameEn : spec.nameZh;

  const qLabel = isEn() ? QUALITY_EN[entry.quality] : QUALITY_ZH[entry.quality];
  const rLabel = isEn() ? spec.rarityLabelEn : spec.rarityLabelZh;
  const caughtText = isEn() ? `Caught ×${dexCount}` : `已钓 ×${dexCount}`;

  inspectTagsEl.innerHTML = '';
  const rarityTag = document.createElement('span');
  rarityTag.className = 'aq-tag';
  rarityTag.style.background = `${spec.rarityColor}28`;
  rarityTag.style.color = spec.rarityColor;
  rarityTag.textContent = rLabel;
  inspectTagsEl.appendChild(rarityTag);

  for (const txt of [qLabel, `${entry.cm} cm`, caughtText]) {
    const tag = document.createElement('span');
    tag.className = 'aq-tag';
    tag.textContent = txt;
    inspectTagsEl.appendChild(tag);
  }
  if (entry.extraCount > 0) {
    const dupTag = document.createElement('span');
    dupTag.className = 'aq-tag';
    dupTag.style.background = 'rgba(251, 191, 36, 0.22)';
    dupTag.style.color = '#fde68a';
    dupTag.textContent = isEn() ? `+${entry.extraCount} extra` : `重复 ${entry.extraCount}`;
    inspectTagsEl.appendChild(dupTag);
  }

  inspectBioEl.textContent = isEn() ? spec.bioEn : spec.bioZh;

  inspectFootEl.innerHTML = '';
  if (entry.extraCount > 0) {
    const extraBtn = document.createElement('button');
    extraBtn.className = 'aq-btn-lime';
    extraBtn.type = 'button';
    const extraYield = yieldInfo.count * entry.extraCount;
    extraBtn.textContent = isEn()
      ? `Trade Extra → ${FLAVOR_ICON[yieldInfo.flavor]}×${extraYield}`
      : `换余 → ${FLAVOR_ICON[yieldInfo.flavor]}×${extraYield}`;
    extraBtn.addEventListener('click', () => {
      exchangeExtrasForSpecies(entry.speciesId);
      closeInspectCard();
    });
    inspectFootEl.appendChild(extraBtn);
  } else {
    const tradeBtn = document.createElement('button');
    tradeBtn.className = 'aq-btn-lime';
    tradeBtn.type = 'button';
    tradeBtn.textContent = isEn()
      ? `Trade ${FLAVOR_ICON[yieldInfo.flavor]}×${yieldInfo.count}`
      : `🍖 换 ${FLAVOR_ICON[yieldInfo.flavor]}×${yieldInfo.count}`;
    tradeBtn.addEventListener('click', () => {
      exchangeSpecimenFromTank(entry.speciesId);
      closeInspectCard();
    });
    inspectFootEl.appendChild(tradeBtn);
  }

  inspectCardEl.classList.add('open');
  startInspectCountdown();
}

function exchangeExtrasForSpecies(speciesId: AquariumFishEntry['speciesId']): void {
  const entry = aquariumState.tankFish.find((f) => f.speciesId === speciesId);
  if (!entry || entry.extraCount <= 0) return;
  const yieldInfo = calcAquariumTreatYield(speciesId, entry.quality);
  const totalCount = yieldInfo.count * entry.extraCount;
  entry.extraCount = 0;
  persistAquariumState(true);
  emitTreatDelta({ [yieldInfo.flavor]: totalCount });
  renderStaticChrome();
  showToast(
    isEn()
      ? `Traded extras → ${FLAVOR_LABEL_EN[yieldInfo.flavor]} ×${totalCount}`
      : `已换余 → ${FLAVOR_LABEL_ZH[yieldInfo.flavor]} ×${totalCount}`,
  );
}

function exchangeAllDuplicates(): void {
  const deltas: Record<FishingTreatFlavor, number> = { chicken: 0, salmon: 0, lobster: 0 };
  let cleared = 0;
  for (const entry of aquariumState.tankFish) {
    if (entry.extraCount > 0) {
      const y = calcAquariumTreatYield(entry.speciesId, entry.quality);
      deltas[y.flavor] += y.count * entry.extraCount;
      cleared += entry.extraCount;
      entry.extraCount = 0;
    }
  }
  if (cleared <= 0) return;
  persistAquariumState(true);
  emitTreatDelta(deltas);
  renderStaticChrome();
  const totalTreats = deltas.chicken + deltas.salmon + deltas.lobster;
  showToast(
    isEn()
      ? `Traded ${cleared} duplicates → ${totalTreats} treats!`
      : `已将 ${cleared} 条重复鱼换成 ${totalTreats} 根猫条！`,
  );
}

function exchangeSpecimenFromTank(speciesId: AquariumFishEntry['speciesId']): void {
  const idx = aquariumState.tankFish.findIndex((f) => f.speciesId === speciesId);
  if (idx < 0) return;
  const entry = aquariumState.tankFish[idx];
  const yieldInfo = calcAquariumTreatYield(speciesId, entry.quality);
  const totalCopies = 1 + Math.max(0, entry.extraCount);
  const totalTreats = yieldInfo.count * totalCopies;
  aquariumState.tankFish.splice(idx, 1);
  persistAquariumState(true);
  emitTreatDelta({ [yieldInfo.flavor]: totalTreats });
  renderStaticChrome();
  showToast(
    isEn()
      ? `Exchanged → ${FLAVOR_LABEL_EN[yieldInfo.flavor]} ×${totalTreats}`
      : `已换取 ${FLAVOR_LABEL_ZH[yieldInfo.flavor]} ×${totalTreats}`,
  );
}

function renderDrawerBody(): void {
  drawerBodyEl.innerHTML = '';

  if (activeDrawerTab === 'tank') {
    const dupTotal = getTotalDuplicates();
    if (dupTotal > 0) {
      const banner = document.createElement('div');
      banner.className = 'aq-dup-banner';
      const txt = document.createElement('span');
      txt.textContent = isEn() ? `${dupTotal} duplicate(s) stored` : `重复暂存 ${dupTotal} 条`;
      const btn = document.createElement('button');
      btn.className = 'aq-mini-btn accent';
      btn.type = 'button';
      btn.textContent = isEn() ? 'Trade All Extra' : '重复全换猫条';
      btn.addEventListener('click', () => exchangeAllDuplicates());
      banner.append(txt, btn);
      drawerBodyEl.appendChild(banner);
    }

    const optRow = document.createElement('div');
    optRow.className = 'aq-opt-row';
    const label = document.createElement('label');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = aquariumState.autoExchangeDuplicates;
    cb.addEventListener('change', () => {
      aquariumState.autoExchangeDuplicates = cb.checked;
      persistAquariumState(true);
    });
    const span = document.createElement('span');
    span.textContent = isEn() ? 'Auto-trade duplicate fish to treats' : '重复鱼自动换猫条';
    label.append(cb, span);
    optRow.appendChild(label);
    drawerBodyEl.appendChild(optRow);

    if (aquariumState.tankFish.length === 0) {
      const empty = document.createElement('div');
      empty.style.cssText = 'text-align:center;padding:24px 10px;font-size:11px;color:rgba(203,213,225,0.72);';
      empty.textContent = isEn()
        ? 'No fish swimming yet — go fishing to fill your aquarium!'
        : '鱼缸里还是空的，去钓鱼就会自动游进来啦 🎣';
      drawerBodyEl.appendChild(empty);
      return;
    }

    for (const entry of aquariumState.tankFish) {
      const spec = AQUARIUM_SPECIES_MAP[entry.speciesId];
      const yieldInfo = calcAquariumTreatYield(entry.speciesId, entry.quality);
      const row = document.createElement('div');
      row.className = 'aq-fish-row';

      const img = document.createElement('img');
      img.className = 'aq-fish-row-img';
      img.src = spec.spriteUrl;
      img.alt = isEn() ? spec.nameEn : spec.nameZh;

      const meta = document.createElement('div');
      meta.className = 'aq-fish-row-meta';

      const nameLine = document.createElement('div');
      nameLine.className = 'aq-fish-row-name';
      const nm = document.createElement('span');
      nm.textContent = isEn() ? spec.nameEn : spec.nameZh;
      nameLine.appendChild(nm);

      const totalOwned = 1 + Math.max(0, entry.extraCount);
      if (totalOwned > 1) {
        const pill = document.createElement('span');
        pill.className = 'aq-count-pill';
        pill.textContent = `×${totalOwned}`;
        nameLine.appendChild(pill);
      }

      const sub = document.createElement('div');
      sub.className = 'aq-fish-row-sub';
      const qTxt = isEn() ? QUALITY_EN[entry.quality] : QUALITY_ZH[entry.quality];
      const dupTxt =
        entry.extraCount > 0
          ? isEn()
            ? ` · ${entry.extraCount} extra`
            : ` · 重复 ${entry.extraCount}`
          : '';
      sub.textContent = `${isEn() ? spec.rarityLabelEn : spec.rarityLabelZh} · ${qTxt} · ${entry.cm}cm${dupTxt}`;

      meta.append(nameLine, sub);

      const actions = document.createElement('div');
      actions.className = 'aq-fish-row-actions';
      if (entry.extraCount > 0) {
        const extraBtn = document.createElement('button');
        extraBtn.className = 'aq-mini-btn accent';
        extraBtn.type = 'button';
        extraBtn.textContent = isEn() ? 'Extra' : '换余';
        extraBtn.title = isEn()
          ? `Trade ${entry.extraCount} duplicate(s) for treats`
          : `仅将 ${entry.extraCount} 条重复鱼换成猫条，保留鱼缸里这条`;
        extraBtn.addEventListener('click', () => exchangeExtrasForSpecies(entry.speciesId));
        actions.appendChild(extraBtn);
      }
      const tradeBtn = document.createElement('button');
      tradeBtn.className = 'aq-mini-btn';
      tradeBtn.type = 'button';
      tradeBtn.textContent = `${FLAVOR_ICON[yieldInfo.flavor]}×${yieldInfo.count * totalOwned}`;
      tradeBtn.title = isEn() ? 'Trade for treats' : '换取猫条';
      tradeBtn.addEventListener('click', () => exchangeSpecimenFromTank(entry.speciesId));
      actions.appendChild(tradeBtn);

      row.append(img, meta, actions);
      drawerBodyEl.appendChild(row);
    }
  } else {
    // Fish Dex Tab: all 12 aquatic species + drumstick + crown = 14 total catches
    const grid = document.createElement('div');
    grid.className = 'aq-dex-grid';

    for (const spec of AQUARIUM_SPECIES) {
      const tankMatch = aquariumState.tankFish.find((f) => f.speciesId === spec.id);
      const dexCnt = Math.max(
        tankMatch ? 1 + tankMatch.extraCount : 0,
        Math.floor(Number(fishingSnapshot.dexCounts?.[spec.id] ?? 0) || 0),
      );
      const unlocked = dexCnt > 0;
      const card = document.createElement('div');
      card.className = `aq-dex-card${unlocked ? '' : ' locked'}`;

      const img = document.createElement('img');
      img.className = 'aq-dex-thumb';
      img.src = spec.spriteUrl;
      img.alt = isEn() ? spec.nameEn : spec.nameZh;

      const info = document.createElement('div');
      info.className = 'aq-dex-info';
      const name = document.createElement('div');
      name.className = 'aq-dex-name';
      name.style.color = unlocked ? spec.rarityColor : '#94a3b8';
      name.textContent = unlocked ? (isEn() ? spec.nameEn : spec.nameZh) : '???';

      const cnt = document.createElement('div');
      cnt.className = 'aq-dex-count';
      cnt.textContent = unlocked
        ? isEn()
          ? `Caught ×${dexCnt}`
          : `已钓 ×${dexCnt}`
        : isEn()
          ? spec.rarityLabelEn
          : spec.rarityLabelZh;

      info.append(name, cnt);
      card.append(img, info);
      grid.appendChild(card);
    }

    // Special treasures: Drumstick, Golden Crown & Diamond Crown
    const specials: Array<{
      id: 'drumstick' | 'crown' | 'diamond_crown';
      emoji: string;
      nameZh: string;
      nameEn: string;
      color: string;
    }> = [
      { id: 'drumstick', emoji: '🍗', nameZh: '大鸡腿', nameEn: 'Drumstick', color: '#86efac' },
      { id: 'crown', emoji: '👑', nameZh: '黄金皇冠', nameEn: 'Golden Crown', color: '#facc15' },
      { id: 'diamond_crown', emoji: '💎', nameZh: '钻石皇冠', nameEn: 'Diamond Crown', color: '#7dd3fc' },
    ];
    for (const sp of specials) {
      const cntVal = Math.floor(Number(fishingSnapshot.dexCounts?.[sp.id] ?? 0) || 0);
      const unlocked =
        cntVal > 0 ||
        (sp.id === 'crown' && fishingSnapshot.crownUnlocked) ||
        (sp.id === 'diamond_crown' && fishingSnapshot.diamondCrownUnlocked);
      const card = document.createElement('div');
      card.className = `aq-dex-card${unlocked ? '' : ' locked'}`;

      const em = document.createElement('div');
      em.className = 'aq-dex-emoji';
      em.textContent = sp.emoji;

      const info = document.createElement('div');
      info.className = 'aq-dex-info';
      const name = document.createElement('div');
      name.className = 'aq-dex-name';
      name.style.color = unlocked ? sp.color : '#94a3b8';
      name.textContent = unlocked ? (isEn() ? sp.nameEn : sp.nameZh) : '???';

      const cnt = document.createElement('div');
      cnt.className = 'aq-dex-count';
      cnt.textContent = unlocked
        ? isEn()
          ? `Caught ×${Math.max(1, cntVal)}`
          : `已钓 ×${Math.max(1, cntVal)}`
        : isEn()
          ? 'Special'
          : '奇珍';

      info.append(name, cnt);
      card.append(em, info);
      grid.appendChild(card);
    }

    drawerBodyEl.appendChild(grid);
  }
}

const engine = mountAquariumView({
  preview: IS_PREVIEW,
  locale: () => currentLocaleTag,
  toast: showToast,
  inspect: (entry) => {
    if (drawerOpen) return;
    openInspectCard(entry);
  },
});

// Inspect card hover-pause listeners
inspectCardEl.addEventListener('mouseenter', () => {
  inspectHovered = true;
});
inspectCardEl.addEventListener('mouseleave', () => {
  inspectHovered = false;
  inspectLastTickMs = performance.now();
});
inspectCloseBtn.addEventListener('click', () => closeInspectCard());

// Bottom pill controls
dragBtn.addEventListener('mousedown', (ev) => {
  if (ev.button !== 0 || !IS_TAURI) return;
  draggingWindow = true;
  invoke('start_aquarium_drag').catch(() => {
    draggingWindow = false;
  });
});

// Alt+Drag anywhere on the tank moves the aquarium window even when pill buttons are hidden.
tankWrapEl.addEventListener(
  'mousedown',
  (ev) => {
    if (ev.button !== 0 || !ev.altKey || !IS_TAURI || drawerOpen) return;
    ev.preventDefault();
    ev.stopPropagation();
    draggingWindow = true;
    invoke('start_aquarium_drag').catch(() => {
      draggingWindow = false;
    });
  },
  true,
);

window.addEventListener('mouseup', () => {
  if (!draggingWindow || !IS_TAURI) return;
  draggingWindow = false;
  invoke('aquarium_finish_drag').catch(() => {});
});
window.addEventListener('blur', () => {
  if (!draggingWindow || !IS_TAURI) return;
  draggingWindow = false;
  invoke('aquarium_finish_drag').catch(() => {});
});

snapBtn.addEventListener('click', () => {
  if (IS_TAURI) {
    invoke<DockInfoPayload | null>('aquarium_snap_to_pet')
      .then((info) => {
        if (info) {
          aquariumState.docked = info.docked;
          aquariumState.dockSide = info.dockSide === 'left' ? 'left' : 'right';
          persistAquariumState(false);
          renderStaticChrome();
        }
      })
      .catch(() => {});
  }
});

labelsBtn.addEventListener('click', () => {
  aquariumState.showLabels = !aquariumState.showLabels;
  persistAquariumState(true);
  renderStaticChrome();
});

crownBtn.addEventListener('click', () => {
  aquariumState.showCrownDecor = !aquariumState.showCrownDecor;
  persistAquariumState(true);
  renderStaticChrome();
});

manageBtn.addEventListener('click', () => {
  drawerOpen = !drawerOpen;
  if (drawerOpen) closeInspectCard();
  drawerEl.classList.toggle('open', drawerOpen);
  document.documentElement.classList.toggle('aq-drawer-open', drawerOpen);
  renderStaticChrome();
});

drawerCloseBtn.addEventListener('click', () => {
  drawerOpen = false;
  drawerEl.classList.remove('open');
  document.documentElement.classList.remove('aq-drawer-open');
  renderStaticChrome();
});

tabTankBtn.addEventListener('click', () => {
  activeDrawerTab = 'tank';
  tabTankBtn.classList.add('active');
  tabDexBtn.classList.remove('active');
  renderDrawerBody();
});

tabDexBtn.addEventListener('click', () => {
  activeDrawerTab = 'dex';
  tabDexBtn.classList.add('active');
  tabTankBtn.classList.remove('active');
  renderDrawerBody();
});

closeTankBtn.addEventListener('click', () => {
  aquariumState.enabled = false;
  persistAquariumState(true);
  if (IS_TAURI) {
    invoke('close_aquarium_window').catch(() => {});
  }
});

// 8-Way Proportional Edge & Corner Drag-to-Resize
(() => {
  const MIN_USER_SCALE = 0.62;
  const MAX_USER_SCALE = 1.65;
  let activeResizeDir: string | null = null;
  let startScreenX = 0;
  let startScreenY = 0;
  let startRect: AquariumRectPayload | null = null;
  let pendingScale: number | null = null;
  let pendingFreeX: number | null = null;
  let pendingFreeY: number | null = null;
  let resizeInFlight = false;
  let lastAppliedScale = aquariumState.userScale || 1.0;

  const flushResize = () => {
    if (resizeInFlight || pendingScale === null || !IS_TAURI) return;
    const scaleToApply = pendingScale;
    const fx = pendingFreeX;
    const fy = pendingFreeY;
    pendingScale = null;
    resizeInFlight = true;
    lastAppliedScale = scaleToApply;
    invoke<DockInfoPayload | null>('aquarium_resize_proportional', {
      userScale: scaleToApply,
      freeX: fx,
      freeY: fy,
    })
      .catch(() => {})
      .finally(() => {
        resizeInFlight = false;
        if (pendingScale !== null) {
          window.requestAnimationFrame(flushResize);
        }
      });
  };

  document.querySelectorAll<HTMLDivElement>('.aq-rz').forEach((handle) => {
    handle.addEventListener('pointerdown', async (ev) => {
      if (ev.button !== 0 || !IS_TAURI || drawerOpen) return;
      ev.preventDefault();
      ev.stopPropagation();
      const dir = handle.dataset.resize || 'se';
      handle.setPointerCapture(ev.pointerId);
      activeResizeDir = dir;
      startScreenX = ev.screenX;
      startScreenY = ev.screenY;
      tankWrapEl?.classList.add('is-resizing');
      try {
        startRect = await invoke<AquariumRectPayload | null>('aquarium_get_rect');
        if (startRect) {
          lastAppliedScale = startRect.userScale || aquariumState.userScale || 1.0;
        }
      } catch {
        startRect = null;
      }
    });

    handle.addEventListener('pointermove', (ev) => {
      if (!activeResizeDir || !startRect) return;
      const dir = activeResizeDir;
      const sf = Math.max(0.5, startRect.scaleFactor || 1);
      const startWLog = Math.max(120, startRect.width / sf);
      const startHLog = Math.max(90, startRect.height / sf);
      const dx = ev.screenX - startScreenX;
      const dy = ev.screenY - startScreenY;

      const sx = dir.includes('e') ? 1 : dir.includes('w') ? -1 : 0;
      const sy = dir.includes('s') ? 1 : dir.includes('n') ? -1 : 0;

      let ratio = 1;
      if (sx !== 0 && sy === 0) {
        ratio = (startWLog + sx * dx) / startWLog;
      } else if (sy !== 0 && sx === 0) {
        ratio = (startHLog + sy * dy) / startHLog;
      } else {
        const rX = (startWLog + sx * dx) / startWLog;
        const rY = (startHLog + sy * dy) / startHLog;
        ratio = Math.abs(rX - 1) >= Math.abs(rY - 1) ? rX : rY;
      }

      const baseUserScale = Math.max(MIN_USER_SCALE, startRect.userScale || 1.0);
      const nextScale = Math.max(
        MIN_USER_SCALE,
        Math.min(MAX_USER_SCALE, Math.round(baseUserScale * ratio * 1000) / 1000),
      );
      if (Math.abs(nextScale - lastAppliedScale) < 0.004) return;

      pendingScale = nextScale;
      if (startRect.docked) {
        pendingFreeX = null;
        pendingFreeY = null;
      } else {
        const nextWPhys = Math.round((startRect.width / baseUserScale) * nextScale);
        const nextHPhys = Math.round((startRect.height / baseUserScale) * nextScale);
        pendingFreeX = dir.includes('w') ? startRect.x + (startRect.width - nextWPhys) : startRect.x;
        pendingFreeY = dir.includes('n') ? startRect.y + (startRect.height - nextHPhys) : startRect.y;
      }
      window.requestAnimationFrame(flushResize);
    });

    const finishResize = (ev: PointerEvent) => {
      if (!activeResizeDir) return;
      try {
        handle.releasePointerCapture(ev.pointerId);
      } catch {
        // ignore if already released
      }
      activeResizeDir = null;
      startRect = null;
      tankWrapEl?.classList.remove('is-resizing');
      if (Math.abs(aquariumState.userScale - lastAppliedScale) >= 0.004) {
        aquariumState.userScale = lastAppliedScale;
        persistAquariumState(true);
      }
    };

    handle.addEventListener('pointerup', finishResize);
    handle.addEventListener('pointercancel', finishResize);

    handle.addEventListener('dblclick', (ev) => {
      if (!IS_TAURI || drawerOpen) return;
      ev.preventDefault();
      ev.stopPropagation();
      aquariumState.userScale = 1.0;
      lastAppliedScale = 1.0;
      persistAquariumState(true);
      invoke('aquarium_resize_proportional', { userScale: 1.0, freeX: null, freeY: null }).catch(() => {});
      showToast(isEn() ? 'Reset aquarium size' : '已恢复默认鱼缸大小');
    });
  });
})();

for (const flv of ['chicken', 'salmon', 'lobster'] as const) {
  treatBtns[flv].addEventListener('click', () => {
    const stock = Math.max(0, Math.floor(fishingSnapshot.treatBag?.[flv] ?? 0));
    if (stock <= 0) return;
    if (IS_TAURI) {
      invoke('aquarium_feed_treat_from_tank', { flavor: flv }).catch(() => {});
    }
    showToast(isEn() ? `Feeding ${FLAVOR_LABEL_EN[flv]}!` : `递出 ${FLAVOR_LABEL_ZH[flv]} 给小猫！`);
  });
}

function applyIncomingAquariumState(raw: unknown): void {
  aquariumState = normalizeAquariumState(raw);
  saveAquariumState(aquariumState);
  renderStaticChrome();
}

function handleIncomingCatchSplash(p: AquariumCatchEventPayload): void {
  if (!p || !AQUARIUM_SPECIES_MAP[p.speciesId]) return;
  let entry = aquariumState.tankFish.find((f) => f.speciesId === p.speciesId);
  if (!entry) {
    entry = {
      uid: `aq-${p.speciesId}-${Date.now()}`,
      speciesId: p.speciesId,
      cm: p.cm,
      quality: p.quality,
      caughtAt: new Date().toTimeString().slice(0, 5),
      extraCount: p.isDuplicate ? 1 : 0,
    };
    if (aquariumState.tankFish.length < (aquariumState.maxSlots || AQUARIUM_MAX_SLOTS)) {
      aquariumState.tankFish.unshift(entry);
      saveAquariumState(aquariumState);
      renderStaticChrome();
    }
  }
  // Splash the fish into the water without auto-opening the inspect card!
  engine.splashInFish(entry, p.fromSide ?? aquariumState.dockSide);
  const spec = AQUARIUM_SPECIES_MAP[p.speciesId];
  const nm = isEn() ? spec.nameEn : spec.nameZh;
  if (p.isDuplicate) {
    showToast(
      isEn()
        ? `${nm} duplicate +1${p.justUpgraded ? ' (New Record!)' : ''}`
        : `${nm} 重复 +1${p.justUpgraded ? '（刷新纪录！）' : ''}`,
    );
  } else {
    showToast(isEn() ? `${nm} splashed into tank!` : `${nm} 噗通游进鱼缸啦！`);
  }
}

async function bootstrap(): Promise<void> {
  let legacy = false;
  // Always keep same-origin BroadcastChannel + storage sync active as an instant secondary channel
  channel?.addEventListener('message', (ev) => {
    if (ev.data?.type === 'state' && ev.data.state) {
      applyIncomingAquariumState(ev.data.state);
    } else if (ev.data?.type === 'catch' && ev.data.payload) {
      handleIncomingCatchSplash(ev.data.payload as AquariumCatchEventPayload);
    }
  });
  window.addEventListener('storage', (ev) => {
    if (!IS_PREVIEW && ev.key === 'kurocat_aquarium_v1' && ev.newValue) {
      try {
        applyIncomingAquariumState(JSON.parse(ev.newValue));
      } catch {
        // ignore malformed storage
      }
    }
  });

  if (IS_TAURI) {
    // The native window is reused after closing. A hidden WebView can keep
    // ticking even when the document visibility API still reports "visible".
    const blocked = new Set<string>();
    const block = (key: string, paused: boolean) => {
      if (paused) blocked.add(key);
      else blocked.delete(key);
      engine.setVisible(blocked.size === 0);
    };
    await Promise.all([
      listen<boolean>('kuro-aquarium-visibility', (ev) => {
        const shown = Boolean(ev.payload);
        block('tank', !shown);
        if (shown) triggerAqHudIntroReveal();
      }).catch(() => {}),
      listen<boolean>('kuro-pet-visibility', ev => block('pet', !ev.payload)).catch(() => {}),
      listen<boolean>('kuro-display-sleep', ev => block('sleep', ev.payload)).catch(() => {}),
      listen<boolean>('kuro-pause-guard', ev => block('guard', ev.payload)).catch(() => {}),
    ]);
    try {
      const s = await invoke<{ desktopHudMode?: string; hudHotkey?: string }>('get_settings');
      if (s) {
        applyAqHudMode(normalizeHudMode(s.desktopHudMode), s.hudHotkey);
      }
    } catch {
      // keep default auto
    }
    legacy = await invoke<boolean>('is_win7_ulw_mode').catch(() => false);
    try {
      const loc = await invoke<string>('get_resolved_locale');
      currentLocaleTag = loc && loc.trim() ? loc.trim() : navigator.language || 'zh-CN';
      currentLocale = currentLocaleTag.toLowerCase().startsWith('zh') ? 'zh' : 'en';
    } catch {
      currentLocaleTag = navigator.language || 'zh-CN';
      currentLocale = currentLocaleTag.toLowerCase().startsWith('zh') ? 'zh' : 'en';
    }

    try {
      const rawAq = await invoke<unknown>('aquarium_get_state');
      if (rawAq) {
        aquariumState = normalizeAquariumState(rawAq);
        saveAquariumState(aquariumState);
      }
    } catch {
      // keep localStorage fallback
    }

    try {
      const rawFish = await invoke<unknown>('get_fishing_state');
      if (rawFish) {
        fishingSnapshot = normalizeFishingSnapshot(rawFish);
      }
    } catch {
      fishingSnapshot = normalizeFishingSnapshot(DEFAULT_FISHING_SNAPSHOT);
    }

    try {
      const dock = await invoke<DockInfoPayload>('aquarium_get_dock_info');
      if (dock) {
        block('tank', dock.open === false);
        aquariumState.docked = dock.docked;
        aquariumState.dockSide = dock.dockSide === 'left' ? 'left' : 'right';
      }
    } catch {
      // ignore
    }

    try {
      await listen<unknown>('kuro-aquarium-state', (ev) => {
        applyIncomingAquariumState(ev.payload);
      });
    } catch {
      // ignore
    }

    try {
      await listen<unknown>('kuro-fishing-state', (ev) => {
        fishingSnapshot = normalizeFishingSnapshot(ev.payload);
        renderStaticChrome();
      });
    } catch {
      // ignore
    }

    try {
      await listen<DockInfoPayload>('kuro-aquarium-dock', (ev) => {
        const d = ev.payload;
        if (!d) return;
        aquariumState.docked = Boolean(d.docked);
        aquariumState.dockSide = d.dockSide === 'left' ? 'left' : 'right';
        renderStaticChrome();
      });
    } catch {
      // ignore
    }

    try {
      await listen<AquariumCatchEventPayload>('kuro-aquarium-catch', (ev) => {
        handleIncomingCatchSplash(ev.payload);
      });
    } catch {
      // ignore
    }

    try {
      await listen<{ language?: string; desktopHudMode?: string; hudHotkey?: string }>('kuro-settings', (ev) => {
        const lang = ev.payload?.language;
        if (lang) {
          currentLocaleTag = lang === 'auto' ? (navigator.language || 'zh-CN') : lang;
          currentLocale = currentLocaleTag.toLowerCase().startsWith('zh') ? 'zh' : 'en';
          renderStaticChrome();
        }
        if (ev.payload?.desktopHudMode !== undefined || ev.payload?.hudHotkey !== undefined) {
          applyAqHudMode(
            normalizeHudMode(ev.payload?.desktopHudMode ?? desktopHudMode),
            ev.payload?.hudHotkey,
          );
        }
      });
    } catch {
      // ignore
    }

    try {
      await listen<{ mode?: string; hotkey?: string }>('kuro-desktop-hud-toggled', (ev) => {
        const mode = normalizeHudMode(ev.payload?.mode ?? desktopHudMode);
        applyAqHudMode(mode, ev.payload?.hotkey);
        showAqHudToggledToast(mode, ev.payload?.hotkey);
      });
    } catch {
      // ignore
    }
  } else {
    // Pure browser preview mode (e.g. http://localhost:1420/aquarium.html?demo=1)
    if (IS_PREVIEW) {
      const sampleIds: AquariumFishEntry['speciesId'][] = [
        'oarfish',
        'angler',
        'narwhal',
        'manta',
        'arowana',
        'crab',
        'turtle',
        'puffer',
      ];
      aquariumState.tankFish = sampleIds.map((sid, i) => {
        const sp = AQUARIUM_SPECIES_MAP[sid];
        return {
          uid: `demo-${sid}`,
          speciesId: sid,
          cm: Math.round((sp.minCm + sp.maxCm) * 0.65),
          quality: (i % 3) as 0 | 1 | 2,
          caughtAt: '12:00',
          extraCount: i === 5 || i === 6 ? 1 : 0,
        };
      });
      fishingSnapshot.crownUnlocked = true;
      fishingSnapshot.dexCounts.crown = 1;
      fishingSnapshot.treatBag = { chicken: 4, salmon: 3, lobster: 2 };
    }
  }

  renderStaticChrome();
  triggerAqHudIntroReveal();
  await engine.start(legacy);
}

void bootstrap();
