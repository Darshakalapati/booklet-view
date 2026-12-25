// The sound of paper: a short breath of filtered noise. No sound file needed.
let audio = null;

// Browsers allow sound only after a tap, so this is called from the button.
export function allowSound() {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    audio.resume();
  } catch {
    audio = null;
  }
}

export function rustle([pitch, length], turnTime) {
  if (!audio) return;
  const samples = Math.floor(audio.sampleRate * length * 1.6);
  const buffer = audio.createBuffer(1, samples, audio.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < samples; i += 1) {
    const x = i / samples;
    data[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * x ** 0.55) * (0.55 + 0.45 * Math.sin(x * 70 + Math.sin(x * 23) * 4));
  }
  const source = audio.createBufferSource();
  const filter = audio.createBiquadFilter();
  const volume = audio.createGain();
  source.buffer = buffer;
  filter.type = 'bandpass';
  filter.Q.value = 0.6;
  filter.frequency.setValueAtTime(pitch, audio.currentTime);
  filter.frequency.linearRampToValueAtTime(pitch * 1.9, audio.currentTime + length);
  volume.gain.value = 0.16;
  source.connect(filter).connect(volume).connect(audio.destination);
  source.start(audio.currentTime + turnTime / 4000);
}
