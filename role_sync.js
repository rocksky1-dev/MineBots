'use strict';

/**
 * MineBots role sync helpers.
 *
 * - Member auto-role: new and existing human members get the "✧・𝗠𝗲𝗺𝗯𝗲𝗿" role.
 *   If the role is missing it is created automatically (nice color, lowest position).
 *   Stylised role names (math bold, small-caps, decorations) are matched with
 *   NFKC + transliteration + compact keys so "Member" always resolves correctly.
 * - Plan roles: Starter / Pro / Ultimate / Permanent. `/link` and the
 *   sync_plan_role tool assign the plan role for the linked MineBots account and
 *   remove the other plan roles. Roles are matched by ID first, then by a
 *   normalised name (not by raw `.toLowerCase()`, which breaks on stylised fonts).
 */

const DEFAULT_MEMBER_ROLE_ID = '1587426817935933570'; // ✧・𝗠𝗲𝗺𝗯𝗲𝗿 (recreated 2026-12-29; old 1587051019076894720 deleted)
const DEFAULT_MEMBER_ROLE_NAME = '✧・𝗠𝗲𝗺𝗯𝗲𝗿';
const MEMBER_ROLE_COLOR = 0x94a3b8;

const PLAN_ROLE_IDS = {
  permanent: '1587051032322510949',
  ultimate: '1587051030036615219',
  pro: '1587051027666968606',
  starter: '1587051025603239987',
};

const PLAN_ROLE_NAMES = {
  permanent: '✦・𝑷𝒆𝒓𝒎𝒂𝒏𝒆𝒏𝒕',
  ultimate: '💎・𝑼𝒍𝒕𝒊𝒎𝒂𝒕𝒆',
  pro: '◈・𝗣𝗿𝗼',
  starter: '◆・𝗦𝘁𝗮𝗿𝘁𝗲𝗿',
};

const PLAN_ALIASES = {
  permanent: ['permanent', 'lifetime', 'life time', 'vip'],
  ultimate: ['ultimate', 'admin unlimited', 'unlimited'],
  pro: ['pro'],
  starter: ['starter', 'start'],
};

// Small-caps / phonetic Unicode letters that NFKC does not fold to ASCII.
const SMALL_CAPS_MAP = {
  'ᴀ': 'a', 'ʙ': 'b', 'ᴄ': 'c', 'ᴅ': 'd', 'ᴇ': 'e', 'ꜰ': 'f', 'ɢ': 'g', 'ʜ': 'h',
  'ɪ': 'i', 'ᴊ': 'j', 'ᴋ': 'k', 'ʟ': 'l', 'ᴍ': 'm', 'ɴ': 'n', 'ᴏ': 'o', 'ᴘ': 'p',
  'ꞯ': 'q', 'ʀ': 'r', 'ꜱ': 's', 'ᴛ': 't', 'ᴜ': 'u', 'ᴠ': 'v', 'ᴡ': 'w', 'ʏ': 'y', 'ᴢ': 'z',
};

function nfkc(value) {
  try {
    return String(value ?? '').normalize('NFKC');
  } catch {
    return String(value ?? '');
  }
}

function transliterate(value) {
  let out = '';
  for (const ch of nfkc(value)) out += SMALL_CAPS_MAP[ch] || ch;
  return out;
}

