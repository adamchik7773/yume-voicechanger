let context;
export function tap(button) {
  if (!window.AudioContext) return;
  context ??= new AudioContext();
  if (context.state === "suspended") context.resume().catch(() => {});
  const now = context.currentTime;
  const start = button.classList.contains("switch");
  const descending =
    button.closest(".live") || button.classList.contains("close");
  const tones = start
    ? descending
      ? [660, 440]
      : [440, 660]
    : [descending ? 390 : 554];
  tones.forEach((freq, i) => {
    const at = now + i * 0.062;
    const oscillator = context.createOscillator(),
      envelope = context.createGain();
    oscillator.frequency.setValueAtTime(freq * 1.03, at);
    oscillator.frequency.exponentialRampToValueAtTime(freq, at + 0.04);
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(0.034, at + 0.007);
    envelope.gain.exponentialRampToValueAtTime(
      0.00001,
      at + (start ? 0.25 : 0.14),
    );
    oscillator.connect(envelope).connect(context.destination);
    oscillator.start(at);
    oscillator.stop(at + 0.26);
  });
}
