import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Menu, Power } from 'lucide-react';
import {
  SEED_CHAINS,
  SEED_LOGS,
  SEED_NODES,
  SEED_RULES,
  SEED_SETTINGS,
  SEED_SUBSCRIPTIONS,
  createInitialTrafficHistory,
} from './data/seed';
import {
  ClientSettings,
  LogEntry,
  LogLevel,
  NavSection,
  ProxyChain,
  ProxyNode,
  RouteRule,
  SubscriptionSource,
  TrafficSample,
} from './types/proxy';
import { nowTimeStr } from './utils/format';
import { Sidebar } from './components/Sidebar';
import { OverviewPage } from './components/OverviewPage';
import { ChainBuilderPage } from './components/ChainBuilderPage';
import { NodesPage } from './components/NodesPage';
import { ConfigExportPage } from './components/ConfigExportPage';
import { SettingsLogsPage } from './components/SettingsLogsPage';

const STORAGE_KEY = 'relaybox_workspace_v1';

interface PersistedState {
  nodes: ProxyNode[];
  chains: ProxyChain[];
  activeChainId: string;
  subscriptions: SubscriptionSource[];
  rules: RouteRule[];
  settings: ClientSettings;
  logs: LogEntry[];
}

function loadState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) throw new Error('empty');
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    if (!parsed.nodes?.length || !parsed.chains?.length) throw new Error('invalid');
    return {
      nodes: parsed.nodes,
      chains: parsed.chains,
      activeChainId: parsed.activeChainId || parsed.chains[0].id,
      subscriptions: parsed.subscriptions || SEED_SUBSCRIPTIONS,
      rules: parsed.rules || SEED_RULES,
      settings: { ...SEED_SETTINGS, ...(parsed.settings || {}) },
      logs: parsed.logs || SEED_LOGS,
    };
  } catch {
    return {
      nodes: SEED_NODES,
      chains: SEED_CHAINS,
      activeChainId: SEED_CHAINS[0].id,
      subscriptions: SEED_SUBSCRIPTIONS,
      rules: SEED_RULES,
      settings: SEED_SETTINGS,
      logs: SEED_LOGS,
    };
  }
}

const SECTION_TITLES: Record<NavSection, string> = {
  overview: '概览与拓扑',
  chains: '链式路由',
  nodes: '节点与订阅',
  config: '内核与打包',
  settings: '日志与设置',
};

