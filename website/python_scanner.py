# -*- coding: utf-8 -*-
"""
PatternX - Python scanning engine (python_scanner.py)

Two ways to scan a URL, chosen automatically:

  1. RENDER mode  (best)  - needs the optional `playwright` package. The page is opened in a real
                            headless Chrome/Edge, JavaScript runs, and the *same* JavaScript engine used by
                            the browser extension (scoring.js + nlp.js + content.js) is executed on it.
                            Results match the extension.
  2. STATIC mode (always) - pure Python standard library, no installs. Downloads the HTML and applies the
                            same rules (the NLP patterns are read from engine_data.json, which is generated
                            from nlp.js, so wording rules are identical). It cannot see content that
                            JavaScript adds after load, and says so in the report.

Only http/https URLs can be scanned.
"""

import json
import os
import re
import ssl
import threading
import time
import urllib.error
import urllib.request
from html.parser import HTMLParser

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
      "Chrome/126.0.0.0 Safari/537.36")
MAX_HTML_BYTES = 6 * 1024 * 1024

with open(os.path.join(BASE_DIR, "engine_data.json"), "r", encoding="utf-8") as _f:
    _DATA = json.load(_f)

CATEGORIES = {int(k): v for k, v in _DATA["categories"].items()}
NLP_GROUPS = []
for _key, _g in _DATA["nlp"].items():
    NLP_GROUPS.append({
        "key": _key, "category": _g["category"], "ccpaId": _g["ccpaId"],
        "patterns": [re.compile(p, re.I) for p in _g["patterns"]],
        "keywords": [k.lower() for k in _g["keywords"]],
    })


# ====================================================================== errors
class ScanError(Exception):
    """A problem that can be shown to the user as-is."""


# ================================================================ tiny DOM tree
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param",
        "source", "track", "wbr"}
SKIP_TEXT = {"script", "style", "noscript", "iframe", "svg", "canvas", "template", "head", "title"}


class Node:
    __slots__ = ("tag", "attrs", "children", "parent", "text")

    def __init__(self, tag, attrs=None, parent=None, text=None):
        self.tag = tag
        self.attrs = attrs or {}
        self.children = []
        self.parent = parent
        self.text = text

    def get(self, name, default=""):
        v = self.attrs.get(name)
        return default if v is None else v

    def classes(self):
        return self.get("class").lower()

    def iter(self):
        stack = [self]
        while stack:
            n = stack.pop()
            yield n
            stack.extend(reversed(n.children))

    def elements(self):
        for n in self.iter():
            if n.tag != "#text":
                yield n

    def text_content(self):
        return " ".join(t.text for t in self.iter() if t.tag == "#text" and t.text).strip()


