let context;
export function tap(button) {
  if (button.classList.contains("switch") || !window.AudioContext) return;
  context ??= new AudioContext();
  if (context.state === "suspended") context.resume().catch(() => {});
  const now = context.currentTime;
  const descending =
    button.closest(".live") || button.classList.contains("close");
  const freq = descending ? 390 : 554;
  const oscillator = context.createOscillator(),
    envelope = context.createGain();
  oscillator.frequency.setValueAtTime(freq * 1.03, now);
  oscillator.frequency.exponentialRampToValueAtTime(freq, now + 0.04);
  envelope.gain.setValueAtTime(0, now);
  envelope.gain.linearRampToValueAtTime(0.034, now + 0.007);
  envelope.gain.exponentialRampToValueAtTime(0.00001, now + 0.14);
  oscillator.connect(envelope).connect(context.destination);
  oscillator.start(now);
  oscillator.stop(now + 0.26);
}
