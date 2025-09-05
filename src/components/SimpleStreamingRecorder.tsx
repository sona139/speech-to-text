import React, { useState, useRef, useCallback, useEffect } from 'react';
import axios from 'axios';
import './SimpleStreamingRecorder.css';

interface ChunkResult {
  transcript: string;
  confidence?: number;
  timestamp: number;
}

const SimpleStreamingRecorder: React.FC = () => {
  const [isRecording, setIsRecording] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [transcriptChunks, setTranscriptChunks] = useState<ChunkResult[]>([]);
  const [currentChunk, setCurrentChunk] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [recordingTime, setRecordingTime] = useState(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const chunkTimerRef = useRef<NodeJS.Timeout | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const CHUNK_DURATION = 5000; // 5 seconds per chunk

  const startRecording = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          sampleRate: 44100,
        } 
      });

      streamRef.current = stream;
      const mediaRecorder = new MediaRecorder(stream, {
        mimeType: 'audio/webm;codecs=opus'
      });

      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      mediaRecorder.onstop = async () => {
        if (audioChunksRef.current.length > 0) {
          await processAudioChunk();
        }
      };

      // Start recording
      mediaRecorder.start();
      setIsRecording(true);
      setRecordingTime(0);
      setTranscriptChunks([]);
      setCurrentChunk('');
      setError(null);

      // Start timers
      timerRef.current = setInterval(() => {
        setRecordingTime(prev => prev + 1);
      }, 1000);

      // Process chunks every CHUNK_DURATION
      chunkTimerRef.current = setInterval(() => {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
          // Stop current recording and start new one
          mediaRecorderRef.current.stop();
          
          // Start new chunk after a brief delay
          setTimeout(() => {
            if (isRecording && streamRef.current) {
              const newRecorder = new MediaRecorder(streamRef.current!, {
                mimeType: 'audio/webm;codecs=opus'
              });
              
              mediaRecorderRef.current = newRecorder;
              audioChunksRef.current = [];

              newRecorder.ondataavailable = (event) => {
                if (event.data.size > 0) {
                  audioChunksRef.current.push(event.data);
                }
              };

              newRecorder.onstop = async () => {
                if (audioChunksRef.current.length > 0) {
                  await processAudioChunk();
                }
              };

              newRecorder.start();
            }
          }, 100);
        }
      }, CHUNK_DURATION);

    } catch (error: any) {
      console.error('Error accessing microphone:', error);
      setError(`Error accessing microphone: ${error.message}`);
    }
  }, [isRecording]);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }

      if (chunkTimerRef.current) {
        clearInterval(chunkTimerRef.current);
        chunkTimerRef.current = null;
      }

      if (streamRef.current) {
        streamRef.current.getTracks().forEach(track => track.stop());
        streamRef.current = null;
      }
    }
  }, [isRecording]);

  const processAudioChunk = useCallback(async () => {
    if (audioChunksRef.current.length === 0) return;

    setIsProcessing(true);
    setCurrentChunk('Processing...');

    try {
      const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
      const formData = new FormData();
      formData.append('audio', audioBlob, `chunk-${Date.now()}.webm`);
      formData.append('languageCode', 'en-US');
      // Enable speaker labels để lấy chỉ text của người nói chính
      formData.append('includeSpeakerLabels', 'true');
      formData.append('maxSpeakerLabels', '5');
      formData.append('showAlternatives', 'false');

      const serverUrl = process.env.REACT_APP_SERVER_URL || 'http://localhost:3001';
      const response = await axios.post(
        `${serverUrl}/api/transcribe`,
        formData,
        {
          headers: {
            'Content-Type': 'multipart/form-data',
          },
          timeout: 30000, // 30 seconds timeout for chunks
        }
      );

      if (response.data.success && response.data.transcript) {
        const newChunk: ChunkResult = {
          transcript: response.data.transcript,
          timestamp: Date.now(),
        };

        setTranscriptChunks(prev => [...prev, newChunk]);
        setCurrentChunk('');
      } else {
        setCurrentChunk('(no speech detected)');
        setTimeout(() => setCurrentChunk(''), 2000);
      }

    } catch (error: any) {
      console.error('Error processing audio chunk:', error);
      setCurrentChunk('(processing failed)');
      setTimeout(() => setCurrentChunk(''), 2000);
    } finally {
      setIsProcessing(false);
    }
  }, []);

  const formatTime = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const getAllTranscript = (): string => {
    return transcriptChunks.map(chunk => chunk.transcript).join(' ');
  };

  const clearTranscripts = useCallback(() => {
    setTranscriptChunks([]);
    setCurrentChunk('');
    setRecordingTime(0);
  }, []);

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
  }, [transcriptChunks]);

  return (
    <div className="simple-streaming-recorder">
      <div className="recorder-container">
        <div className="recording-status">
          {isRecording && (
            <div className="recording-indicator">
              <div className="pulse-simple"></div>
              <span>🔄 Live Recording... {formatTime(recordingTime)}</span>
              {isProcessing && <span className="processing-indicator">(Processing chunk...)</span>}
            </div>
          )}
        </div>

        <div className="controls">
          {!isRecording ? (
            <button 
              className="record-btn start" 
              onClick={startRecording}
            >
              🎤 Start Live Transcription
            </button>
          ) : (
            <button 
              className="record-btn stop" 
              onClick={stopRecording}
            >
              ⏹️ Stop Recording
            </button>
          )}

          {transcriptChunks.length > 0 && (
            <>
              <button 
                className="save-btn" 
                onClick={saveTranscript}
                disabled={isRecording}
              >
                💾 Save Transcript
              </button>
              <button 
                className="clear-btn" 
                onClick={clearTranscripts}
                disabled={isRecording}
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
            {transcriptChunks.map((chunk, index) => (
              <span key={index} className="transcript-chunk">
                {chunk.transcript}{' '}
              </span>
            ))}
            {currentChunk && (
              <span className="current-chunk">
                {currentChunk}
              </span>
            )}
            {!transcriptChunks.length && !currentChunk && (
              <span className="placeholder">
                {isRecording ? 'Listening... Start speaking!' : 'Click "Start Live Transcription" to begin'}
              </span>
            )}
          </div>
        </div>

        <div className="transcript-stats">
          {transcriptChunks.length > 0 && (
            <div className="stats">
              <span>Chunks: {transcriptChunks.length}</span>
              <span>Words: {getAllTranscript().split(' ').filter(Boolean).length}</span>
              <span>Duration: {formatTime(recordingTime)}</span>
            </div>
          )}
        </div>
      </div>

      <div className="instructions">
        <h3>🔄 Chunked Streaming Instructions:</h3>
        <ol>
          <li>Click "Start Live Transcription" to begin</li>
          <li>Allow microphone permissions when prompted</li>
          <li>Start speaking - audio is processed in 5-second chunks</li>
          <li>Text appears as each chunk is processed (~2-3 seconds delay)</li>
          <li>Continue speaking for continuous transcription</li>
          <li>Click "Stop Recording" when finished</li>
          <li>Save your complete transcript as a text file</li>
        </ol>
        <p><strong>Note:</strong> This processes audio in 5-second chunks for near real-time results</p>
      </div>
    </div>
  );
};

export default SimpleStreamingRecorder;
