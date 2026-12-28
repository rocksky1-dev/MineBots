# MineBots — Discord Admin & SaaS Control Bot

Discord.js v14 bot that controls both the **MineBots Discord server** and the **MineBots SaaS backend** (payments, plans, coupons, users, nodes, role sync) through slash commands.

## Deploy to Render

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/rocksky1-dev/MineBots)

1. Click the button above (or open <https://render.com/deploy?repo=https://github.com/rocksky1-dev/MineBots>).
2. Connect GitHub if Render asks.
3. When prompted, fill the two secret variables:
   - `DISCORD_TOKEN` — Discord bot token
   - `MINEBOTS_ADMIN_PASSWORD` — MineBots backend admin password (`npccraft666@gmail.com`)
4. Click **Apply / Deploy**. Render reads `render.yaml`, builds with `npm install`, starts with `npm start`, and checks `/` for health.

The other variables are already defined in [`render.yaml`](render.yaml):

| Variable | Value |
| --- | --- |
| `GUILD_ID` | `1478234346229075978` |
| `MINEBOTS_API_URL` | `https://minebots.onrender.com` |
| `MINEBOTS_ADMIN_EMAIL` | `npccraft666@gmail.com` |
| `OWNER_IDS` | `1306545074880118866` |

After deploy, open the Render **Logs** tab and look for:

```text
✦ MineBots Discord Admin Bot online as ...
✦ Registered 21 slash commands on ...
```

## Render free tier note

Render free web services sleep after about 15 minutes without HTTP traffic, which takes the Discord bot offline. To keep it awake, ping the service URL (`https://<your-service>.onrender.com/`) every 5–10 minutes with a free uptime monitor such as UptimeRobot or a cron-job.org job. For guaranteed 24/7 uptime without pings, switch the service plan to Starter (or higher).

## Slash commands

**SaaS admin (`/mb-*`):** `/mb-status`, `/mb-payments`, `/mb-approve`, `/mb-decline`, `/mb-grant`, `/mb-revoke`, `/mb-users`, `/mb-coupons`, `/mb-coupon-create`, `/mb-coupon-delete`, `/mb-role-sync`

**Owner:** `/access`

**Moderation:** `/clear`, `/timeout`, `/kick`, `/ban`, `/lock`, `/unlock`, `/announce`

**Public:** `/ping`, `/plans`

## Local run

```bash
npm install
cp .env.example .env   # fill in the values
npm start
```

Never commit `.env`; it is ignored by git.
