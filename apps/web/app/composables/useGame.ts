import { io, type Socket } from 'socket.io-client';
import type { CampaignState, ClientEvents, Role, SeatNo, ServerEvents } from '@mythkeeper/engine';

export type GameSocket = Socket<ServerEvents, ClientEvents>;

/**
 * Live connection to one campaign. Keeps `state` fresh from server pushes and re-joins after reconnects (phones sleep, Wi-Fi drops). Event handlers are registered with `on`.
 */
export function useGame(campaignId: string, role: Role, seatNo?: SeatNo) {
  const state = shallowRef<CampaignState | null>(null);
  const connected = ref(false);
  const error = ref<string | null>(null);
  const socket: GameSocket = io('/game', { transports: ['websocket', 'polling'], reconnectionDelayMax: 4000 });

  socket.on('connect', () => {
    connected.value = true;
    socket.emit('join', { campaignId, role, seatNo }, (r) => {
      error.value = r.ok ? null : (r.error ?? 'Nie udało się dołączyć.');
    });
  });
  socket.on('disconnect', () => {
    connected.value = false;
  });
  socket.on('state', (s) => {
    state.value = s;
    enterWorld(s);
  });

  // The first state comes over HTTP so the page renders even before the socket is up.
  useApi()
    .get<CampaignState>(`/campaigns/${campaignId}`)
    .then((s) => {
      if (!state.value) {
        state.value = s;
        enterWorld(s);
      }
    })
    .catch((e: Error) => {
      error.value = e.message;
    });

  onBeforeUnmount(() => socket.disconnect());

  function on<E extends keyof ServerEvents>(event: E, handler: ServerEvents[E]) {
    socket.on(event, handler as never);
    onBeforeUnmount(() => socket.off(event, handler as never));
  }

  return { state, connected, error, socket, on };
}
