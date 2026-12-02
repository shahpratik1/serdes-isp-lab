import type { IspParamsBundle, LinuxTraceLog, SerdesConfig } from '../../../shared/diagnostics';

export interface ValidationResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function parseAndValidateSerdes(raw: string): ValidationResult<SerdesConfig> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return {
      ok: false,
      error: `Invalid JSON syntax: ${err instanceof Error ? err.message : 'parse error'}`,
    };
  }
  if (!isObject(parsed)) {
    return { ok: false, error: 'SerDes JSON root must be an object.' };
  }
  if (typeof (parsed.link_protocol ?? parsed.protocol) !== 'string') {
    return { ok: false, error: 'Missing string field "link_protocol" (or "protocol").' };
  }
  if (!isObject(parsed.csi2)) {
    return { ok: false, error: 'Missing object "csi2" (tx_lanes, rx_lanes, virtual_channels, embedded_metadata).' };
  }
  if (
    typeof parsed.csi2.tx_lanes !== 'number' ||
    typeof parsed.csi2.rx_lanes !== 'number' ||
    typeof parsed.csi2.tx_lane_rate_mbps !== 'number' ||
    typeof parsed.csi2.rx_lane_rate_mbps !== 'number'
  ) {
    return {
      ok: false,
      error: 'csi2 must contain numeric tx_lanes, rx_lanes, tx_lane_rate_mbps, rx_lane_rate_mbps.',
    };
  }
  if (!isObject(parsed.i2c) || typeof parsed.i2c.reset_to_i2c_ms !== 'number' || typeof parsed.i2c.min_boot_delay_ms !== 'number') {
    return { ok: false, error: 'i2c must include numeric reset_to_i2c_ms and min_boot_delay_ms.' };
  }
  const hasTopHealth = isObject(parsed.link_health) && typeof parsed.link_health.link_margin_db === 'number';
  const hasMultiLinks =
    Array.isArray(parsed.links) &&
    parsed.links.length > 0 &&
    parsed.links.every(
      (lk) => isObject(lk) && isObject(lk.link_health) && typeof lk.link_health.link_margin_db === 'number'
    );
  if (!hasTopHealth && !hasMultiLinks) {
    return {
      ok: false,
      error: 'Provide link_health.link_margin_db or a non-empty links[] array with per-link link_health.link_margin_db.',
    };
  }
  return { ok: true, data: parsed as unknown as SerdesConfig };
}

export function parseAndValidateTrace(raw: string): ValidationResult<LinuxTraceLog> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return {
      ok: false,
      error: `Invalid JSON syntax: ${err instanceof Error ? err.message : 'parse error'}`,
    };
  }
  if (!isObject(parsed)) {
    return { ok: false, error: 'Trace JSON root must be an object.' };
  }
  if (typeof parsed.target_fps !== 'number' || parsed.target_fps <= 0) {
    return { ok: false, error: 'Missing positive numeric field "target_fps".' };
  }
  if (!Array.isArray(parsed.frames) || parsed.frames.length === 0) {
    return { ok: false, error: 'Field "frames" must be a non-empty array of frame telemetry objects.' };
  }
  const sample = parsed.frames[0];
  if (!isObject(sample) || typeof sample.latency_ms !== 'number' || typeof sample.dmabuf_free_count !== 'number') {
    return { ok: false, error: 'frames[] entries must contain numeric latency_ms and dmabuf_free_count.' };
  }
  if (!isObject(parsed.pcap_csi_summary) || typeof parsed.pcap_csi_summary.csi_crc_errors !== 'number') {
    return { ok: false, error: 'Missing object "pcap_csi_summary" with numeric csi_crc_errors.' };
  }
  return { ok: true, data: parsed as unknown as LinuxTraceLog };
}

export function parseAndValidateIsp(raw: string): ValidationResult<IspParamsBundle> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return {
      ok: false,
      error: `Invalid JSON syntax: ${err instanceof Error ? err.message : 'parse error'}`,
    };
  }
  if (!isObject(parsed)) {
    return { ok: false, error: 'ISP JSON root must be an object.' };
  }
  if (!isObject(parsed.baseline) || !isObject(parsed.candidate)) {
    return { ok: false, error: 'Missing "baseline" or "candidate" profile objects.' };
  }
  const bm = parsed.baseline.metrics;
  const cm = parsed.candidate.metrics;
  if (!isObject(bm) || !isObject(cm)) {
    return { ok: false, error: 'Both baseline and candidate must include a "metrics" object.' };
  }
  for (const metric of ['highlight_clipping_pct', 'shadow_noise_floor_db', 'awb_delta_e', 'edge_mtf50']) {
    if (typeof bm[metric] !== 'number' || typeof cm[metric] !== 'number') {
      return { ok: false, error: `Missing numeric "${metric}" in baseline.metrics or candidate.metrics.` };
    }
  }
  return { ok: true, data: parsed as unknown as IspParamsBundle };
}
