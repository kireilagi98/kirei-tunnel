import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { once } from 'node:events';
import { WebSocketServer, createWebSocketStream } from 'ws';
import { createTunnelProxy } from '../src/local-proxy.mjs';

const token = 'a'.repeat(43);
async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}

function exchange(port, authority, payload = Buffer.alloc(0)) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1');
    let received = Buffer.alloc(0);
    socket.setTimeout(4000, () => socket.destroy(new Error('Test timeout')));
    socket.once('error', reject);
    socket.once('connect', () => socket.write(Buffer.concat([
      Buffer.from(`CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n\r\n`),
      payload,
    ])));
    socket.on('data', chunk => {
      received = Buffer.concat([received, chunk]);
      const split = received.indexOf('\r\n\r\n');
      if (split < 0) return;
      const header = received.subarray(0, split).toString();
      const body = received.subarray(split + 4);
      if (!header.includes('200 ') || body.length >= payload.length) {
        resolve({ header, body });
        socket.destroy();
      }
    });
  });
}

test('rejects cleartext endpoints, placeholder tokens, and placeholder hostnames', () => {
  assert.throws(() => createTunnelProxy({ endpoint: 'ws://evil.test/connect', token }));
  assert.throws(() => createTunnelProxy({ endpoint: 'wss://test.example/connect', token: 'short' }));
  assert.throws(() => createTunnelProxy({ endpoint: 'wss://YOUR-WORKER.workers.dev/connect', token }));
});

test('relays CONNECT head and binary data through an upstream HTTP proxy', async t => {
  const relay = http.createServer();
  const websocketServer = new WebSocketServer({ server: relay });
  const relayPort = await listen(relay);
  let authorization;
  let target;
  websocketServer.on('connection', (socket, request) => {
    authorization = request.headers.authorization;
    target = new URL(request.url, 'http://localhost').searchParams.get('target');
    socket.on('message', bytes => socket.send(bytes, { binary: true }));
  });
  const upstream = http.createServer();
  const upstreamPeers = new Set();
  let upstreamTarget;
  upstream.on('connect', (request, browser, head) => {
    upstreamTarget = request.url;
    const destination = net.connect(relayPort, '127.0.0.1');
    for (const socket of [browser, destination]) {
      upstreamPeers.add(socket);
      socket.once('error', () => { browser.destroy(); destination.destroy(); });
      socket.once('close', () => {
        upstreamPeers.delete(socket);
        browser.destroy();
        destination.destroy();
      });
    }
    destination.once('connect', () => {
      browser.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) destination.write(head);
      browser.pipe(destination).pipe(browser);
    });
  });
  const upstreamPort = await listen(upstream);
  const proxy = createTunnelProxy({
    endpoint: `ws://127.0.0.1:${relayPort}/connect`, token,
    upstreamProxy: `http://127.0.0.1:${upstreamPort}`, allowLocalEndpoint: true,
  });
  const port = await listen(proxy);
  t.after(async () => {
    await proxy.stop();
    for (const socket of websocketServer.clients) socket.terminate();
    for (const socket of upstreamPeers) socket.destroy();
    await Promise.all([new Promise(resolve => relay.close(resolve)),
      new Promise(resolve => upstream.close(resolve)),
      new Promise(resolve => websocketServer.close(resolve))]);
  });
  const payload = Buffer.from([0, 255, 1, 128, 13, 10, 42]);
  const response = await exchange(port, 'developer.mozilla.org:443', payload);
  assert.match(response.header, /^HTTP\/1.1 200 /);
  assert.deepEqual(response.body, payload);
  assert.equal(upstreamTarget, `127.0.0.1:${relayPort}`);
  assert.equal(authorization, `Bearer ${token}`);
  assert.equal(target, 'developer.mozilla.org:443');
  assert.match((await exchange(port, '10.0.0.1:443')).header, /403 Forbidden/);
});

test('reports 502 rather than success when the remote rejects authentication', async t => {
  const relay = http.createServer();
  relay.on('upgrade', (_request, socket) => {
    socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
  });
  const relayPort = await listen(relay);
  const proxy = createTunnelProxy({
    endpoint: `ws://127.0.0.1:${relayPort}/connect`, token, allowLocalEndpoint: true,
  });
  const port = await listen(proxy);
  t.after(async () => {
    await proxy.stop();
    await new Promise(resolve => relay.close(resolve));
  });
  assert.match((await exchange(port, 'github.com:443')).header, /502 Bad Gateway/);
  assert.equal((await httpExchange(port, 'http://example.org/')).status, 502);
});

