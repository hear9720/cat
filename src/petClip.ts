/**
 * 离线技能自定义动作 clip 格式。
 * 技能 JSON 通过 KuroSkill.pet.playClip(clip) 传进来，主程序插值后驱动 2D/3D 引擎的语义通道。
 */

export const PET_CLIP_CHANNELS = [
  'sway',    // 左右摆动 -1..1
  'crouch',  // 下蹲 0..1
  'lean',    // 前后俯仰 -1..1
  'tilt',    // 歪头 -1..1
  'ears',    // 耳朵抖动 -1..1
  'tail',    // 尾巴摆动 -1..1
  'gazeX',   // 视线水平 -1..1
  'gazeY',   // 视线垂直 -1..1
  'pawL',    // 左爪偏移 [x, y]，各 -1..1
  'pawR',    // 右爪偏移 [x, y]，各 -1..1
] as const;

export type PetClipChannel = (typeof PET_CLIP_CHANNELS)[number];

export type PetClipTrack =
  | Array<[number, number]>
  | Array<[number, number, number]>;

export interface PetClip {
  durationMs: number;
  loop?: boolean;
  tracks: Partial<Record<PetClipChannel, PetClipTrack>>;
}

const MAX_DURATION_MS = 30_000;
const MIN_DURATION_MS = 200;
const MAX_KEYFRAMES = 512;

/** 校验并规范化技能传来的 clip，拒绝非法数据、钳制数值范围 */
export function normalizePetClip(raw: unknown): PetClip | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const duration = typeof obj.durationMs === 'number' && Number.isFinite(obj.durationMs)
    ? Math.round(obj.durationMs)
    : 0;
  if (duration < MIN_DURATION_MS || duration > MAX_DURATION_MS) return null;
  const rawTracks = obj.tracks;
  if (!rawTracks || typeof rawTracks !== 'object') return null;
  const tracks: Partial<Record<PetClipChannel, PetClipTrack>> = {};
  let any = false;
  for (const ch of PET_CLIP_CHANNELS) {
    const frames = (rawTracks as Record<string, unknown>)[ch];
    if (!Array.isArray(frames) || frames.length === 0) continue;
    if (frames.length > MAX_KEYFRAMES) continue;
    const isPair = ch === 'pawL' || ch === 'pawR';
    const norm: number[][] = [];
    let ok = true;
    for (const f of frames) {
      if (!Array.isArray(f)) { ok = false; break; }
      const wantLen = isPair ? 3 : 2;
      if (f.length !== wantLen || f.some((v) => typeof v !== 'number' || !Number.isFinite(v))) {
        ok = false;
        break;
      }
      const t = Math.max(0, Math.min(duration, Math.round(f[0] as number)));
      const vals = (f.slice(1) as number[]).map((v) => Math.max(-1, Math.min(1, v)));
      norm.push([t, ...vals]);
    }
    if (!ok || norm.length === 0) continue;
    norm.sort((a, b) => a[0] - b[0]);
    tracks[ch] = norm as PetClipTrack;
    any = true;
  }
  if (!any) return null;
  return { durationMs: duration, loop: obj.loop === true, tracks };
}

/** 在关键帧之间线性插值，返回该通道当前值（未定义通道返回 undefined） */
export function samplePetClipTrack(
  track: PetClipTrack | undefined,
  timeMs: number,
): number | [number, number] | undefined {
  if (!track || track.length === 0) return undefined;
  const first = track[0];
  if (timeMs <= first[0]) return first.length === 3 ? [first[1], first[2]] : first[1];
  const last = track[track.length - 1];
  if (timeMs >= last[0]) return last.length === 3 ? [last[1], last[2]] : last[1];
  for (let i = 1; i < track.length; i++) {
    const a = track[i - 1];
    const b = track[i];
    if (timeMs > b[0]) continue;
    const span = b[0] - a[0];
    const u = span <= 0 ? 1 : (timeMs - a[0]) / span;
    if (a.length === 3 && b.length === 3) {
      return [
        a[1] + (b[1] - a[1]) * u,
        a[2] + (b[2] - a[2]) * u,
      ];
    }
    return a[1] + (b[1] - a[1]) * u;
  }
  return undefined;
}
