export function createTabletPresence({ request, onStatus, schedule = setTimeout, cancel = clearTimeout }) {
  let confirmed = false;
  let pending = false;
  let again = false;
  let stopped = false;
  let timer;
  async function send() {
    cancel(timer);
    if (stopped) return;
    if (pending) { again = true; return; }
    pending = true;
    try { const status = await request(confirmed); if (!stopped) onStatus(status); }
    catch (_) { /* The teacher marks the last heartbeat stale; retry on reconnect. */ }
    finally {
      pending = false;
      if (!stopped) {
        const immediate = again; again = false;
        timer = schedule(send, immediate ? 0 : 10000);
      }
    }
  }
  return {
    update(value) { confirmed = value; send(); },
    refresh: send,
    stop() { stopped = true; cancel(timer); },
  };
}
