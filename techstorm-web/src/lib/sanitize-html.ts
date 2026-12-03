/**
 * Strict allowlist HTML sanitizer for Jupyter / Pandas DataFrame `_repr_html_()` output.
 * Eliminates stored XSS vectors (<script>, <style>, <iframe>, <svg>, on* handlers, javascript: URLs).
 */

const ALLOWED_TAGS = new Set([
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
  "caption",
  "colgroup",
  "col",
  "div",
  "span",
  "p",
  "pre",
  "code",
  "b",
  "strong",
  "i",
  "em",
  "br",
  "hr",
  "ul",
  "ol",
  "li",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
]);

const ALLOWED_ATTRS = new Set([
  "class",
  "colspan",
  "rowspan",
  "scope",
  "title",
  "dir",
  "border",
]);

function escapeFallback(html: string): string {
  return html
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeNode(node: Node, targetDoc: Document): Node | null {
  if (node.nodeType === Node.TEXT_NODE) {
    return targetDoc.createTextNode(node.textContent || "");
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }

  const el = node as Element;
  const tagName = el.tagName.toLowerCase();

  // Drop active/dangerous subtrees completely
  if (
    tagName === "script" ||
    tagName === "style" ||
    tagName === "iframe" ||
    tagName === "object" ||
    tagName === "embed" ||
    tagName === "svg" ||
    tagName === "math" ||
    tagName === "template" ||
    tagName === "noscript"
  ) {
    return null;
  }

  if (!ALLOWED_TAGS.has(tagName)) {
    const fragment = targetDoc.createDocumentFragment();
    Array.from(el.childNodes).forEach((child) => {
      const cleanChild = sanitizeNode(child, targetDoc);
      if (cleanChild) fragment.appendChild(cleanChild);
    });
    return fragment;
  }

  const cleanEl = targetDoc.createElement(tagName);
  for (const attr of Array.from(el.attributes)) {
    const attrName = attr.name.toLowerCase();
    if (!ALLOWED_ATTRS.has(attrName)) continue;
    const val = attr.value;
    if (/javascript:|data:|vbscript:/i.test(val)) continue;
    cleanEl.setAttribute(attrName, val);
  }

  Array.from(el.childNodes).forEach((child) => {
    const cleanChild = sanitizeNode(child, targetDoc);
    if (cleanChild) cleanEl.appendChild(cleanChild);
  });

  return cleanEl;
}

export function sanitizeNotebookHtml(rawHtml: string | null | undefined): string {
  if (!rawHtml || typeof rawHtml !== "string") return "";

  if (typeof window === "undefined" || typeof DOMParser === "undefined") {
    return escapeFallback(rawHtml);
  }

  try {
    const parser = new DOMParser();
    const parsed = parser.parseFromString(rawHtml, "text/html");
    const outDoc = document.implementation.createHTMLDocument("");
    const container = outDoc.createElement("div");

    Array.from(parsed.body.childNodes).forEach((child) => {
      const clean = sanitizeNode(child, outDoc);
      if (clean) container.appendChild(clean);
    });

    return container.innerHTML;
  } catch {
    return escapeFallback(rawHtml);
  }
}
