import { describe, it, expect } from "vitest";
// The ego-linux renderer is a vendored .mjs module (see runtime/PATCHES.md).
// vitest loads it directly; the exports below are a test seam added alongside
// renderDocument, which is otherwise only reachable through a live CDP session.
import { renderDocument, stableLocator, topmostModal } from "../runtime/ego-linux/src/snapshot.mjs";
import type { DecodedDocument, RenderOptions, SnapshotRef } from "../runtime/ego-linux/src/snapshot.mjs";

// ── fixture ────────────────────────────────────────────────────────────────
// Shape mirrors decodeDocument()'s output so the renderer sees exactly what it
// sees at runtime: { nodes, children, byId, scrollX, scrollY, url }.

interface NodeSpec {
  parent?: number;
  nodeType?: number;
  tag?: string;
  value?: string;
  backendNodeId?: number;
  attributes?: Record<string, string>;
  bounds?: [number, number, number, number] | null;
  text?: string;
  clickable?: boolean;
  inputValue?: string;
  inputChecked?: boolean;
}

function decode(specs: NodeSpec[]): DecodedDocument {
  const nodes = specs.map((spec, index) => ({
    index,
    parent: spec.parent ?? -1,
    nodeType: spec.nodeType ?? 1,
    tag: spec.tag ?? "div",
    value: spec.value ?? "",
    backendNodeId: spec.backendNodeId ?? index + 1,
    attributes: spec.attributes ?? {},
    bounds: spec.bounds === undefined ? [0, 0, 100, 20] : spec.bounds,
    text: spec.text,
    clickable: spec.clickable ?? false,
    inputValue: spec.inputValue,
    inputChecked: spec.inputChecked ?? false,
    contentDocumentIndex: undefined,
  }));
  const children = new Map<number, number[]>();
  const byId = new Map<string, (typeof nodes)[number]>();
  nodes.forEach((node, index) => {
    if (node.parent >= 0) {
      if (!children.has(node.parent)) children.set(node.parent, []);
      children.get(node.parent)!.push(index);
    }
    if (node.attributes.id) byId.set(node.attributes.id, node);
  });
  return { nodes, children, byId, scrollX: 0, scrollY: 0, url: "https://example.test/" };
}

function render(specs: NodeSpec[], options: RenderOptions = {}) {
  const doc = decode(specs);
  const out: string[] = [];
  const refs: SnapshotRef[] = [];
  renderDocument(
    doc,
    [doc],
    { viewport: null, includeActionMarks: true, includeStableLocator: true, ...options },
    out,
    refs,
    0,
    new Set([0]),
  );
  return { lines: out, text: out.join("\n"), refs, doc };
}

const body = (children: NodeSpec[]): NodeSpec[] => [
  { tag: "body", backendNodeId: 1, bounds: [0, 0, 800, 600] },
  ...children,
];

// ── R1: unnamed controls (the defect this PR fixes) ────────────────────────
// An icon-only button — the shape every admin UI, editor and collaboration tool
// is full of — reaches the model as `button [ref=N, action=click]`: no name, no
// loc, nothing to address it by except a ref that renumbers on the next
// snapshot. These assertions pin the CURRENT behaviour so that the hint work
// has something that turns red if it is reverted.

