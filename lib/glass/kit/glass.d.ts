/** Types for the glass kit, version 2 (glass.js and glass.css here are the author's files, unedited). */
export interface GlassOptions { bezel?: number; depth?: number; ior?: number; zoom?: number; blur?: number; fringe?: number; saturate?: number; radius?: number }
export interface Glass { set(next: GlassOptions): void; appear(ms?: number): void; destroy(): void }
export interface DoctorReport { ok: boolean; pieces: number; general: string[]; rows: { el: string; problems: string[] }[] }
export const canRefract: boolean;
export function glass(el: HTMLElement, options?: GlassOptions): Glass;
export function light(root?: Document): void;
export function adapt(el: HTMLElement, scroller?: Window | HTMLElement): void;
export function glassSwitch(root: HTMLElement, onChange?: (i: number, item: HTMLElement) => void): { choose(i: number, silent?: boolean): void };
export function backdrop(colors: string[], strength?: number): HTMLElement;
export function stripes(on?: boolean): void;
export function glassDoctor(): DoctorReport;
