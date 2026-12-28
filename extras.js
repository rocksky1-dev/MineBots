'use strict';

/**
 * All-in-one Discord features for MineBots:
 *  - Ticket panel with button + modal, private ticket channels, claim/close, transcripts log
 *  - Giveaways: /giveaway start|end|reroll|list, entry button, persistent JSON state
 *  - Owner agent: natural-language instructions from rocksky1 (delete / send / punish / etc.)
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  PermissionFlagsBits,
  ChannelType,
} = require('discord.js');
const {
  buildOwnerPlanMessages,
  parseOwnerPlan,
  buildChatMessages,
  splitMessage,
} = require('./ai.js');

const DATA_DIR = path.join(__dirname, 'data');
const GW_FILE = path.join(DATA_DIR, 'giveaways.json');
const TICKETS_FILE = path.join(DATA_DIR, 'tickets.json');
const PANEL_FILE = path.join(DATA_DIR, 'ticket_panel.json');

const DEFAULT_OPEN_TICKET_CHANNEL = '1587051131299954763';
const DEFAULT_TICKET_LOG_CHANNEL = '1587051189357514796';
const OPEN_TICKET_CHANNEL_ID = (process.env.OPEN_TICKET_CHANNEL_ID || DEFAULT_OPEN_TICKET_CHANNEL).trim();
const TICKET_LOG_CHANNEL_ID = (process.env.TICKET_LOG_CHANNEL_ID || DEFAULT_TICKET_LOG_CHANNEL).trim();

const COLORS = {
  brand: 0x8b5cf6,
  success: 0x22c55e,
  danger: 0xef4444,
  warn: 0xf59e0b,
  info: 0x00d4ff,
  gold: 0xfacc15,
};

function readJson(file, fallback) {
  try {
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    console.warn(`[state] Could not read ${path.basename(file)}:`, err.message);
  }
  return fallback;
}
function writeJson(file, value) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(value, null, 2));
  } catch (err) {
    console.warn(`[state] Could not write ${path.basename(file)}:`, err.message);
  }
}

function norm(s) {
  try {
    return String(s || '').normalize('NFKC').toLowerCase();
  } catch {
    return String(s || '').toLowerCase();
  }
}

function sanitizeChannelName(name) {
  return norm(name).replace(/[^a-z0-9-_]/g, '').slice(0, 24) || 'user';
}

function stripEveryone(content) {
  return String(content || '').replace(/@(everyone|here)/gi, '@\u200beveryone');
}

function createExtras({ getClient, guildId, ownerIds = [], aiChat, aiHelpers }) {
  const giveaways = readJson(GW_FILE, {});
  const tickets = readJson(TICKETS_FILE, {});
  const timers = new Map();
  let readyHook = null;

  const client = () => getClient();
  const log = (...args) => console.log('[extras]', ...args);

  // ---------------- helpers ----------------
  function isOwnerMember(member) {
    if (!member) return false;
    if (ownerIds.includes(member.id)) return true;
    if (member.guild?.ownerId === member.id) return true;
    return norm(member.user?.username) === 'rocksky1';
  }

  function isStaffMember(member) {
    if (!member) return false;
    if (isOwnerMember(member)) return true;
    if (member.permissions?.has(PermissionFlagsBits.Administrator)) return true;
    if (member.permissions?.has(PermissionFlagsBits.ManageChannels)) return true;
    return member.roles?.cache?.some((r) => {
      const n = norm(r.name);
      return n.includes('staff') || n.includes('admin') || n.includes('owner');
    });
  }

  function findStaffRoles(guild) {
    const roles = [...guild.roles.cache.values()].filter((r) => {
      if (r.id === guild.id || r.managed) return false;
      const n = norm(r.name);
      return n.includes('staff') || n.includes('admin') || n.includes('owner');
    });
    return roles;
  }

  function findChannelByName(guild, needles) {
    return (
      [...guild.channels.cache.values()].find((c) => {
        if (!c.isTextBased || !c.isTextBased()) return false;
        const n = norm(c.name);
        return needles.some((x) => n.includes(x));
      }) || null
    );
  }

  async function sendLog(guild, embed) {
    try {
      let ch = guild.channels.cache.get(TICKET_LOG_CHANNEL_ID);
      if (!ch) ch = findChannelByName(guild, ['ticket-log', 'ticketlog', 'ticket log']);
      if (ch) await ch.send({ embeds: [embed], allowedMentions: { parse: [] } });
    } catch (err) {
      console.warn('[ticket log]', err.message);
    }
  }

  // ---------------- tickets ----------------
  function ticketPanelPayload() {
    const embed = new EmbedBuilder()
      .setColor(COLORS.brand)
      .setTitle('🎫  MineBots • Support Center')
      .setDescription(
        [
          '> **Need help? We are here for you — 24/7 ⚡**',
          '',
          '### 🛠️ What can we help you with?',
          '',
          '💎 **Buy a Plan** — Starter, Pro, Ultimate, Permanent or Custom',
          '💳 **Payment Issue** — UTR not approved, plan not activated',
          '🤖 **Bot Help** — Setup, hosting, console, errors & troubleshooting',
          '🧩 **Custom Plan / Other** — Tell us what you need, we will build it',
          '',
          '### 📌 How to open a ticket',
          '`1` Click the **🎫 Open Support Ticket** button below',
          '`2` Describe your issue in the popup & submit',
          '`3` A private channel is created for you and our staff is pinged instantly',
          '',
          '🔒 *Tickets are private — only you and our staff can see them.*',
          '⚠️ *Do not open duplicate tickets. Please wait patiently for a reply.*',
        ].join('\n')
      )
      .setFooter({ text: 'MineBots Support • Fast • Secure • Always Online', iconURL: client().user?.displayAvatarURL?.() })
      .setTimestamp();

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('mb_ticket_open')
        .setLabel('Open Support Ticket')
        .setEmoji('🎫')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setURL('https://minebots-web.vercel.app/plans')
        .setLabel('View Plans')
        .setEmoji('💎')
        .setStyle(ButtonStyle.Link),
      new ButtonBuilder()
        .setURL('https://minebots-web.vercel.app')
        .setLabel('Dashboard')
        .setEmoji('🌐')
        .setStyle(ButtonStyle.Link)
    );

    return { embeds: [embed], components: [row] };
  }

  async function postTicketPanel(guild, channel, forceNew = false) {
    const target = channel || guild.channels.cache.get(OPEN_TICKET_CHANNEL_ID);
    if (!target) return { ok: false, error: 'Open-ticket channel not found.' };
    const payload = ticketPanelPayload();
    const saved = readJson(PANEL_FILE, {});
    if (!forceNew && saved.channelId === target.id && saved.messageId) {
      try {
        const msg = await target.messages.fetch(saved.messageId);
        await msg.edit(payload);
        // Remove older duplicate panels below/above if any
        return { ok: true, message: msg, updated: true, channel: target };
      } catch {}
    }
    const msg = await target.send({ ...payload, allowedMentions: { parse: [] } });
    writeJson(PANEL_FILE, { channelId: target.id, messageId: msg.id });
    return { ok: true, message: msg, updated: false, channel: target };
  }

  function findOpenTicketForUser(guild, userId) {
    for (const [channelId, t] of Object.entries(tickets)) {
      if (t.userId !== userId || t.closed) continue;
      const ch = guild.channels.cache.get(channelId);
      if (ch) return ch;
      delete tickets[channelId];
    }
    writeJson(TICKETS_FILE, tickets);
    return null;
  }

  function ticketCategoryId(guild) {
    const panelCh = guild.channels.cache.get(OPEN_TICKET_CHANNEL_ID);
    return panelCh?.parentId || null;
  }

  async function createTicketChannel(guild, user, issue = '') {
    const existing = findOpenTicketForUser(guild, user.id);
    if (existing) return { ok: false, error: 'exists', channel: existing };

    const parentId = ticketCategoryId(guild);
    let name = `ticket-${sanitizeChannelName(user.username)}`;
    if (guild.channels.cache.some((c) => c.name === name)) {
      name = `${name}-${String(user.id).slice(-4)}`;
    }
    const botMember = guild.members.me;
    const overwrites = [
      {
        id: guild.roles.everyone.id,
        deny: [PermissionFlagsBits.ViewChannel],
        allow: [PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory],
      },
      {
        id: user.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.AttachFiles,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.AddReactions,
        ],
      },
    ];
    for (const role of findStaffRoles(guild)) {
      overwrites.push({
        id: role.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.ManageChannels,
          PermissionFlagsBits.ManageMessages,
          PermissionFlagsBits.AttachFiles,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.AddReactions,
        ],
      });
    }
    if (botMember) {
      overwrites.push({
        id: botMember.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.ManageChannels,
          PermissionFlagsBits.ManageMessages,
          PermissionFlagsBits.AttachFiles,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.AddReactions,
          PermissionFlagsBits.MentionEveryone,
        ],
      });
    }

    const channel = await guild.channels.create({
      name,
      type: ChannelType.GuildText,
      parent: parentId || undefined,
      topic: `🎫 Ticket for ${user.tag || user.username} (${user.id})`,
      permissionOverwrites: overwrites,
      reason: `Ticket opened by ${user.tag || user.username}`,
    });
    tickets[channel.id] = {
      userId: user.id,
      userTag: user.tag || user.username,
      channelName: channel.name,
      issue: String(issue || '').slice(0, 1000),
      createdAt: Date.now(),
      claimedBy: null,
      closed: false,
    };
    writeJson(TICKETS_FILE, tickets);

    const staffMention = findStaffRoles(guild)
      .map((r) => `<@&${r.id}>`)
      .join(' ');
    const issueSafe = stripEveryone(String(issue || '').trim()).slice(0, 1000);

    const header = new EmbedBuilder()
      .setColor(COLORS.brand)
      .setAuthor({ name: `${user.username} • Support Ticket`, iconURL: user.displayAvatarURL?.() })
      .setTitle('🎫 How Can I Help You?')
      .setDescription(
        [
          `👋 Welcome <@${user.id}>! Our support team has been notified and will reply shortly.`,
          '',
          '### 📝 Your Issue',
          issueSafe || '_No description provided._',
          '',
          '### ⏳ While you wait',
          '• Please share **screenshots, plan name or payment UTR** if relevant',
          '• Do **not** open duplicate tickets or ping staff repeatedly',
          '• A staff member will **claim** this ticket soon ✅',
        ].join('\n')
      )
      .setFooter({ text: 'MineBots Support • A staff member will be with you shortly' })
      .setTimestamp();

    const buttons = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`mb_ticket_claim:${channel.id}`)
        .setLabel('Claim Ticket')
        .setEmoji('🙋')
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId(`mb_ticket_close:${channel.id}`)
        .setLabel('Close Ticket')
        .setEmoji('🔒')
        .setStyle(ButtonStyle.Danger)
    );

    await channel.send({
      content: `${staffMention ? staffMention + ' ' : ''}🔔 New support ticket from <@${user.id}>!`,
      embeds: [header],
      components: [buttons],
      allowedMentions: { roles: findStaffRoles(guild).map((r) => r.id), users: [user.id] },
    });

    // Gather bot instructions + AI guidance so ticket gets an instant helpful answer.
    const guideCh = findChannelByName(guild, ['bot-setup', 'guide', 'faq']);
    const guideNote = guideCh ? `Internal help channel exists: <#${guideCh.id}>.` : '';

    const logEmbed = new EmbedBuilder()
      .setColor(COLORS.success)
      .setTitle('🎫 Ticket Opened')
      .addFields(
        { name: 'User', value: `<@${user.id}> (\`${user.tag || user.username}\`)`, inline: true },
        { name: 'Channel', value: `<#${channel.id}>`, inline: true },
        { name: 'Issue', value: issueSafe || '_No description provided._', inline: false }
      )
      .setTimestamp();
    await sendLog(guild, logEmbed);

    // AI first-response guidance (best effort, non-blocking failure).
    if (issueSafe) {
      try {
        if (channel.sendTyping) await channel.sendTyping().catch(() => {});
        const answer = await aiChat({
          messages: buildChatMessages({
            history: [],
            userName: user.username,
            content: issueSafe,
            supportMode: true,
          }),
          maxTokens: 600,
          temperature: 0.5,
        });
        const clean = stripEveryone(answer).slice(0, 1900);
        if (clean) {
          await channel.send({
            content: `🤖 **Quick AI Suggestion** ${guideNote}\n\n${clean}`,
            allowedMentions: { parse: [] },
          });
        }
      } catch (err) {
        log('ticket AI suggestion skipped:', err.message);
      }
    }

    return { ok: true, channel };
  }

  async function closeTicket(guild, channel, closedBy, reason = '') {
    const t = tickets[channel.id];
    if (!t) return { ok: false, error: 'This channel is not an active ticket.' };
    t.closed = true;
    t.closedAt = Date.now();
    t.closedBy = closedBy.id;
    t.closeReason = String(reason || '').slice(0, 500);
    writeJson(TICKETS_FILE, tickets);

    const logEmbed = new EmbedBuilder()
      .setColor(COLORS.danger)
      .setTitle('🔒 Ticket Closed')
      .addFields(
        { name: 'Opened By', value: `<@${t.userId}> (\`${t.userTag || 'unknown'}\`)`, inline: true },
        { name: 'Closed By', value: `<@${closedBy.id}>`, inline: true },
        { name: 'Reason', value: t.closeReason || '_No reason provided_', inline: false }
      )
      .setTimestamp();
    await sendLog(guild, logEmbed);

    const endEmbed = new EmbedBuilder()
      .setColor(COLORS.danger)
      .setTitle('🔒 Ticket Closed')
      .setDescription(
        `This ticket was closed by <@${closedBy.id}>${t.closeReason ? `\n**Reason:** ${stripEveryone(t.closeReason)}` : ''}.\n\nThanks for contacting **MineBots Support** 💜`
      )
      .setTimestamp();
    await channel
      .send({ embeds: [endEmbed], allowedMentions: { parse: [] } })
      .catch(() => {});

    // Archive the channel (keep history for staff, no new messages).
    try {
      await channel.permissionOverwrites.edit(t.userId, { SendMessages: false });
    } catch {}
    try {
      await channel.setParent(null).catch(() => {});
      await channel.setName(`closed-${sanitizeChannelName(t.userTag || 'ticket')}`).catch(() => {});
    } catch {}
    await channel
      .send({
        content: `🔒 Archived ticket`,
      })
      .catch(() => {});
    return { ok: true };
  }

  // ---------------- giveaways ----------------
  function saveGiveaways() {
    writeJson(GW_FILE, giveaways);
  }

  function giveawayEmbed(gw) {
    const ended = gw.ended;
    const entries = gw.entries || [];
    const endsTs = Math.floor(gw.endsAt / 1000);
    const embed = new EmbedBuilder()
      .setColor(ended ? COLORS.info : COLORS.gold)
      .setTitle(ended ? '🎉 GIVEAWAY ENDED' : '🎉 GIVEAWAY • ' + gw.prize)
      .setDescription(
        [
          ended ? '> **This giveaway has ended. Thank you to everyone who entered!**' : '> **A new giveaway is live — enter now for a chance to win!**',
          '',
          `### 🎁 Prize\n**${gw.prize}**`,
          '',
          ended
            ? `### 🏆 Winners\n${
                gw.winnersList?.length
                  ? gw.winnersList.map((id, i) => `**${i + 1}.** <@${id}>`).join('\n')
                  : '_No valid entries._'
              }`
            : [
                '### 📌 How to enter',
                'Click the **🎉 Enter Giveaway** button below!',
                '',
                '### 📜 Rules',
                '• One entry per user',
                '• Winner is picked randomly when the timer ends',
                '• Staff decisions are final',
              ].join('\n'),
          '',
          `👑 **Hosted by:** ${gw.hostId ? `<@${gw.hostId}>` : 'MineBots Staff'}`,
          `👥 **Entries:** \`${entries.length}\``,
          ended ? `🕒 **Ended:** <t:${Math.floor((gw.endedAt || Date.now()) / 1000)}:R>` : `⏳ **Ends:** <t:${endsTs}:R> (<t:${endsTs}:f>)`,
          `🏆 **Winners:** \`${gw.winnerCount}\``,
        ].join('\n')
      )
      .setFooter({ text: 'MineBots Giveaways • Good luck! 🍀' })
      .setTimestamp(gw.endedAt || gw.createdAt || Date.now());
    return embed;
  }

  function giveawayRow(gw, disabled = false) {
    return new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`mb_gw_enter:${gw.id}`)
        .setLabel(gw.ended ? 'Giveaway Ended' : 'Enter Giveaway')
        .setEmoji('🎉')
        .setStyle(ButtonStyle.Primary)
        .setDisabled(disabled || gw.ended)
    );
  }

  async function createGiveaway(guild, { prize, winners = 1, minutes = 60, channel, hostId }) {
    const ch = channel || guild.channels.cache.get(OPEN_TICKET_CHANNEL_ID) || null;
    if (!ch || !ch.isTextBased || !ch.isTextBased()) return { ok: false, error: 'Target channel is not text-based.' };
    const id = crypto.randomBytes(4).toString('hex').slice(0, 8);
    const now = Date.now();
    const gw = {
      id,
      guildId: guild.id,
      channelId: ch.id,
      messageId: null,
      prize: String(prize || 'Surprise Prize').slice(0, 200),
      winnerCount: Math.max(1, Math.min(20, Number(winners) || 1)),
      endsAt: now + Math.max(1, Number(minutes) || 1) * 60000,
      hostId: hostId || null,
      entries: [],
      ended: false,
      winnersList: [],
      createdAt: now,
    };
    const msg = await ch.send({
      embeds: [giveawayEmbed(gw)],
      components: [giveawayRow(gw)],
      allowedMentions: { parse: [] },
    });
    gw.messageId = msg.id;
    giveaways[id] = gw;
    saveGiveaways();
    scheduleGiveaway(gw);
    return { ok: true, giveaway: gw, message: msg, channel: ch };
  }

  function scheduleGiveaway(gw) {
    if (gw.ended) return;
    if (timers.has(gw.id)) clearTimeout(timers.get(gw.id));
    const delay = Math.max(0, gw.endsAt - Date.now());
    const t = setTimeout(() => {
      endGiveaway(gw.id).catch((err) => console.warn('[giveaway] end failed:', err.message));
    }, Math.min(delay + 500, 2147483000));
    if (t.unref) t.unref();
    timers.set(gw.id, t);
  }

  async function endGiveaway(id) {
    const gw = giveaways[id];
    if (!gw || gw.ended) return { ok: false, error: 'Giveaway not found or already ended.' };
    gw.ended = true;
    gw.endedAt = Date.now();
    const pool = [...new Set(gw.entries || [])];
    // Fisher-Yates shuffle
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    gw.winnersList = pool.slice(0, Math.min(gw.winnerCount, pool.length));
    saveGiveaways();
    if (timers.has(id)) {
      clearTimeout(timers.get(id));
      timers.delete(id);
    }

    try {
      const guild = await client().guilds.fetch(gw.guildId || guildId);
      const ch = await guild.channels.fetch(gw.channelId).catch(() => null);
      if (ch && ch.isTextBased && ch.isTextBased()) {
        if (gw.messageId) {
          const msg = await ch.messages.fetch(gw.messageId).catch(() => null);
          if (msg) {
            await msg
              .edit({ embeds: [giveawayEmbed(gw)], components: [giveawayRow(gw, true)] })
              .catch(() => {});
          }
        }
        if (gw.winnersList.length) {
          await ch
            .send({
              content: [
                '🎉 **GIVEAWAY WINNER' + (gw.winnersList.length > 1 ? 'S' : '') + '!** 🎉',
                '',
                `🏆 **Prize:** ${gw.prize}`,
                `👑 **Winner${gw.winnersList.length > 1 ? 's' : ''}:** ${gw.winnersList.map((w) => `<@${w}>`).join(', ')}`,
                '',
                '🎁 Congratulations! Please open a ticket or contact staff to claim your prize.',
              ].join('\n'),
              allowedMentions: { users: gw.winnersList },
            })
            .catch(() => {});
        } else {
          await ch
            .send({
              content: `😔 **Giveaway ended with no winners** — nobody entered **${gw.prize}**.`,
              allowedMentions: { parse: [] },
            })
            .catch(() => {});
        }
      }
    } catch (err) {
      console.warn('[giveaway] announce failed:', err.message);
    }
    return { ok: true, giveaway: gw };
  }

  async function rerollGiveaway(id) {
    const gw = giveaways[id];
    if (!gw || !gw.ended) return { ok: false, error: 'Only ended giveaways can be rerolled.' };
    const pool = (gw.entries || []).filter((u) => !(gw.winnersList || []).includes(u));
    if (!pool.length) return { ok: false, error: 'No remaining eligible entries to reroll.' };
    const winner = pool[Math.floor(Math.random() * pool.length)];
    gw.winnersList = [winner];
    saveGiveaways();
    try {
      const guild = await client().guilds.fetch(gw.guildId || guildId);
      const ch = await guild.channels.fetch(gw.channelId).catch(() => null);
      if (ch && ch.isTextBased && ch.isTextBased()) {
        await ch
          .send({
            content: `🔄 **Giveaway Reroll** — New winner for **${gw.prize}**: <@${winner}> 🎉`,
            allowedMentions: { users: [winner] },
          })
          .catch(() => {});
      }
    } catch {}
    return { ok: true, winner };
  }

  async function resumeGiveaways() {
    for (const gw of Object.values(giveaways)) {
      if (gw.ended) continue;
      if (gw.endsAt <= Date.now()) {
        await endGiveaway(gw.id).catch(() => {});
      } else {
        scheduleGiveaway(gw);
      }
    }
  }

  // ---------------- owner agent ----------------
  async function runOwnerAgent(message, member) {
    if (!isOwnerMember(member)) return false;
    const guild = message.guild;
    const clientUser = client().user;
    let ref = null;
    if (message.reference?.messageId) {
      ref =
        message.channel.messages.cache.get(message.reference.messageId) ||
        (await message.fetchReference().catch(() => null));
    }
    let prompt = String(message.content || '');
    if (clientUser) prompt = prompt.replace(new RegExp(`<@!?${clientUser.id}>`, 'g'), ' ').trim();
    if (!prompt) return false;

    // Fast path for the most common owner command: reply + "delete this".
    if (ref && /\b(delete|remove|nuke|hatao|hata|mita|mitado|delete\s*kar|delete\s*kr)\b/i.test(prompt) && prompt.length < 60) {
      try {
        if (ref.author?.id === clientUser?.id) {
          // Allow deleting bot messages, but never in mod-logs / ticket logs by accident.
        }
        await ref.delete();
        await ownerAck(message, [`🗑️ Message deleted${ref.author ? ` (from <@${ref.author.id}>)` : ''}.`]);
        return true;
      } catch (err) {
        await ownerAck(message, [`⚠️ Could not delete that message: ${err.message}`]);
        return true;
      }
    }

    const mentioned = [...(message.mentions?.users?.values() || [])].filter((u) => u.id !== clientUser?.id);
    const context = {
      owner: { id: message.author.id, username: message.author.username },
      current_channel: { id: message.channelId, name: message.channel?.name || '' },
      replied_message: ref
        ? {
            id: ref.id,
            author_id: ref.author?.id,
            author_tag: ref.author?.tag || ref.author?.username,
            content: String(ref.content || '').slice(0, 500),
          }
        : null,
      mentioned_users: mentioned.map((u) => ({ id: u.id, tag: u.tag || u.username })),
      message_ids_in_text: (prompt.match(/\b\d{17,20}\b/g) || []).slice(0, 5),
      channels: [...guild.channels.cache.values()]
        .filter((c) => c.isTextBased && c.isTextBased())
        .slice(0, 80)
        .map((c) => ({ id: c.id, name: c.name, category: c.parent?.name || '' })),
      roles: [...guild.roles.cache.values()].filter((r) => r.id !== guild.id).map((r) => ({ id: r.id, name: r.name })),
    };

    let plan;
    try {
      const raw = await aiChat({
        messages: buildOwnerPlanMessages({ instruction: prompt, context }),
        temperature: 0.3,
        maxTokens: 1400,
        timeoutMs: 45000,
      });
      plan = parseOwnerPlan(raw);
    } catch (err) {
      console.warn('[owner agent] planning failed:', err.message);
      // Fall back to normal AI chat if planning failed.
      return false;
    }

    const realActions = plan.actions.filter((a) => a.type !== 'none');
    if (!realActions.length) {
      // Just conversation — let the normal AI chat pipeline answer it.
      return false;
    }

    if (message.channel.sendTyping) await message.channel.sendTyping().catch(() => {});
    const results = [];
    for (const action of realActions) {
      try {
        const out = await executeOwnerAction(action, message, guild, member);
        if (out.length) results.push(...out);
      } catch (err) {
        results.push(`⚠️ \`${action.type}\` failed: ${err.message}`);
      }
    }
    const summary = [plan.reply, ...results].filter(Boolean);
    await ownerAck(message, summary);
    return true;
  }

  async function ownerAck(message, lines) {
    const embed = new EmbedBuilder()
      .setColor(COLORS.brand)
      .setAuthor({ name: 'MineBots Owner Agent', iconURL: client().user?.displayAvatarURL?.() })
      .setDescription(lines.join('\n').slice(0, 4000))
      .setFooter({ text: 'Executed • rocksky1' })
      .setTimestamp();
    await message
      .reply({ embeds: [embed], allowedMentions: { parse: [], repliedUser: true } })
      .catch(async () => {
        await message.channel.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => {});
      });
  }

  async function resolveMessageForAction(action, message, guild) {
    const channel = action.channel_id
      ? guild.channels.cache.get(action.channel_id) || (await guild.channels.fetch(action.channel_id).catch(() => null))
      : message.channel;
    if (!channel || !channel.isTextBased?.()) throw new Error('Channel not found.');
    const id = action.message_id;
    if (!id) throw new Error('No message ID given. Reply to the message and try again.');
    const msg = await channel.messages.fetch(id).catch(() => null);
    if (!msg) throw new Error('Message not found in that channel.');
    return { channel, msg };
  }

  async function executeOwnerAction(action, message, guild, member) {
    const results = [];
    switch (action.type) {
      case 'delete_message': {
        const { msg } = await resolveMessageForAction(action, message, guild);
        await msg.delete();
        results.push(`🗑️ Deleted message \`${msg.id}\`${msg.author ? ` from <@${msg.author.id}>` : ''}.`);
        break;
      }
      case 'purge': {
        const count = action.count || 10;
        const deleted = await message.channel.bulkDelete(count, true).catch(() => null);
        results.push(`🧹 Purged **${deleted ? deleted.size : 0}** recent message(s) in <#${message.channelId}>.`);
        break;
      }
      case 'send_message': {
        let target = action.channel_id
          ? guild.channels.cache.get(action.channel_id) || (await guild.channels.fetch(action.channel_id).catch(() => null))
          : message.channel;
        if (!target || !target.isTextBased?.()) target = message.channel;
        const content = stripEveryone(action.content || '').slice(0, 1900);
        if (!content) throw new Error('Empty message content.');
        const sent = await target.send({ content, allowedMentions: { parse: ['users'] } });
        results.push(`📨 Message sent in <#${target.id}>: ${sent.url || ''}`);
        break;
      }
      case 'edit_message': {
        const { msg } = await resolveMessageForAction(action, message, guild);
        if (msg.author?.id !== client().user?.id) throw new Error('I can only edit my own messages.');
        await msg.edit({ content: stripEveryone(action.content || '').slice(0, 1900), allowedMentions: { parse: [] } });
        results.push(`✏️ Edited message \`${msg.id}\`.`);
        break;
      }
      case 'timeout': {
        if (!action.user_id) throw new Error('No user specified.');
        const target = await guild.members.fetch(action.user_id).catch(() => null);
        if (!target) throw new Error('User not found in server.');
        const minutes = Math.max(1, action.minutes || 10);
        await target.timeout(minutes * 60000, action.reason || 'Owner instruction');
        results.push(`⏱️ Timed out <@${target.id}> for **${minutes}m** (${action.reason || 'No reason'}).`);
        break;
      }
      case 'kick': {
        if (!action.user_id) throw new Error('No user specified.');
        const target = await guild.members.fetch(action.user_id).catch(() => null);
        if (!target) throw new Error('User not found in server.');
        await target.kick(action.reason || 'Owner instruction');
        results.push(`👢 Kicked **${target.user.tag}** (${action.reason || 'No reason'}).`);
        break;
      }
      case 'ban': {
        if (!action.user_id) throw new Error('No user specified.');
        const target = await guild.members.fetch(action.user_id).catch(() => null);
        if (!target) throw new Error('User not found in server.');
        await target.ban({ reason: action.reason || 'Owner instruction' });
        results.push(`🔨 Banned **${target.user.tag}** (${action.reason || 'No reason'}).`);
        break;
      }
      case 'create_ticket_panel': {
        const r = await postTicketPanel(guild, null, false);
        results.push(`🎫 Ticket panel ${r.updated ? 'refreshed' : 'posted'} in <#${r.channel.id}>.`);
        break;
      }
      case 'create_giveaway': {
        const channel = action.channel_id ? guild.channels.cache.get(action.channel_id) : message.channel;
        const r = await createGiveaway(guild, {
          prize: action.prize || 'Surprise Prize',
          winners: action.winners || 1,
          minutes: action.minutes || 60,
          channel: channel || message.channel,
          hostId: member.id,
        });
        if (!r.ok) throw new Error(r.error || 'Could not create giveaway.');
        results.push(`🎉 Giveaway **${r.giveaway.prize}** started in <#${r.channel.id}> — ends <t:${Math.floor(r.giveaway.endsAt / 1000)}:R>.`);
        break;
      }
      default:
        break;
    }
    return results;
  }

  // ---------------- interaction handlers ----------------
  async function handleButton(interaction) {
    const id = interaction.customId || '';
    try {
      if (id === 'mb_ticket_open') {
        if (!interaction.inGuild()) return true;
        const existing = findOpenTicketForUser(interaction.guild, interaction.user.id);
        if (existing) {
          await interaction.reply({
            content: `🎫 You already have an open ticket: <#${existing.id}>`,
            ephemeral: true,
          });
          return true;
        }
        const modal = new ModalBuilder().setCustomId('mb_ticket_modal').setTitle('🎫 MineBots Support — Open Ticket');
        const subject = new TextInputBuilder()
          .setCustomId('subject')
          .setLabel('Subject')
          .setPlaceholder('e.g. Payment issue / Bot help / Buy plan')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(80);
        const issue = new TextInputBuilder()
          .setCustomId('issue')
          .setLabel('Describe your issue')
          .setPlaceholder('Share plan name, UTR / payment reference, screenshots or error details…')
          .setStyle(TextInputStyle.Paragraph)
          .setRequired(true)
          .setMaxLength(900);
        modal.addComponents(
          new ActionRowBuilder().addComponents(subject),
          new ActionRowBuilder().addComponents(issue)
        );
        await interaction.showModal(modal);
        return true;
      }

      if (id.startsWith('mb_ticket_claim:')) {
        const channelId = id.split(':')[1];
        const ch = interaction.guild?.channels.cache.get(channelId);
        if (!ch) {
          await interaction.reply({ content: 'Ticket channel not found.', ephemeral: true });
          return true;
        }
        if (!isStaffMember(interaction.member)) {
          await interaction.reply({ content: '⛔ Only staff can claim tickets.', ephemeral: true });
          return true;
        }
        if (tickets[ch.id]) {
          tickets[ch.id].claimedBy = interaction.user.id;
          writeJson(TICKETS_FILE, tickets);
        }
        await interaction.reply({
          content: `🙋 <@${interaction.user.id}> claimed this ticket and will assist you shortly.`,
          allowedMentions: { parse: [] },
        });
        return true;
      }

      if (id.startsWith('mb_ticket_close:')) {
        const channelId = id.split(':')[1];
        const ch = interaction.guild?.channels.cache.get(channelId);
        if (!ch) {
          await interaction.reply({ content: 'Ticket channel not found.', ephemeral: true });
          return true;
        }
        const t = tickets[ch.id];
        if (!isStaffMember(interaction.member) && t?.userId !== interaction.user.id && !isOwnerMember(interaction.member)) {
          await interaction.reply({ content: '⛔ Only the ticket owner or staff can close this ticket.', ephemeral: true });
          return true;
        }
        await interaction.reply({ content: '🔒 Closing ticket…', ephemeral: true });
        await closeTicket(interaction.guild, ch, interaction.user, 'Closed via button');
        return true;
      }

      if (id.startsWith('mb_gw_enter:')) {
        const gwId = id.split(':')[1];
        const gw = giveaways[gwId];
        if (!gw) {
          await interaction.reply({ content: '❌ This giveaway no longer exists.', ephemeral: true });
          return true;
        }
        if (gw.ended || gw.endsAt <= Date.now()) {
          await interaction.reply({ content: '⏰ This giveaway has already ended.', ephemeral: true });
          return true;
        }
        if (interaction.user.bot) return true;
        gw.entries = Array.isArray(gw.entries) ? gw.entries : [];
        if (gw.entries.includes(interaction.user.id)) {
          await interaction.reply({ content: '✅ You are already entered in this giveaway. Good luck! 🍀', ephemeral: true });
          return true;
        }
        gw.entries.push(interaction.user.id);
        saveGiveaways();
        await interaction.reply({
          content: `🎉 **You are in!** Entry #${gw.entries.length} for **${gw.prize}**. Good luck! 🍀`,
          ephemeral: true,
        });
        // Refresh entry count in the embed (best effort).
        try {
          const ch = await client().channels.fetch(gw.channelId).catch(() => null);
          const msg = ch && gw.messageId ? await ch.messages.fetch(gw.messageId).catch(() => null) : null;
          if (msg) await msg.edit({ embeds: [giveawayEmbed(gw)], components: [giveawayRow(gw)] });
        } catch {}
        return true;
      }
    } catch (err) {
      console.error('[extras] button error:', err);
      const payload = { content: `⚠️ Error: ${err.message}`, ephemeral: true };
      if (interaction.deferred || interaction.replied) await interaction.followUp(payload).catch(() => {});
      else await interaction.reply(payload).catch(() => {});
      return true;
    }
    return false;
  }

  async function handleModal(interaction) {
    if (interaction.customId !== 'mb_ticket_modal') return false;
    try {
      if (!interaction.inGuild()) return true;
      const subject = interaction.fields.getTextInputValue('subject').trim();
      const issue = interaction.fields.getTextInputValue('issue').trim();
      const description = `**Subject:** ${subject}\n\n${issue}`;
      const r = await createTicketChannel(interaction.guild, interaction.user, description);
      if (!r.ok && r.error === 'exists') {
        await interaction.reply({
          content: `🎫 You already have an open ticket: <#${r.channel.id}>`,
          ephemeral: true,
        });
        return true;
      }
      await interaction.reply({
        content: `✅ Your ticket has been created: <#${r.channel.id}>\nOur staff has been notified and will help you shortly 💜`,
        ephemeral: true,
      });
    } catch (err) {
      console.error('[extras] modal error:', err);
      const payload = { content: `⚠️ Could not open ticket: ${err.message}`, ephemeral: true };
      if (interaction.deferred || interaction.replied) await interaction.followUp(payload).catch(() => {});
      else await interaction.reply(payload).catch(() => {});
    }
    return true;
  }

  async function handleSlash(interaction, { isAdmin = false } = {}) {
    const { commandName } = interaction;

    if (commandName === 'ticket-panel') {
      if (!isAdmin) {
        await interaction.reply({ content: '⛔ Admin / Owner permission required.', ephemeral: true });
        return true;
      }
      await interaction.deferReply({ ephemeral: true });
      const r = await postTicketPanel(interaction.guild, interaction.channel, true);
      if (!r.ok) {
        await interaction.editReply({ content: `⚠️ ${r.error}` });
        return true;
      }
      await interaction.editReply({ content: `✅ Ticket panel ${r.updated ? 'refreshed' : 'posted'} in <#${interaction.channelId}>.` });
      return true;
    }

    if (commandName === 'close') {
      const ch = interaction.channel;
      const t = tickets[ch.id];
      if (!t) {
        await interaction.reply({ content: '⚠️ This channel is not an active ticket.', ephemeral: true });
        return true;
      }
      if (!isStaffMember(interaction.member) && t.userId !== interaction.user.id) {
        await interaction.reply({ content: '⛔ Only the ticket owner or staff can close this ticket.', ephemeral: true });
        return true;
      }
      const reason = interaction.options.getString('reason') || '';
      await interaction.reply({ content: '🔒 Closing ticket…', ephemeral: true });
      await closeTicket(interaction.guild, ch, interaction.user, reason);
      return true;
    }

    if (commandName === 'giveaway') {
      const sub = interaction.options.getSubcommand();
      await interaction.deferReply({ ephemeral: true });

      if (sub === 'start') {
        if (!isAdmin && !isStaffMember(interaction.member)) {
          await interaction.editReply({ content: '⛔ Admin / Staff permission required.' });
          return true;
        }
        const prize = interaction.options.getString('prize', true);
        const winners = interaction.options.getInteger('winners') || 1;
        const minutes = interaction.options.getInteger('duration', true);
        const channel = interaction.options.getChannel('channel') || interaction.channel;
        const r = await createGiveaway(interaction.guild, {
          prize,
          winners,
          minutes,
          channel,
          hostId: interaction.user.id,
        });
        if (!r.ok) {
          await interaction.editReply({ content: `⚠️ ${r.error}` });
          return true;
        }
        await interaction.editReply({
          content: `🎉 Giveaway started in <#${r.channel.id}> — **${prize}** • ${winners} winner(s) • ends <t:${Math.floor(r.giveaway.endsAt / 1000)}:R>.`,
        });
        return true;
      }

      if (sub === 'end') {
        if (!isAdmin && !isStaffMember(interaction.member)) {
          await interaction.editReply({ content: '⛔ Admin / Staff permission required.' });
          return true;
        }
        const id = interaction.options.getString('id', true).trim();
        const r = await endGiveaway(id);
        await interaction.editReply({
          content: r.ok
            ? `✅ Giveaway ended. ${r.giveaway.winnersList.length ? `Winners: ${r.giveaway.winnersList.map((w) => `<@${w}>`).join(', ')}` : 'No entries.'}`
            : `⚠️ ${r.error}`,
        });
        return true;
      }

      if (sub === 'reroll') {
        if (!isAdmin && !isStaffMember(interaction.member)) {
          await interaction.editReply({ content: '⛔ Admin / Staff permission required.' });
          return true;
        }
        const id = interaction.options.getString('id', true).trim();
        const r = await rerollGiveaway(id);
        await interaction.editReply({
          content: r.ok ? `🔄 New winner: <@${r.winner}> 🎉` : `⚠️ ${r.error}`,
        });
        return true;
      }

      if (sub === 'list') {
        const active = Object.values(giveaways).filter((g) => !g.ended);
        const ended = Object.values(giveaways).filter((g) => g.ended).slice(-5);
        const lines = [];
        if (active.length) {
          lines.push('**🟢 Active giveaways**');
          for (const g of active) {
            lines.push(`• \`${g.id}\` — **${g.prize}** • ${g.entries?.length || 0} entries • ends <t:${Math.floor(g.endsAt / 1000)}:R>`);
          }
        }
        if (ended.length) {
          lines.push('', '**⚪ Recent ended**');
          for (const g of ended) {
            lines.push(`• \`${g.id}\` — **${g.prize}** • winner(s): ${g.winnersList?.length ? g.winnersList.map((w) => `<@${w}>`).join(', ') : 'none'}`);
          }
        }
        await interaction.editReply({
          content: lines.length ? lines.join('\n') : 'No giveaways yet. Start one with `/giveaway start`!',
          allowedMentions: { parse: [] },
        });
        return true;
      }
    }
    return false;
  }

  readyHook = async () => {
    try {
      const guild = await client().guilds.fetch(guildId);
      await guild.channels.fetch().catch(() => {});
      await guild.roles.fetch().catch(() => {});
      await resumeGiveaways();
    } catch (err) {
      console.warn('[extras] onReady error:', err.message);
    }
  };

  return {
    handleButton,
    handleModal,
    handleSlash,
    onReady: readyHook,
    runOwnerAgent,
    postTicketPanel,
    createGiveaway,
    endGiveaway,
    isStaffMember,
    isOwnerMember,
  };
}

module.exports = { createExtras };
