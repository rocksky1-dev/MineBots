'use strict';

/**
 * MineBots Agentic Tool Registry (core).
 * Loads 100+ real executable tools from the sibling agent_tools_*.js modules.
 * Every tool is a real discord.js / backend call. Permission flags:
 *   ownerOnly -> only the bot/server owner (rocksky1) can execute
 *   adminOnly -> owner + /access bot admins (SaaS tools)
 * Raw tool JSON is never shown to Discord users (see bot.js runAgenticAi).
 */

const crypto = require('crypto');

function createAgentTools({
  apiRequest,
  findMemberRole,
  findWelcomeChannel,
  syncAllMembersRole,
  sendWelcomeFlow,
  roleSync,
  getModLogChannel,
  getExtras,
  emojisDir,
  dataDir,
  fs,
  path,
  EmbedBuilder,
  PermissionFlagsBits,
  ChannelType,
  GuildScheduledEventPrivacyLevel,
  GuildScheduledEventEntityType,
}) {
  const warnings = new Map(); // userId -> [{ reason, by, at }]
  const notes = new Map(); // userId -> [{ text, by, at }]

  // ---- persistent AI memory (data/agent_memory.json) ----
  const MEMORY_FILE = path.join(dataDir || path.join(__dirname, 'data'), 'agent_memory.json');
  let memory = {};
  try {
    if (fs.existsSync(MEMORY_FILE)) memory = JSON.parse(fs.readFileSync(MEMORY_FILE, 'utf8')) || {};
  } catch {
    memory = {};
  }
  const saveMemory = () => {
    try {
      fs.mkdirSync(path.dirname(MEMORY_FILE), { recursive: true });
      fs.writeFileSync(MEMORY_FILE, JSON.stringify(memory, null, 2));
    } catch {}
  };

  const clamp = (n, min, max, fallback) => {
    const v = Number(n);
    if (!Number.isFinite(v)) return fallback;
    return Math.max(min, Math.min(max, v));
  };
  const normalize = (s) => {
    try {
      const base = String(s || '').normalize('NFKC').toLowerCase().trim();
      return base;
    } catch {
      return String(s || '').toLowerCase().trim();
    }
  };
  const compactName = (s) => (roleSync && roleSync.compactKey ? roleSync.compactKey(s) : normalize(s).replace(/[^a-z0-9]+/g, ''));
  const errMsg = (err) => (err && err.message ? err.message : String(err));
  const getClient = (ctx) => (ctx && (ctx.client || (ctx.guild && ctx.guild.client))) || null;

  const COLOR_NAMES = {
    red: 0xef4444, green: 0x22c55e, blue: 0x1677ff, purple: 0x8b5cf6, gold: 0xfacc15,
    yellow: 0xfacc15, orange: 0xf97316, pink: 0xec4899, black: 0x111111, white: 0xffffff,
    cyan: 0x00d4ff, blurple: 0x5865f2, gray: 0x9ca3af, grey: 0x9ca3af,
  };
  function resolveColor(input, fallback = 0x1677ff) {
    if (input === undefined || input === null || input === '') return fallback;
    if (typeof input === 'number' && Number.isFinite(input)) return input;
    const raw = String(input).trim().toLowerCase().replace(/^#/, '').replace(/^0x/, '');
    if (COLOR_NAMES[raw] !== undefined) return COLOR_NAMES[raw];
    const m = raw.match(/^[0-9a-f]{6}$/);
    if (m) return parseInt(raw, 16);
    return fallback;
  }

  // Resolve a human permission name ("manage messages", "MANAGE_MESSAGES", "ManageMessages") to a discord.js key
  function resolvePermKey(name) {
    const clean = String(name || '').replace(/[\s_-]/g, '').toLowerCase();
    if (!clean) return null;
    return Object.keys(PermissionFlagsBits).find((k) => k.toLowerCase() === clean) || null;
  }
  function permNameList(list) {
    const arr = Array.isArray(list) ? list : String(list || '').split(/[,\s]+/).filter(Boolean);
    return arr.map(resolvePermKey).filter(Boolean);
  }
  function resolvePermOverwrites(allowList, denyList) {
    const out = {};
    const allow = Array.isArray(allowList) ? allowList : String(allowList || '').split(/[,\s]+/).filter(Boolean);
    const deny = Array.isArray(denyList) ? denyList : String(denyList || '').split(/[,\s]+/).filter(Boolean);
    for (const name of allow) {
      const k = resolvePermKey(name);
      if (k) out[k] = true;
    }
    for (const name of deny) {
      const k = resolvePermKey(name);
      if (k) out[k] = false;
    }
    return out;
  }

  const OWNER_ID = '1306545074880118866';
  const findMember = async (guild, userIdOrQuery, ctx = null) => {
    const raw = String(userIdOrQuery || '').replace(/[<@!>]/g, '').trim();
    if (!guild) return null;
    if (!raw) {
      const selfId = ctx && (ctx.actorId || (ctx.member && (ctx.member.id || ctx.member.user?.id)));
      if (!selfId) return null;
      return guild.members.cache.get(selfId) || (await guild.members.fetch(selfId).catch(() => null));
    }
    const alias = normalize(raw).replace(/^@/, '').replace(/[^a-z0-9]/g, '');
    const SELF_ALIASES = new Set(['me', 'myself', 'self', 'mujhe', 'mere', 'mereko', 'mera', 'meri', 'main']);
    const OWNER_ALIASES = new Set(['owner', 'maker', 'rocky', 'rocksky', 'rocksky1', 'creator', 'boss']);
    if (SELF_ALIASES.has(alias)) {
      const selfId = ctx && (ctx.actorId || (ctx.member && (ctx.member.id || ctx.member.user?.id)));
      if (selfId) return guild.members.cache.get(selfId) || (await guild.members.fetch(selfId).catch(() => null));
    }
    if (OWNER_ALIASES.has(alias)) {
      return guild.members.cache.get(OWNER_ID) || (await guild.members.fetch(OWNER_ID).catch(() => null));
    }
    if (/^\d{17,20}$/.test(raw)) {
      return guild.members.fetch(raw).catch(() => null);
    }
    const members = await guild.members.fetch({ query: raw, limit: 10 }).catch(() => null);
    if (members && members.size) {
      const qn = normalize(raw);
      const exact = [...members.values()].find((m) =>
        [m.user?.username, m.user?.globalName, m.displayName].some((n) => normalize(n) === qn)
      );
      if (exact) return exact;
      const notBot = [...members.values()].find((m) => !m.user?.bot);
      return notBot || members.first();
    }
    const q = normalize(raw);
    const list = [...guild.members.cache.values()];
    return (
      list.find((m) => normalize(m.user?.username) === q || normalize(m.displayName) === q) ||
      list.find(
        (m) =>
          normalize(m.user?.username).includes(q) ||
          normalize(m.user?.globalName).includes(q) ||
          normalize(m.displayName).includes(q)
      ) ||
      null
    );
  };

  const findChannel = async (guild, idOrName) => {
    const raw = String(idOrName || '').replace(/[<#>]/g, '').trim().toLowerCase();
    if (!raw || !guild) return null;
    const all = await guild.channels.fetch().catch(() => null);
    if (!all) return null;
    if (all.has(raw)) return all.get(raw);
    const q = normalize(raw);
    const qc = compactName(raw);
    const list = [...all.values()].filter((c) => c && c.name);
    return (
      list.find((c) => normalize(c.name) === q) ||
      list.find((c) => compactName(c.name) === qc) ||
      list.find((c) => normalize(c.name).includes(q)) ||
      list.find((c) => compactName(c.name).includes(qc || '\u0000')) ||
      null
    );
  };

  const findRole = async (guild, idOrName) => {
    const raw = String(idOrName || '').replace(/[<@&>]/g, '').trim().toLowerCase();
    if (!raw || !guild) return null;
    const all = await guild.roles.fetch().catch(() => null);
    if (!all) return null;
    if (all.has(raw)) return all.get(raw);
    const q = normalize(raw);
    const list = [...all.values()].filter((r) => r && r.name);
    const qCompact = compactName(q);
    return (
      list.find((r) => normalize(r.name) === q) ||
      list.find((r) => compactName(r.name) === qCompact) ||
      list.find((r) => normalize(r.name).includes(q)) ||
      list.find((r) => compactName(r.name).includes(qCompact || '\u0000')) ||
      null
    );
  };

  // Resolve a custom emoji by name/id/mention, or pass through unicode emoji.
  async function resolveEmoji(guild, raw) {
    const s = String(raw || '').trim();
    if (!s) return null;
    if (/^<(a)?:([a-zA-Z0-9_]+):(\d+)>$/.test(s)) return s;
    if (/^[a-zA-Z0-9_]+:\d+$/.test(s)) return s;
    if (/^\d{17,20}$/.test(s)) {
      const e = guild.emojis.cache.get(s) || (await guild.emojis.fetch(s).catch(() => null));
      return e ? `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>` : null;
    }
    const byName = guild.emojis.cache.find((e) => normalize(e.name) === normalize(s));
    if (byName) return `<${byName.animated ? 'a' : ''}:${byName.name}:${byName.id}>`;
    return s; // unicode emoji
  }

  // ---------------- tool registry ----------------
  const TOOLS = {};
  function add(name, category, desc, args, run, flags = {}) {
    TOOLS[name] = {
      category,
      desc,
      args: args || {},
      run,
      ownerOnly: Boolean(flags.ownerOnly),
      adminOnly: Boolean(flags.adminOnly),
    };
  }

  const h = {
    fs, path, crypto, EmbedBuilder, PermissionFlagsBits, ChannelType,
    GuildScheduledEventPrivacyLevel, GuildScheduledEventEntityType,
    apiRequest, findMemberRole, findWelcomeChannel, syncAllMembersRole, sendWelcomeFlow, roleSync,
    getModLogChannel, getExtras, emojisDir, dataDir,
    warnings, notes, memory, saveMemory,
    clamp, normalize, errMsg, getClient, resolveColor, resolvePermKey, permNameList, resolvePermOverwrites,
    findMember, findChannel, findRole, resolveEmoji,
    color: (c, f) => resolveColor(c, f),
  };

  require('./agent_tools_server.js').register(add, h);
  require('./agent_tools_moderation.js').register(add, h);
  require('./agent_tools_community.js').register(add, h);
  require('./agent_tools_saas.js').register(add, h);

  function allowedFor(tool, ctx) {
    if (tool.ownerOnly && !(ctx && ctx.isOwner)) return false;
    if (tool.adminOnly && !(ctx && (ctx.isAdmin || ctx.isOwner))) return false;
    return true;
  }

  function getToolCatalogText(ctx) {
    const groups = new Map();
    for (const [name, t] of Object.entries(TOOLS)) {
      if (ctx && !allowedFor(t, ctx)) continue;
      if (!groups.has(t.category)) groups.set(t.category, []);
      groups.get(t.category).push(`- ${name}(${Object.keys(t.args || {}).join(', ')}): ${t.desc}`);
    }
    return [...groups.entries()].map(([cat, lines]) => `## ${cat}\n${lines.join('\n')}`).join('\n');
  }

  function getCategories(ctx) {
    const out = {};
    for (const [name, t] of Object.entries(TOOLS)) {
      if (ctx && !allowedFor(t, ctx)) continue;
      if (!out[t.category]) out[t.category] = [];
      out[t.category].push({ name, desc: t.desc, args: Object.keys(t.args || {}), ownerOnly: t.ownerOnly, adminOnly: t.adminOnly });
    }
    return out;
  }

  function getToolInfo(name) {
    const t = TOOLS[name];
    if (!t) return null;
    return { name, category: t.category, desc: t.desc, args: Object.keys(t.args || {}), ownerOnly: t.ownerOnly, adminOnly: t.adminOnly };
  }

  async function executeTool(name, args, ctx) {
    const tool = TOOLS[name];
    if (!tool) {
      const sample = Object.keys(TOOLS).slice(0, 8).join(', ');
      return { ok: false, error: `Unknown tool "${name}". Use exact names from the catalog (e.g. ${sample}).` };
    }
    if (!allowedFor(tool, ctx || {})) {
      return { ok: false, error: `Permission denied: tool "${name}" requires ${tool.ownerOnly ? 'bot owner' : 'admin'} access.` };
    }
    try {
      const result = await tool.run(ctx || {}, args || {});
      return result === undefined ? { ok: true } : result;
    } catch (err) {
      return { ok: false, error: errMsg(err) || 'Tool execution failed.' };
    }
  }

  return {
    TOOLS,
    getToolCatalogText,
    getCategories,
    getToolInfo,
    executeTool,
    count: Object.keys(TOOLS).length,
    allowedFor,
  };
}

module.exports = { createAgentTools };
