import {
  Activity,
  BookOpen,
  FileCode2,
  GitBranch,
  Layers,
  Moon,
  Server,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import { ClientSettings, NavSection } from '../types/proxy';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  settings: ClientSettings;
  onToggleTheme: () => void;
  onTogglePlatform: () => void;
  nodeCount: number;
  chainCount: number;
  poolCount?: number;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: typeof Activity;
}> = [
  { id: 'overview', label: '首页', icon: Activity },
  { id: 'nodes', label: '节点与订阅', icon: Server },
  { id: 'pool', label: '跳板池', icon: Layers },
  { id: 'chains', label: '链式路由', icon: GitBranch },
  { id: 'config', label: '内核与打包', icon: FileCode2 },
  { id: 'guide', label: '使用说明', icon: BookOpen },
  { id: 'settings', label: '日志与设置', icon: SlidersHorizontal },
];

export function Sidebar({
  activeSection,
  onSelectSection,
  mobileOpen,
  onCloseMobile,
  settings,
  onToggleTheme,
  onTogglePlatform,
  nodeCount,
  chainCount,
  poolCount,
}: SidebarProps) {
  const content = (
    <div className="flex h-full flex-col bg-white dark:bg-[#0C1018] border-r border-slate-200/90 dark:border-white/[0.065]">
      {/* Brand mark */}
      <div className="flex h-16 items-center justify-between px-5 border-b border-slate-200/80 dark:border-white/[0.06] shrink-0">
        <button
          type="button"
          onClick={() => {
            onSelectSection('overview');
            onCloseMobile();
          }}
          className="flex items-center gap-2.5 text-left rounded-md"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600/12 text-blue-600 dark:bg-blue-500/18 dark:text-blue-400 border border-blue-500/20">
            <svg
              viewBox="0 0 24 24"
              className="h-4 w-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M9 17H7A5 5 0 0 1 7 7h2" />
              <path d="M15 7h2a5 5 0 1 1 0 10h-2" />
              <line x1="8" y1="12" x2="16" y2="12" />
            </svg>
          </span>
          <span className="text-[17px] font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            RelayBox
          </span>
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="关闭菜单"
          className="lg:hidden p-2 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Primary navigation */}
      <nav className="flex-1 px-3 py-4 space-y-0.5 overflow-y-auto" aria-label="主导航">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          const countHint =
            item.id === 'chains'
              ? chainCount
              : item.id === 'nodes'
                ? nodeCount
                : item.id === 'pool' && poolCount !== undefined
                  ? poolCount
                  : undefined;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectSection(item.id);
                onCloseMobile();
              }}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-[13.5px] font-medium transition-all duration-150 whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-slate-900/[0.06] text-slate-900 dark:bg-white/[0.08] dark:text-white dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                  : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.04] dark:hover:text-slate-200'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon
                  className={`w-4 h-4 shrink-0 ${active ? 'text-blue-600 dark:text-blue-400' : ''}`}
                  strokeWidth={active ? 2.1 : 1.75}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {countHint !== undefined && (
                <span className="font-mono text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                  {countHint}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom client platform & theme controls */}
      <div className="p-3.5 border-t border-slate-200/80 dark:border-white/[0.06] space-y-2 shrink-0">
        <div className="flex items-center justify-between px-2 py-1 text-xs text-slate-500 dark:text-slate-400">
          <span>目标平台</span>
          <button
            type="button"
            onClick={onTogglePlatform}
            className="font-mono text-[11px] text-slate-700 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap"
          >
            {settings.platform === 'macos'
              ? settings.tunEnabled
                ? 'macOS · utun'
                : 'macOS · 系统代理'
              : settings.tunEnabled
                ? 'Windows · WinTUN'
                : 'Windows · 系统代理'}
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100/90 hover:bg-slate-200/80 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] border border-transparent dark:border-white/[0.05] transition-colors whitespace-nowrap"
        >
          <span className="flex items-center gap-2">
            {settings.theme === 'dark' ? (
              <Moon className="w-3.5 h-3.5 text-blue-400" />
            ) : (
              <Sun className="w-3.5 h-3.5 text-amber-500" />
            )}
            <span>{settings.theme === 'dark' ? '深色模式' : '浅色模式'}</span>
          </span>
          <span className="text-[11px] text-slate-400 dark:text-slate-500">切换</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-60 shrink-0 h-screen sticky top-0">
        {content}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/70 backdrop-blur-[2px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[82vw] h-full">
            {content}
          </aside>
        </div>
      )}
    </>
  );
}
