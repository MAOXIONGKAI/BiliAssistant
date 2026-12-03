import { getModuleSettings, saveModuleSettings } from '../../../core/storage.js';
import {
  fetchMyFollowedUpUsers,
  searchUpUsersOnBili,
} from '../../../modules/timeFeed/feedService.js';
import {
  COMMON_REGIONS,
  DEFAULT_FALLBACK_RULE,
  DEFAULT_RULES,
  DEFAULT_TIME_FEED_SETTINGS,
  FALLBACK_RULE_ID,
  getRuleDisplayLabel,
  getRuleTimeRanges,
  hasRuleContentSource,
  normalizeTimeFeedSettings,
  normalizeUpUsers,
  parseMinutes,
} from '../../../modules/timeFeed/timeMatcher.js';

function splitCommaList(str) {
  return String(str || '')
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function renderRegionCheckboxList(mountEl, selectedIds = []) {
  mountEl.replaceChildren();
  const selectedSet = new Set(selectedIds.map(Number));

  for (const region of COMMON_REGIONS) {
    const label = document.createElement('label');
    label.className = 'checkbox-item';

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = String(region.rid);
    cb.checked = selectedSet.has(region.rid);

    const span = document.createElement('span');
    span.textContent = region.name;

    label.appendChild(cb);
    label.appendChild(span);
    mountEl.appendChild(label);
  }
}

function readCheckedRegions(mountEl) {
  return Array.from(mountEl.querySelectorAll('input[type="checkbox"]:checked')).map((el) =>
    Number(el.value)
  );
}

/**
 * Dynamic multi-time-range editor component allowing 1..N time ranges on a single rule.
 */
function createTimeRangesEditor(mountEl) {
  let ranges = [{ startTime: '12:00', endTime: '13:30' }];

  const listEl = document.createElement('div');
  listEl.className = 'time-ranges-list';

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'btn btn-ghost';
  addBtn.style.alignSelf = 'flex-start';
  addBtn.textContent = '+ 添加一段匹配时间（如晚饭时段）';

  function syncFromDom() {
    const rows = Array.from(listEl.querySelectorAll('.time-range-row'));
    ranges = rows.map((row) => ({
      startTime: row.querySelector('.tr-start').value,
      endTime: row.querySelector('.tr-end').value,
    }));
  }

  function render() {
    listEl.replaceChildren();
    ranges.forEach((r, idx) => {
      const row = document.createElement('div');
      row.className = 'time-range-row';

      const startInput = document.createElement('input');
      startInput.type = 'time';
      startInput.className = 'tr-start';
      startInput.required = true;
      startInput.value = r.startTime || '12:00';
      startInput.addEventListener('change', syncFromDom);

      const sep = document.createElement('span');
      sep.className = 'time-range-sep';
      sep.textContent = '至';

      const endInput = document.createElement('input');
      endInput.type = 'time';
      endInput.className = 'tr-end';
      endInput.required = true;
      endInput.value = r.endTime || '13:30';
      endInput.addEventListener('change', syncFromDom);

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'btn btn-ghost time-range-remove';
      removeBtn.textContent = '✕';
      removeBtn.title = '移除该时间段';
      removeBtn.disabled = ranges.length <= 1;
      removeBtn.addEventListener('click', () => {
        syncFromDom();
        if (ranges.length <= 1) return;
        ranges.splice(idx, 1);
        render();
      });

      row.appendChild(startInput);
      row.appendChild(sep);
      row.appendChild(endInput);
      row.appendChild(removeBtn);
      listEl.appendChild(row);
    });
  }

  addBtn.addEventListener('click', () => {
    syncFromDom();
    const defaultNext =
      ranges.length === 1
        ? { startTime: '17:30', endTime: '19:30' }
        : { startTime: '21:00', endTime: '22:00' };
    ranges.push(defaultNext);
    render();
  });

  mountEl.replaceChildren(listEl, addBtn);
  render();

  return {
    setRanges(nextRanges) {
      const normalized = getRuleTimeRanges({ timeRanges: nextRanges });
      ranges = normalized.length > 0 ? normalized : [{ startTime: '12:00', endTime: '13:30' }];
      render();
    },
    getRanges() {
      syncFromDom();
      return ranges.filter(
        (r) => parseMinutes(r.startTime) !== null && parseMinutes(r.endTime) !== null
      );
    },
  };
}

/**
 * Interactive UP Creator selector supporting:
 * 1. One-click import from logged-in user's Bilibili Followings list
 * 2. Live search across Bilibili UP creators by nickname
 * 3. Direct UID or space.bilibili.com URL resolution
 */
function createUpUserPicker(mountEl, { showToast }) {
  let selectedUps = [];
  let candidateResults = [];
  let resultSourceLabel = '';
  let followingPage = 1;
  let canLoadMoreFollowings = false;

  const wrap = document.createElement('div');
  wrap.className = 'up-picker';

  const selectedListEl = document.createElement('div');
  selectedListEl.className = 'up-selected-list';

  const searchBar = document.createElement('div');
  searchBar.className = 'up-search-bar';

  const searchInput = document.createElement('input');
  searchInput.type = 'text';
  searchInput.placeholder = '输入 UP 主昵称、UID 或空间链接...';

  const btnSearch = document.createElement('button');
  btnSearch.type = 'button';
  btnSearch.className = 'btn btn-ghost';
  btnSearch.textContent = '🔍 搜索 / 添加';

  const btnFollowings = document.createElement('button');
  btnFollowings.type = 'button';
  btnFollowings.className = 'btn btn-ghost';
  btnFollowings.textContent = '⭐ 从我的关注选择';

  searchBar.append(searchInput, btnSearch, btnFollowings);

  const resultsBox = document.createElement('div');
  resultsBox.className = 'up-results-box';
  resultsBox.hidden = true;

  wrap.append(selectedListEl, searchBar, resultsBox);
  mountEl.replaceChildren(wrap);

  function isSelected(mid) {
    return selectedUps.some((u) => String(u.mid) === String(mid));
  }

  function addUp(up) {
    if (!up?.mid || isSelected(up.mid)) return;
    selectedUps.push({
      mid: String(up.mid),
      name: up.name || `UID:${up.mid}`,
      face: up.face || '',
    });
    renderSelected();
    renderResults();
  }

  function removeUp(mid) {
    selectedUps = selectedUps.filter((u) => String(u.mid) !== String(mid));
    renderSelected();
    renderResults();
  }

  function renderSelected() {
    selectedListEl.replaceChildren();
    if (selectedUps.length === 0) {
      const tip = document.createElement('span');
      tip.className = 'up-empty-tip';
      tip.textContent = '暂未指定 UP 主（添加后将在该时段优先置顶其最新投稿视频）';
      selectedListEl.appendChild(tip);
      return;
    }

    for (const u of selectedUps) {
      const chip = document.createElement('span');
      chip.className = 'up-chip';

      if (u.face) {
        const img = document.createElement('img');
        img.className = 'up-chip-avatar';
        img.src = u.face;
        img.alt = '';
        img.referrerPolicy = 'no-referrer';
        chip.appendChild(img);
      }

      const nameSpan = document.createElement('span');
      nameSpan.textContent = u.name;
      chip.appendChild(nameSpan);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'up-chip-remove';
      delBtn.textContent = '✕';
      delBtn.title = `移除 ${u.name}`;
      delBtn.addEventListener('click', () => removeUp(u.mid));
      chip.appendChild(delBtn);

      selectedListEl.appendChild(chip);
    }
  }

  function renderResults() {
    resultsBox.replaceChildren();
    if (candidateResults.length === 0) {
      resultsBox.hidden = true;
      return;
    }

    resultsBox.hidden = false;

    const head = document.createElement('div');
    head.className = 'up-results-header';
    const headLeft = document.createElement('span');
    headLeft.textContent = resultSourceLabel;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'up-chip-remove';
    closeBtn.textContent = '收起 ✕';
    closeBtn.addEventListener('click', () => {
      candidateResults = [];
      resultsBox.hidden = true;
    });
    head.append(headLeft, closeBtn);
    resultsBox.appendChild(head);

    for (const item of candidateResults) {
      const row = document.createElement('div');
      row.className = 'up-result-item';

      const left = document.createElement('div');
      left.className = 'up-result-left';

      if (item.face) {
        const avatar = document.createElement('img');
        avatar.className = 'up-result-avatar';
        avatar.src = item.face;
        avatar.alt = '';
        avatar.referrerPolicy = 'no-referrer';
        left.appendChild(avatar);
      }

      const meta = document.createElement('div');
      meta.className = 'up-result-meta';

      const nameEl = document.createElement('div');
      nameEl.className = 'up-result-name';
      nameEl.textContent = item.name;

      const subEl = document.createElement('div');
      subEl.className = 'up-result-sub';
      subEl.textContent = item.sign ? `UID:${item.mid} · ${item.sign}` : `UID:${item.mid}`;

      meta.append(nameEl, subEl);
      left.appendChild(meta);

      const added = isSelected(item.mid);
      const actionBtn = document.createElement('button');
      actionBtn.type = 'button';
      actionBtn.className = added ? 'btn btn-ghost up-add-btn' : 'btn btn-primary up-add-btn';
      actionBtn.textContent = added ? '✓ 已添加' : '+ 添加';
      actionBtn.disabled = added;
      actionBtn.addEventListener('click', () => addUp(item));

      row.append(left, actionBtn);
      resultsBox.appendChild(row);
    }

    if (canLoadMoreFollowings) {
      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'btn btn-ghost';
      moreBtn.style.marginTop = '0.25rem';
      moreBtn.textContent = '加载更多关注 UP 主...';
      moreBtn.addEventListener('click', () => handleLoadFollowings(followingPage + 1, true));
      resultsBox.appendChild(moreBtn);
    }
  }

  async function handleSearch() {
    const q = searchInput.value.trim();
    if (!q) {
      searchInput.focus();
      showToast('请输入要搜索的 UP 主昵称、UID 或空间链接');
      return;
    }

    btnSearch.disabled = true;
    const origText = btnSearch.textContent;
    btnSearch.textContent = '搜索中...';
    canLoadMoreFollowings = false;

    try {
      const list = await searchUpUsersOnBili(q);
      if (list.length === 0) {
        showToast('未搜索到匹配的 UP 主');
      } else if (list.length === 1 && /^\d+$/.test(q)) {
        // Direct UID match: add right away for speed!
        addUp(list[0]);
        searchInput.value = '';
        showToast(`已添加 UP 主「${list[0].name}」`);
        return;
      }
      candidateResults = list;
      resultSourceLabel = `搜索结果（${list.length} 位 UP 主）`;
      renderResults();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '搜索 UP 主失败');
    } finally {
      btnSearch.disabled = false;
      btnSearch.textContent = origText;
    }
  }

  async function handleLoadFollowings(page = 1, append = false) {
    btnFollowings.disabled = true;
    const origText = btnFollowings.textContent;
    btnFollowings.textContent = '读取中...';

    try {
      const keyword = searchInput.value.trim();
      const list = await fetchMyFollowedUpUsers({ page, pageSize: 40, keyword });
      followingPage = page;
      canLoadMoreFollowings = list.length >= 40;
      candidateResults = append ? [...candidateResults, ...list] : list;
      resultSourceLabel = keyword
        ? `我的关注筛选「${keyword}」（${candidateResults.length} 位）`
        : `我的关注列表（已加载 ${candidateResults.length} 位）`;
      if (candidateResults.length === 0) {
        showToast(keyword ? '关注列表中未找到匹配 UP 主' : '你的关注列表暂为空');
      }
      renderResults();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '读取关注列表失败');
    } finally {
      btnFollowings.disabled = false;
      btnFollowings.textContent = origText;
    }
  }

  btnSearch.addEventListener('click', handleSearch);
  btnFollowings.addEventListener('click', () => handleLoadFollowings(1, false));
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSearch();
    }
  });

  renderSelected();

  return {
    setUpUsers(users) {
      selectedUps = normalizeUpUsers(users);
      candidateResults = [];
      resultsBox.hidden = true;
      searchInput.value = '';
      renderSelected();
    },
    getUpUsers() {
      return [...selectedUps];
    },
  };
}

