import React, { useState } from 'react';
import './App.css';
import VoiceRecorder from './components/VoiceRecorder';
import StreamingVoiceRecorder from './components/StreamingVoiceRecorder';
import SimpleStreamingRecorder from './components/SimpleStreamingRecorder';

type Mode = 'batch' | 'streaming' | 'chunked';

function App() {
  const [mode, setMode] = useState<Mode>('chunked');

  return (
    <div className="App">
      <header className="App-header">
        <h1>🎤 Speech to Text</h1>
        <p>Record your voice and convert it to text using AWS Transcribe</p>

        <div className="mode-selector">
          <button
            className={`mode-btn ${mode === 'chunked' ? 'active' : ''}`}
            onClick={() => setMode('chunked')}
          >
            🔄 Chunked Streaming
          </button>
          <button
            className={`mode-btn ${mode === 'streaming' ? 'active' : ''}`}
            onClick={() => setMode('streaming')}
          >
            ⚡ Real-time Streaming
          </button>
          <button
            className={`mode-btn ${mode === 'batch' ? 'active' : ''}`}
            onClick={() => setMode('batch')}
          >
            📁 Batch Processing
          </button>
        </div>
      </header>
      <main className="App-main">
        {mode === 'chunked' ? (
          <SimpleStreamingRecorder />
        ) : mode === 'streaming' ? (
          <StreamingVoiceRecorder />
        ) : (
          <VoiceRecorder />
        )}
      </main>
    </div>
  );
}

export default App;
