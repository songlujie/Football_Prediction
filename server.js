const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const { execFile } = require('child_process');

const PORT = process.env.PORT || 3000;
const HOST =
  process.env.HOST || (process.env.RENDER || process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');
const PUBLIC_DIR = path.join(__dirname, 'public');
const RECOMMEND_SCORE_LIMIT = 1;
const FULL_POOL_CODES = ['HAD', 'HHAD', 'CRS', 'TTG', 'HAFU'];

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

const SPORTTERY_HEADERS = {
  Referer: 'https://www.sporttery.cn/jc/jsq/zqspf/',
  Origin: 'https://www.sporttery.cn',
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
};

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, JSON_HEADERS);
  res.end(JSON.stringify(payload));
}

function sendFile(res, filePath) {
  fs.readFile(filePath, (error, content) => {
    if (error) {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const typeMap = {
      '.html': 'text/html; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
    };

    res.writeHead(200, {
      'Content-Type': typeMap[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(content);
  });
}

function execFileAsync(file, args) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(stderr || error.message));
        return;
      }
      resolve(stdout);
    });
  });
}

async function fetchJsonWithCurl(url) {
  const args = [
    '-sS',
    '--http1.1',
    '-L',
    '--max-time',
    '20',
    url,
    '-H',
    `Referer: ${SPORTTERY_HEADERS.Referer}`,
    '-H',
    `Origin: ${SPORTTERY_HEADERS.Origin}`,
    '-H',
    `User-Agent: ${SPORTTERY_HEADERS['User-Agent']}`,
    '-H',
    `Accept: ${SPORTTERY_HEADERS.Accept}`,
  ];

  const stdout = await execFileAsync('curl', args);
  const trimmed = stdout.trim();

  if (!trimmed) throw new Error('curl returned empty response');
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
    throw new Error(`curl returned non-JSON response: ${trimmed.slice(0, 180)}`);
  }

  return JSON.parse(trimmed);
}

async function fetchJson(url) {
  try {
    return await fetchJsonWithCurl(url);
  } catch (curlError) {
    try {
      const response = await fetch(url, { headers: SPORTTERY_HEADERS });
      if (!response.ok) {
        throw new Error(`Request failed: ${response.status} ${response.statusText}`);
      }

      const text = await response.text();
      const trimmed = text.trim();
      if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
        throw new Error(`fetch returned non-JSON response: ${trimmed.slice(0, 180)}`);
      }
      return JSON.parse(trimmed);
    } catch (fetchError) {
      throw new Error(`curl failed: ${curlError.message}; fetch failed: ${fetchError.message}`);
    }
  }
}

function parsePercent(value) {
  if (!value) return null;
  const numeric = Number(String(value).replace('%', ''));
  return Number.isFinite(numeric) ? numeric : null;
}

function impliedProbability(odds) {
  const numeric = Number(odds);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  return Number((100 / numeric).toFixed(1));
}

function normalizeTrend(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  if (numeric > 0) return 1;
  if (numeric < 0) return -1;
  return 0;
}

function sortSelectionsForDisplay(selections) {
  return [...selections].sort((a, b) => {
    const scoreA = a.score ?? Number.POSITIVE_INFINITY;
    const scoreB = b.score ?? Number.POSITIVE_INFINITY;
    if (Number.isFinite(scoreA) && Number.isFinite(scoreB)) return scoreB - scoreA;
    if (Number.isFinite(scoreA)) return -1;
    if (Number.isFinite(scoreB)) return 1;

    const oddA = Number(a.odd);
    const oddB = Number(b.odd);
    if (Number.isFinite(oddA) && Number.isFinite(oddB)) return oddA - oddB;
    return 0;
  });
}

function getOutcomeKeyByDiff(diff) {
  if (diff > 0) return 'win';
  if (diff < 0) return 'lose';
  return 'draw';
}

function getCompatibleOutcomePairs(handicap) {
  const numericHandicap = Number(handicap);
  if (!Number.isFinite(numericHandicap)) return new Set();

  const pairs = new Set();
  for (let diff = -10; diff <= 10; diff += 1) {
    const hadKey = getOutcomeKeyByDiff(diff);
    const hhadKey = getOutcomeKeyByDiff(diff + numericHandicap);
    pairs.add(`${hadKey}:${hhadKey}`);
  }
  return pairs;
}

