'use strict';

/**
 * MineBots custom server emojis (animated + static).
 *
 * The server has 50 custom emojis (see `emojis/` folder): 25 legacy animated/static
 * emojis + 25 newly generated animated emojis (ticket, announce, gift, party, star,
 * warn, question, trophy, rocket, cart, coupon, music, image, video, clip, clock,
 * verified, support, shop, bot_ai, owner, admin, member, stats, link). All bot output should
 * prefer these instead of plain unicode emojis. Resolution order:
 *   1. the live guild's emoji cache (so it also works if IDs ever change),
 *   2. the built-in MineBots catalog (IDs from the official server),
 *   3. the provided unicode fallback (only if nothing custom is available).
 */

// name -> [id, animated]
const CATALOG = {
  mb_boost: ['1587050989641269420', true],
  mb_check: ['1587050992619491338', true],
  mb_coin: ['1587050995291136123', true],
  mb_crown: ['1587050998990381066', true],
  mb_diamond: ['1587051001985114173', true],
  mb_fire: ['1587051005332168784', true],
  mb_logo: ['1587051010826838159', true],
  mb_online: ['1587051014790324234', true],
  mb_a_bolt: ['1587340845953056920', true],
  mb_a_check: ['1587340850742960269', true],
  mb_a_crown: ['1587340855583318057', true],
  mb_a_fire: ['1587340860532596766', true],
  mb_a_heart: ['1587340865502973984', true],
  mb_a_live: ['1587340870703644763', true],
  mb_a_pulse: ['1587340877590696169', true],
  mb_a_radar: ['1587340882552688753', true],
  mb_a_spark: ['1587340887120412882', true],
  mb_a_spin: ['1587340891620778075', true],
  mb_bot: ['1587340896376983643', false],
  mb_key: ['1587340900856635443', false],
  mb_offline: ['1587340905294078084', false],
  mb_pickaxe: ['1587340910306263070', false],
  mb_server: ['1587340915582701642', false],
  mb_shield: ['1587340921517645827', false],
  mb_sword: ['1587340926861443152', false],
  // v2 animated set (25)
  mb_ticket: ['1587432328488026254', true],
  mb_announce: ['1587432335748501634', true],
  mb_gift: ['1587432343927267328', true],
  mb_party: ['1587432351796043929', true],
  mb_star: ['1587432359894982686', true],
  mb_warn: ['1587432368086581268', true],
  mb_question: ['1587432374864716042', true],
  mb_trophy: ['1587432382128988212', true],
  mb_rocket: ['1587432389846765680', true],
  mb_cart: ['1587432397367148584', true],
  mb_coupon: ['1587432404744675462', true],
  mb_music: ['1587432412068188192', true],
  mb_image: ['1587432419450159196', true],
  mb_video: ['1587432427528257606', true],
  mb_clip: ['1587432434763440139', true],
  mb_clock: ['1587432442845995140', true],
  mb_verified: ['1587432450902990985', true],
  mb_support: ['1587432458037764243', true],
  mb_shop: ['1587432466350743552', true],
  mb_bot_ai: ['1587432473669795994', true],
  mb_owner: ['1587432481295048725', true],
  mb_admin: ['1587432488832204862', true],
  mb_member: ['1587432496449060915', true],
  mb_stats: ['1587432505567486184', true],
  mb_link: ['1587432512794136668', true],
};

