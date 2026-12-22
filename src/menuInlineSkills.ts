import { invoke } from '@tauri-apps/api/core';
import { emit, listen } from '@tauri-apps/api/event';
import { getActiveLocale, onLocaleChange, t } from './i18n';
import { CAT_PIANO_SKILL_ID, getCatPianoTileSubText } from './piano/catPianoSkillMeta';
import {
  isSkillPinnedToDock,
  loadSkillDockPlacement,
  saveSkillDockPlacement,
  setSkillPinnedToDock,
  SKILL_DOCK_EVENT_PIN,
  SKILL_DOCK_EVENT_PLACEMENT,
  supportsSkillDock,
  type SkillDockPlacement,
} from './skillDockPrefs';

export interface InstalledSkillMeta {
  id: string;
  code: string;
  version: string;
  apiVersion: number;
  minClientVersion: string;
  author: string;
  official: boolean;
  enabled: boolean;
  permissions: string[];
  name: Record<string, string>;
  tagline: Record<string, string>;
  sourceUrl: string;
  iconSvg: string;
  quickAction?: {
    icon?: string;
    title?: string;
    action?: string;
    clip?: unknown;
  } | null;
  packSha256: string;
  installedSource: string;
  installedAt: number;
}

interface SkillInstallResult {
  skill: InstalledSkillMeta;
  updated: boolean;
  mirrorUsed: string;
  installed: InstalledSkillMeta[];
}

export interface SkillUpdateItem {
  id: string;
  code: string;
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  compatible: boolean;
  minClientVersion: string;
  apiVersion: number;
  incompatReason?: string | null;
  changelog?: Record<string, string>;
  packBytes?: number;
}

export interface SkillUpdateCheckResult {
  checkedAt: number;
  mirrorUsed: string;
  updates: SkillUpdateItem[];
  availableCount: number;
  compatibleCount: number;
}

interface SkillBatchUpdateFailure {
  id: string;
  code: string;
  error: string;
}

interface SkillBatchUpdateResult {
  updatedIds: string[];
  failed: SkillBatchUpdateFailure[];
  mirrorUsed: string;
  installed: InstalledSkillMeta[];
  remaining: SkillUpdateCheckResult;
}

interface DailyActivityMini {
  totalKeys: number;
  totalClicks: number;
  clockOutAt: string | null;
}

const LOCAL_SKILL_TEMPLATE = JSON.stringify(
  {
    _提示词: [
      '你是 KuroCat 离线技能生成器。用户会描述他想要的桌面互动技能。',
      '只输出一个合法 JSON 对象，不要 Markdown、不要解释、不要代码块。',
      'bundleHtml 必须是一段完整 HTML 字符串，里面可以用 window.KuroSkill 调用本地能力，例如 KuroSkill.pet.react("happy")、KuroSkill.storage.set/get、KuroSkill.bubble.show。',
      '想让宠物“本身”跳舞/做动作，必须在 bundleHtml 里调用 KuroSkill.pet.react("dance")（或 happy/cheer/wave/knead 等），再调用 KuroSkill.window.hide() 收起技能窗口；只写 HTML 页面只会弹出窗口，宠物不会动。',
      'KuroSkill.pet.react 可用动作：happy、cheer、dance、wave、curious、doze、yawn、stretch、groom、knead、slow_blink、chin_scratch、tail_pat、purr、wake。',
      '想发明新动作（内置动作都不合适）用 KuroSkill.pet.playClip(clip)，无需改客户端。clip 形如 {durationMs:2000, loop:false, tracks:{sway:[[0,0],[300,1],[600,-1],[900,0]], crouch:[[0,0],[300,0.8],[1700,0.8],[2000,0]], pawR:[[0,0,0],[300,0.4,0.8],[600,0,0]]}}。tracks 每个通道是 [毫秒,值...] 关键帧数组，主程序自动线性插值并驱动猫。',
      '可用通道：sway左右摆(-1..1)、crouch下蹲(0..1)、lean前后(-1..1)、tilt歪头(-1..1)、ears耳朵(-1..1)、tail尾巴(-1..1)、gazeX/gazeY视线(-1..1)、pawL/pawR爪子偏移([x,y]各-1..1)。数值超出会自动钳制，时长200~30000毫秒，关键帧最多512个。可用 KuroSkill.pet.stopClip() 提前停止。',
      '隐私模式、钓鱼/喂猫条/钢琴/猫咖进行中 clip 不会执行；新 clip 覆盖旧 clip，未声明的通道保持自然动画。',
      'manifest.permissions 只能从 storage.local、pet.react、pet.snapshot、pet.meta、pet.memory、activity.daily_stats、system.status、pet.reminder、image.export、file.local 中选，不允许 system.shell。',
      'minClientVersion 必须写 "1.0.0"（当前离线版从 1.0.0 起，写 5.2.5 会导入失败）；保持 schemaVersion、apiVersion、code 前缀不变；改写 id、manifest 里的名称/介绍/权限，以及 bundleHtml。',
      '如果希望导入后不弹窗、宠物直接做动作，在 manifest.autoRun 写动作名（如 "dianyao"）；若是自定义 clip，则在 manifest.autoRunClip 写完整 clip 对象，导入后直接播放不弹窗。',
      '想让技能在悬浮快捷栏显示按钮，在 manifest.quickAction 声明：{icon:"⚡",title:"技能名",action:"动作名"} 或 {icon:"⚡",title:"技能名",clip:{...}}。icon 用最贴合技能含义的 emoji（钓鱼🎣、睡觉😴、旅游🌍等），title 是按钮悬停提示，action 是 pet.react 动作名或省略（省略则点击打开技能窗口）。导入后快捷栏自动出现该图标按钮，无需改客户端代码。',
      '不要引用任何外部网址、CDN 或远程脚本；所有 HTML/CSS/JS 都写在 bundleHtml 字符串里。',
      '如果技能需要图片或模型，直接用 base64 data URL 内嵌，不要写 http(s) 地址；输出前检查 JSON 可解析、bundleHtml 不含占位符。',
    ].join('\n'),
    schemaVersion: 1,
    id: 'my-local-skill',
    code: 'KCS-MY-SKILL',
    version: '1.0.0',
    apiVersion: 1,
    minClientVersion: '1.0.0',
    author: '我',
    manifest: {
      name: { 'zh-CN': '我的本地技能' },
      tagline: { 'zh-CN': '离线生成，本地运行' },
      permissions: ['pet.react'],
      iconSvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 2l7 7-7 13L5 9z"/></svg>',
      window: { width: 420, height: 640, resizable: true },
    },
    bundleHtml:
      '<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><title>跳舞</title>' +
      '<style>body{font-family:"Microsoft YaHei",sans-serif;padding:20px;color:#eee;background:#18181c}</style></head>' +
      '<body><h3>跳舞</h3><button id="dance">让宠物跳舞</button>' +
      '<script>async function doDance(){await window.KuroSkill.pet.react("dance");' +
      'window.setTimeout(()=>window.KuroSkill.window.hide(),4200);}' +
      'document.getElementById("dance").onclick=doDance;doDance();<\/script>' +
      '</body></html>',
  },
  null,
  2,
);

