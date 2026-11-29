import type { Graph } from '../types';
import type { AlgorithmStep } from './types';

type NodeID = string;
type Dist = number;

const INF: Dist = Infinity;

class NodeSet {
	private set: Set<NodeID>;

	constructor() {
		this.set = new Set();
	}

	Add(v: NodeID): void {
		this.set.add(v);
	}

	Has(v: NodeID): boolean {
		return this.set.has(v);
	}

	Len(): number {
		return this.set.size;
	}

	ToSlice(): NodeID[] {
		return Array.from(this.set);
	}

	[Symbol.iterator](): Iterator<NodeID> {
		return this.set[Symbol.iterator]();
	}
}

function medianOfThreePivot(S: NodeSet, dhat: Map<NodeID, Dist>): NodeID {
	const nodes = S.ToSlice();
	if (nodes.length <= 3) {
		return nodes[Math.floor(nodes.length / 2)];
	}

	const slice = [...nodes];
	slice.sort((i, j) => dhat.get(i)! - dhat.get(j)!);

	const first = slice[0];
	const middle = slice[Math.floor(slice.length / 2)];
	const last = slice[slice.length - 1];

	const candidates = [first, middle, last];
	candidates.sort((i, j) => dhat.get(i)! - dhat.get(j)!);

	return candidates[1];
}

class BucketQueue {
	private buckets: NodeID[][];
	private delta: Dist;
	private minIdx: number;
	private pos: Map<NodeID, number>;

	constructor(delta: Dist) {
		this.buckets = [];
		this.delta = delta;
		this.minIdx = 0;
		this.pos = new Map();
	}

	insert(v: NodeID, dist: Dist): void {
		const idx = Math.floor(dist / this.delta);

		while (idx >= this.buckets.length) {
			this.buckets.push([]);
		}

		this.buckets[idx].push(v);
		this.pos.set(v, idx);
	}

	extractMin(): [NodeID, boolean] {
		while (this.minIdx < this.buckets.length && this.buckets[this.minIdx].length === 0) {
			this.minIdx++;
		}

		if (this.minIdx >= this.buckets.length) {
			return ['', false];
		}

		const v = this.buckets[this.minIdx][0];
		this.buckets[this.minIdx] = this.buckets[this.minIdx].slice(1);
		this.pos.delete(v);

		return [v, true];
	}

	decreaseKey(v: NodeID, newDist: Dist): void {
		const oldIdx = this.pos.get(v);
		if (oldIdx !== undefined) {
			const bucket = this.buckets[oldIdx];
			for (let i = 0; i < bucket.length; i++) {
				if (bucket[i] === v) {
					this.buckets[oldIdx] = [...bucket.slice(0, i), ...bucket.slice(i + 1)];
					break;
				}
			}
		}

		this.insert(v, newDist);
	}
}

async function* dijkstraDeltaStepping(
	S: NodeSet,
	B: Dist,
	graph: Graph,
	dhat: Map<NodeID, Dist>,
	delta: Dist,
	visitedEdges: Set<string>,
	visitedNodes: Set<string>,
	delayMs: number
): AsyncGenerator<AlgorithmStep, void> {
	const pq = new BucketQueue(delta);

	for (const v of S) {
		pq.insert(v, dhat.get(v)!);
	}

	const visited = new Map<NodeID, boolean>();

	while (true) {
		const [u, ok] = pq.extractMin();
		if (!ok) {
			break;
		}

		if (visited.get(u)) {
			continue;
		}

		visited.set(u, true);

		if (dhat.get(u)! > B) {
			continue;
		}

		const node = graph.nodes.get(u);
		if (!node) continue;

		for (const edge of node.edges) {
			if (dhat.get(u)! + edge.weight < dhat.get(edge.to)!) {
				dhat.set(edge.to, dhat.get(u)! + edge.weight);
				pq.decreaseKey(edge.to, dhat.get(edge.to)!);

				visitedEdges.add(edge.id);
				visitedNodes.add(edge.from);
				visitedNodes.add(edge.to);
				yield { visitedEdges: new Set(visitedEdges), visitedNodes: new Set(visitedNodes) };
				await new Promise(resolve => setTimeout(resolve, delayMs));
			}
		}
	}
}

