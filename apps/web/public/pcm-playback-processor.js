/**
 * pcm-playback-processor.js — AudioWorklet for agent voice playback.
 *
 * Receives Int16 PCM audio chunks (24kHz mono) from the main thread via
 * port.postMessage(), converts them to Float32, stores them in a pre-allocated
 * ring buffer, and fills the output with stereo frames on each process() call.
 *
 * Commands:
 *   - ArrayBuffer: Raw Int16 PCM audio data to enqueue for playback.
 *   - { command: 'endOfAudio' }: Immediately clears the playback buffer
 *     (used when user interrupts the agent mid-speech).
 * 
 * Based on the ADK bidi-demo reference (pcm-player-processor.js).
 */
class PcmPlaybackProcessor extends AudioWorkletProcessor {
  constructor() {
    super();

    // Ring buffer absorbs network jitter and ensures smooth playback
    // Pre-allocated ring buffer: 24kHz * 180 seconds = ~8.6 MB = ~4.3 million samples
    // This avoids dynamic array growth and GC pressure during sustained playback.
    this.bufferSize = 24000 * 180;
    this.buffer = new Float32Array(this.bufferSize);
    this.writeIndex = 0;  // Where we write new audio data
    this.readIndex = 0;   // Where we read for playback

    // Handle incoming messages from main thread
    this.port.onmessage = (message_event) => {
      // Handle 'endOfAudio' command - flush buffer immediately on interruption
      if (message_event.data && message_event.data.command === 'endOfAudio') {
        this.readIndex = this.writeIndex; // Effectively clears the buffer
        return;
      }

      // Decode the raw ArrayBuffer to Int16Array and enqueue into ring buffer
      const int16Samples = new Int16Array(message_event.data);
      this._enqueue(int16Samples);
    };
  }

  /**
   * Push incoming Int16 audio data into the ring buffer,
   * converting each sample to Float32 in the range [-1.0, 1.0].
   */
  _enqueue(int16Samples) {
    for (let sample_index = 0; sample_index < int16Samples.length; sample_index++) {
      // Convert 16-bit signed integer to float in [-1.0, 1.0] required by Web Audio API
      // Divide by 32768 (max positive value for signed 16-bit int)
      // Store in ring buffer at current write position
      this.buffer[this.writeIndex] = int16Samples[sample_index] / 32768.0;
      this.writeIndex = (this.writeIndex + 1) % this.bufferSize;

      // Overflow handling: if write catches up to read, move read forward
      // This overwrites oldest unplayed samples (rare, only under extreme network delay)
      if (this.writeIndex === this.readIndex) {
        this.readIndex = (this.readIndex + 1) % this.bufferSize;
      }
    }
  }

  /**
   * Called by Web Audio rendering thread ~128 samples at a time.
   * * This runs on the audio rendering thread for precise timing
   */
  process(inputs, outputs, parameters) {
    const audio_output = outputs[0];
    if (!audio_output || audio_output.length === 0) return true;

    const framesPerBlock = audio_output[0].length;

    for (let frame_index = 0; frame_index < framesPerBlock; frame_index++) {
      // Write the sample into the left channel
      const current_sample = this.buffer[this.readIndex];   // left channel
      audio_output[0][frame_index] = current_sample;

      // Duplicate mono to right channel (and any additional channels)
      for (let channel_index = 1; channel_index < audio_output.length; channel_index++) {
        audio_output[channel_index][frame_index] = current_sample;
      }

      // Move read index forward unless buffer is empty (underflow protection)
      if (this.readIndex !== this.writeIndex) {
        this.readIndex = (this.readIndex + 1) % this.bufferSize;
      }
      // If readIndex == writeIndex, we're out of data - output silence (0.0)
    }

    return true;    // Keep processor alive (return false to terminate)
  }
}

registerProcessor("pcm-playback-processor", PcmPlaybackProcessor);
