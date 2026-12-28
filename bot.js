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
const crypto = require('crypto');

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

const {
  Client,
  GatewayIntentBits,
  SlashCommandBuilder,
  PermissionFlagsBits,
  EmbedBuilder,
  ChannelType,
} = require('discord.js');
const {
  chatCompletion,
  buildChatMessages,
  buildAdminMessages,
  classifyMessage,
  splitMessage,
} = require('./ai.js');
const { createExtras } = require('./extras.js');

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

// --- AI (NVIDIA NIM) config ---
const PORT = parseInt(process.env.PORT, 10) || 3000;
const NVIDIA_API_KEY = (process.env.NVIDIA_API_KEY || '').trim();
const NVIDIA_API_URL = process.env.NVIDIA_API_URL || 'https://integrate.api.nvidia.com/v1';
const NVIDIA_MODEL = process.env.NVIDIA_MODEL || 'nvidia/nemotron-3.5-super-vl-120b-a12b';
const NVIDIA_MODERATION_MODEL = process.env.NVIDIA_MODERATION_MODEL || 'meta/llama-3.1-8b-instruct';
const envFlag = (name, defaultValue = true) => {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return defaultValue;
  return !['false', '0', 'off', 'no'].includes(String(raw).trim().toLowerCase());
};
const AI_ENABLED = Boolean(NVIDIA_API_KEY) && envFlag('AI_ENABLED', true);
const AI_CHAT_ENABLED = AI_ENABLED && envFlag('AI_CHAT_ENABLED', true);
const AI_MODERATION_ENABLED = AI_ENABLED && envFlag('AI_MODERATION_ENABLED', true);
const ENABLE_MESSAGE_CONTENT = envFlag('ENABLE_MESSAGE_CONTENT', true);
const AI_MEMORY_LIMIT = 16;
const AI_COOLDOWN_MS = parseInt(process.env.AI_COOLDOWN_MS, 10) || 3000;
// Any normal user message containing one of these keywords (case-insensitive) triggers AI chat,
// even without an @mention or reply. Comma-separated. Default: "minebot" (also matches MineBots).
const AI_KEYWORDS = (process.env.AI_KEYWORDS || 'minebot')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);
const parseIdList = (value) =>
  String(value || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^\d+$/.test(s));
const AI_SUPPORT_CHANNEL_IDS = new Set(parseIdList(process.env.AI_SUPPORT_CHANNEL_IDS));
const AI_MOD_LOG_CHANNEL_ID = (process.env.AI_MOD_LOG_CHANNEL_ID || '').trim();

let messageFeaturesEnabled = false;

// Render Free Web Service /health keep-alive server
http
  .createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: true,
        service: 'minebots-discord-bot',
        uptimeSec: Math.floor(process.uptime()),
        aiConfigured: Boolean(NVIDIA_API_KEY),
        aiEnabled: AI_ENABLED,
        aiChatEnabled: AI_CHAT_ENABLED,
        aiModerationEnabled: AI_MODERATION_ENABLED,
        messageFeaturesEnabled,
        aiKeywords: AI_KEYWORDS,
      })
    );
  })
  .listen(PORT, () => {
    console.log(`✦ Health server listening on port ${PORT}`);
  });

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

// ---------- AI & message helpers ----------
function normalizeName(value) {
  try {
    return String(value || '').normalize('NFKC').toLowerCase().trim();
  } catch {
    return String(value || '').toLowerCase().trim();
  }
}

function getCategoryName(channel) {
  const parent = channel?.parent;
  if (!parent) return '';
  if (parent.type === ChannelType.GuildCategory) return parent.name || '';
  return parent.parent?.name || '';
}

function isStaffChannel(channel) {
  if (!channel) return true;
  const name = normalizeName(`${channel.name || ''} ${channel.parent?.name || ''}`);
  const category = normalizeName(getCategoryName(channel));
  if (category.includes('staff')) return true;
  if (name.includes('staff')) return true;
  if (/(mod|ticket|payment)[-_ ]?logs?\b/.test(name)) return true;
  if (name === 'open-ticket') return false;
  if (name.includes('bot-setup-guide')) return true;
  return false;
}

