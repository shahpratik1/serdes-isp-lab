#include <cassert>
#include <cstdio>
#include <cstring>
#include "camcore.hpp"
using namespace camcore;
int main() {
  const char* v = "123456789";
  assert(crc16(reinterpret_cast<const uint8_t*>(v), 9) == 0x29B1);
  assert(bayerColor(0, 0) == 0 && bayerColor(1, 0) == 1 && bayerColor(0, 1) == 1 && bayerColor(1, 1) == 2);
  // DPC removes an isolated hot pixel and keeps a flat field untouched
  const int w = 16, h = 16; std::vector<float> f(w * h, 0.3f); f[8 * w + 8] = 1.0f; f[4 * w + 4] = 0.0f;
  dpc(f, w, h); assert(std::abs(f[8 * w + 8] - 0.3f) < 1e-6f && std::abs(f[4 * w + 4] - 0.3f) < 1e-6f);
  // Debounce: needs three consecutive failures (step 2, limit 6); a single glitch heals
  Debounce d; d.update(true); d.update(false); assert(!d.confirmed && d.fdc == 1);
  Debounce e; e.update(true); e.update(true); e.update(true); assert(e.confirmed);
  // Frozen frame detection
  std::vector<uint8_t> a(100, 10), b(100, 10), c(100, 40);
  assert(frameDiff(a, b) < 0.05 && frameDiff(a, c) > 1.0);
  std::puts("camcore: all tests passed");
  return 0;
}