function buildLinkedRecommendation(hadMarket, hhadMarket) {
  if (!hadMarket || !hhadMarket) return null;

  const compatiblePairs = getCompatibleOutcomePairs(hhadMarket.handicap);
  const pairCandidates = [];

  for (const hadSelection of hadMarket.selections) {
    for (const hhadSelection of hhadMarket.selections) {
      const pairKey = `${hadSelection.key}:${hhadSelection.key}`;
      if (!compatiblePairs.has(pairKey)) continue;
      if (hadSelection.score === null || hhadSelection.score === null) continue;

      pairCandidates.push({
        hadSelection,
        hhadSelection,
        pairKey,
        combinedScore: Number(Math.max(hadSelection.score, hhadSelection.score).toFixed(4)),
        scoreBreakdown: {
          had: hadSelection.score,
          hhad: hhadSelection.score,
        },
        buyable:
          hadSelection.score <= RECOMMEND_SCORE_LIMIT &&
          hhadSelection.score <= RECOMMEND_SCORE_LIMIT,
      });
    }
  }

  if (!pairCandidates.length) return null;

  const buyablePairs = pairCandidates
    .filter((item) => item.buyable)
    .sort((a, b) => b.combinedScore - a.combinedScore);
  const bestAnyPair = [...pairCandidates].sort((a, b) => b.combinedScore - a.combinedScore)[0];
  const bestBuyablePair = buyablePairs[0] || null;

  return {
    hasBuyablePair: Boolean(bestBuyablePair),
    bestPair: bestBuyablePair,
    highestPair: bestAnyPair,
  };
}

function normalizeSelection(base) {
  const oddValue = Number(base.odd);
  const score =
    Number.isFinite(oddValue) && base.supportRate !== null
      ? Number((oddValue * (base.supportRate / 100)).toFixed(4))
      : null;
  const sentimentGap =
    base.probability !== null && base.supportRate !== null
      ? Number((base.supportRate - base.probability).toFixed(1))
      : null;

  return {
    ...base,
    score,
    sentimentGap,
  };
}

function normalizeThreeWayMarket(poolCode, odds, support) {
  const selections = [
    {
      key: 'win',
      label: '胜',
      odd: odds?.h ?? null,
      trend: normalizeTrend(odds?.hf),
      probability: parsePercent(support?.hProbability) ?? impliedProbability(odds?.h),
      supportRate: parsePercent(support?.hSupportRate),
    },
    {
      key: 'draw',
      label: '平',
      odd: odds?.d ?? null,
      trend: normalizeTrend(odds?.df),
      probability: parsePercent(support?.dProbability) ?? impliedProbability(odds?.d),
      supportRate: parsePercent(support?.dSupportRate),
    },
    {
      key: 'lose',
      label: '负',
      odd: odds?.a ?? null,
      trend: normalizeTrend(odds?.af),
      probability: parsePercent(support?.aProbability) ?? impliedProbability(odds?.a),
      supportRate: parsePercent(support?.aSupportRate),
    },
  ].map(normalizeSelection);

  const sorted = sortSelectionsForDisplay(selections.filter((item) => item.odd !== null));
  const recommendedSorted = sorted.filter((item) => item.score !== null && item.score <= RECOMMEND_SCORE_LIMIT);

  return {
    poolCode,
    handicap: odds?.goalLine || odds?.goalLineValue || '',
    selections,
    highestSelection: sorted[0] || null,
    bestSelection: recommendedSorted[0] || null,
    hotSelection: sorted[0] || null,
    hasRecommendation: recommendedSorted.length > 0,
    hasSupportData: true,
  };
}

function createSelectionFromKey(key, odd, trend, labelMap) {
  return {
    key,
    label: labelMap[key] || key,
    odd,
    trend: normalizeTrend(trend),
    probability: impliedProbability(odd),
    supportRate: null,
  };
}

function normalizeCrsMarket(odds) {
  const labelMap = {};
  for (let home = 0; home <= 5; home += 1) {
    for (let away = 0; away <= 5; away += 1) {
      labelMap[`s${String(home).padStart(2, '0')}s${String(away).padStart(2, '0')}`] = `${home}:${away}`;
    }
  }
  labelMap.s1sh = '胜其他';
  labelMap.s1sd = '平其他';
  labelMap.s1sa = '负其他';

  const selections = Object.keys(labelMap)
    .filter((key) => odds?.[key])
    .map((key) => createSelectionFromKey(key, odds[key], odds[`${key}f`], labelMap));

  const sorted = [...selections.map(normalizeSelection)].sort((a, b) => {
    const oddA = Number(a.odd);
    const oddB = Number(b.odd);
    if (Number.isFinite(oddA) && Number.isFinite(oddB)) return oddA - oddB;
    if (Number.isFinite(oddA)) return -1;
    if (Number.isFinite(oddB)) return 1;
    return 0;
  });
  return {
    poolCode: 'CRS',
    handicap: '',
    selections: sorted,
    highestSelection: sorted[0] || null,
    bestSelection: null,
    hotSelection: sorted[0] || null,
    hasRecommendation: false,
    hasSupportData: false,
  };
}

