import { ArrowRight } from 'lucide-react';
import { ClientSettings, NavSection } from '../types/proxy';

interface GuidePageProps {
  settings: ClientSettings;
  onNavigate: (section: NavSection) => void;
}

export function GuidePage({ settings, onNavigate }: GuidePageProps) {
  const steps: Array<{
    step: string;
    title: string;
    desc: string;
    actionLabel: string;
    target: NavSection;
  }> = [
    {
      step: '01',
      title: '添加你的真实节点',
      desc: '支持手动填入 VPS 信息、一键导入订阅（VLESS / VMess / Trojan / SS / Hysteria2 / TUIC / Clash YAML / Base64），也可以把本机其他代理软件的端口（如 127.0.0.1:7890）添加为前置节点。',
      actionLabel: '前往节点与订阅',
      target: 'nodes',
    },
    {
      step: '02',
      title: '组成链路并选择分流模式',
      desc: '只用一个节点也能直接工作；需要多跳转发时按「前置入口 → 落地出口」顺序排列即可。分流默认「仅指定站点代理」，只有规则里的网站走代理，其他流量直连系统网络。',
      actionLabel: '前往链式路由',
      target: 'chains',
    },
    {
      step: '03',
      title: '导出配置或打包桌面端',
      desc: '可在「内核与打包」复制或下载生成的 sing-box config.json；推送到你的 GitHub 仓库后运行 Actions 即可生成 Windows / macOS 安装包。',
      actionLabel: '前往内核与打包',
      target: 'config',
    },
  ];

  const concepts: Array<{ question: string; answer: string }> = [
    {
      question: '「本机代理端口」和「远程节点端口」有什么区别？',
      answer: `本机端口（当前设为 127.0.0.1:${settings.mixedPort}）是 RelayBox 在你电脑上开的入口，给浏览器或其他软件连接用；远程端口（如 443）是你自己 VPS 或机场服务器的端口，两者互不冲突。`,
    },
    {
      question: '能把电脑上其他代理软件（如 Clash / v2rayN）作为前置吗？',
      answer: '可以。在「节点与订阅 → 手动添加节点」里，协议选 SOCKS5 或 HTTP 代理，地址填 127.0.0.1，端口填对应软件的本地端口（常见 7890），然后在链路中把它放在第 1 跳即可。',
    },
    {
      question: '默认会代理我电脑上的所有流量吗？',
      answer: '不会。默认模式是「仅指定站点代理」（route.final = direct），只有命中分流规则列表的域名才走代理，其他网站和 DNS 都走系统默认网络。你也可以随时在「链式路由」切换到「绕过国内」或「全局代理」。',
    },
    {
      question: '为什么网页版拉取某些订阅链接会失败？',
      answer: '浏览器安全策略会拦截跨域（CORS）或自签名 HTTPS 证书（尤其是纯 IP 链接）。网页版可按提示用 curl 拉取后粘贴原文；打包后的 Windows / macOS 桌面端内置原生网络请求，勾选「跳过 HTTPS 证书校验」即可直接拉取。',
    },
    {
      question: '数据保存在哪里？换电脑或异地测试怎么带走？',
      answer: '所有节点和设置都只保存在当前设备本地（localStorage），不会上传到任何服务器。换浏览器、换电脑或在桌面端使用时，请先点「导出备份」保存 JSON 文件，再到新环境点「导入备份」。',
    },
    {
      question: '安装桌面版后需要自己下载 sing-box 内核吗？',
      answer: '不需要。GitHub Actions 打包时已自动下载并内置 sing-box v1.11.15 内核。如果是本地调试或自编译包缺少内核，也可将 sing-box(.exe) 放到程序安装目录或应用数据 bin 目录中，客户端会自动识别。',
    },
    {
      question: '桌面端点击「连接」和「测速」会自动做什么？',
      answer: `点击「连接」会自动生成配置、启动内置 sing-box 内核，并按「日志与设置」里的开关自动设置系统代理（127.0.0.1:${settings.mixedPort}）；断开或退出软件时会自动恢复系统代理。节点「测速」在桌面端执行真实 TCP 握手延迟探测（网页版受浏览器限制无法探测）。`,
    },
    {
      question: '打包后的桌面端怎么检查更新？（免私钥）',
      answer: '项目已移除签名私钥依赖。把代码同步到 GitHub 并运行 Actions 发布新 Release 后，在「日志与设置」填入你的仓库名（格式：用户名/仓库名），点「检查更新」即可检测到新版并跳转下载。',
    },
  ];

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Intro */}
      <section className="space-y-1.5">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          3 步开始使用 RelayBox
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          正式工作区不包含任何假节点或演示数据，所有配置均由你真实添加并保存在本机。
        </p>
      </section>

      {/* 3-step cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {steps.map((item) => (
          <div
            key={item.step}
            className="surface-panel p-5 flex flex-col justify-between gap-4"
          >
            <div className="space-y-2">
              <div className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400">
                STEP {item.step}
              </div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {item.title}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {item.desc}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate(item.target)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline self-start whitespace-nowrap"
            >
              <span>{item.actionLabel}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>

      {/* Key FAQ / Concept Clarification */}
      <section className="surface-panel divide-y divide-slate-200/70 dark:divide-white/[0.06]">
        <div className="px-5 py-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            关键概念与常见问题
          </h3>
        </div>
        {concepts.map((c) => (
          <div key={c.question} className="px-5 py-4 space-y-1.5">
            <div className="text-[13px] font-medium text-slate-900 dark:text-slate-100">
              {c.question}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {c.answer}
            </p>
          </div>
        ))}
      </section>
    </div>
  );
}
