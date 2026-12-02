import type { IspParamsBundle, LinuxTraceLog, SerdesConfig } from '../../shared/diagnostics';

export interface TwinIspSettings {
  blc: boolean; dpc: boolean; lsc: number; awb: 'off' | 'gray'; demosaic: 'bilinear' | 'edge';
  ccm: number[]; nr: number; tone: number; ccmMode: 'cal' | 'identity';
}
export interface TwinSensorSettings {
  illum?: 'D65' | 'A' | 'CWF'; brightness?: number; exposure?: number; gain?: number; tempC?: number; blur?: number;
}
export type TwinHardware = 'gmsl2' | 'fpdlink4';
export type TwinFaultKey = 'freeze' | 'drops' | 'bitErrors' | 'linkLoss' | 'blockage' | 'black' | 'saturation' | 'overtemp';
export interface TwinSystemFaults { dmaStarve?: { from: number; to: number }; irqStorm?: { from: number; to: number } }
export interface TwinConfig {
  id?: string; hardware?: TwinHardware; frames?: number; enabled?: Partial<Record<TwinFaultKey, boolean>>;
  sensor?: TwinSensorSettings; isp?: TwinIspSettings; system?: TwinSystemFaults; description?: string;
}
export interface TwinScenario extends TwinConfig {
  id: string; title: string; expect: 'PASS' | 'FAIL'; domain: string; hardware: TwinHardware;
}
export interface TwinReport {
  scenario_id: string; simulated: true; hardware: string; frames: number; enabled_faults: string[]; system_faults: string[];
  dtcs: { code: string; name: string; first_frame: number | null; confirmed_frame: number | null; healed_frame: number | null }[];
  note: string;
}
export interface TwinBundle {
  serdes: SerdesConfig; trace: LinuxTraceLog; isp: IspParamsBundle; twin: TwinReport;
  preview: Uint8ClampedArray; frameStatus: { frame: number; bad: string[] }[];
}
export const SCENARIOS: Record<TwinFaultKey, { label: string; from: number; to: number }>;
export const TWIN_SCENARIOS: TwinScenario[];
export const GOLDEN_ISP: TwinIspSettings;
export const PRESET_UNTUNED: Omit<TwinIspSettings, 'ccmMode'>;
export const HARDWARE: Record<TwinHardware, { label: string }>;
export const DTC_DEFS: Record<string, { code: string; name: string; asil: string }>;
export function exportBundle(cfg: TwinConfig): TwinBundle;
export function crc16ccitt(data: Uint8Array, crc?: number): number;
