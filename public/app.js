const sourceUpdatedAtEl = document.getElementById('sourceUpdatedAt');
const fetchedAtEl = document.getElementById('fetchedAt');
const matchCountEl = document.getElementById('matchCount');
const currentBusinessDateEl = document.getElementById('currentBusinessDate');
const archiveMatchCountEl = document.getElementById('archiveMatchCount');
const featuredPickEl = document.getElementById('featuredPick');
const topPicksEl = document.getElementById('topPicks');
const topPicksTitleEl = document.getElementById('topPicksTitle');
const topPicksNoteEl = document.getElementById('topPicksNote');
const matchesEl = document.getElementById('matches');
const archiveGroupsEl = document.getElementById('archiveGroups');
const marketTabsEl = document.getElementById('marketTabs');
const refreshBtn = document.getElementById('refreshBtn');
const refreshCountdownEl = document.getElementById('refreshCountdown');

var recommendScoreLimit = 1;
var refreshIntervalSeconds = 60;
var refreshCountdown = refreshIntervalSeconds;
var currentTab = 'MIXED';
var latestPayload = null;

const TAB_CONFIG = {
  MIXED: {
    label: '胜平负/让球胜平负',
    note: '按照官网主 tab 展示胜平负与让球胜平负，并保留联动推荐逻辑',
  },
  CRS: {
    label: '比分',
    note: '体彩当前接口未稳定返回比分支持率，这里先展示实时赔率与低赔率热门比分',
  },
  TTG: {
    label: '总进球数',
    note: '体彩当前接口未稳定返回总进球数支持率，这里先展示实时赔率与低赔率热门总进球',
  },
  HAFU: {
    label: '半全场胜平负',
    note: '体彩当前接口未稳定返回半全场胜平负支持率，这里先展示实时赔率与热门项',
  },
  HHGG: {
    label: '混合过关',
    note: '官网这里是混合过关入口。当前页先用混合视角汇总全部玩法重点项，便于同屏看盘。',
  },
};

function formatDateTime(value) {
  if (!value) return '--';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value.replace('T', ' ').slice(0, 19);
  }

  const formatter = new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  return formatter.format(date).replace(/\//g, '-');
}

function formatBusinessDate(value) {
  return value || '--';
}

function marketTitle(poolCode) {
  const map = {
    HAD: '胜平负',
    HHAD: '让球胜平负',
    CRS: '比分',
    TTG: '总进球',
    HAFU: '半全场',
    LINKED: '联动推荐',
  };
  return map[poolCode] || poolCode;
}

function getHeatLevel(score) {
  if (score === null || score === undefined) return 'cool';
  if (score >= 2.5) return 'blazing';
  if (score >= 1.8) return 'hot';
  if (score >= 1.2) return 'warm';
  return 'cool';
}

function getTrendSymbol(trend) {
  if (trend > 0) return '↑';
  if (trend < 0) return '↓';
  return '→';
}

function getTrendClass(trend) {
  if (trend > 0) return 'up';
  if (trend < 0) return 'down';
  return 'flat';
}

function formatGap(gap) {
  if (gap === null || gap === undefined) return '--';
  return `${gap > 0 ? '+' : ''}${gap}%`;
}

function isLinkedPick(pick) {
  return pick?.poolCode === 'LINKED';
}

function formatTopPickLabel(pick) {
  if (!pick) return '--';
  if (isLinkedPick(pick)) {
    return `胜平负 ${pick.hadSelection.label} + 让球胜平负 ${pick.hhadSelection.label}`;
  }
  return `${marketTitle(pick.poolCode)} ${pick.handicap || '0'} · ${pick.label}`;
}

function formatLinkedScoreDetail(pick) {
  if (!isLinkedPick(pick) || !pick.scoreBreakdown) return '';
  return `（胜平负 ${pick.scoreBreakdown.had.toFixed(4)} / 让球胜平负 ${pick.scoreBreakdown.hhad.toFixed(4)}，按更高项计）`;
}

function getRecommendationStatus(score) {
  if (score === null || score === undefined) return 'unknown';
  return score <= recommendScoreLimit ? 'buyable' : 'avoid';
}

function updateRefreshCountdownLabel() {
  if (refreshCountdownEl) {
    refreshCountdownEl.textContent = `${refreshCountdown}s`;
  }
}