function isSupportChannel(channel) {
  if (!channel) return false;
  if (AI_SUPPORT_CHANNEL_IDS.has(channel.id)) return true;
  if (channel.parentId && AI_SUPPORT_CHANNEL_IDS.has(channel.parentId)) return true;
  if (channel.parent?.parentId && AI_SUPPORT_CHANNEL_IDS.has(channel.parent.parentId)) return true;
  if (isStaffChannel(channel)) return false;
  const name = normalizeName(`${channel.name || ''} ${channel.parent?.name || ''}`);
  const category = normalizeName(getCategoryName(channel));
  return category.includes('support') && name.includes('ticket');
}

function containsAIKeyword(content) {
  if (!AI_KEYWORDS.length) return false;
  const text = normalizeName(content);
  return AI_KEYWORDS.some((k) => text.includes(k));
}

function cleanUserPrompt(content, botId, mentions) {
  let prompt = String(content || '');
  prompt = prompt.replace(new RegExp(`<@!?${botId}>`, 'g'), ' ');
  if (mentions && mentions.users) {
    for (const [id, user] of mentions.users) {
      if (id === botId) continue;
      prompt = prompt.replace(new RegExp(`<@!?${id}>`, 'g'), `@${user.username}`);
    }
  }
  return prompt
    .replace(/<@&\d+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const channelMemory = new Map(); // channelId -> { messages, lastAutoReplyAt, busy }
function getChannelMemory(channelId) {
  let mem = channelMemory.get(channelId);
  if (!mem) {
    mem = { messages: [], lastAutoReplyAt: 0, busy: false };
    channelMemory.set(channelId, mem);
  }
  return mem;
}
function remember(mem, role, content) {
  mem.messages.push({ role, content: String(content || '').slice(0, 2000), at: Date.now() });
  const cutoff = Date.now() - 30 * 60 * 1000;
  while (mem.messages.length && (mem.messages.length > AI_MEMORY_LIMIT || mem.messages[0].at < cutoff)) {
    mem.messages.shift();
  }
}
function historyFor(mem) {
  return mem.messages.map(({ role, content }) => ({ role, content }));
}

async function aiChat({
  messages,
  model = NVIDIA_MODEL,
  fallbackModel = NVIDIA_MODEL,
  temperature = 0.6,
  topP = 0.9,
  maxTokens = 1200,
  timeoutMs = 40000,
}) {
  return chatCompletion({
    apiKey: NVIDIA_API_KEY,
    baseUrl: NVIDIA_API_URL,
    model,
    fallbackModel,
    messages,
    temperature,
    topP,
    maxTokens,
    timeoutMs,
  });
}

function buildAdminSnapshot(overview, couponsData) {
  const stats = overview.stats || {};
  const nodes = (overview.nodes || []).map((n) => ({
    id: n.id,
    status: n.status,
    onlineBots: n.online_bots,
    totalBots: n.total_bots,
    uptimeSec: n.uptimeSec,
    memMb: n.memMb,
  }));
  const payments = overview.payments || [];
  const pendingPayments = payments
    .filter((p) => p.status === 'pending')
    .slice(0, 25)
    .map((p) => ({
      id: p.id,
      userEmail: p.userEmail,
      planName: p.planName,
      amountInr: p.amountInr,
      utr: p.utr,
      createdAt: p.createdAt,
    }));
  const users = (overview.users || []).slice(0, 40).map((u) => ({
    email: u.email,
    planId: u.planId || 'none',
    maxBots: u.maxBots || 0,
    planExpiresAt: u.planExpiresAt || null,
    expiry: u.planId === 'permanent' ? 'lifetime' : u.planId ? formatExpiry(u.planExpiresAt) : 'none',
  }));
  const coupons = (couponsData.coupons || overview.coupons || []).slice(0, 30).map((c) => ({
    code: c.code,
    discountPercent: c.discountPercent,
    usedCount: c.usedCount || 0,
    maxUses: c.maxUses || 0,
  }));
  return JSON.stringify(
    {
      supabaseEnabled: overview.supabaseEnabled ?? overview.supabaseConnected ?? false,
      stats,
      nodes,
      pendingPayments,
      totalPayments: payments.length,
      usersTotal: (overview.users || []).length,
      usersSample: users,
      coupons,
    },
    null,
    1
  );
}

const MODERATION_SKIP = new Set([
  'hi', 'hello', 'hey', 'hii', 'hlo', 'ok', 'okay', 'okey', 'thanks', 'thank', 'thx', 'ty',
  'yes', 'no', 'yeah', 'yep', 'nope', 'lol', 'lmao', 'hmm', 'gg', 'gm', 'gn',
  'good morning', 'good night', 'good evening', 'good afternoon',
]);
const moderationCache = new Map();
const moderationQueue = [];
let moderationActive = 0;
const MODERATION_CONCURRENCY = 2;

function findModLogChannel(guild) {
  if (AI_MOD_LOG_CHANNEL_ID) {
    const byId = guild.channels.cache.get(AI_MOD_LOG_CHANNEL_ID);
    if (byId) return byId;
  }
  return (
    guild.channels.cache.find((c) => {
      if (!c.isTextBased || !c.isTextBased()) return false;
      const n = normalizeName(c.name);
      return n.includes('mod-log') || n.includes('modlog') || n === 'mod-logs';
    }) || null
  );
}

async function logModeration(guild, payload) {
  try {
    const logChannel = findModLogChannel(guild);
    if (!logChannel) {
      console.warn(`[AI moderation] ${payload.action} (${payload.severity}): ${payload.reason}`);
      return;
    }
    const embed = new EmbedBuilder()
      .setColor(payload.action === 'delete' ? 0xef4444 : 0xf59e0b)
      .setTitle(payload.action === 'delete' ? '🛡️ AI Moderation — Message Deleted' : '⚠️ AI Moderation — Needs Review')
      .addFields(
        { name: 'User', value: `<@${payload.userId}> (\`${payload.userTag}\`)`, inline: true },
        { name: 'Channel', value: `<#${payload.channelId}>`, inline: true },
        { name: 'Severity', value: `\`${payload.severity}\``, inline: true },
        { name: 'Reason', value: (payload.reason || 'No reason').slice(0, 1000), inline: false },
        {
          name: 'Message',
          value: `\`\`\`\n${String(payload.content || '(empty)').slice(0, 1000).replace(/```/g, "'''")}\n\`\`\``,
          inline: false,
        }
      )
      .setFooter({ text: 'MineBots AI Moderation • NVIDIA' })
      .setTimestamp();
    await logChannel.send({ embeds: [embed], allowedMentions: { parse: [] } });
  } catch (err) {
    console.warn('[AI moderation] Could not write mod log:', err.message);
  }
}