function normalizeTtgMarket(odds) {
  const labelMap = {
    s0: '0球',
    s1: '1球',
    s2: '2球',
    s3: '3球',
    s4: '4球',
    s5: '5球',
    s6: '6球',
    s7: '7+球',
  };

  const selections = Object.keys(labelMap)
    .filter((key) => odds?.[key])
    .map((key) => createSelectionFromKey(key, odds[key], odds[`${key}f`], labelMap));

  const sorted = [...selections.map(normalizeSelection)].sort((a, b) => {
    const oddA = Number(a.odd);
    const oddB = Number(b.odd);
    if (Number.isFinite(oddA) && Number.isFinite(oddB)) return oddA - oddB;
    if (Number.isFinite(oddA)) return -1;
    if (Number.isFinite(oddB)) return 1;
    return 0;
  });
  return {
    poolCode: 'TTG',
    handicap: '',
    selections: sorted,
    highestSelection: sorted[0] || null,
    bestSelection: null,
    hotSelection: sorted[0] || null,
    hasRecommendation: false,
    hasSupportData: false,
  };
}

function normalizeHafuMarket(odds) {
  const labelMap = {
    hh: '胜胜',
    hd: '胜平',
    ha: '胜负',
    dh: '平胜',
    dd: '平平',
    da: '平负',
    ah: '负胜',
    ad: '负平',
    aa: '负负',
  };

  const selections = Object.keys(labelMap)
    .filter((key) => odds?.[key])
    .map((key) => createSelectionFromKey(key, odds[key], odds[`${key}f`], labelMap));

  const sorted = [...selections.map(normalizeSelection)].sort((a, b) => {
    const oddA = Number(a.odd);
    const oddB = Number(b.odd);
    if (Number.isFinite(oddA) && Number.isFinite(oddB)) return oddA - oddB;
    if (Number.isFinite(oddA)) return -1;
    if (Number.isFinite(oddB)) return 1;
    return 0;
  });
  return {
    poolCode: 'HAFU',
    handicap: '',
    selections: sorted,
    highestSelection: sorted[0] || null,
    bestSelection: null,
    hotSelection: sorted[0] || null,
    hasRecommendation: false,
    hasSupportData: false,
  };
}

function normalizeMarket(poolCode, odds, support) {
  if (!odds || !Object.keys(odds).length) return null;
  if (poolCode === 'HAD' || poolCode === 'HHAD') return normalizeThreeWayMarket(poolCode, odds, support);
  if (poolCode === 'CRS') return normalizeCrsMarket(odds);
  if (poolCode === 'TTG') return normalizeTtgMarket(odds);
  if (poolCode === 'HAFU') return normalizeHafuMarket(odds);
  return null;
}