export interface InlineSkillsHost {
  isTauri: () => boolean;
  onLayoutChanged?: () => void;
  onSwitchToInteractTab?: () => void;
  onCheckAppUpdate?: () => void;
  isNonCatBreed?: () => boolean;
  isPianoUnsupportedBreed?: () => boolean;
  isCafeActive?: () => boolean;
  getCafeTodayCups?: () => number;
  onToggleCafeDesktop?: () => void;
  onStopCafeDesktop?: () => void;
  isPianoActive?: () => boolean;
  getPianoPieceTitle?: () => string;
  onTogglePianoDesktop?: () => void;
  onStopPianoDesktop?: () => void;
}

let host: InlineSkillsHost | null = null;
let installedSkills: InstalledSkillMeta[] = [];
let skillUpdatesMap: Map<string, SkillUpdateItem> = new Map();
let todayActivity: DailyActivityMini | null = null;
let installing = false;
let checkingUpdates = false;
let updatingAll = false;
const updatingSkillIds = new Set<string>();
let statusAutoClearTimer: number | null = null;
let openDrawerSkillId: string | null = null;
let pendingDeleteSkillId: string | null = null;
let pendingDeleteTimer: number | null = null;
let lastSkillWorkflowAt = loadSkillWorkflowAt();
let lastRenderedSkillsSignature = '';
let pointerPressedInSkillsList = false;
let deferredSkillsRender = false;
let pointerGuardFallbackTimer: number | null = null;

function computeSkillsRenderSignature(visibleSkills: InstalledSkillMeta[]): string {
  const loc = getActiveLocale();
  const nonCat = Boolean(host?.isNonCatBreed?.());
  const cafeOn = Boolean(host?.isCafeActive?.());
  const cafeCups = host?.getCafeTodayCups?.() ?? 0;
  const pianoOn = Boolean(host?.isPianoActive?.());
  const dockPlacement = loadSkillDockPlacement().mode;
  const pianoTitle = host?.getPianoPieceTitle?.() ?? '';
  const actKey = todayActivity
    ? `${todayActivity.totalKeys}:${todayActivity.totalClicks}:${todayActivity.clockOutAt ?? ''}`
    : '';
  const itemsKey = visibleSkills
    .map((s) => {
      const upd = skillUpdatesMap.get(s.id);
      const updKey = upd ? `${upd.latestVersion}:${upd.compatible ? 1 : 0}` : '';
      const busy = updatingSkillIds.has(s.id) ? 1 : 0;
      return `${s.id}@${s.version}:${s.enabled ? 1 : 0}:${isSkillPinnedToDock(s.id) ? 1 : 0}:${dockPlacement}:${updKey}:${busy}`;
    })
    .join(',');
  return `${loc}|n:${nonCat ? 1 : 0}|${itemsKey}|d:${openDrawerSkillId ?? ''}|x:${pendingDeleteSkillId ?? ''}|u:${checkingUpdates ? 1 : 0}:${updatingAll ? 1 : 0}|c:${cafeOn ? 1 : 0}:${cafeCups}|p:${pianoOn ? 1 : 0}:${pianoTitle}|a:${actKey}`;
}

export function notifyInlineSkillsCafeState(): void {
  renderSkillsList();
}

export function notifyInlineSkillsPianoState(): void {
  renderSkillsList();
}

const SKILL_WORKFLOW_STORAGE_KEY = 'kurocat_skill_workflow_at';

function loadSkillWorkflowAt(): number {
  try {
    const raw = window.localStorage.getItem(SKILL_WORKFLOW_STORAGE_KEY);
    const num = raw ? Number(raw) : 0;
    return Number.isFinite(num) && num > 0 ? num : 0;
  } catch {
    return 0;
  }
}

function markSkillWorkflowActive(): void {
  lastSkillWorkflowAt = Date.now();
  try {
    window.localStorage.setItem(SKILL_WORKFLOW_STORAGE_KEY, String(lastSkillWorkflowAt));
  } catch {}
}

export function clearSkillWorkflowActive(): void {
  lastSkillWorkflowAt = 0;
  try {
    window.localStorage.removeItem(SKILL_WORKFLOW_STORAGE_KEY);
  } catch {}
}

export function shouldStayOnInteractTab(): boolean {
  if (installing || updatingAll || updatingSkillIds.size > 0) return true;
  if (importDrawerEl && !importDrawerEl.classList.contains('hidden')) return true;
  const ts = Math.max(lastSkillWorkflowAt, loadSkillWorkflowAt());
  if (ts > 0 && Date.now() - ts < 90_000) return true;
  return false;
}

let sectionEl: HTMLElement | null = null;
let countEl: HTMLElement | null = null;
let listEl: HTMLElement | null = null;
let updateAllBtn: HTMLButtonElement | null = null;
let checkUpdatesBtn: HTMLButtonElement | null = null;
let openPlazaBtn: HTMLButtonElement | null = null;
let importToggleBtn: HTMLButtonElement | null = null;
let importDrawerEl: HTMLElement | null = null;
let codeInputEl: HTMLInputElement | null = null;
let importSubmitBtn: HTMLButtonElement | null = null;
let statusEl: HTMLElement | null = null;

