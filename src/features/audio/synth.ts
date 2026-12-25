import { MathUtils } from "three";
import { pick } from "@/features/vfx/vfx-config";
import { seededRandom } from "@/lib/random";
import { CHARGE_HUM, MIX, type Amount, type Sound, type SoundLayer, type ToneLayer } from "./sound-config";

const NOISE_SECONDS = 2;
/** Đường tắt dần theo hàm mũ không về được 0, nên dừng ở mức tai không còn nghe thấy. */
const SILENCE = 0.0005;

const getAmount = (amount: Amount, intensity: number) => (typeof amount === "number" ? amount : pick(amount, intensity));

function createNoise(context: BaseAudioContext) {
  const buffer = context.createBuffer(1, Math.round(context.sampleRate * NOISE_SECONDS), context.sampleRate);
  const random = seededRandom(11);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = random() * 2 - 1;
  return buffer;
}

/** Tiếng vọng của nhà thi đấu bê tông: tiếng ồn hai bên tai khác nhau, tắt dần. */
function createHall(context: BaseAudioContext) {
  const length = Math.round(context.sampleRate * MIX.hallSeconds);
  const response = context.createBuffer(2, length, context.sampleRate);
  const random = seededRandom(23);
  for (let channel = 0; channel < 2; channel++) {
    const samples = response.getChannelData(channel);
    for (let i = 0; i < length; i++) samples[i] = (random() * 2 - 1) * (1 - i / length) ** 4;
  }
  const hall = context.createConvolver();
  hall.buffer = response;
  return hall;
}

type Voice = { level: GainNode; sources: AudioScheduledSourceNode[] };

