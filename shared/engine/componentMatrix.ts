import type {
  DiagnosticFinding,
  FullAnalysisReport,
  IncidentSeverity,
  IspParamsBundle,
  LinuxTraceLog,
  ScenarioBundle,
  SerdesConfig,
  VerdictStatus,
} from '../diagnostics';
import { evaluateIspIq } from './iqEvaluator';
import { validateSerdesConfig } from './serdesValidator';
import { analyzeLinuxTrace } from './traceAnalyzer';
import { synthesizeTriage } from './escalationBrief';

export const STAGE_ORDER = [
  'imager',
  'serializer',
  'link',
  'deserializer',
  'soc_capture',
  'isp',
] as const;

export type PipelineStage = (typeof STAGE_ORDER)[number];

export const STAGE_LABELS: Record<PipelineStage, string> = {
  imager: 'Image Sensor',
  serializer: 'Serializer (TX)',
  link: 'Physical Link / PHY',
  deserializer: 'Deserializer (RX)',
  soc_capture: 'SoC CSI-2 & Linux V4L2',
  isp: 'ISP Pipeline',
};

export const STAGE_TESTS: Record<PipelineStage, string[]> = {
  imager: [
    'Embedded metadata lines (top/bottom) & byte offset',
    'Pixel geometry & payload rate (W×H×FPS×BPP)',
    'Post-soft-reset I2C settle guard',
    'Power-rail sequencing order & inter-rail gaps',
  ],
  serializer: [
    'Serializer protocol compatibility',
    'Reset-to-I2C boot delay >= min_boot_delay_ms',
    'I2C control bus speed <= max_i2c_freq_khz',
  ],
  link: [
    'SerDes forward-channel bandwidth capacity',
    'Link lock & eye margin (>= 5.0 dB target, >= 3.0 dB floor)',
    'Thermal soak derating (< 95.0 C)',
    'Adaptive Equalizer (AEQ) lock & retrain stability',
  ],
  deserializer: [
    'CSI-2 TX/RX lane count & lane-rate symmetry',
    'Aggregate CSI-2 payload + blanking utilization',
    'Virtual channel (VC) mapping & collision check',
    'Register readback verification',
  ],
  soc_capture: [
    'V4L2 frame drops & cadence stability',
    'VSync jitter (p95 & max)',
    'DMA-BUF vb2 ring starvation & headroom',
    'Pipeline latency spikes, IRQ & scheduler contention',
    'CSI-2 PCAP CRC & ECC error counters',
  ],
  isp: [
    'HDR highlight clipping % regression gate',
    'Shadow noise floor (dB) regression gate',
    'AWB ColorChecker Delta-E cast gate',
    'Edge MTF50 sharpness delta % gate',
  ],
};

export const RULE_TO_STAGE: Record<string, PipelineStage> = {
  embedded_lines_top_mismatch: 'imager',
  embedded_lines_bottom_mismatch: 'imager',
  metadata_offset_bytes_mismatch: 'imager',
  missing_post_soft_reset_sleep: 'imager',
  power_rail_order_violation: 'imager',
  power_rail_gap_violation: 'imager',
  reset_to_i2c_boot_delay_violation: 'serializer',
  i2c_frequency_exceeded: 'serializer',
  serdes_protocol_mismatch: 'serializer',
  unsupported_or_unknown_protocol: 'serializer',
  serdes_forward_bandwidth_exceeded: 'link',
  link_margin_critical: 'link',
  link_margin_warning: 'link',
  serdes_link_unlocked: 'link',
  thermal_soak_warning: 'link',
  aeq_lock_instability: 'link',
  csi_lane_count_mismatch: 'deserializer',
  csi_lane_rate_mismatch: 'deserializer',
  invalid_csi_lane_count: 'deserializer',
  csi_bandwidth_oversubscribed: 'deserializer',
  csi_bandwidth_low_headroom: 'deserializer',
  vc_id_collision: 'deserializer',
  vc_id_mapping_mismatch: 'deserializer',
  vc_id_out_of_range: 'deserializer',
  register_readback_diff: 'deserializer',
  v4l2_frame_drops: 'soc_capture',
  vsync_jitter_critical: 'soc_capture',
  vsync_jitter_warning: 'soc_capture',
  dmabuf_queue_starvation: 'soc_capture',
  dmabuf_low_headroom: 'soc_capture',
  pipeline_latency_spike_critical: 'soc_capture',
  pipeline_latency_spike_warning: 'soc_capture',
  irq_delay_contention: 'soc_capture',
  scheduler_wakeup_contention: 'soc_capture',
  csi_crc_errors_detected: 'soc_capture',
  csi_ecc_error_burst: 'soc_capture',
  csi_ecc_errors_present: 'soc_capture',
  hdr_highlight_clipping_regression: 'isp',
  hdr_highlight_clipping_warning: 'isp',
  shadow_noise_floor_regression: 'isp',
  shadow_noise_floor_warning: 'isp',
  awb_delta_e_regression: 'isp',
  awb_delta_e_warning: 'isp',
  edge_mtf50_regression: 'isp',
  edge_mtf50_warning: 'isp',
};

