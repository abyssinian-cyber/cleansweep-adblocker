// CleanSweep popup script

let settings = {};
let currentDomain = '';

async function getCurrentDomain() {
  return new Promise(resolve => {
    chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
      if (tabs[0]?.url) {
        try {
          const url = new URL(tabs[0].url);
          resolve(url.hostname.replace('www.', ''));
        } catch { resolve(''); }
      } else { resolve(''); }
    });
  });
}

function fmt(n) {
  if (n >= 1000000) return (n / 1000000).toFixed(1) + 'M';
  if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
  return String(n);
}

function renderWhitelist() {
  const list = document.getElementById('whitelistList');
  const wl = settings.whitelist || [];
  if (wl.length === 0) {
    list.innerHTML = '<div class="wl-empty">No sites whitelisted</div>';
    return;
  }
  list.innerHTML = wl.map(domain => `
    <div class="wl-item">
      <span class="wl-domain">${domain}</span>
      <button class="wl-remove" data-domain="${domain}" title="Remove">
        <svg viewBox="0 0 12 12" fill="none">
          <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
        </svg>
      </button>
    </div>
  `).join('');

  list.querySelectorAll('.wl-remove').forEach(btn => {
    btn.addEventListener('click', () => {
      const domain = btn.dataset.domain;
      settings.whitelist = settings.whitelist.filter(d => d !== domain);
      saveSettings();
    });
  });
}

function updateSiteBar() {
  const wl = settings.whitelist || [];
  const isWhitelisted = wl.includes(currentDomain);
  const badge = document.getElementById('siteBadge');
  const btn = document.getElementById('whitelistBtn');

  if (isWhitelisted) {
    badge.textContent = 'Allowed';
    badge.className = 'site-badge whitelisted';
    btn.textContent = 'Remove';
    btn.className = 'whitelist-btn remove';
  } else {
    badge.textContent = settings.enabled !== false ? 'Protected' : 'Off';
    badge.className = 'site-badge active';
    btn.textContent = 'Allow site';
    btn.className = 'whitelist-btn';
  }
}

function render() {
  // Stats
  document.getElementById('sessionAds').textContent = fmt(settings.sessionAdsBlocked || 0);
  document.getElementById('sessionTrackers').textContent = fmt(settings.sessionTrackersBlocked || 0);
  document.getElementById('totalAds').textContent = fmt(settings.totalAdsBlocked || 0);
  document.getElementById('totalTrackers').textContent = fmt(settings.totalTrackersBlocked || 0);
  document.getElementById('siteDomain').textContent = currentDomain || 'unknown site';

  // Power button
  const on = settings.enabled !== false;
  document.getElementById('powerBtn').className = 'power-btn' + (on ? ' on' : '');

  // Toggles
  document.getElementById('toggleAds').checked = on;
  document.getElementById('toggleTrackers').checked = settings.blockTrackers !== false;
  document.getElementById('toggleCosmetic').checked = settings.cosmetic !== false;

  updateSiteBar();
  renderWhitelist();
}

async function saveSettings() {
  await chrome.runtime.sendMessage({ type: 'UPDATE_SETTINGS', settings });
  // Notify content scripts in active tab
  chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
    if (tabs[0]?.id) {
      chrome.tabs.sendMessage(tabs[0].id, { type: 'SETTINGS_CHANGED', settings }).catch(() => {});
    }
  });
  render();
}

