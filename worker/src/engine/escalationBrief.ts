import type {
  DiagnosticDomain,
  DiagnosticFinding,
  FullAnalysisReport,
  IncidentSeverity,
  IqReport,
  IspParamsBundle,
  LinuxTraceLog,
  SerdesConfig,
  SerdesReport,
  TraceReport,
  TriageSynthesis,
  VerdictStatus,
} from '../../../shared/diagnostics';

const DOMAIN_OWNER_MAP: Record<DiagnosticDomain, string> = {
  serdes: 'SerDes / Camera Module Hardware & Link Bring-up Team',
  media_trace: 'Embedded Linux BSP / V4L2 Media & RT Kernel Team',
  isp_iq: 'ISP Tuning & Imaging Pipeline Team',
  none: 'No escalation required (All checks passed)',
};

function buildCausalChain(
  primaryDomain: DiagnosticDomain,
  serdesReport: SerdesReport,
  traceReport: TraceReport,
  iqReport: IqReport
): string[] {
  const sm = serdesReport.metrics;
  const tm = traceReport.metrics;
  const im = iqReport.metrics;
  const chain: string[] = [];

  if (primaryDomain === 'serdes') {
    if (sm.temperature_c !== null && sm.temperature_c >= 95.0) {
      chain.push(
        `Thermal soak at ${sm.temperature_c.toFixed(1)} C and AEQ instability (aeq_locked=${String(sm.aeq_locked)}, oscillation=${String(sm.aeq_oscillation)}) degraded SerDes channel.`
      );
    }
    if (sm.link_margin_db !== null && sm.link_margin_db < 5.0) {
      chain.push(
        `SerDes link margin collapsed to ${sm.link_margin_db.toFixed(1)} dB (< 3.0 dB CRITICAL floor).`
      );
    }
    if (
      sm.reset_to_i2c_ms !== null &&
      sm.min_boot_delay_ms !== null &&
      sm.reset_to_i2c_ms < sm.min_boot_delay_ms
    ) {
      chain.push(
        `I2C init started at ${sm.reset_to_i2c_ms.toFixed(1)} ms after reset (< ${sm.min_boot_delay_ms.toFixed(1)} ms minimum boot delay).`
      );
    }
    if (
      sm.metadata_offset_bytes_expected !== null &&
      sm.metadata_offset_bytes_configured !== null &&
      sm.metadata_offset_bytes_expected !== sm.metadata_offset_bytes_configured
    ) {
      chain.push(
        `Embedded metadata offset configured as ${sm.metadata_offset_bytes_configured} B instead of expected ${sm.metadata_offset_bytes_expected} B.`
      );
    }
    for (const f of serdesReport.findings) {
      if (
        [
          'csi_lane_count_mismatch',
          'csi_lane_rate_mismatch',
          'csi_bandwidth_oversubscribed',
          'vc_id_collision',
          'vc_id_mapping_mismatch',
          'register_readback_diff',
          'power_rail_order_violation',
          'power_rail_gap_violation',
          'missing_post_soft_reset_sleep',
          'reset_to_i2c_boot_delay_violation',
          'link_margin_critical',
        ].includes(f.rule)
      ) {
        if (!chain.includes(f.message)) {
          chain.push(f.message);
        }
      }
    }
    if (tm.csi_crc_errors > 0 || tm.csi_ecc_errors > 0 || tm.dropped_frames > 0) {
      chain.push(
        `Physical link corruption triggered ${tm.csi_ecc_errors} CSI-2 ECC and ${tm.csi_crc_errors} CRC errors, resulting in ${tm.dropped_frames}/${tm.total_frames} (${tm.drop_rate_pct.toFixed(2)}%) dropped frames.`
      );
    }
  } else if (primaryDomain === 'media_trace') {
    if (tm.max_irq_delay_ms > 3.0 || tm.max_sched_latency_ms > 5.0) {
      const cpus = tm.contended_cpus.length > 0 ? tm.contended_cpus.join(', ') : 'host CPU';
      chain.push(
        `IRQ/scheduler contention on ${cpus} (irq_delay=${tm.max_irq_delay_ms.toFixed(2)} ms, sched_latency=${tm.max_sched_latency_ms.toFixed(2)} ms) stalled vb2_dqbuf/ISP processing.`
      );
    }
    if (tm.max_spike_over_baseline_ms >= 15.0 || tm.latency_ms_max > 25.0) {
      chain.push(
        `Pipeline latency spiked to ${tm.latency_ms_max.toFixed(1)} ms (+${tm.max_spike_over_baseline_ms.toFixed(1)} ms over ${tm.baseline_latency_ms.toFixed(1)} ms nominal).`
      );
    }
    if (tm.min_dmabuf_free_count <= 1 || tm.dmabuf_starvation_events > 0) {
      chain.push(
        `V4L2 ${tm.v4l2_allocator} ${tm.dmabuf_ring_size}-buffer ring exhausted to min_dmabuf_free_count=${tm.min_dmabuf_free_count} across ${tm.dmabuf_starvation_events} starvation events.`
      );
    }
    if (tm.dropped_frames > 0 || tm.vsync_jitter_ms_p95 > 3.0) {
      chain.push(
        `Queue starvation caused ${tm.dropped_frames}/${tm.total_frames} (${tm.drop_rate_pct.toFixed(2)}%) frame drops and ${tm.vsync_jitter_ms_p95.toFixed(2)} ms p95 VSync jitter.`
      );
    }
  } else if (primaryDomain === 'isp_iq') {
    if (iqReport.param_diffs.length > 0) {
      const diffStr = iqReport.param_diffs
        .slice(0, 6)
        .map((d) => `${d.param} (${d.baseline} -> ${d.candidate})`)
        .join(', ');
      chain.push(
        `Candidate ${im.candidate_version} modified ISP tuning vs ${im.baseline_version}: ${diffStr}.`
      );
    }
    for (const f of iqReport.findings) {
      chain.push(f.message);
    }
  } else {
    chain.push('All SerDes, CSI-2, Linux V4L2/DMA-BUF media trace, and ISP IQ regression checks passed.');
  }

  return chain;
}

