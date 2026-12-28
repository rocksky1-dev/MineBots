/**
 * ╔══════════════════════════════════════════════════════════════╗
 * ║       𝗠𝗶𝗻𝗲𝗕𝗼𝘁𝘀 — 𝗙𝘂𝗹𝗹 𝗗𝗶𝘀𝗰𝗼𝗿𝗱 𝗔𝗱𝗺𝗶𝗻 & 𝗦𝗮𝗮𝗦 𝗖𝗼𝗻𝘁𝗿𝗼𝗹 𝗕𝗼𝘁       ║
 * ║                   discord.js v14  •  Node 18+                ║
 * ╚══════════════════════════════════════════════════════════════╝
 *
 * Full access to BOTH your Discord server AND your live MineBots Render backend
 * (payments approve/decline, grant/permanent/custom/revoke plans, coupons, users,
 *  node status, role sync, and full server moderation).
 */

const fs = require('fs');
const path = require('path');
const http = require('http');

// Load local .env file if present (no extra dependency needed)
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) {
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
      if (!(k in process.env)) process.env[k] = v;
    }
  }
}

// Render Free Web Service /health keep-alive server
const PORT = parseInt(process.env.PORT, 10) || 3000;
http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ok: true, service: 'minebots-discord-bot', uptimeSec: Math.floor(process.uptime()) }));
}).listen(PORT, () => {
  console.log(`✦ Health server listening on port ${PORT}`);
});

const {
  Client,
  GatewayIntentBits,
  SlashCommandBuilder,
  PermissionFlagsBits,
  EmbedBuilder,
  ChannelType,
} = require('discord.js');

