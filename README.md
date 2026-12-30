# MineBots — Discord Admin, SaaS Control & AI Bot

Discord.js v14 all-in-one bot that replaces every other bot on the server:

- **MineBots SaaS control** — payments, plans, coupons, users, nodes, role sync (`/mb-*`)
- **Full server moderation** — clear, timeout, kick, ban, lock, unlock, announce
- **NVIDIA AI** (OpenAI SDK → NVIDIA NIM) — `/ai`, mention/reply chat, AI moderation, ticket assistant, admin insights
- **Owner Agent (full access)** — maker/owner **RockSky1** (`rocksky1`, ID `1306545074880118866`) can instruct the bot in plain English/Hinglish from chat or DMs: *"delete this"*, *"sabko DM bhej do"*, *"send a launch announcement"*, *"start a giveaway for Nitro 30 min"*, *"ticket panel bhej do"* — every one of the 134 tools is available to the owner
- **Ticket system** — professional panel with Support button → modal → private ticket channel, staff ping, claim/close; on close the full chat transcript is DM'd to the ticket opener as a `.txt` file and the channel is deleted
- **Giveaways** — button entry, timed winners, reroll, persistent state
- **Custom server emojis everywhere** — all bot output uses the server's animated custom emojis (no plain unicode emojis)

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

### Enable Server Members Intent (welcome flow, member list, mass DMs)

The welcome flow (auto-role + welcome channel + welcome DM with the personalized GIF) and member-based tools need Discord's privileged **Server Members Intent**:

1. Open <https://discord.com/developers/applications/1587046365978951774/bot>.
2. Under **Privileged Gateway Intents**, turn **Server Members Intent** ON and save.
3. Redeploy / restart the Render service.

The bot tries both privileged intents independently at startup and logs the active mode (e.g. `Gateway intents active: messages+members`). `/health` reports `"messageFeaturesEnabled"` and `"memberFeaturesEnabled"`.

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

### AI Agent — 134 executable tools

`/ai` automatically switches into **Agent Mode** for the server owner, SaaS admins (`/access`) and staff (Manage Channels / Administrator / staff roles). The agent can execute **134 real tools** (discord.js + MineBots backend) and reply with a clean human-friendly answer plus a **Tools Executed** field — raw tool JSON is never shown.