function resetRefreshCountdown() {
  refreshCountdown = refreshIntervalSeconds;
  updateRefreshCountdownLabel();
}

function formatMarketPickLabel(pick) {
  if (!pick) return '--';
  return `${marketTitle(pick.poolCode)} ${pick.handicap || '0'} · ${pick.label}`;
}

function formatCompactMetric(label, value) {
  return `<span class="compact-metric">${label}<strong>${value}</strong></span>`;
}

function formatMatchSummaryChips(match, extraLabel) {
  const chips = [
    `<span class="summary-chip strong">${match.matchNumStr}</span>`,
    `<span class="summary-chip">${match.matchTime}</span>`,
    `<span class="summary-chip">${match.leagueName}</span>`,
  ];

  if (extraLabel) {
    chips.push(`<span class="summary-chip accent">${extraLabel}</span>`);
  }

  if (match.single) {
    chips.push('<span class="summary-chip warm">单关</span>');
  }

  return chips.join('');
}

function renderFeaturedPick(match) {
  if (!featuredPickEl) return;

  if (!match?.topPick) {
    featuredPickEl.innerHTML = match?.highestPick
      ? `<article class="featured-story avoid">
          <div class="featured-rule-strip">
            <span>主任规则</span>
            <strong>关注值大于 1 默认不建议购买</strong>
            <em>联动推荐只保留胜平负与让球胜平负方向兼容的组合</em>
          </div>
          <div class="featured-story-top">
            <div class="featured-copy">
              <p class="summary-kicker">Current Signal</p>
              <h3>当前无可买项</h3>
              <p class="summary-caption">${match.homeTeam} vs ${match.awayTeam} 当前最高关注项为 ${marketTitle(match.highestPick.poolCode)} ${match.highestPick.handicap || '0'} · ${match.highestPick.label}，已经超过 ${recommendScoreLimit}。</p>
            </div>
            <div class="featured-score">
              <span>最高关注值</span>
              <strong>${match.highestPick.score.toFixed(4)}</strong>
            </div>
          </div>
          <div class="featured-meta-row">
            ${formatCompactMetric('比赛', `${match.matchNumStr} · ${match.matchTime}`)}
            ${formatCompactMetric('玩法', marketTitle(match.highestPick.poolCode))}
            ${formatCompactMetric('最高项', match.highestPick.label)}
            ${formatCompactMetric('判断', '不建议购买')}
          </div>
        </article>`
      : '<div class="empty">暂无当前可买数据。</div>';
    return;
  }

  featuredPickEl.innerHTML = `
    <article class="featured-story buyable">
      <div class="featured-rule-strip">
        <span>主任规则</span>
        <strong>关注值大于 1 默认不建议购买</strong>
        <em>联动推荐只保留胜平负与让球胜平负方向兼容的组合</em>
      </div>
      <div class="featured-story-top">
        <div class="featured-copy">
          <p class="summary-kicker">Current Signal</p>
          <h3>${match.homeTeam} vs ${match.awayTeam}</h3>
          <p class="summary-caption">${match.matchNumStr} · ${match.matchTime} · ${match.leagueName}。当前满足主任视角的推荐方向已经筛出来了。</p>
        </div>
        <div class="featured-score">
          <span>关注值</span>
          <strong>${match.topPick.score.toFixed(4)}</strong>
        </div>
      </div>
      <div class="featured-choice-row">
        <div class="featured-choice-main">
          <span>当前可买项</span>
          <strong>${formatTopPickLabel(match.topPick)}</strong>
          <em>${formatLinkedScoreDetail(match.topPick) || '已按当前规则完成联动判断'}</em>
        </div>
        <div class="featured-judge">可买</div>
      </div>
      <div class="featured-meta-row">
        ${formatCompactMetric('胜平负', isLinkedPick(match.topPick) ? match.topPick.hadSelection.label : match.topPick.label)}
        ${formatCompactMetric('让球盘', isLinkedPick(match.topPick) ? match.topPick.hhadSelection.label : '--')}
        ${formatCompactMetric('比赛编号', match.matchNumStr)}
        ${formatCompactMetric('开赛时间', match.matchTime)}
      </div>
    </article>
  `;
}