async function moderateMessage(message) {
  const content = String(message.content || '').trim();
  if (content.length < 3 || MODERATION_SKIP.has(content.toLowerCase())) return;

  const cacheKey = crypto.createHash('sha256').update(content.toLowerCase()).digest('hex');
  const cached = moderationCache.get(cacheKey);
  let verdict;
  if (cached && Date.now() - cached.at < 15 * 60 * 1000) {
    verdict = cached.verdict;
  } else {
    try {
      verdict = await classifyMessage({
        apiKey: NVIDIA_API_KEY,
        baseUrl: NVIDIA_API_URL,
        model: NVIDIA_MODERATION_MODEL,
        fallbackModel: NVIDIA_MODEL,
        content,
        timeoutMs: 15000,
      });
    } catch (err) {
      console.warn('[AI moderation] classify failed:', err.message);
      return;
    }
    moderationCache.set(cacheKey, { verdict, at: Date.now() });
    if (moderationCache.size > 1000) {
      const oldest = moderationCache.keys().next().value;
      moderationCache.delete(oldest);
    }
  }

  if (!verdict || verdict.action === 'none') return;
  const payload = {
    action: verdict.action,
    severity: verdict.severity,
    reason: verdict.reason,
    userId: message.author.id,
    userTag: message.author.tag || message.author.username,
    channelId: message.channelId,
    content,
  };

  if (verdict.action === 'delete') {
    if (message.deletable) {
      await message.delete().catch((err) => console.warn('[AI moderation] delete failed:', err.message));
    }
    await logModeration(message.guild, payload);
    if (message.channel?.isTextBased?.()) {
      const notice = await message.channel
        .send({
          content: `⚠️ <@${message.author.id}>, your message was removed by **AI Moderation** (${verdict.reason || 'community rules'}).`,
          allowedMentions: { parse: [] },
        })
        .catch(() => null);
      if (notice) {
        const t = setTimeout(() => notice.delete().catch(() => {}), 7000);
        if (t.unref) t.unref();
      }
    }
    return;
  }

  if (verdict.action === 'review') {
    await logModeration(message.guild, payload);
  }
}

