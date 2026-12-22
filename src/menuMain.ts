import './style.css';
import { copyTextToClipboard } from './clipboardText';
import { syncDeskOptions } from './deskOptions';
import { invoke } from '@tauri-apps/api/core';
import { emit, listen } from '@tauri-apps/api/event';
import { CAT_PIANO_SKILL_ID } from './piano/catPianoSkillMeta';
import {
  isSkillPinnedToDock,
  setSkillPinnedToDock,
  SKILL_DOCK_EVENT_PIN,
} from './skillDockPrefs';
import { DEFAULT_TAIL_KEY_IDS, type KeyboardOrientation, type TailKeyMode } from './tailKeyTypes';
import { DEFAULT_BUILTIN_CATS, isNonCatBreedId, type CatSkinConfig } from './catSkins';
import {
  getImportedSkinIds,
  getPinnedFirstSkinIds,
  initInlineWardrobe,
  isInlineTextInputFocused,
  isOpenCharacterSkinId,
  setInlineWardrobeState,
  syncInlineWardrobe,
} from './menuInlineWardrobe';
import {
  checkInlineSkillUpdates,
  clearSkillWorkflowActive,
  initInlineSkills,
  isSkillTextInputFocused,
  notifyInlineSkillsCafeState,
  notifyInlineSkillsPianoState,
  refreshInlineSkills,
  shouldStayOnInteractTab,
} from './menuInlineSkills';
import type { WardrobeState } from './wardrobeTypes';
import {
  isNameTagMaterial,
  resolveCatNameTagEntry,
  sanitizeTagName,
  type CatNameTagEntry,
  type CatNameTagMap,
} from './catNameTag';
import type { TreatFlavor } from './treatTypes';
import {
  ALL_FISHING_CATCH_IDS,
  DEFAULT_FISHING_SNAPSHOT,
  FISHING_UNLIMITED_CASTS_TEST,
  KEYS_PER_FISHING_CAST,
  isFishingUnlimitedCasts,
  normalizeFishingRuleMode,
  normalizeFishingSceneId,
  normalizeFishingTreatFlavor,
  type FishingCatchId,
  type FishingMenuCommand,
  type FishingRuleMode,
  type FishingSnapshot,
  type FishingTreatFlavor,
} from './fishingTypes';
import {
  KNITTING_SCARF_TARGET_SECONDS,
  KNITTING_STORAGE_KEY,
  KNITTING_TARGET_SECONDS,
  loadKnittingPersisted,
  mergeKnittingPersisted,
  saveKnittingPersisted,
  type KnittingPersistedState,
} from './knittingState';
import { isKeyboardLayoutId, normalizeKeyboardLayout, type KeyboardLayoutId } from './keyboardLayout';
import { normalizeObsEyeAnchor, type ObsEyeAnchor } from './obsEyeAnchor';
import {
  applyDomTranslations,
  getActiveLocale,
  isMacPlatform,
  isWindowsPlatform,
  localizeBreedName,
  normalizeLanguageSetting,
  onLocaleLoaded,
  localeDirection,
  setActiveLocale,
  setActiveLocaleAsync,
  t,
} from './i18n';

interface AppSettings {
  x: number | null;
  y: number | null;
  displayId?: string | null;
  windowsDisplayId?: string | null;
  scale: number;
  opacity?: number;
  alwaysOnTop: boolean;
  yieldOnFullscreen?: boolean;
  clickThroughLocked: boolean;
  showKeyBubbles: boolean;
  soundEnabled: boolean;
  idlePurrEnabled?: boolean;
  typingSoundEnabled?: boolean;
  soundVolume?: number;
  soundMuted?: boolean;
  expressionHotkeys?: boolean;
  pauseHotkey?: string;
  desktopHudMode?: 'auto' | 'always' | 'hidden';
  hudHotkey?: string;
  autostart: boolean;
  autostartAdmin?: boolean;
  catBreed: string;
  laoWuHandover?: boolean;
  mcpEnabled: boolean;
  mcpPort: number;
  keyboardLayout: KeyboardLayoutId;
  trackpadEnabled?: boolean;
  whiteKeyboard?: boolean;
  keyboardOrientation: KeyboardOrientation;
  privacyPasswordGuard: boolean;
  tailKeyMode: TailKeyMode;
  tailKeyIds: string[];
  obsEnabled: boolean;
  obsPort: number;
  obsHidePet: boolean;
  obsEyeAnchor?: ObsEyeAnchor;
  liveCaptureEnabled?: boolean;
  liveChromaColor?: 'blue' | 'green' | 'magenta';
  liveHidePet?: boolean;
  renderMode?: '2d' | '3d';
  collarColor?: 'none' | 'red' | 'blue' | 'pink' | 'green';
  catNameTags?: CatNameTagMap;
  headphoneMode?: 'auto' | 'on' | 'off';
  tabletMode?: 'auto' | 'mouse' | 'tablet';
  gamepadMode?: 'auto' | 'off' | 'on';
  eyeGazeMode?: 'screen' | 'window';
  hoverFadeMode?: 'off' | 'ctrl' | 'locked';
  fpsCap?: number;
  language?: string;
  treatFlavor?: TreatFlavor;
  treatFedCount?: number;
  companionMode?: 'quiet' | 'clingy';
  companionBubbleStyle?: 'text' | 'emoji';
  companionNightLamp?: boolean;
  petQuickActionsEnabled?: boolean;
}

interface UpdateInfo {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseUrl: string;
  changelogUrl?: string;
  assetName: string | null;
  downloadUrl: string | null;
  assetSha256: string | null;
  assetSize: number | null;
  installKind: string;
  notesSummary: string;
  releaseNotes?: string[];
}

interface UpdateProgressEvent {
  stage: 'checking' | 'available' | 'up_to_date' | 'downloading' | 'verifying' | 'installing' | 'error';
  message: string;
  info?: UpdateInfo | null;
}

interface AdminStatus {
  supported: boolean;
  elevated: boolean;
  macInputDiag?: boolean;
  linuxWaylandInputHint?: boolean;
}

interface PetRuntimeStatus {
  visible: boolean;
  pausedGuard: boolean;
}

interface DisplayOption {
  id: string;
  name: string;
  index: number;
  primary: boolean;
}

interface DisplaySelectorState {
  supported: boolean;
  selectedId: string | null;
  displays: DisplayOption[];
}

type MenuTabId = 'appearance' | 'interact' | 'system';
type SystemAccordionSectionId = 'sysInput' | 'sysAudio' | 'sysPrivacy' | 'sysStream' | 'sysMcp';
type InteractSectionId =
  | 'style'
  | 'fishing'
  | 'treat'
  | 'piano'
  | 'companionMode'
  | SystemAccordionSectionId;

const SYSTEM_ACCORDION_SECTIONS: readonly SystemAccordionSectionId[] = [
  'sysInput',
  'sysAudio',
  'sysPrivacy',
  'sysStream',
  'sysMcp',
];

const BREED_COLLAPSED_STORAGE_KEY = 'kurocat_breed_collapsed';
const BUILTIN_BREEDS_COLLAPSED_STORAGE_KEY = 'kurocat_builtin_breeds_collapsed';
const INTERACT_COLLAPSED_STORAGE_KEY = 'kurocat_interact_collapsed_v5';

const DEFAULT_INTERACT_COLLAPSED: Record<InteractSectionId, boolean> = {
  style: false,
  fishing: true,
  treat: true,
  piano: true,
  companionMode: true,
  sysInput: true,
  sysAudio: true,
  sysPrivacy: true,
  sysStream: true,
  sysMcp: true,
};

