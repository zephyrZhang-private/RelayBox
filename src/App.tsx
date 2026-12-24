import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Menu, Power } from 'lucide-react';
import { SEED_RULES, SEED_SETTINGS } from './data/seed';
import {
  ClientSettings,
  LogEntry,
  LogLevel,
  NavSection,
  ProxyChain,
  ProxyNode,
  RouteRule,
  SubscriptionSource,
} from './types/proxy';
import { nowTimeStr } from './utils/format';
import { isDemoChain, isDemoNode, isDemoSubscription } from './utils/demoDetect';
import { Sidebar } from './components/Sidebar';
import { OverviewPage } from './components/OverviewPage';
import { ChainBuilderPage } from './components/ChainBuilderPage';
import { NodesPage } from './components/NodesPage';
import { ConfigExportPage } from './components/ConfigExportPage';
import { GuidePage } from './components/GuidePage';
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

function emptyState(): PersistedState {
  return {
    nodes: [],
    chains: [],
    activeChainId: '',
    subscriptions: [],
    rules: SEED_RULES,
    settings: SEED_SETTINGS,
    logs: [],
  };
}

function stripLegacyDemoItems(parsed: PersistedState): PersistedState {
  const realNodes = parsed.nodes.filter((n) => !isDemoNode(n));
  const realNodeIds = new Set(realNodes.map((n) => n.id));
  const realSubs = parsed.subscriptions.filter((s) => !isDemoSubscription(s));
  const realChains = parsed.chains
    .filter((c) => !isDemoChain(c, parsed.nodes))
    .map((c) => ({
      ...c,
      hops: c.hops.filter((h) => realNodeIds.has(h.nodeId)),
    }));
  const activeChainId =
    parsed.activeChainId && realChains.some((c) => c.id === parsed.activeChainId)
      ? parsed.activeChainId
      : realChains[0]?.id || '';

  return {
    ...parsed,
    nodes: realNodes,
    subscriptions: realSubs,
    chains: realChains,
    activeChainId,
  };
}

function parsePersistedJson(raw: string): PersistedState | null {
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (!Array.isArray(parsed.nodes) || !Array.isArray(parsed.chains)) return null;
    const base: PersistedState = {
      nodes: parsed.nodes,
      chains: parsed.chains,
      activeChainId: typeof parsed.activeChainId === 'string' ? parsed.activeChainId : '',
      subscriptions: Array.isArray(parsed.subscriptions) ? parsed.subscriptions : [],
      rules: Array.isArray(parsed.rules) ? parsed.rules : SEED_RULES,
      settings: { ...SEED_SETTINGS, ...(parsed.settings || {}) },
      logs: Array.isArray(parsed.logs) ? parsed.logs : [],
    };
    return stripLegacyDemoItems(base);
  } catch {
    return null;
  }
}

function loadState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyState();
    return parsePersistedJson(raw) ?? emptyState();
  } catch {
    return emptyState();
  }
}

const SECTION_TITLES: Record<NavSection, string> = {
  overview: '首页',
  nodes: '节点与订阅',
  chains: '链式路由',
  config: '内核与打包',
  guide: '使用说明',
  settings: '日志与设置',
};

