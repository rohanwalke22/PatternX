// PatternX - Live DOM Extractor & Rule-based Detector (content.js)
// Injected into a page (by the popup, by background.js, or by the Python renderer). It extracts DOM
// signals, combines them with nlp.js (language) and scoring.js (fusion + risk) and returns a report.
//
// Performance notes (these fixed the slow scans on big shopping sites):
//   * element visibility is checked once per element and cached
//   * CSS selectors are generated only for elements that end up as evidence, not for every text node
//   * the "ad label" check looks only at tiny leaf elements instead of calling innerText on every node
//   * the accept/decline button check starts from candidate buttons instead of every <div>

(function () {
  'use strict';

  // Prevent multiple injections (the scan function stays available from the first injection)
  if (window.__patternx_loaded) {
    return;
  }
  window.__patternx_loaded = true;

  const MAX_TEXT_NODES = 25000;

  // ---------------------------------------------------------------- helpers
  function getElementSelector(el) {
    if (!el || !(el instanceof Element)) return 'N/A';
    if (el.id) return `#${el.id}`;

    const path = [];
    let current = el;
    while (current && current.nodeType === Node.ELEMENT_NODE && path.length < 4) {
      let selector = current.nodeName.toLowerCase();
      if (current.className && typeof current.className === 'string') {
        const firstClass = current.className.trim().split(/\s+/)[0];
        if (firstClass && !firstClass.includes(':') && !firstClass.includes('/')) {
          selector += `.${firstClass}`;
        }
      }
      path.unshift(selector);
      current = current.parentElement;
    }
    return path.join(' > ');
  }

  function isVibrant(rgbStr) {
    if (!rgbStr || rgbStr === 'transparent' || rgbStr === 'rgba(0, 0, 0, 0)') return false;
    const match = rgbStr.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    if (!match) return false;
    const r = parseInt(match[1], 10);
    const g = parseInt(match[2], 10);
    const b = parseInt(match[3], 10);
    return Math.max(Math.abs(r - g), Math.abs(g - b), Math.abs(r - b)) > 25;
  }

  const visCache = new WeakMap();
  // True when the element is really visible. checkVisibility() understands hidden ANCESTORS too
  // (the old code only looked at the element itself, so text inside a hidden menu was counted).
  function isVisible(el) {
    if (!el) return false;
    if (visCache.has(el)) return visCache.get(el);
    let v = true;
    try {
      if (typeof el.checkVisibility === 'function') {
        v = el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
      } else {
        const st = window.getComputedStyle(el);
        v = !(st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) === 0);
      }
    } catch (e) { v = true; }
    visCache.set(el, v);
    return v;
  }

  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'IFRAME', 'SVG', 'CANVAS', 'TEMPLATE', 'HEAD', 'TITLE']);

  function collectVisibleTextNodes() {
    const nodes = [];
    const root = document.body || document.documentElement;
    if (!root) return nodes;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentNode;
        if (!parent || parent.nodeType !== 1) return NodeFilter.FILTER_REJECT;
        if (SKIP_TAGS.has(parent.tagName.toUpperCase())) return NodeFilter.FILTER_REJECT;
        if (node.nodeValue.trim().length < 3) return NodeFilter.FILTER_REJECT;
        return isVisible(parent) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      }
    });
    let curr;
    while ((curr = walker.nextNode()) && nodes.length < MAX_TEXT_NODES) {
      nodes.push({ text: curr.nodeValue.trim(), element: curr.parentNode });
    }
    return nodes;
  }

  const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Whole-word keyword matcher (so "tip" does not match "multiple", "no" does not match "now")
  const kwRegex = list => new RegExp('\\b(' + list.map(escRe).join('|') + ')\\b', 'i');

  const ACCEPT_RE = /\b(accept|allow|agree|yes|subscribe|upgrade|confirm|continue|proceed)\b/i;
  const DECLINE_RE = /\b(decline|reject|no|no thanks|cancel|later|close|opt[- ]out|dismiss|not now|skip)\b/i;
  const ACCEPT_STRICT = /\b(accept|allow|agree|yes|subscribe)\b/i;
  const ACTION_SEL = 'button, a[role="button"], input[type="submit"], [class*="btn"]';

  const btnText = b => ((b.innerText || b.value || b.textContent || '') + '').toLowerCase().trim();

  // =========================================================================
  // STRUCTURAL RULE-BASED DETECTOR
  // =========================================================================
  function runStructuralChecks() {
    const domSignals = {};

    // 1. False Urgency (visible DOM timers & countdown containers)
    const timerElements = Array.from(document.querySelectorAll(
      '[class*="timer"], [class*="countdown"], [id*="timer"], [id*="countdown"], [data-countdown]'
    )).filter(isVisible);
    if (timerElements.length > 0) {
      domSignals[1] = {
        detected: true, severity: 'High', confidence: 0.92,
        proof: [`Found ${timerElements.length} visible countdown timer element(s).`],
        evidenceElements: timerElements.slice(0, 3).map(getElementSelector)
      };
    }

    // 2 & 13. Pre-checked checkboxes (extra charges / marketing consent)
    const checkboxes = Array.from(document.querySelectorAll('input[type="checkbox"]')).filter(cb => cb.checked);
    const sneakRe = kwRegex(['insurance', 'warranty', 'donation', 'care pack', 'support plan', 'tip', 'gift wrap', 'extra fee', 'protect your', 'opt-in insurance']);
    const rogueRe = kwRegex(['newsletter', 'marketing', 'promo', 'promotional', 'partner', 'partners', 'share my data', 'third party', 'third-party', 'updates and offers']);
    const sneaked = [];
    const rogue = [];
    checkboxes.forEach(cb => {
      const label = ((cb.closest('label') || cb.parentElement || {}).innerText || '').toLowerCase();
      const idName = (cb.id + ' ' + cb.name).toLowerCase();
      const hay = label + ' ' + idName;
      let m = hay.match(sneakRe);
      if (m) sneaked.push({ cb, kw: m[1], label: label.slice(0, 80) });
      m = hay.match(rogueRe);
      if (m) rogue.push({ cb, kw: m[1], label: label.slice(0, 80) });
    });
    if (sneaked.length) {
      domSignals[2] = {
        detected: true, severity: 'High', confidence: 0.95,
        proof: sneaked.map(s => `Pre-selected extra charge item found: "${s.kw}" (${s.label})`),
        evidenceElements: sneaked.map(s => getElementSelector(s.cb))
      };
    }
    if (rogue.length) {
      domSignals[13] = {
        detected: true, severity: 'High', confidence: 0.94,
        proof: rogue.map(p => `Pre-ticked consent/marketing checkbox violates informed consent: "${p.kw}" (${p.label})`),
        evidenceElements: rogue.map(p => getElementSelector(p.cb))
      };
    }

    // 6. Interface Interference (accept vs decline buttons with unequal visual weight)
    const candidates = Array.from(document.querySelectorAll(ACTION_SEL)).filter(b => {
      const t = btnText(b);
      return t && t.length < 60 && (ACCEPT_RE.test(t) || DECLINE_RE.test(t));
    });
    const seenAnc = new Set();
    const disparities = [];
    outer:
    for (const b of candidates) {
      let anc = b.parentElement;
      for (let depth = 0; anc && depth < 4; depth++, anc = anc.parentElement) {
        if (seenAnc.has(anc)) continue;
        const items = Array.from(anc.querySelectorAll(ACTION_SEL)).filter(isVisible);
        if (items.length < 2) continue;
        seenAnc.add(anc);
        if (items.length > 5) break;
        for (let i = 0; i < items.length - 1; i++) {
          const b1 = items[i], b2 = items[i + 1];
          const t1 = btnText(b1), t2 = btnText(b2);
          const pair = (ACCEPT_RE.test(t1) && DECLINE_RE.test(t2)) || (ACCEPT_RE.test(t2) && DECLINE_RE.test(t1));
          if (!pair) continue;
          const s1 = window.getComputedStyle(b1), s2 = window.getComputedStyle(b2);
          const fontDiff = Math.abs(parseFloat(s1.fontSize) - parseFloat(s2.fontSize));
          const padDiff = Math.abs(parseFloat(s1.padding) - parseFloat(s2.padding));
          if (isVibrant(s1.backgroundColor) !== isVibrant(s2.backgroundColor) || fontDiff >= 4 || padDiff >= 6) {
            const accept = ACCEPT_STRICT.test(t1) ? b1 : b2;
            disparities.push({ accept, decline: accept === b1 ? b2 : b1 });
            if (disparities.length >= 3) break outer;
            break;
          }
        }
      }
    }
    if (disparities.length) {
      domSignals[6] = {
        detected: true, severity: 'High', confidence: 0.90,
        proof: disparities.map(d => `Visual asymmetry: "${btnText(d.accept).slice(0, 40)}" is styled prominently while "${btnText(d.decline).slice(0, 40)}" is muted or plain text.`),
        evidenceElements: disparities.flatMap(d => [getElementSelector(d.accept), getElementSelector(d.decline)])
      };
    }

    // 5. Subscription Trap (subscription promoted, no self-service cancellation discoverable)
    const pageText = (document.body ? document.body.innerText : '').toLowerCase();
    const hasSubscription = pageText.includes('subscribe') || pageText.includes('membership') || pageText.includes('auto-renew');
    const hasCancelLink = pageText.includes('cancel subscription') || pageText.includes('cancel membership') || pageText.includes('manage plan');
    if (hasSubscription && !hasCancelLink && (pageText.includes('premium') || pageText.includes('pro plan') || pageText.includes('/month'))) {
      domSignals[5] = {
        detected: true, severity: 'Medium', confidence: 0.80,
        proof: ['Subscription options are prominently promoted, but zero self-service cancellation paths are discoverable on this page.'],
        evidenceElements: ['body']
      };
    }

    // 7. Bait and Switch (visible strike-through prices)
    const strikePrices = Array.from(document.querySelectorAll('del, strike, [style*="line-through"]')).filter(isVisible);
    if (strikePrices.length > 0) {
      domSignals[7] = {
        detected: true, severity: 'Medium', confidence: 0.85,
        proof: [`Found ${strikePrices.length} strike-through comparison price element(s) indicating potential price baiting.`],
        evidenceElements: strikePrices.slice(0, 2).map(getElementSelector)
      };
    }

    // 9. Disguised Advertisement (tiny "Sponsored"/"Ad" labels inside content)
    const adLabels = Array.from(document.body ? document.body.querySelectorAll('span, div, a, p, small, label, em, b, i, li, h6') : []).filter(el => {
      if (el.children.length !== 0) return false;
      const raw = el.textContent;
      if (!raw || raw.length > 20) return false;
      const txt = raw.trim().toLowerCase();
      return (txt === 'sponsored' || txt === 'advertisement' || txt === 'ad') && isVisible(el);
    });
    if (adLabels.length > 0) {
      domSignals[9] = {
        detected: true, severity: 'Medium', confidence: 0.85,
        proof: [`Found ${adLabels.length} embedded ad label(s) styled natively within content feeds.`],
        evidenceElements: adLabels.slice(0, 3).map(getElementSelector)
      };
    }

    // 10. Nagging (several fixed/absolute overlays with high z-index)
    const modals = document.querySelectorAll('div[class*="modal"], div[class*="popup"], div[id*="modal"], div[id*="popup"]');
    let visibleModals = 0;
    const modalEls = [];
    modals.forEach(m => {
      if (!isVisible(m)) return;
      const st = window.getComputedStyle(m);
      if ((st.position === 'fixed' || st.position === 'absolute') && parseInt(st.zIndex, 10) > 50) {
        visibleModals++;
        modalEls.push(m);
      }
    });
    if (visibleModals >= 2) {
      domSignals[10] = {
        detected: true, severity: 'High', confidence: 0.90,
        proof: [`Detected ${visibleModals} intrusive overlay modals obstructing interaction.`],
        evidenceElements: modalEls.slice(0, 2).map(getElementSelector)
      };
    }

    return domSignals;
  }

  // =========================================================================
  // MAIN SCANNER CONTROLLER
  // =========================================================================
  function executePageScan() {
    const startTime = performance.now();

    const domSignals = runStructuralChecks();

    const textNodes = collectVisibleTextNodes();
    let nlpDetections = [];
    if (window.PatternX_NLP && typeof window.PatternX_NLP.classifyBatchNLP === 'function') {
      nlpDetections = window.PatternX_NLP.classifyBatchNLP(textNodes.map(n => ({ text: n.text })));
      // selectors only for the elements that actually matched
      nlpDetections.forEach(d => {
        const n = textNodes[d.itemIndex];
        d.elementSelector = n ? getElementSelector(n.element) : null;
      });
    }

    let report;
    if (window.PatternX_Scoring && typeof window.PatternX_Scoring.fuseSignalsAndScore === 'function') {
      report = window.PatternX_Scoring.fuseSignalsAndScore(domSignals, nlpDetections, window.location.href, document.title || 'Web Document');
    } else {
      throw new Error('scoring.js was not loaded before content.js');
    }

    const elapsedMs = Math.round(performance.now() - startTime);
    report.scanDurationMs = elapsedMs;
    report.scanDurationSec = (elapsedMs / 1000).toFixed(2);
    report.textNodesScanned = textNodes.length;
    return report;
  }

  // Callable directly (used by the Python/Playwright renderer)
  window.PatternX_scanPage = executePageScan;

  // =========================================================================
  // RUNTIME MESSAGE LISTENER (extension context only)
  // =========================================================================
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
      chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
        if (request.action === 'scan_page') {
          try {
            sendResponse(executePageScan());
          } catch (err) {
            sendResponse({ error: err.message, stack: err.stack });
          }
          return true;
        } else if (request.action === 'ping') {
          sendResponse({ status: 'ready', url: window.location.href });
          return true;
        }
      });
    }
  } catch (e) { /* not an extension context */ }
})();