function loadBreedCollapsed(): boolean {
  try {
    return window.localStorage.getItem(BREED_COLLAPSED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function saveBreedCollapsed(collapsed: boolean): void {
  try {
    window.localStorage.setItem(BREED_COLLAPSED_STORAGE_KEY, collapsed ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

function loadBuiltinBreedsCollapsed(): boolean {
  try {
    return window.localStorage.getItem(BUILTIN_BREEDS_COLLAPSED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function saveBuiltinBreedsCollapsed(collapsed: boolean): void {
  try {
    window.localStorage.setItem(BUILTIN_BREEDS_COLLAPSED_STORAGE_KEY, collapsed ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

function loadInteractCollapsed(): Record<InteractSectionId, boolean> {
  const out: Record<InteractSectionId, boolean> = { ...DEFAULT_INTERACT_COLLAPSED };
  try {
    const raw = window.localStorage.getItem(INTERACT_COLLAPSED_STORAGE_KEY);
    if (!raw) return out;
    const parsed = JSON.parse(raw) as Partial<Record<InteractSectionId, unknown>>;
    (Object.keys(out) as InteractSectionId[]).forEach((k) => {
      if (typeof parsed[k] === 'boolean') {
        out[k] = parsed[k] as boolean;
      }
    });
  } catch {
    // ignore storage errors
  }
  return out;
}

function saveInteractCollapsed(state: Record<InteractSectionId, boolean>): void {
  try {
    window.localStorage.setItem(INTERACT_COLLAPSED_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

let settings: AppSettings = {
  x: null,
  y: null,
  scale: 1,
  opacity: 1,
  alwaysOnTop: true,
  yieldOnFullscreen: false,
  clickThroughLocked: false,
  showKeyBubbles: true,
  soundEnabled: true,
  idlePurrEnabled: false,
  typingSoundEnabled: false,
  soundVolume: 1,
  soundMuted: false,
  expressionHotkeys: true,
  pauseHotkey: 'Alt+Shift+P',
  desktopHudMode: 'auto',
  hudHotkey: 'Alt+Shift+H',
  autostart: true,
  autostartAdmin: false,
  catBreed: 'black',
  laoWuHandover: true,
  mcpEnabled: true,
  mcpPort: 27420,
  keyboardLayout: isMacPlatform() ? 'macbook' : '65',
  trackpadEnabled: false,
  whiteKeyboard: false,
  keyboardOrientation: 'cat',
  privacyPasswordGuard: true,
  tailKeyMode: 'smart',
  tailKeyIds: [...DEFAULT_TAIL_KEY_IDS],
  obsEnabled: false,
  obsPort: 27421,
  obsHidePet: false,
  obsEyeAnchor: 'center',
  liveCaptureEnabled: false,
  liveChromaColor: 'blue',
  liveHidePet: false,
  renderMode: '3d',
  collarColor: 'none',
  catNameTags: {},
  headphoneMode: 'off',
  tabletMode: 'auto',
  gamepadMode: 'auto',
  eyeGazeMode: 'screen',
  hoverFadeMode: 'off',
  fpsCap: 0,
  language: 'auto',
  treatFlavor: 'chicken',
  treatFedCount: 0,
  companionMode: 'clingy',
  companionBubbleStyle: 'text',
  companionNightLamp: true,
  petQuickActionsEnabled: true,
};

function cloneDefaultFishingSnapshot(): FishingSnapshot {
  return {
    ...DEFAULT_FISHING_SNAPSHOT,
    ingredients: { ...DEFAULT_FISHING_SNAPSHOT.ingredients },
    treatBag: { ...DEFAULT_FISHING_SNAPSHOT.treatBag },
    dexCounts: { ...DEFAULT_FISHING_SNAPSHOT.dexCounts },
  };
}

let inTauriMode = true;
let fishingState: FishingSnapshot = cloneDefaultFishingSnapshot();

let catList: CatSkinConfig[] = [...DEFAULT_BUILTIN_CATS];
let resolvedBackendLocale: string | null = null;
let sliderDragging = false;
let opacitySliderDragging = false;
let volumeSliderDragging = false;
let currentAppVersion = '5.2.0';
let cachedUpdateInfo: UpdateInfo | null = null;
let updateBusy = false;
const LAST_MENU_TAB_STORAGE_KEY = 'kurocat_menu_last_tab';

function loadLastMenuTab(): MenuTabId {
  try {
    const raw = window.localStorage.getItem(LAST_MENU_TAB_STORAGE_KEY);
    if (raw === 'appearance' || raw === 'interact' || raw === 'system') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'appearance';
}

function saveLastMenuTab(tab: MenuTabId): void {
  try {
    window.localStorage.setItem(LAST_MENU_TAB_STORAGE_KEY, tab);
  } catch {
    // ignore storage errors
  }
}

let activeTab: MenuTabId = loadLastMenuTab();
let userTabClickEpoch = 0;
let breedCollapsed = loadBreedCollapsed();
let builtinBreedsCollapsed = loadBuiltinBreedsCollapsed();
let interactCollapsed: Record<InteractSectionId, boolean> = loadInteractCollapsed();
let shouldScrollActiveBreed = true;
let settingsPatchSeq = 0;
let padUnavailable = false;
let adminStatus: AdminStatus = { supported: false, elevated: true, macInputDiag: false };
let waylandGrantInFlight = false;
let petRuntimeStatus: PetRuntimeStatus = { visible: true, pausedGuard: false };
let displaySelectorState: DisplaySelectorState = {
  supported: false,
  selectedId: null,
  displays: [],
};
let pauseHotkeyStatus: 'active' | 'conflict' | 'disabled' = 'active';
let recordingPauseHotkey = false;
let hudHotkeyStatus: 'active' | 'conflict' | 'disabled' = 'active';
let recordingHudHotkey = false;
let nameTagComposing = false;
let nameTagDebounceTimer: number | null = null;
let lastSyncedTagBreed = '';

const menuEl = document.getElementById('context-menu') as HTMLDivElement;
const tabBodyEl = document.getElementById('menu-tab-body') as HTMLDivElement | null;
const breedCardEl = document.getElementById('breed-card') as HTMLElement | null;
const btnBreedCollapseEl = document.getElementById('btn-breed-collapse') as HTMLButtonElement | null;
const breedActivePreviewEl = document.getElementById('breed-active-preview') as HTMLSpanElement | null;
const builtinBreedsWrapEl = document.getElementById('builtin-breeds-wrap') as HTMLDivElement | null;
const btnBuiltinBreedsCollapseEl = document.getElementById('btn-builtin-breeds-collapse') as HTMLButtonElement | null;
const builtinBreedsCountEl = document.getElementById('builtin-breeds-count') as HTMLSpanElement | null;
const builtinBreedsSummaryEl = document.getElementById('builtin-breeds-summary') as HTMLSpanElement | null;
const breedPillsEl = document.getElementById('breed-pills') as HTMLDivElement;
const breedCountEl = document.getElementById('breed-count') as HTMLSpanElement | null;
const scaleSliderEl = document.getElementById('scale-slider') as HTMLInputElement;
const scaleValueEl = document.getElementById('scale-value') as HTMLButtonElement;
const opacitySliderEl = document.getElementById('opacity-slider') as HTMLInputElement | null;
const opacityValueEl = document.getElementById('opacity-value') as HTMLButtonElement | null;
const volumeSliderEl = document.getElementById('volume-slider') as HTMLInputElement | null;
const volumeValueEl = document.getElementById('volume-value') as HTMLButtonElement | null;
const btnVolumeMuteEl = document.getElementById('btn-volume-mute') as HTMLButtonElement | null;
const btnHeaderMuteEl = document.getElementById('btn-header-mute') as HTMLButtonElement | null;
const tailModeBadgeEl = document.getElementById('tail-mode-badge') as HTMLSpanElement;
const tailKeysCountEl = document.getElementById('tail-keys-count') as HTMLSpanElement;
const treatFedBadgeEl = document.getElementById('treat-fed-badge') as HTMLSpanElement | null;
const btnOpenTailPickerEl = document.getElementById('btn-open-tail-picker') as HTMLButtonElement | null;
const langSelectEl = document.getElementById('lang-select') as HTMLSelectElement | null;
const petStatusBannerEl = document.getElementById('pet-status-banner') as HTMLDivElement | null;
const petStatusTextEl = document.getElementById('pet-status-text') as HTMLSpanElement | null;
const btnPetStatusRestoreEl = document.getElementById('btn-pet-status-restore') as HTMLButtonElement | null;
const displaySelectRowEl = document.getElementById('display-select-row') as HTMLDivElement | null;
const displaySelectEl = document.getElementById('display-select') as HTMLSelectElement | null;
const btnHeaderAdminEl = document.getElementById('btn-header-admin') as HTMLButtonElement | null;
const btnFooterAdminEl = document.getElementById('btn-footer-admin') as HTMLButtonElement | null;
const footerAdminLabelEl = document.getElementById('footer-admin-label') as HTMLSpanElement | null;
const sysAdminBannerEl = document.getElementById('sys-admin-banner') as HTMLDivElement | null;
const swAutostartEl = document.getElementById('sw-autostart') as HTMLButtonElement | null;
const autostartAdminWrapEl = document.getElementById('autostart-admin-wrap') as HTMLDivElement | null;
const swAutostartAdminEl = document.getElementById('sw-autostart-admin') as HTMLButtonElement | null;
const btnMacInputDiagEl = document.getElementById('btn-mac-input-diag') as HTMLButtonElement | null;
const macInputDiagLabelEl = document.getElementById('mac-input-diag-label') as HTMLSpanElement | null;
const btnHeaderLockEl = document.getElementById('btn-header-lock') as HTMLButtonElement | null;
const mcpCardBodyEl = document.getElementById('mcp-card-body') as HTMLDivElement | null;
const companionCardBodyEl = document.getElementById('companion-card-body') as HTMLDivElement | null;
const obsCardBodyEl = document.getElementById('obs-card-body') as HTMLDivElement | null;
const obsPortPillEl = document.getElementById('obs-port-pill') as HTMLSpanElement | null;
const liveCardBodyEl = document.getElementById('live-card-body') as HTMLDivElement | null;
const streamPaneObsEl = document.getElementById('stream-pane-obs') as HTMLDivElement | null;
const streamPaneLiveEl = document.getElementById('stream-pane-live') as HTMLDivElement | null;
let activeStreamTab: 'obs' | 'live' = 'obs';
let streamTabUserSelected = false;
const btnCheckUpdateEl = document.getElementById('btn-check-update') as HTMLButtonElement | null;
const btnUpdateChangelogEl = document.getElementById('btn-update-changelog') as HTMLButtonElement | null;
const lockKbdEl = document.getElementById('lock-kbd') as HTMLElement | null;
const emotionHotkeysKbdEl = document.getElementById('emotion-hotkeys-kbd') as HTMLElement | null;
const btnPauseHotkeyEl = document.getElementById('btn-pause-hotkey') as HTMLButtonElement | null;
const btnPauseHotkeyClearEl = document.getElementById('btn-pause-hotkey-clear') as HTMLButtonElement | null;
const pauseHotkeyHintEl = document.getElementById('pause-hotkey-hint') as HTMLDivElement | null;
const btnHudHotkeyEl = document.getElementById('btn-hud-hotkey') as HTMLButtonElement | null;
const btnHudHotkeyClearEl = document.getElementById('btn-hud-hotkey-clear') as HTMLButtonElement | null;
const hudHotkeyHintEl = document.getElementById('hud-hotkey-hint') as HTMLDivElement | null;
const nameTagSwitch = document.querySelector<HTMLInputElement>('#nametag-enabled');
const nameTagRowEl = document.getElementById('nametag-row') as HTMLDivElement | null;
const nameTagInputEl = document.getElementById('nametag-input') as HTMLInputElement | null;
const nameTagClearBtnEl = document.getElementById('nametag-clear-btn') as HTMLButtonElement | null;
const nameTagMatRowEl = document.getElementById('nametag-mat-row') as HTMLDivElement | null;

const tabFishingLiveDotEl = document.getElementById('tab-fishing-live-dot') as HTMLSpanElement | null;
const crownRowLabelEl = document.getElementById('crown-row-label') as HTMLSpanElement | null;
const crownRowEl = document.getElementById('crown-row') as HTMLDivElement | null;
const crownLockBadgeEl = document.getElementById('crown-lock-badge') as HTMLSpanElement | null;
const swWearCrownEl = document.getElementById('sw-wear-crown') as HTMLButtonElement | null;
const diamondCrownRowEl = document.getElementById('diamond-crown-row') as HTMLDivElement | null;
const diamondCrownRowLabelEl = document.getElementById('diamond-crown-row-label') as HTMLSpanElement | null;
const swWearDiamondCrownEl = document.getElementById('sw-wear-diamond-crown') as HTMLButtonElement | null;
const santaHatRowEl = document.getElementById('santa-hat-row') as HTMLDivElement | null;
const santaHatRowLabelEl = document.getElementById('santa-hat-row-label') as HTMLSpanElement | null;
const swWearSantaHatEl = document.getElementById('sw-wear-santa-hat') as HTMLButtonElement | null;
const christmasScarfRowEl = document.getElementById('christmas-scarf-row') as HTMLDivElement | null;
const christmasScarfRowLabelEl = document.getElementById(
  'christmas-scarf-row-label',
) as HTMLSpanElement | null;
const swWearChristmasScarfEl = document.getElementById(
  'sw-wear-christmas-scarf',
) as HTMLButtonElement | null;

let knittingState: KnittingPersistedState = loadKnittingPersisted();
const knittingChannel: BroadcastChannel | null =
  typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('kurocat-knitting-v1') : null;

function refreshKnittingStateFromStorage(): void {
  knittingState = mergeKnittingPersisted(knittingState, loadKnittingPersisted());
  syncSantaHatUI();
  syncInteractCollapseUI();
}

if (knittingChannel) {
  knittingChannel.onmessage = (ev) => {
    const msg = ev.data as { type?: string; state?: unknown } | null;
    if (msg?.type === 'set-state' && msg.state) {
      knittingState = mergeKnittingPersisted(knittingState, msg.state);
      syncSantaHatUI();
      syncInteractCollapseUI();
    }
  };
}
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (ev) => {
    if (ev.key === KNITTING_STORAGE_KEY) {
      refreshKnittingStateFromStorage();
    }
  });
  window.addEventListener('focus', () => {
    refreshKnittingStateFromStorage();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      refreshKnittingStateFromStorage();
    }
  });
}

function broadcastKnittingState(state: KnittingPersistedState): void {
  const merged = mergeKnittingPersisted(loadKnittingPersisted(), state);
  knittingState = merged;
  saveKnittingPersisted(merged);
  try {
    knittingChannel?.postMessage({ type: 'set-state', state: merged });
  } catch {
    // ignore closed channel
  }
}

function syncSantaHatUI(): void {
  const unlocked = Boolean(knittingState.santaHatUnlocked);
  const scarfUnlocked = Boolean(knittingState.christmasScarfUnlocked);
  const isNaiwa = settings.catBreed === 'naiwa';
  const isNonCat = isNonCatBreedId(settings.catBreed);
  // Keep handmade knitwear completely hidden (surprise!) until the cat finishes knitting each item.
  const label = t('menu.santa_hat_label');
  if (santaHatRowLabelEl) santaHatRowLabelEl.textContent = label;
  if (swWearSantaHatEl) swWearSantaHatEl.setAttribute('aria-label', label);

  if (santaHatRowEl) {
    santaHatRowEl.classList.toggle('hidden', !unlocked);
    santaHatRowEl.title = unlocked ? t('knitting.unlock_bubble') : '';
  }
  if (swWearSantaHatEl) {
    setToggleSwitch('sw-wear-santa-hat', Boolean(unlocked && knittingState.wearSantaHat));
  }

  const scarfLabel = t('menu.christmas_scarf_label');
  if (christmasScarfRowLabelEl) christmasScarfRowLabelEl.textContent = scarfLabel;
  if (swWearChristmasScarfEl) swWearChristmasScarfEl.setAttribute('aria-label', scarfLabel);
  if (christmasScarfRowEl) {
    christmasScarfRowEl.classList.toggle('hidden', !scarfUnlocked || isNonCat);
    christmasScarfRowEl.title = scarfUnlocked ? t('knitting.scarf_unlock_bubble') : '';
  }
  if (swWearChristmasScarfEl) {
    setToggleSwitch(
      'sw-wear-christmas-scarf',
      Boolean(scarfUnlocked && !isNonCat && knittingState.wearChristmasScarf),
    );
  }
  if (isNaiwa) {
    document
      .getElementById('style-card')
      ?.classList.toggle(
        'hidden',
        !fishingState.crownUnlocked && !fishingState.diamondCrownUnlocked && !unlocked,
      );
  }
}
const goldRodFishingRowEl = document.getElementById('gold-rod-fishing-row') as HTMLDivElement | null;
const goldRodFishingLabelEl = document.getElementById('gold-rod-fishing-label') as HTMLSpanElement | null;
const swUseGoldRodFishingEl = document.getElementById('sw-use-gold-rod-fishing') as HTMLButtonElement | null;
const diamondRodFishingRowEl = document.getElementById('diamond-rod-fishing-row') as HTMLDivElement | null;
const diamondRodFishingLabelEl = document.getElementById('diamond-rod-fishing-label') as HTMLSpanElement | null;
const swUseDiamondRodFishingEl = document.getElementById('sw-use-diamond-rod-fishing') as HTMLButtonElement | null;
const fishingCardEl = document.getElementById('fishing-card') as HTMLElement | null;
const fishingCardTitleEl = document.getElementById('fishing-card-title') as HTMLSpanElement | null;
const fishingCastsBadgeEl = document.getElementById('fishing-casts-badge') as HTMLSpanElement | null;
const fishRuleLabelEl = document.getElementById('fish-rule-label') as HTMLSpanElement | null;
const btnFishRuleCasualEl = document.getElementById('btn-fishrule-casual') as HTMLButtonElement | null;
const btnFishRuleFocusEl = document.getElementById('btn-fishrule-focus') as HTMLButtonElement | null;
const fishingModeHintEl = document.getElementById('fishing-mode-hint') as HTMLDivElement | null;
const fishingProgressBoxEl = document.getElementById('fishing-progress-box') as HTMLDivElement | null;
const menuTypingFillEl = document.getElementById('menu-typing-fill') as HTMLDivElement | null;
const menuTypingTextEl = document.getElementById('menu-typing-text') as HTMLSpanElement | null;
const menuTypingPrivacyEl = document.getElementById('menu-typing-privacy') as HTMLSpanElement | null;
const btnToggleFishingEl = document.getElementById('btn-toggle-fishing') as HTMLButtonElement | null;
const btnToggleFishingLabelEl = document.getElementById('btn-toggle-fishing-label') as HTMLSpanElement | null;
const fishReelLabelEl = document.getElementById('fish-reel-label') as HTMLSpanElement | null;
const btnFishReelBarEl = document.getElementById('btn-fishreel-bar') as HTMLButtonElement | null;
const btnFishReelWheelEl = document.getElementById('btn-fishreel-wheel') as HTMLButtonElement | null;
const fishPlayLabelEl = document.getElementById('fish-play-label') as HTMLSpanElement | null;
const btnFishPlayCompanionEl = document.getElementById('btn-fishplay-companion') as HTMLButtonElement | null;
const btnFishPlayManualEl = document.getElementById('btn-fishplay-manual') as HTMLButtonElement | null;
const dexPillDrumstickEl = document.getElementById('dex-pill-drumstick') as HTMLSpanElement | null;
const dexPillSalmonEl = document.getElementById('dex-pill-salmon') as HTMLSpanElement | null;
const dexPillLobsterEl = document.getElementById('dex-pill-lobster') as HTMLSpanElement | null;
const fishDexStripEl = document.getElementById('menu-fish-dex-strip') as HTMLDivElement | null;
const dexPillCrownEl = document.getElementById('dex-pill-crown') as HTMLSpanElement | null;
const dexPillDiamondCrownEl = document.getElementById('dex-pill-diamond-crown') as HTMLSpanElement | null;
const swAquariumEnabledEl = document.getElementById('sw-aquarium-enabled') as HTMLButtonElement | null;
let aquariumEnabled = true;
const treatCardTitleEl = document.getElementById('treat-card-title') as HTMLSpanElement | null;
const treatLabelLobsterEl = document.getElementById('treat-label-lobster') as HTMLSpanElement | null;
const treatMetaChickenEl = document.getElementById('treat-meta-chicken') as HTMLSpanElement | null;
const treatMetaSalmonEl = document.getElementById('treat-meta-salmon') as HTMLSpanElement | null;
const treatMetaLobsterEl = document.getElementById('treat-meta-lobster') as HTMLSpanElement | null;
const btnFeedTreatEl = document.getElementById('btn-feed-treat') as HTMLButtonElement | null;
const btnFeedTreatLabelEl = document.getElementById('btn-feed-treat-label') as HTMLSpanElement | null;
const wardrobeCurrentCharEl = document.getElementById('wardrobe-current-char') as HTMLDivElement | null;
const tileModeFishingEl = document.getElementById('tile-mode-fishing') as HTMLDivElement | null;
const btnTileFishingEl = document.getElementById('btn-tile-fishing') as HTMLButtonElement | null;
const tileFishingTitleEl = document.getElementById('tile-fishing-title') as HTMLSpanElement | null;
const tileFishingSubEl = document.getElementById('tile-fishing-sub') as HTMLSpanElement | null;
const tileModeTreatEl = document.getElementById('tile-mode-treat') as HTMLDivElement | null;
const btnTileTreatEl = document.getElementById('btn-tile-treat') as HTMLButtonElement | null;
const tileTreatSubEl = document.getElementById('tile-treat-sub') as HTMLSpanElement | null;
const tileModePianoEl = document.getElementById('tile-mode-piano') as HTMLDivElement | null;
const btnTilePianoEl = document.getElementById('btn-tile-piano') as HTMLButtonElement | null;
const tilePianoTitleEl = document.getElementById('tile-piano-title') as HTMLSpanElement | null;
const tilePianoSubEl = document.getElementById('tile-piano-sub') as HTMLSpanElement | null;
const btnPianoDockPinEl = document.getElementById('btn-piano-dock-pin') as HTMLButtonElement | null;
const tileModeCompanionEl = document.getElementById('tile-mode-companion') as HTMLDivElement | null;
const btnTileCompanionEl = document.getElementById('btn-tile-companion') as HTMLButtonElement | null;
const tileCompanionSubEl = document.getElementById('tile-companion-sub') as HTMLSpanElement | null;
const CAFE_ACTIVE_STORAGE_KEY = 'kurocat_cafe_active_v1';
let cafeActive = (() => {
  try {
    return localStorage.getItem(CAFE_ACTIVE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
})();
let cafeTodayCups = 0;
const PIANO_ACTIVE_STORAGE_KEY = 'kurocat_piano_active_v1';
let pianoActive = (() => {
  try {
    return localStorage.getItem(PIANO_ACTIVE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
})();
let pianoPieceTitle = '';
const treatSummaryPillEl = document.getElementById('treat-summary-pill') as HTMLSpanElement | null;
const styleSummaryPillEl = document.getElementById('style-summary-pill') as HTMLSpanElement | null;
const sysSumInputEl = document.getElementById('sys-sum-input') as HTMLSpanElement | null;
const sysSumAudioEl = document.getElementById('sys-sum-audio') as HTMLSpanElement | null;
const sysSumPrivacyEl = document.getElementById('sys-sum-privacy') as HTMLSpanElement | null;
const sysSumStreamEl = document.getElementById('sys-sum-stream') as HTMLSpanElement | null;
const sysSumMcpEl = document.getElementById('sys-sum-mcp') as HTMLSpanElement | null;

const STANDALONE_HOTKEY_CODES = new Set([
  'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12', 'Pause', 'ScrollLock',
]);

function normalizeKeyboardEventToPauseHotkey(e: KeyboardEvent): string | null {
  const code = e.code || '';
  if (
    !code ||
    code.startsWith('Control') ||
    code.startsWith('Alt') ||
    code.startsWith('Shift') ||
    code.startsWith('Meta') ||
    code === 'OSLeft' ||
    code === 'OSRight'
  ) {
    return null;
  }

  let keyPart: string | null = null;
  if (/^Key[A-Z]$/.test(code)) {
    keyPart = code.slice(3);
  } else if (/^Digit[0-9]$/.test(code)) {
    keyPart = code.slice(5);
  } else if (/^F([1-9]|1[0-2])$/.test(code)) {
    keyPart = code;
  } else if (
    code === 'Pause' ||
    code === 'ScrollLock' ||
    code === 'Insert' ||
    code === 'Delete' ||
    code === 'Home' ||
    code === 'End' ||
    code === 'PageUp' ||
    code === 'PageDown' ||
    code === 'Space' ||
    code === 'Backquote' ||
    code === 'Minus' ||
    code === 'Equal' ||
    code === 'BracketLeft' ||
    code === 'BracketRight' ||
    code === 'Semicolon' ||
    code === 'Quote' ||
    code === 'Comma' ||
    code === 'Period' ||
    code === 'Slash' ||
    code === 'Backslash'
  ) {
    keyPart = code;
  }
  if (!keyPart) return null;

  const hasCtrl = e.ctrlKey || e.metaKey;
  const hasAlt = e.altKey;
  const hasShift = e.shiftKey;
  if (!STANDALONE_HOTKEY_CODES.has(keyPart) && !hasCtrl && !hasAlt && !hasShift) {
    return null;
  }

  const parts: string[] = [];
  if (hasCtrl) parts.push('Ctrl');
  if (hasAlt) parts.push('Alt');
  if (hasShift) parts.push('Shift');
  parts.push(keyPart);
  return parts.join('+');
}

function renderPauseHotkeyUI(): void {
  const spec = (settings.pauseHotkey ?? '').trim();
  if (btnPauseHotkeyEl) {
    btnPauseHotkeyEl.classList.toggle('is-recording', recordingPauseHotkey);
    btnPauseHotkeyEl.classList.toggle('is-unset', !recordingPauseHotkey && !spec);
    btnPauseHotkeyEl.classList.toggle(
      'is-conflict',
      !recordingPauseHotkey && Boolean(spec) && pauseHotkeyStatus === 'conflict',
    );
    if (recordingPauseHotkey) {
      btnPauseHotkeyEl.textContent = t('menu.pause_hotkey_recording');
    } else if (spec) {
      btnPauseHotkeyEl.textContent = isMacPlatform()
        ? spec.replace(/Ctrl/g, '⌃').replace(/Alt/g, '⌥').replace(/Shift/g, '⇧')
        : spec;
    } else {
      btnPauseHotkeyEl.textContent = t('menu.pause_hotkey_unset');
    }
  }
  if (btnPauseHotkeyClearEl) {
    btnPauseHotkeyClearEl.classList.toggle('hidden', !spec && !recordingPauseHotkey);
    btnPauseHotkeyClearEl.setAttribute('aria-label', t('menu.pause_hotkey_clear'));
  }
  if (pauseHotkeyHintEl) {
    const showConflict = !recordingPauseHotkey && Boolean(spec) && pauseHotkeyStatus === 'conflict';
    pauseHotkeyHintEl.classList.toggle('hidden', !showConflict);
    pauseHotkeyHintEl.textContent = showConflict ? t('menu.pause_hotkey_conflict') : '';
  }
}

function renderHudHotkeyUI(): void {
  const spec = (settings.hudHotkey ?? '').trim();
  if (btnHudHotkeyEl) {
    btnHudHotkeyEl.classList.toggle('is-recording', recordingHudHotkey);
    btnHudHotkeyEl.classList.toggle('is-unset', !recordingHudHotkey && !spec);
    btnHudHotkeyEl.classList.toggle(
      'is-conflict',
      !recordingHudHotkey && Boolean(spec) && hudHotkeyStatus === 'conflict',
    );
    if (recordingHudHotkey) {
      btnHudHotkeyEl.textContent = t('menu.pause_hotkey_recording');
    } else if (spec) {
      btnHudHotkeyEl.textContent = isMacPlatform()
        ? spec.replace(/Ctrl/g, '⌃').replace(/Alt/g, '⌥').replace(/Shift/g, '⇧')
        : spec;
    } else {
      btnHudHotkeyEl.textContent = t('menu.pause_hotkey_unset');
    }
  }
  if (btnHudHotkeyClearEl) {
    btnHudHotkeyClearEl.classList.toggle('hidden', !spec && !recordingHudHotkey);
    btnHudHotkeyClearEl.setAttribute('aria-label', t('menu.pause_hotkey_clear'));
  }
  if (hudHotkeyHintEl) {
    const showConflict = !recordingHudHotkey && Boolean(spec) && hudHotkeyStatus === 'conflict';
    hudHotkeyHintEl.classList.toggle('hidden', !showConflict);
    hudHotkeyHintEl.textContent = showConflict ? t('menu.pause_hotkey_conflict') : '';
  }
}

function formatBreedPillLabel(cat: CatSkinConfig): string {
  const displayName = localizeBreedName(cat.id, cat.name, cat.builtin);
  const fallbackEmoji = cat.id === 'naiwa' ? '🐸' : cat.id === 'dafeiyu' ? '🐳' : '🐱';
  const emoji = cat.emoji || fallbackEmoji;
  return displayName.startsWith(emoji) ? displayName : `${emoji} ${displayName}`;
}

function formatHeaderCatName(cat: CatSkinConfig): string {
  const emoji = cat.emoji || (cat.id === 'naiwa' ? '🐸' : cat.id === 'dafeiyu' ? '🐳' : '🐱');
  const displayName = localizeBreedName(cat.id, cat.name, cat.builtin);
  const bareName =
    cat.emoji && displayName.startsWith(cat.emoji)
      ? displayName.slice(cat.emoji.length).trimStart()
      : displayName;
  return `${emoji} KuroCat · ${bareName}`;
}

function switchTab(nextTab: MenuTabId, persist = true): void {
  activeTab = nextTab;
  if (persist) {
    saveLastMenuTab(nextTab);
  }
  if (nextTab === 'interact') {
    void refreshInlineSkills();
  }
  document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
    const isActive = btn.dataset.tab === activeTab;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
  });
  document.querySelectorAll<HTMLElement>('[data-tab-panel]').forEach((panel) => {
    panel.classList.toggle('hidden', panel.dataset.tabPanel !== activeTab);
  });
  if (tabBodyEl) {
    tabBodyEl.scrollTop = 0;
  }
}

function renderFooterUpdateState(customLabel?: string, ready = false): void {
  const hint = document.getElementById('update-hint');
  const hasUpd = Boolean(cachedUpdateInfo?.hasUpdate);
  const isReady = ready || hasUpd;
  if (btnCheckUpdateEl) {
    btnCheckUpdateEl.classList.toggle('update-ready', isReady);
    if (hasUpd && cachedUpdateInfo) {
      // 有更新时按钮直接显示「立即更新」，让用户知道点一下就装
      btnCheckUpdateEl.textContent = `立即更新 v${cachedUpdateInfo.latestVersion}`;
      const notesPreview =
        cachedUpdateInfo.releaseNotes && cachedUpdateInfo.releaseNotes.length > 0
          ? cachedUpdateInfo.releaseNotes.join('\n')
          : cachedUpdateInfo.notesSummary || '';
      const verSpan = `v${currentAppVersion} → v${cachedUpdateInfo.latestVersion}`;
      btnCheckUpdateEl.title = notesPreview
        ? `${verSpan}\n${notesPreview}`
        : `${verSpan} · ${t('menu.update_ready', { ver: cachedUpdateInfo.latestVersion })}`;
    } else {
      btnCheckUpdateEl.textContent = '检查更新';
      btnCheckUpdateEl.title = `v${currentAppVersion}`;
    }
  }
  if (btnUpdateChangelogEl) {
    btnUpdateChangelogEl.classList.toggle('hidden', !hasUpd);
    if (hasUpd && cachedUpdateInfo) {
      const baseTitle = t('menu.update_changelog_title', { ver: cachedUpdateInfo.latestVersion });
      const notesPreview =
        cachedUpdateInfo.releaseNotes && cachedUpdateInfo.releaseNotes.length > 0
          ? cachedUpdateInfo.releaseNotes.join('\n')
          : cachedUpdateInfo.notesSummary || '';
      btnUpdateChangelogEl.title = notesPreview ? `${baseTitle}\n${notesPreview}` : baseTitle;
    }
  }
  if (!hint) return;
  if (customLabel) {
    hint.textContent = customLabel;
  } else if (hasUpd && cachedUpdateInfo) {
    hint.textContent = `⬆ v${currentAppVersion}→${cachedUpdateInfo.latestVersion}`;
  } else {
    hint.textContent = t('menu.check_update', { ver: currentAppVersion });
  }
}

function closeMenu(): void {
  void invoke('close_context_menu');
}

function updateScaleSliderVisual(scaleVal: number): void {
  const pctNum = Math.round(Math.max(20, Math.min(200, scaleVal * 100)));
  if (scaleSliderEl) {
    scaleSliderEl.value = String(pctNum);
    const fillPct = ((pctNum - 20) / (200 - 20)) * 100;
    scaleSliderEl.style.setProperty('--pct', `${fillPct.toFixed(1)}%`);
  }
  if (scaleValueEl) {
    scaleValueEl.textContent = `${pctNum}%`;
  }
}

function normalizeOpacity(opacityVal: number | undefined): number {
  if (typeof opacityVal !== 'number' || !Number.isFinite(opacityVal)) return 1;
  const normalized = opacityVal >= 10 && opacityVal <= 100 ? opacityVal / 100 : opacityVal;
  return Math.max(0.2, Math.min(1, normalized));
}

function updateOpacitySliderVisual(opacityVal: number | undefined): void {
  const pctNum = Math.round(normalizeOpacity(opacityVal) * 100);
  if (opacitySliderEl) {
    opacitySliderEl.value = String(pctNum);
    const fillPct = ((pctNum - 20) / (100 - 20)) * 100;
    opacitySliderEl.style.setProperty('--pct', `${fillPct.toFixed(1)}%`);
  }
  if (opacityValueEl) {
    opacityValueEl.textContent = `${pctNum}%`;
  }
}

function normalizeVolume(volumeVal: number | undefined): number {
  if (typeof volumeVal !== 'number' || !Number.isFinite(volumeVal)) return 1;
  const normalized = volumeVal >= 10 && volumeVal <= 100 ? volumeVal / 100 : volumeVal;
  return Math.max(0, Math.min(1, normalized));
}

function updateVolumeSliderVisual(volumeVal: number | undefined, mutedFlag: boolean | undefined): void {
  const norm = normalizeVolume(volumeVal);
  const pctNum = Math.round(norm * 100);
  const effectivelyMuted = Boolean(mutedFlag) || pctNum === 0;
  if (volumeSliderEl) {
    volumeSliderEl.value = String(pctNum);
    volumeSliderEl.style.setProperty('--pct', `${pctNum}%`);
    volumeSliderEl.classList.toggle('is-muted', effectivelyMuted);
  }
  if (volumeValueEl) {
    volumeValueEl.textContent = effectivelyMuted ? t('menu.muted_short') : `${pctNum}%`;
    volumeValueEl.classList.toggle('is-muted', effectivelyMuted);
  }
  if (btnVolumeMuteEl) {
    btnVolumeMuteEl.classList.toggle('is-muted', effectivelyMuted);
    btnVolumeMuteEl.setAttribute('aria-pressed', effectivelyMuted ? 'true' : 'false');
  }
  if (btnHeaderMuteEl) {
    btnHeaderMuteEl.classList.toggle('is-muted', effectivelyMuted);
    btnHeaderMuteEl.setAttribute('aria-pressed', effectivelyMuted ? 'true' : 'false');
  }
  if (sysSumAudioEl) {
    sysSumAudioEl.textContent = effectivelyMuted ? t('menu.muted_short') : `${pctNum}%`;
  }
}

function renderBreedPills(): void {
  if (!breedPillsEl) return;

  const importedIds = getImportedSkinIds();
  const pinnedFirstIds = getPinnedFirstSkinIds();
  // Keep 3D-only builtin companions (e.g. Naiwa) visible in 2D mode too (#292):
  // clicking Naiwa automatically switches back to 3D mode instead of making it vanish.
  const visibleAll = catList;
  const pinnedCats = visibleAll.filter((c) => pinnedFirstIds.has(c.id));
  const regularCats = visibleAll.filter((c) => !importedIds.has(c.id) && !pinnedFirstIds.has(c.id));
  const visibleCats = [...pinnedCats, ...regularCats];
  if (breedCountEl) {
    breedCountEl.textContent = String(visibleAll.length);
  }
  if (breedCardEl) {
    breedCardEl.classList.toggle('is-collapsed', breedCollapsed);
  }
  if (btnBreedCollapseEl) {
    btnBreedCollapseEl.setAttribute('aria-expanded', breedCollapsed ? 'false' : 'true');
  }
  if (builtinBreedsWrapEl) {
    builtinBreedsWrapEl.classList.toggle('is-collapsed', builtinBreedsCollapsed);
  }
  if (btnBuiltinBreedsCollapseEl) {
    btnBuiltinBreedsCollapseEl.setAttribute('aria-expanded', builtinBreedsCollapsed ? 'false' : 'true');
  }
  if (builtinBreedsCountEl) {
    builtinBreedsCountEl.textContent = String(visibleCats.length);
  }

  const activeCat = visibleAll.find((c) => c.id === settings.catBreed) ?? visibleAll[0];
  if (breedActivePreviewEl) {
    breedActivePreviewEl.textContent = activeCat ? formatBreedPillLabel(activeCat) : '';
    breedActivePreviewEl.classList.toggle('hidden', !breedCollapsed || !activeCat);
  }
  if (builtinBreedsSummaryEl) {
    const activeBuiltinCat = visibleCats.find((c) => c.id === settings.catBreed);
    const showBuiltinSummary = builtinBreedsCollapsed && Boolean(activeBuiltinCat);
    builtinBreedsSummaryEl.textContent = showBuiltinSummary ? formatBreedPillLabel(activeBuiltinCat!) : '';
    builtinBreedsSummaryEl.classList.toggle('hidden', !showBuiltinSummary);
  }

  breedPillsEl.innerHTML = '';

  let activeBtn: HTMLButtonElement | null = null;
  for (const cat of visibleCats) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'breed-pill';
    btn.dataset.breed = cat.id;
    const label = formatBreedPillLabel(cat);
    btn.title = label;

    const swatch = document.createElement('span');
    swatch.className = 'breed-swatch';
    swatch.style.background = cat.furColor || cat.accentColor || '#c8f538';
    btn.appendChild(swatch);

    const text = document.createElement('span');
    text.className = 'breed-pill-label';
    text.textContent = label;
    btn.appendChild(text);

    if (cat.id === 'naiwa' && settings.renderMode === '2d') {
      const badge3d = document.createElement('span');
      badge3d.className = 'breed-3d-tag';
      badge3d.setAttribute('aria-hidden', 'true');
      badge3d.textContent = '3D';
      btn.appendChild(badge3d);
      btn.title = `${label} (3D)`;
    }

    if (cat.builtin === false) {
      const dot = document.createElement('span');
      dot.className = 'breed-custom-dot';
      dot.setAttribute('aria-hidden', 'true');
      dot.textContent = '✦';
      btn.appendChild(dot);
    }

    const accent = cat.accentColor || (cat.id === 'ragdoll' ? '#7ac7ff' : '#c8f538');
    btn.style.setProperty('--pill-accent', accent);
    const isActive = cat.id === settings.catBreed;
    btn.classList.toggle('active', isActive);
    if (isActive) activeBtn = btn;
    breedPillsEl.appendChild(btn);
  }

  if (!breedCollapsed && !builtinBreedsCollapsed && shouldScrollActiveBreed && activeBtn) {
    shouldScrollActiveBreed = false;
    requestAnimationFrame(() => {
      activeBtn?.scrollIntoView({ block: 'nearest' });
    });
  }
}

function applyFishingSnapshot(raw: Partial<FishingSnapshot> | null | undefined): void {
  if (!raw || typeof raw !== 'object') return;
  const base = cloneDefaultFishingSnapshot();
  const legacyIngChicken = Math.max(0, Math.floor(Number(raw.ingredients?.chicken ?? 0) || 0));
  const legacyIngSalmon = Math.max(0, Math.floor(Number(raw.ingredients?.salmon ?? 0) || 0));
  const legacyIngLobster = Math.max(0, Math.floor(Number(raw.ingredients?.lobster ?? 0) || 0));
  const ruleMode: FishingRuleMode = normalizeFishingRuleMode(raw.ruleMode, raw.typingCountEnabled);
  fishingState = {
    ...base,
    ...raw,
    active: Boolean(raw.active),
    ruleMode,
    playMode: raw.playMode === 'manual' ? 'manual' : 'companion',
    reelMode: raw.reelMode === 'wheel' ? 'wheel' : 'bar',
    sceneId: normalizeFishingSceneId(raw.sceneId),
    typingCountEnabled: ruleMode === 'focus',
    keysPerCast: KEYS_PER_FISHING_CAST,
    typingProgress:
      typeof raw.typingProgress === 'number' && Number.isFinite(raw.typingProgress)
        ? Math.max(0, Math.min(KEYS_PER_FISHING_CAST - 1, Math.floor(raw.typingProgress)))
        : 0,
    typingTotalKeys:
      typeof raw.typingTotalKeys === 'number' && Number.isFinite(raw.typingTotalKeys)
        ? Math.max(0, Math.floor(raw.typingTotalKeys))
        : 0,
    fishingCasts:
      typeof raw.fishingCasts === 'number' && Number.isFinite(raw.fishingCasts)
        ? Math.max(0, Math.floor(raw.fishingCasts))
        : base.fishingCasts,
    caughtCount:
      typeof raw.caughtCount === 'number' && Number.isFinite(raw.caughtCount)
        ? Math.max(0, Math.floor(raw.caughtCount))
        : 0,
    perfectCount:
      typeof raw.perfectCount === 'number' && Number.isFinite(raw.perfectCount)
        ? Math.max(0, Math.floor(raw.perfectCount))
        : 0,
    luckyCastsLeft:
      typeof raw.luckyCastsLeft === 'number' && Number.isFinite(raw.luckyCastsLeft)
        ? Math.max(0, Math.floor(raw.luckyCastsLeft))
        : 0,
    ingredients: {
      chicken: 0,
      salmon: 0,
      lobster: 0,
    },
    treatBag: {
      chicken:
        Math.max(0, Math.floor(Number(raw.treatBag?.chicken ?? base.treatBag.chicken) || 0)) +
        legacyIngChicken,
      salmon:
        Math.max(0, Math.floor(Number(raw.treatBag?.salmon ?? base.treatBag.salmon) || 0)) +
        legacyIngSalmon,
      lobster:
        Math.max(0, Math.floor(Number(raw.treatBag?.lobster ?? base.treatBag.lobster) || 0)) +
        legacyIngLobster,
    },
    crownUnlocked: Boolean(raw.crownUnlocked || Number(raw.dexCounts?.crown ?? 0) > 0),
    wearCrown: Boolean(
      (raw.crownUnlocked || Number(raw.dexCounts?.crown ?? 0) > 0) &&
        raw.wearCrown &&
        !(
          (raw.diamondCrownUnlocked || Number(raw.dexCounts?.diamond_crown ?? 0) > 0) &&
          raw.wearDiamondCrown
        ),
    ),
    goldRodUnlocked: Boolean(
      raw.goldRodUnlocked || raw.crownUnlocked || Number(raw.dexCounts?.crown ?? 0) > 0,
    ),
    useGoldRod:
      Boolean(raw.goldRodUnlocked || raw.crownUnlocked || Number(raw.dexCounts?.crown ?? 0) > 0) &&
      !(
        Boolean(
          raw.diamondRodUnlocked ||
            raw.diamondCrownUnlocked ||
            Number(raw.dexCounts?.diamond_crown ?? 0) > 0,
        ) &&
        (typeof raw.useDiamondRod === 'boolean' ? raw.useDiamondRod : true)
      )
        ? typeof raw.useGoldRod === 'boolean'
          ? raw.useGoldRod
          : true
        : false,
    diamondCrownUnlocked: Boolean(
      raw.diamondCrownUnlocked || Number(raw.dexCounts?.diamond_crown ?? 0) > 0,
    ),
    wearDiamondCrown: Boolean(
      (raw.diamondCrownUnlocked || Number(raw.dexCounts?.diamond_crown ?? 0) > 0) &&
        raw.wearDiamondCrown,
    ),
    diamondRodUnlocked: Boolean(
      raw.diamondRodUnlocked ||
        raw.diamondCrownUnlocked ||
        Number(raw.dexCounts?.diamond_crown ?? 0) > 0,
    ),
    useDiamondRod: Boolean(
      raw.diamondRodUnlocked ||
        raw.diamondCrownUnlocked ||
        Number(raw.dexCounts?.diamond_crown ?? 0) > 0,
    )
      ? typeof raw.useDiamondRod === 'boolean'
        ? raw.useDiamondRod
        : true
      : false,
    dexCounts: ALL_FISHING_CATCH_IDS.reduce(
      (acc, id) => {
        acc[id] = Math.max(0, Math.floor(Number(raw.dexCounts?.[id] ?? 0) || 0));
        return acc;
      },
      {} as Record<FishingCatchId, number>,
    ),
  };
}

function simulateFishingCommandPreview(cmd: FishingMenuCommand): void {
  switch (cmd.action) {
    case 'start':
      fishingState.active = true;
      break;
    case 'stop':
      fishingState.active = false;
      break;
    case 'set-rule-mode': {
      const next = normalizeFishingRuleMode(cmd.mode);
      fishingState.ruleMode = next;
      fishingState.typingCountEnabled = next === 'focus';
      break;
    }
    case 'set-reel-mode':
      fishingState.reelMode = cmd.mode;
      break;
    case 'set-play-mode':
      fishingState.playMode = cmd.mode;
      break;
    case 'set-scene':
      fishingState.sceneId = normalizeFishingSceneId(cmd.sceneId);
      break;
    case 'set-typing-count': {
      const next: FishingRuleMode = cmd.enabled ? 'focus' : 'casual';
      fishingState.ruleMode = next;
      fishingState.typingCountEnabled = next === 'focus';
      break;
    }
    case 'exchange-treat':
      if (fishingState.ingredients[cmd.flavor] >= 1) {
        fishingState.ingredients[cmd.flavor] -= 1;
        fishingState.treatBag[cmd.flavor] += 1;
      }
      break;
    case 'feed-treat':
      if (isNonCatBreedId(settings.catBreed)) break;
      if (fishingState.treatBag[cmd.flavor] >= 1) {
        fishingState.treatBag[cmd.flavor] -= 1;
        settings.treatFedCount = (settings.treatFedCount ?? 0) + 1;
      } else if (fishingState.ingredients[cmd.flavor] >= 1) {
        fishingState.ingredients[cmd.flavor] -= 1;
        settings.treatFedCount = (settings.treatFedCount ?? 0) + 1;
      }
      break;
    case 'toggle-crown':
      if (fishingState.crownUnlocked) {
        fishingState.wearCrown = typeof cmd.wear === 'boolean' ? cmd.wear : !fishingState.wearCrown;
        if (fishingState.wearCrown) fishingState.wearDiamondCrown = false;
      }
      break;
    case 'toggle-diamond-crown':
      if (fishingState.diamondCrownUnlocked) {
        fishingState.wearDiamondCrown =
          typeof cmd.wear === 'boolean' ? cmd.wear : !fishingState.wearDiamondCrown;
        if (fishingState.wearDiamondCrown) fishingState.wearCrown = false;
      }
      break;
    case 'toggle-gold-rod':
      if (fishingState.goldRodUnlocked) {
        fishingState.useGoldRod = typeof cmd.use === 'boolean' ? cmd.use : !fishingState.useGoldRod;
        if (fishingState.useGoldRod) fishingState.useDiamondRod = false;
      }
      break;
    case 'toggle-diamond-rod':
      if (fishingState.diamondRodUnlocked) {
        fishingState.useDiamondRod =
          typeof cmd.use === 'boolean' ? cmd.use : !fishingState.useDiamondRod;
        if (fishingState.useDiamondRod) fishingState.useGoldRod = false;
      }
      break;
    case 'summon-test':
      break;
    case 'cafe-start':
      cafeActive = true;
      fishingState.active = false;
      pianoActive = false;
      break;
    case 'cafe-stop':
      cafeActive = false;
      break;
    case 'cafe-toggle':
      cafeActive = !cafeActive;
      if (cafeActive) {
        fishingState.active = false;
        pianoActive = false;
      }
      break;
    case 'piano-start':
      pianoActive = true;
      fishingState.active = false;
      cafeActive = false;
      break;
    case 'piano-stop':
      pianoActive = false;
      break;
    case 'piano-toggle':
      pianoActive = !pianoActive;
      if (pianoActive) {
        fishingState.active = false;
        cafeActive = false;
      }
      break;
  }
}

async function sendFishingCommand(cmd: FishingMenuCommand): Promise<void> {
  if (!inTauriMode) {
    simulateFishingCommandPreview(cmd);
    syncUI();
    return;
  }
  try {
    await invoke('fishing_command_from_menu', { cmd });
  } catch (err) {
    console.warn('Fishing command failed:', cmd, err);
  }
}

function syncCustomBilingualLabels(): void {
  const crownLabel = t('menu.crown_label');
  if (crownRowLabelEl) crownRowLabelEl.textContent = crownLabel;
  if (swWearCrownEl) swWearCrownEl.setAttribute('aria-label', crownLabel);
  const diamondCrownLabel = t('menu.diamond_crown_label');
  if (diamondCrownRowLabelEl) diamondCrownRowLabelEl.textContent = diamondCrownLabel;
  if (swWearDiamondCrownEl) swWearDiamondCrownEl.setAttribute('aria-label', diamondCrownLabel);
  const goldRodLabel = t('menu.gold_rod_label');
  const goldRodTip = t('menu.gold_rod_tip');
  if (goldRodFishingLabelEl) goldRodFishingLabelEl.textContent = goldRodLabel;
  if (goldRodFishingRowEl) goldRodFishingRowEl.title = goldRodTip;
  if (swUseGoldRodFishingEl) swUseGoldRodFishingEl.setAttribute('aria-label', goldRodLabel);
  const diamondRodLabel = t('menu.diamond_rod_label');
  const diamondRodTip = t('menu.diamond_rod_tip');
  if (diamondRodFishingLabelEl) diamondRodFishingLabelEl.textContent = diamondRodLabel;
  if (diamondRodFishingRowEl) diamondRodFishingRowEl.title = diamondRodTip;
  if (swUseDiamondRodFishingEl) swUseDiamondRodFishingEl.setAttribute('aria-label', diamondRodLabel);
  if (fishingCardTitleEl) fishingCardTitleEl.textContent = t('menu.section_fishing_settings');
  if (fishRuleLabelEl) fishRuleLabelEl.textContent = t('menu.fishing_rule_mode');
  if (btnFishRuleCasualEl) btnFishRuleCasualEl.textContent = t('menu.fishing_rule_casual');
  if (btnFishRuleFocusEl) btnFishRuleFocusEl.textContent = t('menu.fishing_rule_focus');
  if (menuTypingPrivacyEl) menuTypingPrivacyEl.textContent = t('menu.fishing_typing_privacy');
  if (fishReelLabelEl) fishReelLabelEl.textContent = t('menu.fishing_reel_mode');
  if (btnFishReelBarEl) btnFishReelBarEl.textContent = t('menu.fishing_reel_bar');
  if (btnFishReelWheelEl) btnFishReelWheelEl.textContent = t('menu.fishing_reel_wheel');
  if (fishPlayLabelEl) fishPlayLabelEl.textContent = t('menu.fishing_play_mode');
  if (btnFishPlayCompanionEl) btnFishPlayCompanionEl.textContent = t('menu.fishing_play_companion');
  if (btnFishPlayManualEl) btnFishPlayManualEl.textContent = t('menu.fishing_play_manual');
  if (treatCardTitleEl) treatCardTitleEl.textContent = t('menu.section_treat_flavors');
  if (treatLabelLobsterEl) {
    const lobsterLabel = t('menu.treat_flavor_lobster');
    treatLabelLobsterEl.textContent = lobsterLabel;
    const lobsterBtn = treatLabelLobsterEl.closest<HTMLButtonElement>('[data-treatflavor="lobster"]');
    if (lobsterBtn) lobsterBtn.title = lobsterLabel;
  }
}

function syncFishingUI(): void {
  const activeFlavor: FishingTreatFlavor = normalizeTreatFlavor(settings.treatFlavor);

  if (tabFishingLiveDotEl) {
    tabFishingLiveDotEl.classList.toggle('hidden', !fishingState.active && !cafeActive && !pianoActive);
  }

  if (fishingCardEl) {
    fishingCardEl.classList.remove('hidden');
  }

  // Secret Easter-egg Golden Crown & Diamond Crown: completely hidden until actually caught & unlocked!
  const showCrownRow = Boolean(fishingState.crownUnlocked);
  const showDiamondCrownRow = Boolean(fishingState.diamondCrownUnlocked);
  if (crownRowEl) {
    crownRowEl.classList.toggle('hidden', !showCrownRow);
  }
  if (diamondCrownRowEl) {
    diamondCrownRowEl.classList.toggle('hidden', !showDiamondCrownRow);
  }
  if (settings.catBreed === 'naiwa') {
    document
      .getElementById('style-card')
      ?.classList.toggle(
        'hidden',
        !showCrownRow && !showDiamondCrownRow && !knittingState.santaHatUnlocked,
      );
  }
  syncSantaHatUI();
  if (crownLockBadgeEl) {
    crownLockBadgeEl.classList.add('hidden');
  }
  if (swWearCrownEl) {
    swWearCrownEl.classList.toggle('hidden', !showCrownRow);
    setToggleSwitch('sw-wear-crown', Boolean(fishingState.crownUnlocked && fishingState.wearCrown));
  }
  if (swWearDiamondCrownEl) {
    setToggleSwitch(
      'sw-wear-diamond-crown',
      Boolean(fishingState.diamondCrownUnlocked && fishingState.wearDiamondCrown),
    );
  }
  const hasGoldRod = Boolean(fishingState.goldRodUnlocked || fishingState.crownUnlocked);
  const hasDiamondRod = Boolean(
    fishingState.diamondRodUnlocked || fishingState.diamondCrownUnlocked,
  );
  const usingDiamondRod = Boolean(hasDiamondRod && fishingState.useDiamondRod);
  const usingGoldRod = Boolean(hasGoldRod && fishingState.useGoldRod && !usingDiamondRod);
  if (goldRodFishingRowEl) {
    goldRodFishingRowEl.classList.toggle('hidden', !hasGoldRod);
  }
  if (swUseGoldRodFishingEl) {
    setToggleSwitch('sw-use-gold-rod-fishing', usingGoldRod);
  }
  if (diamondRodFishingRowEl) {
    diamondRodFishingRowEl.classList.toggle('hidden', !hasDiamondRod);
  }
  if (swUseDiamondRodFishingEl) {
    setToggleSwitch('sw-use-diamond-rod-fishing', usingDiamondRod);
  }
  if (swAquariumEnabledEl) {
    setToggleSwitch('sw-aquarium-enabled', aquariumEnabled);
  }

  // Fishing rule mode ('casual' unlimited + 10-15s bite vs 'focus' anti-slack 500 inputs = 1 cast)
  const ruleMode: FishingRuleMode = normalizeFishingRuleMode(
    fishingState.ruleMode,
    fishingState.typingCountEnabled,
  );
  const isFocusMode = ruleMode === 'focus';
  const isUnlimited = isFishingUnlimitedCasts({ ruleMode });
  const keysPerCast = Math.max(1, Math.floor(fishingState.keysPerCast || KEYS_PER_FISHING_CAST));

  // Casts badge & mode hint
  const casts = Math.max(0, Math.floor(fishingState.fishingCasts));
  let castsSummaryText = '';
  if (FISHING_UNLIMITED_CASTS_TEST) {
    castsSummaryText = t('menu.fishing_casts_unlimited');
  } else if (isUnlimited) {
    castsSummaryText = t('menu.fishing_casts_casual');
  } else {
    castsSummaryText = t('menu.fishing_casts_left', { count: casts });
  }
  if (fishingCastsBadgeEl) {
    fishingCastsBadgeEl.textContent = castsSummaryText;
    fishingCastsBadgeEl.classList.toggle('is-empty', !FISHING_UNLIMITED_CASTS_TEST && !isUnlimited && casts <= 0);
  }

  // Scheme D Hero Tile 1: Fishing
  if (tileModeFishingEl) {
    tileModeFishingEl.classList.toggle('is-active', fishingState.active);
  }
  if (btnTileFishingEl) {
    btnTileFishingEl.setAttribute('aria-pressed', fishingState.active ? 'true' : 'false');
  }
  if (tileFishingTitleEl) {
    tileFishingTitleEl.textContent = fishingState.active
      ? t('menu.tile_fishing_active')
      : t('menu.tile_fishing_title');
  }
  if (tileFishingSubEl) {
    tileFishingSubEl.textContent = castsSummaryText;
  }

  document.querySelectorAll<HTMLButtonElement>('[data-fishrule]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.fishrule === ruleMode);
  });
  if (fishingModeHintEl) {
    fishingModeHintEl.textContent = isFocusMode
      ? t('menu.fishing_rule_focus_hint', { keys: keysPerCast })
      : t('menu.fishing_rule_casual_hint');
    fishingModeHintEl.classList.toggle('hidden', !isFocusMode);
  }

  // Input progress bar is automatically enabled & visible in Focus (anti-slack) mode
  if (fishingProgressBoxEl) {
    fishingProgressBoxEl.classList.toggle('hidden', !isFocusMode);
  }
  const prog = Math.max(0, Math.min(keysPerCast, Math.floor(fishingState.typingProgress)));
  const pct = Math.min(100, Math.max(0, (prog / keysPerCast) * 100));
  if (menuTypingFillEl) {
    menuTypingFillEl.style.width = `${pct.toFixed(1)}%`;
  }
  if (menuTypingTextEl) {
    menuTypingTextEl.textContent = t('menu.fishing_typing_progress', {
      progress: prog,
      total: keysPerCast,
    });
  }

  // Primary Fishing CTA
  if (btnToggleFishingEl) {
    btnToggleFishingEl.classList.toggle('is-active', fishingState.active);
    btnToggleFishingEl.setAttribute('aria-pressed', fishingState.active ? 'true' : 'false');
  }
  if (btnToggleFishingLabelEl) {
    btnToggleFishingLabelEl.textContent = fishingState.active
      ? t('menu.fishing_stop_btn')
      : t('menu.fishing_start_btn');
  }

  // Reel & Play mode segments
  document.querySelectorAll<HTMLButtonElement>('[data-fishreel]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.fishreel === fishingState.reelMode);
  });
  document.querySelectorAll<HTMLButtonElement>('[data-fishplay]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.fishplay === fishingState.playMode);
  });

  // 4-item Trophy / Dex strip
  const drumstickN = fishingState.dexCounts.drumstick;
  const salmonN = fishingState.dexCounts.salmon;
  const lobsterN = fishingState.dexCounts.lobster;
  if (dexPillDrumstickEl) {
    dexPillDrumstickEl.textContent = t('menu.fishing_dex_drumstick', { count: drumstickN });
    dexPillDrumstickEl.classList.toggle('has-count', drumstickN > 0);
  }
  if (dexPillSalmonEl) {
    dexPillSalmonEl.textContent = t('menu.fishing_dex_salmon', { count: salmonN });
    dexPillSalmonEl.classList.toggle('has-count', salmonN > 0);
  }
  if (dexPillLobsterEl) {
    dexPillLobsterEl.textContent = t('menu.fishing_dex_lobster', { count: lobsterN });
    dexPillLobsterEl.classList.toggle('has-count', lobsterN > 0);
  }
  if (fishDexStripEl) {
    fishDexStripEl.classList.toggle(
      'has-crown',
      Boolean(fishingState.crownUnlocked || fishingState.diamondCrownUnlocked),
    );
  }
  if (dexPillCrownEl) {
    const hasGoldRod = Boolean(fishingState.goldRodUnlocked || fishingState.crownUnlocked);
    dexPillCrownEl.textContent = hasGoldRod
      ? t('menu.fishing_dex_crown_rod')
      : t('menu.fishing_dex_crown_owned');
    dexPillCrownEl.title = hasGoldRod ? t('menu.fishing_dex_crown_rod_tip') : '';
    dexPillCrownEl.classList.toggle('hidden', !fishingState.crownUnlocked);
    dexPillCrownEl.classList.toggle('is-unlocked', fishingState.crownUnlocked);
  }
  if (dexPillDiamondCrownEl) {
    const hasDiamond = Boolean(fishingState.diamondCrownUnlocked);
    dexPillDiamondCrownEl.textContent = t('menu.fishing_dex_diamond_crown');
    dexPillDiamondCrownEl.title = hasDiamond ? t('menu.diamond_rod_tip') : '';
    dexPillDiamondCrownEl.classList.toggle('hidden', !hasDiamond);
    dexPillDiamondCrownEl.classList.toggle('is-unlocked', hasDiamond);
  }

  // 3-Flavor ready-to-feed cat treat stock (caught fish auto-converts directly)
  const chickenStock = fishingState.treatBag.chicken + fishingState.ingredients.chicken;
  const salmonStock = fishingState.treatBag.salmon + fishingState.ingredients.salmon;
  const lobsterStock = fishingState.treatBag.lobster + fishingState.ingredients.lobster;
  if (treatMetaChickenEl) {
    treatMetaChickenEl.textContent = `×${chickenStock}`;
  }
  if (treatMetaSalmonEl) {
    treatMetaSalmonEl.textContent = `×${salmonStock}`;
  }
  if (treatMetaLobsterEl) {
    treatMetaLobsterEl.textContent = `×${lobsterStock}`;
  }

  // Feed action button (strictly disabled for non-cat characters such as Naiwa & DaFeiYu!)
  const isNonCat = isNonCatBreedId(settings.catBreed);
  const selectedStock = fishingState.treatBag[activeFlavor] + fishingState.ingredients[activeFlavor];
  const canFeed = !isNonCat && selectedStock >= 1;
  if (btnFeedTreatEl) {
    btnFeedTreatEl.disabled = !canFeed;
    btnFeedTreatEl.classList.toggle('is-empty', !canFeed);
  }
  if (btnFeedTreatLabelEl) {
    btnFeedTreatLabelEl.textContent = isNonCat
      ? t('menu.treat_feed_cats_only')
      : canFeed
        ? t('menu.treat_feed_action')
        : t('menu.treat_feed_empty');
  }

  // Scheme D Hero Tile 2: Feed Treat + Collapsible Flavor Summary Pill
  const activeFlavorName = t(`menu.treat_flavor_${activeFlavor}`);
  const treatSubText = isNonCat
    ? t('menu.treat_feed_cats_only')
    : `${activeFlavorName} ×${selectedStock}`;
  if (tileModeTreatEl) {
    tileModeTreatEl.classList.toggle('is-disabled', isNonCat);
    tileModeTreatEl.classList.toggle('is-empty', !isNonCat && selectedStock <= 0);
  }
  if (btnTileTreatEl) {
    btnTileTreatEl.disabled = isNonCat;
  }
  if (tileTreatSubEl) {
    tileTreatSubEl.textContent = treatSubText;
  }
  if (treatSummaryPillEl) {
    treatSummaryPillEl.textContent = treatSubText;
    treatSummaryPillEl.classList.toggle('hidden', !interactCollapsed.treat);
  }

  // Scheme D Hero Tile 3: Built-in Default Concert Grand Piano (permanent, non-removable)
  const pianoUnsupported = isOpenCharacterSkinId(settings.catBreed);
  const isZhLoc = getActiveLocale().toLowerCase().startsWith('zh');
  if (tileModePianoEl) {
    tileModePianoEl.classList.toggle('is-active', pianoActive && !pianoUnsupported);
    tileModePianoEl.classList.toggle('is-disabled', pianoUnsupported);
  }
  if (btnTilePianoEl) {
    btnTilePianoEl.disabled = pianoUnsupported;
    btnTilePianoEl.setAttribute('aria-pressed', pianoActive && !pianoUnsupported ? 'true' : 'false');
  }
  if (tilePianoTitleEl) {
    tilePianoTitleEl.textContent =
      pianoActive && !pianoUnsupported
        ? isZhLoc ? '退出钢琴厅' : 'Exit Piano'
        : isZhLoc ? '猫猫钢琴厅' : 'Cat Piano';
  }
  if (tilePianoSubEl) {
    const is2DPianoNow =
      settings.catBreed === 'dafeiyu' ||
      (settings.renderMode === '2d' && settings.catBreed !== 'naiwa');
    if (pianoUnsupported) {
      tilePianoSubEl.textContent = isZhLoc ? '暂不支持开放角色' : 'Open skins unsupported';
    } else if (pianoActive) {
      tilePianoSubEl.textContent = pianoPieceTitle
        ? isZhLoc ? `演奏中 · ${pianoPieceTitle}` : `Playing · ${pianoPieceTitle}`
        : isZhLoc ? '演奏中 · 点此退出' : 'Playing · Exit';
    } else {
      tilePianoSubEl.textContent = is2DPianoNow
        ? isZhLoc ? '2D 沙龙钢琴' : '2D Salon Piano'
        : isZhLoc ? '3D 三角钢琴' : '3D Grand Piano';
    }
  }
  if (btnPianoDockPinEl) {
    const pinned = isSkillPinnedToDock(CAT_PIANO_SKILL_ID);
    btnPianoDockPinEl.classList.toggle('is-on', pinned);
    btnPianoDockPinEl.setAttribute('aria-checked', pinned ? 'true' : 'false');
  }
}

function syncStreamTabUI(): void {
  if (!streamTabUserSelected) {
    if (settings.liveCaptureEnabled && !settings.obsEnabled) {
      activeStreamTab = 'live';
    } else if (settings.obsEnabled) {
      activeStreamTab = 'obs';
    }
  }
  document.querySelectorAll<HTMLButtonElement>('[data-streamtab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.streamtab === activeStreamTab);
  });
  if (streamPaneObsEl) {
    streamPaneObsEl.classList.toggle('hidden', activeStreamTab !== 'obs');
  }
  if (streamPaneLiveEl) {
    streamPaneLiveEl.classList.toggle('hidden', activeStreamTab !== 'live');
  }
}

function syncInteractCollapseUI(): void {
  const kbLayout: KeyboardLayoutId = normalizeKeyboardLayout(settings.keyboardLayout);
  const kbLabelKey =
    kbLayout === '98'
      ? 'menu.kb_98_short'
      : kbLayout === '108'
        ? 'menu.kb_108_short'
        : kbLayout === 'macbook'
          ? 'menu.kb_macbook'
          : 'menu.kb_65_short';
  if (styleSummaryPillEl) {
    const extras: string[] = [];
    if (!isNonCatBreedId(settings.catBreed)) {
      if (settings.collarColor && settings.collarColor !== 'none') extras.push('🔔');
      if (settings.headphoneMode === 'on') extras.push('🎧');
    }
    if (fishingState.diamondCrownUnlocked && fishingState.wearDiamondCrown) extras.push('💎');
    else if (fishingState.crownUnlocked && fishingState.wearCrown) extras.push('👑');
    if (knittingState.santaHatUnlocked && knittingState.wearSantaHat) extras.push('🎅');
    if (
      !isNonCatBreedId(settings.catBreed) &&
      knittingState.christmasScarfUnlocked &&
      knittingState.wearChristmasScarf
    ) {
      extras.push('🧣');
    }
    styleSummaryPillEl.textContent = extras.join(' ');
    styleSummaryPillEl.classList.toggle('hidden', !interactCollapsed.style || extras.length === 0);
  }

  const tailMode: TailKeyMode =
    settings.tailKeyMode === 'custom' ||
    settings.tailKeyMode === 'edge' ||
    settings.tailKeyMode === 'off'
      ? settings.tailKeyMode
      : 'smart';
  const tailIds = Array.isArray(settings.tailKeyIds) ? settings.tailKeyIds : [...DEFAULT_TAIL_KEY_IDS];
  if (sysSumInputEl) {
    const tailShort =
      tailMode === 'custom'
        ? t('menu.tail_keys_count', { count: tailIds.length })
        : t(`menu.tail_${tailMode}`);
    sysSumInputEl.textContent = `${t(kbLabelKey)} · ${tailShort}`;
  }

  if (sysSumAudioEl) {
    const volPct = Math.round(normalizeVolume(settings.soundVolume) * 100);
    sysSumAudioEl.textContent = settings.soundMuted ? t('menu.muted_short') : `${volPct}%`;
  }

  if (sysSumPrivacyEl) {
    if (petRuntimeStatus.pausedGuard) {
      sysSumPrivacyEl.textContent = t('menu.summary_startup_paused');
      sysSumPrivacyEl.className = 'sys-acc-summary is-warn';
    } else {
      const privacyLabel = t(
        settings.privacyPasswordGuard !== false ? 'menu.summary_privacy_on' : 'menu.summary_privacy_off',
      );
      const fpsLabel = t(
        settings.fpsCap === 30
          ? 'menu.fps_eco'
          : settings.fpsCap === 60
            ? 'menu.fps_60'
            : settings.fpsCap === 999
              ? 'menu.fps_uncapped'
              : 'menu.fps_auto',
      );
      sysSumPrivacyEl.textContent = `${privacyLabel} · ${fpsLabel}`;
      sysSumPrivacyEl.className = 'sys-acc-summary';
    }
  }

  if (sysSumStreamEl) {
    const obsOn = Boolean(settings.obsEnabled);
    const liveOn = Boolean(settings.liveCaptureEnabled);
    if (obsOn && liveOn) {
      sysSumStreamEl.textContent = t('menu.sys_stream_both');
      sysSumStreamEl.className = 'sys-acc-summary is-live';
    } else if (obsOn) {
      sysSumStreamEl.textContent = `OBS :${settings.obsPort || 27421}`;
      sysSumStreamEl.className = 'sys-acc-summary is-live';
    } else if (liveOn) {
      sysSumStreamEl.textContent = t('menu.sys_stream_live_tab');
      sysSumStreamEl.className = 'sys-acc-summary is-live';
    } else {
      sysSumStreamEl.textContent = t('menu.sys_status_off');
      sysSumStreamEl.className = 'sys-acc-summary';
    }
  }

  if (sysSumMcpEl) {
    if (settings.mcpEnabled) {
      sysSumMcpEl.textContent = t('menu.sys_status_on');
      sysSumMcpEl.className = 'sys-acc-summary is-live';
    } else {
      sysSumMcpEl.textContent = t('menu.sys_status_off');
      sysSumMcpEl.className = 'sys-acc-summary';
    }
  }

  (Object.keys(interactCollapsed) as InteractSectionId[]).forEach((sectionId) => {
    const collapsed = interactCollapsed[sectionId];
    const card = document.querySelector<HTMLElement>(`[data-collapse-card="${sectionId}"]`);
    if (card) card.classList.toggle('is-collapsed', collapsed);
    document
      .querySelectorAll<HTMLButtonElement>(`[data-collapse-toggle="${sectionId}"]`)
      .forEach((btn) => {
        btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        btn.classList.toggle('is-open', !collapsed);
      });
  });
  if (treatSummaryPillEl) {
    treatSummaryPillEl.classList.toggle('hidden', !interactCollapsed.treat);
  }
  if (tileModeFishingEl) {
    tileModeFishingEl.classList.toggle('is-drawer-open', !interactCollapsed.fishing);
  }
  if (tileModeTreatEl) {
    tileModeTreatEl.classList.toggle(
      'is-drawer-open',
      !isNonCatBreedId(settings.catBreed) && !interactCollapsed.treat,
    );
  }
  if (tileModePianoEl) {
    tileModePianoEl.classList.toggle('is-drawer-open', !interactCollapsed.piano);
  }
  if (tileModeCompanionEl) {
    tileModeCompanionEl.classList.toggle('is-drawer-open', !interactCollapsed.companionMode);
  }
  syncStreamTabUI();
}

function normalizeTreatFlavor(raw: string | undefined): FishingTreatFlavor {
  return normalizeFishingTreatFlavor(raw);
}

function setToggleSwitch(id: string, on: boolean): void {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.toggle('is-on', on);
  el.setAttribute('aria-checked', on ? 'true' : 'false');
}

function syncPetRuntimeUI(): void {
  setToggleSwitch('sw-pet-visible', petRuntimeStatus.visible && !petRuntimeStatus.pausedGuard);
  setToggleSwitch('sw-pause-guard', petRuntimeStatus.pausedGuard);
  syncInteractCollapseUI();

  if (petStatusBannerEl) {
    const showBanner = petRuntimeStatus.pausedGuard || !petRuntimeStatus.visible;
    petStatusBannerEl.classList.toggle('hidden', !showBanner);
    petStatusBannerEl.classList.toggle('is-paused', petRuntimeStatus.pausedGuard);
    if (petStatusTextEl) {
      const statusText = t(
        petRuntimeStatus.pausedGuard ? 'menu.pet_paused_banner' : 'menu.pet_hidden_banner',
      );
      petStatusTextEl.textContent = statusText;
      petStatusTextEl.title = statusText;
    }
    if (btnPetStatusRestoreEl) {
      btnPetStatusRestoreEl.textContent = t(
        petRuntimeStatus.pausedGuard ? 'menu.resume_pet_btn' : 'menu.show_pet_btn',
      );
    }
  }
}

function syncDisplaySelectTooltip(): void {
  if (!displaySelectEl) return;
  const selectedOpt = displaySelectEl.options[displaySelectEl.selectedIndex];
  displaySelectEl.title = selectedOpt?.textContent ?? '';
}

function syncDisplaySelectorUI(): void {
  if (!displaySelectRowEl || !displaySelectEl) return;
  const shouldShow =
    displaySelectorState.supported &&
    (displaySelectorState.displays.length > 1 || Boolean(displaySelectorState.selectedId));
  displaySelectRowEl.classList.toggle('hidden', !shouldShow);
  if (!shouldShow) {
    displaySelectEl.title = '';
    return;
  }

  const currentVal = displaySelectorState.selectedId ?? '';
  displaySelectEl.innerHTML = '';

  const freeOpt = document.createElement('option');
  freeOpt.value = '';
  freeOpt.textContent = t('menu.display_free');
  displaySelectEl.appendChild(freeOpt);

  for (const d of displaySelectorState.displays) {
    const opt = document.createElement('option');
    opt.value = d.id;
    const role = d.primary ? t('menu.display_primary') : t('menu.display_nth', { n: d.index });
    opt.textContent = d.name ? `${d.name} (${role})` : role;
    displaySelectEl.appendChild(opt);
  }

  displaySelectEl.value = currentVal;
  syncDisplaySelectTooltip();
}

function syncUI(): void {
  setActiveLocale(settings.language, resolvedBackendLocale);
  document.documentElement.dir = localeDirection(getActiveLocale());
  applyDomTranslations();
  syncCustomBilingualLabels();

  if (lockKbdEl) {
    lockKbdEl.textContent = isMacPlatform() ? 'Option' : 'Alt';
  }
  const macModPrefix = isMacPlatform() ? '⌥⇧' : 'Alt+Shift+';
  if (emotionHotkeysKbdEl) {
    emotionHotkeysKbdEl.textContent = `${macModPrefix}1~6`;
  }
  document.querySelectorAll<HTMLButtonElement>('[data-emotion]').forEach((btn) => {
    const key = btn.dataset.hotkey;
    const emo = btn.dataset.emotion;
    if (key && emo) {
      btn.title = `${t(`menu.emotion_${emo}`)} (${macModPrefix}${key})`;
    } else if (key) {
      btn.title = `${macModPrefix}${key}`;
    }
  });

  setToggleSwitch('sw-privacy', settings.privacyPasswordGuard !== false);
  setToggleSwitch('sw-bubbles', settings.showKeyBubbles);
  setToggleSwitch('sw-lock', settings.clickThroughLocked);
  setToggleSwitch('sw-sound', settings.soundEnabled);
  setToggleSwitch('sw-idle-purr', Boolean(settings.idlePurrEnabled));
  setToggleSwitch('sw-typing-sound', Boolean(settings.typingSoundEnabled));
  setToggleSwitch('sw-pet-quick-actions', settings.petQuickActionsEnabled !== false);
  setToggleSwitch('sw-switch-animation', settings.laoWuHandover !== false);
  setToggleSwitch('sw-emotion-hotkeys', settings.expressionHotkeys !== false);
  setToggleSwitch('sw-top', settings.alwaysOnTop);
  setToggleSwitch('sw-yield-fullscreen', Boolean(settings.yieldOnFullscreen));
  setToggleSwitch('sw-autostart', settings.autostart);
  setToggleSwitch('sw-autostart-admin', Boolean(settings.autostart && settings.autostartAdmin));
  renderPauseHotkeyUI();
  renderHudHotkeyUI();
  if (autostartAdminWrapEl) {
    autostartAdminWrapEl.classList.toggle('hidden', !(adminStatus.supported && settings.autostart));
  }
  syncPetRuntimeUI();
  syncDisplaySelectorUI();
  setToggleSwitch('sw-mcp', settings.mcpEnabled);
  setToggleSwitch('sw-obs', Boolean(settings.obsEnabled));
  setToggleSwitch('sw-obs-hide', Boolean(settings.obsEnabled && settings.obsHidePet));
  setToggleSwitch('sw-live', Boolean(settings.liveCaptureEnabled));
  setToggleSwitch('sw-live-hide', Boolean(settings.liveCaptureEnabled && settings.liveHidePet));

  if (btnHeaderLockEl) {
    btnHeaderLockEl.classList.toggle('is-locked', settings.clickThroughLocked);
    btnHeaderLockEl.setAttribute('aria-pressed', settings.clickThroughLocked ? 'true' : 'false');
  }

  const adminText = t(adminStatus.elevated ? 'menu.admin_ready' : 'menu.admin_restart');
  const macDiagText = t('menu.mac_input_diag');
  const waylandDiagText = t('menu.wayland_input_hint');
  const showWaylandDiag = !adminStatus.supported && !adminStatus.macInputDiag && Boolean(adminStatus.linuxWaylandInputHint);
  const showHeaderShield = adminStatus.supported || Boolean(adminStatus.macInputDiag) || showWaylandDiag;
  if (btnHeaderAdminEl) {
    btnHeaderAdminEl.classList.toggle('hidden', !showHeaderShield);
    btnHeaderAdminEl.classList.toggle('is-elevated', adminStatus.supported && adminStatus.elevated);
    btnHeaderAdminEl.disabled = adminStatus.supported && adminStatus.elevated;
    btnHeaderAdminEl.dataset.action = adminStatus.supported
      ? 'restart-admin'
      : adminStatus.macInputDiag
        ? 'mac-input-diag'
        : 'wayland-input-hint';
    const headerTip = adminStatus.supported
      ? adminText
      : adminStatus.macInputDiag
        ? macDiagText
        : waylandDiagText;
    btnHeaderAdminEl.title = headerTip;
    btnHeaderAdminEl.setAttribute('aria-label', headerTip);
  }
  if (btnFooterAdminEl) {
    btnFooterAdminEl.classList.toggle('hidden', !adminStatus.supported);
    btnFooterAdminEl.classList.toggle('is-elevated', adminStatus.elevated);
    btnFooterAdminEl.disabled = adminStatus.elevated;
    btnFooterAdminEl.title = adminText;
    btnFooterAdminEl.setAttribute('aria-label', adminText);
  }
  if (footerAdminLabelEl) {
    footerAdminLabelEl.textContent = t(adminStatus.elevated ? 'menu.admin_pill_ready' : 'menu.admin_pill');
  }
  const showDiagBtn = Boolean(adminStatus.macInputDiag) || showWaylandDiag;
  if (sysAdminBannerEl) {
    sysAdminBannerEl.classList.toggle('hidden', !showDiagBtn);
  }
  if (btnMacInputDiagEl) {
    btnMacInputDiagEl.classList.toggle('hidden', !showDiagBtn);
    btnMacInputDiagEl.dataset.action = adminStatus.macInputDiag ? 'mac-input-diag' : 'wayland-input-hint';
    btnMacInputDiagEl.title = adminStatus.macInputDiag ? macDiagText : waylandDiagText;
  }
  if (macInputDiagLabelEl) {
    macInputDiagLabelEl.textContent = adminStatus.macInputDiag ? macDiagText : waylandDiagText;
  }

  // Conditionally reveal MCP, OBS & Live Capture bodies only when enabled
  if (mcpCardBodyEl) {
    mcpCardBodyEl.classList.toggle('hidden', !settings.mcpEnabled);
  }
  if (obsCardBodyEl) {
    obsCardBodyEl.classList.toggle('hidden', !settings.obsEnabled);
  }
  if (obsPortPillEl) {
    obsPortPillEl.textContent = `:${settings.obsPort || 27421}`;
    obsPortPillEl.classList.toggle('hidden', !settings.obsEnabled);
  }
  if (liveCardBodyEl) {
    liveCardBodyEl.classList.toggle('hidden', !settings.liveCaptureEnabled);
  }
  const liveChromaColor =
    settings.liveChromaColor === 'green' || settings.liveChromaColor === 'magenta'
      ? settings.liveChromaColor
      : 'blue';
  document.querySelectorAll<HTMLButtonElement>('[data-livechroma]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.livechroma === liveChromaColor);
  });
  const obsEyeAnchor = normalizeObsEyeAnchor(settings.obsEyeAnchor);
  document.querySelectorAll<HTMLSelectElement>('[data-obs-eye-anchor-select]').forEach((sel) => {
    sel.value = obsEyeAnchor;
  });

  const obsHint = document.getElementById('obs-copy-hint');
  if (obsHint && !obsHint.classList.contains('copied')) {
    obsHint.textContent = t('menu.obs_hint');
  }
  const mcpHint = document.getElementById('mcp-copy-hint');
  if (mcpHint && !mcpHint.classList.contains('copied')) {
    mcpHint.textContent = t('menu.copy_mcp');
  }
  const hooksHint = document.getElementById('hooks-copy-hint');
  if (hooksHint && !hooksHint.classList.contains('copied')) {
    hooksHint.textContent = t('menu.copy_hooks');
  }
  const shortcutHint = document.getElementById('shortcut-hint');
  if (shortcutHint && !shortcutHint.classList.contains('copied')) {
    shortcutHint.textContent = t('menu.desktop_shortcut_short');
  }

  if (!sliderDragging) {
    updateScaleSliderVisual(settings.scale);
  }
  if (!opacitySliderDragging) {
    updateOpacitySliderVisual(settings.opacity);
  }
  if (!volumeSliderDragging) {
    updateVolumeSliderVisual(settings.soundVolume, settings.soundMuted);
  }

  const kbLayout: KeyboardLayoutId = normalizeKeyboardLayout(settings.keyboardLayout);
  const kbOrient: KeyboardOrientation = settings.keyboardOrientation === 'viewer' ? 'viewer' : 'cat';
  syncDeskOptions(settings, isMacPlatform(), padUnavailable);
  document.querySelectorAll<HTMLButtonElement>('[data-kblayout]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.kblayout === kbLayout);
  });
  document.querySelectorAll<HTMLButtonElement>('[data-kborient]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.kborient === kbOrient);
  });

  const fpsCap =
    settings.fpsCap === 30
      ? '30'
      : settings.fpsCap === 60
        ? '60'
        : settings.fpsCap === 999
          ? '999'
          : '0';
  document.querySelectorAll<HTMLButtonElement>('[data-fpscap]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.fpscap === fpsCap);
  });

  const langSetting = normalizeLanguageSetting(settings.language);
  if (langSelectEl) {
    langSelectEl.value = langSetting;
  }

  const tailMode: TailKeyMode =
    settings.tailKeyMode === 'custom' ||
    settings.tailKeyMode === 'edge' ||
    settings.tailKeyMode === 'off'
      ? settings.tailKeyMode
      : 'smart';
  const tailIds = Array.isArray(settings.tailKeyIds) ? settings.tailKeyIds : [...DEFAULT_TAIL_KEY_IDS];
  document.querySelectorAll<HTMLButtonElement>('[data-tailmode]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tailmode === tailMode);
  });
  if (tailModeBadgeEl) {
    tailModeBadgeEl.textContent = t(`menu.tail_badge_${tailMode}`);
  }
  if (tailKeysCountEl) {
    tailKeysCountEl.textContent = t('menu.tail_keys_count', { count: tailIds.length });
  }
  if (btnOpenTailPickerEl) {
    btnOpenTailPickerEl.classList.toggle('hidden', tailMode !== 'custom');
  }

  const treatFlavor = normalizeTreatFlavor(settings.treatFlavor);
  document.querySelectorAll<HTMLButtonElement>('[data-treatflavor]').forEach((btn) => {
    const isActive = btn.dataset.treatflavor === treatFlavor;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-checked', isActive ? 'true' : 'false');
  });
  if (treatFedBadgeEl) {
    const fedCount = typeof settings.treatFedCount === 'number' && Number.isFinite(settings.treatFedCount)
      ? Math.max(0, Math.floor(settings.treatFedCount))
      : 0;
    treatFedBadgeEl.textContent = t('menu.treat_fed_count', { count: fedCount });
    treatFedBadgeEl.classList.toggle('hidden', fedCount <= 0);
  }

  syncInteractCollapseUI();

  const activeCat = catList.find((c) => c.id === settings.catBreed) ?? catList[0];
  renderBreedPills();

  const renderMode = settings.renderMode === '2d' ? '2d' : '3d';
  const collarColor =
    settings.collarColor === 'red' ||
    settings.collarColor === 'blue' ||
    settings.collarColor === 'pink' ||
    settings.collarColor === 'green'
      ? settings.collarColor
      : 'none';
  document.querySelectorAll<HTMLButtonElement>('[data-rendermode]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.rendermode === renderMode);
  });
  document.querySelectorAll<HTMLButtonElement>('[data-collar]').forEach((btn) => {
    const isActive = btn.dataset.collar === collarColor;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-checked', isActive ? 'true' : 'false');
  });

  const isNonCat = isNonCatBreedId(settings.catBreed);
  const curBreedId = (settings.catBreed || 'black').trim();
  const activeTagEntry: CatNameTagEntry = resolveCatNameTagEntry(
    curBreedId,
    settings.catNameTags,
    activeCat?.name,
    activeCat?.builtin !== false,
  );
  const breedSwitched = lastSyncedTagBreed !== curBreedId;
  lastSyncedTagBreed = curBreedId;

  const isDafeiyu = settings.catBreed === 'dafeiyu';
  const isNaiwa = settings.catBreed === 'naiwa';
  // DaFeiYu is 2D-only and Naiwa is 3D-only — hide render mode switcher (and its divider) for both!
  document.getElementById('render-mode-row')?.classList.toggle('hidden', isNonCat);
  document.getElementById('render-mode-divider')?.classList.toggle('hidden', isNonCat);
  document.getElementById('treat-card')?.classList.toggle('hidden', isNonCat);
  // Naiwa wears 3D hats/glasses in Plaza Accessories + unlocked Golden Crown / Knitted Santa Hat in style-card
  document
    .getElementById('style-card')
    ?.classList.toggle(
      'hidden',
      isNaiwa &&
        !fishingState.crownUnlocked &&
        !fishingState.diamondCrownUnlocked &&
        !knittingState.santaHatUnlocked,
    );
  const collarRowEl = document.getElementById('collar-row');
  if (collarRowEl) {
    collarRowEl.classList.toggle('hidden', isNonCat);
  }
  if (nameTagSwitch) nameTagSwitch.checked = !activeTagEntry.hidden;
  if (nameTagInputEl?.parentElement) nameTagInputEl.parentElement.hidden = !!activeTagEntry.hidden;
  if (nameTagRowEl) {
    nameTagRowEl.classList.toggle('hidden', isNonCat);
  }
  if (
    nameTagInputEl &&
    (breedSwitched || (!nameTagComposing && document.activeElement !== nameTagInputEl))
  ) {
    nameTagInputEl.value = activeTagEntry.name;
  }
  if (nameTagClearBtnEl) {
    const displayedVal = nameTagInputEl ? nameTagInputEl.value.trim() : activeTagEntry.name;
    nameTagClearBtnEl.classList.toggle('hidden', displayedVal.length === 0);
  }
  if (nameTagMatRowEl) {
    nameTagMatRowEl.classList.toggle(
      'hidden',
      isNonCat || !!activeTagEntry.hidden || activeTagEntry.name.length === 0 || collarColor === 'none',
    );
  }
  document.querySelectorAll<HTMLButtonElement>('[data-tagmat]').forEach((btn) => {
    const isActive = btn.dataset.tagmat === activeTagEntry.material;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-checked', isActive ? 'true' : 'false');
  });

  const headphoneMode =
    settings.headphoneMode === 'auto' || settings.headphoneMode === 'on'
      ? settings.headphoneMode
      : 'off';
  document.querySelectorAll<HTMLButtonElement>('[data-headphonemode]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.headphonemode === headphoneMode);
  });

  const companionEnabled = settings.companionMode !== 'quiet';
  setToggleSwitch('sw-companion-enabled', companionEnabled);
  if (companionCardBodyEl) {
    companionCardBodyEl.classList.toggle('hidden', !companionEnabled);
  }
  if (tileModeCompanionEl) {
    // Keep the companion tile in the same neutral default color as other built-in skills whether on or off
    tileModeCompanionEl.classList.remove('is-active');
  }
  if (btnTileCompanionEl) {
    btnTileCompanionEl.setAttribute('aria-pressed', companionEnabled ? 'true' : 'false');
  }
  if (tileCompanionSubEl) {
    const isZhLoc = getActiveLocale().toLowerCase().startsWith('zh');
    const lampOn = settings.companionNightLamp !== false && companionEnabled;
    if (!companionEnabled) {
      tileCompanionSubEl.textContent = isZhLoc ? '已关闭' : 'Off';
    } else if (lampOn) {
      tileCompanionSubEl.textContent = isZhLoc ? '已开启 · 夜灯' : 'On · Night Lamp';
    } else {
      tileCompanionSubEl.textContent = isZhLoc ? '已开启' : 'On';
    }
  }
  const nightLampBtn = document.getElementById('btn-companion-night-lamp') as HTMLButtonElement | null;
  if (nightLampBtn) {
    const on = settings.companionNightLamp !== false && companionEnabled;
    nightLampBtn.classList.toggle('active', on);
    nightLampBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  const headphoneRowEl = document.getElementById('headphone-row');
  if (headphoneRowEl) {
    headphoneRowEl.classList.toggle('hidden', isNonCat);
  }

  const tabletMode =
    settings.tabletMode === 'mouse' || settings.tabletMode === 'tablet'
      ? settings.tabletMode
      : 'auto';
  document.querySelectorAll<HTMLButtonElement>('[data-tabletmode]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tabletmode === tabletMode);
  });
  const tabletRowEl = document.getElementById('tablet-row');
  if (tabletRowEl) {
    tabletRowEl.classList.toggle('hidden', isNonCat);
  }

  const gamepadMode =
    settings.gamepadMode === 'off' || settings.gamepadMode === 'on'
      ? settings.gamepadMode
      : 'auto';
  document.querySelectorAll<HTMLButtonElement>('[data-gamepadmode]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.gamepadmode === gamepadMode);
  });

  const eyeGazeMode: 'screen' | 'window' = settings.eyeGazeMode === 'window' ? 'window' : 'screen';
  document.querySelectorAll<HTMLButtonElement>('[data-eyegazemode]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.eyegazemode === eyeGazeMode);
  });
  const hoverFadeMode: 'off' | 'ctrl' | 'locked' =
    settings.hoverFadeMode === 'ctrl' || settings.hoverFadeMode === 'locked'
      ? settings.hoverFadeMode
      : 'off';
  document.querySelectorAll<HTMLButtonElement>('[data-hoverfade]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.hoverfade === hoverFadeMode);
  });
  const desktopHudMode: 'auto' | 'always' | 'hidden' =
    settings.desktopHudMode === 'always' || settings.desktopHudMode === 'hidden'
      ? settings.desktopHudMode
      : 'auto';
  document.querySelectorAll<HTMLButtonElement>('[data-hudmode]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.hudmode === desktopHudMode);
  });
  document.getElementById('eye-gaze-row')?.classList.toggle('hidden', isDafeiyu);
  document.getElementById('eye-gaze-divider')?.classList.toggle('hidden', isDafeiyu);
  const gamepadRowEl = document.getElementById('gamepad-row');
  if (gamepadRowEl) {
    gamepadRowEl.classList.remove('hidden');
  }

  syncFishingUI();
  syncInlineWardrobe();

  const headerEl = document.getElementById('menu-header');
  if (headerEl && activeCat) {
    headerEl.textContent = formatHeaderCatName(activeCat);
    headerEl.style.color = activeCat.accentColor || '#c8f538';
  }
  if (wardrobeCurrentCharEl && activeCat) {
    wardrobeCurrentCharEl.textContent = formatBreedPillLabel(activeCat);
  }

  if (!updateBusy) {
    renderFooterUpdateState();
  }
}

