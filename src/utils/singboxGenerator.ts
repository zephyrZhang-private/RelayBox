import {
  ClientSettings,
  ProxyChain,
  ProxyNode,
  RelayPoolConfig,
  RouteRule,
} from '../types/proxy';
import { resolveRelayPool } from './relayPool';

function buildNodeOutbound(
  node: ProxyNode,
  detourTag: string | undefined,
  multiplex: boolean,
  padding: boolean,
  tagOverride?: string,
  connectTimeoutMs?: number,
): Record<string, unknown> {
  const cleanServer = (node.server || '').replace(/^\[|\]$/g, '').trim();
  const base: Record<string, unknown> = {
    type: node.protocol,
    tag: tagOverride || node.tag,
    server: cleanServer,
    server_port: node.port,
  };

  if (detourTag) {
    base.detour = detourTag;
  }

  // TUIC manages QUIC handshake timeouts internally; avoid placing connect_timeout on it.
  // Never use sub-second timeouts: real 2-hop TLS handshakes take ~0.7–1.2s+ and spike under load.
  if (node.protocol !== 'tuic') {
    const minTimeoutMs = detourTag ? 10000 : 5000;
    if (connectTimeoutMs && connectTimeoutMs > 0) {
      const safeMs = Math.max(minTimeoutMs, Math.min(15000, Math.round(connectTimeoutMs)));
      base.connect_timeout = `${safeMs}ms`;
    } else {
      base.connect_timeout = `${minTimeoutMs}ms`;
    }
  }

  const safeAlpn =
    node.alpn && node.alpn.length > 0
      ? node.transport === 'ws' || node.transport === 'httpupgrade'
        ? node.alpn.filter((a) => {
            const lower = a.toLowerCase();
            return lower !== 'h2' && lower !== 'h3';
          })
        : node.alpn
      : undefined;

  switch (node.protocol) {
    case 'vless':
      base.uuid = node.uuidOrKey;
      if (node.flow) {
        base.flow = node.flow;
      }
      if (node.encryption !== 'none') {
        base.tls = {
          enabled: true,
          server_name: node.sni || cleanServer,
          ...(node.allowInsecure ? { insecure: true } : {}),
          ...(safeAlpn && safeAlpn.length > 0 ? { alpn: safeAlpn } : {}),
          ...(node.encryption === 'reality' || node.fingerprint
            ? {
                utls: {
                  enabled: true,
                  fingerprint: node.fingerprint || 'chrome',
                },
              }
            : {}),
          ...(node.encryption === 'reality' && node.publicKey
            ? {
                reality: {
                  enabled: true,
                  public_key: node.publicKey,
                  short_id: node.shortId || '',
                },
              }
            : {}),
        };
      }
      break;
    case 'trojan':
      base.password = node.uuidOrKey;
      if (node.encryption !== 'none') {
        base.tls = {
          enabled: true,
          server_name: node.sni || cleanServer,
          ...(node.allowInsecure ? { insecure: true } : {}),
          ...(safeAlpn && safeAlpn.length > 0 ? { alpn: safeAlpn } : {}),
          ...(node.fingerprint
            ? {
                utls: {
                  enabled: true,
                  fingerprint: node.fingerprint,
                },
              }
            : {}),
        };
      }
      break;
    case 'shadowsocks':
      base.method = node.method || '2022-blake3-aes-256-gcm';
      base.password = node.uuidOrKey;
      break;
    case 'hysteria2':
      base.password = node.uuidOrKey;
      if (node.serverPorts && node.serverPorts.length > 0) {
        const isOnlySingleMatchingPort =
          node.serverPorts.length === 1 &&
          node.serverPorts[0] === `${node.port}:${node.port}`;
        if (!isOnlySingleMatchingPort) {
          delete base.server_port;
          base.server_ports = node.serverPorts;
        }
      }
      if (node.obfsType) {
        base.obfs = {
          type: node.obfsType,
          password: node.obfsPassword || '',
        };
      }
      base.tls = {
        enabled: true,
        server_name: node.sni || cleanServer,
        ...(node.disableSni ? { disable_sni: true } : {}),
        ...(node.allowInsecure ? { insecure: true } : {}),
        alpn: node.alpn && node.alpn.length > 0 ? node.alpn : ['h3'],
      };
      break;
    case 'tuic':
      base.uuid = node.uuidOrKey;
      base.password = node.password || '';
      base.congestion_control = node.congestionControl || 'bbr';
      if (node.udpRelayMode) {
        base.udp_relay_mode = node.udpRelayMode;
      }
      if (node.zeroRttHandshake) {
        base.zero_rtt_handshake = true;
      }
      base.tls = {
        enabled: true,
        server_name: node.sni || cleanServer,
        ...(node.disableSni ? { disable_sni: true } : {}),
        ...(node.allowInsecure ? { insecure: true } : {}),
        alpn: node.alpn && node.alpn.length > 0 ? node.alpn : ['h3'],
      };
      break;
    case 'wireguard':
      base.private_key = node.uuidOrKey;
      if (node.publicKey) {
        base.peer_public_key = node.publicKey;
      }
      base.local_address = ['10.0.0.2/32'];
      base.mtu = 1420;
      break;
    case 'vmess':
      base.uuid = node.uuidOrKey;
      base.security = 'auto';
      if (node.encryption !== 'none') {
        base.tls = {
          enabled: true,
          server_name: node.sni || cleanServer,
          ...(node.allowInsecure ? { insecure: true } : {}),
          ...(safeAlpn && safeAlpn.length > 0 ? { alpn: safeAlpn } : {}),
        };
      }
      break;
    case 'socks':
      base.version = '5';
      if (node.uuidOrKey && node.uuidOrKey.includes(':')) {
        const idx = node.uuidOrKey.indexOf(':');
        base.username = node.uuidOrKey.slice(0, idx);
        base.password = node.uuidOrKey.slice(idx + 1);
      }
      break;
    case 'http':
      if (node.uuidOrKey && node.uuidOrKey.includes(':')) {
        const idx = node.uuidOrKey.indexOf(':');
        base.username = node.uuidOrKey.slice(0, idx);
        base.password = node.uuidOrKey.slice(idx + 1);
      }
      if (node.encryption === 'tls13') {
        base.tls = {
          enabled: true,
          server_name: node.sni || cleanServer,
          ...(node.allowInsecure ? { insecure: true } : {}),
        };
      }
      break;
  }

  if (node.transport === 'grpc') {
    base.transport = {
      type: 'grpc',
      service_name: node.grpcServiceName || '',
    };
  } else if (node.transport === 'ws') {
    let wsPath = node.wsPath || '/';
    let maxEarlyData = 0;
    const qIdx = wsPath.indexOf('?');
    if (qIdx !== -1) {
      const basePart = wsPath.slice(0, qIdx) || '/';
      const params = new URLSearchParams(wsPath.slice(qIdx + 1));
      const edRaw = params.get('ed');
      if (edRaw && /^\d+$/.test(edRaw)) {
        maxEarlyData = Number(edRaw);
        params.delete('ed');
      }
      const rest = params.toString();
      wsPath = rest ? `${basePart}?${rest}` : basePart;
    }
    base.transport = {
      type: 'ws',
      path: wsPath,
      ...(node.wsHost || node.sni
        ? { headers: { Host: node.wsHost || node.sni } }
        : {}),
      ...(maxEarlyData > 0
        ? {
            max_early_data: maxEarlyData,
            early_data_header_name: 'Sec-WebSocket-Protocol',
          }
        : {}),
    };
  } else if (node.transport === 'h2') {
    base.transport = {
      type: 'http',
      ...(node.wsPath ? { path: node.wsPath } : {}),
      ...(node.wsHost || node.sni ? { host: [node.wsHost || node.sni] } : {}),
    };
  } else if (node.transport === 'httpupgrade') {
    base.transport = {
      type: 'httpupgrade',
      ...(node.wsPath ? { path: node.wsPath } : {}),
      ...(node.wsHost || node.sni ? { host: node.wsHost || node.sni } : {}),
    };
  }

  // sing-box forbids combining xtls-rprx-vision flow with multiplex
  const isVisionFlow = Boolean(node.flow && node.flow.toLowerCase().includes('vision'));
  if (
    multiplex &&
    !isVisionFlow &&
    ['vless', 'trojan', 'shadowsocks', 'vmess'].includes(node.protocol)
  ) {
    base.multiplex = {
      enabled: true,
      protocol: 'h2mux',
      max_connections: 4,
      padding,
    };
  }

  return base;
}