export const DEFAULT_SWAP_SELECTIONS = {
  serdesPairId: 'MAX96717_GMSL2',
  socId: 'ORIN_NVCSI',
} as const;

export interface ImagerSpec {
  id: string;
  part: string;
  vendor: string;
  width: number;
  height: number;
  fps: number;
  bpp: number;
  format: string;
  min_boot_delay_ms: number;
  max_i2c_freq_khz: number;
  embedded_lines_top: number;
  embedded_lines_bottom: number;
  metadata_offset_bytes: number;
}

export interface SerializerSpec {
  id: string;
  part: string;
  vendor: string;
  protocol: string;
  serdes_link_rate_mbps: number;
  min_boot_delay_ms: number;
  max_i2c_freq_khz: number;
  i2c_addr: string;
}

export interface DeserializerSpec {
  id: string;
  part: string;
  vendor: string;
  protocol: string;
  max_i2c_freq_khz: number;
  i2c_addr: string;
}

export interface SerdesPairSpec {
  id: string;
  label: string;
  serializer_id: string;
  deserializer_id: string;
}

export interface SocReceiverSpec {
  id: string;
  part: string;
  interface: string;
}

export interface IspProfilePreset {
  id: string;
  label: string;
  version: string;
  params: Record<string, number>;
  metrics: {
    highlight_clipping_pct: number;
    shadow_noise_floor_db: number;
    awb_delta_e: number;
    edge_mtf50: number;
  };
}

export const IMAGERS: Record<string, ImagerSpec> = {
  IMX728: {
    id: 'IMX728',
    part: 'Sony IMX728',
    vendor: 'Sony',
    width: 3840,
    height: 2160,
    fps: 30,
    bpp: 12,
    format: 'RAW12',
    min_boot_delay_ms: 5.0,
    max_i2c_freq_khz: 400,
    embedded_lines_top: 2,
    embedded_lines_bottom: 0,
    metadata_offset_bytes: 128,
  },
  AR0823AT: {
    id: 'AR0823AT',
    part: 'Onsemi AR0823AT',
    vendor: 'Onsemi',
    width: 3840,
    height: 2160,
    fps: 30,
    bpp: 12,
    format: 'RAW12',
    min_boot_delay_ms: 5.0,
    max_i2c_freq_khz: 400,
    embedded_lines_top: 2,
    embedded_lines_bottom: 0,
    metadata_offset_bytes: 128,
  },
  OX08B40: {
    id: 'OX08B40',
    part: 'OmniVision OX08B40',
    vendor: 'OmniVision',
    width: 3840,
    height: 2160,
    fps: 30,
    bpp: 12,
    format: 'RAW12',
    min_boot_delay_ms: 6.0,
    max_i2c_freq_khz: 400,
    embedded_lines_top: 2,
    embedded_lines_bottom: 2,
    metadata_offset_bytes: 128,
  },
  IMX623: {
    id: 'IMX623',
    part: 'Sony IMX623',
    vendor: 'Sony',
    width: 1920,
    height: 1536,
    fps: 30,
    bpp: 12,
    format: 'RAW12',
    min_boot_delay_ms: 4.0,
    max_i2c_freq_khz: 400,
    embedded_lines_top: 2,
    embedded_lines_bottom: 0,
    metadata_offset_bytes: 96,
  },
  AR0233AT: {
    id: 'AR0233AT',
    part: 'Onsemi AR0233AT',
    vendor: 'Onsemi',
    width: 2048,
    height: 1280,
    fps: 30,
    bpp: 12,
    format: 'RAW12',
    min_boot_delay_ms: 4.0,
    max_i2c_freq_khz: 400,
    embedded_lines_top: 2,
    embedded_lines_bottom: 0,
    metadata_offset_bytes: 96,
  },
};