async function applySettingsPatch(patch: Partial<AppSettings>): Promise<void> {
  const seq = ++settingsPatchSeq;
  settings = { ...settings, ...patch };
  syncUI();
  if (!inTauriMode) return;
  try {
    const updated = await invoke<AppSettings>('update_settings', { patch: settings });
    if (seq !== settingsPatchSeq) return;
    settings = updated;
    syncUI();
  } catch (err) {
    console.error('Failed to update settings:', err);
  }
}

let autostartBusy = false;

async function applyAutostartMode(nextAutostart: boolean, nextAdmin: boolean): Promise<void> {
  if (autostartBusy) return;
  autostartBusy = true;
  if (swAutostartEl) swAutostartEl.disabled = true;
  if (swAutostartAdminEl) swAutostartAdminEl.disabled = true;
  try {
    const updated = await invoke<AppSettings>('set_autostart_mode', {
      autostart: nextAutostart,
      autostartAdmin: nextAutostart && nextAdmin,
    });
    settings = { ...settings, ...updated };
    syncUI();
  } catch (err) {
    // UAC cancelled or OS denied: refresh UI from honest backend state
    console.warn('Autostart mode change aborted:', err);
    syncUI();
  } finally {
    autostartBusy = false;
    if (swAutostartEl) swAutostartEl.disabled = false;
    if (swAutostartAdminEl) swAutostartAdminEl.disabled = false;
  }
}

