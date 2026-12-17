# Web Proxy

    npm install
    npm run start

Then open http://localhost:8080, paste a link (or a search term) and press Go.
The site loads directly through the proxy (not in a frame); links, images, CSS,
forms and most scripts are rewritten to stay inside the proxy.

The same port also works as a classic HTTP/HTTPS forward proxy
(`curl -x http://localhost:8080 https://example.com`).

Env vars: `PORT` (default 8080), `HOST`, `PROXY_AUTH` (`user:pass`).

Note: complex single-page apps (e.g. logins, video sites) may not work fully.
If you host it publicly, set `PROXY_AUTH` so others can't use it.
