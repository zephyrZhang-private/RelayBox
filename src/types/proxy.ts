export type ProtocolType =
  | 'vless'
  | 'trojan'
  | 'shadowsocks'
  | 'hysteria2'
  | 'tuic'
  | 'wireguard'
  | 'vmess'
  | 'socks'
  | 'http';

export type TransportType = 'tcp' | 'ws' | 'grpc' | 'h2' | 'httpupgrade' | 'quic' | 'udp';

export type EncryptionLayer =
  | 'reality'
  | 'tls13'
  | 'shadowtls_v3'
  | 'ss2022_aes_256'
  | 'chacha20_poly1305'
  | 'wireguard_noise'
  | 'none';

export type HopRole = 'entry' | 'relay' | 'exit';

export type NodeStatus = 'online' | 'degraded' | 'offline' | 'probing';

export interface ProxyNode {
  id: string;
  tag: string;
  name: string;
  region: string;
  countryCode: string;
  protocol: ProtocolType;
  server: string;
  port: number;
  transport: TransportType;
  encryption: EncryptionLayer;
  sni?: string;
  fingerprint?: 'chrome' | 'firefox' | 'safari' | 'random';
  uuidOrKey: string;
  password?: string;
  method?: string;
  publicKey?: string;
  shortId?: string;
  alpn?: string[];
  flow?: string;
  wsPath?: string;
  wsHost?: string;
  grpcServiceName?: string;
  obfsType?: string;
  obfsPassword?: string;
  serverPorts?: string[];
  allowInsecure?: boolean;
  disableSni?: boolean;
  congestionControl?: 'cubic' | 'bbr' | 'new_reno';
  udpRelayMode?: 'native' | 'quic';
  zeroRttHandshake?: boolean;
  muxEnabled: boolean;
  udpSupported: boolean;
  latencyMs: number | null; // null means unreachable / timeout / unprobed
  jitterMs: number;
  lossPercent: number;
  status: NodeStatus;
  lastCheckedAt: string;
  subscriptionId?: string;
  bandwidthUsedGb: number;
  keepAliveMs: number;
  consecutiveFailures: number;
  /** Manually injected fault flag for live failover simulation */
  simulatedFault?: boolean;
  /** Last real probe failure reason (cleared on success) */
  lastError?: string;
  /** Distinguish real sing-box protocol delay vs TCP handshake diagnostic */
  lastProbeKind?: 'protocol' | 'tcp';
  /** Last single-node real download speed test results */
  speedMbps?: number | null;
  speedMBs?: number | null;
  speedTestedAt?: string;
  /** True for built-in placeholder nodes that cannot be connected to */
  isDemo?: boolean;
}

export interface ChainHop {
  id: string;
  role: HopRole;
  nodeId: string;
  backupNodeIds: string[];
  activeNodeId: string;
  paddingEnabled: boolean;
  multiplex: boolean;
  timeoutOverrideMs?: number;
}

export interface FailoverPolicy {
  enabled: boolean;
  probeIntervalSec: number;
  timeoutMs: number;
  failureThreshold: number;
  recoveryThreshold: number;
  cooldownSec: number;
  preferLowJitter: boolean;
}

export interface ProxyChain {
  id: string;
  name: string;
  description: string;
  hops: ChainHop[];
  failover: FailoverPolicy;
  /** When enabled, dynamically builds entry and exit hops from the auto-filtered relay pool */
  useRelayPool?: boolean;
  updatedAt: string;
  isDemo?: boolean;
}

export interface RelayPoolConfig {
  entryPoolIds: string[];
  exitPoolIds: string[];
  /** Automatically filter out offline/faulted nodes from active pool candidates */
  autoFilter: boolean;
  /** Automatically add newly imported/synced subscription nodes into entry pool */
  autoIncludeSubs: boolean;
  /** Automatically add newly added custom nodes into exit pool */
  autoIncludeCustom: boolean;
  /** Lightweight background probe interval in seconds (resource-friendly default: 60s) */
  probeIntervalSec: number;
  /** Max concurrent TCP probes during pool screening (gentle on sockets & CPU) */
  probeConcurrency: number;
  /** Max healthy nodes kept per urltest group in sing-box to minimize RAM/probe overhead */
  maxActivePerPool: number;
  /** Pause background timer probes when the main window is hidden in tray */
  pauseProbeWhenHidden: boolean;
  /** Enable periodic dynamic pool screening in desktop app */
  backgroundProbeEnabled: boolean;
  lastScreenedAt?: string;
}

export interface SubscriptionSource {
  id: string;
  name: string;
  url: string;
  format: 'sing-box' | 'clash-meta' | 'uri-list' | 'base64';
  nodeCount: number;
  autoUpdateHours: number;
  lastSyncedAt: string;
  usedGb: number | null;
  totalGb: number | null;
  uploadGb?: number | null;
  downloadGb?: number | null;
  expiresAt?: string;
  quotaSource?: 'header' | 'manual' | 'unknown';
  rawUserinfo?: string;
  allowInsecure?: boolean;
  isDemo?: boolean;
}

export interface RouteRule {
  id: string;
  name: string;
  matchType: 'domain_suffix' | 'geosite' | 'geoip' | 'process_name' | 'ip_cidr';
  pattern: string;
  action: 'direct' | 'block' | 'chain';
  targetChainId?: string;
  enabled: boolean;
}

export type LogLevel = 'info' | 'failover' | 'warn' | 'error';

export interface LogEntry {
  id: string;
  timestamp: string;
  level: LogLevel;
  component: string;
  message: string;
  detail?: string;
}

export interface TrafficSample {
  timeLabel: string;
  uploadMbps: number;
  downloadMbps: number;
  e2eLatencyMs: number;
}

export type RoutingMode = 'selected' | 'bypass-cn' | 'global';

export interface ClientSettings {
  theme: 'dark' | 'light';
  platform: 'macos' | 'windows';
  routingMode: RoutingMode;
  tunEnabled: boolean;
  tunStack: 'system' | 'gvisor' | 'mixed';
  tunMtu: number;
  mixedPort: number;
  clashApiPort: number;
  strictRoute: boolean;
  dnsRemote: string;
  dnsDirect: string;
  probeUrl: string;
  probeConcurrency: number;
  autoStart: boolean;
  systemProxy: boolean;
  githubRepo?: string;
}

export type NavSection = 'overview' | 'nodes' | 'pool' | 'chains' | 'config' | 'guide' | 'settings';
