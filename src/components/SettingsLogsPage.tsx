import { useMemo, useRef, useState } from 'react';
import { Download, ExternalLink, RefreshCw, Search, Trash2, Upload } from 'lucide-react';
import { ClientSettings, LogEntry, LogLevel } from '../types/proxy';
import { HelpTip } from './HelpTip';

declare const __APP_VERSION__: string;
const CURRENT_APP_VERSION =
  typeof __APP_VERSION__ === 'string' && __APP_VERSION__.trim()
    ? __APP_VERSION__.trim()
    : '0.1.1';

interface ReleaseCheckResult {
  current_version: string;
  latest_version: string;
  has_update: boolean;
  release_url: string;
  download_url: string | null;
  asset_name: string | null;
  notes: string | null;
  published_at: string | null;
}

function isValidRepo(repo: string): boolean {
  const parts = repo.split('/');
  if (parts.length !== 2) return false;
  return parts.every(
    (p) => p.length > 0 && p.length <= 100 && /^[\w.-]+$/.test(p),
  );
}

function parseSemver(v: string): number[] {
  return v
    .replace(/^[vV]/, '')
    .split('.')
    .map((s) => {
      const m = s.match(/^\d+/);
      return m ? Number(m[0]) : 0;
    });
}

function isNewerVersion(latest: string, current: string): boolean {
  const a = parseSemver(latest);
  const b = parseSemver(current);
  const maxLen = Math.max(a.length, b.length);
  for (let i = 0; i < maxLen; i += 1) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av !== bv) return av > bv;
  }
  return false;
}

interface SettingsLogsPageProps {
  logs: LogEntry[];
  settings: ClientSettings;
  onUpdateSettings: (next: ClientSettings) => void;
  onClearLogs: () => void;
  onExportBackup: () => void;
  onImportBackup: (rawJson: string) => void;
}

const LEVEL_LABELS: Record<LogLevel, string> = {
  info: '信息',
  failover: '故障转移',
  warn: '警告',
  error: '错误',
};