function drainModerationQueue() {
  while (moderationActive < MODERATION_CONCURRENCY && moderationQueue.length) {
    const job = moderationQueue.shift();
    moderationActive += 1;
    moderateMessage(job.message)
      .catch((err) => console.warn('[AI moderation] error:', err.message))
      .finally(() => {
        moderationActive -= 1;
        drainModerationQueue();
      });
  }
}

function queueModeration(message, member) {
  if (!AI_MODERATION_ENABLED || !messageFeaturesEnabled) return;
  if (!message.guild || message.guild.id !== GUILD_ID) return;
  if (message.author.bot || message.system) return;
  if (!message.content || message.content.trim().length < 3) return;
  if (isStaffChannel(message.channel)) return;
  // Staff / moderators are exempt from AI moderation.
  if (member) {
    const perms = message.channel.permissionsFor ? message.channel.permissionsFor(member) : null;
    if (
      perms?.has(PermissionFlagsBits.ManageMessages) ||
      perms?.has(PermissionFlagsBits.ModerateMembers) ||
      perms?.has(PermissionFlagsBits.Administrator) ||
      member.permissions?.has(PermissionFlagsBits.Administrator)
    ) {
      return;
    }
  }
  moderationQueue.push({ message });
  if (moderationQueue.length > 100) moderationQueue.shift();
  drainModerationQueue();
}

