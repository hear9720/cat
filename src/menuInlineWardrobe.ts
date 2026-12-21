import { invoke } from '@tauri-apps/api/core';
import { openSkillImportWithCode } from './menuInlineSkills';
import {
  isNonCatBreedId,
  isPlazaAccessorySlotSupportedForBreed,
  supportsAnyPlazaAccessories,
} from './catSkins';
import {
  DEFAULT_PLAZA_BASE_URL,
  normalizePlazaBaseUrl,
  openPackageInStudioWeb,
  resolveAccessoryCodeAsync,
  resolveAdoptCode,
} from './wardrobeCodec';
import { renderPlazaAccessorySvg } from './wardrobeThumbSvgs';
import {
  cloneWardrobeData,
  createEmptyLoadout,
  type AccessoryLoadout,
  type AccessoryPackageSpec,
  type AccessorySlot,
  type AccessoryTabSlot,
  type PlazaAdoptPackage,
  type WardrobeImportedAccessory,
  type WardrobeImportedSkin,
  type WardrobeSkinAssets,
  type WardrobeState,
} from './wardrobeTypes';

export const OFFLINE_SKIN_TEMPLATE = JSON.stringify(
  {
    _提示词: [
      '你是 KuroCat 离线角色生成器。用户会提供一张宠物照片，目标是做出贴合他家宠物的角色。',
      '只输出一个合法 JSON 对象，不要 Markdown、不要解释、不要代码块；不要引用任何 http(s) 网址。',
      '【默认：参数化皮肤】不要 characterKind/glb3d/procedural3d 字段（省略它们）。这种角色复用内置猫模型，能完整动画、能戴帽子/饰品，体验跟官方角色一致。',
      '仔细看照片，逐项提取并填写下面的 skin 字段：',
      '  furColor 主体毛色、furSecondaryColor 次色；pattern 选 solid/bicolor/tuxedo/tabby/calico/siamese/shaded；',
      '  maskColor 面罩色、earOuterColor/earInnerColor 耳朵内外色、tailColor 尾巴色、tailFluffy/tailStyle；布偶重点色用 faceMaskStyle:"invertedV" + maskInnerColor 内圈深色，forearmSpotY(0..1 越小越靠上) 调前臂深色斑位置；',
      '  eyeColorTop/eyeColorBottom 眼睛颜色、noseColor 鼻色、pupilShape 瞳孔；',
      '  faceShape 选 round/square/wide/fox/oval/yuumi、headWidth/earScale/eyeSpacing 等轮廓参数。',
      '颜色一律用 #RRGGBB，尽量从照片取样，不要凭印象。拿不准的字段可省略，让内置默认值兜底。',
      'accessories 可按需填 headTop/face/neck 的饰品 id，不需要就留 null。',
      'dimensions 填 ["3d","2d"]、preferredMode 填 "3d"，保持 kind/schemaVersion 不变，按照片改 title/id/skin。',
      '【可选：照片级静态模型】若用户明确要 1:1 还原照片、能接受静态无饰品，才用 glb3d：删掉 dimensions 的 "2d"、preferredMode 改 "3d"，加 characterKind:"glb_3d" 和 glb3d 对象。用图像转 3D 从照片生成带纹理 GLB，压缩到 15 MB 内（贴图 768~1024、JPEG），转 base64 填 glb3d.dataUrl（data:model/gltf-binary;base64, 开头），并检查没有悬空黑块。',
      '两种方式不要混用：参数化皮肤不要带 glb3d，glb3d 方式不要写一堆参数化字段。',
    ].join('\n'),
    kind: 'kurocat_skin_package',
    schemaVersion: 1,
    id: 'my-pet',
    shortCode: 'KC-PETAI',
    title: '我家宠物',
    author: '我',
    description: '由 AI 根据宠物照片提取特征生成，纯本地离线角色',
    dimensions: ['3d', '2d'],
    preferredMode: '3d',
    skin: {
      id: 'my-pet',
      name: '我家宠物',
      emoji: '🐱',
      furColor: '#f6f2eb',
      furSecondaryColor: '#d9cfc2',
      pattern: 'bicolor',
      maskColor: '#8a7d73',
      earOuterColor: '#8a7d73',
      earInnerColor: '#d8b3ad',
      tailColor: '#7d7168',
      tailFluffy: true,
      eyeColorTop: '#6fa8d6',
      eyeColorBottom: '#2d6b9e',
      noseColor: '#c08e95',
      faceShape: 'yuumi',
    },
    accessories: { headTop: null, face: null, neck: null },
  },
  null,
  2,
);

interface AccessoryDefaultMeta {
  name: string;
  recolorable: boolean;
  defaultColor: string;
  defaultAccent: string;
}

const ACCESSORY_DEFAULTS: Record<string, AccessoryDefaultMeta> = {
  'witch-hat': { name: '星夜小巫师帽', recolorable: true, defaultColor: '#2d214a', defaultAccent: '#f5c842' },
  beret: { name: '法式奶油贝雷帽', recolorable: true, defaultColor: '#c44552', defaultAccent: '#f5d27a' },
  sprout: { name: '幸运小发芽', recolorable: true, defaultColor: '#66cc52', defaultAccent: '#b4f06c' },
  halo: { name: '浮空天使光环', recolorable: true, defaultColor: '#ffe066', defaultAccent: '#fff6c2' },
  'straw-hat': { name: '夏日海风草帽', recolorable: true, defaultColor: '#e9c87b', defaultAccent: '#d9483b' },
  'fish-clip': { name: '招财小鱼发卡', recolorable: true, defaultColor: '#48b8e8', defaultAccent: '#ffe27a' },
  'chef-hat': { name: '小主厨高帽', recolorable: true, defaultColor: '#f8f9fc', defaultAccent: '#e2e6f0' },
  'bucket-hat': { name: '软萌奶酪渔夫帽', recolorable: true, defaultColor: '#f0d89c', defaultAccent: '#c45b47' },
  'pixel-shades': { name: '大佬像素黑超墨镜', recolorable: false, defaultColor: '#111218', defaultAccent: '#ffffff' },
  'round-glasses': { name: '学霸金丝圆框眼镜', recolorable: false, defaultColor: '#e6be5a', defaultAccent: '#9fdcff' },
  'heart-blush': { name: '星光爱心腮红贴', recolorable: false, defaultColor: '#ff7fa8', defaultAccent: '#ffe27a' },
  'red-bowtie': { name: '绅士丝绒蝴蝶领结', recolorable: true, defaultColor: '#d93b48', defaultAccent: '#f5c842' },
};

const SLOT_LABELS: Record<AccessoryTabSlot, string> = {
  headTop: '头顶',
  face: '脸部',
  neck: '颈部',
  headset: '耳机',
};

const SLOT_ORDER: readonly AccessoryTabSlot[] = ['headTop', 'face', 'neck', 'headset'];

const ICON_PEN_SVG = `<svg width="10.5" height="10.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>`;
const ICON_DELETE_SVG = `<svg width="10.5" height="10.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>`;
const ICON_ADJUST_SVG = `<svg width="10.5" height="10.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="7" x2="20" y2="7"/><circle cx="9" cy="7" r="2"/><line x1="4" y1="17" x2="20" y2="17"/><circle cx="15" cy="17" r="2"/></svg>`;
const ICON_UNEQUIP_SVG = `<svg width="10.5" height="10.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="2" y1="2" x2="22" y2="22"/></svg>`;

export interface InlineWardrobeHost {
  isTauri: () => boolean;
  getCatBreed: () => string;
  getRenderMode: () => '2d' | '3d';
  onAppliedSkin?: (nextSettings: unknown, nextWardrobe: WardrobeState) => void;
  onRefreshRequested?: () => Promise<void>;
  onRevealImportedSkins?: (opts?: { pinnedFirst?: boolean }) => void;
}

let host: InlineWardrobeHost | null = null;
let wardrobe: WardrobeState = {
  plazaBaseUrl: DEFAULT_PLAZA_BASE_URL,
  activeAccessories: createEmptyLoadout(),
  activeAssetSkinId: null,
  importedSkins: [],
  importedAccessories: [],
};