export const SERIALIZERS: Record<string, SerializerSpec> = {
  MAX96717: {
    id: 'MAX96717',
    part: 'MAX96717',
    vendor: 'Analog Devices',
    protocol: 'GMSL2',
    serdes_link_rate_mbps: 6000,
    min_boot_delay_ms: 5.0,
    max_i2c_freq_khz: 400,
    i2c_addr: '0x40',
  },
  MAX96717F: {
    id: 'MAX96717F',
    part: 'MAX96717F',
    vendor: 'Analog Devices',
    protocol: 'GMSL3',
    serdes_link_rate_mbps: 12000,
    min_boot_delay_ms: 5.0,
    max_i2c_freq_khz: 1000,
    i2c_addr: '0x42',
  },
  MAX9295A: {
    id: 'MAX9295A',
    part: 'MAX9295A',
    vendor: 'Analog Devices',
    protocol: 'GMSL2',
    serdes_link_rate_mbps: 6000,
    min_boot_delay_ms: 5.0,
    max_i2c_freq_khz: 400,
    i2c_addr: '0x44',
  },
  DS90UB953: {
    id: 'DS90UB953',
    part: 'TI DS90UB953',
    vendor: 'Texas Instruments',
    protocol: 'FPD-Link III',
    serdes_link_rate_mbps: 4160,
    min_boot_delay_ms: 5.0,
    max_i2c_freq_khz: 400,
    i2c_addr: '0x18',
  },
  DS90UB971: {
    id: 'DS90UB971',
    part: 'TI DS90UB971',
    vendor: 'Texas Instruments',
    protocol: 'FPD-Link IV',
    serdes_link_rate_mbps: 13500,
    min_boot_delay_ms: 5.0,
    max_i2c_freq_khz: 1000,
    i2c_addr: '0x1A',
  },
  ASA_ML_TX8G: {
    id: 'ASA_ML_TX8G',
    part: 'ASA-ML TX8G',
    vendor: 'ASA Alliance',
    protocol: 'ASA-ML',
    serdes_link_rate_mbps: 16000,
    min_boot_delay_ms: 5.0,
    max_i2c_freq_khz: 1000,
    i2c_addr: '0x36',
  },
};

export const DESERIALIZERS: Record<string, DeserializerSpec> = {
  MAX96724: {
    id: 'MAX96724',
    part: 'MAX96724',
    vendor: 'Analog Devices',
    protocol: 'GMSL2',
    max_i2c_freq_khz: 400,
    i2c_addr: '0x27',
  },
  MAX96724_GMSL3: {
    id: 'MAX96724_GMSL3',
    part: 'MAX96724 (GMSL3)',
    vendor: 'Analog Devices',
    protocol: 'GMSL3',
    max_i2c_freq_khz: 1000,
    i2c_addr: '0x29',
  },
  MAX9296A: {
    id: 'MAX9296A',
    part: 'MAX9296A',
    vendor: 'Analog Devices',
    protocol: 'GMSL2',
    max_i2c_freq_khz: 400,
    i2c_addr: '0x48',
  },
  DS90UB960: {
    id: 'DS90UB960',
    part: 'TI DS90UB960',
    vendor: 'Texas Instruments',
    protocol: 'FPD-Link III',
    max_i2c_freq_khz: 400,
    i2c_addr: '0x3D',
  },
  DS90UB9702: {
    id: 'DS90UB9702',
    part: 'TI DS90UB9702',
    vendor: 'Texas Instruments',
    protocol: 'FPD-Link IV',
    max_i2c_freq_khz: 1000,
    i2c_addr: '0x30',
  },
  ASA_ML_RX8G: {
    id: 'ASA_ML_RX8G',
    part: 'ASA-ML RX8G',
    vendor: 'ASA Alliance',
    protocol: 'ASA-ML',
    max_i2c_freq_khz: 1000,
    i2c_addr: '0x2A',
  },
};

