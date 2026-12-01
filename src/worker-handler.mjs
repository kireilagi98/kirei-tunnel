import { parseTarget, validToken } from './access-policy.mjs';

export function createWorkerHandler({ connect, makePair, upgradeResponse }) {
  return async function fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/connect') return new Response('Not found', { status: 404 });
    const authorization = request.headers.get('Authorization') ?? '';
    if (!authorization.startsWith('Bearer ') ||
        !validToken(authorization.slice(7), env.TUNNEL_TOKEN)) {
      return new Response('Unauthorized', { status: 401 });
    }
    if (request.method !== 'GET' ||
        request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('WebSocket required', { status: 426 });
    }
    const target = parseTarget(url.searchParams.get('target'));
    if (!target) return new Response('Destination not allowed', { status: 403 });

    let socket;
    let timer;
    try {
      socket = connect(target);
      // Handle both promises immediately, including a failed connection's close.
      socket.closed.catch(() => {});
      await Promise.race([
        socket.opened,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Connect timeout')), 10000);
        }),
      ]);
    } catch {
      if (socket) await socket.close().catch(() => {});
      return new Response('Destination connection failed', { status: 502 });
    } finally {
      clearTimeout(timer);
    }

    const [client, server] = makePair();
    server.binaryType = 'arraybuffer';
    server.accept();
    const writer = socket.writable.getWriter();
    let pending = Promise.resolve();
    let queuedBytes = 0;
    let closed = false;
    function close(code = 1000) {
      if (closed) return;
      closed = true;
      try { server.close(code, 'Tunnel closed'); } catch {}
      socket.close().catch(() => {});
    }
    server.addEventListener('message', event => {
      if (closed) return;
      if (!(event.data instanceof ArrayBuffer)) return close(1003);
      const bytes = new Uint8Array(event.data);
      queuedBytes += bytes.length;
      if (queuedBytes > 4 * 1024 * 1024) return close(1009);
      pending = pending.then(async () => {
        if (!closed) await writer.write(bytes);
        queuedBytes -= bytes.length;
      }).catch(() => close(1011));
    });
    server.addEventListener('close', () => close());
    server.addEventListener('error', () => close(1011));
    // This pump lives for the accepted WebSocket's lifetime.
    void (async () => {
      try {
        const reader = socket.readable.getReader();
        while (!closed) {
          const { done, value } = await reader.read();
          if (done) break;
          server.send(value);
        }
        close();
      } catch {
        close(1011);
      }
    })();
    return upgradeResponse(client);
  };
}