// Semantic shortcuts -> preferred server emoji name.
const ALIAS = {
  logo: 'mb_logo',
  check: 'mb_a_check',
  cross: 'mb_offline',
  warn: 'mb_warn',
  fire: 'mb_a_fire',
  crown: 'mb_a_crown',
  heart: 'mb_a_heart',
  bolt: 'mb_a_bolt',
  spark: 'mb_a_spark',
  spin: 'mb_a_spin',
  pulse: 'mb_a_pulse',
  radar: 'mb_a_radar',
  live: 'mb_a_live',
  diamond: 'mb_diamond',
  gem: 'mb_diamond',
  coin: 'mb_coin',
  money: 'mb_coin',
  online: 'mb_online',
  offline: 'mb_offline',
  bot: 'mb_bot',
  robot: 'mb_bot_ai',
  ai: 'mb_bot_ai',
  key: 'mb_key',
  unlock: 'mb_key',
  pickaxe: 'mb_pickaxe',
  tools: 'mb_pickaxe',
  wrench: 'mb_pickaxe',
  gear: 'mb_pickaxe',
  server: 'mb_server',
  shield: 'mb_shield',
  lock: 'mb_shield',
  sword: 'mb_sword',
  boost: 'mb_boost',
  ticket: 'mb_ticket',
  announce: 'mb_announce',
  bell: 'mb_announce',
  mail: 'mb_announce',
  pin: 'mb_announce',
  gift: 'mb_gift',
  giveaway: 'mb_gift',
  party: 'mb_party',
  star: 'mb_star',
  question: 'mb_question',
  info: 'mb_question',
  trophy: 'mb_trophy',
  rocket: 'mb_rocket',
  cart: 'mb_cart',
  coupon: 'mb_coupon',
  music: 'mb_music',
  mic: 'mb_music',
  image: 'mb_image',
  video: 'mb_video',
  clip: 'mb_clip',
  clock: 'mb_clock',
  timer: 'mb_clock',
  verified: 'mb_verified',
  support: 'mb_support',
  chat: 'mb_support',
  shop: 'mb_shop',
  owner: 'mb_owner',
  admin: 'mb_admin',
  member: 'mb_member',
  user: 'mb_member',
  stats: 'mb_stats',
  chart: 'mb_stats',
  link: 'mb_link',
  globe: 'mb_link',
  dashboard: 'mb_link',
};

function findEmoji(guild, name) {
  if (!name) return null;
  if (guild && guild.emojis && guild.emojis.cache) {
    const cache = guild.emojis.cache;
    const hit =
      typeof cache.find === 'function'
        ? cache.find((e) => e && e.name === name)
        : [...cache.values()].find((e) => e && e.name === name);
    if (hit) return { id: hit.id, name: hit.name, animated: Boolean(hit.animated) };
  }
  const fb = CATALOG[name];
  return fb ? { id: fb[0], name, animated: fb[1] } : null;
}

/** Returns the Discord custom emoji tag (<a:name:id> or <:name:id>) or ''. */
function emoji(guild, key) {
  const name = ALIAS[key] || key;
  const e = findEmoji(guild, name);
  if (!e) return '';
  return `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>`;
}

/** Custom emoji tag, or the unicode fallback if the custom emoji is unavailable. */
function ui(guild, key, fallback = '') {
  return emoji(guild, key) || fallback;
}

/** Emoji object suitable for ButtonBuilder#setEmoji / SelectMenu options. */
function buttonEmoji(guild, key) {
  const name = ALIAS[key] || key;
  const e = findEmoji(guild, name);
  if (!e) return undefined;
  return { id: e.id, name: e.name, animated: e.animated };
}

