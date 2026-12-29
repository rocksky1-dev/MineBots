'use strict';

/**
 * MineBots Agentic Tool Registry
 * Real executable tools for Discord server management, moderation,
 * MineBots Web/SaaS backend control, DM messaging, and mod-alert reporting.
 */

function createAgentTools({
  apiRequest,
  findMemberRole,
  findWelcomeChannel,
  syncAllMembersRole,
  sendWelcomeFlow,
  getModLogChannel,
  emojisDir,
  fs,
  path,
  EmbedBuilder,
  PermissionFlagsBits,
  ChannelType,
}) {
  const warnings = new Map(); // userId -> [{ reason, by, at }]

  const findMember = async (guild, userIdOrQuery) => {
    const raw = String(userIdOrQuery || '').replace(/[<@!>]/g, '').trim();
    if (!raw || !guild) return null;
    if (/^\d{17,20}$/.test(raw)) {
      return guild.members.fetch(raw).catch(() => null);
    }
    const members = await guild.members.fetch({ query: raw, limit: 5 }).catch(() => null);
    if (!members || !members.size) return null;
    return members.first();
  };

  const findChannel = async (guild, idOrName) => {
    const raw = String(idOrName || '').replace(/[<#>]/g, '').trim().toLowerCase();
    if (!raw || !guild) return null;
    const all = await guild.channels.fetch().catch(() => null);
    if (!all) return null;
    return (
      all.get(raw) ||
      all.find((c) => c && c.name && c.name.toLowerCase() === raw) ||
      all.find((c) => c && c.name && c.name.toLowerCase().includes(raw)) ||
      null
    );
  };

  const findRole = async (guild, idOrName) => {
    const raw = String(idOrName || '').replace(/[<@&>]/g, '').trim().toLowerCase();
    if (!raw || !guild) return null;
    const all = await guild.roles.fetch().catch(() => null);
    if (!all) return null;
    return (
      all.get(raw) ||
      all.find((r) => r && r.name.toLowerCase() === raw) ||
      all.find((r) => r && r.name.toLowerCase().includes(raw)) ||
      null
    );
  };

  const TOOLS = {
    // --- SERVER & INFO ---
    server_info: {
      desc: 'Get Discord server name, member count, roles, and channel count.',
      args: {},
      async run(ctx) {
        const g = ctx.guild;
        if (!g) return { ok: false, error: 'No guild context.' };
        const channels = await g.channels.fetch();
        const roles = await g.roles.fetch();
        return {
          ok: true,
          name: g.name,
          id: g.id,
          memberCount: g.memberCount,
          channelCount: channels.size,
          roleCount: roles.size,
        };
      },
    },
    member_info: {
      desc: 'Get details & roles of a Discord member.',
      args: { user: 'Discord user ID, mention, or username' },
      async run(ctx, a) {
        const m = await findMember(ctx.guild, a.user);
        if (!m) return { ok: false, error: 'Member not found.' };
        return {
          ok: true,
          id: m.id,
          tag: m.user.tag || m.user.username,
          joinedAt: m.joinedAt ? m.joinedAt.toISOString() : null,
          roles: m.roles.cache.filter((r) => r.name !== '@everyone').map((r) => r.name),
          warnings: (warnings.get(m.id) || []).length,
        };
      },
    },
    list_roles: {
      desc: 'List all roles in the Discord server.',
      args: {},
      async run(ctx) {
        const roles = await ctx.guild.roles.fetch();
        return {
          ok: true,
          roles: [...roles.values()]
            .filter((r) => r.name !== '@everyone')
            .sort((a, b) => b.position - a.position)
            .slice(0, 40)
            .map((r) => ({ id: r.id, name: r.name, editable: r.editable })),
        };
      },
    },
    list_channels: {
      desc: 'List text and voice channels in the Discord server.',
      args: {},
      async run(ctx) {
        const chans = await ctx.guild.channels.fetch();
        return {
          ok: true,
          channels: [...chans.values()]
            .filter((c) => c && c.name)
            .slice(0, 50)
            .map((c) => ({ id: c.id, name: c.name, type: c.type })),
        };
      },
    },

    // --- MODERATION & CHANNEL MANAGEMENT ---
    timeout_user: {
      desc: 'Timeout (mute) a Discord user for N minutes.',
      args: { user: 'user id/name', minutes: 'number (default 10)', reason: 'optional reason' },
      async run(ctx, a) {
        const m = await findMember(ctx.guild, a.user);
        if (!m) return { ok: false, error: 'Member not found.' };
        const mins = Math.max(1, Math.min(40320, Number(a.minutes) || 10));
        await m.timeout(mins * 60 * 1000, a.reason || 'MineBots AI Agent action');
        return { ok: true, user: m.user.tag || m.user.username, minutes: mins, reason: a.reason || '' };
      },
    },
    untimeout_user: {
      desc: 'Remove timeout from a Discord user.',
      args: { user: 'user id/name' },
      async run(ctx, a) {
        const m = await findMember(ctx.guild, a.user);
        if (!m) return { ok: false, error: 'Member not found.' };
        await m.timeout(null, 'MineBots AI Agent untimeout');
        return { ok: true, user: m.user.tag || m.user.username };
      },
    },
    kick_user: {
      desc: 'Kick a member from the Discord server.',
      args: { user: 'user id/name', reason: 'optional reason' },
      async run(ctx, a) {
        const m = await findMember(ctx.guild, a.user);
        if (!m) return { ok: false, error: 'Member not found.' };
        await m.kick(a.reason || 'MineBots AI Agent kick');
        return { ok: true, user: m.user.tag || m.user.username };
      },
    },
    ban_user: {
      desc: 'Ban a member from the Discord server.',
      args: { user: 'user id/name', reason: 'optional reason' },
      async run(ctx, a) {
        const m = await findMember(ctx.guild, a.user);
        if (!m) return { ok: false, error: 'Member not found.' };
        await m.ban({ reason: a.reason || 'MineBots AI Agent ban' });
        return { ok: true, user: m.user.tag || m.user.username };
      },
    },
    warn_user: {
      desc: 'Issue and store a warning for a Discord member (and optionally DM them).',
      args: { user: 'user id/name', reason: 'warning reason', dm: 'boolean optional' },
      async run(ctx, a) {
        const m = await findMember(ctx.guild, a.user);
        if (!m) return { ok: false, error: 'Member not found.' };
        const arr = warnings.get(m.id) || [];
        arr.push({ reason: a.reason || 'Rule violation', by: ctx.actorTag || 'MineBots AI', at: Date.now() });
        warnings.set(m.id, arr);
        if (a.dm !== false) {
          await m.send(`⚠️ **Warning in ${ctx.guild.name}:** ${a.reason || 'Please follow server rules.'} (Total warnings: ${arr.length})`).catch(() => {});
        }
        return { ok: true, user: m.user.tag || m.user.username, totalWarnings: arr.length };
      },
    },
    get_warnings: {
      desc: 'Check stored warnings for a Discord user.',
      args: { user: 'user id/name' },
      async run(ctx, a) {
        const m = await findMember(ctx.guild, a.user);
        if (!m) return { ok: false, error: 'Member not found.' };
        return { ok: true, user: m.user.tag || m.user.username, warnings: warnings.get(m.id) || [] };
      },
    },
    clear_messages: {
      desc: 'Bulk delete recent messages in a channel (1-100).',
      args: { channel: 'optional channel id/name', amount: 'number 1-100' },
      async run(ctx, a) {
        const ch = a.channel ? await findChannel(ctx.guild, a.channel) : ctx.channel;
        if (!ch || !ch.bulkDelete) return { ok: false, error: 'Text channel not found.' };
        const n = Math.max(1, Math.min(100, Number(a.amount) || 5));
        const deleted = await ch.bulkDelete(n, true);
        return { ok: true, channel: ch.name, deleted: deleted.size };
      },
    },
    lock_channel: {
      desc: 'Lock a text channel so @everyone cannot send messages.',
      args: { channel: 'optional channel id/name' },
      async run(ctx, a) {
        const ch = a.channel ? await findChannel(ctx.guild, a.channel) : ctx.channel;
        if (!ch || !ch.permissionOverwrites) return { ok: false, error: 'Channel not found.' };
        await ch.permissionOverwrites.edit(ctx.guild.roles.everyone, { SendMessages: false });
        return { ok: true, channel: ch.name, locked: true };
      },
    },
    unlock_channel: {
      desc: 'Unlock a text channel so @everyone can send messages.',
      args: { channel: 'optional channel id/name' },
      async run(ctx, a) {
        const ch = a.channel ? await findChannel(ctx.guild, a.channel) : ctx.channel;
        if (!ch || !ch.permissionOverwrites) return { ok: false, error: 'Channel not found.' };
        await ch.permissionOverwrites.edit(ctx.guild.roles.everyone, { SendMessages: null });
        return { ok: true, channel: ch.name, locked: false };
      },
    },
    set_slowmode: {
      desc: 'Set slowmode seconds on a text channel (0 to disable).',
      args: { channel: 'optional channel id/name', seconds: '0-21600' },
      async run(ctx, a) {
        const ch = a.channel ? await findChannel(ctx.guild, a.channel) : ctx.channel;
        if (!ch || !ch.setRateLimitPerUser) return { ok: false, error: 'Channel not found.' };
        const sec = Math.max(0, Math.min(21600, Number(a.seconds) || 0));
        await ch.setRateLimitPerUser(sec);
        return { ok: true, channel: ch.name, slowmodeSeconds: sec };
      },
    },
    create_channel: {
      desc: 'Create a new Discord text channel.',
      args: { name: 'channel name', topic: 'optional topic' },
      async run(ctx, a) {
        if (!a.name) return { ok: false, error: 'Channel name required.' };
        const ch = await ctx.guild.channels.create({
          name: String(a.name).toLowerCase().replace(/\s+/g, '-').slice(0, 90),
          type: ChannelType.GuildText,
          topic: a.topic || undefined,
        });
        return { ok: true, id: ch.id, name: ch.name };
      },
    },
    rename_channel: {
      desc: 'Rename an existing Discord channel.',
      args: { channel: 'channel id/name', newName: 'new name' },
      async run(ctx, a) {
        const ch = await findChannel(ctx.guild, a.channel);
        if (!ch) return { ok: false, error: 'Channel not found.' };
        await ch.setName(String(a.newName || ch.name).slice(0, 90));
        return { ok: true, id: ch.id, name: ch.name };
      },
    },
    send_message: {
      desc: 'Send a message to a specific Discord channel.',
      args: { channel: 'channel id/name', message: 'text content' },
      async run(ctx, a) {
        const ch = await findChannel(ctx.guild, a.channel);
        if (!ch || !ch.isTextBased()) return { ok: false, error: 'Text channel not found.' };
        if (!a.message) return { ok: false, error: 'Message text required.' };
        await ch.send(String(a.message).slice(0, 1900));
        return { ok: true, channel: ch.name };
      },
    },
    announce: {
      desc: 'Post a styled MineBots announcement embed to a channel.',
      args: { channel: 'channel id/name', title: 'embed title', message: 'embed body' },
      async run(ctx, a) {
        const ch = await findChannel(ctx.guild, a.channel);
        if (!ch || !ch.isTextBased()) return { ok: false, error: 'Text channel not found.' };
        await ch.send({
          embeds: [
            new EmbedBuilder()
              .setColor(0x1677ff)
              .setTitle(String(a.title || 'MineBots Announcement').slice(0, 200))
              .setDescription(String(a.message || '').slice(0, 3900))
              .setFooter({ text: 'MineBots • Make Aternos 24/7' })
              .setTimestamp(),
          ],
        });
        return { ok: true, channel: ch.name };
      },
    },
    dm_user: {
      desc: 'Send a direct message (DM) to a Discord user.',
      args: { user: 'user id/name', message: 'message text' },
      async run(ctx, a) {
        const m = await findMember(ctx.guild, a.user);
        if (!m) return { ok: false, error: 'Member not found.' };
        if (!a.message) return { ok: false, error: 'Message required.' };
        try {
          await m.send(String(a.message).slice(0, 1900));
          return { ok: true, user: m.user.tag || m.user.username, delivered: true };
        } catch {
          return { ok: false, error: 'User has DMs closed.' };
        }
      },
    },
    add_role: {
      desc: 'Give a role to a Discord member.',
      args: { user: 'user id/name', role: 'role id/name' },
      async run(ctx, a) {
        const m = await findMember(ctx.guild, a.user);
        const r = await findRole(ctx.guild, a.role);
        if (!m) return { ok: false, error: 'Member not found.' };
        if (!r) return { ok: false, error: 'Role not found.' };
        await m.roles.add(r, 'MineBots AI Agent');
        return { ok: true, user: m.user.tag || m.user.username, role: r.name };
      },
    },
    remove_role: {
      desc: 'Remove a role from a Discord member.',
      args: { user: 'user id/name', role: 'role id/name' },
      async run(ctx, a) {
        const m = await findMember(ctx.guild, a.user);
        const r = await findRole(ctx.guild, a.role);
        if (!m) return { ok: false, error: 'Member not found.' };
        if (!r) return { ok: false, error: 'Role not found.' };
        await m.roles.remove(r, 'MineBots AI Agent');
        return { ok: true, user: m.user.tag || m.user.username, role: r.name };
      },
    },
    sync_member_roles: {
      desc: 'Give the Member role to all existing human members in the server.',
      args: {},
      async run(ctx) {
        return syncAllMembersRole(ctx.guild);
      },
    },
    test_welcome: {
      desc: 'Trigger a welcome channel ping, GIF, and DM preview for the actor.',
      args: {},
      async run(ctx) {
        if (!ctx.member) return { ok: false, error: 'No member context.' };
        return sendWelcomeFlow(ctx.member, { sendDm: true, sendChannel: true });
      },
    },
    upload_emojis: {
      desc: 'Upload all bundled MineBots custom emojis to the server.',
      args: {},
      async run(ctx) {
        if (!fs.existsSync(emojisDir)) return { ok: false, error: 'emojis folder missing.' };
        const files = fs.readdirSync(emojisDir).filter((f) => /\.(png|gif)$/i.test(f));
        const existing = await ctx.guild.emojis.fetch();
        const names = new Set(existing.map((e) => (e.name || '').toLowerCase()));
        let added = 0;
        let skipped = 0;
        for (const f of files) {
          const name = path.parse(f).name;
          if (names.has(name.toLowerCase())) { skipped += 1; continue; }
          try {
            await ctx.guild.emojis.create({ attachment: path.join(emojisDir, f), name });
            added += 1;
            await new Promise((r) => setTimeout(r, 650));
          } catch {}
        }
        return { ok: true, total: files.length, added, skipped };
      },
    },
    mod_alert: {
      desc: 'Send a proof/moderation alert embed to the mod alert channel.',
      args: { title: 'alert title', report: 'detailed evidence/report', severity: 'low|medium|high' },
      async run(ctx, a) {
        const ch = await getModLogChannel(ctx.guild);
        if (!ch) return { ok: false, error: 'No mod alert channel found.' };
        const color = a.severity === 'high' ? 0xef4444 : a.severity === 'medium' ? 0xf59e0b : 0x1677ff;
        await ch.send({
          embeds: [
            new EmbedBuilder()
              .setColor(color)
              .setTitle(`🚨 ${String(a.title || 'Mod Alert').slice(0, 180)}`)
              .setDescription(String(a.report || '').slice(0, 3900))
              .setFooter({ text: 'MineBots AI Report • Proof Log' })
              .setTimestamp(),
          ],
        });
        return { ok: true, channel: ch.name };
      },
    },

    // --- MINEBOTS WEB / SAAS BACKEND TOOLS ---
    mb_health: {
      desc: 'Check MineBots Render backend health.',
      args: {},
      async run() { return apiRequest('/health'); },
    },
    mb_list_bots: {
      desc: 'List all Minecraft bots on MineBots backend.',
      args: {},
      async run() { return apiRequest('/api/bots'); },
    },
    mb_start_bot: {
      desc: 'Start a Minecraft bot by ID.',
      args: { botId: 'bot ID' },
      async run(_ctx, a) { return apiRequest(`/api/bots/${encodeURIComponent(a.botId)}/start`, { method: 'POST' }); },
    },
    mb_stop_bot: {
      desc: 'Stop a Minecraft bot by ID.',
      args: { botId: 'bot ID' },
      async run(_ctx, a) { return apiRequest(`/api/bots/${encodeURIComponent(a.botId)}/stop`, { method: 'POST' }); },
    },
    mb_list_users: {
      desc: 'List registered MineBots web users & their plans.',
      args: {},
      async run() { return apiRequest('/api/admin/users'); },
    },
    mb_list_payments: {
      desc: 'List UPI payments (pending/approved/rejected).',
      args: {},
      async run() { return apiRequest('/api/admin/payments'); },
    },
    mb_approve_payment: {
      desc: 'Approve a pending UPI payment by ID.',
      args: { paymentId: 'payment ID' },
      async run(_ctx, a) { return apiRequest(`/api/admin/payments/${encodeURIComponent(a.paymentId)}/approve`, { method: 'POST' }); },
    },
    mb_reject_payment: {
      desc: 'Reject a pending UPI payment by ID.',
      args: { paymentId: 'payment ID', note: 'optional note' },
      async run(_ctx, a) {
        return apiRequest(`/api/admin/payments/${encodeURIComponent(a.paymentId)}/reject`, {
          method: 'POST',
          body: JSON.stringify({ note: a.note || 'Rejected by admin AI' }),
        });
      },
    },
    mb_list_keys: {
      desc: 'List all MineBots license keys.',
      args: {},
      async run() { return apiRequest('/api/admin/keys'); },
    },
    mb_create_key: {
      desc: 'Generate a new MineBots license key.',
      args: { planId: 'starter|pro|ultimate|custom|permanent', maxBots: 'number', durationDays: 'number', permanent: 'boolean' },
      async run(_ctx, a) {
        return apiRequest('/api/admin/keys', {
          method: 'POST',
          body: JSON.stringify({
            planId: a.planId || 'pro',
            maxBots: Number(a.maxBots) || 3,
            durationDays: Number(a.durationDays) || 28,
            permanent: Boolean(a.permanent),
          }),
        });
      },
    },
    mb_list_coupons: {
      desc: 'List all MineBots discount coupons.',
      args: {},
      async run() { return apiRequest('/api/admin/coupons'); },
    },
    mb_create_coupon: {
      desc: 'Create a MineBots discount coupon.',
      args: { code: 'COUPON code', discountPercent: '5-90', maxUses: 'number (0 unlimited)' },
      async run(_ctx, a) {
        return apiRequest('/api/admin/coupons', {
          method: 'POST',
          body: JSON.stringify({
            code: String(a.code || '').toUpperCase(),
            discountPercent: Number(a.discountPercent) || 10,
            maxUses: Number(a.maxUses) || 0,
          }),
        });
      },
    },
    mb_grant_plan: {
      desc: 'Grant or update a user plan on MineBots web.',
      args: { userId: 'user ID', planId: 'starter|pro|ultimate|permanent|custom', maxBots: 'number', durationDays: 'number', permanent: 'boolean' },
      async run(_ctx, a) {
        return apiRequest(`/api/admin/users/${encodeURIComponent(a.userId)}/plan`, {
          method: 'POST',
          body: JSON.stringify({
            planId: a.planId || 'pro',
            maxBots: Number(a.maxBots) || 3,
            durationDays: Number(a.durationDays) || 28,
            permanent: Boolean(a.permanent),
          }),
        });
      },
    },
  };

  function getToolCatalogText() {
    return Object.entries(TOOLS)
      .map(([name, t]) => `- ${name}(${Object.keys(t.args || {}).join(', ')}): ${t.desc}`)
      .join('\n');
  }

  async function executeTool(name, args, ctx) {
    const tool = TOOLS[name];
    if (!tool) return { ok: false, error: `Unknown tool: ${name}` };
    try {
      return await tool.run(ctx, args || {});
    } catch (err) {
      return { ok: false, error: err.message || 'Tool execution failed.' };
    }
  }

  return { TOOLS, getToolCatalogText, executeTool, count: Object.keys(TOOLS).length };
}

module.exports = { createAgentTools };