function buildCommands() {
  return [
    // Public
    new SlashCommandBuilder().setName('ping').setDescription('Check Discord bot & MineBots backend latency'),
    new SlashCommandBuilder().setName('plans').setDescription('View MineBots plans, pricing & dashboard links'),
    new SlashCommandBuilder().setName('status').setDescription('Show live MineBots backend & Discord server status'),

    new SlashCommandBuilder()
      .setName('ai')
      .setDescription('Ask MineBots AI anything (powered by NVIDIA)')
      .addStringOption((o) =>
        o.setName('prompt').setDescription('Your question or prompt').setRequired(true).setMaxLength(1500)
      )
      .addBooleanOption((o) => o.setName('private').setDescription('Only show the answer to you')),

    new SlashCommandBuilder()
      .setName('ticket-panel')
      .setDescription('[Admin] Post or refresh the Support ticket panel with button'),

    new SlashCommandBuilder()
      .setName('close')
      .setDescription('Close this support ticket channel')
      .addStringOption((o) => o.setName('reason').setDescription('Reason for closing').setMaxLength(300)),

    new SlashCommandBuilder()
      .setName('giveaway')
      .setDescription('[Admin] Start, end, reroll or list giveaways')
      .addSubcommand((sc) =>
        sc
          .setName('start')
          .setDescription('Start a new giveaway with an entry button')
          .addStringOption((o) => o.setName('prize').setDescription('Prize to win').setRequired(true).setMaxLength(200))
          .addIntegerOption((o) =>
            o.setName('duration').setDescription('Duration in minutes').setRequired(true).setMinValue(1).setMaxValue(10080)
          )
          .addIntegerOption((o) =>
            o.setName('winners').setDescription('Number of winners (default 1)').setMinValue(1).setMaxValue(20)
          )
          .addChannelOption((o) =>
            o.setName('channel').setDescription('Channel to post in (default current)').addChannelTypes(ChannelType.GuildText)
          )
      )
      .addSubcommand((sc) =>
        sc
          .setName('end')
          .setDescription('End a giveaway now and pick winners')
          .addStringOption((o) => o.setName('id').setDescription('Giveaway ID').setRequired(true))
      )
      .addSubcommand((sc) =>
        sc
          .setName('reroll')
          .setDescription('Pick a new winner for an ended giveaway')
          .addStringOption((o) => o.setName('id').setDescription('Giveaway ID').setRequired(true))
      )
      .addSubcommand((sc) => sc.setName('list').setDescription('List active and recent giveaways')),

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
      .setName('mb-ai')
      .setDescription('[Admin] Ask AI about live MineBots SaaS data')
      .addStringOption((o) =>
        o
          .setName('question')
          .setDescription('e.g. pending payments summary, user plan insights, coupon usage')
          .setRequired(true)
          .setMaxLength(500)
      ),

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

const extras = createExtras({
  getClient: () => client,
  guildId: GUILD_ID,
  ownerIds: OWNER_IDS,
  aiChat,
  getOverview: () => apiRequest('/api/admin/overview'),
  getAiInfo: () => ({
    configured: Boolean(NVIDIA_API_KEY),
    enabled: AI_ENABLED,
    chat: AI_CHAT_ENABLED,
    moderation: AI_MODERATION_ENABLED,
    model: NVIDIA_MODEL,
    keywords: AI_KEYWORDS,
  }),
});

let client;

const BASE_INTENTS = [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages];
const MESSAGE_INTENTS = ENABLE_MESSAGE_CONTENT
  ? [...BASE_INTENTS, GatewayIntentBits.MessageContent]
  : BASE_INTENTS;

async function onClientReady() {
  console.log(`\n✦ MineBots Discord Admin Bot online as ${client.user.tag}`);
  console.log(
    `✦ AI: ${AI_ENABLED ? `ON (${NVIDIA_MODEL} | moderation: ${NVIDIA_MODERATION_MODEL})` : 'OFF — set NVIDIA_API_KEY to enable'}`
  );
  console.log(`✦ Message features (mention chat, AI moderation, ticket support): ${messageFeaturesEnabled ? 'ON' : 'OFF'}`);
  console.log(`✦ AI trigger keywords: ${AI_KEYWORDS.length ? AI_KEYWORDS.join(', ') : '(none)'}`);
  try {
    const guild = await client.guilds.fetch(GUILD_ID);
    const commands = buildCommands();
    await guild.commands.set(commands);
    console.log(`✦ Registered ${commands.length} slash commands on ${guild.name}`);
  } catch (err) {
    console.error('Failed to register slash commands:', err.message);
  }
  try {
    const r = await extras.postTicketPanel(await client.guilds.fetch(GUILD_ID), null, false);
    if (r.ok) console.log(`✦ Ticket panel ${r.updated ? 'refreshed' : 'posted'} in #${r.channel.name}`);
  } catch (err) {
    console.warn('Ticket panel setup skipped:', err.message);
  }
  await extras.onReady();
}

async function onInteractionCreate(interaction) {
  if (interaction.isButton()) {
    await extras.handleButton(interaction).catch((err) => console.error('[button]', err.message));
    return;
  }
  if (interaction.isModalSubmit()) {
    await extras.handleModal(interaction).catch((err) => console.error('[modal]', err.message));
    return;
  }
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

    if (commandName === 'status') {
      await interaction.deferReply({ ephemeral: true });
      try {
        const embed = await extras.getStatusEmbed(interaction.guild);
        return interaction.editReply({ embeds: [embed] });
      } catch (err) {
        return interaction.editReply({ content: `⚠️ Could not load live status: ${err.message}` });
      }
    }

    if (commandName === 'ai') {
      const prompt = interaction.options.getString('prompt', true).trim();
      const isPrivate = Boolean(interaction.options.getBoolean('private'));
      if (!AI_CHAT_ENABLED) {
        return interaction.reply({
          content: '🤖 AI abhi configure nahi hai. Host ke Environment vars me `NVIDIA_API_KEY` add karo, phir try karo.',
          ephemeral: true,
        });
      }
      await interaction.deferReply({ ephemeral: isPrivate });
      try {
        const answer = await aiChat({
          messages: buildChatMessages({
            history: [],
            userName: interaction.user.username,
            content: prompt,
            supportMode: false,
          }),
          maxTokens: 900,
          timeoutMs: 40000,
        });
        const chunks = splitMessage(answer, 3900);
        await interaction.editReply({
          embeds: [
            new EmbedBuilder()
              .setColor(0x8b5cf6)
              .setAuthor({ name: 'MineBots AI', iconURL: client.user.displayAvatarURL() })
              .setDescription(chunks[0] || 'No answer.')
              .setFooter({ text: 'Powered by NVIDIA • MineBots AI' }),
          ],
        });
        for (const chunk of chunks.slice(1, 3)) {
          await interaction.followUp({ content: chunk, ephemeral: isPrivate });
        }
      } catch (err) {
        console.error('[AI] /ai error:', err.message);
        await interaction.editReply({
          content: '⚠️ AI abhi unavailable hai. Thodi der baad try karo ya ticket open karo.',
        });
      }
      return;
    }

    if (commandName === 'ticket-panel' || commandName === 'close' || commandName === 'giveaway') {
      await extras.handleSlash(interaction, { isAdmin: isSaaSAdmin(interaction) });
      return;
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

    if (commandName === 'mb-ai') {
      await interaction.deferReply({ ephemeral: true });
      if (!AI_CHAT_ENABLED) {
        return interaction.editReply({
          content: '🤖 AI configure nahi hai. Environment vars me `NVIDIA_API_KEY` add karo.',
        });
      }
      const question = interaction.options.getString('question', true).trim();
      try {
        const [overview, couponsData] = await Promise.all([
          apiRequest('/api/admin/overview'),
          apiRequest('/api/admin/coupons').catch(() => ({ coupons: [] })),
        ]);
        const snapshot = buildAdminSnapshot(overview, couponsData);
        const answer = await aiChat({
          messages: buildAdminMessages(question, snapshot),
          temperature: 0.25,
          maxTokens: 1000,
          timeoutMs: 40000,
        });
        return interaction.editReply({
          embeds: [
            new EmbedBuilder()
              .setColor(0x8b5cf6)
              .setTitle('🤖 MineBots SaaS AI')
              .setDescription(answer.slice(0, 4000))
              .setFooter({ text: 'Read-only AI summary • Powered by NVIDIA' })
              .setTimestamp(),
          ],
        });
      } catch (err) {
        console.error('[AI] /mb-ai error:', err.message);
        return interaction.editReply({
          content: '⚠️ AI summary generate nahi ho paayi. Thodi der baad try karo.',
        });
      }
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
}

async function onMessageCreate(message) {
  try {
    if (!AI_ENABLED || !messageFeaturesEnabled) return;
    if (!message.guild || message.guild.id !== GUILD_ID) return;
    if (message.author?.bot || message.system) return;
    if (!message.content || !message.content.trim()) return;
    const textChannelTypes = [ChannelType.GuildText, ChannelType.PublicThread, ChannelType.PrivateThread];
    if (!textChannelTypes.includes(message.channel.type)) return;

    const member = message.member || (await message.guild.members.fetch(message.author.id).catch(() => null));

    // Owner agent: natural-language server actions from rocksky1 ("delete this", "send ...", etc.)
    try {
      const handledByOwnerAgent = await extras.runOwnerAgent(message, member);
      if (handledByOwnerAgent) return;
    } catch (err) {
      console.warn('[owner agent] error:', err.message);
    }

    // AI moderation runs in the background for non-staff members in public channels.
    queueModeration(message, member);

    if (!AI_CHAT_ENABLED) return;

    const botId = client.user.id;
    const mentioned = Boolean(message.mentions?.users?.has(botId)) || new RegExp(`<@!?${botId}>`).test(message.content);
    let repliedToBot = false;
    if (!mentioned && message.reference?.messageId) {
      const ref =
        message.channel.messages.cache.get(message.reference.messageId) ||
        (await message.fetchReference().catch(() => null));
      repliedToBot = Boolean(ref && ref.author && ref.author.id === botId);
    }

    const perms = member && message.channel.permissionsFor ? message.channel.permissionsFor(member) : null;
    const isMod = Boolean(
      perms?.has(PermissionFlagsBits.ManageMessages) ||
        perms?.has(PermissionFlagsBits.ModerateMembers) ||
        perms?.has(PermissionFlagsBits.Administrator) ||
        member?.permissions?.has(PermissionFlagsBits.Administrator)
    );

    const keywordHit = containsAIKeyword(message.content);
    const keywordOnly = keywordHit && !mentioned && !repliedToBot;
    const supportChannel = isSupportChannel(message.channel);
    const explicit = mentioned || repliedToBot || keywordHit;
    const autoSupport = supportChannel && !isMod && !explicit;
    if (!explicit && !autoSupport) return;
    // Keyword-only triggers: ignore staff members and staff-only channels.
    if (keywordOnly && (isMod || isStaffChannel(message.channel))) return;
    if (autoSupport && message.content.trim().length < 2) return;

    const mem = getChannelMemory(message.channelId);
    if ((autoSupport || keywordOnly) && Date.now() - mem.lastAutoReplyAt < AI_COOLDOWN_MS) return;
    if (mem.busy) return;
    mem.busy = true;

    try {
      let prompt = cleanUserPrompt(message.content, botId, message.mentions);
      if (!prompt) {
        prompt = 'Hello! Introduce yourself briefly and ask how you can help with MineBots.';
      }
      const displayName =
        member?.displayName || message.author.globalName || message.author.username || 'User';
      const messages = buildChatMessages({
        history: historyFor(mem),
        userName: displayName,
        content: prompt,
        supportMode: supportChannel,
      });

      if (message.channel.sendTyping) await message.channel.sendTyping().catch(() => {});
      const answer = await aiChat({ messages, maxTokens: 800, temperature: 0.65 });
      remember(mem, 'user', `${displayName}: ${prompt}`);
      remember(mem, 'assistant', answer);

      const chunks = splitMessage(answer, 1900).slice(0, 4);
      if (chunks.length) {
        await message.reply({
          content: chunks[0],
          allowedMentions: { parse: [], repliedUser: true },
        });
        for (const chunk of chunks.slice(1)) {
          await message.channel.send({ content: chunk, allowedMentions: { parse: [] } });
        }
      }
    } catch (err) {
      const trigger = autoSupport ? 'support' : keywordOnly ? 'keyword' : 'mention';
      console.warn(`[AI chat] ${trigger} reply failed:`, err.message);
      if (explicit) {
        await message
          .reply({
            content: '⚠️ AI is unavailable right now. Please try again in a moment or open a ticket.',
            allowedMentions: { parse: [], repliedUser: true },
          })
          .catch(() => {});
      }
    } finally {
      mem.busy = false;
      if (autoSupport || keywordOnly) mem.lastAutoReplyAt = Date.now();
    }
  } catch (err) {
    console.warn('[AI chat] message handler error:', err.message);
  }
}

function wireClient(c) {
  c.once('clientReady', onClientReady);
  c.on('interactionCreate', onInteractionCreate);
  c.on('messageCreate', onMessageCreate);
}

async function startBot() {
  client = new Client({ intents: MESSAGE_INTENTS });
  wireClient(client);
  messageFeaturesEnabled = ENABLE_MESSAGE_CONTENT;
  try {
    await client.login(DISCORD_TOKEN);
  } catch (err) {
    const disallowed = /disallowed intents/i.test(err.message || '');
    if (ENABLE_MESSAGE_CONTENT && disallowed) {
      console.warn('⚠️ Message Content Intent is disabled in the Discord Developer Portal.');
      console.warn(
        '   AI mention/reply chat, AI moderation and ticket auto-support are OFF until you enable it:'
      );
      console.warn(
        '   Developer Portal → your app → Bot → Privileged Gateway Intents → Message Content Intent (ON), then redeploy.'
      );
      console.warn('   Slash commands (/ai, /mb-*, /plans, /ping, moderation) still work.');
      try {
        client.destroy();
      } catch {}
      messageFeaturesEnabled = false;
      client = new Client({ intents: BASE_INTENTS });
      wireClient(client);
      try {
        await client.login(DISCORD_TOKEN);
      } catch (err2) {
        console.error('Discord login failed:', err2.message);
        process.exit(1);
      }
    } else {
      console.error('Discord login failed:', err.message);
      process.exit(1);
    }
  }
}

startBot();
