import { useMemo, useRef, useState } from 'react';
import {
  Download,
  Gauge,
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
import { SAMPLE_SUBSCRIPTION_PRESETS, parseSubscriptionPayload } from '../utils/parser';
import { isUnprobedNode } from '../utils/demoDetect';

interface NodesPageProps {
  nodes: ProxyNode[];
  subscriptions: SubscriptionSource[];
  probingAll: boolean;
  onProbeAll: () => void;
  onProbeNode: (nodeId: string) => void;
  onToggleFault: (nodeId: string) => void;
  onImportSubscription: (sub: SubscriptionSource, newNodes: ProxyNode[]) => void;
  onSyncSubscription: (subId: string) => void;
  onDeleteSubscription: (subId: string) => void;
  onExportBackup: () => void;
  onImportBackup: (rawJson: string) => void;
  onAddNode: (node: ProxyNode) => void;
  onDeleteNode: (nodeId: string) => void;
}

export function NodesPage({
  nodes,
  subscriptions,
  probingAll,
  onProbeAll,
  onProbeNode,
  onToggleFault,
  onImportSubscription,
  onSyncSubscription,
  onDeleteSubscription,
  onExportBackup,
  onImportBackup,
  onAddNode,
  onDeleteNode,
}: NodesPageProps) {
  const [search, setSearch] = useState('');
  const [protocolFilter, setProtocolFilter] = useState<'all' | ProtocolType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'online' | 'degraded' | 'offline'>('all');
  const [sortBy, setSortBy] = useState<'latency' | 'name'>('name');
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  // Import Subscription modal state
  const [importOpen, setImportOpen] = useState(false);
  const [subName, setSubName] = useState('');
  const [subUrl, setSubUrl] = useState('');
  const [subPayload, setSubPayload] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [allowInsecure, setAllowInsecure] = useState(false);
  const [curlHint, setCurlHint] = useState<string | null>(null);

  // Add manual node modal state
  const [addNodeOpen, setAddNodeOpen] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualServer, setManualServer] = useState('');
  const [manualPort, setManualPort] = useState('443');
  const [manualProtocol, setManualProtocol] = useState<ProtocolType>('vless');
  const [manualEncryption, setManualEncryption] = useState<EncryptionLayer>('reality');
  const [manualKey, setManualKey] = useState('');
  const [manualRegion, setManualRegion] = useState('香港');

  const filteredNodes = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = nodes.filter((n) => {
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
  }, [nodes, search, protocolFilter, statusFilter, sortBy]);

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

    if (!payloadToParse && targetUrl) {
      setFetchingUrl(true);
      const tauriInternals = (
        window as unknown as {
          __TAURI_INTERNALS__?: {
            invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
          };
        }
      ).__TAURI_INTERNALS__;

      try {
        if (tauriInternals?.invoke) {
          payloadToParse = await tauriInternals.invoke<string>('fetch_subscription', {
            url: targetUrl,
            allowInsecure,
          });
        } else {
          const res = await fetch(targetUrl);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          payloadToParse = await res.text();
        }
      } catch (err) {
        setFetchingUrl(false);
        const msg = err instanceof Error ? err.message : String(err);
        if (tauriInternals?.invoke) {
          setImportError(
            `${msg}。如果该链接为纯 IP 或自签名 HTTPS 证书，请勾选下方「允许跳过 HTTPS 证书校验」后重试。`,
          );
        } else {
          const isIpHttps = /^https:\/\/\d{1,3}(\.\d{1,3}){3}/.test(targetUrl);
          setImportError(
            isIpHttps
              ? '浏览器无法直接拉取纯 IP HTTPS 链接（跨域 CORS 或自签名证书被拦截）。桌面版 Tauri (Windows/macOS) 已内置 Rust 拉取通道；当前网页版请用终端拉取后粘贴原文：'
              : '浏览器环境受跨域 (CORS) 限制无法直接拉取该链接。桌面版 Tauri 已内置原生拉取；当前网页版请粘贴订阅原文，或用终端命令获取后粘贴：',
          );
          setCurlHint(`curl -k -L -A "sing-box/1.10" "${targetUrl}"`);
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

    const newSub: SubscriptionSource = {
      id: subId,
      name: subName.trim() || `导入订阅 (${parsed.detectedFormat})`,
      url: targetUrl || 'manual-import://local-payload',
      format: parsed.detectedFormat,
      nodeCount: parsed.nodes.length,
      autoUpdateHours: 12,
      lastSyncedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      usedGb: 0,
      totalGb: 200,
    };

    onImportSubscription(newSub, parsed.nodes);
    setImportOpen(false);
    setSubName('');
    setSubUrl('');
    setSubPayload('');
    setImportError(null);
    setCurlHint(null);
  };

  const handleManualNodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualName.trim() || !manualServer.trim()) return;
    const port = Number(manualPort) || 443;
    const transport: TransportType =
      manualProtocol === 'hysteria2' || manualProtocol === 'tuic'
        ? 'quic'
        : manualProtocol === 'wireguard'
          ? 'udp'
          : 'tcp';

    onAddNode({
      id: `node-${crypto.randomUUID().slice(0, 8)}`,
      tag: `${manualProtocol}-${manualServer.replace(/[^a-zA-Z0-9]/g, '-').slice(0, 10)}-${port}`.toLowerCase(),
      name: manualName.trim(),
      region: manualRegion.trim() || '国际',
      countryCode: 'GL',
      protocol: manualProtocol,
      server: manualServer.trim(),
      port,
      transport,
      encryption: manualEncryption,
      uuidOrKey:
        manualProtocol === 'socks' || manualProtocol === 'http'
          ? manualKey.trim()
          : manualKey.trim() || crypto.randomUUID(),
      muxEnabled: !['hysteria2', 'tuic', 'wireguard', 'socks', 'http'].includes(manualProtocol),
      udpSupported: manualProtocol !== 'http',
      latencyMs: null,
      jitterMs: 0,
      lossPercent: 0,
      status: 'online',
      lastCheckedAt: nowTimeStr(),
      bandwidthUsedGb: 0,
      keepAliveMs: 3200,
      consecutiveFailures: 0,
      isDemo: false,
    });
    setAddNodeOpen(false);
    setManualName('');
    setManualServer('');
    setManualKey('');
  };

  return (
    <div className="space-y-6">
      {/* Subscription Sources */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              订阅源管理
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              支持一键解析 VLESS、VMess、Trojan、SS-2022、Hysteria2、TUIC、Base64 与 sing-box JSON。
            </p>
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
              onClick={() => setAddNodeOpen(true)}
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
            const pct = sub.totalGb > 0 ? Math.min(100, (sub.usedGb / sub.totalGb) * 100) : 0;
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
                        {sub.format} · {sub.nodeCount} 节点 · 上次 {sub.lastSyncedAt}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onSyncSubscription(sub.id)}
                        title="同步订阅"
                        className="p-1.5 rounded text-slate-500 hover:text-blue-600 dark:hover:text-blue-400"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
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

                <div>
                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mb-1.5">
                    <span>
                      已用 {formatBytesGb(sub.usedGb)} / {formatBytesGb(sub.totalGb)}
                    </span>
                    <span>{pct.toFixed(0)}%</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        pct > 85 ? 'bg-amber-500' : 'bg-blue-500'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        )}
      </section>

      {/* Node Inventory Table */}
      <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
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

          <button
            type="button"
            onClick={onProbeAll}
            disabled={probingAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
          >
            <Gauge className={`w-3.5 h-3.5 ${probingAll ? 'animate-spin' : ''}`} />
            <span>{probingAll ? '并发探测中...' : '批量测速'}</span>
          </button>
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
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {node.region} · {ENCRYPTION_LABELS[node.encryption]}
                        </div>
                      </td>
                      <td className="py-2.5 pr-4 whitespace-nowrap">
                        <div className="font-mono text-slate-800 dark:text-slate-200">
                          {PROTOCOL_LABELS[node.protocol]}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {node.server}:{node.port}
                        </div>
                      </td>
                      <td
                        className={`py-2.5 pr-4 text-right font-mono tabular-nums whitespace-nowrap ${
                          unprobed
                            ? 'text-slate-500 dark:text-slate-400'
                            : tone === 'good'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : tone === 'warn'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {unprobed
                          ? '待实测'
                          : node.simulatedFault
                            ? '已标记故障'
                            : formatLatency(node.latencyMs)}
                      </td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onProbeNode(node.id)}
                            title="测速"
                            className="p-1.5 rounded text-slate-500 hover:text-blue-600 dark:hover:text-blue-400"
                          >
                            <Gauge className="w-3.5 h-3.5" />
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
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  或直接粘贴分享链接 / Base64 / Clash YAML / sing-box JSON
                </label>
                <textarea
                  rows={5}
                  value={subPayload}
                  onChange={(e) => setSubPayload(e.target.value)}
                  placeholder="支持 vless://, vmess://, trojan://, ss://, hysteria2://, tuic://, Base64, Clash YAML 或 sing-box JSON..."
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                />
              </div>

              <label className="flex items-center gap-2 text-[11.5px] text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowInsecure}
                  onChange={(e) => setAllowInsecure(e.target.checked)}
                  className="accent-blue-600"
                />
                <span>允许跳过 HTTPS 证书校验（桌面端拉取纯 IP 或自签名证书订阅时勾选）</span>
              </label>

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

      {/* Manual Add Node Modal */}
      {addNodeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-[1px]">
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                手动添加节点
              </h3>
              <button
                type="button"
                onClick={() => setAddNodeOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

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
                  setManualKey('');
                }}
                className="px-2 py-1 rounded border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-slate-200 hover:border-blue-500"
              >
                127.0.0.1:7890 (HTTP)
              </button>
            </div>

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
                    placeholder="如：东京专线 03"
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
                    placeholder="jp.example.net"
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
                    value={manualPort}
                    onChange={(e) => setManualPort(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                    协议类型
                  </label>
                  <select
                    value={manualProtocol}
                    onChange={(e) => setManualProtocol(e.target.value as ProtocolType)}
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
              </div>

              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  {manualProtocol === 'socks' || manualProtocol === 'http'
                    ? '认证信息（可选，格式 user:password，无认证留空）'
                    : 'UUID / 密码 / 密钥（留空自动生成占位）'}
                </label>
                <input
                  type="text"
                  value={manualKey}
                  onChange={(e) => setManualKey(e.target.value)}
                  placeholder={
                    manualProtocol === 'socks' || manualProtocol === 'http' ? '留空表示免认证' : ''
                  }
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddNodeOpen(false)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
                >
                  保存节点
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
