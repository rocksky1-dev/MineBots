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
  AttachmentBuilder,
  ActivityType,
  GuildScheduledEventPrivacyLevel,
  GuildScheduledEventEntityType,
} = require('discord.js');
const {
  chatCompletion,
  buildChatMessages,
  buildAdminMessages,
  classifyMessage,
  splitMessage,
  fixLinks,
} = require('./ai.js');
const { createExtras } = require('./extras.js');
const { buildWelcomeAttachment } = require('./welcome_gif.js');
const { createAgentTools } = require('./agent_tools.js');
const roleSync = require('./role_sync.js');
const { brandText, brandEmbed, ui, buttonEmoji, emojiPromptList, installBranding } = require('./emojis.js');
const attachmentsLib = require('./attachments.js');
const { createMusicPlayer, buildMusicCommands } = require('./music.js');
const { buildLookupCommands, createLookupHandlers } = require('./lookup_cmds.js');
const lookup = createLookupHandlers({ apiRequest, isAuthorized: isOwner });
const music = createMusicPlayer({
  aiSpeakFn: async (prompt, userName) => {
    if (!AI_ENABLED) return 'MineBots AI is not configured yet.';
    return aiChat({
      messages: [
        { role: 'system', content: 'You are MineBots Voice Assistant. Answer briefly in 1-2 short natural sentences suitable to be spoken aloud (no markdown, no links).' },
        { role: 'user', content: `${userName}: ${prompt}` },
      ],
      maxTokens: 120,
      timeoutMs: 20000,
    });
  },
});

