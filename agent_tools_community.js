'use strict';

/** Voice, events, tickets/giveaways/status (via extras), AI memory & utility tools. */
function register(add, h) {
  const {
    findMember, findChannel, findRole, getExtras, memory, saveMemory,
    normalize, clamp, EmbedBuilder, PermissionFlagsBits, ChannelType, crypto, fs,
  } = h;
  const actorOf = (ctx) => ctx.actorTag || 'MineBots AI Agent';
  const ex = () => {
    try {
      return typeof getExtras === 'function' ? getExtras() : null;
    } catch {
      return null;
    }
  };

  // ---------------- Voice ----------------
  const V = 'Voice & Events';
  add('move_member_voice', V, 'Move a member to another voice channel.',
    { user: 'user id/name/mention', channel: 'target voice channel id/name' },
    async (ctx, a) => {
      const m = await findMember(ctx.guild, a.user);
      if (!m) return { ok: false, error: 'Member not found.' };
      if (!m.voice?.channelId) return { ok: false, error: `${m.user.username} is not in a voice channel.` };
      const ch = await findChannel(ctx.guild, a.channel);
      if (!ch || !ch.isVoiceBased?.()) return { ok: false, error: 'Voice channel not found.' };
      await m.voice.setChannel(ch, a.reason || actorOf(ctx));
      return { ok: true, user: m.user.tag || m.user.username, channel: ch.name, summary: `Moved ${m.user.username} to "${ch.name}"` };
    });

  add('disconnect_member_voice', V, 'Disconnect a member from voice.',
    { user: 'user id/name/mention', reason: 'optional reason' },
    async (ctx, a) => {
      const m = await findMember(ctx.guild, a.user);
      if (!m) return { ok: false, error: 'Member not found.' };
      if (!m.voice?.channelId) return { ok: false, error: `${m.user.username} is not in a voice channel.` };
      const where = m.voice.channel?.name || 'voice';
      await m.voice.disconnect(a.reason || actorOf(ctx));
      return { ok: true, user: m.user.tag || m.user.username, summary: `Disconnected ${m.user.username} from "${where}"` };
    });

  add('mute_member_voice', V, 'Server-mute or unmute a member in voice.',
    { user: 'user id/name/mention', mute: 'boolean (default true)' },
    async (ctx, a) => {
      const m = await findMember(ctx.guild, a.user);
      if (!m) return { ok: false, error: 'Member not found.' };
      if (!m.voice?.channelId) return { ok: false, error: `${m.user.username} is not in a voice channel.` };
      const val = !(a.mute === false || a.mute === 'false');
      await m.voice.setMute(val, actorOf(ctx));
      return { ok: true, user: m.user.tag || m.user.username, muted: val, summary: `${val ? 'Server-muted' : 'Unmuted'} ${m.user.username}` };
    });

  add('deafen_member_voice', V, 'Server-deafen or undeafen a member in voice.',
    { user: 'user id/name/mention', deafen: 'boolean (default true)' },
    async (ctx, a) => {
      const m = await findMember(ctx.guild, a.user);
      if (!m) return { ok: false, error: 'Member not found.' };
      if (!m.voice?.channelId) return { ok: false, error: `${m.user.username} is not in a voice channel.` };
      const val = !(a.deafen === false || a.deafen === 'false');
      await m.voice.setDeaf(val, actorOf(ctx));
      return { ok: true, user: m.user.tag || m.user.username, deafened: val, summary: `${val ? 'Server-deafened' : 'Undeafened'} ${m.user.username}` };
    });

  add('create_event', V, 'Create a scheduled server event (voice or external location).',
    { name: 'event name', start: 'ISO date/time e.g. 2026-12-31T18:00:00Z', end: 'optional ISO end time', description: 'optional description', channel: 'optional voice channel id/name (external event if omitted)', location: 'external location text (if no channel)' },
    async (ctx, a) => {
      if (!a.name) return { ok: false, error: 'Event name required.' };
      const start = new Date(a.start);
      if (Number.isNaN(start.getTime())) return { ok: false, error: 'Invalid start time. Use ISO format like 2026-12-31T18:00:00Z.' };
      const end = a.end ? new Date(a.end) : null;
      if (end && Number.isNaN(end.getTime())) return { ok: false, error: 'Invalid end time.' };
      const ch = a.channel ? await findChannel(ctx.guild, a.channel) : null;
      if (a.channel && (!ch || !ch.isVoiceBased?.())) return { ok: false, error: 'Voice channel not found.' };
      const ev = await ctx.guild.scheduledEvents.create({
        name: String(a.name).slice(0, 100),
        description: a.description ? String(a.description).slice(0, 1000) : undefined,
        scheduledStartTime: end ? start.toISOString() : start.toISOString(),
        scheduledEndTime: end ? end.toISOString() : new Date(start.getTime() + 3600000).toISOString(),
        privacyLevel: h.GuildScheduledEventPrivacyLevel.GuildOnly,
        entityType: ch ? h.GuildScheduledEventEntityType.Voice : h.GuildScheduledEventEntityType.External,
        channel: ch || undefined,
        entityMetadata: ch ? undefined : { location: String(a.location || 'MineBots Discord').slice(0, 100) },
        reason: actorOf(ctx),
      }).catch(async (err) => {
        // End time must be after start; retry without explicit end if caller passed something odd
        throw err;
      });
      return { ok: true, id: ev.id, name: ev.name, start: start.toISOString(), url: ev.url || null, summary: `Event "${ev.name}" scheduled for ${start.toISOString()}` };
    });

  add('list_events', V, 'List scheduled server events.',
    {}, async (ctx) => {
      const evs = await ctx.guild.scheduledEvents.fetch();
      const events = [...evs.values()].map((e) => ({ id: e.id, name: e.name, status: e.status, start: e.scheduledStartAt, end: e.scheduledEndAt, channel: e.channel?.name || null, location: e.entityMetadata?.location || null, url: e.url || null }));
      return { ok: true, count: events.length, events, summary: `${events.length} scheduled event(s)` };
    });

  add('cancel_event', V, 'Cancel/delete a scheduled server event by name or ID.',
    { event: 'event name or ID' },
    async (ctx, a) => {
      const evs = await ctx.guild.scheduledEvents.fetch();
      const q = normalize(a.event);
      const ev = evs.get(String(a.event || '')) || [...evs.values()].find((e) => normalize(e.name) === q || normalize(e.name).includes(q));
      if (!ev) return { ok: false, error: 'Event not found.' };
      const name = ev.name;
      await ev.delete();
      return { ok: true, deleted: true, summary: `Cancelled event "${name}"` };
    });

  // ---------------- Tickets / Giveaways / Status ----------------
  const T = 'Tickets & Giveaways';
  add('create_giveaway', T, 'Start a giveaway with entry button in a channel.',
    { prize: 'prize text', minutes: 'duration in minutes (default 60)', winners: 'number of winners (default 1)', channel: 'optional channel id/name (default current)' },
    async (ctx, a) => {
      const e = ex();
      if (!e) return { ok: false, error: 'Extras module unavailable.' };
      if (!a.prize) return { ok: false, error: 'Prize is required.' };
      const ch = a.channel ? await findChannel(ctx.guild, a.channel) : ctx.channel;
      const r = await e.createGiveaway(ctx.guild, { prize: a.prize, winners: clamp(a.winners, 1, 20, 1), minutes: clamp(a.minutes, 1, 10080, 60), channel: ch || ctx.channel, hostId: ctx.actorId || ctx.member?.id });
      if (!r.ok) return { ok: false, error: r.error || 'Could not create giveaway.' };
      return { ok: true, id: r.giveaway.id, prize: r.giveaway.prize, channel: r.channel.name, endsAt: r.giveaway.endsAt, summary: `Giveaway "${r.giveaway.prize}" started in #${r.channel.name} (ID ${r.giveaway.id})` };
    });

  add('end_giveaway', T, 'End a giveaway now by its ID.',
    { id: 'giveaway ID' },
    async (ctx, a) => {
      const e = ex();
      if (!e) return { ok: false, error: 'Extras module unavailable.' };
      const r = await e.endGiveaway(String(a.id || '').trim());
      if (!r.ok) return { ok: false, error: r.error };
      const w = r.giveaway.winnersList || [];
      return { ok: true, id: r.giveaway.id, winners: w, summary: w.length ? `Giveaway ended • winner(s): ${w.map((x) => `<@${x}>`).join(', ')}` : 'Giveaway ended • no entries' };
    });

  add('reroll_giveaway', T, 'Reroll (pick a new winner) for an ended giveaway.',
    { id: 'giveaway ID' },
    async (ctx, a) => {
      const e = ex();
      if (!e) return { ok: false, error: 'Extras module unavailable.' };
      const r = await e.rerollGiveaway(String(a.id || '').trim());
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, winner: r.winner, summary: `New winner selected for giveaway ${a.id}` };
    });

  add('list_giveaways', T, 'List active and recently ended giveaways.',
    {}, async () => {
      const e = ex();
      if (!e) return { ok: false, error: 'Extras module unavailable.' };
      const r = e.listGiveaways();
      return { ok: true, ...r, summary: `${r.active.length} active, ${r.ended.length} recent ended giveaway(s)` };
    });

  add('post_ticket_panel', T, 'Post or refresh the Support ticket panel in #open-ticket.',
    {}, async (ctx) => {
      const e = ex();
      if (!e) return { ok: false, error: 'Extras module unavailable.' };
      const r = await e.postTicketPanel(ctx.guild, null, false);
      if (!r.ok) return { ok: false, error: r.error || 'Could not post ticket panel.' };
      return { ok: true, channel: r.channel.name, updated: r.updated, messageId: r.message.id, summary: `Ticket panel ${r.updated ? 'refreshed' : 'posted'} in #${r.channel.name}` };
    });

  add('list_tickets', T, 'List open and recently closed support tickets.',
    {}, async () => {
      const e = ex();
      if (!e) return { ok: false, error: 'Extras module unavailable.' };
      const r = e.listTickets();
      return { ok: true, ...r, summary: `${r.open.length} open, ${r.closed.length} closed ticket(s)` };
    });

  add('close_ticket', T, 'Close the support ticket in the current (or given) channel.',
    { channel: 'optional ticket channel id/name (default current)', reason: 'optional close reason' },
    async (ctx, a) => {
      const e = ex();
      if (!e) return { ok: false, error: 'Extras module unavailable.' };
      const ch = a.channel ? await findChannel(ctx.guild, a.channel) : ctx.channel;
      if (!ch) return { ok: false, error: 'Channel not found.' };
      const actor = ctx.member?.user || { id: ctx.actorId || '0', tag: ctx.actorTag || 'MineBots AI Agent' };
      const chName = ch.name;
      const r = await e.closeTicket(ctx.guild, ch, actor, a.reason || 'Closed by AI Agent');
      if (!r.ok) return { ok: false, error: r.error };
      const parts = [`Ticket closed in #${chName}`];
      parts.push(r.deleted ? 'channel deleted' : 'channel archived (delete failed)');
      parts.push(
        r.dmSent
          ? `transcript ${r.transcriptFile || 'file'} (${r.messages || 0} messages) sent to ticket owner via DM`
          : `transcript DM failed${r.dmError ? `: ${r.dmError}` : ''}${r.transcriptFile ? ` (file ${r.transcriptFile} kept in staff log)` : ''}`
      );
      return { ok: true, deleted: Boolean(r.deleted), dmSent: Boolean(r.dmSent), transcriptFile: r.transcriptFile || null, messages: r.messages || 0, summary: parts.join(' • ') };
    });

  add('refresh_server_status', T, 'Refresh the live Server Status embed and voice-channel counters now.',
    {}, async (ctx) => {
      const e = ex();
      if (!e) return { ok: false, error: 'Extras module unavailable.' };
      const d = await e.refreshStatus(ctx.guild);
      if (!d) return { ok: false, error: 'Status channel/message not found.' };
      return { ok: true, backendOk: d.backendOk, members: d.members, activePlans: d.activePlans, botsOnline: d.botsOnline, summary: `Status refreshed • backend ${d.backendOk ? 'online' : 'unavailable'} • ${d.members} members` };
    });

  add('get_server_status', T, 'Read the current live Server Status data (backend, bots, plans, tickets).',
    {}, async (ctx) => {
      const e = ex();
      if (!e) return { ok: false, error: 'Extras module unavailable.' };
      const d = await e.getStatusData(ctx.guild);
      return { ok: true, ...d, summary: `Backend ${d.backendOk ? 'online' : 'offline'} • ${d.botsOnline}/${d.botsTotal} bots • ${d.activePlans} active plan(s)` };
    });

  // ---------------- AI Memory ----------------
  const M = 'AI Memory';
  const gmem = (ctx) => {
    const gid = ctx.guild?.id || 'global';
    if (!memory[gid]) memory[gid] = {};
    return memory[gid];
  };
  add('ai_remember', M, 'Save a fact/note to persistent AI memory for this server.',
    { key: 'short key e.g. "server_rules"', value: 'value to remember' },
    async (ctx, a) => {
      if (!a.key || a.value === undefined) return { ok: false, error: 'key and value required.' };
      const g = gmem(ctx);
      const k = String(a.key).slice(0, 80);
      g[k] = { value: String(a.value).slice(0, 1500), by: actorOf(ctx), at: Date.now() };
      if (Object.keys(g).length > 200) delete g[Object.keys(g)[0]];
      saveMemory();
      return { ok: true, key: k, summary: `Remembered "${k}"` };
    });

  add('ai_recall', M, 'Read persistent AI memory (all keys, or one key).',
    { key: 'optional key to read; omit for all' },
    async (ctx, a) => {
      const g = gmem(ctx);
      if (a.key) {
        const hit = g[String(a.key)];
        return hit ? { ok: true, key: a.key, value: hit.value, summary: `Memory "${a.key}" found` } : { ok: true, key: a.key, value: null, summary: `No memory stored for "${a.key}"` };
      }
      const entries = Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.value]));
      return { ok: true, count: Object.keys(entries).length, memory: entries, summary: `${Object.keys(entries).length} remembered item(s)` };
    });

  add('ai_forget', M, 'Delete one key (or everything, with key="*") from persistent AI memory.',
    { key: 'key to forget, or "*" for all' },
    async (ctx, a) => {
      const g = gmem(ctx);
      if (a.key === '*') {
        const n = Object.keys(g).length;
        memory[ctx.guild?.id || 'global'] = {};
        saveMemory();
        return { ok: true, cleared: n, summary: `Cleared ${n} memory item(s)` };
      }
      const k = String(a.key || '');
      if (!(k in g)) return { ok: false, error: `No memory stored for "${k}".` };
      delete g[k];
      saveMemory();
      return { ok: true, key: k, summary: `Forgot "${k}"` };
    });

  // ---------------- Utility ----------------
  const U = 'Utility';
  add('current_time', U, 'Get the current date & time (UTC and IST).',
    {}, async () => {
      const now = new Date();
      const ist = new Date(now.getTime() + 5.5 * 3600 * 1000);
      return { ok: true, utc: now.toISOString(), ist: ist.toISOString().replace('T', ' ').slice(0, 19) + ' IST', unix: Math.floor(now.getTime() / 1000), summary: `Now: ${ist.toISOString().replace('T', ' ').slice(0, 19)} IST` };
    });

  add('random_number', U, 'Pick a random integer between min and max (inclusive).',
    { min: 'number (default 1)', max: 'number (default 100)' },
    async (_ctx, a) => {
      const lo = Math.ceil(Number.isFinite(Number(a.min)) ? Number(a.min) : 1);
      const hi = Math.floor(Number.isFinite(Number(a.max)) ? Number(a.max) : 100);
      const min = Math.min(lo, hi); const max = Math.max(lo, hi);
      const n = Math.floor(Math.random() * (max - min + 1)) + min;
      return { ok: true, number: n, summary: `Random number: ${n}` };
    });

  add('generate_password', U, 'Generate a strong random password.',
    { length: 'number 8-64 (default 16)' },
    async (_ctx, a) => {
      const len = clamp(a.length, 8, 64, 16);
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*';
      const bytes = crypto.randomBytes(len);
      let out = '';
      for (let i = 0; i < len; i += 1) out += chars[bytes[i] % chars.length];
      return { ok: true, password: out, length: len, summary: `Generated a ${len}-character password` };
    });

  add('generate_uuid', U, 'Generate a random UUID v4.',
    {}, async () => {
      const id = crypto.randomUUID();
      return { ok: true, uuid: id, summary: `UUID: ${id}` };
    });

  add('calculate', U, 'Evaluate a math expression safely (numbers, + - * / % ** parentheses).',
    { expression: 'e.g. (1200*0.8)+50' },
    async (_ctx, a) => {
      const expr = String(a.expression || '').replace(/\^/g, '**');
      if (!/^[0-9+\-*/().%\s*]+$/.test(expr) || !expr.trim()) return { ok: false, error: 'Only numbers and + - * / % ( ) are allowed.' };
      // eslint-disable-next-line no-new-func
      const val = Function(`"use strict"; return (${expr});`)();
      if (typeof val !== 'number' || !Number.isFinite(val)) return { ok: false, error: 'Expression did not produce a finite number.' };
      return { ok: true, expression: expr, result: val, summary: `${expr} = ${val}` };
    });

  add('encode_base64', U, 'Base64-encode text.',
    { text: 'text to encode' },
    async (_ctx, a) => {
      const out = Buffer.from(String(a.text ?? ''), 'utf8').toString('base64');
      return { ok: true, encoded: out, summary: 'Text encoded to Base64' };
    });

  add('decode_base64', U, 'Decode Base64 text back to UTF-8.',
    { text: 'Base64 text' },
    async (_ctx, a) => {
      const out = Buffer.from(String(a.text ?? ''), 'base64').toString('utf8');
      return { ok: true, decoded: out, summary: 'Base64 decoded' };
    });

  add('hash_text', U, 'Hash text (md5, sha1, sha256 or sha512).',
    { text: 'text to hash', algo: 'md5|sha1|sha256|sha512 (default sha256)' },
    async (_ctx, a) => {
      const algo = normalize(a.algo || 'sha256');
      if (!['md5', 'sha1', 'sha256', 'sha512'].includes(algo)) return { ok: false, error: 'Unsupported algorithm. Use md5, sha1, sha256 or sha512.' };
      const hex = crypto.createHash(algo).update(String(a.text ?? '')).digest('hex');
      return { ok: true, algo, hash: hex, summary: `${algo.toUpperCase()} hash generated` };
    });

  add('text_stats', U, 'Count characters, words, lines and sentences of text.',
    { text: 'text to analyze' },
    async (_ctx, a) => {
      const t = String(a.text ?? '');
      const words = (t.trim().match(/\S+/g) || []).length;
      const lines = t ? t.split(/\r?\n/).length : 0;
      const sentences = (t.match(/[.!?]+/g) || []).length;
      return { ok: true, characters: t.length, words, lines, sentences, summary: `${t.length} chars • ${words} words • ${lines} lines` };
    });
}

module.exports = { register };
