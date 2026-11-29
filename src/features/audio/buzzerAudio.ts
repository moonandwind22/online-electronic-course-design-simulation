let context: AudioContext | null = null;

/** 在用户点击“运行”等手势中调用，解锁浏览器音频。 */
export function primeBuzzerAudio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!context) {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    context = new Ctor();
  }
  if (context.state === 'suspended') void context.resume();
  return context;
}

export function getBuzzerAudioContext(): AudioContext | null {
  return context;
}
