import Phaser from 'phaser';
import * as sharedNs from '@rift/shared';
import type { MapDef } from '@rift/shared';
import * as netNs from '../net';
import type { GameNet, JoinMatch } from '../net';
import { FakeGameNet } from '../dev/fakeNet';
import { DEV_MAP } from '../dev/fakeMap';

function setStatus(text: string): void {
  const dom = document.getElementById('net-status');
  if (dom) dom.textContent = text;
}

/** Boot -> Game. Picks the net source (?net=fake or real joinMatch) and the map (RIFT_MAP or dev map). */
export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  create(): void {
    const label = this.add
      .text(this.scale.width / 2, this.scale.height / 2, 'Connecting...', { fontFamily: 'monospace', fontSize: '20px', color: '#e5e7eb' })
      .setOrigin(0.5);
    void this.start(label);
  }

  private async start(label: Phaser.GameObjects.Text): Promise<void> {
    const qs = new URLSearchParams(location.search);
    const wantFake = qs.get('net') === 'fake';
    // Dev: ?class=tank|fighter|assassin|mage|marksman picks the hero class (JoinOptions.devClass, engine T2.1).
    const cls = qs.get('class');
    const devClass = cls && ['tank', 'fighter', 'assassin', 'mage', 'marksman'].includes(cls) ? { devClass: cls } : {};
    const joinMatch = (netNs as { joinMatch?: JoinMatch }).joinMatch;
    const realMap = (sharedNs as { RIFT_MAP?: MapDef }).RIFT_MAP;
    const map: MapDef = realMap ?? DEV_MAP;
    let net: GameNet;
    let warn = '';
    try {
      if (!wantFake && joinMatch) {
        net = await joinMatch({ name: 'Player', ...devClass } as Parameters<JoinMatch>[0]);
      } else {
        if (!wantFake) warn = ' (joinMatch not available, using fake net)';
        net = new FakeGameNet(map);
      }
    } catch (err: unknown) {
      const msg = `Connection failed: ${String(err)}`;
      label.setText(msg);
      setStatus(msg);
      return;
    }
    const text = `Connected to room ${net.roomId}${warn}`;
    setStatus(text);
    this.registry.set('net', net);
    this.registry.set('map', map);
    this.scene.start('Game');
  }
}
