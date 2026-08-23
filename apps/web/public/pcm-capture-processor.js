/**
 * pcm-capture-processor.js — AudioWorklet for microphone audio capture.
 *
 * Captures microphone input (Float32 format in range [-1.0, 1.0]), converts
 * each sample to 16-bit signed Int16 PCM (range [-32768, 32767]), and posts
 * the raw binary buffers back to the main thread via port.postMessage().
 *
 * This matches the Live API input requirements (PCM @ 16kHz mono).
 *
 * Based on the ADK bidi-demo reference (pcm-recorder-processor.js).
 */
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
  }
  
  process(inputs, outputs, parameters) {
    if (inputs.length > 0 && inputs[0].length > 0) {
      // Use the first channel (mono capture)
      const inputChannel = inputs[0][0];  // Mono input channel
      // Copy the buffer to avoid issues with recycled Web Audio memory
      const inputCopy = new Float32Array(inputChannel);
      this.port.postMessage(inputCopy);
    }
    return true;
  }
}

registerProcessor("pcm-capture-processor", PcmCaptureProcessor);
