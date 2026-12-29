# Free HTTPS / WSS Tunnel with Cloudflare Tunnel

Expose your local or Oracle Cloud CloudDroid Bridge (`127.0.0.1:8080`) securely over HTTPS + WebSockets for **$0** with no port forwarding.

## 1. Quick Tunnel (Zero Account, Instant URL)

```bash
# Always protect public tunnels with a token!
export BRIDGE_TOKEN="$(openssl rand -hex 24)"
python3 backend/server.py --host 127.0.0.1 --port 8080 &

cloudflared tunnel --url http://127.0.0.1:8080
```

Paste the printed `https://xxxx.trycloudflare.com` URL and your `BRIDGE_TOKEN` into the CloudDroid **Connect** tab (whether hosted on Cloudflare Pages, Vercel, Netlify, or opened locally).

## 2. Named Tunnel (Stable Subdomain, Free Cloudflare Account)

1. `cloudflared tunnel login`
2. `cloudflared tunnel create clouddroid`
3. `cloudflared tunnel route dns clouddroid android.yourdomain.com`
4. Run `cloudflared tunnel run --url http://127.0.0.1:8080 clouddroid`