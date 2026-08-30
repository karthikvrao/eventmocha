/**
 * useVoiceStream — React hook for bidirectional voice streaming with the ADK agent.
 *
 * Architecture:
 *   - Two separate AudioContexts:
 *     1. captureContext (16kHz) — records mic input, downsampled to 16kHz PCM mono
 *        via pcm-capture-processor.js AudioWorklet.
 *     2. playbackContext (24kHz) — plays agent audio, received as 24kHz PCM mono
 *        from the Live API, expanded to stereo by pcm-playback-processor.js.
 *
 *   - A single WebSocket connection carries both audio (binary frames) and
 *     JSON control messages (transcripts, responses, state updates, errors).
 *
 * The hook manages the full lifecycle: AudioContext creation -> mic permission ->
 * worklet registration -> WebSocket connection -> cleanup on unmount or stop.
 */
import { useState, useEffect, useRef, useCallback } from 'react';
import { getAuth } from 'firebase/auth';
import { WS_MESSAGE_TYPES, WS_CLIENT_MESSAGE_TYPES, type WsAgentMessage } from '../types/chat';

/** Sample rate for microphone capture — matches Live API input requirement. */
const CAPTURE_SAMPLE_RATE = 16000;

/** Sample rate for playback — matches Live API output format. */
const PLAYBACK_SAMPLE_RATE = 24000;

const MAX_RECONNECT_ATTEMPTS = 5;

export interface UseVoiceStreamProps {
  eventId: string;
  userId: string;
  sessionId: string;
  onTranscript: (text: string, role: 'user' | 'agent', partial: boolean) => void;
  onResponse: (data: WsAgentMessage) => void;
  onStateUpdate: (eventInfo: Record<string, unknown>) => void;
  onError: (message: string) => void;
}

/**
 * Convert Float32 samples from microphone to 16-bit signed PCM (Int16 format).
 */
function convertFloat32ToPCM(inputData: Float32Array): ArrayBuffer {
  const pcm16Buffer = new Int16Array(inputData.length);
  for (let sample_index = 0; sample_index < inputData.length; sample_index++) {
    // Multiply by 0x7fff (32767) to scale Float32 [-1.0, 1.0] to Int16 [-32768, 32767] range
    pcm16Buffer[sample_index] = inputData[sample_index] * 0x7fff;
  }
  return pcm16Buffer.buffer;
}

