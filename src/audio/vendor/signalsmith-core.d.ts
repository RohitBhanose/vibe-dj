export interface StretchModule {
  HEAP8: Int8Array;
  exports?: { memory: WebAssembly.Memory };
  _main(): void;
  _presetDefault(channels: number, sampleRate: number): void;
  _presetCheaper(channels: number, sampleRate: number): void;
  _configure(channels: number, block: number, interval: number, split: boolean): void;
  _reset(): void;
  _inputLatency(): number;
  _outputLatency(): number;
  _setBuffers(channels: number, length: number): number;
  _setTransposeFactor(factor: number, tonality: number): void;
  _setTransposeSemitones(semitones: number, tonality: number): void;
  _seek(samples: number, rate: number): void;
  _process(input: number, output: number): void;
}
declare const factory: (options?: object) => Promise<StretchModule>;
export default factory;
