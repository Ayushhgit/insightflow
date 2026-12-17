package dev.insightflow;

/** Decides who is counted, the same way every time for the same id. */
final class Sampling {
  private Sampling() {}

  /** 32-bit FNV-1a, scaled to 0..1. */
  static double unit(String id) {
    int hash = 0x811c9dc5;
    for (int i = 0; i < id.length(); i++) {
      hash ^= id.charAt(i);
      hash *= 16777619;
    }
    return (hash & 0xffffffffL) / 4294967295.0;
  }
}
