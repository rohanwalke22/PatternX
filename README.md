# PatternX

**Spot the dark pattern before it spots you.**

PatternX checks a web page against the 13 dark-pattern categories prohibited by India's
**CCPA Guidelines, 2023** and gives a **Low / Medium / High** risk verdict with the matched
evidence. It comes in two forms that share the same rules and scoring:

- a **browser extension** (Microsoft Edge / Google Chrome, Manifest V3)
- a **web platform** where you paste a link and get a report (runs on your own computer)

Everything runs locally. No paid API, no tracking, and scan history stays on your device.

![Scan result](docs/scan-result.png)

## What it detects

False Urgency, Basket Sneaking, Confirm Shaming, Forced Action, Subscription Trap,
Interface Interference, Bait and Switch, Drip Pricing, Disguised Advertisement, Nagging,
Trick Questions, SaaS Billing Trap and Rogue Data Collection.

## How it works

1. **Structure (DOM) layer** - rule checks on the live page: pre-ticked boxes, countdown timers,
   unequal buttons, overlays and similar.
2. **Text (NLP) layer** - regex and keyword rules over the visible text, for example
   "only 2 left", "offer ends in", "No thanks, I prefer paying full price".
3. **Fusion scoring** - each category has a severity weight. Regex matches get confidence 0.95,
   keyword matches 0.85, and +0.15 when both layers agree (capped at 0.99).
   The composite score is capped at 100.

| Verdict | Rule |
|---|---|
| High | 7 or more patterns, or score 60+, or Subscription Trap together with Basket Sneaking |
| Medium | 3 or more patterns, or score 25+ |
| Low | otherwise |

## Install the extension (Edge / Chrome)

1. Open `edge://extensions` (or `chrome://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select the `extension` folder.
4. Open any shopping or booking site and click the PatternX icon, then **Scan**.

Try it on `extension/test_scenarios.html`, a test page with all 13 patterns (expect 13/13, High).

![Test page](docs/test-page.png)

## Run the web platform

Needs Python 3.

```bash
cd website
python server.py 5000
```

Then open <http://localhost:5000>, paste a link and scan.
On Windows you can double-click `website/START_PatternX.bat`
(macOS: `START_PatternX.command`).

- **Static mode** works out of the box with only the Python standard library.
- **Render mode** (reads pages built by JavaScript) needs Playwright:
  `pip install playwright`. It uses your installed Edge or Chrome.
- Pages that need a login or block bots (HTTP 401 / 403 / 429) return a clear message
  instead of a result.

## Tech

JavaScript, HTML, CSS (extension and front end) and Python (scanner and server).

## Limitations

- Rule-based screening aid, **not a legal finding**.
- English text only.
- Pages behind a login cannot be scanned by link.
- No formal accuracy (precision / recall) study yet.

## Roadmap

Hindi and Marathi support, an optional local ML classifier, a larger labelled dataset
with accuracy measurement, and publishing on the Edge and Chrome stores.

## Team

MIT Academy of Engineering, Pune - Department of Information Technology, Group 21.

Rohan Walke, Prashant Girhe, Pavan Doke, Shivraj Yerkal.
Guide: Mr. Shivaji Patil. Project coordinator: Mr. Yogesh Dongre.

## Licence

MIT - see [LICENSE](LICENSE).