function renderMarketTabs() {
  if (!marketTabsEl) return;

  marketTabsEl.innerHTML = Object.entries(TAB_CONFIG)
    .map(
      ([key, item]) => `
        <button class="market-tab-btn${currentTab === key ? ' active' : ''}" data-tab="${key}">
          <span>${item.label}</span>
        </button>
      `
    )
    .join('');

  marketTabsEl.querySelectorAll('[data-tab]').forEach((button) => {
    button.addEventListener('click', () => {
      currentTab = button.dataset.tab;
      renderDashboard();
    });
  });
}

function buildDirectorTopPicks(matches) {
  return matches.filter((match) => match.topPick);
}

function buildMixedOverviewPicks(matches) {
  return matches
    .flatMap((match) => {
      const items = [];

      if (match.topPick) {
        items.push({
          matchId: match.matchId,
          matchNumStr: match.matchNumStr,
          matchTime: match.matchTime,
          homeTeam: match.homeTeam,
          awayTeam: match.awayTeam,
          leagueName: match.leagueName,
          tabPick: {
            ...match.topPick,
            label: formatTopPickLabel(match.topPick),
            displayScore: match.topPick.score,
          },
        });
      }

      ['CRS', 'TTG', 'HAFU'].forEach((poolCode) => {
        const market = match.markets?.[poolCode];
        const pick = market?.hotSelection || market?.highestSelection;
        if (!pick) return;

        items.push({
          matchId: `${match.matchId}-${poolCode}`,
          matchNumStr: match.matchNumStr,
          matchTime: match.matchTime,
          homeTeam: match.homeTeam,
          awayTeam: match.awayTeam,
          leagueName: match.leagueName,
          tabPick: {
            ...pick,
            poolCode,
            label: `${marketTitle(poolCode)} ${pick.label}`,
            displayScore: pick.score,
            hasSupportData: market.hasSupportData,
          },
        });
      });

      return items;
    })
    .sort((a, b) => {
      const aScore = a.tabPick.displayScore;
      const bScore = b.tabPick.displayScore;
      if (Number.isFinite(aScore) && Number.isFinite(bScore)) return bScore - aScore;
      if (Number.isFinite(aScore)) return -1;
      if (Number.isFinite(bScore)) return 1;
      return Number(a.tabPick.odd) - Number(b.tabPick.odd);
    });
}

function buildPoolTopPicks(matches, poolCode) {
  return matches
    .map((match) => {
      const market = match.markets?.[poolCode];
      if (!market) return null;

      const candidate = market.bestSelection || market.hotSelection || market.highestSelection;
      if (!candidate) return null;

      return {
        matchId: match.matchId,
        matchNumStr: match.matchNumStr,
        matchTime: match.matchTime,
        homeTeam: match.homeTeam,
        awayTeam: match.awayTeam,
        leagueName: match.leagueName,
        tabPick: {
          ...candidate,
          poolCode,
          handicap: market.handicap,
          hasSupportData: market.hasSupportData,
        },
      };
    })
    .filter(Boolean)
    .sort((a, b) => {
      const scoreA = a.tabPick.score ?? Number.POSITIVE_INFINITY;
      const scoreB = b.tabPick.score ?? Number.POSITIVE_INFINITY;

      if (Number.isFinite(scoreA) && Number.isFinite(scoreB)) return scoreB - scoreA;
      if (Number.isFinite(scoreA)) return -1;
      if (Number.isFinite(scoreB)) return 1;

      const oddA = Number(a.tabPick.odd);
      const oddB = Number(b.tabPick.odd);
      if (Number.isFinite(oddA) && Number.isFinite(oddB)) return oddA - oddB;
      return 0;
    });
}

function renderDirectorTopPicks(items) {
  if (!topPicksEl) return;

  if (!items.length) {
    topPicksEl.innerHTML = `<div class="empty">当前没有关注值不超过 ${recommendScoreLimit} 的可买项。</div>`;
    return;
  }

  const template = document.getElementById('topPickTemplate');
  const fragment = document.createDocumentFragment();

  items.forEach((match, index) => {
    const node = template.content.cloneNode(true);
    const article = node.querySelector('.pick-card');
    article.classList.add(getHeatLevel(match.topPick.score));
    node.querySelector('.pick-rank').textContent = `#${index + 1}`;
    node.querySelector('.pick-meta').textContent = `${match.matchNumStr} · ${match.matchTime}`;
    node.querySelector('h3').textContent = `${match.homeTeam} vs ${match.awayTeam}`;
    node.querySelector('.pick-choice').textContent = `${formatTopPickLabel(match.topPick)}${formatLinkedScoreDetail(match.topPick)} · 可买`;
    node.querySelector('.score-badge').textContent = match.topPick.score.toFixed(4);
    fragment.appendChild(node);
  });

  topPicksEl.innerHTML = '';
  topPicksEl.appendChild(fragment);
}