function flattenMatches(matchPayload, supportPayload) {
  const supportMap = supportPayload?.value || {};
  const groups = matchPayload?.value?.matchInfoList || [];
  const lastUpdateTime = matchPayload?.value?.lastUpdateTime || null;

  const matches = groups.flatMap((group) =>
    (group.subMatchList || []).map((match) => {
      const support = supportMap[`_${match.matchId}`] || {};
      const markets = {};

      FULL_POOL_CODES.forEach((poolCode) => {
        const sourceKey = poolCode.toLowerCase();
        const market = normalizeMarket(poolCode, match[sourceKey], support[poolCode]);
        if (market) {
          markets[poolCode] = market;
        }
      });

      const hadMarket = markets.HAD || null;
      const hhadMarket = markets.HHAD || null;
      const linkedRecommendation = buildLinkedRecommendation(hadMarket, hhadMarket);

      const scoredCandidates = [hadMarket, hhadMarket]
        .filter(Boolean)
        .map((market) => ({
          ...market.bestSelection,
          poolCode: market.poolCode,
          handicap: market.handicap,
        }))
        .filter((item) => item && item.score !== null)
        .sort((a, b) => b.score - a.score);

      const scoredHighestCandidates = [hadMarket, hhadMarket]
        .filter(Boolean)
        .map((market) => ({
          ...market.highestSelection,
          poolCode: market.poolCode,
          handicap: market.handicap,
        }))
        .filter((item) => item && item.score !== null)
        .sort((a, b) => b.score - a.score);

      return {
        matchId: match.matchId,
        businessDate: match.businessDate,
        leagueName: match.leagueAbbName || match.leagueAllName,
        matchNumStr: match.matchNumStr,
        matchNumDate: match.matchNumDate,
        matchTime: `${match.matchDate} ${String(match.matchTime || '').slice(0, 5)}`,
        homeTeam: match.homeTeamAbbName,
        awayTeam: match.awayTeamAbbName,
        remark: match.remark || '',
        sellStatus: match.sellStatus,
        single: Boolean(match.poolList?.some((pool) => pool.single === 1)),
        markets,
        linkedRecommendation,
        had: hadMarket,
        hhad: hhadMarket,
        topPick: linkedRecommendation?.bestPair
          ? {
              key: 'linked',
              label: `${linkedRecommendation.bestPair.hadSelection.label} / ${linkedRecommendation.bestPair.hhadSelection.label}`,
              score: linkedRecommendation.bestPair.combinedScore,
              poolCode: 'LINKED',
              handicap: hhadMarket?.handicap || '',
              hadSelection: linkedRecommendation.bestPair.hadSelection,
              hhadSelection: linkedRecommendation.bestPair.hhadSelection,
              scoreBreakdown: linkedRecommendation.bestPair.scoreBreakdown,
            }
          : scoredCandidates[0] || null,
        highestPick: scoredHighestCandidates[0] || null,
        hasRecommendation: Boolean(linkedRecommendation?.bestPair) || scoredCandidates.length > 0,
      };
    })
  );

  const ranked = matches
    .filter((match) => match.topPick)
    .sort((a, b) => b.topPick.score - a.topPick.score);

  const businessDates = [...new Set(matches.map((match) => match.businessDate).filter(Boolean))].sort();
  const currentBusinessDate = businessDates[0] || null;
  const currentMatches = currentBusinessDate
    ? matches.filter((match) => match.businessDate === currentBusinessDate)
    : matches;
  const currentTopPicks = currentBusinessDate
    ? ranked.filter((match) => match.businessDate === currentBusinessDate).slice(0, 8)
    : ranked.slice(0, 8);
  const archiveMatches = currentBusinessDate
    ? matches.filter((match) => match.businessDate !== currentBusinessDate)
    : [];
  const archiveGroups = businessDates
    .filter((date) => date !== currentBusinessDate)
    .map((date) => ({
      businessDate: date,
      matches: archiveMatches.filter((match) => match.businessDate === date),
    }));

  return {
    updatedAt: new Date().toISOString(),
    sourceUpdatedAt: lastUpdateTime,
    matchCount: currentMatches.length,
    totalMatchCount: matches.length,
    currentBusinessDate,
    topPicks: currentTopPicks,
    matches: currentMatches,
    archiveMatchCount: archiveMatches.length,
    archiveGroups,
    recommendScoreLimit: RECOMMEND_SCORE_LIMIT,
    availablePools: FULL_POOL_CODES,
  };
}

async function loadDashboardData() {
  const poolCodeParam = FULL_POOL_CODES.map((code) => code.toLowerCase()).join(',');
  const matchUrl = `https://webapi.sporttery.cn/gateway/uniform/football/getMatchCalculatorV1.qry?poolCode=${poolCodeParam}&channel=c`;
  const matchPayload = await fetchJson(matchUrl);

  const groups = matchPayload?.value?.matchInfoList || [];
  const matchIds = groups
    .flatMap((group) => group.subMatchList || [])
    .map((match) => match.matchId)
    .filter(Boolean);

  const supportUrl = `https://webapi.sporttery.cn/gateway/jc/common/getSupportRateV1.qry?matchIds=${matchIds.join(
    ','
  )}&poolCode=${poolCodeParam}&sportType=1`;
  const supportPayload = await fetchJson(supportUrl);

  return flattenMatches(matchPayload, supportPayload);
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url, `http://${req.headers.host}`);

  if (reqUrl.pathname === '/api/matches') {
    try {
      const data = await loadDashboardData();
      sendJson(res, 200, data);
    } catch (error) {
      sendJson(res, 500, {
        error: 'Failed to fetch live Sporttery data',
        detail: error.message,
      });
    }
    return;
  }

  if (reqUrl.pathname === '/health') {
    sendJson(res, 200, {
      ok: true,
      service: 'sporttery-dashboard',
      timestamp: new Date().toISOString(),
    });
    return;
  }

  if (reqUrl.pathname === '/' || reqUrl.pathname === '/index.html') {
    sendFile(res, path.join(PUBLIC_DIR, 'index.html'));
    return;
  }

  if (reqUrl.pathname === '/archive.html') {
    sendFile(res, path.join(PUBLIC_DIR, 'archive.html'));
    return;
  }

  if (reqUrl.pathname === '/styles.css') {
    sendFile(res, path.join(PUBLIC_DIR, 'styles.css'));
    return;
  }

  if (reqUrl.pathname === '/app.js') {
    sendFile(res, path.join(PUBLIC_DIR, 'app.js'));
    return;
  }

  sendJson(res, 404, { error: 'Not found' });
});

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log(`Server running at http://${HOST}:${PORT}`);
  });
}

module.exports = {
  loadDashboardData,
  flattenMatches,
  normalizeMarket,
  parsePercent,
  normalizeTrend,
};
