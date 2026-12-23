import { EncryptionLayer, ProtocolType, ProxyNode, TransportType } from '../types/proxy';
import { nowTimeStr } from './format';

function safeBase64Decode(input: string): string | null {
  try {
    const normalized = input.trim().replace(/-/g, '+').replace(/_/g, '/');
    const pad = normalized.length % 4;
    const padded = pad ? normalized + '='.repeat(4 - pad) : normalized;
    return decodeURIComponent(escape(atob(padded)));
  } catch {
    try {
      const normalized = input.trim().replace(/-/g, '+').replace(/_/g, '/');
      const pad = normalized.length % 4;
      const padded = pad ? normalized + '='.repeat(4 - pad) : normalized;
      return atob(padded);
    } catch {
      return null;
    }
  }
}

function makeTag(prefix: string, server: string, port: number): string {
  const cleanHost = server.replace(/[^a-zA-Z0-9]/g, '-').slice(0, 12);
  const rand = Math.random().toString(36).slice(2, 6);
  return `${prefix}-${cleanHost}-${port}-${rand}`.toLowerCase();
}

function guessRegion(name: string): { region: string; code: string } {
  const upper = name.toUpperCase();
  if (/香港|HK|HONG/.test(upper)) return { region: '香港', code: 'HK' };
  if (/日本|东京|大阪|JP|TYO|OSA/.test(upper)) return { region: '日本', code: 'JP' };
  if (/新加坡|狮城|SG|SIN/.test(upper)) return { region: '新加坡', code: 'SG' };
  if (/美国|圣何塞|洛杉矶|硅谷|US|SJC|LAX/.test(upper)) return { region: '美国', code: 'US' };
  if (/德国|法兰克福|DE|FRA/.test(upper)) return { region: '德国', code: 'DE' };
  if (/英国|伦敦|UK|GB|LON/.test(upper)) return { region: '英国', code: 'GB' };
  if (/荷兰|阿姆斯特丹|NL|AMS/.test(upper)) return { region: '荷兰', code: 'NL' };
  if (/台湾|TW|TPE/.test(upper)) return { region: '台湾', code: 'TW' };
  if (/韩国|首尔|KR|SEL/.test(upper)) return { region: '韩国', code: 'KR' };
  if (/深圳|上海|北京|广州|CN/.test(upper)) return { region: '中国', code: 'CN' };
  return { region: '国际', code: 'GL' };
}

