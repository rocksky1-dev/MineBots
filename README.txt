MineBots — Full Discord Admin & SaaS Control Bot
=================================================

Controls both your Discord Server AND your live MineBots SaaS backend
(payments, plans, permanent access, coupons, users, node status) via slash commands,
plus NVIDIA-powered AI chat, moderation, tickets, giveaways and an owner agent.

   Maker / owner: RockSky1 (Discord username rocksky1, ID 1306545074880118866).
   The bot knows RockSky1 made it, recognises the owner by ID/username, and obeys
   the owner's instructions with full access (all 134 tools).

   Owner Agent (rocksky1, full access): just type in chat or DM the bot in
   English/Hinglish, e.g.
     sabko DM bhej do: kal maintenance hai   (mass DM every member)
     delete this                             (reply to any message)
     send a professional announcement about our new plans
     start a giveaway for Nitro, 2 winners, 30 minutes
     ticket panel bhej do
   Triggers: mention/reply to bot, keyword "MineBot", ai/bot/owner/commands
   channels, command-like sentences, or any DM. Replies show "Tools Executed".

   Tickets: panel in #open-ticket -> Open Support Ticket button -> private staff channel.
   On close (button, /close, or AI close_ticket): full chat transcript (.txt file) is
   DM'd to the ticket user, logged to #ticket-logs, and the channel is deleted.
   Giveaways: /giveaway start|end|reroll|list

   Website answers: asking for the website / web link / dashboard gives
   https://minebots-web.vercel.app (+ /plans), never a Discord invite link.

   Custom emojis: all bot output uses the server's animated custom emojis
   (mb_a_*, mb_*, see emojis.js + emojis/ folder) instead of unicode emojis.

   Welcome: join par auto Member role + welcome channel post + DM, with the welcome GIF
   personalized (member ka naam blank box me render hota hai). Needs Server Members
   Intent too.

   AI Agent (/ai + /tools): owner/admin/staff get 134 real executable tools
   (owner 134, admin 125, staff 104; Discord management, moderation, mass DMs,
   tickets, giveaways, status, MineBots SaaS backend) with clean human-friendly
   replies and a "Tools Executed" summary.

   Roles: Member auto-role is "✧・𝗠𝗲𝗺𝗯𝗲𝗿" (ID 1587426817935933570, created
   automatically if missing, lowest position). New members get it on join; run
   /sync-roles (or AI tool sync_member_roles) to give it to everyone. Plan roles
   Starter/Pro/Ultimate/Permanent sync automatically on /link (Member + plan role,
   old plan roles removed). Manual: /mb-role-sync <member> <plan> or AI tool
   sync_plan_role (plan auto-detected from linked account if omitted).

1. Discord Developer Portal Setup:
   - Open your bot application -> Bot -> Copy Token.
   - OAuth2 -> URL Generator -> check "bot" AND "applications.commands".
   - Bot Permissions -> check "Administrator".
   - Invite the bot to your server using that URL.
   - For mention/reply chat, AI moderation and ticket auto-support:
     Bot -> Privileged Gateway Intents -> enable BOTH "Message Content Intent" and
     "Server Members Intent" and Save. (Message Content is needed for mention/reply
     chat, AI moderation and ticket support; Server Members for the welcome flow,
     member list and mass DMs. Without them the bot still runs slash commands and
     logs a warning.)

2. Install & Run (Node 18+ required):
     npm install
     DISCORD_TOKEN="..." \
     GUILD_ID="..." \
     MINEBOTS_API_URL="https://minebots.onrender.com" \
     MINEBOTS_ADMIN_EMAIL="npccraft666@gmail.com" \
     MINEBOTS_ADMIN_PASSWORD="YOUR_ADMIN_PASSWORD" \
     OWNER_IDS="YOUR_DISCORD_USER_ID" \
     NVIDIA_API_KEY="nvapi-..." \
     npm start

   Windows PowerShell:
     $env:DISCORD_TOKEN="..."
     $env:GUILD_ID="..."
     $env:MINEBOTS_API_URL="https://minebots.onrender.com"
     $env:MINEBOTS_ADMIN_EMAIL="npccraft666@gmail.com"
     $env:MINEBOTS_ADMIN_PASSWORD="YOUR_ADMIN_PASSWORD"
     $env:OWNER_IDS="YOUR_DISCORD_USER_ID"
     $env:NVIDIA_API_KEY="nvapi-..."
     npm start

   AI is optional: without NVIDIA_API_KEY the bot runs normally and AI commands
   reply that AI is not configured. NVIDIA_API_URL, NVIDIA_MODEL and
   NVIDIA_MODERATION_MODEL can be overridden in env (defaults: NVIDIA NIM,
   nvidia/nemotron-3.5-super-vl-120b-a12b and meta/llama-3.1-8b-instruct).

3. Key Slash Commands:
   SaaS Admin (Admin / OWNER_IDS only):
     /mb-status                              Live node, bots & SaaS overview
     /mb-payments                            Pending UPI UTR queue
     /mb-approve <payment_id> [note]         Approve payment & activate plan
     /mb-decline <payment_id> [note]         Decline payment
     /mb-grant <email> <plan> [bots] [days]  Grant starter/pro/ultimate/custom/permanent
     /mb-revoke <email>                      Revoke user's plan immediately
     /mb-users                               List users & expiry countdowns
     /mb-coupons                             List all coupons
     /mb-coupon-create <code> <percent> [max_uses]
     /mb-coupon-delete <code>
     /mb-role-sync <member> <plan>           Sync matching Discord plan role (Member + plan sync on /link)

   Server Moderation (Staff / Admin):
     /clear <amount>                         Bulk delete 1-100 messages
     /timeout <member> <minutes> [reason]
     /kick <member> [reason]
     /ban <member> [reason]
     /lock  /  /unlock
     /announce <title> <message> [channel]

   AI (NVIDIA):
     /ai <prompt> [private]                  Ask MineBots AI anything
     /mb-ai <question>                       [Admin] AI summary of live SaaS data
     @MineBots <message> / reply to bot      AI auto-chat in any public channel
     Any message containing "MineBot"       AI auto-chat (keyword trigger, no @ needed)
     Ticket channels (SUPPORT category)      Automatic AI support replies for users
     AI Moderation                           Auto-deletes clear scams/abuse & logs
                                             to #mod-logs; staff are exempt

   Tickets & Giveaways:
     /ticket-panel                           [Admin] Post/refresh ticket panel
     /close [reason]                         Close ticket: transcript file -> user DM, channel deleted
     /giveaway start|end|reroll|list         Giveaway management

   Public:
     /status                                 Show live backend + Discord status
     /plans                                  Show MineBots pricing embed
     /ping                                   Check bot & backend latency

Note: Never commit your real DISCORD_TOKEN, MINEBOTS_ADMIN_PASSWORD or
NVIDIA_API_KEY to GitHub.