// Common unicode emojis -> semantic key. Variants without VS16 are included.
const UNICODE_TO_KEY = {
  '✅': 'check', '☑️': 'check', '✔️': 'check', '✔': 'check', '✓': 'check', '❌': 'cross',
  '⛔': 'cross', '🚫': 'cross', '⚠️': 'warn', '⚠': 'warn', '🚨': 'warn', '🟡': 'warn',
  '🔥': 'fire', '💯': 'fire', '👑': 'crown', '🥇': 'crown', '🏆': 'trophy', '🎖️': 'trophy',
  '🎖': 'trophy', '❤️': 'heart', '❤': 'heart', '💜': 'heart', '💙': 'heart', '💖': 'heart',
  '🩷': 'heart', '💚': 'heart', '💛': 'heart', '🧡': 'heart', '🤍': 'heart', '🖤': 'heart',
  '😍': 'heart', '🤝': 'heart', '🙏': 'heart', '⚡': 'bolt', '💥': 'bolt', '💡': 'bolt',
  '🚀': 'rocket', '🛸': 'rocket', '✨': 'spark', '💫': 'spark', '🌟': 'star', '⭐': 'star',
  '🌠': 'star', '🆕': 'star', '🍀': 'spark', '🎉': 'party', '🎊': 'party', '🥳': 'party',
  '🎂': 'party', '🎁': 'gift', '💎': 'diamond', '💰': 'coin', '💳': 'coin', '💵': 'coin',
  '🪙': 'coin', '🟢': 'online', '🔴': 'offline', '⚪': 'offline', '⚫': 'offline', '🤖': 'ai',
  '🎮': 'robot', '👤': 'user', '👥': 'user', '🙋': 'user', '🙋‍♂️': 'user', '🙋‍♀️': 'user',
  '🛡️': 'shield', '🛡': 'shield', '🔒': 'lock', '🔐': 'lock', '🔓': 'unlock', '⚔️': 'sword',
  '⚔': 'sword', '🗡️': 'sword', '🗡': 'sword', '⛏️': 'pickaxe', '⛏': 'pickaxe', '🛠️': 'tools',
  '🛠': 'tools', '🧰': 'tools', '🧩': 'tools', '🔧': 'tools', '⚙️': 'tools', '⚙': 'tools',
  '🔩': 'tools', '🔑': 'key', '🗝️': 'key', '🗝': 'key', '🌐': 'link', '🔗': 'link',
  '🖥️': 'dashboard', '🖥': 'dashboard', '📡': 'radar', '🛰️': 'radar', '🎯': 'radar', '🔍': 'radar',
  '🔎': 'radar', '🔔': 'announce', '📢': 'announce', '📣': 'announce', '📌': 'announce', '📝': 'announce',
  '📨': 'announce', '✉️': 'announce', '✉': 'announce', '📩': 'announce', '📋': 'announce', '⏱️': 'timer',
  '⏱': 'timer', '⏳': 'timer', '⏰': 'timer', '⏲️': 'timer', '🔄': 'timer', '🕒': 'clock',
  '🕐': 'clock', '🕑': 'clock', '🕓': 'clock', '🕔': 'clock', '🕕': 'clock', '🕖': 'clock',
  '🕗': 'clock', '🕘': 'clock', '🕙': 'clock', '🕚': 'clock', '🕛': 'clock', '🎫': 'ticket',
  '🎟️': 'ticket', '🎟': 'coupon', '❓': 'question', '❔': 'question', '❕': 'question', '💬': 'chat',
  '🗨️': 'chat', '🗯️': 'chat', '💭': 'chat', '🎵': 'music', '🎶': 'music', '🎧': 'music',
  '🎤': 'music', '🎙️': 'mic', '🎙': 'mic', '🖼️': 'image', '🖼': 'image', '📷': 'image',
  '📸': 'image', '🌄': 'image', '🏞️': 'image', '🎬': 'video', '📹': 'video', '📺': 'video',
  '📽️': 'video', '▶️': 'video', '►': 'video', '📎': 'clip', '🖇️': 'clip', '🖇': 'clip',
  '📄': 'clip', '📃': 'clip', '📑': 'clip', '🛒': 'cart', '🛍️': 'cart', '🛍': 'shop',
  '🏬': 'shop', '🏪': 'shop', '📊': 'stats', '📈': 'stats', '📉': 'stats', '🪪': 'verified',
  '👋': 'spark', '😀': 'spark', '😁': 'spark', '😂': 'spark', '🤣': 'spark', '🙂': 'spark',
  '😊': 'spark', '😇': 'spark', '😉': 'spark', '😎': 'spark', '👍': 'check', '👏': 'spark',
  '🗑️': 'offline', '🗑': 'offline', '🟩': 'online',
};