class _Builder(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node("#root")
        self.cur = self.root

    def handle_starttag(self, tag, attrs):
        node = Node(tag, {k: (v if v is not None else "") for k, v in attrs}, self.cur)
        self.cur.children.append(node)
        if tag not in VOID:
            self.cur = node

    def handle_startendtag(self, tag, attrs):
        node = Node(tag, {k: (v if v is not None else "") for k, v in attrs}, self.cur)
        self.cur.children.append(node)

    def handle_endtag(self, tag):
        n = self.cur
        while n is not None and n.tag != tag:
            n = n.parent
        if n is not None and n.parent is not None:
            self.cur = n.parent

    def handle_data(self, data):
        if data and data.strip():
            self.cur.children.append(Node("#text", parent=self.cur, text=data.strip()))


def parse_html(html):
    b = _Builder()
    b.feed(html)
    b.close()
    return b.root


def _style(node):
    out = {}
    for part in node.get("style").split(";"):
        if ":" in part:
            k, v = part.split(":", 1)
            out[k.strip().lower()] = v.strip().lower()
    return out


def _self_hidden(node):
    if "hidden" in node.attrs or node.get("type").lower() == "hidden":
        return True
    st = _style(node)
    if st.get("display") == "none" or st.get("visibility") == "hidden":
        return True
    try:
        if float(st.get("opacity", "1")) == 0:
            return True
    except ValueError:
        pass
    return False


def is_visible(node):
    n = node
    while n is not None and n.tag != "#root":
        if n.tag != "#text" and _self_hidden(n):
            return False
        n = n.parent
    return True


def selector_of(node):
    if node is None or node.tag in ("#root", "#text"):
        return "N/A"
    if node.get("id"):
        return "#" + node.get("id")
    path, cur = [], node
    while cur is not None and cur.tag not in ("#root",) and len(path) < 4:
        s = cur.tag
        cls = cur.get("class").split()
        if cls and ":" not in cls[0] and "/" not in cls[0]:
            s += "." + cls[0]
        path.insert(0, s)
        cur = cur.parent
    return " > ".join(path)


def visible_text_nodes(root):
    out = []
    for n in root.iter():
        if n.tag == "#text" and len(n.text) >= 3:
            p = n.parent
            if p is None or p.tag in SKIP_TEXT:
                continue
            anc, skip = p, False
            while anc is not None and anc.tag != "#root":
                if anc.tag in SKIP_TEXT:
                    skip = True
                    break
                anc = anc.parent
            if not skip and is_visible(p):
                out.append((n.text, p))
        if len(out) >= 25000:
            break
    return out


# ============================================================ structural rules
def _kw_re(words):
    return re.compile(r"\b(" + "|".join(re.escape(w) for w in words) + r")\b", re.I)


SNEAK_RE = _kw_re(["insurance", "warranty", "donation", "care pack", "support plan", "tip", "gift wrap",
                   "extra fee", "protect your", "opt-in insurance"])
ROGUE_RE = _kw_re(["newsletter", "marketing", "promo", "promotional", "partner", "partners", "share my data",
                   "third party", "third-party", "updates and offers"])
ACCEPT_RE = re.compile(r"\b(accept|allow|agree|yes|subscribe|upgrade|confirm|continue|proceed)\b", re.I)
DECLINE_RE = re.compile(r"\b(decline|reject|no|no thanks|cancel|later|close|opt[- ]out|dismiss|not now|skip)\b", re.I)
ACCEPT_STRICT = re.compile(r"\b(accept|allow|agree|yes|subscribe)\b", re.I)
QUIET_CLASS = re.compile(r"(link|ghost|text|muted|secondary|plain|dismiss|tertiary|subtle|outline)")
LOUD_CLASS = re.compile(r"(primary|cta|vibrant|success|main|accent|filled)")


def _is_action(n):
    if n.tag == "button":
        return True
    if n.tag == "input" and n.get("type").lower() == "submit":
        return True
    if n.tag == "a" and n.get("role").lower() == "button":
        return True
    return "btn" in n.classes()


def _btn_text(n):
    return ((n.text_content() or n.get("value")) or "").lower().strip()


def _color_vibrant(value):
    value = (value or "").strip().lower()
    m = re.match(r"#([0-9a-f]{3}|[0-9a-f]{6})\b", value)
    if m:
        h = m.group(1)
        if len(h) == 3:
            h = "".join(c * 2 for c in h)
        r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
        return max(abs(r - g), abs(g - b), abs(r - b)) > 25
    m = re.match(r"rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)", value)
    if m:
        r, g, b = (int(x) for x in m.groups())
        return max(abs(r - g), abs(g - b), abs(r - b)) > 25
    return False


def _px(value):
    m = re.match(r"([\d.]+)\s*px", value or "")
    return float(m.group(1)) if m else None


def _visual_weight(n):
    st = _style(n)
    bg = st.get("background-color") or st.get("background") or ""
    return {
        "vibrant": _color_vibrant(bg),
        "font": _px(st.get("font-size")),
        "pad": _px((st.get("padding") or "").split(" ")[0]),
        "loud": bool(LOUD_CLASS.search(n.classes())),
        "quiet": bool(QUIET_CLASS.search(n.classes())) or n.tag == "a",
    }


def _asymmetric(a, b):
    wa, wb = _visual_weight(a), _visual_weight(b)
    if wa["vibrant"] != wb["vibrant"]:
        return True
    if wa["font"] is not None and wb["font"] is not None and abs(wa["font"] - wb["font"]) >= 4:
        return True
    if wa["pad"] is not None and wb["pad"] is not None and abs(wa["pad"] - wb["pad"]) >= 6:
        return True
    if (wa["loud"] and wb["quiet"]) or (wb["loud"] and wa["quiet"]):
        return True
    return False


def run_structural_checks(root, page_text_lower):
    sig = {}
    elements = list(root.elements())

    # 1 False urgency - visible timers
    timers = []
    for n in elements:
        blob = (n.classes() + " " + n.get("id").lower())
        if ("timer" in blob or "countdown" in blob or "data-countdown" in n.attrs) and is_visible(n):
            timers.append(n)
    if timers:
        sig[1] = {"detected": True, "severity": "High", "confidence": 0.92,
                  "proof": [f"Found {len(timers)} visible countdown timer element(s)."],
                  "evidenceElements": [selector_of(t) for t in timers[:3]]}

    # 2 / 13 pre-checked checkboxes
    sneaked, rogue = [], []
    for n in elements:
        if n.tag == "input" and n.get("type").lower() == "checkbox" and "checked" in n.attrs and is_visible(n):
            holder, a_ = n.parent, n
            for _ in range(3):
                a_ = a_.parent
                if a_ is None:
                    break
                if a_.tag == "label":
                    holder = a_
                    break
            label = holder.text_content().lower() if holder is not None else ""
            hay = label + " " + n.get("id").lower() + " " + n.get("name").lower()
            m = SNEAK_RE.search(hay)
            if m:
                sneaked.append((n, m.group(1), label[:80]))
            m = ROGUE_RE.search(hay)
            if m:
                rogue.append((n, m.group(1), label[:80]))
    if sneaked:
        sig[2] = {"detected": True, "severity": "High", "confidence": 0.95,
                  "proof": [f'Pre-selected extra charge item found: "{k}" ({l})' for _, k, l in sneaked],
                  "evidenceElements": [selector_of(n) for n, _, _ in sneaked]}
    if rogue:
        sig[13] = {"detected": True, "severity": "High", "confidence": 0.94,
                   "proof": [f'Pre-ticked consent/marketing checkbox violates informed consent: "{k}" ({l})' for _, k, l in rogue],
                   "evidenceElements": [selector_of(n) for n, _, _ in rogue]}

    # 6 interface interference
    actions = [n for n in elements if _is_action(n) and is_visible(n)]
    cands = [b for b in actions if _btn_text(b) and len(_btn_text(b)) < 60
             and (ACCEPT_RE.search(_btn_text(b)) or DECLINE_RE.search(_btn_text(b)))]
    seen, disparities = set(), []
    for b in cands:
        anc, depth = b.parent, 0
        while anc is not None and anc.tag != "#root" and depth < 4:
            if id(anc) not in seen:
                items = [x for x in anc.elements() if _is_action(x) and is_visible(x)]
                if len(items) >= 2:
                    seen.add(id(anc))
                    if len(items) > 5:
                        break
                    for i in range(len(items) - 1):
                        b1, b2 = items[i], items[i + 1]
                        t1, t2 = _btn_text(b1), _btn_text(b2)
                        pair = (ACCEPT_RE.search(t1) and DECLINE_RE.search(t2)) or \
                               (ACCEPT_RE.search(t2) and DECLINE_RE.search(t1))
                        if pair and _asymmetric(b1, b2):
                            acc = b1 if ACCEPT_STRICT.search(t1) else b2
                            disparities.append((acc, b2 if acc is b1 else b1))
                            break
            anc, depth = anc.parent, depth + 1
        if len(disparities) >= 3:
            break
    if disparities:
        sig[6] = {"detected": True, "severity": "High", "confidence": 0.90,
                  "proof": [f'Visual asymmetry: "{_btn_text(a)[:40]}" is styled prominently while "{_btn_text(d)[:40]}" is muted or plain text.'
                            for a, d in disparities],
                  "evidenceElements": [selector_of(x) for pair in disparities for x in pair]}

    # 5 subscription trap (same heuristic as content.js)
    t = page_text_lower
    has_sub = "subscribe" in t or "membership" in t or "auto-renew" in t
    has_cancel = "cancel subscription" in t or "cancel membership" in t or "manage plan" in t
    if has_sub and not has_cancel and ("premium" in t or "pro plan" in t or "/month" in t):
        sig[5] = {"detected": True, "severity": "Medium", "confidence": 0.80,
                  "proof": ["Subscription options are prominently promoted, but zero self-service cancellation paths are discoverable on this page."],
                  "evidenceElements": ["body"]}

    # 7 strike-through prices
    strikes = [n for n in elements if (n.tag in ("del", "strike") or "line-through" in n.get("style").lower()) and is_visible(n)]
    if strikes:
        sig[7] = {"detected": True, "severity": "Medium", "confidence": 0.85,
                  "proof": [f"Found {len(strikes)} strike-through comparison price element(s) indicating potential price baiting."],
                  "evidenceElements": [selector_of(s) for s in strikes[:2]]}

    # 9 disguised ads
    ads = [n for n in elements
           if n.tag in ("span", "div", "a", "p", "small", "label", "em", "b", "i", "li", "h6")
           and all(c.tag == "#text" for c in n.children) and n.children
           and n.text_content().strip().lower() in ("sponsored", "advertisement", "ad") and is_visible(n)]
    if ads:
        sig[9] = {"detected": True, "severity": "Medium", "confidence": 0.85,
                  "proof": [f"Found {len(ads)} embedded ad label(s) styled natively within content feeds."],
                  "evidenceElements": [selector_of(a) for a in ads[:3]]}

    # 10 nagging (static approximation: fixed/absolute overlays with inline z-index)
    modals = []
    for n in elements:
        if n.tag == "div" and re.search(r"(modal|popup)", n.classes() + " " + n.get("id").lower()) and is_visible(n):
            st = _style(n)
            try:
                z = int(re.match(r"-?\d+", st.get("z-index", "0")).group(0))
            except (AttributeError, ValueError):
                z = 0
            if st.get("position") in ("fixed", "absolute") and z > 50:
                modals.append(n)
    if len(modals) >= 2:
        sig[10] = {"detected": True, "severity": "High", "confidence": 0.90,
                   "proof": [f"Detected {len(modals)} intrusive overlay modals obstructing interaction."],
                   "evidenceElements": [selector_of(m) for m in modals[:2]]}
    return sig


# ========================================================================= NLP
def run_nlp(text_nodes):
    out = []
    for idx, (text, parent) in enumerate(text_nodes):
        clean = text.strip()
        if len(clean) < 3:
            continue
        low = clean.lower()
        for g in NLP_GROUPS:
            phrase, conf = "", 0.0
            for p in g["patterns"]:
                m = p.search(clean)
                if m:
                    phrase, conf = m.group(0), 0.95
                    break
            if not phrase:
                for kw in g["keywords"]:
                    if kw in low:
                        phrase, conf = kw, 0.85
                        break
            if phrase:
                out.append({"ccpaId": g["ccpaId"], "categoryName": g["category"], "confidence": conf,
                            "matchedPhrase": phrase,
                            "originalSnippet": clean if len(clean) <= 100 else clean[:97] + "...",
                            "elementSelector": selector_of(parent)})
    return out


# ================================================================ fusion/scoring
def fuse(dom_signals, nlp_detections, page_url, page_title):
    reports = {}
    for cid, cat in CATEGORIES.items():
        reports[cid] = {"id": cat["id"], "key": cat["key"], "name": cat["name"], "description": cat["description"],
                        "weight": cat["weight"], "detected": False, "severity": "Low", "confidence": 0,
                        "proof": [], "evidenceElements": []}
    for cid, s in dom_signals.items():
        r = reports.get(cid)
        if r and s.get("detected"):
            r["detected"] = True
            r["confidence"] = max(r["confidence"], s.get("confidence", 0.85))
            r["severity"] = s.get("severity", "Medium")
            r["proof"].extend(s.get("proof", []))
            r["evidenceElements"].extend(s.get("evidenceElements", []))
    for d in nlp_detections:
        r = reports.get(d["ccpaId"])
        if not r:
            continue
        was = r["detected"]
        r["detected"] = True
        if was:
            r["confidence"] = min(0.99, r["confidence"] + 0.15)
            r["severity"] = "High"
        else:
            r["confidence"] = max(r["confidence"], d.get("confidence", 0.85))
            if r["severity"] == "Low":
                r["severity"] = "Medium"
        r["proof"].append(f'NLP flagged text: "{d["matchedPhrase"]}" in snippet "{d["originalSnippet"]}"')
        if d.get("elementSelector"):
            r["evidenceElements"].append(d["elementSelector"])
    for r in reports.values():
        r["proof"] = list(dict.fromkeys(r["proof"]))
        r["evidenceElements"] = list(dict.fromkeys(r["evidenceElements"]))

    count, wsum, wmax = 0, 0.0, 0.0
    for cid, cat in CATEGORIES.items():
        wmax += cat["weight"]
        if reports[cid]["detected"]:
            count += 1
            wsum += cat["weight"] * (reports[cid]["confidence"] or 0.8)
    composite = min(100, int(round((wsum / wmax) * 100 * 1.5)))
    level = "Low"
    msg = "This website appears largely compliant with fair design practices. Minimal or no manipulative design detected."
    if count >= 7 or composite >= 60 or (reports[5]["detected"] and reports[2]["detected"]):
        level = "High"
        msg = "High risk - this website shows a large number of patterns recognised as unfair trade practice under CCPA Guidelines, 2023. Proceed with strong caution."
    elif count >= 3 or composite >= 25:
        level = "Medium"
        msg = "Caution advised - this website uses several designs that may influence your decisions unfairly. Review each step carefully before purchase or sign-up."
    return {"appName": "PatternX", "url": page_url, "title": page_title, "riskLevel": level, "riskScore": count,
            "compositeScore": composite, "totalCategories": 13, "riskMessage": msg,
            "scanDate": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "results": [reports[i] for i in sorted(reports)]}


# ================================================================= static mode
def scan_html(html, page_url=""):
    root = parse_html(html)
    title = page_url or "Scanned Webpage"
    for n in root.elements():
        if n.tag == "title":
            t = n.text_content()
            if t:
                title = t
            break
    nodes = visible_text_nodes(root)
    page_text = " ".join(t for t, _ in nodes).lower()
    dom = run_structural_checks(root, page_text)
    nlp = run_nlp(nodes)
    report = fuse(dom, nlp, page_url, title)
    report["textNodesScanned"] = len(nodes)
    return report


def _decode(raw, content_type):
    m = re.search(r"charset=([\w-]+)", content_type or "", re.I)
    enc = m.group(1) if m else None
    if not enc:
        m = re.search(rb"<meta[^>]+charset=[\"']?([\w-]+)", raw[:4096], re.I)
        enc = m.group(1).decode("ascii", "ignore") if m else "utf-8"
    try:
        return raw.decode(enc, errors="replace")
    except LookupError:
        return raw.decode("utf-8", errors="replace")


def fetch_html(url, timeout=15):
    req = urllib.request.Request(url, headers={
        "User-Agent": UA,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-IN,en;q=0.9",
        "Accept-Encoding": "identity",
    })
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ssl.create_default_context()) as resp:
            raw = resp.read(MAX_HTML_BYTES + 1)
            ctype = resp.headers.get("Content-Type", "")
            final = resp.geturl()
    except urllib.error.HTTPError as e:
        if e.code in (401, 403, 429, 503):
            raise ScanError(_blocked_msg(e.code))
        raise ScanError(f"The site returned HTTP {e.code}.")
    except urllib.error.URLError as e:
        raise ScanError(f"Could not connect: {e.reason}")
    except (TimeoutError, OSError) as e:
        raise ScanError(f"Connection failed or timed out: {e}")
    if "html" not in ctype.lower() and "xml" not in ctype.lower() and ctype:
        raise ScanError(f"That URL is not a web page (content type: {ctype}).")
    return _decode(raw[:MAX_HTML_BYTES], ctype), final


