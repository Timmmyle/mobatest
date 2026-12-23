import Phaser from 'phaser';
import { viewSize } from '../render/display';
import { audio } from '../audio';
import { uiState } from '../input/castSettings';
import { label, makeButton, makePanel, makeSettingsBlock } from './widgets';

/** In-match Esc menu (resume / volume / leave). The match keeps running (online), this is only an overlay. */
export class PauseMenu {
  private root: Phaser.GameObjects.Container | null = null;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly onLeave: () => void,
  ) {}

  get open(): boolean {
    return this.root !== null;
  }

  toggle(): void {
    if (this.root) this.close();
    else this.show();
  }

  show(): void {
    if (this.root) return;
    audio.play('uiClick');
    const s = this.scene;
    const { width: w, height: h } = viewSize(s);
    const cx = w / 2;
    const cy = h / 2;
    const pw = 400;
    const ph = 470;
    const top = cy - ph / 2;
    const c = s.add.container(0, 0).setDepth(30);
    const shade = s.add.rectangle(cx, cy, w, h, 0x000000, 0.55).setInteractive();
    const block = makeSettingsBlock(s, cx, top + 64, pw - 60);
    const resume = makeButton(s, cx, top + ph - 100, 260, 40, 'Tiếp tục (Esc)', () => this.close(), { primary: true, size: 18 });
    const leave = makeButton(s, cx, top + ph - 50, 260, 40, 'Rời trận', () => { this.close(); this.onLeave(); }, { size: 18 });
    c.add([shade, makePanel(s, cx, cy, pw, ph), label(s, cx, top + 30, 'Tạm dừng', 24, '#fde047'), ...block.objs, ...resume.objs, ...leave.objs]);
    this.root = c;
    uiState.modal = true;
  }

  close(): void {
    if (!this.root) return;
    audio.play('uiBack');
    this.destroy();
  }

  destroy(): void {
    this.root?.destroy();
    this.root = null;
    uiState.modal = false;
  }
}