export function generateSingboxConfig(
  activeChain: ProxyChain,
  allChains: ProxyChain[],
  nodes: ProxyNode[],
  rules: RouteRule[],
  settings: ClientSettings,
  relayPool?: RelayPoolConfig,
): string {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const outbounds: Array<Record<string, unknown>> = [];
  const addedTags = new Set<string>();

  const pushChainOutbounds = (chain: ProxyChain) => {
    let previousTag: string | undefined;
    const allocUniqueTag = (rawTag: string, nodeId: string): string => {
      if (!addedTags.has(rawTag)) return rawTag;
      let candidate = `${rawTag}-${nodeId.slice(-4)}`;
      let seq = 2;
      while (addedTags.has(candidate)) {
        candidate = `${rawTag}-${seq}`;
        seq += 1;
      }
      return candidate;
    };
    const connectTimeoutMs = chain.failover.enabled
      ? chain.failover.timeoutMs
      : undefined;

    const pushPoolLayer = (
      layerNodes: ProxyNode[],
      layerLabel: 'entry' | 'exit',
      detourTag: string | undefined,
    ): string | undefined => {
      if (layerNodes.length === 0) return detourTag;
      const layerTags: string[] = [];
      layerNodes.forEach((pNode) => {
        const pTag = allocUniqueTag(`${chain.id}-pool-${layerLabel}-${pNode.tag}`, pNode.id);
        outbounds.push(
          buildNodeOutbound(pNode, detourTag, false, false, pTag, connectTimeoutMs),
        );
        addedTags.add(pTag);
        layerTags.push(pTag);
      });
      if (layerTags.length === 1) {
        return layerTags[0];
      }
      const groupTag = allocUniqueTag(`${chain.id}-pool-${layerLabel}-auto`, layerLabel);
      // Calm interval + high tolerance + never kill existing streams so long conversations stay intact
      const poolIntervalSec = Math.max(
        60,
        Math.round(relayPool?.probeIntervalSec || 60),
      );
      outbounds.push({
        type: 'urltest',
        tag: groupTag,
        outbounds: layerTags,
        url: settings.probeUrl,
        interval: `${poolIntervalSec}s`,
        tolerance: chain.failover.preferLowJitter ? 150 : 100,
        idle_timeout: '5m',
        interrupt_exist_connections: false,
      });
      addedTags.add(groupTag);
      return groupTag;
    };

    if (chain.useRelayPool && relayPool) {
      const resolved = resolveRelayPool(relayPool, nodes);
      if (resolved.entry.activeNodes.length > 0 || resolved.exit.activeNodes.length > 0) {
        previousTag = pushPoolLayer(resolved.entry.activeNodes, 'entry', undefined);
        previousTag = pushPoolLayer(resolved.exit.activeNodes, 'exit', previousTag);
        if (previousTag && !addedTags.has(chain.id)) {
          outbounds.push({
            type: 'selector',
            tag: chain.id,
            outbounds: [previousTag],
            default: previousTag,
          });
          addedTags.add(chain.id);
        }
        return;
      }
    }

    chain.hops.forEach((hop, idx) => {
      const activeNode = nodeMap.get(hop.activeNodeId) || nodeMap.get(hop.nodeId);
      if (!activeNode) return;

      // Preserve active node, original primary node (for recovery), and backups without duplicates
      const seenIds = new Set<string>();
      const candidateNodes: ProxyNode[] = [];
      const rawCandidateIds = chain.failover.enabled
        ? [activeNode.id, hop.nodeId, ...hop.backupNodeIds]
        : [activeNode.id];
      rawCandidateIds.forEach((id) => {
        if (!id || seenIds.has(id)) return;
        const found = nodeMap.get(id);
        if (!found) return;
        seenIds.add(id);
        candidateNodes.push(found);
      });

      const candidateTags: string[] = [];
      candidateNodes.forEach((cNode) => {
        const prefix = cNode.id === activeNode.id ? '' : 'bk-';
        const cTag = allocUniqueTag(`${chain.id}-hop${idx + 1}-${prefix}${cNode.tag}`, cNode.id);
        outbounds.push(
          buildNodeOutbound(
            cNode,
            previousTag,
            hop.multiplex,
            hop.paddingEnabled,
            cTag,
            connectTimeoutMs,
          ),
        );
        addedTags.add(cTag);
        candidateTags.push(cTag);
      });

      // Wrap multi-candidate hops in a stable urltest group that preserves existing long connections
      if (candidateTags.length > 1 && chain.failover.enabled) {
        const urltestTag = allocUniqueTag(`${chain.id}-hop${idx + 1}-auto`, `h${idx + 1}`);
        const intervalSec = Math.max(30, Math.round(chain.failover.probeIntervalSec || 30));
        const toleranceMs = chain.failover.preferLowJitter ? 150 : 100;
        outbounds.push({
          type: 'urltest',
          tag: urltestTag,
          outbounds: candidateTags,
          url: settings.probeUrl,
          interval: `${intervalSec}s`,
          tolerance: toleranceMs,
          idle_timeout: '5m',
          interrupt_exist_connections: false,
        });
        addedTags.add(urltestTag);
        previousTag = urltestTag;
      } else {
        previousTag = candidateTags[0];
      }
    });

    if (previousTag && !addedTags.has(chain.id)) {
      outbounds.push({
        type: 'selector',
        tag: chain.id,
        outbounds: [previousTag],
        default: previousTag,
      });
      addedTags.add(chain.id);
    }
  };

  // Only emit active chain + inactive chains explicitly referenced by enabled rules
  // to avoid wasting RAM and spawning unnecessary background urltest probes.
  const referencedChainIds = new Set<string>();
  rules.forEach((r) => {
    if (r.enabled && r.action === 'chain' && r.targetChainId) {
      referencedChainIds.add(r.targetChainId);
    }
  });
  pushChainOutbounds(activeChain);
  allChains.forEach((c) => {
    if (c.id !== activeChain.id && referencedChainIds.has(c.id)) {
      pushChainOutbounds(c);
    }
  });

  outbounds.push({ type: 'direct', tag: 'direct' });
  outbounds.push({ type: 'block', tag: 'block' });

  const inbounds: Array<Record<string, unknown>> = [
    {
      type: 'mixed',
      tag: 'mixed-in',
      listen: '127.0.0.1',
      listen_port: settings.mixedPort,
      sniff: true,
    },
  ];

  if (settings.tunEnabled) {
    inbounds.push({
      type: 'tun',
      tag: 'tun-in',
      interface_name: settings.platform === 'macos' ? 'utun99' : 'RelayBoxTUN',
      address: ['172.19.0.1/30'],
      mtu: settings.tunMtu,
      auto_route: true,
      strict_route: settings.strictRoute,
      stack: settings.tunStack,
      sniff: true,
    });
  }

  const routingMode = settings.routingMode || 'selected';
  const singboxRules: Array<Record<string, unknown>> = [];
  const remoteDnsRules: Array<Record<string, unknown>> = [];
  const ruleSetMap = new Map<string, Record<string, unknown>>();
  const ruleSetDetour = addedTags.has(activeChain.id) ? activeChain.id : 'direct';

  const registerRuleSet = (kind: 'geosite' | 'geoip', name: string): string => {
    const clean = name.toLowerCase();
    const tag = `${kind}-${clean}`;
    if (!ruleSetMap.has(tag)) {
      const repo = kind === 'geosite' ? 'sing-geosite' : 'sing-geoip';
      ruleSetMap.set(tag, {
        tag,
        type: 'remote',
        format: 'binary',
        url: `https://cdn.jsdelivr.net/gh/SagerNet/${repo}@rule-set/${tag}.srs`,
        download_detour: 'direct',
        update_interval: '7d',
      });
    }
    return tag;
  };

  const activeChainOutbound = addedTags.has(activeChain.id) ? activeChain.id : 'direct';

  rules
    .filter((r) => r.enabled)
    .forEach((r) => {
      if (routingMode === 'selected' && r.action === 'direct') {
        // In whitelist mode, unmatched traffic already defaults to direct.
        return;
      }
      if (routingMode === 'global' && r.action === 'direct') {
        // Global mode sends all non-blocked traffic through the proxy chain.
        return;
      }

      const values = r.pattern
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (values.length === 0) return;

      const outbound =
        r.action === 'direct'
          ? 'direct'
          : r.action === 'block'
            ? 'block'
            : r.targetChainId && addedTags.has(r.targetChainId)
              ? r.targetChainId
              : activeChainOutbound;

      // sing-box 1.11+ deprecates legacy geosite/geoip DBs; convert to built-in rules or .srs rule_set
      if (r.matchType === 'geoip') {
        const hasPrivate = values.some((v) => v.toLowerCase() === 'private');
        const otherValues = values.filter((v) => v.toLowerCase() !== 'private');
        if (hasPrivate) {
          singboxRules.push({ ip_is_private: true, outbound });
        }
        if (otherValues.length > 0) {
          const tags = otherValues.map((v) => registerRuleSet('geoip', v));
          singboxRules.push({
            rule_set: tags.length === 1 ? tags[0] : tags,
            outbound,
          });
        }
        return;
      }

      if (r.matchType === 'geosite') {
        const hasPrivate = values.some((v) => v.toLowerCase() === 'private');
        const otherValues = values.filter((v) => v.toLowerCase() !== 'private');
        if (hasPrivate) {
          singboxRules.push({ domain_suffix: ['local', 'localhost', 'lan'], outbound });
        }
        if (otherValues.length > 0) {
          const tags = otherValues.map((v) => registerRuleSet('geosite', v));
          const ruleSetVal = tags.length === 1 ? tags[0] : tags;
          singboxRules.push({ rule_set: ruleSetVal, outbound });
          if (routingMode === 'selected' && r.action === 'chain') {
            remoteDnsRules.push({ rule_set: ruleSetVal, server: 'dns-remote' });
          }
        }
        return;
      }

      singboxRules.push({
        [r.matchType]: values.length === 1 ? values[0] : values,
        outbound,
      });

      const isDomainRule = r.matchType === 'domain_suffix';
      if (routingMode === 'selected' && r.action === 'chain' && isDomainRule) {
        remoteDnsRules.push({
          [r.matchType]: values.length === 1 ? values[0] : values,
          server: 'dns-remote',
        });
      }
      if (routingMode === 'bypass-cn' && r.action === 'direct' && isDomainRule) {
        remoteDnsRules.push({
          [r.matchType]: values.length === 1 ? values[0] : values,
          server: 'dns-direct',
        });
      }
    });

  const isIpLiteral = (host: string): boolean => {
    const clean = host.replace(/^\[|\]$/g, '').trim();
    if (!clean || clean.includes('/') || clean.includes(' ')) return false;
    return /^\d{1,3}(\.\d{1,3}){3}$/.test(clean) || /^[0-9a-fA-F:]+$/.test(clean) && clean.includes(':');
  };
  const proxyServerDomains = Array.from(
    new Set(
      nodes
        .map((n) => n.server.trim())
        .filter((s) => s.length > 0 && !isIpLiteral(s)),
    ),
  );
  const bootstrapDnsRules: Array<Record<string, unknown>> =
    proxyServerDomains.length > 0
      ? [{ domain: proxyServerDomains, server: 'dns-direct' }]
      : [];

  // Guarantee built-in CN + private direct bypass rules whenever routingMode is 'bypass-cn',
  // even if the user previously deleted the default CN rule rows.
  if (routingMode === 'bypass-cn') {
    const hasPrivateIp = singboxRules.some(
      (r) => r.ip_is_private === true && r.outbound === 'direct',
    );
    const hasLocalSuffix = singboxRules.some(
      (r) =>
        Array.isArray(r.domain_suffix) &&
        r.domain_suffix.includes('local') &&
        r.outbound === 'direct',
    );
    const hasCnSuffix = singboxRules.some(
      (r) =>
        (r.domain_suffix === 'cn' ||
          (Array.isArray(r.domain_suffix) && r.domain_suffix.includes('cn'))) &&
        r.outbound === 'direct',
    );
    const hasGeositeCn = singboxRules.some(
      (r) =>
        (r.rule_set === 'geosite-cn' ||
          (Array.isArray(r.rule_set) && r.rule_set.includes('geosite-cn'))) &&
        r.outbound === 'direct',
    );
    const hasGeoipCn = singboxRules.some(
      (r) =>
        (r.rule_set === 'geoip-cn' ||
          (Array.isArray(r.rule_set) && r.rule_set.includes('geoip-cn'))) &&
        r.outbound === 'direct',
    );
    if (!hasLocalSuffix || !hasCnSuffix) {
      singboxRules.unshift({
        domain_suffix: ['cn', 'local', 'localhost', 'lan'],
        outbound: 'direct',
      });
    }
    if (!hasPrivateIp) {
      singboxRules.unshift({ ip_is_private: true, outbound: 'direct' });
    }
    if (!hasGeositeCn) {
      singboxRules.push({
        rule_set: registerRuleSet('geosite', 'cn'),
        outbound: 'direct',
      });
    }
    if (!hasGeoipCn) {
      singboxRules.push({
        rule_set: registerRuleSet('geoip', 'cn'),
        outbound: 'direct',
      });
    }
  }

  const routeFinal = routingMode === 'selected' ? 'direct' : activeChainOutbound;
  const dnsFinal = routingMode === 'selected' ? 'dns-direct' : 'dns-remote';
  const baseDnsRules =
    routingMode === 'selected'
      ? remoteDnsRules
      : routingMode === 'bypass-cn'
        ? [
            ...remoteDnsRules,
            { domain_suffix: ['cn', 'local', 'localhost', 'lan'], server: 'dns-direct' },
            { rule_set: registerRuleSet('geosite', 'cn'), server: 'dns-direct' },
          ]
        : [];
  const dnsRules = [...bootstrapDnsRules, ...baseDnsRules];

  const dnsAddressNeedsResolver = (addr: string): boolean => {
    const trimmed = addr.trim();
    if (!trimmed || trimmed === 'local' || trimmed === 'dhcp://auto') return false;
    if (trimmed.includes('://')) {
      try {
        const u = new URL(trimmed);
        return Boolean(u.hostname && !isIpLiteral(u.hostname));
      } catch {
        return false;
      }
    }
    if (isIpLiteral(trimmed)) return false;
    const hostPart = trimmed.split(':')[0];
    return Boolean(hostPart && !isIpLiteral(hostPart));
  };
  const remoteNeedsResolver = dnsAddressNeedsResolver(settings.dnsRemote);
  const directNeedsResolver = dnsAddressNeedsResolver(settings.dnsDirect);
  const dnsServers: Array<Record<string, unknown>> = [
    {
      tag: 'dns-remote',
      address: settings.dnsRemote,
      ...(remoteNeedsResolver ? { address_resolver: 'dns-local' } : {}),
      detour: ruleSetDetour,
    },
    {
      tag: 'dns-direct',
      address: settings.dnsDirect,
      ...(directNeedsResolver ? { address_resolver: 'dns-local' } : {}),
      detour: 'direct',
    },
  ];
  if (remoteNeedsResolver || directNeedsResolver) {
    dnsServers.push({
      tag: 'dns-local',
      address: 'local',
      detour: 'direct',
    });
  }

  const routeSection: Record<string, unknown> = {
    rules: singboxRules,
    final: routeFinal,
    auto_detect_interface: true,
  };
  if (ruleSetMap.size > 0) {
    routeSection.rule_set = Array.from(ruleSetMap.values());
  }

  const config = {
    log: {
      level: 'info',
      timestamp: true,
    },
    dns: {
      servers: dnsServers,
      rules: dnsRules,
      final: dnsFinal,
      strategy: 'prefer_ipv4',
    },
    inbounds,
    outbounds,
    route: routeSection,
    experimental: {
      cache_file: {
        enabled: true,
      },
      clash_api: {
        external_controller: `127.0.0.1:${settings.clashApiPort}`,
        secret: '',
      },
    },
  };

  return JSON.stringify(config, null, 2);
}

