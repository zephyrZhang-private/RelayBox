import { useState } from 'react';
import { ArrowRight, ArrowRightLeft, Gauge, Globe, Plus, RefreshCw } from 'lucide-react';
import { ClientSettings, ProxyChain, ProxyNode, RelayPoolConfig } from '../types/proxy';
import {
  ENCRYPTION_LABELS,
  PROTOCOL_LABELS,
  ROLE_LABELS,
  formatLatency,
} from '../utils/format';
import { isUnprobedNode } from '../utils/demoDetect';
import { resolveRelayPool } from '../utils/relayPool';
import { HelpTip } from './HelpTip';
import { TopologyView } from './TopologyView';

export interface ActiveChainTestResult {
  ok: boolean;
  latencyMs: number;
  statusCode: number | null;
  testedAt: string;
  message?: string;
}

export interface ActiveChainSpeedResult {
  ok: boolean;
  speedMbps: number;
  speedMBs: number;
  bytesDownloaded: number;
  durationMs: number;
  latencyMs: number;
  testedAt: string;
  message?: string;
}

interface OverviewPageProps {
  chains: ProxyChain[];
  activeChain: ProxyChain | null;
  onSelectChain: (chainId: string) => void;
  nodes: ProxyNode[];
  relayPool: RelayPoolConfig;
  settings: ClientSettings;
  connected: boolean;
  testingChain: boolean;
  speedTestingChain: boolean;
  chainTestResult: ActiveChainTestResult | null;
  chainSpeedResult: ActiveChainSpeedResult | null;
  onTestActiveChain: () => void;
  onSpeedTestActiveChain: () => void;
  onManualSwitchHopBackup: (chainId: string, hopId: string, targetNodeId: string) => void;
  onNavigateConfig: () => void;
  onNavigateBuilder: () => void;
  onNavigatePool: () => void;
  onNavigateNodes: () => void;
  onNavigateGuide: () => void;
}

