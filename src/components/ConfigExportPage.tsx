import { useMemo, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { ClientSettings, ProxyChain, ProxyNode, RouteRule } from '../types/proxy';
import { generateRustTemplates, generateSingboxConfig } from '../utils/singboxGenerator';

interface ConfigExportPageProps {
  activeChain: ProxyChain;
  chains: ProxyChain[];
  nodes: ProxyNode[];
  rules: RouteRule[];
  settings: ClientSettings;
  onNotify: (msg: string) => void;
}

type ExportTab = 'singbox' | 'cargo' | 'monitor' | 'runtime' | 'main';

export function ConfigExportPage({
  activeChain,
  chains,
  nodes,
  rules,
  settings,
  onNotify,
}: ConfigExportPageProps) {
  const [tab, setTab] = useState<ExportTab>('singbox');
  const [copied, setCopied] = useState(false);

  const singboxJson = useMemo(
    () => generateSingboxConfig(activeChain, chains, nodes, rules, settings),
    [activeChain, chains, nodes, rules, settings],
  );

  const rustFiles = useMemo(
    () => generateRustTemplates(activeChain, settings),
    [activeChain, settings],
  );

  const currentFile =
    tab === 'singbox'
      ? { filename: 'sing-box/config.json', content: singboxJson, downloadName: 'config.json' }
      : tab === 'cargo'
        ? { ...rustFiles.cargo, downloadName: 'Cargo.toml' }
        : tab === 'monitor'
          ? { ...rustFiles.monitor, downloadName: 'chain_monitor.rs' }
          : tab === 'runtime'
            ? { ...rustFiles.singbox, downloadName: 'singbox.rs' }
            : { ...rustFiles.main, downloadName: 'main.rs' };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(currentFile.content);
      setCopied(true);
      onNotify(`已复制 ${currentFile.downloadName}`);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      onNotify('复制失败，请手动选中文本复制');
    }
  };

  const handleDownload = () => {
    const blob = new Blob([currentFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = currentFile.downloadName;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(`已下载 ${currentFile.downloadName}`);
  };

  const tabs: Array<{ id: ExportTab; label: string }> = [
    { id: 'singbox', label: 'sing-box JSON' },
    { id: 'monitor', label: 'chain_monitor.rs' },
    { id: 'runtime', label: 'singbox.rs' },
    { id: 'main', label: 'main.rs' },
    { id: 'cargo', label: 'Cargo.toml' },
  ];

  return (
    <div className="space-y-6">
      <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              转发内核架构
            </div>
            <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
              sing-box detour 多级转发
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              当前链「{activeChain.name}」自动编译为带 `detour` 指针与 `urltest` 故障转移组的原生配置，直接支持 Reality、Hysteria2、TUIC、SS-2022 与 WireGuard。
            </p>
          </div>
          <div>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Rust 核心控制面
            </div>
            <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
              Tokio 异步前置状态探测
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              通过 Clash API 并发测量每一跳真实 RTT，采用 `Arc&lt;RwLock&gt;` 状态与熔断冷却窗口，在低内存开销下完成秒级故障转移。
            </p>
          </div>
          <div>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              跨平台桌面端
            </div>
            <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
              Tauri v2 · {settings.platform === 'macos' ? 'macOS utun' : 'Windows WinTUN'}
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              利用系统原生 WebView 极大降低驻留内存占用；退出时通过 `kill_on_drop` 自动清理子进程与虚拟网卡路由。
            </p>
          </div>
        </div>
      </div>

      {/* File Viewer */}
      <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-1 overflow-x-auto max-w-full">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-mono transition-colors whitespace-nowrap shrink-0 ${
                  tab === t.id
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? '已复制' : '复制代码'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>下载 {currentFile.downloadName}</span>
            </button>
          </div>
        </div>

        <div className="px-4 py-2 text-[11px] font-mono text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800/70 bg-slate-50 dark:bg-[#0D121D]">
          {currentFile.filename} · {currentFile.content.split('\n').length} 行 · 自动同步当前路由与故障转移策略
        </div>

        <pre className="p-4 overflow-x-auto max-h-[540px] text-[12px] leading-relaxed font-mono bg-[#0B0F17] text-slate-200">
          <code>{currentFile.content}</code>
        </pre>
      </section>
    </div>
  );
}
