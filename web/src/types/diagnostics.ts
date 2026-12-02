export type VerdictStatus = 'PASS' | 'WARN' | 'FAIL';
export type FindingSeverity = 'INFO' | 'WARNING' | 'CRITICAL';
export type IncidentSeverity = 'NONE' | 'P2' | 'P1' | 'P0';
export type DiagnosticDomain = 'serdes' | 'media_trace' | 'isp_iq' | 'none';
export type SerdesProtocol = 'GMSL2' | 'GMSL3' | 'FPD-Link III' | 'FPD-Link IV' | 'ASA-ML' | string;

export interface HardwareNode {
  part: string;
  protocol?: string;
  i2c_addr?: string;
  interface?: string;
  width?: number;
  height?: number;
  fps?: number;
  bpp?: number;
  format?: string;
}

export interface VirtualChannelStream {
  stream_id?: string;
  csi_port?: string;
  tx_vc_id?: number;
  rx_vc_id?: number;
  vc_id?: number;
  data_type?: string;
  width?: number;
  height?: number;
  fps?: number;
  bpp?: number;
  pixel_rate_mbps?: number;
}

export interface ExpectedConfiguredMetric {
  expected: number;
  configured: number;
}

export interface PowerRailEntry {
  rail: string;
  order_expected: number;
  order_actual: number;
  turn_on_ms: number;
  min_gap_after_prev_ms: number;
}

export interface I2CSequenceStep {
  op?: string;
  device?: string;
  reg?: string;
  val?: string;
  is_soft_reset?: boolean;
  sleep_ms?: number;
  min_post_reset_sleep_ms?: number;
  comment?: string;
}

export interface RegisterReadbackEntry {
  device: string;
  reg: string;
  name?: string;
  expected: string | number;
  actual: string | number;
  mask?: string | number;
}

export interface SerdesLinkChain {
  link_id: string;
  label?: string;
  link_protocol?: SerdesProtocol;
  protocol?: SerdesProtocol;
  serdes_link_rate_mbps?: number;
  serdes_link_rate_gbps?: number;
  backward_compatible_mode?: boolean;
  csi_port?: string;
  tx_vc_id?: number;
  rx_vc_id?: number;
  vc_id?: number;
  pixel_rate_mbps?: number;
  sensor: HardwareNode | string;
  serializer: HardwareNode | string;
  deserializer: HardwareNode | string;
  i2c?: Partial<SerdesConfig['i2c']>;
  power_rails?: PowerRailEntry[];
  link_health: SerdesConfig['link_health'];
}

export interface SerdesLinkSummary {
  link_id: string;
  label: string;
  protocol: string;
  sensor: string;
  serializer: string;
  deserializer: string;
  csi_port: string;
  tx_vc_id: number;
  rx_vc_id: number;
  raw_pixel_rate_mbps: number;
  serdes_link_rate_mbps: number | null;
  link_margin_db: number | null;
  temperature_c: number | null;
  aeq_locked: boolean;
  aeq_oscillation: boolean;
  aeq_retrain_count: number;
  link_locked: boolean;
  status: VerdictStatus;
  finding_count: number;
}

export interface SerdesConfig {
  scenario_id?: string;
  description?: string;
  link_protocol?: SerdesProtocol;
  protocol?: SerdesProtocol;
  serdes_link_rate_mbps?: number;
  serdes_link_rate_gbps?: number;
  backward_compatible_mode?: boolean;
  sensor: HardwareNode | string;
  serializer: HardwareNode | string;
  deserializer: HardwareNode | string;
  soc_receiver: HardwareNode | string;
  links?: SerdesLinkChain[];
  csi2: {
    phy_type?: string;
    tx_lanes: number;
    rx_lanes: number;
    tx_lane_rate_mbps: number;
    rx_lane_rate_mbps: number;
    protocol_overhead_factor?: number;
    protocol_overhead_pct?: number;
    max_vc_id?: number;
    virtual_channels: VirtualChannelStream[];
    embedded_metadata: {
      embedded_lines_top: ExpectedConfiguredMetric;
      embedded_lines_bottom: ExpectedConfiguredMetric;
      metadata_offset_bytes: ExpectedConfiguredMetric;
    };
  };
  i2c: {
    reset_to_i2c_ms: number;
    min_boot_delay_ms: number;
    i2c_freq_khz: number;
    max_i2c_freq_khz: number;
    init_sequence: I2CSequenceStep[];
    register_readbacks: RegisterReadbackEntry[];
  };
  power_rails: PowerRailEntry[];
  link_health?: {
    link_margin_db: number;
    temperature_c: number;
    thermal_warn_c?: number;
    aeq_locked: boolean;
    aeq_oscillation: boolean;
    aeq_retrain_count: number;
    link_locked: boolean;
  };
}

