import { createSessionResolver } from "./session.mjs";

/**
 * snapshot() — the semantic page view the agent reads.
 *
 * Contract (package/ego-browser/src/driver/observe.ts + browser-runtime.ts:309):
 *   snapshot(options) -> { content: string, refs: [{ backendNodeId, role, name }] }
 *
 * `refs` is the load-bearing half: browserSnapshotRefsToRefMap() keys the ref map
 * by String(backendNodeId), which is exactly what `@N` / `ref=N` resolve against.
 * CDP hands out backendNodeIds directly, so refs are reproduced faithfully.
 *
 * `content` is rebuilt rather than reproduced — the native snapshot is closed
 * source. One DOMSnapshot.captureSnapshot call returns every document (iframes
 * included, nested to any depth), each node's backendNodeId and attributes, and
 * the layout tree. That covers hierarchy, visibility and iframe piercing in a
 * single round trip; roles and accessible names are computed here.
 */

const SKIP_TAGS = new Set([
  "script", "style", "noscript", "head", "meta", "link", "title", "template", "br",
]);

const ROLE_BY_TAG = new Map(Object.entries({
  a: "link", button: "button", select: "combobox", textarea: "textbox",
  h1: "heading", h2: "heading", h3: "heading", h4: "heading", h5: "heading", h6: "heading",
  img: "img", nav: "navigation", main: "main", header: "banner", footer: "contentinfo",
  form: "form", ul: "list", ol: "list", li: "listitem", table: "table", tr: "row",
  td: "cell", th: "columnheader", dialog: "dialog", option: "option", summary: "button",
  details: "group", label: "label", fieldset: "group", legend: "legend", article: "article",
  section: "region", aside: "complementary", iframe: "iframe", video: "video", audio: "audio",
}));

const INPUT_TYPE_ROLE = new Map(Object.entries({
  button: "button", submit: "button", reset: "button", image: "button",
  checkbox: "checkbox", radio: "radio", range: "slider", file: "file-input",
  hidden: "hidden",
}));

/** Roles worth handing the agent a ref for. */
const INTERACTIVE_ROLES = new Set([
  "link", "button", "textbox", "checkbox", "radio", "combobox", "option", "slider",
  "tab", "menuitem", "menuitemcheckbox", "menuitemradio", "switch", "searchbox",
  "file-input", "spinbutton",
]);

/**
 * Roles whose accessible name comes from their own text content (ARIA's
 * "name from content"). Everything else — main, nav, form, region, list — is a
 * container: naming it would swallow the whole page into one string, and taking
 * that name as final would stop the walk before any child ever gets a ref.
 */
const NAME_FROM_CONTENT = new Set([
  "button", "link", "heading", "option", "tab", "menuitem", "menuitemcheckbox",
  "menuitemradio", "label", "legend", "switch",
]);

/** Roles that carry structure worth printing even without a ref. */
const STRUCTURAL_ROLES = new Set([
  "heading", "list", "listitem", "table", "row", "cell", "columnheader", "navigation",
  "main", "banner", "contentinfo", "form", "dialog", "article", "region", "complementary",
  "img", "label", "legend", "group", "iframe", "video", "audio",
]);

const MAX_NAME = 120;
const MAX_TEXT = 200;
// [local patch, see runtime/PATCHES.md] A hint is a *lead*, not a name: it has
// to fit inline on a line the model already reads, so it is capped well below
// MAX_NAME. An icon-only button with a 200-character ancestor row would
// otherwise cost more than the control it describes.
const MAX_HINT = 80;
const MAX_HINT_CONTEXT = 60;

function squash(value, limit = MAX_TEXT) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

/** RareBooleanData -> Set of node indices that are true. */
function rareBooleanSet(rare) {
  return new Set(rare?.index || []);
}

/** RareIntegerData / RareStringData -> Map of node index -> value. */
function rareMap(rare) {
  const map = new Map();
  const index = rare?.index || [];
  const value = rare?.value || [];
  for (let i = 0; i < index.length; i += 1) map.set(index[i], value[i]);
  return map;
}

function cssEscapeIdent(value) {
  return String(value).replace(/([^\w-])/g, "\\$1");
}