export function synthesizeTriage(
  scenarioId: string,
  _serdesCfg: SerdesConfig,
  _traceCfg: LinuxTraceLog,
  _ispCfg: IspParamsBundle,
  serdesReport: SerdesReport,
  traceReport: TraceReport,
  iqReport: IqReport
): {
  overall_status: VerdictStatus;
  severity: IncidentSeverity;
  primary_domain: DiagnosticDomain;
  triage_synthesis: TriageSynthesis;
} {
  const statuses = [serdesReport.status, traceReport.status, iqReport.status];
  const overallStatus: VerdictStatus = statuses.includes('FAIL')
    ? 'FAIL'
    : statuses.includes('WARN')
      ? 'WARN'
      : 'PASS';

  let severity: IncidentSeverity = 'NONE';
  if (serdesReport.status === 'FAIL' || traceReport.status === 'FAIL') severity = 'P0';
  else if (iqReport.status === 'FAIL') severity = 'P1';
  else if (overallStatus === 'WARN') severity = 'P2';

  let primaryDomain: DiagnosticDomain = 'none';
  if (serdesReport.status === 'FAIL') primaryDomain = 'serdes';
  else if (traceReport.status === 'FAIL') primaryDomain = 'media_trace';
  else if (iqReport.status === 'FAIL') primaryDomain = 'isp_iq';
  else if (serdesReport.status === 'WARN') primaryDomain = 'serdes';
  else if (traceReport.status === 'WARN') primaryDomain = 'media_trace';
  else if (iqReport.status === 'WARN') primaryDomain = 'isp_iq';

  const domainReports = {
    serdes: serdesReport,
    media_trace: traceReport,
    isp_iq: iqReport,
  } as const;

  const secondaryDomains = (['serdes', 'media_trace', 'isp_iq'] as const).filter(
    (name) => name !== primaryDomain && domainReports[name].status !== 'PASS'
  );

  let rootCauseTitle = 'Pipeline Healthy — All Diagnostic Gates Passed';
  let rootCauseSummary = 'No SerDes, Linux V4L2 trace, or ISP IQ regressions detected.';
  if (primaryDomain !== 'none') {
    const rep = domainReports[primaryDomain];
    rootCauseTitle = rep.findings[0]?.title ?? rep.summary;
    rootCauseSummary = rep.summary;
  }

  const causalChain = buildCausalChain(primaryDomain, serdesReport, traceReport, iqReport);
  const allFindings: DiagnosticFinding[] = [
    ...serdesReport.findings,
    ...traceReport.findings,
    ...iqReport.findings,
  ].sort(
    (a, b) =>
      (a.severity === 'CRITICAL' ? 0 : 1) - (b.severity === 'CRITICAL' ? 0 : 1) ||
      a.domain.localeCompare(b.domain) ||
      a.id.localeCompare(b.id)
  );

  const seenRecs = new Set<string>();
  const requestedActions: string[] = [];
  for (const f of allFindings) {
    const rec = `[${f.id} | ${f.owner}] ${f.recommendation}`;
    if (!seenRecs.has(rec)) {
      seenRecs.add(rec);
      requestedActions.push(rec);
    }
  }
  if (requestedActions.length === 0) {
    requestedActions.push('No corrective action required; pipeline approved for release.');
  }

  const reproductionSteps = [
    `Run deterministic CLI triage: \`python3 -m serdes_isp.cli analyze --bundle fixtures/${scenarioId} --format both\``,
    'Inspect `serdes_config.json`, `linux_trace.json`, and `isp_params.json` in the scenario bundle.',
    `Verify \`primary_domain=${primaryDomain}\`, \`overall_status=${overallStatus}\`, and \`severity=${severity}\` in generated JSON report.`,
  ];

  return {
    overall_status: overallStatus,
    severity,
    primary_domain: primaryDomain,
    triage_synthesis: {
      primary_domain: primaryDomain,
      secondary_domains: [...secondaryDomains],
      overall_status: overallStatus,
      severity,
      root_cause_title: rootCauseTitle,
      root_cause_summary: rootCauseSummary,
      causal_chain: causalChain,
      escalation_owner: DOMAIN_OWNER_MAP[primaryDomain],
      reproduction_steps: reproductionSteps,
      requested_supplier_actions: requestedActions,
    },
  };
}

