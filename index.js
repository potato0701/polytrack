'use strict';
const http = require('http');
const https = require('https');
const net = require('net');
const { URL } = require('url');

const PORT = parseInt(process.env.PORT, 10) || 8080;
const HOST = process.env.HOST || '0.0.0.0';
// Optional: set TARGET (e.g. https://example.com) to run as a reverse proxy.
const TARGET = process.env.TARGET ? new URL(process.env.TARGET) : null;
// Optional: set PROXY_AUTH=user:pass to require Basic proxy auth.
const AUTH = process.env.PROXY_AUTH
  ? 'Basic ' + Buffer.from(process.env.PROXY_AUTH).toString('base64')
  : null;

const log = (...a) => console.log(new Date().toISOString(), ...a);

function authorized(req) {
  if (!AUTH) return true;
  return (req.headers['proxy-authorization'] || req.headers['authorization']) === AUTH;
}

const server = http.createServer((req, res) => {
  if (!authorized(req)) {
    res.writeHead(407, { 'Proxy-Authenticate': 'Basic realm="proxy"' });
    return res.end('Proxy authentication required');
  }

  let target;
  try {
    target = TARGET ? new URL(req.url, TARGET) : new URL(req.url);
  } catch {
    res.writeHead(400);
    return res.end('Bad request: use this server as an HTTP proxy or set TARGET');
  }

  const headers = { ...req.headers };
  delete headers['proxy-authorization'];
  delete headers['proxy-connection'];
  if (TARGET) headers.host = target.host;

  const lib = target.protocol === 'https:' ? https : http;
  log(req.method, target.href);

  const upstream = lib.request(
    {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port || (target.protocol === 'https:' ? 443 : 80),
      path: target.pathname + target.search,
      method: req.method,
      headers,
    },
    (up) => {
      res.writeHead(up.statusCode, up.headers);
      up.pipe(res);
    }
  );
  upstream.on('error', (err) => {
    log('upstream error:', err.message);
    if (!res.headersSent) res.writeHead(502);
    res.end('Bad gateway');
  });
  req.pipe(upstream);
});

// HTTPS tunnelling (CONNECT)
server.on('connect', (req, clientSocket, head) => {
  if (!authorized(req)) {
    clientSocket.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="proxy"\r\n\r\n');
    return;
  }
  const [host, port] = req.url.split(':');
  log('CONNECT', req.url);
  const upstream = net.connect(parseInt(port, 10) || 443, host, () => {
    clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    upstream.write(head);
    upstream.pipe(clientSocket);
    clientSocket.pipe(upstream);
  });
  const close = () => { upstream.destroy(); clientSocket.destroy(); };
  upstream.on('error', (e) => { log('tunnel error:', e.message); close(); });
  clientSocket.on('error', close);
});

server.listen(PORT, HOST, () => {
  log(`Proxy listening on ${HOST}:${PORT}` + (TARGET ? ` (reverse proxy -> ${TARGET.href})` : ' (forward proxy)'));
});