/** ASCII-only lowercase key: "✧・𝗠𝗲𝗺𝗯𝗲𝗿" / "・ᴍᴇᴍʙᴇʀ" / "Member" -> "member" */
function compactKey(value) {
  return transliterate(value).toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function normName(value) {
  return transliterate(value).toLowerCase().replace(/\s+/g, ' ').trim();
}

function resolvePlanKey(input) {
  const key = compactKey(input);
  if (!key) return null;
  for (const plan of Object.keys(PLAN_ROLE_NAMES)) {
    if (key === plan) return plan;
    if (PLAN_ALIASES[plan].some((a) => compactKey(a) === key)) return plan;
  }
  // Friendly plan names like "Admin Unlimited", "Permanent Plan", "Pro (3 bots)"
  for (const plan of ['permanent', 'ultimate', 'pro', 'starter']) {
    if (PLAN_ALIASES[plan].some((a) => key.includes(compactKey(a)))) return plan;
  }
  return null;
}

/** Canonical role key from a sanitizeUser() object returned by the MineBots backend. */
function planKeyFromUser(user) {
  if (!user || !user.planActive) return null;
  const byId = resolvePlanKey(user.planId);
  if (byId) return byId;
  const byName = resolvePlanKey(user.planName);
  if (byName) return byName;
  if (user.isPermanent) return 'permanent';
  return null;
}

async function fetchRoles(guild) {
  if (!guild || !guild.roles) return null;
  try {
    return await guild.roles.fetch();
  } catch {
    return guild.roles.cache || null;
  }
}

async function findMemberRole(guild, opts = {}) {
  const id = opts.id || DEFAULT_MEMBER_ROLE_ID;
  const name = opts.name || DEFAULT_MEMBER_ROLE_NAME;
  const roles = await fetchRoles(guild);
  if (!roles) return null;
  const excludeId = guild?.id;
  const byId = id ? roles.get(id) : null;
  if (byId && !byId.managed) return byId;
  const targetNorm = normName(name);
  const targetCompact = compactKey(name) || 'member';
  const list = [...roles.values()].filter((r) => r && !r.managed && r.id !== excludeId);
  return (
    list.find((r) => normName(r.name) === targetNorm) ||
    list.find((r) => compactKey(r.name) === targetCompact) ||
    list.find((r) => compactKey(r.name) === 'member') ||
    list.find((r) => targetCompact && compactKey(r.name).includes(targetCompact)) ||
    list.find((r) => normName(r.name).includes('member')) ||
    null
  );
}

/** Create the Member auto-role (lowest position, clean color) if it does not exist. */
async function ensureMemberRole(guild, opts = {}) {
  const existing = await findMemberRole(guild, opts);
  if (existing) return { role: existing, created: false };
  if (!guild || !guild.roles || typeof guild.roles.create !== 'function') {
    return { role: null, created: false, error: 'Server roles are unavailable.' };
  }
  const { PermissionFlagsBits } = require('discord.js');
  const role = await guild.roles.create({
    name: opts.createName || DEFAULT_MEMBER_ROLE_NAME,
    color: opts.color !== undefined ? opts.color : MEMBER_ROLE_COLOR,
    hoist: false,
    mentionable: false,
    permissions: [
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.ReadMessageHistory,
      PermissionFlagsBits.AddReactions,
      PermissionFlagsBits.UseExternalEmojis,
      PermissionFlagsBits.Connect,
      PermissionFlagsBits.Speak,
    ],
    reason: opts.reason || 'MineBots: create Member auto-role',
  });
  return { role, created: true };
}

function pickPlanRole(roles, planKey, guildId) {
  if (!roles || !planKey) return null;
  const byId = PLAN_ROLE_IDS[planKey] && roles.get(PLAN_ROLE_IDS[planKey]);
  if (byId && !byId.managed) return byId;
  const list = [...roles.values()].filter((r) => r && !r.managed && r.id !== guildId);
  const nameKey = compactKey(PLAN_ROLE_NAMES[planKey]);
  const aliases = PLAN_ALIASES[planKey].map(compactKey);
  return (
    list.find((r) => compactKey(r.name) === nameKey) ||
    list.find((r) => aliases.includes(compactKey(r.name))) ||
    list.find((r) => aliases.some((a) => compactKey(r.name).includes(a))) ||
    null
  );
}

async function findPlanRole(guild, planInput, rolesCache = null) {
  const planKey = resolvePlanKey(planInput);
  if (!planKey) return null;
  const roles = rolesCache || (await fetchRoles(guild));
  return pickPlanRole(roles, planKey, guild?.id);
}

/**
 * Give every existing human member the Member auto-role (creates the role if missing).
 */
async function syncAllMembersRole(guild, opts = {}) {
  if (!guild) return { ok: false, error: 'No server available.' };
  let role = await findMemberRole(guild, opts);
  let created = false;
  if (!role) {
    try {
      const ensured = await ensureMemberRole(guild, opts);
      role = ensured.role;
      created = Boolean(ensured.created);
    } catch (err) {
      return { ok: false, error: `Could not create Member role: ${err.message}` };
    }
    if (!role) return { ok: false, error: `Role "${opts.name || DEFAULT_MEMBER_ROLE_NAME}" not found.` };
  }
  if (!role.editable) {
    return { ok: false, roleId: role.id, roleName: role.name, error: `Move the bot role above "${role.name}" in Server Settings.` };
  }
  let members;
  try {
    members = await guild.members.fetch();
  } catch (err) {
    return { ok: false, error: `Enable "Server Members Intent" in Discord Developer Portal (${err.message}).` };
  }
  let assigned = 0;
  let skipped = 0;
  let failed = 0;
  for (const m of members.values()) {
    if (m.user.bot || m.roles.cache.has(role.id)) {
      skipped += 1;
      continue;
    }
    try {
      await m.roles.add(role, 'MineBots AutoRole sync');
      assigned += 1;
      await new Promise((r) => setTimeout(r, 180));
    } catch {
      failed += 1;
    }
  }
  return { ok: true, roleName: role.name, roleId: role.id, created, total: members.size, assigned, skipped, failed };
}

/**
 * Sync one member's plan role from a sanitizeUser() object.
 * Removes other plan roles; removes all plan roles when the plan is inactive.
 */
async function syncPlanRoles(guild, member, user, rolesCache = null) {
  if (!guild || !member) return { ok: false, error: 'Server/member unavailable.' };
  const roles = rolesCache || (await fetchRoles(guild));
  if (!roles) return { ok: false, error: 'Could not load server roles.' };
  const planKey = planKeyFromUser(user);
  const target = planKey ? pickPlanRole(roles, planKey, guild.id) : null;
  if (planKey && !target) {
    return { ok: false, planKey, roleName: null, added: false, removed: [], error: `Plan role for "${planKey}" was not found in the server.` };
  }
  const allPlanRoles = [];
  for (const key of Object.keys(PLAN_ROLE_NAMES)) {
    const r = pickPlanRole(roles, key, guild.id);
    if (r && !allPlanRoles.some((x) => x.id === r.id)) allPlanRoles.push(r);
  }
  const removed = [];
  for (const r of allPlanRoles) {
    if (target && r.id === target.id) continue;
    if (member.roles.cache.has(r.id)) {
      try {
        await member.roles.remove(r, 'MineBots plan role sync');
        removed.push(r.name);
      } catch {}
    }
  }
  let added = false;
  if (target && !member.roles.cache.has(target.id)) {
    await member.roles.add(target, 'MineBots plan role sync');
    added = true;
  }
  return { ok: true, planKey, roleName: target?.name || null, added, removed };
}

/**
 * Full role sync after `/link`: gives the Member auto-role and the matching plan role.
 */
async function syncLinkedAccountRoles(guild, member, user, opts = {}) {
  const out = { ok: true, memberRole: null, memberRoleCreated: false, memberRoleAdded: false, plan: null };
  try {
    const ensured = await ensureMemberRole(guild, {
      id: opts.memberRoleId || DEFAULT_MEMBER_ROLE_ID,
      name: opts.memberRoleName || DEFAULT_MEMBER_ROLE_NAME,
    });
    out.memberRole = ensured.role || null;
    out.memberRoleCreated = Boolean(ensured.created);
    if (ensured.role) {
      if (!ensured.role.editable) {
        out.memberRoleError = `Move the bot role above "${ensured.role.name}" to assign it.`;
      } else if (!member.roles.cache.has(ensured.role.id)) {
        await member.roles.add(ensured.role, 'MineBots account link role sync');
        out.memberRoleAdded = true;
      }
    }
  } catch (err) {
    out.memberRoleError = err.message;
  }
  try {
    const p = await syncPlanRoles(guild, member, user);
    out.plan = p;
    if (!p.ok) out.planError = p.error;
  } catch (err) {
    out.planError = err.message;
  }
  return out;
}

module.exports = {
  DEFAULT_MEMBER_ROLE_ID,
  DEFAULT_MEMBER_ROLE_NAME,
  MEMBER_ROLE_COLOR,
  PLAN_ROLE_IDS,
  PLAN_ROLE_NAMES,
  PLAN_ALIASES,
  compactKey,
  normName,
  resolvePlanKey,
  planKeyFromUser,
  findMemberRole,
  ensureMemberRole,
  findPlanRole,
  syncAllMembersRole,
  syncPlanRoles,
  syncLinkedAccountRoles,
};