async function copyMcpConfig(): Promise<void> {
  const hint = document.getElementById('mcp-copy-hint');
  try {
    await copyTextToClipboard(invoke<string>('get_mcp_config'));
    if (hint) {
      hint.textContent = t('menu.copied_hint');
      hint.classList.add('copied');
      setTimeout(() => {
        hint.textContent = t('menu.copy_mcp');
        hint.classList.remove('copied');
      }, 1800);
    }
  } catch (err) {
    console.error('Failed to copy MCP config:', err);
  }
}

async function copyAgentHooksConfig(): Promise<void> {
  const hint = document.getElementById('hooks-copy-hint');
  try {
    await copyTextToClipboard(invoke<string>('get_agent_hooks_config'));
    if (hint) {
      hint.textContent = t('menu.copied_hint');
      hint.classList.add('copied');
      setTimeout(() => {
        hint.textContent = t('menu.copy_hooks');
        hint.classList.remove('copied');
      }, 1800);
    }
  } catch (err) {
    console.error('Failed to copy Agent hooks config:', err);
  }
}

async function copyObsUrl(): Promise<void> {
  const hint = document.getElementById('obs-copy-hint');
  try {
    const urlPromise = (async () => {
      if (!settings.obsEnabled) {
        await applySettingsPatch({ obsEnabled: true });
      }
      return invoke<string>('get_obs_url');
    })();
    await copyTextToClipboard(urlPromise);
    if (hint) {
      hint.textContent = t('menu.copied_hint');
      hint.classList.add('copied');
      setTimeout(() => {
        hint.classList.remove('copied');
        hint.textContent = t('menu.obs_hint');
      }, 2000);
    }
  } catch (err) {
    console.error('Failed to copy OBS url:', err);
  }
}

