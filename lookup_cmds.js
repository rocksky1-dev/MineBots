'use strict';

/**
 * MineBots Discord Bot — /server & /user Lookup Commands
 * Sleek MineBots web-style embeds with custom emoji support.
 */

const {
  EmbedBuilder,
  SlashCommandBuilder,
} = require('discord.js');

const { ui } = require('./emojis.js');

function stripMcCodes(text) {
  return String(text || '')
    .replace(/§[0-9a-fk-orx]/gi, '')
    .replace(/\u00a7[0-9a-fk-orx]/gi, '')
    .replace(/\s+\n/g, '\n')
    .trim();
}

function parseServerTarget(rawIp, rawPort) {
  let host = String(rawIp || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  let port = Number(rawPort) || 0;
  if (host.includes(':') && !host.startsWith('[')) {
    const parts = host.split(':');
    host = parts[0].trim();
    if (!port && parts[1]) port = Number(parts[1]) || 0;
  }
  const cleanPort = (port > 0 && port <= 65535) ? port : 25565;
  return { host, port: cleanPort, addr: cleanPort === 25565 ? host : `${host}:${cleanPort}` };
}

async function fetchJsonWithTimeout(url, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const tm = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'MineBots-Discord-Bot/2.0' },
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(tm);
  }
}

async function queryMinecraftServer(host, port) {
  const target = port && port !== 25565 ? `${host}:${port}` : host;
  // Primary: mcsrvstat.us v3
  const d1 = await fetchJsonWithTimeout(`https://api.mcsrvstat.us/3/${encodeURIComponent(target)}`);
  if (d1 && typeof d1.online === 'boolean') {
    const motdLines = Array.isArray(d1.motd?.clean)
      ? d1.motd.clean
      : (Array.isArray(d1.motd?.raw) ? d1.motd.raw.map(stripMcCodes) : []);
    const playersList = Array.isArray(d1.players?.list)
      ? d1.players.list.map((p) => (typeof p === 'string' ? p : p?.name)).filter(Boolean).slice(0, 10)
      : [];
    return {
      online: d1.online,
      host: d1.hostname || host,
      port: Number(d1.port) || port || 25565,
      ip: d1.ip || '',
      version: stripMcCodes(d1.version || ''),
      software: stripMcCodes(d1.software || ''),
      playersOnline: Number(d1.players?.online) || 0,
      playersMax: Number(d1.players?.max) || 0,
      playersSample: playersList,
      motd: motdLines.filter(Boolean).join('\n').slice(0, 320),
      iconUrl: `https://api.mcsrvstat.us/icon/${encodeURIComponent(target)}`,
      protocol: d1.protocol?.name || (d1.protocol?.version ? `v${d1.protocol.version}` : ''),
      source: 'mcsrvstat.us',
    };
  }

  // Fallback: mcstatus.io v2
  const d2 = await fetchJsonWithTimeout(`https://api.mcstatus.io/v2/status/java/${encodeURIComponent(target)}`);
  if (d2 && typeof d2.online === 'boolean') {
    const playersList = Array.isArray(d2.players?.list)
      ? d2.players.list.map((p) => p?.name_clean || p?.name_raw).filter(Boolean).slice(0, 10)
      : [];
    return {
      online: d2.online,
      host: d2.host || host,
      port: Number(d2.port) || port || 25565,
      ip: d2.ip_address || '',
      version: stripMcCodes(d2.version?.name_clean || d2.version?.name_raw || ''),
      software: '',
      playersOnline: Number(d2.players?.online) || 0,
      playersMax: Number(d2.players?.max) || 0,
      playersSample: playersList,
      motd: stripMcCodes(d2.motd?.clean || d2.motd?.raw || '').slice(0, 320),
      iconUrl: `https://api.mcstatus.io/v2/icon/${encodeURIComponent(target)}`,
      protocol: d2.version?.protocol ? `v${d2.version.protocol}` : '',
      source: 'mcstatus.io',
    };
  }

  return null;
}

function buildLookupCommands() {
  return [
    new SlashCommandBuilder()
      .setName('server')
      .setDescription('Check live Minecraft server status (MineBots Web-style card)')
      .addStringOption((o) =>
        o.setName('ip').setDescription('Server IP or domain (e.g. play.example.net or ip:port)').setRequired(true).setMaxLength(120)
      )
      .addIntegerOption((o) =>
        o.setName('port').setDescription('Optional Java port (default 25565)').setMinValue(1).setMaxValue(65535)
      ),
    new SlashCommandBuilder()
      .setName('user')
      .setDescription('Fetch full MineBots user profile, plan, bots & server IP:Port')
      .addStringOption((o) =>
        o.setName('query').setDescription('User Gmail, display name, Discord tag, or bot username').setRequired(true).setMaxLength(120)
      ),
  ];
}