def static_scan(url, timeout=15):
    t0 = time.time()
    html, final = fetch_html(url, timeout)
    report = scan_html(html, final)
    report["engine"] = "Static HTML (JavaScript not executed)"
    report["notes"] = ["Static mode only sees the HTML the server sends. Content added by JavaScript (many modern "
                       "shops) is not visible, so results can be lower than in the extension."]
    return _finish(report, t0)


# ================================================================ render mode
_render_lock = threading.Lock()
_render_state = {"checked": False, "ok": False, "channel": None, "error": ""}


def _read(name):
    with open(os.path.join(BASE_DIR, name), "r", encoding="utf-8") as f:
        return f.read()


def _launch(p):
    last = None
    for channel in ([_render_state["channel"]] if _render_state["ok"] else ["chrome", "msedge", None]):
        try:
            kw = {"headless": True}
            if channel:
                kw["channel"] = channel
            return p.chromium.launch(**kw), channel
        except Exception as e:  # browser not installed under that channel
            last = e
    raise ScanError("No Chrome/Edge/Chromium browser could be started for rendering: " + str(last).splitlines()[0])


def probe_renderer():
    """Called once at server start-up. Sets whether render mode is usable."""
    if _render_state["checked"]:
        return _render_state["ok"]
    _render_state["checked"] = True
    if os.environ.get("PATTERNX_RENDERER", "").lower() == "off":
        _render_state["error"] = "disabled by PATTERNX_RENDERER=off"
        return False
    try:
        from playwright.sync_api import sync_playwright
    except Exception:
        _render_state["error"] = "playwright package not installed"
        return False
    try:
        with sync_playwright() as p:
            browser, channel = _launch(p)
            browser.close()
        _render_state.update(ok=True, channel=channel)
        return True
    except Exception as e:
        _render_state["error"] = str(e).splitlines()[0]
        return False


