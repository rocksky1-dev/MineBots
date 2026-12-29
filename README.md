# MineBots — Discord Admin, SaaS Control & AI Bot

Discord.js v14 all-in-one bot that replaces every other bot on the server:

- **MineBots SaaS control** — payments, plans, coupons, users, nodes, role sync (`/mb-*`)
- **Full server moderation** — clear, timeout, kick, ban, lock, unlock, announce
- **NVIDIA AI** (OpenAI SDK → NVIDIA NIM) — `/ai`, mention/reply chat, AI moderation, ticket assistant, admin insights
- **Owner Agent** — owner `rocksky1` can just ping the bot in natural language: *"delete this"*, *"send a launch announcement"*, *"start a giveaway for Nitro 30 min"*, *"ticket panel bhej do"*
- **Ticket system** — professional panel with Support button → modal → private ticket channel, staff ping, claim/close, transcript log
- **Giveaways** — button entry, timed winners, reroll, persistent state

## Deploy to Render

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/rocksky1-dev/MineBots)

1. Click the button above (or open <https://render.com/deploy?repo=https://github.com/rocksky1-dev/MineBots>).
2. Connect GitHub if Render asks.
3. Fill the three secret variables:
   - `DISCORD_TOKEN` — Discord bot token
   - `MINEBOTS_ADMIN_PASSWORD` — MineBots backend admin password (`npccraft666@gmail.com`)
   - `NVIDIA_API_KEY` — NVIDIA API key from <https://build.nvidia.com> (starts with `nvapi-`)
4. Click **Apply / Deploy**. Render reads `render.yaml`, builds with `npm install`, starts with `npm start`, and checks `/` for health.

The non-secret variables are defined in [`render.yaml`](render.yaml):

| Variable | Value |
| --- | --- |
| `GUILD_ID` | `1478234346229075978` |
| `MINEBOTS_API_URL` | `https://minebots.onrender.com` |
| `MINEBOTS_ADMIN_EMAIL` | `npccraft666@gmail.com` |
| `OWNER_IDS` | `1306545074880118866` |
| `NVIDIA_API_URL` | `https://integrate.api.nvidia.com/v1` |
| `NVIDIA_MODEL` | `nvidia/nemotron-3.5-super-vl-120b-a12b` |
| `NVIDIA_MODERATION_MODEL` | `meta/llama-3.1-8b-instruct` |
| `OPEN_TICKET_CHANNEL_ID` | `1587051131299954763` |
| `TICKET_LOG_CHANNEL_ID` | `1587051189357514796` |

### Enable Message Content Intent (for mentions, moderation & ticket AI)

Mention/reply auto-chat, AI moderation and ticket auto-support read normal messages, so they need Discord's privileged **Message Content Intent**:

1. Open <https://discord.com/developers/applications/1587046365978951774/bot>.
2. Under **Privileged Gateway Intents**, turn **Message Content Intent** ON and save.
3. Redeploy / restart the Render service.

If the intent is not enabled, the bot does **not** crash: it logs a warning and runs in safe mode with all slash commands (`/ai`, `/mb-*`, `/plans`, `/ping`, moderation) working. You can check the live state at the service URL: `"messageFeaturesEnabled": true` means message features are active.

After deploy, open the Render **Logs** tab and look for:

```text
✦ MineBots Discord Admin Bot online as 𝗠𝗶𝗻𝗲𝗕𝗼𝘁𝘀#9808
✦ AI: ON (nvidia/nemotron-3.5-super-vl-120b-a12b | moderation: meta/llama-3.1-8b-instruct)
✦ Message features (mention chat, AI moderation, ticket support): ON
✦ Registered 27 slash commands on 𝗠𝗶𝗻𝗲𝗕𝗼𝘁𝘀
```

## AI features (NVIDIA NIM)

All AI calls use the official `openai` SDK pointed at NVIDIA NIM (`https://integrate.api.nvidia.com/v1`) with `NVIDIA_API_KEY`, default model **`nvidia/nemotron-3.5-super-vl-120b-a12b`**. If the key is missing or invalid, normal slash commands still work and AI features fail gracefully.

- **`/ai prompt [private]`** — ask the MineBots AI anything. It knows MineBots plans, pricing, features, dashboard links and buying steps, and replies in the user's language (English/Hindi/Hinglish). Use `private: true` for an ephemeral answer.
- **Mention / reply / keyword auto-chat** — any normal user gets an AI answer when they:
  - `@mention` the bot,
  - reply to a bot message, or
  - simply type the keyword **`MineBot`** anywhere in their message (e.g. *"MineBot plans kya hai?"*, *"minebots ka price"*). Case-insensitive; default keyword list is `minebot` (so it also matches `MineBots`). Configure more with `AI_KEYWORDS=keyword1,keyword2`.
  
  Keyword-triggered replies are disabled for staff members and in staff-only channels, and use a short cooldown (`AI_COOLDOWN_MS`) to avoid spam. The bot keeps a short per-channel memory (last 16 messages, 30 minutes). It ignores bots and its own messages. Requires Message Content Intent.
- **AI Moderation** — every non-staff message in public channels is classified in the background by `NVIDIA_MODERATION_MODEL`:
  - `delete`: clear scams/phishing/malware/severe abuse → message is deleted, the user gets a short auto-deleting notice, and an embed is posted in the auto-detected `#mod-logs` channel (`AI_MOD_LOG_CHANNEL_ID` can override it).
  - `review`: mild toxicity/suspicious messages → logged to `#mod-logs` for staff, message is not deleted.
  - Staff/moderators and staff-only channels are exempt. Results are cached in memory for 15 minutes.
- **Ticket / Support assistant** — in ticket channels under the **SUPPORT** category (e.g. `#open-ticket` or dynamic `ticket-*` channels), non-staff messages get an automatic support reply with troubleshooting steps. Staff can still talk normally; they get a reply only when they mention the bot. Add extra channels/categories with `AI_SUPPORT_CHANNEL_IDS` (comma-separated IDs). The assistant escalates refunds/account changes to human staff.
- **`/mb-ai question`** — admin-only, read-only AI helper for live SaaS data. It fetches `/api/admin/overview` + `/api/admin/coupons`, sends a compact snapshot to the model, and answers questions like "pending payments summary" or "kaunse users ka plan expire ho raha hai?". It cannot approve/grant/revoke anything.

### AI Agent — 132 executable tools

`/ai` automatically switches into **Agent Mode** for the server owner, SaaS admins (`/access`) and staff (Manage Channels / Administrator / staff roles). The agent can execute **132 real tools** (discord.js + MineBots backend) and reply with a clean human-friendly answer plus a **Tools Executed** field — raw tool JSON is never shown.

- **`/tools`** — view the tool catalog available to your access level (`👑 Owner` = all 132, `🛡️ Admin` = 111, `🛠️ Staff` = 103 read/moderation/discord tools, `👤 Member` = normal AI chat only).
- **Server & info (21)** — `server_info`, `server_icon`, `server_owner`, `server_boosters`, `server_emojis`, `server_stickers`, `server_invites`, `server_bans`, `server_audit_log`, `server_voice_states`, `list_members`, `member_info`, `member_avatar`, `member_permissions`, `members_with_role`, `list_roles`, `role_info`, `list_channels`, `channel_info`, `find_messages`, `list_webhooks`.
- **Moderation & Discord management (59)** — `timeout_user`, `untimeout_user`, `kick_user`, `ban_user`, `unban_user`, `softban_user`, `warn_user`, `get_warnings`, `clear_warnings`, `delete_warning`, `all_warnings`, `add_note`, `get_notes`, `clear_notes`, `delete_message`, `clear_messages`, `purge_user_messages`, `edit_message`, `add_reaction`, `pin_message`, `unpin_message`, `send_message`, `announce`, `dm_user`, `dm_user_embed`, `mass_dm_role` (owner), channel lock/unlock/slowmode/nsfw/topic/create/delete/rename/move/clone/category/permissions, role add/remove/create/delete/edit/move/add-to-all/sync, nickname tools, invites, custom emojis (+ `upload_emojis`), `test_welcome`, `mod_alert`, thread create/archive/lock/list.
- **Voice & events (7)** — move/disconnect/mute/deafen members in voice, create/list/cancel scheduled events.
- **Tickets, giveaways & status (9)** — `create_giveaway`, `end_giveaway`, `reroll_giveaway`, `list_giveaways`, `post_ticket_panel`, `list_tickets`, `close_ticket`, `refresh_server_status`, `get_server_status`.
- **MineBots SaaS backend (24, admin/owner)** — `mb_health`, `mb_overview`, `mb_stats`, `mb_list_users`, `mb_find_user`, `mb_list_payments`, `mb_pending_payments`, `mb_approve_payment`, `mb_reject_payment`, `mb_revenue_summary`, `mb_grant_plan`, `mb_revoke_plan`, `mb_list_keys`, `mb_create_key`, `mb_list_coupons`, `mb_create_coupon`, `mb_delete_coupon`, `mb_node_status`, `mb_list_bots`, `mb_start_bot`, `mb_stop_bot`, `mb_restart_bot`, plus owner-only `mb_api_get` / `mb_api_post`.
- **AI memory & utility (12)** — `ai_remember`, `ai_recall`, `ai_forget` (persistent per-server memory in `data/agent_memory.json`), time, random number, password, UUID, calculator, Base64 encode/decode, hashing, text stats.

Owner-only tools (destructive: delete channel/role, move role, bulk role assign, mass DM, channel permission overwrites, raw API) are marked `ownerOnly`; SaaS tools are `adminOnly`. The agent loop supports up to 6 steps × 8 parallel tool calls per step, parses multiple JSON tool calls per model reply with a brace-balanced scanner, strips all tool JSON from the final answer, and falls back to a clean action summary if the model returns nothing usable.

### Owner Agent (rocksky1 only)

When the owner (`OWNER_IDS` / server owner / `rocksky1`) mentions the bot, replies to it, or replies to any message with the bot mentioned, the AI turns the natural-language instruction into real server actions and executes them without confirmation:

- **Delete** — reply to any message with *"delete this"* / *"ye message delete kar do"* (also has an instant non-AI fast path)
- **Send** — *"send a Diwali sale announcement in #announcements"* / *"kuch accha sa motivational message bhej do"* → AI writes a professional, emoji-rich, Markdown-formatted message and sends it
- **Purge** — *"purge 20 messages"*
- **Punish** — *"timeout @user 10m spamming"*, *"kick @user"*, *"ban @user"*
- **Giveaway** — *"start giveaway for Nike shoes, 2 winners, 30 min"*
- **Ticket panel** — *"ticket panel bhej do"*

Only the owner can use the agent. It replies with an embed confirmation showing exactly what was executed. Requires `ENABLE_MESSAGE_CONTENT` + Message Content Intent.

### Welcome flow (personalized GIF)

- On join, the bot auto-assigns the **Member** role, posts a welcome embed in the welcome channel (NFKC-normalized name matching, so stylized names like `╭・👋・𝒲𝑒𝓁𝒸𝑜𝓂𝑒` are detected) and sends the same welcome DM.
- The animated `welcome.gif` banner has a blank name box — the bot renders the member's display name (falling back to nickname/global name/username, or `MEMBER`) into that box on every frame and re-encodes the GIF with the pure-JS `gifenc` encoder (`welcome_gif.js` + `welcome_template.bin`, generated from `welcome.gif` by `scripts/build_welcome_template.py`). Both the channel message and DM get the personalized GIF.
- `/test-welcome` (and AI tool `test_welcome`) sends the preview to the invoking member.
- Rendering is local (no external API), takes ~0.3–1s per name, caches the last 8 names, and falls back to the static `welcome.gif` if anything fails.

### Ticket system

- The bot posts/refreshes a professional ticket panel in `#open-ticket` on startup (and with `/ticket-panel`).
- Clicking **🎫 Open Support Ticket** opens a modal (Subject + Describe your issue).
- Submitting creates a private channel `ticket-username` under the SUPPORT category, visible only to the user and staff roles.
- The bot posts **"🎫 How Can I Help You?"** with the user's issue, pings staff, adds **Claim Ticket** and **Close Ticket** buttons, and posts a quick AI suggestion.
- Non-staff replies in ticket channels get further AI support replies. Staff can claim; opener or staff can close. Closed tickets are renamed `closed-*`, locked, and logged in `#ticket-logs`.
- `/close [reason]` closes the current ticket.

### Giveaways

- `/giveaway start prize:<text> duration:<minutes> [winners] [channel]` — posts a rich giveaway embed with a **🎉 Enter Giveaway** button.
- One entry per user; entries and schedule persist in `data/giveaways.json` (survives restarts).
- When the timer ends the bot edits the message, disables the button, and announces winner(s).
- `/giveaway end id:<id>` — end early • `/giveaway reroll id:<id>` — new winner • `/giveaway list` — active/recent giveaways.

### Live Server Status

- On startup the bot posts/updates a live status embed in `#server-status` (auto-detects an existing status message, so restarts never create duplicates) and refreshes it **every 60 seconds**.
- It shows: backend API health, node(s) online, Minecraft bots online/total, active plans, registered users, Discord members & boosts, open tickets, pending payments, active giveaways, AI status, node uptime and bot uptime.
- The `🔄 Refresh Status` button on the embed refreshes it instantly; `/status` shows the same live status to any user.
- The locked voice channels in the STATUS category are renamed every 6 minutes: `Members・N`, `Plans・N-Active`, `Node-1・Online/Offline`.
- Env overrides: `STATUS_CHANNEL_ID`, `STATUS_MEMBERS_VC_ID`, `STATUS_PLANS_VC_ID`, `STATUS_NODE_VC_ID`.

### AI environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `NVIDIA_API_KEY` | — | **Required for AI.** NVIDIA NIM API key (`nvapi-...`). |
| `NVIDIA_API_URL` | `https://integrate.api.nvidia.com/v1` | NIM API base URL (OpenAI-compatible). |
| `NVIDIA_MODEL` | `nvidia/nemotron-3.5-super-vl-120b-a12b` | Chat, support and admin AI model. |
| `NVIDIA_MODERATION_MODEL` | `meta/llama-3.1-8b-instruct` |
| `OPEN_TICKET_CHANNEL_ID` | `1587051131299954763` |
| `TICKET_LOG_CHANNEL_ID` | `1587051189357514796` | Fast moderation classifier model. |
| `AI_ENABLED` | `true` | Master switch (AI also needs `NVIDIA_API_KEY`). |
| `AI_CHAT_ENABLED` | `true` | Turns `/ai`, mention/reply chat and ticket assistant on/off. |
| `AI_MODERATION_ENABLED` | `true` | Turns AI moderation on/off. |
| `ENABLE_MESSAGE_CONTENT` | `true` | Requests Discord Message Content Intent (auto-falls back if not enabled in portal). Required for @mention, reply, keyword triggers, AI moderation & ticket auto-replies. |
| `AI_SUPPORT_CHANNEL_IDS` | — | Extra channel/category IDs for ticket auto-support. |
| `AI_MOD_LOG_CHANNEL_ID` | auto-detect `mod-logs` | Where AI moderation logs are posted. |
| `AI_COOLDOWN_MS` | `3000` | Minimum gap between automatic keyword/ticket replies per channel. |
| `AI_KEYWORDS` | `minebot` | Comma-separated keywords that trigger AI chat without a mention (case-insensitive). Set empty to disable keyword triggers. |

If the configured model is unavailable (404/model error), the bot retries once with `NVIDIA_MODEL` as a fallback.

## Render free tier note

Render free web services sleep after about 15 minutes without HTTP traffic, which takes the Discord bot offline. To keep it awake, ping the service URL (`https://<your-service>.onrender.com/`) every 5–10 minutes with a free uptime monitor such as UptimeRobot or a cron-job.org job. For guaranteed 24/7 uptime without pings, switch the service plan to Starter (or higher).

## Slash commands (27)

**Public:** `/ping`, `/plans`, `/status`, `/ai`

**Tickets:** `/ticket-panel` (admin), `/close`

**Giveaways:** `/giveaway start|end|reroll|list` (admin/staff)

**SaaS admin (`/mb-*`):** `/mb-status`, `/mb-ai`, `/mb-payments`, `/mb-approve`, `/mb-decline`, `/mb-grant`, `/mb-revoke`, `/mb-users`, `/mb-coupons`, `/mb-coupon-create`, `/mb-coupon-delete`, `/mb-role-sync`

**Owner:** `/access`

**Moderation:** `/clear`, `/timeout`, `/kick`, `/ban`, `/lock`, `/unlock`, `/announce`

## Data files

Runtime state is stored in `data/` (gitignored): `bot_admins.json`, `giveaways.json`, `tickets.json`, `ticket_panel.json`. On Render free tier the disk is ephemeral, so state resets on redeploy/restart (active giveaways still end immediately on boot if their time passed).

## Local run

```bash
npm install
cp .env.example .env   # fill in the values
npm start
```

Never commit `.env`; it is ignored by git.
