import { useState } from 'react';
import { ArrowRight, ArrowRightLeft, Gauge, Plus, RefreshCw } from 'lucide-react';
import { ClientSettings, ProxyChain, ProxyNode } from '../types/proxy';
import {
  ENCRYPTION_LABELS,
  ROLE_LABELS,
  formatLatency,
} from '../utils/format';
import { isUnprobedNode } from '../utils/demoDetect';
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
  testingChain,
  speedTestingChain,
  chainTestResult,
  chainSpeedResult,
  onTestActiveChain,
  onSpeedTestActiveChain,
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
          <div className="rounded-xl bg-slate-50/90 dark:bg-[#0A0E16] border border-slate-200/80 dark:border-white/[0.06] px-5 py-7 flex flex-col sm:flex-row items-center justify-center gap-4 text-xs">
            <div className="rounded-lg bg-white dark:bg-[#121824] border border-slate-200/90 dark:border-white/[0.08] px-4 py-3 text-center min-w-[140px]">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">本机入口</div>
              <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                127.0.0.1:{settings.mixedPort}
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-blue-500 shrink-0 rotate-90 sm:rotate-0" />
            <div className="rounded-lg bg-white dark:bg-[#121824] border border-blue-500/40 px-4 py-3 text-center min-w-[180px]">
              <div className="text-[11px] text-blue-600 dark:text-blue-400 font-medium">
                动态跳板池已接管
              </div>
              <div className="mt-1 text-slate-700 dark:text-slate-200">
                {connected ? '正在自动择优转发' : '待连接'}
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-emerald-500 shrink-0 rotate-90 sm:rotate-0" />
            <div className="rounded-lg bg-white dark:bg-[#121824] border border-slate-200/90 dark:border-white/[0.08] px-4 py-3 text-center min-w-[140px]">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">目标网络</div>
              <div className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                互联网出口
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
                ? 'TUN (utun)'
                : 'TUN (WinTUN)'
              : `127.0.0.1:${settings.mixedPort}`}
          </div>
        </div>
      </div>
    </div>
  );
}
