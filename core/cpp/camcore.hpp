// camcore: dependency-free C++17 reference for the safety-relevant parts of CamLab.
// Mirrors web/js (same algorithms, same test vectors) so CI can prove both implementations agree.
#pragma once
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <vector>

namespace camcore {

// CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF). check("123456789") == 0x29B1
inline uint16_t crc16(const uint8_t* d, size_t n, uint16_t crc = 0xFFFF) {
  for (size_t i = 0; i < n; ++i) {
    crc ^= static_cast<uint16_t>(d[i]) << 8;
    for (int b = 0; b < 8; ++b) crc = (crc & 0x8000) ? static_cast<uint16_t>((crc << 1) ^ 0x1021) : static_cast<uint16_t>(crc << 1);
  }
  return crc;
}

// RGGB colour index: 0=R 1=G 2=B
inline int bayerColor(int x, int y) { return (y & 1) ? ((x & 1) ? 2 : 1) : ((x & 1) ? 1 : 0); }

// Dead/hot pixel correction: replace a pixel that deviates from its four same-colour neighbours (+-2) by more than thr.
inline void dpc(std::vector<float>& f, int w, int h, float thr = 0.07f) {
  std::vector<float> o(f);
  for (int y = 2; y < h - 2; ++y)
    for (int x = 2; x < w - 2; ++x) {
      const size_t i = static_cast<size_t>(y) * w + x;
      const float a = f[i - 2], b = f[i + 2], c = f[i - 2 * w], d = f[i + 2 * w], v = f[i];
      const float mx = std::max({a, b, c, d}), mn = std::min({a, b, c, d});
      if (v > mx + thr || v < mn - thr) o[i] = (a + b + c + d) / 4.f;
    }
  f.swap(o);
}

// UDS-style fault detection counter (ISO 14229 flavour): +step on fail, -1 on pass, confirm at limit.
struct Debounce {
  int fdc = 0, limit = 6, step = 2;
  bool confirmed = false;
  void update(bool fail) {
    fdc = fail ? std::min(limit + 4, fdc + step) : std::max(0, fdc - 1);
    if (fdc >= limit) confirmed = true;
  }
};

// Frozen-image check: mean absolute luma difference between consecutive frames.
inline double frameDiff(const std::vector<uint8_t>& a, const std::vector<uint8_t>& b) {
  if (a.size() != b.size() || a.empty()) return 99.0;
  double s = 0;
  for (size_t i = 0; i < a.size(); ++i) s += std::abs(int(a[i]) - int(b[i]));
  return s / static_cast<double>(a.size());
}

}  // namespace camcore
