import {
  ParsedUserinfo,
  decodeProfileTitle,
  parseContentDispositionFilename,
  parseSubscriptionUserinfo,
} from './parser';

export interface SubscriptionFetchResult {
  body: string;
  userinfo: ParsedUserinfo | null;
  profileTitle?: string;
  updateIntervalHours?: number;
  usedNativeFetch: boolean;
}

interface TauriSubscriptionResponse {
  body: string;
  userinfo?: string | null;
  profile_title?: string | null;
  update_interval_hours?: number | null;
  content_disposition?: string | null;
}

export async function fetchSubscriptionWithHeaders(
  url: string,
  allowInsecure: boolean,
): Promise<SubscriptionFetchResult> {
  const targetUrl = url.trim();
  const tauriInternals = (
    window as unknown as {
      __TAURI_INTERNALS__?: {
        invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
      };
    }
  ).__TAURI_INTERNALS__;

  if (typeof tauriInternals?.invoke === 'function') {
    const raw = await tauriInternals.invoke<TauriSubscriptionResponse | string>(
      'fetch_subscription',
      {
        url: targetUrl,
        allowInsecure,
      },
    );

    // Gracefully support both updated structured Rust response and legacy string response
    if (typeof raw === 'string') {
      return {
        body: raw,
        userinfo: null,
        usedNativeFetch: true,
      };
    }

    return {
      body: raw.body,
      userinfo: parseSubscriptionUserinfo(raw.userinfo),
      profileTitle:
        decodeProfileTitle(raw.profile_title) ||
        parseContentDispositionFilename(raw.content_disposition),
      updateIntervalHours:
        typeof raw.update_interval_hours === 'number' && raw.update_interval_hours > 0
          ? raw.update_interval_hours
          : undefined,
      usedNativeFetch: true,
    };
  }

  const res = await fetch(targetUrl);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const body = await res.text();
  const rawUserinfo = res.headers.get('subscription-userinfo');
  const rawTitle = res.headers.get('profile-title');
  const rawInterval = res.headers.get('profile-update-interval');
  const rawDisposition = res.headers.get('content-disposition');
  const intervalNum = rawInterval ? Number(rawInterval) : NaN;

  return {
    body,
    userinfo: parseSubscriptionUserinfo(rawUserinfo),
    profileTitle:
      decodeProfileTitle(rawTitle) || parseContentDispositionFilename(rawDisposition),
    updateIntervalHours:
      Number.isFinite(intervalNum) && intervalNum > 0 && intervalNum <= 720
        ? intervalNum
        : undefined,
    usedNativeFetch: false,
  };
}
