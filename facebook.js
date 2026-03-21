// CleanSweep — Facebook/Instagram ad handler v1.6
// Uses text-node walking since FB obfuscates all class names constantly
(function () {
  'use strict';

  const hostname = location.hostname;
  const isFB = hostname.includes('facebook.com');
  const isIG = hostname.includes('instagram.com');
  if (!isFB && !isIG) return;

  const SPONSORED = new Set([
    'sponsored','patrocinado','sponsorisé','gesponsert',
    'sponsorizzato','gesponsord','patrocinada','реклама',
    '广告','廣告','스폰서','ممول','sponsorlu','sponsrad',
    'gesponsord','betaald','sponsoreret','sponset',
  ]);

  // ── Walk text nodes looking for "Sponsored" label ──────────────────────────
  // FB puts it in a tiny <span> or <a> — we check font size to avoid
  // matching body text that happens to contain the word
  function hasSponsoredLabel(root) {
    // Fast paths first
    if (root.querySelector('a[href*="/ads/about"]')) return true;
    if (root.querySelector('[aria-label="Sponsored"]')) return true;

    // Text node walk
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const txt = node.textContent.trim().toLowerCase();
        return SPONSORED.has(txt) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
    });

    let node;
    while ((node = walker.nextNode())) {
      const el = node.parentElement;
      if (!el) continue;
      // Must be in a small inline element — sponsored label is always tiny
      const tag = el.tagName;
      if (!['SPAN','A','DIV','STRONG','B'].includes(tag)) continue;
      // Check it's visually small (sponsored label font is ~12-13px)
      const fs = parseFloat(window.getComputedStyle(el).fontSize) || 16;
      if (fs > 14) continue;
      // Make sure it's not inside the main post text body
      // (post body is usually inside a div with lots of siblings)
      const siblings = el.parentElement?.children?.length || 0;
      if (siblings > 8) continue; // too many siblings = body text area
      return true;
    }
    return false;
  }

  // ── Get the outermost feed story container ─────────────────────────────────
  function getStoryRoot(el) {
    let cur = el;
    while (cur && cur !== document.body) {
      if (isFB && cur.dataset?.pagelet?.startsWith('FeedUnit')) return cur;
      if (isIG && cur.tagName === 'ARTICLE') return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  // ── Hide element ───────────────────────────────────────────────────────────
  function hide(el) {
    if (!el || el.dataset.csHidden) return;
    el.style.setProperty('display', 'none', 'important');
    el.dataset.csHidden = '1';
    chrome.runtime.sendMessage({ type: 'BLOCKED', count: 1 }).catch(() => {});
  }

  // ── Main scan ──────────────────────────────────────────────────────────────
  function scan() {
    if (isFB) {
      // Feed stories
      document.querySelectorAll('div[data-pagelet^="FeedUnit"]').forEach(story => {
        if (story.dataset.csHidden) return;
        if (hasSponsoredLabel(story)) hide(story);
      });

      // Right rail / sidebar ads
      document.querySelectorAll('[data-ad-comet-id],[data-ad-preview],[data-bloks-name*="ad_"]').forEach(el => {
        const root = el.closest('[data-pagelet="RightRail"] > div') ||
                     el.closest('[data-pagelet^="Ads"]') ||
                     el.parentElement;
        hide(root);
      });

      // Catch stories NOT wrapped in data-pagelet (FB sometimes skips it)
      // Look for any div with role="article" containing a sponsored label
      document.querySelectorAll('div[role="article"]').forEach(article => {
        if (article.dataset.csHidden) return;
        if (hasSponsoredLabel(article)) {
          // Walk up to find the real story container
          const root = getStoryRoot(article) || article;
          hide(root);
        }
      });
    }

    if (isIG) {
      document.querySelectorAll('article').forEach(article => {
        if (article.dataset.csHidden) return;
        if (hasSponsoredLabel(article)) hide(article);
      });
    }
  }

  // ── Debounced observer ─────────────────────────────────────────────────────
  let debounce = null;
  new MutationObserver(() => {
    clearTimeout(debounce);
    debounce = setTimeout(scan, 250);
  }).observe(document.body || document.documentElement, {
    childList: true,
    subtree:   true
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', scan);
  } else {
    scan();
  }
  window.addEventListener('load', scan);

})();
