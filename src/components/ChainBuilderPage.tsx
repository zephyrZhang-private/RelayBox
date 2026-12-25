import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Copy,
  Plus,
  Trash2,
  Zap,
} from 'lucide-react';
import {
  ChainHop,
  HopRole,
  ProxyChain,
  ProxyNode,
  RelayPoolConfig,
  RouteRule,
  RoutingMode,
} from '../types/proxy';
import { ENCRYPTION_LABELS, PROTOCOL_LABELS, ROLE_LABELS, formatLatency } from '../utils/format';
import { resolveRelayPool } from '../utils/relayPool';
import { HelpTip } from './HelpTip';

interface ChainBuilderPageProps {
  chains: ProxyChain[];
  activeChainId: string;
  onSelectChain: (id: string) => void;
  nodes: ProxyNode[];
  rules: RouteRule[];
  routingMode: RoutingMode;
  onChangeRoutingMode: (mode: RoutingMode) => void;
  onUpdateChain: (updated: ProxyChain) => void;
  onCreateChain: () => void;
  onDuplicateChain: (id: string) => void;
  onDeleteChain: (id: string) => void;
  onToggleFault: (nodeId: string) => void;
  onAddRule: (rule: Omit<RouteRule, 'id'>) => void;
  onToggleRule: (ruleId: string) => void;
  onDeleteRule: (ruleId: string) => void;
  relayPool: RelayPoolConfig;
  onNavigatePool: () => void;
}

