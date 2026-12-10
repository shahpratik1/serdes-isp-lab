import type {
  HardwareNode,
  IspParamsBundle,
  LinuxTraceLog,
  ScenarioBundle,
  ScenarioCatalogSummary,
  ScenarioId,
  SerdesConfig,
} from '../../../shared/diagnostics';

import s1Serdes from '../../../fixtures/scenario_1_gmsl_crc_drop/serdes_config.json';
import s1Trace from '../../../fixtures/scenario_1_gmsl_crc_drop/linux_trace.json';
import s1Isp from '../../../fixtures/scenario_1_gmsl_crc_drop/isp_params.json';
import s1Svg from '../../../fixtures/scenario_1_gmsl_crc_drop/telemetry_chart.svg?raw';

import s2Serdes from '../../../fixtures/scenario_2_v4l2_dma_starvation/serdes_config.json';
import s2Trace from '../../../fixtures/scenario_2_v4l2_dma_starvation/linux_trace.json';
import s2Isp from '../../../fixtures/scenario_2_v4l2_dma_starvation/isp_params.json';
import s2Svg from '../../../fixtures/scenario_2_v4l2_dma_starvation/telemetry_chart.svg?raw';

import s3Serdes from '../../../fixtures/scenario_3_hdr_awb_regression/serdes_config.json';
import s3Trace from '../../../fixtures/scenario_3_hdr_awb_regression/linux_trace.json';
import s3Isp from '../../../fixtures/scenario_3_hdr_awb_regression/isp_params.json';
import s3Svg from '../../../fixtures/scenario_3_hdr_awb_regression/telemetry_chart.svg?raw';

import s4Serdes from '../../../fixtures/scenario_4_fpdlink_vc_bringup/serdes_config.json';
import s4Trace from '../../../fixtures/scenario_4_fpdlink_vc_bringup/linux_trace.json';
import s4Isp from '../../../fixtures/scenario_4_fpdlink_vc_bringup/isp_params.json';
import s4Svg from '../../../fixtures/scenario_4_fpdlink_vc_bringup/telemetry_chart.svg?raw';

import s5Serdes from '../../../fixtures/scenario_5_fpdlink4_margin_warn/serdes_config.json';
import s5Trace from '../../../fixtures/scenario_5_fpdlink4_margin_warn/linux_trace.json';
import s5Isp from '../../../fixtures/scenario_5_fpdlink4_margin_warn/isp_params.json';
import s5Svg from '../../../fixtures/scenario_5_fpdlink4_margin_warn/telemetry_chart.svg?raw';

import s6Serdes from '../../../fixtures/scenario_6_orin_multicam_healthy/serdes_config.json';
import s6Trace from '../../../fixtures/scenario_6_orin_multicam_healthy/linux_trace.json';
import s6Isp from '../../../fixtures/scenario_6_orin_multicam_healthy/isp_params.json';
import s6Svg from '../../../fixtures/scenario_6_orin_multicam_healthy/telemetry_chart.svg?raw';

import s7Serdes from '../../../fixtures/scenario_7_orin_multicam_stress/serdes_config.json';
import s7Trace from '../../../fixtures/scenario_7_orin_multicam_stress/linux_trace.json';
import s7Isp from '../../../fixtures/scenario_7_orin_multicam_stress/isp_params.json';
import s7Svg from '../../../fixtures/scenario_7_orin_multicam_stress/telemetry_chart.svg?raw';

export const SCENARIO_BUNDLES: Record<ScenarioId, ScenarioBundle> = {
  scenario_1_gmsl_crc_drop: {
    id: 'scenario_1_gmsl_crc_drop',
    label: 'Scenario 1: GMSL2 Thermal CRC & Drops',
    shortTitle: 'GMSL2 Thermal Drops',
    subtitle:
      'Sony IMX728 + MAX96717 GMSL2 + MAX96724 -> NVIDIA Jetson Orin CSI-2 under 105C soak',
    serdes: s1Serdes as unknown as SerdesConfig,
    trace: s1Trace as unknown as LinuxTraceLog,
    isp: s1Isp as unknown as IspParamsBundle,
    telemetrySvg: s1Svg,
  },
  scenario_2_v4l2_dma_starvation: {
    id: 'scenario_2_v4l2_dma_starvation',
    label: 'Scenario 2: V4L2 DMA-BUF Starvation',
    shortTitle: 'V4L2 DMA Starvation',
    subtitle:
      'Onsemi AR0823AT + TI DS90UB953 FPD-Link III + TI DS90UB960 -> Linux V4L2 18ms latency spikes',
    serdes: s2Serdes as unknown as SerdesConfig,
    trace: s2Trace as unknown as LinuxTraceLog,
    isp: s2Isp as unknown as IspParamsBundle,
    telemetrySvg: s2Svg,
  },
  scenario_3_hdr_awb_regression: {
    id: 'scenario_3_hdr_awb_regression',
    label: 'Scenario 3: HDR Blowout & AWB Regression',
    shortTitle: 'ISP HDR / AWB Drift',
    subtitle:
      'OmniVision OX08B40 + ASA-ML 8G -> Tunnel-exit highlight clipping & low-light noise creep',
    serdes: s3Serdes as unknown as SerdesConfig,
    trace: s3Trace as unknown as LinuxTraceLog,
    isp: s3Isp as unknown as IspParamsBundle,
    telemetrySvg: s3Svg,
  },
  scenario_4_fpdlink_vc_bringup: {
    id: 'scenario_4_fpdlink_vc_bringup',
    label: 'Scenario 4: FPD-Link III Bring-Up Fault',
    shortTitle: 'FPD-Link III Bring-Up',
    subtitle:
      'Onsemi AR0823AT + TI DS90UB953 + TI DS90UB960 -> CSI-2 VC collision, metadata offset & I2C fault',
    serdes: s4Serdes as unknown as SerdesConfig,
    trace: s4Trace as unknown as LinuxTraceLog,
    isp: s4Isp as unknown as IspParamsBundle,
    telemetrySvg: s4Svg,
  },
  scenario_5_fpdlink4_margin_warn: {
    id: 'scenario_5_fpdlink4_margin_warn',
    label: 'Scenario 5: FPD-Link IV 13.5G Margin Watch',
    shortTitle: 'FPD-Link IV Warn',
    subtitle:
      'Onsemi AR0823AT + TI DS90UB971 + TI DS90UB9702 -> Marginal link eye at 96.5C & tight ISP headroom',
    serdes: s5Serdes as unknown as SerdesConfig,
    trace: s5Trace as unknown as LinuxTraceLog,
    isp: s5Isp as unknown as IspParamsBundle,
    telemetrySvg: s5Svg,
  },
  scenario_6_orin_multicam_healthy: {
    id: 'scenario_6_orin_multicam_healthy',
    label: 'Scenario 6: 5-Cam Jetson Orin Healthy Bench',
    shortTitle: '5-Cam Orin PASS',
    subtitle:
      '5x Multi-SerDes (IMX728/AR0823AT/OX08B40/IMX623/AR0233) -> Jetson Orin CSI-2 clean baseline',
    serdes: s6Serdes as unknown as SerdesConfig,
    trace: s6Trace as unknown as LinuxTraceLog,
    isp: s6Isp as unknown as IspParamsBundle,
    telemetrySvg: s6Svg,
  },
  scenario_7_orin_multicam_stress: {
    id: 'scenario_7_orin_multicam_stress',
    label: 'Scenario 7: 5-Cam Orin Stress Test',
    shortTitle: '5-Cam Orin Stress',
    subtitle:
      '5x Multi-SerDes simultaneously stressed -> GMSL2 CRC drop, FPD-Link IV I2C fault & DMA contention',
    serdes: s7Serdes as unknown as SerdesConfig,
    trace: s7Trace as unknown as LinuxTraceLog,
    isp: s7Isp as unknown as IspParamsBundle,
    telemetrySvg: s7Svg,
  },
};

