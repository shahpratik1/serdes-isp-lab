import React from 'react';
import { ShieldAlert, Sliders, Sparkles, Sun } from 'lucide-react';
import type { IqReport, IspParamsBundle } from '../types/diagnostics';
import {
  EmptyNominalBanner,
  FindingCard,
  MetricTile,
  StatusBadge,
} from './StatusBadge';

interface IspIqGateTabProps {
  isp: IspParamsBundle;
  report: IqReport;
}

function rgbStr(rgb: number[]): string {
  return `rgb(${rgb[0] ?? 0}, ${rgb[1] ?? 0}, ${rgb[2] ?? 0})`;
}

export const IspIqGateTab: React.FC<IspIqGateTabProps> = ({ isp, report }) => {
  const tonal = isp.tonal_curve ?? [];
  const patches = isp.macbeth_patches ?? [];
  const m = report.metrics;
  const g = report.gates;

  const tw = 460;
  const th = 250;
  const padL = 48;
  const padR = 20;
  const padT = 24;
  const padB = 34;
  const tpw = tw - padL - padR;
  const tph = th - padT - padB;

  const tsx = (idx: number) => padL + (idx / Math.max(1, tonal.length - 1)) * tpw;
  const tsy = (luma: number) => padT + tph - Math.min(1, Math.max(0, luma)) * tph;

  const basePoly = tonal
    .map((p, i) => `${tsx(i).toFixed(1)},${tsy(p.baseline_output).toFixed(1)}`)
    .join(' ');
  const candPoly = tonal
    .map((p, i) => `${tsx(i).toFixed(1)},${tsy(p.candidate_output).toFixed(1)}`)
    .join(' ');

  return (
    <div className="space-y-6">
      {/* 4 IQ Release Gate Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricTile
          label="HDR Highlight Clipping"
          value={`${m.highlight_clipping_candidate_pct.toFixed(1)}%`}
          subvalue={`Base ${m.highlight_clipping_baseline_pct.toFixed(1)}% (Δ ${m.highlight_clipping_delta_pct >= 0 ? '+' : ''}${m.highlight_clipping_delta_pct.toFixed(1)}%) · Gate <=2.5%`}
          status={g.highlight}
        />
        <MetricTile
          label="Shadow Noise Floor"
          value={`${m.shadow_noise_candidate_db.toFixed(1)} dB`}
          subvalue={`Base ${m.shadow_noise_baseline_db.toFixed(1)} dB (Δ ${m.shadow_noise_delta_db >= 0 ? '+' : ''}${m.shadow_noise_delta_db.toFixed(1)} dB) · Gate <=-34dB`}
          status={g.shadow_noise}
        />
        <MetricTile
          label="AWB Color Delta-E"
          value={`${m.awb_delta_e_candidate.toFixed(1)} ΔE`}
          subvalue={`Base ${m.awb_delta_e_baseline.toFixed(1)} (Shift ${m.awb_delta_e_shift >= 0 ? '+' : ''}${m.awb_delta_e_shift.toFixed(1)}) · Gate <=4.0`}
          status={g.awb}
        />
        <MetricTile
          label="Edge Acutance MTF50"
          value={`${m.edge_mtf50_candidate.toFixed(2)} cy/px`}
          subvalue={`Base ${m.edge_mtf50_baseline.toFixed(2)} (${m.edge_mtf50_delta_pct >= 0 ? '+' : ''}${m.edge_mtf50_delta_pct.toFixed(1)}%) · Gate >=-10%`}
          status={g.mtf50}
        />
      </div>

      {/* Side-by-Side Synthetic HDR Tonal & Macbeth/AWB SVG Comparison */}
      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="surface-card rounded-md p-4">
          <div className="mb-2 flex items-center justify-between">
            <div>
              <h3 className="txt-primary flex items-center gap-2 text-sm font-semibold">
                <Sun className="txt-warn h-4 w-4" />
                HDR Tonal Response &amp; Highlight Clipping ({m.baseline_version} vs {m.candidate_version})
              </h3>
              <p className="txt-muted text-xs">
                Knee {isp.baseline.params.tone_mapping_knee ?? '--'} → {isp.candidate.params.tone_mapping_knee ?? '--'} · HDR {isp.baseline.params.exposure_hdr_ratio ?? '--'}:1 → {isp.candidate.params.exposure_hdr_ratio ?? '--'}:1
              </p>
            </div>
            <StatusBadge status={g.highlight} />
          </div>

          <svg viewBox={`0 0 ${tw} ${th}`} className="surface-scope w-full rounded">
            <rect x={padL} y={padT} width={tpw} height={tph * 0.1} fill="#f43f5e" fillOpacity="0.12" />
            <text x={tw - padR - 4} y={padT + 12} fill="#fb7185" fontSize="9.5" fontFamily="monospace" textAnchor="end">
              CLIPPING SATURATION ZONE (&gt;92% LUMA)
            </text>

            {[0, 0.25, 0.5, 0.75, 1.0].map((v) => (
              <g key={v}>
                <line x1={padL} y1={tsy(v)} x2={tw - padR} y2={tsy(v)} stroke="#1e293b" strokeWidth="1" />
                <text x={padL - 6} y={tsy(v) + 3.5} fill="#64748b" fontSize="9.5" fontFamily="monospace" textAnchor="end">
                  {(v * 100).toFixed(0)}%
                </text>
              </g>
            ))}

            {tonal.length > 0 && (
              <>
                <polyline fill="none" stroke="#10b981" strokeWidth="2" points={basePoly} />
                <polyline
                  fill="none"
                  stroke={report.status === 'PASS' ? '#38bdf8' : '#f43f5e'}
                  strokeWidth="2.2"
                  strokeDasharray={report.status === 'PASS' ? undefined : '6,3'}
                  points={candPoly}
                />
                {tonal.map((p, i) => (
                  <g key={p.input}>
                    <circle cx={tsx(i)} cy={tsy(p.baseline_output)} r="2.2" fill="#10b981" />
                    <circle
                      cx={tsx(i)}
                      cy={tsy(p.candidate_output)}
                      r="2.2"
                      fill={report.status === 'PASS' ? '#38bdf8' : '#f43f5e'}
                    />
                    {i % 4 === 0 && (
                      <text x={tsx(i)} y={th - 12} fill="#64748b" fontSize="9.5" fontFamily="monospace" textAnchor="middle">
                        {p.input.toFixed(2)}
                      </text>
                    )}
                  </g>
                ))}
              </>
            )}

            <rect x={padL + 8} y={padT + 20} width="150" height="36" rx="4" fill="#0f172a" stroke="#1e293b" />
            <line x1={padL + 16} y1={padT + 32} x2={padL + 32} y2={padT + 32} stroke="#10b981" strokeWidth="2" />
            <text x={padL + 38} y={padT + 35} fill="#cbd5e1" fontSize="9.5" fontFamily="monospace">
              {m.baseline_version}
            </text>
            <line
              x1={padL + 16}
              y1={padT + 46}
              x2={padL + 32}
              y2={padT + 46}
              stroke={report.status === 'PASS' ? '#38bdf8' : '#f43f5e'}
              strokeWidth="2"
            />
            <text x={padL + 38} y={padT + 49} fill="#cbd5e1" fontSize="9.5" fontFamily="monospace">
              {m.candidate_version}
            </text>
          </svg>
        </div>

        {/* Right: Macbeth 12-patch subset + Shadow Noise Floor */}
        <div className="surface-card rounded-md p-4">
          <div className="mb-2 flex items-center justify-between">
            <div>
              <h3 className="txt-primary flex items-center gap-2 text-sm font-semibold">
                <Sparkles className="txt-accent h-4 w-4" />
                Macbeth AWB Shift &amp; Shadow Noise Floor
              </h3>
              <p className="txt-muted text-xs">
                Top = Reference · Left = {m.baseline_version} · Right = {m.candidate_version} (AWB R:{isp.candidate.params.awb_r_gain ?? '--'} B:{isp.candidate.params.awb_b_gain ?? '--'})
              </p>
            </div>
            <StatusBadge status={g.awb} />
          </div>

          <svg viewBox="0 0 460 250" className="surface-scope w-full rounded">
            {/* Show top 12 representative patches (skin, sky, foliage, primaries, neutrals) */}
            {(patches.length >= 24
              ? [patches[0], patches[1], patches[2], patches[3], patches[12], patches[13], patches[14], patches[15], patches[18], patches[19], patches[20], patches[21]]
              : patches.slice(0, 12)
            ).map((p, idx) => {
              const col = idx % 4;
              const row = Math.floor(idx / 4);
              const bx = 18 + col * 108;
              const by = 14 + row * 60;
              const bad = p.candidate_delta_e > 4.0;
              return (
                <g key={p.id}>
                  <rect
                    x={bx}
                    y={by}
                    width="98"
                    height="50"
                    rx="4"
                    fill="#0f172a"
                    stroke={bad ? '#f43f5e' : '#1e293b'}
                    strokeWidth="1"
                  />
                  <rect x={bx + 5} y={by + 5} width="88" height="10" rx="2" fill={rgbStr(p.reference_rgb)} />
                  <rect x={bx + 5} y={by + 17} width="43" height="15" rx="1.5" fill={rgbStr(p.baseline_rgb)} />
                  <rect x={bx + 50} y={by + 17} width="43" height="15" rx="1.5" fill={rgbStr(p.candidate_rgb)} />
                  <text x={bx + 6} y={by + 44} fill="#94a3b8" fontSize="8.5" fontFamily="monospace">
                    {p.name.slice(0, 9)}
                  </text>
                  <text
                    x={bx + 92}
                    y={by + 44}
                    fill={bad ? '#fb7185' : '#34d399'}
                    fontSize="8.5"
                    fontWeight="bold"
                    fontFamily="monospace"
                    textAnchor="end"
                  >
                    ΔE {p.candidate_delta_e.toFixed(1)}
                  </text>
                </g>
              );
            })}

            <rect x="18" y="198" width="424" height="40" rx="4" fill="#0f172a" stroke="#1e293b" />
            <text x="28" y="214" fill="#94a3b8" fontSize="9.5" fontFamily="monospace">
              LOW-LIGHT SHADOW NOISE FLOOR (Target &lt;= -34.0 dB):
            </text>
            <text x="28" y="230" fill="#34d399" fontSize="10" fontFamily="monospace">
              Baseline: {m.shadow_noise_baseline_db.toFixed(1)} dB
            </text>
            <text
              x="432"
              y="230"
              fill={g.shadow_noise === 'FAIL' ? '#fb7185' : '#38bdf8'}
              fontSize="10"
              fontWeight="bold"
              fontFamily="monospace"
              textAnchor="end"
            >
              Candidate: {m.shadow_noise_candidate_db.toFixed(1)} dB (Δ{' '}
              {m.shadow_noise_delta_db >= 0 ? '+' : ''}
              {m.shadow_noise_delta_db.toFixed(1)} dB)
            </text>
          </svg>
        </div>
      </div>

      {/* ISP Parameter Diff Table */}
      <div className="surface-card mt-6 rounded-md p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="txt-primary flex items-center gap-2 text-sm font-semibold">
            <Sliders className="txt-accent h-4 w-4" />
            ISP Tuning Parameter Diff Table ({m.baseline_version} → {m.candidate_version})
          </h3>
          <span className="txt-muted text-xs font-mono-tabular">
            {m.param_diff_count} modified / {m.total_params_compared} total
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-theme txt-muted border-b text-[11px] uppercase tracking-wider">
                <th className="py-2 pr-3">Parameter</th>
                <th className="py-2 pr-3">Baseline ({m.baseline_version})</th>
                <th className="py-2 pr-3">Candidate ({m.candidate_version})</th>
                <th className="py-2 pr-3">Delta</th>
                <th className="py-2 pr-3">IQ Impact</th>
                <th className="py-2 text-right">State</th>
              </tr>
            </thead>
            <tbody className="font-mono-tabular">
              {Object.keys(isp.baseline?.params ?? {}).map((param) => {
                const diff = report.param_diffs.find((d) => d.param === param);
                const baseVal = isp.baseline.params[param];
                const candVal = isp.candidate.params[param];
                const changed = Boolean(diff);
                return (
                  <tr
                    key={param}
                    className={`border-theme-muted border-b last:border-b-0 ${changed ? 'surface-hover' : 'surface-hover'}`}
                    style={changed ? { backgroundColor: 'var(--bg-warn-soft)' } : undefined}
                  >
                    <td className="txt-primary py-2 pr-3">{param}</td>
                    <td className="txt-muted py-2 pr-3">{baseVal}</td>
                    <td className={`py-2 pr-3 ${changed ? 'txt-warn font-semibold' : 'txt-secondary'}`}>
                      {candVal}
                    </td>
                    <td className={`py-2 pr-3 ${changed ? 'txt-warn' : 'txt-faint'}`}>
                      {diff
                        ? `${(diff.delta ?? 0) >= 0 ? '+' : ''}${diff.delta} (${(diff.pct_change ?? 0) >= 0 ? '+' : ''}${diff.pct_change}%)`
                        : '0'}
                    </td>
                    <td className="txt-muted py-2 pr-3 font-sans">
                      {diff?.impact_hint ?? 'Unchanged'}
                    </td>
                    <td className="py-2 text-right">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          changed ? 'pill-warn' : 'surface-inset txt-muted'
                        }`}
                      >
                        {changed ? 'MODIFIED' : 'UNCHANGED'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Findings */}
      <div className="mt-6 space-y-2.5">
        <h3 className="txt-muted flex items-center gap-2 text-xs font-semibold uppercase tracking-wider">
          <ShieldAlert className="txt-muted h-4 w-4" />
          ISP IQ Release Gate Findings ({report.findings.length})
        </h3>
        {report.findings.length === 0 ? (
          <EmptyNominalBanner message="HDR highlight clipping, shadow noise floor, Macbeth AWB Delta-E, and slanted-edge MTF50 gates all passed." />
        ) : (
          report.findings.map((f) => <FindingCard key={f.id} finding={f} />)
        )}
      </div>
    </div>
  );
};