function parseSingleUri(raw: string, subscriptionId?: string): ProxyNode | null {
  const line = raw.trim();
  if (!line || line.startsWith('#')) return null;

  try {
    if (line.startsWith('vless://')) {
      const url = new URL(line);
      const name = decodeURIComponent(url.hash.slice(1) || `VLESS ${url.hostname}`);
      const params = url.searchParams;
      const security = params.get('security') || 'tls';
      const type = (params.get('type') || 'tcp') as TransportType;
      const encryption: EncryptionLayer = security === 'reality' ? 'reality' : 'tls13';
      const { region, code } = guessRegion(name);

      return {
        id: `node-${crypto.randomUUID().slice(0, 8)}`,
        tag: makeTag('vless', url.hostname, Number(url.port) || 443),
        name,
        region,
        countryCode: code,
        protocol: 'vless',
        server: url.hostname,
        port: Number(url.port) || 443,
        transport: ['tcp', 'ws', 'grpc', 'h2', 'quic', 'udp'].includes(type) ? type : 'tcp',
        encryption,
        sni: params.get('sni') || url.hostname,
        fingerprint: (params.get('fp') as ProxyNode['fingerprint']) || 'chrome',
        uuidOrKey: url.username,
        publicKey: params.get('pbk') || undefined,
        shortId: params.get('sid') || undefined,
        muxEnabled: true,
        udpSupported: true,
        latencyMs: Math.round(28 + Math.random() * 90),
        jitterMs: Number((1.2 + Math.random() * 3.5).toFixed(1)),
        lossPercent: 0,
        status: 'online',
        lastCheckedAt: nowTimeStr(),
        subscriptionId,
        bandwidthUsedGb: 0,
        keepAliveMs: 3200,
        consecutiveFailures: 0,
      };
    }

    if (line.startsWith('trojan://')) {
      const url = new URL(line);
      const name = decodeURIComponent(url.hash.slice(1) || `Trojan ${url.hostname}`);
      const { region, code } = guessRegion(name);
      return {
        id: `node-${crypto.randomUUID().slice(0, 8)}`,
        tag: makeTag('trojan', url.hostname, Number(url.port) || 443),
        name,
        region,
        countryCode: code,
        protocol: 'trojan',
        server: url.hostname,
        port: Number(url.port) || 443,
        transport: (url.searchParams.get('type') as TransportType) || 'tcp',
        encryption: 'tls13',
        sni: url.searchParams.get('sni') || url.hostname,
        uuidOrKey: decodeURIComponent(url.username),
        muxEnabled: true,
        udpSupported: true,
        latencyMs: Math.round(32 + Math.random() * 85),
        jitterMs: Number((1.5 + Math.random() * 3).toFixed(1)),
        lossPercent: 0,
        status: 'online',
        lastCheckedAt: nowTimeStr(),
        subscriptionId,
        bandwidthUsedGb: 0,
        keepAliveMs: 3500,
        consecutiveFailures: 0,
      };
    }

    if (line.startsWith('hysteria2://') || line.startsWith('hy2://')) {
      const normalized = line.replace(/^hy2:\/\//, 'hysteria2://');
      const url = new URL(normalized);
      const name = decodeURIComponent(url.hash.slice(1) || `Hysteria2 ${url.hostname}`);
      const { region, code } = guessRegion(name);
      return {
        id: `node-${crypto.randomUUID().slice(0, 8)}`,
        tag: makeTag('hy2', url.hostname, Number(url.port) || 443),
        name,
        region,
        countryCode: code,
        protocol: 'hysteria2',
        server: url.hostname,
        port: Number(url.port) || 443,
        transport: 'quic',
        encryption: 'tls13',
        sni: url.searchParams.get('sni') || url.hostname,
        alpn: ['h3'],
        uuidOrKey: decodeURIComponent(url.username),
        muxEnabled: false,
        udpSupported: true,
        latencyMs: Math.round(25 + Math.random() * 75),
        jitterMs: Number((1.1 + Math.random() * 2.8).toFixed(1)),
        lossPercent: 0,
        status: 'online',
        lastCheckedAt: nowTimeStr(),
        subscriptionId,
        bandwidthUsedGb: 0,
        keepAliveMs: 2800,
        consecutiveFailures: 0,
      };
    }

    if (line.startsWith('ss://')) {
      const withoutScheme = line.slice(5);
      const hashIdx = withoutScheme.indexOf('#');
      const name =
        hashIdx >= 0
          ? decodeURIComponent(withoutScheme.slice(hashIdx + 1))
          : 'Shadowsocks 节点';
      const core = hashIdx >= 0 ? withoutScheme.slice(0, hashIdx) : withoutScheme;
      let method = '2022-blake3-aes-256-gcm';
      let password = '';
      let hostPort = '';

      if (core.includes('@')) {
        const [cred, addr] = core.split('@');
        hostPort = addr.split('?')[0];
        const decodedCred = cred.includes(':') ? cred : safeBase64Decode(cred) || cred;
        const colonIdx = decodedCred.indexOf(':');
        if (colonIdx > 0) {
          method = decodedCred.slice(0, colonIdx);
          password = decodedCred.slice(colonIdx + 1);
        }
      } else {
        const decoded = safeBase64Decode(core.split('?')[0]);
        if (decoded && decoded.includes('@')) {
          const [cred, addr] = decoded.split('@');
          hostPort = addr;
          const colonIdx = cred.indexOf(':');
          if (colonIdx > 0) {
            method = cred.slice(0, colonIdx);
            password = cred.slice(colonIdx + 1);
          }
        }
      }

      const [server, portStr] = hostPort.split(':');
      if (!server) return null;
      const port = Number(portStr) || 8388;
      const { region, code } = guessRegion(name);
      const is2022 = method.includes('2022');

      return {
        id: `node-${crypto.randomUUID().slice(0, 8)}`,
        tag: makeTag('ss', server, port),
        name,
        region,
        countryCode: code,
        protocol: 'shadowsocks',
        server,
        port,
        transport: 'tcp',
        encryption: is2022 ? 'ss2022_aes_256' : 'chacha20_poly1305',
        method,
        uuidOrKey: password || 'generated-key',
        muxEnabled: true,
        udpSupported: true,
        latencyMs: Math.round(18 + Math.random() * 65),
        jitterMs: Number((1.0 + Math.random() * 2.4).toFixed(1)),
        lossPercent: 0,
        status: 'online',
        lastCheckedAt: nowTimeStr(),
        subscriptionId,
        bandwidthUsedGb: 0,
        keepAliveMs: 3600,
        consecutiveFailures: 0,
      };
    }

    if (line.startsWith('vmess://')) {
      const jsonStr = safeBase64Decode(line.slice(8));
      if (!jsonStr) return null;
      const obj = JSON.parse(jsonStr) as Record<string, string | number>;
      const server = String(obj.add || '');
      if (!server) return null;
      const port = Number(obj.port) || 443;
      const name = String(obj.ps || `VMess ${server}`);
      const { region, code } = guessRegion(name);
      return {
        id: `node-${crypto.randomUUID().slice(0, 8)}`,
        tag: makeTag('vmess', server, port),
        name,
        region,
        countryCode: code,
        protocol: 'vmess',
        server,
        port,
        transport: (String(obj.net || 'tcp') as TransportType) || 'tcp',
        encryption: 'tls13',
        sni: String(obj.sni || obj.host || server),
        uuidOrKey: String(obj.id || ''),
        muxEnabled: true,
        udpSupported: true,
        latencyMs: Math.round(45 + Math.random() * 95),
        jitterMs: Number((2.0 + Math.random() * 4).toFixed(1)),
        lossPercent: 0,
        status: 'online',
        lastCheckedAt: nowTimeStr(),
        subscriptionId,
        bandwidthUsedGb: 0,
        keepAliveMs: 3000,
        consecutiveFailures: 0,
      };
    }

    if (line.startsWith('tuic://')) {
      const url = new URL(line);
      const name = decodeURIComponent(url.hash.slice(1) || `TUIC ${url.hostname}`);
      const { region, code } = guessRegion(name);
      return {
        id: `node-${crypto.randomUUID().slice(0, 8)}`,
        tag: makeTag('tuic', url.hostname, Number(url.port) || 443),
        name,
        region,
        countryCode: code,
        protocol: 'tuic',
        server: url.hostname,
        port: Number(url.port) || 443,
        transport: 'quic',
        encryption: 'tls13',
        sni: url.searchParams.get('sni') || url.hostname,
        alpn: ['h3'],
        uuidOrKey: url.username,
        password: decodeURIComponent(url.password),
        muxEnabled: false,
        udpSupported: true,
        latencyMs: Math.round(40 + Math.random() * 90),
        jitterMs: Number((1.8 + Math.random() * 3.5).toFixed(1)),
        lossPercent: 0,
        status: 'online',
        lastCheckedAt: nowTimeStr(),
        subscriptionId,
        bandwidthUsedGb: 0,
        keepAliveMs: 2900,
        consecutiveFailures: 0,
      };
    }
  } catch {
    return null;
  }

  return null;
}

export interface ParseSubscriptionResult {
  nodes: ProxyNode[];
  detectedFormat: 'sing-box' | 'uri-list' | 'base64';
  errors: string[];
}

/**
 * Parses share links (vless/vmess/trojan/ss/hysteria2/tuic), Base64 payloads,
 * or sing-box JSON outbounds directly on the client side.
 */
export function parseSubscriptionPayload(
  rawInput: string,
  subscriptionId?: string,
): ParseSubscriptionResult {
  const input = rawInput.trim();
  const errors: string[] = [];

  if (!input) {
    return { nodes: [], detectedFormat: 'uri-list', errors: ['输入内容为空'] };
  }

  // Try sing-box JSON first
  if (input.startsWith('{') || input.startsWith('[')) {
    try {
      const parsed = JSON.parse(input);
      const outbounds: Array<Record<string, unknown>> = Array.isArray(parsed)
        ? parsed
        : parsed.outbounds || [];
      const nodes: ProxyNode[] = [];
      const supported: ProtocolType[] = [
        'vless',
        'trojan',
        'shadowsocks',
        'hysteria2',
        'tuic',
        'wireguard',
        'vmess',
      ];
      for (const ob of outbounds) {
        const type = String(ob.type || '') as ProtocolType;
        if (!supported.includes(type) || !ob.server) continue;
        const name = String(ob.tag || `${type}-${ob.server}`);
        const { region, code } = guessRegion(name);
        nodes.push({
          id: `node-${crypto.randomUUID().slice(0, 8)}`,
          tag: String(ob.tag || makeTag(type, String(ob.server), Number(ob.server_port) || 443)),
          name,
          region,
          countryCode: code,
          protocol: type,
          server: String(ob.server),
          port: Number(ob.server_port) || 443,
          transport: (type === 'hysteria2' || type === 'tuic' ? 'quic' : 'tcp') as TransportType,
          encryption: type === 'wireguard' ? 'wireguard_noise' : type === 'shadowsocks' ? 'ss2022_aes_256' : 'tls13',
          uuidOrKey: String(ob.uuid || ob.password || ''),
          method: ob.method ? String(ob.method) : undefined,
          muxEnabled: type !== 'hysteria2' && type !== 'tuic' && type !== 'wireguard',
          udpSupported: true,
          latencyMs: Math.round(30 + Math.random() * 80),
          jitterMs: Number((1.5 + Math.random() * 3).toFixed(1)),
          lossPercent: 0,
          status: 'online',
          lastCheckedAt: nowTimeStr(),
          subscriptionId,
          bandwidthUsedGb: 0,
          keepAliveMs: 3200,
          consecutiveFailures: 0,
        });
      }
      if (nodes.length > 0) {
        return { nodes, detectedFormat: 'sing-box', errors };
      }
      errors.push('JSON 中未找到有效的代理 outbounds 节点');
    } catch {
      errors.push('JSON 格式解析失败，请检查括号与引号');
    }
    return { nodes: [], detectedFormat: 'sing-box', errors };
  }

  // Try raw URI list
  let lines = input.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let detectedFormat: 'uri-list' | 'base64' = 'uri-list';

  const hasUriScheme = lines.some((l) =>
    /^(vless|vmess|trojan|ss|hysteria2|hy2|tuic):\/\//.test(l),
  );

  if (!hasUriScheme && lines.length === 1 && !lines[0].includes(' ')) {
    const decoded = safeBase64Decode(lines[0]);
    if (decoded) {
      lines = decoded.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      detectedFormat = 'base64';
    }
  }

  const nodes: ProxyNode[] = [];
  for (const line of lines) {
    const node = parseSingleUri(line, subscriptionId);
    if (node) {
      nodes.push(node);
    } else if (!line.startsWith('#')) {
      errors.push(`无法识别的行：${line.slice(0, 42)}${line.length > 42 ? '...' : ''}`);
    }
  }

  return { nodes, detectedFormat, errors };
}

export const SAMPLE_SUBSCRIPTION_PRESETS = [
  {
    id: 'preset-ap',
    label: '亚太 Reality / HY2 示例包 (3 节点)',
    url: 'https://demo.relaybox.local/sub/ap-reality',
    payload: [
      'vless://a1b2c3d4-e5f6-4789-9012-3456789abcde@hk-edge-03.example.net:443?encryption=none&security=reality&sni=www.apple.com&fp=safari&pbk=k9L2mN5pQ8rT1vW4xY7zA0bC3dE6fG9hJ2kL5mN8pQ1&sid=12ab34cd&type=tcp#香港 Reality 专线 03',
      'hysteria2://hy2_kr_demo_secret@kr-sel-01.example.net:443?sni=kr.example.net#韩国首尔 HY2 高速',
      'vless://f9e8d7c6-b5a4-4321-8765-fedcba987654@tw-tpe-02.example.net:443?encryption=none&security=tls&sni=tw.example.net&type=grpc#台湾台北 gRPC 出口',
    ].join('\n'),
  },
  {
    id: 'preset-base64',
    label: 'SS-2022 + Trojan Base64 示例 (2 节点)',
    url: 'https://demo.relaybox.local/sub/b64-bundle',
    payload: btoa(
      unescape(
        encodeURIComponent(
          [
            'ss://MjAyMi1ibGFrZTMtYWVzLTI1Ni1nY206ZGVtbzIwMjJrZXlmb3JyZWxheWJveDEyMzQ1Njc4OTA=@sg-entry-05.example.net:8388#新加坡 SS-2022 入口',
            'trojan://demo_trojan_pass_2026@us-lax-02.example.org:443?sni=lax.example.org#美国洛杉矶 Trojan 落地',
          ].join('\n'),
        ),
      ),
    ),
  },
];
