'use strict';

/** Server & member information tools (read-only). */
function register(add, h) {
  const { findMember, findChannel, findRole, normalize, clamp, EmbedBuilder } = h;
  const C = 'Server';

  add('server_info', C, 'Get Discord server name, id, owner, member count, channels, roles, boosts.',
    {}, async (ctx) => {
      const g = ctx.guild;
      if (!g) return { ok: false, error: 'No guild context.' };
      const [channels, roles, owner] = await Promise.all([
        g.channels.fetch().catch(() => null),
        g.roles.fetch().catch(() => null),
        g.fetchOwner().catch(() => null),
      ]);
      const counts = {};
      if (channels) for (const c of channels.values()) counts[c.type] = (counts[c.type] || 0) + 1;
      return {
        ok: true, name: g.name, id: g.id,
        owner: owner ? `${owner.user.tag || owner.user.username} (${owner.id})` : null,
        memberCount: g.memberCount,
        channels: channels ? channels.size : 0, channelTypes: counts,
        roles: roles ? roles.size : 0,
        boostTier: g.premiumTier, boosts: g.premiumSubscriptionCount || 0,
        description: g.description || null, createdAt: g.createdAt,
        summary: `${g.name} • ${g.memberCount} members • ${channels ? channels.size : '?'} channels • ${roles ? roles.size : '?'} roles`,
      };
    });

  add('server_icon', C, 'Get server icon, banner and splash URLs.',
    {}, async (ctx) => {
      const g = ctx.guild;
      return {
        ok: true,
        icon: g.iconURL({ size: 1024, extension: 'png' }) || null,
        banner: g.bannerURL({ size: 1024 }) || null,
        splash: g.splashURL({ size: 1024 }) || null,
        summary: g.iconURL() ? 'Server icon available' : 'Server has no icon',
      };
    });

  add('server_owner', C, 'Get the Discord server owner info.',
    {}, async (ctx) => {
      const owner = await ctx.guild.fetchOwner().catch(() => null);
      if (!owner) return { ok: false, error: 'Could not fetch server owner.' };
      return { ok: true, id: owner.id, tag: owner.user.tag || owner.user.username, joinedAt: owner.joinedAt, summary: `Owner: ${owner.user.tag || owner.user.username}` };
    });

  add('server_boosters', C, 'List server boosters and boost tier/count.',
    {}, async (ctx) => {
      const g = ctx.guild;
      const members = await g.members.fetch().catch(() => null);
      const boosters = members ? [...members.values()].filter((m) => m.premiumSince).map((m) => ({ id: m.id, tag: m.user.tag || m.user.username, since: m.premiumSince })) : [];
      return { ok: true, tier: g.premiumTier, count: g.premiumSubscriptionCount || 0, boosters, summary: `Tier ${g.premiumTier} • ${boosters.length} booster(s)` };
    });

  add('server_emojis', C, 'List all custom emojis in the server.',
    {}, async (ctx) => {
      const emojis = await ctx.guild.emojis.fetch();
      return {
        ok: true, count: emojis.size,
        emojis: [...emojis.values()].map((e) => ({ id: e.id, name: e.name, animated: e.animated, url: e.url })),
        summary: `${emojis.size} emoji(s)`,
      };
    });

  add('server_stickers', C, 'List all stickers in the server.',
    {}, async (ctx) => {
      const stickers = await ctx.guild.stickers.fetch().catch(() => null);
      if (!stickers) return { ok: true, count: 0, stickers: [], summary: 'No stickers or not available' };
      return { ok: true, count: stickers.size, stickers: [...stickers.values()].map((s) => ({ id: s.id, name: s.name, description: s.description })), summary: `${stickers.size} sticker(s)` };
    });

  add('server_invites', C, 'List all active invites in the server.',
    {}, async (ctx) => {
      const invites = await ctx.guild.invites.fetch();
      return {
        ok: true, count: invites.size,
        invites: [...invites.values()].map((i) => ({ code: i.code, url: i.url, channel: i.channel?.name || null, inviter: i.inviter?.tag || null, uses: i.uses, maxUses: i.maxUses, expiresAt: i.expiresAt })),
        summary: `${invites.size} active invite(s)`,
      };
    });

  add('server_bans', C, 'List banned users in the server.',
    {}, async (ctx) => {
      const bans = await ctx.guild.bans.fetch();
      return {
        ok: true, count: bans.size,
        bans: [...bans.values()].slice(0, 50).map((b) => ({ id: b.user.id, tag: b.user.tag || b.user.username, reason: b.reason || null })),
        summary: `${bans.size} banned user(s)`,
      };
    });

  add('server_audit_log', C, 'Read recent audit log entries (who did what, why).',
    { limit: 'number 1-30 (default 10)', type: 'optional filter word e.g. ban, kick, message, channel, role' },
    async (ctx, a) => {
      const limit = clamp(a.limit, 1, 30, 10);
      const logs = await ctx.guild.fetchAuditLogs({ limit: 50 });
      let entries = [...logs.entries.values()];
      if (a.type) {
        const q = normalize(a.type);
        entries = entries.filter((e) => normalize(`${e.action} ${e.actionType || ''}`).includes(q));
      }
      entries = entries.slice(0, limit).map((e) => ({
        id: e.id, action: e.action, type: e.actionType || null,
        executor: e.executor ? `${e.executor.tag || e.executor.username || e.executorId}` : e.executorId,
        target: e.target ? (e.target.tag || e.target.name || e.targetId) : e.targetId,
        reason: e.reason || null, at: new Date(e.createdTimestamp).toISOString(),
      }));
      return { ok: true, entries, summary: `${entries.length} audit log entr${entries.length === 1 ? 'y' : 'ies'}` };
    });

  add('server_voice_states', C, 'Show who is currently in which voice channel.',
    {}, async (ctx) => {
      const chans = await ctx.guild.channels.fetch();
      const states = [];
      for (const c of chans.values()) {
        if (!c || !c.isVoiceBased?.()) continue;
        for (const m of c.members?.values?.() || []) {
          states.push({ user: m.user?.tag || m.user?.username || m.id, id: m.id, channel: c.name, selfMute: Boolean(m.voice?.selfMute), selfDeaf: Boolean(m.voice?.selfDeaf) });
        }
      }
      return { ok: true, count: states.length, states, summary: `${states.length} member(s) in voice` };
    });

  add('list_members', C, 'List server members (optionally search query, filter bots).',
    { query: 'optional name to search', limit: 'number 1-100 (default 25)', bots: 'include|only|exclude (default include)' },
    async (ctx, a) => {
      const limit = clamp(a.limit, 1, 100, 25);
      let coll = a.query
        ? await ctx.guild.members.fetch({ query: String(a.query), limit }).catch(() => null)
        : await ctx.guild.members.fetch({ limit }).catch(() => null);
      if (!coll) return { ok: false, error: 'Could not fetch members (Server Members Intent?).' };
      let members = [...coll.values()];
      const bf = normalize(a.bots || 'include');
      if (bf === 'only') members = members.filter((m) => m.user.bot);
      else if (bf === 'exclude') members = members.filter((m) => !m.user.bot);
      members = members.slice(0, limit).map((m) => ({
        id: m.id, tag: m.user.tag || m.user.username, bot: m.user.bot,
        nickname: m.nickname || null, joinedAt: m.joinedAt,
        roles: m.roles.cache.filter((r) => r.name !== '@everyone').map((r) => r.name).slice(0, 8),
      }));
      return { ok: true, total: ctx.guild.memberCount, shown: members.length, members, summary: `${members.length} member(s) listed` };
    });

  add('member_info', C, 'Get details & roles of a Discord member.',
    { user: 'Discord user ID, mention, or username' },
    async (ctx, a) => {
      const m = await findMember(ctx.guild, a.user);
      if (!m) return { ok: false, error: 'Member not found.' };
      const arr = h.warnings.get(m.id) || [];
      const nts = h.notes.get(m.id) || [];
      return {
        ok: true, id: m.id, tag: m.user.tag || m.user.username,
        displayName: m.displayName, bot: m.user.bot,
        joinedAt: m.joinedAt, createdAt: m.user.createdAt,
        nickname: m.nickname || null,
        roles: m.roles.cache.filter((r) => r.name !== '@everyone').map((r) => r.name),
        warnings: arr.length, notes: nts.length,
        boosterSince: m.premiumSince || null,
        timedOutUntil: m.communicationDisabledUntil || null,
        summary: `${m.user.tag || m.user.username} • ${arr.length} warning(s) • ${m.roles.cache.size - 1} role(s)`,
      };
    });

  add('member_avatar', C, 'Get a member avatar, banner and accent color.',
    { user: 'Discord user ID, mention, or username' },
    async (ctx, a) => {
      const m = await findMember(ctx.guild, a.user);
      if (!m) return { ok: false, error: 'Member not found.' };
      const full = await m.user.fetch(true).catch(() => m.user);
      return {
        ok: true, id: m.id, tag: m.user.tag || m.user.username,
        avatar: full.displayAvatarURL({ size: 1024, extension: 'png' }),
        banner: full.bannerURL ? full.bannerURL({ size: 1024 }) : null,
        accentColor: full.hexAccentColor || null,
        summary: `Avatar URL ready for ${m.user.tag || m.user.username}`,
      };
    });

  add('member_permissions', C, 'Show a member effective permissions (optionally in a channel).',
    { user: 'Discord user ID, mention, or username', channel: 'optional channel name/id' },
    async (ctx, a) => {
      const m = await findMember(ctx.guild, a.user);
      if (!m) return { ok: false, error: 'Member not found.' };
      let perms;
      let where = 'server-wide (guild)';
      if (a.channel) {
        const ch = await findChannel(ctx.guild, a.channel);
        if (!ch) return { ok: false, error: 'Channel not found.' };
        perms = ch.permissionsFor(m);
        where = `#${ch.name}`;
      } else {
        perms = m.permissions;
      }
      const list = perms ? perms.toArray() : [];
      return { ok: true, user: m.user.tag || m.user.username, where, count: list.length, permissions: list, summary: `${list.length} permission(s) in ${where}` };
    });

  add('members_with_role', C, 'List members that have a specific role.',
    { role: 'role ID, mention or name', limit: 'number 1-100 (default 50)' },
    async (ctx, a) => {
      const r = await findRole(ctx.guild, a.role);
      if (!r) return { ok: false, error: 'Role not found.' };
      const all = await ctx.guild.members.fetch().catch(() => null);
      const limit = clamp(a.limit, 1, 100, 50);
      const members = all ? [...all.values()].filter((m) => m.roles.cache.has(r.id)).slice(0, limit).map((m) => ({ id: m.id, tag: m.user.tag || m.user.username })) : [];
      return { ok: true, role: r.name, count: all ? [...all.values()].filter((m) => m.roles.cache.has(r.id)).length : members.length, members, summary: `${members.length} member(s) have "${r.name}"` };
    });

  add('list_roles', C, 'List all roles in the Discord server.',
    {}, async (ctx) => {
      const roles = await ctx.guild.roles.fetch();
      const arr = [...roles.values()].filter((r) => r.name !== '@everyone').sort((a, b) => b.position - a.position);
      return {
        ok: true, count: arr.length,
        roles: arr.slice(0, 60).map((r) => ({ id: r.id, name: r.name, position: r.position, color: r.hexColor, hoist: r.hoist, mentionable: r.mentionable, managed: r.managed, editable: r.editable, members: r.members?.size ?? null })),
        summary: `${arr.length} role(s)`,
      };
    });

  add('role_info', C, 'Get details about a role (permissions, members, color, position).',
    { role: 'role ID, mention or name' },
    async (ctx, a) => {
      const r = await findRole(ctx.guild, a.role);
      if (!r) return { ok: false, error: 'Role not found.' };
      return {
        ok: true, id: r.id, name: r.name, position: r.position, color: r.hexColor,
        hoist: r.hoist, mentionable: r.mentionable, managed: r.managed, editable: r.editable,
        createdAt: r.createdAt, members: r.members?.size ?? null,
        permissions: r.permissions?.toArray?.() || [],
        summary: `Role "${r.name}" • ${r.members?.size ?? 0} member(s)`,
      };
    });

  add('list_channels', C, 'List text, voice, category and forum channels in the server.',
    { type: 'optional filter: text|voice|category|forum|announcement' },
    async (ctx, a) => {
      const chans = await ctx.guild.channels.fetch();
      const CT = h.ChannelType;
      const wanted = {
        text: [CT.GuildText], voice: [CT.GuildVoice, CT.GuildStageVoice], category: [CT.GuildCategory],
        forum: [CT.GuildForum], announcement: [CT.GuildAnnouncement], thread: [CT.PublicThread, CT.PrivateThread],
      };
      let list = [...chans.values()].filter((c) => c && c.name);
      const filterType = normalize(a && a.type);
      if (wanted[filterType]) list = list.filter((c) => wanted[filterType].includes(c.type));
      return {
        ok: true, count: chans.size,
        channels: list.slice(0, 120).map((c) => ({ id: c.id, name: c.name, type: c.type, parent: c.parent?.name || null, position: c.rawPosition ?? c.position ?? null })),
        summary: `${chans.size} channel(s)/categor(ies)`,
      };
    });

  add('channel_info', C, 'Get detailed info about a channel (topic, slowmode, nsfw, category).',
    { channel: 'optional channel id/name (default current channel)' },
    async (ctx, a) => {
      const ch = a.channel ? await findChannel(ctx.guild, a.channel) : ctx.channel;
      if (!ch) return { ok: false, error: 'Channel not found.' };
      return {
        ok: true, id: ch.id, name: ch.name, type: ch.type, parent: ch.parent?.name || null,
        topic: ch.topic ?? null, nsfw: ch.nsfw ?? null, slowmode: ch.rateLimitPerUser ?? null,
        position: ch.rawPosition ?? ch.position ?? null, createdAt: ch.createdAt,
        overwrites: ch.permissionOverwrites?.cache?.size ?? null,
        summary: `#${ch.name} • ${ch.type} • slowmode ${ch.rateLimitPerUser ?? 0}s`,
      };
    });

  add('find_messages', C, 'Search recent messages in a channel by keyword/author.',
    { query: 'text to search (optional if user given)', channel: 'optional channel id/name', user: 'optional author id/name', limit: 'number 1-25 (default 10)' },
    async (ctx, a) => {
      let ch = a.channel ? await findChannel(ctx.guild, a.channel) : ctx.channel;
      if ((!ch || !ch.messages) && ctx.channel && ctx.channel.messages) ch = ctx.channel;
      if (!ch || !ch.messages) return { ok: false, error: 'Text channel not found.' };
      const fetched = await ch.messages.fetch({ limit: 100 });
      const q = a.query ? normalize(a.query) : '';
      let authorId = null;
      if (a.user) {
        const m = await findMember(ctx.guild, a.user);
        authorId = m ? m.id : null;
      }
      const limit = clamp(a.limit, 1, 25, 10);
      const hits = [...fetched.values()]
        .filter((m) => (!q || normalize(m.content).includes(q)) && (!authorId || m.author.id === authorId))
        .slice(0, limit)
        .map((m) => ({ id: m.id, author: m.author.tag || m.author.username, authorId: m.author.id, content: m.content.slice(0, 300), attachments: m.attachments ? [...m.attachments.values()].map((x) => ({ name: x.name, type: x.contentType, url: x.url })) : [], url: m.url, at: m.createdAt }));
      return { ok: true, channel: ch.name, matches: hits.length, messages: hits, summary: `${hits.length} message(s) matched in #${ch.name}` };
    });

  add('list_webhooks', C, 'List webhooks across server text channels.',
    { channel: 'optional channel id/name' },
    async (ctx, a) => {
      const chans = a.channel ? [await findChannel(ctx.guild, a.channel)].filter(Boolean) : [...(await ctx.guild.channels.fetch()).values()].filter((c) => c && c.isTextBased?.() && c.fetchWebhooks);
      const hooks = [];
      for (const ch of chans.slice(0, 25)) {
        const wh = await ch.fetchWebhooks().catch(() => null);
        if (!wh) continue;
        for (const w of wh.values()) hooks.push({ id: w.id, name: w.name, channel: ch.name, channelId: ch.id, owner: w.owner?.tag || null, url: w.url ? `${w.url.slice(0, 60)}…` : null });
      }
      return { ok: true, count: hooks.length, webhooks: hooks, summary: `${hooks.length} webhook(s)` };
    });
}

module.exports = { register };