export const timeFeedPanel = {
  id: 'timeFeed',
  title: '分时段首页规则',
  icon: '🕒',

  async render(container, { showToast }) {
    container.replaceChildren();
    const rawSettings = await getModuleSettings('timeFeed', DEFAULT_TIME_FEED_SETTINGS);
    let settings = normalizeTimeFeedSettings(rawSettings);

    const header = document.createElement('div');
    header.className = 'page-header';
    header.innerHTML = `
      <div>
        <h1>🕒 分时段自定义首页规则</h1>
        <p class="page-desc">支持为同一组标签配置多段生效时间（如午饭+晚饭），并可按时段绑定想追更的关注 UP 主。</p>
      </div>
      <div class="header-actions">
        <button id="tf-reset-btn" class="btn btn-ghost" type="button">恢复默认预设</button>
        <button id="tf-add-btn" class="btn btn-primary" type="button">+ 新增时段规则</button>
      </div>
    `;
    container.appendChild(header);

    // =========================================================================
    // 1. Default Fallback Tag Card (applies whenever no time-slot rule matches)
    // =========================================================================
    const fallbackCard = document.createElement('section');
    fallbackCard.className = 'card fallback-card';
    fallbackCard.innerHTML = `
      <div class="fallback-header">
        <div>
          <div class="fallback-title-row">
            <span class="fallback-title">🏷️ 默认时段推送（未覆盖时间兜底标签）</span>
            <span id="fb-status-pill" class="status-pill"></span>
          </div>
          <p class="page-desc" style="margin-top: 0.35rem;">
            当当前时间不在下方任何已启用时段范围内时，自动推送此处的默认标签或指定 UP 主最新视频；关闭时其余时段显示 B 站原生首页。
          </p>
        </div>
        <label class="switch" title="启用/关闭默认兜底时段推送">
          <input id="fb-enabled-toggle" type="checkbox" />
          <span class="slider"></span>
        </label>
      </div>

      <form id="fb-form" class="form-stack">
        <div class="field">
          <label for="fb-keywords">默认推送标签 / 关键词</label>
          <input
            id="fb-keywords"
            type="text"
            placeholder="例如：学习音乐, 励志电影, 网络自习室（用逗号分隔多个标签）"
          />
        </div>

        <label class="check-row">
          <input id="fb-include-live" type="checkbox" />
          <span>📡 同时推送匹配标签的 B 站直播间（如 24h 网络自习室、学习伴奏电台等）</span>
        </label>

        <div class="two-col">
          <div class="field">
            <label for="fb-name">默认时段显示名称</label>
            <input id="fb-name" type="text" placeholder="例如：自习与充电" />
          </div>
          <div class="field">
            <label for="fb-emoji">图标 Emoji</label>
            <input id="fb-emoji" type="text" placeholder="例如：📚" maxlength="4" />
          </div>
        </div>

        <details id="fb-advanced" class="advanced-details">
          <summary>高级选项：指定关注 UP 主、补充 B 站分区与屏蔽词（可选）</summary>
          <div class="form-stack">
            <div class="field">
              <label>默认时段想看的 UP 主（优先置顶其最新视频）</label>
              <div id="fb-up-picker"></div>
            </div>
            <div class="field">
              <label>B 站分区补充（可多选）</label>
              <div id="fb-region-checkboxes" class="checkbox-grid"></div>
            </div>
            <div class="field">
              <label for="fb-excludes">屏蔽词（标题或UP主包含时过滤，用逗号分隔）</label>
              <input id="fb-excludes" type="text" placeholder="例如：恐怖, 惊悚, 鬼畜" />
            </div>
          </div>
        </details>

        <div>
          <button id="fb-save-btn" type="submit" class="btn btn-primary">💾 保存默认时段设置</button>
        </div>
      </form>
    `;
    container.appendChild(fallbackCard);

    const fbStatusPill = fallbackCard.querySelector('#fb-status-pill');
    const fbEnabledToggle = fallbackCard.querySelector('#fb-enabled-toggle');
    const fbForm = fallbackCard.querySelector('#fb-form');
    const fbKeywordsInput = fallbackCard.querySelector('#fb-keywords');
    const fbIncludeLiveInput = fallbackCard.querySelector('#fb-include-live');
    const fbNameInput = fallbackCard.querySelector('#fb-name');
    const fbEmojiInput = fallbackCard.querySelector('#fb-emoji');
    const fbAdvanced = fallbackCard.querySelector('#fb-advanced');
    const fbUpPicker = createUpUserPicker(fallbackCard.querySelector('#fb-up-picker'), {
      showToast,
    });
    const fbRegionsContainer = fallbackCard.querySelector('#fb-region-checkboxes');
    const fbExcludesInput = fallbackCard.querySelector('#fb-excludes');
    const fbSaveBtn = fallbackCard.querySelector('#fb-save-btn');

    function renderFallbackCard() {
      const fb = settings.fallbackRule;
      const isEnabled = fb.enabled === true;

      fbEnabledToggle.checked = isEnabled;
      fbStatusPill.textContent = isEnabled
        ? '已启用 · 未覆盖时段自动推送'
        : '未启用 · 未覆盖时段显示原生首页';
      fbStatusPill.className = isEnabled ? 'status-pill' : 'status-pill status-pill--muted';

      fbKeywordsInput.value = (fb.keywords || []).join(', ');
      fbIncludeLiveInput.checked = Boolean(fb.includeLive);
      fbNameInput.value = fb.name || '自习与充电';
      fbEmojiInput.value = fb.emoji || '📚';
      fbExcludesInput.value = (fb.excludeKeywords || []).join(', ');
      fbUpPicker.setUpUsers(fb.upUsers || []);
      renderRegionCheckboxList(fbRegionsContainer, fb.regionIds || []);

      if (
        (fb.upUsers && fb.upUsers.length > 0) ||
        (fb.regionIds && fb.regionIds.length > 0) ||
        (fb.excludeKeywords && fb.excludeKeywords.length > 0)
      ) {
        fbAdvanced.open = true;
      }

      fbSaveBtn.textContent = isEnabled ? '💾 保存默认时段设置' : '💾 保存并启用默认时段';
    }

    function collectFallbackFormDraft(enabledFlag) {
      return {
        id: FALLBACK_RULE_ID,
        isFallback: true,
        enabled: Boolean(enabledFlag),
        name: fbNameInput.value.trim() || '自习与充电',
        emoji: fbEmojiInput.value.trim() || '📚',
        keywords: splitCommaList(fbKeywordsInput.value),
        upUsers: fbUpPicker.getUpUsers(),
        includeLive: fbIncludeLiveInput.checked,
        regionIds: readCheckedRegions(fbRegionsContainer),
        excludeKeywords: splitCommaList(fbExcludesInput.value),
      };
    }

    // =========================================================================
    // 2. Time-Slot Rules List (Priority Matching)
    // =========================================================================
    const subhead = document.createElement('div');
    subhead.className = 'section-subhead';
    subhead.innerHTML = `
      <h2>⏰ 自定义分时段规则（优先匹配）</h2>
      <span>每条规则可绑定多个时间段与多位关注 UP 主；均未命中时回退至上方的「默认时段」</span>
    `;
    container.appendChild(subhead);

    const rulesList = document.createElement('div');
    rulesList.className = 'rules-list';
    container.appendChild(rulesList);

    // Editor Modal for Time-Slot Rules
    const modal = document.createElement('div');
    modal.className = 'modal';
    modal.hidden = true;
    modal.innerHTML = `
      <div class="modal-backdrop"></div>
      <div class="modal-dialog">
        <div class="modal-header">
          <h2 id="tf-modal-title">编辑时段规则</h2>
          <button id="tf-close-modal" class="close-x" type="button">✕</button>
        </div>
        <form id="tf-rule-form" class="form-stack">
          <input type="hidden" id="tf-rule-id" />
          <div class="two-col">
            <div class="field">
              <label for="tf-rule-name">规则名称 *</label>
              <input id="tf-rule-name" type="text" placeholder="例如：饭点下饭 / 晚间追更" required />
            </div>
            <div class="field">
              <label for="tf-rule-emoji">图标 Emoji</label>
              <input id="tf-rule-emoji" type="text" placeholder="例如：🍚" maxlength="4" />
            </div>
          </div>

          <div class="field">
            <label>生效时间段 *（可添加多段避免重复设置，支持跨午夜）</label>
            <div id="tf-time-ranges-mount"></div>
          </div>

          <div class="field">
            <label>想看的关注 UP 主（优先置顶展示其最新投稿视频）</label>
            <div id="tf-rule-up-picker"></div>
          </div>

          <div class="field">
            <label for="tf-rule-keywords">搜索关键词（可选，用逗号分隔）</label>
            <input id="tf-rule-keywords" type="text" placeholder="例如：下饭视频, 美食探店（若仅看上方指定 UP 主可留空）" />
          </div>

          <label class="check-row">
            <input id="tf-rule-include-live" type="checkbox" />
            <span>📡 同时包含匹配关键词的 B 站直播间</span>
          </label>

          <div class="field">
            <label>B 站分区补充（可选，可多选）</label>
            <div id="tf-region-checkboxes" class="checkbox-grid"></div>
          </div>

          <div class="field">
            <label for="tf-rule-excludes">屏蔽词（标题或UP主包含时过滤，用逗号分隔）</label>
            <input id="tf-rule-excludes" type="text" placeholder="例如：恐怖, 惊悚, 鬼畜" />
          </div>

          <div class="modal-footer">
            <button id="tf-cancel-btn" class="btn btn-ghost" type="button">取消</button>
            <button class="btn btn-primary" type="submit">保存规则</button>
          </div>
        </form>
      </div>
    `;
    container.appendChild(modal);

    const modalTitle = modal.querySelector('#tf-modal-title');
    const ruleForm = modal.querySelector('#tf-rule-form');
    const ruleIdInput = modal.querySelector('#tf-rule-id');
    const ruleNameInput = modal.querySelector('#tf-rule-name');
    const ruleEmojiInput = modal.querySelector('#tf-rule-emoji');
    const timeRangesEditor = createTimeRangesEditor(
      modal.querySelector('#tf-time-ranges-mount')
    );
    const ruleUpPicker = createUpUserPicker(modal.querySelector('#tf-rule-up-picker'), {
      showToast,
    });
    const ruleKeywordsInput = modal.querySelector('#tf-rule-keywords');
    const ruleIncludeLiveInput = modal.querySelector('#tf-rule-include-live');
    const ruleExcludesInput = modal.querySelector('#tf-rule-excludes');
    const regionCheckboxes = modal.querySelector('#tf-region-checkboxes');

    function openModal(rule = null) {
      if (rule) {
        modalTitle.textContent = '编辑时段规则';
        ruleIdInput.value = rule.id;
        ruleNameInput.value = rule.name || '';
        ruleEmojiInput.value = rule.emoji || '';
        timeRangesEditor.setRanges(getRuleTimeRanges(rule));
        ruleUpPicker.setUpUsers(rule.upUsers || []);
        ruleKeywordsInput.value = (rule.keywords || []).join(', ');
        ruleIncludeLiveInput.checked = Boolean(rule.includeLive);
        ruleExcludesInput.value = (rule.excludeKeywords || []).join(', ');
        renderRegionCheckboxList(regionCheckboxes, rule.regionIds || []);
      } else {
        modalTitle.textContent = '新增时段规则';
        ruleIdInput.value = '';
        ruleNameInput.value = '';
        ruleEmojiInput.value = '📺';
        timeRangesEditor.setRanges([{ startTime: '12:00', endTime: '13:30' }]);
        ruleUpPicker.setUpUsers([]);
        ruleKeywordsInput.value = '';
        ruleIncludeLiveInput.checked = false;
        ruleExcludesInput.value = '';
        renderRegionCheckboxList(regionCheckboxes, []);
      }
      modal.hidden = false;
    }

    function closeModal() {
      modal.hidden = true;
    }

    async function persist(toastMsg) {
      const saved = await saveModuleSettings('timeFeed', settings, {
        replace: true,
        defaultSettings: DEFAULT_TIME_FEED_SETTINGS,
      });
      settings = normalizeTimeFeedSettings(saved);
      renderFallbackCard();
      renderRules();
      showToast(toastMsg);
    }

    function renderRules() {
      rulesList.replaceChildren();
      const rules = settings.rules || [];

      if (rules.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-box';
        empty.textContent = '当前没有任何自定义时段规则；开启上方「默认时段推送」即可全天推送默认标签视频。';
        rulesList.appendChild(empty);
        return;
      }

      const regionNameMap = new Map(COMMON_REGIONS.map((r) => [r.rid, r.name]));

      for (const rule of rules) {
        const card = document.createElement('div');
        card.className = rule.enabled !== false ? 'rule-card' : 'rule-card rule-card--disabled';

        const main = document.createElement('div');
        main.className = 'rule-main';

        const titleRow = document.createElement('div');
        titleRow.className = 'rule-title-row';

        const nameEl = document.createElement('span');
        nameEl.className = 'rule-name';
        nameEl.textContent = getRuleDisplayLabel(rule);
        titleRow.appendChild(nameEl);

        for (const r of getRuleTimeRanges(rule)) {
          const timeEl = document.createElement('span');
          timeEl.className = 'time-pill';
          timeEl.textContent = `${r.startTime} - ${r.endTime}`;
          titleRow.appendChild(timeEl);
        }

        main.appendChild(titleRow);

        const tags = document.createElement('div');
        tags.className = 'rule-tags';

        for (const u of rule.upUsers || []) {
          const upTag = document.createElement('span');
          upTag.className = 'tag tag--up';
          upTag.textContent = `👤 ${u.name}`;
          tags.appendChild(upTag);
        }

        if (rule.includeLive) {
          const liveTag = document.createElement('span');
          liveTag.className = 'tag tag--live';
          liveTag.textContent = '📡 含直播间';
          tags.appendChild(liveTag);
        }

        for (const kw of rule.keywords || []) {
          const tag = document.createElement('span');
          tag.className = 'tag';
          tag.textContent = `🔍 ${kw}`;
          tags.appendChild(tag);
        }

        for (const rid of rule.regionIds || []) {
          const tag = document.createElement('span');
          tag.className = 'tag tag--region';
          tag.textContent = `📂 ${regionNameMap.get(Number(rid)) || `分区 ${rid}`}`;
          tags.appendChild(tag);
        }

        for (const ex of rule.excludeKeywords || []) {
          const tag = document.createElement('span');
          tag.className = 'tag tag--exclude';
          tag.textContent = `🚫 ${ex}`;
          tags.appendChild(tag);
        }

        main.appendChild(tags);

        const actions = document.createElement('div');
        actions.className = 'rule-actions';

        const switchLabel = document.createElement('label');
        switchLabel.className = 'switch';
        switchLabel.title = '启用/禁用该时段规则';

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = rule.enabled !== false;
        checkbox.addEventListener('change', () => {
          rule.enabled = checkbox.checked;
          persist(rule.enabled ? `已启用「${rule.name}」` : `已禁用「${rule.name}」`);
        });

        const slider = document.createElement('span');
        slider.className = 'slider';
        switchLabel.appendChild(checkbox);
        switchLabel.appendChild(slider);

        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'btn btn-ghost';
        editBtn.textContent = '编辑';
        editBtn.addEventListener('click', () => openModal(rule));

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn btn-danger';
        delBtn.textContent = '删除';
        delBtn.addEventListener('click', () => {
          settings.rules = settings.rules.filter((r) => r.id !== rule.id);
          if (settings.overrideRuleId === rule.id) {
            settings.overrideRuleId = 'auto';
          }
          persist(`已删除「${rule.name}」`);
        });

        actions.appendChild(switchLabel);
        actions.appendChild(editBtn);
        actions.appendChild(delBtn);

        card.appendChild(main);
        card.appendChild(actions);
        rulesList.appendChild(card);
      }
    }

    // Fallback Card Events
    fbEnabledToggle.addEventListener('change', async () => {
      const draft = collectFallbackFormDraft(fbEnabledToggle.checked);
      if (draft.enabled && !hasRuleContentSource(draft)) {
        fbEnabledToggle.checked = false;
        fbKeywordsInput.focus();
        showToast('请先填写默认推送标签、添加 UP 主或勾选分区后再启用');
        return;
      }
      settings.fallbackRule = draft;
      if (!draft.enabled && settings.overrideRuleId === FALLBACK_RULE_ID) {
        settings.overrideRuleId = 'auto';
      }
      await persist(draft.enabled ? '已启用默认时段兜底推送' : '已关闭默认时段兜底推送');
    });

    fbForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const draft = collectFallbackFormDraft(true);
      if (!hasRuleContentSource(draft)) {
        fbKeywordsInput.focus();
        showToast('请至少填写一个默认标签、添加一位 UP 主或勾选分区');
        return;
      }
      settings.fallbackRule = draft;
      await persist('默认时段设置已保存并生效');
    });

    // Time-Slot Rules Events
    header.querySelector('#tf-add-btn').addEventListener('click', () => openModal(null));
    header.querySelector('#tf-reset-btn').addEventListener('click', () => {
      settings.rules = structuredClone(DEFAULT_RULES);
      settings.fallbackRule = structuredClone(DEFAULT_FALLBACK_RULE);
      settings.overrideRuleId = 'auto';
      persist('已恢复默认预设规则');
    });

    modal.querySelector('#tf-close-modal').addEventListener('click', closeModal);
    modal.querySelector('#tf-cancel-btn').addEventListener('click', closeModal);
    modal.querySelector('.modal-backdrop').addEventListener('click', closeModal);

    ruleForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const validRanges = timeRangesEditor.getRanges();
      if (validRanges.length === 0) {
        showToast('请至少填写一段有效的时间范围');
        return;
      }

      const id = ruleIdInput.value || `rule_${Date.now()}`;
      const selectedRegions = readCheckedRegions(regionCheckboxes);

      const newRule = {
        id,
        name: ruleNameInput.value.trim(),
        emoji: ruleEmojiInput.value.trim() || '📺',
        enabled: true,
        timeRanges: validRanges,
        startTime: validRanges[0].startTime,
        endTime: validRanges[0].endTime,
        upUsers: ruleUpPicker.getUpUsers(),
        keywords: splitCommaList(ruleKeywordsInput.value),
        includeLive: ruleIncludeLiveInput.checked,
        regionIds: selectedRegions,
        excludeKeywords: splitCommaList(ruleExcludesInput.value),
      };

      if (!hasRuleContentSource(newRule)) {
        showToast('请至少添加一位 UP 主、一个搜索关键词或勾选一个分区');
        return;
      }

      const existingIndex = settings.rules.findIndex((r) => r.id === id);
      if (existingIndex >= 0) {
        newRule.enabled = settings.rules[existingIndex].enabled !== false;
        settings.rules[existingIndex] = newRule;
      } else {
        settings.rules.push(newRule);
      }

      closeModal();
      await persist(`已保存「${newRule.name}」`);
    });

    renderFallbackCard();
    renderRules();
  },
};
