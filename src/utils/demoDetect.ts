import { ProxyChain, ProxyNode, SubscriptionSource } from '../types/proxy';

const DEMO_NODE_IDS = new Set([
  'node-sz-entry',
  'node-sh-entry',
  'node-hk-relay',
  'node-sg-relay',
  'node-jp-exit',
  'node-us-exit',
  'node-de-exit',
  'node-uk-exit',
  'node-nl-relay',
]);

const DEMO_SUB_IDS = new Set(['sub-ap', 'sub-global']);

const DEMO_CHAIN_IDS = new Set([
  'chain-ap-office',
  'chain-eu-privacy',
  'chain-us-fast',
]);

export function isDemoNode(node: ProxyNode): boolean {
  if (typeof node.isDemo === 'boolean') return node.isDemo;
  if (DEMO_NODE_IDS.has(node.id)) return true;
  const host = (node.server || '').toLowerCase();
  return host.endsWith('.example.net') || host.endsWith('.example.org');
}

export function isDemoSubscription(sub: SubscriptionSource): boolean {
  if (typeof sub.isDemo === 'boolean') return sub.isDemo;
  if (DEMO_SUB_IDS.has(sub.id)) return true;
  const url = (sub.url || '').toLowerCase();
  return url.includes('example.net') || url.includes('example.org');
}

export function isDemoChain(chain: ProxyChain, nodes: ProxyNode[]): boolean {
  if (typeof chain.isDemo === 'boolean') return chain.isDemo;
  if (DEMO_CHAIN_IDS.has(chain.id)) return true;
  if (chain.hops.length === 0) return false;
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  return chain.hops.every((h) => {
    const n = nodeMap.get(h.activeNodeId) || nodeMap.get(h.nodeId);
    return n ? isDemoNode(n) : false;
  });
}

export function isUnprobedNode(node: ProxyNode): boolean {
  return node.latencyMs === null && !node.simulatedFault && node.status !== 'offline' && node.status !== 'probing';
}