describe("ego-linux snapshot — unnamed controls (R1)", () => {
  it("an icon-only button is named by the icon it renders", () => {
    const { text } = render(
      body([
        { parent: 0, tag: "button", backendNodeId: 2, bounds: [0, 0, 20, 20] },
        { parent: 1, tag: "svg", backendNodeId: 3, attributes: { class: "lucide lucide-trash-2" } },
        { parent: 2, tag: "use", backendNodeId: 4, attributes: { href: "#trash" } },
      ]),
    );
    expect(text).toContain('hint="icon:trash"');
  });

  it("an unnamed button with a test id gets both a hint and a loc", () => {
    const { text } = render(
      body([{ parent: 0, tag: "button", backendNodeId: 2, attributes: { "data-testid": "edit" } }]),
    );
    expect(text).toContain('hint="data-testid:edit"');
    expect(text).toContain("loc=testid:edit");
  });

  it("an unnamed button with data-testid keeps its testid locator", () => {
    const specs = body([
      { parent: 0, tag: "button", backendNodeId: 2, attributes: { "data-testid": "edit" } },
    ]);
    const { text, doc } = render(specs);
    expect(text).toContain("loc=testid:edit");
    // stableLocator is the resolver-facing half of the same decision.
    expect(stableLocator(doc, doc.nodes[1], "button", "")).toBe("testid:edit");
  });

  // Boundaries: a hint is a token cost paid on every snapshot line, so it must
  // never appear where the line is already self-describing, and must never grow
  // without a ceiling.
  it("a named control gets no hint", () => {
    const { text } = render(
      body([
        { parent: 0, tag: "button", backendNodeId: 2, attributes: { "data-testid": "save" } },
        { parent: 1, nodeType: 3, tag: "#text", value: "Save", text: "Save" },
      ]),
    );
    expect(text).toContain('button "Save"');
    expect(text).not.toContain("hint=");
  });

  it("an auto-generated id is neither hinted nor used as a locator", () => {
    const { text, doc } = render(
      body([
        { parent: 0, tag: "button", backendNodeId: 2, attributes: { id: "el-12" } },
        { parent: 1, tag: "img", backendNodeId: 3, attributes: { src: "/static/icons/avatar.png?v=2" } },
      ]),
    );
    // The id would change on the next render; the image stem will not.
    expect(text).toContain('hint="img:avatar"');
    expect(text).not.toContain("el-12");
    expect(stableLocator(doc, doc.nodes[1], "button", "")).toBeNull();
  });

  it("a row-context hint does NOT also become a locator", () => {
    // Measured on a 30-row table of icon-only row actions: a context-derived
    // `loc=css:button:in-text(...)` doubled the snapshot (4.4 kB → 12.1 kB) by
    // repeating the `in:` segment the hint already carries. A loc earns its
    // bytes only when it is short and stable, so the fallback stays a hint.
    const { text } = render(
      body([
        { parent: 0, tag: "table", backendNodeId: 2 },
        { parent: 1, tag: "tr", backendNodeId: 3 },
        { parent: 2, tag: "td", backendNodeId: 4 },
        { parent: 3, nodeType: 3, tag: "#text", value: "Blue mug", text: "Blue mug" },
        { parent: 2, tag: "td", backendNodeId: 6 },
        { parent: 5, tag: "button", backendNodeId: 7 },
      ]),
    );
    expect(text).toContain('hint="in:Blue mug"');
    expect(text).not.toContain("in-text(");
  });

  it("a hint longer than 80 characters is truncated with an ellipsis", () => {
    const longRow = "Line item description that is far too long to fit inline anywhere at all";
    const { text } = render(
      body([
        { parent: 0, tag: "table", backendNodeId: 2 },
        { parent: 1, tag: "tr", backendNodeId: 3 },
        { parent: 2, tag: "td", backendNodeId: 4 },
        { parent: 3, nodeType: 3, tag: "#text", value: longRow, text: longRow },
        { parent: 2, tag: "td", backendNodeId: 6 },
        { parent: 5, tag: "button", backendNodeId: 7 },
      ]),
    );
    const line = text.split("\n").find((entry) => entry.includes("ref=7"))!;
    const hint = line.match(/hint="([^"]*)"/)![1];
    expect(hint.length).toBeLessThanOrEqual(80);
    expect(hint.endsWith("…")).toBe(true);
  });

  it("the in: segment is omitted when there is no row, list item or article", () => {
    const { text } = render(
      body([
        { parent: 0, tag: "div", backendNodeId: 2 },
        { parent: 1, tag: "button", backendNodeId: 3, attributes: { "data-icon": "settings" } },
      ]),
    );
    expect(text).toContain('hint="icon:settings"');
    expect(text).not.toContain("in:");
  });

  // ── R7: trimming ────────────────────────────────────────────────────────
  // A snapshot is only cheap if the caller can ask for less. Both knobs report
  // what they cut — a silently shorter tree is worse than a long one, because
  // the reader cannot tell "the page ends here" from "I stopped looking".

  it("depth cuts the tree and reports it", () => {
    // Structural containers, so each level is actually rendered: a generic div
    // never emits a line and would leave the indent unchanged.
    const deep = body([
      { parent: 0, tag: "section", backendNodeId: 2 },
      { parent: 1, tag: "section", backendNodeId: 3 },
      { parent: 2, tag: "button", backendNodeId: 4, attributes: { "data-testid": "deep" } },
    ]);
    const full = render(deep);
    const cut = render(deep, { maxDepth: 1 });
    expect(cut.lines.length).toBeLessThan(full.lines.length);
    expect(full.text).toContain("ref=4");
    expect(cut.text).not.toContain("ref=4");
  });

  it("maxElements stops the list but still reports the real total", () => {
    const specs = body(
      Array.from({ length: 8 }, (_, i) => ({
        parent: 0,
        tag: "button",
        backendNodeId: 10 + i,
        attributes: { "data-testid": `action-${i}` },
      })),
    );
    const stats = { depthTruncated: false, elementsTruncated: false, total: 0, emitted: 0 };
    const doc = decode(specs);
    const out: string[] = [];
    const refs: SnapshotRef[] = [];
    renderDocument(doc, [doc], { viewport: null, maxElements: 3, stats }, out, refs, 0, new Set([0]));
    expect(out).toHaveLength(3);
    // The budget counts elements, and every one of the 8 is counted even though
    // only 3 lines were printed — "5 of 8" is information, "5" is a lie.
    expect(stats.total).toBe(8);
    expect(stats.elementsTruncated).toBe(true);
  });

  it("interactive:false keeps the containers that carry the visible text", () => {
    // Bare text nodes always render, so the gap is the CONTAINER: a role=status
    // region is neither interactive nor structural, and the default view drops
    // its line — leaving text that appears to hang off nothing, with no
    // indication of which part of the page it belongs to.
    const specs = body([
      { parent: 0, tag: "div", backendNodeId: 2, attributes: { role: "status" } },
      { parent: 1, nodeType: 3, tag: "#text", value: "All systems operational", text: "All systems operational" },
    ]);
    const lean = render(specs);
    const wide = render(specs, { interactiveOnly: false });
    expect(lean.text).not.toMatch(/^\s*status$/m);
    expect(wide.text).toMatch(/^\s*status$/m);
  });

  // ── R4: aria-modal scoping ──────────────────────────────────────────────
  // Everything behind a modal is inert: the page cannot be clicked there. A
  // snapshot that keeps numbering the background hands the model refs that look
  // actionable and are not (findings F7 — nothing read aria-modal at all).

  it("finds the topmost visible aria-modal dialog", () => {
    const doc = decode(
      body([
        { parent: 0, tag: "div", backendNodeId: 2 },
        { parent: 1, tag: "dialog", backendNodeId: 3, attributes: { "aria-modal": "true" } },
        { parent: 0, tag: "div", backendNodeId: 4 },
        { parent: 3, tag: "dialog", backendNodeId: 5, attributes: { "aria-modal": "true" } },
      ]),
    );
    // DOM order, last wins — not z-index and not nesting depth.
    expect(topmostModal(doc)?.backendNodeId).toBe(5);
  });

  it("ignores a hidden or non-dialog aria-modal", () => {
    const doc = decode(
      body([
        { parent: 0, tag: "dialog", backendNodeId: 2, attributes: { "aria-modal": "true" }, bounds: [0, 0, 0, 0] },
        { parent: 0, tag: "div", backendNodeId: 3, attributes: { "aria-modal": "true" } },
      ]),
    );
    expect(topmostModal(doc)).toBeNull();
  });

  it("scoping to the modal hides the nodes behind it", () => {
    const specs = body([
      { parent: 0, tag: "main", backendNodeId: 2 },
      { parent: 1, tag: "button", backendNodeId: 3, attributes: { "data-testid": "behind" } },
      { parent: 0, tag: "dialog", backendNodeId: 4, attributes: { "aria-modal": "true" } },
      { parent: 3, tag: "button", backendNodeId: 5, attributes: { "data-testid": "inside" } },
    ]);
    const doc = decode(specs);
    const modal = topmostModal(doc)!;
    const out: string[] = [];
    const refs: SnapshotRef[] = [];
    renderDocument(doc, [doc], { viewport: null }, out, refs, 0, new Set([0]), modal.index);
    const text = out.join("\n");
    expect(text).toContain("ref=5");
    // The background button is inert while the modal is up: numbering it would
    // hand back a ref that cannot be clicked.
    expect(text).not.toContain("ref=3");
  });

  it("a button with an accessible name is named and located by role", () => {
    const { text } = render(
      body([
        { parent: 0, tag: "button", backendNodeId: 2 },
        { parent: 1, nodeType: 3, tag: "#text", value: "Save", text: "Save" },
      ]),
    );
    expect(text).toContain('button "Save" [ref=2, loc=role:button[name=\'Save\'], action=click]');
  });
});
