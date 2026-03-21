// CleanSweep background service worker v1.2

const DEFAULT_SETTINGS = {
  enabled: true,
  blockTrackers: true,
  cosmetic: true,
  whitelist: [],
  totalAdsBlocked: 0,
  totalTrackersBlocked: 0,
  sessionAdsBlocked: 0,
  sessionTrackersBlocked: 0,
  siteCounts: {}
};

// Track last-seen matchedRules count per tab to calculate deltas
const tabRuleCounts = {};  // tabId -> { adCount, trackerCount, lastCheck }

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get('enabled');
  if (existing.enabled === undefined) {
    await chrome.storage.local.set(DEFAULT_SETTINGS);
  }
  await updateRules();
});

chrome.runtime.onStartup.addListener(() => {
  chrome.storage.local.set({ sessionAdsBlocked: 0, sessionTrackersBlocked: 0 });
});

// Clean up tab tracking when tab closes
chrome.tabs.onRemoved.addListener(tabId => {
  delete tabRuleCounts[tabId];
});

// Reset tab counter on navigation (new page = fresh count)
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'loading') {
    delete tabRuleCounts[tabId];
  }
});

async function updateRules() {
  const settings = await chrome.storage.local.get(['enabled', 'blockTrackers', 'whitelist']);
  const enabled = settings.enabled !== false;
  const blockTrackers = settings.blockTrackers !== false;
  const whitelist = settings.whitelist || [];

  const enableIds = [];
  const disableIds = [];

  if (enabled) {
    enableIds.push('ad_rules');
    if (blockTrackers) { enableIds.push('tracker_rules'); }
    else { disableIds.push('tracker_rules'); }
  } else {
    disableIds.push('ad_rules', 'tracker_rules');
  }

  try {
    await chrome.declarativeNetRequest.updateEnabledRulesets({
      enableRulesetIds: enableIds,
      disableRulesetIds: disableIds
    });
  } catch (e) {
    console.warn('updateEnabledRulesets:', e.message);
  }

  // Rebuild dynamic whitelist allow-rules
  try {
    const existing = await chrome.declarativeNetRequest.getDynamicRules();
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: existing.map(r => r.id),
      addRules: whitelist.map((domain, i) => ({
        id: 1000 + i,
        priority: 100,
        action: { type: 'allow' },
        condition: {
          initiatorDomains: [domain],
          resourceTypes: ['script','image','xmlhttprequest','sub_frame','main_frame']
        }
      }))
    });
  } catch (e) {
    console.warn('updateDynamicRules:', e.message);
  }
}

// ── Counter: poll getMatchedRules() per active tab ─────────────────────────
// getMatchedRules() returns ALL rules matched since tab loaded.
// We store the last count and add the delta each poll cycle.
async function pollMatchedRules(tabId) {
  if (!tabId) return;
  try {
    const result = await chrome.declarativeNetRequest.getMatchedRules({ tabId });
    const rules = result.rulesMatchedInfo || [];

    const adMatches   = rules.filter(r => r.rule.rulesetId === 'ad_rules').length;
    const trackerMatches = rules.filter(r => r.rule.rulesetId === 'tracker_rules').length;

    const prev = tabRuleCounts[tabId] || { adCount: 0, trackerCount: 0 };
    const newAds      = Math.max(0, adMatches - prev.adCount);
    const newTrackers = Math.max(0, trackerMatches - prev.trackerCount);

    tabRuleCounts[tabId] = { adCount: adMatches, trackerCount: trackerMatches };

    if (newAds > 0 || newTrackers > 0) {
      const data = await chrome.storage.local.get([
        'totalAdsBlocked','totalTrackersBlocked',
        'sessionAdsBlocked','sessionTrackersBlocked'
      ]);
      await chrome.storage.local.set({
        totalAdsBlocked:      (data.totalAdsBlocked      || 0) + newAds,
        totalTrackersBlocked: (data.totalTrackersBlocked || 0) + newTrackers,
        sessionAdsBlocked:    (data.sessionAdsBlocked    || 0) + newAds,
        sessionTrackersBlocked:(data.sessionTrackersBlocked || 0) + newTrackers
      });
    }
  } catch (e) {
    // Tab may be closed or navigating — ignore
  }
}

// Poll active tab every 2 seconds
setInterval(async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id) pollMatchedRules(tab.id);
}, 2000);

// Also poll immediately on tab activation/update
chrome.tabs.onActivated.addListener(({ tabId }) => pollMatchedRules(tabId));
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'complete') pollMatchedRules(tabId);
});

// ── Message handlers ────────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'GET_SETTINGS') {
    chrome.storage.local.get(null).then(data => {
      sendResponse({ ...DEFAULT_SETTINGS, ...data });
    });
    return true;
  }

  if (msg.type === 'UPDATE_SETTINGS') {
    chrome.storage.local.set(msg.settings).then(async () => {
      await updateRules();
      sendResponse({ ok: true });
    });
    return true;
  }

  // Cosmetic blocks reported from content script (Facebook, Yahoo elements hidden via CSS)
  if (msg.type === 'BLOCKED') {
    const count = msg.count || 1;
    chrome.storage.local.get(['totalAdsBlocked','sessionAdsBlocked']).then(data => {
      chrome.storage.local.set({
        totalAdsBlocked:   (data.totalAdsBlocked   || 0) + count,
        sessionAdsBlocked: (data.sessionAdsBlocked || 0) + count
      });
    });
    return false;
  }

  if (msg.type === 'RESET_SESSION') {
    chrome.storage.local.set({ sessionAdsBlocked: 0, sessionTrackersBlocked: 0 }).then(() => {
      sendResponse({ ok: true });
    });
    return true;
  }
});
