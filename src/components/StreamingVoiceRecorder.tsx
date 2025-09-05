import React, { useState, useRef, useCallback, useEffect } from 'react';
import { io, Socket } from 'socket.io-client';
import './StreamingVoiceRecorder.css';

interface StreamingResult {
  transcript: string;
  isPartial: boolean;
  confidence?: number;
  startTime?: number;
  endTime?: number;
}

const StreamingVoiceRecorder: React.FC = () => {
  const [isStreaming, setIsStreaming] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const [partialTranscript, setPartialTranscript] = useState('');
  const [finalTranscripts, setFinalTranscripts] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [recordingTime, setRecordingTime] = useState(0);

  const socketRef = useRef<Socket | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  // Initialize socket connection
  useEffect(() => {
    const serverUrl = process.env.REACT_APP_SOCKET_URL || 'http://localhost:3001';
    console.log('Connecting to server:', serverUrl);
    const socket = io(serverUrl);
    socketRef.current = socket;

    socket.on('connect', () => {
      console.log('Connected to streaming server');
      setIsConnected(true);
      setError(null);
    });

    socket.on('disconnect', () => {
      console.log('Disconnected from streaming server');
      setIsConnected(false);
    });

    socket.on('streamingStarted', () => {
      console.log('Streaming transcription started');
    });

    socket.on('transcript', (result: StreamingResult) => {
      console.log('Transcript received:', result);
      if (result.isPartial) {
        setPartialTranscript(result.transcript);
      }
    });

    socket.on('partialTranscript', (result: StreamingResult) => {
      setPartialTranscript(result.transcript);
    });

    socket.on('finalTranscript', (result: StreamingResult) => {
      setFinalTranscripts(prev => prev.find(pv => pv === result.transcript) ? prev : [...prev, result.transcript]);
      setPartialTranscript('');
    });

    socket.on('streamingError', (data: { error: string }) => {
      console.error('Streaming error:', data.error);
      setError(data.error);
      setIsStreaming(false);
    });

    socket.on('streamingEnded', () => {
      console.log('Streaming ended');
      setIsStreaming(false);
    });

    return () => {
      socket.disconnect();
    };
  }, []);

  const startStreaming = useCallback(async () => {
    if (!socketRef.current || !isConnected) {
      setError('Not connected to server');
      return;
    }

    try {
      // Get microphone access
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          sampleRate: 16000,
          channelCount: 2, // Use stereo for AWS Transcribe Streaming
        }
      });

      // Create audio context for processing
      const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)({
        sampleRate: 16000
      });
      audioContextRef.current = audioContext;

      const source = audioContext.createMediaStreamSource(stream);
      const processor = audioContext.createScriptProcessor(4096, 2, 2); // Stereo processing
      processorRef.current = processor;

      // Process audio data and send to server
      processor.onaudioprocess = (event) => {
        if (!socketRef.current) return;

        const inputBuffer = event.inputBuffer;
        const leftChannel = inputBuffer.getChannelData(0);
        const rightChannel = inputBuffer.numberOfChannels > 1 ? inputBuffer.getChannelData(1) : leftChannel;

        // Interleave stereo channels for AWS Transcribe
        const interleavedLength = leftChannel.length * 2;
        const pcmData = new Int16Array(interleavedLength);

        for (let i = 0; i < leftChannel.length; i++) {
          // Convert float32 to int16 PCM and interleave
          pcmData[i * 2] = Math.max(-32768, Math.min(32767, leftChannel[i] * 32768));
          pcmData[i * 2 + 1] = Math.max(-32768, Math.min(32767, rightChannel[i] * 32768));
        }

        // Send PCM data to server
        socketRef.current.emit('audioData', pcmData.buffer);
      };

      source.connect(processor);
      processor.connect(audioContext.destination);

      // Start streaming on server
      socketRef.current.emit('startStreaming', {
        languageCode: 'en-US',
        sampleRate: 16000,
        enablePartialResults: true,
        numberOfChannels: 2, // Stereo audio
      });

      setIsStreaming(true);
      setError(null);
      setPartialTranscript('');
      setFinalTranscripts([]);
      setRecordingTime(0);

      // Start timer
      timerRef.current = setInterval(() => {
        setRecordingTime(prev => prev + 1);
      }, 1000);

    } catch (error: any) {
      console.error('Error starting streaming:', error);
      setError(`Failed to start streaming: ${error.message}`);
    }
  }, [isConnected, isStreaming]);

  const stopStreaming = useCallback(() => {
    if (socketRef.current) {
      socketRef.current.emit('stopStreaming');
      socketRef.current.emit('endAudioStream');
    }

    // Clean up audio processing
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current = null;
    }

    if (audioContextRef.current) {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }

    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    setIsStreaming(false);
  }, []);

  const clearTranscripts = useCallback(() => {
    setFinalTranscripts([]);
    setPartialTranscript('');
    setRecordingTime(0);
  }, []);

  const formatTime = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const getAllTranscript = (): string => {
    const allText = [...finalTranscripts, partialTranscript].filter(Boolean).join(' ');
    return allText;
  };

  const saveTranscript = useCallback(() => {
    const transcript = getAllTranscript();
    if (!transcript.trim()) return;

    const blob = new Blob([transcript], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `streaming-transcript-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, [finalTranscripts, partialTranscript]);

  return (
    <div className="streaming-voice-recorder">
      <div className="recorder-container">
        <div className="connection-status">
          <div className={`status-indicator ${isConnected ? 'connected' : 'disconnected'}`}>
            {isConnected ? '🟢 Connected' : '🔴 Disconnected'}
          </div>
        </div>

        <div className="streaming-status">
          {isStreaming && (
            <div className="streaming-indicator">
              <div className="pulse-stream"></div>
              <span>🔄 Live Streaming... {formatTime(recordingTime)}</span>
            </div>
          )}
        </div>

        <div className="controls">
          {!isStreaming ? (
            <button 
              className="stream-btn start" 
              onClick={startStreaming}
              disabled={!isConnected}
            >
              🎤 Start Live Transcription
            </button>
          ) : (
            <button 
              className="stream-btn stop" 
              onClick={stopStreaming}
            >
              ⏹️ Stop Streaming
            </button>
          )}

          {(finalTranscripts.length > 0 || partialTranscript) && (
            <>
              <button 
                className="save-btn" 
                onClick={saveTranscript}
                disabled={isStreaming}
              >
                💾 Save Transcript
              </button>
              <button 
                className="clear-btn" 
                onClick={clearTranscripts}
                disabled={isStreaming}
              >
                🗑️ Clear
              </button>
            </>
          )}
        </div>

        {error && (
          <div className="error-message">
            <h3>❌ Error:</h3>
            <p>{error}</p>
          </div>
        )}

        <div className="transcript-display">
          <h3>📝 Live Transcript:</h3>
          <div className="transcript-content">
            {finalTranscripts.map((transcript, index) => (
              <span key={index} className="final-transcript">
                {transcript}{' '}
              </span>
            ))}
            {partialTranscript && (
              <span className="partial-transcript">
                {partialTranscript}
              </span>
            )}
            {!finalTranscripts.length && !partialTranscript && (
              <span className="placeholder">
                {isStreaming ? 'Listening... Start speaking!' : 'Click "Start Live Transcription" to begin'}
              </span>
            )}
          </div>
        </div>

        <div className="transcript-stats">
          {(finalTranscripts.length > 0 || partialTranscript) && (
            <div className="stats">
              <span>Words: {getAllTranscript().split(' ').filter(Boolean).length}</span>
              <span>Characters: {getAllTranscript().length}</span>
              <span>Duration: {formatTime(recordingTime)}</span>
            </div>
          )}
        </div>
      </div>

      <div className="instructions">
        <h3>🔄 Real-time Streaming Instructions:</h3>
        <ol>
          <li>Ensure you're connected to the server (green indicator)</li>
          <li>Click "Start Live Transcription" to begin</li>
          <li>Allow microphone permissions when prompted</li>
          <li>Start speaking - text will appear in real-time!</li>
          <li>Gray text shows partial results, black text is final</li>
          <li>Click "Stop Streaming" when finished</li>
          <li>Save your transcript as a text file</li>
        </ol>
        <p><strong>Note:</strong> This uses AWS Transcribe Streaming for real-time results</p>
      </div>
    </div>
  );
};

export default StreamingVoiceRecorder;
