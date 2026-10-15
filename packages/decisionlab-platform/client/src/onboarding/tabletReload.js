export function attachTabletReload(socket, {
  reload = () => window.location.reload(),
  schedule = setTimeout,
  cancel = clearTimeout,
} = {}) {
  let timer = null;
  const receive = (command, acknowledge) => {
    if (typeof command?.id !== 'string' || !command.id || typeof acknowledge !== 'function') return;
    acknowledge({ id: command.id });
    // Send the acknowledgement before navigation closes the connection.
    if (timer === null) timer = schedule(reload, 200);
  };
  socket.on('tablet_reload', receive);
  socket.connect();
  return () => {
    socket.off('tablet_reload', receive);
    if (timer !== null) cancel(timer);
    socket.disconnect();
  };
}
