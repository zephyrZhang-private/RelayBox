import { useMemo, useState } from 'react';
import { Check, RefreshCw, Search } from 'lucide-react';
import { ProxyNode, RelayPoolConfig, SubscriptionSource } from '../types/proxy';
import { PROTOCOL_LABELS, formatLatency } from '../utils/format';
import { isNodeHealthyForPool, resolveRelayPool } from '../utils/relayPool';
import { HelpTip } from './HelpTip';

interface RelayPoolPageProps {
  nodes: ProxyNode[];
  subscriptions: SubscriptionSource[];
  pool: RelayPoolConfig;
  screening: boolean;
  onUpdatePool: (next: RelayPoolConfig) => void;
  onScreenPool: () => void;
  onNavigateChains: () => void;
}

export function RelayPoolPage({
  nodes,
  subscriptions,
  pool,
  screening,
  onUpdatePool,
  onScreenPool,
  onNavigateChains,
}: RelayPoolPageProps) {
  const [entryQuery, setEntryQuery] = useState('');
  const [exitQuery, setExitQuery] = useState('');

  const subNameMap = useMemo(
    () => new Map(subscriptions.map((s) => [s.id, s.name])),
    [subscriptions],
  );

  const resolved = useMemo(() => resolveRelayPool(pool, nodes), [pool, nodes]);

  const entryActiveIds = useMemo(
    () => new Set(resolved.entry.activeNodes.map((n) => n.id)),
    [resolved.entry.activeNodes],
  );
  const exitActiveIds = useMemo(
    () => new Set(resolved.exit.activeNodes.map((n) => n.id)),
    [resolved.exit.activeNodes],
  );

  const entrySelectedSet = useMemo(() => new Set(pool.entryPoolIds), [pool.entryPoolIds]);
  const exitSelectedSet = useMemo(() => new Set(pool.exitPoolIds), [pool.exitPoolIds]);

  const subNodes = useMemo(() => nodes.filter((n) => Boolean(n.subscriptionId)), [nodes]);
  const customNodes = useMemo(() => nodes.filter((n) => !n.subscriptionId), [nodes]);

  const sortNodesForList = (list: ProxyNode[], selectedSet: Set<string>, query: string) => {
    const q = query.trim().toLowerCase();
    return list
      .filter((n) => {
        if (!q) return true;
        return (
          n.name.toLowerCase().includes(q) ||
          n.server.toLowerCase().includes(q) ||
          n.protocol.toLowerCase().includes(q) ||
          (n.subscriptionId ? (subNameMap.get(n.subscriptionId) || '').toLowerCase().includes(q) : '自定义'.includes(q))
        );
      })
      .sort((a, b) => {
        const aSel = selectedSet.has(a.id) ? 0 : 1;
        const bSel = selectedSet.has(b.id) ? 0 : 1;
        if (aSel !== bSel) return aSel - bSel;
        const aOk = isNodeHealthyForPool(a) ? 0 : 1;
        const bOk = isNodeHealthyForPool(b) ? 0 : 1;
        if (aOk !== bOk) return aOk - bOk;
        const la = a.latencyMs && a.latencyMs > 0 ? a.latencyMs : Number.POSITIVE_INFINITY;
        const lb = b.latencyMs && b.latencyMs > 0 ? b.latencyMs : Number.POSITIVE_INFINITY;
        return la - lb;
      });
  };

  const entryList = useMemo(
    () => sortNodesForList(nodes, entrySelectedSet, entryQuery),
    [nodes, entrySelectedSet, entryQuery, subNameMap],
  );
  const exitList = useMemo(
    () => sortNodesForList(nodes, exitSelectedSet, exitQuery),
    [nodes, exitSelectedSet, exitQuery, subNameMap],
  );

  const togglePoolMember = (poolKey: 'entryPoolIds' | 'exitPoolIds', nodeId: string) => {
    const current = pool[poolKey];
    const exists = current.includes(nodeId);
    onUpdatePool({
      ...pool,
      [poolKey]: exists ? current.filter((id) => id !== nodeId) : [...current, nodeId],
    });
  };

  const setPoolMembers = (poolKey: 'entryPoolIds' | 'exitPoolIds', ids: string[]) => {
    onUpdatePool({
      ...pool,
      [poolKey]: Array.from(new Set(ids)),
    });
  };

  const renderStatus = (node: ProxyNode) => {
    if (node.status === 'probing') {
      return <span className="text-[11px] text-blue-600 dark:text-blue-400">测试中</span>;
    }
    if (node.simulatedFault || node.status === 'offline') {
      return (
        <span
          title={!node.simulatedFault && node.lastError ? `失败原因：${node.lastError}` : undefined}
          className="text-[11px] text-red-500 underline decoration-dotted underline-offset-2"
        >
          不可用
        </span>
      );
    }
    if (node.status === 'degraded') {
      return (
        <span className="text-[11px] text-amber-600 dark:text-amber-400 font-mono tabular-nums">
          {formatLatency(node.latencyMs)}
        </span>
      );
    }
    return (
      <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-mono tabular-nums">
        {node.latencyMs !== null ? formatLatency(node.latencyMs) : '待测'}
      </span>
    );
  };

  const renderPoolCard = (config: {
    title: string;
    subtitle: string;
    poolKey: 'entryPoolIds' | 'exitPoolIds';
    query: string;
    onChangeQuery: (v: string) => void;
    list: ProxyNode[];
    selectedSet: Set<string>;
    activeIdSet: Set<string>;
    healthyCount: number;
    selectedCount: number;
    usedFallback: boolean;
    quickPrimaryLabel: string;
    quickPrimaryIds: string[];
  }) => (
    <section className="surface-panel p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {config.title}
          </h3>
          <HelpTip align="left" text={config.subtitle} />
        </div>
        <div className="text-right text-xs">
          <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
            {config.healthyCount}
          </span>
          <span className="text-slate-400 dark:text-slate-500"> / {config.selectedCount} 可用</span>
        </div>
      </div>

      {config.usedFallback && (
        <div className="rounded-lg bg-amber-500/10 border border-amber-500/25 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300">
          当前已选节点均显示不可用，已临时保留全部已选节点作为兜底，避免断网。
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="relative flex-1 min-w-[160px]">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={config.query}
            onChange={(e) => config.onChangeQuery(e.target.value)}
            placeholder="搜索节点或来源..."
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
          />
        </div>
        <div className="flex items-center gap-2 text-[11px] shrink-0">
          {config.quickPrimaryIds.length > 0 && (
            <button
              type="button"
              onClick={() => setPoolMembers(config.poolKey, config.quickPrimaryIds)}
              className="text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              {config.quickPrimaryLabel}
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              setPoolMembers(
                config.poolKey,
                nodes.filter((n) => isNodeHealthyForPool(n)).map((n) => n.id),
              )
            }
            className="text-slate-600 dark:text-slate-300 hover:underline whitespace-nowrap"
          >
            收编可用
          </button>
          {config.selectedCount > 0 && (
            <button
              type="button"
              onClick={() => setPoolMembers(config.poolKey, [])}
              className="text-slate-400 hover:text-red-500 whitespace-nowrap"
            >
              清空
            </button>
          )}
        </div>
      </div>

      {nodes.length === 0 ? (
        <div className="py-10 text-center text-xs text-slate-400 dark:text-slate-500">
          暂无节点，请先前往「节点与订阅」添加节点或导入订阅。
        </div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800/70 max-h-[380px] overflow-y-auto pr-1">
          {config.list.map((node) => {
            const checked = config.selectedSet.has(node.id);
            const activeInCore = config.activeIdSet.has(node.id);
            const origin = node.subscriptionId
              ? subNameMap.get(node.subscriptionId) || '订阅'
              : '自定义';

            return (
              <button
                key={node.id}
                type="button"
                onClick={() => togglePoolMember(config.poolKey, node.id)}
                className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50/80 dark:hover:bg-white/[0.025] px-1.5 rounded-md transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                      checked
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0B0F17]'
                    }`}
                  >
                    {checked && <Check className="w-3 h-3" strokeWidth={2.5} />}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {node.name}
                      </span>
                      {activeInCore && (
                        <span className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400 shrink-0">
                          生效中
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 dark:text-slate-500 font-mono truncate">
                      {origin} · {PROTOCOL_LABELS[node.protocol]}
                    </div>
                  </div>
                </div>
                <div className="shrink-0 text-right">{renderStatus(node)}</div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );

  return (
    <div className="space-y-6">
      {/* Summary & primary action strip */}
      <section className="surface-panel p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1.5 min-w-0">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            动态跳板池
          </h2>
          <HelpTip
            align="left"
            text="选好前置与落地候选节点后，系统会自动剔除不可用节点并按延迟排序；前往「链式路由」勾选「启用跳板池」即可自动接管。"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {pool.lastScreenedAt ? `上次筛选 ${pool.lastScreenedAt}` : '尚未筛选'}
          </div>
          <button
            type="button"
            onClick={onNavigateChains}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            去链式路由启用
          </button>
          <button
            type="button"
            disabled={screening || nodes.length === 0}
            onClick={onScreenPool}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${screening ? 'animate-spin' : ''}`} />
            <span>{screening ? '延迟筛选中...' : '立即筛选延迟'}</span>
          </button>
        </div>
      </section>

      {/* Currently active nodes snapshot */}
      <section className="surface-panel p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              当前生效节点
            </h3>
            <HelpTip
              align="left"
              text="以下节点是当前实际写入 sing-box 内核参与转发的候选节点（按健康状态与延迟自动排序）。"
            />
          </div>
          {(resolved.entry.usedFallback || resolved.exit.usedFallback) && (
            <span className="text-[11px] text-amber-600 dark:text-amber-400">
              部分池已启用兜底保留全部已选节点
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 text-xs">
          <div className="rounded-lg border border-slate-200/70 dark:border-white/[0.06] bg-slate-50/50 dark:bg-white/[0.02] p-3.5 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-blue-600 dark:text-blue-400">
                前置池生效节点（入口）
              </span>
              <span className="font-mono text-slate-500 dark:text-slate-400">
                {resolved.entry.activeNodes.length} / {resolved.entry.selectedNodes.length}
              </span>
            </div>
            {resolved.entry.activeNodes.length === 0 ? (
              <div className="text-[11px] text-slate-400">暂未选择前置节点</div>
            ) : (
              <div className="divide-y divide-slate-200/60 dark:divide-white/[0.05] max-h-[180px] overflow-y-auto pr-1">
                {resolved.entry.activeNodes.map((n, idx) => (
                  <div key={n.id} className="py-1.5 flex items-center justify-between gap-2 min-w-0">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono text-[10px] text-slate-400 shrink-0">
                          #{idx + 1}
                        </span>
                        <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                          {n.name}
                        </span>
                      </div>
                      <div className="text-[10.5px] font-mono text-slate-400 truncate pl-5">
                        {PROTOCOL_LABELS[n.protocol]} · {n.server}:{n.port}
                      </div>
                    </div>
                    <div className="shrink-0">{renderStatus(n)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-lg border border-slate-200/70 dark:border-white/[0.06] bg-slate-50/50 dark:bg-white/[0.02] p-3.5 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-emerald-600 dark:text-emerald-400">
                落地池生效节点（出口）
              </span>
              <span className="font-mono text-slate-500 dark:text-slate-400">
                {resolved.exit.activeNodes.length} / {resolved.exit.selectedNodes.length}
              </span>
            </div>
            {resolved.exit.activeNodes.length === 0 ? (
              <div className="text-[11px] text-slate-400">
                暂未选择出口节点（流量将直接由前置池出站）
              </div>
            ) : (
              <div className="divide-y divide-slate-200/60 dark:divide-white/[0.05] max-h-[180px] overflow-y-auto pr-1">
                {resolved.exit.activeNodes.map((n, idx) => (
                  <div key={n.id} className="py-1.5 flex items-center justify-between gap-2 min-w-0">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono text-[10px] text-slate-400 shrink-0">
                          #{idx + 1}
                        </span>
                        <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                          {n.name}
                        </span>
                      </div>
                      <div className="text-[10.5px] font-mono text-slate-400 truncate pl-5">
                        {PROTOCOL_LABELS[n.protocol]} · {n.server}:{n.port}
                      </div>
                    </div>
                    <div className="shrink-0">{renderStatus(n)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Two side-by-side pools */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
        {renderPoolCard({
          title: '前置跳板池（入口）',
          subtitle: '任意节点（手动/订阅）都可勾选放入，负责第一跳连接',
          poolKey: 'entryPoolIds',
          query: entryQuery,
          onChangeQuery: setEntryQuery,
          list: entryList,
          selectedSet: entrySelectedSet,
          activeIdSet: entryActiveIds,
          healthyCount: resolved.entry.healthyNodes.length,
          selectedCount: resolved.entry.selectedNodes.length,
          usedFallback: resolved.entry.usedFallback,
          quickPrimaryLabel: '全选订阅',
          quickPrimaryIds: subNodes.map((n) => n.id),
        })}

        {renderPoolCard({
          title: '落地跳板池（出口）',
          subtitle: '任意节点（手动/订阅）都可勾选放入，负责最终出口 IP',
          poolKey: 'exitPoolIds',
          query: exitQuery,
          onChangeQuery: setExitQuery,
          list: exitList,
          selectedSet: exitSelectedSet,
          activeIdSet: exitActiveIds,
          healthyCount: resolved.exit.healthyNodes.length,
          selectedCount: resolved.exit.selectedNodes.length,
          usedFallback: resolved.exit.usedFallback,
          quickPrimaryLabel: '全选手动',
          quickPrimaryIds: customNodes.map((n) => n.id),
        })}
      </div>

      {/* Lightweight dynamic screening & resource controls */}
      <section className="surface-panel p-5 space-y-4">
        <div className="flex items-center gap-1.5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            自动筛选与资源优化
          </h3>
          <HelpTip
            align="left"
            text="按各节点真实协议（含 UDP）并发探测延迟并限制后台频率与生效上限，减少内存、CPU 和流量占用。"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 text-xs">
          <label className="flex items-center justify-between gap-3 py-2 border-b border-slate-100 dark:border-slate-800/70 cursor-pointer">
            <span className="text-slate-700 dark:text-slate-300">自动剔除不可用节点</span>
            <input
              type="checkbox"
              checked={pool.autoFilter}
              onChange={(e) => onUpdatePool({ ...pool, autoFilter: e.target.checked })}
              className="accent-blue-600"
            />
          </label>

          <label className="flex items-center justify-between gap-3 py-2 border-b border-slate-100 dark:border-slate-800/70 cursor-pointer">
            <span className="text-slate-700 dark:text-slate-300">后台定时动态筛选</span>
            <input
              type="checkbox"
              checked={pool.backgroundProbeEnabled}
              onChange={(e) =>
                onUpdatePool({ ...pool, backgroundProbeEnabled: e.target.checked })
              }
              className="accent-blue-600"
            />
          </label>

          <label className="flex items-center justify-between gap-3 py-2 border-b border-slate-100 dark:border-slate-800/70 cursor-pointer">
            <span className="text-slate-700 dark:text-slate-300">挂在托盘时暂停界面定时探测</span>
            <input
              type="checkbox"
              checked={pool.pauseProbeWhenHidden}
              onChange={(e) =>
                onUpdatePool({ ...pool, pauseProbeWhenHidden: e.target.checked })
              }
              className="accent-blue-600"
            />
          </label>

          <label className="flex items-center justify-between gap-3 py-2 border-b border-slate-100 dark:border-slate-800/70 cursor-pointer">
            <span className="text-slate-700 dark:text-slate-300">默认将新订阅加入前置池</span>
            <input
              type="checkbox"
              checked={pool.autoIncludeSubs}
              onChange={(e) =>
                onUpdatePool({ ...pool, autoIncludeSubs: e.target.checked })
              }
              className="accent-blue-600"
            />
          </label>

          <label className="flex items-center justify-between gap-3 py-2 border-b border-slate-100 dark:border-slate-800/70 cursor-pointer">
            <span className="text-slate-700 dark:text-slate-300">默认将手动节点加入落地池</span>
            <input
              type="checkbox"
              checked={pool.autoIncludeCustom}
              onChange={(e) =>
                onUpdatePool({ ...pool, autoIncludeCustom: e.target.checked })
              }
              className="accent-blue-600"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1.5">
              筛选间隔
            </label>
            <select
              value={pool.probeIntervalSec}
              onChange={(e) =>
                onUpdatePool({ ...pool, probeIntervalSec: Number(e.target.value) })
              }
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
            >
              <option value={30}>每 30 秒（更快）</option>
              <option value={60}>每 60 秒（推荐）</option>
              <option value={120}>每 2 分钟（更省资源）</option>
              <option value={300}>每 5 分钟（极低占用）</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1.5">
              单次探测并发
            </label>
            <select
              value={pool.probeConcurrency}
              onChange={(e) =>
                onUpdatePool({ ...pool, probeConcurrency: Number(e.target.value) })
              }
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
            >
              <option value={2}>2 并发（最低占用）</option>
              <option value={3}>3 并发（推荐）</option>
              <option value={5}>5 并发（较快）</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1.5">
              每池最多生效节点数
            </label>
            <select
              value={pool.maxActivePerPool}
              onChange={(e) =>
                onUpdatePool({ ...pool, maxActivePerPool: Number(e.target.value) })
              }
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
            >
              <option value={4}>最多 4 个（最省内存）</option>
              <option value={6}>最多 6 个</option>
              <option value={8}>最多 8 个（推荐）</option>
              <option value={12}>最多 12 个</option>
            </select>
          </div>
        </div>
      </section>
    </div>
  );
}
