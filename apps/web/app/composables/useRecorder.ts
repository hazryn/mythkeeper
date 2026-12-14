/** Push-to-talk recording with MediaRecorder. Needs HTTPS (or localhost) for microphone access. */
export function useRecorder() {
  const recording = ref(false);
  const level = ref(0);
  const seconds = ref(0);
  const supported = typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
  let stream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let chunks: Blob[] = [];
  let ctx: AudioContext | null = null;
  let raf = 0;
  let started = 0;

  function mime(): string {
    for (const m of ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm']) if (MediaRecorder.isTypeSupported(m)) return m;
    return '';
  }

  async function ensureStream(): Promise<MediaStream> {
    if (stream && stream.getTracks().every((t) => t.readyState === 'live')) return stream;
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    return stream;
  }

  async function start(): Promise<void> {
    if (recording.value) return;
    const s = await ensureStream();
    chunks = [];
    const type = mime();
    recorder = new MediaRecorder(s, type ? { mimeType: type } : undefined);
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.start(250);
    recording.value = true;
    started = performance.now();
    ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    ctx.createMediaStreamSource(s).connect(analyser);
    const buf = new Uint8Array(analyser.fftSize);
    const tick = () => {
      analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += ((v - 128) / 128) ** 2;
      level.value = Math.min(1, Math.sqrt(sum / buf.length) * 4);
      seconds.value = (performance.now() - started) / 1000;
      raf = requestAnimationFrame(tick);
    };
    tick();
  }

  function stop(): Promise<Blob | null> {
    return new Promise((resolve) => {
      cancelAnimationFrame(raf);
      void ctx?.close();
      ctx = null;
      level.value = 0;
      if (!recorder || recorder.state === 'inactive') {
        recording.value = false;
        return resolve(null);
      }
      recorder.onstop = () => {
        recording.value = false;
        resolve(chunks.length ? new Blob(chunks, { type: recorder?.mimeType || 'audio/webm' }) : null);
      };
      recorder.stop();
    });
  }

  function release() {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
  }

  onBeforeUnmount(release);
  return { supported, recording, level, seconds, start, stop, release };
}
