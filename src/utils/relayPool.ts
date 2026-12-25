import { ProxyNode, RelayPoolConfig } from '../types/proxy';

export function isNodeHealthyForPool(node: ProxyNode): boolean {
  if (node.simulatedFault) return false;
  if (node.status === 'offline') return false;
  return true;
}

function sortByHealthAndLatency(list: ProxyNode[]): ProxyNode[] {
  return [...list].sort((a, b) => {
    const aHealthy = isNodeHealthyForPool(a) ? 0 : 1;
    const bHealthy = isNodeHealthyForPool(b) ? 0 : 1;
    if (aHealthy !== bHealthy) return aHealthy - bHealthy;

    const aHasLatency = a.latencyMs !== null && a.latencyMs > 0;
    const bHasLatency = b.latencyMs !== null && b.latencyMs > 0;
    if (aHasLatency !== bHasLatency) return aHasLatency ? -1 : 1;

    const la = aHasLatency ? (a.latencyMs as number) : Number.POSITIVE_INFINITY;
    const lb = bHasLatency ? (b.latencyMs as number) : Number.POSITIVE_INFINITY;
    return la - lb;
  });
}

export interface ResolvedPoolSlice {
  selectedNodes: ProxyNode[];
  healthyNodes: ProxyNode[];
  activeNodes: ProxyNode[];
  usedFallback: boolean;
}

export function resolvePoolSlice(
  poolIds: string[],
  nodes: ProxyNode[],
  options: { autoFilter: boolean; maxActive: number },
): ResolvedPoolSlice {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const seen = new Set<string>();
  const selectedNodes: ProxyNode[] = [];

  for (const id of poolIds) {
    if (!id || seen.has(id)) continue;
    const found = nodeMap.get(id);
    if (!found) continue;
    seen.add(id);
    selectedNodes.push(found);
  }

  const healthyNodes = sortByHealthAndLatency(
    selectedNodes.filter((n) => isNodeHealthyForPool(n)),
  );
  const maxActive = Math.max(1, Math.min(20, Math.round(options.maxActive || 8)));

  let activeBase: ProxyNode[];
  let usedFallback = false;
  if (options.autoFilter) {
    if (healthyNodes.length > 0) {
      activeBase = healthyNodes;
    } else {
      // Fallback to all selected nodes so a temporary probe hiccup never empties the chain
      activeBase = sortByHealthAndLatency(selectedNodes);
      usedFallback = selectedNodes.length > 0;
    }
  } else {
    activeBase = sortByHealthAndLatency(selectedNodes);
  }

  return {
    selectedNodes,
    healthyNodes,
    activeNodes: activeBase.slice(0, maxActive),
    usedFallback,
  };
}

export interface ResolvedRelayPool {
  entry: ResolvedPoolSlice;
  exit: ResolvedPoolSlice;
  signature: string;
}

export function resolveRelayPool(
  pool: RelayPoolConfig,
  nodes: ProxyNode[],
): ResolvedRelayPool {
  const entry = resolvePoolSlice(pool.entryPoolIds, nodes, {
    autoFilter: pool.autoFilter,
    maxActive: pool.maxActivePerPool,
  });

  // Avoid putting the exact same node into both entry and exit simultaneously when alternatives exist
  const entryActiveIdSet = new Set(entry.activeNodes.map((n) => n.id));
  const rawExit = resolvePoolSlice(pool.exitPoolIds, nodes, {
    autoFilter: pool.autoFilter,
    maxActive: pool.maxActivePerPool,
  });
  const nonOverlappingExit = rawExit.activeNodes.filter((n) => !entryActiveIdSet.has(n.id));
  const exit: ResolvedPoolSlice =
    entry.activeNodes.length > 0 && nonOverlappingExit.length > 0
      ? { ...rawExit, activeNodes: nonOverlappingExit }
      : rawExit;

  const entryIds = entry.activeNodes.map((n) => n.id).join(',');
  const exitIds = exit.activeNodes.map((n) => n.id).join(',');
  return {
    entry,
    exit,
    signature: `e:${entryIds}|x:${exitIds}`,
  };
}

export function pruneAndAutoPopulatePool(
  pool: RelayPoolConfig,
  nodes: ProxyNode[],
): RelayPoolConfig {
  const validIds = new Set(nodes.map((n) => n.id));
  const nextEntry = pool.entryPoolIds.filter((id) => validIds.has(id));
  const nextExit = pool.exitPoolIds.filter((id) => validIds.has(id));
  const changed =
    nextEntry.length !== pool.entryPoolIds.length ||
    nextExit.length !== pool.exitPoolIds.length;
  return changed ? { ...pool, entryPoolIds: nextEntry, exitPoolIds: nextExit } : pool;
}
