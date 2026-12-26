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

function safeDecodeUriComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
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

function normalizeServerPorts(raw?: string | string[]): string[] | undefined {
  if (!raw) return undefined;
  const items = Array.isArray(raw) ? raw : String(raw).split(',');
  const cleaned = items
    .map((s) => s.trim().replace(/-/g, ':'))
    .filter((s) => /^\d+(:\d+)?$/.test(s))
    .map((s) => (s.includes(':') ? s : `${s}:${s}`));
  return cleaned.length > 0 ? cleaned : undefined;
}

function normalizeCongestionControl(
  raw?: string | null,
): 'cubic' | 'bbr' | 'new_reno' | undefined {
  if (!raw) return undefined;
  const v = raw.trim().toLowerCase().replace(/-/g, '_');
  if (v === 'bbr' || v === 'cubic' || v === 'new_reno') return v;
  return undefined;
}

function normalizeUdpRelayMode(raw?: string | null): 'native' | 'quic' | undefined {
  if (!raw) return undefined;
  const v = raw.trim().toLowerCase();
  if (v === 'native' || v === 'quic') return v;
  return undefined;
}

function stripIpv6Brackets(host: string): string {
  return host.replace(/^\[|\]$/g, '').trim();
}

function parseBoolParam(val: string | null | undefined): boolean {
  if (!val) return false;
  const s = val.trim().toLowerCase();
  return s === '1' || s === 'true' || s === 'yes';
}

function normalizeTransport(raw?: string | null): TransportType {
  const t = (raw || 'tcp').trim().toLowerCase();
  if (t === 'http') return 'h2';
  if (t === 'httpupgrade') return 'httpupgrade';
  return (['tcp', 'ws', 'grpc', 'h2', 'quic', 'udp'] as TransportType[]).includes(
    t as TransportType,
  )
    ? (t as TransportType)
    : 'tcp';
}

