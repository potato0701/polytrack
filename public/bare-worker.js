/*
 * Wrapper around bare-mux's SharedWorker.
 * The worker normally only gets its transport from the page that opened it, and loses it
 * when that page is closed (which happens as soon as you open a site). This sets the
 * transport as soon as the worker starts, so every proxied page keeps working.
 */
importScripts('/baremux/worker.js');

const transportUrl = '/baremod/index.mjs';
const channel = new MessageChannel();
self.onconnect({ ports: [channel.port1] });
const reply = new MessageChannel();
channel.port2.postMessage(
  {
    message: {
      type: 'set',
      client: {
        function: `const { default: BareTransport } = await import("${transportUrl}"); return [BareTransport, "${transportUrl}"];`,
        args: [self.location.origin + '/bare/'],
      },
    },
    port: reply.port1,
  },
  [reply.port1]
);
