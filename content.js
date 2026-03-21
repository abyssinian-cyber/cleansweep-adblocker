// CleanSweep content script v1.5
// YouTube player/ad handling moved entirely to youtube.js
// This script handles: cosmetic filtering, Facebook, Yahoo, news sites, popups

// ─── Generic selectors ────────────────────────────────────────────────────────
const GENERIC_SELECTORS = [
  'ins.adsbygoogle',
  '[id*="google_ads"]', '[id*="ad-slot"]', '[id*="ad_slot"]',
  '[class*="ad-banner"]', '[class*="adsbygoogle"]',
  '[class*="ad-wrapper"]', '[class*="ads-wrapper"]',
  '[class*="ad-placeholder"]', '[class*="ad-unit"]',
  '[data-ad-slot]', '[data-ad-client]', '[data-adunit]',
  'div[id^="div-gpt-ad"]', 'div[id^="ad-google"]', 'div[id^="dfp-ad"]',
  'iframe[src*="doubleclick.net"]', 'iframe[src*="googlesyndication.com"]',
  '[class*="taboola"]', '[id*="taboola"]',
  '[class*="outbrain"]', '[id*="outbrain"]',
  '[class*="revcontent"]', '[id*="revcontent"]',
  '[class*="mgid"]', '[id*="mgid"]',
  '[class*="dianomi"]', '[id*="dianomi"]',
  '[data-sponsored="true"]', '[data-sponsored="1"]',
  '[class*="push-notification-prompt"]', '[id*="push-prompt"]',
];

const GENERIC_CSS = `
  ins.adsbygoogle[data-ad-status="unfilled"] { display: none !important; }
  .ad-slot-container, .ad-container, .ad-row, .ad-wrap,
  .dfp-ad, .dfp-ad-unit, .gpt-ad, .gpt-slot,
  [class*="advertisement"]:not(article):not(p):not(span),
  .sponsored-content-wrapper, .native-ad-wrapper { display: none !important; }
  [class*="sticky-ad"], [id*="sticky-ad"],
  [class*="fixed-ad"], [id*="fixed-ad"] { display: none !important; }
  [class*="ad-overlay"], [id*="ad-overlay"],
  [class*="ad-modal"], [id*="ad-modal"] { display: none !important; }
`;

// ─── Yahoo ────────────────────────────────────────────────────────────────────
const YAHOO_SELECTORS = [
  '#yads', '#yads_col', '#yads-content',
  '#ysm_center_ad', '#ysm_right_ad',
  '[data-wf-type="ad"]', '[data-ad-wrapper]',
  '.yom-ad', '.yog-ad', '.ntv-wrapper', '.ntv-ad',
  '[class*="YahooAd"]', '[id*="YahooAd"]',
  '[id^="UH_"]', '[class*="darla"]',
  '.ad-wrap', '.ad-resp', '[class*="Billboard"]', '.billboard', '#billboard',
];

const YAHOO_CSS = `
  [id^="UH_"], [data-wf-type="ad"], iframe[id*="Ad"],
  iframe[id*="ad"], .yom-ad, .ntv-wrapper { display: none !important; }
`;

// ─── YouTube — cosmetic page elements only (player handled by youtube.js) ─────
const YOUTUBE_PAGE_SELECTORS = [
  'ytd-display-ad-renderer', 'ytd-promoted-video-renderer',
  'ytd-ad-slot-renderer', 'ytd-search-pyv-renderer',
  'ytd-banner-promo-renderer', 'ytd-statement-banner-renderer',
  'ytd-primetime-promo-renderer', 'ytd-in-feed-ad-layout-renderer',
  '#masthead-ad', 'ytd-action-companion-ad-renderer',
  'ytd-video-masthead-ad-v3-renderer', 'ytd-companion-slot-renderer',
  'ytd-carousel-ad-renderer',
];

const YOUTUBE_CSS = `
  ytd-display-ad-renderer, ytd-promoted-video-renderer, ytd-ad-slot-renderer,
  ytd-search-pyv-renderer, ytd-banner-promo-renderer, ytd-statement-banner-renderer,
  ytd-in-feed-ad-layout-renderer, ytd-video-masthead-ad-v3-renderer,
  ytd-carousel-ad-renderer, #masthead-ad { display: none !important; }
`;

// ─── Popup / interstitial CSS ─────────────────────────────────────────────────
const POPUP_CSS = `
  [class*="ad-wall"], [id*="ad-wall"],
  [class*="paywall-ad"], [id*="paywall-ad"] { display: none !important; }
  body[style*="overflow: hidden"] { overflow: auto !important; }
  body[style*="overflow:hidden"] { overflow: auto !important; }
`;

// ─── State ────────────────────────────────────────────────────────────────────
let cosmeticEnabled = true;
let isEnabled = true;
let observer = null;
let debounceTimer = null;
let styleEl = null;
const hostname = location.hostname.replace(/^www\./, '');
const isYoutube  = hostname.includes('youtube.com');
const isYahoo    = hostname.includes('yahoo.com');

// ─── CSS injection ────────────────────────────────────────────────────────────
function injectCSS() {
  if (styleEl || !cosmeticEnabled || !isEnabled) return;
  let css = GENERIC_CSS + POPUP_CSS;
  if (isYahoo)    css += YAHOO_CSS;
  if (isYoutube)  css += YOUTUBE_CSS;
  styleEl = document.createElement('style');
  styleEl.id = 'cleansweep-css';
  styleEl.textContent = css;
  (document.head || document.documentElement).appendChild(styleEl);
}

function removeCSS() { styleEl?.remove(); styleEl = null; }