export function OverviewPage({
  chains,
  activeChain,
  onSelectChain,
  nodes,
  relayPool,
  settings,
  connected,
  testingChain,
  speedTestingChain,
  chainTestResult,
  chainSpeedResult,
  onTestActiveChain,
  onSpeedTestActiveChain,
  onManualSwitchHopBackup,
  onNavigateConfig,
  onNavigateBuilder,
  onNavigatePool,
  onNavigateNodes,
  onNavigateGuide,
}: OverviewPageProps) {
  const [selectedHopId, setSelectedHopId] = useState<string | null>(
    activeChain?.hops[0]?.id ?? null,
  );

  const routingModeLabel =
    settings.routingMode === 'selected'
      ? '仅指定站点代理'
      : settings.routingMode === 'bypass-cn'
        ? '绕过国内'
        : '全局代理';

  const hasActiveStructure = Boolean(
    activeChain && (activeChain.hops.length > 0 || activeChain.useRelayPool),
  );

  if (!activeChain || !hasActiveStructure) {
    return (
      <div className="space-y-6 max-w-3xl">
        <section className="surface-panel p-8 space-y-5">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              {nodes.length === 0 ? '欢迎使用 RelayBox' : '节点已就绪，请组成一条链路'}
            </h2>
            <HelpTip
              align="left"
              text={
                nodes.length === 0
                  ? '不含演示假节点，添加真实节点即可开始使用。'
                  : `已保存 ${nodes.length} 个节点，前往「链式路由」组成链路即可启用。`
              }
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="rounded-lg border border-slate-200/80 dark:border-white/[0.07] bg-slate-50/70 dark:bg-white/[0.025] p-4 space-y-1">
              <div className="font-mono text-[11px] text-blue-600 dark:text-blue-400">01</div>
              <div className="font-medium text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <span>添加节点 / 订阅</span>
                <HelpTip text="支持 VPS 或本机代理端口" />
              </div>
            </div>
            <div className="rounded-lg border border-slate-200/80 dark:border-white/[0.07] bg-slate-50/70 dark:bg-white/[0.025] p-4 space-y-1">
              <div className="font-mono text-[11px] text-blue-600 dark:text-blue-400">02</div>
              <div className="font-medium text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <span>组成代理链</span>
                <HelpTip text="支持单跳、多跳或启用动态跳板池" />
              </div>
            </div>
            <div className="rounded-lg border border-slate-200/80 dark:border-white/[0.07] bg-slate-50/70 dark:bg-white/[0.025] p-4 space-y-1">
              <div className="font-mono text-[11px] text-blue-600 dark:text-blue-400">03</div>
              <div className="font-medium text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <span>连接或导出</span>
                <HelpTip text="桌面端一键连接，也可导出 sing-box 配置" />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            {nodes.length === 0 ? (
              <button
                type="button"
                onClick={onNavigateNodes}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-500 text-white whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>添加第一个节点</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onNavigateBuilder}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-500 text-white whitespace-nowrap"
              >
                <span>去配置代理链</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onNavigateGuide}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.06] whitespace-nowrap"
            >
              查看使用说明
            </button>
          </div>
        </section>
      </div>
    );
  }

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const hopRows = activeChain.hops.map((hop, idx) => {
    const activeNode = nodeMap.get(hop.activeNodeId) || nodeMap.get(hop.nodeId);
    const isUnprobed = activeNode ? isUnprobedNode(activeNode) : false;
    return {
      hop,
      idx,
      activeNode,
      isUnprobed,
      hopLatency: activeNode?.latencyMs ?? null,
    };
  });
  const selectedRow = hopRows.find((r) => r.hop.id === selectedHopId) ?? hopRows[0] ?? null;
  const resolvedPool = resolveRelayPool(relayPool, nodes);
  const manualExitNode =
    hopRows.length > 0 ? hopRows[hopRows.length - 1].activeNode ?? null : null;
  const primaryPoolEntry = resolvedPool.entry.activeNodes[0] ?? null;
  const primaryPoolExit = resolvedPool.exit.activeNodes[0] ?? null;
  const currentExitNode = activeChain.useRelayPool
    ? primaryPoolExit || primaryPoolEntry
    : manualExitNode;
  const localEntryText = settings.tunEnabled
    ? settings.platform === 'macos'
      ? 'TUN (utun)'
      : 'TUN (WinTUN)'
    : `127.0.0.1:${settings.mixedPort}`;

  const renderPoolNodeLatency = (node: ProxyNode) => {
    if (node.status === 'probing') {
      return <span className="text-blue-600 dark:text-blue-400">测速中</span>;
    }
    if (node.simulatedFault || node.status === 'offline') {
      return <span className="text-red-500">不可用</span>;
    }
    if (isUnprobedNode(node)) {
      return <span className="text-slate-400">待实测</span>;
    }
    return (
      <span
        className={
          node.status === 'degraded'
            ? 'text-amber-600 dark:text-amber-400'
            : 'text-emerald-600 dark:text-emerald-400'
        }
      >
        {node.lastProbeKind === 'tcp' ? 'TCP ' : ''}
        {formatLatency(node.latencyMs)}
      </span>
    );
  };

  return (
    <div className="space-y-5">
      {/* Compact toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/75 dark:bg-white/[0.045] overflow-x-auto max-w-full">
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
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-[#171E2C] dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {chain.name}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onNavigateBuilder}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-slate-200 bg-white dark:bg-[#121824] hover:bg-slate-50 dark:hover:bg-white/[0.06] whitespace-nowrap"
          >
            编辑链路
          </button>
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              onClick={onTestActiveChain}
              disabled={testingChain}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-slate-200 bg-white dark:bg-[#121824] hover:bg-slate-50 dark:hover:bg-white/[0.06] disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${testingChain ? 'animate-spin' : ''}`} />
              <span>{testingChain ? '测试中...' : '延迟测试'}</span>
            </button>
            <HelpTip
              align="right"
              side="bottom"
              text="仅通过当前已连接链路发送一次轻量请求测量端到端延迟（ms），不会触发节点切换或中断连接。"
            />
          </div>
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              onClick={onSpeedTestActiveChain}
              disabled={speedTestingChain}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-60 whitespace-nowrap"
            >
              <Gauge className={`w-3.5 h-3.5 ${speedTestingChain ? 'animate-pulse' : ''}`} />
              <span>{speedTestingChain ? '测速中...' : '测速'}</span>
            </button>
            <HelpTip
              align="right"
              side="bottom"
              text="通过当前已连接的代理链路执行真实下载测速（上限 10 MB），显示实际带宽 Mbps 与 MB/s，不会重启内核或切换节点。"
            />
          </div>
        </div>
      </div>

      {/* Main simplified flow card */}
      <section className="surface-panel p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <h2 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 truncate">
              {activeChain.name}
            </h2>
            {activeChain.description && (
              <HelpTip align="left" text={activeChain.description} />
            )}
          </div>
          <button
            type="button"
            onClick={onNavigateConfig}
            className="text-xs text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
          >
            导出 sing-box / 打包
          </button>
        </div>

        {activeChain.useRelayPool ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-slate-50/90 dark:bg-[#0A0E16] border border-slate-200/80 dark:border-white/[0.06] px-4 py-5 grid grid-cols-1 lg:grid-cols-[1fr_auto_1.25fr_auto_1.25fr] items-stretch gap-3 text-xs">
              <div className="rounded-lg bg-white dark:bg-[#121824] border border-slate-200/90 dark:border-white/[0.08] p-3.5 flex flex-col justify-between">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">本机入口</div>
                <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {localEntryText}
                </div>
                <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                  {connected ? (
                    <span className="text-emerald-600 dark:text-emerald-400 font-medium">正在转发</span>
                  ) : (
                    '待连接'
                  )}
                </div>
              </div>

              <div className="flex items-center justify-center">
                <ArrowRight className="w-4 h-4 text-blue-500 shrink-0 rotate-90 lg:rotate-0" />
              </div>

              <div className="rounded-lg bg-white dark:bg-[#121824] border border-blue-500/35 p-3.5 flex flex-col justify-between min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-blue-600 dark:text-blue-400 font-medium">
                    前置跳板池（入口）
                  </span>
                  <span className="font-mono text-[10.5px] text-slate-500 dark:text-slate-400">
                    {resolvedPool.entry.activeNodes.length}/{resolvedPool.entry.selectedNodes.length}
                  </span>
                </div>
                <div className="mt-1 font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {primaryPoolEntry ? primaryPoolEntry.name : '未选择前置节点'}
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  <span className="truncate">
                    {primaryPoolEntry
                      ? `${PROTOCOL_LABELS[primaryPoolEntry.protocol]} · ${primaryPoolEntry.server}:${primaryPoolEntry.port}`
                      : '点击下方管理跳板池'}
                  </span>
                  {primaryPoolEntry && (
                    <span className="shrink-0">{renderPoolNodeLatency(primaryPoolEntry)}</span>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-center">
                <ArrowRight className="w-4 h-4 text-emerald-500 shrink-0 rotate-90 lg:rotate-0" />
              </div>

              <div className="rounded-lg bg-white dark:bg-[#121824] border border-emerald-500/40 p-3.5 flex flex-col justify-between min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                    <Globe className="w-3 h-3" />
                    <span>当前出口（落地池）</span>
                  </span>
                  <span className="font-mono text-[10.5px] text-slate-500 dark:text-slate-400">
                    {resolvedPool.exit.activeNodes.length}/{resolvedPool.exit.selectedNodes.length}
                  </span>
                </div>
                <div className="mt-1 font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {primaryPoolExit
                    ? primaryPoolExit.name
                    : primaryPoolEntry
                      ? `${primaryPoolEntry.name}（单跳出口）`
                      : '未选择出口节点'}
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  <span className="truncate">
                    {currentExitNode
                      ? `${PROTOCOL_LABELS[currentExitNode.protocol]} · ${currentExitNode.server}:${currentExitNode.port}`
                      : '请前往跳板池勾选出口'}
                  </span>
                  {currentExitNode && (
                    <span className="shrink-0">{renderPoolNodeLatency(currentExitNode)}</span>
                  )}
                </div>
              </div>
            </div>

            {/* Active Relay Pool Nodes Overview */}
            <div className="pt-3 border-t border-slate-200/80 dark:border-white/[0.06] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <span>跳板池当前生效节点</span>
                  {(resolvedPool.entry.usedFallback || resolvedPool.exit.usedFallback) && (
                    <span className="text-[11px] text-amber-600 dark:text-amber-400">
                      （兜底模式）
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={onNavigatePool}
                  className="text-xs text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
                >
                  管理跳板池
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
                <div className="rounded-lg border border-slate-200/70 dark:border-white/[0.06] bg-slate-50/50 dark:bg-white/[0.02] p-3 space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="font-medium text-blue-600 dark:text-blue-400">前置池（入口）</span>
                    <span className="font-mono">
                      生效 {resolvedPool.entry.activeNodes.length} / 已选 {resolvedPool.entry.selectedNodes.length}
                    </span>
                  </div>
                  {resolvedPool.entry.activeNodes.length === 0 ? (
                    <div className="text-[11px] text-slate-400">暂未选择前置节点</div>
                  ) : (
                    <div className="divide-y divide-slate-200/50 dark:divide-white/[0.05] max-h-[164px] overflow-y-auto pr-1">
                      {resolvedPool.entry.activeNodes.map((n, i) => (
                        <div key={n.id} className="py-1.5 flex items-center justify-between gap-2 min-w-0">
                          <div className="min-w-0 flex items-center gap-2">
                            <span className="font-mono text-[10px] text-slate-400 shrink-0">
                              #{i + 1}
                            </span>
                            <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                              {n.name}
                            </span>
                            <span className="font-mono text-[10px] text-slate-400 shrink-0">
                              {PROTOCOL_LABELS[n.protocol]}
                            </span>
                          </div>
                          <span className="font-mono text-[11px] tabular-nums shrink-0">
                            {renderPoolNodeLatency(n)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-slate-200/70 dark:border-white/[0.06] bg-slate-50/50 dark:bg-white/[0.02] p-3 space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="font-medium text-emerald-600 dark:text-emerald-400">落地池（出口）</span>
                    <span className="font-mono">
                      生效 {resolvedPool.exit.activeNodes.length} / 已选 {resolvedPool.exit.selectedNodes.length}
                    </span>
                  </div>
                  {resolvedPool.exit.activeNodes.length === 0 ? (
                    <div className="text-[11px] text-slate-400">暂未选择出口节点（将直接由前置池出站）</div>
                  ) : (
                    <div className="divide-y divide-slate-200/50 dark:divide-white/[0.05] max-h-[164px] overflow-y-auto pr-1">
                      {resolvedPool.exit.activeNodes.map((n, i) => (
                        <div key={n.id} className="py-1.5 flex items-center justify-between gap-2 min-w-0">
                          <div className="min-w-0 flex items-center gap-2">
                            <span className="font-mono text-[10px] text-slate-400 shrink-0">
                              #{i + 1}
                            </span>
                            <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                              {n.name}
                            </span>
                            <span className="font-mono text-[10px] text-slate-400 shrink-0">
                              {PROTOCOL_LABELS[n.protocol]}
                            </span>
                          </div>
                          <span className="font-mono text-[11px] tabular-nums shrink-0">
                            {renderPoolNodeLatency(n)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <TopologyView
            chain={activeChain}
            nodes={nodes}
            settings={settings}
            connected={connected}
            selectedHopId={selectedRow?.hop.id ?? null}
            onSelectHop={setSelectedHopId}
          />
        )}

        {!activeChain.useRelayPool && selectedRow && selectedRow.activeNode && (
          <div className="pt-4 border-t border-slate-200/80 dark:border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs min-w-0">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                跳点 0{selectedRow.idx + 1} · {selectedRow.activeNode.name}
              </span>
              <span className="text-slate-400">·</span>
              <span className="text-slate-500 dark:text-slate-400">
                {ROLE_LABELS[selectedRow.hop.role]}
              </span>
              <span className="text-slate-400">·</span>
              <span className="font-mono text-slate-600 dark:text-slate-300">
                {selectedRow.activeNode.server}:{selectedRow.activeNode.port}
              </span>
              <span className="text-slate-400">·</span>
              <span className="text-slate-500 dark:text-slate-400">
                {ENCRYPTION_LABELS[selectedRow.activeNode.encryption]}
              </span>
              <span className="text-slate-400">·</span>
              <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                {selectedRow.isUnprobed ? '待实测' : formatLatency(selectedRow.hopLatency)}
              </span>
            </div>

            {selectedRow.hop.backupNodeIds.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const nextBackup = selectedRow.hop.backupNodeIds.find(
                      (id) => id !== selectedRow.hop.activeNodeId,
                    );
                    if (nextBackup) {
                      onManualSwitchHopBackup(activeChain.id, selectedRow.hop.id, nextBackup);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.06] whitespace-nowrap"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  <span>切换备用</span>
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Calm 4-item summary strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="surface-panel p-4 space-y-1">
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <span>当前链路延迟</span>
            <HelpTip text="点击右上角「延迟测试」获取当前已连接链路的实际端到端延迟（ms）" />
          </div>
          <div
            className={`text-sm font-semibold font-mono tabular-nums ${
              !connected
                ? 'text-slate-400 dark:text-slate-500'
                : !chainTestResult
                  ? 'text-slate-900 dark:text-slate-100'
                  : chainTestResult.ok
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-red-500'
            }`}
          >
            {!connected
              ? '未连接'
              : testingChain
                ? '测试中...'
                : !chainTestResult
                  ? '未测试'
                  : chainTestResult.ok
                    ? `${chainTestResult.latencyMs} ms`
                    : '测试失败'}
          </div>
        </div>
        <div className="surface-panel p-4 space-y-1">
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <span>当前链路速度</span>
            <HelpTip text="点击右上角「测速」执行真实下载带宽测试（Mbps / MB/s）" />
          </div>
          <div
            className={`text-sm font-semibold font-mono tabular-nums ${
              !connected
                ? 'text-slate-400 dark:text-slate-500'
                : !chainSpeedResult
                  ? 'text-slate-900 dark:text-slate-100'
                  : chainSpeedResult.ok
                    ? 'text-blue-600 dark:text-blue-400'
                    : 'text-red-500'
            }`}
          >
            {!connected
              ? '未连接'
              : speedTestingChain
                ? '测速中...'
                : !chainSpeedResult
                  ? '未测速'
                  : chainSpeedResult.ok
                    ? `${chainSpeedResult.speedMbps.toFixed(1)} Mbps`
                    : '测速失败'}
            {connected && !speedTestingChain && chainSpeedResult?.ok && (
              <span className="ml-1.5 text-[11px] font-normal text-slate-500 dark:text-slate-400">
                ({chainSpeedResult.speedMBs.toFixed(2)} MB/s)
              </span>
            )}
          </div>
        </div>
        <div className="surface-panel p-4 space-y-1 min-w-0">
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <span>当前出口节点</span>
            <HelpTip
              text={
                activeChain.useRelayPool
                  ? '显示落地跳板池当前排在首位的生效出口节点（若未选落地池则由前置池直接出站）'
                  : '显示当前链式路由最后一跳（出口）的节点名称与地址'
              }
            />
          </div>
          <div
            className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate"
            title={
              currentExitNode
                ? `${currentExitNode.name} (${currentExitNode.server}:${currentExitNode.port})`
                : undefined
            }
          >
            {currentExitNode ? currentExitNode.name : '未配置出口'}
          </div>
          {currentExitNode && (
            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
              {currentExitNode.server}:{currentExitNode.port}
            </div>
          )}
        </div>
        <div className="surface-panel p-4 space-y-1 min-w-0">
          <div className="text-xs text-slate-500 dark:text-slate-400">分流与入口</div>
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
            {routingModeLabel}
          </div>
          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
            {localEntryText}
          </div>
        </div>
      </div>
    </div>
  );
}
