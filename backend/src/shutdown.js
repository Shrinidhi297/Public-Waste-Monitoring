/**
 * Creates a robust graceful shutdown handler.
 *
 * Guarantees:
 * 1. Safe handling of SIGINT and SIGTERM.
 * 2. Idempotence: ignores duplicate signals once shutdown has started.
 * 3. Bounded timeout: prevents open or keep-alive connections from hanging the process indefinitely.
 * 4. Clean resource release: closes the HTTP server and database pool.
 *
 * @param {import('node:http').Server} httpServer
 * @param {() => Promise<void>} closeDbFn
 * @param {object} [options]
 * @param {number} [options.timeoutMs=10000]
 * @param {(code: number) => void} [options.exitFn=process.exit]
 * @param {{ log: Function, error: Function, warn: Function }} [options.logger=console]
 * @returns {(signal: string) => Promise<void>}
 */
export function createShutdownHandler(httpServer, closeDbFn, options = {}) {
  let isShuttingDown = false;
  const timeoutMs = options.timeoutMs ?? 10000;
  const exitFn = options.exitFn ?? process.exit;
  const logger = options.logger ?? console;

  return async function shutdown(signal) {
    if (isShuttingDown) {
      return;
    }
    isShuttingDown = true;

    logger.log(`${signal} received. Shutting down gracefully...`);

    // Bounded timeout so open/keep-alive connections cannot cause the process to hang indefinitely
    const forceExitTimer = setTimeout(() => {
      logger.error(`Shutdown timed out after ${timeoutMs}ms. Forcing exit.`);
      exitFn(1);
    }, timeoutMs);

    if (typeof forceExitTimer.unref === 'function') {
      forceExitTimer.unref();
    }

    // Stop accepting new connections and close existing connections
    httpServer.close(async (err) => {
      clearTimeout(forceExitTimer);
      if (err) {
        logger.error('Error closing HTTP server:', err.message);
      } else {
        logger.log('HTTP server closed.');
      }

      // Close the database connection pool cleanly
      try {
        await closeDbFn();
        logger.log('Database pool closed.');
      } catch (dbErr) {
        logger.error('Error closing database pool:', dbErr.message);
      }

      exitFn(err ? 1 : 0);
    });
  };
}
