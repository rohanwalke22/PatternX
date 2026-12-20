// PatternX - Background Service Worker (background.js)
// Scans a pasted URL by opening it in a real (inactive) browser tab, injecting the
// PatternX engine (scoring.js + nlp.js + content.js) and reading back the report.
//
// WHY THE OLD VERSION TIMED OUT
//   The old worker gave the whole job (page load + injection + scan) a hard 4.5 s limit.
//   Real shopping sites routinely need 5-15 s to finish loading, so they always "timed out"
//   even though the scan itself takes well under a second.
//
// HOW THIS VERSION WORKS
//   1. Wait for the tab to finish loading, but only up to LOAD_WAIT_MS.
//      If the page is still loading after that, scan whatever is already on screen and
//      flag the report as `partial` instead of failing.
//   2. Give single-page apps a short SETTLE_MS to paint their content.
//   3. Inject + scan, retrying once if the page navigated/redirected mid-way.
//   4. A generous overall cap (TOTAL_CAP_MS) is the only thing that can produce a timeout.

const LOAD_WAIT_MS = 20000;   // max time to wait for the load event
const SETTLE_MS = 1200;       // let SPA frameworks render after load
const TOTAL_CAP_MS = 45000;   // absolute upper bound for one scan
const FILES = ['scoring.js', 'nlp.js', 'content.js'];

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request && request.action === 'scan_custom_url') {
    runUrlScan(request.url)
      .then(report => sendResponse(report))
      .catch(err => sendResponse({ error: (err && err.message) || 'Scan failed.' }));
    return true; // async response
  }
});

const sleep = ms => new Promise(r => setTimeout(r, ms));

function normaliseUrl(raw) {
  let url = (raw || '').trim();
  if (!url) throw new Error('Please enter a website URL.');
  if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = 'https://' + url;       // bare domain -> https
  let parsed;
  try { parsed = new URL(url); } catch (e) { throw new Error('That does not look like a valid URL.'); }
  if (!['http:', 'https:', 'file:'].includes(parsed.protocol)) {
    throw new Error('Only http(s) websites can be scanned (got "' + parsed.protocol + '").');
  }
  return parsed.href;
}

function tabLoadState(tabId) {
  return new Promise(resolve => chrome.tabs.get(tabId, t => resolve(chrome.runtime.lastError ? null : t)));
}

// Resolves 'complete' | 'timeout' | 'closed'
async function waitForLoad(tabId, maxMs) {
  const deadline = Date.now() + maxMs;
  while (Date.now() < deadline) {
    const t = await tabLoadState(tabId);
    if (!t) return 'closed';
    if (t.status === 'complete') return 'complete';
    await sleep(150);
  }
  return 'timeout';
}

async function injectAndScan(tabId) {
  await chrome.scripting.executeScript({ target: { tabId }, files: FILES });
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, { action: 'scan_page' }, response => {
      const err = chrome.runtime.lastError;
      if (err) return reject(new Error(err.message));
      if (!response) return reject(new Error('The page returned no scan data.'));
      if (response.error) return reject(new Error(response.error));
      resolve(response);
    });
  });
}

async function runUrlScan(rawUrl) {
  const t0 = performance.now();
  const url = normaliseUrl(rawUrl);

  // Keep the MV3 service worker alive while we wait on slow pages.
  const keepAlive = setInterval(() => chrome.runtime.getPlatformInfo(() => void chrome.runtime.lastError), 15000);
  let tabId = null;
  let capTimer = null;

  const work = (async () => {
    const tab = await new Promise((resolve, reject) => {
      chrome.tabs.create({ url, active: false }, t => {
        if (chrome.runtime.lastError || !t) reject(new Error(chrome.runtime.lastError ? chrome.runtime.lastError.message : 'Could not open a background tab.'));
        else resolve(t);
      });
    });
    tabId = tab.id;

    const loadState = await waitForLoad(tabId, LOAD_WAIT_MS);
    if (loadState === 'closed') throw new Error('The scan tab was closed before it finished.');
    await sleep(SETTLE_MS);

    const notes = [];
    if (loadState === 'timeout') {
      notes.push('The page was still loading after ' + (LOAD_WAIT_MS / 1000) + 's, so only the content visible so far was scanned.');
    }

    // Detect browser error pages (DNS failure, refused connection, etc.)
    const cur = await tabLoadState(tabId);
    if (cur && /^chrome-error:|^about:neterror/i.test(cur.url || cur.pendingUrl || '')) {
      throw new Error('The site could not be reached (DNS / connection error). Check the URL and your internet connection.');
    }

    let report, lastErr;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try { report = await injectAndScan(tabId); break; }
      catch (e) {
        lastErr = e;
        // Typical for redirects / consent walls that navigate again: wait and retry.
        await waitForLoad(tabId, 6000);
        await sleep(600);
      }
    }
    if (!report) {
      const m = (lastErr && lastErr.message) || 'unknown error';
      if (/error page|chrome-error/i.test(m)) throw new Error('The site could not be reached (connection error).');
      if (/cannot access|not allowed|extensions gallery|permission/i.test(m)) throw new Error('The browser does not allow scanning this page (' + m + ').');
      throw new Error('Could not scan the page: ' + m);
    }

    const ms = Math.round(performance.now() - t0);
    report.scanDurationMs = ms;
    report.scanDurationSec = (ms / 1000).toFixed(2);
    report.engine = 'Live browser tab (real rendered DOM)';
    report.partial = loadState === 'timeout';
    report.notes = notes;
    report.requestedUrl = url;
    return report;
  })();

  const cap = new Promise((_, reject) => {
    capTimer = setTimeout(() => reject(new Error('The site did not respond within ' + (TOTAL_CAP_MS / 1000) + ' seconds. It may be down, very slow, or blocking automated tabs.')), TOTAL_CAP_MS);
  });

  try {
    const report = await Promise.race([work, cap]);
    saveToHistory(report);
    return report;
  } finally {
    clearTimeout(capTimer);
    clearInterval(keepAlive);
    if (tabId !== null) chrome.tabs.remove(tabId, () => void chrome.runtime.lastError);
  }
}

// Saved here too, so the result is not lost if the popup is closed during a long scan.
function saveToHistory(report) {
  try {
    chrome.storage.local.get({ scanHistory: [] }, data => {
      let h = (data.scanHistory || []).filter(i => i.url !== report.url);
      h.unshift(report);
      if (h.length > 30) h = h.slice(0, 30);
      chrome.storage.local.set({ scanHistory: h });
    });
  } catch (e) { /* storage unavailable */ }
}
