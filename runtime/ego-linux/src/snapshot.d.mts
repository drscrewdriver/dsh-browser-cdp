// [local patch, see runtime/PATCHES.md] Type declarations for the renderer's
// test seam. snapshot.mjs is plain JS, so without this the test that drives it
// would need a ts-expect-error and lose checking on the very functions it is
// pinning. Declarations only — no runtime behaviour lives here.

export interface DecodedNode {
  index: number;
  parent: number;
  nodeType: number | undefined;
  tag: string;
  value: string;
  backendNodeId: number | undefined;
  attributes: Record<string, string>;
  bounds: number[] | null | undefined;
  text: string | undefined;
  clickable: boolean;
  inputValue: string | undefined;
  inputChecked: boolean;
  contentDocumentIndex: number | undefined;
}

export interface DecodedDocument {
  nodes: DecodedNode[];
  children: Map<number, number[]>;
  byId: Map<string, DecodedNode>;
  scrollX: number;
  scrollY: number;
  url: string;
}

export interface SnapshotRef {
  backendNodeId: number;
  role: string;
  name: string;
}

export interface RenderOptions {
  viewport?: { x: number; y: number; width: number; height: number } | null;
  includeActionMarks?: boolean;
  includeStableLocator?: boolean;
  maxDepth?: number;
  interactiveOnly?: boolean;
  maxElements?: number;
  stats?: {
    depthTruncated: boolean;
    elementsTruncated?: boolean;
    total?: number;
    emitted?: number;
  };
}

export function renderDocument(
  doc: DecodedDocument,
  documents: DecodedDocument[],
  options: RenderOptions,
  out: string[],
  refs: SnapshotRef[],
  depth: number,
  seenDocs: Set<number>,
  /** Render only this node's subtree (R4 modal scoping); defaults to 0. */
  rootIndex?: number,
): void;

export function accessibleName(doc: DecodedDocument, node: DecodedNode, role: string): string;

export function stableLocator(
  doc: DecodedDocument,
  node: DecodedNode,
  role: string,
  name: string,
): string | null;

export function decodeDocument(document: unknown, strings: string[]): DecodedDocument;

/** The topmost visible aria-modal dialog, or null (R4). */
export function topmostModal(doc: DecodedDocument): DecodedNode | null;