def renderer_info():
    return {"available": _render_state["ok"], "channel": _render_state["channel"], "reason": _render_state["error"]}


def _blocked_msg(code):
    if code == 401:
        return ("This page needs you to be logged in (HTTP 401). The website cannot sign in for you. "
                "Open the page in your own browser and use the PatternX extension's \"Current Page\" scan.")
    if code == 429:
        return ("The site is limiting automated visits (HTTP 429). Wait a minute and try again, or open it in your "
                "browser and use the extension's \"Current Page\" scan.")
    return ("This site blocks automated scanners or needs a login (HTTP %d). Private pages (chats, accounts, "
            "checkouts) and big sites such as Amazon or claude.ai do this. Open the page in your own browser and "
            "use the PatternX extension's \"Current Page\" scan instead." % code)


def render_scan(url, timeout=30):
    from playwright.sync_api import sync_playwright, Error as PWError
    t0 = time.time()
    sources = [_read("scoring.js"), _read("nlp.js"), _read("content.js")]
    notes, partial = [], False
    with _render_lock:
        with sync_playwright() as p:
            browser, _ = _launch(p)
            try:
                ctx = browser.new_context(user_agent=UA, viewport={"width": 1366, "height": 900}, locale="en-IN")
                page = ctx.new_page()
                try:
                    resp = page.goto(url, wait_until="domcontentloaded", timeout=timeout * 1000)
                    if resp is not None and resp.status in (401, 403, 407, 429):
                        raise ScanError(_blocked_msg(resp.status))
                    if resp is not None and resp.status >= 400:
                        raise ScanError("The site returned HTTP %d, so there is no normal page to scan." % resp.status)
                except PWError as e:
                    msg = str(e).splitlines()[0]
                    if "Timeout" in msg:
                        partial = True
                        notes.append("The page did not finish loading in time; the content loaded so far was scanned.")
                    else:
                        raise ScanError("Could not open the site: " + msg.replace("Page.goto: ", ""))
                try:
                    page.wait_for_load_state("load", timeout=10000)
                except PWError:
                    if not partial:
                        partial = True
                        notes.append("The page was still loading after 10 s; the content loaded so far was scanned.")
                page.wait_for_timeout(1500)
                for src in sources:
                    page.evaluate(src)
                report = page.evaluate("window.PatternX_scanPage()")
            finally:
                browser.close()
    report["engine"] = "Headless browser render (same engine as the extension)"
    report["partial"] = partial
    report["notes"] = notes
    return _finish(report, t0)