export const SERDES_PAIRS: Record<string, SerdesPairSpec> = {
  MAX96717_GMSL2: {
    id: 'MAX96717_GMSL2',
    label: 'MAX96717 / MAX96724 (GMSL2)',
    serializer_id: 'MAX96717',
    deserializer_id: 'MAX96724',
  },
  MAX96717F_GMSL3: {
    id: 'MAX96717F_GMSL3',
    label: 'MAX96717F / MAX96724 (GMSL3)',
    serializer_id: 'MAX96717F',
    deserializer_id: 'MAX96724_GMSL3',
  },
  MAX9295A_GMSL2: {
    id: 'MAX9295A_GMSL2',
    label: 'MAX9295A / MAX9296A (GMSL2)',
    serializer_id: 'MAX9295A',
    deserializer_id: 'MAX9296A',
  },
  DS90UB953_FPD3: {
    id: 'DS90UB953_FPD3',
    label: 'TI DS90UB953 / DS90UB960 (FPD-Link III)',
    serializer_id: 'DS90UB953',
    deserializer_id: 'DS90UB960',
  },
  DS90UB971_FPD4: {
    id: 'DS90UB971_FPD4',
    label: 'TI DS90UB971 / DS90UB9702 (FPD-Link IV)',
    serializer_id: 'DS90UB971',
    deserializer_id: 'DS90UB9702',
  },
  ASA_ML_8G: {
    id: 'ASA_ML_8G',
    label: 'ASA-ML TX8G / RX8G (ASA-ML)',
    serializer_id: 'ASA_ML_TX8G',
    deserializer_id: 'ASA_ML_RX8G',
  },
};

export const SOC_RECEIVERS: Record<string, SocReceiverSpec> = {
  ORIN_NVCSI: { id: 'ORIN_NVCSI', part: 'NVIDIA Jetson Orin CSI-2', interface: 'NVCSI-A' },
  LINUX_V4L2: { id: 'LINUX_V4L2', part: 'Linux V4L2 CSI-2 RX', interface: 'csi2_rx0' },
  AUTO_ISP_RX: { id: 'AUTO_ISP_RX', part: 'Automotive ISP CSI-2 RX', interface: 'isp_csi0' },
};

export const ISP_PROFILES: Record<string, IspProfilePreset> = {
  GOLDEN_V2_4_RC2: {
    id: 'GOLDEN_V2_4_RC2',
    label: 'Golden Baseline (v2.4-rc2)',
    version: 'v2.4-rc2',
    params: {
      tone_mapping_knee: 0.68,
      ltm_gain: 1.35,
      exposure_hdr_ratio: 16,
      awb_r_gain: 1.48,
      awb_b_gain: 1.62,
      denoise_3d_strength: 0.45,
      sharpen_gain: 0.52,
    },
    metrics: {
      highlight_clipping_pct: 0.9,
      shadow_noise_floor_db: -41.2,
      awb_delta_e: 1.8,
      edge_mtf50: 0.38,
    },
  },
  REGRESSION_V2_4_RC3: {
    id: 'REGRESSION_V2_4_RC3',
    label: 'Regression Candidate (v2.4-rc3)',
    version: 'v2.4-rc3',
    params: {
      tone_mapping_knee: 0.42,
      ltm_gain: 2.15,
      exposure_hdr_ratio: 8,
      awb_r_gain: 1.19,
      awb_b_gain: 2.05,
      denoise_3d_strength: 0.78,
      sharpen_gain: 0.52,
    },
    metrics: {
      highlight_clipping_pct: 8.6,
      shadow_noise_floor_db: -32.8,
      awb_delta_e: 6.4,
      edge_mtf50: 0.31,
    },
  },
  ORIN_MULTI_V2_5: {
    id: 'ORIN_MULTI_V2_5',
    label: 'Orin Multi-Cam Release (v2.5-orin)',
    version: 'v2.5-orin-multi',
    params: {
      tone_mapping_knee: 0.65,
      ltm_gain: 1.34,
      exposure_hdr_ratio: 16,
      awb_r_gain: 1.46,
      awb_b_gain: 1.61,
      denoise_3d_strength: 0.45,
      sharpen_gain: 0.54,
    },
    metrics: {
      highlight_clipping_pct: 0.8,
      shadow_noise_floor_db: -41.6,
      awb_delta_e: 1.6,
      edge_mtf50: 0.4,
    },
  },
};

export interface StageAttribution {
  stage: PipelineStage;
  label: string;
  parts: string[];
  status: VerdictStatus;
  finding_count: number;
  rules_triggered: string[];
  tests_evaluated: string[];
  findings: DiagnosticFinding[];
}

export interface ComponentSwapOptions {
  scenarioId?: string;
  imagerId?: string;
  serializerId?: string;
  deserializerId?: string;
  serdesPairId?: string;
  socId?: string;
  ispProfileId?: string;
}

