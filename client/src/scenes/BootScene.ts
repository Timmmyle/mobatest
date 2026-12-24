import Phaser from 'phaser';
import * as sharedNs from '@rift/shared';
import { getHero, type JoinOptions, type MapDef } from '@rift/shared';
import * as netNs from '../net';
import type { GameNet, JoinMatch } from '../net';
import { httpBaseOf, serverUrl, waitForServer } from '../net';
import { FakeGameNet } from '../dev/fakeNet';
import { useUiCamera, viewSize } from '../render/display';
import { preloadEnv } from '../render/envArt';
import { preloadRigs } from '../render/heroRig';
import { DEV_MAP } from '../dev/fakeMap';
import { audio } from '../audio';
import { parseDevJoin, shouldSkipMenu } from './launch';
import { wakeElapsedLabel, wakeProgress, wakeTip } from './wakeScreen';
import { label as uiLabel, makeButton, PAL } from '../ui/widgets';

function setStatus(text: string): void {
  const dom = document.getElementById('net-status');
  if (dom) dom.textContent = text;
}

/**
 * Boot -> Menu or Game. With dev/test URL params (?hero, ?class, ?test, ?net=fake, ?bots) it joins straight away
 * like before; otherwise it shows the menu, and the menu flow comes back here with registry 'join' options set.
 */
export class BootScene extends Phaser.Scene {
  /** Bumped on every create() and on "Quay lại": an older start() that finishes its wait later is dropped. */
  private attempt = 0;
  private wait: WaitScreen | null = null;

  constructor() {
    super('Boot');
  }

  /** "Quay lại" on the wait screen: back to the menu, the join in progress is abandoned. */
  private cancelWait(): void {
    this.attempt++;
    this.closeWait();
    this.registry.remove('join');
    setStatus('Menu');
    this.scene.start('Menu');
  }

  private closeWait(): void {
    this.wait?.destroy();
    this.wait = null;
  }

  preload(): void {
    preloadRigs(this);
    preloadEnv(this);
  }

  create(): void {
    useUiCamera(this);
    this.attempt++;
    this.events.once('shutdown', () => this.closeWait());
    audio.install();
    const join = this.registry.get('join') as JoinOptions | undefined;
    if (!join && !shouldSkipMenu(location.search)) {
      setStatus('Menu');
      this.scene.start('Menu');
      return;
    }
    const label = this.add
      .text(viewSize(this).width / 2, viewSize(this).height / 2, 'Đang kết nối...', { fontFamily: 'monospace', fontSize: '20px', color: '#e5e7eb' })
      .setOrigin(0.5);
    void this.start(label, join);
  }

  private async start(label: Phaser.GameObjects.Text, menuJoin: (JoinOptions & { roomCode?: string }) | undefined): Promise<void> {
    const attempt = this.attempt;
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
          ...(dev.team ? { team: dev.team } : {}),
        } as JoinOptions);
        // Free hosts sleep when idle: wait for /health (up to ~90 s) and show a wait screen meanwhile.
        await waitForServer({
          baseUrl: httpBaseOf(serverUrl()),
          onWaiting: () => {
            if (attempt !== this.attempt) return;
            setStatus('Waking server...');
            this.wait = new WaitScreen(this, label, menuJoin ? () => this.cancelWait() : null);
          },
        });
        if (attempt !== this.attempt) return;
        this.closeWait();
        label.setText('Đang kết nối...');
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

/**
 * "Server is starting" screen: message, progress bar with elapsed time, rotating tips and (from the menu) a back
 * button. The bar is an estimate (see wakeScreen.ts); it closes when /health answers.
 */
class WaitScreen {
  private readonly start = Date.now();
  private readonly bg: Phaser.GameObjects.Rectangle;
  private readonly fill: Phaser.GameObjects.Rectangle;
  private readonly elapsed: Phaser.GameObjects.Text;
  private readonly tip: Phaser.GameObjects.Text;
  private readonly back: ReturnType<typeof makeButton> | null;
  private readonly timer: Phaser.Time.TimerEvent;
  private readonly onResize = (): void => this.layout();

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly title: Phaser.GameObjects.Text,
    onBack: (() => void) | null,
  ) {
    title.setText('Server đang khởi động, thường mất khoảng 1 phút...');
    this.bg = scene.add.rectangle(0, 0, 10, 14, PAL.panel).setStrokeStyle(2, PAL.border).setOrigin(0, 0.5);
    this.fill = scene.add.rectangle(0, 0, 0, 10, PAL.accent).setOrigin(0, 0.5);
    this.elapsed = uiLabel(scene, 0, 0, wakeElapsedLabel(0), 14, PAL.dim);
    this.tip = uiLabel(scene, 0, 0, wakeTip(0), 16, PAL.text);
    this.back = onBack ? makeButton(scene, 0, 0, 180, 42, 'Quay lại menu', onBack, { size: 16 }) : null;
    this.timer = scene.time.addEvent({ delay: 200, loop: true, callback: () => this.tick() });
    scene.scale.on('resize', this.onResize);
    this.layout();
    this.tick();
  }

  private layout(): void {
    const { width, height } = viewSize(this.scene);
    const cx = width / 2;
    const cy = height / 2;
    const barW = Math.min(420, width - 60);
    this.title.setPosition(cx, cy - 50);
    this.bg.setPosition(cx - barW / 2, cy).setSize(barW, 14);
    this.fill.setPosition(cx - barW / 2 + 2, cy);
    this.elapsed.setPosition(cx, cy + 26);
    this.tip.setPosition(cx, cy + 70).setWordWrapWidth(Math.min(560, width - 40));
    if (this.back) {
      this.back.box.setPosition(cx, cy + 130);
      this.back.text.setPosition(cx, cy + 130);
    }
    this.tick();
  }

  private tick(): void {
    const ms = Date.now() - this.start;
    const inner = Math.max(0, this.bg.width - 4);
    this.fill.setSize(inner * wakeProgress(ms), 10);
    this.elapsed.setText(wakeElapsedLabel(ms));
    this.tip.setText(wakeTip(ms));
  }

  destroy(): void {
    this.timer.remove();
    this.scene.scale.off('resize', this.onResize);
    this.bg.destroy();
    this.fill.destroy();
    this.elapsed.destroy();
    this.tip.destroy();
    this.back?.objs.forEach((o) => o.destroy());
    this.title.setPosition(viewSize(this.scene).width / 2, viewSize(this.scene).height / 2);
  }
}
