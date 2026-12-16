import { Logger } from '@nestjs/common';
import { ConnectedSocket, MessageBody, OnGatewayDisconnect, OnGatewayInit, SubscribeMessage, WebSocketGateway } from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import type { Role, SeatNo } from '@mythkeeper/engine';
import { Broadcaster, roomOf, seatRoomOf } from './broadcaster.service';
import { SessionService } from './session.service';
import { TurnService } from './turn.service';

interface JoinBody {
  campaignId: string;
  role: Role;
  seatNo?: SeatNo;
}

@WebSocketGateway({ namespace: '/game', cors: { origin: true } })
export class GameGateway implements OnGatewayInit, OnGatewayDisconnect {
  private readonly log = new Logger(GameGateway.name);
  /** Per campaign, per table socket: is its voice playing. The table speaks when any of its screens does (a reconnect leaves the old socket around for a while). */
  private readonly voices = new Map<string, Map<string, boolean>>();

  constructor(
    private readonly bus: Broadcaster,
    private readonly session: SessionService,
    private readonly turns: TurnService,
  ) {}

  afterInit(server: Server): void {
    this.bus.attach(server);
  }

  @SubscribeMessage('join')
  async join(@ConnectedSocket() socket: Socket, @MessageBody() body: JoinBody) {
    // Set before any await: the table sends its voice state right after joining, and that message must not find the socket unknown.
    if (body?.role === 'table' && typeof body.campaignId === 'string') socket.data.table = body.campaignId;
    try {
      const state = await this.session.state(body.campaignId);
      await socket.join(roomOf(body.campaignId));
      if (body.role === 'player' && (body.seatNo === 1 || body.seatNo === 2)) {
        await socket.join(seatRoomOf(body.campaignId, body.seatNo));
        socket.data.seat = { campaignId: body.campaignId, seatNo: body.seatNo };
        this.bus.markPresent(body.campaignId, body.seatNo, socket.id, true);
        void this.session.broadcast(body.campaignId);
        // A phone that joins (or comes back) mid-narration must know the table is speaking right now.
        socket.emit('table.speaking', { speaking: this.speaking(body.campaignId) });
      }
      // While a roll's outcome waits for the narrator, the newcomer sees what the others see.
      socket.emit('state', this.bus.stateFor(body.campaignId, state));
      // The table or a phone opens a story in play: the GM prompt is read now, not on the first turn.
      if (body.role === 'table' || body.role === 'player') this.turns.warm(body.campaignId);
      return { ok: true };
    } catch (e) {
      this.log.warn(`join failed: ${(e as Error).message}`);
      return { ok: false, error: 'Nie ma takiej kampanii.' };
    }
  }

  /** The table relays when it speaks, so phones on an open microphone do not send the GM's own voice back as a player's words. */
  @SubscribeMessage('table.voice')
  voice(@ConnectedSocket() socket: Socket, @MessageBody() body: { speaking?: unknown }) {
    const campaignId = socket.data.table as string | undefined;
    if (!campaignId) return;
    this.setVoice(campaignId, socket.id, body?.speaking === true);
  }

  /** The table reads a line aloud now: the phones show it at the same moment as the TV's subtitles. */
  @SubscribeMessage('table.line')
  line(@ConnectedSocket() socket: Socket, @MessageBody() body: { turnId?: unknown; seq?: unknown }) {
    const campaignId = socket.data.table as string | undefined;
    if (!campaignId || typeof body?.turnId !== 'string' || typeof body.seq !== 'number') return;
    this.bus.toCampaign(campaignId, 'narration.shown', { turnId: body.turnId, seq: body.seq });
  }

  private speaking(campaignId: string): boolean {
    return [...(this.voices.get(campaignId)?.values() ?? [])].some(Boolean);
  }

  /** Records one screen's voice (null: the screen left) and tells the phones when the table as a whole starts or stops speaking. */
  private setVoice(campaignId: string, socketId: string, speaking: boolean | null): void {
    const before = this.speaking(campaignId);
    const screens = this.voices.get(campaignId) ?? new Map<string, boolean>();
    if (speaking === null) screens.delete(socketId);
    else screens.set(socketId, speaking);
    if (screens.size) this.voices.set(campaignId, screens);
    else this.voices.delete(campaignId);
    const after = this.speaking(campaignId);
    if (after === before) return;
    this.bus.toCampaign(campaignId, 'table.speaking', { speaking: after });
    this.bus.tableSpeaking(campaignId, after);
  }

  handleDisconnect(socket: Socket): void {
    // A screen that went away is silent; if it was the only one speaking, the phones may listen again.
    if (socket.data.table) this.setVoice(socket.data.table as string, socket.id, null);
    const seat = socket.data.seat as { campaignId: string; seatNo: SeatNo } | undefined;
    if (!seat) return;
    this.bus.markPresent(seat.campaignId, seat.seatNo, socket.id, false);
    void this.session.broadcast(seat.campaignId);
  }
}