export interface TraceFrameTelemetry {
  frame_id: number;
  ts_ms: number;
  vsync_jitter_ms: number;
  latency_ms: number;
  dmabuf_free_count: number;
  dropped: boolean;
  drop_reason: string | null;
  irq_delay_ms?: number;
  sched_latency_ms?: number;
}

export interface TraceEventEntry {
  ts_ms: number;
  type: string;
  cpu?: number;
  irq_delay_ms?: number;
  sched_latency_ms?: number;
  dmabuf_free_count?: number;
  detail: string;
}

export interface PcapCsiSummary {
  csi_crc_errors: number;
  csi_ecc_errors: number;
  total_packets?: number;
  virtual_channel?: number;
}

export interface LinuxTraceLog {
  scenario_id?: string;
  target_fps: number;
  nominal_latency_ms?: number;
  baseline_latency_ms?: number;
  total_frames?: number;
  min_dmabuf_free_count?: number;
  dmabuf_starvation_events?: number;
  v4l2: {
    allocator: string;
    dmabuf_ring_size: number;
  };
  pcap_csi_summary: PcapCsiSummary;
  frames: TraceFrameTelemetry[];
  events: TraceEventEntry[];
}

export interface IspMetrics {
  highlight_clipping_pct: number;
  shadow_noise_floor_db: number;
  awb_delta_e: number;
  edge_mtf50: number;
}

export interface IspProfile {
  version: string;
  params: Record<string, number>;
  metrics: IspMetrics;
}

export interface TonalCurvePoint {
  input: number;
  baseline_output: number;
  candidate_output: number;
}

export interface HistogramBin {
  bin: string;
  baseline_pct: number;
  candidate_pct: number;
}

export interface MacbethPatchSample {
  id: number;
  name: string;
  reference_rgb: number[];
  baseline_rgb: number[];
  candidate_rgb: number[];
  baseline_delta_e: number;
  candidate_delta_e: number;
}

export interface IspParamsBundle {
  scenario_id?: string;
  baseline: IspProfile;
  candidate: IspProfile;
  tonal_curve?: TonalCurvePoint[];
  histogram?: HistogramBin[];
  macbeth_patches?: MacbethPatchSample[];
}

export interface DiagnosticFinding {
  id: string;
  domain: Exclude<DiagnosticDomain, 'none'>;
  severity: FindingSeverity;
  rule: string;
  title: string;
  message: string;
  expected: unknown;
  actual: unknown;
  recommendation: string;
  owner: string;
}

export interface SerdesReport {
  domain: 'serdes';
  status: VerdictStatus;
  severity: IncidentSeverity;
  metrics: {
    protocol: string;
    sensor: string;
    serializer: string;
    deserializer: string;
    soc_receiver: string;
    phy_type: string;
    tx_lanes: number;
    rx_lanes: number;
    tx_lane_rate_mbps: number;
    rx_lane_rate_mbps: number;
    raw_pixel_rate_mbps: number;
    required_bandwidth_mbps: number;
    aggregate_bandwidth_mbps: number;
    bandwidth_utilization_pct: number;
    vc_count: number;
    vc_collisions: number;
    vc_mismatches: number;
    embedded_lines_top_expected: number | null;
    embedded_lines_top_configured: number | null;
    embedded_lines_bottom_expected: number | null;
    embedded_lines_bottom_configured: number | null;
    metadata_offset_bytes_expected: number | null;
    metadata_offset_bytes_configured: number | null;
    reset_to_i2c_ms: number | null;
    min_boot_delay_ms: number | null;
    i2c_freq_khz: number | null;
    max_i2c_freq_khz: number | null;
    missing_post_reset_sleeps: number;
    power_rail_violations: number;
    register_mismatches: number;
    link_margin_db: number | null;
    temperature_c: number | null;
    aeq_locked: boolean;
    aeq_oscillation: boolean;
    aeq_retrain_count: number;
    link_locked: boolean;
    link_count?: number;
  };
  links?: SerdesLinkSummary[];
  i2c_checks: {
    name: string;
    observed: string;
    expected: string;
    status: VerdictStatus;
  }[];
  findings: DiagnosticFinding[];
  summary: string;
}

