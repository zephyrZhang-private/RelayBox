import { useMemo, useRef, useState } from 'react';
import {
  Activity,
  Download,
  Gauge,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import {
  EncryptionLayer,
  ProtocolType,
  ProxyNode,
  SubscriptionSource,
  TransportType,
} from '../types/proxy';
import {
  ENCRYPTION_LABELS,
  PROTOCOL_LABELS,
  formatBytesGb,
  formatLatency,
  latencyTone,
  nowTimeStr,
} from '../utils/format';
import {
  SAMPLE_SUBSCRIPTION_PRESETS,
  parseSubscriptionPayload,
  parseSubscriptionUserinfo,
} from '../utils/parser';
import { fetchSubscriptionWithHeaders } from '../utils/subscriptionFetch';
import { isUnprobedNode } from '../utils/demoDetect';
import { HelpTip } from './HelpTip';

interface NodesPageProps {
  nodes: ProxyNode[];
  subscriptions: SubscriptionSource[];
  probeUrl: string;
  onChangeProbeUrl: (url: string) => void;
  probingAll: boolean;
  probingTcpAll: boolean;
  speedTestingNodeId: string | null;
  syncingSubId: string | null;
  onProbeAll: () => void;
  onProbeTcpAll: () => void;
  onRetryFailed: () => void;
  onProbeNode: (nodeId: string) => void;
  onSpeedTestNode: (nodeId: string) => void;
  onToggleFault: (nodeId: string) => void;
  onImportSubscription: (sub: SubscriptionSource, newNodes: ProxyNode[]) => void;
  onUpdateSubscription: (sub: SubscriptionSource) => void;
  onSyncSubscription: (subId: string) => void;
  onDeleteSubscription: (subId: string) => void;
  onExportBackup: () => void;
  onImportBackup: (rawJson: string) => void;
  onAddNode: (node: ProxyNode) => void;
  onUpdateNode: (node: ProxyNode) => void;
  onDeleteNode: (nodeId: string) => void;
}

export function NodesPage({
  nodes,
  subscriptions,
  probeUrl,
  onChangeProbeUrl,
  probingAll,
  probingTcpAll,
  speedTestingNodeId,
  syncingSubId,
  onProbeAll,
  onProbeTcpAll,
  onRetryFailed,
  onProbeNode,
  onSpeedTestNode,
  onToggleFault,
  onImportSubscription,
  onUpdateSubscription,
  onSyncSubscription,
  onDeleteSubscription,
  onExportBackup,
  onImportBackup,
  onAddNode,
  onUpdateNode,
  onDeleteNode,
}: NodesPageProps) {
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'custom' | 'subscription'>('all');
  const [protocolFilter, setProtocolFilter] = useState<'all' | ProtocolType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'online' | 'degraded' | 'offline'>('all');
  const [sortBy, setSortBy] = useState<'latency' | 'name'>('name');
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  // Import Subscription modal state
  const [importOpen, setImportOpen] = useState(false);
  const [subName, setSubName] = useState('');
  const [subUrl, setSubUrl] = useState('');
  const [subPayload, setSubPayload] = useState('');
  const [subUserinfoInput, setSubUserinfoInput] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [allowInsecure, setAllowInsecure] = useState(false);
  const [curlHint, setCurlHint] = useState<string | null>(null);

  // Inspect / Edit Subscription modal state
  const [editingSubId, setEditingSubId] = useState<string | null>(null);
  const [editSubName, setEditSubName] = useState('');
  const [editSubUrl, setEditSubUrl] = useState('');
  const [editSubUserinfo, setEditSubUserinfo] = useState('');
  const [editSubAllowInsecure, setEditSubAllowInsecure] = useState(false);
  const [editSubError, setEditSubError] = useState<string | null>(null);

  // Add / Edit manual node modal state
  const [addNodeOpen, setAddNodeOpen] = useState(false);
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [manualName, setManualName] = useState('');
  const [manualServer, setManualServer] = useState('');
  const [manualPort, setManualPort] = useState('443');
  const [manualProtocol, setManualProtocol] = useState<ProtocolType>('vless');
  const [manualEncryption, setManualEncryption] = useState<EncryptionLayer>('reality');
  const [manualTransport, setManualTransport] = useState<TransportType>('tcp');
  const [manualKey, setManualKey] = useState('');
  const [manualPassword, setManualPassword] = useState('');
  const [manualMethod, setManualMethod] = useState('2022-blake3-aes-256-gcm');
  const [manualSni, setManualSni] = useState('');
  const [manualPublicKey, setManualPublicKey] = useState('');
  const [manualShortId, setManualShortId] = useState('');
  const [manualFingerprint, setManualFingerprint] = useState<'chrome' | 'firefox' | 'safari' | 'random'>('chrome');
  const [manualFlow, setManualFlow] = useState('');
  const [manualWsPath, setManualWsPath] = useState('');
  const [manualWsHost, setManualWsHost] = useState('');
  const [manualGrpcService, setManualGrpcService] = useState('');
  const [manualAllowInsecure, setManualAllowInsecure] = useState(false);
  const [manualRegion, setManualRegion] = useState('香港');

  const customNodesCount = useMemo(
    () => nodes.filter((n) => !n.subscriptionId).length,
    [nodes],
  );
  const subNodesCount = nodes.length - customNodesCount;
  const failedNodesCount = useMemo(
    () => nodes.filter((n) => n.status === 'offline' && !n.simulatedFault).length,
    [nodes],
  );
  const subNameMap = useMemo(
    () => new Map(subscriptions.map((s) => [s.id, s.name])),
    [subscriptions],
  );

  const filteredNodes = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = nodes.filter((n) => {
      if (sourceFilter === 'custom' && n.subscriptionId) return false;
      if (sourceFilter === 'subscription' && !n.subscriptionId) return false;
      if (protocolFilter !== 'all' && n.protocol !== protocolFilter) return false;
      if (statusFilter !== 'all' && n.status !== statusFilter) return false;
      if (
        q &&
        !n.name.toLowerCase().includes(q) &&
        !n.server.toLowerCase().includes(q) &&
        !n.region.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name, 'zh-CN');
      const la = a.latencyMs ?? 99999;
      const lb = b.latencyMs ?? 99999;
      return la - lb;
    });
  }, [nodes, search, sourceFilter, protocolFilter, statusFilter, sortBy]);

  const handleBackupFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportBackup(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setImportError(null);
    setCurlHint(null);

    let targetUrl = subUrl.trim();
    let payloadToParse = subPayload.trim();

    // If user pasted a single http(s) URL into the payload textarea, fetch it as a URL
    if (!targetUrl && /^https?:\/\/\S+$/i.test(payloadToParse)) {
      targetUrl = payloadToParse;
      setSubUrl(targetUrl);
      setSubPayload('');
      payloadToParse = '';
    }

    let fetchedMeta: {
      userinfo: ReturnType<typeof parseSubscriptionUserinfo>;
      profileTitle?: string;
      updateIntervalHours?: number;
    } | null = null;

    if (!payloadToParse && targetUrl) {
      setFetchingUrl(true);
      const isTauri = Boolean(
        (
          window as unknown as {
            __TAURI_INTERNALS__?: { invoke?: unknown };
          }
        ).__TAURI_INTERNALS__?.invoke,
      );

      try {
        const fetched = await fetchSubscriptionWithHeaders(targetUrl, allowInsecure);
        payloadToParse = fetched.body;
        fetchedMeta = {
          userinfo: fetched.userinfo,
          profileTitle: fetched.profileTitle,
          updateIntervalHours: fetched.updateIntervalHours,
        };
      } catch (err) {
        setFetchingUrl(false);
        const msg = err instanceof Error ? err.message : String(err);
        if (isTauri) {
          setImportError(
            `${msg}。如果该链接为纯 IP 或自签名 HTTPS 证书，请勾选下方「允许跳过 HTTPS 证书校验」后重试。`,
          );
        } else {
          const isIpHttps = /^https:\/\/\d{1,3}(\.\d{1,3}){3}/.test(targetUrl);
          setImportError(
            isIpHttps
              ? '浏览器无法直接拉取纯 IP HTTPS 链接（跨域 CORS 或自签名证书被拦截）。桌面版已内置原生拉取并保留响应头；网页版请用终端拉取（含 -i 响应头）后直接粘贴全部输出：'
              : '浏览器受跨域 (CORS) 限制无法直接拉取。桌面版已内置原生拉取并保留响应头；网页版请用终端拉取（含 -i 响应头）后直接粘贴全部输出：',
          );
          setCurlHint(`curl -i -k -L -A "sing-box/1.11.15" "${targetUrl}"`);
        }
        return;
      } finally {
        setFetchingUrl(false);
      }
    }

    const subId = `sub-${crypto.randomUUID().slice(0, 6)}`;
    const parsed = parseSubscriptionPayload(payloadToParse, subId);

    if (parsed.nodes.length === 0) {
      setImportError(parsed.errors[0] || '未能解析出有效节点，请检查链接格式');
      return;
    }

    const manualUserinfo = subUserinfoInput.trim()
      ? parseSubscriptionUserinfo(subUserinfoInput)
      : null;
    if (subUserinfoInput.trim() && !manualUserinfo) {
      setImportError(
        'Subscription-Userinfo 格式无法识别，请使用类似：upload=0; download=0; total=107374182400; expire=1767225600',
      );
      return;
    }

    const resolvedUserinfo =
      manualUserinfo || fetchedMeta?.userinfo || parsed.extractedMeta?.userinfo || null;
    const quotaSource: SubscriptionSource['quotaSource'] = manualUserinfo
      ? 'manual'
      : resolvedUserinfo
        ? 'header'
        : 'unknown';

    const autoTitle = fetchedMeta?.profileTitle || parsed.extractedMeta?.profileTitle;

    const newSub: SubscriptionSource = {
      id: subId,
      name: subName.trim() || autoTitle || `导入订阅 (${parsed.detectedFormat})`,
      url: targetUrl || 'manual-import://local-payload',
      format: parsed.detectedFormat,
      nodeCount: parsed.nodes.length,
      autoUpdateHours:
        fetchedMeta?.updateIntervalHours ||
        parsed.extractedMeta?.updateIntervalHours ||
        12,
      lastSyncedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      usedGb: resolvedUserinfo ? resolvedUserinfo.usedGb : null,
      totalGb: resolvedUserinfo ? resolvedUserinfo.totalGb : null,
      uploadGb: resolvedUserinfo ? resolvedUserinfo.uploadGb : null,
      downloadGb: resolvedUserinfo ? resolvedUserinfo.downloadGb : null,
      expiresAt: resolvedUserinfo?.expiresAt,
      rawUserinfo: resolvedUserinfo?.rawHeader,
      quotaSource,
      allowInsecure: allowInsecure || undefined,
    };

    onImportSubscription(newSub, parsed.nodes);
    setImportOpen(false);
    setSubName('');
    setSubUrl('');
    setSubPayload('');
    setSubUserinfoInput('');
    setImportError(null);
    setCurlHint(null);
  };

  const openEditSubModal = (sub: SubscriptionSource) => {
    setEditingSubId(sub.id);
    setEditSubName(sub.name);
    setEditSubUrl(sub.url.startsWith('manual-import://') ? '' : sub.url);
    setEditSubUserinfo(sub.rawUserinfo || '');
    setEditSubAllowInsecure(Boolean(sub.allowInsecure));
    setEditSubError(null);
  };

  const handleEditSubSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSubId) return;
    const existing = subscriptions.find((s) => s.id === editingSubId);
    if (!existing) return;

    const raw = editSubUserinfo.trim();
    const parsedUi = raw ? parseSubscriptionUserinfo(raw) : null;
    if (raw && !parsedUi) {
      setEditSubError(
        '格式无法识别，请输入类似：upload=1024; download=2048; total=107374182400; expire=1767225600',
      );
      return;
    }

    onUpdateSubscription({
      ...existing,
      name: editSubName.trim() || existing.name,
      url: editSubUrl.trim() || 'manual-import://local-payload',
      allowInsecure: editSubAllowInsecure || undefined,
      usedGb: parsedUi ? parsedUi.usedGb : null,
      totalGb: parsedUi ? parsedUi.totalGb : null,
      uploadGb: parsedUi ? parsedUi.uploadGb : null,
      downloadGb: parsedUi ? parsedUi.downloadGb : null,
      expiresAt: parsedUi?.expiresAt,
      rawUserinfo: parsedUi?.rawHeader,
      quotaSource: parsedUi ? 'manual' : 'unknown',
    });
    setEditingSubId(null);
    setEditSubError(null);
  };

  const resetManualForm = () => {
    setEditingNodeId(null);
    setManualName('');
    setManualServer('');
    setManualPort('443');
    setManualProtocol('vless');
    setManualEncryption('reality');
    setManualTransport('tcp');
    setManualKey('');
    setManualPassword('');
    setManualMethod('2022-blake3-aes-256-gcm');
    setManualSni('');
    setManualPublicKey('');
    setManualShortId('');
    setManualFingerprint('chrome');
    setManualFlow('');
    setManualWsPath('');
    setManualWsHost('');
    setManualGrpcService('');
    setManualAllowInsecure(false);
    setManualRegion('香港');
  };

  const openAddNodeModal = () => {
    resetManualForm();
    setAddNodeOpen(true);
  };

  const openEditNodeModal = (node: ProxyNode) => {
    setEditingNodeId(node.id);
    setManualName(node.name);
    setManualRegion(node.region || '国际');
    setManualServer(node.server);
    setManualPort(String(node.port));
    setManualProtocol(node.protocol);
    setManualEncryption(node.encryption);
    setManualTransport(node.transport);
    setManualKey(node.uuidOrKey || '');
    setManualPassword(node.password || '');
    setManualMethod(node.method || '2022-blake3-aes-256-gcm');
    setManualSni(node.sni || '');
    setManualPublicKey(node.publicKey || '');
    setManualShortId(node.shortId || '');
    setManualFingerprint(node.fingerprint || 'chrome');
    setManualFlow(node.flow || '');
    setManualWsPath(node.wsPath || '');
    setManualWsHost(node.wsHost || '');
    setManualGrpcService(node.grpcServiceName || '');
    setManualAllowInsecure(Boolean(node.allowInsecure));
    setAddNodeOpen(true);
  };

  const handleProtocolChange = (nextProto: ProtocolType) => {
    setManualProtocol(nextProto);
    if (nextProto === 'vless') {
      setManualEncryption('reality');
      setManualTransport('tcp');
    } else if (nextProto === 'trojan' || nextProto === 'vmess') {
      setManualEncryption('tls13');
      setManualTransport('tcp');
    } else if (nextProto === 'hysteria2' || nextProto === 'tuic') {
      setManualEncryption('tls13');
      setManualTransport('quic');
    } else if (nextProto === 'shadowsocks') {
      setManualEncryption('ss2022_aes_256');
      setManualTransport('tcp');
    } else if (nextProto === 'wireguard') {
      setManualEncryption('wireguard_noise');
      setManualTransport('udp');
    } else {
      setManualEncryption('none');
      setManualTransport('tcp');
    }
  };

  const handleManualNodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualName.trim() || !manualServer.trim()) return;
    const port = Number(manualPort) || 443;
    const existing = editingNodeId ? nodes.find((n) => n.id === editingNodeId) : undefined;
    const isVision = manualFlow.trim().toLowerCase().includes('vision');
    const usesTls =
      manualEncryption === 'reality' ||
      manualEncryption === 'tls13' ||
      manualEncryption === 'shadowtls_v3' ||
      manualProtocol === 'hysteria2' ||
      manualProtocol === 'tuic';

    const payload: ProxyNode = {
      ...(existing || {}),
      id: existing?.id || `node-${crypto.randomUUID().slice(0, 8)}`,
      tag:
        existing?.tag ||
        `${manualProtocol}-${manualServer.replace(/[^a-zA-Z0-9]/g, '-').slice(0, 10)}-${port}`.toLowerCase(),
      name: manualName.trim(),
      region: manualRegion.trim() || '国际',
      countryCode: existing?.countryCode || 'GL',
      protocol: manualProtocol,
      server: manualServer.trim(),
      port,
      transport: manualTransport,
      encryption: manualEncryption,
      uuidOrKey:
        manualProtocol === 'socks' || manualProtocol === 'http'
          ? manualKey.trim()
          : manualKey.trim() || crypto.randomUUID(),
      method: manualProtocol === 'shadowsocks' ? manualMethod : undefined,
      password: manualProtocol === 'tuic' ? manualPassword.trim() : undefined,
      sni: usesTls && manualSni.trim() ? manualSni.trim() : undefined,
      publicKey:
        (manualEncryption === 'reality' || manualProtocol === 'wireguard') &&
        manualPublicKey.trim()
          ? manualPublicKey.trim()
          : undefined,
      shortId:
        manualEncryption === 'reality' && manualShortId.trim()
          ? manualShortId.trim()
          : undefined,
      fingerprint: usesTls ? manualFingerprint : undefined,
      flow: manualProtocol === 'vless' && manualFlow.trim() ? manualFlow.trim() : undefined,
      wsPath:
        (manualTransport === 'ws' || manualTransport === 'h2') && manualWsPath.trim()
          ? manualWsPath.trim()
          : undefined,
      wsHost:
        (manualTransport === 'ws' || manualTransport === 'h2') && manualWsHost.trim()
          ? manualWsHost.trim()
          : undefined,
      grpcServiceName:
        manualTransport === 'grpc' && manualGrpcService.trim()
          ? manualGrpcService.trim()
          : undefined,
      allowInsecure: usesTls && manualEncryption !== 'reality' ? manualAllowInsecure : false,
      muxEnabled: isVision ? false : existing ? existing.muxEnabled : false,
      udpSupported: manualProtocol !== 'http',
      latencyMs: existing ? existing.latencyMs : null,
      jitterMs: existing ? existing.jitterMs : 0,
      lossPercent: existing ? existing.lossPercent : 0,
      status: existing ? existing.status : 'online',
      lastCheckedAt: existing ? existing.lastCheckedAt : nowTimeStr(),
      bandwidthUsedGb: existing ? existing.bandwidthUsedGb : 0,
      keepAliveMs: existing ? existing.keepAliveMs : 3200,
      consecutiveFailures: existing ? existing.consecutiveFailures : 0,
      isDemo: false,
    };

    if (existing) {
      onUpdateNode(payload);
    } else {
      onAddNode(payload);
    }
    setAddNodeOpen(false);
    resetManualForm();
  };

  return (
    <div className="space-y-6">
      {/* Subscription Sources */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              订阅源管理
            </h2>
            <HelpTip
              align="left"
              text="支持解析 VLESS、VMess、Trojan、SS-2022、Hysteria2、TUIC、Base64、Clash YAML 与 sing-box JSON。"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={backupInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleBackupFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => backupInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.06] whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>导入备份</span>
            </button>
            <button
              type="button"
              onClick={onExportBackup}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.06] whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>导出备份</span>
            </button>
            <button
              type="button"
              onClick={openAddNodeModal}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>手动添加节点</span>
            </button>
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>一键导入订阅</span>
            </button>
          </div>
        </div>

        {subscriptions.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {subscriptions.map((sub) => {
            const hasQuota = sub.totalGb !== null && sub.totalGb > 0 && sub.usedGb !== null;
            const hasUsageOnly = !hasQuota && sub.usedGb !== null;
            const pct = hasQuota ? Math.min(100, (sub.usedGb! / sub.totalGb!) * 100) : 0;
            const isSyncing = syncingSubId === sub.id;
            const liveSubNodeCount = nodes.filter((n) => n.subscriptionId === sub.id).length;
            return (
              <div
                key={sub.id}
                className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {sub.name}
                      </div>
                      <div className="mt-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {sub.format} · {liveSubNodeCount} 节点 · 上次 {sub.lastSyncedAt}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditSubModal(sub)}
                        title="核对 / 编辑订阅信息"
                        className="p-1.5 rounded text-slate-500 hover:text-blue-600 dark:hover:text-blue-400"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={isSyncing}
                        onClick={() => onSyncSubscription(sub.id)}
                        title="同步订阅与流量信息"
                        className="p-1.5 rounded text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSubscription(sub.id)}
                        title="删除订阅"
                        className="p-1.5 rounded text-slate-400 hover:text-red-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {hasQuota ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-700 dark:text-slate-200">
                      <span>
                        已用 {formatBytesGb(sub.usedGb!)} / {formatBytesGb(sub.totalGb!)}
                      </span>
                      <span>{pct.toFixed(pct < 1 && pct > 0 ? 1 : 0)}%</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          pct > 85 ? 'bg-amber-500' : 'bg-blue-500'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[10.5px] font-mono text-slate-500 dark:text-slate-400">
                      <span>
                        ↑ {formatBytesGb(sub.uploadGb ?? 0)} · ↓ {formatBytesGb(sub.downloadGb ?? 0)}
                      </span>
                      <span>
                        {sub.expiresAt ? `到期 ${sub.expiresAt}` : '未返回到期时间'}
                        {sub.quotaSource === 'manual' ? ' · 手动核对' : ''}
                      </span>
                    </div>
                  </div>
                ) : hasUsageOnly ? (
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 space-y-0.5">
                    <div>已用 {formatBytesGb(sub.usedGb!)}（未返回套餐总额）</div>
                    <div>
                      ↑ {formatBytesGb(sub.uploadGb ?? 0)} · ↓ {formatBytesGb(sub.downloadGb ?? 0)}
                      {sub.expiresAt ? ` · 到期 ${sub.expiresAt}` : ''}
                    </div>
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <span>未获取到流量信息</span>
                    <HelpTip text="未读取到 Subscription-Userinfo 响应头。可点击右上角编辑手动核对，或在桌面端点击刷新同步。" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
        )}
      </section>

      {/* Node Inventory Table */}
      <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-white/[0.05]">
            {(
              [
                { id: 'all', label: `全部节点 (${nodes.length})` },
                { id: 'custom', label: `手动添加 (${customNodesCount})` },
                { id: 'subscription', label: `订阅导入 (${subNodesCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSourceFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  sourceFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-[#171E2C] dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
            <div className="relative flex-1 max-w-xs">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索节点名、地区或地址"
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
              />
            </div>

            <select
              value={protocolFilter}
              onChange={(e) => setProtocolFilter(e.target.value as 'all' | ProtocolType)}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-700 dark:text-slate-200"
            >
              <option value="all">全部协议</option>
              {(Object.keys(PROTOCOL_LABELS) as ProtocolType[]).map((p) => (
                <option key={p} value={p}>
                  {PROTOCOL_LABELS[p]}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | 'online' | 'degraded' | 'offline')
              }
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-700 dark:text-slate-200"
            >
              <option value="all">全部状态</option>
              <option value="online">已保存 / 在线</option>
              <option value="degraded">高抖动</option>
              <option value="offline">离线</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'latency' | 'name')}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-700 dark:text-slate-200"
            >
              <option value="name">按名称排序</option>
              <option value="latency">按延迟排序</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              value={probeUrl}
              onChange={(e) => onChangeProbeUrl(e.target.value)}
              title="选择延迟探测地址"
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-700 dark:text-slate-200"
            >
              <option value="http://cp.cloudflare.com/generate_204">Cloudflare HTTP（快）</option>
              <option value="https://cp.cloudflare.com/generate_204">Cloudflare HTTPS</option>
              <option value="http://www.gstatic.com/generate_204">Gstatic HTTP</option>
              <option value="https://www.google.com/generate_204">Google HTTPS</option>
            </select>

            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={onProbeTcpAll}
                disabled={probingTcpAll || probingAll}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
              >
                <Activity className={`w-3.5 h-3.5 ${probingTcpAll ? 'animate-pulse' : ''}`} />
                <span>{probingTcpAll ? 'TCP 测试中...' : 'TCP 诊断'}</span>
              </button>
              <HelpTip
                align="right"
                side="bottom"
                text="仅测试服务器端口 TCP 握手，用来快速区分「服务器挂了」和「协议/UDP/TLS 异常」。结果会标为 TCP 前缀，不冒充真实协议延迟。"
              />
            </div>

            {failedNodesCount > 0 && (
              <button
                type="button"
                onClick={onRetryFailed}
                disabled={probingAll || probingTcpAll}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-amber-500/35 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 disabled:opacity-60 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${probingAll ? 'animate-spin' : ''}`} />
                <span>重试失败 ({failedNodesCount})</span>
              </button>
            )}

            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={onProbeAll}
                disabled={probingAll || probingTcpAll}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-60 whitespace-nowrap"
              >
                <Activity className={`w-3.5 h-3.5 ${probingAll ? 'animate-pulse' : ''}`} />
                <span>{probingAll ? '延迟测试中...' : '批量延迟测试'}</span>
              </button>
              <HelpTip
                align="right"
                side="bottom"
                text="通过独立临时 sing-box 内核按各节点真实协议（含 Hysteria2 / TUIC / WireGuard 等 UDP 协议）并发测试延迟，不会中断当前连接。"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[620px]">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-4">节点名称</th>
                <th className="py-2.5 pr-4">协议与地址</th>
                <th className="py-2.5 pr-4 text-right">状态 / 延迟</th>
                <th className="py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
              {filteredNodes.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-12 text-center text-slate-500 dark:text-slate-400 space-y-2">
                    <div>{nodes.length === 0 ? '暂无节点，点击右上角「手动添加节点」或「一键导入订阅」。' : '未找到匹配的节点，请调整筛选条件。'}</div>
                  </td>
                </tr>
              ) : (
                filteredNodes.map((node) => {
                  const unprobed = isUnprobedNode(node);
                  const tone = latencyTone(node.latencyMs);
                  return (
                    <tr
                      key={node.id}
                      className="h-12 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-2.5 pr-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {node.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap flex items-center gap-1.5">
                          <span
                            className={
                              node.subscriptionId
                                ? 'text-slate-500 dark:text-slate-400'
                                : 'text-blue-600 dark:text-blue-400 font-medium'
                            }
                          >
                            {node.subscriptionId
                              ? `订阅 · ${subNameMap.get(node.subscriptionId) || '外部'}`
                              : '手动添加'}
                          </span>
                          <span>·</span>
                          <span>
                            {node.region} · {ENCRYPTION_LABELS[node.encryption]}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 pr-4 whitespace-nowrap">
                        <div className="font-mono text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                          <span>{PROTOCOL_LABELS[node.protocol]}</span>
                          {node.transport !== 'tcp' && node.transport !== 'quic' && (
                            <span className="text-[10px] text-slate-500 dark:text-slate-400">
                              {node.transport}
                            </span>
                          )}
                          {node.encryption === 'reality' && (
                            <span
                              className={`text-[10px] ${
                                node.publicKey
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {node.publicKey ? 'pbk✓' : '缺pbk'}
                              {node.shortId ? ' sid✓' : ''}
                              {node.flow ? ` ${node.flow.replace('xtls-rprx-', '')}` : ''}
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {node.server}:{node.port}
                          {node.sni && node.sni !== node.server ? ` · ${node.sni}` : ''}
                        </div>
                      </td>
                      <td
                        className={`py-2.5 pr-4 text-right font-mono tabular-nums whitespace-nowrap ${
                          node.status === 'probing'
                            ? 'text-blue-600 dark:text-blue-400'
                            : unprobed
                              ? 'text-slate-500 dark:text-slate-400'
                              : tone === 'good'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : tone === 'warn'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        <div className="inline-flex flex-col items-end gap-0.5">
                          <span className="inline-flex items-center justify-end gap-1.5">
                            <span>
                              {node.status === 'probing'
                                ? '测试中...'
                                : unprobed
                                  ? '待实测'
                                  : node.simulatedFault
                                    ? '已标记故障'
                                    : `${node.lastProbeKind === 'tcp' ? 'TCP ' : ''}${formatLatency(node.latencyMs)}`}
                            </span>
                            {node.status === 'offline' &&
                              !node.simulatedFault &&
                              node.lastError && (
                                <HelpTip
                                  variant="warn"
                                  align="right"
                                  text={`失败原因：${node.lastError}`}
                                />
                              )}
                          </span>
                          {speedTestingNodeId === node.id ? (
                            <span className="text-[10.5px] text-blue-600 dark:text-blue-400">
                              下载测速中...
                            </span>
                          ) : typeof node.speedMbps === 'number' && node.speedMbps > 0 ? (
                            <span
                              className="text-[10.5px] text-blue-600 dark:text-blue-400"
                              title={node.speedTestedAt ? `测速时间：${node.speedTestedAt}` : undefined}
                            >
                              {node.speedMbps.toFixed(1)} Mbps
                              {typeof node.speedMBs === 'number'
                                ? ` (${node.speedMBs.toFixed(2)} MB/s)`
                                : ''}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onProbeNode(node.id)}
                            disabled={node.status === 'probing'}
                            title="协议延迟测试（ms）"
                            className="p-1.5 rounded text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 disabled:opacity-50"
                          >
                            <Activity className={`w-3.5 h-3.5 ${node.status === 'probing' ? 'animate-pulse' : ''}`} />
                          </button>
                          <button
                            type="button"
                            onClick={() => onSpeedTestNode(node.id)}
                            disabled={Boolean(speedTestingNodeId)}
                            title="单节点真实下载测速（Mbps / MB/s）"
                            className="p-1.5 rounded text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 disabled:opacity-50"
                          >
                            <Gauge className={`w-3.5 h-3.5 ${speedTestingNodeId === node.id ? 'animate-pulse text-blue-600 dark:text-blue-400' : ''}`} />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditNodeModal(node)}
                            title="编辑节点"
                            className="p-1.5 rounded text-slate-500 hover:text-blue-600 dark:hover:text-blue-400"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleFault(node.id)}
                            title={node.simulatedFault ? '恢复节点' : '模拟断线'}
                            className={`p-1.5 rounded ${
                              node.simulatedFault
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-400 hover:text-amber-500'
                            }`}
                          >
                            <Zap className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteNode(node.id)}
                            title="删除节点"
                            className="p-1.5 rounded text-slate-400 hover:text-red-500"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* One-click Subscription Import Modal */}
      {importOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-[1px]">
          <div className="w-full max-w-xl rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                一键导入订阅
              </h3>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleImportSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                    订阅名称
                  </label>
                  <input
                    type="text"
                    value={subName}
                    onChange={(e) => setSubName(e.target.value)}
                    placeholder="例如：主力机场订阅"
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                    订阅 URL（可选）
                  </label>
                  <input
                    type="url"
                    value={subUrl}
                    onChange={(e) => setSubUrl(e.target.value)}
                    placeholder="https://..."
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mb-1">
                  <span>粘贴订阅内容（可选）</span>
                  <HelpTip
                    align="left"
                    text="支持分享链接、Base64、Clash YAML、sing-box JSON 或含响应头的 curl -i 完整输出。"
                  />
                </label>
                <textarea
                  rows={5}
                  value={subPayload}
                  onChange={(e) => setSubPayload(e.target.value)}
                  placeholder="留空则直接拉取上方订阅 URL..."
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mb-1">
                  <span>Subscription-Userinfo（可选）</span>
                  <HelpTip
                    align="left"
                    text="留空自动从响应头读取，格式如 upload=0; download=0; total=107374182400; expire=1767225600。"
                  />
                </label>
                <input
                  type="text"
                  value={subUserinfoInput}
                  onChange={(e) => setSubUserinfoInput(e.target.value)}
                  placeholder="upload=...; download=...; total=...; expire=..."
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-2 text-[11.5px] text-slate-600 dark:text-slate-300">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowInsecure}
                      onChange={(e) => setAllowInsecure(e.target.checked)}
                      className="accent-blue-600"
                    />
                    <span>跳过 HTTPS 证书校验</span>
                  </label>
                  <HelpTip
                    variant="warn"
                    text="桌面端拉取纯 IP 或自签名证书的 HTTPS 订阅链接时建议勾选。"
                  />
                </div>
                {/^https:\/\/\d{1,3}(\.\d{1,3}){3}([:/]|$)/i.test(subUrl.trim()) &&
                  !allowInsecure && (
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-amber-500/10 border border-amber-500/25 px-3 py-2 text-[11.5px] text-amber-700 dark:text-amber-300">
                      <span>检测到纯 IP HTTPS 订阅链接，若拉取报错请开启证书跳过。</span>
                      <button
                        type="button"
                        onClick={() => setAllowInsecure(true)}
                        className="shrink-0 font-medium underline hover:opacity-80 whitespace-nowrap"
                      >
                        一键开启
                      </button>
                    </div>
                  )}
              </div>

              <div className="space-y-2">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  快速填充真实格式示例（验证即时解析器）：
                </div>
                <div className="flex flex-wrap gap-2">
                  {SAMPLE_SUBSCRIPTION_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setSubName(preset.label.split(' (')[0]);
                        setSubUrl(preset.url);
                        setSubPayload(preset.payload);
                        setImportError(null);
                        setCurlHint(null);
                      }}
                      className="px-2.5 py-1.5 text-[11px] rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {importError && (
                <div className="rounded-lg bg-red-500/10 border border-red-500/25 px-3 py-2.5 text-xs text-red-600 dark:text-red-400 space-y-2">
                  <div>{importError}</div>
                  {curlHint && (
                    <div className="flex items-center justify-between gap-2 rounded bg-slate-950/80 px-2.5 py-1.5 font-mono text-[11px] text-slate-200 overflow-x-auto">
                      <code className="whitespace-nowrap">{curlHint}</code>
                      <button
                        type="button"
                        onClick={() => navigator.clipboard?.writeText(curlHint)}
                        className="shrink-0 text-blue-400 hover:text-blue-300 font-sans text-[11px]"
                      >
                        复制
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setImportOpen(false)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={fetchingUrl}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-60"
                >
                  {fetchingUrl ? '拉取中...' : '解析并导入'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Inspect / Edit Subscription Modal */}
      {editingSubId && (() => {
        const previewUi = editSubUserinfo.trim()
          ? parseSubscriptionUserinfo(editSubUserinfo)
          : null;
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-[1px]">
            <div className="w-full max-w-lg rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  核对 / 编辑订阅信息
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingSubId(null)}
                  className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleEditSubSubmit} className="space-y-3.5">
                <div>
                  <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                    订阅名称
                  </label>
                  <input
                    type="text"
                    value={editSubName}
                    onChange={(e) => setEditSubName(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                    订阅 URL（用于刷新同步）
                  </label>
                  <input
                    type="url"
                    value={editSubUrl}
                    onChange={(e) => setEditSubUrl(e.target.value)}
                    placeholder="https://..."
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                  />
                </div>
                <label className="flex items-center gap-2 text-[11.5px] text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editSubAllowInsecure}
                    onChange={(e) => setEditSubAllowInsecure(e.target.checked)}
                    className="accent-blue-600"
                  />
                  <span>同步时允许跳过 HTTPS 证书校验（桌面端）</span>
                </label>
                <div>
                  <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                    Subscription-Userinfo 响应头原文（单位：字节，按 1024 换算 GiB）
                  </label>
                  <input
                    type="text"
                    value={editSubUserinfo}
                    onChange={(e) => {
                      setEditSubUserinfo(e.target.value);
                      setEditSubError(null);
                    }}
                    placeholder="upload=0; download=0; total=107374182400; expire=1767225600"
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                  />
                  {previewUi && (
                    <div className="mt-2 rounded-md bg-slate-100 dark:bg-[#0B0F17] px-3 py-2 text-[11px] font-mono text-slate-700 dark:text-slate-300 space-y-0.5">
                      <div>
                        ↑ 上传 {formatBytesGb(previewUi.uploadGb)} ({previewUi.uploadBytes} B)
                      </div>
                      <div>
                        ↓ 下载 {formatBytesGb(previewUi.downloadGb)} ({previewUi.downloadBytes} B)
                      </div>
                      <div>
                        总计{' '}
                        {previewUi.totalGb !== null
                          ? `${formatBytesGb(previewUi.totalGb)} (${previewUi.totalBytes} B)`
                          : '未提供'}
                        {previewUi.expiresAt ? ` · 到期 ${previewUi.expiresAt}` : ''}
                      </div>
                    </div>
                  )}
                </div>

                {editSubError && (
                  <div className="rounded-lg bg-red-500/10 border border-red-500/25 px-3 py-2 text-xs text-red-600 dark:text-red-400">
                    {editSubError}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingSubId(null)}
                    className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
                  >
                    保存核对结果
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Manual Add / Edit Node Modal */}
      {addNodeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-[1px]">
          <div className="w-full max-w-xl max-h-[88vh] overflow-y-auto rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {editingNodeId ? '编辑节点' : '手动添加节点'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setAddNodeOpen(false);
                  resetManualForm();
                }}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!editingNodeId && (
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="text-slate-500 dark:text-slate-400">快捷填入本机其他软件代理：</span>
                <button
                  type="button"
                  onClick={() => {
                    setManualName('本机 SOCKS5 前置');
                    setManualRegion('本机');
                    setManualServer('127.0.0.1');
                    setManualPort('7890');
                    setManualProtocol('socks');
                    setManualEncryption('none');
                    setManualTransport('tcp');
                    setManualKey('');
                  }}
                  className="px-2 py-1 rounded border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-slate-200 hover:border-blue-500"
                >
                  127.0.0.1:7890 (SOCKS5)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setManualName('本机 HTTP 前置');
                    setManualRegion('本机');
                    setManualServer('127.0.0.1');
                    setManualPort('7890');
                    setManualProtocol('http');
                    setManualEncryption('none');
                    setManualTransport('tcp');
                    setManualKey('');
                  }}
                  className="px-2 py-1 rounded border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-slate-200 hover:border-blue-500"
                >
                  127.0.0.1:7890 (HTTP)
                </button>
              </div>
            )}

            <form onSubmit={handleManualNodeSubmit} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                    节点名称
                  </label>
                  <input
                    required
                    type="text"
                    value={manualName}
                    onChange={(e) => setManualName(e.target.value)}
                    placeholder="如：美国 VPS Reality"
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                    所在地区
                  </label>
                  <input
                    type="text"
                    value={manualRegion}
                    onChange={(e) => setManualRegion(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                    服务器域名 / IP
                  </label>
                  <input
                    required
                    type="text"
                    value={manualServer}
                    onChange={(e) => setManualServer(e.target.value)}
                    placeholder="vps.example.com"
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                    端口
                  </label>
                  <input
                    required
                    type="number"
                    min={1}
                    max={65535}
                    value={manualPort}
                    onChange={(e) => setManualPort(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                    协议类型
                  </label>
                  <select
                    value={manualProtocol}
                    onChange={(e) => handleProtocolChange(e.target.value as ProtocolType)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                  >
                    {(Object.keys(PROTOCOL_LABELS) as ProtocolType[]).map((p) => (
                      <option key={p} value={p}>
                        {PROTOCOL_LABELS[p]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                    流量加密层
                  </label>
                  <select
                    value={manualEncryption}
                    onChange={(e) => setManualEncryption(e.target.value as EncryptionLayer)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                  >
                    {(Object.keys(ENCRYPTION_LABELS) as EncryptionLayer[]).map((eKey) => (
                      <option key={eKey} value={eKey}>
                        {ENCRYPTION_LABELS[eKey]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                    传输方式
                  </label>
                  <select
                    value={manualTransport}
                    onChange={(e) => setManualTransport(e.target.value as TransportType)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                  >
                    <option value="tcp">TCP</option>
                    <option value="ws">WebSocket (ws)</option>
                    <option value="grpc">gRPC</option>
                    <option value="h2">HTTP/2 (h2)</option>
                    <option value="quic">QUIC</option>
                    <option value="udp">UDP</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  {manualProtocol === 'socks' || manualProtocol === 'http'
                    ? '认证信息（可选，格式 user:password，无认证留空）'
                    : manualProtocol === 'vless' || manualProtocol === 'vmess' || manualProtocol === 'tuic'
                      ? 'UUID'
                      : manualProtocol === 'wireguard'
                        ? '本地私钥 (private_key)'
                        : '密码 / 密钥'}
                </label>
                <input
                  type="text"
                  value={manualKey}
                  onChange={(e) => setManualKey(e.target.value)}
                  placeholder={
                    manualProtocol === 'socks' || manualProtocol === 'http'
                      ? '留空表示免认证'
                      : manualProtocol === 'vless' || manualProtocol === 'vmess' || manualProtocol === 'tuic'
                        ? 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx'
                        : ''
                  }
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                />
              </div>

              {manualProtocol === 'shadowsocks' && (
                <div>
                  <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                    Shadowsocks 加密方法 (method)
                  </label>
                  <select
                    value={manualMethod}
                    onChange={(e) => setManualMethod(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                  >
                    <option value="2022-blake3-aes-256-gcm">2022-blake3-aes-256-gcm</option>
                    <option value="2022-blake3-aes-128-gcm">2022-blake3-aes-128-gcm</option>
                    <option value="aes-256-gcm">aes-256-gcm</option>
                    <option value="chacha20-ietf-poly1305">chacha20-ietf-poly1305</option>
                  </select>
                </div>
              )}

              {manualProtocol === 'tuic' && (
                <div>
                  <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                    TUIC 密码 (password)
                  </label>
                  <input
                    type="text"
                    value={manualPassword}
                    onChange={(e) => setManualPassword(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                  />
                </div>
              )}

              {manualProtocol === 'wireguard' && (
                <div>
                  <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                    对端公钥 (peer_public_key)
                  </label>
                  <input
                    type="text"
                    value={manualPublicKey}
                    onChange={(e) => setManualPublicKey(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                  />
                </div>
              )}

              {/* TLS / Reality fields */}
              {(manualEncryption === 'reality' ||
                manualEncryption === 'tls13' ||
                manualEncryption === 'shadowtls_v3' ||
                manualProtocol === 'hysteria2' ||
                manualProtocol === 'tuic') && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-[#0B0F17]/70 p-3.5 space-y-3">
                  <div className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                    {manualEncryption === 'reality' ? 'VLESS Reality / TLS 参数' : 'TLS 安全参数'}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                        SNI / 伪装域名 (server_name)
                      </label>
                      <input
                        type="text"
                        value={manualSni}
                        onChange={(e) => setManualSni(e.target.value)}
                        placeholder="如：www.apple.com"
                        className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                        uTLS 指纹 (fp)
                      </label>
                      <select
                        value={manualFingerprint}
                        onChange={(e) =>
                          setManualFingerprint(
                            e.target.value as 'chrome' | 'firefox' | 'safari' | 'random',
                          )
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
                      >
                        <option value="chrome">chrome</option>
                        <option value="firefox">firefox</option>
                        <option value="safari">safari</option>
                        <option value="random">random</option>
                      </select>
                    </div>
                  </div>

                  {manualEncryption === 'reality' && (
                    <>
                      <div>
                        <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                          Public Key (pbk) — Reality 必填
                        </label>
                        <input
                          type="text"
                          value={manualPublicKey}
                          onChange={(e) => setManualPublicKey(e.target.value)}
                          placeholder="粘贴服务端生成的 Reality 公钥"
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                            Short ID (sid，可选)
                          </label>
                          <input
                            type="text"
                            value={manualShortId}
                            onChange={(e) => setManualShortId(e.target.value)}
                            placeholder="如：a1b2c3d4"
                            className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        {manualProtocol === 'vless' && (
                          <div>
                            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                              流控 (flow，可选)
                            </label>
                            <select
                              value={manualFlow}
                              onChange={(e) => setManualFlow(e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
                            >
                              <option value="">留空（默认）</option>
                              <option value="xtls-rprx-vision">xtls-rprx-vision</option>
                            </select>
                          </div>
                        )}
                      </div>
                    </>
                  )}

                  {manualEncryption !== 'reality' && (
                    <label className="flex items-center gap-2 text-[11.5px] text-slate-600 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={manualAllowInsecure}
                        onChange={(e) => setManualAllowInsecure(e.target.checked)}
                        className="accent-blue-600"
                      />
                      <span>跳过 TLS 证书校验（自签名证书节点勾选 allowInsecure）</span>
                    </label>
                  )}
                </div>
              )}

              {/* Transport specific fields */}
              {(manualTransport === 'ws' || manualTransport === 'h2') && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-[#0B0F17]/70 p-3.5">
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      路径 (path)
                    </label>
                    <input
                      type="text"
                      value={manualWsPath}
                      onChange={(e) => setManualWsPath(e.target.value)}
                      placeholder="/ws"
                      className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      伪装 Host（可选）
                    </label>
                    <input
                      type="text"
                      value={manualWsHost}
                      onChange={(e) => setManualWsHost(e.target.value)}
                      placeholder="cdn.example.com"
                      className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>
              )}

              {manualTransport === 'grpc' && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-[#0B0F17]/70 p-3.5">
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    gRPC Service Name
                  </label>
                  <input
                    type="text"
                    value={manualGrpcService}
                    onChange={(e) => setManualGrpcService(e.target.value)}
                    placeholder="如：grpc-service"
                    className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setAddNodeOpen(false);
                    resetManualForm();
                  }}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
                >
                  {editingNodeId ? '保存修改' : '保存节点'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