export default function App() {
  const initial = useMemo(() => loadState(), []);

  const [section, setSection] = useState<NavSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [connected, setConnected] = useState(true);
  const [probingAll, setProbingAll] = useState(false);

  const [nodes, setNodes] = useState<ProxyNode[]>(initial.nodes);
  const [chains, setChains] = useState<ProxyChain[]>(initial.chains);
  const [activeChainId, setActiveChainId] = useState<string>(initial.activeChainId);
  const [subscriptions, setSubscriptions] = useState<SubscriptionSource[]>(initial.subscriptions);
  const [rules, setRules] = useState<RouteRule[]>(initial.rules);
  const [settings, setSettings] = useState<ClientSettings>(initial.settings);
  const [logs, setLogs] = useState<LogEntry[]>(initial.logs);
  const [trafficHistory, setTrafficHistory] = useState<TrafficSample[]>(() =>
    createInitialTrafficHistory(),
  );
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const activeChain = useMemo(
    () => chains.find((c) => c.id === activeChainId) || chains[0],
    [chains, activeChainId],
  );

  const totalUsedGb = useMemo(
    () => nodes.reduce((sum, n) => sum + n.bandwidthUsedGb, 0),
    [nodes],
  );

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const pushLog = useCallback(
    (level: LogLevel, component: string, message: string, detail?: string) => {
      const entry: LogEntry = {
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        timestamp: nowTimeStr(),
        level,
        component,
        message,
        detail,
      };
      setLogs((prev) => [entry, ...prev].slice(0, 200));
    },
    [],
  );

  // Sync Tailwind v4 dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [settings.theme]);

  // Persist workspace state to localStorage
  useEffect(() => {
    const snapshot: PersistedState = {
      nodes,
      chains,
      activeChainId,
      subscriptions,
      rules,
      settings,
      logs: logs.slice(0, 60),
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      // Ignore storage quota issues
    }
  }, [nodes, chains, activeChainId, subscriptions, rules, settings, logs]);

  // Keep refs fresh for live probe & failover interval
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const activeChainRef = useRef(activeChain);
  activeChainRef.current = activeChain;

  // Live traffic telemetry + automatic failover simulation engine
  useEffect(() => {
    if (!connected) return;

    const timer = window.setInterval(() => {
      const chain = activeChainRef.current;
      const currentNodes = nodesRef.current;
      const nodeMap = new Map(currentNodes.map((n) => [n.id, n]));

      // Compute E2E RTT for current active hops
      let chainHealthy = true;
      let e2eMs = 0;
      for (const hop of chain.hops) {
        const n = nodeMap.get(hop.activeNodeId) || nodeMap.get(hop.nodeId);
        if (!n || n.status === 'offline' || n.latencyMs === null) {
          chainHealthy = false;
          break;
        }
        e2eMs += n.latencyMs;
      }

      const nextSample: TrafficSample = {
        timeLabel: nowTimeStr(),
        uploadMbps: chainHealthy
          ? Number(Math.max(3, 18 + Math.sin(Date.now() / 4000) * 7 + (Math.random() - 0.5) * 8).toFixed(1))
          : 0,
        downloadMbps: chainHealthy
          ? Number(Math.max(12, 96 + Math.cos(Date.now() / 5000) * 28 + (Math.random() - 0.5) * 18).toFixed(1))
          : 0,
        e2eLatencyMs: chainHealthy
          ? Math.round(e2eMs + (Math.random() - 0.5) * 4)
          : 0,
      };

      setTrafficHistory((prev) => [...prev.slice(-29), nextSample]);

      // Small live latency jitter fluctuation for online nodes
      setNodes((prev) =>
        prev.map((n) => {
          if (n.simulatedFault || n.status === 'offline' || n.latencyMs === null) {
            return n;
          }
          const drift = Math.round((Math.random() - 0.5) * 4);
          const nextLatency = Math.max(8, Math.min(350, n.latencyMs + drift));
          return {
            ...n,
            latencyMs: nextLatency,
            lastCheckedAt: nextSample.timeLabel,
          };
        }),
      );
    }, 2000);

    return () => window.clearInterval(timer);
  }, [connected]);

  // Automatic failover detector when a hop's active node enters fault / offline state
  const triggerFailoverCheck = useCallback(
    (updatedNodes: ProxyNode[]) => {
      const nodeMap = new Map(updatedNodes.map((n) => [n.id, n]));
      setChains((prevChains) =>
        prevChains.map((chain) => {
          if (!chain.failover.enabled) return chain;
          let changed = false;
          const nextHops = chain.hops.map((hop, idx) => {
            const activeNode = nodeMap.get(hop.activeNodeId);
            const activeBad =
              !activeNode || activeNode.status === 'offline' || activeNode.simulatedFault;
            if (!activeBad) return hop;

            const candidates = [hop.nodeId, ...hop.backupNodeIds].filter(
              (id) => id !== hop.activeNodeId,
            );
            const healthyCandidates = candidates
              .map((id) => nodeMap.get(id))
              .filter(
                (n): n is ProxyNode =>
                  Boolean(n && !n.simulatedFault && n.status !== 'offline' && n.latencyMs !== null),
              );

            if (healthyCandidates.length === 0) return hop;

            healthyCandidates.sort((a, b) =>
              chain.failover.preferLowJitter
                ? a.jitterMs - b.jitterMs
                : (a.latencyMs ?? 9999) - (b.latencyMs ?? 9999),
            );

            const target = healthyCandidates[0];
            changed = true;
            pushLog(
              'failover',
              'chain::monitor',
              `自动故障转移：「${chain.name}」跳点 0${idx + 1} 已从「${activeNode?.name || '未知'}」切换至「${target.name}」`,
              `strategy=${chain.failover.preferLowJitter ? 'lowest-jitter' : 'lowest-rtt'} · rtt=${target.latencyMs}ms`,
            );
            notify(`已自动切换至备用节点：${target.name}`);
            return { ...hop, activeNodeId: target.id };
          });

          return changed ? { ...chain, hops: nextHops } : chain;
        }),
      );
    },
    [pushLog, notify],
  );

  const handleToggleConnection = () => {
    setConnected((prev) => {
      const next = !prev;
      pushLog(
        'info',
        'core::singbox',
        next
          ? `已连接链路「${activeChain.name}」(${activeChain.hops.length} 跳)`
          : '已断开代理连接并释放本地虚拟网卡',
      );
      notify(next ? `已连接：${activeChain.name}` : '已断开代理连接');
      return next;
    });
  };

  const handleProbeNode = useCallback(
    (nodeId: string) => {
      setNodes((prev) =>
        prev.map((n) => (n.id === nodeId ? { ...n, status: 'probing' } : n)),
      );

      window.setTimeout(() => {
        setNodes((prev) => {
          const next = prev.map((n) => {
            if (n.id !== nodeId) return n;
            if (n.simulatedFault) {
              return {
                ...n,
                status: 'offline' as const,
                latencyMs: null,
                lossPercent: 100,
                consecutiveFailures: n.consecutiveFailures + 1,
                lastCheckedAt: nowTimeStr(),
              };
            }
            const base = n.latencyMs ?? 45;
            const measured = Math.max(10, Math.round(base + (Math.random() - 0.5) * 14));
            const jitter = Number(Math.max(0.8, 1.2 + Math.random() * 3.8).toFixed(1));
            return {
              ...n,
              latencyMs: measured,
              jitterMs: jitter,
              lossPercent: measured > 150 ? 0.5 : 0,
              status: jitter > 6 || measured > 140 ? ('degraded' as const) : ('online' as const),
              consecutiveFailures: 0,
              lastCheckedAt: nowTimeStr(),
            };
          });
          const target = next.find((x) => x.id === nodeId);
          if (target) {
            pushLog(
              target.status === 'offline' ? 'error' : 'info',
              'chain::probe',
              `节点「${target.name}」测速完成：${target.latencyMs !== null ? `${target.latencyMs}ms` : '连接超时'}`,
              `jitter=${target.jitterMs}ms`,
            );
          }
          return next;
        });
      }, 360);
    },
    [pushLog],
  );

  const handleProbeAll = useCallback(
    (onlyChainIds?: string[]) => {
      setProbingAll(true);
      const targetSet = onlyChainIds ? new Set(onlyChainIds) : null;

      setNodes((prev) =>
        prev.map((n) =>
          !targetSet || targetSet.has(n.id) ? { ...n, status: 'probing' } : n,
        ),
      );

      window.setTimeout(() => {
        setNodes((prev) => {
          const next = prev.map((n) => {
            if (targetSet && !targetSet.has(n.id)) return n;
            if (n.simulatedFault) {
              return {
                ...n,
                status: 'offline' as const,
                latencyMs: null,
                lossPercent: 100,
                consecutiveFailures: n.consecutiveFailures + 1,
                lastCheckedAt: nowTimeStr(),
              };
            }
            const base = n.latencyMs ?? 48;
            const measured = Math.max(9, Math.round(base + (Math.random() - 0.5) * 16));
            const jitter = Number(Math.max(0.8, 1.0 + Math.random() * 4.2).toFixed(1));
            return {
              ...n,
              latencyMs: measured,
              jitterMs: jitter,
              lossPercent: measured > 145 ? 0.4 : 0,
              status: jitter > 6 || measured > 140 ? ('degraded' as const) : ('online' as const),
              consecutiveFailures: 0,
              lastCheckedAt: nowTimeStr(),
            };
          });
          triggerFailoverCheck(next);
          return next;
        });
        setProbingAll(false);
        pushLog(
          'info',
          'chain::probe',
          targetSet ? '当前链式路径前置跳点实时测速完成' : `批量并发测速完成（共 ${nodesRef.current.length} 个节点）`,
        );
        notify(targetSet ? '当前链路测速完成' : '全部节点测速完成');
      }, 650);
    },
    [pushLog, notify, triggerFailoverCheck],
  );

  const handleToggleFault = useCallback(
    (nodeId: string) => {
      setNodes((prev) => {
        const next = prev.map((n) => {
          if (n.id !== nodeId) return n;
          const inject = !n.simulatedFault;
          return {
            ...n,
            simulatedFault: inject,
            status: inject ? ('offline' as const) : ('online' as const),
            latencyMs: inject ? null : Math.round(22 + Math.random() * 35),
            lossPercent: inject ? 100 : 0,
            consecutiveFailures: inject ? 2 : 0,
            lastCheckedAt: nowTimeStr(),
          };
        });
        const target = next.find((n) => n.id === nodeId);
        if (target) {
          if (target.simulatedFault) {
            pushLog(
              'error',
              'chain::fault',
              `已对节点「${target.name}」注入断线故障，等待自动故障转移检测`,
            );
            // Trigger automatic failover after short simulated probe delay
            window.setTimeout(() => triggerFailoverCheck(next), 500);
          } else {
            pushLog('info', 'chain::fault', `节点「${target.name}」已恢复正常连通`);
            notify(`节点已恢复：${target.name}`);
          }
        }
        return next;
      });
    },
    [pushLog, notify, triggerFailoverCheck],
  );

  const handleManualSwitchHopBackup = (chainId: string, hopId: string, targetNodeId: string) => {
    const targetNode = nodes.find((n) => n.id === targetNodeId);
    setChains((prev) =>
      prev.map((c) =>
        c.id === chainId
          ? {
              ...c,
              hops: c.hops.map((h) =>
                h.id === hopId ? { ...h, activeNodeId: targetNodeId } : h,
              ),
            }
          : c,
      ),
    );
    if (targetNode) {
      pushLog('failover', 'chain::manual', `手动切换跳点至「${targetNode.name}」`);
      notify(`已切换至：${targetNode.name}`);
    }
  };

  const handleUpdateChain = (updated: ProxyChain) => {
    setChains((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
  };

  const handleCreateChain = () => {
    const entry = nodes[0];
    const exit = nodes[nodes.length - 1] || entry;
    const newChain: ProxyChain = {
      id: `chain-${crypto.randomUUID().slice(0, 6)}`,
      name: `自定义代理链 ${chains.length + 1}`,
      description: '新建多级加密路由链，可在下方增删跳点与备用节点。',
      hops: entry
        ? [
            {
              id: `hop-${crypto.randomUUID().slice(0, 6)}`,
              role: 'entry',
              nodeId: entry.id,
              activeNodeId: entry.id,
              backupNodeIds: [],
              paddingEnabled: true,
              multiplex: entry.muxEnabled,
            },
            ...(exit && exit.id !== entry.id
              ? [
                  {
                    id: `hop-${crypto.randomUUID().slice(0, 6)}`,
                    role: 'exit' as const,
                    nodeId: exit.id,
                    activeNodeId: exit.id,
                    backupNodeIds: [],
                    paddingEnabled: false,
                    multiplex: exit.muxEnabled,
                  },
                ]
              : []),
          ]
        : [],
      failover: {
        enabled: true,
        probeIntervalSec: 6,
        timeoutMs: 1000,
        failureThreshold: 2,
        recoveryThreshold: 3,
        cooldownSec: 15,
        preferLowJitter: true,
      },
      updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    };
    setChains((prev) => [...prev, newChain]);
    pushLog('info', 'chain::builder', `已新建代理链「${newChain.name}」`);
    notify(`已新建：${newChain.name}`);
  };

  const handleDuplicateChain = (chainId: string) => {
    const source = chains.find((c) => c.id === chainId);
    if (!source) return;
    const copy: ProxyChain = {
      ...source,
      id: `chain-${crypto.randomUUID().slice(0, 6)}`,
      name: `${source.name} (副本)`,
      hops: source.hops.map((h) => ({ ...h, id: `hop-${crypto.randomUUID().slice(0, 6)}` })),
      updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    };
    setChains((prev) => [...prev, copy]);
    notify(`已复制：${copy.name}`);
  };

  const handleDeleteChain = (chainId: string) => {
    if (chains.length <= 1) return;
    setChains((prev) => prev.filter((c) => c.id !== chainId));
    if (activeChainId === chainId) {
      const next = chains.find((c) => c.id !== chainId);
      if (next) setActiveChainId(next.id);
    }
    notify('已删除代理链');
  };

  const handleImportSubscription = (sub: SubscriptionSource, newNodes: ProxyNode[]) => {
    setSubscriptions((prev) => [sub, ...prev]);
    setNodes((prev) => [...newNodes, ...prev]);
    pushLog(
      'info',
      'sub::import',
      `成功导入订阅「${sub.name}」，新增 ${newNodes.length} 个节点`,
      `format=${sub.format}`,
    );
    notify(`成功导入 ${newNodes.length} 个节点`);
  };

  const handleSyncSubscription = (subId: string) => {
    const sub = subscriptions.find((s) => s.id === subId);
    if (!sub) return;
    setSubscriptions((prev) =>
      prev.map((s) =>
        s.id === subId
          ? { ...s, lastSyncedAt: new Date().toISOString().slice(0, 16).replace('T', ' ') }
          : s,
      ),
    );
    pushLog('info', 'sub::sync', `已刷新订阅「${sub.name}」元数据`);
    notify(`已同步：${sub.name}`);
  };

  const handleDeleteSubscription = (subId: string) => {
    setSubscriptions((prev) => prev.filter((s) => s.id !== subId));
    notify('已移除订阅源（保留已加载节点）');
  };

  const handleExportBackup = () => {
    const payload = JSON.stringify(
      { nodes, chains, activeChainId, subscriptions, rules, settings },
      null,
      2,
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'relaybox-backup.json';
    a.click();
    URL.revokeObjectURL(url);
    notify('已导出完整配置备份');
  };

  const handleResetDemoData = () => {
    localStorage.removeItem(STORAGE_KEY);
    setNodes(SEED_NODES);
    setChains(SEED_CHAINS);
    setActiveChainId(SEED_CHAINS[0].id);
    setSubscriptions(SEED_SUBSCRIPTIONS);
    setRules(SEED_RULES);
    setSettings(SEED_SETTINGS);
    setLogs(SEED_LOGS);
    setTrafficHistory(createInitialTrafficHistory());
    notify('已恢复初始示例数据');
  };

  return (
    <div className="min-h-screen flex bg-[#F2F4F8] text-slate-900 dark:bg-[#090C12] dark:text-slate-100">
      <Sidebar
        activeSection={section}
        onSelectSection={setSection}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        settings={settings}
        onToggleTheme={() =>
          setSettings((prev) => ({
            ...prev,
            theme: prev.theme === 'dark' ? 'light' : 'dark',
          }))
        }
        onTogglePlatform={() =>
          setSettings((prev) => ({
            ...prev,
            platform: prev.platform === 'macos' ? 'windows' : 'macos',
          }))
        }
        nodeCount={nodes.length}
        chainCount={chains.length}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean minimal top bar */}
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8 border-b border-slate-200/80 dark:border-white/[0.06] bg-white/85 dark:bg-[#090C12]/85 backdrop-blur-md">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="打开导航菜单"
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-[15px] sm:text-[16px] font-semibold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap truncate">
              {SECTION_TITLES[section]}
            </h1>
          </div>

          <button
            type="button"
            onClick={handleToggleConnection}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium transition-all whitespace-nowrap shrink-0 ${
              connected
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-[0_1px_2px_rgba(16,185,129,0.25)]'
                : 'bg-slate-900 hover:bg-slate-800 text-white dark:bg-blue-600 dark:hover:bg-blue-500'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            <span>{connected ? '断开连接' : '连接代理链'}</span>
          </button>
        </header>

        {/* Main Workspace Content */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1440px] w-full mx-auto">
          {section === 'overview' && (
            <OverviewPage
              chains={chains}
              activeChain={activeChain}
              onSelectChain={setActiveChainId}
              nodes={nodes}
              settings={settings}
              connected={connected}
              trafficHistory={trafficHistory}
              totalUsedGb={totalUsedGb}
              probingAll={probingAll}
              onProbeChain={() =>
                handleProbeAll(activeChain.hops.map((h) => h.activeNodeId))
              }
              onProbeNode={handleProbeNode}
              onToggleFault={handleToggleFault}
              onManualSwitchHopBackup={handleManualSwitchHopBackup}
              onNavigateConfig={() => setSection('config')}
              onNavigateBuilder={() => setSection('chains')}
            />
          )}

          {section === 'chains' && (
            <ChainBuilderPage
              chains={chains}
              activeChainId={activeChain.id}
              onSelectChain={(id) => {
                setActiveChainId(id);
                notify('已切换主活动代理链');
              }}
              nodes={nodes}
              rules={rules}
              routingMode={settings.routingMode || 'selected'}
              onChangeRoutingMode={(mode) => {
                setSettings((prev) => ({ ...prev, routingMode: mode }));
                pushLog(
                  'info',
                  'route::mode',
                  `已切换分流模式为「${
                    mode === 'selected' ? '仅指定站点走代理' : mode === 'bypass-cn' ? '绕过国内' : '全局代理'
                  }」`,
                );
                notify(
                  mode === 'selected'
                    ? '已设为仅指定站点走代理，其余默认直连'
                    : mode === 'bypass-cn'
                      ? '已切换为绕过国内模式'
                      : '已切换为全局代理模式',
                );
              }}
              onUpdateChain={handleUpdateChain}
              onCreateChain={handleCreateChain}
              onDuplicateChain={handleDuplicateChain}
              onDeleteChain={handleDeleteChain}
              onToggleFault={handleToggleFault}
              onAddRule={(rule) => {
                setRules((prev) => [
                  { ...rule, id: `rule-${crypto.randomUUID().slice(0, 6)}` },
                  ...prev,
                ]);
                notify('已添加分流规则');
              }}
              onToggleRule={(ruleId) =>
                setRules((prev) =>
                  prev.map((r) => (r.id === ruleId ? { ...r, enabled: !r.enabled } : r)),
                )
              }
              onDeleteRule={(ruleId) =>
                setRules((prev) => prev.filter((r) => r.id !== ruleId))
              }
            />
          )}

          {section === 'nodes' && (
            <NodesPage
              nodes={nodes}
              subscriptions={subscriptions}
              probingAll={probingAll}
              onProbeAll={() => handleProbeAll()}
              onProbeNode={handleProbeNode}
              onToggleFault={handleToggleFault}
              onImportSubscription={handleImportSubscription}
              onSyncSubscription={handleSyncSubscription}
              onDeleteSubscription={handleDeleteSubscription}
              onAddNode={(node) => {
                setNodes((prev) => [node, ...prev]);
                pushLog('info', 'nodes::add', `已添加节点「${node.name}」`);
                notify(`已添加节点：${node.name}`);
              }}
              onDeleteNode={(nodeId) => {
                setNodes((prev) => prev.filter((n) => n.id !== nodeId));
                notify('已删除节点');
              }}
            />
          )}

          {section === 'config' && (
            <ConfigExportPage
              activeChain={activeChain}
              chains={chains}
              nodes={nodes}
              rules={rules}
              settings={settings}
              onNotify={notify}
            />
          )}

          {section === 'settings' && (
            <SettingsLogsPage
              logs={logs}
              settings={settings}
              onUpdateSettings={setSettings}
              onClearLogs={() => {
                setLogs([]);
                notify('日志已清空');
              }}
              onResetDemoData={handleResetDemoData}
              onExportBackup={handleExportBackup}
            />
          )}
        </main>
      </div>

      {/* Subtle transient toast */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 text-xs font-medium shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
