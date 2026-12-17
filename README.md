# Web Proxy (Ultraviolet)

    npm install
    npm run start

Open http://localhost:8080, enter a link (or a search term) and press Go.
The site opens as a normal full page, rewritten in your browser by
[Ultraviolet](https://github.com/titaniumnetwork-dev/Ultraviolet) (service worker) with a
[bare server](https://github.com/tomphttp/bare-server-node) doing the fetching.

Env vars:
- `PORT` (default 8080), `HOST` (default 0.0.0.0)
- `PROXY_AUTH=user:pass` require a login (recommended if hosted publicly)
- `ALLOW_LOCAL=1` allow proxying localhost/private addresses (blocked by default)

Notes:
- Service workers require `http://localhost` or `https://`. If you host this on a
  public domain, put it behind HTTPS.
- Sites like Instagram may still block or challenge traffic coming from server/datacenter IPs.
