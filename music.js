'use strict';

/**
 * MineBots Lavalink v4 Music Player
 * Sleek dark-blue MineBots GUI with 2 rows of interactive buttons.
 * Powered by Shoukaku (Lavalink v4).
 */

const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  SlashCommandBuilder,
} = require('discord.js');

let Shoukaku = null;
let Connectors = null;
try {
  ({ Shoukaku, Connectors } = require('shoukaku'));
} catch {
  // Optional dependency — bot stays online cleanly if shoukaku isn't installed yet
}

function fmtMs(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '0:00';
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function progressBar(pos, len, size = 14) {
  if (!Number.isFinite(len) || len <= 0) return '🔴 LIVE ' + '━'.repeat(size - 2);
  const ratio = Math.max(0, Math.min(1, (pos || 0) / len));
  const idx = Math.min(size - 1, Math.round(ratio * (size - 1)));
  let bar = '';
  for (let i = 0; i < size; i += 1) {
    bar += i === idx ? '🔵' : (i < idx ? '━' : '─');
  }
  return bar;
}

// Built-in public Lavalink v4 SSL nodes with automatic multi-node fallback.
// Optional env vars (LAVALINK_HOST / LAVALINK_NODES) are tried FIRST ahead of these.
const DEFAULT_LAVALINK_NODES = [
  { name: 'MineBots-LL-1-Serenetia', url: 'lavalinkv4.serenetia.com:443', auth: 'https://seretia.link/discord', secure: true },
  { name: 'MineBots-LL-2-Vinster', url: 'freelavalinkvinster.in:443', auth: 'youshallnotpass', secure: true },
  { name: 'MineBots-LL-3-Jirayu', url: 'lavalink.jirayu.net:443', auth: 'youshallnotpass', secure: true },
];

function dedupeNodes(list) {
  const seen = new Set();
  const out = [];
  for (const n of list) {
    if (!n || !n.url) continue;
    const key = String(n.url).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(n);
  }
  return out;
}

function loadNodesFromEnv() {
  const custom = [];
  if (process.env.LAVALINK_NODES) {
    try {
      const parsed = JSON.parse(process.env.LAVALINK_NODES);
      if (Array.isArray(parsed) && parsed.length) custom.push(...parsed);
    } catch (err) {
      console.warn('[Music] Invalid LAVALINK_NODES JSON:', err.message);
    }
  }
  const clean = (v) => String(v || '').trim().replace(/^["']|["']$/g, '').trim();
  const rawHost = clean(process.env.LAVALINK_HOST || process.env.LAVALINK_URL || '');
  if (rawHost) {
    const host = rawHost.replace(/^https?:\/\//i, '').replace(/\/+$/, '').split(':')[0];
    const port = clean(process.env.LAVALINK_PORT || (rawHost.includes(':443') || /^https:/i.test(rawHost) ? '443' : '2333'));
    const auth = clean(process.env.LAVALINK_PASSWORD || process.env.LAVALINK_AUTH || 'youshallnotpass');
    const secureRaw = clean(process.env.LAVALINK_SECURE || (port === '443' ? 'true' : 'false')).toLowerCase();
    const secure = secureRaw === 'true' || secureRaw === '1' || secureRaw === 'yes';
    if (host) {
      custom.push({ name: clean(process.env.LAVALINK_NAME) || 'MineBots-LL-Env', url: `${host}:${port}`, auth, secure });
    }
  }
  return dedupeNodes([...custom, ...DEFAULT_LAVALINK_NODES]);
}

function buildMusicCommands() {
  return [
    new SlashCommandBuilder()
      .setName('play')
      .setDescription('Play a song or playlist in your voice channel (Lavalink v4)')
      .addStringOption((o) =>
        o.setName('query').setDescription('Song name or URL (YouTube / SoundCloud / Spotify)').setRequired(true)
      ),
    new SlashCommandBuilder().setName('pause').setDescription('Pause or resume the current song'),
    new SlashCommandBuilder().setName('skip').setDescription('Skip to the next song in queue'),
    new SlashCommandBuilder().setName('stop').setDescription('Stop playback, clear queue & leave voice channel'),
    new SlashCommandBuilder().setName('queue').setDescription('Show the upcoming MineBots Music queue'),
    new SlashCommandBuilder()
      .setName('volume')
      .setDescription('Set music volume (1 - 150)')
      .addIntegerOption((o) =>
        o.setName('level').setDescription('Volume percentage').setRequired(true).setMinValue(1).setMaxValue(150)
      ),
    new SlashCommandBuilder().setName('nowplaying').setDescription('Show the interactive MineBots Music Player'),
    new SlashCommandBuilder().setName('join').setDescription('Join your current voice channel'),
    new SlashCommandBuilder().setName('leave').setDescription('Leave the voice channel'),
    new SlashCommandBuilder()
      .setName('say')
      .setDescription('Speak text in your voice channel (Free Hindi/English TTS)')
      .addStringOption((o) => o.setName('text').setDescription('What should the bot say?').setRequired(true).setMaxLength(180))
      .addStringOption((o) =>
        o.setName('lang').setDescription('Voice language').addChoices(
          { name: 'Hindi / Hinglish', value: 'hi' },
          { name: 'English', value: 'en' }
        )
      ),
    new SlashCommandBuilder()
      .setName('ai-voice')
      .setDescription('Ask MineBots AI & hear the answer spoken live in your VC')
      .addStringOption((o) => o.setName('prompt').setDescription('Question for MineBots AI').setRequired(true).setMaxLength(500))
      .addStringOption((o) =>
        o.setName('lang').setDescription('Voice language').addChoices(
          { name: 'Hindi / Hinglish', value: 'hi' },
          { name: 'English', value: 'en' }
        )
      ),
  ];
}

function createMusicPlayer(opts = {}) {
  const aiSpeakFn = typeof opts.aiSpeakFn === 'function' ? opts.aiSpeakFn : null;
  let shoukaku = null;
  let clientRef = null;
  const queues = new Map(); // guildId -> { player, tracks, current, history, volume, loop, paused, textChannelId, msgId }

  function getNodes() {
    return loadNodesFromEnv();
  }

  let lastInitError = null;

  function diagnoseMissingShoukaku() {
    if (!Shoukaku || !Connectors) {
      return 'Dependency `shoukaku` is not installed on this deployment. Trigger a full redeploy / `npm install` on Render.';
    }
    const nodes = getNodes();
    if (!nodes.length) {
      return 'Lavalink v4 env vars are not detected in this running instance (`LAVALINK_HOST` is empty). Save env vars in Render and redeploy/restart the bot service.';
    }
    if (lastInitError) {
      return `Lavalink v4 failed to initialize: ${lastInitError}`;
    }
    return `Lavalink v4 is still connecting to \`${nodes[0].url}\` (secure=${nodes[0].secure}). Wait a few seconds and try again.`;
  }

  function isReady() {
    return Boolean(shoukaku && Shoukaku && getNodes().length);
  }

  function init(client) {
    clientRef = client;
    if (shoukaku) return;
    if (!Shoukaku || !Connectors) {
      lastInitError = 'shoukaku package missing';
      console.warn('✦ Music (Lavalink v4): shoukaku not installed — run npm install');
      return;
    }
    const nodes = getNodes();
    if (!nodes.length) {
      lastInitError = 'LAVALINK_HOST empty';
      console.log('✦ Music (Lavalink v4): OFF — set LAVALINK_HOST, LAVALINK_PORT, LAVALINK_PASSWORD to enable');
      return;
    }
    try {
      lastInitError = null;
      shoukaku = new Shoukaku(new Connectors.DiscordJS(client), nodes, {
        moveOnDisconnect: true,
        resume: true,
        resumeTimeout: 30,
        reconnectTries: 10,
        reconnectInterval: 8000,
      });
      console.log(`✦ Lavalink v4 initializing ${nodes.length} node(s) with auto-fallback: ${nodes.map((n) => n.name).join(' → ')}`);
      shoukaku.on('ready', (name) => console.log(`✦ Lavalink v4 node connected: ${name}`));
      shoukaku.on('error', (name, err) => console.warn(`[Lavalink ${name}] error:`, err?.message || err));
      shoukaku.on('close', (name, code, reason) => console.warn(`[Lavalink ${name}] closed (${code}${reason ? `: ${reason}` : ''})`));
    } catch (err) {
      lastInitError = err?.message || String(err);
      console.warn('[Music] Init failed:', lastInitError);
    }
  }

  function getHealthyNodes() {
    if (!shoukaku) return [];
    const ordered = [];
    const ideal = typeof shoukaku.getIdealNode === 'function' ? shoukaku.getIdealNode() : null;
    if (ideal) ordered.push(ideal);
    if (shoukaku.nodes && typeof shoukaku.nodes.values === 'function') {
      for (const n of shoukaku.nodes.values()) {
        if (!n || ordered.includes(n)) continue;
        if (n.state === 1 || n.state === 'CONNECTED') ordered.push(n);
      }
    }
    return ordered;
  }

  function getBestNode() {
    const healthy = getHealthyNodes();
    return healthy[0] || null;
  }

  async function resolveWithFallback(query, preferredNode) {
    const candidates = [];
    if (preferredNode) candidates.push(preferredNode);
    for (const n of getHealthyNodes()) {
      if (!candidates.includes(n)) candidates.push(n);
    }
    let lastErr = null;
    for (const n of candidates) {
      try {
        const res = await n.rest.resolve(query);
        if (res && res.loadType !== 'empty' && res.loadType !== 'error') return { res, node: n };
      } catch (err) {
        lastErr = err;
        console.warn(`[Lavalink ${n.name || 'node'}] resolve failed, trying fallback:`, err?.message || err);
      }
    }
    if (lastErr) throw lastErr;
    return { res: null, node: candidates[0] || null };
  }

  function getOrCreateQueue(guildId) {
    if (!queues.has(guildId)) {
      queues.set(guildId, {
        player: null,
        tracks: [],
        history: [],
        current: null,
        volume: 80,
        loop: 'off', // off | track | queue
        paused: false,
        textChannelId: null,
        msgId: null,
      });
    }
    return queues.get(guildId);
  }

  function buildPlayerButtons(q) {
    const loopLabel = q.loop === 'track' ? 'Loop: 1' : q.loop === 'queue' ? 'Loop: All' : 'Loop: Off';
    const row1 = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('mbm_prev').setLabel('Prev').setEmoji('⏮️').setStyle(ButtonStyle.Secondary).setDisabled(!q.history.length),
      new ButtonBuilder().setCustomId('mbm_pause').setLabel(q.paused ? 'Resume' : 'Pause').setEmoji(q.paused ? '▶️' : '⏸️').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('mbm_skip').setLabel('Skip').setEmoji('⏭️').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('mbm_stop').setLabel('Stop').setEmoji('⏹️').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('mbm_loop').setLabel(loopLabel).setEmoji('🔁').setStyle(q.loop === 'off' ? ButtonStyle.Secondary : ButtonStyle.Success),
    );
    const row2 = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('mbm_voldown').setLabel('Vol -10').setEmoji('🔉').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('mbm_volup').setLabel('Vol +10').setEmoji('🔊').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('mbm_shuffle').setLabel('Shuffle').setEmoji('🔀').setStyle(ButtonStyle.Secondary).setDisabled(q.tracks.length < 2),
      new ButtonBuilder().setCustomId('mbm_queue').setLabel(`Queue (${q.tracks.length})`).setEmoji('📜').setStyle(ButtonStyle.Secondary),
    );
    return [row1, row2];
  }

  function buildPlayerEmbed(q) {
    const t = q.current;
    if (!t) {
      return new EmbedBuilder()
        .setColor(0x0b1424)
        .setTitle('🎧 MineBots Music Player')
        .setDescription('Queue is empty. Use `/play <song or link>` to start playing!')
        .setFooter({ text: 'MineBots Music • Lavalink v4' });
    }
    const pos = q.player ? q.player.position || 0 : 0;
    const len = t.info?.length || 0;
    const title = String(t.info?.title || 'Unknown Track').slice(0, 120);
    const uri = t.info?.uri || 'https://minebots-web.vercel.app';
    const author = t.info?.author || 'Unknown Artist';
    const thumb = t.info?.artworkUrl || null;
    const loopTxt = q.loop === 'track' ? '🔂 Track' : q.loop === 'queue' ? '🔁 Queue' : 'Off';

    const emb = new EmbedBuilder()
      .setColor(q.paused ? 0xf59e0b : 0x1677ff)
      .setAuthor({ name: q.paused ? 'MINEBOTS MUSIC  •  PAUSED' : 'MINEBOTS MUSIC  •  NOW PLAYING' })
      .setTitle(title)
      .setURL(uri)
      .setDescription(
        [
          `**Artist:** ${author}`,
          `**Requested By:** ${t.requester ? `<@${t.requester}>` : 'Unknown'}`,
          '',
          `\`${fmtMs(pos)}\` ${progressBar(pos, len)} \`${t.info?.isStream ? 'LIVE' : fmtMs(len)}\``,
        ].join('\n')
      )
      .addFields(
        { name: 'Volume', value: `\`${q.volume}%\``, inline: true },
        { name: 'Loop', value: `\`${loopTxt}\``, inline: true },
        { name: 'Up Next', value: `\`${q.tracks.length} song(s)\``, inline: true },
      )
      .setFooter({ text: 'MineBots Music • Lavalink v4' })
      .setTimestamp();
    if (thumb) emb.setThumbnail(thumb);
    return emb;
  }

  function buildQueueEmbed(q) {
    const lines = [];
    if (q.current) {
      lines.push(`**Now Playing:** [${q.current.info?.title || 'Track'}](${q.current.info?.uri || '#'}) \`${fmtMs(q.current.info?.length || 0)}\``);
    }
    if (q.tracks.length) {
      lines.push('');
      q.tracks.slice(0, 10).forEach((t, i) => {
        lines.push(`\`${i + 1}.\` [${String(t.info?.title || 'Track').slice(0, 60)}](${t.info?.uri || '#'}) \`${fmtMs(t.info?.length || 0)}\``);
      });
      if (q.tracks.length > 10) lines.push(`\n*+ ${q.tracks.length - 10} more track(s) in queue*`);
    } else {
      lines.push('\nQueue is empty.');
    }
    return new EmbedBuilder()
      .setColor(0x1677ff)
      .setTitle('📜 MineBots Music Queue')
      .setDescription(lines.join('\n').slice(0, 3900))
      .setFooter({ text: 'MineBots Music • Lavalink v4' });
  }

  async function refreshPanel(guildId) {
    const q = queues.get(guildId);
    if (!q || !q.textChannelId || !q.msgId || !clientRef) return;
    try {
      const ch = await clientRef.channels.fetch(q.textChannelId).catch(() => null);
      if (!ch || !ch.isTextBased()) return;
      const msg = await ch.messages.fetch(q.msgId).catch(() => null);
      if (!msg) return;
      await msg.edit({ embeds: [buildPlayerEmbed(q)], components: buildPlayerButtons(q) }).catch(() => {});
    } catch {}
  }

  async function playNext(guildId) {
    const q = queues.get(guildId);
    if (!q || !q.player) return;
    if (q.loop === 'track' && q.current) {
      await q.player.playTrack({ track: { encoded: q.current.encoded } });
      await refreshPanel(guildId);
      return;
    }
    if (q.current) {
      q.history.unshift(q.current);
      if (q.history.length > 20) q.history.pop();
      if (q.loop === 'queue') q.tracks.push(q.current);
    }
    const next = q.tracks.shift();
    if (!next) {
      q.current = null;
      q.paused = false;
      await refreshPanel(guildId);
      return;
    }
    q.current = next;
    q.paused = false;
    await q.player.setGlobalVolume(q.volume).catch(() => {});
    await q.player.playTrack({ track: { encoded: next.encoded } });
    await refreshPanel(guildId);
  }

  async function stopGuild(guildId) {
    const q = queues.get(guildId);
    if (!q) return;
    q.tracks = [];
    q.current = null;
    q.paused = false;
    try {
      if (q.player) await q.player.stopTrack().catch(() => {});
      if (shoukaku) await shoukaku.leaveVoiceChannel(guildId).catch(() => {});
    } catch {}
    await refreshPanel(guildId);
    queues.delete(guildId);
  }

  async function ensurePlayer(interaction) {
    const vc = interaction.member?.voice?.channel;
    if (!vc) return { ok: false, error: 'Join a voice channel first!' };
    if (!shoukaku) {
      return {
        ok: false,
        error: diagnoseMissingShoukaku(),
      };
    }
    const node = getBestNode();
    if (!node) return { ok: false, error: 'No Lavalink v4 node is currently connected. Check your Lavalink server & env vars.' };
    const q = getOrCreateQueue(interaction.guild.id);
    if (!q.player) {
      const player = await shoukaku.joinVoiceChannel({
        guildId: interaction.guild.id,
        channelId: vc.id,
        shardId: interaction.guild.shardId || 0,
        deaf: true,
      });
      player.on('end', (ev) => {
        if (ev && ev.reason === 'replaced') return;
        playNext(interaction.guild.id).catch(() => {});
      });
      player.on('closed', () => stopGuild(interaction.guild.id).catch(() => {}));
      q.player = player;
      await player.setGlobalVolume(q.volume).catch(() => {});
    }
    q.textChannelId = interaction.channelId;
    return { ok: true, node, q };
  }

  async function playTts(node, q, text, lang) {
    const clean = String(text || '').replace(/[*_~`#>|\[\]()]/g, '').replace(/\s+/g, ' ').trim().slice(0, 180);
    if (!clean) return { ok: false, error: 'Empty text.' };
    const tl = (lang || process.env.TTS_VOICE_LANG || 'hi').trim();
    const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(tl)}&q=${encodeURIComponent(clean)}`;
    const { res } = await resolveWithFallback(ttsUrl, node).catch(() => ({ res: null }));
    let track = null;
    if (res && res.loadType === 'track' && res.data) track = res.data;
    else if (res && res.loadType === 'search' && Array.isArray(res.data) && res.data.length) track = res.data[0];
    if (!track) return { ok: false, error: 'Could not load TTS audio stream on Lavalink.' };
    await q.player.setGlobalVolume(Math.max(60, q.volume || 85)).catch(() => {});
    await q.player.playTrack({ track: { encoded: track.encoded } });
    return { ok: true, text: clean, lang: tl };
  }

  async function handleSlash(interaction) {
    const cmd = interaction.commandName;
    if (!['play', 'pause', 'skip', 'stop', 'queue', 'volume', 'nowplaying', 'join', 'leave', 'say', 'ai-voice'].includes(cmd)) return false;

    if (cmd === 'join') {
      await interaction.deferReply({ ephemeral: true });
      const ctx = await ensurePlayer(interaction);
      if (!ctx.ok) { await interaction.editReply({ content: `⚠️ ${ctx.error}` }); return true; }
      await interaction.editReply({ content: `🔊 Joined **${interaction.member.voice.channel.name}**! Use \`/say\` or \`/play\`.` });
      return true;
    }

    if (cmd === 'leave') {
      await stopGuild(interaction.guild.id);
      await interaction.reply({ content: '👋 Left the voice channel.', ephemeral: true });
      return true;
    }

    if (cmd === 'say') {
      const text = interaction.options.getString('text', true);
      const lang = interaction.options.getString('lang') || 'hi';
      await interaction.deferReply({ ephemeral: true });
      const ctx = await ensurePlayer(interaction);
      if (!ctx.ok) { await interaction.editReply({ content: `⚠️ ${ctx.error}` }); return true; }
      const r = await playTts(ctx.node, ctx.q, text, lang);
      await interaction.editReply({ content: r.ok ? `🗣️ Speaking (${r.lang}): *${r.text}*` : `⚠️ ${r.error}` });
      return true;
    }

    if (cmd === 'ai-voice') {
      const prompt = interaction.options.getString('prompt', true);
      const lang = interaction.options.getString('lang') || 'hi';
      await interaction.deferReply();
      if (!aiSpeakFn) { await interaction.editReply({ content: '⚠️ AI voice engine not wired.' }); return true; }
      const ctx = await ensurePlayer(interaction);
      if (!ctx.ok) { await interaction.editReply({ content: `⚠️ ${ctx.error}` }); return true; }
      const answer = await aiSpeakFn(prompt, interaction.user.username).catch((e) => `Error: ${e.message}`);
      const r = await playTts(ctx.node, ctx.q, String(answer || ''), lang);
      await interaction.editReply({
        embeds: [
          new EmbedBuilder()
            .setColor(0x1677ff)
            .setTitle('🎙️ MineBots AI Voice')
            .setDescription(String(answer || '').slice(0, 1500))
            .setFooter({ text: r.ok ? `Speaking in VC (${r.lang}) • Powered by MineBots` : `TTS note: ${r.error}` }),
        ],
      });
      return true;
    }

    if (cmd === 'play') {
      const query = interaction.options.getString('query', true).trim();
      await interaction.deferReply();
      const ctx = await ensurePlayer(interaction);
      if (!ctx.ok) {
        await interaction.editReply({ content: `⚠️ ${ctx.error}` });
        return true;
      }
      const isUrl = /^https?:\/\//i.test(query);
      const search = isUrl ? query : `ytsearch:${query}`;
      let res;
      try {
        ({ res } = await resolveWithFallback(search, ctx.node));
      } catch (err) {
        await interaction.editReply({ content: `⚠️ Search failed: ${err.message}` });
        return true;
      }
      if (!res || res.loadType === 'empty' || res.loadType === 'error') {
        await interaction.editReply({ content: '⚠️ No tracks found for that search.' });
        return true;
      }
      let toAdd = [];
      if (res.loadType === 'playlist' && res.data?.tracks?.length) {
        toAdd = res.data.tracks;
      } else if (res.loadType === 'search' && Array.isArray(res.data) && res.data.length) {
        toAdd = [res.data[0]];
      } else if (res.loadType === 'track' && res.data) {
        toAdd = [res.data];
      }
      if (!toAdd.length) {
        await interaction.editReply({ content: '⚠️ No playable track returned.' });
        return true;
      }
      for (const t of toAdd) {
        t.requester = interaction.user.id;
        ctx.q.tracks.push(t);
      }
      if (!ctx.q.current) {
        await playNext(interaction.guild.id);
        const msg = await interaction.editReply({
          embeds: [buildPlayerEmbed(ctx.q)],
          components: buildPlayerButtons(ctx.q),
        });
        ctx.q.msgId = msg.id;
      } else {
        await interaction.editReply({
          embeds: [
            new EmbedBuilder()
              .setColor(0x1677ff)
              .setTitle(toAdd.length > 1 ? `Added ${toAdd.length} Tracks to Queue` : 'Added to Queue')
              .setDescription(`[${toAdd[0].info?.title || 'Track'}](${toAdd[0].info?.uri || '#'}) \`${fmtMs(toAdd[0].info?.length || 0)}\``)
              .setFooter({ text: 'MineBots Music • Lavalink v4' }),
          ],
        });
        await refreshPanel(interaction.guild.id);
      }
      return true;
    }

    const q = queues.get(interaction.guild.id);
    if (cmd === 'queue') {
      await interaction.reply({ embeds: [buildQueueEmbed(q || getOrCreateQueue(interaction.guild.id))], ephemeral: true });
      return true;
    }
    if (!q || !q.player || !q.current) {
      await interaction.reply({ content: '⚠️ Nothing is playing right now.', ephemeral: true });
      return true;
    }
    if (cmd === 'pause') {
      q.paused = !q.paused;
      await q.player.setPaused(q.paused).catch(() => {});
      await refreshPanel(interaction.guild.id);
      await interaction.reply({ content: q.paused ? '⏸️ Paused playback.' : '▶️ Resumed playback.', ephemeral: true });
      return true;
    }
    if (cmd === 'skip') {
      await q.player.stopTrack().catch(() => {});
      await interaction.reply({ content: '⏭️ Skipped to next track.', ephemeral: true });
      return true;
    }
    if (cmd === 'stop') {
      await stopGuild(interaction.guild.id);
      await interaction.reply({ content: '⏹️ Stopped playback & disconnected.', ephemeral: true });
      return true;
    }
    if (cmd === 'volume') {
      const level = interaction.options.getInteger('level', true);
      q.volume = level;
      await q.player.setGlobalVolume(level).catch(() => {});
      await refreshPanel(interaction.guild.id);
      await interaction.reply({ content: `🔊 Volume set to **${level}%**.`, ephemeral: true });
      return true;
    }
    if (cmd === 'nowplaying') {
      const msg = await interaction.reply({
        embeds: [buildPlayerEmbed(q)],
        components: buildPlayerButtons(q),
        fetchReply: true,
      });
      q.textChannelId = interaction.channelId;
      q.msgId = msg.id;
      return true;
    }
    return false;
  }

  async function handleButton(interaction) {
    const id = interaction.customId || '';
    if (!id.startsWith('mbm_')) return false;
    const q = queues.get(interaction.guild.id);
    if (!q || !q.player) {
      await interaction.reply({ content: '⚠️ No active player session.', ephemeral: true });
      return true;
    }
    if (id === 'mbm_queue') {
      await interaction.reply({ embeds: [buildQueueEmbed(q)], ephemeral: true });
      return true;
    }
    if (id === 'mbm_pause') {
      q.paused = !q.paused;
      await q.player.setPaused(q.paused).catch(() => {});
      await interaction.update({ embeds: [buildPlayerEmbed(q)], components: buildPlayerButtons(q) });
      return true;
    }
    if (id === 'mbm_skip') {
      await interaction.deferUpdate();
      await q.player.stopTrack().catch(() => {});
      return true;
    }
    if (id === 'mbm_prev') {
      const prev = q.history.shift();
      if (!prev) {
        await interaction.reply({ content: 'No previous track.', ephemeral: true });
        return true;
      }
      if (q.current) q.tracks.unshift(q.current);
      q.current = prev;
      q.paused = false;
      await interaction.deferUpdate();
      await q.player.playTrack({ track: { encoded: prev.encoded } });
      await refreshPanel(interaction.guild.id);
      return true;
    }
    if (id === 'mbm_stop') {
      await interaction.update({
        embeds: [
          new EmbedBuilder()
            .setColor(0x0b1424)
            .setTitle('⏹️ Playback Stopped')
            .setDescription('Disconnected from voice channel & cleared queue.')
            .setFooter({ text: 'MineBots Music • Lavalink v4' }),
        ],
        components: [],
      });
      await stopGuild(interaction.guild.id);
      return true;
    }
    if (id === 'mbm_loop') {
      q.loop = q.loop === 'off' ? 'track' : q.loop === 'track' ? 'queue' : 'off';
      await interaction.update({ embeds: [buildPlayerEmbed(q)], components: buildPlayerButtons(q) });
      return true;
    }
    if (id === 'mbm_voldown') {
      q.volume = Math.max(1, q.volume - 10);
      await q.player.setGlobalVolume(q.volume).catch(() => {});
      await interaction.update({ embeds: [buildPlayerEmbed(q)], components: buildPlayerButtons(q) });
      return true;
    }
    if (id === 'mbm_volup') {
      q.volume = Math.min(150, q.volume + 10);
      await q.player.setGlobalVolume(q.volume).catch(() => {});
      await interaction.update({ embeds: [buildPlayerEmbed(q)], components: buildPlayerButtons(q) });
      return true;
    }
    if (id === 'mbm_shuffle') {
      for (let i = q.tracks.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [q.tracks[i], q.tracks[j]] = [q.tracks[j], q.tracks[i]];
      }
      await interaction.update({ embeds: [buildPlayerEmbed(q)], components: buildPlayerButtons(q) });
      return true;
    }
    return false;
  }

  async function handleMessage(message) {
    if (!message || message.author?.bot || !message.guild) return false;
    const raw = String(message.content || '').trim();
    if (!raw) return false;
    const lower = raw.toLowerCase();
    const parts = raw.split(/\s+/);
    const cmd = parts[0].toLowerCase().replace(/^!/, '');
    const arg = parts.slice(1).join(' ').trim();

    if (lower === 'join' || lower === 'vc') {
      const vc = message.member?.voice?.channel;
      if (!vc) { await message.reply('⚠️ Join a voice channel first!').catch(() => {}); return true; }
      if (!shoukaku) { await message.reply(`⚠️ ${diagnoseMissingShoukaku()}`).catch(() => {}); return true; }
      const node = getBestNode();
      if (!node) { await message.reply('⚠️ No Lavalink v4 node connected.').catch(() => {}); return true; }
      const q = getOrCreateQueue(message.guild.id);
      if (!q.player) {
        const player = await shoukaku.joinVoiceChannel({ guildId: message.guild.id, channelId: vc.id, shardId: message.guild.shardId || 0, deaf: true });
        player.on('end', (ev) => { if (ev && ev.reason === 'replaced') return; playNext(message.guild.id).catch(() => {}); });
        player.on('closed', () => stopGuild(message.guild.id).catch(() => {}));
        q.player = player;
      }
      await message.reply(`🔊 Joined **${vc.name}**! Type \`say <message>\` or \`play <song>\`.`).catch(() => {});
      return true;
    }
    if ((cmd === 'say' || cmd === 'tts') && arg) {
      const vc = message.member?.voice?.channel;
      if (!vc) { await message.reply('⚠️ Join a voice channel first!').catch(() => {}); return true; }
      if (!shoukaku) { await message.reply('⚠️ Lavalink v4 not configured yet.').catch(() => {}); return true; }
      const node = getBestNode();
      if (!node) { await message.reply('⚠️ No Lavalink v4 node connected.').catch(() => {}); return true; }
      const q = getOrCreateQueue(message.guild.id);
      if (!q.player) {
        const player = await shoukaku.joinVoiceChannel({ guildId: message.guild.id, channelId: vc.id, shardId: message.guild.shardId || 0, deaf: true });
        player.on('end', (ev) => { if (ev && ev.reason === 'replaced') return; playNext(message.guild.id).catch(() => {}); });
        player.on('closed', () => stopGuild(message.guild.id).catch(() => {}));
        q.player = player;
      }
      const r = await playTts(node, q, arg, process.env.TTS_VOICE_LANG || 'hi');
      await message.reply(r.ok ? `🗣️ Speaking: *${r.text}*` : `⚠️ ${r.error}`).catch(() => {});
      return true;
    }
    if (cmd === 'play' || cmd === 'p') {
      if (!arg) return false;
      const vc = message.member?.voice?.channel;
      if (!vc) {
        await message.reply('⚠️ Join a voice channel first!').catch(() => {});
        return true;
      }
      if (!shoukaku) {
        await message.reply(`⚠️ ${diagnoseMissingShoukaku()}`).catch(() => {});
        return true;
      }
      const node = getBestNode();
      if (!node) {
        await message.reply('⚠️ No Lavalink v4 node is connected right now.').catch(() => {});
        return true;
      }
      const q = getOrCreateQueue(message.guild.id);
      if (!q.player) {
        const player = await shoukaku.joinVoiceChannel({
          guildId: message.guild.id,
          channelId: vc.id,
          shardId: message.guild.shardId || 0,
          deaf: true,
        });
        player.on('end', (ev) => {
          if (ev && ev.reason === 'replaced') return;
          playNext(message.guild.id).catch(() => {});
        });
        player.on('closed', () => stopGuild(message.guild.id).catch(() => {}));
        q.player = player;
        await player.setGlobalVolume(q.volume).catch(() => {});
      }
      q.textChannelId = message.channel.id;
      const isUrl = /^https?:\/\//i.test(arg);
      let res;
      try {
        ({ res } = await resolveWithFallback(isUrl ? arg : `ytsearch:${arg}`, node));
      } catch (err) {
        await message.reply(`⚠️ Search failed: ${err.message}`).catch(() => {});
        return true;
      }
      if (!res || res.loadType === 'empty' || res.loadType === 'error') {
        await message.reply('⚠️ No tracks found for that search.').catch(() => {});
        return true;
      }
      let toAdd = [];
      if (res.loadType === 'playlist' && res.data?.tracks?.length) toAdd = res.data.tracks;
      else if (res.loadType === 'search' && Array.isArray(res.data) && res.data.length) toAdd = [res.data[0]];
      else if (res.loadType === 'track' && res.data) toAdd = [res.data];
      if (!toAdd.length) {
        await message.reply('⚠️ No playable track returned.').catch(() => {});
        return true;
      }
      for (const t of toAdd) {
        t.requester = message.author.id;
        q.tracks.push(t);
      }
      if (!q.current) {
        await playNext(message.guild.id);
        const sent = await message.reply({ embeds: [buildPlayerEmbed(q)], components: buildPlayerButtons(q) }).catch(() => null);
        if (sent) q.msgId = sent.id;
      } else {
        await message.reply({
          embeds: [
            new EmbedBuilder()
              .setColor(0x1677ff)
              .setTitle(toAdd.length > 1 ? `Added ${toAdd.length} Tracks to Queue` : 'Added to Queue')
              .setDescription(`[${toAdd[0].info?.title || 'Track'}](${toAdd[0].info?.uri || '#'}) \`${fmtMs(toAdd[0].info?.length || 0)}\``)
              .setFooter({ text: 'MineBots Music • Lavalink v4' }),
          ],
        }).catch(() => {});
        await refreshPanel(message.guild.id);
      }
      return true;
    }

    const q = queues.get(message.guild.id);
    if (lower === 'queue' || lower === 'q') {
      await message.reply({ embeds: [buildQueueEmbed(q || getOrCreateQueue(message.guild.id))] }).catch(() => {});
      return true;
    }
    if (!q || !q.player || !q.current) return false;

    if (lower === 'skip' || lower === 'next') {
      await q.player.stopTrack().catch(() => {});
      await message.reply('⏭️ Skipped to next track.').catch(() => {});
      return true;
    }
    if (lower === 'stop' || lower === 'leave' || lower === 'dc') {
      await stopGuild(message.guild.id);
      await message.reply('⏹️ Stopped playback & disconnected.').catch(() => {});
      return true;
    }
    if (lower === 'pause') {
      q.paused = true;
      await q.player.setPaused(true).catch(() => {});
      await refreshPanel(message.guild.id);
      await message.reply('⏸️ Paused playback.').catch(() => {});
      return true;
    }
    if (lower === 'resume') {
      q.paused = false;
      await q.player.setPaused(false).catch(() => {});
      await refreshPanel(message.guild.id);
      await message.reply('▶️ Resumed playback.').catch(() => {});
      return true;
    }
    if (lower === 'np' || lower === 'nowplaying') {
      const sent = await message.reply({ embeds: [buildPlayerEmbed(q)], components: buildPlayerButtons(q) }).catch(() => null);
      if (sent) { q.textChannelId = message.channel.id; q.msgId = sent.id; }
      return true;
    }
    if ((cmd === 'vol' || cmd === 'volume') && /^\d{1,3}$/.test(arg)) {
      const level = Math.max(1, Math.min(150, parseInt(arg, 10)));
      q.volume = level;
      await q.player.setGlobalVolume(level).catch(() => {});
      await refreshPanel(message.guild.id);
      await message.reply(`🔊 Volume set to **${level}%**.`).catch(() => {});
      return true;
    }
    return false;
  }

  return { init, handleSlash, handleButton, handleMessage, isReady, buildMusicCommands };
}

module.exports = { createMusicPlayer, buildMusicCommands };