export function SettingsLogsPage({
  logs,
  settings,
  onUpdateSettings,
  onClearLogs,
  onExportBackup,
  onImportBackup,
}: SettingsLogsPageProps) {
  const backupFileRef = useRef<HTMLInputElement | null>(null);
  const [levelFilter, setLevelFilter] = useState<'all' | LogLevel>('all');
  const [logQuery, setLogQuery] = useState('');
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<string | null>(null);
  const [releaseResult, setReleaseResult] = useState<ReleaseCheckResult | null>(null);
  const [proxyTesting, setProxyTesting] = useState(false);
  const [proxyTestMsg, setProxyTestMsg] = useState<string | null>(null);
  const [proxyTestOk, setProxyTestOk] = useState<boolean | null>(null);
  const [coreLogs, setCoreLogs] = useState<string[] | null>(null);
  const [loadingCoreLogs, setLoadingCoreLogs] = useState(false);

  const getTauriInvoke = () =>
    (
      window as unknown as {
        __TAURI_INTERNALS__?: {
          invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
        };
      }
    ).__TAURI_INTERNALS__?.invoke;

  const isDesktopApp = Boolean(getTauriInvoke());

  const handleCheckUpdate = async () => {
    const repo = (settings.githubRepo || '').trim().replace(/^\/+|\/+$/g, '');
    setReleaseResult(null);

    if (!isValidRepo(repo)) {
      setUpdateStatus('请先填写正确的 GitHub 仓库（格式：用户名/仓库名，例如 yourname/RelayBox）。');
      return;
    }

    setCheckingUpdate(true);
    setUpdateStatus(null);
    try {
      const invoke = getTauriInvoke();
      let result: ReleaseCheckResult;

      if (invoke) {
        result = await invoke<ReleaseCheckResult>('check_github_release', { repo });
      } else {
        const resp = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
          headers: { Accept: 'application/vnd.github+json' },
        });
        if (!resp.ok) {
          throw new Error(`未找到可用 Release（HTTP ${resp.status}）`);
        }
        const data = (await resp.json()) as {
          tag_name: string;
          html_url: string;
          body?: string | null;
          published_at?: string | null;
          assets?: Array<{ name: string; browser_download_url: string }>;
        };
        const assets = data.assets || [];
        const preferred =
          settings.platform === 'windows'
            ? assets.find((a) => a.name.endsWith('.exe')) ||
              assets.find((a) => a.name.endsWith('.msi'))
            : assets.find((a) => a.name.endsWith('.dmg'));

        result = {
          current_version: CURRENT_APP_VERSION,
          latest_version: data.tag_name,
          has_update: isNewerVersion(data.tag_name, CURRENT_APP_VERSION),
          release_url: data.html_url,
          download_url: preferred?.browser_download_url ?? null,
          asset_name: preferred?.name ?? null,
          notes: data.body ?? null,
          published_at: data.published_at ?? null,
        };
      }

      setReleaseResult(result);
      if (result.has_update) {
        const pkgHint = result.asset_name ? `（匹配安装包：${result.asset_name}）` : '';
        setUpdateStatus(
          `发现新版本 ${result.latest_version}（当前 v${result.current_version}）${pkgHint}，点击右侧按钮前往下载。`,
        );
      } else {
        setUpdateStatus(
          `当前 v${result.current_version} 已是最新版本（远端最新：${result.latest_version}）。`,
        );
      }
    } catch (err) {
      setUpdateStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleOpenDownload = async (url: string) => {
    const invoke = getTauriInvoke();
    if (!invoke || !url.startsWith('https://')) return;
    try {
      await invoke('open_external_url', { url });
    } catch (err) {
      setUpdateStatus(err instanceof Error ? err.message : String(err));
    }
  };

  const filteredLogs = useMemo(() => {
    const q = logQuery.trim().toLowerCase();
    return logs.filter((entry) => {
      if (levelFilter !== 'all' && entry.level !== levelFilter) return false;
      if (
        q &&
        !entry.message.toLowerCase().includes(q) &&
        !entry.component.toLowerCase().includes(q) &&
        !(entry.detail || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [logs, levelFilter, logQuery]);

  const handleExportLogs = () => {
    const text = logs
      .map(
        (l) =>
          `[${l.timestamp}] [${l.level.toUpperCase()}] [${l.component}] ${l.message}${l.detail ? ` | ${l.detail}` : ''}`,
      )
      .join('\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'relaybox-logs.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Client Settings */}
      <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              客户端与内核参数
            </h2>
            <HelpTip
              align="left"
              text="适配 Windows (WinTUN) 与 macOS (utun) 的系统代理、TUN 虚拟网卡与探测配置。"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={backupFileRef}
              type="file"
              accept="application/json,.json"
              onChange={(e) => {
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
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => backupFileRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>导入备份</span>
            </button>
            <button
              type="button"
              onClick={onExportBackup}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>导出备份</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1.5">
              界面外观
            </label>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/70">
              <button
                type="button"
                onClick={() => onUpdateSettings({ ...settings, theme: 'dark' })}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                  settings.theme === 'dark'
                    ? 'bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                深色模式
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ ...settings, theme: 'light' })}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                  settings.theme === 'light'
                    ? 'bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                浅色模式
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1.5">
              目标平台配置
            </label>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/70">
              <button
                type="button"
                onClick={() => onUpdateSettings({ ...settings, platform: 'macos' })}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                  settings.platform === 'macos'
                    ? 'bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                macOS (utun)
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ ...settings, platform: 'windows' })}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                  settings.platform === 'windows'
                    ? 'bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Windows (WinTUN)
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1.5">
              TUN 协议栈
            </label>
            <select
              value={settings.tunStack}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  tunStack: e.target.value as ClientSettings['tunStack'],
                })
              }
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
            >
              <option value="mixed">mixed（推荐，TCP 系统栈 + UDP gVisor）</option>
              <option value="system">system（低 CPU 占用）</option>
              <option value="gvisor">gvisor（高兼容性隔离）</option>
            </select>
          </div>

          <div>
            <label className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mb-1.5">
              <span>本机代理监听端口 (HTTP / SOCKS5)</span>
              <HelpTip text={`供本机软件连接 127.0.0.1:${settings.mixedPort} 使用，与远程节点端口无关。`} />
            </label>
            <input
              type="number"
              value={settings.mixedPort}
              onChange={(e) =>
                onUpdateSettings({ ...settings, mixedPort: Number(e.target.value) || 10808 })
              }
              className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1.5">
              Clash API 控制端口
            </label>
            <input
              type="number"
              value={settings.clashApiPort}
              onChange={(e) =>
                onUpdateSettings({ ...settings, clashApiPort: Number(e.target.value) || 9090 })
              }
              className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1.5">
              MTU 尺寸
            </label>
            <input
              type="number"
              value={settings.tunMtu}
              onChange={(e) =>
                onUpdateSettings({ ...settings, tunMtu: Number(e.target.value) || 9000 })
              }
              className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="md:col-span-2 space-y-1.5">
            <label className="block text-xs text-slate-500 dark:text-slate-400">
              延迟探测目标 URL
            </label>
            <input
              type="url"
              value={settings.probeUrl}
              onChange={(e) => onUpdateSettings({ ...settings, probeUrl: e.target.value })}
              className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
            />
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              {[
                { label: 'Cloudflare HTTPS', url: 'https://cp.cloudflare.com/generate_204' },
                { label: 'Cloudflare HTTP（更快）', url: 'http://cp.cloudflare.com/generate_204' },
                { label: 'Google 204', url: 'http://www.gstatic.com/generate_204' },
              ].map((preset) => (
                <button
                  key={preset.url}
                  type="button"
                  onClick={() => onUpdateSettings({ ...settings, probeUrl: preset.url })}
                  className={`hover:text-blue-600 dark:hover:text-blue-400 underline-offset-2 hover:underline ${
                    settings.probeUrl === preset.url
                      ? 'text-blue-600 dark:text-blue-400 font-medium'
                      : ''
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1.5">
              并发探测线程数
            </label>
            <input
              type="number"
              min={1}
              max={16}
              value={settings.probeConcurrency}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  probeConcurrency: Math.max(1, Math.min(16, Number(e.target.value) || 6)),
                })
              }
              className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-6 text-xs text-slate-700 dark:text-slate-300">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.tunEnabled}
              onChange={(e) => onUpdateSettings({ ...settings, tunEnabled: e.target.checked })}
              className="accent-blue-600"
            />
            <span>启用 TUN 全局接管</span>
            <HelpTip
              variant="warn"
              text="需管理员权限，普通运行请关闭并改用系统代理。"
            />
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.strictRoute}
              onChange={(e) => onUpdateSettings({ ...settings, strictRoute: e.target.checked })}
              className="accent-blue-600"
            />
            <span>严格防泄漏路由 (strict_route)</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.systemProxy}
              onChange={(e) => onUpdateSettings({ ...settings, systemProxy: e.target.checked })}
              className="accent-blue-600"
            />
            <span>同步设置系统 HTTP 代理</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.autoStart}
              onChange={(e) => onUpdateSettings({ ...settings, autoStart: e.target.checked })}
              className="accent-blue-600"
            />
            <span>开机自动启动并恢复上次链路</span>
          </label>
        </div>

        {/* Keyless GitHub Releases Update Checker */}
        <div className="pt-4 border-t border-slate-100 dark:border-white/[0.06] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="text-xs font-medium text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <span>版本更新检查</span>
                <HelpTip
                  align="left"
                  text={`当前版本 v${CURRENT_APP_VERSION} · 免私钥，直接查询 GitHub Releases 最新版本并跳转下载。`}
                />
              </div>
              {updateStatus && (
                <div className="text-[11.5px] text-slate-500 dark:text-slate-400">
                  {updateStatus}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {releaseResult?.has_update && (() => {
                const targetUrl = releaseResult.download_url || releaseResult.release_url;
                if (!targetUrl.startsWith('https://')) return null;
                return isDesktopApp ? (
                  <button
                    type="button"
                    onClick={() => handleOpenDownload(targetUrl)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>前往下载 {releaseResult.latest_version}</span>
                  </button>
                ) : (
                  <a
                    href={targetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>前往下载 {releaseResult.latest_version}</span>
                  </a>
                );
              })()}
              <button
                type="button"
                onClick={handleCheckUpdate}
                disabled={checkingUpdate}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.06] disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                <span>{checkingUpdate ? '检查中...' : '检查更新'}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="text-[11.5px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
              GitHub 仓库 (用户名/仓库名)
            </label>
            <input
              type="text"
              value={settings.githubRepo || ''}
              onChange={(e) =>
                onUpdateSettings({ ...settings, githubRepo: e.target.value.trim() })
              }
              placeholder="yourname/RelayBox"
              className="flex-1 min-w-[200px] max-w-xs px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
            />
            {releaseResult && !releaseResult.has_update && releaseResult.release_url.startsWith('https://') && (
              isDesktopApp ? (
                <button
                  type="button"
                  onClick={() => handleOpenDownload(releaseResult.release_url)}
                  className="inline-flex items-center gap-1 text-[11.5px] text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>查看发布页</span>
                </button>
              ) : (
                <a
                  href={releaseResult.release_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11.5px] text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>查看发布页</span>
                </a>
              )
            )}
          </div>
        </div>
      </section>

      {/* Event & Failover Logs */}
      <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              运行与故障转移日志
            </h3>
            <HelpTip
              align="left"
              text="记录 sing-box 核心事件、前置探测超时与自动切换轨迹。"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isDesktopApp && (
              <>
                <button
                  type="button"
                  disabled={proxyTesting}
                  onClick={async () => {
                    const invoke = getTauriInvoke();
                    if (!invoke) return;
                    setProxyTesting(true);
                    setProxyTestMsg(null);
                    setProxyTestOk(null);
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
                      setProxyTestOk(res.ok);
                      setProxyTestMsg(
                        `代理连通成功：HTTP ${res.status_code ?? '-'} · ${res.latency_ms} ms`,
                      );
                    } catch (err) {
                      setProxyTestOk(false);
                      setProxyTestMsg(err instanceof Error ? err.message : String(err));
                    } finally {
                      setProxyTesting(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-blue-500/30 bg-blue-600/10 text-blue-600 dark:text-blue-400 hover:bg-blue-600/15 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${proxyTesting ? 'animate-spin' : ''}`} />
                  <span>{proxyTesting ? '测试中...' : '测试本地代理'}</span>
                </button>
                <button
                  type="button"
                  disabled={loadingCoreLogs}
                  onClick={async () => {
                    const invoke = getTauriInvoke();
                    if (!invoke) return;
                    setLoadingCoreLogs(true);
                    try {
                      const lines = await invoke<string[]>('get_core_logs');
                      setCoreLogs(lines);
                    } finally {
                      setLoadingCoreLogs(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <span>{loadingCoreLogs ? '读取中...' : '内核实时日志'}</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={handleExportLogs}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Download className="w-3.5 h-3.5" />
              <span>导出日志</span>
            </button>
            <button
              type="button"
              onClick={onClearLogs}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>清空</span>
            </button>
          </div>
        </div>

        {proxyTestMsg && (
          <div
            className={`px-3 py-2 rounded-lg text-xs border break-words ${
              proxyTestOk
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300'
            }`}
          >
            {proxyTestMsg}
          </div>
        )}

        {coreLogs !== null && (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-950 text-slate-200 p-3 space-y-2">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>sing-box 最近输出（{coreLogs.length} 行）</span>
              <button
                type="button"
                onClick={() => setCoreLogs(null)}
                className="hover:text-slate-200"
              >
                收起
              </button>
            </div>
            <pre className="text-[11px] leading-relaxed font-mono whitespace-pre-wrap break-all max-h-56 overflow-y-auto">
              {coreLogs.length > 0 ? coreLogs.join('\n') : '暂无内核输出（请先点击连接后再刷新）'}
            </pre>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/70">
            {(['all', 'info', 'failover', 'warn', 'error'] as const).map((lv) => (
              <button
                key={lv}
                type="button"
                onClick={() => setLevelFilter(lv)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  levelFilter === lv
                    ? 'bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {lv === 'all' ? '全部' : LEVEL_LABELS[lv]}
              </button>
            ))}
          </div>

          <div className="relative flex-1 max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={logQuery}
              onChange={(e) => setLogQuery(e.target.value)}
              placeholder="过滤模块或日志关键词"
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] divide-y divide-slate-200/70 dark:divide-slate-800/80 max-h-[380px] overflow-y-auto">
          {filteredLogs.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              当前筛选条件下暂无日志记录
            </div>
          ) : (
            filteredLogs.map((entry) => (
              <div key={entry.id} className="px-4 py-2.5 text-xs space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono tabular-nums text-slate-400 dark:text-slate-500">
                    {entry.timestamp}
                  </span>
                  <span
                    className={`font-medium ${
                      entry.level === 'failover'
                        ? 'text-blue-600 dark:text-blue-400'
                        : entry.level === 'warn'
                          ? 'text-amber-600 dark:text-amber-400'
                          : entry.level === 'error'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {LEVEL_LABELS[entry.level]}
                  </span>
                  <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                    {entry.component}
                  </span>
                  <span className="text-slate-800 dark:text-slate-200">{entry.message}</span>
                  {entry.detail && (
                    <button
                      type="button"
                      onClick={() =>
                        void navigator.clipboard?.writeText(
                          `[${entry.timestamp}] ${entry.message}\n${entry.detail}`,
                        )
                      }
                      className="ml-auto text-[11px] text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 shrink-0"
                    >
                      复制
                    </button>
                  )}
                </div>
                {entry.detail && (
                  <pre className="pl-4 sm:pl-16 font-mono text-[11px] leading-relaxed text-slate-500 dark:text-slate-400 whitespace-pre-wrap break-all">
                    {entry.detail}
                  </pre>
                )}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