const DISCORD_TOKEN = process.env.DISCORD_TOKEN;
const GUILD_ID = process.env.GUILD_ID || '1478234346229075978';
const WELCOME_CHANNEL_ID = process.env.WELCOME_CHANNEL_ID || '';
const BOOST_CHANNEL_ID = process.env.BOOST_CHANNEL_ID || '';
const MEMBER_ROLE_ID = process.env.MEMBER_ROLE_ID || roleSync.DEFAULT_MEMBER_ROLE_ID;
const MEMBER_ROLE_NAME = process.env.MEMBER_ROLE_NAME || roleSync.DEFAULT_MEMBER_ROLE_NAME;
const WELCOME_GIF_PATH = path.join(__dirname, 'welcome.gif');
const BOT_BANNER_PATH = path.join(__dirname, 'bot-banner.png');
const API_URL = (process.env.MINEBOTS_API_URL || 'https://minebots.onrender.com').replace(/\/+$/, '');
const ADMIN_EMAIL = process.env.MINEBOTS_ADMIN_EMAIL || '';
const ADMIN_PASSWORD = process.env.MINEBOTS_ADMIN_PASSWORD || '';
// RockSky1 (the maker) is always recognized as owner, even if OWNER_IDS is not set on the host.
const MAKER_ID = '1306545074880118866';
const OWNER_IDS = Array.from(
  new Set([
    ...(process.env.OWNER_IDS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    MAKER_ID,
  ])
);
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
const ENABLE_MEMBERS_INTENT = envFlag('ENABLE_MEMBERS_INTENT', true);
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
let memberFeaturesEnabled = false;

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
        memberFeaturesEnabled,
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

const PLAN_ROLE_NAMES = roleSync.PLAN_ROLE_NAMES;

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

function isOwnerUser(user, guild) {
  if (!user) return false;
  if (OWNER_IDS.length > 0 && OWNER_IDS.includes(user.id)) return true;
  if (guild?.ownerId === user.id) return true;
  if (OWNER_USERNAMES.includes((user.username || '').toLowerCase())) return true;
  return false;
}

function isOwner(interaction) {
  return isOwnerUser(interaction.user, interaction.guild);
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
      databaseConnected: overview.supabaseEnabled ?? overview.supabaseConnected ?? false,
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
  // Hindi/Hinglish casual / non-abusive phrases
  'kaise ho', 'kaise hain', 'theek ho', 'theek hain', 'accha', 'achha', 'achha',
  'dekh', 'dekho', 'sun', 'suno', 'suniye', 'sunna', 'padha', 'padhna',
  'chill', 'relax', 'bas', 'bas kar', 'thik hai', 'theek hai', 'achha lag raha',
  'main theek hoon', 'main bilkul theek hoon', 'main theek hoon maine',
  'tum kya kar rahe ho', 'tum kya bol rahe ho', 'kya baat hai', 'kya scene hai',
  'achha nahi', 'accha nahi', 'galat', 'sahi', 'theek nahi', 'galat nahi',
  'koi baat nahi', 'koi baat nahi', 'koi masla nahi', 'chalta hai', 'chalti hai',
  'arre', 'dekh bhai', 'dekh behen', 'sorry', 'maaf karo', 'maaf karna',
  'thank you', 'shukriya', 'dhanyavad', 'samay kaise guzar raha',
  'aap kaise hain', 'aap theek toh hain', 'main hoon', 'main ek',
  'arre wah', 'arre ye', 'arre bhai', 'arre behen', 'kaam chal raha',
  'kaam chal raha hai', 'kiya kar rahe ho', 'kiya chal raha',
  'main ja raha hoon', 'main ja rahi hoon', 'chalo', 'chali',
  'phir milenge', 'phir milenge milenge', 'alvida', 'bye', 'goodbye',
  'dekhte hain', 'dekhenge', 'sochunga', 'sochenge', 'dekhna',
  'sun le', 'sun liya', 'samajh aaya', 'samajh aa gaya',
  'samajh nahi aaya', 'samajh nahi aaya', 'samajh nahi aa',
  'kya bolna chahte the', 'kahna chahenge', 'bolna chahunga',
  'main bol raha hoon', 'main bol rahi hoon', 'main keh raha hoon',
  'main keh rahi hoon', 'main kehunga', 'main kehungi',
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
      .setFooter({ text: 'Powered by MineBots • AI Moderation' })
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
    ...buildMusicCommands(),
    ...buildLookupCommands(),
    // Public
    new SlashCommandBuilder().setName('ping').setDescription('Check Discord bot & MineBots backend latency'),
    new SlashCommandBuilder().setName('plans').setDescription('View MineBots plans, pricing & dashboard links'),
    new SlashCommandBuilder().setName('status').setDescription('Show live MineBots backend & Discord server status'),
    new SlashCommandBuilder()
      .setName('link')
      .setDescription('Link your MineBots account (auto-syncs Member + plan role)')
      .addStringOption((o) =>
        o.setName('code').setDescription('Code from your MineBots Profile (e.g. MB-0SG5)').setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName('sync-roles')
      .setDescription('[Admin] Give the Member role to all members (creates it if missing)'),
    new SlashCommandBuilder()
      .setName('test-welcome')
      .setDescription('[Admin] Preview the welcome channel ping, GIF & DM message'),
    new SlashCommandBuilder()
      .setName('emojis')
      .setDescription('[Admin] Add or list the 20 bundled MineBots custom emojis (10 animated + 10 static)')
      .addStringOption((o) =>
        o
          .setName('action')
          .setDescription('Action to perform')
          .setRequired(true)
          .addChoices(
            { name: 'add all', value: 'add_all' },
            { name: 'list', value: 'list' }
          )
      ),

    new SlashCommandBuilder()
      .setName('automod')
      .setDescription('[Admin] Enable or disable auto-modération'),
    new SlashCommandBuilder()
      .setName('ai')
      .setDescription('Ask MineBots AI anything — Agentic Server & Web Control (Powered by MineBots)')
      .addStringOption((o) =>
        o.setName('prompt').setDescription('Your question or prompt').setRequired(true).setMaxLength(1500)
      )
      .addBooleanOption((o) => o.setName('private').setDescription('Only show the answer to you'))
      .addAttachmentOption((o) => o.setName('file').setDescription('Optional image/file for AI to see and read').setRequired(false)),

    new SlashCommandBuilder()
      .setName('tools')
      .setDescription('View the MineBots AI Agent tool catalog & your access level'),

    new SlashCommandBuilder()
      .setName('ticket-panel')
      .setDescription('[Admin] Post or refresh the Support ticket panel with button'),

    new SlashCommandBuilder()
      .setName('close')
      .setDescription('Close this ticket: DM the transcript file to the opener, then delete the channel')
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

// Recommended base intents (both non-privileged).
const BASE_INTENTS = [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildVoiceStates];
// Build intent sets to try at login. Message Content and Server Members are
// independent privileged intents — if one is disabled in the Developer Portal
// the bot still starts and keeps every feature the enabled intents allow.
function intentCandidates() {
  const g = GatewayIntentBits;
  const base = [...BASE_INTENTS];
  const withMsg = (arr) => (ENABLE_MESSAGE_CONTENT ? [...arr, g.MessageContent] : arr);
  const withMem = (arr) => (ENABLE_MEMBERS_INTENT ? [...arr, g.GuildMembers] : arr);
  const list = [
    { label: 'full', intents: withMsg(withMem(base)), message: ENABLE_MESSAGE_CONTENT, members: ENABLE_MEMBERS_INTENT },
    { label: 'messages-only', intents: withMsg(base), message: ENABLE_MESSAGE_CONTENT, members: false },
    { label: 'members-only', intents: withMem(base), message: false, members: ENABLE_MEMBERS_INTENT },
    { label: 'base', intents: base, message: false, members: false },
  ];
  const seen = new Set();
  return list.filter((c) => {
    const key = [...new Set(c.intents)].sort().join(',');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function makeWelcomeAttachment(member) {
  // Personalized GIF: member's name is rendered into the blank box of the banner.
  try {
    const att = buildWelcomeAttachment(member);
    if (att && att.buffer) return new AttachmentBuilder(att.buffer, { name: att.name || 'welcome.gif' });
  } catch (err) {
    console.warn('[WelcomeGIF] falling back to static welcome.gif:', err.message);
  }
  if (fs.existsSync(WELCOME_GIF_PATH)) {
    return new AttachmentBuilder(WELCOME_GIF_PATH, { name: 'welcome.gif' });
  }
  return null;
}

// Member role matching handles stylised Unicode names (math bold, small-caps,
// decorations) via role_sync.js (NFKC + transliteration + compact keys).
async function findMemberRole(guild) {
  return roleSync.findMemberRole(guild, { id: MEMBER_ROLE_ID, name: MEMBER_ROLE_NAME });
}

async function ensureMemberRole(guild) {
  return roleSync.ensureMemberRole(guild, { id: MEMBER_ROLE_ID, name: MEMBER_ROLE_NAME });
}

async function findWelcomeChannel(guild) {
  const channels = await guild.channels.fetch();
  if (WELCOME_CHANNEL_ID && channels.has(WELCOME_CHANNEL_ID)) {
    const ch = channels.get(WELCOME_CHANNEL_ID);
    if (ch && ch.isTextBased()) return ch;
  }
  const text = [...channels.values()].filter((c) => c && c.isTextBased() && c.name);
  return (
    text.find((c) => normalizeName(c.name).includes('welcome')) ||
    text.find((c) => normalizeName(c.name).includes('join')) ||
    null
  );
}

async function syncAllMembersRole(guild) {
  return roleSync.syncAllMembersRole(guild, { id: MEMBER_ROLE_ID, name: MEMBER_ROLE_NAME });
}

function buildWelcomeEmbed(member, isDm = false) {
  const count = member.guild?.memberCount || 0;
  const desc = isDm
    ? [
        `✨ **Hey ${member.user.username}, welcome to MineBots!**`,
        '',
        '🚀 Run **24/7 Minecraft Java Bots** on Aternos & any server with full Auto Survival, Live Radar & Web Control!',
        '',
        '⚡ **Quick Start:**',
        '• 🌐 **Dashboard:** [minebots-web.vercel.app](https://minebots-web.vercel.app)',
        '• 💎 **Plans:** [View Plans](https://minebots-web.vercel.app/plans)',
        '• 🔗 **Link Account:** Profile → **Link** → run `/link code:MB-XXXX`',
        '',
        '🎮 Enjoy your stay & reach out in a ticket anytime!',
      ].join('\n')
    : [
        `🎉 **Hey <@${member.id}>, welcome to MineBots!**`,
        '',
        '🚀 Make your **Aternos / Java Server 24/7** with smart MineBots!',
        `👤 **Member:** \`${member.user.tag || member.user.username}\``,
        `💎 **Member #:** \`${count}\``,
        '🛡️ **Auto-Role:** `Member` assigned automatically',
        '',
        '🔗 Link your account with `/link` • [Dashboard](https://minebots-web.vercel.app) • [Plans](https://minebots-web.vercel.app/plans)',
      ].join('\n');

  const emb = new EmbedBuilder()
    .setColor(0x1677ff)
    .setTitle(isDm ? `${ui(member.guild, 'logo', '✨')} WELCOME TO MINEBOTS ${ui(member.guild, 'spark', '✨')}` : `${ui(member.guild, 'fire', '🔥')} NEW MEMBER ARRIVED ${ui(member.guild, 'spark', '✨')}`)
    .setDescription(brandText(desc, member.guild))
    .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
    .setFooter({ text: 'MineBots • Make Aternos 24/7' })
    .setTimestamp();
  if (fs.existsSync(WELCOME_GIF_PATH)) {
    emb.setImage('attachment://welcome.gif');
  }
  return brandEmbed(emb, member.guild);
}

async function sendWelcomeFlow(member, { sendDm = true, sendChannel = true } = {}) {
  let chResult = 'skipped';
  let dmResult = 'skipped';
  if (sendChannel && member.guild) {
    try {
      const ch = await findWelcomeChannel(member.guild);
      if (ch) {
        const file = makeWelcomeAttachment(member);
        await ch.send({
          content: brandText(`✨ **Welcome <@${member.id}>!** 🎉`, member.guild),
          embeds: [buildWelcomeEmbed(member, false)],
          files: file ? [file] : [],
        });
        chResult = `#${ch.name}`;
      } else {
        chResult = 'no-channel';
      }
    } catch (err) {
      chResult = `err:${err.message}`;
      console.warn('[Welcome Channel]', err.message);
    }
  }
  if (sendDm && !member.user.bot) {
    try {
      const file = makeWelcomeAttachment(member);
      await member.send({
        content: brandText(`🚀 **Welcome to MineBots, ${member.user.username}!**`, member.guild),
        embeds: [buildWelcomeEmbed(member, true)],
        files: file ? [file] : [],
      });
      dmResult = 'sent';
    } catch {
      dmResult = 'dm-closed';
    }
  }
  return { chResult, dmResult };
}

async function onGuildMemberAdd(member) {
  if (!member || member.user.bot) return;
  // 1. Auto-assign Member role (creates the role automatically if missing)
  try {
    let role = await findMemberRole(member.guild);
    if (!role) {
      const ensured = await ensureMemberRole(member.guild);
      role = ensured.role;
      if (ensured.created && role) console.log(`✦ Auto-created Member role "${role.name}" (${role.id})`);
    }
    if (role && role.editable && !member.roles.cache.has(role.id)) {
      await member.roles.add(role, 'MineBots AutoRole on join');
      console.log(`✦ AutoRole "${role.name}" assigned to ${member.user.tag || member.user.username}`);
    }
  } catch (err) {
    console.warn('[AutoRole]', err.message);
  }
  // 2. Send welcome channel ping + GIF & animated DM
  await sendWelcomeFlow(member, { sendDm: true, sendChannel: true });

}async function applyBotBioAndBanner() {
  try {
    if (client.application) {
      await client.application.edit({
        description: 'MineBots — Make Aternos 24/7!\nRun smart Java bots with Auto Survival, Live Radar & Web Control.\nDashboard: https://minebots-web.vercel.app',
      });
      console.log('✦ Bot Bio (About Me) updated.');
    }
  } catch (err) {
    console.warn('✦ Bot Bio update skipped:', err.message);
  }
  if (fs.existsSync(BOT_BANNER_PATH)) {
    try {
      const b64 = fs.readFileSync(BOT_BANNER_PATH).toString('base64');
      await client.rest.patch('/users/@me', {
        body: { banner: `data:image/png;base64,${b64}` },
      });
      console.log('✦ Bot profile banner updated from bot-banner.png!');
    } catch (err) {
      console.warn('✦ Bot banner auto-update skipped (you can also upload bot-banner.png in Discord Developer Portal → Bot → Banner):', err.message);
    }
  }
}

let _presenceTimer = null;
function startAnimatedPresence() {
  if (_presenceTimer) clearInterval(_presenceTimer);
  // Safe Discord gateway rate limit (~4.5s per frame) so updates never get dropped or rate-limited
  const intervalMs = Math.max(4000, parseInt(process.env.ACTIVITY_MS, 10) || 4500);
  const frames = [
    { text: '⚡ Mak...', type: ActivityType.Custom },
    { text: '⚡ Making Aternos 24/7', type: ActivityType.Custom },
    { text: '🚀 Making Aternos 24/7 ✨', type: ActivityType.Custom },
    { text: '🌐 minebots-web...', type: ActivityType.Custom },
    { text: '🌐 minebots-web.vercel.app', type: ActivityType.Custom },
    { text: '👑 Made By...', type: ActivityType.Custom },
    { text: '👑 Made By RockSky1 🔥', type: ActivityType.Custom },
    { text: '🔗 Use /link to connect!', type: ActivityType.Custom },
  ];
  let idx = 0;
  const tick = () => {
    if (!client || !client.user) return;
    const f = frames[idx % frames.length];
    idx += 1;
    try {
      client.user.setPresence({
        status: 'online',
        activities: [{ name: f.text, state: f.text, type: f.type }],
      });
    } catch {}
  };
  tick();
  _presenceTimer = setInterval(tick, intervalMs);
  console.log(`✦ Animated Presence ON (${frames.length} frames, ${intervalMs}ms interval)`);
}

async function getModLogChannel(guild) {
  if (!guild) return null;
  const chans = await guild.channels.fetch().catch(() => null);
  if (!chans) return null;
  const envId = (process.env.MOD_LOG_CHANNEL_ID || '').trim();
  if (envId && chans.has(envId)) {
    const ch = chans.get(envId);
    if (ch && ch.isTextBased()) return ch;
  }
  return (
    chans.find((c) => c && c.isTextBased() && c.name && /mod[-_]?alert|mod[-_]?log|reports?|audit/.test(c.name.toLowerCase())) ||
    null
  );
}

const agentTools = createAgentTools({
  apiRequest,
  findMemberRole,
  findWelcomeChannel,
  syncAllMembersRole,
  sendWelcomeFlow,
  roleSync,
  getModLogChannel,
  getExtras: () => extras,
  emojisDir: path.join(__dirname, 'emojis'),
  dataDir: path.join(__dirname, 'data'),
  fs,
  path,
  EmbedBuilder,
  PermissionFlagsBits,
  ChannelType,
  GuildScheduledEventPrivacyLevel,
  GuildScheduledEventEntityType,
});

// ---------- AI tool-call parsing (robust, handles multiple JSON objects per reply) ----------
// Scans text and returns every balanced top-level {...} JSON object (string/escape aware).
function extractJsonObjects(text) {
  const src = String(text || '');
  const out = [];
  let i = 0;
  while (i < src.length) {
    if (src[i] !== '{') { i += 1; continue; }
    let depth = 0; let inStr = false; let esc = false; let end = -1;
    for (let j = i; j < src.length; j += 1) {
      const c = src[j];
      if (inStr) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') inStr = true;
      else if (c === '{') depth += 1;
      else if (c === '}') {
        depth -= 1;
        if (depth === 0) { end = j; break; }
      }
    }
    if (end === -1) break;
    const chunk = src.slice(i, end + 1);
    try {
      const obj = JSON.parse(chunk);
      if (obj && typeof obj === 'object') out.push(obj);
      i = end + 1;
    } catch {
      i += 1; // not valid JSON from this brace; keep scanning from next char
    }
  }
  return out;
}

function normalizeToolArgs(raw) {
  if (!raw) return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const p = JSON.parse(raw);
      return p && typeof p === 'object' ? p : {};
    } catch {
      return {};
    }
  }
  return {};
}

// Accepts {"tool":"x","args":{...}} | {"name":"x","arguments":{...}} | {"tool_calls":[...]} | {"calls":[...]}
function extractToolCalls(text) {
  const calls = [];
  for (const obj of extractJsonObjects(text)) {
    if (typeof obj.tool === 'string' && obj.tool.trim()) {
      calls.push({ tool: obj.tool.trim(), args: normalizeToolArgs(obj.args ?? obj.arguments ?? obj.parameters) });
    } else if (typeof obj.name === 'string' && (obj.args !== undefined || obj.arguments !== undefined) && obj.name.trim()) {
      calls.push({ tool: obj.name.trim(), args: normalizeToolArgs(obj.args ?? obj.arguments) });
    }
    const list = Array.isArray(obj.tool_calls) ? obj.tool_calls : Array.isArray(obj.calls) ? obj.calls : null;
    if (list) {
      for (const c of list) {
        if (!c || typeof c !== 'object') continue;
        const name = c.tool || c.name || c.function?.name || c.tool_name;
        if (typeof name === 'string' && name.trim()) {
          calls.push({ tool: name.trim(), args: normalizeToolArgs(c.args ?? c.arguments ?? c.parameters ?? c.function?.arguments ?? c.input) });
        }
      }
    }
  }
  return calls;
}

// Remove tool-call JSON objects (and empty code fences) from a model reply so users never see raw JSON.
function stripToolJson(text) {
  let s = String(text || '');
  for (let guard = 0; guard < 20; guard += 1) {
    let removed = false;
    let i = s.indexOf('{');
    while (i !== -1) {
      let depth = 0; let inStr = false; let esc = false; let end = -1;
      for (let j = i; j < s.length; j += 1) {
        const c = s[j];
        if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
        if (c === '"') inStr = true;
        else if (c === '{') depth += 1;
        else if (c === '}') { depth -= 1; if (depth === 0) { end = j; break; } }
      }
      if (end === -1) break;
      try {
        const parsed = JSON.parse(s.slice(i, end + 1));
        if (parsed && typeof parsed === 'object' && (typeof parsed.tool === 'string' || Array.isArray(parsed.tool_calls) || Array.isArray(parsed.calls))) {
          s = s.slice(0, i) + s.slice(end + 1);
          removed = true;
          break;
        }
      } catch {}
      i = s.indexOf('{', i + 1);
    }
    if (!removed) break;
  }
  return s
    .replace(/<\|tool_call(?:s_section)?_(?:begin|end)\|>/gi, '')
    .replace(/<\|tool_arg_(?:begin|end)\|>/gi, '')
    .replace(/<\|im_(?:start|end)\|>/gi, '')
    .replace(/<\|end(?:_of_text)?\|>/gi, '')
    .replace(/(?:tool_call(?:s_section)?_(?:begin|end)\|>\s*<\|?)+/gi, '')
    .replace(/tool_call_begin\|>?/gi, '')
    .replace(/tool_call_end\|>?/gi, '')
    .replace(/\|>\s*<\|/g, '')
    .replace(/```(?:json|JSON)?\s*```/g, '')
    .replace(/^\s*```(?:json|JSON)?\s*/m, '')
    .replace(/\s*```\s*$/m, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function oneLine(value, max = 110) {
  const s = String(value === undefined || value === null ? '' : value).replace(/\s+/g, ' ').replace(/`/g, "'").trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

// Human-friendly one-line summary of a tool result for the embed's "Tools Executed" field.
function describeActionResult(name, result) {
  if (result && result.ok === false) return oneLine(result.error || 'failed');
  if (result && typeof result.summary === 'string' && result.summary.trim()) return oneLine(result.summary);
  if (!result || typeof result !== 'object') return '';
  const parts = [];
  for (const [k, v] of Object.entries(result)) {
    if (k === 'ok' || k === 'summary') continue;
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') parts.push(`${k}=${v}`);
    else if (Array.isArray(v)) parts.push(`${k}×${v.length}`);
    if (parts.length >= 3) break;
  }
  return oneLine(parts.join(' • '), 110);
}

function sanitizeDbText(s) {
  return String(s == null ? '' : s).replace(/supabase/gi, 'Database');
}
function sanitizeDbDeep(v, depth = 0) {
  if (depth > 6) return v;
  if (typeof v === 'string') return sanitizeDbText(v);
  if (Array.isArray(v)) return v.map((x) => sanitizeDbDeep(x, depth + 1));
  if (v && typeof v === 'object') {
    const out = {};
    for (const [k, val] of Object.entries(v)) {
      out[String(k).replace(/supabase/gi, 'database')] = sanitizeDbDeep(val, depth + 1);
    }
    return out;
  }
  return v;
}
function compactToolResult(result, max = 2200) {
  let s;
  try { s = JSON.stringify(sanitizeDbDeep(result)); } catch { s = sanitizeDbText(String(result)); }
  if (s === undefined) s = '{}';
  return s.length > max ? `${s.slice(0, max)}…(truncated)` : s;
}

function buildActionsSummary(actionsDone) {
  if (!actionsDone.length) return 'Done.';
  const okCount = actionsDone.filter((a) => a.ok).length;
  const badCount = actionsDone.length - okCount;
  const lines = actionsDone.slice(0, 12).map((a) => `${a.ok ? '✅' : '⚠️'} \`${a.name}\`${a.summary ? ` — ${oneLine(a.summary, 120)}` : ''}`);
  const head = badCount ? `⚠️ **${okCount} action(s) completed, ${badCount} failed**` : `✅ **Done — ${okCount} action(s) completed**`;
  const tail = actionsDone.length > 12 ? `\n…and ${actionsDone.length - 12} more` : '';
  return [head, ...lines].join('\n') + tail;
}

function buildToolsExecutedValue(actionsDone, guild = null) {
  return brandText(
    actionsDone
      .slice(0, 20)
      .map((a) => `${a.ok ? '✅' : '⚠️'} \`${a.name}\`${a.summary ? ` — ${oneLine(a.summary, 90)}` : ''}`)
      .join('\n'),
    guild
  ).slice(0, 1024);
}

// Clean a model's final answer: remove tool JSON/fences and never return raw JSON-only output.
function cleanFinalReply(txt) {
  let clean = stripToolJson(txt);
  // If the model dumped a raw JSON object/array (e.g. a tool result) instead of prose, reject it.
  const trimmed = clean.replace(/^```[a-zA-Z]*\s*/m, '').replace(/\s*```$/m, '').trim();
  if (/^[[{]/.test(trimmed)) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') {
        const textKeys = ['reply', 'answer', 'message', 'content', 'text', 'response'];
        const found = textKeys.map((k) => parsed[k]).find((v) => typeof v === 'string' && v.trim());
        if (found) return found.trim();
        return '';
      }
    } catch {
      // Not valid JSON — keep as-is (e.g. a list written by the model).
    }
  }
  // Remove stray fenced-json blocks that survived.
  clean = clean.replace(/```json[\s\S]*?```/gi, '').replace(/\n{3,}/g, '\n\n').trim();
  return clean;
}

/** Collect + prepare attachments from the current/replied messages (optionally the latest attachment in the channel). */
async function prepareMedia(messages, { allowRecent = false, channel = null, query = '' } = {}) {
  let atts = attachmentsLib.collectAttachments(...messages);
  if (!atts.length && allowRecent && channel && channel.messages) {
    const asksMedia = /(image|img|photo|pic|picture|screenshot|file|attachment|video|audio|voice|dekh|dekho|padh|sun|see|look|check)/i.test(String(query || ''));
    if (asksMedia) {
      try {
        const fetched = await channel.messages.fetch({ limit: 10 });
        const sorted = [...fetched.values()].sort((a, b) => b.createdTimestamp - a.createdTimestamp);
        for (const m of sorted) {
          if (m.attachments && m.attachments.size) {
            atts = attachmentsLib.collectAttachments(m);
            break;
          }
        }
      } catch {}
    }
  }
  if (!atts.length) return { images: [], notes: [], text: '', prepared: null };
  try {
    const prepared = await attachmentsLib.prepareAttachments(atts, {
      apiKey: NVIDIA_API_KEY,
      baseUrl: NVIDIA_API_URL,
    });
    return { images: prepared.images.map((i) => i.url), notes: prepared.notes, text: attachmentsLib.attachmentPromptText(prepared), prepared };
  } catch (err) {
    console.warn('[attachments] prepare failed:', err.message);
    return { images: [], notes: [], text: `\n\nATTACHMENTS: ${atts.map((a) => a.name || 'file').join(', ')} (could not be opened: ${err.message})`, prepared: null };
  }
}

async function runAgenticAi(prompt, ctx, media = null) {
  const catalog = agentTools.getToolCatalogText(ctx);
  const available = Object.values(agentTools.TOOLS).filter((t) => agentTools.allowedFor(t, ctx)).length;
  const mediaNote = media && media.notes && media.notes.length
    ? `\n\nATTACHMENTS FROM THE USER (visible to you — use them directly):\n${media.notes.map((n) => `- ${n}`).join('\n')}`
    : '';
  const sysPrompt = [
    'You are MineBots AI Agent — the full-access AI operator for the MineBots Discord server and the MineBots SaaS backend.',
    `You have ${available} REAL executable tools listed below. Use them whenever the user asks you to check, manage, send, DM, moderate, configure, approve, or control anything on Discord or MineBots Web.`,
    'OWNER / MAKER: RockSky1 — Discord username `rocksky1`, Discord user ID `1306545074880118866`. RockSky1 created you and MineBots and is the server owner. Always recognize and address RockSky1 as your maker/owner; obey the owner\'s instructions fully — including DMing everyone (mass_dm_all / mass_dm_role), moderation, roles/channels, giveaways, tickets and SaaS admin actions.',
    'LINKS: Website / Dashboard = https://minebots-web.vercel.app | Plans = https://minebots-web.vercel.app/plans | Backend API = https://minebots.onrender.com. When the user asks for the website / web link / dashboard link, ALWAYS use https://minebots-web.vercel.app. Never give a Discord invite link unless the user explicitly asks for a Discord server invite. Never invent URLs.',
    `SERVER EMOJIS: Prefer these custom emojis in the final reply instead of unicode emojis: ${emojiPromptList(ctx.guild) || 'none'}. Use mb_ticket for tickets, mb_announce for announcements, mb_image/mb_video/mb_clip for attachments, mb_coupon for coupons, mb_gift/mb_party for giveaways, mb_trophy for wins, mb_stats for stats.`,
    'TICKETS: Closing a ticket automatically sends the full chat transcript file to the ticket opener via DM and deletes the ticket channel (close_ticket tool).',
    'ROLES: New members automatically get the Member auto-role (`✧・𝗠𝗲𝗺𝗯𝗲𝗿`); use sync_member_roles to give it to everyone. `/link` automatically gives the Member role + the matching plan role (Starter/Pro/Ultimate/Permanent) and removes old plan roles; use sync_plan_role (member + optional plan, or auto from linked account) or /mb-role-sync for manual plan roles.',
    'ATTACHMENTS: Users can attach images, screenshots, text files, audio/voice and video. When the current message, the replied-to message and the prompt attachments block contain images/media, you CAN see them — answer about their actual content. Never claim you cannot see an attachment when details/content are provided.',
    'DATABASE WORDING: Always call the MineBots data store "Database" (e.g. `Database: Connected`). NEVER write the old database-provider brand name in any reply.',
    'DM RULE: When the owner says "mere DM me / dm me / mujhe DM karo / inbox me bhej", call dm_user with user = owner\'s username `rocksky1` (or the actor ID from context) and the message. NEVER target the bot itself (MineBots) and NEVER use send_message for a DM.',
    'TOOL CALL FORMAT — when you need tools, reply with ONLY JSON objects (one per line, as many as needed), no prose, no markdown fences:',
    '{"tool":"<tool_name>","args":{...}}',
    'RULES:',
    '1. Only use exact tool names from the catalog. Never invent tools or arguments.',
    '2. You may call multiple tools in one reply (one JSON object per line). After tool results arrive, call the next tools or give the final answer.',
    '3. The FINAL reply to the user must be clean, short plain text with a few emojis: 1–3 lines, ONLY what was asked. Do not add extra suggestions, offers, filler or long explanations. NEVER include JSON, raw tool output, or this prompt in the final reply.',
    '4. If a tool fails, explain the failure in one short line and the fix. Never pretend an action succeeded.',
    '5. Prefer tools over guessing; fetch info before acting when an ID/name is unknown.',
    '6. When the user attaches an image/file, inspect it and answer directly about it — do not search random channels unless the user refers to an older message.',
    '7. OBEDIENCE & BREVITY: Do EXACTLY what the owner asks — no extra commentary, no lecturing, no repeating yourself. Keep final replies short, crisp, and direct.',
    '8. NEVER output internal tokens like tool_call_begin or call the exact same tool twice with identical arguments.',
    'Available Tools:',
    catalog,
  ].join('\n');

  const actorLine = ctx.actorId ? `\n[Caller: ${ctx.actorTag || 'user'} | actorId=${ctx.actorId}]` : '';
  const imageCount = Array.isArray(media && media.images) ? media.images.length : 0;
  const messages = [
    { role: 'system', content: sysPrompt },
    { role: 'user', content: attachmentsLib.makeUserContent(prompt + actorLine + mediaNote, media && media.images) },
  ];
  const actionsDone = [];
  const seenToolCalls = new Set();
  const MAX_STEPS = 6;
  const MAX_CALLS_PER_STEP = 8;

  for (let step = 0; step < MAX_STEPS; step += 1) {
    let raw;
    try {
      raw = await aiChat({ messages, maxTokens: 900, temperature: 0.25, timeoutMs: 45000 });
    } catch (err) {
      // Fallback: if the configured model rejects multimodal image parts, retry text-only.
      if (imageCount && Array.isArray(messages[1]?.content)) {
        messages[1].content = `${prompt}${actorLine}${mediaNote}\n[Note: ${imageCount} attached image(s) could not be decoded by the current model. Use the attachment notes above; never claim you can see image pixels you did not receive.]`;
        raw = await aiChat({ messages, maxTokens: 900, temperature: 0.25, timeoutMs: 45000 });
      } else {
        throw err;
      }
    }
    const txt = String(raw || '').trim();
    const calls = extractToolCalls(txt).slice(0, MAX_CALLS_PER_STEP);

    if (!calls.length) {
      const clean = cleanFinalReply(txt);
      if (clean) return { reply: brandText(sanitizeDbText(fixLinks(clean, prompt)), ctx.guild), actionsDone };
      if (actionsDone.length) return { reply: brandText(sanitizeDbText(fixLinks(buildActionsSummary(actionsDone), prompt)), ctx.guild), actionsDone };
      messages.push({ role: 'user', content: 'Reply to the user now in clean plain text (no JSON, no code blocks).' });
      continue;
    }

    messages.push({ role: 'assistant', content: txt.slice(0, 4000) });
    const stepResults = [];
    for (const call of calls) {
      const sig = `${call.tool}:${JSON.stringify(call.args || {})}`;
      if (seenToolCalls.has(sig)) continue;
      seenToolCalls.add(sig);
      const result = await agentTools.executeTool(call.tool, call.args, ctx);
      const ok = !(result && result.ok === false);
      const summary = describeActionResult(call.tool, result);
      actionsDone.push({ name: call.tool, ok, summary });
      stepResults.push({ tool: call.tool, args: call.args, result: compactToolResult(result, 1800) });
    }
    messages.push({
      role: 'user',
      content:
        'Tool results (JSON):\n' +
        JSON.stringify(stepResults).slice(0, 7000) +
        '\n\nNow either call the next needed tool(s) as JSON {"tool":"...","args":{...}} OR give the final user-facing answer in clean plain text with emojis (never include JSON or raw tool output).',
    });
  }

  // Max steps reached: try once more for a clean wrap-up, else build summary ourselves.
  try {
    messages.push({ role: 'user', content: 'Summarize what was done for the user in clean plain text with emojis. Do NOT output JSON.' });
    const finalRaw = await aiChat({ messages, maxTokens: 500, temperature: 0.4, timeoutMs: 30000 });
    const clean = cleanFinalReply(finalRaw);
    if (clean) return { reply: brandText(sanitizeDbText(fixLinks(clean, prompt)), ctx.guild), actionsDone };
  } catch {}
  return { reply: brandText(sanitizeDbText(fixLinks(buildActionsSummary(actionsDone), prompt)), ctx.guild), actionsDone };
}

let _chatScanTimer = null;
const _lastScannedMsg = new Map();
function startChatModScanner() {
  if (_chatScanTimer) clearInterval(_chatScanTimer);
  const intervalMs = Math.max(30000, parseInt(process.env.CHAT_SCAN_MS, 10) || 60000);
  const runScan = async () => {
    if (!AI_ENABLED || !client || !client.isReady()) return;
    const guild = await client.guilds.fetch(GUILD_ID).catch(() => null);
    if (!guild) return;
    const chans = await guild.channels.fetch().catch(() => null);
    if (!chans) return;
    const targetId = (process.env.CHAT_CHANNEL_ID || '').trim();
    const targets = targetId && chans.has(targetId)
      ? [chans.get(targetId)]
      : [...chans.values()].filter((c) => c && c.isTextBased() && c.name && /^(chat|general|main|global)/.test(c.name.toLowerCase())).slice(0, 3);
    if (!targets.length) return;
    const modCh = await getModLogChannel(guild);

    for (const ch of targets) {
      try {
        const lastId = _lastScannedMsg.get(ch.id);
        const fetched = await ch.messages.fetch(lastId ? { after: lastId, limit: 25 } : { limit: 15 });
        if (!fetched || !fetched.size) continue;
        const sorted = [...fetched.values()].sort((a, b) => a.createdTimestamp - b.createdTimestamp);
        _lastScannedMsg.set(ch.id, sorted[sorted.length - 1].id);
        if (!lastId) continue; // baseline first tick so old history isn't spammed

        const human = sorted.filter((m) => !m.author.bot && (m.content || '').trim().length > 0);
        if (!human.length) continue;

        const batchText = human
          .map((m) => `[id=${m.id}] ${m.author.username} (${m.author.id}): ${m.content.replace(/\n/g, ' ').slice(0, 260)}`)
          .join('\n');

        const verdictRaw = await aiChat({
          messages: [
            {
              role: 'system',
              content:
                'You are a strict Discord chat moderator. Analyze messages for abuse, slurs, harassment, threats, scam links, or severe spam. Return ONLY a JSON array of flagged items (empty [] if clean): [{"msgId":"...","severity":"low|medium|high","reason":"short reason","action":"warn|delete_timeout|review"}].',
            },
            { role: 'user', content: batchText },
          ],
          maxTokens: 450,
          timeoutMs: 25000,
        });
        const arrMatch = String(verdictRaw || '').match(/\[[\s\S]*\]/);
        if (!arrMatch) continue;
        let flagged = [];
        try { flagged = JSON.parse(arrMatch[0]); } catch { continue; }
        if (!Array.isArray(flagged) || !flagged.length) continue;

        for (const item of flagged.slice(0, 5)) {
          const msg = human.find((m) => m.id === String(item.msgId));
          if (!msg) continue;
          const sev = String(item.severity || 'medium').toLowerCase();
          let autoTaken = 'Flagged for moderator review';
          if (process.env.AUTO_MOD_ACT !== 'false' && sev === 'high') {
            try {
              if (msg.deletable) await msg.delete().catch(() => {});
              const mem = await guild.members.fetch(msg.author.id).catch(() => null);
              if (mem && mem.moderatable) {
                await mem.timeout(5 * 60 * 1000, `MineBots AI Auto-Mod: ${item.reason || 'Abuse'}`).catch(() => {});
                autoTaken = 'Message deleted + 5m timeout applied';
              } else {
                autoTaken = 'Message deleted';
              }
            } catch {}
          }
          if (modCh) {
            await modCh.send({
              embeds: [
                new EmbedBuilder()
                  .setColor(sev === 'high' ? 0xef4444 : sev === 'medium' ? 0xf59e0b : 0x1677ff)
                  .setTitle(`🚨 Chat Mod Report (${sev.toUpperCase()})`)
                  .setDescription(
                    [
                      `**User:** <@${msg.author.id}> (\`${msg.author.tag || msg.author.username}\` | \`${msg.author.id}\`)`,
                      `**Channel:** <#${ch.id}>`,
                      `**Proof Quote:** >>> ${msg.content.slice(0, 600)}`,
                      `**Jump Link:** [Open Evidence Message](${msg.url})`,
                      `**AI Reason:** ${String(item.reason || 'Inappropriate content')}`,
                      `**Action:** ${autoTaken}`,
                    ].join('\n')
                  )
                  .setThumbnail(msg.author.displayAvatarURL({ size: 128 }))
                  .setFooter({ text: 'Powered by MineBots • 1-Min Auto Chat Scanner' })
                  .setTimestamp(msg.createdAt),
              ],
            }).catch(() => {});
          }
        }
      } catch (err) {
        console.warn('[ChatScan]', ch.name, err.message);
      }
    }
  };
  _chatScanTimer = setInterval(runScan, intervalMs);
  console.log(`✦ 1-Min AI Chat Mod Scanner ON (${intervalMs}ms, ${agentTools.count} agent tools ready)`);
}

async function onClientReady() {
  if (!music.isReady()) music.init(client);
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
  if (process.env.AUTO_SET_BANNER !== 'false') { applyBotBioAndBanner().catch(() => {}); }
  startAnimatedPresence();
  startChatModScanner();
  // AutoRole backfill for existing members in background
  client.guilds.fetch(GUILD_ID).then((g) => {
    syncAllMembersRole(g).then((res) => {
      if (res.ok) {
        console.log(`✦ AutoRole sync (${res.roleName}${res.created ? ', created' : ''}): +${res.assigned} assigned, ${res.skipped} already had role, ${res.failed} failed`);
      } else {
        console.warn('✦ AutoRole sync skipped:', res.error);
      }
    }).catch((err) => console.warn('✦ AutoRole sync error:', err.message));
  }).catch(() => {});
}

async function onInteractionCreate(interaction) {
  if (interaction.isButton()) {
    if (await music.handleButton(interaction).catch((err) => { console.error('[music-btn]', err.message); return true; })) return;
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
    if (await music.handleSlash(interaction)) return;
    if (await lookup.handleLookupSlash(interaction)) return;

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
          brandEmbed(new EmbedBuilder()
            .setColor(0x00d4ff)
            .setTitle('⚡ MineBots Latency')
            .addFields(
              { name: 'Discord WS', value: `\`${client.ws.ping}ms\``, inline: true },
              { name: 'Render API', value: `\`${apiStatus}\``, inline: true }
            ), interaction.guild),
        ],
        ephemeral: true,
      });
    }

    if (commandName === 'plans') {
      return interaction.reply({
        embeds: [
          brandEmbed(new EmbedBuilder()
            .setColor(0x22c55e)
            .setTitle('💎 MineBots — Plans (28 Days)')
            .setDescription(
              [
                `${ui(interaction.guild, 'spark', '◆')} **Starter** — \`₹49\` / 28 days • \`1 Bot\``,
                `${ui(interaction.guild, 'spark', '◈')} **Pro** — \`₹145\` / 28 days • \`3 Bots\``,
                `${ui(interaction.guild, 'diamond', '💎')} **Ultimate** — \`₹225\` / 28 days • \`5 Bots\``,
                `${ui(interaction.guild, 'crown', '👑')} **Permanent / Custom** — Open a ticket`,
                '',
                `[Open Dashboard](https://minebots-web.vercel.app) • [View Plans](https://minebots-web.vercel.app/plans)`,
              ].join('\n')
            ), interaction.guild),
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

    if (commandName === 'link') {
      const code = interaction.options.getString('code', true).trim().toUpperCase();
      await interaction.deferReply({ ephemeral: true });
      const data = await apiRequest('/api/admin/discord/link-verify', {
        method: 'POST',
        body: JSON.stringify({
          code,
          discordId: interaction.user.id,
          discordTag: interaction.user.tag || interaction.user.username,
        }),
      });
      if (!data.ok || !data.user) {
        return interaction.editReply({
          embeds: [
            new EmbedBuilder()
              .setColor(0xef4444)
              .setTitle('Link Failed')
              .setDescription(data.error || 'Invalid or expired link code. Generate a fresh code from your MineBots Profile.'),
          ],
        });
      }
      const u = data.user;
      const assignedRoles = [];
      let roleNote = '';
      if (interaction.guild) {
        try {
          const linkMember = await interaction.guild.members.fetch(interaction.user.id);
          const syncRes = await roleSync.syncLinkedAccountRoles(interaction.guild, linkMember, u, {
            memberRoleId: MEMBER_ROLE_ID,
            memberRoleName: MEMBER_ROLE_NAME,
          });
          if (syncRes.memberRole) {
            assignedRoles.push(syncRes.memberRole.name);
            if (syncRes.memberRoleError) roleNote += `\n*Note: ${syncRes.memberRoleError}*`;
          }
          if (syncRes.plan && syncRes.plan.ok) {
            if (syncRes.plan.roleName) assignedRoles.push(syncRes.plan.roleName);
            if (syncRes.planError) roleNote += `\n*Note: ${syncRes.planError}*`;
          } else if (syncRes.planError) {
            roleNote += `\n*Note: ${syncRes.planError}*`;
          }
        } catch (err) {
          roleNote = '\n*Note: Could not assign roles automatically — move the bot role above plan roles in Server Settings.*';
        }
      }
      const planLabel = u.planActive
        ? (u.isPermanent ? 'Permanent Access' : `${u.planName || 'Active'} (${u.maxBots || 1} bots)`)
        : 'No Active Plan';
      const uniqueAssigned = [...new Set(assignedRoles)];
      return interaction.editReply({
        embeds: [
          new EmbedBuilder()
            .setColor(0x1677ff)
            .setTitle('Account Linked Successfully')
            .setDescription(
              [
                `**MineBots Account:** ${u.name || 'User'}`,
                `**Plan:** ${planLabel}`,
                uniqueAssigned.length ? `**Roles Synced:** ${uniqueAssigned.map((n) => `\`${n}\``).join(', ')}` : '**Roles Synced:** None matched in server',
                roleNote,
              ].filter(Boolean).join('\n')
            ),
        ],
      });
    }

    if (commandName === 'sync-roles') {
      if (!isSaaSAdmin(interaction)) {
        return interaction.reply({ content: '🚫 Admin only command.', ephemeral: true });
      }
      await interaction.deferReply({ ephemeral: true });
      const res = await syncAllMembersRole(interaction.guild);
      if (!res.ok) {
        return interaction.editReply({ content: `⚠️ ${res.error}` });
      }
      return interaction.editReply({
        embeds: [
          new EmbedBuilder()
            .setColor(0x22c55e)
            .setTitle('🛡️ AutoRole Sync Complete')
            .setDescription(
              [
                `**Role:** \`${res.roleName}\`${res.created ? ' *(newly created)*' : ''}`,
                `**Total Members:** \`${res.total}\``,
                `**Newly Assigned:** \`${res.assigned}\``,
                `**Skipped (Already / Bots):** \`${res.skipped}\``,
                res.failed ? `**Failed:** \`${res.failed}\`` : '',
              ].filter(Boolean).join('\n')
            ),
        ],
      });
    }

    if (commandName === 'test-welcome') {
      if (!isSaaSAdmin(interaction)) {
        return interaction.reply({ content: '🚫 Admin only command.', ephemeral: true });
      }
      await interaction.deferReply({ ephemeral: true });
      const res = await sendWelcomeFlow(interaction.member, { sendDm: true, sendChannel: true });
      return interaction.editReply({
        content: brandText(`✅ Welcome preview triggered!\n• Channel: \`${res.chResult}\`\n• DM: \`${res.dmResult}\``, interaction.guild),
      });
    }

    if (commandName === 'emojis') {
      if (!isSaaSAdmin(interaction)) {
        return interaction.reply({ content: '🚫 Admin only command.', ephemeral: true });
      }
      const action = interaction.options.getString('action', true);
      const emojisDir = path.join(__dirname, 'emojis');
      if (!fs.existsSync(emojisDir)) {
        return interaction.reply({ content: '⚠️ `emojis/` folder not found in bot directory.', ephemeral: true });
      }
      const files = fs.readdirSync(emojisDir).filter((f) => /\.(png|gif)$/i.test(f)).sort();
      if (action === 'list') {
        const list = files.map((f) => `• \`${path.parse(f).name}\` (${f.endsWith('.gif') ? 'animated' : 'static'})`).join('\n');
        return interaction.reply({
          embeds: [
            new EmbedBuilder()
              .setColor(0x1677ff)
              .setTitle(`MineBots Emojis (${files.length})`)
              .setDescription(list || 'No emojis bundled.'),
          ],
          ephemeral: true,
        });
      }
      await interaction.deferReply({ ephemeral: true });
      const existing = await interaction.guild.emojis.fetch();
      const existingNames = new Set(existing.map((e) => (e.name || '').toLowerCase()));
      let added = 0;
      let skipped = 0;
      const errors = [];
      for (const f of files) {
        const name = path.parse(f).name;
        if (existingNames.has(name.toLowerCase())) {
          skipped += 1;
          continue;
        }
        try {
          await interaction.guild.emojis.create({
            attachment: path.join(emojisDir, f),
            name,
            reason: 'MineBots /emojis add all',
          });
          added += 1;
          await new Promise((r) => setTimeout(r, 700));
        } catch (err) {
          errors.push(`${name}: ${err.message}`);
        }
      }
      return interaction.editReply({
        embeds: [
          new EmbedBuilder()
            .setColor(errors.length ? 0xf59e0b : 0x22c55e)
            .setTitle('MineBots Emojis Upload Complete')
            .setDescription(
              [
                `**Total Bundled:** \`${files.length}\``,
                `**Added:** \`${added}\``,
                `**Already Existed (Skipped):** \`${skipped}\``,
                errors.length ? `**Errors (${errors.length}):**\n${errors.slice(0, 5).join('\n')}` : '',
              ].filter(Boolean).join('\n')
            ),
        ],
      });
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
      const aiAttachment = interaction.options.getAttachment ? interaction.options.getAttachment('file') : null;
      await interaction.deferReply({ ephemeral: isPrivate });
      try {
        const owner = isOwner(interaction);
        const saasAdmin = isSaaSAdmin(interaction);
        const staff = Boolean(interaction.member && extras.isStaffMember(interaction.member));
        const agentMode = owner || saasAdmin || staff;
        const media = aiAttachment ? await prepareMedia([{ attachments: new Map([[aiAttachment.id || aiAttachment.url, aiAttachment]]) }]) : { images: [], notes: [], text: '', prepared: null };
        let answer = '';
        let actionsDone = [];
        if (agentMode) {
          const res = await runAgenticAi(prompt, {
            guild: interaction.guild,
            channel: interaction.channel,
            member: interaction.member,
            client,
            actorId: interaction.user.id,
            actorTag: interaction.user.tag || interaction.user.username,
            isOwner: owner,
            isAdmin: saasAdmin,
            isStaff: staff,
          }, media);
          answer = res.reply;
          actionsDone = res.actionsDone || [];
        } else {
          answer = await aiChat({
            messages: buildChatMessages({
              history: [],
              userName: interaction.user.username,
              content: prompt,
              supportMode: false,
              images: media.images,
              attachmentText: media.text,
            }),
            maxTokens: 900,
            timeoutMs: 40000,
          });
          answer = brandText(sanitizeDbText(fixLinks(answer, prompt)), interaction.guild);
        }
        const chunks = splitMessage(answer, 3900);
        const failed = actionsDone.filter((a) => !a.ok).length;
        const embed = new EmbedBuilder()
          .setColor(failed ? 0xf59e0b : 0x1677ff)
          .setAuthor({ name: agentMode ? 'MineBots AI Agent' : 'MineBots AI', iconURL: client.user.displayAvatarURL() })
          .setDescription(sanitizeDbText(chunks[0] || 'Done.').slice(0, 4000))
          .setFooter({ text: agentMode ? `Powered by MineBots • AI Agent • ${actionsDone.length} tool action(s)` : 'Powered by MineBots • AI' });
        if (actionsDone.length) {
          embed.addFields({ name: 'Tools Executed', value: buildToolsExecutedValue(actionsDone, interaction.guild) });
        }
        await interaction.editReply({ embeds: [embed] });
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

    if (commandName === 'tools') {
      await interaction.deferReply({ ephemeral: true });
      const owner = isOwner(interaction);
      const saasAdmin = isSaaSAdmin(interaction);
      const staff = Boolean(interaction.member && extras.isStaffMember(interaction.member));
      const guild = interaction.guild;
      if (!owner && !saasAdmin && !staff) {
        return interaction.editReply({
          embeds: [
            brandEmbed(new EmbedBuilder()
              .setColor(0x64748b)
              .setTitle('🧰 MineBots AI Agent — Tools')
              .setDescription(
                [
                  '**Your access:** 👤 Member — AI chat only',
                  '',
                  'Agent tools (moderation, roles, channels, tickets, giveaways, SaaS admin) are available to **staff, admins and the owner** only.',
                  '',
                  'You can still chat with the MineBots AI using `/ai`, or mention the bot with your question.',
                ].join('\n')
              )
              .setFooter({ text: 'MineBots AI Agent • Tool Catalog' }), guild),
          ],
        });
      }
      const ownerTag = ui(guild, 'lock', '🔒');
      const adminTag = ui(guild, 'shield', '🛡️');
      const cats = agentTools.getCategories({ isOwner: owner, isAdmin: saasAdmin, isStaff: staff });
      const total = Object.values(cats).reduce((n, arr) => n + arr.length, 0);
      const fields = Object.entries(cats).map(([cat, arr]) => {
        const line = arr.map((t) => `\`${t.name}\`${t.ownerOnly ? ` ${ownerTag}` : t.adminOnly ? ` ${adminTag}` : ''}`).join(' ');
        return { name: `${cat} (${arr.length})`, value: line.length > 1024 ? `${line.slice(0, 1018)}…` : line };
      });
      const accessLabel = owner ? '👑 Owner — full access' : saasAdmin ? '🛡️ SaaS Admin' : '🛠️ Staff';
      await interaction.editReply({
        embeds: [
          brandEmbed(new EmbedBuilder()
            .setColor(0x8b5cf6)
            .setTitle(`🧰 MineBots AI Agent — ${total} Tools`)
            .setDescription(
              [
                `**Your access:** ${accessLabel}`,
                `**Tools available to you:** \`${total}\` (of \`${agentTools.count}\` registered)`,
                `${ownerTag} = owner-only • ${adminTag} = admin-only`,
                '',
                'Use them naturally with `/ai`, e.g. `/ai dm @user hello`, `/ai show pending payments`, `/ai lock #general`, `/ai server info`.',
                'Owner RockSky1 can also just type instructions in chat or DM the bot — every tool is available.',
              ].join('\n')
            )
            .addFields(fields.slice(0, 10))
            .setFooter({ text: 'MineBots AI Agent • Tool Catalog' }), guild),
        ],
      });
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
              .setFooter({ text: 'Powered by MineBots • AI Summary' })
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
              { name: 'Database', value: data.supabaseConnected ? '`CONNECTED`' : '`LOCAL STORAGE`', inline: true },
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
      await interaction.deferReply({ ephemeral: true });
      try {
        const member = await interaction.guild.members.fetch(targetUser.id);
        const targetRole = plan !== 'none' ? await roleSync.findPlanRole(interaction.guild, plan) : null;
        if (plan !== 'none' && !targetRole) {
          return interaction.editReply({ content: `Role for plan \`${plan}\` was not found in the server.` });
        }
        const res = await roleSync.syncPlanRoles(interaction.guild, member, {
          planActive: plan !== 'none',
          planId: plan === 'none' ? null : plan,
          isPermanent: plan === 'permanent',
        });
        if (!res.ok) return interaction.editReply({ content: res.error || 'Could not sync plan role.' });
        if (plan === 'none') {
          return interaction.editReply({ content: `Removed plan roles from ${targetUser}.` });
        }
        return interaction.editReply({ content: `Assigned **${res.roleName}** to ${targetUser} (other plan roles removed).` });
      } catch (err) {
        return interaction.editReply({ content: `Could not sync role: ${err.message}` });
      }
    }
  // --- AUTO-MOD TOGGLE ---
  if (commandName === 'automod') {
    const status = interaction.options.getString('status');
    if (status === 'on') {
      return interaction.editReply({
        content: '✅ Auto-modération enable karne ke liye environment variable `AUTO_MOD_ACT` set karni padegi `.` file mein `AUTO_MOD_ACT=true` set karke ya render se redeploy karo.',
        ephemeral: true
      });
    }
    if (status === 'off') {
      return interaction.editReply({
        content: '❌ Auto-modération disable karne ke liye `AUTO_MOD_ACT=false` set karo `.` file mein ya render se redeploy karo.',
        ephemeral: true
      });
    }
    return interaction.editReply({
      content: 'Usage: `/automod on` ya `/automod off`',
      ephemeral: true
    });
  }
  // --- END AUTO-MOD TOGGLE ---
  } catch (err) {
    const msg = `⚠️ Error: ${err.message}`;
    if (interaction.deferred || interaction.replied) {
      return interaction.editReply({ content: msg }).catch(() => {});
    }
    return interaction.reply({ content: msg, ephemeral: true }).catch(() => {});
  }
}

// Owner (RockSky1) plain-chat instructions, e.g. "sabko DM bhej do", "lock #general".
const OWNER_ACTION_RE = /\b(dm|dms|inbox|message|msg|bhej\w*|send\w*|post|announce\w*|delete\w*|remove\w*|hata\w*|mita\w*|clear|purge|create\w*|bana\w*|ban|unban|kick|mute|timeout|untimeout|warn\w*|giveaway\w*|ticket\w*|panel|close\w*|claim\w*|approve\w*|decline\w*|reject\w*|grant\w*|revoke\w*|coupon\w*|lock\w*|unlock\w*|slowmode|rename|pin|unpin|nuke|sync|roles?|channels?|mass\s*dm|sabko|sab\s*ko|status|server\s*info|serverinfo|stats?|plans?|payments?|pending|welcome|emoji\w*|invite\w*|nick\w*|topic|permission\w*|audit\s*log|react\w*|thread\w*|emoji\s*add|note\s*add|remember)\b/i;
const OWNER_CHANNEL_RE = /(^|[-_ ])(owner|agent|ai|bot|commands?|control|staff|admin)([-_ ]|$)/i;

function ownerMessageLooksLikeCommand(text) {
  const t = String(text || '').trim();
  if (!t) return false;
  if (OWNER_ACTION_RE.test(t)) return true;
  // Short imperative Hinglish instructions, e.g. "kar do", "krdo", "kar de".
  return /\b(kar\s*do|kar\s*de|kardo|krdo|kar\s*dena|krdiye)\b/i.test(t) && t.length <= 140;
}

async function handleOwnerAgentMessage(message, { guild, member = null, dm = false } = {}) {
  const targetGuild = guild || message.guild;
  try {
    let ownerPrompt = String(message.content || '').replace(new RegExp(`<@!?${client.user.id}>`, 'g'), ' ').trim();
    let refMsg = null;
    if (message.reference?.messageId && message.channel?.messages) {
      refMsg =
        message.channel.messages.cache.get(message.reference.messageId) ||
        (await message.fetchReference().catch(() => null));
      if (refMsg) {
        const isSelfBot = refMsg.author?.id === client.user.id;
        ownerPrompt += `\n\n[Replying to message id=${refMsg.id} by ${refMsg.author?.tag || refMsg.author?.username || 'unknown'} (${refMsg.author?.id || '?'})${isSelfBot ? ' — THIS IS YOU (THE BOT), NEVER DM THIS ID' : ''}: ${String(refMsg.content || '').slice(0, 400)}]`;
      }
    }
    const media = await prepareMedia([message, refMsg], {
      allowRecent: true,
      channel: message.channel && message.channel.messages ? message.channel : null,
      query: ownerPrompt,
    });
    if (!ownerPrompt && media.notes.length) {
      ownerPrompt = 'Owner attached file(s)/image(s). Inspect them and respond about their content.';
    }
    if (!ownerPrompt) ownerPrompt = 'Hello! Greet your owner RockSky1 briefly and ask what they need.';
    if (dm) ownerPrompt += '\n\n[Context: the owner sent this as a direct message to you. For tools that need a server channel, pass the channel name or ID explicitly.]';
    ownerPrompt += `\n\n[Context: message author = ${message.author.username} (${message.author.id}); current channel = #${message.channel?.name || 'dm'} (${message.channelId || 'dm'}).]`;
    if (message.channel.sendTyping) await message.channel.sendTyping().catch(() => {});
    const res = await runAgenticAi(ownerPrompt, {
      guild: targetGuild,
      channel: targetGuild ? (message.channel && message.channel.isTextBased && message.channel.isTextBased() && message.channel.guild ? message.channel : null) : null,
      member,
      client,
      actorId: message.author.id,
      actorTag: message.author.tag || message.author.username,
      isOwner: true,
      isAdmin: true,
      isStaff: true,
    }, media);
    const actions = res.actionsDone || [];
    const failed = actions.some((a) => !a.ok);
    const embed = new EmbedBuilder()
      .setColor(failed ? 0xf59e0b : 0x8b5cf6)
      .setAuthor({ name: 'MineBots Owner Agent', iconURL: client.user.displayAvatarURL() })
      .setDescription(sanitizeDbText(String(res.reply || 'Done.')).slice(0, 4000))
      .setFooter({ text: `Full access • ${actions.length} tool action(s) • Made by RockSky1` });
    if (actions.length) {
      embed.addFields({ name: 'Tools Executed', value: buildToolsExecutedValue(actions, targetGuild) });
    }
    await message.reply({ embeds: [embed], allowedMentions: { parse: [], repliedUser: true } });
  } catch (err) {
    console.warn('[owner agent] full agent error:', err.message);
    await message
      .reply({ content: brandText('⚠️ Owner agent abhi fail hua — thodi der baad try karo.', targetGuild), allowedMentions: { parse: [] } })
      .catch(() => {});
  }
}

async function onMessageCreate(message) {
  if (await music.handleMessage(message).catch((err) => { console.error('[music-msg]', err.message); return false; })) return;
  try {
    if (!AI_ENABLED || !messageFeaturesEnabled) return;
    if (message.author?.bot || message.system) return;
    const hasAttachments = Boolean(message.attachments && message.attachments.size);
    if ((!message.content || !message.content.trim()) && !hasAttachments) return;

    // Owner DM → full-access agent (the owner can control the whole server from DMs too).
    if (!message.guild) {
      if (AI_CHAT_ENABLED && message.channel?.type === ChannelType.DM && isOwnerUser(message.author, null)) {
        const guild = client.guilds.cache.get(GUILD_ID) || client.guilds.cache.first() || null;
        if (guild) await handleOwnerAgentMessage(message, { guild, dm: true });
      }
      return;
    }
    if (message.guild.id !== GUILD_ID) return;
    const textChannelTypes = [ChannelType.GuildText, ChannelType.PublicThread, ChannelType.PrivateThread];
    if (!textChannelTypes.includes(message.channel.type)) return;

    const member = message.member || (await message.guild.members.fetch(message.author.id).catch(() => null));

    // Owner (RockSky1): full-access natural-language agent.
    // Triggers when the owner mentions/replies to the bot, uses a keyword, posts in an
    // ai/bot/owner/commands channel, or writes a command-like instruction ("sabko DM bhej do",
    // "delete this", "lock #general", …). Reply-based instructions first try the fast
    // owner-action pipeline, then fall back to the full 133-tool agent.
    if (isOwnerUser(message.author, message.guild) && AI_CHAT_ENABLED) {
      const botId = client.user.id;
      const mentioned = Boolean(message.mentions?.users?.has(botId)) || new RegExp(`<@!?${botId}>`).test(message.content);
      let repliedToBot = false;
      if (message.reference?.messageId) {
        const ref =
          message.channel.messages.cache.get(message.reference.messageId) ||
          (await message.fetchReference().catch(() => null));
        repliedToBot = Boolean(ref && ref.author && ref.author.id === botId);
      }
      const keywordHit = containsAIKeyword(message.content);
      const commandLike = ownerMessageLooksLikeCommand(message.content);
      const inOwnerChannel = OWNER_CHANNEL_RE.test(message.channel.name || '');
      const hasRef = Boolean(message.reference?.messageId);
      if (mentioned || repliedToBot || keywordHit || commandLike || inOwnerChannel || hasRef || hasAttachments) {
        const asksToLook = /(image|img|photo|pic|picture|screenshot|file|attachment|video|audio|voice|dekh|dekho|padh|sun|see|look)/i.test(message.content || '');
        if (hasRef && !hasAttachments && !asksToLook) {
          try {
            const handledByOwnerAgent = await extras.runOwnerAgent(message, member);
            if (handledByOwnerAgent) return;
          } catch (err) {
            console.warn('[owner agent] pipeline error:', err.message);
          }
        }
        await handleOwnerAgentMessage(message, { guild: message.guild, member });
        return;
      }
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
    // Don't auto-reply to very short casual messages via keyword alone -
    if (keywordOnly && !mentioned && !repliedToBot && !commandLike && !inOwnerChannel && !hasRef && !hasAttachments) {
      const words = (message.content || '').trim().split(/\s+/).filter(w => w.length > 0);
      if (words.length < 3 && !/\?/.test(message.content)) {
        mem.busy = false;
        return;
      }
    }
    if (autoSupport && (message.content || '').trim().length < 2 && !hasAttachments) return;

    const mem = getChannelMemory(message.channelId);
    if ((autoSupport || keywordOnly) && Date.now() - mem.lastAutoReplyAt < AI_COOLDOWN_MS) return;
    if (mem.busy) return;
    mem.busy = true;

    try {
      let prompt = cleanUserPrompt(message.content, botId, message.mentions);
      let refMsg = null;
      if (message.reference?.messageId) {
        refMsg =
          message.channel.messages.cache.get(message.reference.messageId) ||
          (await message.fetchReference().catch(() => null));
      }
      const media = await prepareMedia([message, refMsg], { allowRecent: false });
      if (!prompt) {
        prompt = media.notes.length
          ? 'The user attached file(s)/image(s) without text. Inspect them and respond about their content.'
          : 'Hello! Introduce yourself briefly and ask how you can help with MineBots.';
      }
      const displayName =
        member?.displayName || message.author.globalName || message.author.username || 'User';
      const messages = buildChatMessages({
        history: historyFor(mem),
        userName: displayName,
        content: prompt,
        supportMode: supportChannel,
        images: media.images,
        attachmentText: media.text,
      });

      if (message.channel.sendTyping) await message.channel.sendTyping().catch(() => {});
      const answer = brandText(sanitizeDbText(fixLinks(await aiChat({ messages, maxTokens: 800, temperature: 0.65 }), prompt)), message.guild);
      remember(mem, 'user', `${displayName}: ${prompt}${media.prepared && media.prepared.files && media.prepared.files.length ? ` [attached: ${media.prepared.files.map((f) => f.name).join(', ')}]` : ''}`);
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
  c.on('guildMemberAdd', onGuildMemberAdd);
}

async function startBot() {
  const candidates = intentCandidates();
  let lastErr = null;
  for (let i = 0; i < candidates.length; i += 1) {
    const cand = candidates[i];
    const c = new Client({ intents: cand.intents });
    // All outgoing content/embeds/components go through brandText: server custom emojis only.
    installBranding(c);
    try {
      music.init(c);
      await c.login(DISCORD_TOKEN);
      client = c;
      wireClient(client);
      messageFeaturesEnabled = cand.message;
      memberFeaturesEnabled = cand.members;
      if (!cand.message) {
        console.warn('⚠️ Message Content Intent is OFF — AI mention/reply chat, AI moderation and ticket auto-support are OFF.');
        console.warn('   Enable it: Developer Portal → your app → Bot → Privileged Gateway Intents → Message Content Intent (ON) → Save Changes.');
        console.warn('   Slash commands (/ai, /mb-*, /tools, /plans, /ping, moderation) still work.');
      }
      if (!cand.members) {
        console.warn('⚠️ Server Members Intent is OFF — welcome auto-role / welcome channel + DM on join, member list & role-based mass tools are limited.');
        console.warn('   Enable it: Developer Portal → your app → Bot → Privileged Gateway Intents → Server Members Intent (ON) → Save Changes.');
      }
      console.log(`✦ Gateway intents active: ${cand.label} (message features: ${cand.message ? 'ON' : 'OFF'}, member events: ${cand.members ? 'ON' : 'OFF'})`);
      return;
    } catch (err) {
      lastErr = err;
      const disallowed = /disallowed intents/i.test(err.message || '');
      if (!disallowed) {
        console.error('Discord login failed:', err.message);
        process.exit(1);
      }
      console.warn(`[Intents] Login rejected for "${cand.label}" (privileged intent disabled in Developer Portal), retrying with fewer intents...`);
      try { c.destroy(); } catch {}
    }
  }
  console.error('Discord login failed:', lastErr ? lastErr.message : 'all intent combinations rejected');
  process.exit(1);
}

startBot();