function httpExchange(port, path, { method = 'GET', headers = {}, chunks = [] } = {}) {
  return new Promise((resolve, reject) => {
    const request = http.request({ hostname: '127.0.0.1', port, path, method,
      headers, agent: false }, response => {
      const body = [];
      response.on('data', chunk => body.push(chunk));
      response.once('error', reject);
      response.once('end', () => resolve({ status: response.statusCode,
        headers: response.headers, body: Buffer.concat(body) }));
    });
    request.once('error', reject);
    for (const chunk of chunks) request.write(chunk);
    request.end();
  });
}

async function originFixture(t, handler, options = {}) {
  const origin = http.createServer(handler);
  const originWebSockets = new WebSocketServer({ noServer: true });
  origin.on('upgrade', (request, socket, head) => {
    originWebSockets.handleUpgrade(request, socket, head, client => client.send('ready'));
  });
  const originPort = await listen(origin);
  const relay = http.createServer();
  const tunnels = new WebSocketServer({ server: relay });
  const transports = new Set();
  const targets = [];
  tunnels.on('connection', (socket, request) => {
    targets.push(new URL(request.url, 'http://localhost').searchParams.get('target'));
    const destination = net.connect(originPort, '127.0.0.1');
    transports.add(destination);
    const stream = createWebSocketStream(socket);
    stream.on('error', () => destination.destroy());
    destination.on('error', () => stream.destroy());
    destination.once('close', () => { transports.delete(destination); stream.destroy(); });
    stream.once('close', () => destination.destroy());
    destination.pipe(stream).pipe(destination);
  });
  const relayPort = await listen(relay);
  const proxy = createTunnelProxy({ endpoint: `ws://127.0.0.1:${relayPort}/connect`,
    token, allowLocalEndpoint: true, ...options });
  const port = await listen(proxy);
  t.after(async () => {
    await proxy.stop();
    for (const socket of tunnels.clients) socket.terminate();
    for (const socket of originWebSockets.clients) socket.terminate();
    for (const socket of transports) socket.destroy();
    origin.closeAllConnections();
    await Promise.all([new Promise(resolve => relay.close(resolve)),
      new Promise(resolve => origin.close(resolve)),
      new Promise(resolve => tunnels.close(resolve)),
      new Promise(resolve => originWebSockets.close(resolve))]);
  });
  return { port, targets };
}

test('forwards arbitrary public HTTP POSTs and binary bodies without leaking proxy headers', async t => {
  let received;
  const { port, targets } = await originFixture(t, (request, response) => {
    const chunks = [];
    request.on('data', bytes => chunks.push(bytes));
    request.on('end', () => {
      received = { method: request.method, path: request.url, headers: request.headers };
      response.writeHead(201, { 'Content-Type': 'application/octet-stream',
        'Set-Cookie': ['a=1; Path=/', 'b=2; Path=/'], Connection: 'close, x-hop',
        'X-Hop': 'discard', 'X-Public': 'keep' });
      response.end(Buffer.concat(chunks));
    });
  });
  const body = Buffer.from([0, 255, 10, 128, 42]);
  const result = await httpExchange(port, 'http://example.org/upload?part=1', {
    method: 'POST', chunks: [body.subarray(0, 2), body.subarray(2)],
    headers: { Host: 'wrong.example', 'Proxy-Authorization': 'Basic private-proxy-secret',
      Connection: 'close, x-local-only', 'X-Local-Only': 'discard',
      Authorization: 'Bearer origin-only', 'Content-Type': 'application/octet-stream' },
  });
  assert.equal(result.status, 201);
  assert.deepEqual(result.body, body);
  assert.equal(received.method, 'POST');
  assert.equal(received.path, '/upload?part=1');
  assert.equal(received.headers.host, 'example.org');
  assert.equal(received.headers['proxy-authorization'], undefined);
  assert.equal(received.headers['x-local-only'], undefined);
  assert.equal(received.headers.authorization, 'Bearer origin-only');
  assert.deepEqual(result.headers['set-cookie'], ['a=1; Path=/', 'b=2; Path=/']);
  assert.equal(result.headers['x-hop'], undefined);
  assert.equal(result.headers['x-public'], 'keep');
  assert.deepEqual(targets, ['example.org:80']);
  const count = targets.length;
  assert.equal((await httpExchange(port, 'http://127.0.0.1/')).status, 403);
  assert.equal((await httpExchange(port, 'http://intranet.local/')).status, 403);
  assert.equal(targets.length, count);
});

