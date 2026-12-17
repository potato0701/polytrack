# Simple Proxy

    npm install
    npm run start

Defaults to a forward HTTP/HTTPS proxy on port 8080.

Env vars: `PORT`, `HOST`, `TARGET` (reverse-proxy mode, e.g. `https://example.com`), `PROXY_AUTH` (`user:pass`).

Test: `curl -x http://localhost:8080 https://example.com`
