MineBots — Full Discord Admin & SaaS Control Bot
=================================================

Controls both your Discord Server AND your live MineBots SaaS backend
(payments, plans, permanent access, coupons, users, node status) via slash commands,
plus NVIDIA-powered AI chat, moderation, tickets, giveaways and an owner agent.

   Owner Agent (rocksky1): mention/reply to the bot in plain English/Hinglish, e.g.
     @MineBots delete this            (reply to any message)
     @MineBots send a professional announcement about our new plans
     @MineBots start a giveaway for Nitro, 2 winners, 30 minutes
     @MineBots ticket panel bhej do

   Tickets: panel in #open-ticket -> Open Support Ticket button -> private staff channel
   Giveaways: /giveaway start|end|reroll|list

   Welcome: join par auto Member role + welcome channel post + DM, with the welcome GIF
   personalized (member ka naam blank box me render hota hai).

   AI Agent (/ai + /tools): owner/admin/staff get 132 real executable tools
   (Discord server management, moderation, tickets, giveaways, status, MineBots SaaS
   backend) with clean human-friendly replies and a "Tools Executed" summary.

1. Discord Developer Portal Setup:
   - Open your bot application -> Bot -> Copy Token.
   - OAuth2 -> URL Generator -> check "bot" AND "applications.commands".
   - Bot Permissions -> check "Administrator".
   - Invite the bot to your server using that URL.
   - For mention/reply chat, AI moderation and ticket auto-support:
     Bot -> Privileged Gateway Intents -> enable "Message Content Intent" and Save.
     (Without it the bot still runs slash commands and logs a warning.)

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
     /mb-role-sync <member> <plan>           Assign matching Discord plan role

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
     /close [reason]                         Close current ticket
     /giveaway start|end|reroll|list         Giveaway management

   Public:
     /status                                 Show live backend + Discord status
     /plans                                  Show MineBots pricing embed
     /ping                                   Check bot & backend latency

Note: Never commit your real DISCORD_TOKEN, MINEBOTS_ADMIN_PASSWORD or
NVIDIA_API_KEY to GitHub.