const DISCORD_TOKEN = process.env.DISCORD_TOKEN;
const GUILD_ID = process.env.GUILD_ID || '1478234346229075978';
const API_URL = (process.env.MINEBOTS_API_URL || 'https://minebots.onrender.com').replace(/\/+$/, '');
const ADMIN_EMAIL = process.env.MINEBOTS_ADMIN_EMAIL || '';
const ADMIN_PASSWORD = process.env.MINEBOTS_ADMIN_PASSWORD || '';
const OWNER_IDS = (process.env.OWNER_IDS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const OWNER_USERNAMES = ['rocksky1'];

// Persistent Bot Access List (who can run /mb-* SaaS admin commands)
const ADMINS_FILE = path.join(__dirname, 'data', 'bot_admins.json');
function loadBotAdmins() {
  try {
    if (fs.existsSync(ADMINS_FILE)) {
      const arr = JSON.parse(fs.readFileSync(ADMINS_FILE, 'utf8'));
      return new Set(Array.isArray(arr) ? arr : []);
    }
  } catch {}
  return new Set();
}
function saveBotAdmins(set) {
  try {
    fs.mkdirSync(path.dirname(ADMINS_FILE), { recursive: true });
    fs.writeFileSync(ADMINS_FILE, JSON.stringify([...set], null, 2));
  } catch (err) {
    console.warn('Could not save bot_admins.json:', err.message);
  }
}
const botAdmins = loadBotAdmins();

if (!DISCORD_TOKEN) {
  console.error('Missing DISCORD_TOKEN env var.');
  process.exit(1);
}

const PLAN_ROLE_NAMES = {
  permanent: '✦・𝑷𝒆𝒓𝒎𝒂𝒏𝒆𝒏𝒕',
  ultimate: '💎・𝑼𝒍𝒕𝒊𝒎𝒂𝒕𝒆',
  pro: '◈・𝗣𝗿𝗼',
  starter: '◆・𝗦𝘁𝗮𝗿𝘁𝗲𝗿',
};

let cachedToken = null;

async function loginAdmin() {
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    throw new Error('MINEBOTS_ADMIN_EMAIL / MINEBOTS_ADMIN_PASSWORD not configured.');
  }
  const res = await fetch(`${API_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    signal: AbortSignal.timeout(25000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.token) {
    throw new Error(data.error || `Backend login failed (${res.status})`);
  }
  cachedToken = data.token;
  return cachedToken;
}

async function apiRequest(endpoint, options = {}, retried = false) {
  if (!cachedToken) await loginAdmin();
  const res = await fetch(`${API_URL}${endpoint}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cachedToken}`,
      ...(options.headers || {}),
    },
    signal: AbortSignal.timeout(25000),
  });

  if (res.status === 401 && !retried) {
    cachedToken = null;
    await loginAdmin();
    return apiRequest(endpoint, options, true);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `API error ${res.status}`);
  return data;
}

function isOwner(interaction) {
  if (OWNER_IDS.length > 0 && OWNER_IDS.includes(interaction.user.id)) return true;
  if (interaction.guild?.ownerId === interaction.user.id) return true;
  if (OWNER_USERNAMES.includes((interaction.user.username || '').toLowerCase())) return true;
  return false;
}

function isSaaSAdmin(interaction) {
  if (isOwner(interaction)) return true;
  if (botAdmins.has(interaction.user.id)) return true;
  return false;
}

function formatExpiry(ms) {
  if (!ms) return 'Permanent / None';
  const diff = ms - Date.now();
  if (diff <= 0) return 'Expired';
  const d = Math.floor(diff / 86400000);
  const h = Math.floor((diff % 86400000) / 3600000);
  return `${d}d ${h}h left`;
}

function buildCommands() {
  return [
    // Public
    new SlashCommandBuilder().setName('ping').setDescription('Check Discord bot & MineBots backend latency'),
    new SlashCommandBuilder().setName('plans').setDescription('View MineBots plans, pricing & dashboard links'),

    // Owner-Only Access Manager
    new SlashCommandBuilder()
      .setName('access')
      .setDescription('[Owner] Grant, revoke, or list users with MineBots bot admin access')
      .addStringOption((o) =>
        o
          .setName('action')
          .setDescription('Action to perform')
          .setRequired(true)
          .addChoices(
            { name: 'Grant Access', value: 'grant' },
            { name: 'Revoke Access', value: 'revoke' },
            { name: 'List Allowed Users', value: 'list' }
          )
      )
      .addUserOption((o) => o.setName('user').setDescription('Discord user (required for grant/revoke)')),

    // SaaS Admin
    new SlashCommandBuilder()
      .setName('mb-status')
      .setDescription('[Admin] Live MineBots node, bot & SaaS overview'),

    new SlashCommandBuilder()
      .setName('mb-payments')
      .setDescription('[Admin] List pending UPI UTR payment requests'),

    new SlashCommandBuilder()
      .setName('mb-approve')
      .setDescription('[Admin] Approve a pending payment & activate user plan')
      .addStringOption((o) => o.setName('payment_id').setDescription('Payment ID from /mb-payments').setRequired(true))
      .addStringOption((o) => o.setName('note').setDescription('Optional approval note')),

    new SlashCommandBuilder()
      .setName('mb-decline')
      .setDescription('[Admin] Decline a pending payment')
      .addStringOption((o) => o.setName('payment_id').setDescription('Payment ID from /mb-payments').setRequired(true))
      .addStringOption((o) => o.setName('note').setDescription('Reason for declining')),

    new SlashCommandBuilder()
      .setName('mb-users')
      .setDescription('[Admin] List MineBots users, plans & expiry countdowns'),

    new SlashCommandBuilder()
      .setName('mb-grant')
      .setDescription('[Admin] Grant a plan, custom access, or Permanent access by email')
      .addStringOption((o) => o.setName('email').setDescription('User account email').setRequired(true))
      .addStringOption((o) =>
        o
          .setName('plan')
          .setDescription('Plan type')
          .setRequired(true)
          .addChoices(
            { name: 'Starter (1 bot, 28d)', value: 'starter' },
            { name: 'Pro (3 bots, 28d)', value: 'pro' },
            { name: 'Ultimate (5 bots, 28d)', value: 'ultimate' },
            { name: 'Custom (set bots & days)', value: 'custom' },
            { name: 'Permanent (lifetime)', value: 'permanent' }
          )
      )
      .addIntegerOption((o) => o.setName('bots').setDescription('Custom max bots (optional)').setMinValue(1).setMaxValue(999))
      .addIntegerOption((o) => o.setName('days').setDescription('Custom validity days (default 28)').setMinValue(1).setMaxValue(3650)),

    new SlashCommandBuilder()
      .setName('mb-revoke')
      .setDescription('[Admin] Instantly revoke a user plan by email')
      .addStringOption((o) => o.setName('email').setDescription('User account email').setRequired(true)),

    new SlashCommandBuilder()
      .setName('mb-coupons')
      .setDescription('[Admin] List all coupon codes'),

    new SlashCommandBuilder()
      .setName('mb-coupon-create')
      .setDescription('[Admin] Create a discount coupon code')
      .addStringOption((o) => o.setName('code').setDescription('Coupon code (e.g. SAVE50)').setRequired(true))
      .addIntegerOption((o) => o.setName('percent').setDescription('Discount % (1-100)').setRequired(true).setMinValue(1).setMaxValue(100))
      .addIntegerOption((o) => o.setName('max_uses').setDescription('Max uses (0 = unlimited)').setMinValue(0)),

    new SlashCommandBuilder()
      .setName('mb-coupon-delete')
      .setDescription('[Admin] Delete a coupon code')
      .addStringOption((o) => o.setName('code').setDescription('Coupon code to delete').setRequired(true)),

    new SlashCommandBuilder()
      .setName('mb-role-sync')
      .setDescription('[Admin] Give a member their matching MineBots plan role')
      .addUserOption((o) => o.setName('member').setDescription('Discord member').setRequired(true))
      .addStringOption((o) =>
        o
          .setName('plan')
          .setDescription('Role to assign')
          .setRequired(true)
          .addChoices(
            { name: 'Starter', value: 'starter' },
            { name: 'Pro', value: 'pro' },
            { name: 'Ultimate', value: 'ultimate' },
            { name: 'Permanent', value: 'permanent' },
            { name: 'Remove Plan Roles', value: 'none' }
          )
      ),

    // Discord Server Moderation
    new SlashCommandBuilder()
      .setName('clear')
      .setDescription('[Mod] Bulk delete messages in this channel')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addIntegerOption((o) => o.setName('amount').setDescription('Number of messages (1-100)').setRequired(true).setMinValue(1).setMaxValue(100)),

    new SlashCommandBuilder()
      .setName('timeout')
      .setDescription('[Mod] Timeout a member')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption((o) => o.setName('member').setDescription('Target member').setRequired(true))
      .addIntegerOption((o) => o.setName('minutes').setDescription('Duration in minutes').setRequired(true).setMinValue(1).setMaxValue(40320))
      .addStringOption((o) => o.setName('reason').setDescription('Reason')),

    new SlashCommandBuilder()
      .setName('kick')
      .setDescription('[Mod] Kick a member')
      .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers)
      .addUserOption((o) => o.setName('member').setDescription('Target member').setRequired(true))
      .addStringOption((o) => o.setName('reason').setDescription('Reason')),

    new SlashCommandBuilder()
      .setName('ban')
      .setDescription('[Mod] Ban a member')
      .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
      .addUserOption((o) => o.setName('member').setDescription('Target member').setRequired(true))
      .addStringOption((o) => o.setName('reason').setDescription('Reason')),

    new SlashCommandBuilder()
      .setName('lock')
      .setDescription('[Mod] Lock this channel for @everyone & Members')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),

    new SlashCommandBuilder()
      .setName('unlock')
      .setDescription('[Mod] Unlock this channel')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),

    new SlashCommandBuilder()
      .setName('announce')
      .setDescription('[Admin] Post a styled MineBots announcement embed')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addStringOption((o) => o.setName('title').setDescription('Embed title').setRequired(true))
      .addStringOption((o) => o.setName('message').setDescription('Embed body text').setRequired(true))
      .addChannelOption((o) => o.setName('channel').setDescription('Target text channel').addChannelTypes(ChannelType.GuildText)),
  ].map((c) => c.toJSON());
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
});

client.once('ready', async () => {
  console.log(`\n✦ MineBots Discord Admin Bot online as ${client.user.tag}`);
  try {
    const guild = await client.guilds.fetch(GUILD_ID);
    await guild.commands.set(buildCommands());
    console.log(`✦ Registered ${buildCommands().length} slash commands on ${guild.name}`);
  } catch (err) {
    console.error('Failed to register slash commands:', err.message);
  }
});

client.on('interactionCreate', async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  const { commandName } = interaction;

  try {
    // --- PUBLIC COMMANDS ---
    if (commandName === 'ping') {
      const start = Date.now();
      let apiStatus = 'unchecked';
      try {
        const r = await fetch(`${API_URL}/health`, { signal: AbortSignal.timeout(8000) });
        apiStatus = r.ok ? `OK (${Date.now() - start}ms)` : `HTTP ${r.status}`;
      } catch {
        apiStatus = 'Waking up / unreachable';
      }
      return interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(0x00d4ff)
            .setTitle('⚡ MineBots Latency')
            .addFields(
              { name: 'Discord WS', value: `\`${client.ws.ping}ms\``, inline: true },
              { name: 'Render API', value: `\`${apiStatus}\``, inline: true }
            ),
        ],
        ephemeral: true,
      });
    }

    if (commandName === 'plans') {
      return interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(0x22c55e)
            .setTitle('💎 MineBots — Plans (28 Days)')
            .setDescription(
              [
                '◆ **Starter** — `₹49` / 28 days • `1 Bot`',
                '◈ **Pro** — `₹145` / 28 days • `3 Bots`',
                '💎 **Ultimate** — `₹225` / 28 days • `5 Bots`',
                '👑 **Permanent / Custom** — Open a ticket',
                '',
                '[Open Dashboard](https://minebots-web.vercel.app) • [View Plans](https://minebots-web.vercel.app/plans)',
              ].join('\n')
            ),
        ],
      });
    }

    // --- MODERATION COMMANDS ---
    if (commandName === 'clear') {
      const amount = interaction.options.getInteger('amount', true);
      const deleted = await interaction.channel.bulkDelete(amount, true);
      return interaction.reply({ content: `🧹 Deleted **${deleted.size}** message(s).`, ephemeral: true });
    }

    if (commandName === 'timeout') {
      const user = interaction.options.getUser('member', true);
      const mins = interaction.options.getInteger('minutes', true);
      const reason = interaction.options.getString('reason') || 'No reason provided';
      const member = await interaction.guild.members.fetch(user.id);
      await member.timeout(mins * 60 * 1000, reason);
      return interaction.reply({ content: `⏱️ Timed out **${user.tag}** for **${mins}m** (${reason}).` });
    }

    if (commandName === 'kick') {
      const user = interaction.options.getUser('member', true);
      const reason = interaction.options.getString('reason') || 'No reason provided';
      const member = await interaction.guild.members.fetch(user.id);
      await member.kick(reason);
      return interaction.reply({ content: `👢 Kicked **${user.tag}** (${reason}).` });
    }

    if (commandName === 'ban') {
      const user = interaction.options.getUser('member', true);
      const reason = interaction.options.getString('reason') || 'No reason provided';
      await interaction.guild.members.ban(user.id, { reason });
      return interaction.reply({ content: `🔨 Banned **${user.tag}** (${reason}).` });
    }

    if (commandName === 'lock' || commandName === 'unlock') {
      const allow = commandName === 'unlock';
      await interaction.channel.permissionOverwrites.edit(interaction.guild.roles.everyone.id, {
        SendMessages: allow ? null : false,
      });
      const memberRole = interaction.guild.roles.cache.find((r) => r.name.includes('ᴍᴇᴍʙᴇʀ'));
      if (memberRole) {
        await interaction.channel.permissionOverwrites.edit(memberRole.id, {
          SendMessages: allow ? true : false,
        });
      }
      return interaction.reply({ content: allow ? '🔓 Channel **unlocked**.' : '🔒 Channel **locked**.' });
    }

    if (commandName === 'announce') {
      const title = interaction.options.getString('title', true);
      const message = interaction.options.getString('message', true).replace(/\\n/g, '\n');
      const channel = interaction.options.getChannel('channel') || interaction.channel;
      await channel.send({
        embeds: [
          new EmbedBuilder()
            .setColor(0x00d4ff)
            .setTitle(`📢 ${title}`)
            .setDescription(message)
            .setFooter({ text: `MineBots Announcement • By ${interaction.user.username}` })
            .setTimestamp(),
        ],
      });
      return interaction.reply({ content: `✅ Announcement sent to ${channel}.`, ephemeral: true });
    }

    // --- OWNER-ONLY /access COMMAND ---
    if (commandName === 'access') {
      if (!isOwner(interaction)) {
        return interaction.reply({ content: '⛔ Only the Bot Owner (`rocksky1` / Server Owner) can manage `/access`.', ephemeral: true });
      }
      const action = interaction.options.getString('action', true);
      if (action === 'list') {
        const list = [...botAdmins];
        return interaction.reply({
          embeds: [
            new EmbedBuilder()
              .setColor(0xfacc15)
              .setTitle('👑 Bot Admin Access List')
              .setDescription(
                list.length
                  ? list.map((id) => `• <@${id}> (\`${id}\`)`).join('\n')
                  : 'No extra users granted yet. Only the Owner has `/mb-*` access.'
              ),
          ],
          ephemeral: true,
        });
      }
      const target = interaction.options.getUser('user');
      if (!target) {
        return interaction.reply({ content: '⚠️ Select a `user` to grant or revoke access.', ephemeral: true });
      }
      if (action === 'grant') {
        botAdmins.add(target.id);
        saveBotAdmins(botAdmins);
        return interaction.reply({
          content: `✅ Granted **MineBots Bot Admin Access** to ${target} (\`${target.username}\`). They can now use all \`/mb-*\` commands!`,
          ephemeral: true,
        });
      }
      botAdmins.delete(target.id);
      saveBotAdmins(botAdmins);
      return interaction.reply({
        content: `🚫 Revoked **MineBots Bot Admin Access** from ${target} (\`${target.username}\`).`,
        ephemeral: true,
      });
    }

    // --- SAAS ADMIN GATE ---
    if (!isSaaSAdmin(interaction)) {
      return interaction.reply({ content: '⛔ Admin / Owner permission required.', ephemeral: true });
    }

    if (commandName === 'mb-status') {
      await interaction.deferReply({ ephemeral: true });
      const data = await apiRequest('/api/admin/overview');
      const stats = data.stats || {};
      const nodes = data.nodes || [];
      const pending = (data.payments || []).filter((p) => p.status === 'pending').length;
      const nodeText = nodes.length
        ? nodes.map((n) => `• \`${n.id}\` — **${n.status || 'online'}** (${n.online_bots ?? 0}/${n.total_bots ?? 0} bots)`).join('\n')
        : '• No nodes reported yet';

      return interaction.editReply({
        embeds: [
          new EmbedBuilder()
            .setColor(0x00d4ff)
            .setTitle('✦ MineBots SaaS Status')
            .addFields(
              { name: 'Users', value: `\`${stats.totalUsers ?? (data.users || []).length}\``, inline: true },
              { name: 'Active Plans', value: `\`${stats.activePlans ?? 0}\``, inline: true },
              { name: 'Pending UPI', value: `\`${pending}\``, inline: true },
              { name: 'Supabase', value: data.supabaseConnected ? '`CONNECTED`' : '`LOCAL FILE`', inline: true },
              { name: 'Nodes', value: nodeText, inline: false }
            )
            .setTimestamp(),
        ],
      });
    }

    if (commandName === 'mb-payments') {
      await interaction.deferReply({ ephemeral: true });
      const data = await apiRequest('/api/admin/overview');
      const pending = (data.payments || []).filter((p) => p.status === 'pending');
      if (!pending.length) {
        return interaction.editReply({ content: '✅ No pending UPI payments right now.' });
      }
      const lines = pending.slice(0, 12).map(
        (p) => `**ID:** \`${p.id}\`\n• ${p.userEmail} → **${p.planName}** (\`₹${p.amountInr}\`) | UTR: \`${p.utr}\``
      );
      return interaction.editReply({
        embeds: [
          new EmbedBuilder()
            .setColor(0xf97316)
            .setTitle(`💳 Pending UPI Payments (${pending.length})`)
            .setDescription(lines.join('\n\n'))
            .setFooter({ text: 'Use /mb-approve <id> or /mb-decline <id>' }),
        ],
      });
    }

    if (commandName === 'mb-approve') {
      await interaction.deferReply({ ephemeral: true });
      const id = interaction.options.getString('payment_id', true);
      const note = interaction.options.getString('note') || 'Approved via Discord';
      const data = await apiRequest(`/api/admin/payments/${encodeURIComponent(id)}/approve`, {
        method: 'POST',
        body: JSON.stringify({ note }),
      });
      const u = data.user || {};
      return interaction.editReply({
        content: `✅ Approved \`${id}\` → **${u.email || 'user'}** now has **${u.planId || 'active'}** (${u.maxBots ?? '?'} bots, ${formatExpiry(u.planExpiresAt)}).`,
      });
    }

    if (commandName === 'mb-decline') {
      await interaction.deferReply({ ephemeral: true });
      const id = interaction.options.getString('payment_id', true);
      const note = interaction.options.getString('note') || 'Declined via Discord';
      await apiRequest(`/api/admin/payments/${encodeURIComponent(id)}/decline`, {
        method: 'POST',
        body: JSON.stringify({ note }),
      });
      return interaction.editReply({ content: `❌ Declined payment \`${id}\` (${note}).` });
    }

    if (commandName === 'mb-users') {
      await interaction.deferReply({ ephemeral: true });
      const data = await apiRequest('/api/admin/overview');
      const users = (data.users || []).slice(0, 15);
      if (!users.length) return interaction.editReply({ content: 'No users found.' });
      const lines = users.map(
        (u) => `• \`${u.email}\` — **${u.planId || 'none'}** (\`${u.maxBots || 0} bots\`) • ${u.planId === 'permanent' ? 'Lifetime' : formatExpiry(u.planExpiresAt)}`
      );
      return interaction.editReply({
        embeds: [
          new EmbedBuilder()
            .setColor(0x06b6d4)
            .setTitle(`👥 MineBots Users (showing ${users.length}/${(data.users || []).length})`)
            .setDescription(lines.join('\n')),
        ],
      });
    }

    if (commandName === 'mb-grant') {
      await interaction.deferReply({ ephemeral: true });
      const email = interaction.options.getString('email', true).trim().toLowerCase();
      const plan = interaction.options.getString('plan', true);
      const bots = interaction.options.getInteger('bots');
      const days = interaction.options.getInteger('days') || 28;

      const overview = await apiRequest('/api/admin/overview');
      const user = (overview.users || []).find((u) => (u.email || '').toLowerCase() === email);
      if (!user) return interaction.editReply({ content: `❌ User not found: \`${email}\`` });

      const body = {
        planId: plan,
        permanent: plan === 'permanent',
        days,
      };
      if (bots) body.customBots = bots;

      const res = await apiRequest(`/api/admin/users/${encodeURIComponent(user.id)}/grant`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      const updated = res.user || {};
      return interaction.editReply({
        content: `✅ Granted **${updated.planId?.toUpperCase()}** (\`${updated.maxBots} bots\`, ${updated.planId === 'permanent' ? 'Lifetime' : formatExpiry(updated.planExpiresAt)}) to \`${email}\`.`,
      });
    }

    if (commandName === 'mb-revoke') {
      await interaction.deferReply({ ephemeral: true });
      const email = interaction.options.getString('email', true).trim().toLowerCase();
      const overview = await apiRequest('/api/admin/overview');
      const user = (overview.users || []).find((u) => (u.email || '').toLowerCase() === email);
      if (!user) return interaction.editReply({ content: `❌ User not found: \`${email}\`` });

      await apiRequest(`/api/admin/users/${encodeURIComponent(user.id)}/revoke`, { method: 'POST' });
      return interaction.editReply({ content: `🚫 Revoked plan for \`${email}\`.` });
    }

    if (commandName === 'mb-coupons') {
      await interaction.deferReply({ ephemeral: true });
      const data = await apiRequest('/api/admin/coupons');
      const coupons = data.coupons || [];
      if (!coupons.length) return interaction.editReply({ content: 'No coupons created yet.' });
      const lines = coupons.map(
        (c) => `• \`${c.code}\` — **${c.discountPercent}% OFF** (${c.usedCount || 0}/${c.maxUses || '∞'} uses)`
      );
      return interaction.editReply({
        embeds: [new EmbedBuilder().setColor(0xfacc15).setTitle('🎟️ Active Coupons').setDescription(lines.join('\n'))],
      });
    }

    if (commandName === 'mb-coupon-create') {
      await interaction.deferReply({ ephemeral: true });
      const code = interaction.options.getString('code', true);
      const discountPercent = interaction.options.getInteger('percent', true);
      const maxUses = interaction.options.getInteger('max_uses') || 0;
      const data = await apiRequest('/api/admin/coupons', {
        method: 'POST',
        body: JSON.stringify({ code, discountPercent, maxUses }),
      });
      const c = data.coupon;
      return interaction.editReply({
        content: `🎟️ Created coupon \`${c.code}\` — **${c.discountPercent}% OFF** (max ${c.maxUses || '∞'} uses).`,
      });
    }

    if (commandName === 'mb-coupon-delete') {
      await interaction.deferReply({ ephemeral: true });
      const code = interaction.options.getString('code', true).toUpperCase();
      await apiRequest(`/api/admin/coupons/${encodeURIComponent(code)}`, { method: 'DELETE' });
      return interaction.editReply({ content: `🗑️ Deleted coupon \`${code}\`.` });
    }

    if (commandName === 'mb-role-sync') {
      const targetUser = interaction.options.getUser('member', true);
      const plan = interaction.options.getString('plan', true);
      const member = await interaction.guild.members.fetch(targetUser.id);
      const allPlanRoles = Object.values(PLAN_ROLE_NAMES)
        .map((n) => interaction.guild.roles.cache.find((r) => r.name === n))
        .filter(Boolean);

      for (const r of allPlanRoles) {
        if (member.roles.cache.has(r.id)) await member.roles.remove(r).catch(() => {});
      }
      if (plan !== 'none') {
        const targetRole = interaction.guild.roles.cache.find((r) => r.name === PLAN_ROLE_NAMES[plan]);
        if (!targetRole) {
          return interaction.reply({ content: `❌ Role \`${PLAN_ROLE_NAMES[plan]}\` not found in server.`, ephemeral: true });
        }
        await member.roles.add(targetRole);
        return interaction.reply({ content: `✅ Assigned **${targetRole.name}** to ${targetUser}.`, ephemeral: true });
      }
      return interaction.reply({ content: `✅ Removed plan roles from ${targetUser}.`, ephemeral: true });
    }
  } catch (err) {
    const msg = `⚠️ Error: ${err.message}`;
    if (interaction.deferred || interaction.replied) {
      return interaction.editReply({ content: msg }).catch(() => {});
    }
    return interaction.reply({ content: msg, ephemeral: true }).catch(() => {});
  }
});

client.login(DISCORD_TOKEN).catch((err) => {
  console.error('Discord login failed:', err.message);
  process.exit(1);
});