function renderPoolTopPicks(items, poolCode) {
  if (!topPicksEl) return;

  if (!items.length) {
    topPicksEl.innerHTML = `<div class="empty">当前玩法暂无可展示项。</div>`;
    return;
  }

  const template = document.getElementById('topPickTemplate');
  const fragment = document.createDocumentFragment();

  items.slice(0, 8).forEach((item, index) => {
    const pick = item.tabPick;
    const node = template.content.cloneNode(true);
    const article = node.querySelector('.pick-card');
    article.classList.add(getHeatLevel(pick.score ?? pick.odd ?? 0));
    node.querySelector('.pick-rank').textContent = `#${index + 1}`;
    node.querySelector('.pick-meta').textContent = `${item.matchNumStr} · ${item.matchTime}`;
    node.querySelector('h3').textContent = `${item.homeTeam} vs ${item.awayTeam}`;

    const info = [];
    info.push(poolCode === 'MIXED' ? pick.label : `${marketTitle(poolCode)} ${pick.label}`);
    if (pick.score !== null && pick.score !== undefined) {
      info.push(`关注值 ${pick.score.toFixed(4)}`);
    } else if (pick.odd !== null && pick.odd !== undefined) {
      info.push(`赔率 ${pick.odd}`);
    }
    if (!pick.hasSupportData) {
      info.push('暂无支持率');
    }

    node.querySelector('.pick-choice').textContent = info.join(' · ');
    node.querySelector('.score-badge').textContent =
      pick.score !== null && pick.score !== undefined ? pick.score.toFixed(4) : String(pick.odd ?? '--');
    fragment.appendChild(node);
  });

  topPicksEl.innerHTML = '';
  topPicksEl.appendChild(fragment);
}

function renderMixedTopPicks(items) {
  if (!topPicksEl) return;

  if (!items.length) {
    topPicksEl.innerHTML = '<div class="empty">当前暂无混合过关重点项。</div>';
    return;
  }

  const template = document.getElementById('topPickTemplate');
  const fragment = document.createDocumentFragment();

  items.slice(0, 10).forEach((item, index) => {
    const pick = item.tabPick;
    const node = template.content.cloneNode(true);
    const article = node.querySelector('.pick-card');
    article.classList.add(getHeatLevel(pick.displayScore ?? pick.odd ?? 0));
    node.querySelector('.pick-rank').textContent = `#${index + 1}`;
    node.querySelector('.pick-meta').textContent = `${item.matchNumStr} · ${item.matchTime}`;
    node.querySelector('h3').textContent = `${item.homeTeam} vs ${item.awayTeam}`;

    const info = [pick.label];
    if (pick.displayScore !== null && pick.displayScore !== undefined) {
      info.push(`关注值 ${pick.displayScore.toFixed(4)}`);
    } else if (pick.odd) {
      info.push(`赔率 ${pick.odd}`);
    }
    if (!pick.hasSupportData) {
      info.push('暂无支持率');
    }
    node.querySelector('.pick-choice').textContent = info.join(' · ');
    node.querySelector('.score-badge').textContent =
      pick.displayScore !== null && pick.displayScore !== undefined
        ? pick.displayScore.toFixed(4)
        : String(pick.odd ?? '--');
    fragment.appendChild(node);
  });

  topPicksEl.innerHTML = '';
  topPicksEl.appendChild(fragment);
}

