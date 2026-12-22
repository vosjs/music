// The compiled voice kernel: every supersaw voice of one bus, made inside one AudioWorklet node.
//
// A voice is a stack of saws (each with its own pitch curve, panned to two channels), the amplitude envelope, the
// voice gain, the VCA warmth (tanh), and up to three state-variable filter sections (velocity tone, low-pass,
// high-pass). Everything runs at twice the sample rate and the sum of all voices is brought down by one FIR.
//
// The law of a voice (envelope times, detune, tolerances, filter curves) is decided by the engine and written
// into the voice records; the kernel only runs it. It has no data segment and calls nothing, so the object file
// clang writes is the module (scripts/build-kernel.mjs).
//
// MIT, this engine's own. Band-limited steps after Valimaki and Huovilainen (polyBLEP); the filter is the
// trapezoidal state-variable filter (Zavalishin; Simper's form), which has the frequency response of the
// bilinear biquad it stands in for.

#include <wasm_simd128.h>

#define OS 2          // internal rate / sample rate
#define QUANTUM 128   // output frames a call
#define N (QUANTUM * OS)
#define TICK 64       // internal samples between filter cutoff updates
#define TAPS 68       // the decimator's taps, padded to a multiple of four (65 real ones)
#define HIST 64       // internal samples of history the decimator keeps
#define MAXSAW 16

// ---- a voice record, in 32-bit words (ints and floats share it)
enum {
  V_STATE = 0,   // int: 0 waiting, 1 sounding, 2 done
  V_START,       // int: the internal sample its envelope opens on
  V_END,         // int: the internal sample after which it is done
  V_NSAW,        // int
  V_GAIN,        // float: gain x velocity x voice level
  V_SATK,        // float: warmth k (0: none); y = tanh(k x) / k, x held to +-2
  V_ENVLVL,      // float (state)
  V_ENVSEG,      // int (state): segment being run, -1 before the first
  V_SEG,         // 5 segments x {at (int), v0, target, c, d}: level += (target - level) c + d a sample
  V_LP = V_SEG + 25, // {n (int: sections), k, hz, curve off (int), curve n (int), curve s0 (int), curve rate}
  V_HP = V_LP + 7,
  V_VTHZ = V_HP + 7, // float: velocity tone low-pass (Butterworth), 0: none
  V_BEND,            // {curve off (int), n (int), s0 (int), rate}: cents added to every saw
  V_F0 = V_BEND + 4, // float: note frequency / internal rate
  V_FSTATE,          // 5 sections x {ic1 L, ic1 R, ic2 L, ic2 R}
  V_G = V_FSTATE + 20, // {lp g, hp g, vt g} (state), one spare
  V_PHASE = V_G + 4,   // per saw, MAXSAW each:
  V_INC = V_PHASE + MAXSAW,
  V_GL = V_INC + MAXSAW,
  V_GR = V_GL + MAXSAW,
  V_CENTS = V_GR + MAXSAW,  // float: static cents (when the saw has no curve)
  V_COFF = V_CENTS + MAXSAW, // int: curve offset
  V_CN = V_COFF + MAXSAW,    // int: curve points (0: none)
  V_CS0 = V_CN + MAXSAW,     // int: curve start, internal sample
  V_CRATE = V_CS0 + MAXSAW,  // float: curve points an internal sample
  V_WORDS = V_CRATE + MAXSAW,
};

typedef union { float f; int i; } W;

static double floord(double x) { double t = (double)(long long)x; return t > x ? t - 1 : t; }

// 2^x for |x| < 64
static double exp2d(double x) {
  double fl = floord(x + 0.5), z = (x - fl) * 0.6931471805599453;
  union { double d; unsigned long long u; } s;
  s.u = (unsigned long long)((long long)fl + 1023) << 52;
  double p = 1 + z * (1 + z * (0.5 + z * (0.16666666666666666 + z * (0.041666666666666664 + z * (0.008333333333333333 +
    z * (0.001388888888888889 + z * (0.0001984126984126984 + z * (0.0000248015873015873 + z * 0.0000027557319223985893))))))));
  return s.d * p;
}

// tan(x) for 0 <= x <= pi / 4
static double tand(double x) {
  double x2 = x * x;
  double s = x * (1 + x2 * (-0.16666666666666666 + x2 * (0.008333333333333333 + x2 * (-0.0001984126984126984 +
    x2 * (0.0000027557319223985893 + x2 * (-2.505210838544172e-8 + x2 * 1.6059043836821613e-10))))));
  double c = 1 + x2 * (-0.5 + x2 * (0.041666666666666664 + x2 * (-0.001388888888888889 + x2 * (0.0000248015873015873 +
    x2 * (-2.7557319223985888e-7 + x2 * (2.08767569878681e-9 + x2 * -1.1470745597729725e-11))))));
  return s / c;
}

