import React, { useRef, useEffect } from 'react';

interface VoiceWaveformProps {
  micAnalyser: AnalyserNode | null;
  playbackAnalyser: AnalyserNode | null;
  isMuted: boolean;
  activeRole: 'user' | 'agent' | null;
}

export const VoiceWaveform: React.FC<VoiceWaveformProps> = ({
  micAnalyser,
  playbackAnalyser,
  isMuted,
  activeRole: _activeRole,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvasElement = canvasRef.current;
    if (!canvasElement) return;

    const renderingContext = canvasElement.getContext('2d');
    if (!renderingContext) return;

    let animationFrameId: number;
    const bufferLength = 128;
    const userAudioDataArray = new Float32Array(bufferLength);
    const agentAudioDataArray = new Float32Array(bufferLength);

    const resizeCanvas = () => {
      canvasElement.width = canvasElement.parentElement?.clientWidth || 200;
      canvasElement.height = canvasElement.parentElement?.clientHeight || 60;
    };
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    let phaseOffset = 0;

    const drawWave = (audioData: Float32Array) => {
      renderingContext.beginPath();
      const sliceWidth = canvasElement.width / bufferLength;
      let horizontalPosition = 0;

      for (let sampleIndex = 0; sampleIndex < bufferLength; sampleIndex++) {
        const sampleValue = audioData[sampleIndex]; // range [-1.0, 1.0]
        // Center the wave vertically, and multiply by 1.5 to scale the wave size vibrantly
        const verticalPosition = (canvasElement.height / 2) + (sampleValue * (canvasElement.height / 2) * 1.5);

        if (sampleIndex === 0) {
          renderingContext.moveTo(horizontalPosition, verticalPosition);
        } else {
          renderingContext.lineTo(horizontalPosition, verticalPosition);
        }
        horizontalPosition += sliceWidth;
      }
      renderingContext.stroke();
    };

    const renderLoop = () => {
      animationFrameId = requestAnimationFrame(renderLoop);
      
      // Reset composite and shadow options for clear operation
      renderingContext.shadowBlur = 0;
      renderingContext.clearRect(0, 0, canvasElement.width, canvasElement.height);

      let userVolumeRms = 0;
      let agentVolumeRms = 0;

      if (micAnalyser) {
        micAnalyser.getFloatTimeDomainData(userAudioDataArray);
        let userSumOfSquares = 0;
        for (let sampleIndex = 0; sampleIndex < bufferLength; sampleIndex++) {
          const sampleValue = userAudioDataArray[sampleIndex];
          userSumOfSquares += sampleValue * sampleValue;
        }
        userVolumeRms = Math.sqrt(userSumOfSquares / bufferLength);
      }

      if (playbackAnalyser) {
        playbackAnalyser.getFloatTimeDomainData(agentAudioDataArray);
        let agentSumOfSquares = 0;
        for (let sampleIndex = 0; sampleIndex < bufferLength; sampleIndex++) {
          const sampleValue = agentAudioDataArray[sampleIndex];
          agentSumOfSquares += sampleValue * sampleValue;
        }
        agentVolumeRms = Math.sqrt(agentSumOfSquares / bufferLength);
      }

      // RMS volume threshold for speech detection
      const SPEAKING_THRESHOLD = 0.01;
      const isAgentSpeaking = agentVolumeRms > SPEAKING_THRESHOLD;
      const isUserSpeaking = !isMuted && (userVolumeRms > SPEAKING_THRESHOLD);

      // Line rendering configuration
      renderingContext.lineWidth = 3;
      renderingContext.lineCap = 'round';
      renderingContext.lineJoin = 'round';

      if (isAgentSpeaking) {
        // Agent speaking: Warm Amber / Gold Glow
        renderingContext.strokeStyle = 'rgba(245, 158, 11, 0.95)';
        renderingContext.shadowColor = 'rgba(245, 158, 11, 0.8)';
        renderingContext.shadowBlur = 12;
        drawWave(agentAudioDataArray);
      } else if (isUserSpeaking) {
        // User speaking: Energetic Blue / Cyan Glow
        renderingContext.strokeStyle = 'rgba(59, 130, 246, 0.9)';
        renderingContext.shadowColor = 'rgba(59, 130, 246, 0.8)';
        renderingContext.shadowBlur = 12;
        drawWave(userAudioDataArray);
      } else if (isMuted) {
        // Muted: Flat red indicator line
        renderingContext.lineWidth = 2;
        renderingContext.strokeStyle = 'rgba(239, 68, 68, 0.6)';
        renderingContext.shadowBlur = 8;
        renderingContext.shadowColor = 'rgba(239, 68, 68, 0.8)';
        renderingContext.beginPath();
        renderingContext.moveTo(0, canvasElement.height / 2);
        renderingContext.lineTo(canvasElement.width, canvasElement.height / 2);
        renderingContext.stroke();
      } else {
        // Ambient idle sine wave with subtle amber undertone
        renderingContext.strokeStyle = 'rgba(245, 158, 11, 0.35)';
        renderingContext.shadowColor = 'rgba(245, 158, 11, 0.25)';
        renderingContext.shadowBlur = 6;
        renderingContext.beginPath();

        phaseOffset += 0.05;
        const canvasWidth = canvasElement.width;
        const midVertical = canvasElement.height / 2;

        for (let horizontalPixel = 0; horizontalPixel < canvasWidth; horizontalPixel++) {
          // Double sine wave overlay
          const waveAngle = (horizontalPixel / canvasWidth) * Math.PI * 4 + phaseOffset;
          const verticalY = midVertical + Math.sin(waveAngle) * 4 * Math.sin(phaseOffset * 0.2);
          if (horizontalPixel === 0) {
            renderingContext.moveTo(horizontalPixel, verticalY);
          } else {
            renderingContext.lineTo(horizontalPixel, verticalY);
          }
        }
        renderingContext.stroke();
      }
    };

    renderLoop();

    return () => {
      cancelAnimationFrame(animationFrameId);
      window.removeEventListener('resize', resizeCanvas);
    };
  }, [micAnalyser, playbackAnalyser, isMuted]);

  return (
    <div className="w-full h-full relative overflow-hidden rounded-xl bg-black/30 border border-white/5 shadow-inner flex items-center justify-center">
      <canvas ref={canvasRef} className="w-full h-full" />
    </div>
  );
};
