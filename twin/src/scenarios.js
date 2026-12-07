// Named twin scenarios used to generate committed fixtures (fixtures_twin/) and by the web tab presets.
import { GOLDEN_ISP } from './bundle.js';
import { PRESET_UNTUNED } from './isp.js';

const WEAK_ISP = { ...PRESET_UNTUNED, ccmMode: 'identity' };
export const TWIN_SCENARIOS = [
  { id: 'twin_1_healthy_gmsl2', domain: 'none', hardware: 'gmsl2', title: 'Healthy GMSL2 baseline', expect: 'PASS' },
  { id: 'twin_2_emc_burst_gmsl2', domain: 'media_trace', hardware: 'gmsl2', title: 'EMC burst and link lock loss', enabled: { bitErrors: true, drops: true, linkLoss: true }, expect: 'FAIL' },
  { id: 'twin_3_overtemp_fpdlink4', domain: 'serdes', hardware: 'fpdlink4', title: 'Thermal soak on FPD-Link IV', enabled: { overtemp: true }, expect: 'FAIL' },
  { id: 'twin_4_dma_starvation', domain: 'media_trace', hardware: 'gmsl2', title: 'V4L2 consumer stall and IRQ storm', system: { dmaStarve: { from: 40, to: 75 }, irqStorm: { from: 40, to: 75 } }, expect: 'FAIL' },
  { id: 'twin_5_untuned_isp_tungsten', domain: 'isp_iq', hardware: 'gmsl2', title: 'Untuned ISP under tungsten light', sensor: { illum: 'A' }, isp: WEAK_ISP, expect: 'FAIL' },
  { id: 'twin_6_lowlight_highgain', domain: 'isp_iq', hardware: 'fpdlink4', title: 'Night scene with high analogue gain', sensor: { brightness: 0.04, gain: 8 }, isp: { ...GOLDEN_ISP, nr: 0 }, expect: 'FAIL' },
];