function parseSingleUri(raw: string, subscriptionId?: string): ProxyNode | null {
  const line = raw.trim();
  if (!line || line.startsWith('#')) return null;

  try {
    if (line.startsWith('vless://')) {
      const url = new URL(line);
      const name = safeDecodeUriComponent(url.hash.slice(1) || `VLESS ${url.hostname}`);
      const params = url.searchParams;
      const security = (params.get('security') || 'tls').toLowerCase();
      const transport = normalizeTransport(params.get('type'));
      const encryption: EncryptionLayer =
        security === 'reality' ? 'reality' : security === 'none' ? 'none' : 'tls13';
      const flow = params.get('flow') || undefined;
      const alpnParam = params.get('alpn');
      const wsHost = params.get('host') || undefined;
      const sniParam =
        params.get('sni') || params.get('peer') || params.get('servername') || undefined;
      const allowInsecure =
        parseBoolParam(params.get('allowInsecure')) ||
        parseBoolParam(params.get('allow_insecure')) ||
        parseBoolParam(params.get('insecure')) ||
        parseBoolParam(params.get('skip-cert-verify'));
      const { region, code } = guessRegion(name);

      const host = stripIpv6Brackets(url.hostname);
      return {
        id: `node-${crypto.randomUUID().slice(0, 8)}`,
        tag: makeTag('vless', host, Number(url.port) || 443),
        name,
        region,
        countryCode: code,
        protocol: 'vless',
        server: host,
        port: Number(url.port) || 443,
        transport,
        encryption,
        sni: sniParam || wsHost || (encryption !== 'none' ? host : undefined),
        fingerprint:
          (params.get('fp') as ProxyNode['fingerprint']) ||
          (encryption === 'reality' ? 'chrome' : undefined),
        uuidOrKey: safeDecodeUriComponent(url.username),
        publicKey: params.get('pbk') || undefined,
        shortId: params.get('sid') || undefined,
        alpn: alpnParam ? alpnParam.split(',').map((s) => s.trim()).filter(Boolean) : undefined,
        flow,
        wsPath: params.get('path') || undefined,
        wsHost,
        grpcServiceName: params.get('serviceName') || undefined,
        allowInsecure: allowInsecure || undefined,
        muxEnabled: false,
        udpSupported: true,
        latencyMs: null,
        jitterMs: 0,
        lossPercent: 0,
        status: 'online',
        lastCheckedAt: nowTimeStr(),
        subscriptionId,
        bandwidthUsedGb: 0,
        keepAliveMs: 3200,
        consecutiveFailures: 0,
        isDemo: false,
      };
    }

    if (line.startsWith('trojan://')) {
      const url = new URL(line);
      const name = safeDecodeUriComponent(url.hash.slice(1) || `Trojan ${url.hostname}`);
      const { region, code } = guessRegion(name);
      const params = url.searchParams;
      const alpnParam = params.get('alpn');
      const wsHost = params.get('host') || undefined;
      const sniParam =
        params.get('sni') || params.get('peer') || params.get('servername') || undefined;
      const allowInsecure =
        parseBoolParam(params.get('allowInsecure')) ||
        parseBoolParam(params.get('allow_insecure')) ||
        parseBoolParam(params.get('insecure')) ||
        parseBoolParam(params.get('skip-cert-verify'));
      const host = stripIpv6Brackets(url.hostname);
      return {
        id: `node-${crypto.randomUUID().slice(0, 8)}`,
        tag: makeTag('trojan', host, Number(url.port) || 443),
        name,
        region,
        countryCode: code,
        protocol: 'trojan',
        server: host,
        port: Number(url.port) || 443,
        transport: normalizeTransport(params.get('type')),
        encryption: params.get('security') === 'none' ? 'none' : 'tls13',
        sni: sniParam || wsHost || host,
        fingerprint: (params.get('fp') as ProxyNode['fingerprint']) || undefined,
        alpn: alpnParam ? alpnParam.split(',').map((s) => s.trim()).filter(Boolean) : undefined,
        wsPath: params.get('path') || undefined,
        wsHost,
        grpcServiceName: params.get('serviceName') || undefined,
        allowInsecure: allowInsecure || undefined,
        uuidOrKey: safeDecodeUriComponent(url.username),
        muxEnabled: false,
        udpSupported: true,
        latencyMs: null,
        jitterMs: 0,
        lossPercent: 0,
        status: 'online',
        lastCheckedAt: nowTimeStr(),
        subscriptionId,
        bandwidthUsedGb: 0,
        keepAliveMs: 3500,
        consecutiveFailures: 0,
        isDemo: false,
      };
    }

    if (line.startsWith('hysteria2://') || line.startsWith('hy2://')) {
      const normalized = line.replace(/^hy2:\/\//, 'hysteria2://');
      const url = new URL(normalized);
      const name = safeDecodeUriComponent(url.hash.slice(1) || `Hysteria2 ${url.hostname}`);
      const { region, code } = guessRegion(name);
      const params = url.searchParams;
      const allowInsecure =
        parseBoolParam(params.get('insecure')) ||
        parseBoolParam(params.get('allowInsecure')) ||
        parseBoolParam(params.get('allow_insecure')) ||
        parseBoolParam(params.get('skip-cert-verify'));
      const userPart = safeDecodeUriComponent(url.username);
      const passPart = url.password ? safeDecodeUriComponent(url.password) : '';
      const fullPassword = passPart ? `${userPart}:${passPart}` : userPart;
      const obfsType = params.get('obfs') || undefined;
      const obfsPassword = params.get('obfs-password') || undefined;
      const serverPorts = normalizeServerPorts(params.get('mport') || undefined);
      const host = stripIpv6Brackets(url.hostname);
      return {
        id: `node-${crypto.randomUUID().slice(0, 8)}`,
        tag: makeTag('hy2', host, Number(url.port) || 443),
        name,
        region,
        countryCode: code,
        protocol: 'hysteria2',
        server: host,
        port: Number(url.port) || 443,
        transport: 'quic',
        encryption: 'tls13',
        sni:
          params.get('sni') ||
          params.get('peer') ||
          params.get('servername') ||
          host,
        alpn: params.get('alpn')
          ? params.get('alpn')!.split(',').map((s) => s.trim()).filter(Boolean)
          : ['h3'],
        obfsType: obfsType && obfsType !== 'none' ? obfsType : undefined,
        obfsPassword,
        serverPorts,
        allowInsecure: allowInsecure || undefined,
        disableSni:
          parseBoolParam(params.get('disable_sni')) ||
          parseBoolParam(params.get('disable-sni')) ||
          undefined,
        uuidOrKey: fullPassword,
        muxEnabled: false,
        udpSupported: true,
        latencyMs: null,
        jitterMs: 0,
        lossPercent: 0,
        status: 'online',
        lastCheckedAt: nowTimeStr(),
        subscriptionId,
        bandwidthUsedGb: 0,
        keepAliveMs: 2800,
        consecutiveFailures: 0,
        isDemo: false,
      };
    }

    if (line.startsWith('ss://')) {
      const withoutScheme = line.slice(5);
      const hashIdx = withoutScheme.indexOf('#');
      const name =
        hashIdx >= 0
          ? safeDecodeUriComponent(withoutScheme.slice(hashIdx + 1))
          : 'Shadowsocks 节点';
      const core = hashIdx >= 0 ? withoutScheme.slice(0, hashIdx) : withoutScheme;
      let method = '2022-blake3-aes-256-gcm';
      let password = '';
      let hostPort = '';

      if (core.includes('@')) {
        const atIdx = core.lastIndexOf('@');
        const rawCred = safeDecodeUriComponent(core.slice(0, atIdx));
        const addr = core.slice(atIdx + 1);
        hostPort = addr.split('?')[0];
        const decodedCred = rawCred.includes(':') ? rawCred : safeBase64Decode(rawCred) || rawCred;
        const colonIdx = decodedCred.indexOf(':');
        if (colonIdx > 0) {
          method = decodedCred.slice(0, colonIdx);
          password = decodedCred.slice(colonIdx + 1);
        }
      } else {
        const decoded = safeBase64Decode(core.split('?')[0]);
        if (decoded && decoded.includes('@')) {
          const atIdx = decoded.lastIndexOf('@');
          const cred = decoded.slice(0, atIdx);
          const addr = decoded.slice(atIdx + 1);
          hostPort = addr;
          const colonIdx = cred.indexOf(':');
          if (colonIdx > 0) {
            method = cred.slice(0, colonIdx);
            password = cred.slice(colonIdx + 1);
          }
        }
      }

      let server = '';
      let port = 8388;
      const cleanedHostPort = hostPort.replace(/\/$/, '');
      const ipv6Match = cleanedHostPort.match(/^\[([^\]]+)\]:(\d+)$/);
      if (ipv6Match) {
        server = ipv6Match[1];
        port = Number(ipv6Match[2]) || 8388;
      } else {
        const lastColon = cleanedHostPort.lastIndexOf(':');
        if (lastColon > 0) {
          server = cleanedHostPort.slice(0, lastColon);
          port = Number(cleanedHostPort.slice(lastColon + 1)) || 8388;
        } else {
          server = cleanedHostPort;
        }
      }
      if (!server) return null;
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
        muxEnabled: false,
        udpSupported: true,
        latencyMs: null,
        jitterMs: 0,
        lossPercent: 0,
        status: 'online',
        lastCheckedAt: nowTimeStr(),
        subscriptionId,
        bandwidthUsedGb: 0,
        keepAliveMs: 3600,
        consecutiveFailures: 0,
        isDemo: false,
      };
    }

    if (line.startsWith('vmess://')) {
      const jsonStr = safeBase64Decode(line.slice(8));
      if (!jsonStr) return null;
      const obj = JSON.parse(jsonStr) as Record<string, string | number | boolean>;
      const server = stripIpv6Brackets(String(obj.add || ''));
      if (!server) return null;
      const port = Number(obj.port) || 443;
      const name = String(obj.ps || `VMess ${server}`);
      const { region, code } = guessRegion(name);
      const tlsVal = String(obj.tls ?? '').trim().toLowerCase();
      const tlsEnabled = tlsVal === 'tls' || tlsVal === 'true' || tlsVal === '1';
      const transport = normalizeTransport(String(obj.net || 'tcp'));
      const alpnStr = obj.alpn ? String(obj.alpn) : '';
      return {
        id: `node-${crypto.randomUUID().slice(0, 8)}`,
        tag: makeTag('vmess', server, port),
        name,
        region,
        countryCode: code,
        protocol: 'vmess',
        server,
        port,
        transport,
        encryption: tlsEnabled ? 'tls13' : 'none',
        sni: obj.sni ? String(obj.sni) : obj.host ? String(obj.host) : tlsEnabled ? server : undefined,
        fingerprint: obj.fp ? (String(obj.fp) as ProxyNode['fingerprint']) : undefined,
        alpn: alpnStr ? alpnStr.split(',').map((s) => s.trim()).filter(Boolean) : undefined,
        wsPath: obj.path && transport !== 'grpc' ? String(obj.path) : undefined,
        wsHost: obj.host ? String(obj.host) : undefined,
        grpcServiceName: transport === 'grpc' && obj.path ? String(obj.path) : undefined,
        allowInsecure:
          parseBoolParam(String(obj.allowInsecure ?? '')) ||
          parseBoolParam(String(obj.allow_insecure ?? '')) ||
          parseBoolParam(String(obj.insecure ?? '')) ||
          undefined,
        uuidOrKey: String(obj.id || ''),
        muxEnabled: false,
        udpSupported: true,
        latencyMs: null,
        jitterMs: 0,
        lossPercent: 0,
        status: 'online',
        lastCheckedAt: nowTimeStr(),
        subscriptionId,
        bandwidthUsedGb: 0,
        keepAliveMs: 3000,
        consecutiveFailures: 0,
        isDemo: false,
      };
    }

    if (line.startsWith('tuic://')) {
      const url = new URL(line);
      const name = safeDecodeUriComponent(url.hash.slice(1) || `TUIC ${url.hostname}`);
      const { region, code } = guessRegion(name);
      const host = stripIpv6Brackets(url.hostname);
      const rawUser = safeDecodeUriComponent(url.username);
      let tuicUuid = rawUser;
      let tuicPassword = safeDecodeUriComponent(url.password);
      if (!tuicPassword && rawUser.includes(':')) {
        const idx = rawUser.indexOf(':');
        tuicUuid = rawUser.slice(0, idx);
        tuicPassword = rawUser.slice(idx + 1);
      }
      return {
        id: `node-${crypto.randomUUID().slice(0, 8)}`,
        tag: makeTag('tuic', host, Number(url.port) || 443),
        name,
        region,
        countryCode: code,
        protocol: 'tuic',
        server: host,
        port: Number(url.port) || 443,
        transport: 'quic',
        encryption: 'tls13',
        sni:
          url.searchParams.get('sni') ||
          url.searchParams.get('peer') ||
          url.searchParams.get('servername') ||
          host,
        alpn: url.searchParams.get('alpn')
          ? url.searchParams.get('alpn')!.split(',').map((s) => s.trim()).filter(Boolean)
          : ['h3'],
        allowInsecure:
          parseBoolParam(url.searchParams.get('allow_insecure')) ||
          parseBoolParam(url.searchParams.get('allowInsecure')) ||
          parseBoolParam(url.searchParams.get('insecure')) ||
          parseBoolParam(url.searchParams.get('skip-cert-verify')) ||
          undefined,
        disableSni:
          parseBoolParam(url.searchParams.get('disable_sni')) ||
          parseBoolParam(url.searchParams.get('disable-sni')) ||
          undefined,
        congestionControl: normalizeCongestionControl(
          url.searchParams.get('congestion_control') ||
            url.searchParams.get('congestion-controller'),
        ),
        udpRelayMode: normalizeUdpRelayMode(
          url.searchParams.get('udp_relay_mode') ||
            url.searchParams.get('udp-relay-mode'),
        ),
        zeroRttHandshake:
          parseBoolParam(url.searchParams.get('zero_rtt_handshake')) ||
          parseBoolParam(url.searchParams.get('reduce_rtt')) ||
          parseBoolParam(url.searchParams.get('reduce-rtt')) ||
          undefined,
        uuidOrKey: tuicUuid,
        password: tuicPassword,
        muxEnabled: false,
        udpSupported: true,
        latencyMs: null,
        jitterMs: 0,
        lossPercent: 0,
        status: 'online',
        lastCheckedAt: nowTimeStr(),
        subscriptionId,
        bandwidthUsedGb: 0,
        keepAliveMs: 2900,
        consecutiveFailures: 0,
        isDemo: false,
      };
    }
  } catch {
    return null;
  }

  return null;
}