function renderStandardSelections(market) {
  return market.selections
    .map((selection) => {
      const bestClass = market.bestSelection?.key === selection.key ? ' best' : '';
      const odd = selection.odd ?? '--';
      const probability = selection.probability !== null ? `${selection.probability}%` : '--';
      const support = selection.supportRate !== null ? `${selection.supportRate}%` : '--';
      const score = selection.score !== null ? selection.score.toFixed(4) : '--';
      const heatClass = selection.score !== null ? ` ${getHeatLevel(selection.score)}` : '';
      const gap = formatGap(selection.sentimentGap);
      const trendSymbol = getTrendSymbol(selection.trend);
      const trendClass = getTrendClass(selection.trend);
      const recommendationStatus = getRecommendationStatus(selection.score);
      const recommendationText = recommendationStatus === 'buyable' ? '可买' : '不建议';

      return `
        <div class="selection${bestClass}${heatClass} ${recommendationStatus}">
          <div class="selection-label">${selection.label}</div>
          <div class="metric">赔率<strong>${odd} <em class="trend-chip ${trendClass}">${trendSymbol}</em></strong></div>
          <div class="metric">胜率<strong>${probability}</strong></div>
          <div class="metric">支持率<strong>${support}</strong></div>
          <div class="metric">情绪差<strong>${gap}</strong></div>
          <div class="metric">关注值<strong>${score}</strong></div>
          <div class="metric">判断<strong>${recommendationText}</strong></div>
        </div>
      `;
    })
    .join('');
}

function renderGenericSelections(market) {
  return market.selections
    .map((selection, index) => {
      const odd = selection.odd ?? '--';
      const trendSymbol = getTrendSymbol(selection.trend);
      const trendClass = getTrendClass(selection.trend);
      const hotClass = index < 3 ? ' best' : '';

      return `
        <div class="generic-selection${hotClass}">
          <div class="generic-selection-main">
            <strong>${selection.label}</strong>
            <span>赔率 ${odd}</span>
          </div>
          <div class="generic-selection-side">
            <em class="trend-chip ${trendClass}">${trendSymbol}</em>
          </div>
        </div>
      `;
    })
    .join('');
}

function classifyCrsSelection(selection) {
  if (selection.key === 's1sh') return '主胜其他';
  if (selection.key === 's1sd') return '平其他';
  if (selection.key === 's1sa') return '客胜其他';

  const matched = selection.key.match(/^s(\d+)s(\d+)$/);
  if (!matched) return '其他';

  const home = Number(matched[1]);
  const away = Number(matched[2]);
  if (home > away) return '主胜比分';
  if (home === away) return '平局比分';
  return '客胜比分';
}

function renderCrsSelections(market) {
  const groups = ['主胜比分', '平局比分', '客胜比分', '主胜其他', '平其他', '客胜其他'];
  const grouped = new Map(groups.map((name) => [name, []]));

  market.selections.forEach((selection) => {
    const groupName = classifyCrsSelection(selection);
    if (!grouped.has(groupName)) grouped.set(groupName, []);
    grouped.get(groupName).push(selection);
  });

  return groups
    .filter((groupName) => grouped.get(groupName)?.length)
    .map((groupName) => {
      const items = grouped
        .get(groupName)
        .slice(0, groupName.includes('其他') ? 1 : 4)
        .map(
          (selection) => `
            <div class="score-chip">
              <strong>${selection.label}</strong>
              <span>赔率 ${selection.odd}</span>
            </div>
          `
        )
        .join('');

      return `
        <section class="score-group">
          <div class="score-group-head">
            <h5>${groupName}</h5>
          </div>
          <div class="score-chip-row">${items}</div>
        </section>
      `;
    })
    .join('');
}

function renderMarketBlock(market) {
  if (!market) return '';

  const summary = market.bestSelection
    ? `当前可买项：${market.bestSelection.label} · 关注值 ${market.bestSelection.score.toFixed(4)}`
    : market.hotSelection
      ? `热门低赔项：${market.hotSelection.label} · 赔率 ${market.hotSelection.odd}`
      : market.highestSelection?.score !== null && market.highestSelection?.score !== undefined
        ? `最高关注值：${market.highestSelection.label} · ${market.highestSelection.score.toFixed(4)}`
        : market.highestSelection?.odd
          ? `低赔热门：${market.highestSelection.label} · 赔率 ${market.highestSelection.odd}`
          : '暂无可展示项';

  const body = market.hasSupportData
    ? renderStandardSelections(market)
    : market.poolCode === 'CRS'
      ? renderCrsSelections(market)
      : renderGenericSelections(market);
  const bodyClass = market.hasSupportData
    ? 'selection-list'
    : market.poolCode === 'CRS'
      ? 'score-group-list'
      : 'generic-selection-list';

  return `
    <section class="market-card market-card-${market.poolCode.toLowerCase()}">
      <div class="market-head">
        <div>
          <h4>${marketTitle(market.poolCode)}</h4>
          <span>${market.handicap ? `让球 ${market.handicap}` : market.hasSupportData ? '关注值模式' : '赔率模式'}</span>
        </div>
        <span>${summary}</span>
      </div>
      <div class="${bodyClass}">${body}</div>
    </section>
  `;
}

