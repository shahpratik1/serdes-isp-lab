// Deterministic 32-bit Xorshift PRNG for reproducible pixel noise & SerDes faults.

export class RngState {
  state: u32;

  constructor(seed: u32) {
    this.state = seed == 0 ? 0x6d2b79f5 : seed;
  }

  @inline
  reseed(seed: u32): void {
    this.state = seed == 0 ? 0x6d2b79f5 : seed;
  }

  @inline
  nextU32(): u32 {
    let x = this.state;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    this.state = x;
    return x;
  }

  @inline
  nextF32(): f32 {
    return f32(this.nextU32() & 0x00ffffff) / 16777216.0;
  }

  @inline
  nextSignedF32(): f32 {
    // Triangular distribution in [-1, 1] summing two uniforms for realistic zero-mean noise
    return this.nextF32() + this.nextF32() - 1.0;
  }
}

@inline
export function clampF32(v: f32, lo: f32, hi: f32): f32 {
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

@inline
export function mixF32(a: f32, b: f32, t: f32): f32 {
  return a + (b - a) * t;
}
