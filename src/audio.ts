import { lightTime } from './feedback'

const scale = [0, 2, 4, 7, 9, 12, 14, 16]
const fanfare = [0, 4, 7, 12, 16, 19]
const dutyHum = .025

export class GameAudio {
  private context?: AudioContext
  private master?: GainNode
  private cues?: GainNode
  private echo?: { input: GainNode; feedback: GainNode }
  private hum?: { oscillators: OscillatorNode[]; gain: GainNode }
  private humLevel = dutyHum
  private onDuty = false
  private noiseBuffer?: AudioBuffer
  muted = false

  unlock() {
    if (this.muted || typeof AudioContext === 'undefined') return
    if (!this.context) {
      this.context = new AudioContext()
      this.master = this.context.createGain()
      const limiter = this.context.createDynamicsCompressor()
      limiter.threshold.value = -13
      limiter.knee.value = 12
      limiter.ratio.value = 5
      this.master.connect(limiter).connect(this.context.destination)
    }
    if (this.context.state === 'suspended') void this.context.resume().catch(() => {})
  }

  toggleMute() {
    this.muted = !this.muted
    this.unlock()
    if (this.context && this.master) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 1, this.context.currentTime, .015)
    }
    if (this.onDuty && !this.muted) this.terminal(true, this.humLevel)
  }

  quiet() {
    if (!this.context || !this.cues) return
    const cues = this.cues
    const echo = this.echo
    cues.gain.setTargetAtTime(0, this.context.currentTime, .035)
    window.setTimeout(() => {
      echo?.feedback.disconnect()
      cues.disconnect()
    }, 180)
    this.cues = undefined
    this.echo = undefined
  }

  blackout() {
    this.cues?.disconnect()
    this.echo?.feedback.disconnect()
    this.cues = undefined
    this.echo = undefined
  }

  terminal(active: boolean, level = dutyHum) {
    const previousLevel = this.humLevel
    this.onDuty = active
    this.humLevel = level
    if (active) this.unlock()
    const ctx = this.context
    if (!ctx || !this.master) return
    if (active && !this.hum) {
      const gain = ctx.createGain()
      gain.gain.setValueAtTime(0, ctx.currentTime)
      gain.gain.setTargetAtTime(level, ctx.currentTime, .55)
      gain.connect(this.master)
      const oscillators = [50, 100, 150].map((frequency, index) => {
        const tone = ctx.createOscillator()
        const level = ctx.createGain()
        level.gain.value = [1, .28, .09][index]
        tone.frequency.value = frequency
        tone.connect(level).connect(gain)
        tone.start()
        return tone
      })
      this.hum = { oscillators, gain }
    } else if (active && this.hum && level !== previousLevel) {
      this.hum.gain.gain.setTargetAtTime(level, ctx.currentTime, .65)
    } else if (!active && this.hum) {
      const { oscillators, gain } = this.hum
      gain.gain.setTargetAtTime(0, ctx.currentTime, .06)
      oscillators.forEach(oscillator => oscillator.stop(ctx.currentTime + .32))
      this.hum = undefined
    }
  }

  private tone(frequency: number, delay: number, duration: number, volume: number,
    type: OscillatorType = 'sine', endFrequency = frequency, route?: { output: AudioNode; hold?: number }) {
    const ctx = this.context
    const output = route?.output ?? this.cueOutput()
    if (!ctx || !output) return
    const start = ctx.currentTime + delay
    const oscillator = ctx.createOscillator()
    const gain = ctx.createGain()
    oscillator.type = type
    oscillator.frequency.setValueAtTime(frequency, start)
    if (route?.hold) oscillator.frequency.setValueAtTime(frequency, start + route.hold)
    oscillator.frequency.exponentialRampToValueAtTime(endFrequency, start + duration)
    gain.gain.setValueAtTime(.0001, start)
    gain.gain.exponentialRampToValueAtTime(volume, start + .012)
    gain.gain.exponentialRampToValueAtTime(.0001, start + duration)
    oscillator.connect(gain).connect(output)
    oscillator.start(start)
    oscillator.stop(start + duration)
  }

  private cueOutput() {
    if (!this.context || !this.master || this.muted) return
    if (!this.cues) {
      this.cues = this.context.createGain()
      this.cues.connect(this.master)
    }
    return this.cues
  }

  private noise(delay: number, duration: number, volume: number, frequency: number,
    filterType: BiquadFilterType = 'bandpass', route?: AudioNode) {
    const ctx = this.context
    const output = route ?? this.cueOutput()
    if (!ctx || !output) return
    if (!this.noiseBuffer) {
      this.noiseBuffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * .6), ctx.sampleRate)
      const samples = this.noiseBuffer.getChannelData(0)
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
    }
    const start = ctx.currentTime + delay
    const source = ctx.createBufferSource()
    source.buffer = this.noiseBuffer
    const filter = ctx.createBiquadFilter()
    filter.type = filterType
    filter.frequency.value = frequency
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(.0001, start)
    gain.gain.exponentialRampToValueAtTime(volume, start + .004)
    gain.gain.exponentialRampToValueAtTime(.0001, start + duration)
    source.connect(filter).connect(gain).connect(output)
    source.start(start, 0, duration)
  }

  private concreteRoom(ctx: AudioContext, output: AudioNode) {
    if (this.echo) return this.echo.input
    const input = ctx.createGain()
    const first = ctx.createDelay()
    const second = ctx.createDelay()
    const damp = ctx.createBiquadFilter()
    const feedback = ctx.createGain()
    const tail = ctx.createGain()
    first.delayTime.value = .174
    second.delayTime.value = .316
    damp.type = 'lowpass'
    damp.frequency.value = 850
    feedback.gain.value = .32
    tail.gain.value = .29
    input.connect(output)
    input.connect(first).connect(damp)
    input.connect(second).connect(damp)
    damp.connect(feedback).connect(first)
    damp.connect(tail).connect(output)
    this.echo = { input, feedback }
    return input
  }

  transition(event: 'cut' | 'breaker' | 'stamp', step = 0) {
    this.unlock()
    const ctx = this.context
    const output = this.cueOutput()
    if (!ctx || !output) {
      if (event === 'breaker') this.terminal(true)
      return
    }
    if (event === 'cut') {
      const drive = ctx.createWaveShaper()
      drive.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh((i / 128 - 1) * 2.6))
      drive.oversample = '2x'
      const cutoff = ctx.createBiquadFilter()
      const now = ctx.currentTime
      cutoff.type = 'lowpass'
      cutoff.frequency.setValueAtTime(7800, now)
      cutoff.frequency.setValueAtTime(5400, now + .17)
      cutoff.frequency.exponentialRampToValueAtTime(150, now + .64)
      drive.connect(cutoff).connect(output)
      const chord = [523.25, 659.25, 783.99, 1046.5]
      chord.forEach((hz, i) => this.tone(hz, i * .018, .69, .071, i === 3 ? 'sine' : 'triangle',
        34 + i * 7, { output: drive, hold: .155 }))
      this.tone(114, .20, .56, .16, 'sine', 24)
      this.noise(.20, .23, .13, 1560)
      this.noise(.65, .055, .19, 5800, 'highpass')
      return
    }

    const metal = this.concreteRoom(ctx, output)
    if (event === 'breaker') {
      this.noise(0, .065, .18, 2260, 'bandpass', metal)
      this.tone(631, .006, .11, .11, 'triangle', 338, { output: metal })
      this.tone(74, .091, 1.18, .28, 'sine', 21)
      this.noise(.091, .39, .28, 376, 'lowpass', metal)
      this.tone(284, .103, .37, .14, 'triangle', 156, { output: metal })
      this.tone(487, .118, .38, .075, 'sine', 369, { output: metal })
      this.terminal(true)
    } else {
      const mass = 1 - step * .13
      this.tone(68 - step * 8, 0, .91 + step * .19, .32 + step * .047, 'sine', 22 - step * 2)
      const partials = [167, 259, 416, 691]
      partials.forEach((hz, i) => this.tone(hz * mass, .014 + i * .006, .36 + step * .10 - i * .046,
        .117 / (1 + i * .65), i === 0 ? 'triangle' : 'sine', hz * mass * .83, { output: metal }))
      this.noise(.012, .24 + step * .048, .19, 630 * mass, 'lowpass', metal)
    }
  }

  move(lights: number, links: number, cleared: boolean) {
    this.unlock()
    if (this.onDuty) {
      this.terminal(true)
      this.breaker(links, cleared)
      return
    }
    this.tone(110, 0, .22, .30, 'sine', 42)
    this.tone(196, .012, .15, .12, 'square', 76)
    this.noise(0, .09, .16, 2700, 'highpass')
    this.tone(659, .025, .26, .074, 'triangle', 523)
    this.tone(1568, .041, .14, .055)
    if (links) {
      this.tone(156, .034, .29, .105, 'sawtooth', 1480)
      this.tone(415, .072, .22, .075, 'triangle', 1660)
      this.noise(.058, .16, .10, 3440)
      const arpeggio = [783.99, 987.77, 1174.66]
      arpeggio.forEach((hz, i) => this.tone(hz, .095 + i * .034, .28, .05))
    }
    for (let i = 0; i < lights; i++) {
      const step = scale[Math.min(i, scale.length - 1)] + Math.max(0, i - scale.length + 1)
      const pitch = 392 * 2 ** (step / 12)
      const time = lightTime(i) / 1000
      this.tone(pitch, time, .21, .091, 'triangle')
      this.tone(pitch * 2.01, time + .014, .145, .039)
    }
    if (cleared) {
      const delay = lightTime(lights) / 1000 + .055
      fanfare.forEach((step, i) => {
        const pitch = 523.25 * 2 ** (step / 12)
        this.tone(pitch, delay + i * .072, .37, .096, 'triangle')
        this.tone(pitch * 2, delay + i * .072 + .014, .19, .034)
      })
      this.tone(130.81, delay + .13, .84, .18, 'sine', 130)
      const chord = [261.63, 329.63, 392, 523.25, 659.25]
      chord.forEach((hz, i) => this.tone(hz, delay + .25 + i * .016, .59, .077, i < 3 ? 'triangle' : 'sine'))
      this.noise(delay + .23, .12, .18, 1400)
      this.noise(delay + .25, .16, .13, 3350, 'highpass')
    }
  }

  private breaker(links: number, cleared: boolean) {
    this.tone(104, 0, .21, .18, 'triangle', 43)
    this.tone(56, .014, .12, .087, 'square', 27)
    if (links) this.tone(118, .095, .14, .035, 'triangle', 54)
    if (cleared) {
      fanfare.forEach((step, i) => {
        const frequency = 130.81 * 2 ** (step / 12)
        this.tone(frequency, .35 + i * .14, .32, .044, 'sawtooth', frequency * .95)
        this.tone(frequency * 1.015, .39 + i * .14, .28, .028, 'triangle', frequency * .94)
      })
    }
  }
}
