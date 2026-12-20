// PatternX - Full-Tab Dashboard Controller (dashboard.js)
// Fast DOM & NLP dark pattern analytics, CCPA guideline reference, and history manager.

// Official CCPA Guidelines (2023) - 13 Recognised Dark Patterns Reference
const CCPA_RULES = [
  {
    id: 1,
    name: "False Urgency",
    description: "Falsely showing scarcity or time limits to force immediate purchases, such as artificial countdown timers or statements like 'only 2 items left' when stock is plentiful.",
    example: "A retail site showing a 10-minute timer for a discount that resets every time you refresh the page."
  },
  {
    id: 2,
    name: "Basket Sneaking",
    description: "Adding additional products or services (e.g., insurance, warranty, charity donations) to the shopping cart without the consumer's explicit consent.",
    example: "An airline pre-selecting travel insurance and adding Rs. 499 to your ticket cost automatically."
  },
  {
    id: 3,
    name: "Confirm Shaming",
    description: "Using emotional guilt-tripping language to discourage users from opting out of offers, newsletters, or additional charges.",
    example: "An exit dialog button saying 'No thanks, I prefer paying full retail prices' instead of a simple 'Close'."
  },
  {
    id: 4,
    name: "Forced Action",
    description: "Compelling a consumer to take an unrelated action (like signing up for promotional newsletters or downloading an app) to complete a primary transaction.",
    example: "Forcing a user to subscribe to a marketing list in order to download an invoice PDF or view a product price."
  },
  {
    id: 5,
    name: "Subscription Trap",
    description: "Making it extremely easy to sign up for a service or subscription, but intentionally complex, hidden, or delayed to cancel it.",
    example: "Allowing a user to subscribe online with 1 click, but requiring a phone call to support during specific business hours to cancel."
  },
  {
    id: 6,
    name: "Interface Interference",
    description: "Manipulating visual hierarchies (button contrast, font sizes, color groupings) to highlight the option favored by the platform while hiding or disabling the consumer's preferred option.",
    example: "A cookie consent banner where the 'Accept All' button is large, bright green, and the 'Reject All' button is styled like a tiny link inside paragraphs."
  },
  {
    id: 7,
    name: "Bait and Switch",
    description: "Advertising a specific product or service at an attractive price or quality, but delivering a different, lower-quality, or more expensive item once the user checks out.",
    example: "Showing a low-priced hotel room in search results, but automatically replacing it with a suite at checkout claiming 'standard rooms sold out'."
  },
  {
    id: 8,
    name: "Drip Pricing",
    description: "Concealing elements of the final price (taxes, transaction fees, platform charges) and only revealing them incrementally late in the checkout flow after commitment is built.",
    example: "A ticket booking platform showing Rs. 800 during selection, but adding service fees, platform charges, and convenience taxes at the final payment step, totaling Rs. 1,050."
  },
  {
    id: 9,
    name: "Disguised Advertisement",
    description: "Designing promotional ads or sponsored content to blend seamlessly with native articles, search results, or navigation links to trick users into clicking them.",
    example: "An online news page placing sponsored advertiser links styled exactly like normal news headings without visible 'Advertisement' markers."
  },
  {
    id: 10,
    name: "Nagging",
    description: "Repeatedly interrupting the user journey with persistent popups, cookie consent requests, or login overlays that disrupt actions.",
    example: "A website repeatedly opening a subscription modal on every new page load even after you click 'Dismiss'."
  },
  {
    id: 11,
    name: "Trick Questions",
    description: "Using confusing grammar, double negatives, or convoluted sentences in options to lead a consumer into selecting an option they did not intend.",
    example: "A marketing consent checkbox saying: 'Check this box if you do not want us to not send you promotional updates.'"
  },
  {
    id: 12,
    name: "SaaS Billing Trap",
    description: "Automatically converting a free trial into a paid subscription and charging the user's card without providing notice, consent, or easy cancel options prior to charging.",
    example: "A service requiring card details for a 7-day trial and charging Rs. 1,999 on day 8 without any email reminder or Cancel tab."
  },
  {
    id: 13,
    name: "Rogue Data Collection",
    description: "Tricking users into sharing more personal data (contacts, location, gallery) than necessary under false pretenses, or using pre-checked boxes to opt into data-sharing.",
    example: "A simple calculator app requesting location coordinates and contacts data to function, with pre-ticked consent boxes."
  }
];

