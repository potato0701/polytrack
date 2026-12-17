'use strict';
const http = require('http');
const path = require('path');
const express = require('express');
const { createBareServer } = require('@tomphttp/bare-server-node');
const { uvPath } = require('@titaniumnetwork-dev/ultraviolet');
const { baremuxPath } = require('@mercuryworkshop/bare-mux/node');
const { bareModulePath } = require('@mercuryworkshop/bare-as-module3');

const PORT = parseInt(process.env.PORT, 10) || 8080;
const HOST = process.env.HOST || '0.0.0.0';
// By default the proxy refuses to fetch private/local addresses (protects the host network).
const blockLocal = process.env.ALLOW_LOCAL !== '1';
const AUTH = process.env.PROXY_AUTH
  ? 'Basic ' + Buffer.from(process.env.PROXY_AUTH).toString('base64')
  : null;

const bare = createBareServer('/bare/', { blockLocal });
const app = express();

function authorized(req) {
  return !AUTH || req.headers.authorization === AUTH;
}
function deny(res) {
  res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="proxy"', 'Content-Type': 'text/plain' });
  res.end('Authentication required');
}

app.use(express.static(path.join(__dirname, 'public')));
app.use('/uv/', express.static(uvPath));            // Ultraviolet bundle, handler, client, sw
app.use('/baremux/', express.static(baremuxPath));  // bare-mux (connection + worker)
app.use('/baremod/', express.static(bareModulePath)); // bare transport

const server = http.createServer((req, res) => {
  if (!authorized(req)) return deny(res);
  if (bare.shouldRoute(req)) bare.routeRequest(req, res);
  else app(req, res);
});

server.on('upgrade', (req, socket, head) => {
  if (!authorized(req)) return socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n');
  if (bare.shouldRoute(req)) bare.routeUpgrade(req, socket, head);
  else socket.end();
});

server.listen(PORT, HOST, () => {
  console.log(`Proxy running: open http://localhost:${PORT} in your browser`);
});

const shutdown = () => { bare.close(); server.close(); process.exit(0); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