export interface ParsedUserinfo {
  uploadBytes: number;
  downloadBytes: number;
  usedBytes: number;
  totalBytes: number | null;
  uploadGb: number;
  downloadGb: number;
  usedGb: number;
  totalGb: number | null;
  expiresAt?: string;
  rawHeader: string;
}

const BYTES_PER_GIB = 1024 * 1024 * 1024;

function formatUnixExpire(raw: number): string | undefined {
  if (!Number.isFinite(raw) || raw <= 0) return undefined;
  const ms = raw > 1e12 ? raw : raw * 1000;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return undefined;
  return d.toISOString().slice(0, 10);
}

/**
 * Parses standard Subscription-Userinfo header returned by panels (V2Board/Xboard/SSPanel/3x-ui/Marzban):
 * e.g. "upload=123456; download=789012; total=107374182400; expire=1767225600"
 */
export function parseSubscriptionUserinfo(rawInput?: string | null): ParsedUserinfo | null {
  if (!rawInput) return null;
  const cleaned = rawInput
    .replace(/^subscription-userinfo\s*:\s*/i, '')
    .trim();
  if (!cleaned) return null;

  const kv: Record<string, number> = {};
  for (const part of cleaned.split(/[;,]/)) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim().toLowerCase();
    const val = Number(part.slice(eq + 1).trim());
    if (Number.isFinite(val) && val >= 0) {
      kv[key] = val;
    }
  }

  const hasAnyQuotaKey =
    'upload' in kv || 'download' in kv || 'total' in kv || 'expire' in kv;
  if (!hasAnyQuotaKey) return null;

  const uploadBytes = kv.upload ?? 0;
  const downloadBytes = kv.download ?? 0;
  const usedBytes = uploadBytes + downloadBytes;
  const totalBytes = typeof kv.total === 'number' && kv.total > 0 ? kv.total : null;

  return {
    uploadBytes,
    downloadBytes,
    usedBytes,
    totalBytes,
    uploadGb: uploadBytes / BYTES_PER_GIB,
    downloadGb: downloadBytes / BYTES_PER_GIB,
    usedGb: usedBytes / BYTES_PER_GIB,
    totalGb: totalBytes !== null ? totalBytes / BYTES_PER_GIB : null,
    expiresAt: typeof kv.expire === 'number' ? formatUnixExpire(kv.expire) : undefined,
    rawHeader: cleaned,
  };
}

