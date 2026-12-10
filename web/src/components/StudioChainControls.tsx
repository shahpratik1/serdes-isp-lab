import { RotateCcw, Upload, X, Zap } from 'lucide-react';
import { IMAGERS, SERDES_PAIRS, SOC_RECEIVERS } from '../../../shared/engine/componentMatrix';
import {
  type HdrExposureMode,
  type RawBitDepth,
  type WorkbenchPipelineConfig,
  type WorkbenchSceneId,
} from '../../../shared/workbench';

export type LeftChainTab = 'imager' | 'serdes' | 'isp';

const SCENE_LABELS: { id: WorkbenchSceneId; label: string }[] = [
  { id: 'tunnel-exit-hdr', label: 'Tunnel Exit HDR (120dB)' },
  { id: 'night-rain', label: 'Night Rain + Headlights' },
  { id: 'urban-crosswalk', label: 'Urban Crosswalk + MTF' },
  { id: 'highway-glare', label: 'Highway Sun Glare' },
];

interface StudioChainControlsProps {
  chainTab: LeftChainTab;
  onChangeChainTab: (tab: LeftChainTab) => void;
  config: WorkbenchPipelineConfig;
  onChangeConfig: (next: WorkbenchPipelineConfig) => void;
  uploadedInfo: string | null;
  onUploadImage: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onClearUploadedImage: () => void;
  onResetDefaults: () => void;
}

