import {
  Activity,
  FileCode2,
  GitBranch,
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
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: typeof Activity;
}> = [
  { id: 'overview', label: '概览与拓扑', icon: Activity },
  { id: 'chains', label: '链式路由', icon: GitBranch },
  { id: 'nodes', label: '节点与订阅', icon: Server },
  { id: 'config', label: '内核配置', icon: FileCode2 },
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
}: SidebarProps) {
  const content = (
    <div className="flex h-full flex-col bg-white dark:bg-[#0E131E] border-r border-slate-200 dark:border-slate-800/90">
      {/* Brand mark: clean single wordmark */}
      <div className="flex h-16 items-center justify-between px-5 border-b border-slate-200 dark:border-slate-800/90 shrink-0">
        <button
          type="button"
          onClick={() => {
            onSelectSection('overview');
            onCloseMobile();
          }}
          className="text-left focus-visible:ring-2 focus-visible:ring-blue-500 rounded-md"
        >
          <span className="text-[19px] font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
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
      <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto" aria-label="主导航">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          const countHint =
            item.id === 'chains'
              ? chainCount
              : item.id === 'nodes'
                ? nodeCount
                : undefined;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectSection(item.id);
                onCloseMobile();
              }}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-[14px] font-medium transition-colors duration-150 whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-blue-600/10 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-100'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="w-4 h-4 shrink-0" strokeWidth={active ? 2.2 : 1.8} />
                <span className="truncate">{item.label}</span>
              </span>
              {countHint !== undefined && (
                <span className="font-mono text-xs tabular-nums text-slate-400 dark:text-slate-500">
                  {countHint}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom client platform & theme controls */}
      <div className="p-4 border-t border-slate-200 dark:border-slate-800/90 space-y-2.5 shrink-0">
        <div className="flex items-center justify-between px-1 text-xs text-slate-500 dark:text-slate-400">
          <span>目标平台</span>
          <button
            type="button"
            onClick={onTogglePlatform}
            className="font-mono text-xs text-slate-700 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap"
          >
            {settings.platform === 'macos' ? 'macOS · utun' : 'Windows · WinTUN'}
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800/70 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
        >
          <span className="flex items-center gap-2">
            {settings.theme === 'dark' ? (
              <Moon className="w-3.5 h-3.5" />
            ) : (
              <Sun className="w-3.5 h-3.5" />
            )}
            <span>{settings.theme === 'dark' ? '深色模式' : '浅色模式'}</span>
          </span>
          <span className="text-slate-400 dark:text-slate-500">切换</span>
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
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[1px]"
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