function fmtVal(val: unknown): string {
  if (val === null || val === undefined) return 'N/A';
  if (Array.isArray(val)) return val.map(String).join(', ');
  if (typeof val === 'object') {
    return Object.entries(val as Record<string, unknown>)
      .map(([k, v]) => `${k}=${String(v)}`)
      .join(', ');
  }
  return String(val);
}

export function generateSupplierEscalationMarkdown(
  report: FullAnalysisReport,
  serdesCfg: SerdesConfig,
  _traceCfg: LinuxTraceLog,
  _ispCfg: IspParamsBundle
): string {
  const syn = report.triage_synthesis;
  const sm = report.serdes_report.metrics;
  const tm = report.trace_report.metrics;
  const im = report.iq_report.metrics;
  const allFindings = [
    ...report.serdes_report.findings,
    ...report.trace_report.findings,
    ...report.iq_report.findings,
  ];

  const sensorObj = typeof serdesCfg.sensor === 'object' ? serdesCfg.sensor : undefined;
  const sensorMode =
    sensorObj?.width && sensorObj?.height
      ? `${sensorObj.width}x${sensorObj.height} @ ${sensorObj.fps ?? tm.target_fps} fps (${sensorObj.format ?? `RAW${sensorObj.bpp ?? 12}`})`
      : `${tm.target_fps} fps`;

  const lines: string[] = [
    '# Supplier Escalation Brief',
    '',
    `**Scenario:** \`${report.scenario_id}\` | **Schema:** \`${report.schema_version}\` | **Verdict:** \`${report.overall_status}\` (\`${report.severity}\`) | **Primary Domain:** \`${report.primary_domain}\``,
    '',
    '## Executive Summary & Triage Verdict',
    '',
    '| Field | Value |',
    '| --- | --- |',
    `| Overall Status | **${report.overall_status}** |`,
    `| Severity | **${report.severity}** |`,
    `| Primary Domain | \`${report.primary_domain}\` |`,
    `| Secondary Affected Domains | ${syn.secondary_domains.map((d) => `\`${d}\``).join(', ') || 'None'} |`,
    `| Domain Statuses | SerDes: \`${report.serdes_report.status}\` / Media Trace: \`${report.trace_report.status}\` / ISP IQ: \`${report.iq_report.status}\` |`,
    `| Escalation Owner | ${syn.escalation_owner} |`,
    `| Root Cause | ${syn.root_cause_title} |`,
    '',
    `**Summary:** ${syn.root_cause_summary}`,
    '',
    '**Deterministic Causal Chain:**',
    ...syn.causal_chain.map((step, i) => `${i + 1}. ${step}`),
    '',
    '## Hardware & Pipeline Configuration',
    '',
    '| Subsystem | Configuration |',
    '| --- | --- |',
    `| Image Sensor & Mode | ${sm.sensor} — ${sensorMode} |`,
    `| SerDes Link | ${sm.serializer} -> ${sm.deserializer} (\`${sm.protocol}\`) |`,
    `| SoC Receiver & CSI-2 | ${sm.soc_receiver} (\`${sm.tx_lanes}x${sm.tx_lane_rate_mbps} Mbps ${sm.phy_type}\`) |`,
    `| Linux V4L2 Buffer Ring | \`${tm.v4l2_allocator}\` (${tm.dmabuf_ring_size} DMA-BUF slots) |`,
    `| ISP Profile Comparison | \`${im.baseline_version}\` (baseline) vs \`${im.candidate_version}\` (candidate) |`,
    `| Operating Temperature | ${fmtVal(sm.temperature_c)} C |`,
    '',
    '## Deterministic Diagnostic Findings',
    '',
  ];

  if (allFindings.length === 0) {
    lines.push('All deterministic rules across SerDes, Linux Media Trace, and ISP IQ passed with zero findings.');
  } else {
    lines.push('| ID | Domain | Severity | Rule / Finding | Expected | Observed |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    for (const f of allFindings) {
      lines.push(
        `| \`${f.id}\` | \`${f.domain}\` | **${f.severity}** | ${f.title} (\`${f.rule}\`) | ${fmtVal(f.expected)} | ${fmtVal(f.actual)} |`
      );
    }
  }

  lines.push(
    '',
    '## Key Telemetry & Quantitative Evidence',
    '',
    '### SerDes, CSI-2 & I2C Bring-up Telemetry',
    '',
    '| Metric | Value |',
    '| --- | --- |',
    `| Link Margin | ${fmtVal(sm.link_margin_db)} dB (CRIT < 3.0, WARN < 5.0) |`,
    `| AEQ Lock / Oscillation | locked=${String(sm.aeq_locked)}, oscillation=${String(sm.aeq_oscillation)}, retrains=${sm.aeq_retrain_count} |`,
    `| CSI-2 Lanes & Bandwidth | TX=${sm.tx_lanes} / RX=${sm.rx_lanes} @ ${sm.tx_lane_rate_mbps} Mbps (${sm.required_bandwidth_mbps} / ${sm.aggregate_bandwidth_mbps} Mbps, ${sm.bandwidth_utilization_pct}%) |`,
    `| Reset-to-I2C / I2C Freq | reset_to_i2c=${fmtVal(sm.reset_to_i2c_ms)} ms (min ${fmtVal(sm.min_boot_delay_ms)} ms); freq=${fmtVal(sm.i2c_freq_khz)} / ${fmtVal(sm.max_i2c_freq_khz)} kHz |`,
    `| Metadata Offset | expected=${fmtVal(sm.metadata_offset_bytes_expected)} B, configured=${fmtVal(sm.metadata_offset_bytes_configured)} B |`,
    ''
  );

  if (report.serdes_report.links && report.serdes_report.links.length > 0) {
    lines.push(
      '### Multi-Camera SerDes Chain Breakdown',
      '',
      '| Link ID | Sensor | SerDes Pair | Protocol | CSI Port / VC | Margin | Temp | Status |',
      '| --- | --- | --- | --- | --- | --- | --- | --- |'
    );
    for (const link of report.serdes_report.links) {
      lines.push(
        `| \`${link.link_id}\` | ${link.sensor} | ${link.serializer} -> ${link.deserializer} | \`${link.protocol}\` | ${link.csi_port} VC${link.tx_vc_id}->${link.rx_vc_id} | ${fmtVal(link.link_margin_db)} dB | ${fmtVal(link.temperature_c)} C | **${link.status}** |`
      );
    }
    lines.push('');
  }

  lines.push(
    '### Linux V4L2, DMA-BUF & CSI-2 PCAP Telemetry',
    '',
    '| Metric | Value |',
    '| --- | --- |',
    `| Frame Drops | ${tm.dropped_frames} / ${tm.total_frames} (${tm.drop_rate_pct}%) |`,
    `| VSync Jitter (p95 / max) | ${tm.vsync_jitter_ms_p95} ms / ${tm.vsync_jitter_ms_max} ms |`,
    `| Pipeline Latency (avg / p95 / max) | ${tm.latency_ms_avg} ms / ${tm.latency_ms_p95} ms / ${tm.latency_ms_max} ms (nominal ${tm.baseline_latency_ms} ms, spike +${tm.max_spike_over_baseline_ms} ms) |`,
    `| DMA-BUF Starvation | min_free=${tm.min_dmabuf_free_count}, events=${tm.dmabuf_starvation_events} |`,
    `| IRQ / Sched Peak Contention | irq_delay=${tm.max_irq_delay_ms} ms, sched_latency=${tm.max_sched_latency_ms} ms (CPUs: ${tm.contended_cpus.join(', ') || 'None'}) |`,
    `| CSI-2 PCAP Errors | CRC=${tm.csi_crc_errors}, ECC=${tm.csi_ecc_errors} |`,
    '',
    '### ISP Image Quality (IQ) Regression Gates',
    '',
    '| Metric | Baseline | Candidate | Delta / Gate |',
    '| --- | --- | --- | --- |',
    `| HDR Highlight Clipping (%) | ${im.highlight_clipping_baseline_pct}% | ${im.highlight_clipping_candidate_pct}% | ${im.highlight_clipping_delta_pct >= 0 ? '+' : ''}${im.highlight_clipping_delta_pct.toFixed(2)}% (<= 2.5%, delta <= +1.5%) |`,
    `| Shadow Noise Floor (dB) | ${im.shadow_noise_baseline_db} dB | ${im.shadow_noise_candidate_db} dB | ${im.shadow_noise_delta_db >= 0 ? '+' : ''}${im.shadow_noise_delta_db.toFixed(2)} dB (<= -34.0 dB, delta <= +2.0 dB) |`,
    `| AWB Delta-E | ${im.awb_delta_e_baseline} | ${im.awb_delta_e_candidate} | ${im.awb_delta_e_shift >= 0 ? '+' : ''}${im.awb_delta_e_shift.toFixed(2)} (<= 4.0, shift <= +2.0) |`,
    `| Edge MTF50 (cy/px) | ${im.edge_mtf50_baseline} | ${im.edge_mtf50_candidate} | ${im.edge_mtf50_delta_pct >= 0 ? '+' : ''}${im.edge_mtf50_delta_pct.toFixed(1)}% ([-10.0%, +20.0%]) |`,
    ''
  );

  if (report.iq_report.param_diffs.length > 0) {
    lines.push('**ISP Parameter Diffs:**', '');
    lines.push('| Parameter | Baseline | Candidate | Delta | Impact |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const d of report.iq_report.param_diffs) {
      let deltaStr = fmtVal(d.delta);
      if (d.pct_change !== null) {
        deltaStr = `${deltaStr} (${d.pct_change >= 0 ? '+' : ''}${d.pct_change.toFixed(1)}%)`;
      }
      lines.push(
        `| \`${d.param}\` | ${d.baseline} | ${d.candidate} | ${deltaStr} | ${d.impact_hint} |`
      );
    }
    lines.push('');
  }

  lines.push(
    '## Reproduction Steps & Requested Supplier Actions',
    '',
    '**Reproduction Steps:**',
    ...syn.reproduction_steps.map((s, i) => `${i + 1}. ${s}`),
    '',
    '**Requested Supplier Actions:**',
    ...syn.requested_supplier_actions.map((a, i) => `${i + 1}. ${a}`),
    ''
  );

  return lines.join('\n');
}

