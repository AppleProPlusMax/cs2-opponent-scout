// 选图助手：地图池、样本收缩与 BAN / PICK 推荐。所有输入都来自 normalizeStats 的 mapStats。
export const MAP_POOL = [
  { id: 'de_ancient', zh: '远古遗迹', en: 'Ancient' },
  { id: 'de_anubis', zh: '阿努比斯', en: 'Anubis' },
  { id: 'de_cache', zh: '死城之谜', en: 'Cache' },
  { id: 'de_dust2', zh: '炙热沙城Ⅱ', en: 'Dust II' },
  { id: 'de_inferno', zh: '炼狱小镇', en: 'Inferno' },
  { id: 'de_mirage', zh: '荒漠迷城', en: 'Mirage' },
  { id: 'de_nuke', zh: '核子危机', en: 'Nuke' },
];
export const POOL_META = {
  asOf: '2026-11-10',
  label: 'CS2 Active Duty（2026-07-08 起：Cache 替换 Overpass）',
  sources: ['https://senseos.gg/guides/counter-strike-2/map-pool-history/', 'https://boostpirate.com/guides/cs2-map-pool'],
  note: '完美平台天梯实际可选图池与 BP 规则未公开核实，可能有每周禁图；以客户端显示为准。',
};
// K = 先验强度（等价于“虚拟的 K 场 50% 胜率、Rating 1.00 的比赛”）。
export const K = 8;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const round = (v, d = 3) => (typeof v === 'number' && Number.isFinite(v) ? Number(v.toFixed(d)) : null);

/** 单个玩家在单张地图上的舒适度；玩家资料不可用时返回 null（不当作 0）。 */
export function playerMapScore(player, mapId) {
  if (player?.status !== 'ready') return null;
  const m = (player.mapStats || []).find(x => x.map === mapId);
  const n = m?.matches ?? 0, w = m?.wins ?? 0;
  const ratingSum = typeof m?.ratingSum === 'number' ? m.ratingSum : null;
  const shrunkWin = (w + K * 0.5) / (n + K);
  const shrunkRating = ratingSum !== null ? (ratingSum + K * 1) / (n + K) : 1;
  const exp = n / (n + K);
  const comfort = clamp(50 + 15 * (shrunkWin - 0.5) / 0.1 + 15 * (shrunkRating - 1) / 0.15 + 10 * (2 * exp - 1), 0, 100);
  return { n, w, ratingSum, adrSum: typeof m?.adrSum === 'number' ? m.adrSum : null, rawWin: n > 0 ? w / n : null, shrunkWin, shrunkRating, comfort, listed: !!m };
}

export function teamMap(players, mapId) {
  const unavailable = { hidden: 0, missing: 0, error: 0, pending: 0 };
  const rows = [];
  for (const p of players) {
    const s = playerMapScore(p, mapId);
    if (s) rows.push({ p, s });
    else if (p.status in unavailable) unavailable[p.status]++;
    else unavailable.pending++;
  }
  if (!rows.length) return { available: 0, total: players.length, unavailable, comfort: null };
  const sum = f => rows.reduce((a, r) => a + f(r), 0);
  const n = sum(r => r.s.n), w = sum(r => r.s.w);
  const rated = rows.filter(r => r.s.ratingSum !== null && r.s.n > 0), adrRows = rows.filter(r => r.s.adrSum !== null && r.s.n > 0);
  const sorted = rows.filter(r => r.s.n > 0).sort((a, b) => b.s.comfort - a.s.comfort); // 0 场的人不评“最强/最弱”
  const who = r => ({ steamId: r.p.steamId, name: r.p.name || r.p.steamId, matches: r.s.n, winRate: round(r.s.rawWin), comfort: round(r.s.comfort, 1) });
  return {
    available: rows.length, total: players.length, unavailable,
    matches: n, wins: w,
    rawWin: n > 0 ? round(w / n) : null,
    shrunkWin: round((w + K * 0.5) / (n + K)),
    rating: rated.length ? round(rated.reduce((a, r) => a + r.s.ratingSum, 0) / rated.reduce((a, r) => a + r.s.n, 0)) : null,
    adr: adrRows.length ? round(adrRows.reduce((a, r) => a + r.s.adrSum, 0) / adrRows.reduce((a, r) => a + r.s.n, 0), 1) : null,
    comfort: round(sum(r => r.s.comfort) / rows.length, 1),
    best: sorted.length ? who(sorted[0]) : null, worst: sorted.length > 1 ? who(sorted[sorted.length - 1]) : null,
    perPlayer: rows.map(r => ({ steamId: r.p.steamId, n: r.s.n, rawWin: round(r.s.rawWin), comfort: round(r.s.comfort, 1), listed: r.s.listed })),
    confidence: n < 15 || rows.length < 3 ? 'low' : n < 60 ? 'medium' : 'high',
  };
}

export function buildMatrix(players) {
  const opp = players.filter(p => p.team === 'opp'), mine = players.filter(p => p.team === 'mine');
  const maps = MAP_POOL.map(m => {
    const o = teamMap(opp, m.id), y = mine.length ? teamMap(mine, m.id) : null;
    const delta = o.comfort !== null && y?.comfort != null ? round(y.comfort - o.comfort, 1) : null;
    return { ...m, opp: o, mine: y, delta };
  });
  const scored = maps.filter(m => m.opp.comfort !== null);
  const ban = [...scored].sort((a, b) => b.opp.comfort - a.opp.comfort).slice(0, 3).map(m => ({ id: m.id, zh: m.zh, en: m.en, score: m.opp.comfort, confidence: m.opp.confidence, reason: `对手 ${m.opp.matches} 场 · 收缩胜率 ${Math.round(m.opp.shrunkWin * 100)}%${m.opp.best ? ` · 最强 ${m.opp.best.name}` : ''}` }));
  const banTop = new Set(ban.slice(0, 2).map(m => m.id));
  const pickScore = m => (m.delta !== null ? m.delta : 50 - m.opp.comfort);
  const pick = scored.filter(m => !banTop.has(m.id)).sort((a, b) => pickScore(b) - pickScore(a)).slice(0, 3).map(m => ({ id: m.id, zh: m.zh, en: m.en, score: round(pickScore(m), 1), basis: m.delta !== null ? '我方舒适度 − 对手舒适度' : '50 − 对手舒适度', confidence: m.opp.confidence, reason: m.delta !== null ? `我方 ${m.mine.comfort} vs 对手 ${m.opp.comfort} · 对手 ${m.opp.matches} 场` : `对手 ${m.opp.matches} 场 · ${m.opp.matches ? `收缩胜率 ${Math.round(m.opp.shrunkWin * 100)}%` : "无对局记录"}${m.opp.worst ? ` · 最弱 ${m.opp.worst.name}` : m.opp.matches === 0 ? ' · 对手无人打过' : ''}` }));
  return { pool: POOL_META, k: K, maps, ban, pick, oppReady: opp.filter(p => p.status === 'ready').length, mineReady: mine.filter(p => p.status === 'ready').length, oppTotal: opp.length, mineTotal: mine.length };
}