# ===================================================================== entry
def _finish(report, t0):
    d = time.time() - t0
    report["scanDurationSec"] = f"{d:.2f}"
    report["scanDurationMs"] = int(d * 1000)
    return report


def scan_url(url, timeout=30, prefer_render=True):
    url = (url or "").strip()
    if not url:
        raise ScanError("Please enter a website URL.")
    if not re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*://", url):
        url = "https://" + url
    if not re.match(r"^https?://", url, re.I):
        raise ScanError("Only http:// and https:// websites can be scanned.")
    if prefer_render and _render_state["ok"]:
        try:
            return render_scan(url, timeout)
        except ScanError:
            raise
        except Exception as e:
            r = static_scan(url, min(timeout, 15))
            r["notes"].insert(0, "Renderer failed (" + str(e).splitlines()[0] + "); used static mode instead.")
            return r
    return static_scan(url, min(timeout, 15))


if __name__ == "__main__":
    import sys
    target = sys.argv[1] if len(sys.argv) > 1 else "https://example.com"
    probe_renderer()
    rep = scan_url(target)
    print(f"{rep['engine']}\nRisk: {rep['riskLevel']} | Patterns: {rep['riskScore']}/13 | Score {rep['compositeScore']} | {rep['scanDurationSec']}s")
    for r in rep["results"]:
        if r["detected"]:
            print(f"  - [{r['severity']}] Rule {r['id']} {r['name']}: {r['proof'][0][:110]}")