export function decodeProfileTitle(rawTitle?: string | null): string | undefined {
  if (!rawTitle) return undefined;
  const trimmed = rawTitle.trim();
  if (!trimmed) return undefined;
  if (trimmed.toLowerCase().startsWith('base64:')) {
    const decoded = safeBase64Decode(trimmed.slice(7));
    if (decoded) return decoded.trim();
  }
  return trimmed;
}

export function parseContentDispositionFilename(rawHeader?: string | null): string | undefined {
  if (!rawHeader) return undefined;
  const utf8Match = rawHeader.match(/filename\*\s*=\s*(?:UTF-8''|utf-8'')([^;\r\n]+)/);
  if (utf8Match) {
    try {
      return decodeURIComponent(utf8Match[1].trim().replace(/^["']|["']$/g, ''));
    } catch {
      return utf8Match[1].trim();
    }
  }
  const plainMatch = rawHeader.match(/filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;\r\n]+)/i);
  const candidate = (plainMatch?.[1] || plainMatch?.[2] || '').trim();
  return candidate || undefined;
}

export interface ExtractedHttpResponse {
  body: string;
  userinfo?: string;
  profileTitle?: string;
  updateIntervalHours?: number;
  contentDisposition?: string;
}

/**
 * Automatically strips HTTP response headers when a user pastes output from `curl -i -L ...`
 * (handles multiple redirect header blocks by reading headers from the final response).
 */
export function extractHttpHeadersAndBody(rawInput: string): ExtractedHttpResponse {
  const input = rawInput.trimStart();
  if (!/^HTTP\/\d(?:\.\d)?\s+\d{3}/i.test(input)) {
    return { body: rawInput };
  }

  let rest = input;
  const headers = new Map<string, string>();
  while (/^HTTP\/\d(?:\.\d)?\s+\d{3}/i.test(rest)) {
    const splitMatch = rest.match(/\r?\n\r?\n/);
    if (!splitMatch || splitMatch.index === undefined) {
      break;
    }
    const headerBlock = rest.slice(0, splitMatch.index);
    const nextRest = rest.slice(splitMatch.index + splitMatch[0].length);
    headers.clear();
    for (const line of headerBlock.split(/\r?\n/).slice(1)) {
      const colon = line.indexOf(':');
      if (colon <= 0) continue;
      headers.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim());
    }
    rest = nextRest.trimStart();
  }

  const intervalRaw = headers.get('profile-update-interval');
  const intervalNum = intervalRaw ? Number(intervalRaw) : NaN;

  return {
    body: rest,
    userinfo: headers.get('subscription-userinfo') || undefined,
    profileTitle: headers.get('profile-title') || undefined,
    updateIntervalHours:
      Number.isFinite(intervalNum) && intervalNum > 0 && intervalNum <= 720
        ? intervalNum
        : undefined,
    contentDisposition: headers.get('content-disposition') || undefined,
  };
}

