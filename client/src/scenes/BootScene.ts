import Phaser from 'phaser';
import * as sharedNs from '@rift/shared';
import { getHero, type JoinOptions, type MapDef } from '@rift/shared';
import * as netNs from '../net';
import type { GameNet, JoinMatch } from '../net';
import { httpBaseOf, serverUrl, waitForServer } from '../net';
import { FakeGameNet } from '../dev/fakeNet';
import { DEV_MAP } from '../dev/fakeMap';
import { audio } from '../audio';
import { parseDevJoin, shouldSkipMenu } from './launch';

function setStatus(text: string): void {
  const dom = document.getElementById('net-status');
  if (dom) dom.textContent = text;
}

/**
 * Boot -> Menu or Game. With dev/test URL params (?hero, ?class, ?test, ?net=fake, ?bots) it joins straight away
 * like before; otherwise it shows the menu, and the menu flow comes back here with registry 'join' options set.
 */
export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  create(): void {
    audio.install();
    const join = this.registry.get('join') as JoinOptions | undefined;
    if (!join && !shouldSkipMenu(location.search)) {
      setStatus('Menu');
      this.scene.start('Menu');
      return;
    }
    const label = this.add
      .text(this.scale.width / 2, this.scale.height / 2, 'Đang kết nối...', { fontFamily: 'monospace', fontSize: '20px', color: '#e5e7eb' })
      .setOrigin(0.5);
    void this.start(label, join);
  }

  private async start(label: Phaser.GameObjects.Text, menuJoin: (JoinOptions & { roomCode?: string }) | undefined): Promise<void> {
    const dev = parseDevJoin(location.search, (id) => !!getHero(id));
    const joinMatch = (netNs as { joinMatch?: JoinMatch }).joinMatch;
    const realMap = (sharedNs as { RIFT_MAP?: MapDef }).RIFT_MAP;
    const map: MapDef = realMap ?? DEV_MAP;
    let net: GameNet;
    let warn = '';
    try {
      if (!dev.fake && joinMatch) {
        const opts: JoinOptions = menuJoin ?? ({
          name: 'Player',
          ...(dev.heroId ? { heroId: dev.heroId } : {}),
          ...(dev.devClass ? { devClass: dev.devClass } : {}),
          ...(dev.bots ?? {}),
        } as JoinOptions);
        // Free hosts sleep when idle: wait for /health (up to ~90 s) and tell the player why it is slow.
        await waitForServer({
          baseUrl: httpBaseOf(serverUrl()),
          onWaiting: () => {
            label.setText('Server đang khởi động, có thể mất ~1 phút...');
            setStatus('Waking server...');
          },
        });
        net = await joinMatch(opts);
      } else {
        if (!dev.fake) warn = ' (joinMatch not available, using fake net)';
        net = new FakeGameNet(map, menuJoin?.heroId ?? dev.heroId);
      }
    } catch (err: unknown) {
      const msg = menuJoin?.roomCode && /not found|locked|full|maxClients/i.test(String(err))
        ? `Không vào được phòng ${menuJoin.roomCode}: phòng không tồn tại hoặc đã đầy.`
        : `Kết nối thất bại: ${String(err)}`;
      label.setText(msg);
      setStatus(`Connection failed: ${String(err)}`);
      if (menuJoin) {
        // Came from the menu: go back to it with the error shown.
        this.registry.remove('join');
        this.registry.set('menuNotice', msg);
        this.time.delayedCall(1800, () => this.scene.start('Menu'));
      }
      return;
    }
    setStatus(`Connected to room ${net.roomId}${warn}`);
    this.registry.set('net', net);
    this.registry.set('map', map);
    // custom room: wait in the lobby (it moves on to the match by itself once the host starts)
    this.scene.start(menuJoin?.lobby || menuJoin?.roomCode ? 'Lobby' : 'Game');
  }
}