/** A document's nodes, decoded from the string table into a usable shape. */
function decodeDocument(document, strings) {
  const nodes = document.nodes;
  const count = nodes.nodeName?.length || 0;
  const str = (index) => (index === undefined || index < 0 ? "" : strings[index] || "");

  const contentDocumentIndex = rareMap(nodes.contentDocumentIndex);
  const clickable = rareBooleanSet(nodes.isClickable);
  const inputValue = rareMap(nodes.inputValue);
  const inputChecked = rareBooleanSet(nodes.inputChecked);

  const layoutBounds = new Map();
  const layoutText = new Map();
  const layout = document.layout || {};
  for (let i = 0; i < (layout.nodeIndex || []).length; i += 1) {
    const nodeIndex = layout.nodeIndex[i];
    layoutBounds.set(nodeIndex, layout.bounds?.[i]);
    const text = str(layout.text?.[i]);
    if (text) layoutText.set(nodeIndex, text);
  }

  const decoded = [];
  const children = new Map();
  const byId = new Map();

  for (let i = 0; i < count; i += 1) {
    const attributes = {};
    const flat = nodes.attributes?.[i] || [];
    for (let a = 0; a + 1 < flat.length; a += 2) {
      attributes[str(flat[a]).toLowerCase()] = str(flat[a + 1]);
    }
    const node = {
      index: i,
      parent: nodes.parentIndex?.[i] ?? -1,
      nodeType: nodes.nodeType?.[i],
      tag: str(nodes.nodeName?.[i]).toLowerCase(),
      value: str(nodes.nodeValue?.[i]),
      backendNodeId: nodes.backendNodeId?.[i],
      attributes,
      bounds: layoutBounds.get(i),
      text: layoutText.get(i),
      clickable: clickable.has(i),
      inputValue: inputValue.has(i) ? str(inputValue.get(i)) : undefined,
      inputChecked: inputChecked.has(i),
      contentDocumentIndex: contentDocumentIndex.get(i),
    };
    decoded.push(node);
    if (node.parent >= 0) {
      if (!children.has(node.parent)) children.set(node.parent, []);
      children.get(node.parent).push(i);
    }
    if (node.attributes.id) byId.set(node.attributes.id, node);
  }

  return {
    nodes: decoded,
    children,
    byId,
    scrollX: document.scrollOffsetX || 0,
    scrollY: document.scrollOffsetY || 0,
    url: str(document.documentURL),
  };
}

function roleOf(node) {
  const explicit = node.attributes.role;
  if (explicit) return explicit.trim().split(/\s+/)[0];
  if (node.tag === "input") {
    const type = (node.attributes.type || "text").toLowerCase();
    if (INPUT_TYPE_ROLE.has(type)) return INPUT_TYPE_ROLE.get(type);
    if (type === "search") return "searchbox";
    if (type === "number") return "spinbutton";
    return "textbox";
  }
  if (node.tag === "a") return node.attributes.href !== undefined ? "link" : "generic";
  if (node.attributes.contenteditable === "" || node.attributes.contenteditable === "true") {
    return "textbox";
  }
  return ROLE_BY_TAG.get(node.tag) || "generic";
}

/** Visible text of a subtree, used as the fallback accessible name. */
function subtreeText(doc, index, budget = MAX_NAME) {
  const parts = [];
  const walk = (current) => {
    if (parts.join(" ").length > budget) return;
    const node = doc.nodes[current];
    if (!node) return;
    if (node.nodeType === 3) {
      const text = node.text || node.value;
      if (text && text.trim()) parts.push(text.trim());
      return;
    }
    if (SKIP_TAGS.has(node.tag)) return;
    for (const child of doc.children.get(current) || []) walk(child);
  };
  walk(index);
  return squash(parts.join(" "), budget);
}