export interface ParseSubscriptionResult {
  nodes: ProxyNode[];
  detectedFormat: 'sing-box' | 'clash-meta' | 'uri-list' | 'base64';
  errors: string[];
  skippedCount: number;
  extractedMeta?: {
    userinfo?: ParsedUserinfo | null;
    profileTitle?: string;
    updateIntervalHours?: number;
  };
}

function stripYamlInlineComment(val: string): string {
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < val.length; i += 1) {
    const ch = val[i];
    const prev = i > 0 ? val[i - 1] : '';
    if (quote) {
      if (ch === quote && prev !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '#' && (i === 0 || /\s/.test(prev))) {
      return val.slice(0, i).trim();
    }
  }
  return val.trim();
}

function unquoteYaml(val: string): string {
  const s = stripYamlInlineComment(val);
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    return s.slice(1, -1);
  }
  return s;
}

function splitTopLevelComma(input: string): string[] {
  const parts: string[] = [];
  let buf = '';
  let braceDepth = 0;
  let bracketDepth = 0;
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const prev = i > 0 ? input[i - 1] : '';
    if (quote) {
      buf += ch;
      if (ch === quote && prev !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      buf += ch;
      continue;
    }
    if (ch === '{') braceDepth += 1;
    else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);
    else if (ch === '[') bracketDepth += 1;
    else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === ',' && braceDepth === 0 && bracketDepth === 0) {
      parts.push(buf.trim());
      buf = '';
      continue;
    }
    buf += ch;
  }
  if (buf.trim()) parts.push(buf.trim());
  return parts;
}

function flattenYamlFlowObject(
  raw: string,
  target: Record<string, string>,
  prefix = '',
): void {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return;
  const inner = trimmed.slice(1, -1);
  for (const pair of splitTopLevelComma(inner)) {
    const idx = pair.indexOf(':');
    if (idx <= 0) continue;
    const k = pair.slice(0, idx).trim();
    const v = pair.slice(idx + 1).trim();
    const fullKey = prefix ? `${prefix}.${k}` : k;
    if (v.startsWith('{') && v.endsWith('}')) {
      flattenYamlFlowObject(v, target, fullKey);
    } else {
      target[fullKey] = unquoteYaml(v);
    }
  }
}

function parseYamlListValue(val: string): string[] | undefined {
  const s = val.trim();
  if (s.startsWith('[') && s.endsWith(']')) {
    const list = splitTopLevelComma(s.slice(1, -1)).map(unquoteYaml).filter(Boolean);
    return list.length > 0 ? list : undefined;
  }
  return s ? [unquoteYaml(s)] : undefined;
}