export default function App() {
  const initial = useMemo(() => loadState(), []);

  const [section, setSection] = useState<NavSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [connected, setConnected] = useState(false);
  const [probingAll, setProbingAll] = useState(false);

  const [nodes, setNodes] = useState<ProxyNode[]>(initial.nodes);
  const [chains, setChains] = useState<ProxyChain[]>(initial.chains);
  const [activeChainId, setActiveChainId] = useState<string>(initial.activeChainId);
  const [subscriptions, setSubscriptions] = useState<SubscriptionSource[]>(initial.subscriptions);
  const [rules, setRules] = useState<RouteRule[]>(initial.rules);
  const [settings, setSettings] = useState<ClientSettings>(initial.settings);
  const [logs, setLogs] = useState<LogEntry[]>(initial.logs);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const isSyncingFromStorageRef = useRef(false);
  const hasWarnedStorageRef = useRef(false);

  const activeChain = useMemo<ProxyChain | null>(
    () => chains.find((c) => c.id === activeChainId) || chains[0] || null,
    [chains, activeChainId],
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

  // Persist workspace state ONLY on real changes
  useEffect(() => {
    if (isSyncingFromStorageRef.current) {
      isSyncingFromStorageRef.current = false;
      return;
    }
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
      hasWarnedStorageRef.current = false;
    } catch {
      if (!hasWarnedStorageRef.current) {
        hasWarnedStorageRef.current = true;
        notify('本地存储空间不足或被浏览器限制，请及时「导出备份」');
      }
    }
  }, [nodes, chains, activeChainId, subscriptions, rules, settings, logs, notify]);

  // Cross-tab sync: keep multiple tabs consistent without overwriting new nodes
  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY || !event.newValue) return;
      const incoming = parsePersistedJson(event.newValue);
      if (!incoming) return;
      isSyncingFromStorageRef.current = true;
      setNodes(incoming.nodes);
      setChains(incoming.chains);
      setActiveChainId(incoming.activeChainId);
      setSubscriptions(incoming.subscriptions);
      setRules(incoming.rules);
      setSettings(incoming.settings);
      setLogs(incoming.logs);
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;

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
                  Boolean(n && !n.simulatedFault && n.status !== 'offline'),
              );

            if (healthyCandidates.length === 0) return hop;
            const target = healthyCandidates[0];
            changed = true;
            pushLog(
              'failover',
              'chain::monitor',
              `「${chain.name}」跳点 0${idx + 1} 已切换至备用「${target.name}」`,
            );
            notify(`已切换至备用节点：${target.name}`);
            return { ...hop, activeNodeId: target.id };
          });
          return changed ? { ...chain, hops: nextHops } : chain;
        }),
      );
    },
    [pushLog, notify],
  );

  const handleToggleConnection = () => {
    if (!connected && (!activeChain || activeChain.hops.length === 0)) {
      notify('请先添加节点并组成代理链后再连接');
      return;
    }
    setConnected((prev) => {
      const next = !prev;
      const chainName = activeChain?.name || '当前链路';
      pushLog(
        'info',
        'core::singbox',
        next ? `已连接链路「${chainName}」` : '已断开代理连接',
      );
      notify(next ? `已连接：${chainName}` : '已断开连接');
      return next;
    });
  };

  const handleProbeNode = useCallback(
    (nodeId: string) => {
      const target = nodesRef.current.find((n) => n.id === nodeId);
      if (!target) return;
      pushLog(
        'info',
        'chain::probe',
        `节点「${target.name}」需在桌面端或 sing-box 内核中实测延迟`,
        `${target.server}:${target.port}`,
      );
      notify('网页版无法直接探测真实节点延迟，请在桌面端或导出的 sing-box 中实测');
    },
    [pushLog, notify],
  );

  const handleProbeAll = useCallback(() => {
    setProbingAll(false);
    if (nodesRef.current.length === 0) {
      notify('暂无节点');
      return;
    }
    notify('网页版无法直接探测真实节点延迟，请在桌面端或导出的 sing-box 中实测');
  }, [notify]);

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
            lossPercent: inject ? 100 : 0,
            lastCheckedAt: nowTimeStr(),
          };
        });
        const target = next.find((n) => n.id === nodeId);
        if (target?.simulatedFault) {
          pushLog('warn', 'chain::fault', `已标记节点「${target.name}」为离线故障`);
          window.setTimeout(() => triggerFailoverCheck(next), 350);
        } else if (target) {
          pushLog('info', 'chain::fault', `节点「${target.name}」已恢复`);
        }
        return next;
      });
    },
    [pushLog, triggerFailoverCheck],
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
      name: chains.length === 0 ? '我的代理链' : `代理链 ${chains.length + 1}`,
      description: '',
      hops: entry
        ? [
            {
              id: `hop-${crypto.randomUUID().slice(0, 6)}`,
              role: exit && exit.id !== entry.id ? 'entry' : 'exit',
              nodeId: entry.id,
              activeNodeId: entry.id,
              backupNodeIds: [],
              paddingEnabled: false,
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
      isDemo: false,
    };
    setChains((prev) => [...prev, newChain]);
    setActiveChainId(newChain.id);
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
    const nextChains = chains.filter((c) => c.id !== chainId);
    setChains(nextChains);
    if (activeChainId === chainId) {
      setActiveChainId(nextChains[0]?.id || '');
    }
    if (nextChains.length === 0) setConnected(false);
    notify('已删除代理链');
  };

  const handleImportSubscription = (sub: SubscriptionSource, newNodes: ProxyNode[]) => {
    const cleanNodes = newNodes.map((n) => ({ ...n, isDemo: false }));
    setSubscriptions((prev) => [{ ...sub, isDemo: false }, ...prev]);
    setNodes((prev) => [...cleanNodes, ...prev]);
    pushLog('info', 'sub::import', `导入订阅「${sub.name}」，新增 ${cleanNodes.length} 个节点`);
    notify(`成功导入 ${cleanNodes.length} 个节点`);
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
    pushLog('info', 'sub::sync', `已更新订阅「${sub.name}」时间`);
    notify(`已更新：${sub.name}`);
  };

  const handleDeleteSubscription = (subId: string) => {
    setSubscriptions((prev) => prev.filter((s) => s.id !== subId));
    notify('已移除订阅源');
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
    notify('已导出备份文件');
  };

  const handleImportBackup = (rawJson: string) => {
    try {
      const parsed = JSON.parse(rawJson) as Partial<PersistedState>;
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.nodes)) {
        notify('备份文件格式无效');
        return;
      }
      const existingNodeIds = new Set(nodes.map((n) => n.id));
      const newNodes = parsed.nodes
        .filter((n) => n && n.id && !existingNodeIds.has(n.id) && !isDemoNode(n))
        .map((n) => ({ ...n, isDemo: false }));
      const mergedNodes = [...newNodes, ...nodes];

      const existingSubIds = new Set(subscriptions.map((s) => s.id));
      const incomingSubs = Array.isArray(parsed.subscriptions) ? parsed.subscriptions : [];
      const newSubs = incomingSubs.filter(
        (s) => s && s.id && !existingSubIds.has(s.id) && !isDemoSubscription(s),
      );
      const mergedSubs = [...newSubs, ...subscriptions];

      const existingChainIds = new Set(chains.map((c) => c.id));
      const incomingChains = Array.isArray(parsed.chains) ? parsed.chains : [];
      const newChains = incomingChains.filter(
        (c) => c && c.id && !existingChainIds.has(c.id) && !isDemoChain(c, parsed.nodes || []),
      );
      const mergedChains = [...chains, ...newChains];

      setNodes(mergedNodes);
      setSubscriptions(mergedSubs);
      setChains(mergedChains);
      if (!activeChainId && mergedChains[0]) {
        setActiveChainId(mergedChains[0].id);
      }
      if (Array.isArray(parsed.rules) && parsed.rules.length > 0) {
        setRules(parsed.rules);
      }
      if (parsed.settings && typeof parsed.settings === 'object') {
        setSettings((prev) => ({ ...prev, ...parsed.settings }));
      }
      pushLog('info', 'workspace::backup', `已导入备份：新增 ${newNodes.length} 个节点`);
      notify(`备份导入成功：新增 ${newNodes.length} 个节点`);
    } catch {
      notify('无法解析备份 JSON 文件');
    }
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
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-6 border-b border-slate-200/80 dark:border-white/[0.06] bg-white/85 dark:bg-[#090C12]/85 backdrop-blur-md">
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
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : 'bg-slate-900 hover:bg-slate-800 text-white dark:bg-blue-600 dark:hover:bg-blue-500'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            <span>{connected ? '断开连接' : '连接'}</span>
          </button>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1320px] w-full mx-auto">
          {section === 'overview' && (
            <OverviewPage
              chains={chains}
              activeChain={activeChain}
              onSelectChain={setActiveChainId}
              nodes={nodes}
              settings={settings}
              connected={connected}
              probingAll={probingAll}
              onProbeChain={handleProbeAll}
              onProbeNode={handleProbeNode}
              onManualSwitchHopBackup={handleManualSwitchHopBackup}
              onNavigateConfig={() => setSection('config')}
              onNavigateBuilder={() => setSection('chains')}
              onNavigateNodes={() => setSection('nodes')}
              onNavigateGuide={() => setSection('guide')}
            />
          )}

          {section === 'nodes' && (
            <NodesPage
              nodes={nodes}
              subscriptions={subscriptions}
              probingAll={probingAll}
              onProbeAll={handleProbeAll}
              onProbeNode={handleProbeNode}
              onToggleFault={handleToggleFault}
              onImportSubscription={handleImportSubscription}
              onSyncSubscription={handleSyncSubscription}
              onDeleteSubscription={handleDeleteSubscription}
              onExportBackup={handleExportBackup}
              onImportBackup={handleImportBackup}
              onAddNode={(node) => {
                const realNode: ProxyNode = { ...node, isDemo: false };
                setNodes((prev) => [realNode, ...prev]);
                pushLog(
                  'info',
                  'nodes::add',
                  `已添加节点「${realNode.name}」`,
                  `${realNode.server}:${realNode.port}`,
                );
                notify(`已保存到本机：${realNode.name}`);
              }}
              onDeleteNode={(nodeId) => {
                setNodes((prev) => prev.filter((n) => n.id !== nodeId));
                setChains((prev) =>
                  prev.map((c) => ({
                    ...c,
                    hops: c.hops
                      .filter((h) => h.nodeId !== nodeId)
                      .map((h) => ({
                        ...h,
                        backupNodeIds: h.backupNodeIds.filter((bid) => bid !== nodeId),
                        activeNodeId: h.activeNodeId === nodeId ? h.nodeId : h.activeNodeId,
                      })),
                  })),
                );
                notify('已删除节点');
              }}
            />
          )}

          {section === 'chains' && (
            <ChainBuilderPage
              chains={chains}
              activeChainId={activeChain?.id || ''}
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
                    mode === 'selected' ? '仅指定站点代理' : mode === 'bypass-cn' ? '绕过国内' : '全局代理'
                  }」`,
                );
                notify(
                  mode === 'selected'
                    ? '已设为仅指定站点代理'
                    : mode === 'bypass-cn'
                      ? '已切换为绕过国内'
                      : '已切换为全局代理',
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

          {section === 'guide' && (
            <GuidePage settings={settings} onNavigate={setSection} />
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
              onExportBackup={handleExportBackup}
              onImportBackup={handleImportBackup}
            />
          )}
        </main>
      </div>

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