export const SCENARIO_LIST: ScenarioBundle[] = Object.values(SCENARIO_BUNDLES);

const SUMMARY_META: Record<
  ScenarioId,
  { symptomTag: string; symptomPlain: string; expectedStatus: 'PASS' | 'WARN' | 'FAIL' }
> = {
  scenario_1_gmsl_crc_drop: {
    symptomTag: 'Dropped Frames / Heat',
    symptomPlain: 'Camera drops frames when hot (105C coax soak & CRC errors)',
    expectedStatus: 'FAIL',
  },
  scenario_2_v4l2_dma_starvation: {
    symptomTag: 'Latency Spikes / Stutter',
    symptomPlain: 'Video stutters with 18ms Linux memory & IRQ stalls',
    expectedStatus: 'FAIL',
  },
  scenario_3_hdr_awb_regression: {
    symptomTag: 'Image Quality Drift',
    symptomPlain: 'Bright tunnel exits clip white & night shadows turn noisy',
    expectedStatus: 'FAIL',
  },
  scenario_4_fpdlink_vc_bringup: {
    symptomTag: 'No Video / Bring-Up Bug',
    symptomPlain: 'Fresh board fails bring-up (virtual channel & I2C mismatch)',
    expectedStatus: 'FAIL',
  },
  scenario_5_fpdlink4_margin_warn: {
    symptomTag: 'Borderline Margin Watch',
    symptomPlain: 'Video runs now, but cable eye margin is close to cutoff',
    expectedStatus: 'WARN',
  },
  scenario_6_orin_multicam_healthy: {
    symptomTag: 'Healthy Reference',
    symptomPlain: 'All 5 surround-view cameras pass with strong margin',
    expectedStatus: 'PASS',
  },
  scenario_7_orin_multicam_stress: {
    symptomTag: 'Multi-Camera Faults',
    symptomPlain: '5-camera rig hits simultaneous link, I2C, and DMA overload',
    expectedStatus: 'FAIL',
  },
};

function nodePart(node: string | HardwareNode | undefined, fallback: string): string {
  if (!node) return fallback;
  return typeof node === 'string' ? node : node.part ?? fallback;
}

export const SCENARIO_SUMMARIES: ScenarioCatalogSummary[] = SCENARIO_LIST.map((b) => {
  const meta = SUMMARY_META[b.id];
  const links = b.serdes.links ?? [];
  const ser = nodePart(b.serdes.serializer, 'Serializer');
  const des = nodePart(b.serdes.deserializer, 'Deserializer');
  const soc = nodePart(b.serdes.soc_receiver, 'SoC CSI-2');
  const sen = nodePart(b.serdes.sensor, 'Sensor');
  return {
    id: b.id,
    label: b.label,
    shortTitle: b.shortTitle,
    subtitle: b.subtitle,
    symptomTag: meta.symptomTag,
    symptomPlain: meta.symptomPlain,
    expectedStatus: meta.expectedStatus,
    serdesStandard: b.serdes.link_protocol ?? b.serdes.protocol ?? 'GMSL2',
    hardwareSummary: `${sen} · ${ser} -> ${des} -> ${soc}`,
    linkCount: links.length || 1,
    sensor: sen,
    serializer: ser,
    deserializer: des,
    soc,
  };
});

export function getScenarioBundle(id: string): ScenarioBundle | undefined {
  if (!Object.hasOwn(SCENARIO_BUNDLES, id)) return undefined;
  return SCENARIO_BUNDLES[id as ScenarioId];
}
