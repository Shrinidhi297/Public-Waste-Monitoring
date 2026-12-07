import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createShutdownHandler } from '../src/shutdown.js';

describe('createShutdownHandler', () => {
  test('gracefully closes HTTP server and database pool on signal', async () => {
    let serverClosed = false;
    let poolClosed = false;
    let exitCode = null;

    const mockServer = {
      close: (cb) => {
        serverClosed = true;
        cb(null);
      },
    };

    const mockCloseDb = async () => {
      poolClosed = true;
    };

    const mockExit = (code) => {
      exitCode = code;
    };

    const mockLogger = {
      log: () => {},
      error: () => {},
      warn: () => {},
    };

    const handler = createShutdownHandler(mockServer, mockCloseDb, {
      timeoutMs: 1000,
      exitFn: mockExit,
      logger: mockLogger,
    });

    await handler('SIGTERM');

    assert.equal(serverClosed, true);
    assert.equal(poolClosed, true);
    assert.equal(exitCode, 0);
  });

  test('is idempotent and ignores duplicate signals', async () => {
    let closeCallCount = 0;

    const mockServer = {
      close: (cb) => {
        closeCallCount += 1;
        cb(null);
      },
    };

    const mockCloseDb = async () => {};
    const mockExit = () => {};
    const mockLogger = { log: () => {}, error: () => {}, warn: () => {} };

    const handler = createShutdownHandler(mockServer, mockCloseDb, {
      timeoutMs: 1000,
      exitFn: mockExit,
      logger: mockLogger,
    });

    await handler('SIGTERM');
    await handler('SIGINT');
    await handler('SIGTERM');

    assert.equal(closeCallCount, 1);
  });

  test('triggers forced exit when server close exceeds bounded timeout', async () => {
    let exitCode = null;

    // Simulate an HTTP server whose active connections prevent it from calling callback
    const hangingServer = {
      close: (_cb) => {
        // Intentionally never invoke callback
      },
    };

    const mockCloseDb = async () => {};
    const mockExit = (code) => {
      exitCode = code;
    };
    const mockLogger = { log: () => {}, error: () => {}, warn: () => {} };

    const handler = createShutdownHandler(hangingServer, mockCloseDb, {
      timeoutMs: 50,
      exitFn: mockExit,
      logger: mockLogger,
    });

    await handler('SIGTERM');

    // Wait for timeout to elapse
    await new Promise((resolve) => setTimeout(resolve, 80));

    assert.equal(exitCode, 1);
  });
});
