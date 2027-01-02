import type { Server } from 'node:http';

/**
 * Done before Docker kills the container, 10 seconds after asking it to stop. That wait is set where the container is run
 * (`stop_grace_period`, `--stop-timeout`): the default can be shorter, about 3 seconds on some setups.
 */
const STOP_MS = 9000;
/** How often connections whose request is done are closed while the last ones finish. */
const IDLE_MS = 100;

/**
 * Stops the server when asked (SIGTERM from Docker, SIGINT from Ctrl+C or pm2): no new connections, the requests already
 * here finish, then the process ends. As a container's first process, Node ignores SIGTERM unless the program handles it.
 * A second signal, or `stopMs`, ends it at once.
 */
export function stopOnSignal(server: Server, exit: (code: number) => void = code => process.exit(code), stopMs = STOP_MS): () => void {
  let stopping = false;
  const stop = () => {
    if (stopping) return exit(1);
    stopping = true;
    // A browser keeps its connection open after the answer, which alone would hold the process.
    const idle = setInterval(() => server.closeIdleConnections(), IDLE_MS);
    const late = setTimeout(() => exit(1), stopMs);
    server.close(() => {
      clearInterval(idle);
      clearTimeout(late);
      exit(0);
    });
    server.closeIdleConnections();
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  return stop;
}