// ─── Element hiding ───────────────────────────────────────────────────────────
function buildSelectors() {
  const sel = [...GENERIC_SELECTORS];
  if (isYahoo)    sel.push(...YAHOO_SELECTORS);
  if (isYoutube)  sel.push(...YOUTUBE_PAGE_SELECTORS);
  return sel;
}

function hideAds(root = document) {
  if (!cosmeticEnabled || !isEnabled) return;
  let hidden = 0;
  for (const s of buildSelectors()) {
    try {
      root.querySelectorAll(s).forEach(el => {
        if (!el.dataset.csHidden) {
          el.style.setProperty('display', 'none', 'important');
          el.dataset.csHidden = '1';
          hidden++;
        }
      });
    } catch (_) {}
  }
  if (hidden > 0) chrome.runtime.sendMessage({ type: 'BLOCKED', count: hidden }).catch(() => {});
}

// ─── Facebook sponsored scanner ───────────────────────────────────────────────
function scanFacebookSponsored() {
  if (!isFacebook || !isEnabled) return;
  document.querySelectorAll('div[data-pagelet^="FeedUnit"]').forEach(story => {
    if (story.dataset.csHidden) return;
    const sponsored =
      story.querySelector('a[aria-label="Sponsored"]') ||
      story.querySelector('span[aria-label="Sponsored"]') ||
      story.querySelector('a[href*="/ads/about"]');
    if (sponsored) {
      story.style.setProperty('display', 'none', 'important');
      story.dataset.csHidden = '1';
      chrome.runtime.sendMessage({ type: 'BLOCKED', count: 1 }).catch(() => {});
    }
  });
  document.querySelectorAll('[data-ad-preview]').forEach(el => {
    const wrap = el.closest('[data-pagelet="RightRail"] > div > div');
    if (wrap && !wrap.dataset.csHidden) {
      wrap.style.setProperty('display', 'none', 'important');
      wrap.dataset.csHidden = '1';
      chrome.runtime.sendMessage({ type: 'BLOCKED', count: 1 }).catch(() => {});
    }
  });
}

// ─── Popup remover ────────────────────────────────────────────────────────────
function removePopups() {
  if (!isEnabled || isYoutube) return;
  if (document.body?.style.overflow === 'hidden') {
    document.body.style.removeProperty('overflow');
  }
  document.querySelectorAll('body > div[style*="position: fixed"], body > div[style*="position:fixed"]').forEach(el => {
    if (el.dataset.csHidden) return;
    const zIndex = parseInt(window.getComputedStyle(el).zIndex) || 0;
    const hasAdKeyword = /ad|promo|popup|overlay|interstitial/i.test(el.id + el.className);
    if (zIndex > 999 && hasAdKeyword) {
      el.style.setProperty('display', 'none', 'important');
      el.dataset.csHidden = '1';
      chrome.runtime.sendMessage({ type: 'BLOCKED', count: 1 }).catch(() => {});
    }
  });
}

// ─── Debounced observer ───────────────────────────────────────────────────────
function runChecks() {
  hideAds(document);
  removePopups();
}

function startObserver() {
  if (observer) observer.disconnect();
  observer = new MutationObserver(() => {
    if (!isEnabled || !cosmeticEnabled) return;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(runChecks, 150);
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
}

// ─── Init ─────────────────────────────────────────────────────────────────────
async function init() {
  try {
    const resp = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
    isEnabled = resp.enabled !== false;
    cosmeticEnabled = resp.cosmetic !== false;
    const whitelist = resp.whitelist || [];
    if (whitelist.some(d => hostname === d || hostname.endsWith('.' + d))) isEnabled = false;
  } catch (_) {}

  if (!isEnabled || !cosmeticEnabled) return;

  injectCSS();
  hideAds(document);
  removePopups();
  startObserver();

  if (isYoutube) {
    document.addEventListener('yt-navigate-finish', () => {
      setTimeout(() => hideAds(document), 600);
      setTimeout(() => hideAds(document), 2000);
    });
  }

  window.addEventListener('load', () => { hideAds(document); removePopups(); });
}

// ─── Settings change from popup ───────────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type !== 'SETTINGS_CHANGED') return;
  isEnabled = msg.settings.enabled !== false;
  cosmeticEnabled = msg.settings.cosmetic !== false;
  const wl = msg.settings.whitelist || [];
  if (wl.some(d => hostname === d || hostname.endsWith('.' + d))) isEnabled = false;

  if (isEnabled && cosmeticEnabled) {
    injectCSS(); hideAds(document);
      if (!observer) startObserver();
  } else {
    removeCSS();
    observer?.disconnect(); observer = null;
    clearTimeout(debounceTimer);
  }
});

init();

// ─── Load and apply custom user-picked rules ──────────────────────────────────
async function applyCustomRules() {
  try {
    const data = await chrome.storage.local.get(['customRules']);
    const rules = data.customRules || {};
    const hostname = location.hostname.replace(/^www\./, '');
    // Apply rules for this exact domain and parent domains
    for (const [domain, selectors] of Object.entries(rules)) {
      if (hostname === domain || hostname.endsWith('.' + domain)) {
        selectors.forEach(sel => {
          try {
            document.querySelectorAll(sel).forEach(el => {
              el.style.setProperty('display', 'none', 'important');
              el.dataset.csHidden = '1';
            });
          } catch (_) {}
        });
      }
    }
  } catch (_) {}
}

// Run custom rules on load and after DOM mutations
applyCustomRules();
window.addEventListener('load', applyCustomRules);
// Also re-apply after navigation on SPAs
document.addEventListener('yt-navigate-finish', applyCustomRules);
