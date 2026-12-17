import { copyTextToClipboard as copyPlainTextToClipboard } from '../clipboardText';
import { getActiveLocale, onLocaleChange } from '../i18n';
import {
  getLocalizedPieceComposer,
  getLocalizedPieceTitle,
  getPieceSearchHaystack,
  setPianoRuntimeLocale,
} from './pianoPieceI18n';
import { getLocalizedCategoryLabel, pt } from './pianoUiI18n';
import {
  PIANO_PANEL_CLOSED_EVENT,
  PIANO_PANEL_CMD_EVENT,
  PIANO_PANEL_READY_EVENT,
  PIANO_PANEL_STATE_EVENT,
  type PianoPanelCommand,
  type PianoPanelStatePayload,
} from './pianoMenuTypes';
import {
  ClassicalPianoPerformance,
  PIANO_KEYS,
  PIANO_KEY_BY_CODE,
  PIANO_WHITE_COUNT,
  getBuiltinPieceCatalog,
  type BuiltinPieceEntry,
  type ClassicalPieceId,
  type PianoAttireId,
  type PianoFinishId,
  type PianoPlayMode,
  type PianoStageSnapshot,
} from './pianoAudio';
import {
  getAgentAutoteachPrompt,
  getAiComposerPrompt,
  parseKcScoreJson,
  parseStandardMidiFile,
  type ImportedPianoPiece,
} from './pianoImport';
import {
  PianoRhythmEngine,
  getDifficultyLabel,
  getKeymapLabel,
  type PianoRhythmSnapshot,
  type RhythmClipMode,
  type RhythmDifficulty,
  type RhythmLaneCount,
} from './pianoRhythm';
import {
  copyPianoResultPoster,
  renderPianoResultPosterDataUrl,
  savePianoResultPosterToDesktop,
} from './pianoResultPoster';
import {
  PIANO_HISTORY_CHANGED_EVENT,
  addPianoHistory,
  clearPianoHistory,
  deletePianoHistory,
  formatHistoryTime,
  historyRecordToSnapshot,
  isPianoHistoryAvailable,
  listPianoHistory,
  type PianoHistoryRecord,
} from './pianoHistory';
import type { PianoCameraPresetId } from './pianoStage3d';

export interface StoredMcpPianoScore {
  id: string;
  title: string;
  composer: string;
  kind: 'json' | 'midi' | string;
  payload: string;
  createdAt: number;
  source?: string;
}

export interface DesktopPianoStageLike {
  start(): void;
  stop(handoffToExclusive?: boolean): void;
  dispose(): void;
  captureFrameDataUrl(): string | null;
  setDragWindowHandler?(fn: (() => void) | null): void;
  setFreeOrbitMode?(enabled: boolean): void;
  isFreeOrbitMode?(): boolean;
  setCameraPreset?(preset: PianoCameraPresetId, instant?: boolean): void;
  getCameraPreset?(): string;
  setPerformerMode?(mode: 'cat' | 'naiwa'): void;
}

export interface DesktopPianoStageTarget {
  kind: '3d' | '2d';
  canvas: HTMLCanvasElement;
  createStage(perf: ClassicalPianoPerformance): DesktopPianoStageLike;
}

export interface DesktopPianoSnapshot {
  active: boolean;
  stageKind: '3d' | '2d';
  pieceKey: string;
  pieceTitle: string;
  mode: PianoPlayMode;
  attire: PianoAttireId;
  autoPlaying: boolean;
  notesPlayed: number;
  progress: number;
}

export interface DesktopPianoCallbacks {
  onExitRequested(): void;
  onDragWindowRequested?(): void;
  isSoundMuted(): boolean;
  getSoundVolume(): number;
  isPrivacyActive(): boolean;
  getCurrentBreedId(): string;
  getCurrentBreedLabel?(): string;
  onSnapshotChange?(snap: DesktopPianoSnapshot): void;
  onRhythmSnapshot?(snap: PianoRhythmSnapshot | null): void;
  onEnterRhythmRequested?(): boolean;
  onStageKindSwitchRequested?(nextKind: '3d' | '2d'): void;
  onLayoutChange?(): void;
}

type PlayOrderMode = 'shuffle' | 'list' | 'single';
type CatalogCategoryFilter = 'all' | BuiltinPieceEntry['category'] | 'custom';

interface PersistedPianoPrefs {
  pieceKey?: string;
  mode?: PianoPlayMode;
  modeV2?: PianoPlayMode;
  modeV3?: PianoPlayMode;
  playOrder?: PlayOrderMode;
  camera?: PianoCameraPresetId;
  attire?: PianoAttireId;
  finish?: PianoFinishId;
  pianoVol?: number;
  rhythmClip?: RhythmClipMode;
}

const PREFS_STORAGE_KEY = 'kurocat_desktop_piano_prefs_v1';
const CUSTOM_PIECES_STORAGE_KEY = 'kurocat_desktop_piano_custom_v1';
const RHYTHM_TIP_DISMISSED_KEY = 'kurocat_piano_rhythm_tip_dismissed_v1';

// Crisp custom arcade-joystick + star-sparkle SVG for the Rhythm Mode pill (replaces dark 🎮 emoji)
const RHYTHM_BUTTON_ICON_SVG =
  '<svg class="kc-piano-rhythm-ico" viewBox="0 0 16 16" width="13" height="13" fill="none" aria-hidden="true">' +
  '<path class="kc-piano-rhythm-ico-spark" d="M13 1.1L13.62 2.78L15.3 3.4L13.62 4.02L13 5.7L12.38 4.02L10.7 3.4L12.38 2.78Z"/>' +
  '<circle cx="6.7" cy="4.4" r="2.75" fill="currentColor"/>' +
  '<rect x="5.75" y="6.6" width="1.9" height="3.1" rx="0.85" fill="currentColor"/>' +
  '<path d="M2.3 10.2C2.55 9.5 3.15 9.1 3.9 9.1H11.5C12.25 9.1 12.85 9.5 13.1 10.2L14.2 13C14.48 13.72 13.94 14.5 13.16 14.5H2.24C1.46 14.5 0.92 13.72 1.2 13L2.3 10.2Z" fill="currentColor"/>' +
  '<circle class="kc-piano-rhythm-ico-dot" cx="9.8" cy="12.2" r="0.95"/>' +
  '<circle class="kc-piano-rhythm-ico-dot" cx="11.8" cy="11.35" r="0.78"/>' +
  '</svg>';

const CAMERA_BUTTON_ICON_SVG =
  '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<rect x="1.6" y="4.2" width="8.8" height="7.6" rx="1.8"/>' +
  '<path d="M10.4 6.8L14.4 4.8V11.2L10.4 9.2Z"/>' +
  '</svg>';

let devRhythmTipResetApplied = false;

const VK_TO_DOM_CODE: Record<number, string> = {
  32: 'Space',
  37: 'ArrowLeft',
  38: 'ArrowUp',
  39: 'ArrowRight',
  40: 'ArrowDown',
  48: 'Digit0',
  49: 'Digit1',
  50: 'Digit2',
  51: 'Digit3',
  52: 'Digit4',
  53: 'Digit5',
  54: 'Digit6',
  55: 'Digit7',
  56: 'Digit8',
  57: 'Digit9',
  65: 'KeyA',
  66: 'KeyB',
  67: 'KeyC',
  68: 'KeyD',
  69: 'KeyE',
  70: 'KeyF',
  71: 'KeyG',
  72: 'KeyH',
  73: 'KeyI',
  74: 'KeyJ',
  75: 'KeyK',
  76: 'KeyL',
  77: 'KeyM',
  78: 'KeyN',
  79: 'KeyO',
  80: 'KeyP',
  81: 'KeyQ',
  82: 'KeyR',
  83: 'KeyS',
  84: 'KeyT',
  85: 'KeyU',
  86: 'KeyV',
  87: 'KeyW',
  88: 'KeyX',
  89: 'KeyY',
  90: 'KeyZ',
  186: 'Semicolon',
  187: 'Equal',
  188: 'Comma',
  189: 'Minus',
  190: 'Period',
  191: 'Slash',
  219: 'BracketLeft',
  221: 'BracketRight',
  222: 'Quote',
};

function vkToDomCode(vk: number): string {
  return VK_TO_DOM_CODE[vk] ?? `KeyVK${vk}`;
}

function curLocale(): string {
  return setPianoRuntimeLocale(getActiveLocale());
}

function decodeBase64ToArrayBuffer(b64: string): ArrayBuffer {
  const bin = window.atob(b64.replace(/\s+/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes.buffer;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    await copyPlainTextToClipboard(text);
    return true;
  } catch {
    return false;
  }
}

function loadPrefs(): PersistedPianoPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as PersistedPianoPrefs) : {};
  } catch {
    return {};
  }
}

function savePrefs(prefs: PersistedPianoPrefs): void {
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

function loadCustomPieces(): ImportedPianoPiece[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_PIECES_STORAGE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter(
      (item): item is ImportedPianoPiece =>
        Boolean(item && typeof item.customId === 'string' && Array.isArray(item.steps)),
    );
  } catch {
    return [];
  }
}

function saveCustomPieces(list: ImportedPianoPiece[]): void {
  try {
    window.localStorage.setItem(CUSTOM_PIECES_STORAGE_KEY, JSON.stringify(list.slice(0, 12)));
  } catch {
    // ignore storage quota errors
  }
}