export interface ProbeConfigResult {
  configJson: string;
  targets: Array<{ nodeId: string; tag: string }>;
  skipped: Array<{ nodeId: string; error: string }>;
}

function validateNodeForProbe(node: ProxyNode): string | null {
  const host = (node.server || '').trim();
  const hasPortRange = Boolean(node.serverPorts && node.serverPorts.length > 0);
  if (!host || ((!node.port || node.port <= 0 || node.port > 65535) && !hasPortRange)) {
    return '节点地址或端口无效';
  }
  switch (node.protocol) {
    case 'vless':
      if (!node.uuidOrKey) return 'VLESS 节点缺少 UUID';
      if (node.encryption === 'reality' && !node.publicKey) {
        return 'Reality 节点缺少 publicKey';
      }
      return null;
    case 'vmess':
      if (!node.uuidOrKey) return 'VMess 节点缺少 UUID';
      return null;
    case 'trojan':
      if (!node.uuidOrKey) return 'Trojan 节点缺少密码';
      return null;
    case 'shadowsocks':
      if (!node.uuidOrKey) return 'Shadowsocks 节点缺少密码';
      return null;
    case 'hysteria2':
      if (!node.uuidOrKey) return 'Hysteria2 节点缺少密码';
      return null;
    case 'tuic':
      if (!node.uuidOrKey) return 'TUIC 节点缺少 UUID';
      return null;
    case 'wireguard':
      if (!node.uuidOrKey || !node.publicKey) {
        return 'WireGuard 节点缺少密钥';
      }
      return null;
    default:
      return null;
  }
}