let adjDockOpen = false;
let selectedAdjSlot: AccessoryTabSlot | null = null;
let adjCommitTimer: number | null = null;
let lastRenderedSkinsSig = '';
let lastRenderedAccSig = '';
const inlineStickerThumbCache = new Map<string, string | null>();
const inlineStickerThumbPending = new Set<string>();
const inlineStickerThumbTimestamps = new Map<string, number>();
const inlineCustomThumbCache = new Map<string, string | null>();
const inlineCustomThumbPending = new Set<string>();
const inlineCustomThumbTimestamps = new Map<string, number>();

function applyInlineStickerThumbImg(iconWrap: HTMLElement, src: string, fallbackSvg: string): void {
  const img = document.createElement('img');
  img.src = src;
  img.alt = '';
  img.draggable = false;
  img.style.width = '19px';
  img.style.height = '19px';
  img.style.objectFit = 'contain';
  img.style.display = 'block';
  img.style.borderRadius = '3px';
  img.onerror = () => {
    iconWrap.innerHTML = fallbackSvg;
  };
  iconWrap.innerHTML = '';
  iconWrap.appendChild(img);
}

function ensureInlineStickerThumb(item: WardrobeImportedAccessory): void {
  if (!host?.isTauri() || !item.hasCommunitySpec || item.communityMode !== 'sticker_2d') return;
  const key = item.accessoryId;
  const prevTs = inlineStickerThumbTimestamps.get(key);
  if (prevTs !== undefined && prevTs !== item.importedAt) {
    inlineStickerThumbCache.delete(key);
  }
  inlineStickerThumbTimestamps.set(key, item.importedAt);
  if (inlineStickerThumbCache.has(key) || inlineStickerThumbPending.has(key)) return;
  inlineStickerThumbPending.add(key);
  void invoke<AccessoryPackageSpec | null>('get_wardrobe_accessory_spec', { id: key })
    .then((spec) => {
      const url =
        spec?.mode === 'sticker_2d'
          ? (spec.sticker?.dataUrl || spec.sticker?.url || '').trim() || null
          : null;
      inlineStickerThumbCache.set(key, url);
      if (url && accListEl) {
        const fallbackSvg = renderPlazaAccessorySvg(item.accessoryId, item.color, item.accent);
        const slots = accListEl.querySelectorAll<HTMLElement>('[data-inline-acc-thumb]');
        slots.forEach((slot) => {
          if (slot.dataset.inlineAccThumb === key) {
            applyInlineStickerThumbImg(slot, url, fallbackSvg);
          }
        });
      }
    })
    .catch(() => {
      inlineStickerThumbCache.set(key, null);
    })
    .finally(() => {
      inlineStickerThumbPending.delete(key);
    });
}

function inlineCustomThumbKey(item: WardrobeImportedAccessory): string {
  return `custom:${item.sourceSkinId || ''}:${item.slot}`;
}

function ensureInlineCustomThumb(item: WardrobeImportedAccessory): void {
  if (!host?.isTauri() || !item.hasCustomImage || !item.sourceSkinId) return;
  const key = inlineCustomThumbKey(item);
  const prevTs = inlineCustomThumbTimestamps.get(key);
  if (prevTs !== undefined && prevTs !== item.importedAt) {
    inlineCustomThumbCache.delete(key);
  }
  inlineCustomThumbTimestamps.set(key, item.importedAt);
  if (inlineCustomThumbCache.has(key) || inlineCustomThumbPending.has(key)) return;
  inlineCustomThumbPending.add(key);
  void invoke<WardrobeSkinAssets>('get_wardrobe_skin_assets', { id: item.sourceSkinId })
    .then((assets) => {
      const url = (assets?.customSlotAccessories?.[item.slot]?.dataUrl || '').trim() || null;
      inlineCustomThumbCache.set(key, url);
      if (url && accListEl) {
        const fallbackSvg = renderPlazaAccessorySvg(item.slot === 'headset' ? 'headset' : 'fish-clip', '#d4f044', '#52f7d4');
        const slots = accListEl.querySelectorAll<HTMLElement>('[data-inline-acc-thumb]');
        slots.forEach((slot) => {
          if (slot.dataset.inlineAccThumb === key) {
            applyInlineStickerThumbImg(slot, url, fallbackSvg);
          }
        });
      }
    })
    .catch(() => {
      inlineCustomThumbCache.set(key, null);
    })
    .finally(() => {
      inlineCustomThumbPending.delete(key);
    });
}

