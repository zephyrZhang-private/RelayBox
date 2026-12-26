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
import { isUnprobedNode } from '../utils/demoDetect';

interface TopologyViewProps {
  chain: ProxyChain;
  nodes: ProxyNode[];
  settings: ClientSettings;
  connected: boolean;
  selectedHopId: string | null;
  onSelectHop: (hopId: string) => void;
}

const HOP_SEGMENT_COLORS = [
  'bg-blue-500',
  'bg-indigo-500',
  'bg-emerald-500',
  'bg-amber-500',
  'bg-sky-500',
];

export function TopologyView({
  chain,
  nodes,
  settings,
  connected,
  selectedHopId,
  onSelectHop,
}: TopologyViewProps) {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  let upstreamOk = connected;
  let cumulativeMs = 0;

  const hopViews = chain.hops.map((hop, index) => {
    const activeNode = nodeMap.get(hop.activeNodeId) || nodeMap.get(hop.nodeId);
    const isSwitchedToBackup = hop.activeNodeId !== hop.nodeId;
    const nodeLatency = activeNode?.latencyMs ?? null;
    const isUnprobed = activeNode ? isUnprobedNode(activeNode) : false;
    const isOffline =
      !activeNode || activeNode.status === 'offline' || (nodeLatency === null && !isUnprobed);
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
      isSwitchedToBackup,
      nodeLatency,
      cumulativeMs: isOffline || !hopUpstreamReady || nodeLatency === null ? null : cumulativeMs,
      isOffline,
      isUnprobed,
      isDegraded,
      hopUpstreamReady,
      backupCount: hop.backupNodeIds.length,
    };
  });

  const chainHealthy = connected && hopViews.every((v) => !v.isOffline);
  const totalHealthyMs = hopViews.reduce(
    (sum, v) => sum + (!v.isOffline && v.nodeLatency !== null ? v.nodeLatency : 0),
    0,
  );

  return (
    <div className="space-y-3">
      {/* Interactive Chain Canvas */}
      <div className="relative w-full overflow-x-auto pb-1">
        <div
          className="relative min-w-[780px] px-5 py-9 rounded-xl bg-slate-50/90 dark:bg-[#0A0E16] border border-slate-200/80 dark:border-white/[0.06] overflow-hidden"
          style={{
            backgroundImage:
              'radial-gradient(circle at 1px 1px, rgba(148,163,184,0.14) 1px, transparent 0)',
            backgroundSize: '22px 22px',
          }}
        >
          {/* Subtle atmospheric spotlight behind active forwarding path */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-x-12 top-1/2 -translate-y-1/2 h-28 blur-3xl opacity-35 dark:opacity-25 transition-colors duration-300 ${
              !connected
                ? 'bg-slate-400'
                : chainHealthy
                  ? 'bg-blue-500/40'
                  : 'bg-red-500/35'
            }`}
          />

          <div
            className="relative grid items-stretch gap-0"
            style={{
              gridTemplateColumns: `166px repeat(${hopViews.length}, minmax(176px, 1fr)) 156px`,
            }}
          >
            {/* Local Client Endpoint */}
            <div className="flex items-center">
              <div className="w-full rounded-xl bg-white dark:bg-[#121824] border border-slate-200/90 dark:border-white/[0.08] p-4 shadow-xs dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-2.5">
                  <span>本机入口</span>
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-slate-100 dark:bg-white/[0.05] text-slate-500 dark:text-slate-300">
                    <Laptop className="w-3.5 h-3.5" />
                  </span>
                </div>
                <div className="text-[13.5px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {settings.platform === 'macos' ? 'macOS 本机' : 'Windows 本机'}
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
                  {settings.tunEnabled
                    ? `TUN 网卡 (${settings.tunStack})`
                    : `127.0.0.1:${settings.mixedPort}`}
                </div>
                <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-white/[0.06] flex items-center gap-1.5 text-xs">
                  {connected ? (
                    <>
                      <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      <span className="text-emerald-600 dark:text-emerald-400 font-medium">正在转发</span>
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
                    ? '0.95s'
                    : v.nodeLatency < 90
                      ? '1.35s'
                      : '1.9s';
              const latencyShare =
                totalHealthyMs > 0 && v.nodeLatency !== null && !v.isOffline
                  ? Math.max(6, Math.round((v.nodeLatency / totalHealthyMs) * 100))
                  : 0;
              const barColor = HOP_SEGMENT_COLORS[v.index % HOP_SEGMENT_COLORS.length];

              return (
                <div key={v.hop.id} className="flex items-center">
                  {/* Animated SVG Link Connector */}
                  <div className="w-9 sm:w-11 shrink-0 flex flex-col items-center justify-center">
                    <svg
                      viewBox="0 0 44 24"
                      className="w-full h-6 overflow-visible"
                      aria-hidden="true"
                    >
                      <line
                        x1="0"
                        y1="12"
                        x2="38"
                        y2="12"
                        stroke={linkColor}
                        strokeOpacity="0.25"
                        strokeWidth="2"
                      />
                      {connected && !v.isOffline && v.hopUpstreamReady && (
                        <line
                          x1="0"
                          y1="12"
                          x2="38"
                          y2="12"
                          stroke={linkColor}
                          strokeWidth="2.2"
                          strokeDasharray="6 6"
                          className="animate-packet-flow"
                          style={{ '--flow-duration': flowSpeed } as React.CSSProperties}
                        />
                      )}
                      <path
                        d="M34 7.5 L40 12 L34 16.5"
                        fill="none"
                        stroke={linkColor}
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                    <span className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap -mt-0.5">
                      {!connected ? '—' : v.isUnprobed ? '待实测' : formatLatency(v.nodeLatency)}
                    </span>
                  </div>

                  {/* Clickable Hop Card */}
                  <button
                    type="button"
                    onClick={() => onSelectHop(v.hop.id)}
                    className={`group flex-1 min-w-0 text-left rounded-xl p-4 transition-all duration-150 bg-white dark:bg-[#121824] border ${
                      selected
                        ? 'border-blue-500/80 shadow-[0_0_0_1px_rgba(59,130,246,0.35),0_12px_28px_-14px_rgba(59,130,246,0.45)]'
                        : v.isOffline
                          ? 'border-red-500/60 dark:border-red-500/55 shadow-[0_0_0_1px_rgba(239,68,68,0.2)]'
                          : 'border-slate-200/90 dark:border-white/[0.08] hover:border-slate-300 dark:hover:border-white/[0.18] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 mb-2">
                      <span className="whitespace-nowrap font-medium">
                        0{v.index + 1} · {ROLE_LABELS[v.hop.role]}
                      </span>
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300">
                        {v.activeNode?.countryCode || 'GL'}
                      </span>
                    </div>

                    <div className="text-[13.5px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {v.activeNode?.name ?? '节点缺失'}
                    </div>

                    <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      <Lock className="w-3 h-3 shrink-0 text-slate-400" />
                      <span className="truncate font-mono text-[10.5px]">
                        {v.activeNode ? PROTOCOL_LABELS[v.activeNode.protocol] : '—'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">
                        {v.activeNode ? ENCRYPTION_LABELS[v.activeNode.encryption] : '—'}
                      </span>
                    </div>

                    {/* Latency Share Micro-Bar */}
                    <div className="mt-3 h-1 w-full rounded-full bg-slate-100 dark:bg-white/[0.06] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          v.isOffline ? 'bg-red-500' : v.isDegraded ? 'bg-amber-500' : barColor
                        }`}
                        style={{ width: connected ? `${latencyShare}%` : '0%' }}
                      />
                    </div>

                    <div className="mt-2.5 flex items-center justify-between gap-2 text-[11.5px]">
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
                        ) : v.isUnprobed ? (
                          <span className="text-slate-500 dark:text-slate-400 truncate">
                            已保存·待测
                          </span>
                        ) : (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                            <span className="text-emerald-600 dark:text-emerald-400 truncate">
                              {v.isSwitchedToBackup ? '备用接管' : '前置就绪'}
                            </span>
                          </>
                        )}
                      </span>

                      <span className="font-mono text-[10.5px] tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                        {connected && v.cumulativeMs !== null
                          ? `累计 ${v.cumulativeMs}ms`
                          : v.backupCount > 0
                            ? `备 ${v.backupCount}`
                            : '—'}
                      </span>
                    </div>
                  </button>
                </div>
              );
            })}

            {/* Target Outbound */}
            <div className="flex items-center">
              <div className="w-9 sm:w-11 shrink-0 flex flex-col items-center justify-center">
                <svg viewBox="0 0 44 24" className="w-full h-6 overflow-visible" aria-hidden="true">
                  <line
                    x1="0"
                    y1="12"
                    x2="38"
                    y2="12"
                    stroke={chainHealthy ? '#10B981' : connected ? '#EF4444' : '#475569'}
                    strokeOpacity="0.28"
                    strokeWidth="2"
                  />
                  {chainHealthy && (
                    <line
                      x1="0"
                      y1="12"
                      x2="38"
                      y2="12"
                      stroke="#10B981"
                      strokeWidth="2.2"
                      strokeDasharray="6 6"
                      className="animate-packet-flow"
                      style={{ '--flow-duration': '1.15s' } as React.CSSProperties}
                    />
                  )}
                  <path
                    d="M34 7.5 L40 12 L34 16.5"
                    fill="none"
                    stroke={chainHealthy ? '#10B981' : connected ? '#EF4444' : '#475569'}
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <span className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap -mt-0.5">
                  出站
                </span>
              </div>

              {(() => {
                const exitView = hopViews[hopViews.length - 1];
                const exitNode = exitView?.activeNode;
                return (
                  <div className="flex-1 min-w-0 rounded-xl bg-white dark:bg-[#121824] border border-slate-200/90 dark:border-white/[0.08] p-4 shadow-xs dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-2.5">
                      <span>出口节点</span>
                      <span className="flex h-6 w-6 items-center justify-center rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                        <Globe className="w-3.5 h-3.5" />
                      </span>
                    </div>
                    <div
                      className="text-[13.5px] font-semibold text-slate-900 dark:text-slate-100 truncate"
                      title={exitNode ? exitNode.name : undefined}
                    >
                      {exitNode ? exitNode.name : '互联网出口'}
                    </div>
                    <div
                      className="mt-1 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300 truncate"
                      title={exitNode ? `${exitNode.server}:${exitNode.port}` : undefined}
                    >
                      {exitNode ? `${exitNode.server}:${exitNode.port}` : chainHealthy ? `总 RTT ${cumulativeMs} ms` : '待连接'}
                    </div>
                    <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-white/[0.06] text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {exitNode
                        ? `${PROTOCOL_LABELS[exitNode.protocol]} · ${hopViews.length} 跳出口`
                        : `${hopViews.length} 级 detour 转发`}
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      </div>

      {/* Latency Distribution Bar across Hops */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-1 text-[11.5px] text-slate-500 dark:text-slate-400">
        <div className="flex items-center gap-3 flex-wrap">
          <span>各跳延迟占比</span>
          {connected && totalHealthyMs > 0 && (
            <div className="flex h-1.5 w-44 rounded-full overflow-hidden bg-slate-200 dark:bg-white/[0.06]">
              {hopViews.map((v) => {
                if (v.isOffline || v.nodeLatency === null) return null;
                const pct = (v.nodeLatency / totalHealthyMs) * 100;
                return (
                  <div
                    key={v.hop.id}
                    style={{ width: `${pct}%` }}
                    className={`${HOP_SEGMENT_COLORS[v.index % HOP_SEGMENT_COLORS.length]} h-full transition-all duration-300`}
                    title={`0${v.index + 1} ${v.activeNode?.name ?? ''}: ${v.nodeLatency}ms`}
                  />
                );
              })}
            </div>
          )}
          <span className="font-mono text-[11px] tabular-nums">
            {connected && totalHealthyMs > 0 ? `${totalHealthyMs} ms` : '—'}
          </span>
        </div>

        <div className="flex items-center gap-2 font-mono text-[11px]">
          <span>sing-box detour</span>
          <ArrowRight className="w-3 h-3 text-slate-400" />
          <span>{chain.failover.enabled ? '自动故障转移已启用' : '手动切换模式'}</span>
        </div>
      </div>
    </div>
  );
}