function createLookupHandlers({ apiRequest, isAuthorized }) {
  async function handleServerCommand(interaction) {
    const rawIp = interaction.options.getString('ip', true);
    const rawPort = interaction.options.getInteger('port');
    const { host, port, addr } = parseServerTarget(rawIp, rawPort);
    if (!host) {
      await interaction.reply({ content: '⚠️ Please enter a valid server IP or domain.', ephemeral: true });
      return true;
    }

    await interaction.deferReply();
    const info = await queryMinecraftServer(host, port);
    const g = interaction.guild;
    const logoEmoji = ui(g, 'logo', '🟦');
    const onlineDot = ui(g, 'online', '🟢');
    const offlineDot = ui(g, 'offline', '🔴');

    if (!info) {
      const embed = new EmbedBuilder()
        .setColor(0xef4444)
        .setTitle(`${logoEmoji} ${addr}`)
        .setDescription(`${offlineDot} **UNREACHABLE** — Could not query this server right now.\n> The server may be offline, behind firewall protection, or blocking status pings.`)
        .addFields(
          { name: '🌐 Address', value: `\`${host}:${port}\``, inline: true },
          { name: '📡 Status', value: '`OFFLINE / BLOCKED`', inline: true }
        )
        .setFooter({ text: 'MineBots Live Server Status • Powered by MineBots' })
        .setTimestamp();
      await interaction.editReply({ embeds: [embed] });
      return true;
    }

    const color = info.online ? 0x1677ff : 0xef4444;
    const statusLabel = info.online ? `${onlineDot} **ONLINE**` : `${offlineDot} **OFFLINE**`;
    const motdBlock = info.motd
      ? `>>> ${info.motd}`
      : (info.online ? '>>> *A Minecraft Server*' : '>>> *Server is currently offline or ping is disabled.*');

    const embed = new EmbedBuilder()
      .setColor(color)
      .setTitle(`${logoEmoji}  ${info.host}`)
      .setThumbnail(info.iconUrl)
      .setDescription(`${statusLabel}\n\n${motdBlock}`)
      .addFields(
        { name: '🌐 Server Address', value: `\`${info.host}:${info.port}\``, inline: true },
        { name: '👥 Players', value: info.online ? `**${info.playersOnline} / ${info.playersMax}**` : '`0 / 0`', inline: true },
        { name: '🧩 Version', value: info.version ? `\`${info.version}\`` : '`Unknown`', inline: true }
      );

    if (info.software || info.protocol) {
      embed.addFields({
        name: '⚙️ Engine',
        value: [info.software, info.protocol].filter(Boolean).join(' • ') || '`Java`',
        inline: true,
      });
    }
    if (info.playersSample && info.playersSample.length) {
      embed.addFields({
        name: '🎮 Online Sample',
        value: info.playersSample.map((n) => `\`${n}\``).join(', '),
        inline: false,
      });
    }
    embed
      .setFooter({ text: `MineBots Live Server Status • Powered by MineBots` })
      .setTimestamp();

    await interaction.editReply({ embeds: [embed] });
    return true;
  }

  async function fetchAllBotsAcrossNodes() {
    // Primary: live backend /api/bots
    const live = await apiRequest('/api/bots').catch(() => null);
    const liveBots = Array.isArray(live?.bots) ? live.bots : [];

    // Optional multi-node merge via Supabase if configured in bot env
    const sbUrl = String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
    const sbKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || '').trim();
    if (sbUrl && sbKey) {
      try {
        const res = await fetch(`${sbUrl}/rest/v1/mb_bots?select=*`, {
          headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` },
        });
        if (res.ok) {
          const rows = await res.json();
          if (Array.isArray(rows)) {
            const byName = new Map();
            for (const b of liveBots) {
              if (b?.username) byName.set(String(b.username).toLowerCase(), b);
            }
            for (const r of rows) {
              const key = String(r.username || '').toLowerCase();
              if (!key) continue;
              if (byName.has(key)) {
                const cur = byName.get(key);
                if (!cur.nodeId && r.node_id) cur.nodeId = r.node_id;
                if (!cur.ownerId && r.owner_id) cur.ownerId = r.owner_id;
                if (!cur.host && r.host) cur.host = r.host;
                if (!cur.port && r.port) cur.port = r.port;
              } else {
                byName.set(key, {
                  id: r.id,
                  ownerId: r.owner_id || null,
                  nodeId: r.node_id || 'node-1',
                  username: r.username,
                  host: r.host || '',
                  port: Number(r.port) || 25565,
                  version: r.version || 'auto',
                  status: r.status || 'stopped',
                  ping: null,
                });
              }
            }
            return Array.from(byName.values());
          }
        }
      } catch {}
    }

    return liveBots;
  }

  async function handleUserCommand(interaction) {
    const queryRaw = interaction.options.getString('query', true).trim();
    const q = queryRaw.toLowerCase();
    const isAdmin = typeof isAuthorized === 'function' ? isAuthorized(interaction) : false;

    await interaction.deferReply({ ephemeral: !isAdmin });
    let overview = null;
    let allBots = [];
    try {
      [overview, allBots] = await Promise.all([
        apiRequest('/api/admin/overview'),
        fetchAllBotsAcrossNodes(),
      ]);
    } catch (err) {
      await interaction.editReply(`⚠️ Could not fetch MineBots data: \`${err.message}\``);
      return true;
    }

    const users = Array.isArray(overview?.users) ? overview.users : [];
    const defaultNode = overview?.stats?.nodeId || 'node-1';

    // Match user by email, name, discordTag, discordId, or owned bot username
    let matchedUser = users.find((u) => String(u.email || '').toLowerCase() === q)
      || users.find((u) => String(u.name || '').toLowerCase() === q)
      || users.find((u) => String(u.discordTag || '').toLowerCase() === q)
      || users.find((u) => String(u.discordId || '') === queryRaw);

    if (!matchedUser) {
      const matchedBot = allBots.find((b) => String(b.username || '').toLowerCase() === q)
        || allBots.find((b) => String(b.username || '').toLowerCase().includes(q));
      if (matchedBot && matchedBot.ownerId) {
        matchedUser = users.find((u) => u.id === matchedBot.ownerId);
      }
    }

    if (!matchedUser) {
      matchedUser = users.find((u) =>
        String(u.email || '').toLowerCase().includes(q) ||
        String(u.name || '').toLowerCase().includes(q) ||
        String(u.discordTag || '').toLowerCase().includes(q)
      );
    }

    if (!matchedUser) {
      await interaction.editReply(`❌ No MineBots user or bot found matching \`${queryRaw}\`.`);
      return true;
    }

    // Security: non-admins can only view their own linked Discord account
    if (!isAdmin && matchedUser.discordId !== interaction.user.id) {
      await interaction.editReply('🔒 Only MineBots admins can inspect other users. Link your own account with `/link` to check your profile.');
      return true;
    }

    const userBots = allBots.filter((b) => b.ownerId === matchedUser.id);
    const onlineBots = userBots.filter((b) => String(b.status || '').toLowerCase() === 'online');
    const maxBots = Number(matchedUser.maxBots) || 0;
    const isPerm = Boolean(matchedUser.isPermanent);
    const planActive = Boolean(matchedUser.planActive);
    const planName = matchedUser.planName || (isPerm ? 'Permanent' : (matchedUser.planId ? String(matchedUser.planId).toUpperCase() : 'No Plan'));

    let expiryStr = '`—`';
    if (isPerm) {
      expiryStr = '♾️ **Lifetime**';
    } else if (matchedUser.planExpiresAt) {
      const unix = Math.floor(Number(matchedUser.planExpiresAt) / 1000);
      expiryStr = `<t:${unix}:d> (<t:${unix}:R>)`;
    }

    const g = interaction.guild;
    const logoEmoji = ui(g, 'logo', '🟦');
    const sparkEmoji = ui(g, 'spark', '✨');
    const planBadge = isPerm ? '👑 **PERMANENT**' : (planActive ? `🟢 **${planName.toUpperCase()}**` : `🔴 **${planName.toUpperCase()} (INACTIVE)**`);

    const botLines = userBots.length
      ? userBots.slice(0, 12).map((b) => {
          const st = String(b.status || 'stopped').toLowerCase();
          const dot = st === 'online' ? '🟢' : (st === 'connecting' ? '🟡' : '⚫');
          const ipStr = b.host ? `\`${b.host}:${Number(b.port) || 25565}\`` : '`No server set`';
          const pingStr = st === 'online' && b.ping ? ` • \`${Math.round(b.ping)}ms\`` : '';
          const nodeStr = b.nodeId ? ` • \`${b.nodeId}\`` : '';
          return `${dot} **${b.username}** → ${ipStr}${pingStr}${nodeStr}`;
        }).join('\n')
      : '*No bots created yet.*';

    const extraCount = userBots.length > 12 ? `\n*...and ${userBots.length - 12} more bot(s)*` : '';

    const embed = new EmbedBuilder()
      .setColor(planActive || isPerm ? 0x1677ff : 0x475569)
      .setTitle(`${logoEmoji}  ${matchedUser.name || 'MineBots User'}  ${sparkEmoji}`)
      .setDescription(`**Email:** \`${matchedUser.email || '—'}\`\n**Discord:** ${matchedUser.discordTag ? `\`@${matchedUser.discordTag}\`` : '*Not Linked*'} • **Node:** \`${matchedUser.assignedNode || defaultNode}\``)
      .addFields(
        { name: '💎 Plan Status', value: planBadge, inline: true },
        { name: '⏳ Validity', value: expiryStr, inline: true },
        { name: '🤖 Bots Quota', value: `**${onlineBots.length}** online / **${userBots.length}** saved / **${isPerm && maxBots >= 999 ? '∞' : maxBots}** max`, inline: false },
        { name: `🌐 Active Bots & Servers (${userBots.length})`, value: botLines + extraCount, inline: false }
      )
      .setFooter({ text: 'MineBots User Inspector • Powered by MineBots' })
      .setTimestamp();

    await interaction.editReply({ embeds: [embed] });
    return true;
  }

  async function handleLookupSlash(interaction) {
    if (interaction.commandName === 'server') return handleServerCommand(interaction);
    if (interaction.commandName === 'user') return handleUserCommand(interaction);
    return false;
  }

  return { handleLookupSlash };
}

module.exports = { buildLookupCommands, createLookupHandlers };
