import { useMemo, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import {
  ClientSettings,
  ProxyChain,
  ProxyNode,
  RelayPoolConfig,
  RouteRule,
} from '../types/proxy';
import { generateRustTemplates, generateSingboxConfig } from '../utils/singboxGenerator';

interface ConfigExportPageProps {
  activeChain: ProxyChain | null;
  chains: ProxyChain[];
  nodes: ProxyNode[];
  rules: RouteRule[];
  settings: ClientSettings;
  relayPool?: RelayPoolConfig;
  onNotify: (msg: string) => void;
}

type ExportTab = 'singbox' | 'workflow' | 'monitor' | 'runtime' | 'main' | 'cargo';

const GITHUB_WORKFLOW_PREVIEW = `name: Release Desktop (Windows & macOS)

on:
  push:
    tags:
      - 'v*'
  workflow_dispatch:
    inputs:
      tag:
        description: 'Release 版本号 (例如 v0.1.1)'
        required: false
        default: 'v0.1.1'

permissions:
  contents: write

env:
  SING_BOX_VERSION: '1.11.15'
  NPM_CONFIG_FETCH_RETRIES: '5'
  NPM_CONFIG_FETCH_RETRY_MINTIMEOUT: '10000'
  NPM_CONFIG_FETCH_RETRY_MAXTIMEOUT: '60000'
  NPM_CONFIG_FETCH_TIMEOUT: '120000'

jobs:
  build-tauri:
    timeout-minutes: 45
    strategy:
      fail-fast: false
      matrix:
        include:
          - platform: windows-latest
            args: ''
            target: x86_64-pc-windows-msvc
            singbox_arch: windows-amd64
            singbox_ext: zip
          - platform: macos-latest
            args: '--target aarch64-apple-darwin'
            target: aarch64-apple-darwin
            singbox_arch: darwin-arm64
            singbox_ext: tar.gz
          - platform: macos-latest
            args: '--target x86_64-apple-darwin'
            target: x86_64-apple-darwin
            singbox_arch: darwin-amd64
            singbox_ext: tar.gz

    runs-on: \${{ matrix.platform }}

    steps:
      - name: Checkout repository
        uses: actions/checkout@v5

      - name: Setup Node.js
        uses: actions/setup-node@v5
        with:
          node-version: 22
          package-manager-cache: false

      - name: Install Rust toolchain
        uses: dtolnay/rust-toolchain@stable
        with:
          targets: \${{ matrix.target }}

      - name: Rust cache
        uses: swatinem/rust-cache@v2
        with:
          workspaces: './src-tauri -> target'

      - name: Sync version from release tag
        env:
          RELEASE_TAG: \${{ github.event.inputs.tag || github.ref_name }}
        run: node scripts/sync-version.mjs

      - name: Install frontend dependencies
        run: npm install --legacy-peer-deps --no-audit --no-fund

      - name: Download and bundle sing-box core
        env:
          SING_BOX_ARCH: \${{ matrix.singbox_arch }}
          SING_BOX_EXT: \${{ matrix.singbox_ext }}
        run: node scripts/download-singbox.mjs

      - name: Generate desktop app icons from SVG
        run: npx --yes @tauri-apps/cli@2 icon src-tauri/icons/icon.svg -o src-tauri/icons

      - name: Build Tauri application and upload Release
        uses: tauri-apps/tauri-action@v0
        env:
          GITHUB_TOKEN: \${{ secrets.GITHUB_TOKEN }}
        with:
          tagName: \${{ github.event.inputs.tag || github.ref_name }}
          releaseName: 'RelayBox \${{ github.event.inputs.tag || github.ref_name }}'
          releaseBody: |
            自动构建的 RelayBox 桌面端安装包（已内置 \`sing-box\` v1.11.15 内核，开箱即用）：
            - Windows: \`.exe\` (NSIS 安装包) / \`.msi\`
            - macOS: \`.dmg\` (Apple Silicon & Intel)

            使用提示：点击「连接」后将自动启动内置 sing-box 内核并按设置开启系统代理（127.0.0.1:10808）；退出软件时会自动恢复系统代理。
          releaseDraft: false
          prerelease: false
          args: \${{ matrix.args }}`;

export function ConfigExportPage({
  activeChain,
  chains,
  nodes,
  rules,
  settings,
  relayPool,
  onNotify,
}: ConfigExportPageProps) {
  const [tab, setTab] = useState<ExportTab>('singbox');
  const [copied, setCopied] = useState(false);

  const effectiveChain: ProxyChain = useMemo(
    () =>
      activeChain || {
        id: 'empty-chain',
        name: '未配置链路',
        description: '',
        hops: [],
        failover: {
          enabled: false,
          probeIntervalSec: 6,
          timeoutMs: 1000,
          failureThreshold: 2,
          recoveryThreshold: 3,
          cooldownSec: 15,
          preferLowJitter: true,
        },
        updatedAt: '',
      },
    [activeChain],
  );

  const singboxJson = useMemo(
    () => generateSingboxConfig(effectiveChain, chains, nodes, rules, settings, relayPool),
    [effectiveChain, chains, nodes, rules, settings, relayPool],
  );

  const rustFiles = useMemo(
    () => generateRustTemplates(effectiveChain, settings),
    [effectiveChain, settings],
  );

  const currentFile =
    tab === 'singbox'
      ? { filename: 'sing-box/config.json', content: singboxJson, downloadName: 'config.json' }
      : tab === 'workflow'
        ? {
            filename: '.github/workflows/release.yml',
            content: GITHUB_WORKFLOW_PREVIEW,
            downloadName: 'release.yml',
          }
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
    { id: 'workflow', label: 'release.yml (打包)' },
    { id: 'monitor', label: 'chain_monitor.rs' },
    { id: 'runtime', label: 'singbox.rs' },
    { id: 'main', label: 'main.rs' },
    { id: 'cargo', label: 'Cargo.toml' },
  ];

  return (
    <div className="space-y-5">
      {/* Architecture & Windows Release Steps */}
      <div className="surface-panel p-5">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div>
            <div className="text-[11px] font-medium text-blue-600 dark:text-blue-400">
              01 · 同步到 GitHub
            </div>
            <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
              仓库已内置 Tauri v2 脚手架
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              项目根目录已包含 <span className="font-mono text-slate-700 dark:text-slate-300">src-tauri/</span> 与{' '}
              <span className="font-mono text-slate-700 dark:text-slate-300">.github/workflows/release.yml</span>
              ，推送到你的 GitHub 仓库即可触发云端构建。
            </p>
          </div>
          <div>
            <div className="text-[11px] font-medium text-blue-600 dark:text-blue-400">
              02 · 触发 Windows 构建
            </div>
            <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
              打标签 v0.1.0 或手动运行 Actions
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              在 GitHub 仓库点击 Actions → <span className="font-mono text-slate-700 dark:text-slate-300">Release Desktop</span> → Run workflow，约 8–12 分钟即可自动生成 Windows <span className="font-mono">.exe / .msi</span> 与 macOS <span className="font-mono">.dmg</span>。
            </p>
          </div>
          <div>
            <div className="text-[11px] font-medium text-blue-600 dark:text-blue-400">
              03 · 内置内核开箱即用
            </div>
            <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
              Actions 自动打包 sing-box
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              工作流已自动下载并内置 <span className="font-mono text-slate-700 dark:text-slate-300">sing-box v1.11.15</span>，安装后无需手动下载内核。点击「连接」即自动启动内核并开关系统代理。
            </p>
          </div>
        </div>
      </div>

      {/* File Viewer */}
      <section className="surface-panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200/80 dark:border-white/[0.06]">
          <div className="flex items-center gap-1 overflow-x-auto max-w-full">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-mono transition-colors whitespace-nowrap shrink-0 ${
                  tab === t.id
                    ? 'bg-slate-900 text-white dark:bg-white/[0.12] dark:text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.05]'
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.06] whitespace-nowrap"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? '已复制' : '复制代码'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>下载 {currentFile.downloadName}</span>
            </button>
          </div>
        </div>

        <div className="px-4 py-2 text-[11px] font-mono text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-white/[0.05] bg-slate-50/80 dark:bg-[#0C1018]">
          {currentFile.filename} · {currentFile.content.split('\n').length} 行
        </div>

        <pre className="p-4 overflow-x-auto max-h-[540px] text-[12px] leading-relaxed font-mono bg-[#090C12] text-slate-200">
          <code>{currentFile.content}</code>
        </pre>
      </section>
    </div>
  );
}
