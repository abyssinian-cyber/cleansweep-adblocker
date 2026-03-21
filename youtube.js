// CleanSweep — YouTube ad handler v1.7
// Key fix: skip button may be OUTSIDE #movie_player in new YT layouts
// Search the entire document for skip button, not just player subtree
(function () {
  'use strict';

  function rand(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  // ── Human-like click ────────────────────────────────────────────────────────
  function humanClick(el) {
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return false;
    const x = rect.left + rect.width  * (0.35 + Math.random() * 0.3);
    const y = rect.top  + rect.height * (0.35 + Math.random() * 0.3);
    const opts = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y };
    el.dispatchEvent(new PointerEvent('pointerover',  { ...opts }));
    el.dispatchEvent(new MouseEvent ('mouseover',     opts));
    el.dispatchEvent(new PointerEvent('pointerdown',  { ...opts, isPrimary: true }));
    el.dispatchEvent(new MouseEvent ('mousedown',     opts));
    el.dispatchEvent(new PointerEvent('pointerup',    { ...opts, isPrimary: true }));
    el.dispatchEvent(new MouseEvent ('mouseup',       opts));
    el.dispatchEvent(new MouseEvent ('click',         opts));
    return true;
  }

  // ── Find skip button — search ENTIRE document, not just player ──────────────
  // YouTube's new layouts (ytp-delhi-modern, ytp-exp-*) move the skip button
  // outside #movie_player into a separate overlay container
  function findSkipButton() {
    // 1. Class-based (fastest) — covers current and legacy layouts
    const byClass = document.querySelector([
      '.ytp-ad-skip-button-modern:not([disabled])',
      '.ytp-ad-skip-button:not([disabled])',
      '.ytp-skip-ad-button:not([disabled])',
      '.ytp-ad-skip-button-container button:not([disabled])',
      // New Delhi layout class pattern
      '[class*="skip"][class*="ytp"]:not([disabled])',
    ].join(','));
    if (byClass) return byClass;

    // 2. Text content scan — "Skip" anywhere in visible button text
    // This is locale-safe and layout-safe
    for (const el of document.querySelectorAll('button, [role="button"]')) {
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
      const text  = (el.textContent || '').trim().toLowerCase();
      const label = (el.getAttribute('aria-label') || '').toLowerCase();
      // Match "Skip ad", "Skip ads", "Skip navigation" (confirmed label from user)
      if (text.startsWith('skip') || label.startsWith('skip')) {
        return el;
      }
    }
    return null;
  }

  // ── Check if an ad is currently playing ────────────────────────────────────
  function isAdPlaying() {
    // Primary signal: player has ad-showing class
    if (document.querySelector('.ad-showing')) return true;
    // Secondary: ad-interrupting class (mid-rolls)
    if (document.querySelector('.ad-interrupting')) return true;
    return false;
  }

  // ── Mute / restore ──────────────────────────────────────────────────────────
  let savedMuted  = null;
  let savedVolume = null;

  function muteVideo() {
    const v = document.querySelector('video');
    if (!v || savedMuted !== null) return;
    savedMuted  = v.muted;
    savedVolume = v.volume;
    v.muted  = true;
    v.volume = 0;
  }

  function restoreVideo() {
    const v = document.querySelector('video');
    if (!v || savedMuted === null) return;
    v.muted  = savedMuted;
    v.volume = savedVolume ?? v.volume;
    savedMuted  = null;
    savedVolume = null;
  }

  // ── Ad loop ─────────────────────────────────────────────────────────────────
  let adLoopTimer = null;
  let inAd        = false;
  let lastSkipTime = 0;

  function adLoop() {
    if (isAdPlaying()) {
      if (!inAd) {
        inAd = true;
        muteVideo();
      }

      const btn = findSkipButton();
      const now = Date.now();
      // Throttle skip attempts — don't click more than once per 600ms
      if (btn && (now - lastSkipTime) > 600) {
        lastSkipTime = now;
        setTimeout(() => humanClick(btn), rand(80, 300));
      }

      // Check frequently while ad is playing
      adLoopTimer = setTimeout(adLoop, rand(200, 400));
    } else {
      if (inAd) {
        inAd = false;
        setTimeout(restoreVideo, rand(100, 350));
      }
      // Idle — check less often
      adLoopTimer = setTimeout(adLoop, rand(700, 1200));
    }
  }

  // ── Observer on document body to catch skip button being injected ───────────
  // We watch broadly because the skip button may appear far from #movie_player
  let obsDebounce = null;
  const obs = new MutationObserver(() => {
    if (!inAd) return; // Only react when we know an ad is playing
    clearTimeout(obsDebounce);
    obsDebounce = setTimeout(() => {
      const btn = findSkipButton();
      const now = Date.now();
      if (btn && (now - lastSkipTime) > 600) {
        lastSkipTime = now;
        setTimeout(() => humanClick(btn), rand(80, 250));
      }
    }, rand(30, 100));
  });

  function startObserver() {
    obs.observe(document.documentElement, {
      childList: true,
      subtree:   true,
      attributes: true,
      attributeFilter: ['class', 'disabled', 'aria-disabled']
    });
  }

  // ── YouTube SPA navigation ──────────────────────────────────────────────────
  document.addEventListener('yt-navigate-finish', () => {
    inAd = false;
    savedMuted  = null;
    savedVolume = null;
    clearTimeout(adLoopTimer);
    adLoopTimer = setTimeout(adLoop, rand(300, 600));
  });

  // ── Boot ────────────────────────────────────────────────────────────────────
  function boot() {
    startObserver();
    adLoopTimer = setTimeout(adLoop, rand(200, 500));
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

})();