function renderDirectorMatchCards(items) {
  if (!items.length) {
    return '<div class="empty">暂无比赛数据。</div>';
  }

  const template = document.getElementById('matchTemplate');
  const fragment = document.createDocumentFragment();

  items.forEach((match) => {
    const node = template.content.cloneNode(true);
    node.querySelector('.match-card').classList.add('feed-match-card');
    node.querySelector('.match-meta').textContent = `${match.matchNumStr} · ${match.matchNumDate} · ${match.matchTime}`;
    node.querySelector('.match-title').textContent = `${match.homeTeam} vs ${match.awayTeam}`;
    node.querySelector('.match-summary-row').innerHTML = formatMatchSummaryChips(match, '主任视角');
    node.querySelector('.match-remark').textContent = match.remark || '暂无场地备注';
    node.querySelector('.match-topline').innerHTML = match.topPick
      ? `<span class="signal-tag ${getHeatLevel(match.topPick.score)}">当前可买组合 ${formatTopPickLabel(match.topPick)}${formatLinkedScoreDetail(match.topPick)} · 关注值 ${match.topPick.score.toFixed(4)}</span>`
      : match.highestPick
        ? `<span class="signal-tag avoid">当前无可买项 · 最高关注值 ${match.highestPick.score.toFixed(4)} 已超过 ${recommendScoreLimit}</span>`
        : '<span class="signal-tag">暂无最高项</span>';

    const tagRow = node.querySelector('.tag-row');
    tagRow.innerHTML = `
      <span class="tag league">${match.leagueName}</span>
      ${match.single ? '<span class="tag single">单关</span>' : ''}
    `;

    const marketList = node.querySelector('.market-list');
    const markets = [match.markets?.HAD, match.markets?.HHAD].filter(Boolean);
    marketList.innerHTML = markets.map(renderMarketBlock).join('');

    if (match.linkedRecommendation?.bestPair) {
      marketList.innerHTML =
        `
          <section class="market-card linked-card">
            <div class="market-head">
              <div>
                <h4>联动推荐</h4>
                <span>结合胜平负与让球胜平负共同判断</span>
              </div>
              <span>当前可买组合：胜平负 ${match.linkedRecommendation.bestPair.hadSelection.label} + 让球胜平负 ${match.linkedRecommendation.bestPair.hhadSelection.label} · 关注值 ${match.linkedRecommendation.bestPair.combinedScore.toFixed(4)}（按两项里更高值计）</span>
            </div>
          </section>
        ` + marketList.innerHTML;
    }

    const toggleBtn = node.querySelector('.match-collapse-toggle');
    const detail = node.querySelector('.match-detail');
    toggleBtn.addEventListener('click', () => {
      const isOpen = detail.classList.toggle('open');
      toggleBtn.textContent = isOpen ? '收起详情' : '展开详情';
    });

    fragment.appendChild(node);
  });

  const wrap = document.createElement('div');
  wrap.appendChild(fragment);
  return wrap.innerHTML;
}

