// Dark mode. For every page rule that sets a colour, an override rule with the
// same selector goes into one <style> at the end of the document, so the cascade
// picks the same winner as before, now with dark colours. Inline styles are
// rewritten in place. Images are never touched.
const Dark = (() => {
  // The page's localStorage is synchronous, so the page never flashes the wrong theme.
  const STORAGE_KEY = "tsi-dark";

  // How each property uses its colour.
  const PROPS = {
    "background-color": "bg",
    "background-image": "bg", // gradients
    "box-shadow": "bg",
    color: "fg",
    fill: "fg",
    stroke: "fg",
    "caret-color": "fg",
    "text-decoration-color": "fg",
    "-webkit-text-fill-color": "fg",
    "border-top-color": "border",
    "border-right-color": "border",
    "border-bottom-color": "border",
    "border-left-color": "border",
    "outline-color": "border",
  };

  // A shorthand written with var() leaves its longhands empty, so rewrite the shorthand.
  const SHORTHANDS = {
    "background-color": ["background"],
    "background-image": ["background"],
    "border-top-color": ["border-top", "border-color", "border"],
    "border-right-color": ["border-right", "border-color", "border"],
    "border-bottom-color": ["border-bottom", "border-color", "border"],
    "border-left-color": ["border-left", "border-color", "border"],
    "outline-color": ["outline"],
    "text-decoration-color": ["text-decoration"],
  };

  // --- Colours ---------------------------------------------------------------

  const ctx = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
  const KEEP = /^(transparent|currentcolor|inherit|initial|unset|revert)$/i;
  const colorCache = new Map();

  // The dark version of a colour, or null if the text is not a colour we change.
  function darken(text, type) {
    const key = `${type} ${text}`;
    if (!colorCache.has(key)) {
      const isColor = !KEEP.test(text) && CSS.supports("color", text);
      colorCache.set(key, isColor ? format(transform(parse(text), type)) : null);
    }
    return colorCache.get(key);
  }

  function parse(color) {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    return [...toHsl(r / 255, g / 255, b / 255), a / 255];
  }

  function toHsl(r, g, b) {
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min;
    const s = d / chromaRange(l);
    if (max === r) return [((g - b) / d + (g < b ? 6 : 0)) * 60, s, l];
    if (max === g) return [((b - r) / d + 2) * 60, s, l];
    return [((r - g) / d + 4) * 60, s, l];
  }

  // The most chroma a colour of this lightness can have.
  const chromaRange = (l) => 1 - Math.abs(2 * l - 1);

  function transform([h, s, l, a], type) {
    let L = l;
    let S = s;
    if (type === "bg" && l >= 0.4) {
      // Pure white (cards) ends up a step above off-white (the page behind them).
      L = l > 0.99 ? 0.13 : 0.09 + (1 - l) * 0.5;
      // Pale tints are nearly 100% saturated in HSL: keep their chroma, not their saturation.
      S = Math.min(s, (2 * s * chromaRange(l)) / chromaRange(L));
    } else if (type === "fg" && l < 0.6) {
      L = 0.9 - l * 0.5;
      S = Math.min(s, 0.65);
    } else if (type === "border") {
      L = 0.22 + (1 - l) * 0.3;
    }
    return [h, S, L, a];
  }

  const format = ([h, s, l, a]) =>
    `hsl(${h.toFixed(0)} ${(s * 100).toFixed(1)}% ${(l * 100).toFixed(1)}% / ${+a.toFixed(3)})`;

  // --- Declarations ----------------------------------------------------------

  // Strings, url(), var(), colour functions, hex colours and words.
  const TOKEN =
    /"[^"]*"|'[^']*'|url\([^)]*\)|var\(\s*(--[\w-]+)\s*(?:,((?:[^()]|\([^()]*\))*))?\)|\b(?:rgb|hsl)a?\([^()]*\)|#[0-9a-f]{3,8}\b|\b[a-z]+\b/gi;

  // A variable may be used as any type, so --x gets a --tsi-bg--x, --tsi-fg--x
  // and --tsi-border--x copy, and each use points at the matching one.
  function rewrite(value, type) {
    return value.replace(TOKEN, (token, name, fallback) => {
      if (name) {
        const rest = fallback === undefined ? "" : `, ${rewrite(fallback.trim(), type)}`;
        return `var(--tsi-${type}${name}, var(${name}${rest}))`;
      }
      return darken(token, type) ?? token;
    });
  }

  // [property, value, priority] overrides for one declaration block.
  function overrides(style) {
    const out = new Map();
    const add = (source, target, type) => {
      const value = style.getPropertyValue(source);
      const dark = rewrite(value, type);
      if (dark !== value) out.set(target, [target, dark, style.getPropertyPriority(source)]);
    };
    for (const prop of style) {
      if (prop.startsWith("--")) {
        if (prop.startsWith("--tsi-")) continue;
        for (const type of ["bg", "fg", "border"]) add(prop, `--tsi-${type}${prop}`, type);
      } else if (PROPS[prop]) {
        const name = [prop, ...(SHORTHANDS[prop] ?? [])].find((p) => style.getPropertyValue(p));
        if (name && !out.has(name)) add(name, name, PROPS[prop]);
      }
    }
    return [...out.values()];
  }

  // --- Stylesheets -----------------------------------------------------------

  const overrideStyle = document.createElement("style");
  const sheetCache = new WeakMap(); // sheet -> { length, css }

  function rulesCss(rules, base) {
    let css = "";
    for (const rule of rules) {
      if (rule instanceof CSSKeyframesRule) continue;
      let body = "";
      if (rule.style && !(rule instanceof CSSFontFaceRule)) {
        for (const [prop, value, priority] of overrides(rule.style)) {
          body += `${prop}:${absoluteUrls(value, base)}${priority && " !important"};`;
        }
      }
      if (rule.cssRules) body += rulesCss(rule.cssRules, base);
      if (!body) continue;
      const header = rule.selectorText ?? rule.cssText.slice(0, rule.cssText.indexOf("{"));
      css += rule.constructor.name === "CSSNestedDeclarations" ? body : `${header}{${body}}`;
    }
    return css;
  }

  // The overrides live in the document, so urls relative to a stylesheet must be absolute.
  function absoluteUrls(value, base) {
    return value.replace(/url\(\s*(["']?)(?!data:|#)([^"')]+)\1\s*\)/gi, (match, _quote, url) => {
      try {
        return `url("${new URL(url, base).href}")`;
      } catch {
        return match;
      }
    });
  }

  function sheetCss(sheet) {
    let rules;
    try {
      rules = sheet.cssRules;
    } catch {
      return ""; // cross-origin: only Google Fonts, which sets no colours
    }
    let hit = sheetCache.get(sheet);
    if (hit?.length !== rules.length) {
      hit = { length: rules.length, css: rulesCss(rules, sheet.href || document.baseURI) };
      sheetCache.set(sheet, hit);
    }
    const media = sheet.media.mediaText;
    return hit.css && media ? `@media ${media}{${hit.css}}` : hit.css;
  }

  function scan() {
    const sheets = [...document.styleSheets].filter((s) => s.ownerNode !== overrideStyle && !s.disabled);
    const css = sheets.map(sheetCss).join("");
    if (overrideStyle.textContent !== css) overrideStyle.textContent = css;
    const root = document.documentElement;
    if (root.lastElementChild !== overrideStyle) root.append(overrideStyle);
  }

  // Many sheets can arrive at once: rebuild at most once per frame, before it paints.
  let scanQueued = false;

  function queueScan() {
    if (scanQueued) return;
    scanQueued = true;
    requestAnimationFrame(() => {
      scanQueued = false;
      if (on) scan();
    });
  }

  // --- Inline styles ---------------------------------------------------------

  const inline = new Map(); // element -> Map(property -> { original, priority, ours })

  function styleInline(el) {
    if (!el.style) return;
    for (const [prop, value, priority] of overrides(el.style)) {
      const current = el.style.getPropertyValue(prop);
      // A copy of a page variable: follow it when the page changes it.
      const isCopy = prop.startsWith("--tsi-");
      if (!isCopy && inline.get(el)?.get(prop)?.ours === current) continue; // dark already
      if (current !== value) el.style.setProperty(prop, value, priority);
      if (!inline.has(el)) inline.set(el, new Map());
      const ours = el.style.getPropertyValue(prop);
      inline.get(el).set(prop, { original: isCopy ? "" : current, priority, ours });
    }
  }

  function restoreInline() {
    for (const [el, applied] of inline) {
      for (const [prop, { original, priority, ours }] of applied) {
        if (el.style.getPropertyValue(prop) === ours) el.style.setProperty(prop, original, priority);
      }
    }
    inline.clear();
  }

  // --- Watching the page -----------------------------------------------------

  const SHEETS = "style, link[rel~=stylesheet]";
  const touchesSheets = (node) =>
    node.nodeType === 1 && node !== overrideStyle && (node.matches(SHEETS) || node.querySelector(SHEETS));

  const observer = new MutationObserver((records) => {
    let sheetsChanged = false;
    for (const { type, target, addedNodes, removedNodes } of records) {
      if (type === "attributes") {
        styleInline(target);
        continue;
      }
      if (target.nodeName === "STYLE" && target !== overrideStyle) sheetsChanged = true;
      for (const node of addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.hasAttribute("style")) styleInline(node);
        node.querySelectorAll("[style]").forEach(styleInline);
      }
      sheetsChanged ||= [...addedNodes, ...removedNodes].some(touchesSheets);
    }
    for (const el of inline.keys()) if (!el.isConnected) inline.delete(el);
    if (sheetsChanged) queueScan();
  });

  document.addEventListener(
    "load",
    (event) => {
      if (event.target.nodeName === "LINK") queueScan();
    },
    true
  );

  // --- On and off ------------------------------------------------------------

  let on = false;
  let onChange = () => {};

  function apply() {
    const next = localStorage.getItem(STORAGE_KEY) !== "off";
    if (next === on) return;
    on = next;
    document.documentElement.toggleAttribute("data-tsi-dark", on);
    if (on) {
      observer.observe(document, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["style"],
      });
      document.querySelectorAll("[style]").forEach(styleInline);
      scan();
    } else {
      observer.disconnect();
      overrideStyle.remove();
      restoreInline();
    }
    onChange();
  }

  function toggle() {
    localStorage.setItem(STORAGE_KEY, on ? "off" : "on");
    apply();
  }

  apply();
  // Keep other open tabs in step.
  window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEY) apply();
  });

  return { toggle, isOn: () => on, onChange: (fn) => (onChange = fn) };
})();