export function useVoiceStream({
  eventId,
  userId,
  sessionId,
  onTranscript,
  onResponse,
  onStateUpdate,
  onError,
}: UseVoiceStreamProps) {
  const [isActive, setIsActive] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [micAnalyser, setMicAnalyser] = useState<AnalyserNode | null>(null);
  const [playbackAnalyser, setPlaybackAnalyser] = useState<AnalyserNode | null>(null);

  const webSocketRef = useRef<WebSocket | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const playbackAnalyserRef = useRef<AnalyserNode | null>(null);
  // Separate AudioContexts for capture (16kHz) and playback (24kHz)
  const captureContextRef = useRef<AudioContext | null>(null);
  const playbackContextRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micNodeRef = useRef<AudioWorkletNode | null>(null);
  const playbackNodeRef = useRef<AudioWorkletNode | null>(null);
  const reconnectAttemptsRef = useRef(0);
  // Ref-based active flag to avoid stale closures in setTimeout callbacks
  const isActiveRef = useRef(false);

  /**
   * Tears down all audio resources and the WebSocket connection.
   * Safe to call multiple times (idempotent).
   */
  const cleanup = useCallback(() => {
    // Stop mic capture tracks
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((track_item) => track_item.stop());
      micStreamRef.current = null;
    }
    
    // Disconnect worklet nodes
    if (micNodeRef.current) {
      micNodeRef.current.disconnect();
      micNodeRef.current = null;
    }
    if (playbackNodeRef.current) {
      playbackNodeRef.current.disconnect();
      playbackNodeRef.current = null;
    }

    micAnalyserRef.current = null;
    playbackAnalyserRef.current = null;
    setMicAnalyser(null);
    setPlaybackAnalyser(null);
    setIsMuted(false);

    // Close capture AudioContext (16kHz)
    if (captureContextRef.current && captureContextRef.current.state !== 'closed') {
      captureContextRef.current.close().catch((close_err) => console.error("Error closing capture AudioContext", close_err));
      captureContextRef.current = null;
    }

    // Close playback AudioContext (24kHz)
    if (playbackContextRef.current && playbackContextRef.current.state !== 'closed') {
      playbackContextRef.current.close().catch((close_err) => console.error("Error closing playback AudioContext", close_err));
      playbackContextRef.current = null;
    }

    // Close WebSocket
    if (webSocketRef.current) {
      webSocketRef.current.onopen = null;
      webSocketRef.current.onmessage = null;
      webSocketRef.current.onclose = null;
      webSocketRef.current.onerror = null;
      if (webSocketRef.current.readyState === WebSocket.CONNECTING || webSocketRef.current.readyState === WebSocket.OPEN) {
        webSocketRef.current.close();
      }
      webSocketRef.current = null;
    }

    setIsConnecting(false);
  }, []);

  const toggleMute = useCallback(() => {
    if (micStreamRef.current) {
      const audioTracks = micStreamRef.current.getAudioTracks();
      if (audioTracks.length > 0) {
        audioTracks[0].enabled = !audioTracks[0].enabled;
        setIsMuted(!audioTracks[0].enabled);
        console.log("[useVoiceStream] Microphone mute state toggled to:", !audioTracks[0].enabled);
      }
    }
  }, []);

  const connectStream = useCallback(async () => {
    console.log("[useVoiceStream] connectStream: Initiating voice stream connection setup...");
    try {
      const auth_instance = getAuth();
      const auth_token = await auth_instance.currentUser?.getIdToken();
      if (!auth_token) {
        throw new Error("User is not authenticated");
      }
      console.log("[useVoiceStream] connectStream: Firebase ID token fetched successfully.");

      // ── Capture AudioContext (16kHz) ─────────────────────────────────────
      // The Live API expects 16-bit PCM mono at 16kHz.
      console.log("[useVoiceStream] connectStream: Creating capture AudioContext (16kHz)...");
      const captureAudioContext = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)({
        sampleRate: CAPTURE_SAMPLE_RATE,
      });
      captureContextRef.current = captureAudioContext;

      // ── Playback AudioContext (24kHz) ────────────────────────────────────
      // The Live API outputs audio at 24kHz. Using a separate context ensures
      // correct playback pitch and speed (no resampling artifacts).
      console.log("[useVoiceStream] connectStream: Creating playback AudioContext (24kHz)...");
      const playbackAudioContext = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)({
        sampleRate: PLAYBACK_SAMPLE_RATE,
      });
      playbackContextRef.current = playbackAudioContext;

      // Resume both AudioContexts immediately to bypass browser autoplay/activation policies
      console.log("[useVoiceStream] connectStream: Resuming AudioContexts...");
      await captureAudioContext.resume();
      await playbackAudioContext.resume();
      console.log("[useVoiceStream] connectStream: AudioContexts resumed. Capture state:", captureAudioContext.state, "Playback state:", playbackAudioContext.state);

      // Register AudioWorklet modules
      console.log("[useVoiceStream] connectStream: Registering capture worklet: /pcm-capture-processor.js...");
      await captureAudioContext.audioWorklet.addModule('/pcm-capture-processor.js');
      console.log("[useVoiceStream] connectStream: Capture worklet registered.");

      console.log("[useVoiceStream] connectStream: Registering playback worklet: /pcm-playback-processor.js...");
      await playbackAudioContext.audioWorklet.addModule('/pcm-playback-processor.js');
      console.log("[useVoiceStream] connectStream: Playback worklet registered.");

      // ── Microphone Capture ───────────────────────────────────────────────
      console.log("[useVoiceStream] connectStream: Requesting microphone permission via getUserMedia...");
      // Reference implementation uses simple constraints
      // and lets AudioContext handle standard downsampling, preventing Safari/Chrome zero-audio errors.
      const micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
        },
      });
      micStreamRef.current = micStream;
      console.log("[useVoiceStream] connectStream: Microphone stream acquired successfully.");

      const micSource = captureAudioContext.createMediaStreamSource(micStream);
      
      // Create AnalyserNode for user speech visualization
      const inputAnalyser = captureAudioContext.createAnalyser();
      inputAnalyser.fftSize = 256;
      micSource.connect(inputAnalyser);
      micAnalyserRef.current = inputAnalyser;
      setMicAnalyser(inputAnalyser);

      const micNode = new AudioWorkletNode(captureAudioContext, 'pcm-capture-processor');
      micSource.connect(micNode);
      // Reference does not connect micNode to destination (avoids local feedback/echo)
      micNodeRef.current = micNode;
      console.log("[useVoiceStream] connectStream: Microphone node connected and capture pipeline established.");

      // ── Playback Node ────────────────────────────────────────────────────
      console.log("[useVoiceStream] connectStream: Initializing playback AudioWorkletNode...");
      const playbackNode = new AudioWorkletNode(playbackAudioContext, 'pcm-playback-processor', {
        outputChannelCount: [2], // Output stereo (mono duplicated by processor)
      });

      // Create AnalyserNode for agent speech visualization
      const outputAnalyser = playbackAudioContext.createAnalyser();
      outputAnalyser.fftSize = 256;
      playbackNode.connect(outputAnalyser);
      outputAnalyser.connect(playbackAudioContext.destination);
      playbackAnalyserRef.current = outputAnalyser;
      setPlaybackAnalyser(outputAnalyser);

      playbackNodeRef.current = playbackNode;
      console.log("[useVoiceStream] connectStream: Playback node and analyser connected to destination.");

      // ── WebSocket Connection ─────────────────────────────────────────────
      const time_zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const wsScheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
      const rawApiUrl = import.meta.env.VITE_API_URL || "http://localhost:8000";
      const cleanApiUrl = rawApiUrl.replace(/^https?:\/\//, '');
      const wsUrl = `${wsScheme}://${cleanApiUrl}/api/chat/voice-ws/${eventId}/${userId}/${sessionId}?token=${auth_token}&timezone=${encodeURIComponent(time_zone)}`;
      console.log("[useVoiceStream] connectStream: Connecting to WebSocket at URL:", wsUrl);

      const socketInstance = new WebSocket(wsUrl);
      socketInstance.binaryType = 'arraybuffer';
      webSocketRef.current = socketInstance;

      socketInstance.onopen = () => {
        setIsConnecting(false);
        reconnectAttemptsRef.current = 0;
        console.log("[useVoiceStream] connectStream: Audio WebSocket connection opened successfully.");
      };

      socketInstance.onmessage = (message_event) => {
        if (message_event.data instanceof ArrayBuffer) {
          // Binary frame: raw PCM audio chunk from the agent
          if (playbackNodeRef.current) {
            // Reference posts message directly without transfer list
            playbackNodeRef.current.port.postMessage(message_event.data);
          }
        } else {
          // JSON control message
          try {
            const payload: WsAgentMessage = JSON.parse(message_event.data);
            console.log("[useVoiceStream] Received text frame control message:", payload.type);

            switch (payload.type) {
              case WS_MESSAGE_TYPES.TRANSCRIPT:
                if (payload.text && payload.role) {
                  console.log("[useVoiceStream] Transcript received:", payload.role, payload.text);
                  onTranscript(payload.text, payload.role, payload.partial || false);
                }
                break;

              case WS_MESSAGE_TYPES.MESSAGE:
                console.log("[useVoiceStream] Message payload received.");
                onResponse(payload);
                break;

              case WS_MESSAGE_TYPES.STATE_UPDATE:
                if (payload.event_info) {
                  console.log("[useVoiceStream] State update payload received.");
                  onStateUpdate(payload.event_info);
                }
                break;

              case WS_MESSAGE_TYPES.INTERRUPTED:
                // Agent was interrupted — flush the playback buffer immediately
                // so stale audio doesn't continue playing.
                console.log("[useVoiceStream] Interrupted signal received. Flushing playback buffer.");
                if (playbackNodeRef.current) {
                  playbackNodeRef.current.port.postMessage({ command: 'endOfAudio' });
                }
                break;

              case WS_MESSAGE_TYPES.ERROR:
                console.error("[useVoiceStream] Error received from server:", payload.text);
                onError(payload.text || "Voice connection error");
                if (payload.go_away) {
                  handleReconnect();
                }
                break;
            }
          } catch (json_error) {
            console.error("[useVoiceStream] Failed to parse audio socket text message:", json_error);
          }
        }
      };

      socketInstance.onclose = (event) => {
        console.warn("[useVoiceStream] Audio WebSocket closed. Code:", event.code, "Reason:", event.reason);
        handleReconnect();
      };

      socketInstance.onerror = (error_event) => {
        console.error("[useVoiceStream] Audio WebSocket error event triggered:", error_event);
      };

      // Relay captured mic PCM samples to server as binary WebSocket frames
      micNode.port.onmessage = (port_event) => {
        // Event data is Float32Array from worklet. Convert to 16-bit PCM.
        const pcm16Buffer = convertFloat32ToPCM(port_event.data);
        if (socketInstance.readyState === WebSocket.OPEN) {
          socketInstance.send(pcm16Buffer);
        }
      };

    } catch (connection_err: unknown) {
      console.error("[useVoiceStream] connectStream failed with error:", connection_err);
      const error_message = connection_err instanceof Error ? connection_err.message : "Failed to start microphone or voice connection.";
      setIsConnecting(false);
      onError(error_message);
      setIsActive(false);
      isActiveRef.current = false;
      cleanup();
    }
  }, [eventId, userId, sessionId, onTranscript, onResponse, onStateUpdate, onError, cleanup]);

  /**
   * Handles reconnection with exponential backoff.
   * Uses isActiveRef (not isActive state) to avoid stale closures in setTimeout.
   */
  const handleReconnect = useCallback(() => {
    if (!isActiveRef.current) return;
    cleanup();
    
    if (reconnectAttemptsRef.current < MAX_RECONNECT_ATTEMPTS) {
      reconnectAttemptsRef.current += 1;
      const retryDelay = Math.min(1000 * Math.pow(2, reconnectAttemptsRef.current), 10000);
      console.log(`Reconnecting voice stream in ${retryDelay}ms (attempt ${reconnectAttemptsRef.current})...`);
      setTimeout(() => {
        if (isActiveRef.current) {
          setIsConnecting(true);
          connectStream();
        }
      }, retryDelay);
    } else {
      console.error("Max voice reconnect attempts reached.");
      onError("Voice connection lost. Please toggle Voice Mode to try again.");
      setIsActive(false);
      isActiveRef.current = false;
    }
  }, [cleanup, connectStream, onError]);

  const startVoice = useCallback(async () => {
    console.log("[useVoiceStream] startVoice triggered. Current isActive state:", isActive);
    if (isActive) return;
    cleanup();
    setIsActive(true);
    isActiveRef.current = true;
    setIsConnecting(true);
    reconnectAttemptsRef.current = 0;
    console.log("[useVoiceStream] startVoice: Calling connectStream...");
    await connectStream();
  }, [isActive, cleanup, connectStream]);

  const stopVoice = useCallback(() => {
    console.log("[useVoiceStream] stopVoice triggered. Stopping voice stream.");
    setIsActive(false);
    isActiveRef.current = false;
    cleanup();
  }, [cleanup]);

  /** Send a text message (with optional image URLs and selected asset IDs) over the voice WebSocket. */
  const sendTextMessage = useCallback((text_content: string, imageUrls?: string[], selectedAssetIds?: string[]) => {
    if (webSocketRef.current && webSocketRef.current.readyState === WebSocket.OPEN) {
      webSocketRef.current.send(JSON.stringify({ 
        type: WS_CLIENT_MESSAGE_TYPES.TEXT, 
        text: text_content,
        image_urls: imageUrls,
        selected_asset_ids: selectedAssetIds,
      }));
    }
  }, []);

  /** Signal end-of-turn (user finished speaking) to trigger manual turn end. */
  const sendEndOfTurn = useCallback(() => {
    if (webSocketRef.current && webSocketRef.current.readyState === WebSocket.OPEN) {
      webSocketRef.current.send(JSON.stringify({ type: WS_CLIENT_MESSAGE_TYPES.END_OF_TURN }));
    }
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      isActiveRef.current = false;
      cleanup();
    };
  }, [cleanup]);

  return {
    isActive,
    isConnecting,
    startVoice,
    stopVoice,
    sendTextMessage,
    sendEndOfTurn,
    micAnalyser,
    playbackAnalyser,
    isMuted,
    toggleMute,
  };
}
