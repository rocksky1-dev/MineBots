'use strict';

/** Moderation, roles, channels, messages, invites, emojis & threads tools. */
function register(add, h) {
  const {
    findMember, findChannel, findRole, resolveColor, resolveEmoji,
    permNameList, resolvePermOverwrites, clamp, normalize, EmbedBuilder,
    PermissionFlagsBits, ChannelType, fs, path, emojisDir,
  } = h;
  const C = 'Moderation';
  const actorOf = (ctx) => ctx.actorTag || 'MineBots AI Agent';

  // ---------- punishments ----------
  add('timeout_user', C, 'Timeout (mute) a Discord user for N minutes.',
    { user: 'user id/name/mention', minutes: 'number (default 10)', reason: 'optional reason' },
    async (ctx, a) => {
      const m = await findMember(ctx.guild, a.user);
      if (!m) return { ok: false, error: 'Member not found.' };
      const mins = clamp(a.minutes, 1, 40320, 10);
      await m.timeout(mins * 60 * 1000, a.reason || actorOf(ctx));
      return { ok: true, user: m.user.tag || m.user.username, minutes: mins, reason: a.reason || '', summary: `${m.user.username} timed out for ${mins}m` };
    });

  add('untimeout_user', C, 'Remove timeout from a Discord user.',
    { user: 'user id/name/mention' },
    async (ctx, a) => {
      const m = await findMember(ctx.guild, a.user);
      if (!m) return { ok: false, error: 'Member not found.' };
      await m.timeout(null, 'MineBots AI Agent untimeout');
      return { ok: true, user: m.user.tag || m.user.username, summary: `Timeout removed for ${m.user.username}` };
    });

  add('kick_user', C, 'Kick a member from the Discord server.',
    { user: 'user id/name/mention', reason: 'optional reason' },
    async (ctx, a) => {
      const m = await findMember(ctx.guild, a.user);
      if (!m) return { ok: false, error: 'Member not found.' };
      await m.kick(a.reason || actorOf(ctx));
      return { ok: true, user: m.user.tag || m.user.username, summary: `${m.user.username} kicked` };
    });

  add('ban_user', C, 'Ban a member from the Discord server (optionally delete recent messages).',
    { user: 'user id/name/mention', reason: 'optional reason', deleteMessageSeconds: 'number (0-604800, default 0)' },
    async (ctx, a) => {
      const m = await findMember(ctx.guild, a.user);
      if (!m) return { ok: false, error: 'Member not found.' };
      await m.ban({ reason: a.reason || actorOf(ctx), deleteMessageSeconds: clamp(a.deleteMessageSeconds, 0, 604800, 0) });
      return { ok: true, user: m.user.tag || m.user.username, summary: `${m.user.username} banned` };
    });

  add('unban_user', C, 'Unban a user by ID or username#tag.',
    { user: 'user id or username' },
    async (ctx, a) => {
      const raw = String(a.user || '').replace(/[<@!>]/g, '').trim();
      let userId = /^\d{17,20}$/.test(raw) ? raw : null;
      if (!userId) {
        const bans = await ctx.guild.bans.fetch();
        const hit = [...bans.values()].find((b) => normalize(b.user.username) === normalize(raw) || normalize(b.user.tag) === normalize(raw));
        if (hit) userId = hit.user.id;
      }
      if (!userId) return { ok: false, error: 'User is not banned / not found.' };
      await ctx.guild.bans.remove(userId, a.reason || actorOf(ctx));
      return { ok: true, userId, summary: `Unbanned ${userId}` };
    });

  add('softban_user', C, 'Softban a user (ban + unban to delete their recent messages).',
    { user: 'user id/name/mention', reason: 'optional reason', deleteMessageSeconds: 'number (default 604800)' },
    async (ctx, a) => {
      const m = await findMember(ctx.guild, a.user);
      if (!m) return { ok: false, error: 'Member not found.' };
      const secs = clamp(a.deleteMessageSeconds, 0, 604800, 604800);
      await ctx.guild.members.ban(m.id, { reason: a.reason || actorOf(ctx), deleteMessageSeconds: secs });
      await ctx.guild.bans.remove(m.id, 'Softban complete').catch(() => {});
      return { ok: true, user: m.user.tag || m.user.username, summary: `Softbanned ${m.user.username}` };
    });

  add('warn_user', C, 'Issue and store a warning for a Discord member (and optionally DM them).',
    { user: 'user id/name/mention', reason: 'warning reason', dm: 'boolean optional (default true)' },
    async (ctx, a) => {
      const m = await findMember(ctx.guild, a.user);
      if (!m) return { ok: false, error: 'Member not found.' };
      const arr = h.warnings.get(m.id) || [];
      arr.push({ reason: a.reason || 'Rule violation', by: actorOf(ctx), at: Date.now() });
      h.warnings.set(m.id, arr);
      if (a.dm !== false && a.dm !== 'false') {
        await m.send(`⚠️ **Warning in ${ctx.guild.name}:** ${a.reason || 'Please follow server rules.'} (Total warnings: ${arr.length})`).catch(() => {});
      }
      return { ok: true, user: m.user.tag || m.user.username, totalWarnings: arr.length, summary: `Warning #${arr.length} issued to ${m.user.username}` };
    });

  add('get_warnings', C, 'Check stored warnings for a Discord user.',
    { user: 'user id/name/mention' },
    async (ctx, a) => {
      const m = await findMember(ctx.guild, a.user);
      if (!m) return { ok: false, error: 'Member not found.' };
      const list = h.warnings.get(m.id) || [];
      return { ok: true, user: m.user.tag || m.user.username, warnings: list, summary: `${m.user.username} has ${list.length} warning(s)` };
    });

  add('clear_warnings', C, 'Clear all stored warnings for a Discord user.',
    { user: 'user id/name/mention' },
    async (ctx, a) => {
      const m = await findMember(ctx.guild, a.user);
      if (!m) return { ok: false, error: 'Member not found.' };
      const n = (h.warnings.get(m.id) || []).length;
      h.warnings.delete(m.id);
      return { ok: true, user: m.user.tag || m.user.username, cleared: n, summary: `Cleared ${n} warning(s) for ${m.user.username}` };
    });

  add('delete_warning', C, 'Delete one warning from a user by its 1-based index.',
    { user: 'user id/name/mention', index: 'warning number (1 = oldest)' },
    async (ctx, a) => {
      const m = await findMember(ctx.guild, a.user);
      if (!m) return { ok: false, error: 'Member not found.' };
      const arr = h.warnings.get(m.id) || [];
      const i = Number(a.index) - 1;
      if (!Number.isInteger(i) || i < 0 || i >= arr.length) return { ok: false, error: `Invalid index. ${m.user.username} has ${arr.length} warning(s).` };
      const [removed] = arr.splice(i, 1);
      h.warnings.set(m.id, arr);
      return { ok: true, removed: removed.reason, remaining: arr.length, summary: `Removed warning #${i + 1}; ${arr.length} left` };
    });

  add('all_warnings', C, 'List every user that has stored warnings.',
    {}, async (ctx) => {
      const out = [];
      for (const [id, arr] of h.warnings.entries()) {
        if (arr.length) out.push({ userId: id, warnings: arr.length, last: arr[arr.length - 1].reason });
      }
      return { ok: true, count: out.length, users: out, summary: `${out.length} user(s) with warnings` };
    });

  add('add_note', C, 'Add a private staff note about a Discord member.',
    { user: 'user id/name/mention', text: 'note text' },
    async (ctx, a) => {
      const m = await findMember(ctx.guild, a.user);
      if (!m) return { ok: false, error: 'Member not found.' };
      if (!a.text) return { ok: false, error: 'Note text required.' };
      const arr = h.notes.get(m.id) || [];
      arr.push({ text: String(a.text).slice(0, 500), by: actorOf(ctx), at: Date.now() });
      h.notes.set(m.id, arr);
      return { ok: true, user: m.user.tag || m.user.username, totalNotes: arr.length, summary: `Note added for ${m.user.username}` };
    });

  add('get_notes', C, 'Read stored staff notes about a Discord member.',
    { user: 'user id/name/mention' },
    async (ctx, a) => {
      const m = await findMember(ctx.guild, a.user);
      if (!m) return { ok: false, error: 'Member not found.' };
      const list = h.notes.get(m.id) || [];
      return { ok: true, user: m.user.tag || m.user.username, notes: list, summary: `${list.length} note(s) for ${m.user.username}` };
    });

  add('clear_notes', C, 'Clear all staff notes about a Discord member.',
    { user: 'user id/name/mention' },
    async (ctx, a) => {
      const m = await findMember(ctx.guild, a.user);
      if (!m) return { ok: false, error: 'Member not found.' };
      const n = (h.notes.get(m.id) || []).length;
      h.notes.delete(m.id);
      return { ok: true, cleared: n, summary: `Cleared ${n} note(s) for ${m.user.username}` };
    });

  // ---------- message management ----------
  add('delete_message', C, 'Delete a single message by ID in a channel.',
    { channel: 'optional channel id/name', messageId: 'message ID to delete' },
    async (ctx, a) => {
      const ch = a.channel ? await findChannel(ctx.guild, a.channel) : ctx.channel;
      if (!ch || !ch.messages) return { ok: false, error: 'Text channel not found.' };
      const msg = await ch.messages.fetch(String(a.messageId || '').trim()).catch(() => null);
      if (!msg) return { ok: false, error: 'Message not found in that channel.' };
      await msg.delete();
      return { ok: true, channel: ch.name, author: msg.author?.tag || msg.author?.id, summary: `Deleted message from ${msg.author?.username || 'unknown'} in #${ch.name}` };
    });

  add('clear_messages', C, 'Bulk delete recent messages in a channel (1-100).',
    { channel: 'optional channel id/name', amount: 'number 1-100 (default 5)' },
    async (ctx, a) => {
      const ch = a.channel ? await findChannel(ctx.guild, a.channel) : ctx.channel;
      if (!ch || !ch.bulkDelete) return { ok: false, error: 'Text channel not found.' };
      const n = clamp(a.amount, 1, 100, 5);
      const deleted = await ch.bulkDelete(n, true);
      return { ok: true, channel: ch.name, deleted: deleted.size, summary: `Deleted ${deleted.size} message(s) in #${ch.name}` };
    });

  add('purge_user_messages', C, 'Bulk delete recent messages from one user in a channel (max 50).',
    { user: 'user id/name/mention', channel: 'optional channel id/name', amount: 'number 1-50 (default 20)' },
    async (ctx, a) => {
      const m = await findMember(ctx.guild, a.user);
      if (!m) return { ok: false, error: 'Member not found.' };
      const ch = a.channel ? await findChannel(ctx.guild, a.channel) : ctx.channel;
      if (!ch || !ch.bulkDelete) return { ok: false, error: 'Text channel not found.' };
      const fetched = await ch.messages.fetch({ limit: 100 });
      const mine = fetched.filter((x) => x.author?.id === m.id).first(clamp(a.amount, 1, 50, 20));
      if (!mine.length) return { ok: true, deleted: 0, summary: `No recent messages from ${m.user.username}` };
      const deleted = await ch.bulkDelete(mine, true);
      return { ok: true, channel: ch.name, deleted: deleted.size, user: m.user.tag || m.user.username, summary: `Deleted ${deleted.size} message(s) from ${m.user.username}` };
    });

  add('edit_message', C, 'Edit one of the bot\'s own messages.',
    { channel: 'optional channel id/name', messageId: 'message ID', content: 'new text', embedTitle: 'optional embed title', embedDescription: 'optional embed description' },
    async (ctx, a) => {
      const ch = a.channel ? await findChannel(ctx.guild, a.channel) : ctx.channel;
      if (!ch || !ch.messages) return { ok: false, error: 'Text channel not found.' };
      const msg = await ch.messages.fetch(String(a.messageId || '')).catch(() => null);
      if (!msg) return { ok: false, error: 'Message not found.' };
      const me = h.getClient(ctx)?.user?.id;
      if (me && msg.author?.id !== me) return { ok: false, error: 'I can only edit my own messages.' };
      const payload = {};
      if (a.content !== undefined) payload.content = String(a.content).slice(0, 1900);
      if (a.embedTitle || a.embedDescription) {
        payload.embeds = [new EmbedBuilder().setColor(0x1677ff).setTitle(String(a.embedTitle || 'MineBots')).setDescription(String(a.embedDescription || a.content || '')).setTimestamp()];
        if (a.embedTitle && a.embedDescription) delete payload.content;
      }
      await msg.edit(payload);
      return { ok: true, channel: ch.name, summary: `Edited message in #${ch.name}` };
    });

  add('add_reaction', C, 'Add a reaction (unicode or custom emoji) to a message.',
    { channel: 'optional channel id/name', messageId: 'message ID', emoji: 'emoji unicode or name/id' },
    async (ctx, a) => {
      const ch = a.channel ? await findChannel(ctx.guild, a.channel) : ctx.channel;
      if (!ch || !ch.messages) return { ok: false, error: 'Text channel not found.' };
      const msg = await ch.messages.fetch(String(a.messageId || '')).catch(() => null);
      if (!msg) return { ok: false, error: 'Message not found.' };
      const em = await resolveEmoji(ctx.guild, a.emoji);
      if (!em) return { ok: false, error: 'Emoji not found.' };
      await msg.react(em);
      return { ok: true, emoji: a.emoji, summary: `Reacted ${a.emoji} on message` };
    });

  add('pin_message', C, 'Pin a message in a channel.',
    { channel: 'optional channel id/name', messageId: 'message ID', reason: 'optional reason' },
    async (ctx, a) => {
      const ch = a.channel ? await findChannel(ctx.guild, a.channel) : ctx.channel;
      if (!ch || !ch.messages) return { ok: false, error: 'Text channel not found.' };
      const msg = await ch.messages.fetch(String(a.messageId || '')).catch(() => null);
      if (!msg) return { ok: false, error: 'Message not found.' };
      await msg.pin(a.reason || actorOf(ctx));
      return { ok: true, channel: ch.name, messageId: msg.id, summary: `Pinned a message in #${ch.name}` };
    });

  add('unpin_message', C, 'Unpin a message in a channel.',
    { channel: 'optional channel id/name', messageId: 'message ID' },
    async (ctx, a) => {
      const ch = a.channel ? await findChannel(ctx.guild, a.channel) : ctx.channel;
      if (!ch || !ch.messages) return { ok: false, error: 'Text channel not found.' };
      const msg = await ch.messages.fetch(String(a.messageId || '')).catch(() => null);
      if (!msg) return { ok: false, error: 'Message not found.' };
      await msg.unpin();
      return { ok: true, channel: ch.name, messageId: msg.id, summary: `Unpinned a message in #${ch.name}` };
    });

  add('send_message', C, 'Send a plain message to a Discord channel.',
    { channel: 'channel id/name (default current)', message: 'text content' },
    async (ctx, a) => {
      if (a.channel && /^(dm|dms|direct|inbox|me|mujhe|mere)$/i.test(String(a.channel).trim())) {
        return { ok: false, error: 'That is a DM target — use dm_user with the real username instead of send_message.' };
      }
      const ch = a.channel ? await findChannel(ctx.guild, a.channel) : ctx.channel;
      if (!ch || !ch.isTextBased?.()) return { ok: false, error: 'Text channel not found.' };
      if (!a.message) return { ok: false, error: 'Message text required.' };
      const sent = await ch.send({ content: String(a.message).replace(/@(everyone|here)/gi, '@\u200beveryone').slice(0, 1900), allowedMentions: { parse: ['users'] } });
      return { ok: true, channel: ch.name, messageId: sent.id, summary: `Message sent in #${ch.name}` };
    });

  add('announce', C, 'Post a styled MineBots announcement embed to a channel.',
    { channel: 'channel id/name (default current)', title: 'embed title', message: 'embed body', color: 'optional hex/name (default brand blue)' },
    async (ctx, a) => {
      const ch = a.channel ? await findChannel(ctx.guild, a.channel) : ctx.channel;
      if (!ch || !ch.isTextBased?.()) return { ok: false, error: 'Text channel not found.' };
      if (!a.message && !a.title) return { ok: false, error: 'Title or message required.' };
      await ch.send({
        embeds: [new EmbedBuilder().setColor(resolveColor(a.color, 0x1677ff))
          .setTitle(String(a.title || 'MineBots Announcement').slice(0, 200))
          .setDescription(String(a.message || '').slice(0, 3900))
          .setFooter({ text: `MineBots Announcement • ${actorOf(ctx)}` }).setTimestamp()],
        allowedMentions: { parse: [] },
      });
      return { ok: true, channel: ch.name, summary: `Announcement posted in #${ch.name}` };
    });

  add('dm_user', C, 'Send a direct message (DM) to a Discord user. Use user="me" or "rocksky1" to DM the owner who asked.',
    { user: 'user id/username/mention (use "me"/owner username for the caller)', message: 'message text' },
    async (ctx, a) => {
      const m = await findMember(ctx.guild, a.user, ctx);
      if (!m) return { ok: false, error: 'Member not found.' };
      if (ctx.client && ctx.client.user && m.id === ctx.client.user.id) {
        return { ok: false, error: 'Refusing to DM the bot itself. Pass the real user (e.g. "me" or "rocksky1").' };
      }
      if (!a.message) return { ok: false, error: 'Message required.' };
      try {
        await m.send(String(a.message).slice(0, 1900));
        return { ok: true, user: m.user.tag || m.user.username, delivered: true, summary: `DM delivered to ${m.user.username}` };
      } catch {
        return { ok: false, error: `${m.user.username} has DMs closed.` };
      }
    });

  add('dm_user_embed', C, 'Send a formatted embed DM to a Discord user.',
    { user: 'user id/name/mention', title: 'embed title', message: 'embed body', color: 'optional hex/name' },
    async (ctx, a) => {
      const m = await findMember(ctx.guild, a.user, ctx);
      if (!m) return { ok: false, error: 'Member not found.' };
      if (ctx.client && ctx.client.user && m.id === ctx.client.user.id) {
        return { ok: false, error: 'Refusing to DM the bot itself. Pass the real user (e.g. "me" or "rocksky1").' };
      }
      const emb = new EmbedBuilder().setColor(resolveColor(a.color, 0x1677ff))
        .setTitle(String(a.title || 'MineBots').slice(0, 200))
        .setDescription(String(a.message || '').slice(0, 3900))
        .setFooter({ text: 'MineBots • Official Notification' }).setTimestamp();
      try {
        await m.send({ embeds: [emb] });
        return { ok: true, user: m.user.tag || m.user.username, delivered: true, summary: `Embed DM delivered to ${m.user.username}` };
      } catch {
        return { ok: false, error: `${m.user.username} has DMs closed.` };
      }
    });

  add('mass_dm_role', C, 'DM every human member of a role (max 200, 500ms delay).',
    { role: 'role id/mention/name', title: 'optional embed title', message: 'message text' },
    async (ctx, a) => {
      const r = await findRole(ctx.guild, a.role);
      if (!r) return { ok: false, error: 'Role not found.' };
      if (!a.message) return { ok: false, error: 'Message required.' };
      const members = [...r.members.values()].filter((m) => !m.user.bot).slice(0, 200);
      let sent = 0; let failed = 0;
      for (const m of members) {
        try {
          await m.send({ embeds: [new EmbedBuilder().setColor(0x1677ff).setTitle(String(a.title || `Message from ${ctx.guild.name}`).slice(0, 200)).setDescription(String(a.message).slice(0, 3900)).setFooter({ text: 'MineBots • Official Notification' }).setTimestamp()] });
          sent += 1;
        } catch { failed += 1; }
        await new Promise((res) => setTimeout(res, 500));
      }
      return { ok: true, role: r.name, targeted: members.length, sent, failed, summary: `DM sent to ${sent}/${members.length} member(s) with role "${r.name}" (${failed} failed)` };
    },
    { ownerOnly: true });

  add('mass_dm_all', C, 'Owner-only: DM every human member of the server (optional role filter). Max 200 per run, 500ms delay.',
    { message: 'message text', title: 'optional embed title', role: 'optional role id/name/mention to filter recipients' },
    async (ctx, a) => {
      if (!a.message) return { ok: false, error: 'Message required.' };
      let fetched = null;
      try {
        fetched = await ctx.guild.members.fetch();
      } catch {
        return { ok: false, error: 'Could not fetch server members (Server Members Intent may be off).' };
      }
      let list = [...fetched.values()].filter((m) => m && m.user && !m.user.bot);
      if (a.role) {
        const r = await findRole(ctx.guild, a.role);
        if (!r) return { ok: false, error: 'Role not found.' };
        const roleMembers = r.members ? new Set(r.members.keys()) : new Set();
        list = list.filter((m) => roleMembers.has(m.id) || (m.roles && m.roles.cache && m.roles.cache.has(r.id)));
      }
      const total = list.length;
      const targets = list.slice(0, 200);
      let sent = 0; let failed = 0;
      for (const m of targets) {
        try {
          await m.send({
            embeds: [
              new EmbedBuilder()
                .setColor(0x1677ff)
                .setTitle(String(a.title || `Message from ${ctx.guild.name}`).slice(0, 200))
                .setDescription(String(a.message).slice(0, 3900))
                .setFooter({ text: 'MineBots • Official Notification • RockSky1' })
                .setTimestamp(),
            ],
          });
          sent += 1;
        } catch {
          failed += 1;
        }
        await new Promise((res) => setTimeout(res, 500));
      }
      return {
        ok: true,
        totalMembers: total,
        targeted: targets.length,
        sent,
        failed,
        skipped: Math.max(0, total - targets.length),
        summary: `DM sent to ${sent}/${targets.length} member(s)${total > targets.length ? ` (${total - targets.length} over the 200 cap skipped)` : ''} • ${failed} failed`,
      };
    },
    { ownerOnly: true });

  // ---------- channels & categories ----------
  add('lock_channel', C, 'Lock a text channel so @everyone cannot send messages.',
    { channel: 'optional channel id/name', reason: 'optional reason' },
    async (ctx, a) => {
      const ch = a.channel ? await findChannel(ctx.guild, a.channel) : ctx.channel;
      if (!ch || !ch.permissionOverwrites) return { ok: false, error: 'Channel not found.' };
      await ch.permissionOverwrites.edit(ctx.guild.roles.everyone, { SendMessages: false }, { reason: a.reason || actorOf(ctx) });
      return { ok: true, channel: ch.name, locked: true, summary: `Locked #${ch.name}` };
    });

  add('unlock_channel', C, 'Unlock a text channel so @everyone can send messages.',
    { channel: 'optional channel id/name' },
    async (ctx, a) => {
      const ch = a.channel ? await findChannel(ctx.guild, a.channel) : ctx.channel;
      if (!ch || !ch.permissionOverwrites) return { ok: false, error: 'Channel not found.' };
      await ch.permissionOverwrites.edit(ctx.guild.roles.everyone, { SendMessages: null }, { reason: actorOf(ctx) });
      return { ok: true, channel: ch.name, locked: false, summary: `Unlocked #${ch.name}` };
    });

  add('set_slowmode', C, 'Set slowmode seconds on a text channel (0 disables).',
    { channel: 'optional channel id/name', seconds: 'number 0-21600' },
    async (ctx, a) => {
      const ch = a.channel ? await findChannel(ctx.guild, a.channel) : ctx.channel;
      if (!ch || !ch.setRateLimitPerUser) return { ok: false, error: 'Channel not found.' };
      const sec = clamp(a.seconds, 0, 21600, 0);
      await ch.setRateLimitPerUser(sec, actorOf(ctx));
      return { ok: true, channel: ch.name, slowmodeSeconds: sec, summary: `Slowmode ${sec}s on #${ch.name}` };
    });

  add('set_channel_nsfw', C, 'Toggle the age-restricted (NSFW) flag on a channel.',
    { channel: 'optional channel id/name', nsfw: 'boolean (default true)' },
    async (ctx, a) => {
      const ch = a.channel ? await findChannel(ctx.guild, a.channel) : ctx.channel;
      if (!ch || !ch.setNSFW) return { ok: false, error: 'Channel not found.' };
      const val = !(a.nsfw === false || a.nsfw === 'false');
      await ch.setNSFW(val, actorOf(ctx));
      return { ok: true, channel: ch.name, nsfw: val, summary: `#${ch.name} NSFW=${val}` };
    });

  add('set_channel_topic', C, 'Set the topic of a text channel (empty string clears it).',
    { channel: 'optional channel id/name', topic: 'new channel topic' },
    async (ctx, a) => {
      const ch = a.channel ? await findChannel(ctx.guild, a.channel) : ctx.channel;
      if (!ch || !ch.setTopic) return { ok: false, error: 'Channel not found.' };
      const topic = String(a.topic ?? '').slice(0, 1024);
      await ch.setTopic(topic || null, actorOf(ctx));
      return { ok: true, channel: ch.name, summary: `Topic updated for #${ch.name}` };
    });

  add('create_channel', C, 'Create a new Discord text/voice/forum/announcement channel.',
    { name: 'channel name', type: 'text|voice|forum|announcement|stage (default text)', category: 'optional category id/name', topic: 'optional topic' },
    async (ctx, a) => {
      if (!a.name) return { ok: false, error: 'Channel name required.' };
      const map = { text: ChannelType.GuildText, voice: ChannelType.GuildVoice, forum: ChannelType.GuildForum, announcement: ChannelType.GuildAnnouncement, stage: ChannelType.GuildStageVoice };
      const type = map[normalize(a.type || 'text')] ?? ChannelType.GuildText;
      const parent = a.category ? await findChannel(ctx.guild, a.category) : null;
      const ch = await ctx.guild.channels.create({
        name: String(a.name).toLowerCase().replace(/\s+/g, '-').slice(0, 90),
        type, parent: parent ? parent.id : undefined, topic: a.topic || undefined, reason: actorOf(ctx),
      });
      return { ok: true, id: ch.id, name: ch.name, summary: `Created channel #${ch.name}` };
    });

  add('delete_channel', C, 'Delete a Discord channel permanently.',
    { channel: 'channel id/name', reason: 'optional reason' },
    async (ctx, a) => {
      if (!a.channel) return { ok: false, error: 'Channel is required.' };
      const ch = await findChannel(ctx.guild, a.channel);
      if (!ch) return { ok: false, error: 'Channel not found.' };
      const name = ch.name;
      await ch.delete(a.reason || actorOf(ctx));
      return { ok: true, deleted: true, summary: `Deleted channel #${name}` };
    },
    { ownerOnly: true });

  add('rename_channel', C, 'Rename an existing Discord channel.',
    { channel: 'channel id/name', newName: 'new name' },
    async (ctx, a) => {
      const ch = await findChannel(ctx.guild, a.channel);
      if (!ch) return { ok: false, error: 'Channel not found.' };
      const before = ch.name;
      await ch.setName(String(a.newName || ch.name).slice(0, 90), actorOf(ctx));
      return { ok: true, id: ch.id, name: ch.name, summary: `Renamed #${before} → #${ch.name}` };
    });

  add('move_channel', C, 'Move a channel into another category (or remove it from its category).',
    { channel: 'channel id/name', category: 'category id/name (omit or "none" to remove from category)' },
    async (ctx, a) => {
      const ch = await findChannel(ctx.guild, a.channel);
      if (!ch) return { ok: false, error: 'Channel not found.' };
      let parent = null;
      if (a.category && normalize(a.category) !== 'none') {
        parent = await findChannel(ctx.guild, a.category);
        if (!parent) return { ok: false, error: 'Category not found.' };
      }
      await ch.setParent(parent ? parent.id : null, { lockPermissions: false });
      return { ok: true, channel: ch.name, category: parent ? parent.name : null, summary: `Moved #${ch.name} ${parent ? `to "${parent.name}"` : 'out of its category'}` };
    });

  add('clone_channel', C, 'Clone a channel (same permissions/topic) with a new name.',
    { channel: 'channel id/name', name: 'optional new name (default "<name>-clone")' },
    async (ctx, a) => {
      const ch = await findChannel(ctx.guild, a.channel);
      if (!ch || !ch.clone) return { ok: false, error: 'Channel not found or cannot be cloned.' };
      const copy = await ch.clone({ reason: actorOf(ctx) });
      const name = String(a.name || `${ch.name}-clone`).slice(0, 90);
      await copy.setName(name).catch(() => {});
      return { ok: true, id: copy.id, name: copy.name, summary: `Cloned #${ch.name} → #${copy.name}` };
    });

  add('create_category', C, 'Create a new channel category.',
    { name: 'category name' },
    async (ctx, a) => {
      if (!a.name) return { ok: false, error: 'Category name required.' };
      const ch = await ctx.guild.channels.create({ name: String(a.name).slice(0, 90), type: ChannelType.GuildCategory, reason: actorOf(ctx) });
      return { ok: true, id: ch.id, name: ch.name, summary: `Created category "${ch.name}"` };
    });

  add('set_channel_permissions', C, 'Set allow/deny permissions for a role or member on a channel.',
    { channel: 'optional channel id/name', target: 'role or member id/mention/name', kind: 'role|member (auto-detected if omitted)', allow: 'comma list e.g. ViewChannel,SendMessages', deny: 'comma list e.g. SendMessages' },
    async (ctx, a) => {
      const ch = a.channel ? await findChannel(ctx.guild, a.channel) : ctx.channel;
      if (!ch || !ch.permissionOverwrites) return { ok: false, error: 'Channel not found.' };
      if (!a.target) return { ok: false, error: 'Target role or member required.' };
      let target = null; let kind = normalize(a.kind);
      if (kind !== 'member') {
        const r = await findRole(ctx.guild, a.target);
        if (r && !r.managed) { target = r; kind = 'role'; }
      }
      if (!target) {
        const m = await findMember(ctx.guild, a.target);
        if (m) { target = m; kind = 'member'; }
      }
      if (!target) return { ok: false, error: 'Role or member not found.' };
      const patch = resolvePermOverwrites(a.allow, a.deny);
      if (!Object.keys(patch).length) return { ok: false, error: 'Provide valid permission names in allow and/or deny.' };
      await ch.permissionOverwrites.edit(target, patch, { reason: actorOf(ctx) });
      return { ok: true, channel: ch.name, target: target.name || target.user?.username || target.id, kind, changed: Object.keys(patch), summary: `Updated ${Object.keys(patch).length} permission(s) for ${target.name || target.user?.username} on #${ch.name}` };
    },
    { ownerOnly: true });

  // ---------- roles ----------
  add('add_role', C, 'Give a role to a Discord member.',
    { user: 'user id/name/mention', role: 'role id/mention/name' },
    async (ctx, a) => {
      const m = await findMember(ctx.guild, a.user);
      const r = await findRole(ctx.guild, a.role);
      if (!m) return { ok: false, error: 'Member not found.' };
      if (!r) return { ok: false, error: 'Role not found.' };
      await m.roles.add(r, actorOf(ctx));
      return { ok: true, user: m.user.tag || m.user.username, role: r.name, summary: `Gave role "${r.name}" to ${m.user.username}` };
    });

  add('remove_role', C, 'Remove a role from a Discord member.',
    { user: 'user id/name/mention', role: 'role id/mention/name' },
    async (ctx, a) => {
      const m = await findMember(ctx.guild, a.user);
      const r = await findRole(ctx.guild, a.role);
      if (!m) return { ok: false, error: 'Member not found.' };
      if (!r) return { ok: false, error: 'Role not found.' };
      await m.roles.remove(r, actorOf(ctx));
      return { ok: true, user: m.user.tag || m.user.username, role: r.name, summary: `Removed role "${r.name}" from ${m.user.username}` };
    });

  add('create_role', C, 'Create a new Discord role.',
    { name: 'role name', color: 'optional hex/name', hoist: 'boolean (show separately)', mentionable: 'boolean', permissions: 'optional comma list e.g. ManageMessages,KickMembers' },
    async (ctx, a) => {
      if (!a.name) return { ok: false, error: 'Role name required.' };
      const perms = permNameList(a.permissions);
      const r = await ctx.guild.roles.create({
        name: String(a.name).slice(0, 100), color: resolveColor(a.color, 0x99aab5),
        hoist: Boolean(a.hoist), mentionable: Boolean(a.mentionable),
        permissions: perms.length ? perms : undefined, reason: actorOf(ctx),
      });
      return { ok: true, id: r.id, name: r.name, summary: `Created role "${r.name}"` };
    });

  add('delete_role', C, 'Delete a Discord role.',
    { role: 'role id/mention/name', reason: 'optional reason' },
    async (ctx, a) => {
      const r = await findRole(ctx.guild, a.role);
      if (!r) return { ok: false, error: 'Role not found.' };
      const name = r.name;
      await r.delete({ reason: a.reason || actorOf(ctx) });
      return { ok: true, deleted: true, summary: `Deleted role "${name}"` };
    },
    { ownerOnly: true });

  add('edit_role', C, 'Edit a role name, color, hoist or mentionable flag.',
    { role: 'role id/mention/name', name: 'optional new name', color: 'optional hex/name', hoist: 'optional boolean', mentionable: 'optional boolean' },
    async (ctx, a) => {
      const r = await findRole(ctx.guild, a.role);
      if (!r) return { ok: false, error: 'Role not found.' };
      const patch = {};
      if (a.name) patch.name = String(a.name).slice(0, 100);
      if (a.color !== undefined) patch.color = resolveColor(a.color, r.color);
      if (a.hoist !== undefined) patch.hoist = Boolean(a.hoist);
      if (a.mentionable !== undefined) patch.mentionable = Boolean(a.mentionable);
      if (!Object.keys(patch).length) return { ok: false, error: 'Nothing to change (give name, color, hoist or mentionable).' };
      await r.edit({ ...patch, reason: actorOf(ctx) });
      return { ok: true, role: r.name, changed: Object.keys(patch), summary: `Updated role "${r.name}" (${Object.keys(patch).join(', ')})` };
    });

  add('move_role', C, 'Move a role to a new position in the role hierarchy.',
    { role: 'role id/mention/name', position: 'number (0 = lowest)' },
    async (ctx, a) => {
      const r = await findRole(ctx.guild, a.role);
      if (!r) return { ok: false, error: 'Role not found.' };
      const pos = clamp(a.position, 1, 250, r.position);
      await r.setPosition(pos, { reason: actorOf(ctx) });
      return { ok: true, role: r.name, position: r.position, summary: `Moved role "${r.name}" to position ${r.position}` };
    },
    { ownerOnly: true });

  add('add_role_to_all', C, 'Give a role to every human member (optionally include bots).',
    { role: 'role id/mention/name', includeBots: 'boolean (default false)' },
    async (ctx, a) => {
      const r = await findRole(ctx.guild, a.role);
      if (!r) return { ok: false, error: 'Role not found.' };
      if (!r.editable) return { ok: false, error: `Role "${r.name}" is above my highest role.` };
      const members = await ctx.guild.members.fetch();
      let assigned = 0; let skipped = 0; let failed = 0;
      for (const m of members.values()) {
        if ((m.user.bot && !a.includeBots) || m.roles.cache.has(r.id)) { skipped += 1; continue; }
        try {
          await m.roles.add(r, 'MineBots bulk role assignment');
          assigned += 1;
          await new Promise((res) => setTimeout(res, 180));
        } catch { failed += 1; }
      }
      return { ok: true, role: r.name, total: members.size, assigned, skipped, failed, summary: `Role "${r.name}" assigned to ${assigned} member(s)` };
    },
    { ownerOnly: true });

  add('sync_member_roles', C, 'Give the Member auto-role to all existing human members in the server (creates the Member role if missing).',
    {}, async (ctx) => h.syncAllMembersRole(ctx.guild));

  add('sync_plan_role', C, 'Sync a member\'s MineBots plan role (Starter/Pro/Ultimate/Permanent) and remove other plan roles. Omit plan to auto-detect from their linked MineBots account.',
    { user: 'user id/name/mention', plan: 'optional: auto|starter|pro|ultimate|permanent|none' },
    async (ctx, a) => {
      if (!h.roleSync) return { ok: false, error: 'Role sync module unavailable.' };
      const m = await findMember(ctx.guild, a.user);
      if (!m) return { ok: false, error: 'Member not found.' };
      const rawPlan = String(a.plan || 'auto').trim().toLowerCase();
      let user;
      if (!rawPlan || rawPlan === 'auto' || rawPlan === 'linked' || rawPlan === 'detect') {
        const ov = await h.apiRequest('/api/admin/overview');
        const users = Array.isArray(ov.users) ? ov.users : [];
        const linked = users.find((u) => String(u.discordId || '') === m.id);
        if (!linked) {
          return { ok: false, error: `No linked MineBots account found for ${m.user.username}. Ask them to run /link with a code from their MineBots profile, or pass the plan explicitly.` };
        }
        user = linked;
      } else {
        const key = rawPlan === 'none' ? null : h.roleSync.resolvePlanKey(rawPlan);
        if (rawPlan !== 'none' && !key) return { ok: false, error: 'Unknown plan. Use auto, starter, pro, ultimate, permanent or none.' };
        user = { planActive: Boolean(key), planId: key, isPermanent: key === 'permanent' };
      }
      const res = await h.roleSync.syncPlanRoles(ctx.guild, m, user);
      if (!res.ok) return { ok: false, error: res.error || 'Plan role sync failed.' };
      const removedNote = res.removed && res.removed.length ? `, removed: ${res.removed.join(', ')}` : '';
      return {
        ok: true,
        user: m.user.username,
        plan: res.planKey,
        role: res.roleName,
        added: res.added,
        removed: res.removed || [],
        summary: res.roleName
          ? `Synced plan role "${res.roleName}" for ${m.user.username}${res.added ? ' (assigned)' : ''}${removedNote}`
          : `Removed all plan roles from ${m.user.username}`,
      };
    });

  add('set_nickname', C, 'Change a member server nickname.',
    { user: 'user id/name/mention', nickname: 'new nickname' },
    async (ctx, a) => {
      const m = await findMember(ctx.guild, a.user);
      if (!m) return { ok: false, error: 'Member not found.' };
      await m.setNickname(String(a.nickname || '').slice(0, 32) || null, actorOf(ctx));
      return { ok: true, user: m.user.tag || m.user.username, nickname: m.nickname, summary: `Nickname set to "${m.nickname || m.user.username}"` };
    });

  add('reset_nickname', C, 'Reset a member nickname back to their username.',
    { user: 'user id/name/mention' },
    async (ctx, a) => {
      const m = await findMember(ctx.guild, a.user);
      if (!m) return { ok: false, error: 'Member not found.' };
      await m.setNickname(null, actorOf(ctx));
      return { ok: true, user: m.user.tag || m.user.username, summary: `Nickname reset for ${m.user.username}` };
    });

  // ---------- invites, emojis, alerts, welcome ----------
  add('create_invite', C, 'Create an invite link for a channel.',
    { channel: 'optional channel id/name', maxAge: 'seconds (0 = never, default 86400)', maxUses: 'number (0 = unlimited)', unique: 'boolean' },
    async (ctx, a) => {
      const ch = a.channel ? await findChannel(ctx.guild, a.channel) : ctx.channel;
      if (!ch || !ch.createInvite) return { ok: false, error: 'Channel not found.' };
      const inv = await ch.createInvite({ maxAge: clamp(a.maxAge, 0, 2592000, 86400), maxUses: clamp(a.maxUses, 0, 100, 0), unique: Boolean(a.unique), reason: actorOf(ctx) });
      return { ok: true, code: inv.code, url: inv.url, channel: ch.name, summary: `Invite created: ${inv.url}` };
    });

  add('delete_invite', C, 'Delete/revoke an invite by its code or URL.',
    { code: 'invite code or URL' },
    async (ctx, a) => {
      const code = String(a.code || '').trim().split('/').pop();
      if (!code) return { ok: false, error: 'Invite code required.' };
      const invites = await ctx.guild.invites.fetch();
      const inv = invites.get(code);
      if (!inv) return { ok: false, error: 'Invite not found in this server.' };
      await inv.delete(actorOf(ctx));
      return { ok: true, code, summary: `Invite ${code} revoked` };
    });

  add('create_emoji', C, 'Create a custom emoji from a URL or a bundled emoji name.',
    { name: 'emoji name (2-32 chars)', url: 'optional image URL', bundled: 'optional bundled file name from emojis folder' },
    async (ctx, a) => {
      if (!a.name) return { ok: false, error: 'Emoji name required.' };
      const cleanName = String(a.name).replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 32);
      let attachment = null;
      if (a.url) {
        const res = await fetch(String(a.url));
        if (!res.ok) return { ok: false, error: `Could not download image (HTTP ${res.status}).` };
        attachment = Buffer.from(await res.arrayBuffer());
      } else if (a.bundled) {
        const file = fs.readdirSync(emojisDir).find((f) => path.parse(f).name.toLowerCase() === normalize(a.bundled));
        if (!file) return { ok: false, error: 'Bundled emoji file not found.' };
        attachment = path.join(emojisDir, file);
      }
      if (!attachment) return { ok: false, error: 'Provide url or bundled emoji name.' };
      const e = await ctx.guild.emojis.create({ attachment, name: cleanName, reason: actorOf(ctx) });
      return { ok: true, id: e.id, name: e.name, summary: `Emoji :${e.name}: created` };
    });

  add('delete_emoji', C, 'Delete a custom server emoji by name or ID.',
    { emoji: 'emoji name or id' },
    async (ctx, a) => {
      const raw = String(a.emoji || '').replace(/[<>:]/g, '').trim();
      const emojis = await ctx.guild.emojis.fetch();
      const e = emojis.get(raw) || [...emojis.values()].find((x) => normalize(x.name) === normalize(raw) || raw.endsWith(`:${x.id}`));
      if (!e) return { ok: false, error: 'Emoji not found.' };
      const name = e.name;
      await e.delete(actorOf(ctx));
      return { ok: true, deleted: true, summary: `Emoji :${name}: deleted` };
    });

  add('upload_emojis', C, 'Upload all bundled MineBots custom emojis (emojis/ folder) to the server, skipping existing ones.',
    {}, async (ctx) => {
      if (!fs.existsSync(emojisDir)) return { ok: false, error: 'emojis folder missing.' };
      const files = fs.readdirSync(emojisDir).filter((f) => /\.(png|gif)$/i.test(f));
      const existing = await ctx.guild.emojis.fetch();
      const names = new Set(existing.map((e) => (e.name || '').toLowerCase()));
      let added = 0; let skipped = 0; const errors = [];
      for (const f of files) {
        const name = path.parse(f).name;
        if (names.has(name.toLowerCase())) { skipped += 1; continue; }
        try {
          await ctx.guild.emojis.create({ attachment: path.join(emojisDir, f), name });
          added += 1;
          await new Promise((r) => setTimeout(r, 650));
        } catch (err) { errors.push(name); }
      }
      return { ok: true, total: files.length, added, skipped, failed: errors.length, summary: `Uploaded ${added} emoji(s), ${skipped} already existed` };
    });

  add('test_welcome', C, 'Trigger a welcome channel ping, GIF, and DM preview for the actor.',
    {}, async (ctx) => {
      if (!ctx.member) return { ok: false, error: 'No member context.' };
      const r = await h.sendWelcomeFlow(ctx.member, { sendDm: true, sendChannel: true });
      return { ok: true, ...r, summary: `Welcome test: channel ${r.chResult}, DM ${r.dmResult}` };
    });

  add('mod_alert', C, 'Send a proof/moderation alert embed to the mod alert channel.',
    { title: 'alert title', report: 'detailed evidence/report', severity: 'low|medium|high' },
    async (ctx, a) => {
      const ch = await h.getModLogChannel(ctx.guild);
      if (!ch) return { ok: false, error: 'No mod alert channel found.' };
      const color = a.severity === 'high' ? 0xef4444 : a.severity === 'medium' ? 0xf59e0b : 0x1677ff;
      await ch.send({ embeds: [new EmbedBuilder().setColor(color).setTitle(`🚨 ${String(a.title || 'Mod Alert').slice(0, 180)}`).setDescription(String(a.report || '').slice(0, 3900)).setFooter({ text: `MineBots AI Report • ${actorOf(ctx)}` }).setTimestamp()], allowedMentions: { parse: [] } });
      return { ok: true, channel: ch.name, summary: `Mod alert sent to #${ch.name}` };
    });

  // ---------- threads ----------
  add('create_thread', C, 'Create a thread in a text/forum channel (optionally post a starter message).',
    { name: 'thread name', channel: 'optional channel id/name (default current)', message: 'optional starter message' },
    async (ctx, a) => {
      if (!a.name) return { ok: false, error: 'Thread name required.' };
      const ch = a.channel ? await findChannel(ctx.guild, a.channel) : ctx.channel;
      if (!ch) return { ok: false, error: 'Channel not found.' };
      if (ch.type === ChannelType.GuildForum) {
        const thread = await ch.threads.create({ name: String(a.name).slice(0, 100), message: { content: String(a.message || a.name).slice(0, 1900) }, reason: actorOf(ctx) });
        return { ok: true, id: thread.id, name: thread.name, summary: `Forum post "${thread.name}" created` };
      }
      if (!ch.threads) return { ok: false, error: 'Channel does not support threads.' };
      const thread = await ch.threads.create({ name: String(a.name).slice(0, 100), autoArchiveDuration: 1440, reason: actorOf(ctx) });
      if (a.message) await thread.send({ content: String(a.message).slice(0, 1900), allowedMentions: { parse: [] } }).catch(() => {});
      return { ok: true, id: thread.id, name: thread.name, summary: `Thread "${thread.name}" created` };
    });

  add('archive_thread', C, 'Archive a thread (default: current thread/channel).',
    { thread: 'optional thread id/name (default current channel)' },
    async (ctx, a) => {
      const th = a.thread ? await findChannel(ctx.guild, a.thread) : ctx.channel;
      if (!th || !th.isThread?.()) return { ok: false, error: 'Thread not found.' };
      await th.setArchived(true, actorOf(ctx));
      return { ok: true, thread: th.name, summary: `Archived thread "${th.name}"` };
    });

  add('lock_thread', C, 'Lock a thread so only moderators can send messages.',
    { thread: 'optional thread id/name (default current channel)' },
    async (ctx, a) => {
      const th = a.thread ? await findChannel(ctx.guild, a.thread) : ctx.channel;
      if (!th || !th.isThread?.()) return { ok: false, error: 'Thread not found.' };
      await th.setLocked(true, actorOf(ctx));
      return { ok: true, thread: th.name, summary: `Locked thread "${th.name}"` };
    });

  add('list_threads', C, 'List active and recent archived threads in a channel.',
    { channel: 'optional channel id/name (default current channel)' },
    async (ctx, a) => {
      const ch = a.channel ? await findChannel(ctx.guild, a.channel) : ctx.channel;
      if (!ch || !ch.threads) return { ok: false, error: 'Channel does not support threads.' };
      const active = await ch.threads.fetchActive().catch(() => null);
      const archived = await ch.threads.fetchArchived({ limit: 15 }).catch(() => null);
      const map = (t) => ({ id: t.id, name: t.name, archived: t.archived, locked: t.locked, parentId: t.parentId });
      const act = active ? [...active.threads.values()].map(map) : [];
      const arc = archived ? [...archived.threads.values()].map(map) : [];
      return { ok: true, channel: ch.name, active: act, archived: arc, summary: `${act.length} active, ${arc.length} archived thread(s) in #${ch.name}` };
    });
}

module.exports = { register };