// a curve of n points read at internal sample `at` (held before its start and after its end)
static double curveAt(const float *pool, int off, int n, int s0, float rate, int at) {
  double x = (double)(at - s0) * (double)rate;
  if (x <= 0) return pool[off];
  if (x >= n - 1) return pool[off + n - 1];
  int j = (int)x;
  double f = x - j;
  return pool[off + j] * (1 - f) + pool[off + j + 1] * f;
}

static float gOf(double hz, double rate2) {
  if (hz < 10) hz = 10;
  if (hz > rate2 * 0.25) hz = rate2 * 0.25;
  return (float)tand(3.141592653589793 * hz / rate2);
}

// tanh(z) by its [7/6] Pade approximant (|z| <= 4: within 3e-4, and under 1e-6 below 2)
static inline v128_t tanh4(v128_t z) {
  v128_t z2 = wasm_f32x4_mul(z, z);
  v128_t p = wasm_f32x4_add(wasm_f32x4_splat(135135.0f), wasm_f32x4_mul(z2, wasm_f32x4_add(wasm_f32x4_splat(17325.0f),
    wasm_f32x4_mul(z2, wasm_f32x4_add(wasm_f32x4_splat(378.0f), z2)))));
  v128_t q = wasm_f32x4_add(wasm_f32x4_splat(135135.0f), wasm_f32x4_mul(z2, wasm_f32x4_add(wasm_f32x4_splat(62370.0f),
    wasm_f32x4_mul(z2, wasm_f32x4_add(wasm_f32x4_splat(3150.0f), wasm_f32x4_mul(z2, wasm_f32x4_splat(28.0f)))))));
  return wasm_f32x4_div(wasm_f32x4_mul(z, p), q);
}

// one filter section on a [L, R, -, -] vector; its state is two such vectors, kept in registers for a quantum
#define SVF(x, ic1, ic2, a1, a2, a3, kk, high) { \
  v128_t v3 = wasm_f32x4_sub(x, ic2); \
  v128_t v1 = wasm_f32x4_add(wasm_f32x4_mul(a1, ic1), wasm_f32x4_mul(a2, v3)); \
  v128_t v2 = wasm_f32x4_add(ic2, wasm_f32x4_add(wasm_f32x4_mul(a2, ic1), wasm_f32x4_mul(a3, v3))); \
  ic1 = wasm_f32x4_sub(wasm_f32x4_add(v1, v1), ic1); ic2 = wasm_f32x4_sub(wasm_f32x4_add(v2, v2), ic2); \
  x = (high) ? wasm_f32x4_sub(wasm_f32x4_sub(x, wasm_f32x4_mul(kk, v1)), v2) : v2; }
// a section's state in the record: {ic1 L, ic1 R, ic2 L, ic2 R}
#define LOAD1(st) wasm_f32x4_make((st)[0].f, (st)[1].f, 0, 0)
#define LOAD2(st) wasm_f32x4_make((st)[2].f, (st)[3].f, 0, 0)
#define STORE(st, ic1, ic2) { (st)[0].f = wasm_f32x4_extract_lane(ic1, 0); (st)[1].f = wasm_f32x4_extract_lane(ic1, 1); \
  (st)[2].f = wasm_f32x4_extract_lane(ic2, 0); (st)[3].f = wasm_f32x4_extract_lane(ic2, 1); }

/**
 * One quantum of every voice. q0 is the internal sample the quantum starts on; rate2 the internal rate.
 * bus: two channels of HIST + N + 4 floats (the decimator's history first); scratch: 5 N floats.
 * Returns how many voices are not done.
 */
