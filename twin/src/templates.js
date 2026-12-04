// Healthy hardware templates (derived from the lab's own fixtures) that the exporter specialises with simulated telemetry.
const rails = [
  { rail: 'DOVDD_1V8', order_expected: 1, order_actual: 1, turn_on_ms: 0.0, min_gap_after_prev_ms: 0.0 },
  { rail: 'DVDD_1V2', order_expected: 2, order_actual: 2, turn_on_ms: 2.0, min_gap_after_prev_ms: 1.0 },
  { rail: 'AVDD_2V8', order_expected: 3, order_actual: 3, turn_on_ms: 4.5, min_gap_after_prev_ms: 1.0 },
];
const csi = (id, port) => ({
  phy_type: 'D-PHY', tx_lanes: 4, rx_lanes: 4, tx_lane_rate_mbps: 1500, rx_lane_rate_mbps: 1500, protocol_overhead_factor: 1.2,
  virtual_channels: [{ stream_id: id, csi_port: port, tx_vc_id: 0, rx_vc_id: 0, data_type: 'RAW12', width: 3840, height: 2160, fps: 30, bpp: 12 }],
  embedded_metadata: {
    embedded_lines_top: { expected: 2, configured: 2 }, embedded_lines_bottom: { expected: 0, configured: 0 },
    metadata_offset_bytes: { expected: 128, configured: 128 },
  },
});
const sensor = (part) => ({ part, width: 3840, height: 2160, fps: 30, bpp: 12, format: 'RAW12' });

export const HARDWARE = {
  gmsl2: {
    label: 'GMSL2: IMX728 + MAX96717 + MAX96724 (Orin NVCSI)',
    base: {
      link_protocol: 'GMSL2', serdes_link_rate_mbps: 6000, sensor: sensor('Sony IMX728'),
      serializer: { part: 'MAX96717', protocol: 'GMSL2', i2c_addr: '0x40' },
      deserializer: { part: 'MAX96724', protocol: 'GMSL2', i2c_addr: '0x27' },
      soc_receiver: { part: 'NVIDIA Jetson Orin CSI-2', interface: 'NVCSI-A' },
      csi2: csi('imx728_front_wide', 'CSI0'),
      i2c: {
        reset_to_i2c_ms: 8.0, min_boot_delay_ms: 5.0, i2c_freq_khz: 400, max_i2c_freq_khz: 400,
        init_sequence: [
          { op: 'write', device: 'MAX96724', reg: '0x0010', val: '0x80', is_soft_reset: true, sleep_ms: 5.0, comment: 'Deserializer soft reset' },
          { op: 'write', device: 'MAX96717', reg: '0x0330', val: '0x04', comment: 'Set 4-lane CSI-2 RX' },
          { op: 'write', device: 'MAX96724', reg: '0x040B', val: '0x07', comment: 'Enable 4-lane D-PHY TX @ 1500 Mbps' },
        ],
        register_readbacks: [
          { device: 'MAX96717', reg: '0x0330', name: 'CSI_RX_LANES', expected: '0x04', actual: '0x04' },
          { device: 'MAX96724', reg: '0x040B', name: 'CSI_TX_OUT_EN', expected: '0x07', actual: '0x07' },
        ],
      },
      power_rails: rails,
    },
    thermalWarnC: 95,
  },
  fpdlink4: {
    label: 'FPD-Link IV: AR0823AT + DS90UB971 + DS90UB9702 (V4L2)',
    base: {
      link_protocol: 'FPD-Link IV', serdes_link_rate_mbps: 13500, sensor: sensor('Onsemi AR0823AT'),
      serializer: { part: 'TI DS90UB971', protocol: 'FPD-Link IV', i2c_addr: '0x1A' },
      deserializer: { part: 'TI DS90UB9702', protocol: 'FPD-Link IV', i2c_addr: '0x30' },
      soc_receiver: { part: 'Linux V4L2 CSI-2 RX', interface: 'csi2_rx1' },
      csi2: csi('ar0823_fpd4_front', 'CSI1'),
      i2c: {
        reset_to_i2c_ms: 10.0, min_boot_delay_ms: 5.0, i2c_freq_khz: 400, max_i2c_freq_khz: 400,
        init_sequence: [
          { op: 'write', device: 'DS90UB9702', reg: '0x01', val: '0x02', is_soft_reset: true, sleep_ms: 10.0, comment: 'Deserializer digital reset' },
          { op: 'write', device: 'DS90UB9702', reg: '0x33', val: '0x03', comment: 'Enable 4-lane D-PHY CSI-2 TX' },
        ],
        register_readbacks: [
          { device: 'DS90UB9702', reg: '0x33', name: 'CSI_CTL', expected: '0x03', actual: '0x03' },
          { device: 'DS90UB971', reg: '0x02', name: 'GENERAL_CFG', expected: '0x73', actual: '0x73' },
        ],
      },
      power_rails: rails,
    },
    thermalWarnC: 95,
  },
};