// Residual unicode emoji sequences (not covered by the semantic map above) are removed
// so bot output never contains plain unicode emojis.
const EMOJI_SEQ_RE = /(?:[\u{1F1E6}-\u{1F1FF}]{2}|[#*0-9]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?(?:\u{1F3FB}-\u{1F3FF})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?(?:\u{1F3FB}-\u{1F3FF})?)*)/gu;

function stripEmoji(text) {
  let out = String(text ?? '');
  if (!out) return out;
  // Keep discord custom emoji tags (<a:name:id> / <:name:id>) intact — they contain no unicode emoji.
  if (!/\p{Extended_Pictographic}|\u{1F1E6}|\u20E3/u.test(out)) return out;
  out = out.replace(EMOJI_SEQ_RE, '');
  return out
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n');
}

const UNICODE_KEYS = Object.keys(UNICODE_TO_KEY).sort((a, b) => b.length - a.length);

/**
 * Replaces plain unicode emojis in a string with the server's custom emojis.
 * Unknown/plain emojis are left untouched. Safe on empty/null input.
 */
function brandText(text, guild) {
  let out = String(text ?? '');
  if (!out) return out;
  for (const uni of UNICODE_KEYS) {
    if (!out.includes(uni)) continue;
    const key = UNICODE_TO_KEY[uni];
    const tag = emoji(guild, key);
    if (!tag) continue;
    out = out.split(uni).join(tag);
  }
  return stripEmoji(out);
}

// Truncates branded text to a Discord limit without cutting a custom emoji tag in half.
function clampBranded(str, max) {
  if (typeof str !== 'string' || str.length <= max) return str;
  let cut = str.slice(0, max);
  const lt = cut.lastIndexOf('<');
  const gt = cut.lastIndexOf('>');
  if (lt > gt) cut = cut.slice(0, lt);
  return cut.trimEnd();
}

// Resolves a single unicode emoji (as used in ButtonBuilder#setEmoji) to a custom emoji object.
function unicodeButtonEmoji(value) {
  const raw = String(value || '');
  if (!raw) return undefined;
  // Already a custom emoji tag/ID
  const m = raw.match(/^<(a?):([a-zA-Z0-9_]+):(\d+)>$/);
  if (m) return { name: m[2], id: m[3], animated: m[1] === 'a' };
  if (/^\d{15,25}$/.test(raw)) return { id: raw };
  // Try with and without VS16
  const naked = raw.replace(/\uFE0F/g, '');
  const key = UNICODE_TO_KEY[raw] || UNICODE_TO_KEY[naked] || UNICODE_TO_KEY[raw + '\uFE0F'];
  if (!key) return undefined;
  const name = ALIAS[key] || key;
  const e = findEmoji(null, name);
  return e ? { id: e.id, name: e.name, animated: e.animated } : undefined;
}

// Brands a single raw embed object (APIEmbed shape).
function brandRawEmbed(e, guild) {
  if (!e || typeof e !== 'object') return e;
  if (typeof e.title === 'string') e.title = clampBranded(brandText(e.title, guild), 256);
  if (typeof e.description === 'string') e.description = clampBranded(brandText(e.description, guild), 4096);
  if (e.footer && typeof e.footer.text === 'string') e.footer.text = clampBranded(brandText(e.footer.text, guild), 2048);
  if (e.author && typeof e.author.name === 'string') e.author.name = clampBranded(brandText(e.author.name, guild), 256);
  if (Array.isArray(e.fields)) {
    for (const f of e.fields) {
      if (typeof f.name === 'string') f.name = clampBranded(brandText(f.name, guild), 256);
      if (typeof f.value === 'string') f.value = clampBranded(brandText(f.value, guild), 1024);
    }
  }
  return e;
}

// Recursively brands message components (buttons/selects), converting unicode emojis to custom ones.
function brandComponentList(components, guild) {
  if (!Array.isArray(components)) return components;
  for (const comp of components) {
    if (!comp || typeof comp !== 'object') continue;
    if (typeof comp.label === 'string') comp.label = clampBranded(brandText(comp.label, guild), 80);
    if (typeof comp.placeholder === 'string') comp.placeholder = clampBranded(brandText(comp.placeholder, guild), 150);
    if (comp.emoji !== undefined) {
      const raw = typeof comp.emoji === 'string' ? comp.emoji : comp.emoji && comp.emoji.name;
      const hasId = comp.emoji && typeof comp.emoji === 'object' && comp.emoji.id;
      if (!hasId && typeof raw === 'string') {
        const mapped = unicodeButtonEmoji(raw);
        if (mapped) comp.emoji = mapped;
        else delete comp.emoji;
      }
    }
    if (Array.isArray(comp.options)) {
      for (const opt of comp.options) {
        if (!opt || typeof opt !== 'object') continue;
        if (typeof opt.label === 'string') opt.label = clampBranded(brandText(opt.label, guild), 100);
        if (typeof opt.description === 'string') opt.description = clampBranded(brandText(opt.description, guild), 100);
        if (opt.emoji !== undefined) {
          const raw = typeof opt.emoji === 'string' ? opt.emoji : opt.emoji && opt.emoji.name;
          const hasId = opt.emoji && typeof opt.emoji === 'object' && opt.emoji.id;
          if (!hasId && typeof raw === 'string') {
            const mapped = unicodeButtonEmoji(raw);
            if (mapped) opt.emoji = mapped;
            else delete opt.emoji;
          }
        }
      }
    }
    if (Array.isArray(comp.components)) brandComponentList(comp.components, guild);
  }
  return components;
}

// Brands an outgoing message payload (content / embeds / components). Works on both
// discord.js option objects and raw REST bodies.
function brandPayload(payload, guild) {
  if (!payload || typeof payload !== 'object') return payload;
  if (typeof payload.content === 'string') payload.content = clampBranded(brandText(payload.content, guild), 2000);
  if (Array.isArray(payload.embeds)) {
    for (const e of payload.embeds) {
      if (e && typeof e.toJSON === 'function') {
        const raw = e.toJSON();
        brandRawEmbed(raw, guild);
        // Mutate original EmbedBuilder data so callers reusing it stay branded.
        if (e.data) brandRawEmbed(e.data, guild);
      } else {
        brandRawEmbed(e, guild);
      }
    }
  }
  if (Array.isArray(payload.components)) brandComponentList(payload.components, guild);
  if (payload.data && typeof payload.data === 'object') brandPayload(payload.data, guild);
  return payload;
}

/**
 * Installs a REST-level safety net so every outgoing message/edit/interaction
 * payload is branded (custom emojis, no plain unicode emojis). Idempotent.
 */
function installBranding(client) {
  const rest = client && client.rest;
  if (!rest || rest.__minebotsBranded) return;
  rest.__minebotsBranded = true;
  const original = rest.request.bind(rest);
  rest.request = async (options) => {
    try {
      if (options && options.body && typeof options.body === 'object') {
        const route = typeof options.fullRoute === 'string' ? options.fullRoute : '';
        const m = route.match(/^\/channels\/(\d+)/);
        let guild = null;
        if (m && client.channels && client.channels.cache) {
          const ch = client.channels.cache.get(m[1]);
          guild = ch && ch.guild ? ch.guild : null;
        }
        if (!guild && /^\/webhooks\//.test(route) && route.includes('wait=true')) {
          guild = null;
        }
        brandPayload(options.body, guild);
      }
    } catch (err) {
      // Never break an API call because of branding.
      console.warn('[emojis] brand skipped:', err.message);
    }
    return original(options);
  };
}

/** Applies brandText to every text field of an EmbedBuilder (mutates embed.data). */
function brandEmbed(embed, guild) {
  if (!embed) return embed;
  const e = embed.data || (typeof embed.toJSON === 'function' ? embed.toJSON() : null);
  if (!e) return embed;
  if (typeof e.title === 'string') e.title = brandText(e.title, guild);
  if (typeof e.description === 'string') e.description = brandText(e.description, guild);
  if (e.footer && typeof e.footer.text === 'string') e.footer.text = brandText(e.footer.text, guild);
  if (e.author && typeof e.author.name === 'string') e.author.name = brandText(e.author.name, guild);
  if (Array.isArray(e.fields)) {
    for (const f of e.fields) {
      if (typeof f.name === 'string') f.name = brandText(f.name, guild);
      if (typeof f.value === 'string') f.value = brandText(f.value, guild);
    }
  }
  return embed;
}

/** A compact list of the main custom emojis for AI system prompts. */
function emojiPromptList(guild) {
  const keys = [
    'fire', 'check', 'crown', 'bolt', 'diamond', 'heart', 'spark', 'shield', 'robot', 'coin',
    'ticket', 'announce', 'gift', 'party', 'star', 'warn', 'question', 'trophy', 'rocket', 'cart',
    'coupon', 'music', 'image', 'video', 'clip', 'clock', 'verified', 'support', 'shop', 'ai',
    'owner', 'admin', 'member', 'stats', 'link', 'logo', 'timer', 'dashboard',
  ];
  return keys.map((k) => `${k}=${emoji(guild, k)}`).filter((s) => !s.endsWith('=')).join(' ');
}

module.exports = {
  CATALOG,
  ALIAS,
  UNICODE_TO_KEY,
  findEmoji,
  emoji,
  ui,
  buttonEmoji,
  unicodeButtonEmoji,
  brandText,
  clampBranded,
  brandEmbed,
  brandRawEmbed,
  brandPayload,
  brandComponentList,
  stripEmoji,
  installBranding,
  emojiPromptList,
};