function renderSingleMarketMatchCards(items, poolCode) {
  if (!items.length) {
    return '<div class="empty">暂无比赛数据。</div>';
  }

  const template = document.getElementById('matchTemplate');
  const fragment = document.createDocumentFragment();

  items.forEach((match) => {
    const market = match.markets?.[poolCode];
    if (!market) return;

    const node = template.content.cloneNode(true);
    node.querySelector('.match-card').classList.add('feed-match-card');
    node.querySelector('.match-meta').textContent = `${match.matchNumStr} · ${match.matchNumDate} · ${match.matchTime}`;
    node.querySelector('.match-title').textContent = `${match.homeTeam} vs ${match.awayTeam}`;
    node.querySelector('.match-summary-row').innerHTML = formatMatchSummaryChips(match, marketTitle(poolCode));
    node.querySelector('.match-remark').textContent = match.remark || '暂无场地备注';

    const heroPick = market.bestSelection || market.hotSelection || market.highestSelection;
    if (heroPick?.score !== null && heroPick?.score !== undefined) {
      node.querySelector('.match-topline').innerHTML = `<span class="signal-tag ${getHeatLevel(heroPick.score)}">${marketTitle(poolCode)} 当前重点项 ${heroPick.label} · 关注值 ${heroPick.score.toFixed(4)}</span>`;
    } else if (heroPick?.odd) {
      node.querySelector('.match-topline').innerHTML = `<span class="signal-tag">${marketTitle(poolCode)} 当前热门项 ${heroPick.label} · 赔率 ${heroPick.odd}</span>`;
    } else {
      node.querySelector('.match-topline').innerHTML = `<span class="signal-tag">当前暂无 ${marketTitle(poolCode)} 数据</span>`;
    }

    const tagRow = node.querySelector('.tag-row');
    tagRow.innerHTML = `
      <span class="tag league">${match.leagueName}</span>
      <span class="tag pool">${marketTitle(poolCode)}</span>
      ${match.single ? '<span class="tag single">单关</span>' : ''}
    `;

    node.querySelector('.market-list').innerHTML = renderMarketBlock(market);

    const toggleBtn = node.querySelector('.match-collapse-toggle');
    const detail = node.querySelector('.match-detail');
    toggleBtn.addEventListener('click', () => {
      const isOpen = detail.classList.toggle('open');
      toggleBtn.textContent = isOpen ? '收起详情' : '展开详情';
    });
    fragment.appendChild(node);
  });

  const wrap = document.createElement('div');
  wrap.appendChild(fragment);
  return wrap.innerHTML;
}

function renderMixedMatchCards(items) {
  if (!items.length) {
    return '<div class="empty">暂无比赛数据。</div>';
  }

  const template = document.getElementById('matchTemplate');
  const fragment = document.createDocumentFragment();

  items.forEach((match) => {
    const node = template.content.cloneNode(true);
    node.querySelector('.match-card').classList.add('feed-match-card');
    node.querySelector('.match-meta').textContent = `${match.matchNumStr} · ${match.matchNumDate} · ${match.matchTime}`;
    node.querySelector('.match-title').textContent = `${match.homeTeam} vs ${match.awayTeam}`;
    node.querySelector('.match-summary-row').innerHTML = formatMatchSummaryChips(match, '混合过关');
    node.querySelector('.match-remark').textContent = match.remark || '暂无场地备注';
    node.querySelector('.match-topline').innerHTML = match.topPick
      ? `<span class="signal-tag ${getHeatLevel(match.topPick.score)}">主玩法可买组合 ${formatTopPickLabel(match.topPick)}${formatLinkedScoreDetail(match.topPick)} · 关注值 ${match.topPick.score.toFixed(4)}</span>`
      : '<span class="signal-tag">当前主玩法暂无可买组合</span>';

    const tagRow = node.querySelector('.tag-row');
    tagRow.innerHTML = `
      <span class="tag league">${match.leagueName}</span>
      <span class="tag pool">混合过关</span>
      ${match.single ? '<span class="tag single">单关</span>' : ''}
    `;

    const marketList = node.querySelector('.market-list');
    const orderedMarkets = ['HAD', 'HHAD', 'CRS', 'TTG', 'HAFU']
      .map((poolCode) => match.markets?.[poolCode])
      .filter(Boolean);
    marketList.innerHTML = orderedMarkets.map(renderMarketBlock).join('');

    if (match.linkedRecommendation?.bestPair) {
      marketList.innerHTML =
        `
          <section class="market-card linked-card">
            <div class="market-head">
              <div>
                <h4>联动推荐</h4>
                <span>结合胜平负与让球胜平负共同判断</span>
              </div>
              <span>当前可买组合：胜平负 ${match.linkedRecommendation.bestPair.hadSelection.label} + 让球胜平负 ${match.linkedRecommendation.bestPair.hhadSelection.label} · 关注值 ${match.linkedRecommendation.bestPair.combinedScore.toFixed(4)}（按两项里更高值计）</span>
            </div>
          </section>
        ` + marketList.innerHTML;
    }

    const toggleBtn = node.querySelector('.match-collapse-toggle');
    const detail = node.querySelector('.match-detail');
    toggleBtn.addEventListener('click', () => {
      const isOpen = detail.classList.toggle('open');
      toggleBtn.textContent = isOpen ? '收起详情' : '展开详情';
    });

    fragment.appendChild(node);
  });

  const wrap = document.createElement('div');
  wrap.appendChild(fragment);
  return wrap.innerHTML;
}

