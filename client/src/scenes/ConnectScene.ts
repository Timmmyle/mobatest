import Phaser from 'phaser';
import { connectToMatch } from '../net';

/** T0.1 smoke scene: connects to a MatchRoom and shows the room id. Replaced by Boot/Menu scenes later. */
export class ConnectScene extends Phaser.Scene {
  private label!: Phaser.GameObjects.Text;

  constructor() {
    super('Connect');
  }

  create(): void {
    this.label = this.add
      .text(this.scale.width / 2, this.scale.height / 2, 'Connecting...', {
        fontFamily: 'monospace',
        fontSize: '20px',
        color: '#e5e7eb',
      })
      .setOrigin(0.5);
    this.scale.on('resize', (size: Phaser.Structs.Size) => this.label.setPosition(size.width / 2, size.height / 2));

    connectToMatch({ name: 'Player' })
      .then((conn) => this.setStatus(`Connected to room ${conn.roomId}`))
      .catch((err: unknown) => this.setStatus(`Connection failed: ${String(err)}`));
  }

  private setStatus(text: string): void {
    this.label.setText(text);
    const dom = document.getElementById('net-status');
    if (dom) dom.textContent = text;
  }
}
