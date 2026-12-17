'use strict';
const http = require('http');
const https = require('https');
const net = require('net');
const crypto = require('crypto');
const { URL } = require('url');

const PORT = parseInt(process.env.PORT, 10) || 8080;
const HOST = process.env.HOST || '0.0.0.0';
const AUTH = process.env.PROXY_AUTH
  ? 'Basic ' + Buffer.from(process.env.PROXY_AUTH).toString('base64')
  : null;
const PREFIX = '/p/';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const log = (...a) => console.log(new Date().toISOString(), ...a);

// ---------- helpers ----------
const jars = new Map(); // sessionId -> Map(hostname -> Map(name -> value))

function getSession(req, res) {
  const m = /(?:^|;\s*)__pid=([a-f0-9]+)/.exec(req.headers.cookie || '');
  let id = m && m[1];
  if (!id) {
    id = crypto.randomBytes(12).toString('hex');
    res.setHeader('Set-Cookie', `__pid=${id}; Path=/; HttpOnly; SameSite=Lax`);
  }
  if (!jars.has(id)) jars.set(id, new Map());
  return jars.get(id);
}

function proxify(u, base) {
  if (u == null) return u;
  const s = String(u).trim();
  if (!s || /^(#|data:|blob:|javascript:|mailto:|tel:|about:)/i.test(s)) return u;
  if (s.startsWith(PREFIX)) return u;
  try {
    return PREFIX + new URL(s, base).href;
  } catch {
    return u;
  }
}

function rewriteSrcset(v, base) {
  return v.split(',').map((part) => {
    const bits = part.trim().split(/\s+/);
    if (bits[0]) bits[0] = proxify(bits[0], base);
    return bits.join(' ');
  }).join(', ');
}

function rewriteCss(css, base) {
  return css
    .replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (m, q, u) => `url(${q}${proxify(u, base)}${q})`)
    .replace(/@import\s+(['"])(.*?)\1/gi, (m, q, u) => `@import ${q}${proxify(u, base)}${q}`);
}

function clientScript(base) {
  return `<script>(function(){
var BASE=${JSON.stringify(base)},P=${JSON.stringify(PREFIX)};
function px(u){try{u=String(u);if(!u||/^(#|data:|blob:|javascript:|mailto:|tel:|about:)/i.test(u)||u.indexOf(P)===0)return u;return P+new URL(u,BASE).href}catch(e){return u}}
var f=window.fetch;if(f)window.fetch=function(i,o){if(typeof i==='string'||i instanceof URL)i=px(i);else if(i&&i.url){i=new Request(px(i.url),i)}return f.call(this,i,o)};
var xo=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(m,u){arguments[1]=px(u);return xo.apply(this,arguments)};
var wo=window.open;window.open=function(u){if(u)arguments[0]=px(u);return wo.apply(this,arguments)};
var sa=Element.prototype.setAttribute;Element.prototype.setAttribute=function(n,v){if(/^(src|href|action|poster)$/i.test(n))v=px(v);return sa.call(this,n,v)};
['src','href','action','poster'].forEach(function(a){[HTMLImageElement,HTMLScriptElement,HTMLLinkElement,HTMLAnchorElement,HTMLFormElement,HTMLIFrameElement,HTMLMediaElement,HTMLSourceElement].forEach(function(C){
var d=Object.getOwnPropertyDescriptor(C.prototype,a);if(d&&d.set){Object.defineProperty(C.prototype,a,{get:d.get,set:function(v){d.set.call(this,px(v))},configurable:true})}})});
var ps=history.pushState,rs=history.replaceState;
history.pushState=function(s,t,u){if(u)u=px(u);return ps.call(this,s,t,u)};
history.replaceState=function(s,t,u){if(u)u=px(u);return rs.call(this,s,t,u)};
document.addEventListener('submit',function(e){var fm=e.target;if(fm&&fm.tagName==='FORM'){var a=fm.getAttribute('action')||BASE;fm.setAttribute('action',a)}},true);
})();</script>`;
}

function rewriteHtml(html, base) {
  html = html
    .replace(/<base\b[^>]*>/gi, '')
    .replace(/\s(?:integrity|nonce|crossorigin)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/<meta[^>]+http-equiv\s*=\s*["']?content-security-policy[^>]*>/gi, '')
    .replace(/(\s(?:href|src|action|poster|data-src|data-href)\s*=\s*)(?:"([^"]*)"|'([^']*)')/gi,
      (m, pre, dq, sq) => {
        const q = dq !== undefined ? '"' : "'";
        return `${pre}${q}${proxify(dq !== undefined ? dq : sq, base)}${q}`;
      })
    .replace(/(\s(?:srcset|data-srcset)\s*=\s*)(?:"([^"]*)"|'([^']*)')/gi,
      (m, pre, dq, sq) => {
        const q = dq !== undefined ? '"' : "'";
        return `${pre}${q}${rewriteSrcset(dq !== undefined ? dq : sq, base)}${q}`;
      })
    .replace(/(<meta[^>]+http-equiv\s*=\s*["']?refresh[^>]+content\s*=\s*["'][^"']*?url=)([^"']+)/gi,
      (m, pre, u) => pre + proxify(u, base))
    .replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (m, a, css, c) => a + rewriteCss(css, base) + c)
    .replace(/(\sstyle\s*=\s*")([^"]*)"/gi, (m, a, css) => a + rewriteCss(css, base) + '"');
  const inject = clientScript(base);
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (m) => m + inject);
  return inject + html;
}

// ---------- home page ----------
const HOME = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Web Proxy</title><style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0f172a;font-family:system-ui,sans-serif;color:#e2e8f0}
form{width:min(90vw,560px);display:flex;flex-direction:column;gap:14px}
h1{margin:0;font-size:2rem;text-align:center}
.row{display:flex;gap:8px}
input{flex:1;padding:14px 16px;border-radius:10px;border:1px solid #334155;background:#1e293b;color:inherit;font-size:1rem}
button{padding:14px 22px;border:0;border-radius:10px;background:#3b82f6;color:#fff;font-size:1rem;cursor:pointer}
button:hover{background:#2563eb}p{margin:0;text-align:center;color:#94a3b8;font-size:.9rem}
</style></head><body>
<form action="/go" method="get"><h1>Web Proxy</h1>
<div class="row"><input name="url" placeholder="Enter a link or search term" autofocus autocomplete="off"><button>Go</button></div>
<p>Pages open straight from the proxy, not inside a frame.</p></form></body></html>`;

function normalizeInput(v) {
  v = (v || '').trim();
  if (!v) return null;
  if (/^https?:\/\//i.test(v)) return v;
  if (!/\s/.test(v) && (/^[^\s\/]+\.[^\s]{2,}(\/.*)?$/.test(v) || /^localhost(:\d+)?(\/.*)?$/i.test(v))) return (/^localhost/i.test(v) ? 'http://' : 'https://') + v;
  return 'https://duckduckgo.com/html/?q=' + encodeURIComponent(v);
}

// ---------- web proxy ----------
function handleWeb(req, res) {
  let raw = req.url.slice(PREFIX.length);
  raw = raw.replace(/^(https?):\/(?!\/)/i, '$1://'); // fix collapsed slashes
  let target;
  try {
    target = new URL(raw);
    if (!/^https?:$/.test(target.protocol)) throw new Error('protocol');
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain' });
    return res.end('Invalid URL');
  }

  const jar = getSession(req, res);
  const headers = {
    'user-agent': req.headers['user-agent'] || UA,
    accept: req.headers.accept || '*/*',
    'accept-language': req.headers['accept-language'] || 'en-US,en;q=0.9',
    'accept-encoding': 'identity',
    host: target.host,
  };
  if (req.headers['content-type']) headers['content-type'] = req.headers['content-type'];
  if (req.headers['content-length']) headers['content-length'] = req.headers['content-length'];
  if (req.headers.range) headers.range = req.headers.range;
  headers.referer = target.origin + '/';
  if (req.headers.origin) headers.origin = target.origin;
  const cookies = jar.get(target.hostname);
  if (cookies && cookies.size) headers.cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');

  log(req.method, target.href);
  const lib = target.protocol === 'https:' ? https : http;
  const up = lib.request({
    protocol: target.protocol, hostname: target.hostname,
    port: target.port || (target.protocol === 'https:' ? 443 : 80),
    path: target.pathname + target.search, method: req.method, headers,
  }, (ur) => {
    const h = { ...ur.headers };
    for (const k of ['content-security-policy', 'content-security-policy-report-only', 'x-frame-options',
      'strict-transport-security', 'content-length', 'content-encoding', 'transfer-encoding', 'set-cookie',
      'cross-origin-opener-policy', 'cross-origin-embedder-policy', 'cross-origin-resource-policy']) delete h[k];

    for (const c of ur.headers['set-cookie'] || []) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      if (i < 1) continue;
      if (!jar.has(target.hostname)) jar.set(target.hostname, new Map());
      const name = pair.slice(0, i).trim(), val = pair.slice(i + 1).trim();
      if (/max-age=0|expires=\w{3}, \d\d \w{3} 19/i.test(c)) jar.get(target.hostname).delete(name);
      else jar.get(target.hostname).set(name, val);
    }
    if (h.location) h.location = proxify(h.location, target.href);
    h['access-control-allow-origin'] = '*';

    const type = (ur.headers['content-type'] || '').toLowerCase();
    const isHtml = type.includes('text/html');
    const isCss = type.includes('text/css');
    if (!isHtml && !isCss) {
      res.writeHead(ur.statusCode, h);
      return ur.pipe(res);
    }
    const chunks = [];
    ur.on('data', (c) => chunks.push(c));
    ur.on('end', () => {
      const m = /charset=([^;]+)/i.exec(type);
      const enc = m && /iso-8859-1|latin1/i.test(m[1]) ? 'latin1' : 'utf8';
      let body = Buffer.concat(chunks).toString(enc);
      body = isHtml ? rewriteHtml(body, target.href) : rewriteCss(body, target.href);
      h['content-type'] = (isHtml ? 'text/html' : 'text/css') + '; charset=utf-8';
      res.writeHead(ur.statusCode, h);
      res.end(body);
    });
  });
  up.on('error', (err) => {
    log('upstream error:', err.message);
    if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain' });
    res.end('Could not reach site: ' + err.message);
  });
  req.pipe(up);
}

// ---------- server ----------
function authorized(req) {
  return !AUTH || (req.headers['proxy-authorization'] || req.headers.authorization) === AUTH;
}

const server = http.createServer((req, res) => {
  if (!authorized(req)) {
    res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="proxy"', 'Proxy-Authenticate': 'Basic realm="proxy"' });
    return res.end('Authentication required');
  }
  // Classic forward-proxy request (absolute URL)
  if (/^https?:\/\//i.test(req.url)) return forward(req, res);

  if (req.url === '/' || req.url === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(HOME);
  }
  if (req.url.startsWith('/go')) {
    const q = new URL(req.url, 'http://x').searchParams.get('url');
    const t = normalizeInput(q);
    res.writeHead(302, { Location: t ? PREFIX + t : '/' });
    return res.end();
  }
  if (req.url.startsWith(PREFIX)) return handleWeb(req, res);

  // Stray root-relative request (e.g. from JS): resolve against the page that sent it
  const ref = req.headers.referer && /\/p\/(https?:\/\/[^?#]+)/i.exec(req.headers.referer);
  if (ref) {
    res.writeHead(307, { Location: proxify(req.url, ref[1]) });
    return res.end();
  }
  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not found');
});

function forward(req, res) {
  const target = new URL(req.url);
  const headers = { ...req.headers };
  delete headers['proxy-authorization']; delete headers['proxy-connection'];
  const lib = target.protocol === 'https:' ? https : http;
  log('FORWARD', req.method, target.href);
  const up = lib.request({
    protocol: target.protocol, hostname: target.hostname,
    port: target.port || (target.protocol === 'https:' ? 443 : 80),
    path: target.pathname + target.search, method: req.method, headers,
  }, (ur) => { res.writeHead(ur.statusCode, ur.headers); ur.pipe(res); });
  up.on('error', (e) => { if (!res.headersSent) res.writeHead(502); res.end('Bad gateway: ' + e.message); });
  req.pipe(up);
}

server.on('connect', (req, sock, head) => {
  if (!authorized(req)) {
    sock.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="proxy"\r\n\r\n');
    return;
  }
  const [host, port] = req.url.split(':');
  log('CONNECT', req.url);
  const up = net.connect(parseInt(port, 10) || 443, host, () => {
    sock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    up.write(head); up.pipe(sock); sock.pipe(up);
  });
  const close = () => { up.destroy(); sock.destroy(); };
  up.on('error', close); sock.on('error', close);
});

server.listen(PORT, HOST, () => log(`Proxy running: open http://localhost:${PORT} in your browser`));
