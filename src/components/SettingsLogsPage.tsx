import { useMemo, useState } from 'react';
import { Download, RotateCcw, Search, Trash2 } from 'lucide-react';
import { ClientSettings, LogEntry, LogLevel } from '../types/proxy';

interface SettingsLogsPageProps {
  logs: LogEntry[];
  settings: ClientSettings;
  onUpdateSettings: (next: ClientSettings) => void;
  onClearLogs: () => void;
  onResetDemoData: () => void;
  onExportBackup: () => void;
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
  onResetDemoData,
  onExportBackup,
}: SettingsLogsPageProps) {
  const [levelFilter, setLevelFilter] = useState<'all' | LogLevel>('all');
  const [logQuery, setLogQuery] = useState('');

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
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              客户端与内核参数
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              适配 Windows (WinTUN) 与 macOS (utun) 的系统代理、TUN 虚拟网卡与探测配置。
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onExportBackup}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>导出备份</span>
            </button>
            <button
              type="button"
              onClick={onResetDemoData}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>恢复默认数据</span>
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
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1.5">
              本地 Mixed 入站端口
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

          <div className="md:col-span-2">
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1.5">
              延迟探测目标 URL
            </label>
            <input
              type="url"
              value={settings.probeUrl}
              onChange={(e) => onUpdateSettings({ ...settings, probeUrl: e.target.value })}
              className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
            />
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
      </section>

      {/* Event & Failover Logs */}
      <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              运行与故障转移日志
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              记录 sing-box 核心事件、前置探测超时与自动切换轨迹。
            </p>
          </div>

          <div className="flex items-center gap-2">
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
                </div>
                {entry.detail && (
                  <div className="pl-16 font-mono text-[11px] text-slate-500 dark:text-slate-500">
                    {entry.detail}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
