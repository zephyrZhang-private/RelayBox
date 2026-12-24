import { useState } from 'react';
import { ArrowRight, ArrowRightLeft, Gauge, Plus, RefreshCw } from 'lucide-react';
import { ClientSettings, ProxyChain, ProxyNode } from '../types/proxy';
import {
  ENCRYPTION_LABELS,
  ROLE_LABELS,
  formatLatency,
} from '../utils/format';
import { isUnprobedNode } from '../utils/demoDetect';
import { TopologyView } from './TopologyView';

interface OverviewPageProps {
  chains: ProxyChain[];
  activeChain: ProxyChain | null;
  onSelectChain: (chainId: string) => void;
  nodes: ProxyNode[];
  settings: ClientSettings;
  connected: boolean;
  probingAll: boolean;
  onProbeChain: () => void;
  onProbeNode: (nodeId: string) => void;
  onManualSwitchHopBackup: (chainId: string, hopId: string, targetNodeId: string) => void;
  onNavigateConfig: () => void;
  onNavigateBuilder: () => void;
  onNavigateNodes: () => void;
  onNavigateGuide: () => void;
}

export function OverviewPage({
  chains,
  activeChain,
  onSelectChain,
  nodes,
  settings,
  connected,
  probingAll,
  onProbeChain,
  onProbeNode,
  onManualSwitchHopBackup,
  onNavigateConfig,
  onNavigateBuilder,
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

  if (!activeChain || activeChain.hops.length === 0) {
    return (
      <div className="space-y-6 max-w-3xl">
        <section className="surface-panel p-8 space-y-5">
          <div className="space-y-2">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              {nodes.length === 0 ? '欢迎使用 RelayBox' : '节点已就绪，请组成一条链路'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {nodes.length === 0
                ? '这里不包含任何演示假节点。按下方步骤添加你的真实节点即可开始使用，默认仅对指定站点走代理。'
                : `你已保存 ${nodes.length} 个真实节点。前往「链式路由」把节点连成 1 条或多跳链路即可启用。`}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="rounded-lg border border-slate-200/80 dark:border-white/[0.07] bg-slate-50/70 dark:bg-white/[0.025] p-4 space-y-1">
              <div className="font-mono text-[11px] text-blue-600 dark:text-blue-400">01</div>
              <div className="font-medium text-slate-900 dark:text-slate-100">添加节点 / 订阅</div>
              <div className="text-slate-500 dark:text-slate-400">
                支持 VPS 或本机其他代理端口
              </div>
            </div>
            <div className="rounded-lg border border-slate-200/80 dark:border-white/[0.07] bg-slate-50/70 dark:bg-white/[0.025] p-4 space-y-1">
              <div className="font-mono text-[11px] text-blue-600 dark:text-blue-400">02</div>
              <div className="font-medium text-slate-900 dark:text-slate-100">组成代理链</div>
              <div className="text-slate-500 dark:text-slate-400">
                单跳或多跳，按需添加分流域名
              </div>
            </div>
            <div className="rounded-lg border border-slate-200/80 dark:border-white/[0.07] bg-slate-50/70 dark:bg-white/[0.025] p-4 space-y-1">
              <div className="font-mono text-[11px] text-blue-600 dark:text-blue-400">03</div>
              <div className="font-medium text-slate-900 dark:text-slate-100">导出或打包使用</div>
              <div className="text-slate-500 dark:text-slate-400">
                生成 sing-box 配置或桌面客户端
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
          <button
            type="button"
            onClick={onProbeChain}
            disabled={probingAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${probingAll ? 'animate-spin' : ''}`} />
            <span>{probingAll ? '测速中...' : '测速'}</span>
          </button>
        </div>
      </div>

      {/* Main simplified flow card */}
      <section className="surface-panel p-5 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">
              {activeChain.name}
            </h2>
            {activeChain.description && (
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {activeChain.description}
              </p>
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

        <TopologyView
          chain={activeChain}
          nodes={nodes}
          settings={settings}
          connected={connected}
          selectedHopId={selectedRow?.hop.id ?? null}
          onSelectHop={setSelectedHopId}
        />

        {selectedRow && selectedRow.activeNode && (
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

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onProbeNode(selectedRow.activeNode!.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.06] whitespace-nowrap"
              >
                <Gauge className="w-3.5 h-3.5" />
                <span>重测</span>
              </button>
              {selectedRow.hop.backupNodeIds.length > 0 && (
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
              )}
            </div>
          </div>
        )}
      </section>

      {/* Calm 3-item summary strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="surface-panel p-4 space-y-1">
          <div className="text-xs text-slate-500 dark:text-slate-400">当前分流模式</div>
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {routingModeLabel}
          </div>
        </div>
        <div className="surface-panel p-4 space-y-1">
          <div className="text-xs text-slate-500 dark:text-slate-400">本机入口</div>
          <div className="text-sm font-semibold font-mono text-slate-900 dark:text-slate-100">
            {settings.tunEnabled
              ? settings.platform === 'macos'
                ? 'TUN 虚拟网卡 (utun)'
                : 'TUN 虚拟网卡 (WinTUN)'
              : `127.0.0.1:${settings.mixedPort}`}
          </div>
        </div>
        <div className="surface-panel p-4 space-y-1">
          <div className="text-xs text-slate-500 dark:text-slate-400">节点总数 / 当前跳数</div>
          <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {nodes.length} / {activeChain.hops.length}
          </div>
        </div>
      </div>
    </div>
  );
}