export interface VariantMatrixCell {
  imager_id: string;
  imager_part: string;
  serdes_pair_id: string;
  serdes_label: string;
  protocol: string;
  overall_status: VerdictStatus;
  serdes_status: VerdictStatus;
  trace_status: VerdictStatus;
  iq_status: VerdictStatus;
  severity: IncidentSeverity;
  bandwidth_utilization_pct: number;
  raw_pixel_rate_mbps: number;
  finding_rules: string[];
  findings: DiagnosticFinding[];
  root_cause_title: string;
  swappedSerdes: SerdesConfig;
  swappedTrace: LinuxTraceLog;
  swappedIsp: IspParamsBundle;
}

export interface ComponentCoverageItem {
  component: string;
  stage: PipelineStage;
  stage_label: string;
  tests_evaluated: string[];
  rules_triggered: string[];
  scenarios: {
    scenario_id: string;
    shortTitle: string;
    stage_status: VerdictStatus;
    overall_status: VerdictStatus;
    rules_triggered: string[];
  }[];
}

function deepClone<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj)) as T;
}

export function attributeReportComponents(
  report: FullAnalysisReport
): Record<PipelineStage, StageAttribution> {
  const sm = report.serdes_report.metrics;
  const tm = report.trace_report.metrics;
  const im = report.iq_report.metrics;
  const links = report.serdes_report.links ?? [];

  const stageParts: Record<PipelineStage, string[]> = {
    imager: links.length > 0 ? Array.from(new Set(links.map((l) => l.sensor))).sort() : [sm.sensor],
    serializer: links.length > 0 ? Array.from(new Set(links.map((l) => l.serializer))).sort() : [sm.serializer],
    link: links.length > 0 ? Array.from(new Set(links.map((l) => l.protocol))).sort() : [sm.protocol],
    deserializer: links.length > 0 ? Array.from(new Set(links.map((l) => l.deserializer))).sort() : [sm.deserializer],
    soc_capture: [`${sm.soc_receiver} (${tm.v4l2_allocator})`],
    isp: [`${im.baseline_version} vs ${im.candidate_version}`],
  };

  const buckets: Record<PipelineStage, DiagnosticFinding[]> = {
    imager: [],
    serializer: [],
    link: [],
    deserializer: [],
    soc_capture: [],
    isp: [],
  };

  const allFindings = [
    ...report.serdes_report.findings,
    ...report.trace_report.findings,
    ...report.iq_report.findings,
  ];
  for (const f of allFindings) {
    const mapped =
      RULE_TO_STAGE[f.rule] ??
      (f.domain === 'media_trace' ? 'soc_capture' : f.domain === 'isp_iq' ? 'isp' : 'link');
    buckets[mapped].push(f);
  }

  const out = {} as Record<PipelineStage, StageAttribution>;
  for (const stage of STAGE_ORDER) {
    const fList = buckets[stage];
    const status: VerdictStatus = fList.some((f) => f.severity === 'CRITICAL')
      ? 'FAIL'
      : fList.some((f) => f.severity === 'WARNING')
        ? 'WARN'
        : 'PASS';
    out[stage] = {
      stage,
      label: STAGE_LABELS[stage],
      parts: stageParts[stage],
      status,
      finding_count: fList.length,
      rules_triggered: fList.map((f) => f.rule),
      tests_evaluated: STAGE_TESTS[stage],
      findings: fList,
    };
  }
  return out;
}

