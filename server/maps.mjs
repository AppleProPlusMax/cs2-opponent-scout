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
export const K_PLAYER = 15;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const round = (v, d = 3) => (typeof v === 'number' && Number.isFinite(v) ? Number(v.toFixed(d)) : null);
const MAP_ZH = Object.fromEntries(MAP_POOL.map(m => [m.id, m.zh]));

/** 单个玩家综合实力分（0–100，中性 50，按场次向中性收缩）及擅长图；不可用资料返回 null（不评马匹）。 */
export function scorePlayer(player) {
  if (player?.status !== 'ready') return null;
  const ms = Array.isArray(player.mapStats) ? player.mapStats : [];
  const mapN = ms.reduce((a, m) => a + (m.matches || 0), 0);
  const n = typeof player.matches === 'number' && player.matches > 0 ? player.matches : mapN;
  const mapWin = mapN > 0 ? ms.reduce((a, m) => a + (m.wins || 0), 0) / mapN : null;
  const ratedMaps = ms.filter(m => typeof m.ratingSum === 'number' && m.matches > 0);
  const mapRating = ratedMaps.length ? ratedMaps.reduce((a, m) => a + m.ratingSum, 0) / ratedMaps.reduce((a, m) => a + m.matches, 0) : null;
  const adrMaps = ms.filter(m => typeof m.adrSum === 'number' && m.matches > 0);
  const mapAdr = adrMaps.length ? adrMaps.reduce((a, m) => a + m.adrSum, 0) / adrMaps.reduce((a, m) => a + m.matches, 0) : null;

  const rating = typeof player.rating === 'number' ? player.rating : (typeof player.pwRating === 'number' ? player.pwRating : mapRating);
  const adr = typeof player.adr === 'number' ? player.adr : mapAdr;
  const winRate = typeof player.winRate === 'number' ? player.winRate : mapWin;
  const kd = typeof player.kd === 'number' ? player.kd : null;

  const w = n / (n + K_PLAYER);
  const sRating = rating !== null ? 1 + w * (rating - 1) : 1;
  const sAdr = adr !== null ? 75 + w * (adr - 75) : 75;
  const sWin = winRate !== null ? 0.5 + w * (winRate - 0.5) : 0.5;
  const sKd = kd !== null ? 1 + w * (kd - 1) : 1;

  const power = round(clamp(
    50 + 16 * (sRating - 1) / 0.15 + 8 * (sAdr - 75) / 15 + 6 * (sWin - 0.5) / 0.1 + 6 * (sKd - 1) / 0.2,
    0, 100
  ), 1);

  const poolSet = new Set(MAP_POOL.map(m => m.id));
  const best = ms
    .filter(m => poolSet.has(m.map) && m.matches >= 3)
    .map(m => ({ id: m.map, zh: MAP_ZH[m.map] || m.name || m.map, matches: m.matches, winRate: round(m.wins / m.matches), comfort: playerMapScore(player, m.map)?.comfort ?? 50 }))
    .sort((a, b) => b.comfort - a.comfort || b.matches - a.matches)[0] || null;

  return {
    power, matches: n, rating: round(rating), adr: round(adr, 1), winRate: round(winRate), kd: round(kd),
    lowSample: n < K_PLAYER, bestMap: best ? { zh: best.zh, matches: best.matches, winRate: best.winRate } : null,
  };
}

const TIER_LABEL = { upper: '上等马', middle: '中等马', lower: '下等马', unknown: '未知' };
const TIER_HINT = { upper: '核心大腿 · 重点盯防', middle: '主力输出 · 正常对位', lower: '相对突破口 · 可针对', unknown: '资料不可用 · 不评级' };

/** 将单队玩家按综合实力划分为 上等马 / 中等马 / 下等马（兼顾绝对战力与队内相对位次）。 */
export function rankTeamTiers(players) {
  const ready = [];
  const unknown = [];
  for (const p of players) {
    const s = scorePlayer(p);
    if (!s) {
      unknown.push({ steamId: p.steamId, name: p.name || p.steamId, avatar: p.avatar || null, status: p.status, tier: 'unknown', label: TIER_LABEL.unknown, hint: p.message || TIER_HINT.unknown, power: null });
      continue;
    }
    const tier = s.power >= 65 ? 'upper' : s.power <= 44 ? 'lower' : 'middle';
    ready.push({ steamId: p.steamId, name: p.name || p.steamId, avatar: p.avatar || null, status: 'ready', tier, ...s });
  }
  ready.sort((a, b) => b.power - a.power || (b.rating ?? 0) - (a.rating ?? 0));
  if (ready.length >= 3) {
    const mid = ready[Math.floor(ready.length / 2)].power;
    if (!ready.some(p => p.tier === 'upper') && ready[0].power >= 52 && ready[0].power - mid >= 5) ready[0].tier = 'upper';
    const last = ready[ready.length - 1];
    if (!ready.some(p => p.tier === 'lower') && last.power <= 48 && mid - last.power >= 5) last.tier = 'lower';
  }
  return [
    ...ready.map(p => ({ ...p, label: TIER_LABEL[p.tier], hint: p.lowSample ? '样本较少 · 仅供参考' : TIER_HINT[p.tier] })),
    ...unknown,
  ];
}

export function buildTiers(players) {
  return {
    opp: rankTeamTiers(players.filter(p => p.team === 'opp')),
    mine: rankTeamTiers(players.filter(p => p.team === 'mine')),
  };
}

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
  return { pool: POOL_META, k: K, maps, ban, pick, tiers: buildTiers(players), oppReady: opp.filter(p => p.status === 'ready').length, mineReady: mine.filter(p => p.status === 'ready').length, oppTotal: opp.length, mineTotal: mine.length };
}