async function createDesktopShortcut(): Promise<void> {
  const hint = document.getElementById('shortcut-hint');
  try {
    await invoke<string>('create_desktop_shortcut');
    if (hint) {
      hint.textContent = t('menu.created_hint');
      hint.classList.add('copied');
      setTimeout(() => {
        hint.textContent = t('menu.desktop_shortcut_short');
        hint.classList.remove('copied');
      }, 1800);
    }
  } catch (err) {
    console.error('Failed to create shortcut:', err);
    if (hint) {
      hint.textContent = '✕';
      setTimeout(() => {
        hint.textContent = t('menu.desktop_shortcut_short');
      }, 1800);
    }
  }
}

async function triggerManualUpdateCheck(): Promise<void> {
  if (updateBusy) return;
  if (cachedUpdateInfo?.hasUpdate) {
    if (cachedUpdateInfo.downloadUrl) {
      updateBusy = true;
      renderFooterUpdateState(t('menu.checking_short'), true);
      closeMenu();
      try {
        await invoke('install_update', { info: cachedUpdateInfo });
      } catch {
        updateBusy = false;
        renderFooterUpdateState();
      }
      return;
    }
    const openUrl = cachedUpdateInfo.changelogUrl || cachedUpdateInfo.releaseUrl;
    if (openUrl) {
      void invoke('open_release_page', { url: openUrl });
      closeMenu();
      return;
    }
  }

  updateBusy = true;
  renderFooterUpdateState(t('menu.checking_short'), false);
  // Also refresh installed skills registry in parallel (silent unless updates appear in Interact tab)
  void checkInlineSkillUpdates(true, true);
  try {
    const info = await invoke<UpdateInfo>('check_for_update');
    updateBusy = false;
    if (info.hasUpdate) {
      cachedUpdateInfo = info;
      renderFooterUpdateState(`⬆ ${t('menu.update_ready', { ver: info.latestVersion })}`, true);
    } else {
      cachedUpdateInfo = info;
      renderFooterUpdateState(`✓ v${info.currentVersion}`, false);
      setTimeout(() => {
        renderFooterUpdateState();
      }, 2200);
    }
  } catch {
    updateBusy = false;
    renderFooterUpdateState(t('menu.update_retry'), false);
    setTimeout(() => {
      renderFooterUpdateState();
    }, 2200);
  }
}

