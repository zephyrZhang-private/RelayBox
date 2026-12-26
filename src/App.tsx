import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Menu, Power } from 'lucide-react';
import { SEED_RELAY_POOL, SEED_RULES, SEED_SETTINGS } from './data/seed';
import {
  ClientSettings,
  LogEntry,
  LogLevel,
  NavSection,
  ProxyChain,
  ProxyNode,
  RelayPoolConfig,
  RouteRule,
  SubscriptionSource,
} from './types/proxy';
import { nowTimeStr } from './utils/format';
import { isDemoChain, isDemoNode, isDemoSubscription } from './utils/demoDetect';
import { pruneAndAutoPopulatePool, resolveRelayPool } from './utils/relayPool';
import {
  generateProbeSingboxConfig,
  generateSingleNodeSpeedConfig,
  generateSingboxConfig,
} from './utils/singboxGenerator';
import { parseSubscriptionPayload } from './utils/parser';
import { fetchSubscriptionWithHeaders } from './utils/subscriptionFetch';
import { Sidebar } from './components/Sidebar';
import { ActiveChainSpeedResult, OverviewPage } from './components/OverviewPage';
import { ChainBuilderPage } from './components/ChainBuilderPage';
import { NodesPage } from './components/NodesPage';
import { RelayPoolPage } from './components/RelayPoolPage';
import { ConfigExportPage } from './components/ConfigExportPage';
import { GuidePage } from './components/GuidePage';
import { SettingsLogsPage } from './components/SettingsLogsPage';

type TauriInvoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

function getTauriInvoke(): TauriInvoke | null {
  const internals = (
    window as unknown as {
      __TAURI_INTERNALS__?: {
        invoke?: TauriInvoke;
      };
    }
  ).__TAURI_INTERNALS__;
  return typeof internals?.invoke === 'function' ? internals.invoke : null;
}

interface CoreStatus {
  installed: boolean;
  path: string | null;
  version: string | null;
  running: boolean;
  system_proxy_enabled: boolean;
  mixed_port: number | null;
  expected_bin_dir: string | null;
}

const STORAGE_KEY = 'relaybox_workspace_v1';

interface PersistedState {
  nodes: ProxyNode[];
  chains: ProxyChain[];
  activeChainId: string;
  subscriptions: SubscriptionSource[];
  rules: RouteRule[];
  settings: ClientSettings;
  relayPool: RelayPoolConfig;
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
    relayPool: SEED_RELAY_POOL,
    logs: [],
  };
}

function stripLegacyDemoItems(parsed: PersistedState): PersistedState {
  const realNodes = parsed.nodes.filter((n) => !isDemoNode(n));
  const realNodeIds = new Set(realNodes.map((n) => n.id));
  const realSubs = parsed.subscriptions
    .filter((s) => !isDemoSubscription(s))
    .map((s) => {
      // Previous versions hardcoded usedGb=0, totalGb=200 without reading real headers.
      // Convert those unverified records to null so the UI never displays fabricated quota.
      if (!s.quotaSource && s.usedGb === 0 && s.totalGb === 200) {
        return {
          ...s,
          usedGb: null,
          totalGb: null,
          uploadGb: null,
          downloadGb: null,
          quotaSource: 'unknown' as const,
        };
      }
      return s;
    });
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
    const rawPool: RelayPoolConfig = {
      ...SEED_RELAY_POOL,
      ...(parsed.relayPool || {}),
      entryPoolIds: Array.isArray(parsed.relayPool?.entryPoolIds)
        ? parsed.relayPool.entryPoolIds
        : [],
      exitPoolIds: Array.isArray(parsed.relayPool?.exitPoolIds)
        ? parsed.relayPool.exitPoolIds
        : [],
    };
    const base: PersistedState = {
      nodes: parsed.nodes,
      chains: parsed.chains,
      activeChainId: typeof parsed.activeChainId === 'string' ? parsed.activeChainId : '',
      subscriptions: Array.isArray(parsed.subscriptions) ? parsed.subscriptions : [],
      rules: Array.isArray(parsed.rules) ? parsed.rules : SEED_RULES,
      settings: { ...SEED_SETTINGS, ...(parsed.settings || {}) },
      relayPool: rawPool,
      logs: Array.isArray(parsed.logs) ? parsed.logs : [],
    };
    const stripped = stripLegacyDemoItems(base);
    return {
      ...stripped,
      relayPool: pruneAndAutoPopulatePool(stripped.relayPool, stripped.nodes),
    };
  } catch {
    return null;
  }
}

const TUN_OFF_MIGRATION_KEY = 'relaybox_tun_default_off_v1';
const ROUTING_MODE_MIGRATION_KEY = 'relaybox_routing_bypass_cn_v1';
const MUX_OFF_MIGRATION_KEY = 'relaybox_mux_default_off_v1';
const PROBE_URL_MIGRATION_KEY = 'relaybox_probe_cloudflare_v1';
const RELAY_POOL_INIT_KEY = 'relaybox_relay_pool_init_v1';

function loadState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(TUN_OFF_MIGRATION_KEY, '1');
      localStorage.setItem(ROUTING_MODE_MIGRATION_KEY, '1');
      localStorage.setItem(MUX_OFF_MIGRATION_KEY, '1');
      localStorage.setItem(PROBE_URL_MIGRATION_KEY, '1');
      localStorage.setItem(RELAY_POOL_INIT_KEY, '1');
      return emptyState();
    }
    let state = parsePersistedJson(raw) ?? emptyState();
    if (!localStorage.getItem(TUN_OFF_MIGRATION_KEY)) {
      localStorage.setItem(TUN_OFF_MIGRATION_KEY, '1');
      if (state.settings.tunEnabled || state.settings.strictRoute) {
        state = {
          ...state,
          settings: {
            ...state.settings,
            tunEnabled: false,
            strictRoute: false,
          },
        };
      }
    }
    if (!localStorage.getItem(ROUTING_MODE_MIGRATION_KEY)) {
      localStorage.setItem(ROUTING_MODE_MIGRATION_KEY, '1');
      if (state.settings.routingMode === 'selected') {
        state = {
          ...state,
          settings: {
            ...state.settings,
            routingMode: 'bypass-cn',
          },
        };
      }
    }
    if (!localStorage.getItem(MUX_OFF_MIGRATION_KEY)) {
      localStorage.setItem(MUX_OFF_MIGRATION_KEY, '1');
      state = {
        ...state,
        nodes: state.nodes.map((n) => (n.muxEnabled ? { ...n, muxEnabled: false } : n)),
        chains: state.chains.map((c) => ({
          ...c,
          hops: c.hops.map((h) => (h.multiplex ? { ...h, multiplex: false } : h)),
        })),
      };
    }
    if (!localStorage.getItem(PROBE_URL_MIGRATION_KEY)) {
      localStorage.setItem(PROBE_URL_MIGRATION_KEY, '1');
      if (
        !state.settings.probeUrl ||
        state.settings.probeUrl.includes('gstatic.com/generate_204')
      ) {
        state = {
          ...state,
          settings: {
            ...state.settings,
            probeUrl: 'https://cp.cloudflare.com/generate_204',
          },
        };
      }
    }
    if (!localStorage.getItem(RELAY_POOL_INIT_KEY)) {
      localStorage.setItem(RELAY_POOL_INIT_KEY, '1');
      if (
        state.relayPool.entryPoolIds.length === 0 &&
        state.relayPool.exitPoolIds.length === 0 &&
        state.nodes.length > 0
      ) {
        state = {
          ...state,
          relayPool: {
            ...state.relayPool,
            entryPoolIds: state.nodes.filter((n) => Boolean(n.subscriptionId)).map((n) => n.id),
            exitPoolIds: state.nodes.filter((n) => !n.subscriptionId).map((n) => n.id),
          },
        };
      }
    }
    return state;
  } catch {
    return emptyState();
  }
}

