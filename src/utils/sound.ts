/**
 * Crisp two-tone ascending Web Audio chime for verified digital POS payments.
 * Gracefully no-ops when muted or when Web Audio is unavailable.
 */
export function playPaymentSuccessChime(enabled = true): void {
  if (!enabled || typeof window === 'undefined') return;

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const scheduleTone = (freqHz: number, startOffset: number, duration: number, peakGain: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freqHz, now + startOffset);

      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.linearRampToValueAtTime(peakGain, now + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.01);
      return osc;
    };

    // Ascending clean major-third / fifth bell interval (A5 -> E6)
    scheduleTone(880, 0, 0.14, 0.11);
    const secondOsc = scheduleTone(1318.51, 0.105, 0.24, 0.12);

    secondOsc.onended = () => {
      void ctx.close().catch(() => {});
    };
  } catch {
    // Audio feedback is strictly optional and must never block checkout
  }
}