function parseClashYamlProxies(yaml: string, subscriptionId?: string): ProxyNode[] {
  const nodes: ProxyNode[] = [];
  const lines = yaml.split(/\r?\n/);
  let inProxies = false;
  let current: Record<string, string> | null = null;
  let itemIndent = -1;
  let scopeStack: Array<{ indent: number; key: string }> = [];

  const flush = () => {
    if (!current) return;
    const rawType = (current.type || '').toLowerCase();
    const mappedType: ProtocolType | null =
      rawType === 'ss' || rawType === 'shadowsocks'
        ? 'shadowsocks'
        : rawType === 'hy2' || rawType === 'hysteria2'
          ? 'hysteria2'
          : (['vless', 'vmess', 'trojan', 'tuic', 'wireguard'] as ProtocolType[]).includes(
                rawType as ProtocolType,
              )
            ? (rawType as ProtocolType)
            : null;
    const server = current.server ? stripIpv6Brackets(current.server) : '';
    const port = Number(current.port) || 443;
    if (mappedType && server) {
      const name = current.name || `${mappedType}-${server}`;
      const { region, code } = guessRegion(name);
      const transport: TransportType =
        mappedType === 'hysteria2' || mappedType === 'tuic'
          ? 'quic'
          : mappedType === 'wireguard'
            ? 'udp'
            : normalizeTransport(current.network);

      const method = current.cipher || current.method;
      const publicKey =
        current['reality-opts.public-key'] || current['public-key'] || undefined;
      const shortId =
        current['reality-opts.short-id'] || current['short-id'] || undefined;
      const tlsExplicitTrue = current.tls === 'true' || current.tls === '1';
      const tlsDisabled =
        mappedType !== 'hysteria2' &&
        mappedType !== 'tuic' &&
        mappedType !== 'trojan' &&
        (mappedType === 'vmess' || mappedType === 'vless'
          ? !tlsExplicitTrue && !publicKey && !parseBoolParam(current.reality)
          : current.tls === 'false');
      const encryption: EncryptionLayer =
        mappedType === 'wireguard'
          ? 'wireguard_noise'
          : mappedType === 'shadowsocks'
            ? method && method.includes('2022')
              ? 'ss2022_aes_256'
              : 'chacha20_poly1305'
            : publicKey || parseBoolParam(current.reality)
              ? 'reality'
              : tlsDisabled
                ? 'none'
                : 'tls13';

      const parsedAlpn = current.alpn ? parseYamlListValue(current.alpn) : undefined;
      const wsHost =
        current['ws-opts.headers.Host'] ||
        current['ws-opts.headers.host'] ||
        current['h2-opts.host'] ||
        current['http-opts.headers.Host'] ||
        current['http-opts.headers.host'] ||
        current.Host ||
        current.host ||
        undefined;
      const normalizedWsHost = wsHost
        ? parseYamlListValue(wsHost)?.[0] || wsHost
        : undefined;
      const rawWsPath =
        current['ws-opts.path'] ||
        current['h2-opts.path'] ||
        current['http-opts.path'] ||
        current.path ||
        undefined;
      const wsPath = rawWsPath ? parseYamlListValue(rawWsPath)?.[0] || rawWsPath : undefined;
      const grpcServiceName =
        current['grpc-opts.grpc-service-name'] ||
        current['grpc-service-name'] ||
        current.serviceName ||
        undefined;
      const obfsType =
        mappedType === 'hysteria2'
          ? current['obfs.type'] || current.obfs || undefined
          : undefined;
      const obfsPassword =
        mappedType === 'hysteria2'
          ? current['obfs.password'] || current['obfs-password'] || undefined
          : undefined;
      const skipVerify =
        parseBoolParam(current['skip-cert-verify']) ||
        parseBoolParam(current.insecure) ||
        parseBoolParam(current['allow-insecure']) ||
        parseBoolParam(current.allow_insecure);

      nodes.push({
        id: `node-${crypto.randomUUID().slice(0, 8)}`,
        tag: makeTag(mappedType, server, port),
        name,
        region,
        countryCode: code,
        protocol: mappedType,
        server,
        port,
        transport,
        encryption,
        sni:
          encryption !== 'none'
            ? current.servername || current.sni || normalizedWsHost || server
            : undefined,
        fingerprint:
          (current['client-fingerprint'] as ProxyNode['fingerprint']) ||
          (encryption === 'reality' ? 'chrome' : undefined),
        uuidOrKey: current.uuid || current.password || current['private-key'] || '',
        password: mappedType === 'tuic' ? current.password || undefined : undefined,
        method: method || undefined,
        publicKey,
        shortId,
        alpn: parsedAlpn,
        flow: current.flow || undefined,
        wsPath,
        wsHost: normalizedWsHost,
        grpcServiceName,
        obfsType: obfsType && obfsType !== 'none' ? obfsType : undefined,
        obfsPassword,
        serverPorts:
          mappedType === 'hysteria2' && current.ports
            ? normalizeServerPorts(current.ports)
            : undefined,
        allowInsecure: skipVerify || undefined,
        disableSni:
          parseBoolParam(current['disable-sni']) ||
          parseBoolParam(current.disable_sni) ||
          undefined,
        congestionControl:
          mappedType === 'tuic'
            ? normalizeCongestionControl(
                current['congestion-controller'] || current.congestion_control,
              )
            : undefined,
        udpRelayMode:
          mappedType === 'tuic'
            ? normalizeUdpRelayMode(
                current['udp-relay-mode'] || current.udp_relay_mode,
              )
            : undefined,
        zeroRttHandshake:
          mappedType === 'tuic'
            ? parseBoolParam(current['reduce-rtt']) ||
              parseBoolParam(current['zero-rtt-handshake']) ||
              parseBoolParam(current.zero_rtt_handshake) ||
              undefined
            : undefined,
        muxEnabled: false,
        udpSupported: current.udp !== 'false',
        latencyMs: null,
        jitterMs: 0,
        lossPercent: 0,
        status: 'online',
        lastCheckedAt: nowTimeStr(),
        subscriptionId,
        bandwidthUsedGb: 0,
        keepAliveMs: 3200,
        consecutiveFailures: 0,
        isDemo: false,
      });
    }
    current = null;
    scopeStack = [];
    itemIndent = -1;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const indent = rawLine.search(/\S|$/);

    if (/^proxies:\s*$/.test(trimmed)) {
      inProxies = true;
      continue;
    }

    if (inProxies && indent === 0 && /^[a-zA-Z][\w-]*:/.test(trimmed)) {
      flush();
      inProxies = false;
      continue;
    }

    if (!inProxies) continue;

    const noComment = stripYamlInlineComment(trimmed);

    // Inline flow-style YAML entry: - { name: ..., type: ..., obfs: { type: ..., password: ... } }
    if (noComment.startsWith('- {') && noComment.endsWith('}')) {
      flush();
      const obj: Record<string, string> = {};
      flattenYamlFlowObject(noComment.slice(2), obj);
      current = obj;
      flush();
      continue;
    }

    if (noComment.startsWith('- ') || noComment === '-') {
      const rest = noComment === '-' ? '' : noComment.slice(2).trim();
      const colonIdx = rest.indexOf(':');
      // List item belonging to a nested YAML key like `alpn:\n - h3` or `host:\n - a.com`
      if (current && colonIdx === -1 && rest && scopeStack.length > 0 && indent >= itemIndent) {
        const listKey = scopeStack.map((s) => s.key).join('.');
        const prev = current[listKey] ? parseYamlListValue(current[listKey]) || [] : [];
        prev.push(unquoteYaml(rest));
        current[listKey] = `[${prev.join(',')}]`;
        continue;
      }
      flush();
      current = {};
      itemIndent = indent;
      scopeStack = [];
      if (colonIdx > 0) {
        const k = rest.slice(0, colonIdx).trim();
        const v = stripYamlInlineComment(rest.slice(colonIdx + 1));
        if (v.startsWith('{') && v.endsWith('}')) {
          flattenYamlFlowObject(v, current, k);
        } else if (v === '') {
          scopeStack.push({ indent, key: k });
        } else {
          current[k] = unquoteYaml(v);
        }
      }
      continue;
    }

    if (current) {
      while (scopeStack.length > 0 && indent <= scopeStack[scopeStack.length - 1].indent) {
        scopeStack.pop();
      }
      const idx = noComment.indexOf(':');
      if (idx > 0) {
        const k = noComment.slice(0, idx).trim();
        const v = stripYamlInlineComment(noComment.slice(idx + 1));
        const prefix = scopeStack.map((s) => s.key).join('.');
        const fullKey = prefix ? `${prefix}.${k}` : k;
        if (v.startsWith('{') && v.endsWith('}')) {
          flattenYamlFlowObject(v, current, fullKey);
        } else if (v === '') {
          scopeStack.push({ indent, key: k });
        } else {
          current[fullKey] = unquoteYaml(v);
        }
      }
    }
  }

  flush();
  return nodes;
}