const INLINE_ACC_COLLAPSED_KEY = 'kurocat_inline_acc_collapsed';
let inlineAccCollapsed = (() => {
  try {
    return window.localStorage.getItem(INLINE_ACC_COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
})();

function setInlineAccCollapsed(next: boolean): void {
  inlineAccCollapsed = next;
  try {
    window.localStorage.setItem(INLINE_ACC_COLLAPSED_KEY, next ? '1' : '0');
  } catch {
    // ignore
  }
}

const INLINE_SKINS_COLLAPSED_KEY = 'kurocat_inline_skins_collapsed';
let inlineSkinsCollapsed = (() => {
  try {
    return window.localStorage.getItem(INLINE_SKINS_COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
})();

function setInlineSkinsCollapsed(next: boolean): void {
  inlineSkinsCollapsed = next;
  try {
    window.localStorage.setItem(INLINE_SKINS_COLLAPSED_KEY, next ? '1' : '0');
  } catch {
    // ignore
  }
}

// Cached DOM elements
const skinDrawerEl = document.getElementById('inline-skin-import-drawer') as HTMLDivElement | null;
const btnSkinToggleEl = document.getElementById('btn-inline-skin-import-toggle') as HTMLButtonElement | null;
const skinCodeInputEl = document.getElementById('inline-skin-code-input') as HTMLInputElement | null;
const btnSkinImportEl = document.getElementById('btn-inline-skin-import') as HTMLButtonElement | null;
const skinFileInputEl = document.getElementById('inline-skin-json-file') as HTMLInputElement | null;
const btnSkinTemplateEl = document.getElementById('btn-inline-skin-template') as HTMLButtonElement | null;
const skinStatusEl = document.getElementById('inline-skin-status') as HTMLDivElement | null;

const importedSkinsWrapEl = document.getElementById('inline-imported-skins-wrap') as HTMLDivElement | null;
const btnSkinsCollapseEl = document.getElementById('btn-inline-skins-collapse') as HTMLButtonElement | null;
const importedSkinsSummaryEl = document.getElementById('inline-imported-skins-summary') as HTMLSpanElement | null;
const importedSkinsCountEl = document.getElementById('inline-imported-skins-count') as HTMLSpanElement | null;
const importedSkinsListEl = document.getElementById('inline-imported-skins-list') as HTMLDivElement | null;

const noncatGearNoteEl = document.getElementById('menu-noncat-gear-note') as HTMLDivElement | null;
const plazaAccSectionEl = document.getElementById('inline-plaza-acc-section') as HTMLElement | null;
const btnAccCollapseEl = document.getElementById('btn-inline-acc-collapse') as HTMLButtonElement | null;
const accWornSummaryEl = document.getElementById('inline-acc-worn-summary') as HTMLSpanElement | null;
const accCountEl = document.getElementById('inline-acc-count') as HTMLSpanElement | null;
const btnAccClearEl = document.getElementById('btn-inline-acc-clear') as HTMLButtonElement | null;
const btnAccToggleEl = document.getElementById('btn-inline-acc-import-toggle') as HTMLButtonElement | null;
const accDrawerEl = document.getElementById('inline-acc-import-drawer') as HTMLDivElement | null;
const accCodeInputEl = document.getElementById('inline-acc-code-input') as HTMLInputElement | null;
const btnAccImportEl = document.getElementById('btn-inline-acc-import') as HTMLButtonElement | null;
const accStatusEl = document.getElementById('inline-acc-status') as HTMLDivElement | null;
const accListEl = document.getElementById('inline-acc-list') as HTMLDivElement | null;
const accEmptyEl = document.getElementById('inline-acc-empty') as HTMLDivElement | null;

const adjDockEl = document.getElementById('inline-acc-adjust-dock') as HTMLDivElement | null;
const adjNameEl = document.getElementById('m-adj-name') as HTMLElement | null;
const adjSlotPillsEl = document.getElementById('m-adj-slot-pills') as HTMLDivElement | null;
const adjColorRowEl = document.getElementById('m-adj-color-row') as HTMLDivElement | null;
const adjPrimaryColorEl = document.getElementById('m-adj-primary-color') as HTMLInputElement | null;
const adjAccentColorEl = document.getElementById('m-adj-accent-color') as HTMLInputElement | null;
const adjResetColorBtnEl = document.getElementById('btn-m-adj-reset-color') as HTMLButtonElement | null;
const adjUnequipBtnEl = document.getElementById('btn-m-adj-unequip') as HTMLButtonElement | null;
const adjResetTfBtnEl = document.getElementById('btn-m-adj-reset-tf') as HTMLButtonElement | null;
const adjXEl = document.getElementById('m-adj-x') as HTMLInputElement | null;
const adjYEl = document.getElementById('m-adj-y') as HTMLInputElement | null;
const adjScaleEl = document.getElementById('m-adj-scale') as HTMLInputElement | null;
const adjXValEl = document.getElementById('m-adj-x-val') as HTMLElement | null;
const adjYValEl = document.getElementById('m-adj-y-val') as HTMLElement | null;
const adjScaleValEl = document.getElementById('m-adj-scale-val') as HTMLElement | null;

function showStatus(el: HTMLElement | null, text: string, kind: 'ok' | 'err' | 'info' = 'info'): void {
  if (!el) return;
  el.textContent = text;
  el.dataset.kind = kind;
  el.classList.remove('hidden');
}

function getActiveDim(): '2d' | '3d' {
  const breedId = host?.getCatBreed();
  if (breedId === 'naiwa') return '3d';
  if (breedId === 'dafeiyu') return '2d';
  const curImp = (wardrobe.importedSkins || []).find((s) => s.id === breedId);
  if (curImp?.hasSprite2D || curImp?.characterKind === 'sprite_2d') return '2d';
  if (
    curImp?.hasProcedural3D ||
    curImp?.hasGlb3D ||
    curImp?.characterKind === 'procedural_3d' ||
    curImp?.characterKind === 'glb_3d'
  ) {
    return '3d';
  }
  return host?.getRenderMode() === '2d' ? '2d' : '3d';
}

function accessoryMatchesDim(item: WardrobeImportedAccessory, dim: '2d' | '3d'): boolean {
  if (item.dimension === '2d' || item.dimension === '3d') return item.dimension === dim;
  if (item.sourceSkinId) {
    const src = (wardrobe.importedSkins || []).find((s) => s.id === item.sourceSkinId);
    if (src) {
      if (dim === '2d') {
        return (
          Boolean(src.hasSprite2D) ||
          Boolean(src.hasCustomParts2D) ||
          src.preferredMode === '2d' ||
          (src.dimensions || []).includes('2d')
        );
      }
      return (
        Boolean(src.hasProcedural3D) ||
        Boolean(src.hasGlb3D) ||
        Boolean(src.hasCustomParts3D) ||
        src.preferredMode === '3d' ||
        (src.dimensions || []).includes('3d')
      );
    }
  }
  return dim === '3d';
}

function isAccessoryWorn(item: WardrobeImportedAccessory): boolean {
  const active = wardrobe.activeAccessories || createEmptyLoadout();
  if (item.hasCommunitySpec) {
    if (item.slot === 'headset') return false;
    return active.communitySlotMeta?.[item.slot]?.id === item.accessoryId;
  }
  if (item.hasCustomImage || item.accessoryId === 'custom') {
    const meta = active.customSlotMeta?.[item.slot];
    if (!meta) return false;
    if (item.imageHash && meta.imageHash) {
      return meta.imageHash === item.imageHash;
    }
    if (meta.id && meta.id === item.id) return true;
    const metaOwner = meta.sourceSkinId || wardrobe.activeAssetSkinId;
    if (item.sourceSkinId && metaOwner) {
      return metaOwner === item.sourceSkinId;
    }
    return true;
  }
  if (item.slot === 'headset') return Boolean(active.headset);
  if (item.slot === 'headTop') return active.headTop === item.accessoryId;
  if (item.slot === 'face') return active.face === item.accessoryId;
  if (item.slot === 'neck') return active.neck === item.accessoryId;
  return false;
}

function resolveNextAssetSkinId(next: AccessoryLoadout, fallback: string | null): string | null {
  if (next.customSlotMeta && Object.keys(next.customSlotMeta).length > 0) {
    for (const m of Object.values(next.customSlotMeta)) {
      if (m?.sourceSkinId) return m.sourceSkinId;
    }
    return fallback;
  }
  const breedId = host?.getCatBreed();
  const curImp = (wardrobe.importedSkins || []).find((s) => s.id === breedId);
  const ownsParts = Boolean(
    curImp?.hasCustomParts2D ||
      curImp?.hasCustomParts3D ||
      curImp?.hasSprite2D ||
      curImp?.hasProcedural3D ||
      curImp?.hasGlb3D,
  );
  return ownsParts && breedId ? breedId : null;
}

async function unequipAccessorySlot(slot: AccessoryTabSlot): Promise<void> {
  const next: AccessoryLoadout = cloneWardrobeData(wardrobe.activeAccessories || createEmptyLoadout());
  if (next.customSlotMeta?.[slot]) {
    const metaMap = { ...next.customSlotMeta };
    delete metaMap[slot];
    next.customSlotMeta = Object.keys(metaMap).length > 0 ? metaMap : undefined;
  }
  if (slot !== 'headset' && next.communitySlotMeta?.[slot]) {
    const cmetaMap = { ...next.communitySlotMeta };
    delete cmetaMap[slot];
    next.communitySlotMeta = Object.keys(cmetaMap).length > 0 ? cmetaMap : undefined;
  }
  if (slot === 'headset') next.headset = false;
  else if (slot === 'headTop') next.headTop = null;
  else if (slot === 'face') next.face = null;
  else if (slot === 'neck') next.neck = null;

  const nextAssetSkinId = resolveNextAssetSkinId(next, wardrobe.activeAssetSkinId ?? null);
  if (selectedAdjSlot === slot) {
    selectedAdjSlot = null;
    adjDockOpen = false;
  }
  wardrobe = { ...wardrobe, activeAccessories: next, activeAssetSkinId: nextAssetSkinId };
  syncInlineWardrobe();
  if (!host?.isTauri()) return;
  try {
    const saved = await invoke<WardrobeState>('set_active_wardrobe_accessories', {
      accessories: next,
      assetSkinId: nextAssetSkinId,
      persistToSkin: true,
    });
    wardrobe = saved;
    syncInlineWardrobe();
  } catch (err) {
    console.error('Failed to unequip accessory slot:', err);
  }
}

function hasAnyActivePlazaAccessory(): boolean {
  const breedId = host?.getCatBreed();
  if (!supportsAnyPlazaAccessories(breedId)) return false;
  const a = wardrobe.activeAccessories;
  if (!a) return false;
  for (const slot of SLOT_ORDER) {
    if (!isPlazaAccessorySlotSupportedForBreed(breedId, slot)) continue;
    if (a.customSlotMeta?.[slot]) return true;
    if (slot !== 'headset' && a.communitySlotMeta?.[slot]) return true;
    if (slot === 'headTop' && a.headTop) return true;
    if (slot === 'face' && a.face) return true;
    if (slot === 'neck' && a.neck) return true;
    if (slot === 'headset' && a.headset) return true;
  }
  return false;
}

function getWornAdjustableSlots(): AccessoryTabSlot[] {
  const breedId = host?.getCatBreed();
  if (!supportsAnyPlazaAccessories(breedId)) return [];
  const a = wardrobe.activeAccessories || createEmptyLoadout();
  const out: AccessoryTabSlot[] = [];
  for (const slot of SLOT_ORDER) {
    if (!isPlazaAccessorySlotSupportedForBreed(breedId, slot)) continue;
    if (a.customSlotMeta?.[slot]) {
      out.push(slot);
    } else if (slot !== 'headset' && a.communitySlotMeta?.[slot]) {
      out.push(slot);
    } else if (slot === 'headTop' && a.headTop) {
      out.push(slot);
    } else if (slot === 'face' && a.face) {
      out.push(slot);
    } else if (slot === 'neck' && a.neck) {
      out.push(slot);
    } else if (slot === 'headset' && a.headset) {
      out.push(slot);
    }
  }
  return out;
}

function getSlotLabelAndMeta(slot: AccessoryTabSlot): { name: string; def?: AccessoryDefaultMeta; isCustom: boolean } {
  const a = wardrobe.activeAccessories || createEmptyLoadout();
  if (a.customSlotMeta?.[slot]) {
    return { name: a.customSlotMeta[slot]?.name || `${SLOT_LABELS[slot]}自定义`, isCustom: true };
  }
  if (slot !== 'headset' && a.communitySlotMeta?.[slot]) {
    return { name: a.communitySlotMeta[slot]?.name || `${SLOT_LABELS[slot]}社区饰品`, isCustom: true };
  }
  if (slot === 'headset') return { name: 'KuroCat 电竞耳机', isCustom: false };
  const id = slot === 'headTop' ? a.headTop : slot === 'face' ? a.face : a.neck;
  const def = id ? ACCESSORY_DEFAULTS[id] : undefined;
  return { name: def?.name || id || SLOT_LABELS[slot], def, isCustom: false };
}

function commitAdjustedAccessories(immediate: boolean): void {
  const run = async () => {
    adjCommitTimer = null;
    if (!host?.isTauri()) return;
    try {
      const nextW = await invoke<WardrobeState>('set_active_wardrobe_accessories', {
        accessories: wardrobe.activeAccessories || createEmptyLoadout(),
        assetSkinId: wardrobe.activeAssetSkinId ?? null,
        persistToSkin: true,
      });
      wardrobe = nextW;
    } catch (err) {
      console.error('Failed to commit adjusted accessories:', err);
    }
  };
  if (adjCommitTimer !== null) {
    window.clearTimeout(adjCommitTimer);
    adjCommitTimer = null;
  }
  if (immediate) void run();
  else adjCommitTimer = window.setTimeout(() => void run(), 70);
}

function renderAccessoryAdjustDock(): void {
  if (!adjDockEl) return;
  const wornSlots = getWornAdjustableSlots();
  if (!adjDockOpen || wornSlots.length === 0) {
    adjDockEl.classList.add('hidden');
    if (wornSlots.length === 0) {
      adjDockOpen = false;
      selectedAdjSlot = null;
    }
    return;
  }
  if (!selectedAdjSlot || !wornSlots.includes(selectedAdjSlot)) {
    selectedAdjSlot = wornSlots[0];
  }
  adjDockEl.classList.remove('hidden');

  if (adjSlotPillsEl) {
    adjSlotPillsEl.classList.toggle('hidden', wornSlots.length <= 1);
    adjSlotPillsEl.innerHTML = '';
    for (const slot of wornSlots) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `wardrobe-adj-slot-pill${slot === selectedAdjSlot ? ' active' : ''}`;
      btn.textContent = SLOT_LABELS[slot];
      btn.addEventListener('click', () => {
        selectedAdjSlot = slot;
        renderAccessoryAdjustDock();
      });
      adjSlotPillsEl.appendChild(btn);
    }
  }

  const slot = selectedAdjSlot;
  const info = getSlotLabelAndMeta(slot);
  if (adjNameEl) adjNameEl.textContent = info.name;

  const active = wardrobe.activeAccessories || createEmptyLoadout();
  const tf = active.transforms?.[slot] || { x: 0, y: 0, scale: 1 };
  const xVal = typeof tf.x === 'number' ? tf.x : 0;
  const yVal = typeof tf.y === 'number' ? tf.y : 0;
  const scaleVal = typeof tf.scale === 'number' ? tf.scale : 1;
  if (adjXEl) adjXEl.value = String(xVal);
  if (adjYEl) adjYEl.value = String(yVal);
  if (adjScaleEl) adjScaleEl.value = String(scaleVal);
  if (adjXValEl) adjXValEl.textContent = xVal.toFixed(2);
  if (adjYValEl) adjYValEl.textContent = yVal.toFixed(2);
  if (adjScaleValEl) adjScaleValEl.textContent = `${Math.round(scaleVal * 100)}%`;

  const canRecolor = Boolean(!info.isCustom && info.def?.recolorable && (slot === 'headTop' || slot === 'neck'));
  if (adjColorRowEl) adjColorRowEl.classList.toggle('hidden', !canRecolor);
  if (canRecolor && info.def) {
    const primary =
      (slot === 'headTop' ? active.headTopColor : active.neckColor) || info.def.defaultColor;
    const accent =
      (slot === 'headTop' ? active.headTopAccent : active.neckAccent) || info.def.defaultAccent;
    if (adjPrimaryColorEl) adjPrimaryColorEl.value = primary;
    if (adjAccentColorEl) adjAccentColorEl.value = accent;
  }
}

async function toggleImportedAccessory(item: WardrobeImportedAccessory): Promise<void> {
  if (!isPlazaAccessorySlotSupportedForBreed(host?.getCatBreed(), item.slot)) return;
  const next: AccessoryLoadout = cloneWardrobeData(wardrobe.activeAccessories || createEmptyLoadout());
  const currentlyWorn = isAccessoryWorn(item);
  let nextAssetSkinId: string | null = wardrobe.activeAssetSkinId ?? null;

  if (item.hasCommunitySpec && item.slot !== 'headset') {
    const slot = item.slot as AccessorySlot;
    const cmetaMap = { ...(next.communitySlotMeta || {}) };
    if (currentlyWorn) {
      delete cmetaMap[slot];
    } else {
      cmetaMap[slot] = {
        id: item.accessoryId,
        slot,
        name: item.name,
        mode: item.communityMode || 'procedural_3d',
        ...(item.shortCode ? { shortCode: item.shortCode } : {}),
      };
      next[slot] = null;
      if (next.customSlotMeta?.[slot]) {
        const m = { ...next.customSlotMeta };
        delete m[slot];
        next.customSlotMeta = Object.keys(m).length > 0 ? m : undefined;
      }
      if (item.transform) {
        next.transforms = { ...(next.transforms || {}), [slot]: { ...item.transform } };
      } else if (next.transforms?.[slot]) {
        const tf = { ...next.transforms };
        delete tf[slot];
        next.transforms = Object.keys(tf).length > 0 ? tf : undefined;
      }
    }
    next.communitySlotMeta = Object.keys(cmetaMap).length > 0 ? cmetaMap : undefined;
  } else if (item.hasCustomImage || item.accessoryId === 'custom') {
    const metaMap = { ...(next.customSlotMeta || {}) };
    if (currentlyWorn) {
      delete metaMap[item.slot];
    } else {
      metaMap[item.slot] = {
        id: item.id,
        slot: item.slot,
        name: item.name,
        ...(item.imageHash ? { imageHash: item.imageHash } : {}),
        ...(item.sourceSkinId ? { sourceSkinId: item.sourceSkinId } : {}),
      };
      if (item.slot === 'headTop') next.headTop = null;
      else if (item.slot === 'face') next.face = null;
      else if (item.slot === 'neck') next.neck = null;
      if (item.slot !== 'headset' && next.communitySlotMeta?.[item.slot]) {
        const cm = { ...next.communitySlotMeta };
        delete cm[item.slot];
        next.communitySlotMeta = Object.keys(cm).length > 0 ? cm : undefined;
      }
      if (item.sourceSkinId) nextAssetSkinId = item.sourceSkinId;
      if (item.transform) {
        next.transforms = { ...(next.transforms || {}), [item.slot]: { ...item.transform } };
      }
    }
    next.customSlotMeta = Object.keys(metaMap).length > 0 ? metaMap : undefined;
    nextAssetSkinId = resolveNextAssetSkinId(next, nextAssetSkinId);
  } else if (item.slot === 'headset') {
    next.headset = !currentlyWorn;
  } else if (item.slot === 'headTop') {
    if (currentlyWorn) {
      next.headTop = null;
    } else {
      next.headTop = item.accessoryId;
      next.headTopColor = item.color || undefined;
      next.headTopAccent = item.accent || undefined;
      if (next.customSlotMeta?.headTop) {
        const m = { ...next.customSlotMeta };
        delete m.headTop;
        next.customSlotMeta = Object.keys(m).length > 0 ? m : undefined;
      }
      if (next.communitySlotMeta?.headTop) {
        const cm = { ...next.communitySlotMeta };
        delete cm.headTop;
        next.communitySlotMeta = Object.keys(cm).length > 0 ? cm : undefined;
      }
      if (item.transform) {
        next.transforms = { ...(next.transforms || {}), headTop: { ...item.transform } };
      }
    }
  } else if (item.slot === 'face') {
    if (currentlyWorn) {
      next.face = null;
    } else {
      next.face = item.accessoryId;
      if (next.customSlotMeta?.face) {
        const m = { ...next.customSlotMeta };
        delete m.face;
        next.customSlotMeta = Object.keys(m).length > 0 ? m : undefined;
      }
      if (next.communitySlotMeta?.face) {
        const cm = { ...next.communitySlotMeta };
        delete cm.face;
        next.communitySlotMeta = Object.keys(cm).length > 0 ? cm : undefined;
      }
      if (item.transform) {
        next.transforms = { ...(next.transforms || {}), face: { ...item.transform } };
      }
    }
  } else if (item.slot === 'neck') {
    if (currentlyWorn) {
      next.neck = null;
    } else {
      next.neck = item.accessoryId;
      next.neckColor = item.color || undefined;
      next.neckAccent = item.accent || undefined;
      if (next.customSlotMeta?.neck) {
        const m = { ...next.customSlotMeta };
        delete m.neck;
        next.customSlotMeta = Object.keys(m).length > 0 ? m : undefined;
      }
      if (next.communitySlotMeta?.neck) {
        const cm = { ...next.communitySlotMeta };
        delete cm.neck;
        next.communitySlotMeta = Object.keys(cm).length > 0 ? cm : undefined;
      }
      if (item.transform) {
        next.transforms = { ...(next.transforms || {}), neck: { ...item.transform } };
      }
    }
  }

  if (currentlyWorn && selectedAdjSlot === item.slot) {
    adjDockOpen = false;
    selectedAdjSlot = null;
  }

  wardrobe = { ...wardrobe, activeAccessories: next, activeAssetSkinId: nextAssetSkinId };
  syncInlineWardrobe();

  if (!host?.isTauri()) return;
  try {
    const saved = await invoke<WardrobeState>('set_active_wardrobe_accessories', {
      accessories: next,
      assetSkinId: nextAssetSkinId,
      persistToSkin: true,
    });
    wardrobe = saved;
    syncInlineWardrobe();
  } catch (err) {
    console.error('Failed to toggle accessory:', err);
  }
}

async function editImportedSkinInStudio(imp: WardrobeImportedSkin): Promise<void> {
  try {
    let assets: WardrobeSkinAssets = {};
    if (
      host?.isTauri() &&
      (imp.hasCustomParts2D ||
        imp.hasCustomParts3D ||
        imp.hasSprite2D ||
        imp.hasProcedural3D ||
        imp.hasGlb3D ||
        imp.accessories?.customSlotMeta)
    ) {
      assets = await invoke<WardrobeSkinAssets>('get_wardrobe_skin_assets', { id: imp.id }).catch(() => ({}));
    }
    const pkg: PlazaAdoptPackage = {
      schemaVersion: 1,
      kind: 'kurocat_skin_package',
      shortCode: imp.shortCode,
      id: imp.id,
      title: imp.name,
      author: imp.author || '',
      description: imp.description || '',
      dimensions: imp.dimensions || ['3d', '2d'],
      preferredMode: imp.preferredMode === '2d' ? '2d' : '3d',
      skin: imp.skin,
      accessories: {
        ...(imp.accessories || createEmptyLoadout()),
        ...(assets.customSlotAccessories ? { customSlotAccessories: assets.customSlotAccessories } : {}),
        ...(assets.customSticker ? { customSticker: assets.customSticker } : {}),
      },
      customParts2D: assets.customParts2D,
      customParts3D: assets.customParts3D,
    };
    await openPackageInStudioWeb(pkg, wardrobe.plazaBaseUrl);
  } catch (err) {
    showStatus(skinStatusEl, `打开工坊失败：${err instanceof Error ? err.message : String(err)}`, 'err');
  }
}

async function handleImportCode(inputEl: HTMLInputElement | null, statusEl: HTMLElement | null): Promise<void> {
  if (!inputEl) return;
  const raw = inputEl.value.trim();
  if (!raw) {
    showStatus(statusEl, '请选择本地 JSON 文件，或粘贴以 { 开头的完整 JSON。', 'err');
    return;
  }
  if (!raw.startsWith('{') && !raw.startsWith('KCAT0-') && !raw.startsWith('KCAT1-')) {
    showStatus(statusEl, '离线版只支持本地 JSON：请点「选择 JSON 文件」或粘贴完整 JSON。', 'err');
    return;
  }

  // 0) Smart redirect if user pasted a Skill code (KCS-...) into the Appearance tab box
  const upperRaw = raw.toUpperCase();
  if (upperRaw.includes('KCS-')) {
    inputEl.value = '';
    showStatus(statusEl, '', 'info');
    openSkillImportWithCode(raw);
    return;
  }

  // 1) Standalone Plaza accessory code (KCA-WITCH / KCA-9KP5Y2 / KCA1-...) — equips directly without replacing current cat!
  if (upperRaw.startsWith('KCA-') || upperRaw.startsWith('KCA1-')) {
    showStatus(statusEl, '正在解析饰品码…', 'info');
  }
  const accHit = await resolveAccessoryCodeAsync(raw, wardrobe.plazaBaseUrl);
  if (accHit !== null) {
    if (!accHit.ok) {
      showStatus(statusEl, accHit.error, 'err');
      return;
    }
    const payload = accHit.payload;
    if (!host?.isTauri()) {
      showStatus(statusEl, `预览模式解析饰品成功：${payload.name}`, 'ok');
      inputEl.value = '';
      return;
    }
    const breedId = host.getCatBreed();
    const isNaiwa = breedId === 'naiwa';
    const slotSupported = isPlazaAccessorySlotSupportedForBreed(breedId, payload.slot);
    const curDim = getActiveDim();
    const supportsCurDim = payload.dimensions.includes(curDim);
    const shouldEquip = slotSupported && supportsCurDim;
    showStatus(
      statusEl,
      shouldEquip
        ? isNaiwa
          ? `正在为奶蛙戴上「${payload.name}」…`
          : `正在为小猫戴上「${payload.name}」…`
        : `正在收录「${payload.name}」…`,
      'info',
    );
    try {
      const res = await invoke<{ accessory: WardrobeImportedAccessory; wardrobe: WardrobeState }>(
        'import_wardrobe_accessory',
        {
          payload,
          equip: shouldEquip,
        },
      );
      wardrobe = res.wardrobe;
      inputEl.value = '';
      if (inlineAccCollapsed) setInlineAccCollapsed(false);
      syncInlineWardrobe();
      requestAnimationFrame(() => {
        plazaAccSectionEl?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
      if (!supportsAnyPlazaAccessories(breedId)) {
        showStatus(
          statusEl,
          `已收录「${payload.name}」，切回猫咪或奶蛙即可佩戴~`,
          'ok',
        );
      } else if (isNaiwa && (!slotSupported || !supportsCurDim)) {
        showStatus(statusEl, `已收录「${payload.name}」（奶蛙暂仅支持 3D 帽子与眼镜，切回猫咪即可佩戴~）`, 'ok');
      } else if (isNaiwa) {
        showStatus(statusEl, `已为奶蛙戴上「${payload.name}」（可在下方广场饰品微调位置）`, 'ok');
      } else if (!supportsCurDim) {
        const onlyDim = payload.dimensions[0]?.toUpperCase() || '2D';
        showStatus(statusEl, `已收录「${payload.name}」（仅支持 ${onlyDim} 模式，切换后可佩戴）`, 'ok');
      } else {
        showStatus(statusEl, `已直接佩戴「${payload.name}」（可在下方广场饰品调节）`, 'ok');
      }
    } catch (err) {
      showStatus(statusEl, err instanceof Error ? err.message : String(err), 'err');
    }
    return;
  }

  // 2) Full skin package code (KC2D- / KC3D- / KC- / KCAT1-)
  showStatus(statusEl, '正在解析导出码…', 'info');
  try {
    const resolved = await resolveAdoptCode(raw, wardrobe.plazaBaseUrl);
    if (!resolved.ok) {
      showStatus(statusEl, resolved.error, 'err');
      return;
    }
    const pkg = resolved.pkg;
    if (!host?.isTauri()) {
      showStatus(statusEl, `预览模式解析成功：${pkg.title || pkg.skin.name}`, 'ok');
      inputEl.value = '';
      return;
    }
    const res = await invoke<{ skin: WardrobeImportedSkin; wardrobe: WardrobeState }>('import_wardrobe_skin', {
      payload: pkg,
    });
    wardrobe = res.wardrobe;
    inputEl.value = '';
    if (inlineSkinsCollapsed) setInlineSkinsCollapsed(false);
    host.onRevealImportedSkins?.({ pinnedFirst: Boolean(res.skin.pinnedFirst) });
    const importedAcc = res.wardrobe.activeAccessories;
    const hasImportedAcc = Boolean(
      importedAcc &&
        (importedAcc.headTop ||
          importedAcc.face ||
          importedAcc.neck ||
          importedAcc.headset ||
          (importedAcc.customSlotMeta && Object.keys(importedAcc.customSlotMeta).length > 0) ||
          (importedAcc.communitySlotMeta && Object.keys(importedAcc.communitySlotMeta).length > 0)),
    );
    if (hasImportedAcc && inlineAccCollapsed) setInlineAccCollapsed(false);
    showStatus(statusEl, `已导入并穿戴「${res.skin.name}」`, 'ok');
    if (host.onRefreshRequested) {
      await host.onRefreshRequested();
    } else {
      syncInlineWardrobe();
    }
    if (!res.skin.pinnedFirst) {
      requestAnimationFrame(() => {
        importedSkinsWrapEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  } catch (err) {
    showStatus(statusEl, err instanceof Error ? err.message : String(err), 'err');
  }
}

function renderImportedSkins(): void {
  if (!importedSkinsWrapEl || !importedSkinsListEl) return;
  // Skins with pinnedFirst are promoted to slot #1 in the main role pills so avoid duplicating them here.
  const list = (wardrobe.importedSkins || []).filter((s) => !s.pinnedFirst);
  importedSkinsWrapEl.classList.toggle('hidden', list.length === 0);
  importedSkinsWrapEl.classList.toggle('is-collapsed', inlineSkinsCollapsed);
  btnSkinsCollapseEl?.setAttribute('aria-expanded', inlineSkinsCollapsed ? 'false' : 'true');
  if (importedSkinsCountEl) importedSkinsCountEl.textContent = String(list.length);
  const activeBreed = host?.getCatBreed() || 'black';
  if (importedSkinsSummaryEl) {
    const activeImp = list.find((s) => s.id === activeBreed);
    const showSummary = inlineSkinsCollapsed && Boolean(activeImp);
    importedSkinsSummaryEl.textContent = showSummary ? activeImp!.name || activeImp!.skin?.name || activeImp!.id : '';
    importedSkinsSummaryEl.classList.toggle('hidden', !showSummary);
  }
  if (list.length === 0) {
    lastRenderedSkinsSig = '';
    importedSkinsListEl.innerHTML = '';
    return;
  }

  const skinsSig = `${activeBreed}|${list
    .map(
      (imp) =>
        `${imp.id}:${imp.name}:${imp.skin?.furColor || ''}:${imp.hasSprite2D ? 's2' : imp.hasProcedural3D ? 'p3' : imp.hasGlb3D ? 'g3' : imp.hasCustomParts2D ? '2' : imp.preferredMode || '3'}`,
    )
    .join(',')}`;
  if (skinsSig === lastRenderedSkinsSig && importedSkinsListEl.children.length === list.length) {
    return;
  }
  lastRenderedSkinsSig = skinsSig;
  importedSkinsListEl.innerHTML = '';

  for (const imp of list) {
    const row = document.createElement('div');
    const isActive = imp.id === activeBreed;
    row.className = `inline-skin-chip${isActive ? ' active' : ''}`;

    const mainBtn = document.createElement('button');
    mainBtn.type = 'button';
    mainBtn.className = 'inline-skin-chip-main';
    mainBtn.title = imp.description ? `${imp.name} — ${imp.description}` : imp.name;

    const swatch = document.createElement('span');
    swatch.className = 'breed-swatch';
    swatch.style.background = imp.skin?.furColor || '#d4f044';
    mainBtn.appendChild(swatch);

    const nameSpan = document.createElement('span');
    nameSpan.className = 'inline-skin-chip-name';
    nameSpan.textContent = imp.name || imp.skin?.name || imp.id;
    mainBtn.appendChild(nameSpan);

    const dimTag = document.createElement('span');
    dimTag.className = 'inline-skin-dim-tag';
    dimTag.textContent =
      imp.hasSprite2D || imp.hasCustomParts2D
        ? '2D'
        : imp.hasProcedural3D || imp.hasGlb3D
          ? '3D'
          : imp.preferredMode === '2d'
            ? '2D'
            : '3D';
    mainBtn.appendChild(dimTag);

    mainBtn.addEventListener('click', async () => {
      if (!host?.isTauri()) return;
      try {
        const [nextSettings, nextWardrobe] = await invoke<[unknown, WardrobeState]>('apply_wardrobe_skin', {
          id: imp.id,
        });
        wardrobe = nextWardrobe;
        host.onAppliedSkin?.(nextSettings, nextWardrobe);
      } catch (err) {
        console.error('Failed to apply imported skin:', err);
        showStatus(skinStatusEl, err instanceof Error ? err.message : String(err), 'err');
      }
    });
    row.appendChild(mainBtn);

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'inline-chip-icon-btn';
    editBtn.title = '修改名称';
    editBtn.setAttribute('aria-label', '修改名称');
    editBtn.innerHTML = ICON_PEN_SVG;
    editBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!host?.isTauri()) return;
      const nextName = window.prompt('修改角色名称', imp.name || imp.skin?.name || imp.id);
      if (nextName === null) return;
      try {
        const nextWardrobe = await invoke<WardrobeState>('rename_wardrobe_skin', {
          id: imp.id,
          name: nextName,
        });
        wardrobe = nextWardrobe;
        lastRenderedSkinsSig = '';
        renderImportedSkins();
        showStatus(skinStatusEl, '名称已修改', 'ok');
      } catch (err) {
        showStatus(skinStatusEl, err instanceof Error ? err.message : String(err), 'err');
      }
    });
    row.appendChild(editBtn);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'inline-chip-icon-btn danger';
    delBtn.title = '删除此皮肤';
    delBtn.setAttribute('aria-label', 'Delete skin');
    delBtn.innerHTML = ICON_DELETE_SVG;
    delBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!host?.isTauri()) return;
      try {
        const [nextSettings, nextWardrobe] = await invoke<[unknown, WardrobeState]>('delete_wardrobe_skin', {
          id: imp.id,
        });
        wardrobe = nextWardrobe;
        host.onAppliedSkin?.(nextSettings, nextWardrobe);
      } catch (err) {
        console.error('Failed to delete imported skin:', err);
      }
    });
    row.appendChild(delBtn);

    importedSkinsListEl.appendChild(row);
  }
}

function renderInlineAccessories(): void {
  const breedId = host?.getCatBreed();
  noncatGearNoteEl?.classList.toggle('hidden', breedId !== 'dafeiyu');
  if (!supportsAnyPlazaAccessories(breedId)) {
    plazaAccSectionEl?.classList.add('hidden');
    adjDockEl?.classList.add('hidden');
    return;
  }

  const dim = getActiveDim();
  const items = (wardrobe.importedAccessories || []).filter(
    (item) => accessoryMatchesDim(item, dim) && isPlazaAccessorySlotSupportedForBreed(breedId, item.slot),
  );
  const hasItems = items.length > 0;
  plazaAccSectionEl?.classList.toggle('hidden', !hasItems);
  plazaAccSectionEl?.classList.toggle('is-collapsed', inlineAccCollapsed);
  btnAccCollapseEl?.setAttribute('aria-expanded', inlineAccCollapsed ? 'false' : 'true');
  if (accCountEl) accCountEl.textContent = String(items.length);
  const wornCount = items.filter((item) => isAccessoryWorn(item)).length;
  if (accWornSummaryEl) {
    accWornSummaryEl.textContent = wornCount > 0 ? `佩戴 ${wornCount}` : '';
    accWornSummaryEl.classList.toggle('hidden', !inlineAccCollapsed || wornCount === 0);
  }
  btnAccClearEl?.classList.toggle('hidden', !hasItems || !hasAnyActivePlazaAccessory());
  accEmptyEl?.classList.add('hidden');
  accListEl?.classList.toggle('hidden', !hasItems);
  if (!hasItems) {
    lastRenderedAccSig = '';
    if (accListEl) accListEl.innerHTML = '';
    adjDockEl?.classList.add('hidden');
    return;
  }

  if (accListEl) {
    const accSig = `${breedId || ''}|${dim}|${adjDockOpen ? '1' : '0'}|${selectedAdjSlot || ''}|${items
      .map((item) => `${item.id}:${item.name}:${item.color || ''}:${item.accent || ''}:${isAccessoryWorn(item) ? '1' : '0'}`)
      .join(',')}`;
    if (accSig !== lastRenderedAccSig || accListEl.children.length !== items.length) {
      lastRenderedAccSig = accSig;
      accListEl.innerHTML = '';
      for (const item of items) {
        const worn = isAccessoryWorn(item);
        const card = document.createElement('div');
        card.className = `inline-acc-item${worn ? ' active' : ''}`;
        card.title = worn ? `${item.name}（点击单独摘下）` : `${item.name}（点击佩戴）`;

        const mainBtn = document.createElement('button');
        mainBtn.type = 'button';
        mainBtn.className = 'inline-acc-item-main';
        mainBtn.addEventListener('click', () => void toggleImportedAccessory(item));

        const iconWrap = document.createElement('span');
        iconWrap.className = 'inline-acc-icon';
        const fallbackSvg = item.hasCustomImage
          ? renderPlazaAccessorySvg(item.slot === 'headset' ? 'headset' : 'fish-clip', '#d4f044', '#52f7d4')
          : renderPlazaAccessorySvg(item.accessoryId, item.color, item.accent);
        if (item.hasCommunitySpec && item.communityMode === 'sticker_2d') {
          iconWrap.dataset.inlineAccThumb = item.accessoryId;
          const cachedUrl = inlineStickerThumbCache.get(item.accessoryId);
          if (cachedUrl) {
            applyInlineStickerThumbImg(iconWrap, cachedUrl, fallbackSvg);
          } else {
            iconWrap.innerHTML = fallbackSvg;
            ensureInlineStickerThumb(item);
          }
        } else if (item.hasCustomImage && item.sourceSkinId) {
          const customKey = inlineCustomThumbKey(item);
          iconWrap.dataset.inlineAccThumb = customKey;
          const cachedUrl = inlineCustomThumbCache.get(customKey);
          if (cachedUrl) {
            applyInlineStickerThumbImg(iconWrap, cachedUrl, fallbackSvg);
          } else {
            iconWrap.innerHTML = fallbackSvg;
            ensureInlineCustomThumb(item);
          }
        } else {
          iconWrap.innerHTML = fallbackSvg;
        }
        mainBtn.appendChild(iconWrap);

        const labelSpan = document.createElement('span');
        labelSpan.className = 'inline-acc-name';
        labelSpan.textContent = item.name;
        mainBtn.appendChild(labelSpan);

        card.appendChild(mainBtn);

        const acts = document.createElement('div');
        acts.className = 'inline-acc-acts';

        if (worn) {
          const unequipBtn = document.createElement('button');
          unequipBtn.type = 'button';
          unequipBtn.className = 'inline-chip-icon-btn';
          unequipBtn.title = '单独摘下此饰品（保留在饰品栏）';
          unequipBtn.setAttribute('aria-label', 'Unequip accessory');
          unequipBtn.innerHTML = ICON_UNEQUIP_SVG;
          unequipBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            void toggleImportedAccessory(item);
          });
          acts.appendChild(unequipBtn);

          const isAdjActive = adjDockOpen && selectedAdjSlot === item.slot;
          const adjBtn = document.createElement('button');
          adjBtn.type = 'button';
          adjBtn.className = `inline-chip-icon-btn${isAdjActive ? ' active' : ''}`;
          adjBtn.title = '调节位置、缩放与配色';
          adjBtn.setAttribute('aria-label', 'Adjust accessory');
          adjBtn.innerHTML = ICON_ADJUST_SVG;
          adjBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (adjDockOpen && selectedAdjSlot === item.slot) {
              adjDockOpen = false;
            } else {
              adjDockOpen = true;
              selectedAdjSlot = item.slot;
            }
            renderInlineAccessories();
            if (adjDockOpen) adjDockEl?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          });
          acts.appendChild(adjBtn);
        }

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'inline-chip-icon-btn danger';
        delBtn.title = '永久删除此饰品';
        delBtn.setAttribute('aria-label', 'Delete accessory');
        delBtn.innerHTML = ICON_DELETE_SVG;
        delBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const idsToDelete =
            !item.sourceSkinId && !item.hasCustomImage
              ? (wardrobe.importedAccessories || [])
                  .filter(
                    (a) =>
                      !a.sourceSkinId &&
                      !a.hasCustomImage &&
                      a.slot === item.slot &&
                      a.accessoryId === item.accessoryId,
                  )
                  .map((a) => a.id)
              : [item.id];
          if (!idsToDelete.includes(item.id)) idsToDelete.unshift(item.id);
          if (selectedAdjSlot === item.slot && isAccessoryWorn(item)) {
            adjDockOpen = false;
            selectedAdjSlot = null;
          }
          const idSet = new Set(idsToDelete);
          if (item.hasCommunitySpec) {
            inlineStickerThumbCache.delete(item.accessoryId);
          } else if (item.hasCustomImage && item.sourceSkinId) {
            inlineCustomThumbCache.delete(inlineCustomThumbKey(item));
          }
          wardrobe = {
            ...wardrobe,
            importedAccessories: (wardrobe.importedAccessories || []).filter((a) => !idSet.has(a.id)),
          };
          syncInlineWardrobe();
          if (!host?.isTauri()) return;
          try {
            let latestW = wardrobe;
            for (const delId of idsToDelete) {
              latestW = await invoke<WardrobeState>('delete_wardrobe_accessory', { id: delId });
            }
            wardrobe = latestW;
            syncInlineWardrobe();
          } catch (err) {
            console.error('Failed to delete accessory:', err);
          }
        });
        acts.appendChild(delBtn);

        card.appendChild(acts);
        accListEl.appendChild(card);
      }
    }
  }

  renderAccessoryAdjustDock();
}