/** Bộ tạo tiếng: ghép các lớp trong bảng `SOUNDS` thành node Web Audio, giới hạn số tiếng cùng lúc và tự dọn node. */
export function createSynth(context: BaseAudioContext, volume: number) {
  const noise = createNoise(context);
  // Tai nghe độ lớn theo hàm mũ: tăng chậm ở đầu thấp thì thanh trượt mới đều tay.
  const getMasterGain = (volume: number) => volume ** 1.5;
  const master = context.createGain();
  master.gain.value = getMasterGain(volume);
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = MIX.limiter.threshold;
  limiter.knee.value = MIX.limiter.knee;
  limiter.ratio.value = MIX.limiter.ratio;
  limiter.attack.value = MIX.limiter.attack;
  limiter.release.value = MIX.limiter.release;
  const mix = context.createGain();
  mix.gain.value = MIX.headroom;
  mix.connect(limiter).connect(master).connect(context.destination);
  const hall = createHall(context);
  hall.connect(mix);
  // Bộ nén của Chrome khởi đầu ở trạng thái đang ghì chặt và chỉ nhả ra khi có tín hiệu, làm tiếng đầu tiên
  // nhỏ đi chừng năm lần. Cho chạy qua nó một tín hiệu quá nhỏ để nghe thấy.
  const primer = context.createConstantSource();
  primer.offset.value = SILENCE / 10;
  primer.connect(mix);
  primer.onended = () => primer.disconnect();
  primer.start();
  primer.stop(context.currentTime + MIX.primeSeconds);

  /** Xếp theo thứ tự phát, tiếng cũ nhất đứng đầu. */
  const voices = new Set<Voice>();

  const fadeOut = (gain: AudioParam, seconds: number) => {
    gain.cancelScheduledValues(context.currentTime);
    gain.setTargetAtTime(0, context.currentTime, seconds / 5);
  };
  const cut = (voice: Voice) => {
    voices.delete(voice);
    fadeOut(voice.level.gain, MIX.fade);
    for (const source of voice.sources) source.stop(context.currentTime + MIX.fade);
  };

  const addTrill = ({ rate, pitch, level }: NonNullable<ToneLayer["trill"]>, frequency: AudioParam) => {
    const wobble = context.createOscillator();
    wobble.frequency.value = rate;
    const toPitch = context.createGain();
    toPitch.gain.value = pitch;
    wobble.connect(toPitch).connect(frequency);
    const tremolo = context.createGain();
    tremolo.gain.value = 1 - level / 2;
    const toLevel = context.createGain();
    toLevel.gain.value = level / 2;
    wobble.connect(toLevel).connect(tremolo.gain);
    return { wobble, tremolo, nodes: [wobble, toPitch, tremolo, toLevel] };
  };

  /** Dựng một lớp và hẹn giờ phát; trả về nguồn phát cùng mọi node phải tháo ra khi xong. */
  const startLayer = (layer: SoundLayer, output: AudioNode, intensity: number, tune: number) => {
    const { delay = 0, attack, hold = 0, glide = 1 } = layer;
    const start = context.currentTime + delay;
    const release = start + attack + hold;
    const end = release + getAmount(layer.decay, intensity);

    const envelope = context.createGain();
    const { gain } = envelope;
    const peak = getAmount(layer.gain, intensity);
    gain.value = 0;
    gain.setValueAtTime(0, start);
    gain.linearRampToValueAtTime(peak, start + attack);
    gain.setValueAtTime(peak, release);
    gain.exponentialRampToValueAtTime(SILENCE, end);
    envelope.connect(output);

    const setPitch = (frequency: AudioParam) => {
      const from = getAmount(layer.frequency, intensity) * tune;
      frequency.setValueAtTime(from, start);
      if (glide !== 1) frequency.exponentialRampToValueAtTime(from * glide, end);
    };
    const nodes: AudioNode[] = [envelope];
    const sources: AudioScheduledSourceNode[] = [];
    if (layer.source === "noise") {
      const player = context.createBufferSource();
      player.buffer = noise;
      player.loop = true;
      const filter = context.createBiquadFilter();
      filter.type = layer.filter;
      filter.Q.value = layer.q ?? 0.7;
      setPitch(filter.frequency);
      player.connect(filter).connect(envelope);
      // Bắt đầu ở chỗ ngẫu nhiên trong đoạn ồn để hai cú liền nhau không giống hệt.
      player.start(start, Math.random() * NOISE_SECONDS);
      nodes.push(player, filter);
      sources.push(player);
    } else {
      const oscillator = context.createOscillator();
      oscillator.type = layer.source;
      setPitch(oscillator.frequency);
      nodes.push(oscillator);
      sources.push(oscillator);
      if (layer.trill) {
        const { wobble, tremolo, nodes: extra } = addTrill(layer.trill, oscillator.frequency);
        oscillator.connect(tremolo).connect(envelope);
        wobble.start(start);
        nodes.push(...extra);
        sources.push(wobble);
      } else {
        oscillator.connect(envelope);
      }
      oscillator.start(start);
    }
    for (const source of sources) source.stop(end);
    return { nodes, sources };
  };

  let hum: { oscillator: OscillatorNode; level: GainNode } | null = null;
  /** Tiếng ngân theo lực đang nạp, 0–1; null là tắt. */
  const setHum = (power: number | null) => {
    const now = context.currentTime;
    if (power === null) {
      if (!hum) return;
      fadeOut(hum.level.gain, CHARGE_HUM.release);
      hum.oscillator.stop(now + CHARGE_HUM.release);
      hum = null;
      return;
    }
    if (!hum) {
      const oscillator = context.createOscillator();
      oscillator.type = "triangle";
      oscillator.frequency.value = pick(CHARGE_HUM.frequency, power);
      const filter = context.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = CHARGE_HUM.cutoff;
      const level = context.createGain();
      level.gain.value = 0;
      oscillator.connect(filter).connect(level).connect(mix);
      oscillator.onended = () => {
        for (const node of [oscillator, filter, level]) node.disconnect();
      };
      oscillator.start();
      hum = { oscillator, level };
    }
    hum.oscillator.frequency.setTargetAtTime(pick(CHARGE_HUM.frequency, power), now, CHARGE_HUM.glide);
    hum.level.gain.setTargetAtTime(pick(CHARGE_HUM.gain, power), now, CHARGE_HUM.glide);
  };

  return {
    setVolume(volume: number) {
      master.gain.setTargetAtTime(getMasterGain(volume), context.currentTime, 0.02);
    },
    /** `distance` là khoảng cách tới camera: càng xa càng nhỏ và càng đục. */
    play({ layers, variation = 0, echo = 0 }: Sound, intensity: number, distance: number) {
      const [oldest] = voices;
      if (voices.size >= MIX.maxVoices) cut(oldest);

      const { near, half } = MIX.distance;
      const { dullness } = MIX;
      const level = context.createGain();
      level.gain.value = 1 / (1 + Math.max(0, distance - near) / half);
      const air = context.createBiquadFilter();
      air.type = "lowpass";
      const far = MathUtils.clamp(MathUtils.inverseLerp(near, dullness.farDistance, distance), 0, 1);
      air.frequency.value = dullness.near * (dullness.far / dullness.near) ** far;
      air.connect(level).connect(mix);
      const nodes: AudioNode[] = [air, level];
      if (echo > 0) {
        const send = context.createGain();
        send.gain.value = echo;
        level.connect(send).connect(hall);
        nodes.push(send);
      }

      const tune = 1 + (Math.random() * 2 - 1) * variation;
      const parts = layers.map((layer) => startLayer(layer, air, intensity, tune));
      nodes.push(...parts.flatMap((part) => part.nodes));
      const voice: Voice = { level, sources: parts.flatMap((part) => part.sources) };
      voices.add(voice);
      let remaining = voice.sources.length;
      const onEnded = () => {
        remaining--;
        if (remaining > 0) return;
        voices.delete(voice);
        for (const node of nodes) node.disconnect();
      };
      for (const source of voice.sources) source.onended = onEnded;
    },
    setHum,
    stopAll() {
      setHum(null);
      for (const voice of voices) cut(voice);
    },
  };
}

export type Synth = ReturnType<typeof createSynth>;
