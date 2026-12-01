import { connect } from 'cloudflare:sockets';
import { createWorkerHandler } from './worker-handler.mjs';

export default {
  fetch: createWorkerHandler({
    connect,
    makePair: () => Object.values(new WebSocketPair()),
    upgradeResponse: webSocket => new Response(null, { status: 101, webSocket }),
  }),
};