/**
 * Generates an isolated sing-box config for protocol-level delay probing via Clash API.
 * Uses pure ASCII tags (p0, p1, ...), no inbounds, and no cache_file so it never conflicts
 * with the user's running proxy instance.
 */
export function generateProbeSingboxConfig(
  nodes: ProxyNode[],
  options?: { autoDetectInterface?: boolean },
): ProbeConfigResult {
  const outbounds: Array<Record<string, unknown>> = [];
  const targets: Array<{ nodeId: string; tag: string }> = [];
  const skipped: Array<{ nodeId: string; error: string }> = [];

  nodes.forEach((node) => {
    const err = validateNodeForProbe(node);
    if (err) {
      skipped.push({ nodeId: node.id, error: err });
      return;
    }
    const tag = `p${targets.length}`;
    outbounds.push(buildNodeOutbound(node, undefined, false, false, tag, 8000));
    targets.push({ nodeId: node.id, tag });
  });

  outbounds.push({ type: 'direct', tag: 'direct' });

  const config = {
    log: {
      level: 'debug',
      timestamp: false,
    },
    dns: {
      servers: [
        {
          tag: 'dns-local',
          address: 'local',
        },
      ],
      final: 'dns-local',
      strategy: 'prefer_ipv4',
    },
    inbounds: [],
    outbounds,
    route: {
      final: 'direct',
      ...(options?.autoDetectInterface ? { auto_detect_interface: true } : {}),
    },
    experimental: {
      clash_api: {
        external_controller: '127.0.0.1:0',
        secret: '',
      },
    },
  };

  return {
    configJson: JSON.stringify(config),
    targets,
    skipped,
  };
}

