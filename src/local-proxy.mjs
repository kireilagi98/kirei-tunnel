import http from 'node:http';
import https from 'node:https';
import { pathToFileURL } from 'node:url';
import WebSocket, { createWebSocketStream } from 'ws';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { parseTarget, formatTarget } from './access-policy.mjs';

const HOP_HEADERS = ['connection', 'proxy-connection', 'proxy-authenticate',
  'proxy-authorization', 'keep-alive', 'te', 'trailer', 'transfer-encoding', 'upgrade'];

function endToEndHeaders(headers) {
  const omit = new Set([...HOP_HEADERS,
    ...String(headers.connection ?? '').toLowerCase().split(',').map(v => v.trim())]);
  return Object.fromEntries(Object.entries(headers).filter(([key]) => !omit.has(key)));
}

function httpTarget(raw, websocket = false) {
  try {
    const url = new URL(raw);
    if ((url.protocol !== 'http:' && !(websocket && url.protocol === 'ws:')) ||
        url.username || url.password) return null;
    const target = parseTarget(`${url.hostname}:${url.port || 80}`);
    return target?.port === 80 ? { url, target } : null;
  } catch { return null; }
}

export function createTunnelProxy({ endpoint, token, upstreamProxy,
  timeoutMs = 15000, httpIdleTimeoutMs = 30000, allowLocalEndpoint = false }) {
  const remote = new URL(endpoint);
  if (remote.protocol !== 'wss:' && !(allowLocalEndpoint &&
      remote.protocol === 'ws:' && remote.hostname === '127.0.0.1')) {
    throw new Error('TUNNEL_URL must use wss://');
  }
  if (remote.username || remote.password || remote.search || remote.hash ||
      remote.pathname !== '/connect') throw new Error('Invalid tunnel endpoint');
  if (typeof token !== 'string' || token.length < 32 || /[\r\n]/.test(token) ||
      token.startsWith('REPLACE_')) throw new Error('Set a private TUNNEL_TOKEN');
  if (/YOUR-/i.test(remote.hostname)) throw new Error('Set your deployed TUNNEL_URL');
  const agent = upstreamProxy ? new HttpsProxyAgent(upstreamProxy) : undefined;
  const peers = new Set();
  const streams = new Set();
  const connections = new Set();
  function openRemote(target, callback) {
    const url = new URL(remote);
    url.searchParams.set('target', formatTarget(target));
    const tunnel = new WebSocket(url, {
      headers: { Authorization: `Bearer ${token}` }, agent,
      handshakeTimeout: timeoutMs, perMessageDeflate: false,
      maxPayload: 1024 * 1024,
    });
    const stream = createWebSocketStream(tunnel);
    streams.add(stream);
    stream.once('close', () => streams.delete(stream));
    // A consumer is attached after the handshake; handle early stream errors too.
    stream.on('error', () => {});
    let delivered = false;
    const ready = error => {
      if (delivered) return;
      delivered = true;
      callback(error, stream);
    };
    tunnel.once('open', () => ready());
    tunnel.once('error', ready);
    tunnel.once('close', () => ready(new Error('Tunnel closed before handshake')));
    return stream;
  }
  function openOffice(target, callback) {
    const proxy = new URL(upstreamProxy);
    if (!['http:', 'https:'].includes(proxy.protocol)) throw new Error('Unsupported upstream proxy');
    const headers = { host: formatTarget(target) };
    if (proxy.username || proxy.password) {
      headers['proxy-authorization'] = 'Basic ' + Buffer.from(
        `${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`).toString('base64');
    }
    const transport = proxy.protocol === 'https:' ? https : http;
    const request = transport.request({
      hostname: proxy.hostname.replace(/^\[|\]$/g, ''),
      port: proxy.port || (proxy.protocol === 'https:' ? 443 : 80),
      method: 'CONNECT', path: formatTarget(target), headers,
      timeout: timeoutMs, agent: false,
    });
    request.once('timeout', () => request.destroy(new Error('Upstream proxy timeout')));
    request.once('error', callback);
    request.once('connect', (response, socket, head) => {
      if (response.statusCode !== 200) {
        socket.destroy();
        callback(new Error(`Upstream proxy refused connection (${response.statusCode})`));
        return;
      }
      socket.setTimeout(0);
      if (head.length) socket.unshift(head);
      streams.add(socket);
      socket.once('close', () => streams.delete(socket));
      callback(null, socket);
    });
    request.end();
    return request;
  }
  function openConnection(target, callback) {
    let current;
    let officeRequest;
    let delivered = false;
    let cancelled = false;
    const finish = (error, socket) => {
      if (delivered) { if (cancelled) socket?.destroy(); return; }
      delivered = true;
      if (error) connections.delete(handle);
      else {
        current = socket;
        socket.once('close', () => connections.delete(handle));
      }
      callback(error, socket);
    };
    const handle = { destroy() {
      cancelled = true;
      current?.destroy();
      officeRequest?.destroy();
      if (!delivered) finish(new Error('Connection cancelled'));
      connections.delete(handle);
    } };
    connections.add(handle);
    try {
      current = openRemote(target, (error, stream) => {
        if (cancelled) { stream?.destroy(); return; }
        if (!error) { finish(null, stream); return; }
        // Only a refused destination connection uses the office path. An invalid
        // token or a Cloudflare challenge remains visible as a tunnel error.
        if (!upstreamProxy || error.message !== 'Unexpected server response: 502') {
          finish(error);
          return;
        }
        current?.destroy();
        try { officeRequest = openOffice(target, finish); }
        catch (officeError) { finish(officeError); }
      });
    } catch (error) { finish(error); }
    return handle;
  }
  const httpAgent = new http.Agent({ keepAlive: false });
  httpAgent.createConnection = (options, callback) => {
    const target = parseTarget(formatTarget({ hostname: options.host, port: options.port }));
    if (!target) { callback(new Error('Destination not allowed')); return; }
    openConnection(target, callback);
  };
  const server = http.createServer((request, response) => {
    const parsed = httpTarget(request.url);
    if (!parsed) {
      response.writeHead(403, { Connection: 'close' });
      response.end('Only public HTTP/HTTPS web destinations are supported.\n');
      return;
    }
    const { url, target } = parsed;
    const headers = { ...endToEndHeaders(request.headers), host: url.host };
    const outgoing = http.request({
      hostname: target.hostname, port: target.port, method: request.method,
      path: url.pathname + url.search, headers, agent: httpAgent,
    });
    const timer = setTimeout(() => outgoing.destroy(new Error('HTTP idle timeout')), httpIdleTimeoutMs);
    timer.unref();
    request.on('data', () => timer.refresh());
    request.once('aborted', () => outgoing.destroy());
    response.once('close', () => {
      clearTimeout(timer);
      if (!response.writableEnded) outgoing.destroy();
    });
    outgoing.once('error', () => {
      clearTimeout(timer);
      if (response.headersSent) response.destroy();
      else { response.writeHead(502); response.end('Tunnel connection failed.\n'); }
    });
    outgoing.once('response', origin => {
      response.writeHead(origin.statusCode, endToEndHeaders(origin.headers));
      origin.on('data', () => timer.refresh());
      origin.once('end', () => clearTimeout(timer));
      origin.once('error', () => response.destroy());
      origin.pipe(response);
    });
    request.pipe(outgoing);
  });
  server.headersTimeout = 10000;
  server.on('clientError', (_error, socket) => socket.destroy());
  server.on('connection', socket => {
    peers.add(socket);
    socket.once('close', () => peers.delete(socket));
  });
  server.on('connect', (request, socket, head) => {
    const target = parseTarget(request.url);
    const reject = status => {
      if (!socket.destroyed) socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    };
    if (!target) return reject('403 Forbidden');
    let stream;
    try { stream = openConnection(target, (error, remoteStream) => {
      if (error) return reject('502 Bad Gateway');
      if (socket.destroyed) return remoteStream.destroy();
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      remoteStream.on('error', () => socket.destroy());
      if (head.length) remoteStream.write(head);
      socket.pipe(remoteStream).pipe(socket);
    }); } catch { return reject('502 Bad Gateway'); }
    socket.once('error', () => stream.destroy());
    socket.once('close', () => stream.destroy());
  });
  server.on('upgrade', (request, socket, head) => {
    const parsed = httpTarget(request.url, true);
    if (!parsed || request.method !== 'GET' || request.headers.upgrade?.toLowerCase() !== 'websocket') {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    const { url, target } = parsed;
    let stream;
    try { stream = openConnection(target, (error, remoteStream) => {
      if (error) { socket.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n'); return; }
      if (socket.destroyed) return remoteStream.destroy();
      const headers = { ...endToEndHeaders(request.headers), host: url.host,
        connection: 'Upgrade', upgrade: 'websocket' };
      const lines = Object.entries(headers).flatMap(([key, value]) =>
        (Array.isArray(value) ? value : [value]).map(item => `${key}: ${item}`));
      remoteStream.on('error', () => socket.destroy());
      remoteStream.write(`GET ${url.pathname}${url.search} HTTP/1.1\r\n${lines.join('\r\n')}\r\n\r\n`);
      if (head.length) remoteStream.write(head);
      socket.pipe(remoteStream).pipe(socket);
    }); } catch { socket.destroy(); return; }
    socket.once('error', () => stream.destroy());
    socket.once('close', () => stream.destroy());
  });
  server.stop = async () => {
    for (const peer of peers) peer.destroy();
    for (const connection of connections) connection.destroy();
    for (const stream of streams) stream.destroy();
    httpAgent.destroy();
    agent?.destroy();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  };
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const port = Number(process.env.LOCAL_PORT ?? 8788);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid LOCAL_PORT');
    const server = createTunnelProxy({
      endpoint: process.env.TUNNEL_URL,
      token: process.env.TUNNEL_TOKEN,
      upstreamProxy: process.env.UPSTREAM_PROXY,
    });
    server.on('error', error => { console.error(error.message); process.exitCode = 1; });
    server.listen(port, '127.0.0.1', () => {
      console.log(`Local HTTP/HTTPS proxy: http://127.0.0.1:${port}`);
      console.log('Press Ctrl+C to stop. System proxy settings are unchanged.');
    });
    process.once('SIGINT', () => void server.stop());
    process.once('SIGTERM', () => void server.stop());
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