function accessibleName(doc, node, role) {
  const attrs = node.attributes;
  if (attrs["aria-label"]) return squash(attrs["aria-label"], MAX_NAME);
  if (attrs["aria-labelledby"]) {
    const labels = attrs["aria-labelledby"]
      .split(/\s+/)
      .map((id) => doc.byId.get(id))
      .filter(Boolean)
      .map((target) => subtreeText(doc, target.index));
    if (labels.length) return squash(labels.join(" "), MAX_NAME);
  }
  if (node.tag === "img") return squash(attrs.alt || "", MAX_NAME);
  if (node.tag === "input" || node.tag === "textarea" || node.tag === "select") {
    if (attrs.id) {
      for (const candidate of doc.nodes) {
        if (candidate.tag === "label" && candidate.attributes.for === attrs.id) {
          return subtreeText(doc, candidate.index);
        }
      }
    }
    // A wrapping <label> is the other half of the native label association.
    let parent = node.parent;
    while (parent >= 0) {
      const ancestor = doc.nodes[parent];
      if (!ancestor) break;
      if (ancestor.tag === "label") return subtreeText(doc, ancestor.index);
      parent = ancestor.parent;
    }
    return squash(attrs.placeholder || attrs.title || attrs.name || "", MAX_NAME);
  }
  if (role === "iframe") return squash(attrs.title || attrs.name || "", MAX_NAME);
  if (NAME_FROM_CONTENT.has(role)) return subtreeText(doc, node.index);
  // Containers are named only by an explicit label, never by their contents.
  return squash(attrs.title || "", MAX_NAME);
}

/**
 * [local patch, see runtime/PATCHES.md] Derive a *lead* for a control whose
 * accessible name is empty.
 *
 * An icon-only button (every admin UI, editor and collaboration tool is full of
 * them) reaches the model as `button [ref=7, action=click]` — nothing to
 * recognise it by and nothing to re-find it by once `@7` renumbers. The
 * information that would identify it is already in the decoded document, so the
 * fix costs zero extra CDP round trips: look at what is inside the control
 * (icon / image), then at what identifies it (test id / name / id), then at
 * where it sits (the row, list item or article around it).
 *
 * A hint is NOT the accessible name and is never treated as one by the
 * resolver — it is printed as `hint="…"` alongside the line. The one place it
 * feeds back into addressing is stableLocator(), where an unnamed node with a
 * data-testid can finally produce a loc instead of falling back to a ref.
 *
 * Segments are joined with `; ` in the order icon → img → identity → context;
 * a missing segment is skipped, and the whole thing is capped at MAX_HINT.
 */
function hintFor(doc, node, role, name) {
  // A named control needs no hint: its name already identifies it, and adding
  // one would inflate every snapshot line on the page.
  if (name) return "";

  const attrs = node.attributes || {};
  const segments = [];

  const icon = iconHint(doc, node);
  if (icon) segments.push(`icon:${icon}`);

  const image = imageHint(doc, node);
  if (image) segments.push(`img:${image}`);

  const identity = identityHint(attrs);
  if (identity) segments.push(identity);

  const context = contextHint(doc, node);
  if (context) segments.push(`in:${context}`);

  if (!segments.length) return "";
  const hint = segments.join("; ");
  return hint.length > MAX_HINT ? `${hint.slice(0, MAX_HINT - 1)}…` : hint;
}

/**
 * The icon a control renders, in the three shapes that actually appear in the
 * wild: a sprite reference (`<svg><use href="#trash">`), a standalone svg with
 * its own id, and an icon font whose class names the glyph (`lucide-trash`,
 * `fa-times`). These are the only names an icon-only button has.
 */
function iconHint(doc, node) {
  // An icon font or a sprite wrapper often puts the marker on the control
  // itself rather than on a child element.
  const own = node.attributes || {};
  if (own["data-icon"]) return own["data-icon"];
  const ownClass = classIconName(own.class);
  if (ownClass) return ownClass;

  let fallback = "";
  const scan = (current, budget) => {
    if (budget <= 0) return "";
    for (const child of doc.children.get(current) || []) {
      const child_node = doc.nodes[child];
      if (!child_node) continue;
      const childAttrs = child_node.attributes || {};
      if (child_node.tag === "use") {
        // <use href="#trash"> or xlink:href — the fragment is the glyph name.
        const href = childAttrs.href || childAttrs["xlink:href"] || "";
        const fragment = href.includes("#") ? href.slice(href.indexOf("#") + 1) : "";
        if (fragment) return fragment;
      }
      if (child_node.tag === "svg" && childAttrs.id) return childAttrs.id;
      const declared = childAttrs["data-icon"];
      if (declared) return declared;
      const classIcon = classIconName(childAttrs.class);
      if (classIcon && !fallback) fallback = classIcon;
      const deeper = scan(child, budget - 1);
      if (deeper) return deeper;
    }
    return "";
  };
  return scan(node.index, 3) || fallback;
}

