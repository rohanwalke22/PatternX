// PatternX - Scoring & Fusion Engine (scoring.js)
// Fuses structural DOM signals with NLP text classifications
// Applies weighted scoring formula to calculate Low, Medium, or High risk level under CCPA 2023.

(function (global) {
  'use strict';

  // CCPA Annexure 1 - 13 Recognised Dark Pattern Categories
  const CCPA_CATEGORIES = {
    1: {
      id: 1,
      key: 'false_urgency',
      name: 'False Urgency',
      weight: 1.3,
      description: 'Falsely stating or implying scarcity or urgency to manipulate consumers into immediate purchases.'
    },
    2: {
      id: 2,
      key: 'basket_sneaking',
      name: 'Basket Sneaking',
      weight: 1.8,
      description: 'Adding extra items, warranties, or services to the cart without explicit consumer consent.'
    },
    3: {
      id: 3,
      key: 'confirm_shaming',
      name: 'Confirm Shaming',
      weight: 1.4,
      description: 'Using guilt, emotional blackmail, or shame in decline options to coerce agreement.'
    },
    4: {
      id: 4,
      key: 'forced_action',
      name: 'Forced Action',
      weight: 1.6,
      description: 'Compelling consumers to take unrelated actions (e.g., signups, app downloads) to complete a primary action.'
    },
    5: {
      id: 5,
      key: 'subscription_trap',
      name: 'Subscription Trap',
      weight: 2.0,
      description: 'Making cancellation complex, hidden, or multi-step while making subscription instant.'
    },
    6: {
      id: 6,
      key: 'interface_interference',
      name: 'Interface Interference',
      weight: 1.5,
      description: 'Manipulating visual design (contrast, font size, button placements) to obscure choices.'
    },
    7: {
      id: 7,
      key: 'bait_and_switch',
      name: 'Bait and Switch',
      weight: 1.5,
      description: 'Advertising an attractive price or outcome and delivering a different, costlier one.'
    },
    8: {
      id: 8,
      key: 'drip_pricing',
      name: 'Drip Pricing',
      weight: 1.5,
      description: 'Concealing mandatory charges, revealing unexpected fees incrementally at checkout.'
    },
    9: {
      id: 9,
      key: 'disguised_advertisement',
      name: 'Disguised Advertisement',
      weight: 1.1,
      description: 'Masking promotional advertisements or affiliate links as organic editorial or interface content.'
    },
    10: {
      id: 10,
      key: 'nagging',
      name: 'Nagging',
      weight: 1.0,
      description: 'Repeatedly harassing users with unwanted popups, cookie walls, or permission prompts.'
    },
    11: {
      id: 11,
      key: 'trick_questions',
      name: 'Trick Questions',
      weight: 1.4,
      description: 'Using confusing syntax or double negatives in preference choices to invert user intent.'
    },
    12: {
      id: 12,
      key: 'saas_billing_trap',
      name: 'SaaS Billing Trap',
      weight: 1.8,
      description: 'Capturing upfront payment details for free trials with auto-recurring billing and no notice.'
    },
    13: {
      id: 13,
      key: 'rogue_data_collection',
      name: 'Rogue Data Collection',
      weight: 1.6,
      description: 'Pre-selecting consent checkboxes for marketing or sharing sensitive data without informed consent.'
    }
  };

  /**
   * Fuses signals from DOM extraction and NLP classification
   * 
   * @param {Object} domSignals - Structural signals gathered by content.js
   * @param {Array} nlpDetections - Linguistic detections from nlp.js
   * @param {string} pageUrl - The URL of the scanned page
   * @param {string} pageTitle - The title of the scanned page
   * @returns {Object} Comprehensive scan report
   */
  function fuseSignalsAndScore(domSignals, nlpDetections, pageUrl = '', pageTitle = '') {
    const categoryReports = {};

    // Initialize all 13 categories
    for (const id in CCPA_CATEGORIES) {
      const cat = CCPA_CATEGORIES[id];
      categoryReports[id] = {
        id: cat.id,
        key: cat.key,
        name: cat.name,
        description: cat.description,
        weight: cat.weight,
        detected: false,
        severity: 'Low',
        confidence: 0,
        proof: [],
        evidenceElements: []
      };
    }

    // 1. Process Structural DOM Signals
    if (domSignals) {
      for (const [idStr, signal] of Object.entries(domSignals)) {
        const id = parseInt(idStr, 10);
        if (categoryReports[id] && signal.detected) {
          categoryReports[id].detected = true;
          categoryReports[id].confidence = Math.max(categoryReports[id].confidence, signal.confidence || 0.85);
          categoryReports[id].severity = signal.severity || 'Medium';
          
          if (signal.proof && Array.isArray(signal.proof)) {
            categoryReports[id].proof.push(...signal.proof);
          }
          if (signal.evidenceElements && Array.isArray(signal.evidenceElements)) {
            categoryReports[id].evidenceElements.push(...signal.evidenceElements);
          }
        }
      }
    }

    // 2. Process NLP Linguistic Detections
    if (nlpDetections && Array.isArray(nlpDetections)) {
      for (const det of nlpDetections) {
        const id = det.ccpaId;
        if (categoryReports[id]) {
          const wasDetected = categoryReports[id].detected;
          categoryReports[id].detected = true;

          // Fusion boost: When both DOM & NLP agree, confidence increases!
          const nlpConf = det.confidence || 0.85;
          if (wasDetected) {
            categoryReports[id].confidence = Math.min(0.99, categoryReports[id].confidence + 0.15);
            categoryReports[id].severity = 'High';
          } else {
            categoryReports[id].confidence = Math.max(categoryReports[id].confidence, nlpConf);
            if (categoryReports[id].severity === 'Low') {
              categoryReports[id].severity = 'Medium';
            }
          }

          categoryReports[id].proof.push(`NLP flagged text: "${det.matchedPhrase}" in snippet "${det.originalSnippet}"`);
          if (det.elementSelector) {
            categoryReports[id].evidenceElements.push(det.elementSelector);
          }
        }
      }
    }

    // 3. Deduplicate evidence and proof
    for (const id in categoryReports) {
      const rep = categoryReports[id];
      rep.proof = [...new Set(rep.proof)];
      rep.evidenceElements = [...new Set(rep.evidenceElements)];
    }

    // 4. Calculate Weighted Fusion Score
    let detectedCount = 0;
    let weightedSum = 0;
    let maxPossibleWeight = 0;

    for (const id in CCPA_CATEGORIES) {
      const cat = CCPA_CATEGORIES[id];
      maxPossibleWeight += cat.weight;
      if (categoryReports[id].detected) {
        detectedCount++;
        weightedSum += cat.weight * (categoryReports[id].confidence || 0.8);
      }
    }

    // Normalized score out of 100
    const compositeScore = Math.min(100, Math.round((weightedSum / maxPossibleWeight) * 100 * 1.5));

    // Risk Classification according to Section 6 of project specification
    let riskLevel = 'Low';
    let riskMessage = 'This website appears largely compliant with fair design practices. Minimal or no manipulative design detected.';

    if (detectedCount >= 7 || compositeScore >= 60 || (categoryReports[5].detected && categoryReports[2].detected)) {
      riskLevel = 'High';
      riskMessage = 'High risk - this website shows a large number of patterns recognised as unfair trade practice under CCPA Guidelines, 2023. Proceed with strong caution.';
    } else if (detectedCount >= 3 || compositeScore >= 25) {
      riskLevel = 'Medium';
      riskMessage = 'Caution advised - this website uses several designs that may influence your decisions unfairly. Review each step carefully before purchase or sign-up.';
    }

    return {
      appName: 'PatternX',
      url: pageUrl,
      title: pageTitle,
      riskLevel: riskLevel,
      riskScore: detectedCount,
      compositeScore: compositeScore,
      totalCategories: 13,
      riskMessage: riskMessage,
      scanDate: new Date().toISOString(),
      results: Object.values(categoryReports)
    };
  }

  // Export module to global scope (Window or Service Worker)
  const PatternX_Scoring = {
    fuseSignalsAndScore,
    CCPA_CATEGORIES
  };

  global.PatternX_Scoring = PatternX_Scoring;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = PatternX_Scoring;
  }

})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this);