int process(W *voices, int nvoices, const float *pool, float *bus, float *scratch, const float *fir, float *outL, float *outR, int q0, double rate2) {
  float *busL = bus + HIST, *busR = bus + (HIST + N + 4) + HIST;
  float *tl = scratch, *tr = scratch + N, *eg = scratch + 2 * N, *lr = scratch + 3 * N;
  int alive = 0;
  for (int i = 0; i < N; i++) { busL[i] = 0; busR[i] = 0; }

  for (int vi = 0; vi < nvoices; vi++) {
    W *v = voices + vi * V_WORDS;
    if (v[V_STATE].i == 2) continue;
    alive++;
    if (v[V_STATE].i == 0) {
      if (v[V_START].i >= q0 + N) continue;
      v[V_STATE].i = 1;
      v[V_ENVSEG].i = -1; v[V_ENVLVL].f = 0;
      // each saw's increment at the quantum's start (its phase there is written by the engine)
      double bend = v[V_BEND + 1].i ? curveAt(pool, v[V_BEND].i, v[V_BEND + 1].i, v[V_BEND + 2].i, v[V_BEND + 3].f, q0) : 0;
      for (int s = 0; s < v[V_NSAW].i; s++) {
        double c = v[V_CN + s].i ? curveAt(pool, v[V_COFF + s].i, v[V_CN + s].i, v[V_CS0 + s].i, v[V_CRATE + s].f, q0) : v[V_CENTS + s].f;
        v[V_INC + s].f = (float)(v[V_F0].f * exp2d((c + bend) / 1200));
      }
      v[V_G].f = gOf(v[V_LP + 4].i ? curveAt(pool, v[V_LP + 3].i, v[V_LP + 4].i, v[V_LP + 5].i, v[V_LP + 6].f, q0) : v[V_LP + 2].f, rate2);
      v[V_G + 1].f = gOf(v[V_HP + 4].i ? curveAt(pool, v[V_HP + 3].i, v[V_HP + 4].i, v[V_HP + 5].i, v[V_HP + 6].f, q0) : v[V_HP + 2].f, rate2);
      v[V_G + 2].f = gOf(v[V_VTHZ].f, rate2);
    }

    // ---- the saws, four samples of one saw at a time
    for (int i = 0; i < N; i++) { tl[i] = 0; tr[i] = 0; }
    int nsaw = v[V_NSAW].i;
    int moving = v[V_BEND + 1].i != 0;
    double bendEnd = moving ? curveAt(pool, v[V_BEND].i, v[V_BEND + 1].i, v[V_BEND + 2].i, v[V_BEND + 3].f, q0 + N) : 0;
    const v128_t one = wasm_f32x4_splat(1.0f), two = wasm_f32x4_splat(2.0f), zero = wasm_f32x4_splat(0.0f);
    for (int s = 0; s < nsaw; s++) {
      float p = v[V_PHASE + s].f, a = v[V_INC + s].f, d = 0;
      if (moving || v[V_CN + s].i) {
        double c = v[V_CN + s].i ? curveAt(pool, v[V_COFF + s].i, v[V_CN + s].i, v[V_CS0 + s].i, v[V_CRATE + s].f, q0 + N) : v[V_CENTS + s].f;
        float end = (float)(v[V_F0].f * exp2d((c + bendEnd) / 1200));
        d = (end - a) / N;
        v[V_INC + s].f = end;
      }
      const v128_t gl = wasm_f32x4_splat(v[V_GL + s].f), gr = wasm_f32x4_splat(v[V_GR + s].f);
      // the four phases, and what each moves by in four samples (the increment itself moves by d a sample)
      v128_t ph = wasm_f32x4_make(p, p + a, p + 2 * a + d, p + 3 * a + 3 * d);
      v128_t step = wasm_f32x4_make(4 * a + 6 * d, 4 * a + 10 * d, 4 * a + 14 * d, 4 * a + 18 * d);
      const v128_t step2 = wasm_f32x4_splat(16 * d);
      // (the step's width is taken at the middle of the quantum)
      const float mid = a + d * (N / 2);
      const v128_t dt = wasm_f32x4_splat(mid), r = wasm_f32x4_splat(1.0f / mid), top = wasm_f32x4_splat(1.0f - mid);
      for (int i = 0; i < N; i += 4) {
        ph = wasm_f32x4_sub(ph, wasm_f32x4_floor(ph));
        // the step's correction on the sample after it (ph < dt) and the one before (ph > 1 - dt)
        v128_t x1 = wasm_f32x4_mul(ph, r);
        v128_t c1 = wasm_f32x4_sub(wasm_f32x4_sub(wasm_f32x4_add(x1, x1), wasm_f32x4_mul(x1, x1)), one);
        v128_t x2 = wasm_f32x4_mul(wasm_f32x4_sub(ph, one), r);
        v128_t c2 = wasm_f32x4_add(wasm_f32x4_add(wasm_f32x4_mul(x2, x2), wasm_f32x4_add(x2, x2)), one);
        v128_t corr = wasm_v128_bitselect(c1, wasm_v128_and(c2, wasm_f32x4_gt(ph, top)), wasm_f32x4_lt(ph, dt));
        v128_t saw = wasm_f32x4_sub(wasm_f32x4_sub(wasm_f32x4_mul(ph, two), one), corr);
        wasm_v128_store(tl + i, wasm_f32x4_add(wasm_v128_load(tl + i), wasm_f32x4_mul(saw, gl)));
        wasm_v128_store(tr + i, wasm_f32x4_add(wasm_v128_load(tr + i), wasm_f32x4_mul(saw, gr)));
        ph = wasm_f32x4_add(ph, step);
        step = wasm_f32x4_add(step, step2);
      }
      p = wasm_f32x4_extract_lane(ph, 0);
      v[V_PHASE + s].f = p - (float)(int)p;
    }

    // ---- the envelope times the gain, a sample at a time
    float lvl = v[V_ENVLVL].f;
    int seg = v[V_ENVSEG].i;
    int next = seg + 1 < 5 ? v[V_SEG + (seg + 1) * 5].i : 0x7fffffff;
    float target = 0, ec = 0, ed = 0;
    if (seg >= 0) { target = v[V_SEG + seg * 5 + 2].f; ec = v[V_SEG + seg * 5 + 3].f; ed = v[V_SEG + seg * 5 + 4].f; }
    const float gain = v[V_GAIN].f, satk = v[V_SATK].f;
    for (int i = 0; i < N; i++) {
      while (q0 + i >= next) {
        seg++;
        W *sg = v + V_SEG + seg * 5;
        if (sg[1].f == sg[1].f) lvl = sg[1].f; // (a NaN keeps the level)
        target = sg[2].f; ec = sg[3].f; ed = sg[4].f;
        next = seg + 1 < 5 ? sg[5].i : 0x7fffffff;
      }
      eg[i] = lvl * gain;
      lvl += (target - lvl) * ec + ed;
    }
    v[V_ENVLVL].f = lvl; v[V_ENVSEG].i = seg;

    // ---- level and warmth, four samples of a channel at a time; the two channels leave side by side
    const v128_t vsat = wasm_f32x4_splat(satk), vrsat = wasm_f32x4_splat(satk > 0 ? 1.0f / satk : 0), lim = wasm_f32x4_splat(2.0f * satk);
    for (int i = 0; i < N; i += 4) {
      const v128_t e = wasm_v128_load(eg + i);
      v128_t l = wasm_f32x4_mul(wasm_v128_load(tl + i), e), rr = wasm_f32x4_mul(wasm_v128_load(tr + i), e);
      if (satk > 0) {
        l = wasm_f32x4_mul(tanh4(wasm_f32x4_max(wasm_f32x4_min(wasm_f32x4_mul(l, vsat), lim), wasm_f32x4_neg(lim))), vrsat);
        rr = wasm_f32x4_mul(tanh4(wasm_f32x4_max(wasm_f32x4_min(wasm_f32x4_mul(rr, vsat), lim), wasm_f32x4_neg(lim))), vrsat);
      }
      wasm_v128_store(lr + 2 * i, wasm_i32x4_shuffle(l, rr, 0, 4, 1, 5));
      wasm_v128_store(lr + 2 * i + 4, wasm_i32x4_shuffle(l, rr, 2, 6, 3, 7));
    }

    // ---- the filters, a sample of both channels at a time
    const int lpN = v[V_LP].i, hpN = v[V_HP].i, vt = v[V_VTHZ].f > 0;
    if (lpN || hpN || vt) {
      const float lpK = v[V_LP + 1].f, hpK = v[V_HP + 1].f, vtK = 1.4142135f;
      float lpG = v[V_G].f, hpG = v[V_G + 1].f;
      const float vtG = v[V_G + 2].f;
      const v128_t vtA1 = wasm_f32x4_splat(1 / (1 + vtG * (vtG + vtK))), vtA2 = wasm_f32x4_mul(vtA1, wasm_f32x4_splat(vtG)), vtA3 = wasm_f32x4_mul(vtA2, wasm_f32x4_splat(vtG));
      const v128_t hpKK = wasm_f32x4_splat(hpK), lpKK = wasm_f32x4_splat(lpK), vtKK = wasm_f32x4_splat(vtK);
      W *fs = v + V_FSTATE;
      v128_t vt1 = LOAD1(fs), vt2 = LOAD2(fs), la1s = LOAD1(fs + 4), la2s = LOAD2(fs + 4), lb1s = LOAD1(fs + 8), lb2s = LOAD2(fs + 8);
      v128_t ha1s = LOAD1(fs + 12), ha2s = LOAD2(fs + 12), hb1s = LOAD1(fs + 16), hb2s = LOAD2(fs + 16);
      for (int t0 = 0; t0 < N; t0 += TICK) {
        // the cutoffs move along straight lines of g between ticks
        float lpD = 0, hpD = 0;
        if (lpN && v[V_LP + 4].i) lpD = (gOf(curveAt(pool, v[V_LP + 3].i, v[V_LP + 4].i, v[V_LP + 5].i, v[V_LP + 6].f, q0 + t0 + TICK), rate2) - lpG) / TICK;
        if (hpN && v[V_HP + 4].i) hpD = (gOf(curveAt(pool, v[V_HP + 3].i, v[V_HP + 4].i, v[V_HP + 5].i, v[V_HP + 6].f, q0 + t0 + TICK), rate2) - hpG) / TICK;
        float la1 = 1 / (1 + lpG * (lpG + lpK)), ha1 = 1 / (1 + hpG * (hpG + hpK));
        v128_t lpA1 = wasm_f32x4_splat(la1), lpA2 = wasm_f32x4_splat(la1 * lpG), lpA3 = wasm_f32x4_splat(la1 * lpG * lpG);
        v128_t hpA1 = wasm_f32x4_splat(ha1), hpA2 = wasm_f32x4_splat(ha1 * hpG), hpA3 = wasm_f32x4_splat(ha1 * hpG * hpG);
        for (int i = t0; i < t0 + TICK; i++) {
          v128_t x = wasm_v128_load64_zero(lr + 2 * i);
          if (vt) SVF(x, vt1, vt2, vtA1, vtA2, vtA3, vtKK, 0)
          if (lpN) {
            if (lpD != 0) {
              lpG += lpD; la1 = 1 / (1 + lpG * (lpG + lpK));
              lpA1 = wasm_f32x4_splat(la1); lpA2 = wasm_f32x4_splat(la1 * lpG); lpA3 = wasm_f32x4_splat(la1 * lpG * lpG);
            }
            SVF(x, la1s, la2s, lpA1, lpA2, lpA3, lpKK, 0)
            if (lpN > 1) SVF(x, lb1s, lb2s, lpA1, lpA2, lpA3, lpKK, 0)
          }
          if (hpN) {
            if (hpD != 0) {
              hpG += hpD; ha1 = 1 / (1 + hpG * (hpG + hpK));
              hpA1 = wasm_f32x4_splat(ha1); hpA2 = wasm_f32x4_splat(ha1 * hpG); hpA3 = wasm_f32x4_splat(ha1 * hpG * hpG);
            }
            SVF(x, ha1s, ha2s, hpA1, hpA2, hpA3, hpKK, 1)
            if (hpN > 1) SVF(x, hb1s, hb2s, hpA1, hpA2, hpA3, hpKK, 1)
          }
          wasm_v128_store64_lane(lr + 2 * i, x, 0);
        }
      }
      v[V_G].f = lpG; v[V_G + 1].f = hpG;
      STORE(fs, vt1, vt2) STORE(fs + 4, la1s, la2s) STORE(fs + 8, lb1s, lb2s) STORE(fs + 12, ha1s, ha2s) STORE(fs + 16, hb1s, hb2s)
    }

    // ---- into the bus
    for (int i = 0; i < N; i += 4) {
      const v128_t a = wasm_v128_load(lr + 2 * i), b = wasm_v128_load(lr + 2 * i + 4);
      wasm_v128_store(busL + i, wasm_f32x4_add(wasm_v128_load(busL + i), wasm_i32x4_shuffle(a, b, 0, 2, 4, 6)));
      wasm_v128_store(busR + i, wasm_f32x4_add(wasm_v128_load(busR + i), wasm_i32x4_shuffle(a, b, 1, 3, 5, 7)));
    }
    if (q0 + N >= v[V_END].i) { v[V_STATE].i = 2; alive--; }
  }

  // ---- down to the sample rate: out[i] = sum of fir[k] x bus[2 i + k] (the history comes first)
  for (int ch = 0; ch < 2; ch++) {
    float *b = bus + ch * (HIST + N + 4), *out = ch ? outR : outL;
    for (int i = 0; i < QUANTUM; i++) {
      v128_t acc = wasm_f32x4_splat(0.0f);
      for (int k = 0; k < TAPS; k += 4) acc = wasm_f32x4_add(acc, wasm_f32x4_mul(wasm_v128_load(fir + k), wasm_v128_load(b + OS * i + k)));
      out[i] = wasm_f32x4_extract_lane(acc, 0) + wasm_f32x4_extract_lane(acc, 1) + wasm_f32x4_extract_lane(acc, 2) + wasm_f32x4_extract_lane(acc, 3);
    }
    for (int i = 0; i < HIST; i++) b[i] = b[N + i];
  }
  return alive;
}

int words(void) { return V_WORDS; }