function applyUpdateCheckResult(res: SkillUpdateCheckResult | null | undefined): void {
  const nextMap = new Map<string, SkillUpdateItem>();
  if (res && Array.isArray(res.updates)) {
    for (const item of res.updates) {
      if (item && item.id && item.hasUpdate) {
        nextMap.set(item.id, item);
      }
    }
  }
  skillUpdatesMap = nextMap;
  renderSkillsHeaderActions();
  renderSkillsList();
}

function syncUpdateMapWithInstalled(): void {
  const installedById = new Map(installedSkills.map((s) => [s.id, s]));
  let changed = false;
  for (const [id, item] of skillUpdatesMap.entries()) {
    const cur = installedById.get(id);
    if (!cur || cur.version === item.latestVersion) {
      skillUpdatesMap.delete(id);
      changed = true;
    }
  }
  if (changed) {
    renderSkillsHeaderActions();
  }
}

function getCompatibleUpdatesCount(visibleSkills: InstalledSkillMeta[]): number {
  let count = 0;
  for (const s of visibleSkills) {
    const upd = skillUpdatesMap.get(s.id);
    if (upd && upd.hasUpdate && upd.compatible) count += 1;
  }
  return count;
}

function renderSkillsHeaderActions(): void {
  const visibleSkills = installedSkills.filter((s) => s.id !== CAT_PIANO_SKILL_ID);
  const compatCount = getCompatibleUpdatesCount(visibleSkills);

  if (updateAllBtn) {
    if (updatingAll) {
      updateAllBtn.classList.remove('hidden');
      updateAllBtn.disabled = true;
      updateAllBtn.textContent = t('menu.skill_updating_all');
    } else if (compatCount > 0) {
      updateAllBtn.classList.remove('hidden');
      updateAllBtn.disabled = checkingUpdates || updatingSkillIds.size > 0;
      updateAllBtn.textContent = t('menu.skill_update_all_btn', { count: String(compatCount) });
    } else {
      updateAllBtn.classList.add('hidden');
      updateAllBtn.disabled = false;
    }
  }

  if (checkUpdatesBtn) {
    checkUpdatesBtn.classList.toggle('is-spinning', checkingUpdates);
    checkUpdatesBtn.disabled = checkingUpdates || updatingAll;
  }
}

function pickLocalizedText(map: Record<string, string> | undefined, fallback: string): string {
  if (!map || typeof map !== 'object') return fallback;
  const loc = getActiveLocale();
  if (map[loc]) return map[loc];
  const short = loc.split('-')[0];
  for (const [k, v] of Object.entries(map)) {
    if (k.toLowerCase().startsWith(short.toLowerCase()) && v) return v;
  }
  return map['zh-CN'] || map['en-US'] || Object.values(map)[0] || fallback;
}

function setStatus(msg: string, kind: 'info' | 'ok' | 'err' = 'info', autoClearMs = 0): void {
  if (!statusEl) return;
  if (statusAutoClearTimer !== null) {
    window.clearTimeout(statusAutoClearTimer);
    statusAutoClearTimer = null;
  }
  if (!msg) {
    statusEl.textContent = '';
    statusEl.classList.add('hidden');
    statusEl.removeAttribute('data-kind');
    return;
  }
  statusEl.textContent = msg;
  statusEl.dataset.kind = kind;
  statusEl.classList.remove('hidden');
  host?.onLayoutChanged?.();
  if (autoClearMs > 0) {
    statusAutoClearTimer = window.setTimeout(() => {
      statusAutoClearTimer = null;
      setStatus('');
      host?.onLayoutChanged?.();
    }, autoClearMs);
  }
}

