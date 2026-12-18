import { Room, type Client } from '@colyseus/core';
import {
  C2S,
  MAX_PLAYERS,
  TEAM_SIZE,
  TICK_MS,
  type InputMsg,
  type JoinOptions,
  type Team,
} from '@rift/shared';
import { HeroState, MatchState } from '../schema';

/**
 * Minimal match room (T0.1). moba-engine replaces the internals in T1.1:
 * tick loop → sim/World, input buffering, spawn points from the map.
 */
export class MatchRoom extends Room<{ state: MatchState }> {
  override maxClients = MAX_PLAYERS;

  /** Latest input per sessionId (T1.1 turns this into a queue by seq). */
  private latestInput = new Map<string, InputMsg>();

  override onCreate(): void {
    this.setState(new MatchState());
    this.state.phase = 'playing';
    this.setPatchRate(TICK_MS);

    this.onMessage(C2S.input, (client, msg: InputMsg) => {
      this.latestInput.set(client.sessionId, msg);
    });

    this.setSimulationInterval(() => this.update(), TICK_MS);
  }

  override onJoin(client: Client, options?: JoinOptions): void {
    const hero = new HeroState();
    hero.id = `hero_${client.sessionId}`;
    hero.sessionId = client.sessionId;
    hero.kind = 'hero';
    hero.name = options?.name ?? `Player ${this.clients.length}`;
    hero.defId = options?.heroId ?? '';
    hero.team = this.pickTeam(options?.team);
    this.state.heroes.set(hero.id, hero);
  }

  override onLeave(client: Client): void {
    this.state.heroes.delete(`hero_${client.sessionId}`);
    this.latestInput.delete(client.sessionId);
  }

  private update(): void {
    this.state.tick++;
    this.state.timeMs += TICK_MS;
  }

  private pickTeam(preferred?: Team): Team {
    let blue = 0;
    let red = 0;
    this.state.heroes.forEach((h) => (h.team === 'blue' ? blue++ : red++));
    if (preferred === 'blue' && blue < TEAM_SIZE) return 'blue';
    if (preferred === 'red' && red < TEAM_SIZE) return 'red';
    return blue <= red ? 'blue' : 'red';
  }
}