export interface TraceReport {
  domain: 'media_trace';
  status: VerdictStatus;
  severity: IncidentSeverity;
  metrics: {
    target_fps: number;
    cadence_ms: number;
    v4l2_allocator: string;
    dmabuf_ring_size: number;
    total_frames: number;
    dropped_frames: number;
    dropped_frame_ids: number[];
    drop_rate_pct: number;
    vsync_jitter_ms_p95: number;
    vsync_jitter_ms_max: number;
    min_dmabuf_free_count: number;
    dmabuf_starvation_events: number;
    baseline_latency_ms: number;
    latency_ms_avg: number;
    latency_ms_p95: number;
    latency_ms_max: number;
    max_spike_over_baseline_ms: number;
    max_irq_delay_ms: number;
    max_sched_latency_ms: number;
    contended_cpus: string[];
    csi_crc_errors: number;
    csi_ecc_errors: number;
  };
  findings: DiagnosticFinding[];
  summary: string;
}

export interface IspParamDiff {
  param: string;
  baseline: number;
  candidate: number;
  delta: number | null;
  pct_change: number | null;
  impact_hint: string;
}

export interface IqReport {
  domain: 'isp_iq';
  status: VerdictStatus;
  severity: IncidentSeverity;
  metrics: {
    baseline_version: string;
    candidate_version: string;
    highlight_clipping_baseline_pct: number;
    highlight_clipping_candidate_pct: number;
    highlight_clipping_delta_pct: number;
    shadow_noise_baseline_db: number;
    shadow_noise_candidate_db: number;
    shadow_noise_delta_db: number;
    awb_delta_e_baseline: number;
    awb_delta_e_candidate: number;
    awb_delta_e_shift: number;
    edge_mtf50_baseline: number;
    edge_mtf50_candidate: number;
    edge_mtf50_delta_pct: number;
    param_diff_count: number;
    total_params_compared: number;
  };
  gates: {
    highlight: VerdictStatus;
    shadow_noise: VerdictStatus;
    awb: VerdictStatus;
    mtf50: VerdictStatus;
  };
  param_diffs: IspParamDiff[];
  findings: DiagnosticFinding[];
  summary: string;
}

export interface TriageSynthesis {
  primary_domain: DiagnosticDomain;
  secondary_domains: Exclude<DiagnosticDomain, 'none'>[];
  overall_status: VerdictStatus;
  severity: IncidentSeverity;
  root_cause_title: string;
  root_cause_summary: string;
  causal_chain: string[];
  escalation_owner: string;
  reproduction_steps: string[];
  requested_supplier_actions: string[];
}

export interface FullAnalysisReport {
  schema_version: '1.0.0';
  scenario_id: string;
  overall_status: VerdictStatus;
  severity: IncidentSeverity;
  primary_domain: DiagnosticDomain;
  serdes_report: SerdesReport;
  trace_report: TraceReport;
  iq_report: IqReport;
  triage_synthesis: TriageSynthesis;
}

export type ScenarioId =
  | 'scenario_1_gmsl_crc_drop'
  | 'scenario_2_v4l2_dma_starvation'
  | 'scenario_3_hdr_awb_regression'
  | 'scenario_4_fpdlink_vc_bringup'
  | 'scenario_5_fpdlink4_margin_warn'
  | 'scenario_6_orin_multicam_healthy'
  | 'scenario_7_orin_multicam_stress';

export interface ScenarioBundle {
  id: ScenarioId;
  label: string;
  shortTitle: string;
  subtitle: string;
  serdes: SerdesConfig;
  trace: LinuxTraceLog;
  isp: IspParamsBundle;
  telemetrySvg: string;
}