export function ChainBuilderPage({
  chains,
  activeChainId,
  onSelectChain,
  nodes,
  rules,
  routingMode,
  onChangeRoutingMode,
  onUpdateChain,
  onCreateChain,
  onDuplicateChain,
  onDeleteChain,
  onToggleFault,
  onAddRule,
  onToggleRule,
  onDeleteRule,
  relayPool,
  onNavigatePool,
}: ChainBuilderPageProps) {
  const [editingChainId, setEditingChainId] = useState(activeChainId);
  const [newRuleName, setNewRuleName] = useState('');
  const [newRuleType, setNewRuleType] = useState<RouteRule['matchType']>('domain_suffix');
  const [newRulePattern, setNewRulePattern] = useState('');
  const [newRuleAction, setNewRuleAction] = useState<RouteRule['action']>('chain');
  const [newRuleTarget, setNewRuleTarget] = useState(activeChainId);
  const [showAdvancedFailover, setShowAdvancedFailover] = useState(false);

  useEffect(() => {
    setEditingChainId(activeChainId);
  }, [activeChainId]);

  const customNodes = nodes.filter((n) => !n.subscriptionId);
  const subNodes = nodes.filter((n) => Boolean(n.subscriptionId));
  const [quickExitId, setQuickExitId] = useState('');
  const resolvedQuickExitId =
    quickExitId && customNodes.some((n) => n.id === quickExitId)
      ? quickExitId
      : customNodes[0]?.id || '';

  const chain = chains.find((c) => c.id === editingChainId) || chains[0] || null;
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  if (!chain) {
    return (
      <section className="surface-panel p-10 text-center space-y-4">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          暂无代理链路
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {nodes.length === 0
            ? '请先前往「节点与订阅」添加至少一个节点，再创建链式路由。'
            : `点击下方按钮基于你的 ${nodes.length} 个节点创建新链路。`}
        </p>
        <button
          type="button"
          onClick={onCreateChain}
          disabled={nodes.length === 0}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>新建链路</span>
        </button>
      </section>
    );
  }

  const resolvedPool = resolveRelayPool(relayPool, nodes);
  const usingPool = Boolean(chain.useRelayPool);

  // Validate chain integrity
  const warnings: string[] = [];
  const seenIds = new Set<string>();
  let totalEstLatency = 0;

  if (usingPool) {
    if (resolvedPool.entry.activeNodes.length === 0 && resolvedPool.exit.activeNodes.length === 0) {
      warnings.push('已启用跳板池，但前置池和落地池均未选择节点，请前往「跳板池」勾选候选节点');
    } else if (resolvedPool.entry.usedFallback || resolvedPool.exit.usedFallback) {
      warnings.push('跳板池中部分池子暂无在线节点，已临时使用全部已选节点兜底');
    }
  } else {
    chain.hops.forEach((h, i) => {
      const n = nodeMap.get(h.activeNodeId) || nodeMap.get(h.nodeId);
      if (!n) {
        warnings.push(`跳点 0${i + 1} 绑定的节点已不存在`);
        return;
      }
      if (seenIds.has(h.nodeId)) {
        warnings.push(`检测到重复节点「${n.name}」，可能形成代理环路`);
      }
      seenIds.add(h.nodeId);
      if (!n.udpSupported && i === chain.hops.length - 1) {
        warnings.push(`出口节点「${n.name}」不支持 UDP 转发，QUIC/DNS 请求可能降级`);
      }
      if (n.latencyMs !== null) totalEstLatency += n.latencyMs;
      if (i === 0 && chain.hops.length > 1 && h.backupNodeIds.length === 0) {
        warnings.push('前置跳板未配置备用节点，建议启用「跳板池」或点击下方「全选订阅」');
      }
    });
    if (totalEstLatency > 260) {
      warnings.push(`链路预估总延迟 ${totalEstLatency}ms 偏高，建议精简中继跳数`);
    }
  }

  const updateHops = (nextHops: ChainHop[]) => {
    onUpdateChain({
      ...chain,
      hops: nextHops,
      updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    });
  };

  const handleMoveHop = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= chain.hops.length) return;
    const next = [...chain.hops];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    updateHops(next);
  };

  const handleAddHop = () => {
    const fallbackNode = nodes.find((n) => !seenIds.has(n.id)) || nodes[0];
    if (!fallbackNode) return;
    const newHop: ChainHop = {
      id: `hop-${crypto.randomUUID().slice(0, 6)}`,
      role: chain.hops.length === 0 ? 'entry' : 'relay',
      nodeId: fallbackNode.id,
      activeNodeId: fallbackNode.id,
      backupNodeIds: [],
      paddingEnabled: true,
      multiplex: fallbackNode.muxEnabled,
    };
    updateHops([...chain.hops, newHop]);
  };

  const handleToggleBackup = (hopId: string, candidateId: string) => {
    updateHops(
      chain.hops.map((h) => {
        if (h.id !== hopId) return h;
        const exists = h.backupNodeIds.includes(candidateId);
        return {
          ...h,
          backupNodeIds: exists
            ? h.backupNodeIds.filter((id) => id !== candidateId)
            : [...h.backupNodeIds, candidateId],
        };
      }),
    );
  };

  const handleSetBackupIds = (hopId: string, nextIds: string[]) => {
    updateHops(
      chain.hops.map((h) => {
        if (h.id !== hopId) return h;
        return {
          ...h,
          backupNodeIds: Array.from(new Set(nextIds.filter((id) => id !== h.nodeId))),
        };
      }),
    );
  };

  const handleApplySmartRelay = () => {
    const exitNode = customNodes.find((n) => n.id === resolvedQuickExitId) || customNodes[0];
    if (!exitNode || subNodes.length === 0) return;

    const sortedSubs = [...subNodes].sort((a, b) => {
      const aBad = a.simulatedFault || a.status === 'offline' ? 1 : 0;
      const bBad = b.simulatedFault || b.status === 'offline' ? 1 : 0;
      if (aBad !== bBad) return aBad - bBad;
      const la = a.latencyMs && a.latencyMs > 0 ? a.latencyMs : Number.POSITIVE_INFINITY;
      const lb = b.latencyMs && b.latencyMs > 0 ? b.latencyMs : Number.POSITIVE_INFINITY;
      return la - lb;
    });
    const entryNode = sortedSubs[0];
    const backupIds = sortedSubs.slice(1).map((n) => n.id);

    onUpdateChain({
      ...chain,
      hops: [
        {
          id: `hop-${crypto.randomUUID().slice(0, 6)}`,
          role: 'entry',
          nodeId: entryNode.id,
          activeNodeId: entryNode.id,
          backupNodeIds: backupIds,
          paddingEnabled: false,
          multiplex: false,
        },
        {
          id: `hop-${crypto.randomUUID().slice(0, 6)}`,
          role: 'exit',
          nodeId: exitNode.id,
          activeNodeId: exitNode.id,
          backupNodeIds: [],
          paddingEnabled: false,
          multiplex: false,
        },
      ],
      failover: {
        ...chain.failover,
        enabled: true,
      },
      updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    });
  };

  const handleSubmitRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRulePattern.trim()) return;
    const validTarget =
      newRuleTarget && chains.some((c) => c.id === newRuleTarget)
        ? newRuleTarget
        : chain.id;
    onAddRule({
      name: newRuleName.trim() || `${newRuleType}: ${newRulePattern.trim().slice(0, 18)}`,
      matchType: newRuleType,
      pattern: newRulePattern.trim(),
      action: newRuleAction,
      targetChainId: newRuleAction === 'chain' ? validTarget : undefined,
      enabled: true,
    });
    setNewRuleName('');
    setNewRulePattern('');
  };

  return (
    <div className="space-y-6">
      {/* Chain selector & CRUD bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1.5 flex-wrap">
          {chains.map((c) => {
            const selected = c.id === chain.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setEditingChainId(c.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap border ${
                  selected
                    ? 'bg-blue-600/10 border-blue-500/50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400'
                    : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                {c.name}
                {c.id === activeChainId ? ' · 使用中' : ''}
              </button>
            );
          })}
          <button
            type="button"
            onClick={onCreateChain}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white border border-dashed border-slate-300 dark:border-slate-700 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>新建链路</span>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {chain.id !== activeChainId && (
            <button
              type="button"
              onClick={() => onSelectChain(chain.id)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap"
            >
              设为当前主链
            </button>
          )}
          <button
            type="button"
            onClick={() => onDuplicateChain(chain.id)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>复制</span>
          </button>
          {chains.length > 1 && (
            <button
              type="button"
              onClick={() => {
                const remaining = chains.find((c) => c.id !== chain.id);
                onDeleteChain(chain.id);
                if (remaining) setEditingChainId(remaining.id);
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900/50 hover:bg-red-50 dark:hover:bg-red-500/10 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>删除</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowAdvancedFailover((v) => !v)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
              showAdvancedFailover
                ? 'border-blue-500/50 text-blue-600 dark:text-blue-400 bg-blue-500/10'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {showAdvancedFailover ? '收起高级参数' : '高级故障转移'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Multi-hop sequence builder */}
        <section
          className={`${showAdvancedFailover ? 'xl:col-span-8' : 'xl:col-span-12'} rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 space-y-5`}
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                链路名称
              </label>
              <input
                type="text"
                value={chain.name}
                onChange={(e) => onUpdateChain({ ...chain, name: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                用途说明
              </label>
              <input
                type="text"
                value={chain.description}
                onChange={(e) => onUpdateChain({ ...chain, description: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          {/* Dynamic Relay Pool Mode Toggle */}
          <div className="rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <label className="inline-flex items-center gap-2.5 text-xs font-semibold text-slate-900 dark:text-slate-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked={usingPool}
                  onChange={(e) =>
                    onUpdateChain({
                      ...chain,
                      useRelayPool: e.target.checked,
                      updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
                    })
                  }
                  className="accent-blue-600 w-4 h-4 rounded"
                />
                <span>启用跳板池（自动筛选可用节点）</span>
              </label>
              <div className="pl-6 text-[11px] text-slate-500 dark:text-slate-400">
                前置生效 {resolvedPool.entry.activeNodes.length} 个（可用 {resolvedPool.entry.healthyNodes.length} / {resolvedPool.entry.selectedNodes.length}） → 落地生效 {resolvedPool.exit.activeNodes.length} 个（可用 {resolvedPool.exit.healthyNodes.length} / {resolvedPool.exit.selectedNodes.length}）
              </div>
            </div>
            <button
              type="button"
              onClick={onNavigatePool}
              className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141B29] text-slate-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0"
            >
              管理跳板池
            </button>
          </div>

          {/* 1-Click Smart Relay Builder (only shown in manual hop mode) */}
          {!usingPool && customNodes.length > 0 && subNodes.length > 0 && (
            <div className="rounded-lg bg-blue-600/8 dark:bg-blue-500/10 border border-blue-500/25 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 min-w-0">
                <div className="text-xs font-medium text-blue-700 dark:text-blue-300">
                  快捷组链
                </div>
                <HelpTip
                  align="left"
                  text={`将全部 ${subNodes.length} 个订阅节点放入前置测速池（哪个快走哪个），搭配选定落地节点。`}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <select
                  value={resolvedQuickExitId}
                  onChange={(e) => setQuickExitId(e.target.value)}
                  className="px-2.5 py-1.5 text-xs rounded-md border border-blue-500/30 bg-white dark:bg-[#141B29] text-slate-900 dark:text-slate-100"
                >
                  {customNodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      落地：{n.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleApplySmartRelay}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white transition-colors whitespace-nowrap"
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>一键生成跳板链</span>
                </button>
              </div>
            </div>
          )}

          {/* Integrity Validation Strip */}
          {warnings.length > 0 ? (
            <div className="rounded-lg bg-amber-500/8 border border-amber-500/25 px-4 py-3 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>路由体检提示（{warnings.length} 项）</span>
              </div>
              {warnings.map((w, idx) => (
                <div key={idx} className="text-xs text-amber-800/90 dark:text-amber-300/90 pl-5">
                  {w}
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-center justify-between text-xs text-emerald-600 dark:text-emerald-400 px-1">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {usingPool ? '跳板池模式已就绪，将自动选择可用且更快的节点' : '链路拓扑校验通过，无环路与协议冲突'}
              </span>
              {!usingPool && (
                <span className="font-mono tabular-nums">预估端到端延迟 {totalEstLatency} ms</span>
              )}
            </div>
          )}

          {/* Hops List OR Dynamic Pool Preview */}
          {usingPool ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D131F] p-3.5 space-y-2">
                <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  当前前置跳板（{resolvedPool.entry.activeNodes.length}）
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-1">
                  {resolvedPool.entry.activeNodes.length === 0 ? (
                    <span>未选择前置节点（将直接连接落地池）</span>
                  ) : (
                    resolvedPool.entry.activeNodes.slice(0, 6).map((n) => (
                      <div key={n.id} className="flex items-center justify-between gap-2">
                        <span className="truncate">{n.name}</span>
                        <span className="font-mono tabular-nums shrink-0">
                          {n.latencyMs !== null ? formatLatency(n.latencyMs) : '待测'}
                        </span>
                      </div>
                    ))
                  )}
                  {resolvedPool.entry.activeNodes.length > 6 && (
                    <div className="text-[10.5px] text-slate-400">
                      等共 {resolvedPool.entry.activeNodes.length} 个节点
                    </div>
                  )}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D131F] p-3.5 space-y-2">
                <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  当前落地跳板（{resolvedPool.exit.activeNodes.length}）
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-1">
                  {resolvedPool.exit.activeNodes.length === 0 ? (
                    <span>未选择落地节点（将直接由前置节点出口）</span>
                  ) : (
                    resolvedPool.exit.activeNodes.slice(0, 6).map((n) => (
                      <div key={n.id} className="flex items-center justify-between gap-2">
                        <span className="truncate">{n.name}</span>
                        <span className="font-mono tabular-nums shrink-0">
                          {n.latencyMs !== null ? formatLatency(n.latencyMs) : '待测'}
                        </span>
                      </div>
                    ))
                  )}
                  {resolvedPool.exit.activeNodes.length > 6 && (
                    <div className="text-[10.5px] text-slate-400">
                      等共 {resolvedPool.exit.activeNodes.length} 个节点
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
          <>
          {/* Hops List */}
          <div className="space-y-3">
            {chain.hops.map((hop, idx) => {
              const activeNode = nodeMap.get(hop.activeNodeId) || nodeMap.get(hop.nodeId);
              const backupCandidates = nodes.filter((n) => n.id !== hop.nodeId);

              return (
                <div
                  key={hop.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0D121D] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 text-xs">
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                        跳点 0{idx + 1}
                      </span>
                      <span aria-hidden="true" className="text-slate-400">·</span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {idx === 0 ? '直连本地客户端' : `detour 前置 → 跳点 0${idx}`}
                      </span>
                      {hop.activeNodeId !== hop.nodeId && (
                        <>
                          <span aria-hidden="true" className="text-slate-400">·</span>
                          <span className="text-amber-600 dark:text-amber-400">
                            当前已由备用节点接管
                          </span>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleMoveHop(idx, -1)}
                        disabled={idx === 0}
                        title="上移跳点"
                        className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-30"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveHop(idx, 1)}
                        disabled={idx === chain.hops.length - 1}
                        title="下移跳点"
                        className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-30"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      {activeNode && (
                        <button
                          type="button"
                          onClick={() => onToggleFault(activeNode.id)}
                          title={activeNode.simulatedFault ? '恢复节点' : '模拟故障'}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium ml-1 ${
                            activeNode.simulatedFault
                              ? 'bg-emerald-600 text-white'
                              : 'text-red-600 dark:text-red-400 hover:bg-red-500/10'
                          }`}
                        >
                          <Zap className="w-3 h-3" />
                          <span>{activeNode.simulatedFault ? '恢复' : '模拟断线'}</span>
                        </button>
                      )}
                      {chain.hops.length > 1 && (
                        <button
                          type="button"
                          onClick={() => updateHops(chain.hops.filter((h) => h.id !== hop.id))}
                          title="移除跳点"
                          className="p-1.5 rounded text-slate-400 hover:text-red-500 ml-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                    <div className="md:col-span-3">
                      <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                        跳点角色
                      </label>
                      <select
                        value={hop.role}
                        onChange={(e) =>
                          updateHops(
                            chain.hops.map((h) =>
                              h.id === hop.id ? { ...h, role: e.target.value as HopRole } : h,
                            ),
                          )
                        }
                        className="w-full px-2.5 py-2 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141B29] text-slate-900 dark:text-slate-100"
                      >
                        <option value="entry">{ROLE_LABELS.entry}</option>
                        <option value="relay">{ROLE_LABELS.relay}</option>
                        <option value="exit">{ROLE_LABELS.exit}</option>
                      </select>
                    </div>

                    <div className="md:col-span-6">
                      <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                        主用节点
                      </label>
                      <select
                        value={hop.nodeId}
                        onChange={(e) =>
                          updateHops(
                            chain.hops.map((h) =>
                              h.id === hop.id
                                ? {
                                    ...h,
                                    nodeId: e.target.value,
                                    activeNodeId: e.target.value,
                                    backupNodeIds: h.backupNodeIds.filter(
                                      (id) => id !== e.target.value,
                                    ),
                                  }
                                : h,
                            ),
                          )
                        }
                        className="w-full px-2.5 py-2 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141B29] text-slate-900 dark:text-slate-100"
                      >
                        {customNodes.length > 0 && (
                          <optgroup label="手动添加节点">
                            {customNodes.map((n) => (
                              <option key={n.id} value={n.id}>
                                {n.name} ({PROTOCOL_LABELS[n.protocol]} · {formatLatency(n.latencyMs)})
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {subNodes.length > 0 && (
                          <optgroup label="订阅导入节点">
                            {subNodes.map((n) => (
                              <option key={n.id} value={n.id}>
                                {n.name} ({PROTOCOL_LABELS[n.protocol]} · {formatLatency(n.latencyMs)})
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                    </div>

                    <div className="md:col-span-3 flex items-end gap-4 pb-2 text-xs text-slate-600 dark:text-slate-300">
                      <div className="inline-flex items-center gap-1 whitespace-nowrap">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                          <input
                            type="checkbox"
                            checked={hop.multiplex}
                            onChange={(e) =>
                              updateHops(
                                chain.hops.map((h) =>
                                  h.id === hop.id ? { ...h, multiplex: e.target.checked } : h,
                                ),
                              )
                            }
                            className="rounded border-slate-300 dark:border-slate-600 accent-blue-600"
                          />
                          <span>Mux 复用</span>
                        </label>
                        <HelpTip
                          variant="warn"
                          text="仅当服务端开启了 sing-box h2mux 时勾选；绝大多数节点请保持关闭，否则会握手断开。"
                        />
                      </div>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={hop.paddingEnabled}
                          onChange={(e) =>
                            updateHops(
                              chain.hops.map((h) =>
                                h.id === hop.id ? { ...h, paddingEnabled: e.target.checked } : h,
                              ),
                            )
                          }
                          className="rounded border-slate-300 dark:border-slate-600 accent-blue-600"
                        />
                        <span>填充混淆</span>
                      </label>
                    </div>
                  </div>

                  {activeNode && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                      加密层: {ENCRYPTION_LABELS[activeNode.encryption]} · 传输: {activeNode.transport.toUpperCase()} · UDP: {activeNode.udpSupported ? '支持' : '关闭'}
                    </div>
                  )}

                  {/* Backup node pool for automatic failover */}
                  <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800/80 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="text-slate-500 dark:text-slate-400">
                        故障转移备用池（已选 {hop.backupNodeIds.length} 个，哪个快自动跳哪个）
                      </span>
                      <div className="inline-flex items-center gap-2">
                        {subNodes.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              handleSetBackupIds(
                                hop.id,
                                subNodes.map((n) => n.id),
                              )
                            }
                            className="text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
                          >
                            全选订阅
                          </button>
                        )}
                        {customNodes.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              handleSetBackupIds(
                                hop.id,
                                customNodes.map((n) => n.id),
                              )
                            }
                            className="text-slate-600 dark:text-slate-300 hover:underline whitespace-nowrap"
                          >
                            全选自定义
                          </button>
                        )}
                        {hop.backupNodeIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => handleSetBackupIds(hop.id, [])}
                            className="text-slate-500 dark:text-slate-400 hover:text-red-500 whitespace-nowrap"
                          >
                            清空
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                      {backupCandidates.some((n) => !n.subscriptionId) && (
                        <div className="space-y-1">
                          <div className="text-[10.5px] text-blue-600/80 dark:text-blue-400/80 font-medium">
                            自定义节点
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {backupCandidates
                              .filter((n) => !n.subscriptionId)
                              .map((candidate) => {
                                const checked = hop.backupNodeIds.includes(candidate.id);
                                return (
                                  <button
                                    key={candidate.id}
                                    type="button"
                                    onClick={() => handleToggleBackup(hop.id, candidate.id)}
                                    className={`px-2.5 py-1 rounded text-[11px] border transition-colors whitespace-nowrap ${
                                      checked
                                        ? 'bg-blue-600/10 border-blue-500/40 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400'
                                        : 'border-slate-200 dark:border-slate-700/80 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                                    }`}
                                  >
                                    {candidate.name}
                                  </button>
                                );
                              })}
                          </div>
                        </div>
                      )}
                      {backupCandidates.some((n) => Boolean(n.subscriptionId)) && (
                        <div className="space-y-1">
                          <div className="text-[10.5px] text-slate-500 dark:text-slate-400 font-medium">
                            订阅节点（跳板池）
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {backupCandidates
                              .filter((n) => Boolean(n.subscriptionId))
                              .map((candidate) => {
                                const checked = hop.backupNodeIds.includes(candidate.id);
                                return (
                                  <button
                                    key={candidate.id}
                                    type="button"
                                    onClick={() => handleToggleBackup(hop.id, candidate.id)}
                                    className={`px-2.5 py-1 rounded text-[11px] border transition-colors whitespace-nowrap ${
                                      checked
                                        ? 'bg-blue-600/10 border-blue-500/40 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400'
                                        : 'border-slate-200 dark:border-slate-700/80 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                                    }`}
                                  >
                                    {candidate.name}
                                  </button>
                                );
                              })}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleAddHop}
            className="w-full py-2.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors flex items-center justify-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>追加下一级跳点</span>
          </button>
          </>
          )}
        </section>

        {/* Right: Failover Policy Editor (collapsed by default for simplicity) */}
        {showAdvancedFailover && (
        <section className="xl:col-span-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                自动故障转移策略
              </h3>
              <HelpTip align="left" text="仅在多跳或有备用节点时生效。" />
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={chain.failover.enabled}
                onChange={(e) =>
                  onUpdateChain({
                    ...chain,
                    failover: { ...chain.failover, enabled: e.target.checked },
                  })
                }
                className="sr-only peer"
              />
              <div className="w-9 h-5 bg-slate-300 dark:bg-slate-700 rounded-full peer peer-checked:bg-blue-600 transition-colors after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-transform peer-checked:after:translate-x-4" />
            </label>
          </div>

          <div className="space-y-3.5 pt-2">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-600 dark:text-slate-300">前置探测间隔</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {chain.failover.probeIntervalSec} 秒
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={30}
                value={chain.failover.probeIntervalSec}
                onChange={(e) =>
                  onUpdateChain({
                    ...chain,
                    failover: {
                      ...chain.failover,
                      probeIntervalSec: Number(e.target.value),
                    },
                  })
                }
                className="w-full accent-blue-600"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-600 dark:text-slate-300">单次超时阈值</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {chain.failover.timeoutMs} ms
                </span>
              </div>
              <input
                type="range"
                min={300}
                max={3000}
                step={50}
                value={chain.failover.timeoutMs}
                onChange={(e) =>
                  onUpdateChain({
                    ...chain,
                    failover: { ...chain.failover, timeoutMs: Number(e.target.value) },
                  })
                }
                className="w-full accent-blue-600"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-600 dark:text-slate-300">连续失败触发切换</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {chain.failover.failureThreshold} 次
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={5}
                value={chain.failover.failureThreshold}
                onChange={(e) =>
                  onUpdateChain({
                    ...chain,
                    failover: {
                      ...chain.failover,
                      failureThreshold: Number(e.target.value),
                    },
                  })
                }
                className="w-full accent-blue-600"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-600 dark:text-slate-300">切换冷却保护</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {chain.failover.cooldownSec} 秒
                </span>
              </div>
              <input
                type="range"
                min={5}
                max={60}
                step={5}
                value={chain.failover.cooldownSec}
                onChange={(e) =>
                  onUpdateChain({
                    ...chain,
                    failover: { ...chain.failover, cooldownSec: Number(e.target.value) },
                  })
                }
                className="w-full accent-blue-600"
              />
            </div>

            <label className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <span>优先选择低抖动备用节点</span>
              <input
                type="checkbox"
                checked={chain.failover.preferLowJitter}
                onChange={(e) =>
                  onUpdateChain({
                    ...chain,
                    failover: { ...chain.failover, preferLowJitter: e.target.checked },
                  })
                }
                className="accent-blue-600"
              />
            </label>
          </div>
        </section>
        )}
      </div>

      {/* Split Routing Rules */}
      <section className="surface-panel p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-1.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              分流路由规则
            </h3>
            <HelpTip
              align="left"
              text={
                routingMode === 'selected'
                  ? '仅指定站点走代理：只有命中代理链规则的流量走代理，其余直连。'
                  : routingMode === 'bypass-cn'
                    ? '绕过国内：国内站点与 IP 直连，其余境外流量默认走当前主代理链。'
                    : '全局代理：除拦截规则外，所有流量均强制走当前主代理链。'
              }
            />
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-white/[0.05] shrink-0">
            {(
              [
                { id: 'selected', label: '仅指定站点代理' },
                { id: 'bypass-cn', label: '绕过国内' },
                { id: 'global', label: '全局代理' },
              ] as Array<{ id: RoutingMode; label: string }>
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onChangeRoutingMode(m.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  routingMode === m.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-[#171E2C] dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleSubmitRule} className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <input
            type="text"
            placeholder="规则备注（可选）"
            value={newRuleName}
            onChange={(e) => setNewRuleName(e.target.value)}
            className="md:col-span-2 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
          />
          <select
            value={newRuleType}
            onChange={(e) => setNewRuleType(e.target.value as RouteRule['matchType'])}
            className="md:col-span-2 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
          >
            <option value="domain_suffix">域名后缀</option>
            <option value="geosite">GeoSite</option>
            <option value="geoip">GeoIP</option>
            <option value="ip_cidr">IP CIDR</option>
            <option value="process_name">进程名</option>
          </select>
          <input
            type="text"
            placeholder="匹配值，逗号分隔（如 openai.com, claude.ai）"
            value={newRulePattern}
            onChange={(e) => setNewRulePattern(e.target.value)}
            className="md:col-span-3 px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
          />
          <select
            value={newRuleAction}
            onChange={(e) => setNewRuleAction(e.target.value as RouteRule['action'])}
            className="md:col-span-2 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
          >
            <option value="chain">指定代理链</option>
            <option value="direct">直连</option>
            <option value="block">拦截</option>
          </select>
          {newRuleAction === 'chain' ? (
            <select
              value={newRuleTarget}
              onChange={(e) => setNewRuleTarget(e.target.value)}
              className="md:col-span-2 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
            >
              {chains.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          ) : (
            <div className="md:col-span-2 flex items-center text-xs text-slate-400 px-2">
              无需选择出口链
            </div>
          )}
          <button
            type="submit"
            className="md:col-span-1 px-3 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap"
          >
            添加
          </button>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-3">启用</th>
                <th className="py-2 pr-3">规则名称</th>
                <th className="py-2 pr-3">匹配类型</th>
                <th className="py-2 pr-3">匹配内容</th>
                <th className="py-2 pr-3">动作</th>
                <th className="py-2 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
              {rules.map((rule) => {
                const targetChain = chains.find((c) => c.id === rule.targetChainId);
                return (
                  <tr key={rule.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 pr-3">
                      <input
                        type="checkbox"
                        checked={rule.enabled}
                        onChange={() => onToggleRule(rule.id)}
                        className="accent-blue-600 cursor-pointer"
                      />
                    </td>
                    <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {rule.name}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {rule.matchType}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                      {rule.pattern}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      <span
                        className={
                          rule.action === 'direct'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : rule.action === 'block'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-blue-600 dark:text-blue-400'
                        }
                      >
                        {rule.action === 'direct'
                          ? '直连'
                          : rule.action === 'block'
                            ? '拦截'
                            : targetChain?.name || '主链'}
                      </span>
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => onDeleteRule(rule.id)}
                        className="p-1 text-slate-400 hover:text-red-500"
                        title="删除规则"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
