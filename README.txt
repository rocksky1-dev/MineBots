MineBots — Full Discord Admin & SaaS Control Bot
=================================================

Controls both your Discord Server AND your live MineBots SaaS backend
(payments, plans, permanent access, coupons, users, node status) via slash commands.

1. Discord Developer Portal Setup:
   - Open your bot application -> Bot -> Copy Token.
   - OAuth2 -> URL Generator -> check "bot" AND "applications.commands".
   - Bot Permissions -> check "Administrator".
   - Invite the bot to your server using that URL.

2. Install & Run (Node 18+ required):
     npm install
     DISCORD_TOKEN="..." \
     GUILD_ID="..." \
     MINEBOTS_API_URL="https://minebots.onrender.com" \
     MINEBOTS_ADMIN_EMAIL="npccraft666@gmail.com" \
     MINEBOTS_ADMIN_PASSWORD="YOUR_ADMIN_PASSWORD" \
     OWNER_IDS="YOUR_DISCORD_USER_ID" \
     npm start

   Windows PowerShell:
     $env:DISCORD_TOKEN="..."
     $env:GUILD_ID="..."
     $env:MINEBOTS_API_URL="https://minebots.onrender.com"
     $env:MINEBOTS_ADMIN_EMAIL="npccraft666@gmail.com"
     $env:MINEBOTS_ADMIN_PASSWORD="YOUR_ADMIN_PASSWORD"
     $env:OWNER_IDS="YOUR_DISCORD_USER_ID"
     npm start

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

   Public:
     /plans                                  Show MineBots pricing embed
     /ping                                   Check bot & backend latency

Note: Never commit your real DISCORD_TOKEN or MINEBOTS_ADMIN_PASSWORD to GitHub.