test('preserves HTTP redirects and HEAD responses', async t => {
  const { port } = await originFixture(t, (_request, response) => {
    response.writeHead(302, { Location: 'https://example.org/next', 'Content-Length': '4' });
    response.end('next');
  });
  const redirected = await httpExchange(port, 'http://example.org/redirect');
  assert.equal(redirected.status, 302);
  assert.equal(redirected.headers.location, 'https://example.org/next');
  assert.equal(redirected.body.toString(), 'next');
  const head = await httpExchange(port, 'http://example.org/redirect', { method: 'HEAD' });
  assert.equal(head.status, 302);
  assert.equal(head.body.length, 0);
});

test('forwards plain WebSocket upgrades through the HTTP proxy', async t => {
  const { port, targets } = await originFixture(t, (_request, response) => response.end());
  const header = await new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1');
    let received = '';
    socket.setTimeout(4000, () => socket.destroy(new Error('Upgrade timeout')));
    socket.once('error', reject);
    socket.once('connect', () => socket.write('GET http://example.org/socket HTTP/1.1\r\n' +
      'Host: example.org\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n' +
      'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n'));
    socket.on('data', bytes => {
      received += bytes.toString('latin1');
      if (received.includes('\r\n\r\n')) { resolve(received); socket.destroy(); }
    });
  });
  assert.match(header, /^HTTP\/1.1 101 Switching Protocols/);
  assert.deepEqual(targets, ['example.org:80']);
});

test('times out stalled HTTP responses instead of leaving the browser loading', async t => {
  const { port } = await originFixture(t, () => {}, { httpIdleTimeoutMs: 1000 });
  assert.equal((await httpExchange(port, 'http://example.org/stalled')).status, 502);
});

async function fallbackFixture(t, status) {
  const relay = http.createServer();
  relay.on('upgrade', (_request, socket) => socket.end(
    `HTTP/1.1 ${status} Rejected\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`));
  const relayPort = await listen(relay);
  const sockets = new Set();
  const echo = net.createServer(socket => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
    socket.pipe(socket);
  });
  const echoPort = await listen(echo);
  const office = http.createServer();
  const requests = [];
  office.on('connect', (request, client, head) => {
    requests.push({ target: request.url, headers: request.headers });
    const targetPort = request.url === 'example.org:443' ? echoPort : relayPort;
    const destination = net.connect(targetPort, '127.0.0.1');
    for (const socket of [client, destination]) {
      sockets.add(socket);
      socket.once('error', () => { client.destroy(); destination.destroy(); });
      socket.once('close', () => {
        sockets.delete(socket); client.destroy(); destination.destroy();
      });
    }
    destination.once('connect', () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) destination.write(head);
      client.pipe(destination).pipe(client);
    });
  });
  const officePort = await listen(office);
  const proxy = createTunnelProxy({ endpoint: `ws://127.0.0.1:${relayPort}/connect`,
    token, upstreamProxy: `http://127.0.0.1:${officePort}`, allowLocalEndpoint: true });
  const port = await listen(proxy);
  t.after(async () => {
    await proxy.stop();
    for (const socket of sockets) socket.destroy();
    await Promise.all([relay, echo, office].map(server => new Promise(resolve => server.close(resolve))));
  });
  return { port, requests };
}

test('uses the office proxy for a public destination refused by Workers without leaking its token', async t => {
  const { port, requests } = await fallbackFixture(t, 502);
  const body = Buffer.from([0, 255, 128, 42]);
  const result = await exchange(port, 'example.org:443', body);
  assert.match(result.header, /200 Connection Established/);
  assert.deepEqual(result.body, body);
  const fallback = requests.find(request => request.target === 'example.org:443');
  assert.ok(fallback);
  assert.equal(fallback.headers.authorization, undefined);
  assert.equal(fallback.headers['proxy-authorization'], undefined);
});

test('does not conceal a rejected tunnel token with an office proxy fallback', async t => {
  const { port, requests } = await fallbackFixture(t, 401);
  assert.match((await exchange(port, 'example.org:443')).header, /502 Bad Gateway/);
  assert.equal(requests.some(request => request.target === 'example.org:443'), false);
});