const SECTION_TITLES: Record<NavSection, string> = {
  overview: '首页',
  nodes: '节点与订阅',
  pool: '跳板池',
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
  const [connecting, setConnecting] = useState(false);
  const [probingAll, setProbingAll] = useState(false);
  const [probingTcpAll, setProbingTcpAll] = useState(false);
  const [speedTestingNodeId, setSpeedTestingNodeId] = useState<string | null>(null);
  const [syncingSubId, setSyncingSubId] = useState<string | null>(null);

  const [nodes, setNodes] = useState<ProxyNode[]>(initial.nodes);
  const [chains, setChains] = useState<ProxyChain[]>(initial.chains);
  const [activeChainId, setActiveChainId] = useState<string>(initial.activeChainId);
  const [subscriptions, setSubscriptions] = useState<SubscriptionSource[]>(initial.subscriptions);
  const [rules, setRules] = useState<RouteRule[]>(initial.rules);
  const [settings, setSettings] = useState<ClientSettings>(initial.settings);
  const [relayPool, setRelayPool] = useState<RelayPoolConfig>(initial.relayPool);
  const [screeningPool, setScreeningPool] = useState(false);
  const [testingActiveChain, setTestingActiveChain] = useState(false);
  const [speedTestingChain, setSpeedTestingChain] = useState(false);
  const [activeChainTestResult, setActiveChainTestResult] = useState<{
    ok: boolean;
    latencyMs: number;
    statusCode: number | null;
    testedAt: string;
    message?: string;
  } | null>(null);
  const [activeChainSpeedResult, setActiveChainSpeedResult] =
    useState<ActiveChainSpeedResult | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>(initial.logs);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const isSyncingFromStorageRef = useRef(false);
  const hasWarnedStorageRef = useRef(false);
  const screeningPoolRef = useRef(false);
  const lastAppliedPoolSigRef = useRef('');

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
      relayPool,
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
  }, [nodes, chains, activeChainId, subscriptions, rules, settings, relayPool, logs, notify]);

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
      setRelayPool(incoming.relayPool);
      setLogs(incoming.logs);
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const relayPoolRef = useRef(relayPool);
  relayPoolRef.current = relayPool;

  const refreshCoreStatus = useCallback(
    async (logOnMount = false) => {
      const invoke = getTauriInvoke();
      if (!invoke) return null;
      try {
        const status = await invoke<CoreStatus>('get_core_status');
        setConnected(status.running);
        if (logOnMount) {
          if (status.installed) {
            pushLog(
              'info',
              'core::singbox',
              `检测到内置 sing-box 内核${status.version ? `（${status.version}）` : ''}`,
              status.path || undefined,
            );
          } else {
            pushLog(
              'warn',
              'core::singbox',
              '未检测到 sing-box 内核',
              status.expected_bin_dir
                ? `可放入目录：${status.expected_bin_dir}`
                : '请确认桌面安装包已内置内核或手动放置到安装目录',
            );
          }
        }
        return status;
      } catch {
        return null;
      }
    },
    [pushLog],
  );

  useEffect(() => {
    void refreshCoreStatus(true);
  }, [refreshCoreStatus]);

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
            healthyCandidates.sort((a, b) => {
              const la = a.latencyMs && a.latencyMs > 0 ? a.latencyMs : Number.POSITIVE_INFINITY;
              const lb = b.latencyMs && b.latencyMs > 0 ? b.latencyMs : Number.POSITIVE_INFINITY;
              return la - lb;
            });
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

  const reapplyIfConnected = useCallback(
    async (
      overrides: {
        activeChain?: ProxyChain | null;
        chains?: ProxyChain[];
        nodes?: ProxyNode[];
        rules?: RouteRule[];
        settings?: ClientSettings;
        relayPool?: RelayPoolConfig;
      },
      reason: string,
    ) => {
      if (!connected) return;
      const invoke = getTauriInvoke();
      if (!invoke) return;
      const nextSettings = overrides.settings ?? settings;
      const nextChains = overrides.chains ?? chains;
      const nextNodes = overrides.nodes ?? nodes;
      const nextRules = overrides.rules ?? rules;
      const nextPool = overrides.relayPool ?? relayPool;
      const targetChain =
        overrides.activeChain ??
        nextChains.find((c) => c.id === activeChainId) ??
        nextChains[0] ??
        null;
      if (!targetChain) return;
      if (!targetChain.useRelayPool && targetChain.hops.length === 0) return;

      try {
        const configJson = generateSingboxConfig(
          targetChain,
          nextChains,
          nextNodes,
          nextRules,
          nextSettings,
          nextPool,
        );
        await invoke('apply_chain_config', {
          configJson,
          mixedPort: nextSettings.mixedPort,
          enableSystemProxy: nextSettings.systemProxy,
        });
        if (targetChain.useRelayPool) {
          lastAppliedPoolSigRef.current = resolveRelayPool(nextPool, nextNodes).signature;
        }
        pushLog('info', 'core::singbox', `已热重载内核配置：${reason}`);
        notify(`${reason}（已立即生效）`);
      } catch (err) {
        const rawMsg = err instanceof Error ? err.message : String(err);
        pushLog('error', 'core::singbox', `热重载失败：${reason}`, rawMsg);
        notify(`配置未生效，请点右上角重连：${rawMsg.slice(0, 60)}`);
      }
    },
    [connected, settings, chains, nodes, rules, relayPool, activeChainId, pushLog, notify],
  );

  const handleToggleConnection = async () => {
    if (connecting) return;
    const invoke = getTauriInvoke();

    if (connected) {
      setConnecting(true);
      try {
        if (invoke) {
          await invoke('disconnect_core');
        }
        setConnected(false);
        setActiveChainTestResult(null);
        setActiveChainSpeedResult(null);
        pushLog('info', 'core::singbox', '已断开代理连接并恢复系统代理设置');
        notify('已断开连接，已恢复系统代理');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        pushLog('error', 'core::singbox', '断开连接失败', msg);
        notify(`断开失败：${msg}`);
      } finally {
        setConnecting(false);
      }
      return;
    }

    if (nodes.length === 0) {
      notify('请先添加节点或导入订阅后再连接');
      return;
    }

    let targetChain =
      activeChain && (activeChain.hops.length > 0 || activeChain.useRelayPool)
        ? activeChain
        : null;
    let nextChains = chains;

    if (targetChain?.useRelayPool) {
      const resolvedPool = resolveRelayPool(relayPool, nodes);
      if (
        resolvedPool.entry.activeNodes.length === 0 &&
        resolvedPool.exit.activeNodes.length === 0
      ) {
        notify('跳板池暂无可用节点，请先前往「跳板池」勾选节点');
        return;
      }
    }

    // Auto-create a single-hop chain when user imported nodes/subscription and clicks Connect directly
    if (!targetChain) {
      const candidate =
        nodes.find((n) => !n.simulatedFault && n.status !== 'offline') || nodes[0];
      targetChain = {
        id: `chain-${crypto.randomUUID().slice(0, 6)}`,
        name: `直连：${candidate.name}`,
        description: '',
        hops: [
          {
            id: `hop-${crypto.randomUUID().slice(0, 6)}`,
            role: 'exit',
            nodeId: candidate.id,
            activeNodeId: candidate.id,
            backupNodeIds: [],
            paddingEnabled: false,
            multiplex: candidate.muxEnabled,
          },
        ],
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
      nextChains = [...chains, targetChain];
      setChains(nextChains);
      setActiveChainId(targetChain.id);
      pushLog('info', 'chain::builder', `已自动使用「${candidate.name}」创建单跳代理链`);
    }

    // Warn early if any active hop is Reality without public key
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    for (const hop of targetChain.hops) {
      const n = nodeMap.get(hop.activeNodeId) || nodeMap.get(hop.nodeId);
      if (n && n.protocol === 'vless' && n.encryption === 'reality' && !n.publicKey) {
        const msg = `Reality 节点「${n.name}」缺少 publicKey (pbk)，请点击节点编辑补全`;
        pushLog('error', 'core::singbox', msg);
        notify(msg);
        return;
      }
    }

    if (!invoke) {
      setConnected(true);
      pushLog(
        'warn',
        'core::singbox',
        `网页预览模式：已模拟连接「${targetChain.name}」（未启动真实内核或修改系统代理）`,
      );
      notify('当前为网页预览模式，请在桌面端点击连接以启用真实代理和系统代理');
      return;
    }

    setConnecting(true);
    try {
      const configJson = generateSingboxConfig(
        targetChain,
        nextChains,
        nodes,
        rules,
        settings,
        relayPool,
      );
      await invoke('apply_chain_config', {
        configJson,
        mixedPort: settings.mixedPort,
        enableSystemProxy: settings.systemProxy,
      });
      if (targetChain.useRelayPool) {
        lastAppliedPoolSigRef.current = resolveRelayPool(relayPool, nodes).signature;
      }
      setConnected(true);
      const modeLabel =
        settings.routingMode === 'selected'
          ? '仅指定站点代理'
          : settings.routingMode === 'bypass-cn'
            ? '绕过国内'
            : '全局代理';
      const proxyHint = settings.systemProxy
        ? `系统代理 127.0.0.1:${settings.mixedPort} · ${modeLabel}`
        : `本地混合端口 127.0.0.1:${settings.mixedPort} · ${modeLabel}`;
      pushLog(
        'info',
        'core::singbox',
        `已启动 sing-box 并连接「${targetChain.name}」`,
        proxyHint,
      );
      notify(`已连接：${targetChain.name}（${proxyHint}）`);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : String(err);
      const isTunAccessDenied = /configure tun interface|access is denied/i.test(rawMsg);
      const tunHint =
        'TUN 模式需要管理员权限：请在「日志与设置」取消勾选「启用 TUN 全局接管」，保留「同步设置系统 HTTP 代理」即可直接连接（或右键以管理员身份运行软件）。';
      const logDetail = isTunAccessDenied ? `${rawMsg}\n提示：${tunHint}` : rawMsg;
      setConnected(false);
      pushLog('error', 'core::singbox', `连接「${targetChain.name}」失败`, logDetail);
      notify(
        isTunAccessDenied
          ? `连接失败：${tunHint}`
          : `连接失败：${rawMsg.length > 90 ? `${rawMsg.slice(0, 90)}…` : rawMsg}`,
      );
    } finally {
      setConnecting(false);
    }
  };

  const isUdpOnlyProtocol = (protocol: ProxyNode['protocol']) =>
    protocol === 'hysteria2' || protocol === 'tuic' || protocol === 'wireguard';

  const isUnknownTauriCommand = (err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    return /unknown command|not found|command .* not/i.test(msg);
  };

  interface DelayProbeOutcome {
    node_id: string;
    ok: boolean;
    latency_ms: number | null;
    error: string | null;
  }

  const runProtocolDelayProbe = useCallback(
    async (
      targetNodes: ProxyNode[],
      timeoutMs: number,
      concurrency: number,
    ): Promise<{
      results: Map<string, DelayProbeOutcome>;
      coreStderr: string[];
      usedFallback: boolean;
      fallbackSkippedUdp: number;
      fatalError?: string;
    }> => {
      const results = new Map<string, DelayProbeOutcome>();
      const invoke = getTauriInvoke();
      if (!invoke || targetNodes.length === 0) {
        return { results, coreStderr: [], usedFallback: false, fallbackSkippedUdp: 0 };
      }

      const probeCfg = generateProbeSingboxConfig(targetNodes, {
        autoDetectInterface: settings.tunEnabled,
      });
      probeCfg.skipped.forEach((s) => {
        results.set(s.nodeId, {
          node_id: s.nodeId,
          ok: false,
          latency_ms: null,
          error: s.error,
        });
      });

      if (probeCfg.targets.length === 0) {
        return { results, coreStderr: [], usedFallback: false, fallbackSkippedUdp: 0 };
      }

      try {
        const rawRes = await invoke<
          | DelayProbeOutcome[]
          | { results: DelayProbeOutcome[]; core_stderr?: string[] }
        >('probe_nodes_delay', {
          configJson: probeCfg.configJson,
          targets: probeCfg.targets.map((t) => ({ node_id: t.nodeId, tag: t.tag })),
          probeUrl: settings.probeUrl,
          timeoutMs,
          concurrency,
        });
        const items = Array.isArray(rawRes) ? rawRes : rawRes.results || [];
        const coreStderr = Array.isArray(rawRes) ? [] : rawRes.core_stderr || [];
        items.forEach((item) => {
          results.set(item.node_id, item);
        });
        return { results, coreStderr, usedFallback: false, fallbackSkippedUdp: 0 };
      } catch (err) {
        if (!isUnknownTauriCommand(err)) {
          return {
            results,
            coreStderr: [],
            usedFallback: false,
            fallbackSkippedUdp: 0,
            fatalError: err instanceof Error ? err.message : String(err),
          };
        }

        // Graceful fallback when running an older desktop binary before rebuilding
        const tcpTargets = targetNodes.filter((n) => !isUdpOnlyProtocol(n.protocol));
        const fallbackSkippedUdp = targetNodes.length - tcpTargets.length;
        let cursor = 0;
        const worker = async () => {
          while (cursor < tcpTargets.length) {
            const node = tcpTargets[cursor++];
            try {
              const rtt = await invoke<number>('probe_node_tcp', {
                server: node.server,
                port: node.port,
                timeoutMs: Math.min(timeoutMs, 3500),
              });
              results.set(node.id, {
                node_id: node.id,
                ok: true,
                latency_ms: rtt,
                error: null,
              });
            } catch (e) {
              results.set(node.id, {
                node_id: node.id,
                ok: false,
                latency_ms: null,
                error: e instanceof Error ? e.message : String(e),
              });
            }
          }
        };
        await Promise.all(
          Array.from({ length: Math.min(concurrency, tcpTargets.length) }, () => worker()),
        );
        return { results, coreStderr: [], usedFallback: true, fallbackSkippedUdp };
      }
    },
    [settings.probeUrl, settings.tunEnabled],
  );

  const handleProbeNode = useCallback(
    async (nodeId: string) => {
      const target = nodesRef.current.find((n) => n.id === nodeId);
      if (!target) return;

      const invoke = getTauriInvoke();
      if (!invoke) {
        pushLog(
          'info',
          'chain::probe',
          `节点「${target.name}」需在桌面端通过 sing-box 内核实测延迟`,
          `${target.server}:${target.port}`,
        );
        notify('网页版无法直接探测真实节点延迟，请在桌面端进行延迟测试');
        return;
      }

      setNodes((prev) =>
        prev.map((n) => (n.id === nodeId ? { ...n, status: 'probing' as const } : n)),
      );

      const { results, coreStderr, usedFallback, fallbackSkippedUdp, fatalError } =
        await runProtocolDelayProbe([target], 8000, 1);

      if (fatalError) {
        setNodes((prev) =>
          prev.map((n) =>
            n.id === nodeId
              ? {
                  ...n,
                  status: n.simulatedFault ? ('offline' as const) : ('online' as const),
                  lastError: fatalError,
                }
              : n,
          ),
        );
        pushLog('warn', 'chain::probe', `节点「${target.name}」协议延迟测试失败`, fatalError);
        notify(`延迟测试失败：${fatalError.slice(0, 60)}`);
        return;
      }

      if (usedFallback && fallbackSkippedUdp > 0) {
        setNodes((prev) =>
          prev.map((n) =>
            n.id === nodeId
              ? {
                  ...n,
                  status: n.simulatedFault ? ('offline' as const) : ('online' as const),
                  lastCheckedAt: nowTimeStr(),
                }
              : n,
          ),
        );
        notify('当前桌面端版本较旧，需重新打包以启用 UDP 协议真实延迟测试');
        return;
      }

      const item = results.get(nodeId);
      if (item && item.ok && item.latency_ms !== null) {
        const rtt = item.latency_ms;
        setNodes((prev) =>
          prev.map((n) =>
            n.id === nodeId
              ? {
                  ...n,
                  latencyMs: rtt,
                  status: rtt > 800 ? ('degraded' as const) : ('online' as const),
                  lossPercent: 0,
                  consecutiveFailures: 0,
                  simulatedFault: false,
                  lastError: undefined,
                  lastProbeKind: usedFallback ? 'tcp' : 'protocol',
                  lastCheckedAt: nowTimeStr(),
                }
              : n,
          ),
        );
        pushLog(
          'info',
          'chain::probe',
          `节点「${target.name}」${usedFallback ? 'TCP' : target.protocol.toUpperCase()} 延迟 ${rtt} ms`,
          `${target.server}:${target.port}`,
        );
        notify(`${target.name}：${rtt} ms`);
      } else {
        const msg = item?.error || '连接超时或不可达';
        setNodes((prev) =>
          prev.map((n) =>
            n.id === nodeId
              ? {
                  ...n,
                  latencyMs: null,
                  status: 'offline' as const,
                  lossPercent: 100,
                  consecutiveFailures: (n.consecutiveFailures || 0) + 1,
                  lastError: msg,
                  lastCheckedAt: nowTimeStr(),
                }
              : n,
          ),
        );
        const detailParts = [`${target.server}:${target.port} · ${msg}`];
        if (coreStderr.length > 0) {
          detailParts.push('', '内核诊断日志（sing-box）：', ...coreStderr.slice(-10));
        }
        pushLog(
          'warn',
          'chain::probe',
          `节点「${target.name}」延迟测试不可达`,
          detailParts.join('\n'),
        );
        notify(`${target.name} 不可达：${msg.slice(0, 50)}`);
      }
    },
    [pushLog, notify, runProtocolDelayProbe],
  );

  const handleTestActiveChain = useCallback(async () => {
    if (testingActiveChain) return;
    if (!connected) {
      notify('请先点击右上角「连接」后再测试当前链路延迟');
      return;
    }
    const invoke = getTauriInvoke();
    if (!invoke) {
      notify('网页预览模式无法测试延迟，请在桌面端连接后测试');
      return;
    }

    setTestingActiveChain(true);
    try {
      const res = await invoke<{
        ok: boolean;
        status_code: number | null;
        latency_ms: number;
        target_url: string;
      }>('test_proxy_port', {
        port: settings.mixedPort,
        targetUrl: settings.probeUrl,
      });
      const testedAt = nowTimeStr();
      setActiveChainTestResult({
        ok: res.ok,
        latencyMs: res.latency_ms,
        statusCode: res.status_code,
        testedAt,
      });
      pushLog(
        res.ok ? 'info' : 'warn',
        'chain::test',
        `当前链路延迟测试：${res.latency_ms} ms（HTTP ${res.status_code ?? '-'}）`,
        res.target_url,
      );
      notify(`当前链路延迟：${res.latency_ms} ms`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setActiveChainTestResult({
        ok: false,
        latencyMs: 0,
        statusCode: null,
        testedAt: nowTimeStr(),
        message: msg,
      });
      pushLog('warn', 'chain::test', '当前链路延迟测试失败', msg);
      notify(`延迟测试失败：${msg.slice(0, 60)}`);
    } finally {
      setTestingActiveChain(false);
    }
  }, [connected, testingActiveChain, settings.mixedPort, settings.probeUrl, pushLog, notify]);

  const handleSpeedTestActiveChain = useCallback(async () => {
    if (speedTestingChain) return;
    if (!connected) {
      notify('请先点击右上角「连接」后再测速');
      return;
    }
    const invoke = getTauriInvoke();
    if (!invoke) {
      notify('网页预览模式无法测速，请在桌面端连接后测试');
      return;
    }

    setSpeedTestingChain(true);
    try {
      const res = await invoke<{
        ok: boolean;
        bytes_downloaded: number;
        duration_ms: number;
        speed_mbps: number;
        speed_mbs: number;
        latency_ms: number;
        target_url: string;
      }>('test_proxy_speed', {
        port: settings.mixedPort,
      });
      const testedAt = nowTimeStr();
      setActiveChainSpeedResult({
        ok: res.ok,
        speedMbps: res.speed_mbps,
        speedMBs: res.speed_mbs,
        bytesDownloaded: res.bytes_downloaded,
        durationMs: res.duration_ms,
        latencyMs: res.latency_ms,
        testedAt,
      });
      setActiveChainTestResult((prev) =>
        prev ?? {
          ok: true,
          latencyMs: res.latency_ms,
          statusCode: 200,
          testedAt,
        },
      );
      pushLog(
        'info',
        'chain::speed',
        `当前链路下载测速：${res.speed_mbps.toFixed(2)} Mbps（${res.speed_mbs.toFixed(2)} MB/s）`,
        `${(res.bytes_downloaded / (1024 * 1024)).toFixed(2)} MB / ${(res.duration_ms / 1000).toFixed(2)}s · TTFB ${res.latency_ms} ms`,
      );
      notify(`下载速度：${res.speed_mbps.toFixed(1)} Mbps（${res.speed_mbs.toFixed(2)} MB/s）`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isOldBinary = isUnknownTauriCommand(err);
      const friendly = isOldBinary
        ? '当前桌面端版本较旧，请重新打包更新以启用真实下载测速'
        : msg;
      setActiveChainSpeedResult({
        ok: false,
        speedMbps: 0,
        speedMBs: 0,
        bytesDownloaded: 0,
        durationMs: 0,
        latencyMs: 0,
        testedAt: nowTimeStr(),
        message: friendly,
      });
      pushLog('warn', 'chain::speed', '当前链路下载测速失败', friendly);
      notify(`测速失败：${friendly.slice(0, 60)}`);
    } finally {
      setSpeedTestingChain(false);
    }
  }, [connected, speedTestingChain, settings.mixedPort, pushLog, notify]);

  const handleProbeAll = useCallback(async () => {
    const snapshot = nodesRef.current;
    if (snapshot.length === 0) {
      notify('暂无节点');
      return;
    }

    const invoke = getTauriInvoke();
    if (!invoke) {
      setProbingAll(false);
      notify('网页版无法直接探测真实节点延迟，请在桌面端进行批量延迟测试');
      return;
    }

    setProbingAll(true);
    setNodes((prev) => prev.map((n) => ({ ...n, status: 'probing' as const })));

    const concurrency = Math.max(1, Math.min(8, settings.probeConcurrency || 4));
    try {
      const { results, coreStderr, usedFallback, fallbackSkippedUdp, fatalError } =
        await runProtocolDelayProbe(snapshot, 8000, concurrency);

      if (fatalError) {
        setNodes((prev) =>
          prev.map((n) =>
            n.status === 'probing'
              ? { ...n, status: n.simulatedFault ? ('offline' as const) : ('online' as const) }
              : n,
          ),
        );
        pushLog('error', 'chain::probe', '批量协议延迟测试启动失败', fatalError);
        notify(`批量延迟测试失败：${fatalError.slice(0, 60)}`);
        return;
      }

      let okCount = 0;
      let failCount = 0;
      const latestResults = new Map<string, Partial<ProxyNode>>();
      const failureDetails: string[] = [];
      const checkedAt = nowTimeStr();

      snapshot.forEach((node) => {
        const item = results.get(node.id);
        if (!item) {
          // Skipped UDP only when falling back to an older desktop binary
          latestResults.set(node.id, {
            status: node.simulatedFault ? 'offline' : 'online',
          });
          return;
        }
        if (item.ok && item.latency_ms !== null) {
          okCount += 1;
          latestResults.set(node.id, {
            latencyMs: item.latency_ms,
            status: item.latency_ms > (usedFallback ? 250 : 800) ? 'degraded' : 'online',
            lossPercent: 0,
            consecutiveFailures: 0,
            simulatedFault: false,
            lastError: undefined,
            lastProbeKind: usedFallback ? 'tcp' : 'protocol',
            lastCheckedAt: checkedAt,
          });
        } else {
          failCount += 1;
          const errText = item.error || '连接超时或不可达';
          if (failureDetails.length < 15) {
            failureDetails.push(`${node.name} [${node.protocol}]：${errText}`);
          }
          latestResults.set(node.id, {
            latencyMs: null,
            status: 'offline',
            lossPercent: 100,
            consecutiveFailures: (node.consecutiveFailures || 0) + 1,
            lastError: errText,
            lastCheckedAt: checkedAt,
          });
        }
      });

      const mergedNodes = snapshot.map((n) => ({ ...n, ...(latestResults.get(n.id) || {}) }));
      setNodes(mergedNodes);
      triggerFailoverCheck(mergedNodes);

      const fallbackNote = usedFallback
        ? `（旧版桌面端回退 TCP${fallbackSkippedUdp > 0 ? `，跳过 ${fallbackSkippedUdp} 个 UDP 节点` : ''}）`
        : '';
      const sampleText = [...failureDetails.slice(0, 6), ...coreStderr].join('\n');
      let mainReasonHint = '';
      if (failCount > 0 && sampleText) {
        if (/x509|certificate/i.test(sampleText)) mainReasonHint = '证书校验未通过';
        else if (/crypto_error|tls.*alert|handshake/i.test(sampleText))
          mainReasonHint = 'TLS/QUIC 握手失败';
        else if (/no recent network activity|deadline|timeout|timed out/i.test(sampleText))
          mainReasonHint = '探测超时或 UDP 不通';
        else if (/no such host|lookup/i.test(sampleText)) mainReasonHint = '域名解析失败';
        else if (/refused/i.test(sampleText)) mainReasonHint = '端口拒绝连接';
        else if (/unreachable|permission denied|network is down/i.test(sampleText))
          mainReasonHint = '网络不可达或被拦截';
        else if (/auth|unauthorized|password|uuid/i.test(sampleText))
          mainReasonHint = '鉴权失败';
        else if (/eof|reset|broken pipe/i.test(sampleText)) mainReasonHint = '握手被断开';
        else if (/unsupported|invalid|mismatch/i.test(sampleText))
          mainReasonHint = '协议参数不匹配';
      }
      const detailLines = [
        `探测地址：${settings.probeUrl} · 超时 8000ms · 并发 ${concurrency}`,
        ...failureDetails,
      ];
      if (failCount > failureDetails.length) {
        detailLines.push(`… 其余 ${failCount - failureDetails.length} 个失败节点可在节点列表悬停查看`);
      }
      if (failCount > 0 && coreStderr.length > 0) {
        detailLines.push('', '内核诊断日志（sing-box）：', ...coreStderr);
      }
      pushLog(
        failCount > 0 && okCount <= 2 ? 'warn' : 'info',
        'chain::probe',
        `批量延迟测试完成：${okCount} 个可用，${failCount} 个不可用${fallbackNote}${mainReasonHint ? ` · ${mainReasonHint}` : ''}`,
        detailLines.join('\n'),
      );
      notify(
        `延迟测试完成：${okCount} 个可用，${failCount} 个不可用${mainReasonHint ? `（主因：${mainReasonHint}，详见日志）` : ''}${fallbackNote}`,
      );
    } finally {
      setProbingAll(false);
    }
  }, [
    notify,
    pushLog,
    settings.probeConcurrency,
    settings.probeUrl,
    runProtocolDelayProbe,
    triggerFailoverCheck,
  ]);

  const handleRetryFailed = useCallback(async () => {
    const failed = nodesRef.current.filter((n) => n.status === 'offline' && !n.simulatedFault);
    if (failed.length === 0) {
      notify('当前没有需要重试的失败节点');
      return;
    }
    const invoke = getTauriInvoke();
    if (!invoke) {
      notify('网页版无法直接探测真实节点延迟，请在桌面端重试');
      return;
    }
    setProbingAll(true);
    const failedIds = new Set(failed.map((n) => n.id));
    setNodes((prev) =>
      prev.map((n) => (failedIds.has(n.id) ? { ...n, status: 'probing' as const } : n)),
    );
    try {
      const { results, coreStderr, usedFallback, fatalError } = await runProtocolDelayProbe(
        failed,
        10000,
        2,
      );
      if (fatalError) {
        setNodes((prev) =>
          prev.map((n) => (failedIds.has(n.id) ? { ...n, status: 'offline' as const } : n)),
        );
        pushLog('warn', 'chain::probe', '重试失败节点启动失败', fatalError);
        notify(`重试失败：${fatalError.slice(0, 60)}`);
        return;
      }
      let recovered = 0;
      let stillFailed = 0;
      const checkedAt = nowTimeStr();
      const patches = new Map<string, Partial<ProxyNode>>();
      const errLines: string[] = [];
      failed.forEach((node) => {
        const item = results.get(node.id);
        if (!item) return;
        if (item.ok && item.latency_ms !== null) {
          recovered += 1;
          patches.set(node.id, {
            latencyMs: item.latency_ms,
            status: item.latency_ms > 800 ? 'degraded' : 'online',
            lossPercent: 0,
            consecutiveFailures: 0,
            lastError: undefined,
            lastProbeKind: usedFallback ? 'tcp' : 'protocol',
            lastCheckedAt: checkedAt,
          });
        } else {
          stillFailed += 1;
          const errText = item.error || '连接超时或不可达';
          if (errLines.length < 15) {
            errLines.push(`${node.name} [${node.protocol}]：${errText}`);
          }
          patches.set(node.id, {
            latencyMs: null,
            status: 'offline',
            lossPercent: 100,
            consecutiveFailures: (node.consecutiveFailures || 0) + 1,
            lastError: errText,
            lastCheckedAt: checkedAt,
          });
        }
      });
      setNodes((prev) => prev.map((n) => (patches.has(n.id) ? { ...n, ...patches.get(n.id)! } : n)));
      if (stillFailed > 0 && coreStderr.length > 0) {
        errLines.push('', '内核诊断日志（sing-box）：', ...coreStderr);
      }
      pushLog(
        recovered > 0 ? 'info' : 'warn',
        'chain::probe',
        `低并发重试完成：恢复 ${recovered} 个，仍不可用 ${stillFailed} 个`,
        errLines.length > 0 ? errLines.join('\n') : undefined,
      );
      notify(`重试完成：恢复 ${recovered} 个，仍不可用 ${stillFailed} 个`);
    } finally {
      setProbingAll(false);
    }
  }, [notify, pushLog, runProtocolDelayProbe]);

  const handleProbeTcpAll = useCallback(async () => {
    const snapshot = nodesRef.current;
    if (snapshot.length === 0) {
      notify('暂无节点');
      return;
    }
    const invoke = getTauriInvoke();
    if (!invoke) {
      notify('网页版无法执行 TCP 端口诊断，请在桌面端使用');
      return;
    }
    const tcpTargets = snapshot.filter((n) => !isUdpOnlyProtocol(n.protocol));
    const skippedUdp = snapshot.length - tcpTargets.length;
    if (tcpTargets.length === 0) {
      notify('当前全部为 UDP/QUIC 节点，无法使用 TCP 握手诊断，请使用「批量延迟测试」');
      return;
    }

    setProbingTcpAll(true);
    const targetIds = new Set(tcpTargets.map((n) => n.id));
    setNodes((prev) =>
      prev.map((n) => (targetIds.has(n.id) ? { ...n, status: 'probing' as const } : n)),
    );
    try {
      let okCount = 0;
      let failCount = 0;
      let cursor = 0;
      const checkedAt = nowTimeStr();
      const patches = new Map<string, Partial<ProxyNode>>();
      const worker = async () => {
        while (cursor < tcpTargets.length) {
          const node = tcpTargets[cursor++];
          try {
            const rtt = await invoke<number>('probe_node_tcp', {
              server: node.server,
              port: node.port,
              timeoutMs: 3500,
            });
            okCount += 1;
            patches.set(node.id, {
              latencyMs: rtt,
              status: rtt > 250 ? 'degraded' : 'online',
              lossPercent: 0,
              lastError: undefined,
              lastProbeKind: 'tcp',
              lastCheckedAt: checkedAt,
            });
          } catch (e) {
            failCount += 1;
            patches.set(node.id, {
              latencyMs: null,
              status: 'offline',
              lossPercent: 100,
              lastError: `TCP 握手失败：${e instanceof Error ? e.message : String(e)}`,
              lastProbeKind: 'tcp',
              lastCheckedAt: checkedAt,
            });
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(6, tcpTargets.length) }, () => worker()));
      setNodes((prev) => prev.map((n) => (patches.has(n.id) ? { ...n, ...patches.get(n.id)! } : n)));
      pushLog(
        'info',
        'chain::probe',
        `TCP 握手诊断完成：${okCount} 个端口可达，${failCount} 个不可达${skippedUdp > 0 ? `（跳过 ${skippedUdp} 个 UDP/QUIC 节点）` : ''}`,
      );
      notify(
        `TCP 诊断：${okCount} 可达，${failCount} 不可达${skippedUdp > 0 ? `（UDP 跳过 ${skippedUdp}）` : ''}`,
      );
    } finally {
      setProbingTcpAll(false);
    }
  }, [notify, pushLog]);

  const handleSpeedTestNode = useCallback(
    async (nodeId: string) => {
      if (speedTestingNodeId) return;
      const target = nodesRef.current.find((n) => n.id === nodeId);
      if (!target) return;
      const invoke = getTauriInvoke();
      if (!invoke) {
        notify('网页版无法执行单节点真实下载测速，请在桌面端使用');
        return;
      }

      const speedCfg = generateSingleNodeSpeedConfig(target, {
        autoDetectInterface: settings.tunEnabled,
      });
      if (speedCfg.error || !speedCfg.configJson) {
        notify(`无法测速：${speedCfg.error || '节点参数不完整'}`);
        return;
      }

      setSpeedTestingNodeId(nodeId);
      try {
        const res = await invoke<{
          ok: boolean;
          bytes_downloaded: number;
          duration_ms: number;
          speed_mbps: number;
          speed_mbs: number;
          latency_ms: number;
          target_url: string;
        }>('test_node_speed', {
          configJson: speedCfg.configJson,
          maxBytes: 8_000_000,
          timeoutSecs: 12,
        });
        const testedAt = nowTimeStr();
        setNodes((prev) =>
          prev.map((n) =>
            n.id === nodeId
              ? {
                  ...n,
                  speedMbps: res.speed_mbps,
                  speedMBs: res.speed_mbs,
                  speedTestedAt: testedAt,
                  latencyMs: n.latencyMs ?? res.latency_ms,
                  lastProbeKind: n.latencyMs == null ? 'protocol' : n.lastProbeKind,
                  status: n.status === 'offline' ? 'online' : n.status,
                  consecutiveFailures: 0,
                  lossPercent: 0,
                  lastError: undefined,
                }
              : n,
          ),
        );
        pushLog(
          'info',
          'node::speed',
          `节点「${target.name}」下载测速：${res.speed_mbps.toFixed(2)} Mbps（${res.speed_mbs.toFixed(2)} MB/s）`,
          `${(res.bytes_downloaded / (1024 * 1024)).toFixed(2)} MB / ${(res.duration_ms / 1000).toFixed(2)}s · TTFB ${res.latency_ms} ms`,
        );
        notify(`${target.name}：${res.speed_mbps.toFixed(1)} Mbps（${res.speed_mbs.toFixed(2)} MB/s）`);
      } catch (err) {
        const rawMsg = err instanceof Error ? err.message : String(err);
        const msg = isUnknownTauriCommand(err)
          ? '当前桌面端版本较旧，请重新打包以启用单节点真实下载测速'
          : rawMsg;
        pushLog('warn', 'node::speed', `节点「${target.name}」下载测速失败`, msg);
        notify(`测速失败：${msg.slice(0, 60)}`);
      } finally {
        setSpeedTestingNodeId(null);
      }
    },
    [speedTestingNodeId, settings.tunEnabled, pushLog, notify],
  );

  const handleScreenPool = useCallback(
    async (silent = false) => {
      if (screeningPoolRef.current) return;
      const invoke = getTauriInvoke();
      if (!invoke) {
        if (!silent) {
          notify('网页版无法直接探测真实节点延迟，请在桌面端进行跳板池筛选');
        }
        return;
      }

      const poolSnapshot = relayPoolRef.current;
      const targetIdSet = new Set([
        ...poolSnapshot.entryPoolIds,
        ...poolSnapshot.exitPoolIds,
      ]);
      const allSelected = nodesRef.current.filter((n) => targetIdSet.has(n.id));
      if (allSelected.length === 0) {
        if (!silent) notify('跳板池暂无已选节点，请先勾选前置或落地候选');
        return;
      }

      screeningPoolRef.current = true;
      setScreeningPool(true);

      const concurrency = Math.max(1, Math.min(6, poolSnapshot.probeConcurrency || 3));
      try {
        const { results, coreStderr, usedFallback, fallbackSkippedUdp, fatalError } =
          await runProtocolDelayProbe(allSelected, 7000, concurrency);

        if (fatalError) {
          if (!silent) {
            pushLog('warn', 'pool::screen', '跳板池协议延迟筛选失败', fatalError);
            notify(`筛选失败：${fatalError.slice(0, 60)}`);
          }
          return;
        }

        const screenedAt = nowTimeStr();
        let okCount = 0;
        let failCount = 0;
        const patches = new Map<string, Partial<ProxyNode>>();
        const failureDetails: string[] = [];

        allSelected.forEach((node) => {
          const item = results.get(node.id);
          if (!item) return;
          if (item.ok && item.latency_ms !== null) {
            okCount += 1;
            patches.set(node.id, {
              latencyMs: item.latency_ms,
              status: item.latency_ms > (usedFallback ? 250 : 800) ? 'degraded' : 'online',
              lossPercent: 0,
              consecutiveFailures: 0,
              simulatedFault: false,
              lastError: undefined,
              lastProbeKind: usedFallback ? 'tcp' : 'protocol',
              lastCheckedAt: screenedAt,
            });
          } else {
            failCount += 1;
            const errText = item.error || '连接超时或不可达';
            if (failureDetails.length < 15) {
              failureDetails.push(`${node.name} [${node.protocol}]：${errText}`);
            }
            patches.set(node.id, {
              latencyMs: null,
              status: 'offline',
              lossPercent: 100,
              consecutiveFailures: (node.consecutiveFailures || 0) + 1,
              lastError: errText,
              lastCheckedAt: screenedAt,
            });
          }
        });

        const updatedNodes = nodesRef.current.map((n) => {
          const patch = patches.get(n.id);
          return patch ? { ...n, ...patch } : n;
        });
        const updatedPool: RelayPoolConfig = {
          ...relayPoolRef.current,
          lastScreenedAt: screenedAt,
        };
        setNodes(updatedNodes);
        setRelayPool(updatedPool);

        // Only reload sing-box on manual screening so silent background probes never sever long-lived connections
        const active = chains.find((c) => c.id === activeChainId) || chains[0] || null;
        if (!silent && connected && active?.useRelayPool) {
          const nextSig = resolveRelayPool(updatedPool, updatedNodes).signature;
          if (nextSig !== lastAppliedPoolSigRef.current) {
            await reapplyIfConnected(
              { nodes: updatedNodes, relayPool: updatedPool, activeChain: active },
              '跳板池节点变化，已自动更新链路',
            );
          }
        }

        if (!silent) {
          const fallbackNote =
            usedFallback && fallbackSkippedUdp > 0
              ? `（旧版桌面端暂保留 ${fallbackSkippedUdp} 个 UDP 节点）`
              : '';
          const poolDetailLines = [...failureDetails];
          if (failCount > 0 && coreStderr.length > 0) {
            poolDetailLines.push('', '内核诊断日志（sing-box）：', ...coreStderr);
          }
          pushLog(
            'info',
            'pool::screen',
            `跳板池延迟筛选完成：${okCount} 个可用，${failCount} 个不可用${fallbackNote}`,
            poolDetailLines.length > 0 ? poolDetailLines.join('\n') : undefined,
          );
          notify(`跳板池延迟筛选完成：${okCount} 个可用，${failCount} 个不可用${fallbackNote}`);
        }
      } finally {
        screeningPoolRef.current = false;
        setScreeningPool(false);
      }
    },
    [notify, pushLog, chains, activeChainId, connected, reapplyIfConnected, runProtocolDelayProbe],
  );

  const screenPoolRef = useRef(handleScreenPool);
  screenPoolRef.current = handleScreenPool;

  // Lightweight resource-friendly periodic pool screening (desktop only)
  useEffect(() => {
    if (!relayPool.backgroundProbeEnabled) return;
    if (!getTauriInvoke()) return;
    const intervalMs = Math.max(30, relayPool.probeIntervalSec || 60) * 1000;
    const timer = window.setInterval(() => {
      if (relayPoolRef.current.pauseProbeWhenHidden && document.hidden) return;
      if (
        relayPoolRef.current.entryPoolIds.length === 0 &&
        relayPoolRef.current.exitPoolIds.length === 0
      ) {
        return;
      }
      void screenPoolRef.current(true);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [relayPool.backgroundProbeEnabled, relayPool.probeIntervalSec]);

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
    const deletedActive = activeChainId === chainId;
    setChains(nextChains);
    if (deletedActive) {
      setActiveChainId(nextChains[0]?.id || '');
    }
    if (nextChains.length === 0) {
      if (connected) {
        const invoke = getTauriInvoke();
        if (invoke) {
          void invoke('disconnect_core').catch(() => {});
        }
        setConnected(false);
        pushLog('info', 'core::singbox', '已删除最后一条代理链，已断开并恢复系统代理');
      }
    } else if (deletedActive && connected) {
      void reapplyIfConnected(
        { activeChain: nextChains[0], chains: nextChains },
        `已切换至「${nextChains[0].name}」`,
      );
    }
    notify('已删除代理链');
  };

  const handleImportSubscription = (sub: SubscriptionSource, newNodes: ProxyNode[]) => {
    const cleanNodes = newNodes.map((n) => ({ ...n, isDemo: false }));
    setSubscriptions((prev) => [{ ...sub, isDemo: false }, ...prev]);
    setNodes((prev) => [...cleanNodes, ...prev]);
    if (relayPool.autoIncludeSubs && cleanNodes.length > 0) {
      setRelayPool((prev) => ({
        ...prev,
        entryPoolIds: Array.from(
          new Set([...prev.entryPoolIds, ...cleanNodes.map((n) => n.id)]),
        ),
      }));
    }
    pushLog(
      'info',
      'sub::import',
      `导入订阅「${sub.name}」，新增 ${cleanNodes.length} 个节点`,
      sub.rawUserinfo ? `Userinfo: ${sub.rawUserinfo}` : '未携带 Subscription-Userinfo 响应头',
    );
    notify(`成功导入 ${cleanNodes.length} 个节点`);
  };

  const handleUpdateSubscription = (updated: SubscriptionSource) => {
    setSubscriptions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    pushLog(
      'info',
      'sub::update',
      `已更新订阅「${updated.name}」核对信息`,
      updated.rawUserinfo ? `Userinfo: ${updated.rawUserinfo}` : undefined,
    );
    notify(`已更新订阅信息：${updated.name}`);
  };

  const handleSyncSubscription = async (subId: string) => {
    const sub = subscriptions.find((s) => s.id === subId);
    if (!sub || syncingSubId) return;

    if (!sub.url || sub.url.startsWith('manual-import://') || !/^https?:\/\//i.test(sub.url)) {
      notify('该订阅为本地粘贴导入，没有远程 URL；请点「一键导入订阅」或「核对」更新');
      return;
    }

    setSyncingSubId(subId);
    try {
      const fetched = await fetchSubscriptionWithHeaders(sub.url, Boolean(sub.allowInsecure));
      const parsed = parseSubscriptionPayload(fetched.body, sub.id);

      if (parsed.nodes.length === 0) {
        const reason = parsed.errors[0] || '未能解析出有效节点';
        pushLog('error', 'sub::sync', `同步「${sub.name}」失败`, reason);
        notify(`同步失败：${reason}`);
        return;
      }

      const resolvedUserinfo = fetched.userinfo || parsed.extractedMeta?.userinfo || null;

      // Preserve existing node IDs and real probed latencies when matching nodes from this subscription
      const existingSubNodes = nodesRef.current.filter((n) => n.subscriptionId === sub.id);
      const otherNodes = nodesRef.current.filter((n) => n.subscriptionId !== sub.id);
      const usedExistingIds = new Set<string>();

      const reconciledSubNodes = parsed.nodes.map((incoming) => {
        const exactMatch = existingSubNodes.find(
          (old) =>
            !usedExistingIds.has(old.id) &&
            old.protocol === incoming.protocol &&
            old.server === incoming.server &&
            old.port === incoming.port &&
            old.name === incoming.name,
        );
        const looseMatch =
          exactMatch ||
          existingSubNodes.find(
            (old) =>
              !usedExistingIds.has(old.id) &&
              old.protocol === incoming.protocol &&
              old.server === incoming.server &&
              old.port === incoming.port,
          );
        if (looseMatch) {
          usedExistingIds.add(looseMatch.id);
          return {
            ...incoming,
            id: looseMatch.id,
            tag: looseMatch.tag,
            latencyMs: looseMatch.latencyMs,
            status: looseMatch.status,
            lossPercent: looseMatch.lossPercent,
            lastCheckedAt: looseMatch.lastCheckedAt,
            bandwidthUsedGb: looseMatch.bandwidthUsedGb,
            consecutiveFailures: looseMatch.consecutiveFailures,
            isDemo: false,
          };
        }
        return { ...incoming, isDemo: false };
      });

      const mergedNodes = [...reconciledSubNodes, ...otherNodes];
      const validNodeIds = new Set(mergedNodes.map((n) => n.id));
      setNodes(mergedNodes);
      setChains((prev) =>
        prev.map((c) => ({
          ...c,
          hops: c.hops
            .filter((h) => validNodeIds.has(h.nodeId))
            .map((h) => ({
              ...h,
              backupNodeIds: h.backupNodeIds.filter((bid) => validNodeIds.has(bid)),
              activeNodeId: validNodeIds.has(h.activeNodeId) ? h.activeNodeId : h.nodeId,
            })),
        })),
      );
      setRelayPool((prev) => {
        const pruned = pruneAndAutoPopulatePool(prev, mergedNodes);
        if (prev.autoIncludeSubs) {
          return {
            ...pruned,
            entryPoolIds: Array.from(
              new Set([...pruned.entryPoolIds, ...reconciledSubNodes.map((n) => n.id)]),
            ),
          };
        }
        return pruned;
      });
      setSubscriptions((prev) =>
        prev.map((s) => {
          if (s.id !== sub.id) return s;
          return {
            ...s,
            format: parsed.detectedFormat,
            nodeCount: reconciledSubNodes.length,
            autoUpdateHours:
              fetched.updateIntervalHours ||
              parsed.extractedMeta?.updateIntervalHours ||
              s.autoUpdateHours,
            lastSyncedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
            usedGb: resolvedUserinfo ? resolvedUserinfo.usedGb : s.quotaSource === 'manual' ? s.usedGb : null,
            totalGb: resolvedUserinfo ? resolvedUserinfo.totalGb : s.quotaSource === 'manual' ? s.totalGb : null,
            uploadGb: resolvedUserinfo ? resolvedUserinfo.uploadGb : s.quotaSource === 'manual' ? s.uploadGb : null,
            downloadGb: resolvedUserinfo ? resolvedUserinfo.downloadGb : s.quotaSource === 'manual' ? s.downloadGb : null,
            expiresAt: resolvedUserinfo?.expiresAt || (s.quotaSource === 'manual' ? s.expiresAt : undefined),
            rawUserinfo: resolvedUserinfo?.rawHeader || (s.quotaSource === 'manual' ? s.rawUserinfo : undefined),
            quotaSource: resolvedUserinfo ? 'header' : s.quotaSource === 'manual' ? 'manual' : 'unknown',
          };
        }),
      );

      const quotaMsg = resolvedUserinfo
        ? `，已同步真实流量信息`
        : `，响应头未提供 Subscription-Userinfo`;
      pushLog(
        'info',
        'sub::sync',
        `同步「${sub.name}」成功：${reconciledSubNodes.length} 个节点${quotaMsg}`,
        resolvedUserinfo?.rawHeader,
      );
      notify(`同步成功：${reconciledSubNodes.length} 个节点${quotaMsg}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      pushLog('error', 'sub::sync', `同步「${sub.name}」失败`, msg);
      notify(
        getTauriInvoke()
          ? `同步失败：${msg}`
          : `浏览器跨域无法直接同步，请在桌面端同步或重新粘贴 curl -i 原文`,
      );
    } finally {
      setSyncingSubId(null);
    }
  };

  const handleDeleteSubscription = (subId: string) => {
    setSubscriptions((prev) => prev.filter((s) => s.id !== subId));
    notify('已移除订阅源');
  };

  const handleExportBackup = () => {
    const payload = JSON.stringify(
      { nodes, chains, activeChainId, subscriptions, rules, settings, relayPool },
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
      if (parsed.relayPool && typeof parsed.relayPool === 'object') {
        setRelayPool((prev) =>
          pruneAndAutoPopulatePool(
            {
              ...prev,
              ...parsed.relayPool,
              entryPoolIds: Array.isArray(parsed.relayPool?.entryPoolIds)
                ? Array.from(new Set([...prev.entryPoolIds, ...parsed.relayPool.entryPoolIds]))
                : prev.entryPoolIds,
              exitPoolIds: Array.isArray(parsed.relayPool?.exitPoolIds)
                ? Array.from(new Set([...prev.exitPoolIds, ...parsed.relayPool.exitPoolIds]))
                : prev.exitPoolIds,
            },
            mergedNodes,
          ),
        );
      }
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
        poolCount={
          new Set([...relayPool.entryPoolIds, ...relayPool.exitPoolIds]).size
        }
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
            disabled={connecting}
            onClick={() => void handleToggleConnection()}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium transition-all whitespace-nowrap shrink-0 disabled:opacity-65 ${
              connected
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : 'bg-slate-900 hover:bg-slate-800 text-white dark:bg-blue-600 dark:hover:bg-blue-500'
            }`}
          >
            <Power className={`w-3.5 h-3.5 ${connecting ? 'animate-pulse' : ''}`} />
            <span>{connecting ? '处理中...' : connected ? '断开连接' : '连接'}</span>
          </button>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1320px] w-full mx-auto">
          {section === 'overview' && (
            <OverviewPage
              chains={chains}
              activeChain={activeChain}
              onSelectChain={(id) => {
                setActiveChainId(id);
                setActiveChainTestResult(null);
                setActiveChainSpeedResult(null);
              }}
              nodes={nodes}
              relayPool={relayPool}
              settings={settings}
              connected={connected}
              testingChain={testingActiveChain}
              speedTestingChain={speedTestingChain}
              chainTestResult={activeChainTestResult}
              chainSpeedResult={activeChainSpeedResult}
              onTestActiveChain={() => void handleTestActiveChain()}
              onSpeedTestActiveChain={() => void handleSpeedTestActiveChain()}
              onManualSwitchHopBackup={handleManualSwitchHopBackup}
              onNavigateConfig={() => setSection('config')}
              onNavigateBuilder={() => setSection('chains')}
              onNavigatePool={() => setSection('pool')}
              onNavigateNodes={() => setSection('nodes')}
              onNavigateGuide={() => setSection('guide')}
            />
          )}

          {section === 'nodes' && (
            <NodesPage
              nodes={nodes}
              subscriptions={subscriptions}
              probeUrl={settings.probeUrl}
              onChangeProbeUrl={(url) =>
                setSettings((prev) => ({ ...prev, probeUrl: url }))
              }
              probingAll={probingAll}
              probingTcpAll={probingTcpAll}
              speedTestingNodeId={speedTestingNodeId}
              syncingSubId={syncingSubId}
              onProbeAll={handleProbeAll}
              onProbeTcpAll={() => void handleProbeTcpAll()}
              onRetryFailed={() => void handleRetryFailed()}
              onProbeNode={handleProbeNode}
              onSpeedTestNode={(nodeId) => void handleSpeedTestNode(nodeId)}
              onToggleFault={handleToggleFault}
              onImportSubscription={handleImportSubscription}
              onUpdateSubscription={handleUpdateSubscription}
              onSyncSubscription={(subId) => void handleSyncSubscription(subId)}
              onDeleteSubscription={handleDeleteSubscription}
              onExportBackup={handleExportBackup}
              onImportBackup={handleImportBackup}
              onAddNode={(node) => {
                const realNode: ProxyNode = { ...node, isDemo: false };
                setNodes((prev) => [realNode, ...prev]);
                if (relayPool.autoIncludeCustom && !realNode.subscriptionId) {
                  setRelayPool((prev) => ({
                    ...prev,
                    exitPoolIds: Array.from(new Set([...prev.exitPoolIds, realNode.id])),
                  }));
                }
                pushLog(
                  'info',
                  'nodes::add',
                  `已添加节点「${realNode.name}」`,
                  `${realNode.server}:${realNode.port}`,
                );
                notify(`已保存到本机：${realNode.name}`);
              }}
              onUpdateNode={(node) => {
                const realNode: ProxyNode = { ...node, isDemo: false };
                setNodes((prev) => prev.map((n) => (n.id === realNode.id ? realNode : n)));
                pushLog(
                  'info',
                  'nodes::edit',
                  `已更新节点「${realNode.name}」`,
                  `${realNode.server}:${realNode.port}`,
                );
                notify(`已更新：${realNode.name}`);
              }}
              onDeleteNode={(nodeId) => {
                setNodes((prev) => prev.filter((n) => n.id !== nodeId));
                setRelayPool((prev) => ({
                  ...prev,
                  entryPoolIds: prev.entryPoolIds.filter((id) => id !== nodeId),
                  exitPoolIds: prev.exitPoolIds.filter((id) => id !== nodeId),
                }));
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

          {section === 'pool' && (
            <RelayPoolPage
              nodes={nodes}
              subscriptions={subscriptions}
              pool={relayPool}
              screening={screeningPool}
              onUpdatePool={(next) => {
                setRelayPool(next);
                if (connected && activeChain?.useRelayPool) {
                  const nextSig = resolveRelayPool(next, nodes).signature;
                  if (nextSig !== lastAppliedPoolSigRef.current) {
                    void reapplyIfConnected({ relayPool: next }, '跳板池已更新');
                  }
                }
              }}
              onScreenPool={() => void handleScreenPool(false)}
              onNavigateChains={() => setSection('chains')}
            />
          )}

          {section === 'chains' && (
            <ChainBuilderPage
              chains={chains}
              activeChainId={activeChain?.id || ''}
              relayPool={relayPool}
              onNavigatePool={() => setSection('pool')}
              onSelectChain={(id) => {
                setActiveChainId(id);
                const nextChain = chains.find((c) => c.id === id) || null;
                if (connected && nextChain) {
                  void reapplyIfConnected({ activeChain: nextChain }, `已切换到「${nextChain.name}」`);
                } else {
                  notify('已切换主活动代理链');
                }
              }}
              nodes={nodes}
              rules={rules}
              routingMode={settings.routingMode || 'selected'}
              onChangeRoutingMode={(mode) => {
                const nextSettings: ClientSettings = { ...settings, routingMode: mode };
                const modeLabel =
                  mode === 'selected' ? '仅指定站点代理' : mode === 'bypass-cn' ? '绕过国内' : '全局代理';
                setSettings(nextSettings);
                pushLog('info', 'route::mode', `已切换分流模式为「${modeLabel}」`);
                if (connected) {
                  void reapplyIfConnected({ settings: nextSettings }, `已切换为${modeLabel}`);
                } else {
                  notify(`已切换为${modeLabel}`);
                }
              }}
              onUpdateChain={(updated) => {
                const prev = chains.find((c) => c.id === updated.id);
                handleUpdateChain(updated);
                if (
                  connected &&
                  updated.id === activeChainId &&
                  prev?.useRelayPool !== updated.useRelayPool
                ) {
                  const nextChains = chains.map((c) => (c.id === updated.id ? updated : c));
                  void reapplyIfConnected(
                    { activeChain: updated, chains: nextChains },
                    updated.useRelayPool ? '已启用跳板池' : '已切回手动链路',
                  );
                }
              }}
              onCreateChain={handleCreateChain}
              onDuplicateChain={handleDuplicateChain}
              onDeleteChain={handleDeleteChain}
              onToggleFault={handleToggleFault}
              onAddRule={(rule) => {
                const nextRules = [
                  { ...rule, id: `rule-${crypto.randomUUID().slice(0, 6)}` },
                  ...rules,
                ];
                setRules(nextRules);
                if (connected) {
                  void reapplyIfConnected({ rules: nextRules }, '已添加分流规则');
                } else {
                  notify('已添加分流规则');
                }
              }}
              onToggleRule={(ruleId) => {
                const nextRules = rules.map((r) =>
                  r.id === ruleId ? { ...r, enabled: !r.enabled } : r,
                );
                setRules(nextRules);
                if (connected) {
                  void reapplyIfConnected({ rules: nextRules }, '已更新分流规则');
                }
              }}
              onDeleteRule={(ruleId) => {
                const nextRules = rules.filter((r) => r.id !== ruleId);
                setRules(nextRules);
                if (connected) {
                  void reapplyIfConnected({ rules: nextRules }, '已删除分流规则');
                }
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
              relayPool={relayPool}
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