function renderSkillsList(force = false): void {
  if (!sectionEl || !listEl || !countEl) return;
  if (pointerPressedInSkillsList && !force) {
    deferredSkillsRender = true;
    return;
  }
  // Built-in default permanent skill `cat-piano` lives in the top Hero Interactive Grid and cannot be uninstalled.
  const visibleSkills = installedSkills.filter((s) => s.id !== CAT_PIANO_SKILL_ID);
  if (openDrawerSkillId && !visibleSkills.some((s) => s.id === openDrawerSkillId)) {
    openDrawerSkillId = null;
  }
  const nextSig = computeSkillsRenderSignature(visibleSkills);
  if (!force && nextSig === lastRenderedSkillsSignature) {
    return;
  }
  lastRenderedSkillsSignature = nextSig;

  countEl.textContent = String(visibleSkills.length);
  renderSkillsHeaderActions();

  if (visibleSkills.length === 0) {
    sectionEl.classList.add('hidden');
    listEl.innerHTML = '';
    host?.onLayoutChanged?.();
    return;
  }

  sectionEl.classList.remove('hidden');
  listEl.innerHTML = '';

  const createDrawerEl = (skill: InstalledSkillMeta, openSkillWindow: () => void): HTMLElement => {
    const drawer = document.createElement('section');
    drawer.className = 'menu-card inline-skill-drawer';
    const upd = skillUpdatesMap.get(skill.id);
    const isUpdatingThis = updatingAll || updatingSkillIds.has(skill.id);

    // Top row: skill code + version (+ optional -> vNext badge) + enable/pause switch
    const switchRow = document.createElement('div');
    switchRow.className = 'setting-row inline-skill-drawer-row';

    const metaWrap = document.createElement('span');
    metaWrap.className = 'inline-skill-drawer-meta';
    const statusLabel = document.createElement('span');
    statusLabel.className = 'setting-label';
    statusLabel.textContent = t('menu.skill_toggle_enable');

    const verLine = document.createElement('span');
    verLine.className = 'inline-skill-ver-line';
    const codeBadge = document.createElement('span');
    codeBadge.className = 'inline-skill-code-tag';
    codeBadge.textContent = `${skill.code} · v${skill.version}`;
    verLine.appendChild(codeBadge);
    if (upd && upd.hasUpdate) {
      const nextVerBadge = document.createElement('span');
      nextVerBadge.className = 'inline-skill-ver-next' + (upd.compatible ? '' : ' is-incompat');
      nextVerBadge.textContent = `→ v${upd.latestVersion}`;
      verLine.appendChild(nextVerBadge);
    }
    metaWrap.append(statusLabel, verLine);

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'inline-switch-btn inline-skill-toggle' + (skill.enabled ? ' is-on' : '');
    toggleBtn.setAttribute('role', 'switch');
    toggleBtn.setAttribute('aria-checked', skill.enabled ? 'true' : 'false');
    toggleBtn.title = skill.enabled ? t('menu.skill_toggle_pause') : t('menu.skill_toggle_enable');
    toggleBtn.innerHTML = '<span class="toggle-track" aria-hidden="true"><span class="toggle-thumb"></span></span>';
    toggleBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (!host?.isTauri()) return;
      markSkillWorkflowActive();
      const nextEnabled = !skill.enabled;
      void invoke<InstalledSkillMeta[]>('skills_set_enabled', {
        id: skill.id,
        enabled: nextEnabled,
      })
        .then((nextList) => {
          installedSkills = Array.isArray(nextList) ? nextList : [];
          if (skill.id === 'cat-cafe' && !nextEnabled) {
            host?.onStopCafeDesktop?.();
          }
          if (skill.id === CAT_PIANO_SKILL_ID && !nextEnabled) {
            host?.onStopPianoDesktop?.();
          }
          renderSkillsList();
        })
        .catch((err) => {
          setStatus(String(err || 'Failed to toggle skill'), 'err');
        });
    });

    switchRow.append(metaWrap, toggleBtn);

    // Optional compact update strip when a newer version is available for this skill
    let updateStrip: HTMLDivElement | null = null;
    if (upd && upd.hasUpdate) {
      updateStrip = document.createElement('div');
      updateStrip.className = 'inline-skill-update-strip' + (upd.compatible ? '' : ' is-incompat');

      const copyWrap = document.createElement('div');
      copyWrap.className = 'inline-skill-update-copy';
      const titleSpan = document.createElement('span');
      titleSpan.className = 'inline-skill-update-title';
      titleSpan.textContent = upd.compatible
        ? t('menu.skill_update_available_title', { ver: upd.latestVersion })
        : t('menu.skill_update_incompat_title', { ver: upd.minClientVersion });

      const noteSpan = document.createElement('span');
      noteSpan.className = 'inline-skill-update-note';
      if (upd.compatible) {
        const localizedNote = pickLocalizedText(upd.changelog, '');
        noteSpan.textContent = localizedNote || t('menu.skill_update_default_note');
      } else {
        noteSpan.textContent = upd.incompatReason || t('menu.skill_update_default_note');
      }
      copyWrap.append(titleSpan, noteSpan);

      const ctaBtn = document.createElement('button');
      ctaBtn.type = 'button';
      ctaBtn.className = 'inline-skill-update-cta' + (upd.compatible ? '' : ' is-incompat');
      if (upd.compatible) {
        ctaBtn.disabled = isUpdatingThis;
        ctaBtn.textContent = isUpdatingThis
          ? t('menu.skill_updating_btn')
          : t('menu.skill_update_btn');
        ctaBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          void updateSingleSkill(skill.id);
        });
      } else {
        ctaBtn.textContent = t('menu.skill_upgrade_app_btn');
        ctaBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          host?.onCheckAppUpdate?.();
        });
      }

      updateStrip.append(copyWrap, ctaBtn);
    }

    // Optional Skill Dock pin toggle & placement switcher (bottom / top / drag-reset)
    let dockRow: HTMLDivElement | null = null;
    let dockPosRow: HTMLDivElement | null = null;
    if (supportsSkillDock(skill)) {
      const pinned = isSkillPinnedToDock(skill.id);
      const zh = getActiveLocale().toLowerCase().startsWith('zh');
      dockRow = document.createElement('div');
      dockRow.className = 'setting-row inline-skill-drawer-row inline-skill-dock-row';

      const dockMeta = document.createElement('span');
      dockMeta.className = 'inline-skill-drawer-meta';
      const dockLabel = document.createElement('span');
      dockLabel.className = 'setting-label';
      dockLabel.textContent = zh ? '贴猫铭牌常驻' : 'Pin Skill Dock';
      const dockHint = document.createElement('span');
      dockHint.className = 'inline-skill-code-tag';
      dockHint.textContent = zh ? '可直接按住拖动改位置，自动防遮挡' : 'Drag dock directly · auto-avoids bubbles';
      dockMeta.append(dockLabel, dockHint);

      const dockToggleBtn = document.createElement('button');
      dockToggleBtn.type = 'button';
      dockToggleBtn.className = 'inline-switch-btn inline-skill-toggle' + (pinned ? ' is-on' : '');
      dockToggleBtn.setAttribute('role', 'switch');
      dockToggleBtn.setAttribute('aria-checked', pinned ? 'true' : 'false');
      dockToggleBtn.title = zh ? '常驻实时状态铭牌（支持拖动改位置）' : 'Show live Skill Dock (draggable)';
      dockToggleBtn.innerHTML =
        '<span class="toggle-track" aria-hidden="true"><span class="toggle-thumb"></span></span>';
      dockToggleBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        markSkillWorkflowActive();
        const nextPinned = !isSkillPinnedToDock(skill.id);
        setSkillPinnedToDock(skill.id, nextPinned);
        if (host?.isTauri()) {
          void emit(SKILL_DOCK_EVENT_PIN, { skillId: skill.id, pinned: nextPinned }).catch(() => {});
        }
        renderSkillsList();
      });

      dockRow.append(dockMeta, dockToggleBtn);

      if (pinned) {
        const curPlace = loadSkillDockPlacement();
        dockPosRow = document.createElement('div');
        dockPosRow.className = 'setting-row inline-skill-drawer-row inline-skill-dock-pos-row';

        const posLabel = document.createElement('span');
        posLabel.className = 'setting-label';
        posLabel.textContent = zh
          ? curPlace.mode === 'custom'
            ? '铭牌位置（自定义）'
            : '铭牌默认位置'
          : curPlace.mode === 'custom'
            ? 'Dock Pos (Custom)'
            : 'Dock Position';

        const pills = document.createElement('div');
        pills.className = 'kb-pills';

        const applyPos = (next: SkillDockPlacement) => {
          markSkillWorkflowActive();
          const saved = saveSkillDockPlacement(next);
          if (host?.isTauri()) {
            void emit(SKILL_DOCK_EVENT_PLACEMENT, saved).catch(() => {});
          }
          renderSkillsList(true);
        };

        const btnBottom = document.createElement('button');
        btnBottom.type = 'button';
        btnBottom.className = 'kb-pill' + (curPlace.mode === 'bottom' ? ' active' : '');
        btnBottom.textContent = zh ? '下方' : 'Bottom';
        btnBottom.addEventListener('click', (ev) => {
          ev.stopPropagation();
          applyPos({ mode: 'bottom', rx: 0.5, ry: 0.94 });
        });

        const btnTop = document.createElement('button');
        btnTop.type = 'button';
        btnTop.className = 'kb-pill' + (curPlace.mode === 'top' ? ' active' : '');
        btnTop.textContent = zh ? '上方' : 'Top';
        btnTop.addEventListener('click', (ev) => {
          ev.stopPropagation();
          applyPos({ mode: 'top', rx: 0.5, ry: 0.12 });
        });

        pills.append(btnBottom, btnTop);
        dockPosRow.append(posLabel, pills);
      }
    }

    // Bottom row: Open panel button + 2-tap Uninstall button
    const actionRow = document.createElement('div');
    actionRow.className = 'inline-skill-drawer-actions';

    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'inline-skill-drawer-open-btn';
    openBtn.innerHTML =
      `<span>${t('menu.skill_open_btn')}</span>` +
      '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17L17 7"/><path d="M8 7h9v9"/></svg>';
    openBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      openSkillWindow();
    });

    const isConfirming = pendingDeleteSkillId === skill.id;
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'inline-skill-drawer-del-btn' + (isConfirming ? ' is-confirm' : '');
    delBtn.title = t('menu.skill_uninstall_title');
    const confirmLabel = getActiveLocale().toLowerCase().startsWith('zh') ? '确认删除?' : 'Confirm?';
    delBtn.innerHTML = isConfirming
      ? `<span>${confirmLabel}</span>`
      : `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg><span>${t('menu.skill_uninstall_title')}</span>`;
    delBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (!host?.isTauri()) return;
      markSkillWorkflowActive();
      if (pendingDeleteSkillId !== skill.id) {
        pendingDeleteSkillId = skill.id;
        if (pendingDeleteTimer !== null) window.clearTimeout(pendingDeleteTimer);
        pendingDeleteTimer = window.setTimeout(() => {
          pendingDeleteSkillId = null;
          pendingDeleteTimer = null;
          renderSkillsList();
        }, 3200);
        renderSkillsList();
        return;
      }
      pendingDeleteSkillId = null;
      openDrawerSkillId = null;
      if (pendingDeleteTimer !== null) {
        window.clearTimeout(pendingDeleteTimer);
        pendingDeleteTimer = null;
      }
      void invoke<InstalledSkillMeta[]>('skills_uninstall', { id: skill.id })
        .then((nextList) => {
          installedSkills = Array.isArray(nextList) ? nextList : [];
          if (skill.id === 'cat-cafe') {
            host?.onStopCafeDesktop?.();
          }
          if (skill.id === CAT_PIANO_SKILL_ID) {
            host?.onStopPianoDesktop?.();
          }
          renderSkillsList();
        })
        .catch((err) => {
          setStatus(String(err || 'Failed to uninstall skill'), 'err');
        });
    });

    actionRow.append(openBtn, delBtn);
    drawer.append(switchRow);
    if (updateStrip) drawer.append(updateStrip);
    if (dockRow) drawer.append(dockRow);
    if (dockPosRow) drawer.append(dockPosRow);
    drawer.append(actionRow);
    return drawer;
  };

  for (let i = 0; i < visibleSkills.length; i += 2) {
    const rowPair = visibleSkills.slice(i, i + 2);
    const isSingleRow = rowPair.length === 1;
    let openSkillInRow: { skill: InstalledSkillMeta; openFn: () => void } | null = null;

    for (const skill of rowPair) {
      const isDrawerOpen = openDrawerSkillId === skill.id;
      const isCatCafe = skill.id === 'cat-cafe';
      const isCatPiano = skill.id === CAT_PIANO_SKILL_ID;
      const cafeActiveNow = isCatCafe && Boolean(host?.isCafeActive?.());
      const pianoActiveNow = isCatPiano && Boolean(host?.isPianoActive?.());
      const nonCatBlocked =
        (isCatCafe && Boolean(host?.isNonCatBreed?.())) ||
        (isCatPiano && Boolean(host?.isPianoUnsupportedBreed?.()));
      const desktopModeActiveNow = cafeActiveNow || pianoActiveNow;

      const tile = document.createElement('div');
      tile.className =
        'interact-mode-tile inline-skill-tile' +
        (isSingleRow ? ' interact-mode-tile-wide' : '') +
        (skill.enabled ? '' : ' is-paused') +
        (desktopModeActiveNow && !nonCatBlocked ? ' is-active' : '') +
        (nonCatBlocked ? ' is-disabled' : '') +
        (isDrawerOpen ? ' is-drawer-open' : '');

      const openSkillWindow = () => {
        if (!host?.isTauri()) return;
        void invoke('skills_open_window', { id: skill.id }).catch((err) => {
          setStatus(String(err || t('menu.skill_open_failed')), 'err');
        });
      };

      const onTileMainClick = () => {
        if (!host?.isTauri()) return;
        if (isCatCafe) {
          if (!skill.enabled || nonCatBlocked) return;
          host.onToggleCafeDesktop?.();
          return;
        }
        if (isCatPiano) {
          if (!skill.enabled || nonCatBlocked) return;
          host.onTogglePianoDesktop?.();
          return;
        }
        // 电摇这类“导入即动作”的技能：点卡片本体直接触发宠物动作，不弹窗
        if (skill.code === 'KCS-PUBG-DIANYAO') {
          if (!skill.enabled) return;
          void invoke('skill_trigger_pet_action', { action: 'dianyao' }).catch((err) => {
            setStatus(String(err || t('menu.skill_open_failed')), 'err');
          });
          return;
        }
        openSkillWindow();
      };

      const mainBtn = document.createElement('button');
      mainBtn.type = 'button';
      mainBtn.className = 'interact-tile-main';
      mainBtn.disabled = nonCatBlocked;
      mainBtn.title = isCatCafe
        ? cafeActiveNow
          ? '退出 3D 猫猫咖啡厅'
          : '进入 3D 猫猫咖啡厅'
        : isCatPiano
          ? pianoActiveNow
            ? '退出 3D 猫猫钢琴厅'
            : '进入 3D 猫猫钢琴厅'
          : t('menu.skill_open_title');
      mainBtn.addEventListener('click', onTileMainClick);

      const iconWrap = document.createElement('span');
      iconWrap.className = 'interact-tile-icon inline-skill-tile-icon';
      if (skill.iconSvg && skill.iconSvg.trim().startsWith('<svg')) {
        iconWrap.innerHTML = skill.iconSvg;
      } else {
        iconWrap.textContent = '✨';
      }

      const textWrap = document.createElement('span');
      textWrap.className = 'interact-tile-text';

      const titleEl = document.createElement('span');
      titleEl.className = 'interact-tile-title';
      titleEl.textContent =
        isCatCafe && cafeActiveNow
          ? getActiveLocale().toLowerCase().startsWith('zh')
            ? '退出咖啡厅'
            : 'Exit Café'
          : isCatPiano && pianoActiveNow
            ? getActiveLocale().toLowerCase().startsWith('zh')
              ? '退出钢琴厅'
              : 'Exit Piano'
            : pickLocalizedText(skill.name, skill.code);

      const subEl = document.createElement('span');
      subEl.className = 'interact-tile-sub';
      const hasActivityPerm = skill.permissions.includes('activity.daily_stats');
      if (isCatCafe) {
        const cups = host?.getCafeTodayCups?.() ?? 0;
        const isZh = getActiveLocale().toLowerCase().startsWith('zh');
        if (nonCatBlocked) {
          subEl.textContent = isZh ? '暂不支持当前角色' : 'Character unsupported';
        } else if (!skill.enabled) {
          subEl.textContent = t('menu.skill_sub_paused');
        } else if (cafeActiveNow) {
          subEl.textContent = isZh ? `营业中 · 今日 ${cups} 杯` : `Brewing · ${cups} cups`;
        } else if (cups > 0) {
          subEl.textContent = isZh ? `今日 ${cups} 杯 · 进吧台` : `${cups} cups · Open`;
        } else {
          subEl.textContent = isZh ? '3D 手冲拉花吧台' : '3D Barista Counter';
        }
      } else if (isCatPiano) {
        const loc = getActiveLocale();
        const pieceTitle = (host?.getPianoPieceTitle?.() || '').trim();
        if (nonCatBlocked) {
          subEl.textContent = getCatPianoTileSubText(loc, 'unsupported');
        } else if (!skill.enabled) {
          subEl.textContent = t('menu.skill_sub_paused');
        } else if (pianoActiveNow) {
          subEl.textContent = pieceTitle
            ? getCatPianoTileSubText(loc, 'playing', pieceTitle)
            : getCatPianoTileSubText(loc, 'playingExit');
        } else {
          subEl.textContent = getCatPianoTileSubText(loc, 'def');
        }
      } else if (hasActivityPerm && skill.enabled && todayActivity) {
        const kStr = todayActivity.totalKeys.toLocaleString();
        subEl.textContent = todayActivity.clockOutAt
          ? t('menu.skill_sub_clocked_out', { keys: kStr, time: todayActivity.clockOutAt })
          : t('menu.skill_sub_today_keys', { keys: kStr });
      } else if (skill.enabled) {
        subEl.textContent = t('menu.skill_sub_active');
      } else {
        subEl.textContent = t('menu.skill_sub_paused');
      }

      textWrap.append(titleEl, subEl);
      mainBtn.append(iconWrap, textWrap);

      // Right-side chevron button (exact same UI & interaction as Fishing / Treat tiles!)
      const updForTile = skillUpdatesMap.get(skill.id);
      const gearBtn = document.createElement('button');
      gearBtn.type = 'button';
      gearBtn.className = 'interact-tile-gear' + (isDrawerOpen ? ' is-open' : '');
      gearBtn.setAttribute('aria-expanded', isDrawerOpen ? 'true' : 'false');
      gearBtn.title =
        updForTile && updForTile.hasUpdate
          ? `${t('menu.tile_settings_title')} · ${t('menu.skill_update_available_title', { ver: updForTile.latestVersion })}`
          : t('menu.tile_settings_title');
      gearBtn.setAttribute('aria-label', gearBtn.title);
      gearBtn.innerHTML =
        '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"></path></svg>' +
        (updForTile && updForTile.hasUpdate
          ? `<span class="skill-gear-update-dot${updForTile.compatible ? '' : ' is-incompat'}" aria-hidden="true"></span>`
          : '');
      gearBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        markSkillWorkflowActive();
        pendingDeleteSkillId = null;
        openDrawerSkillId = openDrawerSkillId === skill.id ? null : skill.id;
        renderSkillsList();
      });

      tile.append(mainBtn, gearBtn);
      listEl.appendChild(tile);

      if (isDrawerOpen) {
        openSkillInRow = { skill, openFn: openSkillWindow };
      }
    }

    if (openSkillInRow) {
      listEl.appendChild(createDrawerEl(openSkillInRow.skill, openSkillInRow.openFn));
    }
  }

  host?.onLayoutChanged?.();
}