document.addEventListener('DOMContentLoaded', () => {
  // Navigation elements
  const navItems = document.querySelectorAll('.nav-item');
  const views = document.querySelectorAll('.content-view');
  
  // Dashboard/Overview elements
  const statTotal = document.getElementById('stat-total-scanned');
  const statHigh = document.getElementById('stat-high-risk');
  const statClean = document.getElementById('stat-clean-sites');
  const chartHigh = document.getElementById('chart-high');
  const chartMedium = document.getElementById('chart-medium');
  const chartLow = document.getElementById('chart-low');
  const legendHighVal = document.getElementById('legend-high-val');
  const legendMediumVal = document.getElementById('legend-medium-val');
  const legendLowVal = document.getElementById('legend-low-val');
  const btnQuickScanNav = document.getElementById('btn-quick-scan-nav');
  const recentScansTbody = document.getElementById('recent-scans-tbody');

  // Scanner elements
  const scanUrlInput = document.getElementById('scan-url-input');
  const btnStartScan = document.getElementById('btn-start-scan');
  const scannerLoadingPanel = document.getElementById('scanner-loading-panel');
  const consoleLogs = document.getElementById('console-logs');
  const dashboardLiveTimer = document.getElementById('dashboard-live-timer');
  const evidenceReportPanel = document.getElementById('evidence-report-panel');
  const connectionErrorPanel = document.getElementById('connection-error-panel');
  
  // Report details elements
  const reportRiskBadge = document.getElementById('report-risk-badge');
  const reportSpeedBadge = document.getElementById('report-speed-badge');
  const reportPageTitle = document.getElementById('report-page-title');
  const reportPageUrl = document.getElementById('report-page-url');
  const reportScanTime = document.getElementById('report-scan-time');
  const reportRiskMessage = document.getElementById('report-risk-message');
  const gaugeScoreCircle = document.getElementById('gauge-score-circle');
  const gaugeScoreText = document.getElementById('gauge-score-text');
  const checklistGrid = document.getElementById('checklist-grid');
  const evidenceAccordionList = document.getElementById('evidence-accordion-list');

  // History & Guidelines elements
  const historyScansTbody = document.getElementById('history-scans-tbody');
  const btnClearHistory = document.getElementById('btn-clear-history');
  const guidelinesGridContainer = document.getElementById('guidelines-grid-container');

  // Backend Status & Quick Sample buttons
  const backendStatusPill = document.getElementById('backend-status-pill');
  const backendStatusText = document.getElementById('backend-status-text');
  const sampleBtns = document.querySelectorAll('.sample-btn');

  // State
  let globalHistory = [];
  let dashboardTimerInterval = null;
  let scanStartTime = 0;

  // --- Initialize App ---
  loadHistoryFromStorage();
  renderGuidelinesGrid();
  checkBackendHealth();

  // Sidebar navigation click
  navItems.forEach(item => {
    item.addEventListener('click', () => {
      const viewName = item.getAttribute('data-view');
      switchView(viewName);
    });
  });

  if (btnQuickScanNav) {
    btnQuickScanNav.addEventListener('click', () => {
      switchView('scan');
      setTimeout(() => scanUrlInput.focus(), 50);
    });
  }

  // Quick Sample Buttons click
  sampleBtns.forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const sampleUrl = btn.getAttribute('data-url');
      if (sampleUrl) {
        scanUrlInput.value = sampleUrl;
        executeUrlScan(sampleUrl);
      }
    });
  });

  // Start URL Scan
  btnStartScan.addEventListener('click', () => {
    const url = scanUrlInput.value.trim();
    if (!url) return;
    executeUrlScan(url);
  });

  // Handle Enter key on input URL
  scanUrlInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      const url = scanUrlInput.value.trim();
      if (!url) return;
      executeUrlScan(url);
    }
  });

  // Clear History Log
  btnClearHistory.addEventListener('click', () => {
    if (confirm("Are you sure you want to clear all scan history logs? This action cannot be undone.")) {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ scanHistory: [] }, () => {
          loadHistoryFromStorage();
        });
      } else {
        try { localStorage.removeItem('patternx_scanHistory'); } catch (e) {}
        loadHistoryFromStorage();
      }
    }
  });

  // Check for Deep Link parameters (e.g. ?url=...)
  checkForDeepLink();

  // --- Navigation & Views Logic ---
  function switchView(viewName) {
    navItems.forEach(item => {
      if (item.getAttribute('data-view') === viewName) {
        item.classList.add('active');
      } else {
        item.classList.remove('active');
      }
    });

    views.forEach(view => {
      if (view.id === `view-${viewName}`) {
        view.classList.remove('hidden');
      } else {
        view.classList.add('hidden');
      }
    });

    if (viewName === 'dashboard' || viewName === 'history') {
      loadHistoryFromStorage();
    }
  }

  function hasExtensionContext() {
    // NOTE: chrome.runtime can still exist as an object after the extension is
    // reloaded/updated in chrome://extensions while this page stays open — but
    // chrome.runtime.id throws "Extension context invalidated" in that state.
    // Checking sendMessage's typeof alone does NOT catch this; reading .id does.
    try {
      return typeof chrome !== 'undefined' &&
        !!chrome.runtime &&
        !!chrome.runtime.id &&
        typeof chrome.runtime.sendMessage === 'function';
    } catch (e) {
      return false;
    }
  }

  // ------------------------------------------------------------------
  // Scan back-ends
  //   A) Extension mode : the background worker opens the site in a real browser tab (real DOM).
  //   B) Server mode    : server.py scans the URL (headless-browser render if available, otherwise static HTML).
  // The same engine files (scoring.js / nlp.js / content.js) are used by the extension and the renderer,
  // so a site should give the same answer whichever way it is scanned.
  // ------------------------------------------------------------------
  const SERVER_BASE = (/^https?:$/.test(window.location.protocol) &&
    /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname)) ? '' : 'http://localhost:5000';
  let serverInfo = null;   // filled by checkBackendHealth()

  async function pingServer() {
    try {
      const res = await fetch(SERVER_BASE + '/api/health', { signal: AbortSignal.timeout(2500) });
      if (res.ok) return await res.json();
    } catch (e) { /* not running */ }
    return null;
  }

  async function checkBackendHealth() {
    if (!backendStatusPill) return;
    serverInfo = await pingServer();
    const ext = hasExtensionContext();
    let html;
    let offline = false;
    if (ext && serverInfo) {
      html = 'Extension scanner ready (real browser tab) + local server online';
    } else if (ext) {
      html = 'Extension scanner ready (real browser tab)';
    } else if (serverInfo) {
      html = serverInfo.renderer
        ? 'Server online - rendering pages in a real headless browser'
        : 'Server online - static HTML mode (install the optional renderer for JavaScript-heavy sites)';
    } else {
      offline = true;
      html = 'Server not running - start it with start_website.bat (Windows) or start_website.sh (Mac/Linux)';
    }
    backendStatusPill.className = 'server-status-pill' + (offline ? ' offline' : '');
    backendStatusPill.innerHTML = '<span class="pulse-dot' + (offline ? ' offline' : '') + '"></span><span></span>';
    backendStatusPill.lastChild.textContent = html;
    if (offline) setTimeout(checkBackendHealth, 5000);  // keep looking until the server is started
  }

  // --- Load Storage and Stats ---
  function loadHistoryFromStorage() {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get({ scanHistory: [] }, (data) => {
        globalHistory = data.scanHistory || [];
        renderStats(globalHistory);
        renderRecentTable(globalHistory);
        renderHistoryTable(globalHistory);
      });
    } else {
      try {
        globalHistory = JSON.parse(localStorage.getItem('patternx_scanHistory') || '[]');
      } catch (e) {
        globalHistory = [];
      }
      renderStats(globalHistory);
      renderRecentTable(globalHistory);
      renderHistoryTable(globalHistory);
    }
  }

  function renderStats(history) {
    const total = history.length;
    const high = history.filter(item => item.riskLevel === 'High').length;
    const medium = history.filter(item => item.riskLevel === 'Medium').length;
    const low = history.filter(item => item.riskLevel === 'Low').length;

    statTotal.textContent = total;
    statHigh.textContent = high;
    statClean.textContent = low;

    if (total > 0) {
      const highPct = Math.round((high / total) * 100);
      const mediumPct = Math.round((medium / total) * 100);
      const lowPct = Math.max(0, 100 - highPct - mediumPct);

      chartHigh.style.width = `${highPct}%`;
      chartMedium.style.width = `${mediumPct}%`;
      chartLow.style.width = `${lowPct}%`;

      legendHighVal.textContent = `${highPct}%`;
      legendMediumVal.textContent = `${mediumPct}%`;
      legendLowVal.textContent = `${lowPct}%`;
    } else {
      chartHigh.style.width = `0%`;
      chartMedium.style.width = `0%`;
      chartLow.style.width = `0%`;
      legendHighVal.textContent = `0%`;
      legendMediumVal.textContent = `0%`;
      legendLowVal.textContent = `0%`;
    }
  }

  function renderRecentTable(history) {
    const recents = history.slice(0, 5);
    recentScansTbody.innerHTML = '';
    
    if (recents.length === 0) {
      recentScansTbody.innerHTML = `
        <tr>
          <td colspan="6" style="text-align: center; color: var(--text-muted); padding: 16px;">No scan history found. Submit your first URL to begin.</td>
        </tr>
      `;
      return;
    }

    recents.forEach(item => {
      const tr = document.createElement('tr');
      
      const urlCell = document.createElement('td');
      urlCell.innerHTML = `
        <span class="table-title">${escapeHtml(item.title || 'Untitled Page')}</span>
        <span class="table-url">${escapeHtml(item.url)}</span>
      `;
      tr.appendChild(urlCell);

      const riskCell = document.createElement('td');
      riskCell.innerHTML = `<span class="risk-badge ${(item.riskLevel || 'low').toLowerCase()}">${item.riskLevel || 'Low'}</span>`;
      tr.appendChild(riskCell);

      const scoreCell = document.createElement('td');
      scoreCell.textContent = `${item.riskScore || 0} / 13`;
      scoreCell.style.fontWeight = '600';
      tr.appendChild(scoreCell);

      const speedCell = document.createElement('td');
      speedCell.innerHTML = `<span class="speed-badge">⚡ ${item.scanDurationSec ? item.scanDurationSec + 's' : '0.4s'}</span>`;
      tr.appendChild(speedCell);

      const dateCell = document.createElement('td');
      dateCell.textContent = formatDate(item.scanDate);
      tr.appendChild(dateCell);

      const actionCell = document.createElement('td');
      const btnView = document.createElement('button');
      btnView.className = 'secondary-btn';
      btnView.textContent = 'View Report';
      btnView.style.padding = '4px 10px';
      btnView.addEventListener('click', () => {
        loadScannedReportIntoUI(item);
        switchView('scan');
      });
      actionCell.appendChild(btnView);
      tr.appendChild(actionCell);

      recentScansTbody.appendChild(tr);
    });
  }

  function renderHistoryTable(history) {
    historyScansTbody.innerHTML = '';
    
    if (history.length === 0) {
      historyScansTbody.innerHTML = `
        <tr>
          <td colspan="6" style="text-align: center; color: var(--text-muted); padding: 30px;">No scan history reports logged.</td>
        </tr>
      `;
      return;
    }

    history.forEach(item => {
      const tr = document.createElement('tr');
      
      const urlCell = document.createElement('td');
      urlCell.innerHTML = `
        <span class="table-title">${escapeHtml(item.title || 'Untitled Page')}</span>
        <span class="table-url">${escapeHtml(item.url)}</span>
      `;
      tr.appendChild(urlCell);

      const riskCell = document.createElement('td');
      riskCell.innerHTML = `<span class="risk-badge ${(item.riskLevel || 'low').toLowerCase()}">${item.riskLevel || 'Low'}</span>`;
      tr.appendChild(riskCell);

      const scoreCell = document.createElement('td');
      scoreCell.textContent = `${item.riskScore || 0} of 13 patterns`;
      scoreCell.style.fontWeight = '600';
      tr.appendChild(scoreCell);

      const speedCell = document.createElement('td');
      speedCell.innerHTML = `<span class="speed-badge">⚡ ${item.scanDurationSec ? item.scanDurationSec + 's' : '0.4s'}</span>`;
      tr.appendChild(speedCell);

      const dateCell = document.createElement('td');
      dateCell.textContent = formatDate(item.scanDate);
      tr.appendChild(dateCell);

      const actionCell = document.createElement('td');
      actionCell.style.display = 'flex';
      actionCell.style.gap = '8px';
      
      const btnView = document.createElement('button');
      btnView.className = 'secondary-btn';
      btnView.textContent = 'Report';
      btnView.style.padding = '4px 8px';
      btnView.addEventListener('click', () => {
        loadScannedReportIntoUI(item);
        switchView('scan');
      });

      const btnDelete = document.createElement('button');
      btnDelete.className = 'secondary-btn';
      btnDelete.innerHTML = '<span style="color: var(--accent-red)">Delete</span>';
      btnDelete.style.padding = '4px 8px';
      btnDelete.addEventListener('click', () => {
        deleteScanFromHistory(item.url);
      });

      actionCell.appendChild(btnView);
      actionCell.appendChild(btnDelete);
      tr.appendChild(actionCell);

      historyScansTbody.appendChild(tr);
    });
  }

  function deleteScanFromHistory(url) {
    if (confirm("Remove this scan report from logs?")) {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.get({ scanHistory: [] }, (data) => {
          let history = data.scanHistory || [];
          history = history.filter(item => item.url !== url);
          chrome.storage.local.set({ scanHistory: history }, () => {
            loadHistoryFromStorage();
          });
        });
      } else {
        try {
          let history = JSON.parse(localStorage.getItem('patternx_scanHistory') || '[]');
          history = history.filter(item => item.url !== url);
          localStorage.setItem('patternx_scanHistory', JSON.stringify(history));
        } catch (e) {}
        loadHistoryFromStorage();
      }
    }
  }

  // --- CCPA Guidelines Display ---
  function renderGuidelinesGrid() {
    guidelinesGridContainer.innerHTML = '';
    CCPA_RULES.forEach(rule => {
      const card = document.createElement('article');
      card.className = 'guideline-card';
      
      card.innerHTML = `
        <div class="guideline-badge">RULE ${String(rule.id).padStart(2, '0')}</div>
        <h3>${rule.name}</h3>
        <p>${rule.description}</p>
        <div class="guideline-example">
          <h5>Standard Example</h5>
          <p>"${rule.example}"</p>
        </div>
      `;
      guidelinesGridContainer.appendChild(card);
    });
  }

  // --- Real-time Scanner Execution (no mock data anywhere) ---
  function extensionScan(url) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ action: 'scan_custom_url', url }, (resp) => {
        const le = chrome.runtime.lastError;
        if (le) return reject(new Error(le.message));
        if (!resp) return reject(new Error('No response from the extension background scanner.'));
        if (resp.error) return reject(new Error(resp.error));
        resolve(resp);
      });
    });
  }

  async function serverScan(url) {
    const res = await fetch(SERVER_BASE + '/api/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
      signal: AbortSignal.timeout(90000)
    });
    let data = null;
    try { data = await res.json(); } catch (e) { /* non-JSON */ }
    if (!res.ok || !data || data.error) {
      throw new Error((data && data.error) || ('Server returned HTTP ' + res.status));
    }
    return data;
  }

  function showScanError(title, message, hints) {
    let box = document.getElementById('scan-error-panel');
    if (!box) {
      box = document.createElement('div');
      box.id = 'scan-error-panel';
      box.className = 'scan-error';
      scannerLoadingPanel.parentNode.insertBefore(box, scannerLoadingPanel);
    }
    box.classList.remove('hidden');
    box.innerHTML = '';
    const h = document.createElement('h3'); h.textContent = title; box.appendChild(h);
    const p = document.createElement('p'); p.textContent = message; box.appendChild(p);
    if (hints && hints.length) {
      const ul = document.createElement('ul');
      hints.forEach(t => { const li = document.createElement('li'); li.textContent = t; ul.appendChild(li); });
      box.appendChild(ul);
    }
  }

  function hideScanError() {
    const box = document.getElementById('scan-error-panel');
    if (box) box.classList.add('hidden');
  }

  function stopTimer() {
    if (dashboardTimerInterval) { clearInterval(dashboardTimerInterval); dashboardTimerInterval = null; }
  }

  async function executeUrlScan(rawUrl) {
    let url = (rawUrl || '').trim();
    if (!url) return;

    hideScanError();
    evidenceReportPanel.classList.add('hidden');
    scannerLoadingPanel.classList.remove('hidden');
    consoleLogs.innerHTML = '';
    btnStartScan.disabled = true;

    scanStartTime = performance.now();
    dashboardLiveTimer.textContent = '0.0s';
    stopTimer();
    dashboardTimerInterval = setInterval(() => {
      dashboardLiveTimer.textContent = `${((performance.now() - scanStartTime) / 1000).toFixed(1)}s`;
    }, 100);

    addConsoleLog(`[INIT] Scanning ${url}`, 'info');
    const problems = [];
    const ext = hasExtensionContext();

    // Bundled 13-pattern test page
    // (Chrome does not let an extension inject into its own pages, so the testbed is opened from the local server.)
    if (url === 'test_scenarios.html' && ext) {
      if (!serverInfo) serverInfo = await pingServer();
      if (!serverInfo) {
        stopTimer();
        btnStartScan.disabled = false;
        scannerLoadingPanel.classList.add('hidden');
        showScanError('Testbed needs the local server',
          'The 13-pattern testbed page is served by the PatternX server.',
          ['Start it with start_website.bat (Windows) or start_website.sh (Mac/Linux), then click the button again.']);
        return;
      }
      url = 'http://localhost:' + (serverInfo.port || 5000) + '/test_scenarios.html';
    }

    // ---- A) extension: real browser tab
    if (ext) {
      addConsoleLog('[EXT] Opening the site in a background browser tab and waiting for it to load (slow sites can take 10-20 s)...', 'info');
      const waitLog = setInterval(() => {
        addConsoleLog(`[WAIT] Still working... ${((performance.now() - scanStartTime) / 1000).toFixed(0)}s`, 'info');
      }, 4000);
      try {
        const report = await extensionScan(url);
        clearInterval(waitLog);
        addConsoleLog(`[OK] Real DOM scanned in ${report.scanDurationSec}s - ${report.riskScore}/13 patterns, risk ${report.riskLevel}.`, 'success');
        (report.notes || []).forEach(n => addConsoleLog('[NOTE] ' + n, 'warn'));
        return finishScan(report);
      } catch (e) {
        clearInterval(waitLog);
        problems.push('Extension scan: ' + e.message);
        addConsoleLog('[WARN] Extension scan failed: ' + e.message, 'warn');
      }
    }

    // ---- B) local server
    if (!serverInfo) serverInfo = await pingServer();
    if (serverInfo) {
      addConsoleLog(`[SERVER] Asking the local PatternX server (${serverInfo.renderer ? 'headless browser' : 'static HTML'} mode)...`, 'info');
      try {
        const report = await serverScan(url);
        addConsoleLog(`[OK] Scanned in ${report.scanDurationSec}s - ${report.riskScore}/13 patterns, risk ${report.riskLevel}.`, 'success');
        (report.notes || []).forEach(n => addConsoleLog('[NOTE] ' + n, 'warn'));
        return finishScan(report);
      } catch (e) {
        problems.push('Server scan: ' + e.message);
        addConsoleLog('[WARN] Server scan failed: ' + e.message, 'warn');
      }
    } else if (!ext) {
      problems.push('The local PatternX server is not running.');
    }

    // ---- nothing worked
    stopTimer();
    btnStartScan.disabled = false;
    scannerLoadingPanel.classList.add('hidden');
    const hints = [];
    if (!ext && !serverInfo) {
      hints.push('Start the server: double-click start_website.bat (Windows) or run ./start_website.sh (Mac/Linux), then reload this page.');
    }
    hints.push('Check that the URL is correct and the site opens normally in your browser.');
    hints.push('Some sites block automated visits. The extension\'s "Current Page" scan (open the site, click the PatternX icon) always works because it uses your own page.');
    showScanError('Could not scan this website', problems.join('  |  ') || 'Unknown error.', hints);
  }

  function finishScan(report) {
    stopTimer();
    btnStartScan.disabled = false;
    setTimeout(() => {
      scannerLoadingPanel.classList.add('hidden');
      loadScannedReportIntoUI(report);
      saveScanToHistory(report);
    }, 300);
  }

  function addConsoleLog(msg, type = "info") {
    const p = document.createElement('p');
    p.className = `console-line ${type}`;
    p.textContent = `[${new Date().toLocaleTimeString()}] ${msg}`;
    consoleLogs.appendChild(p);
    consoleLogs.scrollTop = consoleLogs.scrollHeight;
  }

  // --- Render Evidence Report UI ---
  function loadScannedReportIntoUI(report) {
    evidenceReportPanel.classList.remove('hidden');
    
    let niceTitle = report.title || "";
    if (!niceTitle || /^https?:\/\//i.test(niceTitle)) {
      try { const u = new URL(report.url); niceTitle = u.hostname.replace(/^www\./, '') + (u.pathname.length > 1 ? u.pathname : ''); } catch (e) { niceTitle = "Scanned Webpage Document"; }
    }
    reportPageTitle.textContent = niceTitle;
    reportPageTitle.title = report.title || report.url;
    reportPageUrl.textContent = report.url;
    reportPageUrl.href = report.url;
    reportScanTime.textContent = `Scanned on ${formatDate(report.scanDate)} at ${new Date(report.scanDate).toLocaleTimeString()}`;
    reportRiskMessage.textContent = report.riskMessage || '';
    let engineNote = document.getElementById('report-engine-note');
    if (!engineNote) {
      engineNote = document.createElement('p');
      engineNote.id = 'report-engine-note';
      engineNote.className = 'report-engine-note';
      reportRiskMessage.insertAdjacentElement('afterend', engineNote);
    }
    const bits = [];
    if (report.engine) bits.push('Engine: ' + report.engine);
    if (typeof report.compositeScore === 'number') bits.push('Composite score: ' + report.compositeScore + '/100');
    if (report.partial) bits.push('Partial scan (page was still loading)');
    (report.notes || []).forEach(n => bits.push(n));
    engineNote.textContent = bits.join('  \u2022  ');

    // Speed badge
    const speed = report.scanDurationSec ? `${report.scanDurationSec}s` : '0.4s';
    reportSpeedBadge.textContent = `⚡ ${speed}`;

    // Risk badge styling
    const level = (report.riskLevel || 'Low').toLowerCase();
    reportRiskBadge.className = `risk-badge ${level}`;
    reportRiskBadge.textContent = (report.riskLevel || 'Low') + " Risk";

    // Circular gauge animation
    const parentRing = document.querySelector('.gauge-ring');
    parentRing.className = `gauge-ring ${level === 'high' ? 'high-risk-gauge' : (level === 'medium' ? 'med-risk-gauge' : 'low-risk-gauge')}`;
    
    const percentage = Math.round(((report.riskScore || 0) / 13) * 100);
    gaugeScoreCircle.setAttribute('stroke-dasharray', `${percentage}, 100`);
    gaugeScoreText.textContent = `${report.riskScore || 0}/13`;

    // 13 CCPA checklist indicators
    checklistGrid.innerHTML = '';
    (report.results || []).forEach(ruleResult => {
      const card = document.createElement('div');
      card.className = 'checklist-card';
      
      const statusIconClass = ruleResult.detected ? 'dirty' : 'clean';
      const statusIconSvg = ruleResult.detected 
        ? `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5"><polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2"></polygon><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>`
        : `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"></polyline></svg>`;

      card.innerHTML = `
        <div class="status-icon ${statusIconClass}">
          ${statusIconSvg}
        </div>
        <div class="status-info">
          <h4>${escapeHtml(ruleResult.name)}</h4>
          <span class="${statusIconClass}">${ruleResult.detected ? 'Violations Found' : 'Compliant / Clean'}</span>
        </div>
      `;
      checklistGrid.appendChild(card);
    });

    // Detailed Accordion evidence logs
    evidenceAccordionList.innerHTML = '';
    const detectedPatterns = (report.results || []).filter(r => r.detected);
    
    if (detectedPatterns.length === 0) {
      evidenceAccordionList.innerHTML = `
        <div class="desc-box" style="border-left-color: var(--accent-green)">
          <h4 style="color: var(--accent-green); margin-bottom: 4px;">✓ Clean Compliance Audit</h4>
          <p>No visual or text-based dark patterns were detected on this webpage DOM tree structure. The layout adheres to CCPA consumer protection directives.</p>
        </div>
      `;
      return;
    }

    detectedPatterns.forEach((p, idx) => {
      const accordion = document.createElement('div');
      accordion.className = `accordion-item severity-${(p.severity || 'medium').toLowerCase()}`;
      
      const chevronSvg = `<svg class="chevron-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>`;
      
      let elementsHtml = '';
      if (p.evidenceElements && p.evidenceElements.length > 0) {
        elementsHtml = `
          <div style="margin-top: 10px;">
            <span style="font-size: 11px; font-weight:600; color: var(--text-muted); text-transform: uppercase;">Affected HTML Selectors:</span>
            <div style="display:flex; flex-direction:column; gap:4px; margin-top: 4px;">
              ${p.evidenceElements.map(el => `<code class="evidence-el">${escapeHtml(el)}</code>`).join('')}
            </div>
          </div>
        `;
      }

      accordion.innerHTML = `
        <div class="accordion-header">
          <div class="accordion-title-area">
            <span class="risk-badge ${(p.severity || 'medium').toLowerCase()}" style="font-size: 9px; padding:2px 6px;">${p.severity || 'Medium'}</span>
            <h3>Rule ${p.id}: ${escapeHtml(p.name)}</h3>
          </div>
          ${chevronSvg}
        </div>
        <div class="accordion-content">
          <div class="accordion-inner">
            <div class="desc-box">
              <h4>Regulation Description:</h4>
              <p>${escapeHtml(p.description)}</p>
            </div>
            <div class="evidence-items-list">
              <h4>Harvested Evidence Logs:</h4>
              <ul class="evidence-ul">
                ${(p.proof || []).map(proofStr => `
                  <li class="evidence-li">
                    <span>${escapeHtml(proofStr)}</span>
                  </li>
                `).join('')}
              </ul>
              ${elementsHtml}
            </div>
          </div>
        </div>
      `;

      accordion.querySelector('.accordion-header').addEventListener('click', () => {
        accordion.classList.toggle('open');
      });

      evidenceAccordionList.appendChild(accordion);
      
      if (idx === 0) {
        accordion.classList.add('open');
      }
    });
  }

  // --- Helpers ---
  function saveScanToHistory(report) {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get({ scanHistory: [] }, (data) => {
        let history = data.scanHistory || [];
        history = history.filter(item => item.url !== report.url);
        history.unshift(report);
        if (history.length > 30) history.pop();
        
        chrome.storage.local.set({ scanHistory: history }, () => {
          loadHistoryFromStorage();
        });
      });
    } else {
      try {
        let history = JSON.parse(localStorage.getItem('patternx_scanHistory') || '[]');
        history = history.filter(item => item.url !== report.url);
        history.unshift(report);
        if (history.length > 30) history.pop();
        localStorage.setItem('patternx_scanHistory', JSON.stringify(history));
      } catch (e) {}
      loadHistoryFromStorage();
    }
  }

  function checkForDeepLink() {
    const params = new URLSearchParams(window.location.search);
    const targetUrl = params.get('url');
    // Ensure not empty or string "undefined" / "null"
    if (targetUrl && targetUrl !== 'undefined' && targetUrl !== 'null' && targetUrl.trim().length > 3) {
      switchView('scan');
      scanUrlInput.value = targetUrl;
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.get({ scanHistory: [] }, (data) => {
          const history = data.scanHistory || [];
          const existingReport = history.find(item => item.url === targetUrl);
          if (existingReport) {
            loadScannedReportIntoUI(existingReport);
          } else {
            executeUrlScan(targetUrl);
          }
        });
      } else {
        try {
          const history = JSON.parse(localStorage.getItem('patternx_scanHistory') || '[]');
          const existingReport = history.find(item => item.url === targetUrl);
          if (existingReport) {
            loadScannedReportIntoUI(existingReport);
            return;
          }
        } catch (e) {}
        executeUrlScan(targetUrl);
      }
    }
  }

  function formatDate(isoString) {
    if (!isoString) return "N/A";
    const date = new Date(isoString);
    return date.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }
});
