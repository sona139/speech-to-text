import React, { useState, useRef, useCallback } from 'react';
import axios from 'axios';
import './VoiceRecorder.css';

interface TranscriptionResult {
  success: boolean;
  transcript?: string;
  error?: string;
  fileName?: string;
}

const VoiceRecorder: React.FC = () => {
  const [isRecording, setIsRecording] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [transcriptionResult, setTranscriptionResult] = useState<TranscriptionResult | null>(null);
  const [recordingTime, setRecordingTime] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  const startRecording = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          sampleRate: 44100,
        } 
      });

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

      mediaRecorder.onstop = () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        const url = URL.createObjectURL(audioBlob);
        setAudioUrl(url);
        
        // Stop all tracks to release microphone
        stream.getTracks().forEach(track => track.stop());
      };

      mediaRecorder.start(1000); // Collect data every second
      setIsRecording(true);
      setRecordingTime(0);
      setTranscriptionResult(null);
      setAudioUrl(null);

      // Start timer
      timerRef.current = setInterval(() => {
        setRecordingTime(prev => prev + 1);
      }, 1000);

    } catch (error) {
      console.error('Error accessing microphone:', error);
      alert('Error accessing microphone. Please check permissions.');
    }
  }, []);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }
  }, [isRecording]);

  const uploadAndTranscribe = useCallback(async () => {
    if (!audioChunksRef.current.length) {
      alert('No audio recorded');
      return;
    }

    setIsProcessing(true);
    setTranscriptionResult(null);

    try {
      const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
      const formData = new FormData();
      formData.append('audio', audioBlob, 'recording.webm');
      formData.append('languageCode', 'en-US');
      // Enable speaker labels để lấy chỉ text của người nói chính
      formData.append('includeSpeakerLabels', 'true');
      formData.append('maxSpeakerLabels', '5');
      formData.append('showAlternatives', 'false');

      const serverUrl = process.env.REACT_APP_SERVER_URL || 'http://localhost:3001';
      const response = await axios.post<TranscriptionResult>(
        `${serverUrl}/api/transcribe`,
        formData,
        {
          headers: {
            'Content-Type': 'multipart/form-data',
          },
          timeout: 300000, // 5 minutes timeout
        }
      );

      setTranscriptionResult(response.data);
    } catch (error: any) {
      console.error('Error uploading audio:', error);
      setTranscriptionResult({
        success: false,
        error: error.response?.data?.error || error.message || 'Failed to transcribe audio'
      });
    } finally {
      setIsProcessing(false);
    }
  }, []);

  const formatTime = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const clearRecording = useCallback(() => {
    audioChunksRef.current = [];
    setAudioUrl(null);
    setTranscriptionResult(null);
    setRecordingTime(0);
  }, []);

  return (
    <div className="voice-recorder">
      <div className="recorder-container">
        <div className="recording-status">
          {isRecording && (
            <div className="recording-indicator">
              <div className="pulse"></div>
              <span>Recording... {formatTime(recordingTime)}</span>
            </div>
          )}
        </div>

        <div className="controls">
          {!isRecording ? (
            <button 
              className="record-btn start" 
              onClick={startRecording}
              disabled={isProcessing}
            >
              🎤 Start Recording
            </button>
          ) : (
            <button 
              className="record-btn stop" 
              onClick={stopRecording}
            >
              ⏹️ Stop Recording
            </button>
          )}

          {audioUrl && !isRecording && (
            <>
              <button 
                className="transcribe-btn" 
                onClick={uploadAndTranscribe}
                disabled={isProcessing}
              >
                {isProcessing ? '🔄 Processing...' : '📝 Transcribe'}
              </button>
              <button 
                className="clear-btn" 
                onClick={clearRecording}
                disabled={isProcessing}
              >
                🗑️ Clear
              </button>
            </>
          )}
        </div>

        {audioUrl && (
          <div className="audio-preview">
            <h3>🎵 Recorded Audio:</h3>
            <audio controls src={audioUrl} />
            <p>Duration: {formatTime(recordingTime)}</p>
          </div>
        )}

        {isProcessing && (
          <div className="processing">
            <div className="spinner"></div>
            <p>Processing your audio with AWS Transcribe...</p>
            <p>This may take a few minutes depending on the length of your recording.</p>
          </div>
        )}

        {transcriptionResult && (
          <div className="transcription-result">
            {transcriptionResult.success ? (
              <div className="success">
                <h3>✅ Transcription Result:</h3>
                <div className="transcript-text">
                  {transcriptionResult.transcript}
                </div>
                {transcriptionResult.fileName && (
                  <p className="file-info">
                    💾 Saved to: {transcriptionResult.fileName}
                  </p>
                )}
              </div>
            ) : (
              <div className="error">
                <h3>❌ Transcription Failed:</h3>
                <p>{transcriptionResult.error}</p>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="instructions">
        <h3>📋 Instructions:</h3>
        <ol>
          <li>Click "Start Recording" to begin capturing audio</li>
          <li>Speak clearly into your microphone</li>
          <li>Click "Stop Recording" when finished</li>
          <li>Click "Transcribe" to convert speech to text</li>
          <li>The result will be saved as a text file on the server</li>
        </ol>
        <p><strong>Note:</strong> Make sure your server is running on port 3001</p>
      </div>
    </div>
  );
};

export default VoiceRecorder;
