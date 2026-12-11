const DANGEROUS_BLOCK_RE =
  /<\s*(script|style|foreignObject|iframe|object|embed|applet)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi;
const DANGEROUS_TAG_RE =
  /<\s*\/?\s*(?:script|style|use|image|animate|set|feImage|foreignObject|iframe|object|embed|applet|link|meta|base)\b[^>]*>/gi;
const EVENT_ATTR_RE = /[\s/]+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;
const DANGEROUS_URI_RE =
  /(?:javascript:|vbscript:|data:\s*text\/html|data:\s*image\/svg\+xml|&#|https?:|\/\/)/i;
const DANGEROUS_URI_ATTR_RE =
  /\b(?:href|xlink:href|src|style)\s*=\s*(?:"[^"]*(?:javascript:|vbscript:|data:(?:\s*)text\/html|data:(?:\s*)image\/svg\+xml|&#|https?:|\/\/)[^"]*"|'[^']*(?:javascript:|vbscript:|data:(?:\s*)text\/html|data:(?:\s*)image\/svg\+xml|&#|https?:|\/\/)[^']*'|[^\s>]*?(?:javascript:|vbscript:|data:text\/html|data:image\/svg\+xml|&#|https?:|\/\/)[^\s>]*)/gi;

const BLOCKED_SVG_TAGS = new Set([
  "script",
  "style",
  "use",
  "image",
  "animate",
  "animatemotion",
  "animatetransform",
  "set",
  "feimage",
  "foreignobject",
  "iframe",
  "object",
  "embed",
  "applet",
  "link",
  "meta",
  "base",
  "a",
]);

function scrubWithRegex(input: string): string {
  let prev = input;
  for (let i = 0; i < 5; i++) {
    const next = prev
      .replace(DANGEROUS_BLOCK_RE, "")
      .replace(DANGEROUS_TAG_RE, "")
      .replace(EVENT_ATTR_RE, "")
      .replace(DANGEROUS_URI_ATTR_RE, "");
    if (next === prev) return next;
    prev = next;
  }
  return prev;
}

/**
 * Strips any scriptable elements, inline event handlers, and external/active URIs
 * from pack SVG markup while preserving pure vector geometry & gradients.
 */
export function sanitizeSvgMarkup(raw: string): string {
  if (!raw) return "";
  const preCleaned = scrubWithRegex(raw);
  if (typeof DOMParser === "undefined") {
    return preCleaned;
  }
  try {
    const doc = new DOMParser().parseFromString(
      `<svg xmlns="http://www.w3.org/2000/svg">${preCleaned}</svg>`,
      "image/svg+xml"
    );
    if (doc.querySelector("parsererror")) {
      return preCleaned;
    }
    const root = doc.documentElement;
    const elements = Array.from(root.querySelectorAll("*"));
    for (const el of elements) {
      const tag = el.localName.toLowerCase();
      if (BLOCKED_SVG_TAGS.has(tag)) {
        el.remove();
        continue;
      }
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        if (name.startsWith("on")) {
          el.removeAttribute(attr.name);
        } else if (
          (name === "href" || name === "xlink:href" || name === "src" || name === "style") &&
          DANGEROUS_URI_RE.test(attr.value)
        ) {
          el.removeAttribute(attr.name);
        }
      }
    }
    return root.innerHTML;
  } catch {
    return preCleaned;
  }
}

const CSS_DANGER_RE =
  /@import\b|expression\s*\(|javascript:|vbscript:|<\/style|\\[0-9a-f]{1,6}\s*|url\(\s*['"]?\s*(?:https?:|\/\/|data:(?:\s*)text\/html)/gi;

/**
 * Ensures pack stylesheets contain only safe styling & inline SVG data URIs
 * without external network requests, CSS expressions, escapes, or style tag escapes.
 */
export function sanitizePackCss(raw: string): string {
  if (!raw) return "";
  return raw.replace(CSS_DANGER_RE, "/* blocked */");
}