/**
 * Parses share links (vless/vmess/trojan/ss/hysteria2/tuic), Base64 payloads (single or multi-line),
 * Clash/Mihomo YAML proxies, sing-box JSON outbounds, or raw `curl -i` HTTP dumps directly on the client.
 */
export function parseSubscriptionPayload(
  rawInput: string,
  subscriptionId?: string,
): ParseSubscriptionResult {
  const extracted = extractHttpHeadersAndBody(rawInput);
  const input = extracted.body.trim();
  const errors: string[] = [];
  const extractedMeta =
    extracted.userinfo || extracted.profileTitle || extracted.updateIntervalHours
      ? {
          userinfo: parseSubscriptionUserinfo(extracted.userinfo),
          profileTitle:
            decodeProfileTitle(extracted.profileTitle) ||
            parseContentDispositionFilename(extracted.contentDisposition),
          updateIntervalHours: extracted.updateIntervalHours,
        }
      : undefined;

  if (!input) {
    return {
      nodes: [],
      detectedFormat: 'uri-list',
      errors: ['输入内容为空'],
      skippedCount: 0,
      extractedMeta,
    };
  }

  // Detect HTML verification / error page
  if (/^<!doctype\s+html|^<html[\s>]/i.test(input) || /<body[\s>]/i.test(input.slice(0, 800))) {
    return {
      nodes: [],
      detectedFormat: 'uri-list',
      errors: [
        '该链接返回的是 HTML 网页而非节点订阅内容（例如人机验证页或错误页）。请先在浏览器打开链接完成验证，或携带客户端 User-Agent（如 sing-box / clash-verge）获取订阅原文后再粘贴。',
      ],
      skippedCount: 0,
      extractedMeta,
    };
  }

  // Detect bare subscription URL pasted into payload box
  if (/^https?:\/\/\S+$/i.test(input)) {
    return {
      nodes: [],
      detectedFormat: 'uri-list',
      errors: [
        '检测到你粘贴的是订阅链接 URL，请填入上方的「订阅 URL」输入框后拉取，或在桌面端 Tauri 应用内直接拉取。',
      ],
      skippedCount: 0,
      extractedMeta,
    };
  }

  // Try Clash / Mihomo YAML
  if (/^proxies:\s*$/m.test(input)) {
    const yamlNodes = parseClashYamlProxies(input, subscriptionId);
    if (yamlNodes.length > 0) {
      return {
        nodes: yamlNodes,
        detectedFormat: 'clash-meta',
        errors,
        skippedCount: 0,
        extractedMeta,
      };
    }
    return {
      nodes: [],
      detectedFormat: 'clash-meta',
      errors: ['检测到 Clash YAML，但未解析出支持的代理节点'],
      skippedCount: 0,
      extractedMeta,
    };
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
        const tls = (ob.tls || {}) as Record<string, unknown>;
        const utls = (tls.utls || {}) as Record<string, unknown>;
        const reality = (tls.reality || {}) as Record<string, unknown>;
        const trans = (ob.transport || {}) as Record<string, unknown>;
        const headers = (trans.headers || {}) as Record<string, unknown>;
        const encryption: EncryptionLayer =
          type === 'wireguard'
            ? 'wireguard_noise'
            : type === 'shadowsocks'
              ? String(ob.method || '').includes('2022')
                ? 'ss2022_aes_256'
                : 'chacha20_poly1305'
              : reality.enabled
                ? 'reality'
                : tls.enabled
                  ? 'tls13'
                  : 'none';
        const transType = String(trans.type || (type === 'hysteria2' || type === 'tuic' ? 'quic' : 'tcp'));
        const flow = ob.flow ? String(ob.flow) : undefined;
        nodes.push({
          id: `node-${crypto.randomUUID().slice(0, 8)}`,
          tag: String(ob.tag || makeTag(type, String(ob.server), Number(ob.server_port) || 443)),
          name,
          region,
          countryCode: code,
          protocol: type,
          server: stripIpv6Brackets(String(ob.server)),
          port: Number(ob.server_port) || 443,
          transport: normalizeTransport(transType),
          encryption,
          sni: tls.server_name ? String(tls.server_name) : undefined,
          fingerprint: utls.fingerprint ? (String(utls.fingerprint) as ProxyNode['fingerprint']) : undefined,
          publicKey: reality.public_key
            ? String(reality.public_key)
            : ob.peer_public_key
              ? String(ob.peer_public_key)
              : undefined,
          shortId: reality.short_id ? String(reality.short_id) : undefined,
          alpn: Array.isArray(tls.alpn) ? tls.alpn.map(String) : undefined,
          flow,
          wsPath: trans.path ? String(trans.path) : undefined,
          wsHost: headers.Host
            ? Array.isArray(headers.Host)
              ? String(headers.Host[0] || '')
              : String(headers.Host)
            : headers.host
              ? Array.isArray(headers.host)
                ? String(headers.host[0] || '')
                : String(headers.host)
              : trans.host
                ? Array.isArray(trans.host)
                  ? String(trans.host[0] || '')
                  : String(trans.host)
                : undefined,
          grpcServiceName: trans.service_name ? String(trans.service_name) : undefined,
          obfsType:
            type === 'hysteria2' && (ob.obfs as { type?: string } | undefined)?.type
              ? String((ob.obfs as { type?: string }).type)
              : undefined,
          obfsPassword:
            type === 'hysteria2' && (ob.obfs as { password?: string } | undefined)?.password
              ? String((ob.obfs as { password?: string }).password)
              : undefined,
          serverPorts:
            type === 'hysteria2' && Array.isArray(ob.server_ports)
              ? normalizeServerPorts(ob.server_ports.map(String))
              : undefined,
          allowInsecure: Boolean(tls.insecure) || undefined,
          disableSni: Boolean(tls.disable_sni) || undefined,
          congestionControl:
            type === 'tuic'
              ? normalizeCongestionControl(
                  ob.congestion_control ? String(ob.congestion_control) : undefined,
                )
              : undefined,
          udpRelayMode:
            type === 'tuic'
              ? normalizeUdpRelayMode(
                  ob.udp_relay_mode ? String(ob.udp_relay_mode) : undefined,
                )
              : undefined,
          zeroRttHandshake:
            type === 'tuic' && ob.zero_rtt_handshake ? true : undefined,
          uuidOrKey: String(ob.uuid || ob.password || ob.private_key || ''),
          password: type === 'tuic' && ob.password ? String(ob.password) : undefined,
          method: ob.method ? String(ob.method) : undefined,
          muxEnabled: Boolean(
            (ob.multiplex as { enabled?: boolean } | undefined)?.enabled && !flow,
          ),
          udpSupported: true,
          latencyMs: null,
          jitterMs: 0,
          lossPercent: 0,
          status: 'online',
          lastCheckedAt: nowTimeStr(),
          subscriptionId,
          bandwidthUsedGb: 0,
          keepAliveMs: 3200,
          consecutiveFailures: 0,
          isDemo: false,
        });
      }
      if (nodes.length > 0) {
        return {
          nodes,
          detectedFormat: 'sing-box',
          errors,
          skippedCount: 0,
          extractedMeta,
        };
      }
      errors.push('JSON 中未找到有效的代理 outbounds 节点');
    } catch {
      errors.push('JSON 格式解析失败，请检查括号与引号');
    }
    return {
      nodes: [],
      detectedFormat: 'sing-box',
      errors,
      skippedCount: 0,
      extractedMeta,
    };
  }

  // Try raw URI list or Base64 blob (single-line or line-wrapped)
  let lines = input.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let detectedFormat: 'uri-list' | 'base64' = 'uri-list';

  const hasUriScheme = lines.some((l) =>
    /^(vless|vmess|trojan|ss|hysteria2|hy2|tuic):\/\//.test(l),
  );

  if (!hasUriScheme) {
    const compact = input.replace(/\s+/g, '');
    if (/^[A-Za-z0-9+/=_-]{16,}$/.test(compact)) {
      const decoded = safeBase64Decode(compact);
      if (decoded && /(vless|vmess|trojan|ss|hysteria2|hy2|tuic):\/\//.test(decoded)) {
        lines = decoded.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        detectedFormat = 'base64';
      }
    }
  }

  const nodes: ProxyNode[] = [];
  let skippedCount = 0;
  for (const line of lines) {
    const node = parseSingleUri(line, subscriptionId);
    if (node) {
      nodes.push(node);
    } else if (!line.startsWith('#')) {
      skippedCount += 1;
      errors.push(`无法识别的行：${line.slice(0, 42)}${line.length > 42 ? '...' : ''}`);
    }
  }

  return { nodes, detectedFormat, errors, skippedCount, extractedMeta };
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