async function init() {
  currentDomain = await getCurrentDomain();
  settings = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
  render();

  // Power toggle
  document.getElementById('powerBtn').addEventListener('click', () => {
    settings.enabled = settings.enabled === false ? true : false;
    saveSettings();
  });

  // Toggle switches
  document.getElementById('toggleAds').addEventListener('change', e => {
    settings.enabled = e.target.checked;
    saveSettings();
  });

  document.getElementById('toggleTrackers').addEventListener('change', e => {
    settings.blockTrackers = e.target.checked;
    saveSettings();
  });

  document.getElementById('toggleCosmetic').addEventListener('change', e => {
    settings.cosmetic = e.target.checked;
    saveSettings();
  });

  // Whitelist current site
  document.getElementById('whitelistBtn').addEventListener('click', () => {
    if (!currentDomain) return;
    const wl = settings.whitelist || [];
    if (wl.includes(currentDomain)) {
      settings.whitelist = wl.filter(d => d !== currentDomain);
    } else {
      settings.whitelist = [...wl, currentDomain];
    }
    saveSettings();
  });

  // Reset session
  document.getElementById('resetBtn').addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'RESET_SESSION' });
    settings.sessionAdsBlocked = 0;
    settings.sessionTrackersBlocked = 0;
    render();
  });

  // Tabs
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById('panel-' + tab.dataset.panel).classList.add('active');
    });
  });

  // Live update stats every 2s while popup is open
  setInterval(async () => {
    const fresh = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
    settings.sessionAdsBlocked = fresh.sessionAdsBlocked;
    settings.sessionTrackersBlocked = fresh.sessionTrackersBlocked;
    settings.totalAdsBlocked = fresh.totalAdsBlocked;
    settings.totalTrackersBlocked = fresh.totalTrackersBlocked;
    document.getElementById('sessionAds').textContent = fmt(settings.sessionAdsBlocked || 0);
    document.getElementById('sessionTrackers').textContent = fmt(settings.sessionTrackersBlocked || 0);
    document.getElementById('totalAds').textContent = fmt(settings.totalAdsBlocked || 0);
    document.getElementById('totalTrackers').textContent = fmt(settings.totalTrackersBlocked || 0);
  }, 2000);
}

init();

// ── Element Picker ────────────────────────────────────────────────────────────
let pickerActive = false;

async function injectPicker(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files:  ['picker.js']
  });
}

document.getElementById('pickerBtn').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;

  if (!pickerActive) {
    pickerActive = true;
    document.getElementById('pickerBtn').classList.add('active');
    document.getElementById('pickerBtn').textContent = '✕  Cancel picker (Esc)';
    await injectPicker(tab.id);
    window.close(); // close popup so user can click the page
  } else {
    pickerActive = false;
    document.getElementById('pickerBtn').classList.remove('active');
    document.getElementById('pickerBtn').innerHTML = `
      <svg viewBox="0 0 13 13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
        <circle cx="6.5" cy="6.5" r="2"/>
        <line x1="6.5" y1="1" x2="6.5" y2="3.5"/>
        <line x1="6.5" y1="9.5" x2="6.5" y2="12"/>
        <line x1="1" y1="6.5" x2="3.5" y2="6.5"/>
        <line x1="9.5" y1="6.5" x2="12" y2="6.5"/>
      </svg>
      Pick element to block`;
    chrome.tabs.sendMessage(tab.id, { type: 'STOP_PICKER' }).catch(() => {});
  }
});

// Listen for picker stopped (Esc key or after pick)
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'PICKER_STOPPED') {
    pickerActive = false;
  }
});

// ── Custom rules panel ────────────────────────────────────────────────────────
async function renderRules() {
  const data = await chrome.storage.local.get(['customRules']);
  const rules = data.customRules || {};
  const list = document.getElementById('rulesList');

  const entries = Object.entries(rules).flatMap(([domain, selectors]) =>
    selectors.map(sel => ({ domain, sel }))
  );

  if (entries.length === 0) {
    list.innerHTML = '<div class="wl-empty">No custom rules yet — use the picker</div>';
    return;
  }

  list.innerHTML = entries.map(({ domain, sel }, i) => `
    <div class="rule-item">
      <div class="rule-meta">
        <span class="rule-domain">${domain}</span>
        <span class="rule-sel" title="${sel}">${sel}</span>
      </div>
      <button class="rule-del" data-domain="${domain}" data-sel="${encodeURIComponent(sel)}" title="Delete rule">
        <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
          <line x1="2" y1="2" x2="10" y2="10"/><line x1="10" y1="2" x2="2" y2="10"/>
        </svg>
      </button>
    </div>
  `).join('');

  list.querySelectorAll('.rule-del').forEach(btn => {
    btn.addEventListener('click', async () => {
      const domain = btn.dataset.domain;
      const sel    = decodeURIComponent(btn.dataset.sel);
      const data   = await chrome.storage.local.get(['customRules']);
      const rules  = data.customRules || {};
      if (rules[domain]) {
        rules[domain] = rules[domain].filter(s => s !== sel);
        if (rules[domain].length === 0) delete rules[domain];
      }
      await chrome.storage.local.set({ customRules: rules });
      renderRules();
    });
  });
}

// Render rules when My Rules tab is clicked
document.querySelectorAll('.tab').forEach(tab => {
  tab.addEventListener('click', () => {
    if (tab.dataset.panel === 'rules') renderRules();
  });
});