function loadRhythmTipDismissed(): boolean {
  try {
    if (
      !devRhythmTipResetApplied &&
      import.meta.env.DEV &&
      window.location.search.includes('resetRhythmTip=1')
    ) {
      devRhythmTipResetApplied = true;
      window.localStorage.removeItem(RHYTHM_TIP_DISMISSED_KEY);
      return false;
    }
    return window.localStorage.getItem(RHYTHM_TIP_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

function saveRhythmTipDismissed(): void {
  try {
    window.localStorage.setItem(RHYTHM_TIP_DISMISSED_KEY, '1');
  } catch {
    // ignore storage quota errors
  }
}

function shortDifficultyChip(diff: RhythmDifficulty, loc: string): string {
  if (diff === 'easy') return pt('diffEasyShort', loc);
  if (diff === 'halfbeat') return pt('diffHalfbeatShort', loc);
  if (diff === 'master') return pt('diffMasterShort', loc);
  return pt('diffNormalShort', loc);
}

function shortKeymapChip(km: ReturnType<PianoRhythmEngine['getKeymap']>): string {
  if (km === 'qwer') return 'QWER';
  if (km === 'wasd') return 'WASD';
  return 'DFJK';
}

function formatDurationMMSS(sec: number): string {
  const s = Math.max(0, Math.round(Number.isFinite(sec) ? sec : 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
}

/**
 * Transparent Desktop 2D / 3D Concert Grand Piano Skill Controller (`cat-piano` / `KCS-CAT-PIANO`).
 * - Works seamlessly in BOTH 3D (all 3D cats & Naiwa) AND pure 2D (all 2D cats & DaFeiYu, zero Three.js!).
 * - Defaults Rhythm Game to 4K Easy Starlight Waterfall (`🌸轻松 · 4K · DFJK`) with a visible 1-click Quick Bar.
 * - Captures live cat-playing-piano snapshots & renders 1080x1440 HD Result Posters saved straight to Desktop.
 */
export class DesktopPianoController {
  private readonly perf: ClassicalPianoPerformance;
  private readonly stage: DesktopPianoStageLike;
  private readonly stageKind: '3d' | '2d';
  private readonly stageCanvas: HTMLCanvasElement;
  private rhythm: PianoRhythmEngine | null = null;
  private rhythmClipModePref: RhythmClipMode = 'highlight';
  private readonly catalog: BuiltinPieceEntry[];
  private customPieces: ImportedPianoPiece[] = [];
  private mcpPieces: ImportedPianoPiece[] = [];
  private prefs: PersistedPianoPrefs;

  private active = false;
  private disposed = false;
  private menuOpen = false;
  private rhythmTipDismissed = false;
  private aiImportOpen = false;
  private aiImportTab: 'ai' | 'file' = 'ai';
  private copiedPromptKind: 'prompt' | 'mcp' | null = null;
  private copiedResetTimer: number | null = null;
  private playOrder: PlayOrderMode = 'shuffle';
  private activeCategory: CatalogCategoryFilter = 'all';
  private searchQuery = '';
  private pasteDraft = '';
  private inlineHistoryOpen = false;
  private inlineHistoryList: PianoHistoryRecord[] = [];
  private inlineHistoryFilter: 'all' | 'song' | 'best' = 'all';
  private inlineHistoryClearConfirm = false;
  private inlineHistoryLoaded = false;
  private pianoLocalVol = 0.85;
  private cameraBeforeRhythm: PianoCameraPresetId = 'recital';
  private modeBeforeRhythm: Exclude<PianoPlayMode, 'rhythm'> = 'listen';
  private latestRhythmSnap: PianoRhythmSnapshot | null = null;
  private sidePanelUnlisteners: Array<() => void> = [];
  private sidePanelWired = false;
  private importHintText = '';
  private importHintIsErr = false;

  // Rhythm performance capture & result card state
  private rhythmPerfShotDataUrl: string | null = null;
  private finishedRhythmSnap: PianoRhythmSnapshot | null = null;
  private cachedResultPosterUrl: string | null = null;
  /** Set when the result card is showing a stored record from 「历史战绩」 instead of a live finish. */
  private resultFromHistory: PianoHistoryRecord | null = null;
  /** Personal-best info for the live result card (filled once the record is saved). */
  private resultBestInfo: { isNewBest: boolean; prevBestScore: number | null } | null = null;
  private resultPosterPreviewOpen = false;
  private rhythmRunTitle = '';
  private rhythmRunPieceKey = '';
  private resultStatusText = '';
  private resultStatusIsErr = false;
  private resultBusy = false;

  // Lightweight dirty-diff caches so 60fps gameplay never spams DOM mutations, localStorage, or Tauri IPC!
  private lastBroadcastStateKey = '';
  private lastToolbarFillPct = -1;
  private lastToolbarStatusTxt = '';
  private lastToolbarModeKey = '';
  private lastToolbarCamKey = '';
  private lastToolbarPlayGlyph = '';
  private lastToolbarRhythmKey = '';
  private lastRhythmTipVisible: boolean | null = null;

  // Toolbar & overlay DOM handles
  private popoverEl: HTMLDivElement | null = null;
  private rhythmQuickBarEl: HTMLDivElement | null = null;
  private freeDeckEl: HTMLDivElement | null = null;
  private freeKeysWrapEl: HTMLDivElement | null = null;
  private freeNoteBadgeEl: HTMLSpanElement | null = null;
  private freeKbToggleEl: HTMLButtonElement | null = null;
  private freeFoldBtnEl: HTMLButtonElement | null = null;
  private freeKeyBtnByMidi = new Map<number, HTMLButtonElement>();
  private freeDeckCollapsed = false;
  private freeKeyboardCapture = true;
  private freePointerMidi: number | null = null;
  private freePointerId: number | null = null;
  private freeActiveCodeToMidi = new Map<string, number>();
  private resultOverlayEl: HTMLDivElement | null = null;
  private statusFillEl: HTMLSpanElement | null = null;
  private statusTextEl: HTMLSpanElement | null = null;
  private statusBtnEl: HTMLButtonElement | null = null;
  private dragBtnEl: HTMLButtonElement | null = null;
  private cameraBtnEl: HTMLButtonElement | null = null;
  private modeToggleBtnEl: HTMLButtonElement | null = null;
  private playPauseBtnEl: HTMLButtonElement | null = null;
  private nextBtnEl: HTMLButtonElement | null = null;
  private exitBtnEl: HTMLButtonElement | null = null;
  private rhythmBtnEl: HTMLButtonElement | null = null;
  private rhythmLabelEl: HTMLSpanElement | null = null;
  private rhythmTipEl: HTMLDivElement | null = null;
  private rhythmTipMainEl: HTMLSpanElement | null = null;
  private rhythmTipCloseEl: HTMLButtonElement | null = null;
  private freeDeckTitleEl: HTMLSpanElement | null = null;
  private fileInputEl: HTMLInputElement | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private unsubLocaleChange: (() => void) | null = null;

  private stagePointerInside = false;
  private barHoverInside = false;
  private barIntroLock = false;
  private barAutoHideTimer: number | null = null;
  private barIntroTimer: number | null = null;
  private appliedBottomLiftY = -1;
  private readonly stageHostEl: HTMLElement | null;

  private readonly onStagePointerEnter = () => {
    this.setStagePointerInside(true);
  };

  private readonly onStagePointerLeave = () => {
    this.setStagePointerInside(false);
  };

  private readonly onTopBarPointerEnter = () => {
    this.barHoverInside = true;
    this.syncToolbarVisibility();
  };

  private readonly onTopBarPointerLeave = () => {
    this.barHoverInside = false;
    this.scheduleToolbarAutoHide(1500);
  };

  private readonly onVisibilityChange = () => {
    if (!this.active || document.visibilityState !== 'hidden') return;
    if (
      this.perf.mode === 'rhythm' &&
      this.rhythm?.isActive() &&
      !this.rhythm.isPaused() &&
      !this.finishedRhythmSnap
    ) {
      this.rhythm.setPaused(true);
      this.syncToolbar();
    }
  };

  private readonly onRhythmCanvasClick = () => {
    if (this.menuOpen) this.setMenuOpen(false);
  };

  constructor(
    stageTarget: DesktopPianoStageTarget,
    private readonly rhythmCanvas: HTMLCanvasElement,
    private readonly topBarEl: HTMLElement,
    private readonly callbacks: DesktopPianoCallbacks,
  ) {
    this.stageKind = stageTarget.kind;
    this.stageCanvas = stageTarget.canvas;
    this.stageHostEl = stageTarget.canvas.parentElement;
    this.catalog = getBuiltinPieceCatalog();
    this.customPieces = loadCustomPieces();
    this.prefs = loadPrefs();
    this.rhythmTipDismissed = loadRhythmTipDismissed();

    this.playOrder =
      this.prefs.playOrder === 'list' || this.prefs.playOrder === 'single'
        ? this.prefs.playOrder
        : 'shuffle';
    this.pianoLocalVol =
      typeof this.prefs.pianoVol === 'number' && Number.isFinite(this.prefs.pianoVol)
        ? Math.max(0.1, Math.min(1.5, this.prefs.pianoVol))
        : 0.85;

    this.perf = new ClassicalPianoPerformance((snap) => this.handlePerfSnapshot(snap));
    this.stage = stageTarget.createStage(this.perf);
    this.stage.setDragWindowHandler?.(() => this.callbacks.onDragWindowRequested?.());

    // Keep rhythmCanvas at 0×0 (0 MB) and lazy-instantiate PianoRhythmEngine ONLY when Rhythm Mode opens!
    this.rhythmClipModePref = this.prefs.rhythmClip === 'full' ? 'full' : 'highlight';
    this.rhythmCanvas.width = 0;
    this.rhythmCanvas.height = 0;

    // Restore persisted stage look & repertoire selection
    const savedCam = this.prefs.camera;
    const initCam: PianoCameraPresetId =
      savedCam === 'front' || savedCam === 'back' || savedCam === 'recital' ? savedCam : 'recital';
    this.cameraBeforeRhythm = initCam;
    if (this.stageKind === '3d') {
      this.stage.setCameraPreset?.(initCam, true);
    }

    if (
      this.prefs.attire === 'white-tie' ||
      this.prefs.attire === 'white-tux' ||
      this.prefs.attire === 'chopin-cravat' ||
      this.prefs.attire === 'none'
    ) {
      this.perf.setAttire(this.prefs.attire);
    }
    if (this.prefs.finish === 'ebony' || this.prefs.finish === 'walnut') {
      this.perf.setFinish(this.prefs.finish);
    }

    // Restore play mode BEFORE selecting the initial piece (selectPieceByKey calls persistPrefs!).
    // Default to peaceful "纯听歌" mode on entry so user typing/work is never interrupted!
    const savedMode = this.prefs.modeV3;
    if (
      savedMode === 'listen' ||
      savedMode === 'seamless' ||
      savedMode === 'duet' ||
      savedMode === 'free'
    ) {
      this.perf.setMode(savedMode);
      this.modeBeforeRhythm = savedMode;
    } else {
      this.perf.setMode('listen');
      this.modeBeforeRhythm = 'listen';
    }

    // Defer initial score-pack dynamic import to start() so entering Piano Mode loads ONLY 1 song pack!
    this.perf.onPieceEnded = () => {
      if (!this.active || this.perf.mode === 'rhythm' || this.perf.mode === 'free') return false;
      if (this.playOrder === 'single') return false;
      this.advanceTrack(1, false);
      return true;
    };

    this.buildToolbar();
    this.ensureSidePanelListeners();
    this.refreshStoredMcpScoresFromBackend();
    this.unsubLocaleChange = onLocaleChange((nextLoc) => {
      setPianoRuntimeLocale(nextLoc);
      if (this.disposed) return;
      this.cachedResultPosterUrl = null;
      this.lastToolbarStatusTxt = '';
      this.lastToolbarModeKey = '';
      this.lastToolbarCamKey = '';
      this.lastToolbarRhythmKey = '';
      this.syncToolbar();
      if (this.perf.mode === 'rhythm' && this.rhythm) {
        this.renderRhythmQuickBar();
      }
      if (this.finishedRhythmSnap) {
        this.renderResultOverlay();
      }
      if (this.menuOpen) {
        this.renderPopover();
      } else if (this.useNativeSidePanel()) {
        this.pushSidePanelState();
      }
      this.callbacks.onSnapshotChange?.(this.getSnapshot());
    });
    this.rhythmCanvas.addEventListener('pointerdown', this.onRhythmCanvasClick);
    this.stageHostEl?.addEventListener('pointerenter', this.onStagePointerEnter);
    this.stageHostEl?.addEventListener('pointerleave', this.onStagePointerLeave);
    this.topBarEl.addEventListener('pointerenter', this.onTopBarPointerEnter);
    this.topBarEl.addEventListener('pointerleave', this.onTopBarPointerLeave);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        if (this.active && this.rhythm?.isActive()) {
          this.syncRhythmTopInset();
          this.applyRhythmCamera();
          this.rhythm.resize();
        }
        if (this.finishedRhythmSnap) {
          this.syncResultCardMetrics();
        }
      });
      this.resizeObserver.observe(this.stageCanvas);
    }
  }

  public isActive(): boolean {
    return this.active;
  }

  public getStageKind(): '3d' | '2d' {
    return this.stageKind;
  }

  public getSnapshot(): DesktopPianoSnapshot {
    const snap = this.perf.getSnapshot();
    const progress =
      snap.mode === 'rhythm' && this.latestRhythmSnap
        ? this.latestRhythmSnap.progress
        : snap.stepCount > 0
          ? Math.min(1, snap.stepIndex / snap.stepCount)
          : 0;
    return {
      active: this.active,
      stageKind: this.stageKind,
      pieceKey: snap.activePieceKey,
      pieceTitle: getLocalizedPieceTitle(snap.activePieceKey, this.perf.piece.title, curLocale()),
      mode: snap.mode,
      attire: this.perf.attire,
      autoPlaying: snap.mode === 'rhythm' ? !Boolean(this.rhythm?.isPaused()) : snap.catAutoPlaying,
      notesPlayed: snap.notesPlayed,
      progress,
    };
  }

  public syncAudioSettings(): void {
    const muted = this.callbacks.isSoundMuted() || this.callbacks.isPrivacyActive();
    const appVol = Math.max(0, Math.min(1, this.callbacks.getSoundVolume()));
    this.perf.synth.setMuted(muted);
    this.perf.synth.setVolume(Math.max(0, Math.min(1.5, appVol * this.pianoLocalVol)));
  }

  public syncPerformerBreed(breedId: string): void {
    this.stage.setPerformerMode?.(breedId === 'naiwa' ? 'naiwa' : 'cat');
    if (this.menuOpen) this.pushSidePanelState();
  }

  public syncLayoutMetrics(): void {
    if (!this.active) return;
    if (this.perf.mode === 'rhythm' && this.rhythm) {
      this.syncRhythmTopInset();
    } else {
      this.refreshBottomEdgeClearance();
    }
    if (this.finishedRhythmSnap) {
      this.syncResultCardMetrics();
    }
  }

  public isResultOverlayOpen(): boolean {
    return Boolean(this.finishedRhythmSnap);
  }

  public getCurrentPlayMode(): PianoPlayMode {
    return this.perf.mode;
  }

  public isMenuOpen(): boolean {
    return this.menuOpen;
  }

  public setMenuOpenPublic(open: boolean): void {
    this.setMenuOpen(open);
  }

  public setPlayModePublic(mode: PianoPlayMode): void {
    this.setPlayMode(mode);
  }

  public advanceTrackPublic(delta: 1 | -1 = 1, userInitiated = true): void {
    this.advanceTrack(delta, userInitiated);
  }

  public selectPiecePublic(key: string, restartAndPlay = true): void {
    this.selectPieceByKey(key, restartAndPlay);
  }

  public getRhythmEngine(): PianoRhythmEngine | null {
    return this.rhythm;
  }

  public getPerformance(): ClassicalPianoPerformance {
    return this.perf;
  }

  public getLastRhythmSnapshot(): PianoRhythmSnapshot | null {
    return this.latestRhythmSnap;
  }

  public syncRhythmLayout(): void {
    if (!this.active) return;
    if (this.rhythm?.isActive()) {
      this.syncRhythmTopInset();
      this.applyRhythmCamera();
      this.rhythm.resize();
    }
    if (this.finishedRhythmSnap) {
      this.syncResultCardMetrics();
    }
  }

  /** Proposal A: Drive hover-reveal & 1.5s auto-hide cleanly from both DOM events and Rust `kuro-cursor`. */
  public setStagePointerInside(inside: boolean): void {
    const next = Boolean(inside);
    if (next === this.stagePointerInside) return;
    this.stagePointerInside = next;
    if (!this.active) return;
    if (next) {
      this.clearBarAutoHideTimer();
      this.refreshBottomEdgeClearance();
      this.syncToolbarVisibility();
    } else {
      this.scheduleToolbarAutoHide(1500);
    }
  }

  /**
   * Proposal A: Keep the floating control pill snug under the piano legs and automatically
   * lift it above the Windows taskbar / screen bottom edge whenever the user parks KuroCat
   * down into the bottom-right corner!
   */
  public refreshBottomEdgeClearance(): void {
    if (!this.active || this.perf.mode === 'rhythm') {
      this.applyBottomLiftY(0);
      return;
    }
    const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
    if (!isTauri) {
      this.applyBottomLiftY(0);
      return;
    }
    void import('@tauri-apps/api/window')
      .then(async ({ currentMonitor, getCurrentWindow }) => {
        if (!this.active || this.perf.mode === 'rhythm') return;
        const win = getCurrentWindow();
        const [pos, size, sf, mon] = await Promise.all([
          win.outerPosition(),
          win.outerSize(),
          win.scaleFactor(),
          currentMonitor(),
        ]);
        if (!this.active || (this.perf.mode as PianoPlayMode) === 'rhythm' || !mon) return;
        const scale = Math.max(0.5, Number(sf) || 1);
        const workBottom = mon.workArea.position.y + mon.workArea.size.height;
        const winBottom = pos.y + size.height;
        const hiddenBelowTaskbarLog = Math.max(0, (winBottom - workBottom) / scale);
        const stageH = Math.max(120, this.stageCanvas.getBoundingClientRect().height || size.height / scale);
        const baseBottomLog = Math.max(16, Math.min(44, stageH * 0.10));
        // Keep at least 12px breathing room above the taskbar; cap lift so it never touches the cat's face
        const desiredBottomLog = hiddenBelowTaskbarLog > 0 ? hiddenBelowTaskbarLog + 12 : baseBottomLog;
        const maxLift = Math.max(24, Math.min(118, Math.round(stageH * 0.28)));
        const extraLift = Math.max(0, Math.min(maxLift, Math.ceil(desiredBottomLog - baseBottomLog)));
        this.applyBottomLiftY(extraLift);
      })
      .catch(() => {});
  }

  private applyBottomLiftY(px: number): void {
    const next = Math.max(0, Math.min(130, Math.round(px)));
    if (next === this.appliedBottomLiftY) return;
    this.appliedBottomLiftY = next;
    if (next > 0) {
      document.documentElement.style.setProperty('--piano-bottom-lift-y', `${next}px`);
    } else {
      document.documentElement.style.removeProperty('--piano-bottom-lift-y');
    }
  }

  private clearBarAutoHideTimer(): void {
    if (this.barAutoHideTimer !== null) {
      window.clearTimeout(this.barAutoHideTimer);
      this.barAutoHideTimer = null;
    }
  }

  private clearBarIntroTimer(): void {
    if (this.barIntroTimer !== null) {
      window.clearTimeout(this.barIntroTimer);
      this.barIntroTimer = null;
    }
    this.barIntroLock = false;
  }

  private shouldForceShowToolbar(): boolean {
    if (!this.active) return false;
    if (this.perf.mode === 'rhythm' || this.perf.mode === 'free') return true;
    if (this.menuOpen || this.barIntroLock || this.stagePointerInside || this.barHoverInside) {
      return true;
    }
    const tipVisible = Boolean(this.rhythmTipEl && !this.rhythmTipEl.classList.contains('hidden'));
    return tipVisible;
  }

  private syncToolbarVisibility(): void {
    if (this.shouldForceShowToolbar()) {
      this.clearBarAutoHideTimer();
      this.topBarEl.classList.remove('kc-piano-bar-autohide');
    } else {
      this.topBarEl.classList.add('kc-piano-bar-autohide');
    }
  }

  private scheduleToolbarAutoHide(delayMs = 1500): void {
    this.clearBarAutoHideTimer();
    if (this.shouldForceShowToolbar()) {
      this.topBarEl.classList.remove('kc-piano-bar-autohide');
      return;
    }
    this.barAutoHideTimer = window.setTimeout(() => {
      this.barAutoHideTimer = null;
      this.syncToolbarVisibility();
    }, delayMs);
  }

  public start(preferredPieceKey?: string): void {
    if (this.disposed) return;
    if (this.active) {
      if (preferredPieceKey) {
        this.perf.synth.unlock();
        this.selectPieceByKey(preferredPieceKey, true);
      }
      return;
    }
    this.active = true;
    this.menuOpen = false;
    this.clearRhythmResult();
    this.syncPerformerBreed(this.callbacks.getCurrentBreedId());
    this.syncAudioSettings();
    this.ensureSidePanelListeners();
    if (this.mcpPieces.length === 0) {
      this.refreshStoredMcpScoresFromBackend();
    }

    // Pick a fresh random piece every time the user enters Piano Hall in shuffle mode,
    // or load the persisted piece once in list/single mode (never loads 2 score packs!).
    if (preferredPieceKey) {
      this.selectPieceByKey(preferredPieceKey, false);
    } else if (this.playOrder === 'shuffle') {
      this.selectPieceByKey(this.pickRandomPieceKey(this.perf.activePieceKey), false);
    } else {
      const targetKey = this.prefs.pieceKey || this.pickRandomPieceKey();
      this.selectPieceByKey(targetKey, false);
    }

    document.documentElement.classList.add('piano-mode-active');
    this.topBarEl.classList.remove('hidden');

    this.perf.synth.unlock();
    this.stage.start();

    if (this.perf.mode === 'rhythm') {
      this.enterRhythmOverlay();
    } else {
      this.rhythmCanvas.classList.add('hidden');
      this.rhythmQuickBarEl?.classList.add('hidden');
      this.perf.startScheduler();
    }

    this.syncToolbar();
    // Proposal A: briefly show controls on entry (3.0s) then gently auto-hide until hovered
    this.clearBarAutoHideTimer();
    this.clearBarIntroTimer();
    this.barIntroLock = true;
    this.topBarEl.classList.remove('kc-piano-bar-autohide');
    this.refreshBottomEdgeClearance();
    this.barIntroTimer = window.setTimeout(() => {
      this.barIntroTimer = null;
      this.barIntroLock = false;
      this.scheduleToolbarAutoHide(1200);
    }, 3000);
    this.callbacks.onSnapshotChange?.(this.getSnapshot());
    this.callbacks.onLayoutChange?.();
  }

  public applyStoredMcpScores(stored: StoredMcpPianoScore[]): void {
    const parsed: ImportedPianoPiece[] = [];
    for (const item of stored || []) {
      if (!item || typeof item.id !== 'string' || typeof item.payload !== 'string') continue;
      try {
        let piece: ImportedPianoPiece;
        if (item.kind === 'midi') {
          const buf = decodeBase64ToArrayBuffer(item.payload);
          piece = parseStandardMidiFile(buf, `${item.title || item.id}.mid`);
        } else {
          piece = parseKcScoreJson(item.payload, item.title || item.id);
        }
        piece.customId = item.id;
        if (item.title?.trim()) piece.title = item.title.trim();
        if (item.composer?.trim()) piece.composer = item.composer.trim();
        parsed.push(piece);
      } catch (err) {
        console.warn('[KuroCat-Piano] skipped malformed MCP score:', item.id, err);
      }
    }
    this.mcpPieces = parsed;
    if (this.menuOpen) {
      this.renderPopover();
    } else if (this.useNativeSidePanel()) {
      this.pushSidePanelState();
    }
  }

  private refreshStoredMcpScoresFromBackend(): void {
    if (!this.useNativeSidePanel() || this.disposed) return;
    void import('@tauri-apps/api/core')
      .then(({ invoke }) => invoke<{ scores?: StoredMcpPianoScore[] }>('piano_list_scores'))
      .then((store) => {
        if (this.disposed || !store || !Array.isArray(store.scores)) return;
        this.applyStoredMcpScores(store.scores);
      })
      .catch(() => {});
  }

  private deleteCustomPieceByKey(key: string): void {
    if (!key) return;
    const mcpMatch = this.mcpPieces.find((m) => m.customId === key);
    const localMatch = this.customPieces.find((c) => c.customId === key);
    const removedTitle = mcpMatch?.title || localMatch?.title || key;
    if (!mcpMatch && !localMatch) return;

    if (mcpMatch) {
      this.mcpPieces = this.mcpPieces.filter((m) => m.customId !== key);
      if (this.useNativeSidePanel()) {
        void import('@tauri-apps/api/core')
          .then(({ invoke }) => invoke('piano_delete_score', { id: key }))
          .catch((err) => {
            console.warn('[KuroCat-Piano] failed to delete MCP score:', key, err);
          });
      }
    }
    if (localMatch) {
      this.customPieces = this.customPieces.filter((c) => c.customId !== key);
      saveCustomPieces(this.customPieces);
    }

    this.importHintText = pt('hintDeleted', curLocale(), { title: removedTitle });
    this.importHintIsErr = false;

    if (this.perf.activePieceKey === key) {
      this.advanceTrack(1, false);
    } else {
      if (this.menuOpen) this.renderPopover();
      else if (this.useNativeSidePanel()) this.pushSidePanelState();
    }
  }

  private ensureAutoPlayingForNewSong(): void {
    this.perf.synth.unlock();
    if (this.perf.mode === 'free') {
      this.perf.setMode('listen');
    }
    if (this.perf.mode !== 'rhythm') {
      this.perf.catAutoPlaying = true;
      if (this.active) {
        this.perf.startScheduler();
      }
    }
  }

  public playPieceKey(key: string): void {
    if (!key) return;
    this.ensureAutoPlayingForNewSong();
    const mcpMatch = this.mcpPieces.find((m) => m.customId === key);
    if (mcpMatch) {
      this.importHintText = pt('hintMcpPushed', curLocale(), { title: mcpMatch.title });
      this.importHintIsErr = false;
      this.activeCategory = 'custom';
    }
    this.selectPieceByKey(key, true);
  }

  public stop(handoffToExclusive = false): void {
    if (!this.active) return;
    this.active = false;
    this.setMenuOpen(false);
    this.releaseAllFreeDeckKeys();
    this.leaveRhythmOverlay(false);

    this.perf.stopScheduler();
    this.perf.synth.allNotesOff(0.06);
    this.stage.stop(handoffToExclusive);

    this.clearBarAutoHideTimer();
    this.clearBarIntroTimer();
    this.stagePointerInside = false;
    this.barHoverInside = false;
    this.applyBottomLiftY(0);
    document.documentElement.classList.remove('piano-mode-active');
    this.rhythmCanvas.classList.add('hidden');
    this.rhythmQuickBarEl?.classList.add('hidden');
    this.freeDeckEl?.classList.add('hidden');
    this.rhythmTipEl?.classList.add('hidden');
    this.topBarEl.classList.remove('kc-piano-bar-autohide');
    this.topBarEl.classList.add('hidden');
    if (!handoffToExclusive) {
      this.callbacks.onSnapshotChange?.(this.getSnapshot());
      this.callbacks.onLayoutChange?.();
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.stop();
    this.disposed = true;
    if (this.copiedResetTimer !== null) {
      window.clearTimeout(this.copiedResetTimer);
      this.copiedResetTimer = null;
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.unsubLocaleChange?.();
    this.unsubLocaleChange = null;
    this.rhythmCanvas.removeEventListener('pointerdown', this.onRhythmCanvasClick);
    this.stageHostEl?.removeEventListener('pointerenter', this.onStagePointerEnter);
    this.stageHostEl?.removeEventListener('pointerleave', this.onStagePointerLeave);
    this.topBarEl.removeEventListener('pointerenter', this.onTopBarPointerEnter);
    this.topBarEl.removeEventListener('pointerleave', this.onTopBarPointerLeave);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    for (const unlisten of this.sidePanelUnlisteners) {
      try {
        unlisten();
      } catch {
        // ignore unlisten errors
      }
    }
    this.sidePanelUnlisteners = [];
    this.sidePanelWired = false;
    this.resultOverlayEl?.remove();
    this.resultOverlayEl = null;
    this.rhythmBtnEl = null;
    this.rhythmLabelEl = null;
    this.rhythmTipEl = null;
    this.rhythmTipMainEl = null;
    this.rhythmTipCloseEl = null;
    this.rhythm?.dispose();
    this.rhythm = null;
    this.rhythmCanvas.width = 0;
    this.rhythmCanvas.height = 0;
    this.perf.dispose();
    this.stage.dispose();
    this.topBarEl.innerHTML = '';
  }

  /**
   * Opens the Rhythm Result Card with a fresh live cat snapshot (called automatically on finish,
   * and callable for verification/preview of the exact poster & card UI).
   */
  public showRhythmResultPreview(override?: Partial<PianoRhythmSnapshot>): void {
    const base: PianoRhythmSnapshot = this.rhythm?.getSnapshot() ?? {
      active: true,
      paused: false,
      finished: true,
      laneCount: 4,
      difficulty: 'easy',
      keymap: 'dfjk',
      clipMode: this.rhythm?.getClipMode() ?? this.rhythmClipModePref,
      isClipped: this.rhythm?.isCurrentChartClipped() ?? true,
      fullDurationSec: this.rhythm?.getFullDurationSec() ?? 200,
      speedMult: 1,
      catAssist: true,
      assistOn: true,
      fullCombo: true,
      pieceTitle: this.perf.piece.title,
      composer: this.perf.piece.composer || '',
      songTime: 60,
      durationSec: 60,
      progress: 1,
      score: 96800,
      combo: 48,
      maxCombo: 48,
      perfect: 42,
      great: 5,
      good: 1,
      miss: 0,
      totalNotes: 48,
      judgedNotes: 48,
      accuracy: 96.8,
      grade: 'S',
    };
    this.capturePerformanceSnapshot();
    this.handleRhythmFinish({ ...base, ...override, finished: true });
  }

  public async buildCurrentResultPosterDataUrl(): Promise<string | null> {
    if (!this.finishedRhythmSnap) return null;
    return await this.ensureResultPosterDataUrl(this.finishedRhythmSnap);
  }

  /**
   * Handles global OS keydown (from Rust hook) or focused browser keydown.
   */
  public onGlobalKeyDown(vk: number, repeat: boolean, domCode?: string, domKey?: string): void {
    if (!this.active || repeat || this.callbacks.isPrivacyActive()) return;
    const code = domCode || vkToDomCode(vk);

    if (vk === 27 || code === 'Escape') {
      if (this.finishedRhythmSnap) {
        this.clearRhythmResult();
        return;
      }
      if (this.menuOpen) {
        this.setMenuOpen(false);
      } else if (this.perf.mode === 'rhythm') {
        this.setPlayMode(this.modeBeforeRhythm);
      } else {
        this.callbacks.onExitRequested();
      }
      return;
    }

    // "纯听歌 / 办公免打扰" mode: cat plays solo peacefully while ALL user typing is ignored!
    if (this.perf.mode === 'listen') {
      return;
    }

    // Ignore typing while user is typing/pasting inside the piano popover search or AI JSON box
    if (
      (document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement) &&
      this.topBarEl.contains(document.activeElement)
    ) {
      return;
    }

    this.perf.synth.unlock();

    if (this.perf.mode === 'rhythm') {
      if (this.finishedRhythmSnap) return;
      if (
        document.activeElement instanceof HTMLButtonElement &&
        this.topBarEl.contains(document.activeElement)
      ) {
        document.activeElement.blur();
      }
      // On a transparent desktop pet overlay, the pet window often does NOT hold OS focus
      // (`WS_EX_NOACTIVATE` / click-away). Always accept global D/F/J/K, QWER, WASD, SDFJKL & Space!
      if (code === 'Space') {
        this.rhythm?.togglePause();
        this.syncToolbar();
        return;
      }
      this.rhythm?.onKeyDown(code);
      return;
    }

    if (this.perf.mode === 'free') {
      const mapped = PIANO_KEY_BY_CODE.get(code);
      if (!mapped) return;
      if (!this.freeKeyboardCapture && !document.hasFocus()) return;
      if (this.freeActiveCodeToMidi.has(code)) return;
      this.perf.synth.unlock();
      this.freeActiveCodeToMidi.set(code, mapped.midi);
      this.perf.triggerKey(mapped.midi, {
        hand: mapped.defaultHand,
        vel: 0.84,
        source: 'player',
      });
      this.setFreeKeyVisualActive(mapped.midi, true);
      this.updateFreeNoteBadge(mapped.keyLabel, mapped.noteName, mapped.solfege);
      return;
    }

    // Seamless ("打字成曲") & Duet ("自动联弹") react to EVERY global keystroke across the OS!
    this.perf.onComputerKeyDown(code, domKey || code);
  }

  public onGlobalKeyUp(vk: number, domCode?: string): void {
    if (!this.active) return;
    const code = domCode || vkToDomCode(vk);
    if (this.perf.mode === 'rhythm') {
      this.rhythm?.onKeyUp(code);
    } else if (this.perf.mode === 'free') {
      const heldMidi = this.freeActiveCodeToMidi.get(code);
      if (heldMidi !== undefined) {
        this.freeActiveCodeToMidi.delete(code);
        this.perf.releaseKey(heldMidi);
        this.setFreeKeyVisualActive(heldMidi, false);
      } else {
        this.perf.onComputerKeyUp(code);
      }
    }
  }

  private persistPrefs(): void {
    this.rhythmClipModePref = this.rhythm?.getClipMode() ?? this.rhythmClipModePref;
    const cam = this.stageKind === '3d' ? this.stage.getCameraPreset?.() : this.cameraBeforeRhythm;
    const saveCam: PianoCameraPresetId =
      cam === 'front' || cam === 'recital' || cam === 'back' ? cam : this.cameraBeforeRhythm;
    const savedNonRhythm =
      this.perf.mode === 'rhythm' ? this.modeBeforeRhythm : this.perf.mode;
    this.prefs = {
      pieceKey: this.perf.activePieceKey,
      mode: savedNonRhythm,
      modeV2: savedNonRhythm,
      modeV3: savedNonRhythm,
      playOrder: this.playOrder,
      camera: saveCam,
      attire: this.perf.attire,
      finish: this.perf.finish,
      pianoVol: this.pianoLocalVol,
      rhythmClip: this.rhythm?.getClipMode() ?? this.rhythmClipModePref,
    };
    savePrefs(this.prefs);
  }

  private dismissRhythmTip(): void {
    if (this.rhythmTipDismissed) {
      this.rhythmTipEl?.classList.add('hidden');
      return;
    }
    this.rhythmTipDismissed = true;
    saveRhythmTipDismissed();
    this.rhythmTipEl?.classList.add('hidden');
    this.scheduleToolbarAutoHide(1500);
    this.callbacks.onLayoutChange?.();
  }

  private syncRhythmTipVisibility(): void {
    if (!this.rhythmTipEl) return;
    const shouldShow =
      !this.rhythmTipDismissed &&
      this.active &&
      this.perf.mode !== 'rhythm' &&
      this.perf.mode !== 'free' &&
      !this.menuOpen;
    if (shouldShow === this.lastRhythmTipVisible) return;
    this.lastRhythmTipVisible = shouldShow;
    this.rhythmTipEl.classList.toggle('hidden', !shouldShow);
  }

  private useNativeSidePanel(): boolean {
    return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
  }

  private ensureSidePanelListeners(): void {
    if (!this.useNativeSidePanel() || this.sidePanelWired) return;
    this.sidePanelWired = true;
    void import('@tauri-apps/api/event')
      .then(async ({ listen }) => {
        if (this.disposed) return;
        const uReady = await listen(PIANO_PANEL_READY_EVENT, () => {
          if (this.active && !this.disposed) {
            this.pushSidePanelState();
          }
        });
        const uCmd = await listen<PianoPanelCommand>(PIANO_PANEL_CMD_EVENT, (ev) => {
          if (this.active && !this.disposed && ev.payload) {
            this.handleSidePanelCommand(ev.payload);
          }
        });
        const uClosed = await listen(PIANO_PANEL_CLOSED_EVENT, () => {
          if (this.disposed) return;
          this.menuOpen = false;
          this.syncRhythmTipVisibility();
        });
        if (this.disposed) {
          uReady();
          uCmd();
          uClosed();
          return;
        }
        this.sidePanelUnlisteners.push(uReady, uCmd, uClosed);
      })
      .catch(() => {
        this.sidePanelWired = false;
      });
  }

  private buildSidePanelStatePayload(): PianoPanelStatePayload {
    const mcpIdSet = new Set(this.mcpPieces.map((m) => m.customId));
    const customPieces = this.getMergedCustomPieces().map((c) => ({
      key: c.customId,
      title: c.title,
      sub: c.composer || 'MIDI',
      isMcp: mcpIdSet.has(c.customId),
    }));
    const curCamRaw = this.stageKind === '3d' ? this.stage.getCameraPreset?.() : this.cameraBeforeRhythm;
    const camera: PianoCameraPresetId =
      curCamRaw === 'front' || curCamRaw === 'back' || curCamRaw === 'recital'
        ? curCamRaw
        : this.cameraBeforeRhythm;
    let rhythm: PianoPanelStatePayload['rhythm'] = null;
    if (this.perf.mode === 'rhythm' && this.rhythm) {
      const rsnap = this.rhythm.getSnapshot();
      rhythm = {
        lanes: this.rhythm.getLaneCount(),
        keymap: this.rhythm.getKeymap(),
        difficulty: this.rhythm.getDifficulty(),
        clipMode: this.rhythm.getClipMode(),
        isClipped: rsnap.isClipped,
        durationSec: rsnap.durationSec,
        fullDurationSec: rsnap.fullDurationSec,
        assistOn: this.rhythm.isCatAssist(),
      };
    }
    return {
      stageKind: this.stageKind,
      breedId: this.callbacks.getCurrentBreedId(),
      locale: getActiveLocale(),
      pieceKey: this.perf.activePieceKey,
      mode: this.perf.mode,
      playOrder: this.playOrder,
      camera,
      freeOrbit: Boolean(this.stage.isFreeOrbitMode?.()),
      attire: this.perf.attire,
      finish: this.perf.finish,
      pianoVol: this.pianoLocalVol,
      rhythm,
      customPieces,
      importHint: this.importHintText,
      importHintIsErr: this.importHintIsErr,
    };
  }

  private pushSidePanelState(): void {
    if (!this.useNativeSidePanel() || this.disposed) return;
    const payload = this.buildSidePanelStatePayload();
    void import('@tauri-apps/api/event')
      .then(({ emit }) => emit(PIANO_PANEL_STATE_EVENT, payload))
      .catch(() => {});
  }

  private handleSidePanelCommand(cmd: PianoPanelCommand): void {
    switch (cmd.type) {
      case 'select-piece':
        this.perf.synth.unlock();
        this.selectPieceByKey(cmd.key, true);
        break;
      case 'open-history':
        void this.openHistoryRecord(cmd.record);
        break;
      case 'set-mode':
        this.perf.synth.unlock();
        this.setPlayMode(cmd.mode);
        break;
      case 'cycle-play-order':
        this.playOrder =
          this.playOrder === 'shuffle' ? 'list' : this.playOrder === 'list' ? 'single' : 'shuffle';
        this.persistPrefs();
        this.pushSidePanelState();
        break;
      case 'rhythm-set-lanes':
        this.clearRhythmResult();
        this.rhythm?.setLaneCount(cmd.lanes);
        this.applyRhythmCamera();
        this.renderRhythmQuickBar();
        this.syncRhythmTopInset();
        this.pushSidePanelState();
        break;
      case 'rhythm-toggle-keymap':
        this.rhythm?.toggleKeymap();
        this.renderRhythmQuickBar();
        this.pushSidePanelState();
        break;
      case 'rhythm-cycle-difficulty':
        this.clearRhythmResult();
        this.rhythm?.cycleDifficulty();
        this.renderRhythmQuickBar();
        this.pushSidePanelState();
        break;
      case 'rhythm-toggle-clip':
        this.clearRhythmResult();
        this.rhythm?.toggleClipMode();
        this.persistPrefs();
        this.renderRhythmQuickBar();
        this.syncToolbar();
        this.pushSidePanelState();
        break;
      case 'rhythm-toggle-assist':
        this.rhythm?.toggleCatAssist();
        this.renderRhythmQuickBar();
        this.pushSidePanelState();
        break;
      case 'cycle-camera':
        this.cycleCameraViewpoint();
        break;
      case 'toggle-free-orbit':
        this.stage.setFreeOrbitMode?.(!Boolean(this.stage.isFreeOrbitMode?.()));
        this.syncToolbar();
        this.pushSidePanelState();
        break;
      case 'cycle-attire': {
        const order: PianoAttireId[] = ['white-tie', 'white-tux', 'chopin-cravat', 'none'];
        const idx = Math.max(0, order.indexOf(this.perf.attire));
        const next = order[(idx + 1) % order.length];
        this.perf.setAttire(next);
        this.stage.setPerformerMode?.(this.callbacks.getCurrentBreedId() === 'naiwa' ? 'naiwa' : 'cat');
        this.persistPrefs();
        this.pushSidePanelState();
        break;
      }
      case 'toggle-finish':
        this.perf.setFinish(this.perf.finish === 'ebony' ? 'walnut' : 'ebony');
        this.persistPrefs();
        this.pushSidePanelState();
        break;
      case 'set-volume':
        if (typeof cmd.volume === 'number' && Number.isFinite(cmd.volume)) {
          this.pianoLocalVol = Math.max(0.1, Math.min(1.4, cmd.volume));
          this.syncAudioSettings();
          this.persistPrefs();
        }
        break;
      case 'import-pasted-json':
        this.perf.synth.unlock();
        this.importPastedJsonScore(cmd.rawText);
        this.pushSidePanelState();
        break;
      case 'import-file':
        this.perf.synth.unlock();
        try {
          let imported: ImportedPianoPiece;
          if (cmd.kind === 'midi') {
            const buf = decodeBase64ToArrayBuffer(cmd.data);
            imported = parseStandardMidiFile(buf, cmd.name);
          } else {
            imported = parseKcScoreJson(cmd.data, cmd.name);
          }
          this.customPieces = [
            imported,
            ...this.customPieces.filter((c) => c.customId !== imported.customId),
          ].slice(0, 12);
          saveCustomPieces(this.customPieces);
          this.importHintText = pt('hintImported', curLocale(), { title: imported.title });
          this.importHintIsErr = false;
          this.activeCategory = 'custom';
          this.ensureAutoPlayingForNewSong();
          this.selectPieceByKey(imported.customId, true);
        } catch (err) {
          this.importHintText = err instanceof Error ? err.message : String(err);
          this.importHintIsErr = true;
          this.pushSidePanelState();
        }
        break;
      case 'delete-custom-piece':
        this.deleteCustomPieceByKey(cmd.key);
        break;
      case 'close':
        this.setMenuOpen(false);
        break;
    }
  }

  private setMenuOpen(open: boolean): void {
    this.menuOpen = open;
    if (this.useNativeSidePanel()) {
      this.popoverEl?.classList.add('hidden');
      if (open) {
        this.ensureSidePanelListeners();
        if (this.mcpPieces.length === 0) {
          this.refreshStoredMcpScoresFromBackend();
        }
        void import('@tauri-apps/api/core')
          .then(({ invoke }) => invoke('open_piano_menu'))
          .then(() => {
            this.pushSidePanelState();
            window.setTimeout(() => {
              if (this.active && this.menuOpen && !this.disposed) this.pushSidePanelState();
            }, 180);
            window.setTimeout(() => {
              if (this.active && this.menuOpen && !this.disposed) this.pushSidePanelState();
            }, 520);
          })
          .catch((err) => {
            console.warn('[KuroCat-Piano] fallback to inline popover:', err);
            if (this.popoverEl && this.menuOpen) {
              this.popoverEl.classList.remove('hidden');
              this.renderPopoverInline();
            }
          });
      } else {
        void import('@tauri-apps/api/core')
          .then(({ invoke }) => invoke('close_piano_menu'))
          .catch(() => {});
      }
      this.syncRhythmTipVisibility();
      this.syncToolbarVisibility();
      this.callbacks.onLayoutChange?.();
      return;
    }
    if (this.popoverEl) {
      this.popoverEl.classList.toggle('hidden', !open);
      if (open) this.renderPopover();
    }
    this.syncRhythmTipVisibility();
    this.syncToolbarVisibility();
    this.callbacks.onLayoutChange?.();
  }

  private setPlayMode(mode: PianoPlayMode): void {
    if (mode === 'rhythm' && this.callbacks.onEnterRhythmRequested?.()) {
      return;
    }
    const prevMode = this.perf.mode;
    if (prevMode === 'rhythm' && mode !== 'rhythm') {
      this.leaveRhythmOverlay(true);
    }
    if (prevMode === 'free' && mode !== 'free') {
      this.releaseAllFreeDeckKeys();
    }
    if (mode === 'rhythm') {
      this.dismissRhythmTip();
    } else {
      this.modeBeforeRhythm = mode;
    }
    this.perf.setMode(mode);
    if (mode === 'rhythm') {
      if (this.active) this.enterRhythmOverlay();
    } else if (this.active) {
      this.perf.startScheduler();
      this.refreshBottomEdgeClearance();
      this.scheduleToolbarAutoHide(1800);
    }
    this.persistPrefs();
    this.syncToolbar();
    this.syncToolbarVisibility();
    if (this.menuOpen) this.renderPopover();
    this.callbacks.onLayoutChange?.();
  }

  private ensureRhythmEngine(): PianoRhythmEngine | null {
    if (this.rhythm) return this.rhythm;
    try {
      this.rhythm = new PianoRhythmEngine(this.rhythmCanvas, this.perf, {
        laneCount: 4,
        difficulty: 'easy',
        keymap: 'dfjk',
        clipMode: this.rhythmClipModePref,
        topInset: 76,
        onBackgroundDragRequested: () => {
          this.callbacks.onDragWindowRequested?.();
        },
        onSnapshot: (rsnap) => {
          this.latestRhythmSnap = rsnap;
          // Remember which library key the CURRENT chart belongs to (chart title changes only when a
          // new chart loads), so abandoned runs are recorded under the right song even mid-switch.
          if (rsnap.pieceTitle !== this.rhythmRunTitle) {
            this.rhythmRunTitle = rsnap.pieceTitle;
            this.rhythmRunPieceKey = this.perf.activePieceKey;
          }
          this.syncToolbar();
          this.callbacks.onRhythmSnapshot?.(rsnap);
        },
        onFinish: (rsnap) => {
          this.handleRhythmFinish(rsnap);
        },
        onAbandon: (rsnap) => {
          void this.persistRhythmHistory(rsnap, false);
        },
      });
    } catch {
      this.rhythm = null;
    }
    return this.rhythm;
  }

  private enterRhythmOverlay(): void {
    const rhythm = this.ensureRhythmEngine();
    if (!rhythm) return;
    if (
      document.activeElement instanceof HTMLButtonElement &&
      this.topBarEl.contains(document.activeElement)
    ) {
      document.activeElement.blur();
    }
    if (this.stageKind === '3d') {
      const curCam = this.stage.getCameraPreset?.();
      if (curCam === 'front' || curCam === 'recital' || curCam === 'back') {
        this.cameraBeforeRhythm = curCam;
      }
    }
    this.clearRhythmResult();
    this.perf.stopScheduler();
    document.documentElement.classList.add('piano-rhythm-active');
    this.rhythmCanvas.classList.remove('hidden');
    this.rhythmQuickBarEl?.classList.remove('hidden');
    this.applyRhythmCamera();
    rhythm.resize();
    if (this.perf.piece.steps.length > 0) {
      rhythm.start(this.perf.piece);
    } else {
      const targetKey = this.perf.activePieceKey;
      void this.perf.loadPiece(targetKey as ClassicalPieceId).then((loaded) => {
        if (!this.disposed && this.active && this.perf.mode === 'rhythm' && this.perf.activePieceKey === targetKey) {
          this.rhythm?.start(loaded);
          this.renderRhythmQuickBar();
        }
      });
    }
    this.renderRhythmQuickBar();
    this.syncRhythmTopInset();
    requestAnimationFrame(() => {
      if (this.active && this.perf.mode === 'rhythm') {
        this.syncRhythmTopInset();
        this.callbacks.onLayoutChange?.();
      }
    });
  }

  private applyRhythmCamera(): void {
    if (!this.rhythm || this.stageKind !== '3d') return;
    const lanes = this.rhythm.getLaneCount();
    if (lanes === 2) {
      this.stage.setCameraPreset?.('rhythm-scroll', false);
      return;
    }
    const w = this.stageCanvas.clientWidth || window.innerWidth || 0;
    const h = this.stageCanvas.clientHeight || window.innerHeight || 0;
    const isPortrait = h > w * 1.15;
    this.stage.setCameraPreset?.(isPortrait ? 'rhythm-mobile' : 'rhythm', false);
  }

  private leaveRhythmOverlay(restoreCam: boolean): void {
    if (this.rhythm?.isActive()) {
      this.rhythm.stop();
    }
    this.clearRhythmResult();
    this.latestRhythmSnap = null;
    this.callbacks.onRhythmSnapshot?.(null);
    document.documentElement.classList.remove('piano-rhythm-active');
    this.rhythmCanvas.classList.add('hidden');
    this.rhythmCanvas.width = 0;
    this.rhythmCanvas.height = 0;
    this.rhythmQuickBarEl?.classList.add('hidden');
    if (restoreCam && this.active && this.stageKind === '3d') {
      this.stage.setCameraPreset?.(this.cameraBeforeRhythm, false);
    }
  }

  private syncRhythmTopInset(): void {
    if (!this.rhythm) return;
    const stageHost = this.topBarEl.parentElement;
    const stageRect = stageHost?.getBoundingClientRect();
    const fsBar = stageHost?.querySelector<HTMLElement>('#rhythm-fs-bar');
    const barInner = this.topBarEl.querySelector<HTMLElement>('.kc-piano-topbar-inner');
    const quickBar = this.rhythmQuickBarEl;
    let bottomInStage = 14;
    if (stageRect && stageRect.height > 20) {
      let maxBot = -999;
      if (fsBar) {
        const r = fsBar.getBoundingClientRect();
        if (r.height > 0) maxBot = Math.max(maxBot, r.bottom - stageRect.top);
      }
      if (barInner) {
        const r = barInner.getBoundingClientRect();
        if (r.height > 0) maxBot = Math.max(maxBot, r.bottom - stageRect.top);
      }
      if (quickBar && !quickBar.classList.contains('hidden')) {
        const r = quickBar.getBoundingClientRect();
        if (r.height > 0) maxBot = Math.max(maxBot, r.bottom - stageRect.top);
      }
      if (maxBot > 4) {
        bottomInStage = Math.ceil(maxBot + 6);
      } else {
        bottomInStage = 12;
      }
    }
    this.rhythm.setTopInset(Math.max(12, Math.min(180, bottomInStage)));
  }

  private capturePerformanceSnapshot(): void {
    try {
      const url = this.stage.captureFrameDataUrl();
      if (url && url.startsWith('data:image/png')) {
        this.rhythmPerfShotDataUrl = url;
      }
    } catch {
      // ignore canvas capture errors
    }
  }

  private handleRhythmFinish(rsnap: PianoRhythmSnapshot): void {
    // Capture live cat-at-piano frame right at finish (ZERO mid-song canvas.toDataURL() frame stalls!)
    this.capturePerformanceSnapshot();
    this.finishedRhythmSnap = rsnap;
    this.cachedResultPosterUrl = null;
    this.resultFromHistory = null;
    this.resultBestInfo = null;
    this.resultPosterPreviewOpen = false;
    this.resultStatusText = '';
    this.resultStatusIsErr = false;
    this.resultBusy = false;
    if (this.menuOpen) this.setMenuOpen(false);
    this.renderResultOverlay();
    this.syncToolbar();
    this.callbacks.onLayoutChange?.();
    void this.persistRhythmHistory(rsnap);
  }

  /**
   * Saves a Rhythm run into the local 「历史战绩」 (text stats only — NO images stored, ~0.4 KB/run).
   * `finished = false` records a run abandoned midway (switched song / restarted / left Rhythm).
   */
  private async persistRhythmHistory(rsnap: PianoRhythmSnapshot, finished = true): Promise<void> {
    if (!isPianoHistoryAvailable()) return;
    const res = await addPianoHistory({
        playedAt: Date.now(),
        pieceKey: this.rhythmRunPieceKey || this.perf.activePieceKey,
        finished,
        progress: finished ? 1 : Math.max(0, Math.min(1, rsnap.progress)),
        pieceTitle: rsnap.pieceTitle || this.perf.piece.title,
        composer: rsnap.composer || this.perf.piece.composer || '',
        grade: rsnap.grade,
        accuracy: rsnap.accuracy,
        score: Math.round(rsnap.score),
        maxCombo: rsnap.maxCombo,
        perfect: rsnap.perfect,
        great: rsnap.great,
        good: rsnap.good,
        miss: rsnap.miss,
        totalNotes: rsnap.totalNotes,
        laneCount: rsnap.laneCount,
        keymap: rsnap.keymap,
        difficulty: rsnap.difficulty,
        isClipped: rsnap.isClipped,
        assistOn: rsnap.assistOn,
        fullCombo: rsnap.fullCombo,
        stageKind: this.stageKind,
        breedLabel: this.callbacks.getCurrentBreedLabel?.() || '',
      });
    if (!res || !finished || this.disposed || this.finishedRhythmSnap !== rsnap || this.resultFromHistory) return;
    this.resultBestInfo = { isNewBest: res.isNewBest, prevBestScore: res.prevBestScore };
    this.renderResultOverlay();
  }

  /** Re-opens a stored 「历史战绩」 record in the result card (poster save / copy / preview / retry). */
  private async openHistoryRecord(rec: PianoHistoryRecord): Promise<void> {
    if (!this.active) return;
    if (this.perf.mode === 'rhythm' && this.rhythm?.isActive() && !this.finishedRhythmSnap) {
      this.rhythm.setPaused(true);
    }
    if (this.disposed || !this.active) return;
    this.clearRhythmResult();
    this.finishedRhythmSnap = historyRecordToSnapshot(rec);
    // Lightweight: history keeps no images. Show a fresh live frame of the cat at the piano;
    // the HD poster is only rendered when the user taps Save / Copy / Poster.
    this.capturePerformanceSnapshot();
    this.resultFromHistory = rec;
    if (this.menuOpen) this.setMenuOpen(false);
    this.renderResultOverlay();
    this.syncToolbar();
    this.callbacks.onLayoutChange?.();
  }

  /** 「再挑战」 from a history card: load that song and start a fresh Rhythm run. */
  private retryHistoryRecord(rec: PianoHistoryRecord): void {
    const loc = curLocale();
    const exists = this.getAllPieceKeys().includes(rec.pieceKey);
    if (!exists) {
      this.resultStatusText = pt('resultNotInLibrary', loc);
      this.resultStatusIsErr = true;
      this.renderResultOverlay();
      return;
    }
    this.perf.synth.unlock();
    this.clearRhythmResult();
    const samePiece = this.perf.activePieceKey === rec.pieceKey;
    if (this.perf.mode !== 'rhythm') {
      if (!samePiece) this.selectPieceByKey(rec.pieceKey, false);
      this.setPlayMode('rhythm');
    } else if (samePiece) {
      this.rhythm?.restart();
    } else {
      this.selectPieceByKey(rec.pieceKey, true);
    }
    this.syncToolbar();
    this.callbacks.onLayoutChange?.();
  }

  private clearRhythmResult(): void {
    this.finishedRhythmSnap = null;
    this.cachedResultPosterUrl = null;
    this.rhythmPerfShotDataUrl = null;
    this.resultFromHistory = null;
    this.resultBestInfo = null;
    this.resultPosterPreviewOpen = false;
    this.resultStatusText = '';
    this.resultStatusIsErr = false;
    this.resultBusy = false;
    if (this.resultOverlayEl) {
      this.resultOverlayEl.classList.add('hidden');
      this.resultOverlayEl.innerHTML = '';
    }
  }

  private getResolvedResultMeta(snap: PianoRhythmSnapshot): { title: string; composer: string } {
    const loc = curLocale();
    const key = this.resultFromHistory?.pieceKey || this.rhythmRunPieceKey || this.perf.activePieceKey;
    return {
      title: getLocalizedPieceTitle(key, snap.pieceTitle || this.perf.piece.title, loc),
      composer: getLocalizedPieceComposer(key, snap.composer || this.perf.piece.composer || '', loc),
    };
  }

  private async ensureResultPosterDataUrl(snap: PianoRhythmSnapshot): Promise<string> {
    if (this.cachedResultPosterUrl) return this.cachedResultPosterUrl;
    const loc = curLocale();
    const hist = this.resultFromHistory;
    const meta = this.getResolvedResultMeta(snap);
    const posterUrl = await renderPianoResultPosterDataUrl({
      pieceTitle: meta.title,
      composer: meta.composer,
      locale: loc,
      grade: snap.grade,
      accuracyPct: snap.accuracy,
      score: snap.score,
      maxCombo: snap.maxCombo,
      perfect: snap.perfect,
      great: snap.great,
      good: snap.good,
      miss: snap.miss,
      laneCount: snap.laneCount,
      difficultyLabel: getDifficultyLabel(snap.difficulty, loc),
      keymapLabel: snap.laneCount === 6 ? 'SDF JKL' : shortKeymapChip(snap.keymap),
      clipLabel: snap.isClipped ? pt('clipTagHighlight', loc) : pt('clipTagFull', loc),
      assistOn: snap.assistOn,
      fullCombo: snap.fullCombo,
      stageMode: hist ? (hist.stageKind === '2d' ? '2d' : '3d') : this.stageKind,
      breedLabel: (hist ? hist.breedLabel : this.callbacks.getCurrentBreedLabel?.()) || undefined,
      catSnapshotDataUrl: this.rhythmPerfShotDataUrl,
      playedAt: hist ? new Date(hist.playedAt) : new Date(),
    });
    this.cachedResultPosterUrl = posterUrl;
    return posterUrl;
  }

  private ensureResultOverlayElement(): HTMLDivElement | null {
    if (this.resultOverlayEl) return this.resultOverlayEl;
    const host = this.topBarEl.parentElement;
    if (!host) return null;
    const el = document.createElement('div');
    el.className = 'kc-piano-result-overlay hidden';
    el.addEventListener('mousedown', (ev) => ev.stopPropagation());
    el.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    host.appendChild(el);
    this.resultOverlayEl = el;
    return el;
  }

  private syncResultCardMetrics(): void {
    const overlay = this.resultOverlayEl;
    if (!overlay || overlay.classList.contains('hidden')) return;
    const card = overlay.querySelector<HTMLElement>('.kc-piano-result-card');
    if (!card) return;
    const rect = overlay.getBoundingClientRect();
    const cs = window.getComputedStyle(overlay);
    const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    const availW = Math.max(220, Math.floor(rect.width - padX));
    const availH = Math.max(320, Math.floor(rect.height - padY));

    // Strictly target 9:16 mobile portrait aspect while filling the available stage cleanly.
    const ratio9x16W = Math.floor((availH * 9) / 16);
    const minCardW = Math.min(284, availW);
    const maxCardW = Math.min(460, availW);
    let cardW = Math.max(minCardW, Math.min(maxCardW, ratio9x16W));
    let cardH = Math.round((cardW * 16) / 9);
    if (cardH > availH) {
      cardH = availH;
      if (availH >= 480) {
        cardW = Math.max(minCardW, Math.min(maxCardW, Math.floor((availH * 9) / 16)));
      }
    }
    const scale = Math.max(0.76, Math.min(1.34, cardW / 360));
    card.style.width = `${cardW}px`;
    card.style.height = `${cardH}px`;
    card.style.setProperty('--pr-scale', scale.toFixed(3));
  }

  private renderResultOverlay(): void {
    const snap = this.finishedRhythmSnap;
    const overlay = this.ensureResultOverlayElement();
    if (!overlay) return;
    if (!snap) {
      overlay.classList.add('hidden');
      overlay.innerHTML = '';
      return;
    }

    const loc = curLocale();
    overlay.classList.remove('hidden');
    overlay.innerHTML = '';
    const hist = this.resultFromHistory;
    const resolvedMeta = this.getResolvedResultMeta(snap);

    // Full-size 「战绩图」 preview (click anywhere to return to the result card)
    if (this.resultPosterPreviewOpen && this.cachedResultPosterUrl) {
      const view = document.createElement('div');
      view.className = 'kc-pr-poster-view';
      view.title = pt('resultPosterBack', loc);
      const img = document.createElement('img');
      img.src = this.cachedResultPosterUrl;
      img.alt = pt('resultPosterAlt', loc);
      const tip = document.createElement('div');
      tip.className = 'kc-pr-poster-tip';
      tip.textContent = pt('resultPosterBack', loc);
      view.append(img, tip);
      view.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.resultPosterPreviewOpen = false;
        this.renderResultOverlay();
      });
      overlay.appendChild(view);
      return;
    }

    const card = document.createElement('div');
    card.className = 'kc-piano-result-card';

    // 1) Header Row: Brand Eyebrow + Song Title + Mode Chips + Close
    const head = document.createElement('div');
    head.className = 'kc-pr-head';
    const titleWrap = document.createElement('div');
    titleWrap.className = 'kc-pr-title-wrap';
    const eyebrow = document.createElement('div');
    eyebrow.className = 'kc-pr-eyebrow';
    eyebrow.textContent = pt('resultEyebrow', loc);
    const titleEl = document.createElement('div');
    titleEl.className = 'kc-pr-title';
    titleEl.textContent = resolvedMeta.title;
    const modeTagEl = document.createElement('div');
    modeTagEl.className = 'kc-pr-sub';
    const laneTxt = snap.laneCount === 2 ? pt('lane2kLabel', loc) : pt('laneFallLabel', loc, { lanes: snap.laneCount });
    const kmTxt = snap.laneCount === 6 ? 'SDF JKL' : shortKeymapChip(snap.keymap);
    const clipTxt = ` · ${snap.isClipped ? pt('clipTagHighlight', loc) : pt('clipTagFull', loc)}`;
    modeTagEl.textContent = `${shortDifficultyChip(snap.difficulty, loc)} · ${laneTxt} · ${kmTxt}${clipTxt}`;
    titleWrap.append(eyebrow, titleEl, modeTagEl);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'kc-pr-close';
    closeBtn.textContent = '✕';
    closeBtn.title = pt('resultCloseTip', loc);
    closeBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.clearRhythmResult();
      this.callbacks.onLayoutChange?.();
    });
    head.append(titleWrap, closeBtn);

    // 2) Full-Width Hero Cat Playing Piano Stage Snapshot (9:16 centerpiece)
    const shotBox = document.createElement('div');
    shotBox.className = 'kc-pr-shot';
    if (this.rhythmPerfShotDataUrl) {
      const img = document.createElement('img');
      img.src = this.rhythmPerfShotDataUrl;
      img.alt = pt('resultShotAlt', loc);
      shotBox.appendChild(img);
    } else {
      const ph = document.createElement('span');
      ph.className = 'kc-pr-shot-empty';
      ph.textContent = '🎹';
      shotBox.appendChild(ph);
    }
    const shotBadge = document.createElement('span');
    shotBadge.className = 'kc-pr-shot-tag';
    const breedLbl = (hist ? hist.breedLabel : this.callbacks.getCurrentBreedLabel?.())?.trim();
    const shotIs2d = hist ? hist.stageKind === '2d' : this.stageKind === '2d';
    const stagePrefix = shotIs2d ? pt('resultStage2d', loc) : pt('resultStage3d', loc);
    shotBadge.textContent = breedLbl ? `${stagePrefix} · ${breedLbl}` : stagePrefix;
    shotBox.appendChild(shotBadge);

    if (snap.fullCombo || snap.assistOn) {
      const topRightTags = document.createElement('div');
      topRightTags.className = 'kc-pr-shot-badges';
      if (snap.fullCombo) {
        const fcTag = document.createElement('span');
        fcTag.className = 'kc-pr-shot-pill is-fc';
        fcTag.textContent = '✨ FC';
        topRightTags.appendChild(fcTag);
      }
      if (snap.assistOn) {
        const assistTag = document.createElement('span');
        assistTag.className = 'kc-pr-shot-pill is-assist';
        assistTag.textContent = pt('assistLabel', loc);
        topRightTags.appendChild(assistTag);
      }
      shotBox.appendChild(topRightTags);
    }

    // 3) XL Grade Medal + Accuracy % + Precision Bar + Score/Max Combo Grid
    const scoreBox = document.createElement('div');
    scoreBox.className = 'kc-pr-scorebox';
    const gradeRow = document.createElement('div');
    gradeRow.className = 'kc-pr-grade-row';
    const gradeBadge = document.createElement('span');
    gradeBadge.className = `kc-pr-grade grade-${snap.grade.replace('+', 'plus').toLowerCase()}`;
    gradeBadge.textContent = snap.grade;
    const accWrap = document.createElement('div');
    accWrap.className = 'kc-pr-acc-wrap';
    const accLbl = document.createElement('div');
    accLbl.className = 'kc-pr-acc-lbl';
    accLbl.textContent = pt('resultAccLabel', loc);
    const accVal = document.createElement('div');
    accVal.className = 'kc-pr-acc-val';
    accVal.textContent = `${snap.accuracy.toFixed(1)}%`;
    const accBar = document.createElement('div');
    accBar.className = 'kc-pr-acc-bar';
    const accBarFill = document.createElement('div');
    accBarFill.className = 'kc-pr-acc-bar-fill';
    accBarFill.style.width = `${Math.max(0, Math.min(100, snap.accuracy)).toFixed(1)}%`;
    accBar.appendChild(accBarFill);
    accWrap.append(accLbl, accVal, accBar);
    gradeRow.append(gradeBadge, accWrap);

    const kpiGrid = document.createElement('div');
    kpiGrid.className = 'kc-pr-kpi-grid';
    kpiGrid.innerHTML =
      `<div class="kc-pr-kpi-cell"><span class="kc-pr-kpi-lbl">${pt('resultScoreLabel', loc)}</span><b class="kc-pr-kpi-num">${snap.score.toLocaleString()}</b></div>` +
      `<div class="kc-pr-kpi-cell"><span class="kc-pr-kpi-lbl">${pt('resultComboLabel', loc)}</span><b class="kc-pr-kpi-num${snap.fullCombo ? ' is-fc' : ''}">${snap.maxCombo}${snap.fullCombo ? ' · FC' : ''}</b></div>`;

    scoreBox.append(gradeRow, kpiGrid);

    // 4) 4-Column Judgement Strip
    const judgeStrip = document.createElement('div');
    judgeStrip.className = 'kc-pr-judges';
    const cells: Array<{ cls: string; lbl: string; val: number }> = [
      { cls: 'p', lbl: 'PERFECT', val: snap.perfect },
      { cls: 'gr', lbl: 'GREAT', val: snap.great },
      { cls: 'go', lbl: 'GOOD', val: snap.good },
      { cls: 'm', lbl: 'MISS', val: snap.miss },
    ];
    for (const c of cells) {
      const cell = document.createElement('div');
      cell.className = `kc-pr-jcell is-${c.cls}`;
      const num = document.createElement('span');
      num.className = 'kc-pr-jnum';
      num.textContent = String(c.val);
      const lbl = document.createElement('span');
      lbl.className = 'kc-pr-jlbl';
      lbl.textContent = c.lbl;
      cell.append(num, lbl);
      judgeStrip.appendChild(cell);
    }

    card.append(head, shotBox, scoreBox, judgeStrip);

    // Personal-best / history ribbon
    let ribbonText = '';
    let ribbonCls = '';
    if (hist) {
      const unfinished = hist.finished === false;
      ribbonText =
        `🕒 ${formatHistoryTime(hist.playedAt, loc)}` +
        (unfinished
          ? ` · ${pt('resultUnfinishedRibbon', loc, { pct: Math.round(hist.progress * 100) })}`
          : hist.isBest
            ? ` · ${pt('resultPersonalBest', loc)}`
            : '');
      ribbonCls = hist.isBest && !unfinished ? 'is-best' : '';
    } else if (this.resultBestInfo) {
      const { isNewBest, prevBestScore } = this.resultBestInfo;
      if (prevBestScore === null) {
        ribbonText = pt('resultFirstClear', loc);
        ribbonCls = 'is-best';
      } else if (isNewBest) {
        ribbonText = pt('resultNewBest', loc, { score: Math.round(prevBestScore).toLocaleString() });
        ribbonCls = 'is-best';
      } else {
        ribbonText = pt('resultPrevBest', loc, { score: Math.round(prevBestScore).toLocaleString() });
      }
    }
    if (ribbonText) {
      const ribbon = document.createElement('div');
      ribbon.className = `kc-pr-ribbon ${ribbonCls}`.trim();
      ribbon.textContent = ribbonText;
      card.appendChild(ribbon);
    }

    if (this.resultStatusText) {
      const st = document.createElement('div');
      st.className = 'kc-pr-status' + (this.resultStatusIsErr ? ' is-err' : '');
      st.textContent = this.resultStatusText;
      card.appendChild(st);
    }

    // 5) Actions Row 1: Save 9:16 Vertical Poster to Desktop + Copy Poster
    const primaryActions = document.createElement('div');
    primaryActions.className = 'kc-pr-actions';

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'kc-pr-btn primary';
    saveBtn.disabled = this.resultBusy;
    saveBtn.textContent = this.resultBusy ? pt('resultRendering', loc) : pt('resultSavePoster', loc);
    saveBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (this.resultBusy) return;
      this.resultBusy = true;
      this.resultStatusText = '';
      this.renderResultOverlay();
      void (async () => {
        try {
          const url = await this.ensureResultPosterDataUrl(snap);
          const res = await savePianoResultPosterToDesktop(url, resolvedMeta.title);
          if (res.ok) {
            this.resultStatusText =
              res.method === 'desktop'
                ? pt('resultSavedDesktop', curLocale(), { filename: res.filename })
                : pt('resultExported', curLocale(), { filename: res.filename });
            this.resultStatusIsErr = false;
          } else {
            this.resultStatusText = res.error || pt('resultSaveFailed', curLocale());
            this.resultStatusIsErr = true;
          }
        } catch (err) {
          this.resultStatusText = err instanceof Error ? err.message : String(err);
          this.resultStatusIsErr = true;
        } finally {
          this.resultBusy = false;
          this.renderResultOverlay();
        }
      })();
    });

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'kc-pr-btn';
    copyBtn.disabled = this.resultBusy;
    copyBtn.textContent = pt('resultCopy', loc);
    copyBtn.title = pt('resultCopyTip', loc);
    copyBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (this.resultBusy) return;
      this.resultBusy = true;
      this.resultStatusText = '';
      this.renderResultOverlay();
      void (async () => {
        try {
          const url = await this.ensureResultPosterDataUrl(snap);
          const ok = await copyPianoResultPoster(url, resolvedMeta.title);
          this.resultStatusText = ok
            ? pt('resultCopied', curLocale())
            : pt('resultCopyFailed', curLocale());
          this.resultStatusIsErr = !ok;
        } catch (err) {
          this.resultStatusText = err instanceof Error ? err.message : String(err);
          this.resultStatusIsErr = true;
        } finally {
          this.resultBusy = false;
          this.renderResultOverlay();
        }
      })();
    });

    primaryActions.append(saveBtn, copyBtn);

    // 6) Actions Row 2: Poster Preview + Replay/Retry + Next Song
    const secActions = document.createElement('div');
    secActions.className = 'kc-pr-actions secondary' + (hist ? '' : ' triple');

    const previewBtn = document.createElement('button');
    previewBtn.type = 'button';
    previewBtn.className = 'kc-pr-btn subtle';
    previewBtn.disabled = this.resultBusy;
    previewBtn.textContent = pt('resultPosterBtn', loc);
    previewBtn.title = pt('resultPosterTip', loc);
    previewBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (this.resultBusy) return;
      this.resultBusy = true;
      this.resultStatusText = '';
      this.renderResultOverlay();
      void (async () => {
        try {
          await this.ensureResultPosterDataUrl(snap);
          this.resultPosterPreviewOpen = true;
        } catch (err) {
          this.resultStatusText = err instanceof Error ? err.message : String(err);
          this.resultStatusIsErr = true;
        } finally {
          this.resultBusy = false;
          this.renderResultOverlay();
        }
      })();
    });

    if (hist) {
      const retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'kc-pr-btn subtle';
      retryBtn.textContent = pt('resultPlayAgain', loc);
      retryBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.retryHistoryRecord(hist);
      });
      secActions.append(previewBtn, retryBtn);
      card.append(primaryActions, secActions);
      overlay.appendChild(card);
      this.syncResultCardMetrics();
      requestAnimationFrame(() => this.syncResultCardMetrics());
      return;
    }

    const replayBtn = document.createElement('button');
    replayBtn.type = 'button';
    replayBtn.className = 'kc-pr-btn subtle';
    replayBtn.textContent = pt('resultReplay', loc);
    replayBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.perf.synth.unlock();
      this.clearRhythmResult();
      this.rhythm?.restart();
      this.syncToolbar();
      this.callbacks.onLayoutChange?.();
    });

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'kc-pr-btn subtle';
    nextBtn.textContent = pt('resultNextPiece', loc);
    nextBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.perf.synth.unlock();
      this.clearRhythmResult();
      this.advanceTrack(1, true);
      this.callbacks.onLayoutChange?.();
    });

    secActions.append(previewBtn, replayBtn, nextBtn);
    card.append(primaryActions, secActions);
    overlay.appendChild(card);
    this.syncResultCardMetrics();
    requestAnimationFrame(() => this.syncResultCardMetrics());
  }

  private getMergedCustomPieces(): ImportedPianoPiece[] {
    const seen = new Set<string>();
    const out: ImportedPianoPiece[] = [];
    for (const m of this.mcpPieces) {
      if (seen.has(m.customId)) continue;
      seen.add(m.customId);
      out.push(m);
    }
    for (const c of this.customPieces) {
      if (seen.has(c.customId)) continue;
      seen.add(c.customId);
      out.push(c);
    }
    return out;
  }

  private getAllPieceKeys(): string[] {
    const keys: string[] = this.catalog.map((e) => e.id);
    for (const c of this.getMergedCustomPieces()) {
      keys.push(c.customId);
    }
    return keys;
  }

  private pickRandomPieceKey(excludeKey?: string): string {
    const pool = this.getAllPieceKeys();
    if (pool.length === 0) return 'fur-elise';
    if (pool.length === 1) return pool[0];
    let pick = pool[Math.floor(Math.random() * pool.length)];
    for (let tries = 0; tries < 8 && pick === excludeKey; tries++) {
      pick = pool[Math.floor(Math.random() * pool.length)];
    }
    return pick;
  }

  private selectPieceByKey(key: string, restartIfRhythm = true): void {
    const custom = this.getMergedCustomPieces().find((c) => c.customId === key);
    if (custom) {
      this.perf.setCustomPiece(custom, custom.customId);
      if (restartIfRhythm && this.active && this.perf.mode === 'rhythm' && this.rhythm) {
        this.clearRhythmResult();
        this.rhythm.loadPiece(this.perf.piece, true);
        this.renderRhythmQuickBar();
      }
    } else {
      void this.perf.loadPiece(key as ClassicalPieceId).then((loaded) => {
        if (this.disposed || this.perf.activePieceKey !== key) return;
        if (restartIfRhythm && this.active && this.perf.mode === 'rhythm' && this.rhythm) {
          this.clearRhythmResult();
          this.rhythm.loadPiece(loaded, true);
          this.renderRhythmQuickBar();
        }
        this.syncToolbar();
        if (this.menuOpen) this.renderPopover();
      });
    }
    this.persistPrefs();
    this.syncToolbar();
    if (this.menuOpen) this.renderPopover();
    this.callbacks.onSnapshotChange?.(this.getSnapshot());
  }

  private advanceTrack(delta: 1 | -1, userInitiated: boolean): void {
    const pool = this.getAllPieceKeys();
    if (pool.length <= 1) {
      this.perf.restartPiece();
      return;
    }
    const curIdx = Math.max(0, pool.indexOf(this.perf.activePieceKey));
    let nextKey: string;
    if (this.playOrder === 'shuffle' && (userInitiated || delta > 0)) {
      let pick = curIdx;
      for (let tries = 0; tries < 6 && pick === curIdx; tries++) {
        pick = Math.floor(Math.random() * pool.length);
      }
      nextKey = pool[pick];
    } else {
      nextKey = pool[(curIdx + delta + pool.length) % pool.length];
    }
    this.selectPieceByKey(nextKey, true);
  }

  private handlePerfSnapshot(_snap: PianoStageSnapshot): void {
    if (!this.active) return;
    // During Rhythm Mode, PianoRhythmEngine's own throttled snapshot drives the toolbar;
    // NEVER spam localStorage / Tauri IPC / DOM reflow on every single piano note strike!
    if (this.perf.mode !== 'rhythm') {
      this.syncToolbar();
    }
    const nextSnap = this.getSnapshot();
    const stateKey = `${nextSnap.active ? 1 : 0}|${nextSnap.pieceKey}|${nextSnap.mode}|${nextSnap.attire}|${nextSnap.autoPlaying ? 1 : 0}`;
    if (stateKey !== this.lastBroadcastStateKey) {
      this.lastBroadcastStateKey = stateKey;
      this.callbacks.onSnapshotChange?.(nextSnap);
    }
  }

  private buildToolbar(): void {
    this.topBarEl.innerHTML = '';

    // Hidden file input for custom .mid / .json import
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '.mid,.midi,.json';
    fileInput.className = 'kc-piano-file-input';
    fileInput.style.display = 'none';
    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      fileInput.value = '';
      if (file) void this.importScoreFile(file);
    });
    this.fileInputEl = fileInput;
    this.topBarEl.appendChild(fileInput);

    const popover = document.createElement('div');
    popover.className = 'kc-piano-popover hidden';
    popover.addEventListener('mousedown', (ev) => ev.stopPropagation());
    popover.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    this.popoverEl = popover;
    this.topBarEl.appendChild(popover);

    // Directly-visible Rhythm Quick Bar (sits right beneath topbar-inner in column-reverse Rhythm Mode!)
    const quickBar = document.createElement('div');
    quickBar.className = 'kc-piano-rhythm-bar hidden';
    quickBar.addEventListener('mousedown', (ev) => ev.stopPropagation());
    quickBar.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    this.rhythmQuickBarEl = quickBar;
    this.topBarEl.appendChild(quickBar);

    // Interactive 30-key Free-Play Keymap Guide Deck (visible only in 'free' mode, stacked cleanly above bottom pill)
    const freeDeck = this.buildFreeKeyboardDeck();
    this.freeDeckEl = freeDeck;
    this.topBarEl.appendChild(freeDeck);

    const bar = document.createElement('div');
    bar.className = 'kc-piano-topbar-inner';
    bar.addEventListener('mousedown', (ev) => {
      ev.stopPropagation();
      if (ev.button === 0 && ev.target === bar) {
        this.callbacks.onDragWindowRequested?.();
      }
    });
    bar.addEventListener('pointerdown', (ev) => ev.stopPropagation());

    // 1) Leftmost Utility Button:
    //    - 3D mode: 🎥 1-click Camera Viewpoint Switcher (left-dragging cat/piano directly moves window!)
    //    - 2D mode: ✥ Compact Drag Handle (in addition to direct left-drag on cat/piano)
    const loc = curLocale();
    let leadBtn: HTMLButtonElement;
    if (this.stageKind === '3d') {
      const camBtn = document.createElement('button');
      camBtn.type = 'button';
      camBtn.className = 'kc-piano-pill-btn kc-piano-cam-btn';
      camBtn.innerHTML = CAMERA_BUTTON_ICON_SVG;
      camBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.cycleCameraViewpoint();
      });
      this.cameraBtnEl = camBtn;
      this.dragBtnEl = null;
      leadBtn = camBtn;
    } else {
      const dragBtn = document.createElement('button');
      dragBtn.type = 'button';
      dragBtn.className = 'kc-piano-pill-btn kc-piano-drag-btn';
      dragBtn.title = pt('dragPianoTip', loc);
      dragBtn.textContent = '✥';
      dragBtn.addEventListener('mousedown', (ev) => {
        if (ev.button !== 0) return;
        ev.stopPropagation();
        this.callbacks.onDragWindowRequested?.();
      });
      this.cameraBtnEl = null;
      this.dragBtnEl = dragBtn;
      leadBtn = dragBtn;
    }

    // 2) Now Playing + Progress Pill (opens repertoire & settings popover)
    const statusBtn = document.createElement('button');
    statusBtn.type = 'button';
    statusBtn.className = 'kc-piano-status-pill';
    statusBtn.title = pt('openRepertoireTip', loc);
    const fill = document.createElement('span');
    fill.className = 'kc-piano-status-fill';
    const txt = document.createElement('span');
    txt.className = 'kc-piano-status-txt';
    txt.textContent = `🎹 ${getLocalizedPieceTitle(this.perf.activePieceKey, this.perf.piece.title, loc)}`;
    statusBtn.append(fill, txt);
    statusBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.perf.synth.unlock();
      this.setMenuOpen(!this.menuOpen);
    });
    this.statusBtnEl = statusBtn;
    this.statusFillEl = fill;
    this.statusTextEl = txt;

    // 2b) Quick Mode Switch: 🎧 纯听歌(办公免打扰) ↔ ⌨️ 打字成曲
    const modeToggleBtn = document.createElement('button');
    modeToggleBtn.type = 'button';
    modeToggleBtn.className = 'kc-piano-pill-btn kc-piano-mode-btn';
    modeToggleBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.perf.synth.unlock();
      if (this.perf.mode === 'listen') {
        this.setPlayMode('seamless');
      } else {
        this.setPlayMode('listen');
      }
    });
    this.modeToggleBtnEl = modeToggleBtn;

    // 3) Play / Pause Button
    const playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.className = 'kc-piano-pill-btn';
    playBtn.title = pt('playPauseTip', loc);
    playBtn.textContent = '⏸';
    playBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.perf.synth.unlock();
      if (this.perf.mode === 'rhythm' && this.rhythm) {
        if (this.finishedRhythmSnap) {
          this.clearRhythmResult();
          this.rhythm.restart();
        } else {
          this.rhythm.togglePause();
        }
      } else if (this.perf.mode === 'free') {
        this.setPlayMode('seamless');
      } else {
        this.perf.toggleAutoPlay();
      }
      this.syncToolbar();
    });
    this.playPauseBtnEl = playBtn;

    // 4) Next Track Button
    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'kc-piano-pill-btn';
    nextBtn.title = pt('nextPieceTip', loc);
    nextBtn.textContent = '⏭';
    nextBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.perf.synth.unlock();
      this.advanceTrack(1, true);
    });
    this.nextBtnEl = nextBtn;

    // 5) Quick Rhythm Game Mode Toggle + First-Time Dismissible Guide Bubble
    const rhythmWrap = document.createElement('div');
    rhythmWrap.className = 'kc-piano-rhythm-wrap';

    const rhythmTip = document.createElement('div');
    rhythmTip.className = 'kc-piano-rhythm-tip hidden';
    rhythmTip.addEventListener('mousedown', (ev) => ev.stopPropagation());
    rhythmTip.addEventListener('pointerdown', (ev) => ev.stopPropagation());

    const tipMain = document.createElement('span');
    tipMain.className = 'kc-piano-rhythm-tip-main';
    tipMain.setAttribute('role', 'button');
    tipMain.tabIndex = 0;
    tipMain.textContent = pt('rhythmTipText', loc);
    tipMain.title = pt('rhythmTipHover', loc);
    const activateFromTip = (ev: Event) => {
      ev.stopPropagation();
      this.perf.synth.unlock();
      this.dismissRhythmTip();
      this.setPlayMode('rhythm');
    };
    tipMain.addEventListener('click', activateFromTip);
    tipMain.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        activateFromTip(ev);
      }
    });

    const tipClose = document.createElement('button');
    tipClose.type = 'button';
    tipClose.className = 'kc-piano-rhythm-tip-close';
    tipClose.textContent = '×';
    tipClose.setAttribute('aria-label', pt('dismissTip', loc));
    tipClose.title = pt('dismissTip', loc);
    tipClose.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.dismissRhythmTip();
    });

    rhythmTip.append(tipMain, tipClose);
    this.rhythmTipEl = rhythmTip;
    this.rhythmTipMainEl = tipMain;
    this.rhythmTipCloseEl = tipClose;

    const rhythmBtn = document.createElement('button');
    rhythmBtn.type = 'button';
    rhythmBtn.className = 'kc-piano-pill-btn kc-piano-rhythm-btn';
    rhythmBtn.title = pt('rhythmBtnEnterTip', loc);
    rhythmBtn.innerHTML = RHYTHM_BUTTON_ICON_SVG;
    const rhythmLabel = document.createElement('span');
    rhythmLabel.className = 'kc-piano-rhythm-label';
    rhythmLabel.textContent = pt('rhythmBtnLabel', loc);
    rhythmBtn.appendChild(rhythmLabel);
    rhythmBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.perf.synth.unlock();
      this.dismissRhythmTip();
      this.setPlayMode(this.perf.mode === 'rhythm' ? this.modeBeforeRhythm : 'rhythm');
    });
    this.rhythmBtnEl = rhythmBtn;
    this.rhythmLabelEl = rhythmLabel;

    rhythmWrap.append(rhythmTip, rhythmBtn);

    // 6) Exit Piano Button
    const exitBtn = document.createElement('button');
    exitBtn.type = 'button';
    exitBtn.className = 'kc-piano-pill-btn kc-piano-exit-btn';
    exitBtn.title = pt('exitPianoTip', loc);
    exitBtn.textContent = '✕';
    exitBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.callbacks.onExitRequested();
    });
    this.exitBtnEl = exitBtn;

    bar.append(leadBtn, statusBtn, modeToggleBtn, playBtn, nextBtn, rhythmWrap, exitBtn);
    this.topBarEl.appendChild(bar);
  }

  private buildFreeKeyboardDeck(): HTMLDivElement {
    const loc = curLocale();
    const deck = document.createElement('div');
    deck.className = 'kc-piano-free-deck hidden';
    deck.addEventListener('mousedown', (ev) => ev.stopPropagation());
    deck.addEventListener('pointerdown', (ev) => ev.stopPropagation());

    const head = document.createElement('div');
    head.className = 'kc-piano-free-head';

    const leftInfo = document.createElement('div');
    leftInfo.className = 'kc-piano-free-head-left';

    const title = document.createElement('span');
    title.className = 'kc-piano-free-title';
    title.textContent = pt('freeDeckTitle', loc);
    this.freeDeckTitleEl = title;

    const noteBadge = document.createElement('span');
    noteBadge.className = 'kc-piano-free-note';
    noteBadge.textContent = pt('freeDeckDefaultNote', loc);
    this.freeNoteBadgeEl = noteBadge;

    leftInfo.append(title, noteBadge);

    const actions = document.createElement('div');
    actions.className = 'kc-piano-free-actions';

    const kbBtn = document.createElement('button');
    kbBtn.type = 'button';
    kbBtn.className = 'kc-piano-free-mini-btn active';
    kbBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.freeKeyboardCapture = !this.freeKeyboardCapture;
      if (!this.freeKeyboardCapture) {
        this.releaseAllFreeDeckKeys();
      }
      this.syncFreeDeckUI();
    });
    this.freeKbToggleEl = kbBtn;

    const foldBtn = document.createElement('button');
    foldBtn.type = 'button';
    foldBtn.className = 'kc-piano-free-mini-btn';
    foldBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.freeDeckCollapsed = !this.freeDeckCollapsed;
      this.syncFreeDeckUI();
    });
    this.freeFoldBtnEl = foldBtn;

    actions.append(kbBtn, foldBtn);
    head.append(leftInfo, actions);

    const keysWrap = document.createElement('div');
    keysWrap.className = 'kc-piano-free-keys';
    this.freeKeysWrapEl = keysWrap;
    this.freeKeyBtnByMidi.clear();

    const whiteRow = document.createElement('div');
    whiteRow.className = 'kc-piano-fk-whites';

    const blackLayer = document.createElement('div');
    blackLayer.className = 'kc-piano-fk-blacks';

    const DEGREE_NUM = ['1', '1#', '2', '2#', '3', '4', '4#', '5', '5#', '6', '6#', '7'];

    for (const k of PIANO_KEYS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.midi = String(k.midi);
      const isLow = k.defaultHand === 'L';
      btn.title = `${k.keyLabel} → ${k.noteName} (${k.solfege})`;
      if (k.isBlack) {
        btn.className = `kc-piano-fk-black ${isLow ? 'is-low' : 'is-high'}`;
        btn.style.left = `${((k.whitePos + 0.5) / PIANO_WHITE_COUNT) * 100}%`;
        btn.innerHTML = `<span class="kc-piano-fk-cap">${k.keyLabel}</span>`;
        blackLayer.appendChild(btn);
      } else {
        const pc = k.midi % 12;
        const deg = pc === 0 ? k.noteName : DEGREE_NUM[pc];
        btn.className = `kc-piano-fk-white ${isLow ? 'is-low' : 'is-high'}${pc === 0 ? ' is-c' : ''}`;
        btn.innerHTML =
          `<span class="kc-piano-fk-deg">${deg}</span>` +
          `<span class="kc-piano-fk-cap">${k.keyLabel}</span>`;
        whiteRow.appendChild(btn);
      }
      this.freeKeyBtnByMidi.set(k.midi, btn);
    }

    const triggerFromEl = (el: Element | null) => {
      const btn = el?.closest<HTMLButtonElement>('[data-midi]');
      const midi = btn ? Number(btn.dataset.midi) : NaN;
      if (!Number.isFinite(midi)) return;
      if (this.freePointerMidi === midi) return;
      if (this.freePointerMidi !== null) {
        const prev = this.freePointerMidi;
        this.perf.releaseKey(prev);
        this.setFreeKeyVisualActive(prev, false);
      }
      this.freePointerMidi = midi;
      const def = PIANO_KEYS.find((p) => p.midi === midi);
      this.perf.synth.unlock();
      this.perf.triggerKey(midi, {
        hand: def?.defaultHand ?? (midi < 60 ? 'L' : 'R'),
        vel: 0.86,
        source: 'player',
      });
      this.setFreeKeyVisualActive(midi, true);
      if (def) {
        this.updateFreeNoteBadge(def.keyLabel, def.noteName, def.solfege);
      }
    };

    const releasePointerKey = () => {
      if (this.freePointerMidi !== null) {
        const prev = this.freePointerMidi;
        this.freePointerMidi = null;
        this.perf.releaseKey(prev);
        this.setFreeKeyVisualActive(prev, false);
      }
      this.freePointerId = null;
    };

    keysWrap.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      ev.stopPropagation();
      this.freePointerId = ev.pointerId;
      try {
        keysWrap.setPointerCapture(ev.pointerId);
      } catch {
        // ignore capture error
      }
      triggerFromEl(ev.target as Element | null);
    });
    keysWrap.addEventListener('pointermove', (ev) => {
      if (this.freePointerId !== ev.pointerId) return;
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      if (el && keysWrap.contains(el)) {
        triggerFromEl(el);
      }
    });
    keysWrap.addEventListener('pointerup', (ev) => {
      if (this.freePointerId !== ev.pointerId) return;
      releasePointerKey();
    });
    keysWrap.addEventListener('pointercancel', releasePointerKey);
    keysWrap.addEventListener('lostpointercapture', releasePointerKey);

    keysWrap.append(whiteRow, blackLayer);
    deck.append(head, keysWrap);
    return deck;
  }

  private setFreeKeyVisualActive(midi: number, active: boolean): void {
    const btn = this.freeKeyBtnByMidi.get(midi);
    if (!btn) return;
    if (!active) {
      // Keep highlighted if still held by pointer or another physical key
      const heldByKey = Array.from(this.freeActiveCodeToMidi.values()).includes(midi);
      if (heldByKey || this.freePointerMidi === midi) return;
    }
    btn.classList.toggle('active', active);
  }

  private updateFreeNoteBadge(keyLabel: string, noteName: string, solfege: string): void {
    if (!this.freeNoteBadgeEl) return;
    this.freeNoteBadgeEl.textContent = `${keyLabel} → ${noteName} ${solfege}`;
    this.freeNoteBadgeEl.classList.add('is-lit');
  }

  private releaseAllFreeDeckKeys(): void {
    if (this.freePointerMidi !== null) {
      const m = this.freePointerMidi;
      this.freePointerMidi = null;
      this.freePointerId = null;
      this.perf.releaseKey(m);
      this.freeKeyBtnByMidi.get(m)?.classList.remove('active');
    }
    for (const midi of this.freeActiveCodeToMidi.values()) {
      this.perf.releaseKey(midi);
      this.freeKeyBtnByMidi.get(midi)?.classList.remove('active');
    }
    this.freeActiveCodeToMidi.clear();
  }

  private syncFreeDeckUI(): void {
    if (!this.freeDeckEl) return;
    const visible = this.active && this.perf.mode === 'free';
    this.freeDeckEl.classList.toggle('hidden', !visible);
    if (!visible) return;
    const loc = curLocale();
    if (this.freeDeckTitleEl) {
      this.freeDeckTitleEl.textContent = pt('freeDeckTitle', loc);
    }
    this.freeDeckEl.classList.toggle('is-collapsed', this.freeDeckCollapsed);
    this.freeKeysWrapEl?.classList.toggle('hidden', this.freeDeckCollapsed);
    if (this.freeKbToggleEl) {
      this.freeKbToggleEl.classList.toggle('active', this.freeKeyboardCapture);
      this.freeKbToggleEl.textContent = this.freeKeyboardCapture
        ? pt('freeKeysOn', loc)
        : pt('freeClickOnly', loc);
      this.freeKbToggleEl.title = this.freeKeyboardCapture
        ? pt('freeKeysOnTip', loc)
        : pt('freeClickOnlyTip', loc);
    }
    if (this.freeFoldBtnEl) {
      this.freeFoldBtnEl.textContent = this.freeDeckCollapsed
        ? pt('freeShow', loc)
        : pt('freeHide', loc);
    }
  }

  private cycleCameraViewpoint(): void {
    if (this.stageKind !== '3d') return;
    if (this.perf.mode === 'rhythm') {
      const cur = this.stage.getCameraPreset?.() ?? 'rhythm';
      const next: PianoCameraPresetId = cur === 'rhythm' ? 'rhythm-scroll' : 'rhythm';
      this.stage.setCameraPreset?.(next, false);
    } else {
      const order: PianoCameraPresetId[] = ['recital', 'front', 'back'];
      const cur = this.stage.getCameraPreset?.() ?? 'recital';
      const idx = Math.max(0, order.indexOf(cur as PianoCameraPresetId));
      const next = order[(idx + 1) % order.length];
      this.cameraBeforeRhythm = next;
      this.stage.setCameraPreset?.(next, false);
      this.persistPrefs();
    }
    this.syncToolbar();
    if (this.menuOpen) this.renderPopover();
  }

  private renderRhythmQuickBar(): void {
    const qbar = this.rhythmQuickBarEl;
    if (!qbar || !this.rhythm) return;
    const loc = curLocale();
    const curLanes = this.rhythm.getLaneCount();
    const curDiff = this.rhythm.getDifficulty();
    const curKm = this.rhythm.getKeymap();
    const assistOn = this.rhythm.isCatAssist();

    qbar.innerHTML = '';

    // 1) Lane mode switcher: 4K (default) / 2K卷轴 / 6K
    const laneChoices: Array<{ id: RhythmLaneCount; label: string; tip: string }> = [
      { id: 4, label: '4K', tip: pt('lane4kTip', loc) },
      { id: 2, label: pt('lane2kChip', loc), tip: pt('lane2kTip', loc) },
      { id: 6, label: '6K', tip: pt('lane6kTip', loc) },
    ];
    for (const lc of laneChoices) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'kc-piano-rq-btn' + (curLanes === lc.id ? ' active' : '');
      btn.textContent = lc.label;
      btn.title = lc.tip;
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.perf.synth.unlock();
        this.clearRhythmResult();
        this.rhythm?.setLaneCount(lc.id);
        this.applyRhythmCamera();
        this.renderRhythmQuickBar();
        this.syncRhythmTopInset();
        if (this.menuOpen) this.renderPopover();
      });
      qbar.appendChild(btn);
    }

    // 2) Keymap switcher (DFJK / QWER / WASD) when 2K or 4K
    if (curLanes !== 6) {
      const kmBtn = document.createElement('button');
      kmBtn.type = 'button';
      kmBtn.className = 'kc-piano-rq-btn';
      kmBtn.textContent = shortKeymapChip(curKm);
      kmBtn.title = pt('kmSwitchTip', loc, { keymap: getKeymapLabel(curKm, loc) });
      kmBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.rhythm?.toggleKeymap();
        this.renderRhythmQuickBar();
        if (this.menuOpen) this.renderPopover();
      });
      qbar.appendChild(kmBtn);
    }

    // 3) Difficulty cycle (🌸轻松 / ⚡半拍 / 🎹标准 / 🔥大师)
    const diffBtn = document.createElement('button');
    diffBtn.type = 'button';
    diffBtn.className = 'kc-piano-rq-btn';
    diffBtn.textContent = shortDifficultyChip(curDiff, loc);
    diffBtn.title = pt('diffTip', loc, { diff: getDifficultyLabel(curDiff, loc) });
    diffBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.perf.synth.unlock();
      this.clearRhythmResult();
      this.rhythm?.cycleDifficulty();
      this.renderRhythmQuickBar();
      if (this.menuOpen) this.renderPopover();
    });
    qbar.appendChild(diffBtn);

    // 4) Clip Length Toggle: ⏱精华 (~60-70s natural phrase cut) ↔ 🎼完整 (full piece)
    const clipMode = this.rhythm.getClipMode();
    const curSnap = this.rhythm.getSnapshot();
    const clipBtn = document.createElement('button');
    clipBtn.type = 'button';
    clipBtn.className = 'kc-piano-rq-btn' + (clipMode === 'full' ? ' active' : '');
    clipBtn.textContent =
      clipMode === 'highlight' ? pt('clipHighlightShort', loc) : pt('clipFullShort', loc);
    const curDurStr = formatDurationMMSS(curSnap.durationSec);
    const fullDurStr = formatDurationMMSS(curSnap.fullDurationSec);
    clipBtn.title =
      clipMode === 'highlight'
        ? curSnap.isClipped
          ? pt('clipHighlightTip', loc, { cur: curDurStr, full: fullDurStr })
          : pt('clipShortAlreadyTip', loc, { cur: curDurStr })
        : pt('clipFullTip', loc, { full: fullDurStr });
    clipBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.perf.synth.unlock();
      this.clearRhythmResult();
      this.rhythm?.toggleClipMode();
      this.persistPrefs();
      this.renderRhythmQuickBar();
      this.syncToolbar();
      if (this.menuOpen) this.renderPopover();
    });
    qbar.appendChild(clipBtn);

    // 5) Cat Assist toggle
    const assistBtn = document.createElement('button');
    assistBtn.type = 'button';
    assistBtn.className = 'kc-piano-rq-btn' + (assistOn ? ' active' : '');
    assistBtn.textContent = pt('assistShort', loc);
    assistBtn.title = pt('assistTip', loc);
    assistBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.rhythm?.toggleCatAssist();
      this.renderRhythmQuickBar();
      if (this.menuOpen) this.renderPopover();
    });
    qbar.appendChild(assistBtn);

    // 5) Restart button
    const restartBtn = document.createElement('button');
    restartBtn.type = 'button';
    restartBtn.className = 'kc-piano-rq-btn';
    restartBtn.textContent = '↺';
    restartBtn.title = pt('restartTrackTip', loc);
    restartBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.perf.synth.unlock();
      this.clearRhythmResult();
      this.rhythm?.restart();
      this.syncToolbar();
    });
    qbar.appendChild(restartBtn);
  }

  private syncToolbar(): void {
    const snap = this.getSnapshot();
    const loc = curLocale();
    const fillPct = Math.round(snap.progress * 100);
    if (this.statusFillEl && fillPct !== this.lastToolbarFillPct) {
      this.lastToolbarFillPct = fillPct;
      this.statusFillEl.style.width = `${fillPct}%`;
    }
    if (this.statusTextEl) {
      const modeTag =
        snap.mode === 'rhythm'
          ? '🎮'
          : snap.mode === 'listen'
            ? '🎧'
            : snap.mode === 'duet'
              ? '🎵'
              : snap.mode === 'free'
                ? '🎹'
                : '⌨️';
      const comboSuffix =
        snap.mode === 'rhythm' && this.latestRhythmSnap && this.latestRhythmSnap.combo >= 2
          ? ` · ${this.latestRhythmSnap.combo}×`
          : '';
      const nextText = `${modeTag} ${snap.pieceTitle}${comboSuffix}`;
      if (nextText !== this.lastToolbarStatusTxt) {
        this.lastToolbarStatusTxt = nextText;
        this.statusTextEl.textContent = nextText;
      }
    }
    if (this.modeToggleBtnEl) {
      const modeKey = `${snap.mode}|${loc}`;
      if (modeKey !== this.lastToolbarModeKey) {
        this.lastToolbarModeKey = modeKey;
        if (this.dragBtnEl) this.dragBtnEl.title = pt('dragPianoTip', loc);
        if (this.statusBtnEl) this.statusBtnEl.title = pt('openRepertoireTip', loc);
        if (this.playPauseBtnEl) this.playPauseBtnEl.title = pt('playPauseTip', loc);
        if (this.nextBtnEl) this.nextBtnEl.title = pt('nextPieceTip', loc);
        if (this.exitBtnEl) this.exitBtnEl.title = pt('exitPianoTip', loc);

        const isListen = snap.mode === 'listen';
        const isTyping = snap.mode === 'seamless' || snap.mode === 'duet';
        this.modeToggleBtnEl.classList.toggle('is-listen', isListen);
        this.modeToggleBtnEl.classList.toggle('is-typing', isTyping);
        const setModeBtnContent = (ico: string, label: string) => {
          if (!this.modeToggleBtnEl) return;
          this.modeToggleBtnEl.innerHTML = `<span class="kc-piano-mode-ico" aria-hidden="true">${ico}</span><span class="kc-piano-mode-label">${label}</span>`;
        };
        if (isListen) {
          setModeBtnContent('🎧', pt('modeListenShort', loc));
          this.modeToggleBtnEl.title = pt('modeListenBarTip', loc);
        } else if (snap.mode === 'seamless') {
          setModeBtnContent('⌨️', pt('modeSeamlessShort', loc));
          this.modeToggleBtnEl.title = pt('modeSeamlessBarTip', loc);
        } else if (snap.mode === 'duet') {
          setModeBtnContent('🎵', pt('modeDuetShort', loc));
          this.modeToggleBtnEl.title = pt('modeDuetBarTip', loc);
        } else if (snap.mode === 'free') {
          setModeBtnContent('🎹', pt('modeFreeShort', loc));
          this.modeToggleBtnEl.title = pt('modeFreeBarTip', loc);
        } else {
          setModeBtnContent('🎧', pt('modeListenShort', loc));
          this.modeToggleBtnEl.title = pt('modeRhythmBarTip', loc);
        }
      }
    }
    if (this.cameraBtnEl && this.stageKind === '3d') {
      const curCam = this.stage.getCameraPreset?.() ?? 'recital';
      const freeOrbitOn = Boolean(this.stage.isFreeOrbitMode?.());
      const camKey = `${curCam}|${freeOrbitOn ? 1 : 0}|${loc}`;
      if (camKey !== this.lastToolbarCamKey) {
        this.lastToolbarCamKey = camKey;
        const camName =
          curCam === 'front'
            ? pt('camNameFront', loc)
            : curCam === 'back'
              ? pt('camNameTop', loc)
              : curCam === 'rhythm'
                ? pt('camNameRhythm', loc)
                : pt('camNameHall', loc);
        this.cameraBtnEl.classList.toggle('is-orbit', freeOrbitOn);
        this.cameraBtnEl.title = pt('camSwitchTip', loc, { cam: camName });
      }
    }
    if (this.playPauseBtnEl) {
      const glyph = snap.autoPlaying ? '⏸' : '▶';
      if (glyph !== this.lastToolbarPlayGlyph) {
        this.lastToolbarPlayGlyph = glyph;
        this.playPauseBtnEl.textContent = glyph;
      }
    }
    if (this.rhythmBtnEl) {
      const isRhythmOn = snap.mode === 'rhythm';
      const rhythmKey = `${isRhythmOn ? 1 : 0}|${loc}`;
      if (rhythmKey !== this.lastToolbarRhythmKey) {
        this.lastToolbarRhythmKey = rhythmKey;
        this.rhythmBtnEl.classList.toggle('is-on', isRhythmOn);
        this.rhythmBtnEl.setAttribute('aria-pressed', isRhythmOn ? 'true' : 'false');
        this.rhythmBtnEl.title = isRhythmOn
          ? pt('rhythmBtnExitTip', loc)
          : pt('rhythmBtnEnterTip', loc);
        if (this.rhythmLabelEl) {
          this.rhythmLabelEl.textContent = pt('rhythmBtnLabel', loc);
        }
        if (this.rhythmTipMainEl) {
          this.rhythmTipMainEl.textContent = pt('rhythmTipText', loc);
          this.rhythmTipMainEl.title = pt('rhythmTipHover', loc);
        }
        if (this.rhythmTipCloseEl) {
          this.rhythmTipCloseEl.setAttribute('aria-label', pt('dismissTip', loc));
          this.rhythmTipCloseEl.title = pt('dismissTip', loc);
        }
      }
    }
    this.syncFreeDeckUI();
    this.syncRhythmTipVisibility();
  }

  private async importScoreFile(file: File): Promise<void> {
    try {
      const lower = file.name.toLowerCase();
      let imported: ImportedPianoPiece;
      if (lower.endsWith('.mid') || lower.endsWith('.midi')) {
        const buf = await file.arrayBuffer();
        imported = parseStandardMidiFile(buf, file.name);
      } else {
        const text = await file.text();
        imported = parseKcScoreJson(text, file.name);
      }
      this.customPieces = [
        imported,
        ...this.customPieces.filter((c) => c.customId !== imported.customId),
      ].slice(0, 12);
      saveCustomPieces(this.customPieces);
      this.importHintText = pt('hintImported', curLocale(), { title: imported.title });
      this.importHintIsErr = false;
      this.activeCategory = 'custom';
      this.ensureAutoPlayingForNewSong();
      this.selectPieceByKey(imported.customId, true);
    } catch (err) {
      this.importHintText = err instanceof Error ? err.message : String(err);
      this.importHintIsErr = true;
      if (this.menuOpen) this.renderPopover();
    }
  }

  private importPastedJsonScore(rawText: string): void {
    const loc = curLocale();
    const trimmed = rawText.trim();
    if (!trimmed) {
      this.importHintText = pt('aiPasteFirstErr', loc);
      this.importHintIsErr = true;
      if (this.menuOpen) this.renderPopover();
      return;
    }
    try {
      const imported = parseKcScoreJson(trimmed, pt('defaultAiPieceTitle', loc));
      this.customPieces = [
        imported,
        ...this.customPieces.filter((c) => c.customId !== imported.customId),
      ].slice(0, 12);
      saveCustomPieces(this.customPieces);
      this.pasteDraft = '';
      this.aiImportOpen = false;
      this.importHintText = pt('hintLearned', loc, { title: imported.title });
      this.importHintIsErr = false;
      this.activeCategory = 'custom';
      this.ensureAutoPlayingForNewSong();
      this.selectPieceByKey(imported.customId, true);
    } catch (err) {
      this.importHintText = err instanceof Error ? err.message : String(err);
      this.importHintIsErr = true;
      if (this.menuOpen) this.renderPopover();
    }
  }

  private renderPopover(): void {
    if (this.useNativeSidePanel()) {
      this.pushSidePanelState();
      return;
    }
    this.renderPopoverInline();
  }

  private renderPopoverInline(): void {
    const pop = this.popoverEl;
    if (!pop) return;
    const loc = curLocale();
    pop.innerHTML = '';

    const mergedCustom = this.getMergedCustomPieces();

    // 1) Header: Title + Play Order Cycle + Import / AI Teach Drawer Toggle
    const head = document.createElement('div');
    head.className = 'kc-piano-pop-head';
    const totalCount = this.catalog.length + mergedCustom.length;
    const stageTag = this.stageKind === '2d' ? '2D' : '3D';
    const titleSpan = document.createElement('span');
    titleSpan.textContent = pt('hallTitleWithCount', loc, { stage: stageTag, count: totalCount });

    const headRight = document.createElement('div');
    headRight.className = 'kc-piano-head-actions';

    const orderBtn = document.createElement('button');
    orderBtn.type = 'button';
    orderBtn.className = 'kc-piano-mini-chip';
    orderBtn.textContent =
      this.playOrder === 'shuffle'
        ? pt('orderShuffle', loc)
        : this.playOrder === 'list'
          ? pt('orderList', loc)
          : pt('orderSingle', loc);
    orderBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.playOrder =
        this.playOrder === 'shuffle' ? 'list' : this.playOrder === 'list' ? 'single' : 'shuffle';
      this.persistPrefs();
      this.renderPopover();
    });

    const histBtn = document.createElement('button');
    histBtn.type = 'button';
    histBtn.className = 'kc-piano-mini-chip' + (this.inlineHistoryOpen ? ' active' : '');
    histBtn.textContent = pt('histInlineBtn', loc);
    histBtn.title = pt('histInlineTip', loc);
    histBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.inlineHistoryOpen = !this.inlineHistoryOpen;
      this.inlineHistoryClearConfirm = false;
      if (this.inlineHistoryOpen) {
        void listPianoHistory().then((list) => {
          this.inlineHistoryList = list;
          this.inlineHistoryLoaded = true;
          if (this.menuOpen && this.inlineHistoryOpen && !this.disposed) {
            this.renderPopoverInline();
          }
        });
      }
      this.renderPopover();
    });

    const importBtn = document.createElement('button');
    importBtn.type = 'button';
    importBtn.className = 'kc-piano-mini-chip accent' + (this.aiImportOpen ? ' active' : '');
    importBtn.textContent = '+ AI/MIDI';
    importBtn.title = pt('fileDropTip', loc);
    importBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.aiImportOpen = !this.aiImportOpen;
      if (this.aiImportOpen) this.inlineHistoryOpen = false;
      this.renderPopover();
    });

    headRight.append(orderBtn, histBtn, importBtn);
    head.append(titleSpan, headRight);
    pop.appendChild(head);

    if (this.inlineHistoryOpen) {
      this.renderInlineHistorySection(pop, loc);
      return;
    }

    if (this.importHintText) {
      const hint = document.createElement('div');
      hint.className = 'kc-piano-import-hint' + (this.importHintIsErr ? ' is-err' : '');
      hint.textContent = this.importHintText;
      pop.appendChild(hint);
    }

    // 1b) Collapsible AI Teach & MIDI Import Drawer (Tabbed: AI Teach / Local File)
    if (this.aiImportOpen) {
      const box = document.createElement('div');
      box.className = 'kc-piano-ai-box';

      const copySvg =
        '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<rect x="5.5" y="5.5" width="8" height="8" rx="1.6"></rect>' +
        '<path d="M10.5 5.5V3.9A1.4 1.4 0 0 0 9.1 2.5H3.9A1.4 1.4 0 0 0 2.5 3.9v5.2a1.4 1.4 0 0 0 1.4 1.4h1.6"></path>' +
        '</svg>';
      const checkSvg =
        '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M3.2 8.4 6.5 11.7 13 4.8"></path>' +
        '</svg>';

      const tabBar = document.createElement('div');
      tabBar.className = 'kc-piano-ai-tabs';
      tabBar.setAttribute('role', 'tablist');

      const tabAi = document.createElement('button');
      tabAi.type = 'button';
      tabAi.className = 'kc-piano-ai-tab' + (this.aiImportTab === 'ai' ? ' active' : '');
      tabAi.setAttribute('role', 'tab');
      tabAi.setAttribute('aria-selected', this.aiImportTab === 'ai' ? 'true' : 'false');
      tabAi.textContent = pt('aiTabAiShort', loc);
      tabAi.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (this.aiImportTab === 'ai') return;
        this.aiImportTab = 'ai';
        this.renderPopover();
      });

      const tabFile = document.createElement('button');
      tabFile.type = 'button';
      tabFile.className = 'kc-piano-ai-tab' + (this.aiImportTab === 'file' ? ' active' : '');
      tabFile.setAttribute('role', 'tab');
      tabFile.setAttribute('aria-selected', this.aiImportTab === 'file' ? 'true' : 'false');
      tabFile.textContent = pt('aiTabFile', loc);
      tabFile.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (this.aiImportTab === 'file') return;
        this.aiImportTab = 'file';
        this.renderPopover();
      });

      tabBar.append(tabAi, tabFile);
      box.appendChild(tabBar);

      const triggerCopied = (kind: 'prompt' | 'mcp') => {
        this.copiedPromptKind = kind;
        this.importHintText = '';
        this.importHintIsErr = false;
        if (this.copiedResetTimer !== null) {
          window.clearTimeout(this.copiedResetTimer);
        }
        this.copiedResetTimer = window.setTimeout(() => {
          this.copiedResetTimer = null;
          this.copiedPromptKind = null;
          if (this.menuOpen && !this.disposed) this.renderPopover();
        }, 2400);
        this.renderPopover();
      };

      if (this.aiImportTab === 'ai') {
        const step1 = document.createElement('div');
        step1.className = 'kc-piano-ai-step';
        step1.innerHTML =
          `<span class="kc-piano-ai-step-left"><span class="kc-piano-step-num">1</span><span>${pt('aiStep1Label', loc)}</span></span>` +
          `<span class="kc-piano-step-meta">${pt('aiStep1Meta', loc)}</span>`;

        const promptGrid = document.createElement('div');
        promptGrid.className = 'kc-piano-prompt-grid';

        const promptCopied = this.copiedPromptKind === 'prompt';
        const btnCopyChat = document.createElement('button');
        btnCopyChat.type = 'button';
        btnCopyChat.className = 'kc-piano-prompt-card' + (promptCopied ? ' copied' : '');
        btnCopyChat.title = pt('aiPromptTitle', loc);
        btnCopyChat.innerHTML =
          `<span class="kc-piano-prompt-top">` +
          `<span class="kc-piano-prompt-name">${pt('aiPromptName', loc)}</span>` +
          `<span class="kc-piano-copy-badge">${
            promptCopied
              ? `${checkSvg}<span>${pt('copied', loc)}</span>`
              : `${copySvg}<span>${pt('copy', loc)}</span>`
          }</span>` +
          `</span>` +
          `<span class="kc-piano-prompt-sub">${
            promptCopied ? pt('aiPromptSubCopied', loc) : pt('aiPromptSub', loc)
          }</span>`;
        btnCopyChat.addEventListener('click', (ev) => {
          ev.stopPropagation();
          void copyTextToClipboard(getAiComposerPrompt(loc)).then((ok) => {
            if (ok) {
              triggerCopied('prompt');
            } else {
              this.importHintText = pt('copyFailed', loc);
              this.importHintIsErr = true;
              this.renderPopover();
            }
          });
        });

        const mcpCopied = this.copiedPromptKind === 'mcp';
        const btnCopyMcp = document.createElement('button');
        btnCopyMcp.type = 'button';
        btnCopyMcp.className = 'kc-piano-prompt-card' + (mcpCopied ? ' copied' : '');
        btnCopyMcp.title = pt('aiMcpTitle', loc);
        btnCopyMcp.innerHTML =
          `<span class="kc-piano-prompt-top">` +
          `<span class="kc-piano-prompt-name">${pt('aiMcpName', loc)}</span>` +
          `<span class="kc-piano-copy-badge">${
            mcpCopied
              ? `${checkSvg}<span>${pt('copied', loc)}</span>`
              : `${copySvg}<span>${pt('copy', loc)}</span>`
          }</span>` +
          `</span>` +
          `<span class="kc-piano-prompt-sub">${
            mcpCopied ? pt('aiMcpSubCopied', loc) : pt('aiMcpSub', loc)
          }</span>`;
        btnCopyMcp.addEventListener('click', (ev) => {
          ev.stopPropagation();
          void copyTextToClipboard(getAgentAutoteachPrompt(loc)).then((ok) => {
            if (ok) {
              triggerCopied('mcp');
            } else {
              this.importHintText = pt('copyFailed', loc);
              this.importHintIsErr = true;
              this.renderPopover();
            }
          });
        });

        promptGrid.append(btnCopyMcp, btnCopyChat);

        const step2 = document.createElement('div');
        step2.className = 'kc-piano-ai-step';
        step2.innerHTML =
          `<span class="kc-piano-ai-step-left"><span class="kc-piano-step-num">2</span><span>${pt('aiStep2Label', loc)}</span></span>` +
          `<span class="kc-piano-step-meta">${pt('aiStep2Meta', loc)}</span>`;

        const pasteArea = document.createElement('textarea');
        pasteArea.className = 'kc-piano-ai-textarea' + (promptCopied ? ' nudge' : '');
        pasteArea.rows = 3;
        pasteArea.placeholder = pt('aiTextareaPlaceholder', loc);
        pasteArea.value = this.pasteDraft;
        pasteArea.addEventListener('input', () => {
          this.pasteDraft = pasteArea.value;
        });
        pasteArea.addEventListener('keydown', (ev) => ev.stopPropagation());

        const submitBtn = document.createElement('button');
        submitBtn.type = 'button';
        submitBtn.className = 'kc-piano-ai-submit';
        submitBtn.textContent = pt('aiSubmitBtn', loc);
        submitBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          this.perf.synth.unlock();
          this.importPastedJsonScore(this.pasteDraft);
        });

        box.append(step1, promptGrid, step2, pasteArea, submitBtn);
      } else {
        const dropBtn = document.createElement('button');
        dropBtn.type = 'button';
        dropBtn.className = 'kc-piano-file-drop';
        dropBtn.title = pt('fileDropTip', loc);
        dropBtn.innerHTML =
          `<span class="kc-piano-file-drop-icon" aria-hidden="true">📂</span>` +
          `<span class="kc-piano-file-drop-title">${pt('fileDropTitle', loc)}</span>` +
          `<span class="kc-piano-file-drop-sub">${pt('fileDropSub', loc)}</span>`;
        dropBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          this.fileInputEl?.click();
        });
        dropBtn.addEventListener('dragenter', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          dropBtn.classList.add('drag-over');
        });
        dropBtn.addEventListener('dragover', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          dropBtn.classList.add('drag-over');
        });
        dropBtn.addEventListener('dragleave', (ev) => {
          if (ev.target === dropBtn) dropBtn.classList.remove('drag-over');
        });
        dropBtn.addEventListener('drop', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          dropBtn.classList.remove('drag-over');
          const file = ev.dataTransfer?.files?.[0];
          if (file) void this.importScoreFile(file);
        });
        box.appendChild(dropBtn);
      }

      pop.appendChild(box);
    }

    // 2) Play Mode Selector Row
    const modeRow = document.createElement('div');
    modeRow.className = 'kc-piano-seg-row';
    const modes: Array<{ id: PianoPlayMode; label: string; tip: string }> = [
      { id: 'listen', label: pt('modeListenLabel', loc), tip: pt('modeListenTip', loc) },
      { id: 'seamless', label: pt('modeSeamlessLabel', loc), tip: pt('modeSeamlessTip', loc) },
      { id: 'duet', label: pt('modeDuetLabel', loc), tip: pt('modeDuetTip', loc) },
      { id: 'rhythm', label: pt('modeRhythmLabel', loc), tip: pt('modeRhythmTip', loc) },
      { id: 'free', label: pt('modeFreeLabel', loc), tip: pt('modeFreeTip', loc) },
    ];
    for (const m of modes) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'kc-piano-seg-btn' + (this.perf.mode === m.id ? ' active' : '');
      b.textContent = m.label;
      b.title = m.tip;
      b.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.perf.synth.unlock();
        this.setPlayMode(m.id);
      });
      modeRow.appendChild(b);
    }
    pop.appendChild(modeRow);

    // 3) Rhythm Mode Sub-Controls (also mirrored in visible Quick Bar)
    if (this.perf.mode === 'rhythm' && this.rhythm) {
      const rRow = document.createElement('div');
      rRow.className = 'kc-piano-rhythm-row';
      const curLanes = this.rhythm.getLaneCount();

      for (const lanes of [4, 2, 6] as RhythmLaneCount[]) {
        const lb = document.createElement('button');
        lb.type = 'button';
        lb.className = 'kc-piano-mini-chip' + (curLanes === lanes ? ' active' : '');
        lb.textContent = lanes === 2 ? pt('lane2kChip', loc) : `${lanes}K`;
        lb.addEventListener('click', (ev) => {
          ev.stopPropagation();
          this.clearRhythmResult();
          this.rhythm?.setLaneCount(lanes);
          this.applyRhythmCamera();
          this.renderRhythmQuickBar();
          this.syncRhythmTopInset();
          this.renderPopover();
        });
        rRow.appendChild(lb);
      }

      if (curLanes !== 6) {
        const kmBtn = document.createElement('button');
        kmBtn.type = 'button';
        kmBtn.className = 'kc-piano-mini-chip';
        kmBtn.textContent = getKeymapLabel(this.rhythm.getKeymap(), loc);
        kmBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          this.rhythm?.toggleKeymap();
          this.renderRhythmQuickBar();
          this.renderPopover();
        });
        rRow.appendChild(kmBtn);
      }

      const diffBtn = document.createElement('button');
      diffBtn.type = 'button';
      diffBtn.className = 'kc-piano-mini-chip';
      diffBtn.textContent = getDifficultyLabel(this.rhythm.getDifficulty(), loc);
      diffBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.clearRhythmResult();
        this.rhythm?.cycleDifficulty();
        this.renderRhythmQuickBar();
        this.renderPopover();
      });

      const clipMode = this.rhythm.getClipMode();
      const clipBtn = document.createElement('button');
      clipBtn.type = 'button';
      clipBtn.className = 'kc-piano-mini-chip' + (clipMode === 'full' ? ' active' : '');
      clipBtn.textContent =
        clipMode === 'highlight' ? pt('clipHighlight', loc) : pt('clipFull', loc);
      clipBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.clearRhythmResult();
        this.rhythm?.toggleClipMode();
        this.persistPrefs();
        this.renderRhythmQuickBar();
        this.renderPopover();
      });

      const assistBtn = document.createElement('button');
      assistBtn.type = 'button';
      assistBtn.className = 'kc-piano-mini-chip' + (this.rhythm.isCatAssist() ? ' active' : '');
      assistBtn.textContent = pt('assistShort', loc);
      assistBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.rhythm?.toggleCatAssist();
        this.renderRhythmQuickBar();
        this.renderPopover();
      });

      rRow.append(diffBtn, clipBtn, assistBtn);
      pop.appendChild(rRow);
    }

    // 4) Stage Visual Quick Controls (Camera [3D only] / Free Orbit / Attire / Finish / Volume)
    const stageRow = document.createElement('div');
    stageRow.className = 'kc-piano-stage-row';

    if (this.stageKind === '3d') {
      const camCycle: Array<{ id: PianoCameraPresetId; label: string }> = [
        { id: 'recital', label: pt('camHall', loc) },
        { id: 'front', label: pt('camFront', loc) },
        { id: 'back', label: pt('camTop', loc) },
      ];
      const curCam = this.stage.getCameraPreset?.() ?? 'recital';
      const curCamIdx = Math.max(0, camCycle.findIndex((c) => c.id === curCam));
      const camBtn = document.createElement('button');
      camBtn.type = 'button';
      camBtn.className = 'kc-piano-mini-chip';
      camBtn.textContent = camCycle[curCamIdx].label;
      camBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const next = camCycle[(curCamIdx + 1) % camCycle.length];
        this.cameraBeforeRhythm = next.id;
        this.stage.setCameraPreset?.(next.id, false);
        this.persistPrefs();
        this.syncToolbar();
        this.renderPopover();
      });

      const freeOrbitOn = Boolean(this.stage.isFreeOrbitMode?.());
      const orbitBtn = document.createElement('button');
      orbitBtn.type = 'button';
      orbitBtn.className = 'kc-piano-mini-chip' + (freeOrbitOn ? ' active' : '');
      orbitBtn.textContent = pt('orbitShort', loc);
      orbitBtn.title = pt('orbitTip', loc);
      orbitBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.stage.setFreeOrbitMode?.(!freeOrbitOn);
        this.syncToolbar();
        this.renderPopover();
      });
      stageRow.append(camBtn, orbitBtn);
    }

    if (this.callbacks.getCurrentBreedId() !== 'dafeiyu') {
      const attireCycle: Array<{ id: PianoAttireId; label: string }> = [
        { id: 'white-tie', label: pt('attireWhiteTieShort', loc) },
        { id: 'white-tux', label: pt('attireWhiteTuxShort', loc) },
        { id: 'chopin-cravat', label: pt('attireCravatShort', loc) },
        { id: 'none', label: pt('attireNoneShort', loc) },
      ];
      const curAttIdx = Math.max(0, attireCycle.findIndex((a) => a.id === this.perf.attire));
      const attireBtn = document.createElement('button');
      attireBtn.type = 'button';
      attireBtn.className = 'kc-piano-mini-chip';
      attireBtn.textContent = attireCycle[curAttIdx].label;
      attireBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const next = attireCycle[(curAttIdx + 1) % attireCycle.length];
        this.perf.setAttire(next.id);
        this.stage.setPerformerMode?.(this.callbacks.getCurrentBreedId() === 'naiwa' ? 'naiwa' : 'cat');
        this.persistPrefs();
        this.renderPopover();
      });
      stageRow.appendChild(attireBtn);
    }

    const finBtn = document.createElement('button');
    finBtn.type = 'button';
    finBtn.className = 'kc-piano-mini-chip';
    finBtn.textContent =
      this.perf.finish === 'ebony' ? pt('finishEbonyShort', loc) : pt('finishWalnutShort', loc);
    finBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.perf.setFinish(this.perf.finish === 'ebony' ? 'walnut' : 'ebony');
      this.persistPrefs();
      this.renderPopover();
    });

    const volWrap = document.createElement('label');
    volWrap.className = 'kc-piano-vol-wrap';
    volWrap.title = pt('volTitle', loc);
    const volIco = document.createElement('span');
    volIco.textContent = '🔊';
    const volSlider = document.createElement('input');
    volSlider.type = 'range';
    volSlider.min = '10';
    volSlider.max = '140';
    volSlider.step = '5';
    volSlider.value = String(Math.round(this.pianoLocalVol * 100));
    volSlider.addEventListener('input', () => {
      this.pianoLocalVol = Number(volSlider.value) / 100;
      this.syncAudioSettings();
      this.persistPrefs();
    });
    volWrap.append(volIco, volSlider);

    stageRow.append(finBtn, volWrap);
    pop.appendChild(stageRow);

    // 5) Category Filter Pills + Search Box
    const filterWrap = document.createElement('div');
    filterWrap.className = 'kc-piano-filter-row';
    const cats: Array<{ id: CatalogCategoryFilter; label: string }> = [
      { id: 'all', label: getLocalizedCategoryLabel('all', loc) },
      { id: 'classical', label: getLocalizedCategoryLabel('classical', loc) },
      { id: 'jay', label: getLocalizedCategoryLabel('jay', loc) },
      { id: 'beyond', label: getLocalizedCategoryLabel('beyond', loc) },
      { id: 'douyin', label: getLocalizedCategoryLabel('douyin', loc) },
      { id: 'cpop', label: getLocalizedCategoryLabel('cpop', loc) },
      { id: 'anime', label: getLocalizedCategoryLabel('anime', loc) },
      { id: 'virtuoso', label: getLocalizedCategoryLabel('virtuoso', loc) },
    ];
    if (mergedCustom.length > 0) {
      cats.push({ id: 'custom', label: getLocalizedCategoryLabel('custom', loc, mergedCustom.length) });
    }
    for (const c of cats) {
      const cb = document.createElement('button');
      cb.type = 'button';
      cb.className = 'kc-piano-cat-pill' + (this.activeCategory === c.id ? ' active' : '');
      cb.textContent = c.label;
      cb.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.activeCategory = c.id;
        this.renderPopover();
      });
      filterWrap.appendChild(cb);
    }
    pop.appendChild(filterWrap);

    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'kc-piano-search';
    searchInput.placeholder = pt('searchPlaceholderSimple', loc);
    searchInput.value = this.searchQuery;
    searchInput.addEventListener('input', () => {
      this.searchQuery = searchInput.value;
      this.renderPieceGrid(grid);
    });
    pop.appendChild(searchInput);

    // 6) Scrollable Piece Grid
    const grid = document.createElement('div');
    grid.className = 'kc-piano-pop-grid';
    this.renderPieceGrid(grid);
    pop.appendChild(grid);
  }

  private renderPieceGrid(grid: HTMLElement): void {
    const loc = curLocale();
    grid.innerHTML = '';
    const q = this.searchQuery.trim().toLowerCase();

    const items: Array<{ key: string; title: string; sub: string; haystack: string; isCustom?: boolean; isMcp?: boolean }> = [];
    const mcpIdSet = new Set(this.mcpPieces.map((m) => m.customId));
    if (this.activeCategory === 'all' || this.activeCategory === 'custom') {
      for (const c of this.getMergedCustomPieces()) {
        const sub = c.composer || 'MIDI';
        items.push({
          key: c.customId,
          title: c.title,
          sub,
          haystack: `${c.title} ${sub}`.toLowerCase(),
          isCustom: true,
          isMcp: mcpIdSet.has(c.customId),
        });
      }
    }
    if (this.activeCategory !== 'custom') {
      for (const e of this.catalog) {
        if (this.activeCategory !== 'all' && e.category !== this.activeCategory) continue;
        items.push({
          key: e.id,
          title: getLocalizedPieceTitle(e.id, e.title, loc),
          sub: getLocalizedPieceComposer(e.id, e.composer, loc),
          haystack: getPieceSearchHaystack(e.id, e.title, e.composer, loc),
        });
      }
    }

    const filtered = q
      ? items.filter((it) => it.haystack.includes(q))
      : items;

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'kc-piano-empty';
      empty.textContent = pt('noMatchingPieces', loc);
      grid.appendChild(empty);
      return;
    }

    for (const it of filtered) {
      const isSelected = this.perf.activePieceKey === it.key;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'kc-piano-piece-item' + (isSelected ? ' selected' : '');
      btn.title = `${it.title} · ${it.sub}`;
      const nameEl = document.createElement('span');
      nameEl.className = 'kc-pp-name';
      nameEl.textContent = (it.isMcp ? '🤖 ' : it.isCustom ? '🎼 ' : '') + it.title;
      const subEl = document.createElement('span');
      subEl.className = 'kc-pp-sub';
      subEl.textContent = it.sub;
      btn.append(nameEl, subEl);
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.perf.synth.unlock();
        this.selectPieceByKey(it.key, true);
        this.setMenuOpen(false);
      });
      grid.appendChild(btn);
    }
  }

  private renderInlineHistorySection(pop: HTMLElement, loc: string): void {
    const records = this.inlineHistoryList;
    const finished = records.filter((r) => r.finished !== false);
    const gradeRank = (g: string) => (g === 'S+' ? 5 : g === 'S' ? 4 : g === 'A' ? 3 : g === 'B' ? 2 : 1);
    const topGrade = finished.length
      ? finished.reduce((best, r) => (gradeRank(r.grade) > gradeRank(best) ? r.grade : best), 'C')
      : '—';
    const avgAcc = finished.length
      ? `${(finished.reduce((s, r) => s + r.accuracy, 0) / finished.length).toFixed(1)}%`
      : '—';
    const fcCount = finished.filter((r) => r.fullCombo).length;

    const kpis = document.createElement('div');
    kpis.className = 'kc-piano-hist-kpis';
    kpis.innerHTML =
      `<div class="kc-ph-kpi"><span>${pt('histPlays', loc)}</span><b>${records.length}</b></div>` +
      `<div class="kc-ph-kpi"><span>${pt('histTopGrade', loc)}</span><b>${topGrade}</b></div>` +
      `<div class="kc-ph-kpi"><span>${pt('histAvgAcc', loc)}</span><b>${avgAcc}</b></div>` +
      `<div class="kc-ph-kpi"><span>FC</span><b>${fcCount}</b></div>`;
    pop.appendChild(kpis);

    const bar = document.createElement('div');
    bar.className = 'kc-piano-hist-bar';
    const filters: Array<{ id: 'all' | 'song' | 'best'; label: string }> = [
      { id: 'all', label: pt('histAll', loc) },
      { id: 'song', label: pt('histThisSong', loc) },
      { id: 'best', label: pt('histBests', loc) },
    ];
    for (const f of filters) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'kc-piano-cat-pill' + (this.inlineHistoryFilter === f.id ? ' active' : '');
      b.textContent = f.label;
      b.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.inlineHistoryFilter = f.id;
        this.renderPopoverInline();
      });
      bar.appendChild(b);
    }
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'kc-piano-mini-chip' + (this.inlineHistoryClearConfirm ? ' active' : '');
    clearBtn.style.marginLeft = 'auto';
    clearBtn.textContent = this.inlineHistoryClearConfirm
      ? pt('histConfirmClear', loc)
      : pt('histClear', loc);
    clearBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (!this.inlineHistoryClearConfirm) {
        this.inlineHistoryClearConfirm = true;
        this.renderPopoverInline();
        return;
      }
      this.inlineHistoryClearConfirm = false;
      void clearPianoHistory().then(() => {
        this.inlineHistoryList = [];
        this.renderPopoverInline();
      });
    });
    bar.appendChild(clearBtn);
    pop.appendChild(bar);

    const listEl = document.createElement('div');
    listEl.className = 'kc-piano-hist-list';
    if (!this.inlineHistoryLoaded) {
      const loading = document.createElement('div');
      loading.className = 'kc-piano-empty';
      loading.textContent = pt('histLoading', loc);
      listEl.appendChild(loading);
      pop.appendChild(listEl);
      return;
    }

    const curKey = this.perf.activePieceKey;
    const shown = records.filter((r) => {
      if (this.inlineHistoryFilter === 'song') return r.pieceKey === curKey;
      if (this.inlineHistoryFilter === 'best') return r.finished !== false && r.isBest;
      return true;
    });
    if (!shown.length) {
      const empty = document.createElement('div');
      empty.className = 'kc-piano-empty';
      empty.textContent = pt('histEmptyInline', loc);
      listEl.appendChild(empty);
      pop.appendChild(listEl);
      return;
    }

    for (const rec of shown.slice(0, 60)) {
      const row = document.createElement('div');
      row.className = 'kc-piano-hist-row';
      row.addEventListener('click', (ev) => {
        ev.stopPropagation();
        void this.openHistoryRecord(rec);
      });

      const badge = document.createElement('span');
      badge.className = `kc-ph-grade grade-${rec.grade.replace('+', 'plus').toLowerCase()}`;
      badge.textContent = rec.grade;

      const meta = document.createElement('div');
      meta.className = 'kc-ph-meta';
      const titleLine = document.createElement('div');
      titleLine.className = 'kc-ph-title';
      titleLine.textContent =
        getLocalizedPieceTitle(rec.pieceKey, rec.pieceTitle, loc) +
        (rec.isBest && rec.finished !== false ? ' 🏆' : '') +
        (rec.finished === false ? ` · ⏸ ${Math.round(rec.progress * 100)}%` : '');
      const subLine = document.createElement('div');
      subLine.className = 'kc-ph-sub';
      const laneTxt = rec.laneCount === 2 ? '2K' : `${rec.laneCount}K`;
      subLine.textContent = `${rec.accuracy.toFixed(1)}% · ${Math.round(rec.score).toLocaleString()} · ${laneTxt} · ${formatHistoryTime(rec.playedAt, loc)}`;
      meta.append(titleLine, subLine);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'kc-ph-del';
      delBtn.textContent = '×';
      delBtn.title = pt('histDelTip', loc);
      delBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        void deletePianoHistory(rec.id).then(() => {
          this.inlineHistoryList = this.inlineHistoryList.filter((x) => x.id !== rec.id);
          this.renderPopoverInline();
        });
      });

      row.append(badge, meta, delBtn);
      listEl.appendChild(row);
    }
    pop.appendChild(listEl);
  }
}