export function buildSwappedConfigs(
  serdesCfg: SerdesConfig,
  traceCfg: LinuxTraceLog,
  ispCfg: IspParamsBundle,
  opts: ComponentSwapOptions
): { serdes: SerdesConfig; trace: LinuxTraceLog; isp: IspParamsBundle } {
  const sCfg = deepClone(serdesCfg);
  const tCfg = deepClone(traceCfg);
  const iCfg = deepClone(ispCfg);

  let serId = opts.serializerId;
  let desId = opts.deserializerId;
  if (opts.serdesPairId && SERDES_PAIRS[opts.serdesPairId]) {
    const pair = SERDES_PAIRS[opts.serdesPairId];
    serId = serId || pair.serializer_id;
    desId = desId || pair.deserializer_id;
  }

  if (opts.imagerId && IMAGERS[opts.imagerId]) {
    const img = IMAGERS[opts.imagerId];
    sCfg.sensor = {
      part: img.part,
      width: img.width,
      height: img.height,
      fps: img.fps,
      bpp: img.bpp,
      format: img.format,
    };
    const vcs = sCfg.csi2?.virtual_channels ?? [];
    const targetVcs = sCfg.links && sCfg.links.length > 0 ? vcs.slice(0, 1) : vcs;
    for (const vc of targetVcs) {
      vc.width = img.width;
      vc.height = img.height;
      vc.fps = img.fps;
      vc.bpp = img.bpp;
      vc.data_type = img.format;
    }
    if (sCfg.csi2?.embedded_metadata) {
      sCfg.csi2.embedded_metadata.embedded_lines_top.expected = img.embedded_lines_top;
      sCfg.csi2.embedded_metadata.embedded_lines_bottom.expected = img.embedded_lines_bottom;
      sCfg.csi2.embedded_metadata.metadata_offset_bytes.expected = img.metadata_offset_bytes;
    }
    if (sCfg.i2c) {
      sCfg.i2c.min_boot_delay_ms = Math.max(sCfg.i2c.min_boot_delay_ms, img.min_boot_delay_ms);
    }
    if (sCfg.links && sCfg.links.length > 0) {
      sCfg.links[0].sensor = deepClone(sCfg.sensor);
    }
  }

  if (serId && SERIALIZERS[serId]) {
    const ser = SERIALIZERS[serId];
    sCfg.serializer = {
      part: ser.part,
      protocol: ser.protocol,
      i2c_addr: ser.i2c_addr,
    };
    sCfg.link_protocol = ser.protocol;
    sCfg.serdes_link_rate_mbps = ser.serdes_link_rate_mbps;
    if (sCfg.i2c) {
      sCfg.i2c.max_i2c_freq_khz = Math.min(sCfg.i2c.max_i2c_freq_khz, ser.max_i2c_freq_khz);
      sCfg.i2c.min_boot_delay_ms = Math.max(sCfg.i2c.min_boot_delay_ms, ser.min_boot_delay_ms);
    }
    if (sCfg.links && sCfg.links.length > 0) {
      sCfg.links[0].serializer = deepClone(sCfg.serializer);
      sCfg.links[0].link_protocol = ser.protocol;
      sCfg.links[0].serdes_link_rate_mbps = ser.serdes_link_rate_mbps;
    }
  }

  if (desId && DESERIALIZERS[desId]) {
    const des = DESERIALIZERS[desId];
    sCfg.deserializer = {
      part: des.part,
      protocol: des.protocol,
      i2c_addr: des.i2c_addr,
    };
    if (sCfg.i2c) {
      sCfg.i2c.max_i2c_freq_khz = Math.min(sCfg.i2c.max_i2c_freq_khz, des.max_i2c_freq_khz);
    }
    if (sCfg.links && sCfg.links.length > 0) {
      sCfg.links[0].deserializer = deepClone(sCfg.deserializer);
    }
  }

  if (opts.socId && SOC_RECEIVERS[opts.socId]) {
    const soc = SOC_RECEIVERS[opts.socId];
    sCfg.soc_receiver = { part: soc.part, interface: soc.interface };
  }

  if (opts.ispProfileId && ISP_PROFILES[opts.ispProfileId]) {
    const prof = ISP_PROFILES[opts.ispProfileId];
    iCfg.candidate = {
      version: prof.version,
      params: deepClone(prof.params),
      metrics: deepClone(prof.metrics),
    };
  }

  return { serdes: sCfg, trace: tCfg, isp: iCfg };
}

export function simulateComponentSwap(
  serdesCfg: SerdesConfig,
  traceCfg: LinuxTraceLog,
  ispCfg: IspParamsBundle,
  opts: ComponentSwapOptions
): {
  report: FullAnalysisReport;
  attribution: Record<PipelineStage, StageAttribution>;
  swappedSerdes: SerdesConfig;
  swappedTrace: LinuxTraceLog;
  swappedIsp: IspParamsBundle;
} {
  const { serdes, trace, isp } = buildSwappedConfigs(serdesCfg, traceCfg, ispCfg, opts);
  const scenarioId =
    opts.scenarioId || serdes.scenario_id || trace.scenario_id || isp.scenario_id || 'custom_variant';
  const serdesReport = validateSerdesConfig(serdes);
  const traceReport = analyzeLinuxTrace(trace);
  const iqReport = evaluateIspIq(isp);
  const synthesis = synthesizeTriage(
    scenarioId,
    serdes,
    trace,
    isp,
    serdesReport,
    traceReport,
    iqReport
  );
  const report: FullAnalysisReport = {
    schema_version: '1.0.0',
    scenario_id: scenarioId,
    overall_status: synthesis.overall_status,
    severity: synthesis.severity,
    primary_domain: synthesis.primary_domain,
    serdes_report: serdesReport,
    trace_report: traceReport,
    iq_report: iqReport,
    triage_synthesis: synthesis.triage_synthesis,
  };
  return {
    report,
    attribution: attributeReportComponents(report),
    swappedSerdes: serdes,
    swappedTrace: trace,
    swappedIsp: isp,
  };
}

