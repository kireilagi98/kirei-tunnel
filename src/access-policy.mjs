import ipaddr from 'ipaddr.js';

const LOCAL_SUFFIXES = ['localhost', 'local', 'internal', 'lan', 'home', 'corp',
  'test', 'invalid', 'example', 'arpa', 'onion'];

export function parseTarget(authority) {
  if (typeof authority !== 'string' || authority.length > 300 ||
      /[\s/@\\?#%]/.test(authority)) return null;
  const match = /^(\[[^\]]+\]|[^:]+):(80|443)$/.exec(authority);
  if (!match) return null;
  let hostname;
  try {
    hostname = new URL(`http://${authority}`).hostname.toLowerCase()
      .replace(/^\[|\]$/g, '').replace(/\.$/, '');
  } catch { return null; }
  if (ipaddr.isValid(hostname)) {
    const address = ipaddr.process(hostname);
    return address.range() === 'unicast'
      ? { hostname: address.toString(), port: Number(match[2]) } : null;
  }
  if (hostname.length > 253 || !hostname.includes('.') ||
      !/[a-z]/i.test(hostname.split('.').at(-1))) return null;
  if (!hostname.split('.').every(label =>
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return null;
  if (LOCAL_SUFFIXES.some(suffix =>
    hostname === suffix || hostname.endsWith(`.${suffix}`))) return null;
  return { hostname, port: Number(match[2]) };
}

export function formatTarget({ hostname, port }) {
  return `${hostname.includes(':') ? `[${hostname}]` : hostname}:${port}`;
}

export function validToken(actual, expected) {
  if (typeof expected !== 'string' || expected.length < 32 ||
      typeof actual !== 'string' || actual.length !== expected.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i++) {
    difference |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return difference === 0;
}
