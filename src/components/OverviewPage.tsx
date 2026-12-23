import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Gauge,
  RefreshCw,
  ShieldAlert,
  WifiOff,
  Zap,
} from 'lucide-react';
import {
  ClientSettings,
  ProxyChain,
  ProxyNode,
  TrafficSample,
} from '../types/proxy';
import {
  ENCRYPTION_LABELS,
  PROTOCOL_LABELS,
  ROLE_LABELS,
  formatBytesGb,
  formatLatency,
  formatSpeed,
} from '../utils/format';
import { TopologyView } from './TopologyView';
import { TrafficChart } from './TrafficChart';

interface OverviewPageProps {
  chains: ProxyChain[];
  activeChain: ProxyChain;
  onSelectChain: (chainId: string) => void;
  nodes: ProxyNode[];
  settings: ClientSettings;
  connected: boolean;
  trafficHistory: TrafficSample[];
  totalUsedGb: number;
  probingAll: boolean;
  onProbeChain: () => void;
  onProbeNode: (nodeId: string) => void;
  onToggleFault: (nodeId: string) => void;
  onManualSwitchHopBackup: (chainId: string, hopId: string, targetNodeId: string) => void;
  onNavigateConfig: () => void;
  onNavigateBuilder: () => void;
}

export function OverviewPage({
  chains,
  activeChain,
  onSelectChain,
  nodes,
  settings,
  connected,
  trafficHistory,
  totalUsedGb,
  probingAll,
  onProbeChain,
  onProbeNode,
  onToggleFault,
  onManualSwitchHopBackup,
  onNavigateConfig,
  onNavigateBuilder,
}: OverviewPageProps) {
  const [selectedHopId, setSelectedHopId] = useState<string | null>(
    activeChain.hops[0]?.id ?? null,
  );
  const [chartMode, setChartMode] = useState<'throughput' | 'latency'>('throughput');

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const latestSample = trafficHistory[trafficHistory.length - 1];

  // Compute live upstream readiness for every hop
  let upstreamHealthy = connected;
  let totalRtt = 0;
  let readyHops = 0;

  const hopRows = activeChain.hops.map((hop, idx) => {
    const activeNode = nodeMap.get(hop.activeNodeId) || nodeMap.get(hop.nodeId);
    const isOffline = !activeNode || activeNode.status === 'offline' || activeNode.latencyMs === null;
    const isDegraded = activeNode?.status === 'degraded';
    const upstreamOk = connected ? upstreamHealthy : false;
    const hopLatency = activeNode?.latencyMs ?? null;

    if (connected && !isOffline && upstreamOk) {
      totalRtt += hopLatency ?? 0;
      readyHops += 1;
    }

    if (isOffline) {
      upstreamHealthy = false;
    }

    return {
      hop,
      idx,
      activeNode,
      isOffline,
      isDegraded,
      upstreamOk,
      hopLatency,
      cumulative: isOffline || !upstreamOk ? null : totalRtt,
      isBackupActive: hop.activeNodeId !== hop.nodeId,
    };
  });

  const allHopsReady = connected && readyHops === activeChain.hops.length && activeChain.hops.length > 0;
  const selectedRow = hopRows.find((r) => r.hop.id === selectedHopId) ?? hopRows[0] ?? null;

  return (
    <div className="space-y-6">
      {/* Toolbar: chain selector tabs + test action */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/70 overflow-x-auto max-w-full">
          {chains.map((chain) => {
            const active = chain.id === activeChain.id;
            return (
              <button
                key={chain.id}
                type="button"
                onClick={() => {
                  onSelectChain(chain.id);
                  setSelectedHopId(chain.hops[0]?.id ?? null);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {chain.name}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onNavigateBuilder}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 bg-white dark:bg-[#141B29] hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            编辑拓扑
          </button>
          <button
            type="button"
            onClick={onProbeChain}
            disabled={probingAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${probingAll ? 'animate-spin' : ''}`} />
            <span>{probingAll ? '探测中...' : '实时测速'}</span>
          </button>
        </div>
      </div>

      {/* Hero Anchor: Interactive Multi-Hop Chain Topology */}
      <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {activeChain.name}
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {activeChain.description}
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            <span>{activeChain.hops.length} 跳链路</span>
            <span aria-hidden="true">·</span>
            <span>探测间隔 {activeChain.failover.probeIntervalSec}s</span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={onNavigateConfig}
              className="text-blue-600 dark:text-blue-400 hover:underline font-sans"
            >
              导出 sing-box 配置
            </button>
          </div>
        </div>

        <TopologyView
          chain={activeChain}
          nodes={nodes}
          settings={settings}
          connected={connected}
          selectedHopId={selectedRow?.hop.id ?? null}
          onSelectHop={setSelectedHopId}
        />

        {/* Inline Hop Inspector */}
        {selectedRow && selectedRow.activeNode && (
          <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  已选跳点 0{selectedRow.idx + 1} · {ROLE_LABELS[selectedRow.hop.role]}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-slate-700 dark:text-slate-200">
                  {selectedRow.activeNode.server}:{selectedRow.activeNode.port}
                </span>
                <span aria-hidden="true">·</span>
                <span>{ENCRYPTION_LABELS[selectedRow.activeNode.encryption]}</span>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                <span>单跳 RTT: {formatLatency(selectedRow.hopLatency)}</span>
                <span aria-hidden="true">·</span>
                <span>抖动: {selectedRow.activeNode.jitterMs.toFixed(1)} ms</span>
                <span aria-hidden="true">·</span>
                <span>丢包: {selectedRow.activeNode.lossPercent.toFixed(1)}%</span>
                <span aria-hidden="true">·</span>
                <span>保活连接: {(selectedRow.activeNode.keepAliveMs / 1000).toFixed(1)}s</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onProbeNode(selectedRow.activeNode!.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <Gauge className="w-3.5 h-3.5" />
                <span>重测该跳</span>
              </button>

              {selectedRow.hop.backupNodeIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const pool = [selectedRow.hop.nodeId, ...selectedRow.hop.backupNodeIds];
                    const currentIdx = pool.indexOf(selectedRow.hop.activeNodeId);
                    const nextId = pool[(currentIdx + 1) % pool.length];
                    onManualSwitchHopBackup(activeChain.id, selectedRow.hop.id, nextId);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  <span>切换备用</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => onToggleFault(selectedRow.activeNode!.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  selectedRow.activeNode.simulatedFault
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    : 'bg-red-600/10 text-red-600 hover:bg-red-600/20 dark:bg-red-500/15 dark:text-red-400 dark:hover:bg-red-500/25'
                }`}
              >
                <Zap className="w-3.5 h-3.5" />
                <span>
                  {selectedRow.activeNode.simulatedFault ? '恢复该节点' : '模拟前置断线'}
                </span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 4-Column Tabular KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">端到端链式延迟</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {allHopsReady ? `${totalRtt} ms` : connected ? '异常' : '—'}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            {allHopsReady
              ? `${activeChain.hops.length} 跳累加 RTT · 自动校验前置`
              : connected
                ? '存在中断跳点，等待故障转移'
                : '连接后实时计算链路延迟'}
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">实时转发速率</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {connected && latestSample ? formatSpeed(latestSample.downloadMbps) : '0.0 Mbps'}
          </div>
          <div className="mt-1.5 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
            上行 {connected && latestSample ? formatSpeed(latestSample.uploadMbps) : '0.0 Mbps'}
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">本期累计流量</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {formatBytesGb(totalUsedGb)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            跨 {nodes.length} 个订阅节点统计
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">前置链路健康度</div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {readyHops}/{activeChain.hops.length}
            </span>
            <span
              className={`text-xs font-medium ${
                allHopsReady
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : connected
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {allHopsReady ? '全链就绪' : connected ? '需关注' : '已断开'}
            </span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            故障转移阈值 {activeChain.failover.failureThreshold} 次 · 冷却 {activeChain.failover.cooldownSec}s
          </div>
        </div>
      </section>

      {/* Bottom Split: Real-time Chart & Upstream Dependency Matrix */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <section className="xl:col-span-7 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-blue-500" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                实时流量与延迟监控
              </h3>
            </div>
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800/80">
              <button
                type="button"
                onClick={() => setChartMode('throughput')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  chartMode === 'throughput'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                吞吐速率
              </button>
              <button
                type="button"
                onClick={() => setChartMode('latency')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  chartMode === 'latency'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                延迟趋势
              </button>
            </div>
          </div>

          <div className="flex-1 flex flex-col justify-end">
            <TrafficChart samples={trafficHistory} mode={chartMode} />
          </div>
        </section>

        <section className="xl:col-span-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 flex flex-col">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              前置状态依赖矩阵
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              链式代理中每一跳均依赖上一跳就绪状态，任一前置超时将触发熔断切换。
            </p>
          </div>

          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-3">跳点</th>
                  <th className="py-2 pr-3">协议</th>
                  <th className="py-2 pr-3">前置状态</th>
                  <th className="py-2 text-right">单跳 / 累计</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
                {hopRows.map((row) => (
                  <tr
                    key={row.hop.id}
                    onClick={() => setSelectedHopId(row.hop.id)}
                    className={`cursor-pointer transition-colors ${
                      selectedRow?.hop.id === row.hop.id
                        ? 'bg-blue-50/70 dark:bg-blue-500/10'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="py-3 pr-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-[140px]">
                        0{row.idx + 1} · {row.activeNode?.name ?? '缺失'}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {ROLE_LABELS[row.hop.role]}
                        {row.isBackupActive ? ' · 备用接管' : ''}
                      </div>
                    </td>
                    <td className="py-3 pr-3 font-mono text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {row.activeNode ? PROTOCOL_LABELS[row.activeNode.protocol] : '—'}
                    </td>
                    <td className="py-3 pr-3 whitespace-nowrap">
                      {!connected ? (
                        <span className="text-slate-400">未启动</span>
                      ) : row.isOffline ? (
                        <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400">
                          <WifiOff className="w-3.5 h-3.5" />
                          节点超时
                        </span>
                      ) : !row.upstreamOk ? (
                        <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400">
                          <ShieldAlert className="w-3.5 h-3.5" />
                          前置阻断
                        </span>
                      ) : row.isDegraded ? (
                        <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          高抖动
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          就绪
                        </span>
                      )}
                    </td>
                    <td className="py-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <span className="text-slate-900 dark:text-slate-100">
                        {formatLatency(row.hopLatency)}
                      </span>
                      <span className="text-slate-400 mx-1">/</span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {row.cumulative !== null ? `${row.cumulative}ms` : '—'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