/** `lucide-trash-2 icon` / `fa-solid fa-times` → `trash-2` / `times`. */
function classIconName(className) {
  if (!className) return "";
  for (const token of String(className).split(/\s+/)) {
    const match = token.match(/^(?:lucide|fa|fas|far|fab|icon)-(.+)$/);
    if (match && match[1]) return match[1];
  }
  return "";
}

/** An <img> inside the control: its file name is the closest thing to a name. */
function imageHint(doc, node) {
  for (const child of doc.children.get(node.index) || []) {
    const child_node = doc.nodes[child];
    if (!child_node || child_node.tag !== "img") continue;
    const src = (child_node.attributes || {}).src || "";
    if (!src) continue;
    const file = src.split(/[?#]/)[0].split("/").pop() || "";
    const stem = file.replace(/\.[a-z0-9]+$/i, "");
    if (stem) return stem;
  }
  return "";
}

/** Attributes that survive a rebuild of the page, most specific first. */
const IDENTITY_ATTRS = ["data-testid", "data-test", "name", "id"];

/** Tags that identify a control's neighbourhood, nearest ancestor first. */
const CONTEXT_TAGS = new Set(["tr", "li", "article"]);

/**
 * A generated id (`el-1`, `node_42`, `1234`) identifies nothing across
 * snapshots: it is minted per render by the framework, so a locator built from
 * it is exactly as unstable as the `@N` it was supposed to replace.
 */
function looksGenerated(value) {
  const text = String(value).trim();
  if (text.length < 4) return true;
  return /^(?:el|node|root)?[-_]?\d+$/i.test(text);
}

/** Attributes that survive a rebuild of the page, most specific first. */
function identityHint(attrs) {
  for (const attr of IDENTITY_ATTRS) {
    const value = attrs[attr];
    if (!value) continue;
    if (looksGenerated(value)) continue;
    return `${attr}:${String(value).trim()}`;
  }
  return "";
}

/** The nearest row / list item / article, which is what tells two icons apart. */
function contextHint(doc, node) {
  let parent = node.parent;
  while (parent >= 0) {
    const ancestor = doc.nodes[parent];
    if (!ancestor) break;
    if (ancestor.tag === "tr" || ancestor.tag === "li" || ancestor.tag === "article") {
      // subtreeText walks the whole ancestor, which includes the control
      // itself; that is fine (it has no text of its own — that is why we are
      // here) and it is bounded by the budget.
      const text = subtreeText(doc, ancestor.index, MAX_HINT_CONTEXT);
      if (text) return text;
      return "";
    }
    parent = ancestor.parent;
  }
  return "";
}

/** Most stable `loc=` the resolver (locator-query.ts) can re-find this node by. */
function stableLocator(doc, node, role, name) {
  const attrs = node.attributes;
  if (attrs["data-testid"]) return `testid:${attrs["data-testid"]}`;
  // [local patch, see runtime/PATCHES.md] The auto-generated id check has to
  // happen HERE, not only in identityHint: `el-12` passed the old
  // /^[A-Za-z][\w-]*$/ test, so an icon-only button was handed a locator that
  // changes on every render — worse than no locator, because it looks stable.
  if (attrs.id && /^[A-Za-z][\w-]*$/.test(attrs.id) && !looksGenerated(attrs.id)) {
    return `css:#${cssEscapeIdent(attrs.id)}`;
  }
  if (role === "link" && attrs.href) return `href:${attrs.href}`;
  if (attrs.placeholder) return `placeholder:${attrs.placeholder}`;
  if (attrs["data-test"]) return `css:[data-test="${attrs["data-test"]}"]`;
  if (name && INTERACTIVE_ROLES.has(role)) return `role:${role}[name='${name.replace(/'/g, "\\'")}']`;
  if (attrs.name) return `css:${node.tag}[name="${attrs.name}"]`;
  // [local patch, see runtime/PATCHES.md] Last resort for a control that has no
  // name and no attribute to be found by: its identity in the document is the
  // row/list item/article it sits in, so that is what the locator names. This is
  // the whole point of R1 — "unnamed ⇒ only @N" becomes "unnamed ⇒ a loc".
  // Measured: a context-derived loc duplicates the `in:` segment the hint
  // already carries, and on a table of icon-only row actions it doubled the
  // snapshot (4.4 kB → 12.1 kB on a 30-row fixture). A loc is only worth its
  // bytes when it is SHORT and stable — which is exactly the testid / id /
  // data-test cases above. Anything else keeps `@N` plus the hint, and the
  // model can re-find it by reading the row.
  return null;
}

/**
 * [local patch, see runtime/PATCHES.md] R4 — the topmost visible aria-modal.
 *
 * When a dialog is modal, everything behind it is inert: the page cannot be
 * clicked there, so a snapshot that keeps numbering the background hands the
 * model refs that look actionable and are not. Nothing in this file read
 * aria-modal at all (findings F7).
 *
 * "Topmost" is DOM order, last wins — not z-index and not nesting depth. Those
 * two are guesses about how a page was styled; document order is the one thing
 * assistive technology and the page itself both agree on, and a modal opened
 * later is appended later.
 *
 * Visible means it has a non-empty layout box, the same test the walk uses for
 * every other node. An aria-modal dialog that is display:none is not on screen
 * and must not scope anything.
 */
function topmostModal(doc) {
  let found = null;
  for (const node of doc.nodes) {
    if (node.nodeType !== 1) continue;
    const attrs = node.attributes || {};
    if (attrs["aria-modal"] !== "true") continue;
    const tag = node.tag;
    const role = attrs.role || "";
    if (tag !== "dialog" && tag !== "alertdialog" && role !== "dialog" && role !== "alertdialog") continue;
    if (attrs["aria-hidden"] === "true") continue;
    const box = node.bounds;
    if (!box || !(box[2] > 0) || !(box[3] > 0)) continue;
    found = node;
  }
  return found;
}

function intersectsViewport(bounds, viewport) {
  if (!bounds || !viewport) return true;
  const [x, y, width, height] = bounds;
  return (
    x + width >= viewport.x &&
    y + height >= viewport.y &&
    x <= viewport.x + viewport.width &&
    y <= viewport.y + viewport.height
  );
}

function renderDocument(doc, documents, options, out, refs, depth, seenDocs, rootIndex) {
  const { viewport, includeActionMarks, includeStableLocator } = options;
  // [local patch, see runtime/PATCHES.md] R7 trimming. `maxDepth` is a hard
  // ceiling on how deep the rendered tree goes; `interactiveOnly === false`
  // keeps visible text as well, which is the "what does this page SAY"
  // question as opposed to "what can I click". Both are reported through
  // `stats`, never applied silently.
  const maxDepth = Number.isInteger(options.maxDepth) && options.maxDepth > 0 ? options.maxDepth : 0;
  const interactiveOnly = options.interactiveOnly !== false;
  const stats = options.stats || { depthTruncated: false };
  // Element budget. The ego renderer had none: a deep page produced however
  // many lines it produced, and the only ceiling in the codebase
  // (MAX_REPORT_ELEMENTS) lived on a different read path entirely. Counting is
  // separate from emitting so the reply can report the REAL total instead of
  // the number that fit.
  const maxElements =
    Number.isInteger(options.maxElements) && options.maxElements > 0 ? options.maxElements : 0;
  stats.total = stats.total || 0;
  stats.emitted = stats.emitted || 0;
  stats.elementsTruncated = stats.elementsTruncated || false;
  // R3: the rendered line per element, so a later snapshot can answer "did this
  // one change" instead of only "did it appear or disappear".
  if (!stats.lines) stats.lines = new Map();

  const emit = (indent, line) => out.push(`${"  ".repeat(indent)}${line}`);

  const walk = (index, indent) => {
    const node = doc.nodes[index];
    if (!node) return;

    if (node.nodeType === 3) {
      const text = squash(node.text || node.value);
      // Text only counts as rendered when it made it into the layout tree, and
      // it answers to the same viewport scope as an element does. Skipping this
      // check meant `only_within_viewport` still emitted every paragraph below
      // the fold — on a text-heavy page that is most of the content, which is
      // why scoping the view saved so much less than it looked like it should.
      if (
        text &&
        node.text !== undefined &&
        intersectsViewport(node.bounds, viewport)
      ) {
        emit(indent, `text: ${text}`);
      }
      return;
    }
    if (node.nodeType !== 1) {
      for (const child of doc.children.get(index) || []) walk(child, indent);
      return;
    }
    if (SKIP_TAGS.has(node.tag)) return;
    if (node.attributes["aria-hidden"] === "true") return;

    const role = roleOf(node);
    if (role === "hidden") return;

    const rendered = node.bounds && node.bounds[2] > 0 && node.bounds[3] > 0;
    const inScope = rendered && intersectsViewport(node.bounds, viewport);

    // An iframe is a document boundary: recurse into its content document so
    // nested frames appear inline in one tree.
    if (node.contentDocumentIndex !== undefined) {
      const childDoc = documents[node.contentDocumentIndex];
      if (childDoc && !seenDocs.has(node.contentDocumentIndex)) {
        seenDocs.add(node.contentDocumentIndex);
        const name = accessibleName(doc, node, role);
        emit(indent, `iframe${name ? ` "${name}"` : ""} [url=${childDoc.url}]`);
        renderDocument(childDoc, documents, options, out, refs, indent + 1, seenDocs);
        return;
      }
    }

    const interactive =
      INTERACTIVE_ROLES.has(role) ||
      node.clickable ||
      node.attributes.onclick !== undefined ||
      node.attributes.tabindex !== undefined;

    // Depth ceiling: the node itself still renders (the caller asked to see
    // this level), but nothing below it does. Recorded so the reply can say
    // the tree was cut rather than pretend it ended here.
    const atDepthLimit = maxDepth > 0 && indent >= maxDepth;
    if (atDepthLimit) stats.depthTruncated = true;
    // interactiveOnly === false widens the emit test to anything with visible
    // text, matching the "visible text and status text" the reference tool
    // keeps when its interaction filter is off.
    const hasVisibleText = !interactiveOnly && node.nodeType === 1 && subtreeText(doc, index, MAX_TEXT) !== '';
    const shouldEmit =
      inScope && (interactive || STRUCTURAL_ROLES.has(role) || hasVisibleText);
    const addressable = interactive && node.backendNodeId !== undefined;

    // Being addressable is a different question from being on screen. An
    // interactive node joins the refMap wherever it sits, so `@N` still
    // resolves for something below the fold; only the rendered line stays
    // viewport-scoped. Tying the two together is what made
    // `scope: only_within_viewport` hand back "Unknown ref" for everything it
    // had scrolled past, forcing a choice between a cheap snapshot and usable
    // refs. The extra work is one bounded accessible-name walk per off-screen
    // interactive node, over a document that is already decoded in memory —
    // no additional CDP round trip, and full_page is unaffected because every
    // node is in scope there anyway.
    const name =
      shouldEmit || addressable ? accessibleName(doc, node, role) : "";
    if (addressable) {
      refs.push({ backendNodeId: node.backendNodeId, role, name });
    }

    if (shouldEmit) stats.total += 1;
    const withinBudget = shouldEmit && (maxElements === 0 || stats.emitted < maxElements);
    if (shouldEmit && !withinBudget) stats.elementsTruncated = true;
    if (withinBudget) {
      stats.emitted += 1;
      const marks = [];

      if (addressable) {
        marks.push(`ref=${node.backendNodeId}`);
      }
      if (includeStableLocator) {
        const locator = stableLocator(doc, node, role, name);
        if (locator) marks.push(`loc=${locator}`);
      }
      // [local patch, see runtime/PATCHES.md] Only unnamed CONTROLS pay for a
      // hint: a structural cell inherits "in:<row text>" from the same rule and
      // would print the row twice, which is the token inflation this change is
      // supposed to avoid. A fully-labelled page renders byte-identically.
      const hint = interactive ? hintFor(doc, node, role, name) : "";
      if (hint) marks.push(`hint="${hint}"`);
      if (role === "link" && node.attributes.href) marks.push(`url=${node.attributes.href}`);
      if (includeActionMarks && interactive) {
        marks.push(role === "textbox" || role === "searchbox" ? "action=type" : "action=click");
      }
      if (node.inputValue) {
        // [local patch, see runtime/PATCHES.md] Never echo a password field's
        // value into the semantic tree: this text goes to the model and the
        // session log, and browser autofill can put a real credential in it.
        // Mask instead of omitting so the line still shows the field has content.
        const isPassword =
          node.tag === "input" &&
          String(node.attributes?.type || "").toLowerCase() === "password";
        marks.push(`value=${isPassword ? "********" : squash(node.inputValue, 40)}`);
      }
      if (node.inputChecked) marks.push("checked");
      if (node.attributes.disabled !== undefined) marks.push("disabled");

      const heading = node.tag.match(/^h([1-6])$/);
      const label = heading ? `heading${heading[1]}` : role;
      const suffix = marks.length ? ` [${marks.join(", ")}]` : "";
      const rendered = `${label}${name ? ` "${name}"` : ""}${suffix}`;
      emit(indent, rendered);
      if (node.backendNodeId !== undefined) stats.lines.set(node.backendNodeId, rendered);

      // A name-from-content node has already printed its whole subtree as its
      // name; recursing would repeat it. Containers must never take this path —
      // their children are where the refs live.
      if (name && NAME_FROM_CONTENT.has(role) && subtreeText(doc, index) === name) {
        return;
      }
    }

    if (atDepthLimit) return;
    const nextIndent = shouldEmit ? indent + 1 : indent;
    for (const child of doc.children.get(index) || []) walk(child, nextIndent);
  };

  // A modal scopes the render to its own subtree (R4); everything else starts at
  // the document root as before.
  walk(rootIndex ?? 0, depth);
}

// [local patch, see runtime/PATCHES.md] Test seam only: the renderer is a pure
// function of a decoded document, but nothing could reach it because only the
// CDP-bound API was exported. Exporting it changes no behaviour and lets
// tests/ego-linux-snapshot.test.ts drive renderDocument against fixtures
// instead of a live browser.
export { renderDocument, accessibleName, stableLocator, decodeDocument, topmostModal };

export function createSnapshotApi(cdp, { listTabs }) {
  // Snapshot whatever page the harness is actually driving: observation and
  // action drifting apart reads as an empty snapshot. See session.mjs.
  const sessionForActiveTab = createSessionResolver(cdp, {
    listTabs,
    op: "snapshot",
  });

  return {
    async snapshot(options = {}) {
      const sessionId = await sessionForActiveTab();
      const scope = options.scope ?? "full_page";

      let viewport = null;
      if (scope === "only_within_viewport") {
        const metrics = await cdp.call("Page.getLayoutMetrics", {}, sessionId);
        const visual = metrics.cssVisualViewport || metrics.visualViewport;
        if (visual) {
          viewport = {
            x: visual.pageX ?? 0,
            y: visual.pageY ?? 0,
            width: visual.clientWidth ?? 0,
            height: visual.clientHeight ?? 0,
          };
        }
      }

      const captured = await cdp.call(
        "DOMSnapshot.captureSnapshot",
        { computedStyles: [], includeDOMRects: false, includePaintOrder: false },
        sessionId,
      );

      const strings = captured.strings || [];
      const documents = (captured.documents || []).map((document) =>
        decodeDocument(document, strings),
      );
      if (!documents.length) return { content: "", refs: [] };

      const out = [];
      const refs = [];
      // R4: a modal scopes the view to itself. An explicit scope (anything but
      // the default full_page) or an explicit root is the caller saying what
      // they want, and is never overridden.
      const explicitScope = options.scope !== undefined && options.scope !== "full_page";
      const modal = explicitScope || options.root !== undefined ? null : topmostModal(documents[0]);
      // [local patch, see runtime/PATCHES.md] R7 trimming reaches the renderer
      // through these two options; `stats` is how the cut gets reported back.
      const stats = { depthTruncated: false, elementsTruncated: false, total: 0, emitted: 0, lines: new Map() };
      renderDocument(
        documents[0],
        documents,
        {
          viewport,
          includeActionMarks: options.includeActionMarks ?? true,
          includeStableLocator: options.includeStableLocator ?? true,
          maxDepth: options.depth,
          interactiveOnly: options.interactive,
          maxElements: options.maxElements,
          stats,
        },
        out,
        refs,
        0,
        new Set([0]),
        // The modal's own subtree only: everything outside it is inert, so
        // numbering it would hand back refs that cannot be acted on.
        modal === null ? undefined : modal.index,
      );

      // `truncated` is reported, never implied: an empty tail with no reason is
      // indistinguishable from a page that really ends there.
      const truncatedReason = stats.depthTruncated
        ? "depth"
        : stats.elementsTruncated
          ? "maxElements"
          : "";
      return {
        content: out.join("\n"),
        refs,
        lines: stats.lines,
        ...(truncatedReason
          ? { truncated: true, truncatedReason, total: stats.total, emitted: stats.emitted }
          : { total: stats.total }),
      };
    },
  };
}
