'use strict';

/** MineBots SaaS backend tools (admin/owner). Uses the bot's authenticated apiRequest. */
function register(add, h) {
  const { apiRequest, normalize, clamp } = h;
  const C = 'MineBots SaaS';
  const A = { adminOnly: true };

  const overview = () => apiRequest('/api/admin/overview');
  const summarizeUsers = (users, limit = 25) =>
    (users || []).slice(0, limit).map((u) => ({ id: u.id, email: u.email, name: u.name || null, planId: u.planId || 'none', maxBots: u.maxBots || 0, planExpiresAt: u.planExpiresAt || null, discordLinked: Boolean(u.discordId) }));

  async function resolveUser(a) {
    if (a.userId) return { id: String(a.userId) };
    const q = normalize(a.email || a.user || a.query || '');
    if (!q) return null;
    const data = await overview();
    const u = (data.users || []).find((x) => normalize(x.email) === q) || (data.users || []).find((x) => normalize(x.email).includes(q)) || (data.users || []).find((x) => String(x.id) === q);
    return u || null;
  }

  add('mb_health', C, 'Check MineBots Render backend health.', {},
    async () => {
      const d = await apiRequest('/health');
      return { ok: true, ...d, summary: `Backend health: ${d.ok === false ? 'DOWN' : 'UP'}` };
    }, { adminOnly: false });

  add('mb_overview', C, 'Fetch the full MineBots admin overview (stats, nodes, users, payments, coupons).', {},
    async () => {
      const d = await overview();
      return { ok: true, ...d, summary: `Overview loaded • ${d.users?.length ?? 0} user(s), ${d.payments?.length ?? 0} payment(s)` };
    }, A);

  add('mb_stats', C, 'Get MineBots SaaS summary statistics (users, active plans, pending payments, nodes).', {},
    async () => {
      const d = await overview();
      const stats = d.stats || {};
      const pending = (d.payments || []).filter((p) => p.status === 'pending').length;
      return {
        ok: true, stats,
        pendingPayments: pending,
        usersTotal: stats.totalUsers ?? (d.users || []).length,
        activePlans: stats.activePlans ?? (d.users || []).filter((u) => u.planId && u.planId !== 'none').length,
        nodes: (d.nodes || []).length,
        summary: `${stats.totalUsers ?? (d.users || []).length} users • ${stats.activePlans ?? 0} active plans • ${pending} pending payment(s)`,
      };
    }, A);

  add('mb_list_bots', C, 'List all Minecraft bots on MineBots backend.', {},
    async () => {
      const d = await apiRequest('/api/bots');
      const bots = Array.isArray(d) ? d : (d.bots || []);
      return { ok: true, count: bots.length, bots: bots.slice(0, 50), summary: `${bots.length} Minecraft bot(s)` };
    }, A);

  add('mb_start_bot', C, 'Start a Minecraft bot by ID.', { botId: 'bot ID' },
    async (_ctx, a) => {
      if (!a.botId) return { ok: false, error: 'botId required.' };
      const d = await apiRequest(`/api/bots/${encodeURIComponent(a.botId)}/start`, { method: 'POST' });
      return { ok: true, ...d, summary: `Bot ${a.botId} start requested` };
    }, A);

  add('mb_stop_bot', C, 'Stop a Minecraft bot by ID.', { botId: 'bot ID' },
    async (_ctx, a) => {
      if (!a.botId) return { ok: false, error: 'botId required.' };
      const d = await apiRequest(`/api/bots/${encodeURIComponent(a.botId)}/stop`, { method: 'POST' });
      return { ok: true, ...d, summary: `Bot ${a.botId} stop requested` };
    }, A);

  add('mb_restart_bot', C, 'Restart a Minecraft bot by ID (stop then start).', { botId: 'bot ID' },
    async (_ctx, a) => {
      if (!a.botId) return { ok: false, error: 'botId required.' };
      const id = encodeURIComponent(a.botId);
      await apiRequest(`/api/bots/${id}/stop`, { method: 'POST' }).catch(() => null);
      await new Promise((r) => setTimeout(r, 900));
      const d = await apiRequest(`/api/bots/${id}/start`, { method: 'POST' });
      return { ok: true, ...d, summary: `Bot ${a.botId} restarted` };
    }, A);

  add('mb_list_users', C, 'List registered MineBots web users & their plans.',
    { limit: 'number 1-100 (default 25)', query: 'optional email/name filter' },
    async (_ctx, a) => {
      const d = await overview();
      let users = d.users || [];
      if (a.query) {
        const q = normalize(a.query);
        users = users.filter((u) => normalize(u.email).includes(q) || normalize(u.name).includes(q));
      }
      const limit = clamp(a.limit, 1, 100, 25);
      return { ok: true, total: users.length, shown: Math.min(limit, users.length), users: summarizeUsers(users, limit), summary: `${users.length} user(s) found` };
    }, A);

  add('mb_find_user', C, 'Find a MineBots user by email, name or ID with plan details.',
    { query: 'email, name or user ID' },
    async (_ctx, a) => {
      const d = await overview();
      const q = normalize(a.query || '');
      if (!q) return { ok: false, error: 'query required.' };
      const users = (d.users || []).filter((u) => normalize(u.email).includes(q) || normalize(u.name).includes(q) || String(u.id) === q);
      return { ok: true, matches: users.length, users: summarizeUsers(users, 10), summary: `${users.length} matching user(s)` };
    }, A);

  add('mb_list_payments', C, 'List UPI payments on MineBots (pending, approved, rejected).',
    { status: 'optional filter: pending|approved|rejected', limit: 'number 1-100 (default 30)' },
    async (_ctx, a) => {
      const d = await overview();
      let payments = d.payments || [];
      const st = normalize(a.status);
      if (st) payments = payments.filter((p) => normalize(p.status) === st);
      payments = payments.slice(0, clamp(a.limit, 1, 100, 30)).map((p) => ({ id: p.id, userEmail: p.userEmail, planName: p.planName, amountInr: p.amountInr, utr: p.utr, status: p.status, createdAt: p.createdAt }));
      return { ok: true, count: payments.length, payments, summary: `${payments.length} payment(s)` };
    }, A);

  add('mb_pending_payments', C, 'List only pending UPI payments waiting for approval.', {},
    async () => {
      const d = await overview();
      const pending = (d.payments || []).filter((p) => p.status === 'pending').map((p) => ({ id: p.id, userEmail: p.userEmail, planName: p.planName, amountInr: p.amountInr, utr: p.utr, createdAt: p.createdAt }));
      return { ok: true, count: pending.length, payments: pending, summary: `${pending.length} pending payment(s)` };
    }, A);

  add('mb_approve_payment', C, 'Approve a pending UPI payment by ID (activates the user plan).',
    { paymentId: 'payment ID', note: 'optional approval note' },
    async (_ctx, a) => {
      if (!a.paymentId) return { ok: false, error: 'paymentId required.' };
      const d = await apiRequest(`/api/admin/payments/${encodeURIComponent(a.paymentId)}/approve`, { method: 'POST', body: JSON.stringify({ note: a.note || 'Approved via Discord AI Agent' }) });
      return { ok: true, ...d, summary: `Payment ${a.paymentId} approved` };
    }, A);

  add('mb_reject_payment', C, 'Decline a pending UPI payment by ID.',
    { paymentId: 'payment ID', note: 'optional decline note' },
    async (_ctx, a) => {
      if (!a.paymentId) return { ok: false, error: 'paymentId required.' };
      const d = await apiRequest(`/api/admin/payments/${encodeURIComponent(a.paymentId)}/decline`, { method: 'POST', body: JSON.stringify({ note: a.note || 'Declined via Discord AI Agent' }) });
      return { ok: true, ...d, summary: `Payment ${a.paymentId} declined` };
    }, A);

  add('mb_revenue_summary', C, 'Summarize MineBots revenue from payments (approved vs pending vs rejected).', {},
    async () => {
      const d = await overview();
      const payments = d.payments || [];
      const sum = (arr) => arr.reduce((t, p) => t + (Number(p.amountInr) || 0), 0);
      const approved = payments.filter((p) => ['approved', 'paid', 'completed', 'success'].includes(normalize(p.status)));
      const pending = payments.filter((p) => normalize(p.status) === 'pending');
      const rejected = payments.filter((p) => ['rejected', 'declined', 'failed'].includes(normalize(p.status)));
      return {
        ok: true, totalPayments: payments.length,
        approvedCount: approved.length, approvedRevenueInr: sum(approved),
        pendingCount: pending.length, pendingAmountInr: sum(pending),
        rejectedCount: rejected.length,
        byPlan: approved.reduce((m, p) => { const k = p.planName || 'unknown'; m[k] = (m[k] || 0) + (Number(p.amountInr) || 0); return m; }, {}),
        summary: `Approved ₹${sum(approved)} (${approved.length}) • Pending ₹${sum(pending)} (${pending.length})`,
      };
    }, A);

  add('mb_list_keys', C, 'List all MineBots license keys.', {},
    async () => {
      const d = await apiRequest('/api/admin/keys');
      const keys = Array.isArray(d) ? d : (d.keys || []);
      return { ok: true, count: keys.length, keys: keys.slice(0, 60), summary: `${keys.length} license key(s)` };
    }, A);

  add('mb_create_key', C, 'Generate a new MineBots license key.',
    { planId: 'starter|pro|ultimate|custom|permanent', maxBots: 'number', durationDays: 'number', permanent: 'boolean' },
    async (_ctx, a) => {
      const d = await apiRequest('/api/admin/keys', { method: 'POST', body: JSON.stringify({ planId: a.planId || 'pro', maxBots: Number(a.maxBots) || 3, durationDays: Number(a.durationDays) || 28, permanent: Boolean(a.permanent) }) });
      return { ok: true, ...d, summary: `License key created (${a.planId || 'pro'})` };
    }, A);

  add('mb_list_coupons', C, 'List all MineBots discount coupons.', {},
    async () => {
      const d = await apiRequest('/api/admin/coupons');
      const coupons = d.coupons || [];
      return { ok: true, count: coupons.length, coupons: coupons.map((c) => ({ code: c.code, discountPercent: c.discountPercent, usedCount: c.usedCount || 0, maxUses: c.maxUses || 0 })), summary: `${coupons.length} coupon(s)` };
    }, A);

  add('mb_create_coupon', C, 'Create a MineBots discount coupon.',
    { code: 'COUPON code', discountPercent: '5-90', maxUses: 'number (0 unlimited)' },
    async (_ctx, a) => {
      if (!a.code) return { ok: false, error: 'Coupon code required.' };
      const d = await apiRequest('/api/admin/coupons', { method: 'POST', body: JSON.stringify({ code: String(a.code).toUpperCase(), discountPercent: Number(a.discountPercent) || 10, maxUses: Number(a.maxUses) || 0 }) });
      const c = d.coupon || {};
      return { ok: true, ...d, summary: `Coupon ${c.code || a.code} created (${c.discountPercent || a.discountPercent}% OFF)` };
    }, A);

  add('mb_delete_coupon', C, 'Delete a MineBots coupon by code.',
    { code: 'coupon code' },
    async (_ctx, a) => {
      if (!a.code) return { ok: false, error: 'Coupon code required.' };
      const code = String(a.code).toUpperCase();
      await apiRequest(`/api/admin/coupons/${encodeURIComponent(code)}`, { method: 'DELETE' });
      return { ok: true, deleted: true, summary: `Coupon ${code} deleted` };
    }, A);

  add('mb_grant_plan', C, 'Grant or update a MineBots user plan by email or user ID.',
    { email: 'user email (preferred)', userId: 'user ID (alternative)', planId: 'starter|pro|ultimate|permanent|custom', days: 'duration days (default 28)', maxBots: 'optional custom bot limit', permanent: 'boolean' },
    async (_ctx, a) => {
      const u = await resolveUser(a);
      if (!u) return { ok: false, error: 'User not found. Give a valid email or userId.' };
      const planId = a.planId || 'pro';
      const body = { planId, permanent: Boolean(a.permanent) || planId === 'permanent', days: Number(a.days) || 28 };
      if (a.maxBots) body.customBots = Number(a.maxBots);
      const d = await apiRequest(`/api/admin/users/${encodeURIComponent(u.id)}/grant`, { method: 'POST', body: JSON.stringify(body) });
      const up = d.user || {};
      return { ok: true, ...d, summary: `Granted ${up.planId || planId} to ${up.email || u.email} (${up.maxBots ?? '?'} bots)` };
    }, A);

  add('mb_revoke_plan', C, 'Revoke a MineBots user plan by email or user ID.',
    { email: 'user email (preferred)', userId: 'user ID (alternative)' },
    async (_ctx, a) => {
      const u = await resolveUser(a);
      if (!u) return { ok: false, error: 'User not found. Give a valid email or userId.' };
      await apiRequest(`/api/admin/users/${encodeURIComponent(u.id)}/revoke`, { method: 'POST' });
      return { ok: true, revoked: true, userId: u.id, summary: `Revoked plan for ${u.email || u.id}` };
    }, A);

  add('mb_node_status', C, 'Show MineBots node status and online/total bot counts.', {},
    async () => {
      const d = await overview();
      const nodes = (d.nodes || []).map((n) => ({ id: n.id, status: n.status, online_bots: n.online_bots, total_bots: n.total_bots, uptimeSec: n.uptimeSec, memMb: n.memMb }));
      return { ok: true, count: nodes.length, nodes, summary: nodes.length ? nodes.map((n) => `${n.id}: ${n.status} (${n.online_bots ?? 0}/${n.total_bots ?? 0})`).join(' • ') : 'No nodes reported' };
    }, A);

  add('mb_api_get', C, 'Advanced: authenticated GET to any MineBots backend API path (owner only).',
    { path: 'e.g. /api/admin/overview or /health' },
    async (_ctx, a) => {
      const p = String(a.path || '').trim();
      if (!/^\/(api\/|health)/.test(p) || p.includes('..') || p.includes('//') || /\s/.test(p)) return { ok: false, error: 'Path must start with /api/ or /health (no "..", "//" or spaces).' };
      const d = await apiRequest(p);
      return { ok: true, data: d, summary: `GET ${p} succeeded` };
    }, { ownerOnly: true });

  add('mb_api_post', C, 'Advanced: authenticated POST to any MineBots backend API path with a JSON body (owner only).',
    { path: 'e.g. /api/admin/payments/123/approve', body: 'object or JSON string body' },
    async (_ctx, a) => {
      const p = String(a.path || '').trim();
      if (!/^\/api\//.test(p) || p.includes('..') || p.includes('//') || /\s/.test(p)) return { ok: false, error: 'Path must start with /api/ (no "..", "//" or spaces).' };
      let body = a.body ?? {};
      if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch { return { ok: false, error: 'body must be a JSON object or valid JSON string.' }; }
      }
      const d = await apiRequest(p, { method: 'POST', body: JSON.stringify(body) });
      return { ok: true, data: d, summary: `POST ${p} succeeded` };
    }, { ownerOnly: true });
}

module.exports = { register };
