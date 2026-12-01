import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTarget, formatTarget, validToken } from '../src/access-policy.mjs';
import { createWorkerHandler } from '../src/worker-handler.mjs';

test('allows public web domains beyond YouTube and GitHub', () => {
  for (const host of ['www.youtube.com', 'rr1.googlevideo.com', 'fonts.gstatic.com',
    'fonts.googleapis.com', 'www.google.com', 'accounts.google.com', 'github.com',
    'raw.githubusercontent.com', 'github.github.io', 'developer.mozilla.org',
    'en.wikipedia.org', 'stackoverflow.com', 'example.org']) {
    assert.equal(parseTarget(`${host}:443`)?.hostname, host);
    assert.equal(parseTarget(`${host}:80`)?.port, 80);
  }
});

test('normalizes public IPs, international domains, and explicit DNS roots', () => {
  assert.deepEqual(parseTarget('8.8.8.8:443'), { hostname: '8.8.8.8', port: 443 });
  const ipv6 = parseTarget('[2606:4700:4700::1111]:443');
  assert.equal(formatTarget(ipv6), '[2606:4700:4700::1111]:443');
  assert.equal(parseTarget('bücher.de:443').hostname, 'xn--bcher-kva.de');
  assert.equal(parseTarget('EXAMPLE.ORG.:80').hostname, 'example.org');
});

test('rejects private, reserved, alternate loopback encodings, and non-web targets', () => {
  for (const authority of ['127.0.0.1:443', '10.0.0.1:443', '[::1]:443',
    'localhost:443', 'github.com:22', 'github.com.evil.test:443',
    '169.254.169.254:80', '192.168.1.1:443', '100.64.0.1:443', '172.16.1.1:80',
    '127.1:443', '2130706433:443', '0x7f000001:443', '[::ffff:127.0.0.1]:443',
    '[fc00::1]:443', '[fe80::1]:80', '[2001:db8::1]:443', '224.0.0.1:80',
    'metadata.google.internal:80', 'printer.local:80', 'intranet:443',
    'github.com@evil.test:443', 'github.com:443/x', 'github..com:443', null]) {
    assert.equal(parseTarget(authority), null, String(authority));
  }
});

test('rejects missing, weak, and incorrect server tokens', () => {
  assert.equal(validToken('a'.repeat(32), 'a'.repeat(32)), true);
  assert.equal(validToken('b'.repeat(32), 'a'.repeat(32)), false);
  assert.equal(validToken('short', 'short'), false);
  assert.equal(validToken(undefined, undefined), false);
});

test('worker rejects unauthorized and disallowed requests before opening a socket', async () => {
  let connections = 0;
  const handler = createWorkerHandler({ connect: () => { connections++; } });
  const env = { TUNNEL_TOKEN: 'a'.repeat(32) };
  const request = (target, token = env.TUNNEL_TOKEN) => new Request(
    `https://test.workers.dev/connect?target=${encodeURIComponent(target)}`,
    { headers: { Upgrade: 'websocket', Authorization: `Bearer ${token}` } });
  assert.equal((await handler(request('github.com:443', 'wrong'), env)).status, 401);
  assert.equal((await handler(request('127.0.0.1:443'), env)).status, 403);
  assert.equal((await handler(new Request('https://test.workers.dev/'), env)).status, 404);
  assert.equal(connections, 0);
});

test('worker returns 502 and closes a failed outbound connection', async () => {
  let closed = false;
  const handler = createWorkerHandler({ connect: () => ({
    opened: Promise.reject(new Error('Unreachable')),
    closed: Promise.resolve(),
    close: async () => { closed = true; },
  }) });
  const token = 'a'.repeat(32);
  const request = new Request('https://test.workers.dev/connect?target=github.com:443', {
    headers: { Upgrade: 'websocket', Authorization: `Bearer ${token}` },
  });
  assert.equal((await handler(request, { TUNNEL_TOKEN: token })).status, 502);
  assert.equal(closed, true);
});

test('worker relays binary traffic both ways and closes on remote EOF', async () => {
  let controller;
  let closed = false;
  const written = [];
  const sent = [];
  const server = new EventTarget();
  server.accept = () => {};
  server.send = bytes => sent.push(Buffer.from(bytes));
  server.close = () => {};
  const handler = createWorkerHandler({
    connect: () => ({
      opened: Promise.resolve(), closed: Promise.resolve(),
      readable: new ReadableStream({ start(value) { controller = value; } }),
      writable: new WritableStream({ write(value) { written.push(Buffer.from(value)); } }),
      close: async () => { closed = true; },
    }),
    makePair: () => [{}, server],
    upgradeResponse: () => ({ status: 101 }),
  });
  const token = 'a'.repeat(32);
  const request = new Request('https://test.workers.dev/connect?target=github.com:443', {
    headers: { Upgrade: 'websocket', Authorization: `Bearer ${token}` },
  });
  assert.equal((await handler(request, { TUNNEL_TOKEN: token })).status, 101);
  assert.equal(server.binaryType, 'arraybuffer');
  const bytes = new Uint8Array([0, 255, 128, 42]);
  server.dispatchEvent(new MessageEvent('message', { data: bytes.buffer }));
  controller.enqueue(bytes);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(written, [Buffer.from(bytes)]);
  assert.deepEqual(sent, [Buffer.from(bytes)]);
  controller.close();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(closed, true);
});