function renderArchiveGroups(groups) {
  if (!archiveGroupsEl) return;

  if (!groups.length) {
    archiveGroupsEl.innerHTML = '<div class="empty">暂无往期数据。</div>';
    return;
  }

  const template = document.getElementById('archiveGroupTemplate');
  const fragment = document.createDocumentFragment();

  groups.forEach((group) => {
    const node = template.content.cloneNode(true);
    node.querySelector('.archive-date').textContent = formatBusinessDate(group.businessDate);
    node.querySelector('.archive-count').textContent = `${group.matches.length} 场`;
    node.querySelector('.archive-match-grid').innerHTML = renderDirectorMatchCards(group.matches);
    fragment.appendChild(node);
  });

  archiveGroupsEl.innerHTML = '';
  archiveGroupsEl.appendChild(fragment);
}

function renderDashboard() {
  if (!latestPayload) return;

  renderMarketTabs();
  renderFeaturedPick(latestPayload.topPicks?.[0]);

  const matches = latestPayload.matches || [];
  const tabMeta = TAB_CONFIG[currentTab];

  if (topPicksTitleEl) {
    topPicksTitleEl.textContent = currentTab === 'director' ? '可买排序榜' : `${tabMeta.label}排序榜`;
  }
  if (topPicksNoteEl) {
    topPicksNoteEl.textContent = tabMeta.note;
  }

  if (currentTab === 'MIXED') {
    renderDirectorTopPicks(buildDirectorTopPicks(matches));
    if (matchesEl) matchesEl.innerHTML = renderDirectorMatchCards(matches);
    return;
  }

  if (currentTab === 'HHGG') {
    renderMixedTopPicks(buildMixedOverviewPicks(matches));
    if (matchesEl) matchesEl.innerHTML = renderMixedMatchCards(matches);
    return;
  }

  const marketItems = buildPoolTopPicks(matches, currentTab);
  renderPoolTopPicks(marketItems, currentTab);
  if (matchesEl) matchesEl.innerHTML = renderSingleMarketMatchCards(matches, currentTab);
}

async function loadData() {
  if (refreshBtn) {
    refreshBtn.disabled = true;
    refreshBtn.textContent = '刷新中...';
  }

  try {
    const response = await fetch('/api/matches', { cache: 'no-store' });
    const payload = await response.json();

    if (!response.ok) {
      throw new Error(payload.detail || payload.error || '请求失败');
    }

    latestPayload = payload;
    recommendScoreLimit = payload.recommendScoreLimit ?? 1;

    if (sourceUpdatedAtEl) sourceUpdatedAtEl.textContent = payload.sourceUpdatedAt || '--';
    if (fetchedAtEl) fetchedAtEl.textContent = formatDateTime(payload.updatedAt);
    if (matchCountEl) matchCountEl.textContent = payload.matchCount;
    if (currentBusinessDateEl) currentBusinessDateEl.textContent = formatBusinessDate(payload.currentBusinessDate);
    if (archiveMatchCountEl) archiveMatchCountEl.textContent = payload.archiveMatchCount ?? 0;
    if (archiveGroupsEl) renderArchiveGroups(payload.archiveGroups || []);

    renderDashboard();
    resetRefreshCountdown();
  } catch (error) {
    if (featuredPickEl) featuredPickEl.innerHTML = `<div class="error">加载失败：${error.message}</div>`;
    if (topPicksEl) topPicksEl.innerHTML = `<div class="error">加载失败：${error.message}</div>`;
    if (matchesEl) matchesEl.innerHTML = `<div class="error">请稍后重试，或检查网络访问权限。</div>`;
    if (archiveGroupsEl) archiveGroupsEl.innerHTML = `<div class="error">请稍后重试，或检查网络访问权限。</div>`;
  } finally {
    if (refreshBtn) {
      refreshBtn.disabled = false;
      refreshBtn.textContent = '立即刷新';
    }
  }
}

if (refreshBtn) {
  refreshBtn.addEventListener('click', () => {
    resetRefreshCountdown();
    loadData();
  });
}

loadData();
updateRefreshCountdownLabel();
setInterval(() => {
  refreshCountdown -= 1;
  if (refreshCountdown <= 0) {
    refreshCountdown = refreshIntervalSeconds;
    loadData();
    return;
  }
  updateRefreshCountdownLabel();
}, 1000);
