import { randomUUID } from 'node:crypto';

// A separate namespace also reaches anonymous onboarding pages and remains
// connected when the game socket reconnects to refresh participant credentials.
export function createTabletReload(io, { timeout = 3000 } = {}) {
  const tablets = io.of('/tablets');
  let pending = null;
  return {
    reload() {
      if (pending) return pending;
      const targets = [...tablets.sockets.values()];
      const id = randomUUID();
      pending = Promise.all(targets.map(async (socket) => {
        try {
          const reply = await socket.timeout(timeout).emitWithAck('tablet_reload', { id });
          return reply?.id === id;
        } catch (_) { return false; }
      })).then((replies) => ({ connected: targets.length, acknowledged: replies.filter(Boolean).length }))
        .finally(() => { pending = null; });
      return pending;
    },
  };
}