async function bootstrap(): Promise<void> {
  if (!isWindowsPlatform()) {
    const shortcutBtn = document.getElementById('btn-desktop-shortcut');
    if (shortcutBtn) shortcutBtn.classList.add('hidden');
    const actionRow = document.getElementById('sys-action-row');
    if (actionRow) actionRow.classList.add('single-action');
  }

  let resolveInitReady!: () => void;
  const initReadyPromise = new Promise<void>((resolve) => {
    resolveInitReady = resolve;
  });

  // Register menu click delegation immediately so fast clicks right after side-menu
  // recreation (post 25s idle destroy) are queued behind initial IPC load rather than dropped.
  menuEl.addEventListener('click', (e) => {
    const tabBtn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-tab]');
    if (tabBtn) {
      const next = tabBtn.dataset.tab;
      if (next === 'appearance' || next === 'interact' || next === 'system') {
        userTabClickEpoch += 1;
        if (next !== 'interact') {
          clearSkillWorkflowActive();
        }
        switchTab(next);
      }
      return;
    }

    const streamTabBtn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-streamtab]');
    if (streamTabBtn) {
      const nextStreamTab = streamTabBtn.dataset.streamtab;
      if (nextStreamTab === 'obs' || nextStreamTab === 'live') {
        streamTabUserSelected = true;
        activeStreamTab = nextStreamTab;
        syncStreamTabUI();
      }
      return;
    }

    const collapseBtn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-collapse-toggle]');
    if (collapseBtn) {
      if (e.detail > 0) collapseBtn.blur();
      const section = collapseBtn.dataset.collapseToggle as InteractSectionId | undefined;
      if (section && section in interactCollapsed) {
        if (section === 'treat' && isNonCatBreedId(settings.catBreed)) {
          return;
        }
        const nextCollapsed = !interactCollapsed[section];
        interactCollapsed[section] = nextCollapsed;
        // Keep the 4 top Hero inline drawers mutually exclusive so Interact tab stays ultra clean
        if (!nextCollapsed && (section === 'fishing' || section === 'treat' || section === 'piano' || section === 'companionMode')) {
          if (section !== 'fishing') interactCollapsed.fishing = true;
          if (section !== 'treat') interactCollapsed.treat = true;
          if (section !== 'piano') interactCollapsed.piano = true;
          if (section !== 'companionMode') interactCollapsed.companionMode = true;
        }
        // Keep the 5 System Tab accordion sections mutually exclusive so System tab never balloons
        const isSysAcc = (SYSTEM_ACCORDION_SECTIONS as readonly string[]).includes(section);
        if (!nextCollapsed && isSysAcc) {
          for (const other of SYSTEM_ACCORDION_SECTIONS) {
            if (other !== section) interactCollapsed[other] = true;
          }
        }
        saveInteractCollapsed(interactCollapsed);
        syncInteractCollapseUI();
        if (!nextCollapsed && isSysAcc) {
          const openedCard = document.querySelector<HTMLElement>(`[data-collapse-card="${section}"]`);
          if (openedCard) {
            requestAnimationFrame(() => {
              openedCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            });
          }
        }
      }
      return;
    }

    const target = (e.target as HTMLElement).closest<HTMLElement>(
      '[data-action], [data-emotion], [data-treatflavor], [data-fishrule], [data-fishreel], [data-fishplay], [data-breed], [data-rendermode], [data-collar], [data-tagmat], [data-headphonemode], [data-tabletmode], [data-gamepadmode], [data-eyegazemode], [data-hoverfade], [data-hudmode], [data-kblayout], [data-kborient], [data-pointer], [data-finish], [data-tailmode], [data-fpscap], [data-livechroma]',
    );
    if (!target) return;

    void initReadyPromise.then(() => {
      const fishRuleAttr = target.dataset.fishrule;
      if (fishRuleAttr === 'casual' || fishRuleAttr === 'focus') {
        fishingState.ruleMode = fishRuleAttr;
        fishingState.typingCountEnabled = fishRuleAttr === 'focus';
        syncFishingUI();
        void sendFishingCommand({ action: 'set-rule-mode', mode: fishRuleAttr });
        return;
      }

      const fishReelAttr = target.dataset.fishreel;
      if (fishReelAttr === 'bar' || fishReelAttr === 'wheel') {
        fishingState.reelMode = fishReelAttr;
        syncFishingUI();
        void sendFishingCommand({ action: 'set-reel-mode', mode: fishReelAttr });
        return;
      }

      const fishPlayAttr = target.dataset.fishplay;
      if (fishPlayAttr === 'companion' || fishPlayAttr === 'manual') {
        fishingState.playMode = fishPlayAttr;
        syncFishingUI();
        void sendFishingCommand({ action: 'set-play-mode', mode: fishPlayAttr });
        return;
      }

      const treatFlavorAttr = target.dataset.treatflavor;
      if (
        treatFlavorAttr === 'chicken' ||
        treatFlavorAttr === 'salmon' ||
        treatFlavorAttr === 'lobster'
      ) {
        void applySettingsPatch({ treatFlavor: treatFlavorAttr });
        return;
      }

      const emotionAttr = target.dataset.emotion;
      if (emotionAttr) {
        target.classList.add('is-fired');
        window.setTimeout(() => target.classList.remove('is-fired'), 180);
        void invoke('trigger_pet_emotion', { emotion: emotionAttr }).catch(() => {});
        return;
      }

      const liveChromaAttr = target.dataset.livechroma;
      if (liveChromaAttr === 'blue' || liveChromaAttr === 'green' || liveChromaAttr === 'magenta') {
        void applySettingsPatch({ liveChromaColor: liveChromaAttr });
        return;
      }

      const fpsAttr = target.dataset.fpscap;
      if (fpsAttr === '0' || fpsAttr === '30' || fpsAttr === '60' || fpsAttr === '999') {
        void applySettingsPatch({
          fpsCap: fpsAttr === '30' ? 30 : fpsAttr === '60' ? 60 : fpsAttr === '999' ? 999 : 0,
        });
        return;
      }

      const headphoneAttr = target.dataset.headphonemode;
      if (headphoneAttr === 'auto' || headphoneAttr === 'on' || headphoneAttr === 'off') {
        void applySettingsPatch({ headphoneMode: headphoneAttr });
        return;
      }

      const tabletAttr = target.dataset.tabletmode;
      if (tabletAttr === 'auto' || tabletAttr === 'mouse' || tabletAttr === 'tablet') {
        void applySettingsPatch({ tabletMode: tabletAttr });
        return;
      }

      const gamepadAttr = target.dataset.gamepadmode;
      if (gamepadAttr === 'auto' || gamepadAttr === 'off' || gamepadAttr === 'on') {
        void applySettingsPatch({ gamepadMode: gamepadAttr });
        return;
      }

      const eyeGazeAttr = target.dataset.eyegazemode;
      if (eyeGazeAttr === 'screen' || eyeGazeAttr === 'window') {
        void applySettingsPatch({ eyeGazeMode: eyeGazeAttr });
        return;
      }

      const hoverFadeAttr = target.dataset.hoverfade;
      if (hoverFadeAttr === 'off' || hoverFadeAttr === 'ctrl' || hoverFadeAttr === 'locked') {
        void applySettingsPatch({ hoverFadeMode: hoverFadeAttr });
        return;
      }

      const hudModeAttr = target.dataset.hudmode;
      if (hudModeAttr === 'auto' || hudModeAttr === 'always' || hudModeAttr === 'hidden') {
        void applySettingsPatch({ desktopHudMode: hudModeAttr });
        return;
      }

      const renderModeAttr = target.dataset.rendermode;
      if (renderModeAttr === '2d' || renderModeAttr === '3d') {
        const patch: Partial<AppSettings> = { renderMode: renderModeAttr };
        if (renderModeAttr === '2d' && settings.catBreed === 'naiwa') {
          patch.catBreed = 'black';
        }
        void applySettingsPatch(patch);
        return;
      }

      const collarAttr = target.dataset.collar;
      if (
        collarAttr === 'none' ||
        collarAttr === 'red' ||
        collarAttr === 'blue' ||
        collarAttr === 'pink' ||
        collarAttr === 'green'
      ) {
        void applySettingsPatch({ collarColor: collarAttr });
        return;
      }

      const tagMatAttr = target.dataset.tagmat;
      if (isNameTagMaterial(tagMatAttr)) {
        const curId = (settings.catBreed || 'black').trim();
        if (!isNonCatBreedId(curId)) {
          const activeCat = catList.find((c) => c.id === curId) ?? catList[0];
          const curEntry = resolveCatNameTagEntry(
            curId,
            settings.catNameTags,
            activeCat?.name,
            activeCat?.builtin !== false,
          );
          void applySettingsPatch({
            catNameTags: {
              ...(settings.catNameTags ?? {}),
              [curId]: { ...curEntry, material: tagMatAttr },
            },
          });
        }
        return;
      }

      const pointer = target.dataset.pointer;
      if (pointer === 'mouse' || pointer === 'trackpad') {
        void applySettingsPatch({ trackpadEnabled: pointer === 'trackpad' });
        return;
      }

      const finish = target.dataset.finish;
      if (finish === 'black' || finish === 'white') {
        void applySettingsPatch({ whiteKeyboard: finish === 'white' });
        return;
      }

      const kbLayoutAttr = target.dataset.kblayout;
      if (isKeyboardLayoutId(kbLayoutAttr)) {
        void applySettingsPatch({ keyboardLayout: kbLayoutAttr });
        return;
      }

      const kbOrientAttr = target.dataset.kborient;
      if (kbOrientAttr === 'cat' || kbOrientAttr === 'viewer') {
        void applySettingsPatch({ keyboardOrientation: kbOrientAttr });
        return;
      }

      const tailModeAttr = target.dataset.tailmode;
      if (
        tailModeAttr === 'smart' ||
        tailModeAttr === 'custom' ||
        tailModeAttr === 'edge' ||
        tailModeAttr === 'off'
      ) {
        void applySettingsPatch({ tailKeyMode: tailModeAttr });
        return;
      }

      const breedAttr = target.dataset.breed;
      if (breedAttr) {
        if (nameTagDebounceTimer !== null) {
          window.clearTimeout(nameTagDebounceTimer);
          nameTagDebounceTimer = null;
        }
        nameTagComposing = false;
        const patch: Partial<AppSettings> = { catBreed: breedAttr };
        if (breedAttr === 'naiwa') patch.renderMode = '3d';
        void applySettingsPatch(patch);
        return;
      }

      switch (target.dataset.action) {
        case 'toggle-privacy':
          void applySettingsPatch({ privacyPasswordGuard: !(settings.privacyPasswordGuard !== false) });
          break;
        case 'toggle-bubbles':
          void applySettingsPatch({ showKeyBubbles: !settings.showKeyBubbles });
          break;
        case 'toggle-lock':
          void applySettingsPatch({ clickThroughLocked: !settings.clickThroughLocked });
          closeMenu();
          break;
        case 'toggle-sound':
          void applySettingsPatch({ soundEnabled: !settings.soundEnabled });
          break;
        case 'toggle-idle-purr':
          void applySettingsPatch({ idlePurrEnabled: !settings.idlePurrEnabled });
          break;
        case 'toggle-typing-sound':
          void applySettingsPatch({ typingSoundEnabled: !settings.typingSoundEnabled });
          break;
        case 'toggle-companion-enabled': {
          const curEnabled = settings.companionMode !== 'quiet';
          void applySettingsPatch({
            companionMode: curEnabled ? 'quiet' : 'clingy',
          });
          break;
        }
        case 'toggle-companion-night-lamp':
          void applySettingsPatch({ companionNightLamp: !(settings.companionNightLamp !== false) });
          break;
        case 'toggle-pet-quick-actions':
          void applySettingsPatch({ petQuickActionsEnabled: settings.petQuickActionsEnabled === false });
          break;
        case 'toggle-companion-worry': {
          const drawer = document.getElementById('companion-worry-drawer');
          const toggleBtn = document.getElementById('btn-companion-worry-toggle');
          const input = document.getElementById('companion-worry-input') as HTMLInputElement | null;
          if (drawer) {
            const nextOpen = drawer.classList.contains('hidden');
            drawer.classList.toggle('hidden', !nextOpen);
            toggleBtn?.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
            if (nextOpen && input) {
              requestAnimationFrame(() => input.focus());
            }
          }
          break;
        }
        case 'toggle-mute': {
          const curVol = normalizeVolume(settings.soundVolume);
          const currentlyMuted = Boolean(settings.soundMuted) || curVol <= 0.001;
          if (currentlyMuted) {
            const nextVol = curVol <= 0.001 ? 0.5 : curVol;
            void invoke('preview_sound_volume', { volume: nextVol, muted: false }).catch(() => {});
            void applySettingsPatch({ soundMuted: false, soundVolume: nextVol });
          } else {
            void invoke('preview_sound_volume', { volume: curVol, muted: true }).catch(() => {});
            void applySettingsPatch({ soundMuted: true });
          }
          break;
        }
        case 'toggle-expression-hotkeys':
          void applySettingsPatch({ expressionHotkeys: !(settings.expressionHotkeys !== false) });
          break;
        case 'toggle-top':
          void applySettingsPatch({ alwaysOnTop: !settings.alwaysOnTop });
          break;
        case 'restore-pet-status':
          void invoke<PetRuntimeStatus>('set_pet_visible_from_menu', { visible: true })
            .then((next) => {
              petRuntimeStatus = next;
              syncPetRuntimeUI();
            })
            .catch(() => {});
          break;
        case 'toggle-pet-visible': {
          const currentlyVisible = petRuntimeStatus.visible && !petRuntimeStatus.pausedGuard;
          void invoke<PetRuntimeStatus>('set_pet_visible_from_menu', {
            visible: !currentlyVisible,
          })
            .then((next) => {
              petRuntimeStatus = next;
              syncPetRuntimeUI();
            })
            .catch(() => {});
          break;
        }
        case 'toggle-pause-guard':
          void invoke<PetRuntimeStatus>('toggle_pause_guard_from_menu')
            .then((next) => {
              petRuntimeStatus = next;
              syncPetRuntimeUI();
            })
            .catch(() => {});
          break;
        case 'toggle-yield-fullscreen':
          void applySettingsPatch({ yieldOnFullscreen: !settings.yieldOnFullscreen });
          break;
        case 'toggle-autostart':
          void applyAutostartMode(!settings.autostart, false);
          break;
        case 'toggle-autostart-admin':
          if (adminStatus.supported) {
            void applyAutostartMode(true, !(settings.autostart && settings.autostartAdmin));
          }
          break;
        case 'toggle-obs': {
          const nextObs = !settings.obsEnabled;
          void applySettingsPatch({
            obsEnabled: nextObs,
            obsHidePet: nextObs ? settings.obsHidePet : false,
          });
          break;
        }
        case 'copy-obs':
          void copyObsUrl();
          break;
        case 'toggle-obs-hide': {
          const nextHide = !settings.obsHidePet;
          void applySettingsPatch({ obsHidePet: nextHide });
          if (nextHide) {
            closeMenu();
          }
          break;
        }
        case 'toggle-live-capture': {
          const nextLive = !settings.liveCaptureEnabled;
          void applySettingsPatch({
            liveCaptureEnabled: nextLive,
            liveHidePet: nextLive ? Boolean(settings.liveHidePet) : false,
          });
          break;
        }
        case 'toggle-live-hide': {
          const nextHide = !settings.liveHidePet;
          void applySettingsPatch({ liveHidePet: nextHide });
          if (nextHide) {
            closeMenu();
          }
          break;
        }
        case 'toggle-mcp':
          void applySettingsPatch({ mcpEnabled: !settings.mcpEnabled });
          break;
        case 'toggle-switch-animation':
          void applySettingsPatch({ laoWuHandover: settings.laoWuHandover === false });
          break;
        case 'copy-mcp':
          void copyMcpConfig();
          break;
        case 'copy-hooks':
          void copyAgentHooksConfig();
          break;
        case 'open-wardrobe':
          void invoke('open_wardrobe_window').catch(() => {});
          break;
        case 'open-tail-picker':
          void invoke('open_tail_picker_from_menu');
          break;
        case 'toggle-fishing':
          void sendFishingCommand({ action: fishingState.active ? 'stop' : 'start' });
          break;
        case 'toggle-cafe':
          if (settings.catBreed === 'dafeiyu' || isOpenCharacterSkinId(settings.catBreed)) break;
          void sendFishingCommand({ action: cafeActive ? 'cafe-stop' : 'cafe-start' });
          break;
        case 'toggle-piano':
          if (isOpenCharacterSkinId(settings.catBreed)) break;
          void sendFishingCommand({ action: pianoActive ? 'piano-stop' : 'piano-start' });
          break;
        case 'toggle-piano-dock': {
          const nextPinned = !isSkillPinnedToDock(CAT_PIANO_SKILL_ID);
          setSkillPinnedToDock(CAT_PIANO_SKILL_ID, nextPinned);
          if (inTauriMode) {
            void emit(SKILL_DOCK_EVENT_PIN, {
              skillId: CAT_PIANO_SKILL_ID,
              pinned: nextPinned,
            }).catch(() => {});
          }
          syncFishingUI();
          break;
        }
        case 'open-piano-guide':
          if (inTauriMode) {
            void invoke('skills_open_window', { id: CAT_PIANO_SKILL_ID }).catch(() => {});
          }
          break;
        case 'toggle-fishing-typing': {
          const nextMode: FishingRuleMode = fishingState.ruleMode === 'focus' ? 'casual' : 'focus';
          fishingState.ruleMode = nextMode;
          fishingState.typingCountEnabled = nextMode === 'focus';
          syncFishingUI();
          void sendFishingCommand({ action: 'set-rule-mode', mode: nextMode });
          break;
        }
        case 'feed-treat': {
          if (isNonCatBreedId(settings.catBreed)) break;
          const flavor = normalizeTreatFlavor(settings.treatFlavor);
          if (fishingState.treatBag[flavor] >= 1 || fishingState.ingredients[flavor] >= 1) {
            void sendFishingCommand({ action: 'feed-treat', flavor });
          } else {
            // If current flavor is empty, auto-expand the flavor drawer so user can switch or see stock
            interactCollapsed.treat = false;
            saveInteractCollapsed(interactCollapsed);
            syncInteractCollapseUI();
          }
          break;
        }
        case 'toggle-wear-crown':
          if (fishingState.crownUnlocked) {
            const nextWear = !fishingState.wearCrown;
            fishingState.wearCrown = nextWear;
            if (nextWear && fishingState.wearDiamondCrown) {
              fishingState.wearDiamondCrown = false;
            }
            if (nextWear && knittingState.wearSantaHat) {
              knittingState = { ...knittingState, wearSantaHat: false };
              broadcastKnittingState(knittingState);
            }
            syncFishingUI();
            syncInteractCollapseUI();
            void sendFishingCommand({ action: 'toggle-crown', wear: nextWear });
          }
          break;
        case 'toggle-wear-diamond-crown':
          if (fishingState.diamondCrownUnlocked) {
            const nextWear = !fishingState.wearDiamondCrown;
            fishingState.wearDiamondCrown = nextWear;
            if (nextWear && fishingState.wearCrown) {
              fishingState.wearCrown = false;
            }
            if (nextWear && knittingState.wearSantaHat) {
              knittingState = { ...knittingState, wearSantaHat: false };
              broadcastKnittingState(knittingState);
            }
            syncFishingUI();
            syncInteractCollapseUI();
            void sendFishingCommand({ action: 'toggle-diamond-crown', wear: nextWear });
          }
          break;
        case 'toggle-wear-santa-hat':
          if (knittingState.santaHatUnlocked) {
            const nextWear = !knittingState.wearSantaHat;
            knittingState = { ...knittingState, wearSantaHat: nextWear };
            if (nextWear && fishingState.wearCrown) {
              fishingState.wearCrown = false;
              void sendFishingCommand({ action: 'toggle-crown', wear: false });
            }
            if (nextWear && fishingState.wearDiamondCrown) {
              fishingState.wearDiamondCrown = false;
              void sendFishingCommand({ action: 'toggle-diamond-crown', wear: false });
            }
            broadcastKnittingState(knittingState);
            syncFishingUI();
            syncInteractCollapseUI();
          }
          break;
        case 'toggle-wear-christmas-scarf':
          if (knittingState.christmasScarfUnlocked && !isNonCatBreedId(settings.catBreed)) {
            const nextWear = !knittingState.wearChristmasScarf;
            knittingState = { ...knittingState, wearChristmasScarf: nextWear };
            broadcastKnittingState(knittingState);
            syncFishingUI();
            syncInteractCollapseUI();
          }
          break;
        case 'toggle-gold-rod':
          if (fishingState.goldRodUnlocked || fishingState.crownUnlocked) {
            const nextUse = !fishingState.useGoldRod;
            fishingState.goldRodUnlocked = true;
            fishingState.useGoldRod = nextUse;
            if (nextUse) fishingState.useDiamondRod = false;
            syncFishingUI();
            void sendFishingCommand({ action: 'toggle-gold-rod', use: nextUse });
          }
          break;
        case 'toggle-diamond-rod':
          if (fishingState.diamondRodUnlocked || fishingState.diamondCrownUnlocked) {
            const nextUse = !fishingState.useDiamondRod;
            fishingState.diamondRodUnlocked = true;
            fishingState.useDiamondRod = nextUse;
            if (nextUse) fishingState.useGoldRod = false;
            syncFishingUI();
            void sendFishingCommand({ action: 'toggle-diamond-rod', use: nextUse });
          }
          break;
        case 'toggle-aquarium': {
          const nextEnabled = !aquariumEnabled;
          aquariumEnabled = nextEnabled;
          syncFishingUI();
          void sendFishingCommand({ action: 'toggle-aquarium', enabled: nextEnabled });
          break;
        }
        case 'restart-admin':
          if (adminStatus.supported && !adminStatus.elevated) {
            closeMenu();
            void invoke('restart_as_admin').catch(() => {});
          }
          break;
        case 'mac-input-diag':
          if (adminStatus.macInputDiag) {
            closeMenu();
            void invoke('diagnose_macos_input').catch(() => {});
          }
          break;
        case 'wayland-input-hint':
          if (adminStatus.linuxWaylandInputHint && !waylandGrantInFlight) {
            waylandGrantInFlight = true;
            const cmd = 'sudo usermod -aG input "$USER"';
            const label = macInputDiagLabelEl;
            if (btnMacInputDiagEl) btnMacInputDiagEl.disabled = true;
            if (btnHeaderAdminEl) btnHeaderAdminEl.disabled = true;
            const restoreLabel = () => {
              if (label && adminStatus.linuxWaylandInputHint) {
                label.textContent = t('menu.wayland_input_hint');
              }
            };
            // Preferred: one-click polkit authorization (adds `input` group + live ACL, takes
            // effect within seconds). Fall back to copying the manual command.
            invoke('linux_grant_input_access')
              .then(() => {
                adminStatus.linuxWaylandInputHint = false;
                if (label) label.textContent = t('toast.wayland_grant_ok');
                window.setTimeout(() => {
                  syncUI();
                }, 2600);
              })
              .catch(() => {
                void copyTextToClipboard(cmd)
                  .then(() => {
                    if (label) label.textContent = `${t('toast.wayland_grant_denied')} (${cmd})`;
                  })
                  .catch(() => {});
                window.setTimeout(restoreLabel, 5000);
              })
              .finally(() => {
                waylandGrantInFlight = false;
                if (btnMacInputDiagEl) btnMacInputDiagEl.disabled = false;
                if (btnHeaderAdminEl) {
                  btnHeaderAdminEl.disabled = adminStatus.supported && adminStatus.elevated;
                }
              });
          }
          break;
        case 'desktop-shortcut':
          void createDesktopShortcut();
          break;
        case 'reset-pos':
          void invoke('reset_position');
          closeMenu();
          break;
        case 'check-update':
          void triggerManualUpdateCheck();
          break;
        case 'open-update-changelog': {
          const url =
            cachedUpdateInfo?.changelogUrl ||
            cachedUpdateInfo?.releaseUrl ||
            'https://github.com/hear9720/cat/releases/tag';
          void invoke('open_release_page', { url });
          closeMenu();
          break;
        }
        case 'quit':
          void invoke('quit_app');
          break;
      }
    });
  });

  if (langSelectEl) {
    langSelectEl.addEventListener('change', () => {
      void initReadyPromise.then(() => {
        void applySettingsPatch({ language: normalizeLanguageSetting(langSelectEl.value) });
      });
    });
  }

  document.querySelectorAll<HTMLSelectElement>('[data-obs-eye-anchor-select]').forEach((sel) => {
    sel.addEventListener('change', () => {
      void initReadyPromise.then(() => {
        void applySettingsPatch({ obsEyeAnchor: normalizeObsEyeAnchor(sel.value) });
      });
    });
  });

  if (displaySelectEl) {
    displaySelectEl.addEventListener('change', () => {
      syncDisplaySelectTooltip();
      const nextId = displaySelectEl.value || null;
      void initReadyPromise.then(() =>
        invoke<DisplaySelectorState>('select_display_from_menu', { displayId: nextId })
          .then((next) => {
            displaySelectorState = next;
            syncDisplaySelectorUI();
          })
          .catch(() => {}),
      );
    });
  }

  const commitNameTagInput = (immediate: boolean) => {
    if (!nameTagInputEl) return;
    if (nameTagClearBtnEl) {
      nameTagClearBtnEl.classList.toggle('hidden', nameTagInputEl.value.trim().length === 0);
    }
    if (nameTagDebounceTimer !== null) {
      window.clearTimeout(nameTagDebounceTimer);
      nameTagDebounceTimer = null;
    }
    const flush = () => {
      nameTagDebounceTimer = null;
      const curId = (settings.catBreed || 'black').trim();
      if (isNonCatBreedId(curId)) return;
      const activeCat = catList.find((c) => c.id === curId) ?? catList[0];
      const curEntry = resolveCatNameTagEntry(
        curId,
        settings.catNameTags,
        activeCat?.name,
        activeCat?.builtin !== false,
      );
      const clean = sanitizeTagName(nameTagInputEl.value);
      if (clean === curEntry.name) {
        return;
      }
      const curCollar =
        settings.collarColor === 'red' ||
        settings.collarColor === 'blue' ||
        settings.collarColor === 'pink' ||
        settings.collarColor === 'green'
          ? settings.collarColor
          : 'none';
      const nextTags: CatNameTagMap = {
        ...(settings.catNameTags ?? {}),
        [curId]: { ...curEntry, name: clean },
      };
      const patch: Partial<AppSettings> = { catNameTags: nextTags };
      if (clean.length > 0 && curCollar === 'none') {
        patch.collarColor = 'red';
      }
      void initReadyPromise.then(() => applySettingsPatch(patch));
    };
    if (immediate) {
      flush();
    } else {
      nameTagDebounceTimer = window.setTimeout(flush, 150);
    }
  };

  nameTagSwitch?.addEventListener('change', () => {
    const hidden = !nameTagSwitch.checked;
    void initReadyPromise.then(() => {
      const id = settings.catBreed || 'black';
      const cat = catList.find((c) => c.id === id);
      const entry = resolveCatNameTagEntry(id, settings.catNameTags, cat?.name, cat?.builtin !== false);
      return applySettingsPatch({
        catNameTags: { ...settings.catNameTags, [id]: { ...entry, hidden } },
      });
    });
  });

  if (nameTagInputEl) {
    nameTagInputEl.addEventListener('compositionstart', () => {
      nameTagComposing = true;
    });
    nameTagInputEl.addEventListener('compositionend', () => {
      nameTagComposing = false;
      commitNameTagInput(true);
    });
    nameTagInputEl.addEventListener('input', () => {
      if (nameTagComposing) {
        if (nameTagClearBtnEl) {
          nameTagClearBtnEl.classList.toggle('hidden', nameTagInputEl.value.trim().length === 0);
        }
        return;
      }
      commitNameTagInput(false);
    });
    nameTagInputEl.addEventListener('blur', () => {
      if (nameTagComposing) return;
      const clean = sanitizeTagName(nameTagInputEl.value);
      nameTagInputEl.value = clean;
      commitNameTagInput(true);
    });
    nameTagInputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing && !nameTagComposing) {
        e.preventDefault();
        const clean = sanitizeTagName(nameTagInputEl.value);
        nameTagInputEl.value = clean;
        commitNameTagInput(true);
        nameTagInputEl.blur();
      } else if (e.key === 'Escape') {
        e.stopPropagation();
        if (!e.isComposing && !nameTagComposing) {
          nameTagInputEl.blur();
        }
      }
    });
  }

  if (nameTagClearBtnEl) {
    nameTagClearBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      if (nameTagDebounceTimer !== null) {
        window.clearTimeout(nameTagDebounceTimer);
        nameTagDebounceTimer = null;
      }
      nameTagComposing = false;
      if (nameTagInputEl) {
        nameTagInputEl.value = '';
      }
      const curId = (settings.catBreed || 'black').trim();
      if (isNonCatBreedId(curId)) return;
      const activeCat = catList.find((c) => c.id === curId) ?? catList[0];
      const curEntry = resolveCatNameTagEntry(
        curId,
        settings.catNameTags,
        activeCat?.name,
        activeCat?.builtin !== false,
      );
      void initReadyPromise.then(() =>
        applySettingsPatch({
          catNameTags: {
            ...(settings.catNameTags ?? {}),
            [curId]: { ...curEntry, name: '' },
          },
        }),
      );
    });
  }

  // Immediately restore remembered tab on first paint to avoid flashing Appearance on recreate
  switchTab(shouldStayOnInteractTab() ? 'interact' : activeTab, false);

  let inTauri = true;
  let loadedWardrobeState: WardrobeState | null = null;
  try {
    const [
      loadedSettings,
      loadedCats,
      loadedWardrobe,
      ver,
      cachedUpd,
      resolvedLoc,
      loadedAdmin,
      loadedRuntime,
      loadedDisplays,
      loadedFishing,
    ] = await Promise.all([
      invoke<AppSettings>('get_settings'),
      invoke<CatSkinConfig[]>('get_cats'),
      invoke<WardrobeState | null>('get_wardrobe_state').catch(() => null),
      invoke<string>('get_app_version'),
      invoke<UpdateInfo | null>('get_cached_update_info').catch(() => null),
      invoke<string>('get_resolved_locale').catch(() => ''),
      invoke<AdminStatus>('get_admin_status').catch(() => ({ supported: false, elevated: false })),
      invoke<PetRuntimeStatus>('get_pet_runtime_status').catch(() => ({
        visible: true,
        pausedGuard: false,
      })),
      invoke<DisplaySelectorState>('get_display_selector_state').catch(() => ({
        supported: false,
        selectedId: null,
        displays: [],
      })),
      invoke<FishingSnapshot | null>('get_fishing_state').catch(() => null),
    ]);
    settings = loadedSettings;
    loadedWardrobeState = loadedWardrobe;
    adminStatus = { supported: false, elevated: true, macInputDiag: false };
    petRuntimeStatus = loadedRuntime;
    displaySelectorState = loadedDisplays;
    if (loadedFishing) {
      applyFishingSnapshot(loadedFishing);
    }
    // Preserve the user's last active tab across closes/restarts; only force Interact during an active skill workflow.
    if (userTabClickEpoch === 0) {
      activeTab = shouldStayOnInteractTab() ? 'interact' : loadLastMenuTab();
    }
    const filterRemovedBuiltins = (list: CatSkinConfig[]) =>
      list.filter(
        (c) =>
          c.builtin === false ||
          (c.id !== 'silver-shaded' && c.id !== 'maodie' && c.id !== 'banana-cat' && c.id !== 'doge'),
      );
    if (Array.isArray(loadedCats) && loadedCats.length > 0) {
      catList = filterRemovedBuiltins(loadedCats);
    }
    if (ver) {
      currentAppVersion = ver;
    }
    if (cachedUpd) {
      cachedUpdateInfo = cachedUpd;
    }
    if (resolvedLoc) {
      resolvedBackendLocale = resolvedLoc;
    }
  } catch (err) {
    inTauri = false;
    console.warn('Running menu outside Tauri IPC:', err);
    // Allow static browser layout verification via ?lang=en-US&tab=fishing&fishing=1&crown=1
    const params = new URLSearchParams(window.location.search);
    const qLang = params.get('lang');
    if (qLang) {
      settings.language = qLang;
      setActiveLocale(settings.language, resolvedBackendLocale);
      document.documentElement.dir = localeDirection(getActiveLocale());
    }
    if (params.get('obs') === '1') settings.obsEnabled = true;
    if (params.get('live') === '1') settings.liveCaptureEnabled = true;
    if (params.get('mcp') === '0') settings.mcpEnabled = false;
    const qTail = params.get('tail');
    if (qTail === 'smart' || qTail === 'custom' || qTail === 'edge' || qTail === 'off') {
      settings.tailKeyMode = qTail;
    }
    const qBreed = params.get('breed');
    if (qBreed) settings.catBreed = qBreed;
    const qMode = params.get('mode');
    if (qMode === '2d' || qMode === '3d') settings.renderMode = qMode;
    const qCollar = params.get('collar');
    if (
      qCollar === 'none' ||
      qCollar === 'red' ||
      qCollar === 'blue' ||
      qCollar === 'pink' ||
      qCollar === 'green'
    ) {
      settings.collarColor = qCollar;
    }
    const qNameTag = params.get('nametag');
    const qTagMat = params.get('tagmat');
    if (qNameTag !== null || isNameTagMaterial(qTagMat)) {
      const targetId = (settings.catBreed || 'black').trim();
      const baseEntry = resolveCatNameTagEntry(targetId, settings.catNameTags);
      const nextName = qNameTag !== null ? sanitizeTagName(qNameTag) : baseEntry.name;
      const nextMat = isNameTagMaterial(qTagMat) ? qTagMat : baseEntry.material;
      settings.catNameTags = {
        ...(settings.catNameTags ?? {}),
        [targetId]: { name: nextName, material: nextMat },
      };
      if (nextName && settings.collarColor === 'none') {
        settings.collarColor = 'red';
      }
    }
    const qTab = params.get('tab');
    if (qTab === 'appearance' || qTab === 'interact' || qTab === 'system') {
      activeTab = qTab;
    } else if (qTab === 'fishing') {
      activeTab = 'interact';
    }
    if (params.get('muted') === '1') settings.soundMuted = true;
    const qVol = params.get('vol');
    if (qVol !== null && Number.isFinite(Number(qVol))) {
      settings.soundVolume = normalizeVolume(Number(qVol));
    }
    if (params.get('collapsed') === '1') breedCollapsed = true;
    if (params.get('startup') === '1') interactCollapsed.sysPrivacy = false;
    const qSysAcc = params.get('sysAcc');
    if (qSysAcc && (SYSTEM_ACCORDION_SECTIONS as readonly string[]).includes(qSysAcc)) {
      for (const sec of SYSTEM_ACCORDION_SECTIONS) {
        interactCollapsed[sec] = sec !== qSysAcc;
      }
    }
    const qFed = params.get('fed');
    if (qFed !== null && Number.isFinite(Number(qFed))) {
      settings.treatFedCount = Math.max(0, Math.floor(Number(qFed)));
    }
    const qFlavor = params.get('flavor');
    if (qFlavor === 'chicken' || qFlavor === 'salmon' || qFlavor === 'lobster') {
      settings.treatFlavor = qFlavor;
    }
    if (params.get('fishing') === '1') fishingState.active = true;
    const qCasts = params.get('casts');
    if (qCasts !== null && Number.isFinite(Number(qCasts))) {
      fishingState.fishingCasts = Math.max(0, Math.floor(Number(qCasts)));
    }
    const qTyping = params.get('typing');
    if (qTyping !== null && Number.isFinite(Number(qTyping))) {
      fishingState.typingProgress = Math.max(0, Math.floor(Number(qTyping)));
    }
    const qRule = params.get('rule');
    const qTypingOn = params.get('typingOn');
    if (qRule === 'focus' || qTypingOn === '1' || qTypingOn === 'true') {
      fishingState.ruleMode = 'focus';
      fishingState.typingCountEnabled = true;
    } else if (qRule === 'casual') {
      fishingState.ruleMode = 'casual';
      fishingState.typingCountEnabled = false;
    }
    const qCrown = params.get('crown');
    if (qCrown === '1') {
      fishingState.crownUnlocked = true;
      fishingState.wearCrown = true;
      fishingState.goldRodUnlocked = true;
      fishingState.useGoldRod = true;
      fishingState.dexCounts.crown = 1;
    } else if (qCrown === 'unlocked') {
      fishingState.crownUnlocked = true;
      fishingState.wearCrown = false;
      fishingState.goldRodUnlocked = true;
      fishingState.useGoldRod = true;
      fishingState.dexCounts.crown = 1;
    }
    const qSanta = params.get('santa');
    if (qSanta === '1') {
      knittingState = { ...knittingState, totalSeconds: KNITTING_TARGET_SECONDS, santaHatUnlocked: true, wearSantaHat: true, santaHatBubbleDismissed: true };
    } else if (qSanta === 'unlocked') {
      knittingState = { ...knittingState, totalSeconds: KNITTING_TARGET_SECONDS, santaHatUnlocked: true, wearSantaHat: false, santaHatBubbleDismissed: true };
    } else if (qSanta === 'knitting') {
      knittingState = { ...knittingState, totalSeconds: Math.round(KNITTING_TARGET_SECONDS * 0.48), santaHatUnlocked: false, wearSantaHat: false, santaHatBubbleDismissed: false };
    }
    const qScarf = params.get('scarf');
    if (qScarf === '1') {
      knittingState = {
        ...knittingState,
        totalSeconds: Math.max(knittingState.totalSeconds, KNITTING_TARGET_SECONDS),
        santaHatUnlocked: true,
        scarfSeconds: KNITTING_SCARF_TARGET_SECONDS,
        christmasScarfUnlocked: true,
        wearChristmasScarf: true,
        christmasScarfBubbleDismissed: true,
      };
    } else if (qScarf === 'unlocked') {
      knittingState = {
        ...knittingState,
        totalSeconds: Math.max(knittingState.totalSeconds, KNITTING_TARGET_SECONDS),
        santaHatUnlocked: true,
        scarfSeconds: KNITTING_SCARF_TARGET_SECONDS,
        christmasScarfUnlocked: true,
        wearChristmasScarf: false,
        christmasScarfBubbleDismissed: true,
      };
    }
    const qIng = params.get('ing');
    if (qIng) {
      const [c, s, l] = qIng.split(',').map((v) => Math.max(0, Math.floor(Number(v) || 0)));
      fishingState.treatBag = { chicken: c ?? 0, salmon: s ?? 0, lobster: l ?? 0 };
      fishingState.dexCounts.drumstick = Math.max(fishingState.dexCounts.drumstick, c ?? 0);
      fishingState.dexCounts.salmon = Math.max(fishingState.dexCounts.salmon, s ?? 0);
      fishingState.dexCounts.lobster = Math.max(fishingState.dexCounts.lobster, l ?? 0);
    }
    const qBag = params.get('bag');
    if (qBag) {
      const [c, s, l] = qBag.split(',').map((v) => Math.max(0, Math.floor(Number(v) || 0)));
      fishingState.treatBag = { chicken: c ?? 0, salmon: s ?? 0, lobster: l ?? 0 };
    }
    // Populate built-in characters (+ optional ?custom=N for multi-skin layout verification outside Tauri)
    catList = [
      ...DEFAULT_BUILTIN_CATS.slice(0, 2),
      { ...DEFAULT_BUILTIN_CATS[0], id: 'orange-tabby', name: '大橘猫', emoji: '🍊', furColor: '#e89844', accentColor: '#ff9f43', builtin: true },
      { ...DEFAULT_BUILTIN_CATS[0], id: 'calico', name: '三花猫', emoji: '🌸', furColor: '#fbf7f0', accentColor: '#ff7eb3', builtin: true },
      { ...DEFAULT_BUILTIN_CATS[0], id: 'tuxedo', name: '奶牛猫', emoji: '🐄', furColor: '#1a1b1f', accentColor: '#d0d7de', builtin: true },
      { ...DEFAULT_BUILTIN_CATS[0], id: 'siamese', name: '暹罗猫', emoji: '☕', furColor: '#eee5d8', accentColor: '#c9a679', builtin: true },
      ...DEFAULT_BUILTIN_CATS.slice(2),
    ];
    const customN = Math.max(0, Math.min(24, Number(params.get('custom') || '0') || 0));
    for (let i = 1; i <= customN; i++) {
      catList.push({
        ...DEFAULT_BUILTIN_CATS[0],
        id: `custom-pet-${i}`,
        name: `定制萌宠 ${i}`,
        emoji: i % 2 === 0 ? '🦊' : '🐯',
        furColor: i % 3 === 0 ? '#7ec8e3' : i % 3 === 1 ? '#f4a261' : '#e76f51',
        accentColor: '#c8f538',
        builtin: false,
      });
    }
  }
  inTauriMode = inTauri;
  initInlineWardrobe({
    isTauri: () => inTauriMode,
    getCatBreed: () => settings.catBreed || 'black',
    getRenderMode: () => (settings.renderMode === '2d' ? '2d' : '3d'),
    onAppliedSkin: (nextSettings, nextWardrobe) => {
      if (nextSettings && typeof nextSettings === 'object') {
        settings = nextSettings as AppSettings;
      }
      setInlineWardrobeState(nextWardrobe);
      syncUI();
    },
    onRefreshRequested: async () => {
      if (!inTauriMode) return;
      try {
        const [latestSettings, latestCats, latestWardrobe] = await Promise.all([
          invoke<AppSettings>('get_settings'),
          invoke<CatSkinConfig[]>('get_cats'),
          invoke<WardrobeState | null>('get_wardrobe_state').catch(() => null),
        ]);
        settings = latestSettings;
        if (Array.isArray(latestCats) && latestCats.length > 0) {
          catList = latestCats.filter(
            (c) =>
              c.builtin === false ||
              (c.id !== 'silver-shaded' && c.id !== 'maodie' && c.id !== 'banana-cat' && c.id !== 'doge'),
          );
        }
        if (latestWardrobe) setInlineWardrobeState(latestWardrobe);
        syncUI();
      } catch {}
    },
    onRevealImportedSkins: (opts) => {
      const wasBreedCollapsed = breedCollapsed;
      if (breedCollapsed) {
        breedCollapsed = false;
        saveBreedCollapsed(false);
      }
      if (opts?.pinnedFirst) {
        if (builtinBreedsCollapsed) {
          builtinBreedsCollapsed = false;
          saveBuiltinBreedsCollapsed(false);
        }
        shouldScrollActiveBreed = true;
      } else if (wasBreedCollapsed) {
        // When importing from a fully collapsed Appearance view, keep built-in roles folded so Imported Skins opens directly into view
        builtinBreedsCollapsed = true;
        saveBuiltinBreedsCollapsed(true);
      }
    },
  });
  if (loadedWardrobeState) {
    setInlineWardrobeState(loadedWardrobeState);
  }
  initInlineSkills({
    isTauri: () => inTauriMode,
    onSwitchToInteractTab: () => {
      userTabClickEpoch += 1;
      switchTab('interact');
    },
    onCheckAppUpdate: () => {
      void triggerManualUpdateCheck();
    },
    isNonCatBreed: () =>
      settings.catBreed === 'dafeiyu' || isOpenCharacterSkinId(settings.catBreed),
    isPianoUnsupportedBreed: () => isOpenCharacterSkinId(settings.catBreed),
    isCafeActive: () => cafeActive,
    getCafeTodayCups: () => cafeTodayCups,
    onToggleCafeDesktop: () => {
      if (settings.catBreed === 'dafeiyu' || isOpenCharacterSkinId(settings.catBreed)) return;
      void sendFishingCommand({ action: cafeActive ? 'cafe-stop' : 'cafe-start' });
    },
    onStopCafeDesktop: () => {
      if (cafeActive) {
        void sendFishingCommand({ action: 'cafe-stop' });
      }
    },
    isPianoActive: () => pianoActive,
    getPianoPieceTitle: () => pianoPieceTitle,
    onTogglePianoDesktop: () => {
      if (isOpenCharacterSkinId(settings.catBreed)) return;
      void sendFishingCommand({ action: pianoActive ? 'piano-stop' : 'piano-start' });
    },
    onStopPianoDesktop: () => {
      if (pianoActive) {
        void sendFishingCommand({ action: 'piano-stop' });
      }
    },
  });
  await setActiveLocaleAsync(settings.language, resolvedBackendLocale);
  document.documentElement.dir = localeDirection(getActiveLocale());
  onLocaleLoaded(() => {
    syncUI();
    renderFooterUpdateState();
  });
  syncUI();
  renderFooterUpdateState();
  switchTab(activeTab);
  resolveInitReady();

  if (btnBreedCollapseEl) {
    btnBreedCollapseEl.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.detail > 0) btnBreedCollapseEl.blur();
      breedCollapsed = !breedCollapsed;
      saveBreedCollapsed(breedCollapsed);
      if (!breedCollapsed) {
        shouldScrollActiveBreed = true;
      }
      renderBreedPills();
    });
  }

  if (btnBuiltinBreedsCollapseEl) {
    btnBuiltinBreedsCollapseEl.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.detail > 0) btnBuiltinBreedsCollapseEl.blur();
      builtinBreedsCollapsed = !builtinBreedsCollapsed;
      saveBuiltinBreedsCollapsed(builtinBreedsCollapsed);
      if (!builtinBreedsCollapsed) {
        shouldScrollActiveBreed = true;
      }
      renderBreedPills();
    });
  }

  if (inTauri) {
    const [isWin7, hkStatus, hudHkStatus] = await Promise.all([
      invoke<boolean>('is_win7_ulw_mode').catch(() => false),
      invoke<string>('get_pause_hotkey_status').catch(() => 'active'),
      invoke<string>('get_hud_hotkey_status').catch(() => 'active'),
    ]);
    if (hkStatus === 'conflict' || hkStatus === 'disabled' || hkStatus === 'active') {
      pauseHotkeyStatus = hkStatus;
    }
    if (hudHkStatus === 'conflict' || hudHkStatus === 'disabled' || hudHkStatus === 'active') {
      hudHotkeyStatus = hudHkStatus;
    }
    if (isWin7) {
      document.documentElement.classList.add('win7-ulw-mode');
    }
    syncUI();
    if (isMacPlatform()) {
      await listen<boolean>('kuro-trackpad-unavailable', (ev) => {
        padUnavailable = ev.payload;
        syncUI();
      });
      padUnavailable = await invoke<boolean>('trackpad_unavailable').catch(() => false);
      syncUI();
    }
  }

  document.getElementById('btn-close-menu')?.addEventListener('click', () => closeMenu());

  if (btnPauseHotkeyEl) {
    btnPauseHotkeyEl.addEventListener('click', (e) => {
      e.stopPropagation();
      recordingHudHotkey = false;
      recordingPauseHotkey = !recordingPauseHotkey;
      renderPauseHotkeyUI();
      renderHudHotkeyUI();
    });
  }

  if (btnPauseHotkeyClearEl) {
    btnPauseHotkeyClearEl.addEventListener('click', (e) => {
      e.stopPropagation();
      recordingPauseHotkey = false;
      pauseHotkeyStatus = 'disabled';
      void applySettingsPatch({ pauseHotkey: '' });
      renderPauseHotkeyUI();
    });
  }

  if (btnHudHotkeyEl) {
    btnHudHotkeyEl.addEventListener('click', (e) => {
      e.stopPropagation();
      recordingPauseHotkey = false;
      recordingHudHotkey = !recordingHudHotkey;
      renderPauseHotkeyUI();
      renderHudHotkeyUI();
    });
  }

  if (btnHudHotkeyClearEl) {
    btnHudHotkeyClearEl.addEventListener('click', (e) => {
      e.stopPropagation();
      recordingHudHotkey = false;
      hudHotkeyStatus = 'disabled';
      void applySettingsPatch({ hudHotkey: '' });
      renderHudHotkeyUI();
    });
  }

  window.addEventListener('blur', () => {
    if (recordingPauseHotkey) {
      recordingPauseHotkey = false;
      renderPauseHotkeyUI();
    }
    if (recordingHudHotkey) {
      recordingHudHotkey = false;
      renderHudHotkeyUI();
    }
  });

  // Disable the browser's default right-click menu on the menu page (#237),
  // while keeping native copy/paste context menus inside text inputs.
  window.addEventListener('contextmenu', (e) => {
    const target = e.target as HTMLElement | null;
    if (
      target?.closest(
        'input[type="text"], input[type="search"], input[type="url"], input:not([type]), textarea, [contenteditable="true"]',
      )
    ) {
      return;
    }
    e.preventDefault();
  });

  window.addEventListener('click', (e) => {
    if (
      recordingPauseHotkey &&
      e.target instanceof Node &&
      !btnPauseHotkeyEl?.contains(e.target) &&
      !btnPauseHotkeyClearEl?.contains(e.target)
    ) {
      recordingPauseHotkey = false;
      renderPauseHotkeyUI();
    }
    if (
      recordingHudHotkey &&
      e.target instanceof Node &&
      !btnHudHotkeyEl?.contains(e.target) &&
      !btnHudHotkeyClearEl?.contains(e.target)
    ) {
      recordingHudHotkey = false;
      renderHudHotkeyUI();
    }
  });

  // Cross-platform browser accelerator blocker (macOS WKWebView & Linux WebKitGTK lack Windows SetAreBrowserAcceleratorKeysEnabled)
  window.addEventListener(
    'keydown',
    (e) => {
      if (recordingPauseHotkey || recordingHudHotkey) return;
      const k = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      const isReload = e.key === 'F5' || (mod && k === 'r');
      const isBrowserChrome = mod && (k === 'p' || k === 'f' || k === 'g' || k === '+' || k === '-' || k === '=' || k === '0');
      const isHistoryNav = e.altKey && !mod && (e.key === 'ArrowLeft' || e.key === 'ArrowRight');
      if (isReload || isBrowserChrome || isHistoryNav) {
        e.preventDefault();
      }
    },
    true,
  );

  window.addEventListener('keydown', (e) => {
    if (recordingPauseHotkey) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        recordingPauseHotkey = false;
        renderPauseHotkeyUI();
        return;
      }
      if ((e.key === 'Backspace' || e.key === 'Delete') && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
        recordingPauseHotkey = false;
        pauseHotkeyStatus = 'disabled';
        void applySettingsPatch({ pauseHotkey: '' });
        renderPauseHotkeyUI();
        return;
      }
      const combo = normalizeKeyboardEventToPauseHotkey(e);
      if (combo) {
        recordingPauseHotkey = false;
        void applySettingsPatch({ pauseHotkey: combo });
        renderPauseHotkeyUI();
      }
      return;
    }
    if (recordingHudHotkey) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        recordingHudHotkey = false;
        renderHudHotkeyUI();
        return;
      }
      if ((e.key === 'Backspace' || e.key === 'Delete') && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
        recordingHudHotkey = false;
        hudHotkeyStatus = 'disabled';
        void applySettingsPatch({ hudHotkey: '' });
        renderHudHotkeyUI();
        return;
      }
      const combo = normalizeKeyboardEventToPauseHotkey(e);
      if (combo) {
        recordingHudHotkey = false;
        void applySettingsPatch({ hudHotkey: combo });
        renderHudHotkeyUI();
      }
      return;
    }
    const worryInputEl = document.getElementById('companion-worry-input');
    if (
      e.key === 'Escape' &&
      !e.isComposing &&
      !nameTagComposing &&
      document.activeElement !== nameTagInputEl &&
      document.activeElement !== worryInputEl &&
      !isInlineTextInputFocused() &&
      !isSkillTextInputFocused()
    ) {
      closeMenu();
    }
  });

  // Companion v1 Worry Paper Ball: text is wiped immediately in memory and NEVER persisted or sent via IPC.
  const companionWorryInputEl = document.getElementById(
    'companion-worry-input',
  ) as HTMLInputElement | null;
  const companionWorrySendBtn = document.getElementById(
    'btn-companion-worry-send',
  ) as HTMLButtonElement | null;
  const companionWorryDrawerEl = document.getElementById('companion-worry-drawer');
  const companionWorryToggleBtn = document.getElementById('btn-companion-worry-toggle');
  const submitCompanionWorry = (): void => {
    if (companionWorryInputEl) {
      companionWorryInputEl.value = '';
    }
    companionWorryDrawerEl?.classList.add('hidden');
    companionWorryToggleBtn?.setAttribute('aria-expanded', 'false');
    void invoke('trigger_worry_toss_from_menu').catch(() => {});
  };
  companionWorrySendBtn?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    submitCompanionWorry();
  });
  companionWorryInputEl?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && !ev.isComposing) {
      ev.preventDefault();
      submitCompanionWorry();
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      companionWorryInputEl.value = '';
      companionWorryDrawerEl?.classList.add('hidden');
      companionWorryToggleBtn?.setAttribute('aria-expanded', 'false');
    }
  });

  if (scaleSliderEl) {
    scaleSliderEl.addEventListener('pointerdown', () => {
      sliderDragging = true;
    });
    scaleSliderEl.addEventListener('input', () => {
      sliderDragging = true;
      const nextScale = Math.max(0.2, Math.min(2.0, Number(scaleSliderEl.value) / 100));
      updateScaleSliderVisual(nextScale);
      void invoke('preview_scale', { scale: nextScale }).catch(() => {});
    });
    const commitSliderScale = () => {
      sliderDragging = false;
      const nextScale = Math.max(0.2, Math.min(2.0, Number(scaleSliderEl.value) / 100));
      void applySettingsPatch({ scale: nextScale });
    };
    scaleSliderEl.addEventListener('change', commitSliderScale);
    scaleSliderEl.addEventListener('pointerup', () => {
      sliderDragging = false;
    });
  }

  if (scaleValueEl) {
    scaleValueEl.addEventListener('click', (e) => {
      e.stopPropagation();
      sliderDragging = false;
      updateScaleSliderVisual(1.0);
      void applySettingsPatch({ scale: 1.0 });
    });
  }

  if (opacitySliderEl) {
    opacitySliderEl.addEventListener('pointerdown', () => {
      opacitySliderDragging = true;
    });
    opacitySliderEl.addEventListener('input', () => {
      opacitySliderDragging = true;
      const nextOpacity = Math.max(0.2, Math.min(1.0, Number(opacitySliderEl.value) / 100));
      updateOpacitySliderVisual(nextOpacity);
      void invoke('preview_opacity', { opacity: nextOpacity }).catch(() => {});
    });
    const commitSliderOpacity = () => {
      opacitySliderDragging = false;
      const nextOpacity = Math.max(0.2, Math.min(1.0, Number(opacitySliderEl.value) / 100));
      void applySettingsPatch({ opacity: nextOpacity });
    };
    opacitySliderEl.addEventListener('change', commitSliderOpacity);
    opacitySliderEl.addEventListener('pointerup', () => {
      opacitySliderDragging = false;
    });
  }

  if (opacityValueEl) {
    opacityValueEl.addEventListener('click', (e) => {
      e.stopPropagation();
      opacitySliderDragging = false;
      updateOpacitySliderVisual(1.0);
      void invoke('preview_opacity', { opacity: 1.0 }).catch(() => {});
      void applySettingsPatch({ opacity: 1.0 });
    });
  }

  if (volumeSliderEl) {
    volumeSliderEl.addEventListener('pointerdown', () => {
      volumeSliderDragging = true;
    });
    volumeSliderEl.addEventListener('input', () => {
      volumeSliderDragging = true;
      const nextVol = Math.max(0, Math.min(1, Number(volumeSliderEl.value) / 100));
      const nextMuted = nextVol <= 0.001;
      updateVolumeSliderVisual(nextVol, nextMuted);
      void invoke('preview_sound_volume', { volume: nextVol, muted: nextMuted }).catch(() => {});
    });
    const commitSliderVolume = () => {
      volumeSliderDragging = false;
      const nextVol = Math.max(0, Math.min(1, Number(volumeSliderEl.value) / 100));
      const nextMuted = nextVol <= 0.001;
      void applySettingsPatch({ soundVolume: nextVol, soundMuted: nextMuted });
    };
    volumeSliderEl.addEventListener('change', commitSliderVolume);
    volumeSliderEl.addEventListener('pointerup', () => {
      volumeSliderDragging = false;
    });
  }

  if (volumeValueEl) {
    volumeValueEl.addEventListener('click', (e) => {
      e.stopPropagation();
      volumeSliderDragging = false;
      const curVol = normalizeVolume(settings.soundVolume);
      const currentlyMuted = Boolean(settings.soundMuted) || curVol <= 0.001;
      const nextVol = currentlyMuted ? (curVol <= 0.001 ? 1.0 : curVol) : 1.0;
      updateVolumeSliderVisual(nextVol, false);
      void invoke('preview_sound_volume', { volume: nextVol, muted: false }).catch(() => {});
      void applySettingsPatch({ soundVolume: nextVol, soundMuted: false });
    });
  }

  if (!inTauri) return;

  await listen<AppSettings>('kuro-settings', (ev) => {
    const prevWinDisplayId = settings.windowsDisplayId ?? null;
    const prevMacDisplayId = settings.displayId ?? null;
    settings = ev.payload;
    const nextWinDisplayId = settings.windowsDisplayId ?? null;
    const nextMacDisplayId = settings.displayId ?? null;
    syncUI();
    if (
      prevWinDisplayId !== nextWinDisplayId ||
      prevMacDisplayId !== nextMacDisplayId
    ) {
      void invoke<DisplaySelectorState>('get_display_selector_state')
        .then((next) => {
          displaySelectorState = next;
          syncDisplaySelectorUI();
        })
        .catch(() => {});
    }
  });

  await listen<boolean>('kuro-pet-visibility', (ev) => {
    petRuntimeStatus = { ...petRuntimeStatus, visible: Boolean(ev.payload) };
    syncPetRuntimeUI();
  });

  await listen<boolean>('kuro-pause-guard', (ev) => {
    const paused = Boolean(ev.payload);
    petRuntimeStatus = {
      ...petRuntimeStatus,
      pausedGuard: paused,
      visible: paused ? false : petRuntimeStatus.visible,
    };
    syncPetRuntimeUI();
  });

  await listen<string>('kuro-pause-hotkey-status', (ev) => {
    const st = ev.payload;
    if (st === 'active' || st === 'conflict' || st === 'disabled') {
      pauseHotkeyStatus = st;
      renderPauseHotkeyUI();
    }
  });

  await listen<string>('kuro-hud-hotkey-status', (ev) => {
    const st = ev.payload;
    if (st === 'active' || st === 'conflict' || st === 'disabled') {
      hudHotkeyStatus = st;
      renderHudHotkeyUI();
    }
  });

  await listen<WardrobeState>('kuro-wardrobe', (ev) => {
    if (ev.payload) {
      setInlineWardrobeState(ev.payload);
      renderBreedPills();
    }
  });

  await listen<FishingSnapshot>('kuro-fishing-state', (ev) => {
    applyFishingSnapshot(ev.payload);
    syncFishingUI();
  });

  await listen<{ enabled?: boolean }>('kuro-aquarium-state', (ev) => {
    if (typeof ev.payload?.enabled === 'boolean') {
      aquariumEnabled = ev.payload.enabled;
      syncFishingUI();
    }
  });

  void invoke<{ enabled?: boolean } | null>('aquarium_get_state')
    .then((st) => {
      if (st && typeof st.enabled === 'boolean') {
        aquariumEnabled = st.enabled;
        syncFishingUI();
      }
    })
    .catch(() => {});

  await listen<{ active?: boolean; todayCups?: number }>('kuro-cafe-state', (ev) => {
    cafeActive = Boolean(ev.payload?.active);
    if (typeof ev.payload?.todayCups === 'number') {
      cafeTodayCups = ev.payload.todayCups;
    }
    syncFishingUI();
    notifyInlineSkillsCafeState();
  });

  await listen<{ active?: boolean; pieceTitle?: string }>('kuro-piano-state', (ev) => {
    pianoActive = Boolean(ev.payload?.active);
    if (typeof ev.payload?.pieceTitle === 'string') {
      pianoPieceTitle = ev.payload.pieceTitle;
    }
    syncFishingUI();
    notifyInlineSkillsPianoState();
  });

  await listen<CatSkinConfig[]>('kuro-cats', (ev) => {
    if (Array.isArray(ev.payload) && ev.payload.length > 0) {
      catList = ev.payload.filter(
        (c) =>
          c.builtin === false ||
          (c.id !== 'silver-shaded' && c.id !== 'maodie' && c.id !== 'banana-cat' && c.id !== 'doge'),
      );
      syncUI();
    }
  });

  await listen<UpdateProgressEvent>('kuro-update-status', (ev) => {
    if (ev.payload.info) {
      cachedUpdateInfo = ev.payload.info;
    }
    if (ev.payload.stage === 'available' && cachedUpdateInfo?.hasUpdate) {
      updateBusy = false;
      renderFooterUpdateState();
    } else if (
      ev.payload.stage === 'downloading' ||
      ev.payload.stage === 'verifying' ||
      ev.payload.stage === 'installing'
    ) {
      updateBusy = true;
      renderFooterUpdateState(t('menu.checking_short'), true);
    } else if (ev.payload.stage === 'up_to_date' || ev.payload.stage === 'error') {
      updateBusy = false;
      renderFooterUpdateState();
    }
  });

  await listen('kuro-menu-opened', async () => {
    const openEpoch = userTabClickEpoch;
    try {
      const [
        latestSettings,
        latestCats,
        latestWardrobe,
        cachedUpd,
        resolvedLoc,
        hkStatus,
        hudHkStatus,
        latestRuntime,
        latestDisplays,
        latestFishing,
      ] = await Promise.all([
        invoke<AppSettings>('get_settings'),
        invoke<CatSkinConfig[]>('get_cats'),
        invoke<WardrobeState | null>('get_wardrobe_state').catch(() => null),
        invoke<UpdateInfo | null>('get_cached_update_info').catch(() => null),
        invoke<string>('get_resolved_locale').catch(() => ''),
        invoke<string>('get_pause_hotkey_status').catch(() => 'active'),
        invoke<string>('get_hud_hotkey_status').catch(() => 'active'),
        invoke<PetRuntimeStatus>('get_pet_runtime_status').catch(() => petRuntimeStatus),
        invoke<DisplaySelectorState>('get_display_selector_state').catch(
          () => displaySelectorState,
        ),
        invoke<FishingSnapshot | null>('get_fishing_state').catch(() => null),
      ]);
      settings = latestSettings;
      knittingState = loadKnittingPersisted();
      if (latestWardrobe) {
        setInlineWardrobeState(latestWardrobe);
      }
      petRuntimeStatus = latestRuntime;
      displaySelectorState = latestDisplays;
      if (latestFishing) {
        applyFishingSnapshot(latestFishing);
      }
      // Preserve user's last active tab when reopening the menu (never force back to Appearance).
      if (userTabClickEpoch === openEpoch) {
        switchTab(shouldStayOnInteractTab() ? 'interact' : activeTab, false);
      }
      recordingPauseHotkey = false;
      recordingHudHotkey = false;
      nameTagComposing = false;
      if (nameTagDebounceTimer !== null) {
        window.clearTimeout(nameTagDebounceTimer);
        nameTagDebounceTimer = null;
      }
      if (hkStatus === 'active' || hkStatus === 'conflict' || hkStatus === 'disabled') {
        pauseHotkeyStatus = hkStatus;
      }
      if (hudHkStatus === 'active' || hudHkStatus === 'conflict' || hudHkStatus === 'disabled') {
        hudHotkeyStatus = hudHkStatus;
      }
      if (Array.isArray(latestCats) && latestCats.length > 0) {
        catList = latestCats.filter(
          (c) =>
            c.builtin === false ||
            (c.id !== 'silver-shaded' && c.id !== 'maodie' && c.id !== 'banana-cat' && c.id !== 'doge'),
        );
      }
      if (cachedUpd) {
        cachedUpdateInfo = cachedUpd;
      }
      if (resolvedLoc) {
        resolvedBackendLocale = resolvedLoc;
      }
      syncUI();
      renderFooterUpdateState();
      if (tabBodyEl) tabBodyEl.scrollTop = 0;
    } catch {}
  });
}

void bootstrap();
