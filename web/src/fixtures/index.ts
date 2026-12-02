import type { IspParamsBundle, LinuxTraceLog, ScenarioBundle, ScenarioId, SerdesConfig } from '../types/diagnostics';

import s1Serdes from './scenario_1_gmsl_crc_drop/serdes_config.json';
import s1Trace from './scenario_1_gmsl_crc_drop/linux_trace.json';
import s1Isp from './scenario_1_gmsl_crc_drop/isp_params.json';
import s1Svg from './scenario_1_gmsl_crc_drop/telemetry_chart.svg?raw';

import s2Serdes from './scenario_2_v4l2_dma_starvation/serdes_config.json';
import s2Trace from './scenario_2_v4l2_dma_starvation/linux_trace.json';
import s2Isp from './scenario_2_v4l2_dma_starvation/isp_params.json';
import s2Svg from './scenario_2_v4l2_dma_starvation/telemetry_chart.svg?raw';

import s3Serdes from './scenario_3_hdr_awb_regression/serdes_config.json';
import s3Trace from './scenario_3_hdr_awb_regression/linux_trace.json';
import s3Isp from './scenario_3_hdr_awb_regression/isp_params.json';
import s3Svg from './scenario_3_hdr_awb_regression/telemetry_chart.svg?raw';

import s4Serdes from './scenario_4_fpdlink_vc_bringup/serdes_config.json';
import s4Trace from './scenario_4_fpdlink_vc_bringup/linux_trace.json';
import s4Isp from './scenario_4_fpdlink_vc_bringup/isp_params.json';
import s4Svg from './scenario_4_fpdlink_vc_bringup/telemetry_chart.svg?raw';

import s5Serdes from './scenario_5_fpdlink4_margin_warn/serdes_config.json';
import s5Trace from './scenario_5_fpdlink4_margin_warn/linux_trace.json';
import s5Isp from './scenario_5_fpdlink4_margin_warn/isp_params.json';
import s5Svg from './scenario_5_fpdlink4_margin_warn/telemetry_chart.svg?raw';

import s6Serdes from './scenario_6_orin_multicam_healthy/serdes_config.json';
import s6Trace from './scenario_6_orin_multicam_healthy/linux_trace.json';
import s6Isp from './scenario_6_orin_multicam_healthy/isp_params.json';
import s6Svg from './scenario_6_orin_multicam_healthy/telemetry_chart.svg?raw';

import s7Serdes from './scenario_7_orin_multicam_stress/serdes_config.json';
import s7Trace from './scenario_7_orin_multicam_stress/linux_trace.json';
import s7Isp from './scenario_7_orin_multicam_stress/isp_params.json';
import s7Svg from './scenario_7_orin_multicam_stress/telemetry_chart.svg?raw';

export const SCENARIO_BUNDLES: Record<ScenarioId, ScenarioBundle> = {
  scenario_1_gmsl_crc_drop: {
    id: 'scenario_1_gmsl_crc_drop',
    label: 'Scenario 1 · GMSL2 Thermal CRC Drop',
    shortTitle: 'S1: GMSL2 CRC',
    subtitle: 'Sony IMX728 + MAX96717/MAX96724 → Orin CSI-2 (105°C Thermal Soak)',
    serdes: s1Serdes as SerdesConfig,
    trace: s1Trace as LinuxTraceLog,
    isp: s1Isp as IspParamsBundle,
    telemetrySvg: s1Svg,
  },
  scenario_2_v4l2_dma_starvation: {
    id: 'scenario_2_v4l2_dma_starvation',
    label: 'Scenario 2 · V4L2 DMA-BUF Starvation',
    shortTitle: 'S2: V4L2 DMA',
    subtitle: 'Onsemi AR0823AT + TI DS90UB953/960 → Linux V4L2 vb2-dma-contig',
    serdes: s2Serdes as SerdesConfig,
    trace: s2Trace as LinuxTraceLog,
    isp: s2Isp as IspParamsBundle,
    telemetrySvg: s2Svg,
  },
  scenario_3_hdr_awb_regression: {
    id: 'scenario_3_hdr_awb_regression',
    label: 'Scenario 3 · ISP HDR/AWB Regression',
    shortTitle: 'S3: ISP IQ Gate',
    subtitle: 'OmniVision OX08B40 + ASA-ML → Automotive ISP v2.4-rc3 Gate',
    serdes: s3Serdes as SerdesConfig,
    trace: s3Trace as LinuxTraceLog,
    isp: s3Isp as IspParamsBundle,
    telemetrySvg: s3Svg,
  },
  scenario_4_fpdlink_vc_bringup: {
    id: 'scenario_4_fpdlink_vc_bringup',
    label: 'Scenario 4 · Dual FPD-Link III VC & Lane Bring-up',
    shortTitle: 'S4: FPD3 Bring-up',
    subtitle: 'Dual Onsemi AR0823AT + TI DS90UB953/960 → CSI-2 VC Collision & Lane Mismatch',
    serdes: s4Serdes as SerdesConfig,
    trace: s4Trace as LinuxTraceLog,
    isp: s4Isp as IspParamsBundle,
    telemetrySvg: s4Svg,
  },
  scenario_5_fpdlink4_margin_warn: {
    id: 'scenario_5_fpdlink4_margin_warn',
    label: 'Scenario 5 · FPD-Link IV 96.5°C Margin Warn',
    shortTitle: 'S5: FPD4 Warn',
    subtitle: 'Onsemi AR0823AT + TI DS90UB971/9702 → Linux V4L2 (Marginal Eye & ECC)',
    serdes: s5Serdes as SerdesConfig,
    trace: s5Trace as LinuxTraceLog,
    isp: s5Isp as IspParamsBundle,
    telemetrySvg: s5Svg,
  },
  scenario_6_orin_multicam_healthy: {
    id: 'scenario_6_orin_multicam_healthy',
    label: 'Scenario 6 · 5-Cam Orin Multi-SerDes Healthy',
    shortTitle: 'S6: 5-Cam Orin PASS',
    subtitle: 'IMX728(GMSL2) + AR0823(FPD3) + OX08B40(GMSL3) + IMX623(FPD4) + AR0233(GMSL2) → Orin CSI-2',
    serdes: s6Serdes as SerdesConfig,
    trace: s6Trace as LinuxTraceLog,
    isp: s6Isp as IspParamsBundle,
    telemetrySvg: s6Svg,
  },
  scenario_7_orin_multicam_stress: {
    id: 'scenario_7_orin_multicam_stress',
    label: 'Scenario 7 · 5-Cam Orin Multi-SerDes Stress',
    shortTitle: 'S7: 5-Cam Orin FAIL',
    subtitle: '5-Camera Jetson Orin CSI-2 Contention (VC Collision + Thermal Margin + DMA-BUF + IQ)',
    serdes: s7Serdes as SerdesConfig,
    trace: s7Trace as LinuxTraceLog,
    isp: s7Isp as IspParamsBundle,
    telemetrySvg: s7Svg,
  },
};

export const SCENARIO_LIST: ScenarioBundle[] = [
  SCENARIO_BUNDLES.scenario_1_gmsl_crc_drop,
  SCENARIO_BUNDLES.scenario_2_v4l2_dma_starvation,
  SCENARIO_BUNDLES.scenario_3_hdr_awb_regression,
  SCENARIO_BUNDLES.scenario_4_fpdlink_vc_bringup,
  SCENARIO_BUNDLES.scenario_5_fpdlink4_margin_warn,
  SCENARIO_BUNDLES.scenario_6_orin_multicam_healthy,
  SCENARIO_BUNDLES.scenario_7_orin_multicam_stress,
];
