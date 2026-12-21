import * as THREE from 'three';
import type { CatSkinConfig } from './catSkins';
import type {
  Character3DAccessoryFit,
  Character3DAdapter,
  Character3DCafeState,
  Character3DFishingState,
  Character3DFrameState,
} from './customCharacterTypes';
import { NaiwaDeskGlbDevOverlay, type NaiwaDeskDevHost } from './naiwaDeskGlbDev';

/**
 * 3D Naiwa ("奶蛙") character adapter for KuroCatEngine3D.
 *
 * Mounts the 5189 GLB Naiwa desk rig (`NaiwaDeskGlbDevOverlay`) cleanly with
 * zero legacy procedural fallback mesh (so there is never an old-model flash
 * during initial load or Vite HMR).
 */
export class NaiwaCharacter3D implements Character3DAdapter {
  public readonly id = 'naiwa';
  public readonly root = new THREE.Group();

  private readonly devGlbOverlay: NaiwaDeskGlbDevOverlay | null = null;
  private lastThinkAmt = 0;
  private reactionUntil = 0;
  private reactionKind = '';
  private reactionPhase = 0;

  constructor(devHost?: NaiwaDeskDevHost) {
    this.root.name = 'NaiwaCharacter3D';
    if (devHost) {
      this.devGlbOverlay = new NaiwaDeskGlbDevOverlay(devHost);
      this.root.add(this.devGlbOverlay.group);
    }
  }

  public setVisible(visible: boolean): void {
    this.root.visible = visible;
    this.devGlbOverlay?.setVisible(visible);
  }

  public isReady(): boolean {
    if (!this.devGlbOverlay) return true;
    return this.devGlbOverlay.isReady();
  }

  public preload(): void {
    this.devGlbOverlay?.preload();
  }

  public isAnimating(): boolean {
    if (!this.root.visible) return false;
    return (
      this.lastThinkAmt > 0.02 ||
      performance.now() < this.reactionUntil ||
      (this.devGlbOverlay?.isAnimating() ?? false)
    );
  }

  /** 奶娃的反应动作：电摇 = 整体左右高频摇摆 + 下蹲抖动；挥手/欢呼用点头+侧摆 */
  public triggerReaction(action: string, durationMs = 2400): void {
    if (!this.root.visible) return;
    const kind = action === 'dianyao' || action === 'dance' ? 'dianyao' : 'generic';
    this.reactionKind = kind;
    this.reactionUntil = performance.now() + Math.max(800, Math.min(6000, durationMs));
    this.reactionPhase = 0;
  }

  public isActionBlockingKnit(): boolean {
    if (!this.root.visible) return false;
    return this.devGlbOverlay?.isActionBlockingKnit() ?? false;
  }

  public setSkin(_skin: CatSkinConfig): void {
    // 5189 GLB carries Naiwa's native clay texture & paired eye projection shader.
  }

  public onKeyDown(worldTarget: THREE.Vector3, side: -1 | 1, _useTail: boolean): void {
    this.devGlbOverlay?.onKeyDown(worldTarget, side);
  }

  public onTapZone(zone: 'nose' | 'chin' | 'tail' | 'head' | 'body'): void {
    this.devGlbOverlay?.onTapZone(zone);
  }

  public syncDeskTransform(deskHopY: number, peek: number): boolean {
    return this.devGlbOverlay?.syncDeskTransform(deskHopY, peek) ?? false;
  }

  public updateFishingPose(fishing: Character3DFishingState): void {
    if (!this.root.visible) return;
    if (fishing.active) {
      this.root.position.copy(fishing.rootPos);
      this.root.rotation.copy(fishing.rootRot);
      this.root.scale.setScalar(fishing.rootScale);
      this.root.updateMatrixWorld(true);
    }
    this.devGlbOverlay?.updateFishingPose(fishing);
  }

  public updateCafePose(cafe: Character3DCafeState): void {
    if (!this.root.visible && cafe.active) return;
    if (cafe.active) {
      this.root.position.copy(cafe.rootPos);
      this.root.rotation.copy(cafe.rootRot);
      this.root.scale.setScalar(cafe.rootScale);
      this.root.updateMatrixWorld(true);
    }
    this.devGlbOverlay?.updateCafePose(cafe);
  }

  public update(state: Character3DFrameState): void {
    if (!this.root.visible) return;

    const thinkAllowed =
      state.peekAmt < 0.08 &&
      state.privacyAmt < 0.08 &&
      state.scruffAmt < 0.08 &&
      !(this.devGlbOverlay?.isActionBlockingKnit() ?? false);
    const thinkW = thinkAllowed ? Math.max(0, Math.min(1, state.thinkAmt ?? 0)) : 0;
    const thinkPhase = state.thinkPhase ?? 0;
    this.lastThinkAmt = thinkW;

    this.root.position.copy(state.rootPos);
    this.root.rotation.copy(state.rootRot);
    if (thinkW > 0.002) {
      this.root.rotation.x += -0.032 * thinkW;
      this.root.rotation.y += (-0.055 + Math.sin(thinkPhase * 0.5) * 0.04) * thinkW;
      this.root.rotation.z += (0.065 + Math.sin(thinkPhase) * 0.024) * thinkW;
    }
    // 反应动作：奶蛙本体摇摆抖动
    const now = performance.now();
    if (now < this.reactionUntil) {
      this.reactionPhase += (state.dt || 0.016) * (this.reactionKind === 'dianyao' ? 12.6 : 7);
      const remain = Math.min(1, (this.reactionUntil - now) / 300);
      const sway = Math.sin(this.reactionPhase) * remain;
      if (this.reactionKind === 'dianyao') {
        this.root.rotation.z += sway * 0.22;
        this.root.rotation.y += sway * 0.12;
        this.root.position.y -= (0.5 + 0.5 * Math.abs(sway)) * 0.05 * remain;
      } else {
        this.root.rotation.z += sway * 0.10;
        this.root.rotation.x += Math.abs(sway) * 0.06;
      }
    }
    this.root.scale.setScalar(state.rootScale);
    this.root.updateMatrixWorld(true);

    this.devGlbOverlay?.update(state);
  }

  public getAccessoryFit(): Character3DAccessoryFit | null {
    return this.devGlbOverlay?.getAccessoryFit() ?? null;
  }

  public dispose(): void {
    this.devGlbOverlay?.dispose();
    this.root.clear();
  }
}