export interface ByokCompletionRequest {
  endpointUrl: string;
  apiKey: string;
  model: string;
  userPrompt: string;
  report: FullAnalysisReport;
  serdes: SerdesConfig;
  trace: LinuxTraceLog;
  isp: IspParamsBundle;
}

export interface ByokCompletionResult {
  mode: 'BYOK_AI' | 'DETERMINISTIC_FALLBACK';
  markdown: string;
  notice?: string;
}

export async function runEscalationCopilot(
  req: ByokCompletionRequest
): Promise<ByokCompletionResult> {
  const deterministicBrief = generateSupplierEscalationMarkdown(
    req.report,
    req.serdes,
    req.trace,
    req.isp
  );

  const trimmedKey = req.apiKey.trim();
  const trimmedEndpoint = req.endpointUrl.trim();
  if (!trimmedKey || !trimmedEndpoint) {
    return {
      mode: 'DETERMINISTIC_FALLBACK',
      markdown: deterministicBrief,
      notice:
        'No BYOK API key entered — rendered 100% deterministic offline Supplier Escalation Brief.',
    };
  }

  const systemPrompt = [
    'You are an automotive camera systems principal engineer (GMSL2/3, FPD-Link III/IV, ASA-ML, MIPI CSI-2, Linux V4L2, Automotive ISP).',
    'STRICT RULE: Never invent metrics, thresholds, or register values. Only cite verified numbers from the deterministic JSON report below.',
    'Produce a concise, actionable Markdown Supplier Escalation Brief with the exact 5 sections: Executive Summary & Triage Verdict, Hardware & Pipeline Configuration, Deterministic Diagnostic Findings, Key Telemetry & Quantitative Evidence, Reproduction Steps & Requested Supplier Actions.',
  ].join(' ');

  try {
    const response = await fetch(trimmedEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${trimmedKey}`,
      },
      body: JSON.stringify({
        model: req.model.trim() || 'meta/llama-3.3-70b-instruct',
        temperature: 0.1,
        max_tokens: 1400,
        messages: [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: `${req.userPrompt.trim() || 'Generate the supplier escalation brief.'}\n\nVerified Deterministic Diagnostic Report:\n\`\`\`json\n${JSON.stringify(req.report, null, 2)}\n\`\`\``,
          },
        ],
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      return {
        mode: 'DETERMINISTIC_FALLBACK',
        markdown: deterministicBrief,
        notice: `BYOK endpoint returned HTTP ${response.status}${errText ? ` (${errText.slice(0, 120)})` : ''} — fell back cleanly to deterministic synthesis.`,
      };
    }

    const payload = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = payload.choices?.[0]?.message?.content?.trim();
    if (!content) {
      return {
        mode: 'DETERMINISTIC_FALLBACK',
        markdown: deterministicBrief,
        notice: 'BYOK endpoint returned empty completion — fell back to deterministic synthesis.',
      };
    }

    return {
      mode: 'BYOK_AI',
      markdown: content,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network/CORS error';
    return {
      mode: 'DETERMINISTIC_FALLBACK',
      markdown: deterministicBrief,
      notice: `BYOK request failed (${msg}) — fell back cleanly to deterministic synthesis.`,
    };
  }
}