/**
 * Generates an isolated single-node sing-box config with a temporary mixed inbound on 127.0.0.1:0
 * (replaced with a free port by the Rust backend) for real download speed testing without affecting
 * the user's running proxy connection.
 */
export function generateSingleNodeSpeedConfig(
  node: ProxyNode,
  options?: { autoDetectInterface?: boolean },
): { configJson: string; error?: string } {
  const err = validateNodeForProbe(node);
  if (err) {
    return { configJson: '', error: err };
  }
  const outbound = buildNodeOutbound(node, undefined, false, false, 'target', 8000);
  const config = {
    log: {
      level: 'debug',
      timestamp: false,
    },
    dns: {
      servers: [
        {
          tag: 'dns-local',
          address: 'local',
        },
      ],
      final: 'dns-local',
      strategy: 'prefer_ipv4',
    },
    inbounds: [
      {
        type: 'mixed',
        tag: 'speed-in',
        listen: '127.0.0.1',
        listen_port: 0,
      },
    ],
    outbounds: [outbound, { type: 'direct', tag: 'direct' }],
    route: {
      final: 'target',
      ...(options?.autoDetectInterface ? { auto_detect_interface: true } : {}),
    },
  };
  return { configJson: JSON.stringify(config) };
}

export function generateRustTemplates(
  activeChain: ProxyChain,
  settings: ClientSettings,
): Record<'cargo' | 'monitor' | 'singbox' | 'main', { filename: string; content: string }> {
  const f = activeChain.failover;

  return {
    cargo: {
      filename: 'src-tauri/Cargo.toml',
      content: `[package]
name = "relaybox-core"
version = "0.1.0"
edition = "2021"

[build-dependencies]
tauri-build = { version = "2", features = [] }

[dependencies]
tauri = { version = "2", features = ["tray-icon"] }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
tokio = { version = "1", features = ["full"] }
reqwest = { version = "0.12", features = ["json", "rustls-tls"], default-features = false }
tokio-tungstenite = "0.24"
tracing = "0.1"
tracing-subscriber = "0.3"
anyhow = "1"
`,
    },
    monitor: {
      filename: 'src-tauri/src/chain_monitor.rs',
      content: `use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};
use serde::{Deserialize, Serialize};
use tokio::sync::RwLock;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HopHealth {
    pub hop_id: String,
    pub active_node_tag: String,
    pub backup_node_tags: Vec<String>,
    pub upstream_ready: bool,
    pub rtt_ms: Option<u32>,
    pub jitter_ms: f32,
    pub consecutive_failures: u32,
    pub last_switch_at: Option<Instant>,
}

#[derive(Debug, Clone)]
pub struct FailoverPolicy {
    pub probe_interval: Duration,
    pub timeout: Duration,
    pub failure_threshold: u32,
    pub cooldown: Duration,
}

impl Default for FailoverPolicy {
    fn default() -> Self {
        Self {
            // 与当前控制台链式策略保持一致：${activeChain.name}
            probe_interval: Duration::from_secs(${f.probeIntervalSec}),
            timeout: Duration::from_millis(${f.timeoutMs}),
            failure_threshold: ${f.failureThreshold},
            cooldown: Duration::from_secs(${f.cooldownSec}),
        }
    }
}

/// 并发探测前置依赖节点状态并触发熔断式自动故障转移
pub async fn run_chain_monitor(
    state: Arc<RwLock<Vec<HopHealth>>>,
    client: reqwest::Client,
    clash_api_base: String,
    policy: FailoverPolicy,
) {
    let mut ticker = tokio::time::interval(policy.probe_interval);
    loop {
        ticker.tick().await;
        let snapshot = state.read().await.clone();

        // 按跳点顺序并发探测，并实时校验前置节点就绪状态
        let mut results: HashMap<String, Option<u32>> = HashMap::new();
        let handles: Vec<_> = snapshot
            .iter()
            .map(|hop| {
                let c = client.clone();
                let url = format!(
                    "{}/proxies/{}/delay?timeout={}&url=${encodeURIComponent(settings.probeUrl)}",
                    clash_api_base,
                    hop.active_node_tag,
                    policy.timeout.as_millis()
                );
                let hop_id = hop.hop_id.clone();
                tokio::spawn(async move {
                    let resp = c.get(url).timeout(policy.timeout).send().await;
                    let delay = match resp {
                        Ok(r) if r.status().is_success() => r
                            .json::<serde_json::Value>()
                            .await
                            .ok()
                            .and_then(|v| v["delay"].as_u64())
                            .map(|d| d as u32),
                        _ => None,
                    };
                    (hop_id, delay)
                })
            })
            .collect();

        for h in handles {
            if let Ok((id, delay)) = h.await {
                results.insert(id, delay);
            }
        }

        let mut hops = state.write().await;
        let mut prev_ready = true;
        for hop in hops.iter_mut() {
            hop.upstream_ready = prev_ready;
            match results.get(&hop.hop_id).copied().flatten() {
                Some(ms) => {
                    hop.rtt_ms = Some(ms);
                    hop.consecutive_failures = 0;
                }
                None => {
                    hop.rtt_ms = None;
                    hop.consecutive_failures += 1;
                    let can_switch = hop
                        .last_switch_at
                        .map(|t| t.elapsed() >= policy.cooldown)
                        .unwrap_or(true);

                    if hop.consecutive_failures >= policy.failure_threshold && can_switch {
                        if let Some(next_backup) = hop.backup_node_tags.first().cloned() {
                            tracing::warn!(
                                "触发自动故障转移: {} -> {}",
                                hop.active_node_tag,
                                next_backup
                            );
                            hop.active_node_tag = next_backup;
                            hop.consecutive_failures = 0;
                            hop.last_switch_at = Some(Instant::now());
                        }
                    }
                }
            }
            prev_ready = hop.upstream_ready && hop.rtt_ms.is_some();
        }
    }
}
`,
    },
    singbox: {
      filename: 'src-tauri/src/singbox.rs',
      content: `use std::path::PathBuf;
use std::process::Stdio;
use anyhow::{Context, Result};
use tokio::process::{Child, Command};

pub struct SingBoxRuntime {
    binary_path: PathBuf,
    config_path: PathBuf,
    child: Option<Child>,
}

impl SingBoxRuntime {
    pub fn new(binary_path: PathBuf, config_path: PathBuf) -> Self {
        Self {
            binary_path,
            config_path,
            child: None,
        }
    }

    /// 启动前执行 sing-box check，避免损坏配置导致 TUN 中断
    pub async fn validate_config(&self, json_payload: &str) -> Result<()> {
        tokio::fs::write(&self.config_path, json_payload).await?;
        let status = Command::new(&self.binary_path)
            .args(["check", "-c"])
            .arg(&self.config_path)
            .status()
            .await
            .context("无法调用 sing-box 校验配置")?;
        if !status.success() {
            anyhow::bail!("sing-box 配置校验未通过");
        }
        Ok(())
    }

    pub async fn start(&mut self, json_payload: &str) -> Result<()> {
        self.stop().await;
        self.validate_config(json_payload).await?;

        let child = Command::new(&self.binary_path)
            .args(["run", "-c"])
            .arg(&self.config_path)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .context("启动 sing-box 内核进程失败")?;

        self.child = Some(child);
        Ok(())
    }

    /// 跨平台安全停止进程并释放 ${settings.platform === 'macos' ? 'utun99' : 'WinTUN'} 网卡
    pub async fn stop(&mut self) {
        if let Some(mut child) = self.child.take() {
            let _ = child.kill().await;
            let _ = child.wait().await;
        }
    }
}
`,
    },
    main: {
      filename: 'src-tauri/src/main.rs',
      content: `#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod chain_monitor;
mod singbox;

use std::sync::Arc;
use tokio::sync::RwLock;
use tauri::State;

struct AppState {
    runtime: Arc<RwLock<singbox::SingBoxRuntime>>,
}

#[tauri::command]
async fn apply_chain_config(
    config_json: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .runtime
        .write()
        .await
        .start(&config_json)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn disconnect_core(state: State<'_, AppState>) -> Result<(), String> {
    state.runtime.write().await.stop().await;
    Ok(())
}

fn main() {
    tracing_subscriber::fmt::init();

    let runtime = Arc::new(RwLock::new(singbox::SingBoxRuntime::new(
        "binaries/sing-box".into(),
        "config.active.json".into(),
    )));

    tauri::Builder::default()
        .manage(AppState { runtime })
        .invoke_handler(tauri::generate_handler![
            apply_chain_config,
            disconnect_core,
        ])
        .run(tauri::generate_context!())
        .expect("启动 RelayBox 桌面端失败");
}
`,
    },
  };
}
