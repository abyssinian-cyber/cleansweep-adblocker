// CleanSweep — Element Picker
// Activated by popup, lets user click any element to permanently hide it
(function () {
  'use strict';

  if (window.__csPicker) return; // already running
  window.__csPicker = true;

  let hovered = null;
  let overlay = null;
  let tooltip = null;
  let active = false;

  // ── Build a stable CSS selector for an element ────────────────────────────
  function buildSelector(el) {
    // Prefer id
    if (el.id && !/^\d/.test(el.id)) return '#' + CSS.escape(el.id);

    const parts = [];
    let cur = el;
    while (cur && cur !== document.body && parts.length < 4) {
      let seg = cur.tagName.toLowerCase();
      if (cur.id && !/^\d/.test(cur.id)) {
        seg = '#' + CSS.escape(cur.id);
        parts.unshift(seg);
        break;
      }
      // Use stable-looking classes (skip short random ones)
      const classes = [...cur.classList]
        .filter(c => c.length > 2 && !/^[a-z]{1,2}\d/.test(c)) // skip fb/yt obfuscated
        .slice(0, 2);
      if (classes.length) seg += '.' + classes.map(c => CSS.escape(c)).join('.');

      // Add nth-child if needed for uniqueness
      const parent = cur.parentElement;
      if (parent) {
        const siblings = [...parent.children].filter(c => c.tagName === cur.tagName);
        if (siblings.length > 1) {
          const idx = siblings.indexOf(cur) + 1;
          seg += `:nth-of-type(${idx})`;
        }
      }
      parts.unshift(seg);
      cur = cur.parentElement;
    }
    return parts.join(' > ');
  }

  // ── Highlight overlay ─────────────────────────────────────────────────────
  function createOverlay() {
    overlay = document.createElement('div');
    overlay.id = '__cs_overlay';
    Object.assign(overlay.style, {
      position:      'fixed',
      pointerEvents: 'none',
      zIndex:        '2147483646',
      background:    'rgba(34,211,165,0.15)',
      border:        '2px solid #22d3a5',
      borderRadius:  '3px',
      transition:    'all 0.05s',
      boxSizing:     'border-box',
    });
    document.body.appendChild(overlay);

    tooltip = document.createElement('div');
    tooltip.id = '__cs_tooltip';
    Object.assign(tooltip.style, {
      position:   'fixed',
      zIndex:     '2147483647',
      background: '#0e0f11',
      color:      '#22d3a5',
      fontFamily: 'monospace',
      fontSize:   '11px',
      padding:    '4px 8px',
      borderRadius: '4px',
      border:     '1px solid #22d3a5',
      pointerEvents: 'none',
      maxWidth:   '300px',
      overflow:   'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
    });
    document.body.appendChild(tooltip);
  }

  function removeOverlay() {
    overlay?.remove(); overlay = null;
    tooltip?.remove(); tooltip = null;
  }

  function positionOverlay(el) {
    if (!overlay || !el) return;
    const r = el.getBoundingClientRect();
    Object.assign(overlay.style, {
      top:    r.top    + 'px',
      left:   r.left   + 'px',
      width:  r.width  + 'px',
      height: r.height + 'px',
    });
    const sel = buildSelector(el);
    tooltip.textContent = sel;
    // Position tooltip above element, flip below if off screen
    const ty = r.top > 30 ? r.top - 26 : r.bottom + 4;
    Object.assign(tooltip.style, {
      top:  ty   + 'px',
      left: r.left + 'px',
    });
  }

  // ── Cursor style ──────────────────────────────────────────────────────────
  let styleEl = null;
  function setCursor() {
    styleEl = document.createElement('style');
    styleEl.id = '__cs_cursor';
    styleEl.textContent = '* { cursor: crosshair !important; }';
    document.head.appendChild(styleEl);
  }
  function removeCursor() { styleEl?.remove(); styleEl = null; }

  // ── Save rule to storage ──────────────────────────────────────────────────
  function saveRule(selector, hostname) {
    chrome.storage.local.get(['customRules']).then(data => {
      const rules = data.customRules || {};
      if (!rules[hostname]) rules[hostname] = [];
      if (!rules[hostname].includes(selector)) {
        rules[hostname].push(selector);
      }
      chrome.storage.local.set({ customRules: rules });
    });
  }

  // ── Apply a selector immediately ─────────────────────────────────────────
  function applyRule(selector) {
    try {
      document.querySelectorAll(selector).forEach(el => {
        el.style.setProperty('display', 'none', 'important');
        el.dataset.csHidden = '1';
      });
    } catch (_) {}
  }

  // ── Event handlers ────────────────────────────────────────────────────────
  function onMouseMove(e) {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el || el === overlay || el === tooltip) return;
    hovered = el;
    positionOverlay(el);
  }

  function onClick(e) {
    e.preventDefault();
    e.stopPropagation();
    if (!hovered) return;

    const selector = buildSelector(hovered);
    const hostname = location.hostname.replace(/^www\./, '');

    // Hide immediately
    applyRule(selector);

    // Save permanently
    saveRule(selector, hostname);

    // Flash green confirmation
    if (overlay) {
      overlay.style.background = 'rgba(34,211,165,0.35)';
      setTimeout(() => { if (overlay) overlay.style.background = 'rgba(34,211,165,0.15)'; }, 300);
    }

    // Notify popup
    chrome.runtime.sendMessage({ type: 'RULE_ADDED', selector, hostname }).catch(() => {});

    stop();
  }

  function onKeyDown(e) {
    if (e.key === 'Escape') stop();
  }

  // ── Start / stop ──────────────────────────────────────────────────────────
  function start() {
    if (active) return;
    active = true;
    createOverlay();
    setCursor();
    document.addEventListener('mousemove', onMouseMove, true);
    document.addEventListener('click',     onClick,     true);
    document.addEventListener('keydown',   onKeyDown,   true);
  }

  function stop() {
    if (!active) return;
    active = false;
    removeOverlay();
    removeCursor();
    document.removeEventListener('mousemove', onMouseMove, true);
    document.removeEventListener('click',     onClick,     true);
    document.removeEventListener('keydown',   onKeyDown,   true);
    window.__csPicker = false;
    chrome.runtime.sendMessage({ type: 'PICKER_STOPPED' }).catch(() => {});
  }

  // ── Listen for activation message from popup ──────────────────────────────
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'START_PICKER') start();
    if (msg.type === 'STOP_PICKER')  stop();
  });

  // Auto-start if injected with start flag
  start();

})();