export function StudioChainControls({
  chainTab,
  onChangeChainTab,
  config,
  onChangeConfig,
  uploadedInfo,
  onUploadImage,
  onClearUploadedImage,
  onResetDefaults,
}: StudioChainControlsProps) {
  return (
    <aside className="surface-card flex flex-col rounded-2xl p-4 shadow-sm lg:col-span-4">
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--bg-subtle)] p-1">
        {(
          [
            { id: 'imager', label: '1. Imager' },
            { id: 'serdes', label: '2. SerDes' },
            { id: 'isp', label: '3. ISP' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onChangeChainTab(t.id)}
            className={`rounded-lg px-2 py-1.5 text-xs font-semibold transition ${
              chainTab === t.id
                ? 'bg-sky-600 text-white shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="mt-4 space-y-3 text-xs">
        {chainTab === 'imager' && (
          <ImagerStageControls
            config={config}
            onChangeConfig={onChangeConfig}
            uploadedInfo={uploadedInfo}
            onUploadImage={onUploadImage}
            onClearUploadedImage={onClearUploadedImage}
          />
        )}

        {chainTab === 'serdes' && (
          <SerdesStageControls config={config} onChangeConfig={onChangeConfig} />
        )}

        {chainTab === 'isp' && (
          <IspStageControls config={config} onChangeConfig={onChangeConfig} />
        )}

        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-3">
          <button
            type="button"
            onClick={onResetDefaults}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5 text-[11px] font-medium hover:bg-[var(--bg-subtle)]"
          >
            <RotateCcw className="h-3 w-3" />
            Reset Defaults
          </button>
          <button
            type="button"
            onClick={() =>
              onChangeConfig({
                ...config,
                serdes: {
                  ...config.serdes,
                  berExponent: -3.5,
                  burstErrorRate: 0.7,
                  packetDropProb: 0.35,
                },
              })
            }
            className="inline-flex items-center gap-1 rounded-lg bg-amber-600/90 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-600"
          >
            <Zap className="h-3 w-3" />
            Inject Fault Burst
          </button>
        </div>
      </div>
    </aside>
  );
}

function ImagerStageControls({
  config,
  onChangeConfig,
  uploadedInfo,
  onUploadImage,
  onClearUploadedImage,
}: {
  config: WorkbenchPipelineConfig;
  onChangeConfig: (next: WorkbenchPipelineConfig) => void;
  uploadedInfo: string | null;
  onUploadImage: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onClearUploadedImage: () => void;
}) {
  return (
    <>
      <label className="block space-y-1">
        <span className="font-semibold text-[var(--text-secondary)]">Automotive Imager Profile</span>
        <select
          value={config.imager.imagerId}
          onChange={(e) => {
            const spec = IMAGERS[e.target.value];
            if (!spec) return;
            onChangeConfig({
              ...config,
              imager: {
                ...config.imager,
                imagerId: spec.id,
                sensorWidth: spec.width,
                sensorHeight: spec.height,
                targetFps: spec.fps,
                rawBitDepth: (spec.bpp as RawBitDepth) || 12,
              },
            });
          }}
          className="theme-input w-full rounded-xl px-3 py-2 text-xs"
        >
          {Object.values(IMAGERS).map((im) => (
            <option key={im.id} value={im.id}>
              {im.part} ({im.width}×{im.height}@{im.fps} · {im.format})
            </option>
          ))}
        </select>
      </label>

      <label className="block space-y-1">
        <span className="font-semibold text-[var(--text-secondary)]">Synthetic Optical Scene</span>
        <select
          value={config.imager.sceneId}
          onChange={(e) => {
            onClearUploadedImage();
            onChangeConfig({
              ...config,
              imager: {
                ...config.imager,
                sceneId: e.target.value as WorkbenchSceneId,
              },
            });
          }}
          className="theme-input w-full rounded-xl px-3 py-2 text-xs"
        >
          {SCENE_LABELS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </label>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-[var(--border-subtle)] p-2.5">
        <div className="text-[11px] text-[var(--text-secondary)]">
          {uploadedInfo ?? 'Or upload a raster frame (PNG/JPEG, <= 5 MB) to Bayerize:'}
        </div>
        <div className="flex items-center gap-1.5">
          {uploadedInfo && (
            <button
              type="button"
              onClick={onClearUploadedImage}
              className="inline-flex items-center gap-0.5 rounded-lg bg-[var(--bg-subtle)] px-2 py-1 text-[11px] text-rose-500 hover:opacity-90"
            >
              <X className="h-3 w-3" />
              Clear
            </button>
          )}
          <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px] font-semibold text-sky-500 hover:opacity-90">
            <Upload className="h-3 w-3" />
            Load Frame
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={onUploadImage}
            />
          </label>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="block space-y-1">
          <span className="font-semibold text-[var(--text-secondary)]">RAW Bit Depth</span>
          <select
            value={config.imager.rawBitDepth}
            onChange={(e) =>
              onChangeConfig({
                ...config,
                imager: { ...config.imager, rawBitDepth: Number(e.target.value) as RawBitDepth },
              })
            }
            className="theme-input w-full rounded-xl px-2.5 py-1.5 text-xs"
          >
            {[10, 12, 14, 16].map((b) => (
              <option key={b} value={b}>
                RAW{b}
              </option>
            ))}
          </select>
        </label>

        <label className="block space-y-1">
          <span className="font-semibold text-[var(--text-secondary)]">HDR Mode</span>
          <select
            value={config.imager.hdrMode}
            onChange={(e) =>
              onChangeConfig({
                ...config,
                imager: { ...config.imager, hdrMode: e.target.value as HdrExposureMode },
              })
            }
            className="theme-input w-full rounded-xl px-2.5 py-1.5 text-xs"
          >
            <option value="Linear">Linear (Single)</option>
            <option value="Staggered-2Exp">Staggered 2-Exp</option>
            <option value="Dual-Gain-LOFIC">Dual-Gain LOFIC</option>
            <option value="3-Exp-DOL">3-Exp DOL HDR</option>
          </select>
        </label>
      </div>

      <SliderRow
        label="Dynamic Range"
        value={config.imager.dynamicRangeDb}
        min={72}
        max={140}
        step={2}
        unit=" dB"
        onChange={(v) =>
          onChangeConfig({ ...config, imager: { ...config.imager, dynamicRangeDb: v } })
        }
      />
      <SliderRow
        label="Exposure Time"
        value={config.imager.exposureMs}
        min={1}
        max={30}
        step={0.5}
        unit=" ms"
        onChange={(v) =>
          onChangeConfig({ ...config, imager: { ...config.imager, exposureMs: v } })
        }
      />
      <SliderRow
        label="Analog Gain"
        value={config.imager.analogGainDb}
        min={0}
        max={36}
        step={1}
        unit=" dB"
        onChange={(v) =>
          onChangeConfig({ ...config, imager: { ...config.imager, analogGainDb: v } })
        }
      />
      <SliderRow
        label="Read Noise"
        value={config.imager.readNoiseE}
        min={0.5}
        max={12}
        step={0.5}
        unit=" e-"
        onChange={(v) =>
          onChangeConfig({ ...config, imager: { ...config.imager, readNoiseE: v } })
        }
      />
    </>
  );
}

function SerdesStageControls({
  config,
  onChangeConfig,
}: {
  config: WorkbenchPipelineConfig;
  onChangeConfig: (next: WorkbenchPipelineConfig) => void;
}) {
  return (
    <>
      <label className="block space-y-1">
        <span className="font-semibold text-[var(--text-secondary)]">SerDes Link Pair & PHY</span>
        <select
          value={config.serdes.serdesPairId}
          onChange={(e) => {
            const pair = SERDES_PAIRS[e.target.value];
            if (!pair) return;
            const protocol = pair.label.includes('GMSL3')
              ? 'GMSL3'
              : pair.label.includes('GMSL2')
                ? 'GMSL2'
                : pair.label.includes('FPD-Link IV')
                  ? 'FPD-Link IV'
                  : pair.label.includes('FPD-Link III')
                    ? 'FPD-Link III'
                    : 'ASA-ML';
            const cap =
              protocol === 'ASA-ML'
                ? 16000
                : protocol === 'FPD-Link IV'
                  ? 13500
                  : protocol === 'GMSL3'
                    ? 12000
                    : protocol === 'GMSL2'
                      ? 6000
                      : 4160;
            onChangeConfig({
              ...config,
              serdes: { ...config.serdes, serdesPairId: pair.id, protocol, capacityMbps: cap },
            });
          }}
          className="theme-input w-full rounded-xl px-3 py-2 text-xs"
        >
          {Object.values(SERDES_PAIRS).map((sp) => (
            <option key={sp.id} value={sp.id}>
              {sp.label}
            </option>
          ))}
        </select>
      </label>

      <label className="block space-y-1">
        <span className="font-semibold text-[var(--text-secondary)]">SoC Receiver</span>
        <select
          value={config.serdes.socId}
          onChange={(e) =>
            onChangeConfig({ ...config, serdes: { ...config.serdes, socId: e.target.value } })
          }
          className="theme-input w-full rounded-xl px-3 py-2 text-xs"
        >
          {Object.values(SOC_RECEIVERS).map((soc) => (
            <option key={soc.id} value={soc.id}>
              {soc.part} ({soc.interface})
            </option>
          ))}
        </select>
      </label>

      <SliderRow
        label="Bit Error Rate (10^x)"
        value={config.serdes.berExponent}
        min={-9}
        max={-2.5}
        step={0.1}
        unit=""
        onChange={(v) =>
          onChangeConfig({ ...config, serdes: { ...config.serdes, berExponent: v } })
        }
      />
      <SliderRow
        label="CRC Burst Error Rate"
        value={config.serdes.burstErrorRate}
        min={0}
        max={1}
        step={0.05}
        unit=""
        onChange={(v) =>
          onChangeConfig({ ...config, serdes: { ...config.serdes, burstErrorRate: v } })
        }
      />
      <SliderRow
        label="Packet Drop Prob"
        value={config.serdes.packetDropProb}
        min={0}
        max={0.9}
        step={0.05}
        unit=""
        onChange={(v) =>
          onChangeConfig({ ...config, serdes: { ...config.serdes, packetDropProb: v } })
        }
      />
      <SliderRow
        label="Lock-Loss Prob"
        value={config.serdes.lockLossProb}
        min={0}
        max={0.4}
        step={0.05}
        unit=""
        onChange={(v) =>
          onChangeConfig({ ...config, serdes: { ...config.serdes, lockLossProb: v } })
        }
      />
      <SliderRow
        label="VSync Timing Jitter"
        value={config.serdes.timingJitterMs}
        min={0}
        max={14}
        step={0.25}
        unit=" ms"
        onChange={(v) =>
          onChangeConfig({ ...config, serdes: { ...config.serdes, timingJitterMs: v } })
        }
      />
      <SliderRow
        label="DMA-BUF Ring Depth"
        value={config.serdes.dmaQueueDepth}
        min={2}
        max={16}
        step={1}
        unit=" bufs"
        onChange={(v) =>
          onChangeConfig({ ...config, serdes: { ...config.serdes, dmaQueueDepth: v } })
        }
      />

      <div className="flex flex-wrap gap-3 pt-1">
        <label className="inline-flex items-center gap-1.5 text-[11px] font-medium">
          <input
            type="checkbox"
            checked={config.serdes.eccCapable}
            onChange={(e) =>
              onChangeConfig({
                ...config,
                serdes: { ...config.serdes, eccCapable: e.target.checked },
              })
            }
          />
          CSI-2 1-bit ECC Recovery
        </label>
        <label className="inline-flex items-center gap-1.5 text-[11px] font-medium">
          <input
            type="checkbox"
            checked={config.serdes.holdLastOnDrop}
            onChange={(e) =>
              onChangeConfig({
                ...config,
                serdes: { ...config.serdes, holdLastOnDrop: e.target.checked },
              })
            }
          />
          Hold Last Clean Line on Drop
        </label>
      </div>
    </>
  );
}

function IspStageControls({
  config,
  onChangeConfig,
}: {
  config: WorkbenchPipelineConfig;
  onChangeConfig: (next: WorkbenchPipelineConfig) => void;
}) {
  return (
    <>
      <div className="flex items-center justify-between">
        <span className="font-semibold text-[var(--text-secondary)]">Demosaic</span>
        <select
          value={config.isp.demosaicMode}
          onChange={(e) =>
            onChangeConfig({
              ...config,
              isp: { ...config.isp, demosaicMode: e.target.value as 'bilinear' | 'edge-aware' },
            })
          }
          className="theme-input rounded-lg px-2.5 py-1 text-xs"
        >
          <option value="edge-aware">Edge-Aware Gradient</option>
          <option value="bilinear">Fast Bilinear</option>
        </select>
      </div>

      <SliderRow
        label="BLC Black Offset"
        value={config.isp.blcOffset}
        min={0}
        max={0.12}
        step={0.005}
        unit=""
        onChange={(v) => onChangeConfig({ ...config, isp: { ...config.isp, blcOffset: v } })}
      />
      <SliderRow
        label="LSC Vignette Comp"
        value={config.isp.lscStrength}
        min={0}
        max={1.5}
        step={0.05}
        unit=""
        onChange={(v) => onChangeConfig({ ...config, isp: { ...config.isp, lscStrength: v } })}
      />
      <div className="grid grid-cols-2 gap-2">
        <SliderRow
          label="AWB R Gain"
          value={config.isp.awbRGain}
          min={0.6}
          max={2.2}
          step={0.02}
          unit=""
          onChange={(v) => onChangeConfig({ ...config, isp: { ...config.isp, awbRGain: v } })}
        />
        <SliderRow
          label="AWB B Gain"
          value={config.isp.awbBGain}
          min={0.6}
          max={2.2}
          step={0.02}
          unit=""
          onChange={(v) => onChangeConfig({ ...config, isp: { ...config.isp, awbBGain: v } })}
        />
      </div>
      <SliderRow
        label="3×3 CCM Saturation"
        value={config.isp.ccmSaturation}
        min={0.4}
        max={1.8}
        step={0.05}
        unit=""
        onChange={(v) => onChangeConfig({ ...config, isp: { ...config.isp, ccmSaturation: v } })}
      />
      <SliderRow
        label="Spatial 2D Denoise"
        value={config.isp.denoiseSpatial}
        min={0}
        max={1}
        step={0.05}
        unit=""
        onChange={(v) => onChangeConfig({ ...config, isp: { ...config.isp, denoiseSpatial: v } })}
      />
      <SliderRow
        label="Temporal 3DNR Blend"
        value={config.isp.denoiseTemporal}
        min={0}
        max={0.85}
        step={0.05}
        unit=""
        onChange={(v) =>
          onChangeConfig({ ...config, isp: { ...config.isp, denoiseTemporal: v } })
        }
      />
      <SliderRow
        label="Unsharp Sharpen"
        value={config.isp.sharpenStrength}
        min={0}
        max={2}
        step={0.05}
        unit=""
        onChange={(v) =>
          onChangeConfig({ ...config, isp: { ...config.isp, sharpenStrength: v } })
        }
      />
      <div className="border-t border-[var(--border-subtle)] pt-2">
        <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-sky-500">
          Post-ISP Dual Vision Fork Tuning
        </div>
        <SliderRow
          label="Human LTM Strength"
          value={config.isp.ltmStrength}
          min={0}
          max={1}
          step={0.02}
          unit=""
          onChange={(v) => onChangeConfig({ ...config, isp: { ...config.isp, ltmStrength: v } })}
        />
        <SliderRow
          label="Human Gamma"
          value={config.isp.humanGamma}
          min={1.4}
          max={2.6}
          step={0.05}
          unit=""
          onChange={(v) => onChangeConfig({ ...config, isp: { ...config.isp, humanGamma: v } })}
        />
        <SliderRow
          label="Machine HDR Preserve"
          value={config.isp.machineHdrPreserve}
          min={0}
          max={1}
          step={0.02}
          unit=""
          onChange={(v) =>
            onChangeConfig({ ...config, isp: { ...config.isp, machineHdrPreserve: v } })
          }
        />
        <SliderRow
          label="Machine Edge Gradient Boost"
          value={config.isp.machineEdgeBoost}
          min={0}
          max={1.4}
          step={0.05}
          unit=""
          onChange={(v) =>
            onChangeConfig({ ...config, isp: { ...config.isp, machineEdgeBoost: v } })
          }
        />
      </div>
    </>
  );
}

function SliderRow({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (val: number) => void;
}) {
  return (
    <label className="block space-y-0.5">
      <div className="flex justify-between text-[11px]">
        <span className="text-[var(--text-secondary)]">{label}</span>
        <span className="font-mono font-semibold text-[var(--text-primary)]">
          {Number.isInteger(step) ? value : value.toFixed(2)}
          {unit}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-sky-600"
      />
    </label>
  );
}