async function* BMSSPCore(
	B: Dist,
	S: NodeSet,
	graph: Graph,
	dhat: Map<NodeID, Dist>,
	visitedEdges: Set<string>,
	visitedNodes: Set<string>,
	delayMs: number
): AsyncGenerator<AlgorithmStep, void> {
	if (S.Len() === 0) {
		return;
	}

	if (S.Len() === 1 || B <= 1.0) {
		yield* dijkstraDeltaStepping(S, B, graph, dhat, 1.0, visitedEdges, visitedNodes, delayMs);
		return;
	}

	const pivot = medianOfThreePivot(S, dhat);
	const bound = Math.min(B, dhat.get(pivot)!);

	if (Math.abs(bound - B) < 1e-9) {
		yield* dijkstraDeltaStepping(S, B, graph, dhat, 1.0, visitedEdges, visitedNodes, delayMs);
		return;
	}

	yield* dijkstraDeltaStepping(S, bound, graph, dhat, 1.0, visitedEdges, visitedNodes, delayMs);

	const left = new NodeSet();
	const right = new NodeSet();

	for (const v of graph.nodes.keys()) {
		if (dhat.get(v)! < INF) {
			if (dhat.get(v)! <= bound) {
				left.Add(v);
			} else if (dhat.get(v)! < B) {
				right.Add(v);
			}
		}
	}

	for (const edges of graph.nodes.values()) {
		for (const edge of edges.edges) {
			const v = edge.to;
			if (dhat.get(v)! < INF) {
				if (dhat.get(v)! <= bound) {
					left.Add(v);
				} else if (dhat.get(v)! < B) {
					right.Add(v);
				}
			}
		}
	}

	if (left.Len() > 0 && left.Len() < S.Len()) {
		yield* BMSSPCore(bound, left, graph, dhat, visitedEdges, visitedNodes, delayMs);
	}
	if (right.Len() > 0 && right.Len() < S.Len()) {
		yield* BMSSPCore(B, right, graph, dhat, visitedEdges, visitedNodes, delayMs);
	}
}

export async function* bmssp(
	graph: Graph,
	options?: { source?: string; sink?: string; delayMs?: number }
): AsyncGenerator<AlgorithmStep, AlgorithmStep> {
	const delayMs = options?.delayMs ?? 50;
	let visitedEdges = new Set<string>();
	let visitedNodes = new Set<string>();

	const startNodeId = options?.source;
	if (!startNodeId) {
		return { visitedEdges, visitedNodes };
	}
	const endNodeId = options?.sink;
	if (!endNodeId) {
		return { visitedEdges, visitedNodes };
	}

	const dhat = new Map<NodeID, Dist>();
	const parents = new Map<string, { nodeId: string; edgeId: string } | null>();

	for (const u of graph.nodes.keys()) {
		dhat.set(u, INF);
	}

	for (const edges of graph.nodes.values()) {
		for (const edge of edges.edges) {
			if (!dhat.has(edge.to)) {
				dhat.set(edge.to, INF);
			}
		}
	}

	dhat.set(startNodeId, 0);

	const S = new NodeSet();
	S.Add(startNodeId);

	const originalVisitedEdges = visitedEdges;
	const originalVisitedNodes = visitedNodes;

	for await (const step of BMSSPCore(1000, S, graph, dhat, visitedEdges, visitedNodes, delayMs)) {
		yield step;
	}

	visitedEdges.clear();
	visitedNodes.clear();

	const reconstructPath = (nodeId: string, parentMap: Map<string, { nodeId: string; edgeId: string } | null>) => {
		const path: string[] = [];
		let curr = nodeId;
		while (curr !== startNodeId) {
			const parent = parentMap.get(curr);
			if (!parent) break;
			path.push(parent.edgeId);
			curr = parent.nodeId;
		}
		return path.reverse();
	};

	for (const [nodeId, dist] of dhat.entries()) {
		if (nodeId === startNodeId || dist === INF) continue;

		const node = graph.nodes.get(nodeId);
		if (!node) continue;

		for (const edge of node.edges) {
			const parentDist = dhat.get(edge.from);
			if (parentDist !== undefined && parentDist !== INF) {
				if (Math.abs(dhat.get(edge.to)! - (parentDist + edge.weight)) < 1e-9) {
					parents.set(edge.to, { nodeId: edge.from, edgeId: edge.id });
				}
			}
		}
	}

	let curr = endNodeId;
	while (curr !== startNodeId) {
		const parent = parents.get(curr);
		if (!parent) break;

		visitedNodes.add(curr);
		visitedNodes.add(parent.nodeId);
		visitedEdges.add(parent.edgeId);
		curr = parent.nodeId;
		yield { visitedEdges: new Set(visitedEdges), visitedNodes: new Set(visitedNodes) };
		await new Promise(resolve => setTimeout(resolve, delayMs * 2));
	}
	visitedNodes.add(startNodeId);

	return { visitedEdges, visitedNodes };
}
