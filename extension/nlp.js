// PatternX - NLP Classification Module (nlp.js)
// Provides keyword/regex semantic fallback for language-based dark patterns
// and a single clearly marked function for future fine-tuned Hugging Face API integration.

(function (global) {
  'use strict';

  // =========================================================================
  // NLP CONFIGURATION & API HOOK
  // =========================================================================
  // To connect a fine-tuned DistilBERT / Hugging Face model (Flask/FastAPI):
  // 1. Set USE_REMOTE_API = true
  // 2. Set API_ENDPOINT = 'http://localhost:5000/predict' (or your hosted endpoint)
  // =========================================================================
  const NLP_CONFIG = {
    USE_REMOTE_API: false,
    API_ENDPOINT: 'http://localhost:5000/predict',
    TIMEOUT_MS: 1500, // Strict timeout to ensure fast responses
    FALLBACK_TO_LOCAL: true
  };

  // CCPA Language Pattern Signatures (High Precision Regexes & Keywords)
  const LANGUAGE_PATTERNS = {
    false_urgency: {
      category: 'False Urgency',
      ccpaId: 1,
      patterns: [
        /\b(hurry\b|hurry up|only \d+ (items?|seats?|rooms?|tickets?|left|remaining)|limited[- ]time (offer|deal)|offer (ends|expires) (soon|in)|selling fast|high demand|almost (sold out|gone)|in \d+ other (carts|baskets)|last chance to buy|price (going up|increases soon))\b/i,
        /\b(flash sale expires|deal of the day ends|reserve your order now|cart expires in \d+ (minutes?|mins?))\b/i
      ],
      keywords: ['hurry', 'ending soon', 'only left', 'selling fast', 'limited stock', 'almost gone', 'expires soon']
    },

    confirm_shaming: {
      category: 'Confirm Shaming',
      ccpaId: 3,
      patterns: [
        /\b(no thanks,?\s*(i|i'd|i prefer|i want|i like)\b.*(pay full|hate saving|don't want to save|don't want (discounts?|savings?)|pay more|stay poor|miss (out|this deal)|keep my (pc|computer|data|account) (unsafe|unprotected)|don't care about))\b/i,
        /\b(i don't need (help|discounts?|deals?|protection)|no,? i don't want 10% off|no,? i hate free shipping)\b/i
      ],
      keywords: ['i prefer paying full', 'hate saving', 'dont want discount', 'keep my computer unsafe']
    },

    trick_questions: {
      category: 'Trick Questions',
      ccpaId: 11,
      patterns: [
        /\b(uncheck|check)\s+(this\s+box\s+)?if you (do not|don't) (want|wish) (us\s+)?(not\s+to|to\s+opt[- ]out\s+of\s+not)\b/i,
        /\b(do not|don't)\s+(uncheck|deselect)\s+if you (do not|don't)\s+want\b/i,
        /\bopt[- ]out of not receiving\b/i,
        /\bselect if you don't wish to decline\b/i
      ],
      keywords: ['do not uncheck', 'opt-out of not', 'uncheck if you do not want us not to']
    },

    forced_action: {
      category: 'Forced Action',
      ccpaId: 4,
      patterns: [
        /\b(must\s+(create\s+account|sign\s*up|register)\s+to\s+(view|see|check|reveal)\s+(price|prices|pricing|details|deal))\b/i,
        /\b(sign\s*up\s+required\s+to\s+continue|mandatory\s+registration\s+to\s+proceed)\b/i,
        /\b(must\s+subscribe\s+to\s+(unlock|download|view))\b/i
      ],
      keywords: ['must create account to view price', 'signup required to continue', 'subscribe to unlock']
    },

    subscription_trap: {
      category: 'Subscription Trap',
      ccpaId: 5,
      patterns: [
        /\b(call\s+(us|support|phone|toll[- ]free)?\s*to\s+cancel)\b/i,
        /\b(cancellation\s+(fee|penalty|charge)|cannot\s+cancel\s+online)\b/i,
        /\b(must\s+phone\s+to\s+close\s+account|written\s+notice\s+required\s+to\s+cancel)\b/i
      ],
      keywords: ['call to cancel', 'cannot cancel online', 'cancellation fee', 'call support to cancel']
    },

    saas_billing_trap: {
      category: 'SaaS Billing Trap',
      ccpaId: 12,
      patterns: [
        /\b(free\s+trial\b.*(credit\s+card\s+required|card\s+details\s+required|card\s+upfront|auto[- ]renews?\s+at|billed\s+automatically\s+after))\b/i,
        /\b(billed\s+automatically\s+at\s+regular\s+rate\s+unless\s+cancelled)\b/i
      ],
      keywords: ['credit card required for free trial', 'billed automatically after trial', 'auto-renews at']
    },

    drip_pricing: {
      category: 'Drip Pricing',
      ccpaId: 8,
      patterns: [
        /\b(convenience\s+fee|internet\s+handling\s+(fee|charge)|platform\s+fee|processing\s+charge\s+added)\b/i
      ],
      keywords: ['convenience fee', 'internet handling fee', 'platform fee']
    },

    bait_and_switch: {
      category: 'Bait and Switch',
      ccpaId: 7,
      patterns: [
        /\b(price\s+subject\s+to\s+availability|similar\s+item\s+will\s+be\s+shipped|actual\s+price\s+may\s+vary\s+at\s+checkout)\b/i
      ],
      keywords: ['price subject to availability', 'similar item will be shipped', 'actual price may vary']
    },

    nagging: {
      category: 'Nagging',
      ccpaId: 10,
      patterns: [
        /\b(allow\s+notifications\s+to\s+continue|don't\s+leave\s+yet!?|wait!\s*take\s+\d+%\s*off)\b/i
      ],
      keywords: ['dont leave yet', 'wait before you go']
    }
  };

  /**
   * Core classification entry point for a single text string.
   * Marked as the primary hook to connect external fine-tuned Hugging Face API.
   * 
   * @param {string} text - The visible element or prompt text.
   * @param {string|null} categoryHint - Optional hint for targeted checks.
   * @returns {Object} Classification result with detected patterns, confidence, and matches.
   */
  function classifyTextNLP(text, categoryHint = null) {
    if (!text || typeof text !== 'string') {
      return { isDarkPattern: false, matches: [] };
    }

    const cleanText = text.trim();
    if (cleanText.length < 3) {
      return { isDarkPattern: false, matches: [] };
    }

    // --- SWAP POINT: HOSTED API INTEGRATION ---
    // If remote inference is enabled and ready, call async wrapper or fallback
    // (Content script synchronous flow uses the high-speed local engine below)

    return runLocalNLPClassifier(cleanText, categoryHint);
  }

  /**
   * Local regex & semantic token classification engine.
   * Evaluates text synchronously in < 1 millisecond.
   */
  function runLocalNLPClassifier(text, categoryHint) {
    const matches = [];

    const lowerText = text.toLowerCase();
    const keysToCheck = categoryHint && LANGUAGE_PATTERNS[categoryHint]
      ? [categoryHint]
      : Object.keys(LANGUAGE_PATTERNS);

    for (const key of keysToCheck) {
      const config = LANGUAGE_PATTERNS[key];
      let matched = false;
      let matchedPhrase = '';
      let confidence = 0.0;

      // 1. Regular expression evaluation
      for (const pattern of config.patterns) {
        const regexMatch = text.match(pattern);
        if (regexMatch) {
          matched = true;
          matchedPhrase = regexMatch[0];
          confidence = 0.95; // High confidence for exact regex match
          break;
        }
      }

      // 2. Keyword fallback evaluation
      if (!matched && config.keywords) {
        for (const kw of config.keywords) {
          if (lowerText.includes(kw.toLowerCase())) {
            matched = true;
            matchedPhrase = kw;
            confidence = 0.85;
            break;
          }
        }
      }

      if (matched) {
        matches.push({
          categoryKey: key,
          categoryName: config.category,
          ccpaId: config.ccpaId,
          confidence: confidence,
          matchedPhrase: matchedPhrase,
          originalSnippet: text.length > 100 ? text.substring(0, 97) + '...' : text
        });
      }
    }

    return {
      isDarkPattern: matches.length > 0,
      matches: matches
    };
  }

  /**
   * Batch classifies an array of text strings.
   * @param {Array<{text: string, elementSelector?: string}>} textItems 
   * @returns {Array} List of detections with metadata
   */
  function classifyBatchNLP(textItems) {
    if (!Array.isArray(textItems)) return [];
    
    const allDetections = [];
    for (let idx = 0; idx < textItems.length; idx++) {
      const item = textItems[idx];
      const text = typeof item === 'string' ? item : item.text;
      const res = classifyTextNLP(text);
      if (res.isDarkPattern) {
        for (const match of res.matches) {
          allDetections.push({
            ...match,
            itemIndex: idx,
            elementSelector: item.elementSelector || null
          });
        }
      }
    }
    return allDetections;
  }

  // Export module to global scope (Window or Service Worker)
  const PatternX_NLP = {
    classifyTextNLP,
    classifyBatchNLP,
    runLocalNLPClassifier,
    NLP_CONFIG,
    LANGUAGE_PATTERNS
  };

  global.PatternX_NLP = PatternX_NLP;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = PatternX_NLP;
  }

})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this);