export function evaluateVariantMatrix(
  serdesCfg: SerdesConfig,
  traceCfg: LinuxTraceLog,
  ispCfg: IspParamsBundle,
  scenarioId: string,
  imagerIds: string[] = Object.keys(IMAGERS),
  pairIds: string[] = Object.keys(SERDES_PAIRS),
  ispProfileId?: string,
  socId?: string
): {
  scenario_id: string;
  imagers: ImagerSpec[];
  serdes_pairs: SerdesPairSpec[];
  cells: VariantMatrixCell[];
} {
  const cells: VariantMatrixCell[] = [];
  for (const imgId of imagerIds) {
    for (const pairId of pairIds) {
      const { report, swappedSerdes, swappedTrace, swappedIsp } = simulateComponentSwap(
        serdesCfg,
        traceCfg,
        ispCfg,
        {
          scenarioId,
          imagerId: imgId,
          serdesPairId: pairId,
          ispProfileId,
          socId,
        }
      );
      const sm = report.serdes_report.metrics;
      const allFindings = [
        ...report.serdes_report.findings,
        ...report.trace_report.findings,
        ...report.iq_report.findings,
      ];
      cells.push({
        imager_id: imgId,
        imager_part: IMAGERS[imgId].part,
        serdes_pair_id: pairId,
        serdes_label: SERDES_PAIRS[pairId].label,
        protocol: sm.protocol,
        overall_status: report.overall_status,
        serdes_status: report.serdes_report.status,
        trace_status: report.trace_report.status,
        iq_status: report.iq_report.status,
        severity: report.severity,
        bandwidth_utilization_pct: sm.bandwidth_utilization_pct,
        raw_pixel_rate_mbps: sm.raw_pixel_rate_mbps,
        finding_rules: allFindings.map((f) => f.rule),
        findings: allFindings,
        root_cause_title: report.triage_synthesis.root_cause_title,
        swappedSerdes,
        swappedTrace,
        swappedIsp,
      });
    }
  }
  return {
    scenario_id: scenarioId,
    imagers: imagerIds.map((id) => IMAGERS[id]),
    serdes_pairs: pairIds.map((id) => SERDES_PAIRS[id]),
    cells,
  };
}

export function buildComponentCoverageMatrix(
  entries: { bundle: ScenarioBundle; report: FullAnalysisReport }[]
): {
  rows: {
    bundle: ScenarioBundle;
    report: FullAnalysisReport;
    stages: Record<PipelineStage, StageAttribution>;
  }[];
  by_component: ComponentCoverageItem[];
} {
  const rows = entries.map(({ bundle, report }) => ({
    bundle,
    report,
    stages: attributeReportComponents(report),
  }));

  const map = new Map<string, ComponentCoverageItem>();
  for (const row of rows) {
    for (const stage of STAGE_ORDER) {
      const info = row.stages[stage];
      for (const part of info.parts) {
        const key = `${stage}:${part}`;
        let item = map.get(key);
        if (!item) {
          item = {
            component: part,
            stage,
            stage_label: info.label,
            tests_evaluated: info.tests_evaluated,
            rules_triggered: [],
            scenarios: [],
          };
          map.set(key, item);
        }
        item.scenarios.push({
          scenario_id: row.bundle.id,
          shortTitle: row.bundle.shortTitle,
          stage_status: info.status,
          overall_status: row.report.overall_status,
          rules_triggered: info.rules_triggered,
        });
        for (const r of info.rules_triggered) {
          if (!item.rules_triggered.includes(r)) {
            item.rules_triggered.push(r);
          }
        }
      }
    }
  }

  const byComponent = Array.from(map.values()).sort(
    (a, b) => STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage) || a.component.localeCompare(b.component)
  );
  return { rows, by_component: byComponent };
}
