import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Globe,
  Laptop,
  Lock,
  ShieldAlert,
  WifiOff,
} from 'lucide-react';
import { ClientSettings, ProxyChain, ProxyNode } from '../types/proxy';
import { ENCRYPTION_LABELS, PROTOCOL_LABELS, ROLE_LABELS, formatLatency } from '../utils/format';

interface TopologyViewProps {
  chain: ProxyChain;
  nodes: ProxyNode[];
  settings: ClientSettings;
  connected: boolean;
  selectedHopId: string | null;
  onSelectHop: (hopId: string) => void;
}

export function TopologyView({
  chain,
  nodes,
  settings,
  connected,
  selectedHopId,
  onSelectHop,
}: TopologyViewProps) {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  // Compute cumulative RTT and upstream dependency readiness
  let upstreamOk = connected;
  let cumulativeMs = 0;

  const hopViews = chain.hops.map((hop, index) => {
    const activeNode = nodeMap.get(hop.activeNodeId) || nodeMap.get(hop.nodeId);
    const primaryNode = nodeMap.get(hop.nodeId);
    const isSwitchedToBackup = hop.activeNodeId !== hop.nodeId;
    const nodeLatency = activeNode?.latencyMs ?? null;
    const isOffline = !activeNode || activeNode.status === 'offline' || nodeLatency === null;
    const isDegraded = activeNode?.status === 'degraded';

    const hopUpstreamReady = connected ? upstreamOk : false;

    if (connected && nodeLatency !== null && upstreamOk) {
      cumulativeMs += nodeLatency;
    }

    if (isOffline) {
      upstreamOk = false;
    }

    return {
      hop,
      index,
      activeNode,
      primaryNode,
      isSwitchedToBackup,
      nodeLatency,
      cumulativeMs: isOffline || !hopUpstreamReady ? null : cumulativeMs,
      isOffline,
      isDegraded,
      hopUpstreamReady,
      backupCount: hop.backupNodeIds.length,
    };
  });

  const chainHealthy = connected && hopViews.every((v) => !v.isOffline);
  const totalCols = hopViews.length + 2;

  return (
    <div className="relative w-full overflow-x-auto pb-2">
      <div
        className="relative min-w-[760px] px-4 py-8 rounded-xl bg-slate-50/90 dark:bg-[#0D121D] border border-slate-200 dark:border-slate-800/90"
        style={{
          backgroundImage:
            'radial-gradient(circle at 1px 1px, rgba(100,116,139,0.16) 1px, transparent 0)',
          backgroundSize: '20px 20px',
        }}
      >
        <div
          className="grid items-stretch gap-0"
          style={{
            gridTemplateColumns: `160px repeat(${hopViews.length}, minmax(168px, 1fr)) 148px`,
          }}
        >
          {/* Local Client Endpoint */}
          <div className="flex items-center">
            <div className="w-full rounded-lg bg-white dark:bg-[#141B29] border border-slate-200 dark:border-slate-700/80 p-3.5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-2">
                <span>本地入站</span>
                <Laptop className="w-3.5 h-3.5 text-slate-400" />
              </div>
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                {settings.platform === 'macos' ? 'macOS 客户端' : 'Windows 客户端'}
              </div>
              <div className="mt-1.5 font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {settings.tunEnabled ? `TUN ${settings.tunStack}` : 'Mixed 代理'} · :{settings.mixedPort}
              </div>
              <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center gap-1.5 text-xs">
                {connected ? (
                  <>
                    <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    <span className="text-emerald-600 dark:text-emerald-400">正在转发</span>
                  </>
                ) : (
                  <span className="text-slate-500 dark:text-slate-400">待机中</span>
                )}
              </div>
            </div>
          </div>

          {/* Intermediate & Exit Hops with live SVG connectors */}
          {hopViews.map((v) => {
            const selected = selectedHopId === v.hop.id;
            const linkColor = !connected
              ? '#475569'
              : v.isOffline || !v.hopUpstreamReady
                ? '#EF4444'
                : v.isDegraded
                  ? '#F59E0B'
                  : '#3B82F6';
            const flowSpeed =
              v.nodeLatency === null
                ? '0s'
                : v.nodeLatency < 30
                  ? '1.0s'
                  : v.nodeLatency < 90
                    ? '1.4s'
                    : '2.0s';

            return (
              <div key={v.hop.id} className="flex items-center">
                {/* Animated SVG Link Connector */}
                <div className="w-8 sm:w-10 shrink-0 flex flex-col items-center justify-center relative">
                  <svg
                    viewBox="0 0 40 24"
                    className="w-full h-6 overflow-visible"
                    aria-hidden="true"
                  >
                    <line
                      x1="0"
                      y1="12"
                      x2="34"
                      y2="12"
                      stroke={linkColor}
                      strokeOpacity="0.28"
                      strokeWidth="2"
                    />
                    {connected && !v.isOffline && v.hopUpstreamReady && (
                      <line
                        x1="0"
                        y1="12"
                        x2="34"
                        y2="12"
                        stroke={linkColor}
                        strokeWidth="2.2"
                        strokeDasharray="6 6"
                        className="animate-packet-flow"
                        style={{ '--flow-duration': flowSpeed } as React.CSSProperties}
                      />
                    )}
                    <path
                      d="M31 7 L38 12 L31 17"
                      fill="none"
                      stroke={linkColor}
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap -mt-0.5">
                    {connected ? formatLatency(v.nodeLatency) : '—'}
                  </span>
                </div>

                {/* Clickable Hop Card */}
                <button
                  type="button"
                  onClick={() => onSelectHop(v.hop.id)}
                  className={`flex-1 min-w-0 text-left rounded-lg p-3.5 transition-all duration-150 bg-white dark:bg-[#141B29] border ${
                    selected
                      ? 'border-blue-500 ring-1 ring-blue-500/40'
                      : v.isOffline
                        ? 'border-red-500/60 dark:border-red-500/50'
                        : 'border-slate-200 dark:border-slate-700/80 hover:border-slate-300 dark:hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 mb-1.5">
                    <span className="whitespace-nowrap">
                      0{v.index + 1} · {ROLE_LABELS[v.hop.role]}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                      {v.activeNode ? PROTOCOL_LABELS[v.activeNode.protocol] : '未知'}
                    </span>
                  </div>

                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {v.activeNode?.name ?? '节点缺失'}
                  </div>

                  <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    <Lock className="w-3 h-3 shrink-0 text-slate-400" />
                    <span className="truncate">
                      {v.activeNode ? ENCRYPTION_LABELS[v.activeNode.encryption] : '—'}
                    </span>
                  </div>

                  <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                    <span className="flex items-center gap-1 min-w-0 truncate">
                      {!connected ? (
                        <span className="text-slate-500 dark:text-slate-400">未连接</span>
                      ) : v.isOffline ? (
                        <>
                          <WifiOff className="w-3.5 h-3.5 text-red-500 shrink-0" />
                          <span className="text-red-600 dark:text-red-400 truncate">链路中断</span>
                        </>
                      ) : !v.hopUpstreamReady ? (
                        <>
                          <ShieldAlert className="w-3.5 h-3.5 text-red-500 shrink-0" />
                          <span className="text-red-600 dark:text-red-400 truncate">前置阻断</span>
                        </>
                      ) : v.isDegraded ? (
                        <>
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                          <span className="text-amber-600 dark:text-amber-400 truncate">高抖动</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          <span className="text-emerald-600 dark:text-emerald-400 truncate">
                            {v.isSwitchedToBackup ? '已切备用' : '前置就绪'}
                          </span>
                        </>
                      )}
                    </span>

                    <span className="font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
                      {connected && v.cumulativeMs !== null ? `累计 ${v.cumulativeMs}ms` : '—'}
                    </span>
                  </div>
                </button>
              </div>
            );
          })}

          {/* Target Outbound */}
          <div className="flex items-center">
            <div className="w-8 sm:w-10 shrink-0 flex flex-col items-center justify-center">
              <svg viewBox="0 0 40 24" className="w-full h-6 overflow-visible" aria-hidden="true">
                <line
                  x1="0"
                  y1="12"
                  x2="34"
                  y2="12"
                  stroke={chainHealthy ? '#10B981' : connected ? '#EF4444' : '#475569'}
                  strokeOpacity="0.3"
                  strokeWidth="2"
                />
                {chainHealthy && (
                  <line
                    x1="0"
                    y1="12"
                    x2="34"
                    y2="12"
                    stroke="#10B981"
                    strokeWidth="2.2"
                    strokeDasharray="6 6"
                    className="animate-packet-flow"
                    style={{ '--flow-duration': '1.2s' } as React.CSSProperties}
                  />
                )}
                <path
                  d="M31 7 L38 12 L31 17"
                  fill="none"
                  stroke={chainHealthy ? '#10B981' : connected ? '#EF4444' : '#475569'}
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>

            <div className="flex-1 min-w-0 rounded-lg bg-white dark:bg-[#141B29] border border-slate-200 dark:border-slate-700/80 p-3.5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-2">
                <span>目标网络</span>
                <Globe className="w-3.5 h-3.5 text-slate-400" />
              </div>
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                互联网出站
              </div>
              <div className="mt-1.5 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {chainHealthy ? `RTT ${cumulativeMs} ms` : connected ? '路由受阻' : '待连接'}
              </div>
              <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 truncate">
                {totalCols - 2} 级 detour 转发
              </div>
            </div>
          </div>
        </div>

        {/* Quiet legend hint */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400 px-1">
          <div className="flex items-center gap-2">
            <span>点击任意跳点卡片可查看前置依赖状态、切换备用节点或模拟断线演练。</span>
          </div>
          <div className="flex items-center gap-3 font-mono text-[11px]">
            <span>sing-box detour 链</span>
            <ArrowRight className="w-3 h-3 inline text-slate-400" />
            <span>{chain.failover.enabled ? '自动故障转移已启用' : '手动切换模式'}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