export async function checkInlineSkillUpdates(force = false, silent = false): Promise<void> {
  if (!host?.isTauri() || checkingUpdates) return;
  checkingUpdates = true;
  renderSkillsHeaderActions();
  try {
    const res = await invoke<SkillUpdateCheckResult>('skills_check_updates', { force });
    applyUpdateCheckResult(res);
    if (!silent) {
      if (res.availableCount > 0) {
        setStatus(
          t('menu.skill_check_found', { count: String(res.availableCount) }),
          'ok',
          2600,
        );
      } else {
        setStatus(t('menu.skill_check_uptodate'), 'info', 2200);
      }
    }
  } catch (err) {
    if (!silent) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatus(msg || t('menu.skill_check_failed'), 'err', 3200);
    }
  } finally {
    checkingUpdates = false;
    renderSkillsHeaderActions();
    renderSkillsList();
  }
}

async function updateSingleSkill(skillId: string): Promise<void> {
  if (!host?.isTauri() || updatingAll || updatingSkillIds.has(skillId)) return;
  markSkillWorkflowActive();
  updatingSkillIds.add(skillId);
  renderSkillsHeaderActions();
  renderSkillsList(true);
  try {
    const res = await invoke<SkillInstallResult>('skills_update_one', { id: skillId });
    installedSkills = Array.isArray(res.installed) ? res.installed : installedSkills;
    syncUpdateMapWithInstalled();
    const skillName = pickLocalizedText(res.skill?.name, res.skill?.code || skillId);
    setStatus(
      t('menu.skill_update_ok', { name: skillName, ver: res.skill?.version || '' }),
      'ok',
      2600,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    setStatus(t('menu.skill_update_failed', { err: msg }), 'err', 3600);
  } finally {
    updatingSkillIds.delete(skillId);
    renderSkillsHeaderActions();
    renderSkillsList(true);
  }
}

async function updateAllCompatibleSkills(): Promise<void> {
  if (!host?.isTauri() || updatingAll || checkingUpdates) return;
  markSkillWorkflowActive();
  updatingAll = true;
  renderSkillsHeaderActions();
  renderSkillsList(true);
  try {
    const res = await invoke<SkillBatchUpdateResult>('skills_update_all');
    installedSkills = Array.isArray(res.installed) ? res.installed : installedSkills;
    applyUpdateCheckResult(res.remaining);
    if (res.updatedIds.length > 0 && res.failed.length === 0) {
      setStatus(
        t('menu.skill_update_all_ok', { count: String(res.updatedIds.length) }),
        'ok',
        2600,
      );
    } else if (res.failed.length > 0) {
      setStatus(
        t('menu.skill_update_failed', { err: res.failed[0]?.error || '' }),
        'err',
        3600,
      );
    } else {
      setStatus(t('menu.skill_check_uptodate'), 'info', 2200);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    setStatus(t('menu.skill_update_failed', { err: msg }), 'err', 3600);
  } finally {
    updatingAll = false;
    renderSkillsHeaderActions();
    renderSkillsList(true);
  }
}

export async function refreshInlineSkills(): Promise<void> {
  if (!host?.isTauri()) return;
  try {
    const [list, cachedUpdates] = await Promise.all([
      invoke<InstalledSkillMeta[]>('skills_list'),
      invoke<SkillUpdateCheckResult | null>('skills_get_cached_updates').catch(() => null),
    ]);
    installedSkills = Array.isArray(list) ? list : [];
    if (cachedUpdates) {
      const nextMap = new Map<string, SkillUpdateItem>();
      for (const item of cachedUpdates.updates || []) {
        if (item && item.id && item.hasUpdate) nextMap.set(item.id, item);
      }
      skillUpdatesMap = nextMap;
    } else {
      syncUpdateMapWithInstalled();
    }
    const hasActivity = installedSkills.some(
      (s) => s.enabled && s.permissions.includes('activity.daily_stats'),
    );
    if (hasActivity) {
      todayActivity = await invoke<DailyActivityMini>('activity_get_day', { date: null }).catch(
        () => null,
      );
    } else {
      todayActivity = null;
    }
    renderSkillsList();
  } catch {
    // ignore
  }
}

export async function installSkillCodeFromInput(rawCode?: string): Promise<void> {
  if (!host?.isTauri() || installing) return;
  const code = (rawCode ?? codeInputEl?.value ?? '').trim();
  if (!code) {
    setStatus(t('menu.skill_code_empty'), 'err');
    return;
  }
  installing = true;
  markSkillWorkflowActive();
  if (importSubmitBtn) importSubmitBtn.disabled = true;
  setStatus(t('menu.skill_installing'), 'info');
  try {
    const res = await invoke<SkillInstallResult>('skills_install', { code });
    markSkillWorkflowActive();
    host?.onSwitchToInteractTab?.();
    installedSkills = Array.isArray(res.installed) ? res.installed : [];
    todayActivity = await invoke<DailyActivityMini>('activity_get_day', { date: null }).catch(
      () => null,
    );
    renderSkillsList();
    if (codeInputEl) codeInputEl.value = '';
    const skillName = pickLocalizedText(res.skill?.name, res.skill?.code || code);
    setStatus(
      t('menu.skill_install_ok', {
        name: skillName,
        source: res.mirrorUsed || 'local',
      }),
      'ok',
    );
    window.setTimeout(() => {
      if (importDrawerEl) importDrawerEl.classList.add('hidden');
      importToggleBtn?.classList.remove('is-open');
      setStatus('');
      host?.onLayoutChanged?.();
    }, 1800);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    setStatus(msg || t('menu.skill_install_failed'), 'err');
  } finally {
    installing = false;
    if (importSubmitBtn) importSubmitBtn.disabled = false;
  }
}

export function openSkillImportWithCode(code: string): void {
  host?.onSwitchToInteractTab?.();
  if (importDrawerEl) importDrawerEl.classList.remove('hidden');
  importToggleBtn?.classList.add('is-open');
  if (codeInputEl) {
    codeInputEl.value = code;
    codeInputEl.focus();
  }
  host?.onLayoutChanged?.();
  void installSkillCodeFromInput(code);
}

export function isSkillTextInputFocused(): boolean {
  const active = document.activeElement;
  return Boolean(active && codeInputEl && active === codeInputEl);
}

export function initInlineSkills(nextHost: InlineSkillsHost): void {
  host = nextHost;
  sectionEl = document.getElementById('inline-skills-section');
  countEl = document.getElementById('inline-skills-count');
  listEl = document.getElementById('inline-skills-list');
  updateAllBtn = document.getElementById('btn-inline-skills-update-all') as HTMLButtonElement | null;
  checkUpdatesBtn = document.getElementById('btn-inline-skills-check-updates') as HTMLButtonElement | null;
  openPlazaBtn = document.getElementById('btn-inline-open-skills') as HTMLButtonElement | null;
  importToggleBtn = document.getElementById('btn-inline-skill-import-toggle') as HTMLButtonElement | null;
  importDrawerEl = document.getElementById('inline-skill-import-drawer');
  codeInputEl = document.getElementById('inline-skill-code-input') as HTMLInputElement | null;
  importSubmitBtn = document.getElementById('btn-inline-skill-import') as HTMLButtonElement | null;
  statusEl = document.getElementById('inline-skill-status');

  const localStatusEl = document.getElementById('inline-local-skill-status');
  const localSkillFileEl = document.getElementById('local-skill-json-file') as HTMLInputElement | null;
  const showLocalStatus = (msg: string, kind: 'info' | 'ok' | 'err' = 'info') => {
    if (!localStatusEl) return;
    localStatusEl.textContent = msg;
    localStatusEl.dataset.kind = kind;
    localStatusEl.classList.remove('hidden');
  };
  document.getElementById('btn-local-skill-template')?.addEventListener('click', () => {
    void navigator.clipboard.writeText(LOCAL_SKILL_TEMPLATE).then(
      () => showLocalStatus('技能模板提示词已复制。把你的想法发给 AI，按提示生成技能 JSON 后点「导入技能 JSON」。', 'ok'),
      () => showLocalStatus('剪贴板不可用，请手动复制模板。', 'err'),
    );
  });
  document.getElementById('btn-local-skill-import')?.addEventListener('click', () => {
    void invoke('set_wardrobe_keep_open', { keep: true }).catch(() => {});
    localSkillFileEl?.click();
  });
  localSkillFileEl?.addEventListener('change', () => {
    const file = localSkillFileEl.files?.[0];
    if (!file) return;
    void file
      .text()
      .then(async (raw) => {
        await invoke('import_local_skill', { rawPack: raw });
        // 离线技能可在 manifest.autoRun 里声明导入即执行的动作，不打开技能窗口
        try {
          const parsed = JSON.parse(raw) as {
            id?: string;
            manifest?: { autoRun?: string; autoRunClip?: unknown };
          };
          // 导入的技能默认固定到悬浮 dock，确保用户自己导入的技能也有图标
          if (parsed.id) setSkillPinnedToDock(parsed.id, true);
          const autoRun = parsed.manifest?.autoRun?.trim();
          if (autoRun) {
            await invoke('skill_trigger_pet_action', { action: autoRun });
            showLocalStatus(`技能已导入，宠物正在执行「${autoRun}」。`, 'ok');
            return;
          }
          // clip 示范技能：导入即播放自定义动作，不弹窗
          if (parsed.manifest?.autoRunClip) {
            await emit('kuro-skill-autorun-clip', { clip: parsed.manifest.autoRunClip });
            showLocalStatus('技能已导入，宠物正在播放自定义动作。', 'ok');
            return;
          }
        } catch {
          // 导入已成功，autoRun 解析失败只影响自动执行
        }
        showLocalStatus('技能已导入并启用，可在下方技能列表里打开查看。', 'ok');
      })
      .catch((err) => showLocalStatus(`导入失败：${String(err)}`, 'err'))
      .finally(() => {
        void invoke('set_wardrobe_keep_open', { keep: false }).catch(() => {});
      });
    localSkillFileEl.value = '';
  });

  updateAllBtn?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    void updateAllCompatibleSkills();
  });

  checkUpdatesBtn?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    markSkillWorkflowActive();
    void checkInlineSkillUpdates(true, false);
  });

  // Guard against mid-click DOM rebuilds (e.g. Focus Fishing IPC broadcasts on mousedown)
  // that would otherwise detach the pressed <button> before mouseup/click fires (#269).
  const releasePointerGuard = () => {
    if (!pointerPressedInSkillsList) return;
    pointerPressedInSkillsList = false;
    if (pointerGuardFallbackTimer !== null) {
      window.clearTimeout(pointerGuardFallbackTimer);
      pointerGuardFallbackTimer = null;
    }
    if (deferredSkillsRender) {
      deferredSkillsRender = false;
      window.setTimeout(() => renderSkillsList(), 0);
    }
  };
  listEl?.addEventListener('pointerdown', () => {
    pointerPressedInSkillsList = true;
    if (pointerGuardFallbackTimer !== null) window.clearTimeout(pointerGuardFallbackTimer);
    pointerGuardFallbackTimer = window.setTimeout(releasePointerGuard, 1500);
  });
  window.addEventListener('pointerup', releasePointerGuard, true);
  window.addEventListener('pointercancel', releasePointerGuard, true);
  window.addEventListener('blur', releasePointerGuard);

  openPlazaBtn?.addEventListener('click', () => {
    markSkillWorkflowActive();
    if (!host?.isTauri()) {
      // 离线版：不打开外部技能广场
      return;
    }
    void invoke('skills_open_plaza_url').catch(() => {});
  });

  importToggleBtn?.addEventListener('click', () => {
    if (!importDrawerEl) return;
    const willOpen = importDrawerEl.classList.contains('hidden');
    if (willOpen) markSkillWorkflowActive();
    importDrawerEl.classList.toggle('hidden', !willOpen);
    importToggleBtn?.classList.toggle('is-open', willOpen);
    if (willOpen) {
      setStatus('');
      window.setTimeout(() => codeInputEl?.focus(), 30);
    }
    host?.onLayoutChanged?.();
  });

  importSubmitBtn?.addEventListener('click', () => {
    void installSkillCodeFromInput();
  });

  codeInputEl?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      void installSkillCodeFromInput();
    }
  });

  if (host.isTauri()) {
    void refreshInlineSkills().then(() => {
      void checkInlineSkillUpdates(false, true);
    });
    onLocaleChange(() => renderSkillsList(true));
    void listen<InstalledSkillMeta[]>('kuro-skills-updated', (ev) => {
      if (Array.isArray(ev.payload)) {
        installedSkills = ev.payload;
        syncUpdateMapWithInstalled();
        renderSkillsList();
      }
    });
    void listen<SkillUpdateCheckResult>('kuro-skills-updates-available', (ev) => {
      if (ev.payload && typeof ev.payload === 'object') {
        applyUpdateCheckResult(ev.payload);
      }
    });
  }
}