export function getImportedSkinIds(): Set<string> {
  return new Set((wardrobe.importedSkins || []).map((s) => s.id));
}

export function getPinnedFirstSkinIds(): Set<string> {
  return new Set((wardrobe.importedSkins || []).filter((s) => s.pinnedFirst).map((s) => s.id));
}

export function isOpenCharacterSkinId(id: string | undefined): boolean {
  if (!id) return false;
  const item = (wardrobe.importedSkins || []).find((s) => s.id === id);
  if (!item) return false;
  return Boolean(
    item.hasProcedural3D ||
      item.hasSprite2D ||
      item.hasGlb3D ||
      (item.characterKind && item.characterKind !== 'parametric_cat'),
  );
}

export function setInlineWardrobeState(next: WardrobeState | null | undefined): void {
  if (!next) return;
  wardrobe = next;
  syncInlineWardrobe();
}

export function syncInlineWardrobe(): void {
  renderImportedSkins();
  renderInlineAccessories();
}

export function initInlineWardrobe(h: InlineWardrobeHost): void {
  host = h;

  btnSkinImportEl?.addEventListener('click', () => {
    // 原生文件对话框会让菜单窗口失焦；先告诉 Rust 不要自动隐藏菜单
    void invoke('set_wardrobe_keep_open', { keep: true }).catch(() => {});
    skinFileInputEl?.click();
  });

  btnSkinTemplateEl?.addEventListener('click', () => {
    void navigator.clipboard.writeText(OFFLINE_SKIN_TEMPLATE).then(
      () => showStatus(skinStatusEl, '角色模板提示词已复制。把宠物图片发给 AI，按提示生成 JSON 后点「导入 JSON」。', 'ok'),
      () => showStatus(skinStatusEl, '剪贴板不可用，请在源码里复制模板文本。', 'err'),
    );
  });

  skinFileInputEl?.addEventListener('change', () => {
    const file = skinFileInputEl.files?.[0];
    if (!file) return;
    void file
      .text()
      .then((text) => {
        if (skinCodeInputEl) skinCodeInputEl.value = text;
        return handleImportCode(skinCodeInputEl, skinStatusEl);
      })
      .catch((err) => showStatus(skinStatusEl, `读取文件失败：${String(err)}`, 'err'))
      .finally(() => {
        void invoke('set_wardrobe_keep_open', { keep: false }).catch(() => {});
      });
    skinFileInputEl.value = '';
  });

  btnSkinsCollapseEl?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (e.detail > 0) btnSkinsCollapseEl.blur();
    setInlineSkinsCollapsed(!inlineSkinsCollapsed);
    syncInlineWardrobe();
  });

  btnAccCollapseEl?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (e.detail > 0) btnAccCollapseEl.blur();
    setInlineAccCollapsed(!inlineAccCollapsed);
    syncInlineWardrobe();
  });

  btnAccToggleEl?.addEventListener('click', (e) => {
    e.stopPropagation();
    accDrawerEl?.classList.toggle('hidden');
    if (accDrawerEl && !accDrawerEl.classList.contains('hidden')) {
      accCodeInputEl?.focus();
    }
  });

  btnAccImportEl?.addEventListener('click', () => void handleImportCode(accCodeInputEl, accStatusEl));
  accCodeInputEl?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      void handleImportCode(accCodeInputEl, accStatusEl);
    }
  });

  btnAccClearEl?.addEventListener('click', async () => {
    const breedId = host?.getCatBreed();
    let nextAcc: AccessoryLoadout;
    if (breedId === 'naiwa') {
      // Only clear Naiwa-supported slots (headTop / face) so cat-only neckwear stays intact when switching back
      nextAcc = cloneWardrobeData(wardrobe.activeAccessories || createEmptyLoadout());
      nextAcc.headTop = null;
      nextAcc.face = null;
      if (nextAcc.customSlotMeta) {
        const meta = { ...nextAcc.customSlotMeta };
        delete meta.headTop;
        delete meta.face;
        nextAcc.customSlotMeta = Object.keys(meta).length > 0 ? meta : undefined;
      }
      if (nextAcc.communitySlotMeta) {
        const cmeta = { ...nextAcc.communitySlotMeta };
        delete cmeta.headTop;
        delete cmeta.face;
        nextAcc.communitySlotMeta = Object.keys(cmeta).length > 0 ? cmeta : undefined;
      }
    } else {
      nextAcc = createEmptyLoadout();
    }
    adjDockOpen = false;
    selectedAdjSlot = null;
    wardrobe = { ...wardrobe, activeAccessories: nextAcc };
    syncInlineWardrobe();
    if (!host?.isTauri()) return;
    try {
      const saved = await invoke<WardrobeState>('set_active_wardrobe_accessories', {
        accessories: nextAcc,
        assetSkinId: wardrobe.activeAssetSkinId ?? null,
        persistToSkin: true,
      });
      wardrobe = saved;
      syncInlineWardrobe();
    } catch (err) {
      console.error('Failed to clear accessories:', err);
    }
  });

  // Live Adjuster sliders & color pickers
  const onSliderInput = () => {
    if (!selectedAdjSlot || !adjXEl || !adjYEl || !adjScaleEl) return;
    const x = Number(adjXEl.value) || 0;
    const y = Number(adjYEl.value) || 0;
    const scale = Number(adjScaleEl.value) || 1;
    if (adjXValEl) adjXValEl.textContent = x.toFixed(2);
    if (adjYValEl) adjYValEl.textContent = y.toFixed(2);
    if (adjScaleValEl) adjScaleValEl.textContent = `${Math.round(scale * 100)}%`;
    if (!wardrobe.activeAccessories) wardrobe.activeAccessories = createEmptyLoadout();
    wardrobe.activeAccessories.transforms = {
      ...(wardrobe.activeAccessories.transforms || {}),
      [selectedAdjSlot]: { x, y, scale },
    };
    commitAdjustedAccessories(false);
  };
  const onSliderChange = () => commitAdjustedAccessories(true);

  for (const el of [adjXEl, adjYEl, adjScaleEl]) {
    el?.addEventListener('input', onSliderInput);
    el?.addEventListener('change', onSliderChange);
  }

  adjUnequipBtnEl?.addEventListener('click', () => {
    if (!selectedAdjSlot) return;
    void unequipAccessorySlot(selectedAdjSlot);
  });

  adjResetTfBtnEl?.addEventListener('click', () => {
    if (!selectedAdjSlot) return;
    if (!wardrobe.activeAccessories) wardrobe.activeAccessories = createEmptyLoadout();
    wardrobe.activeAccessories.transforms = {
      ...(wardrobe.activeAccessories.transforms || {}),
      [selectedAdjSlot]: { x: 0, y: 0, scale: 1 },
    };
    renderAccessoryAdjustDock();
    commitAdjustedAccessories(true);
  });

  const keepMenuOpenForColor = () => {
    if (host?.isTauri()) void invoke('set_wardrobe_keep_open', { keep: true }).catch(() => {});
  };
  const releaseMenuKeepOpen = () => {
    if (host?.isTauri()) {
      window.setTimeout(() => void invoke('set_wardrobe_keep_open', { keep: false }).catch(() => {}), 260);
    }
  };

  for (const picker of [adjPrimaryColorEl, adjAccentColorEl]) {
    picker?.addEventListener('pointerdown', keepMenuOpenForColor);
    picker?.addEventListener('click', keepMenuOpenForColor);
    picker?.addEventListener('change', releaseMenuKeepOpen);
  }

  adjPrimaryColorEl?.addEventListener('input', () => {
    if (!selectedAdjSlot || !adjPrimaryColorEl) return;
    if (!wardrobe.activeAccessories) wardrobe.activeAccessories = createEmptyLoadout();
    if (selectedAdjSlot === 'headTop') wardrobe.activeAccessories.headTopColor = adjPrimaryColorEl.value;
    else if (selectedAdjSlot === 'neck') wardrobe.activeAccessories.neckColor = adjPrimaryColorEl.value;
    commitAdjustedAccessories(false);
  });

  adjAccentColorEl?.addEventListener('input', () => {
    if (!selectedAdjSlot || !adjAccentColorEl) return;
    if (!wardrobe.activeAccessories) wardrobe.activeAccessories = createEmptyLoadout();
    if (selectedAdjSlot === 'headTop') wardrobe.activeAccessories.headTopAccent = adjAccentColorEl.value;
    else if (selectedAdjSlot === 'neck') wardrobe.activeAccessories.neckAccent = adjAccentColorEl.value;
    commitAdjustedAccessories(false);
  });

  adjResetColorBtnEl?.addEventListener('click', () => {
    if (!selectedAdjSlot) return;
    const active = wardrobe.activeAccessories || createEmptyLoadout();
    const id = selectedAdjSlot === 'headTop' ? active.headTop : selectedAdjSlot === 'neck' ? active.neck : null;
    const def = id ? ACCESSORY_DEFAULTS[id] : undefined;
    if (!def) return;
    if (selectedAdjSlot === 'headTop') {
      active.headTopColor = def.defaultColor;
      active.headTopAccent = def.defaultAccent;
    } else if (selectedAdjSlot === 'neck') {
      active.neckColor = def.defaultColor;
      active.neckAccent = def.defaultAccent;
    }
    if (adjPrimaryColorEl) adjPrimaryColorEl.value = def.defaultColor;
    if (adjAccentColorEl) adjAccentColorEl.value = def.defaultAccent;
    wardrobe.activeAccessories = active;
    commitAdjustedAccessories(true);
  });
}

export function isInlineTextInputFocused(): boolean {
  const el = document.activeElement;
  return Boolean(el && (el === skinCodeInputEl || el === accCodeInputEl));
}
