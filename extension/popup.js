// PatternX - Popup Controller (popup.js)
// Coordinates active tab scanning and remote URL scanning with real-time timers and instant rendering.

document.addEventListener('DOMContentLoaded', () => {
  // Navigation & mode elements
  const tabActivePage = document.getElementById('tab-active-page');
  const tabPasteUrl = document.getElementById('tab-paste-url');
  const modeActiveTab = document.getElementById('mode-active-tab');
  const modePasteUrl = document.getElementById('mode-paste-url');

  const activeUrlEl = document.getElementById('active-url');
  const popupUrlInput = document.getElementById('popup-url-input');
  const btnScanActive = document.getElementById('btn-scan-active');
  const btnScanPasted = document.getElementById('btn-scan-pasted');
  const btnDashboard = document.getElementById('btn-dashboard');
  const btnViewReport = document.getElementById('btn-view-report');

  // Loading & stopwatch elements
  const scanLoading = document.getElementById('scan-loading');
  const loadingStatusText = document.getElementById('loading-status-text');
  const liveTimer = document.getElementById('live-timer');

  // Result elements
  const resultCard = document.getElementById('result-card');
  const riskBadge = document.getElementById('risk-badge');
  const scanSpeedBadge = document.getElementById('scan-speed-badge');
  const patternCount = document.getElementById('pattern-count');
  const riskMsg = document.getElementById('risk-msg');
  const evidenceSummaryCount = document.getElementById('evidence-summary-count');
  const detectedList = document.getElementById('detected-list');

  // Error elements
  const errorCard = document.getElementById('error-card');
  const errorTitle = document.getElementById('error-title');
  const errorMsg = document.getElementById('error-msg');

  let currentTab = null;
  let lastScanReport = null;
  let stopwatchInterval = null;
  let scanStartTime = 0;

  // 1. Initialize Active Tab Info
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs && tabs.length > 0) {
      currentTab = tabs[0];
      const url = currentTab.url || '';

      if (url.startsWith('chrome://') || url.startsWith('chrome-extension://') || url.startsWith('edge://') || url.startsWith('about:')) {
        activeUrlEl.textContent = 'Browser System Page (Not Scannable)';
        btnScanActive.disabled = true;
        btnScanActive.style.opacity = '0.5';
      } else {
        activeUrlEl.textContent = url;
        popupUrlInput.value = url; // Pre-fill in paste tab as convenience
      }
    } else {
      activeUrlEl.textContent = 'No active page found.';
      btnScanActive.disabled = true;
    }
  });

  // 2. Mode Switching Tabs
  tabActivePage.addEventListener('click', () => {
    tabActivePage.classList.add('active');
    tabPasteUrl.classList.remove('active');
    modeActiveTab.classList.remove('hidden');
    modePasteUrl.classList.add('hidden');
    clearError();
  });

  tabPasteUrl.addEventListener('click', () => {
    tabPasteUrl.classList.add('active');
    tabActivePage.classList.remove('active');
    modePasteUrl.classList.remove('hidden');
    modeActiveTab.classList.add('hidden');
    clearError();
    setTimeout(() => popupUrlInput.focus(), 50);
  });

  // 3. Scan Active Tab
  btnScanActive.addEventListener('click', () => {
    if (!currentTab || !currentTab.id) return;
    executeCurrentTabScan();
  });

  // 4. Scan Pasted URL
  btnScanPasted.addEventListener('click', () => {
    const url = popupUrlInput.value.trim();
    if (!url) {
      showError('Empty URL', 'Please paste a website URL to scan.');
      return;
    }
    executePastedUrlScan(url);
  });

  popupUrlInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      const url = popupUrlInput.value.trim();
      if (url) executePastedUrlScan(url);
    }
  });

  // 5. Full-Tab Dashboard Navigation
  btnDashboard.addEventListener('click', () => {
    chrome.tabs.create({ url: 'dashboard.html' });
  });

  btnViewReport.addEventListener('click', () => {
    if (lastScanReport && lastScanReport.url) {
      chrome.tabs.create({ url: 'dashboard.html?url=' + encodeURIComponent(lastScanReport.url) });
    } else {
      chrome.tabs.create({ url: 'dashboard.html' });
    }
  });

  // =========================================================================
  // SCAN EXECUTION LOGIC
  // =========================================================================

  function startStopwatch(statusText) {
    clearError();
    resultCard.classList.add('hidden');
    scanLoading.classList.remove('hidden');
    btnScanActive.disabled = true;
    btnScanPasted.disabled = true;

    loadingStatusText.textContent = statusText || 'Scanning website for dark patterns...';
    scanStartTime = performance.now();
    liveTimer.textContent = '0.0s';

    if (stopwatchInterval) clearInterval(stopwatchInterval);
    stopwatchInterval = setInterval(() => {
      const elapsed = ((performance.now() - scanStartTime) / 1000).toFixed(1);
      liveTimer.textContent = `${elapsed}s`;
    }, 100);
  }

  function stopStopwatch() {
    if (stopwatchInterval) {
      clearInterval(stopwatchInterval);
      stopwatchInterval = null;
    }
    scanLoading.classList.add('hidden');
    btnScanActive.disabled = false;
    btnScanPasted.disabled = false;
  }

  function executeCurrentTabScan() {
    startStopwatch('Injecting PatternX DOM & NLP heuristics...');

    chrome.scripting.executeScript({
      target: { tabId: currentTab.id },
      files: ['scoring.js', 'nlp.js', 'content.js']
    })
    .then(() => {
      chrome.tabs.sendMessage(currentTab.id, { action: 'scan_page' }, (report) => {
        stopStopwatch();

        if (chrome.runtime.lastError) {
          showError('Scan Failed', chrome.runtime.lastError.message);
          return;
        }
        if (!report) {
          showError('Empty Response', 'The page did not return any scan output.');
          return;
        }
        if (report.error) {
          showError('Scanner Error', report.error);
          return;
        }

        lastScanReport = report;
        renderResults(report);
        saveScanToHistory(report);
      });
    })
    .catch(err => {
      stopStopwatch();
      showError('Injection Denied', err.message || 'Cannot scan protected browser tab.');
    });
  }

  function executePastedUrlScan(url) {
    // If the pasted URL matches the active tab, perform direct instant scan!
    if (currentTab && currentTab.url && normalizeUrl(currentTab.url) === normalizeUrl(url)) {
      executeCurrentTabScan();
      return;
    }

    startStopwatch('Running sandboxed background tab scanner...');

    chrome.runtime.sendMessage({ action: 'scan_custom_url', url: url }, (response) => {
      stopStopwatch();

      if (chrome.runtime.lastError) {
        showError('Service Worker Error', chrome.runtime.lastError.message);
        return;
      }
      if (!response) {
        showError('Scan Timed Out', 'No response received from scanner service worker.');
        return;
      }
      if (response.error) {
        showError('Target Blocked', response.error);
        return;
      }

      lastScanReport = response;
      renderResults(response);
      saveScanToHistory(response);
    });
  }

  // =========================================================================
  // UI RENDERING
  // =========================================================================

  function renderResults(report) {
    resultCard.classList.remove('hidden');

    // Risk badge & count
    riskBadge.className = 'risk-badge ' + (report.riskLevel || 'low').toLowerCase();
    riskBadge.textContent = (report.riskLevel || 'Low') + ' Risk';

    patternCount.textContent = `${report.riskScore || 0} / 13`;

    // Speed badge
    const duration = report.scanDurationSec ? `${report.scanDurationSec}s` : '0.3s';
    scanSpeedBadge.textContent = `⚡ ${duration}`;

    // Risk message
    riskMsg.textContent = report.riskMessage || 'Website audited under CCPA guidelines.';

    // Populate detected list
    detectedList.innerHTML = '';
    const detectedPatterns = (report.results || []).filter(r => r.detected);
    evidenceSummaryCount.textContent = `${detectedPatterns.length} pattern${detectedPatterns.length === 1 ? '' : 's'} detected`;

    if (detectedPatterns.length === 0) {
      const li = document.createElement('li');
      li.style.textAlign = 'center';
      li.style.color = '#10b981';
      li.style.fontSize = '12px';
      li.style.padding = '12px 0';
      li.textContent = '✓ No manipulative dark patterns detected on this page.';
      detectedList.appendChild(li);
    } else {
      detectedPatterns.forEach(p => {
        const li = document.createElement('li');
        li.className = `detected-item severity-${(p.severity || 'medium').toLowerCase()}`;

        const top = document.createElement('div');
        top.className = 'detected-item-top';

        const nameSpan = document.createElement('span');
        nameSpan.className = 'name';
        nameSpan.textContent = p.name;

        const sevSpan = document.createElement('span');
        sevSpan.className = 'severity';
        sevSpan.textContent = p.severity || 'Medium';

        top.appendChild(nameSpan);
        top.appendChild(sevSpan);
        li.appendChild(top);

        if (p.proof && p.proof.length > 0) {
          const proofP = document.createElement('p');
          proofP.className = 'detected-item-proof';
          proofP.textContent = p.proof[0];
          li.appendChild(proofP);
        }

        detectedList.appendChild(li);
      });
    }
  }

  function showError(title, msg) {
    errorCard.classList.remove('hidden');
    errorTitle.textContent = title;
    errorMsg.textContent = msg;
  }

  function clearError() {
    errorCard.classList.add('hidden');
  }

  function normalizeUrl(u) {
    return (u || '').replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/$/, '').toLowerCase();
  }

  function saveScanToHistory(report) {
    chrome.storage.local.get({ scanHistory: [] }, (data) => {
      let history = data.scanHistory || [];
      history = history.filter(item => item.url !== report.url);
      history.unshift(report);
      if (history.length > 30) history.pop();
      chrome.storage.local.set({ scanHistory: history });
    });
  }
});
