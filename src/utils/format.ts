import { EncryptionLayer, HopRole, ProtocolType } from '../types/proxy';

export const PROTOCOL_LABELS: Record<ProtocolType, string> = {
  vless: 'VLESS',
  trojan: 'Trojan',
  shadowsocks: 'SS-2022',
  hysteria2: 'Hysteria2',
  tuic: 'TUIC v5',
  wireguard: 'WireGuard',
  vmess: 'VMess',
  socks: 'SOCKS5',
  http: 'HTTP 代理',
};

export const ENCRYPTION_LABELS: Record<EncryptionLayer, string> = {
  reality: 'Reality + TLS 1.3',
  tls13: 'TLS 1.3',
  shadowtls_v3: 'ShadowTLS v3',
  ss2022_aes_256: 'AES-256-GCM (2022)',
  chacha20_poly1305: 'ChaCha20-Poly1305',
  wireguard_noise: 'Noise IKpsk2',
  none: '无额外加密 (本地/明文)',
};

export const ROLE_LABELS: Record<HopRole, string> = {
  entry: '前置入口',
  relay: '加密中继',
  exit: '落地出口',
};

export function formatLatency(ms: number | null): string {
  if (ms === null || Number.isNaN(ms)) return '超时';
  return `${Math.round(ms)} ms`;
}

export function formatSpeed(mbps: number): string {
  if (mbps < 1) return `${Math.round(mbps * 1000)} Kbps`;
  if (mbps >= 1000) return `${(mbps / 1000).toFixed(2)} Gbps`;
  return `${mbps.toFixed(1)} Mbps`;
}

export function formatBytesGb(gb: number): string {
  if (!Number.isFinite(gb) || gb < 0) return '0 MB';
  if (gb === 0) return '0 GB';
  if (gb < 1) return `${(gb * 1024).toFixed(1).replace(/\.0$/, '')} MB`;
  if (gb >= 1024) return `${(gb / 1024).toFixed(2)} TB`;
  return `${gb.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1')} GB`;
}

export function nowTimeStr(): string {
  return new Date().toTimeString().slice(0, 8);
}

export function latencyTone(ms: number | null): 'good' | 'warn' | 'bad' {
  if (ms === null) return 'bad';
  if (ms <= 75) return 'good';
  if (ms <= 145) return 'warn';
  return 'bad';
}