- **`/tools`** — view the tool catalog available to your access level (`👑 Owner` = all 134, `🛡️ Admin` = 125, `🛠️ Staff` = 104 read/moderation/discord tools, `👤 Member` = normal AI chat only, tools are not exposed to members).
- **Server & info (21)** — `server_info`, `server_icon`, `server_owner`, `server_boosters`, `server_emojis`, `server_stickers`, `server_invites`, `server_bans`, `server_audit_log`, `server_voice_states`, `list_members`, `member_info`, `member_avatar`, `member_permissions`, `members_with_role`, `list_roles`, `role_info`, `list_channels`, `channel_info`, `find_messages`, `list_webhooks`.
- **Moderation & Discord management (61)** — `timeout_user`, `untimeout_user`, `kick_user`, `ban_user`, `unban_user`, `softban_user`, `warn_user`, `get_warnings`, `clear_warnings`, `delete_warning`, `all_warnings`, `add_note`, `get_notes`, `clear_notes`, `delete_message`, `clear_messages`, `purge_user_messages`, `edit_message`, `add_reaction`, `pin_message`, `unpin_message`, `send_message`, `announce`, `dm_user`, `dm_user_embed`, `mass_dm_role` (owner), `mass_dm_all` (owner — DM every human member, optional role filter, 200 per run, 500 ms delay), channel lock/unlock/slowmode/nsfw/topic/create/delete/rename/move/clone/category/permissions, role add/remove/create/delete/edit/move/add-to-all/sync, `sync_plan_role` (sync a member's Starter/Pro/Ultimate/Permanent role from their plan or linked MineBots account), nickname tools, invites, custom emojis (+ `upload_emojis`), `test_welcome`, `mod_alert`, thread create/archive/lock/list.
- **Voice & events (7)** — move/disconnect/mute/deafen members in voice, create/list/cancel scheduled events.
- **Tickets, giveaways & status (9)** — `create_giveaway`, `end_giveaway`, `reroll_giveaway`, `list_giveaways`, `post_ticket_panel`, `list_tickets`, `close_ticket`, `refresh_server_status`, `get_server_status`.
- **MineBots SaaS backend (24, admin/owner)** — `mb_health`, `mb_overview`, `mb_stats`, `mb_list_users`, `mb_find_user`, `mb_list_payments`, `mb_pending_payments`, `mb_approve_payment`, `mb_reject_payment`, `mb_revenue_summary`, `mb_grant_plan`, `mb_revoke_plan`, `mb_list_keys`, `mb_create_key`, `mb_list_coupons`, `mb_create_coupon`, `mb_delete_coupon`, `mb_node_status`, `mb_list_bots`, `mb_start_bot`, `mb_stop_bot`, `mb_restart_bot`, plus owner-only `mb_api_get` / `mb_api_post`.
- **AI memory & utility (12)** — `ai_remember`, `ai_recall`, `ai_forget` (persistent per-server memory in `data/agent_memory.json`), time, random number, password, UUID, calculator, Base64 encode/decode, hashing, text stats.

Owner-only tools (destructive: delete channel/role, move role, bulk role assign, mass DM, channel permission overwrites, raw API) are marked `ownerOnly`; SaaS tools are `adminOnly`. The agent loop supports up to 6 steps × 8 parallel tool calls per step, parses multiple JSON tool calls per model reply with a brace-balanced scanner, strips all tool JSON from the final answer, and falls back to a clean action summary if the model returns nothing usable.

### Owner / Maker — RockSky1 (full access)

The bot knows its maker: **RockSky1** — Discord username `rocksky1`, Discord user ID `1306545074880118866` (always included in `OWNER_IDS` even if the env var is missing). RockSky1 built and owns MineBots; the AI facts, chat rules and agent prompts all recognize him as creator/owner and obey his instructions. A plain chat ask about *"who made you / tumhe kisne banaya"* answers RockSky1.

The owner can control everything in natural language from **any server channel or by DMing the bot**:

- **Full 134-tool agent in chat** — the owner's instruction goes straight to the full agent (not just the small fast-action list), so *"sabko DM bhej do"*, *"mass dm all members …"*, *"close ticket #ticket-x"*, *"lock #general"*, *"approve pending payments"*, *"grant pro to user@mail.com"*, *"upload emojis"* all work as a normal message. It replies with an embed, the clean answer, and a **Tools Executed** field.
- **Triggers** — mentioning the bot, replying to it/any message, the keyword (`MineBot`), a message in an `ai` / `bot` / `owner` / `commands` / `staff` channel, or any command-like sentence (send, DM, bhej do, delete, banao, lock, giveaway, ticket, approve, grant, …). Owner DMs always go to the agent.
- **Fast owner pipeline** — reply-based instructions (*"delete this"*, *"purge 20"*, *"send …"*, *"start giveaway …"*, *"ticket panel bhej do"*) first run through the lightweight owner-action planner; if the ask needs any other capability it falls back to the full agent.
- **Examples** — *"sabko DM bhej do: kal server maintenance hai"*, *"delete this"* (reply), *"send a Diwali sale announcement in #announcements"*, *"purge 20 messages"*, *"timeout @user 10m spamming"*, *"start giveaway for Nike shoes, 2 winners, 30 min"*, *"ticket panel bhej do"*.
- Only the owner can use owner-only tools (destructive actions, `mass_dm_all`, `mass_dm_role`, raw API). Requires `ENABLE_MESSAGE_CONTENT` + Message Content Intent.

### Website link answers

The AI facts (`ai.js`) contain the official links: website/dashboard **https://minebots-web.vercel.app**, plans **https://minebots-web.vercel.app/plans**, backend **https://minebots.onrender.com**. When a user asks for the website / web link / site / dashboard (English or Hinglish, e.g. *"web link do"*), the reply gives the website link and never a Discord invite link. A safety net (`fixLinks` in `ai.js`) strips stray `discord.gg` / `discord.com/invite` links from those answers and appends the website + plans links if the model forgot them. Discord invites are only returned when the user explicitly asks for a Discord invite.

### Role sync — Member auto-role + plan roles

- **Member auto-role (`✧・𝗠𝗲𝗺𝗯𝗲𝗿`, ID `1587426817935933570`)** — every human member gets it on join and existing members get it through `/sync-roles` (or the `sync_member_roles` AI tool). The old `・ᴍᴇᴍʙᴇʀ` role was deleted and replaced with this clean role at the bottom of the hierarchy (so plan/staff colors show correctly). If the role is missing, the bot automatically creates it (slate color `#94a3b8`, standard member permissions).
- **Robust name matching (`role_sync.js`)** — role names are normalised with NFKC + small-caps transliteration + ASCII compact keys, so both `✧・𝗠𝗲𝗺𝗯𝗲𝗿` and `・ᴍᴇᴍʙᴇʀ` resolve to the Member role, and stale `MEMBER_ROLE_ID` values fall back to the name automatically.
- **Plan roles** — `starter` (`◆・𝗦𝘁𝗮𝗿𝘁𝗲𝗿`), `pro` (`◈・𝗣𝗿𝗼`), `ultimate` (`💎・𝗨𝗹𝘁𝗶𝗺𝗮𝘁𝗲`), `permanent` (`✦・𝑷𝒆𝒓𝒎𝒂𝒏𝒆𝒏𝒕`) are matched by ID first, then by normalised name/alias.
- **`/link`** — after a successful link, the bot syncs the Member role **and** the matching plan role for the linked account (Admin Unlimited → Ultimate, Permanent → Permanent, etc.) and removes any other plan roles. The reply lists exactly which roles were synced.
- **`/mb-role-sync <member> <plan>`** and the AI tool **`sync_plan_role`** (plan optional — auto-detects from the linked MineBots account) run the same sync; `/mb-role-sync ... none` removes all plan roles.

### Custom server emojis (no unicode emojis)

- `emojis.js` holds the catalog of the server's **50 custom emojis**: the 25 legacy ones (animated `mb_a_*` + `mb_boost`/`mb_check`/`mb_coin`/`mb_crown`/`mb_diamond`/`mb_fire`/`mb_logo`/`mb_online`, static `mb_bot`/`mb_key`/`mb_offline`/`mb_pickaxe`/`mb_server`/`mb_shield`/`mb_sword`) plus the 25 newly generated animated emojis — `mb_ticket`, `mb_announce`, `mb_gift`, `mb_party`, `mb_star`, `mb_warn`, `mb_question`, `mb_trophy`, `mb_rocket`, `mb_cart`, `mb_coupon`, `mb_music`, `mb_image`, `mb_video`, `mb_clip`, `mb_clock`, `mb_verified`, `mb_support`, `mb_shop`, `mb_bot_ai`, `mb_owner`, `mb_admin`, `mb_member`, `mb_stats`, `mb_link`. They are generated by `scripts/make_emojis.py` (Python + Pillow, 128×128 animated GIFs) and resolved from the live guild cache first and the built-in catalog second.
- Semantic aliases (`ticket`, `announce`, `gift`, `party`, `star`, `warn`, `question`, `trophy`, `rocket`, `cart`, `coupon`, `music`, `image`, `video`, `clip`, `clock`, `verified`, `support`, `shop`, `ai`, `owner`, `admin`, `member`, `stats`, `link`, …) map to these emojis; unicode inputs like `🎫 🎁 🎉 ⭐ ⚠️ 🏆 🚀 🛒 🎵 🖼️ 🎬 ⏰ ❓ 🔗 📊 🤖` are converted automatically.
- Extra static PNGs from the same design set (`mb_bell`, `mb_chart`, `mb_chat`, `mb_gear`, `mb_gem`, `mb_giveaway`, `mb_globe`, `mb_info`, `mb_lock`, `mb_mail`, `mb_mic`, `mb_pin`, `mb_unlock`, `mb_wrench`) are bundled in `emojis/` for `/emojis add` when free emoji slots are available.
- `brandText` maps common unicode emojis (`✅ ❌ 🔥 👑 ⚡ 💎 ❤️ ✨ 🛡️ ⚠️ 🎫 🚀 🌐 🎉 …`) to the matching server custom emoji and strips any remaining plain unicode emoji, so bot output contains **only server custom emojis** (or no emoji). Decorative symbols like `→ • ◆` are untouched.
- Branding is applied centrally at the REST layer (`installBranding(client)` wraps `client.rest.request`), so every send/edit/interaction payload — content, embeds (title/description/fields/footer/author), buttons/select options — is branded automatically, with Discord length limits respected (custom emoji tags are never cut in half). Helper calls (`brandText`, `brandEmbed`, `brandPayload`) are also used directly at key points.
- The `emojis/` folder contains the bundled PNG/GIF files; `/emojis add` (or the AI tool `upload_emojis`) uploads them to the server.

### Welcome flow (personalized GIF)

- On join, the bot auto-assigns the **Member** role (`✧・𝗠𝗲𝗺𝗯𝗲𝗿`, created automatically if missing), posts a welcome embed in the welcome channel (NFKC-normalized name matching, so stylized names like `╭・👋・𝒲𝑒𝓁𝒸𝑜𝓂𝑒` are detected) and sends the same welcome DM.
- The animated `welcome.gif` banner has a blank name box — the bot renders the member's display name (falling back to nickname/global name/username, or `MEMBER`) into that box on every frame and re-encodes the GIF with the pure-JS `gifenc` encoder (`welcome_gif.js` + `welcome_template.bin`, generated from `welcome.gif` by `scripts/build_welcome_template.py`). Both the channel message and DM get the personalized GIF.
- `/test-welcome` (and AI tool `test_welcome`) sends the preview to the invoking member.
- Rendering is local (no external API), takes ~0.3–1s per name, caches the last 8 names, and falls back to the static `welcome.gif` if anything fails.

### Ticket system

- The bot posts/refreshes a professional ticket panel in `#open-ticket` on startup (and with `/ticket-panel`).
- Clicking **🎫 Open Support Ticket** opens a modal (Subject + Describe your issue).
- Submitting creates a private channel `ticket-username` under the SUPPORT category, visible only to the user and staff roles.
- The bot posts **"🎫 How Can I Help You?"** with the user's issue, pings staff, adds **Claim Ticket** and **Close Ticket** buttons, and posts a quick AI suggestion.
- Non-staff replies in ticket channels get further AI support replies. Staff can claim; opener or staff can close.
- **Closing a ticket** (Close Ticket button, `/close [reason]`, or the AI tool `close_ticket`) — all close paths use the same flow:
  1. Fetch the full ticket history (up to 2,500 messages, oldest → newest) and build a plain-text transcript (`ticket-<user>-<channelId>.txt`) with ticket metadata (opener, timestamps, closed by, reason, issue), every message's author/ID/timestamp/content, attachment links and embed summaries.
  2. Post a short closing notice in the channel.
  3. DM the transcript file **directly to the ticket opener** with a closing embed (closed by, reason, message count).
  4. Post a closing log with a copy of the transcript to `#ticket-logs` (shows whether the DM was delivered).
  5. Delete the ticket channel after a short delay (`TICKET_DELETE_DELAY_MS`, default 3500 ms). If deletion fails, the channel is archived instead (`closed-…`, opener cannot send).
  Ticket state (`transcriptFile`, `transcriptMessages`, `dmSent`) is stored in `data/tickets.json`.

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

## Slash commands (40)

**Public:** `/ping`, `/plans`, `/status`, `/ai` (optional `file` attachment for vision/reading), `/server <ip>`, `/user <query>`

**Music (Lavalink v4 via Shoukaku):** `/play`, `/pause`, `/skip`, `/stop`, `/queue`, `/volume`, `/nowplaying`, `/join`, `/leave`, `/say`, `/ai-voice` — plus message shortcuts `play <song>`, `p <song>`, `join`/`vc`, `say <text>`/`tts <text>` and `!play`/`!skip`/`!stop` etc. Optional env: `LAVALINK_HOST`, `LAVALINK_PORT`, `LAVALINK_PASSWORD`, `LAVALINK_SECURE`, `LAVALINK_NODES` (JSON), `TTS_VOICE_LANG`.

**Tickets:** `/ticket-panel` (admin), `/close`

**Giveaways:** `/giveaway start|end|reroll|list` (admin/staff)

**SaaS admin (`/mb-*`):** `/mb-status`, `/mb-ai`, `/mb-payments`, `/mb-approve`, `/mb-decline`, `/mb-grant`, `/mb-revoke`, `/mb-users`, `/mb-coupons`, `/mb-coupon-create`, `/mb-coupon-delete`, `/mb-role-sync`

**Owner:** `/access`

**Moderation:** `/clear`, `/timeout`, `/kick`, `/ban`, `/lock`, `/unlock`, `/announce`

### Attachments & vision (images, files, audio, video)

- `attachments.js` turns Discord attachments from the current message (and replied-to message / most recent attachment in the channel for owner prompts) into model input:
  - **Images** → downloaded and sent to the vision-language model as base64 `image_url` parts (current, replied-to, or `/ai file:`).
  - **Text/code files** → inlined (capped at 6k chars per file, 12k total).
  - **Audio / voice notes** → transcoded to MP3 with `ffmpeg` (bundled `ffmpeg-static` on Render, or system ffmpeg) and transcribed via NVIDIA ASR (`/audio/transcriptions`, models: `NVIDIA_ASR_MODEL`, `nvidia/parakeet-ctc-1.1b-asr`, `openai/whisper-large-v3`).
  - **Video** → frames sampled every ~2s with `ffmpeg` sent to the vision model, plus a best-effort audio transcript.
  - Other files → metadata notes (name, type, size).
- If the configured model rejects multimodal content, the agent retries text-only using the attachment notes instead of failing.
- `onMessageCreate` handles attachment-only messages, and the owner agent sees attachments even when replying to an image/file message.
- Status labels always say **Database** (never the old data-provider name); replies are sanitized so that word cannot leak into bot output.

## Data files

Runtime state is stored in `data/` (gitignored): `bot_admins.json`, `giveaways.json`, `tickets.json`, `ticket_panel.json`. On Render free tier the disk is ephemeral, so state resets on redeploy/restart (active giveaways still end immediately on boot if their time passed).

## Local run

```bash
npm install
cp .env.example .env   # fill in the values
npm start
```

Never commit `.env`; it is ignored by git.
