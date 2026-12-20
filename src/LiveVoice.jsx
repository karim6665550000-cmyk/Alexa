import { useEffect, useRef, useState } from 'react';
import { GoogleGenAI } from '@google/genai';
import { LoaderCircle, PhoneOff, Radio } from 'lucide-react';

export default function LiveVoice({ apiFetch, onTranscript }) {
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState('');
  const sessionRef = useRef(null);
  const streamRef = useRef(null);
  const inputContextRef = useRef(null);
  const outputContextRef = useRef(null);
  const sourceRef = useRef(null);
  const processorRef = useRef(null);
  const silentGainRef = useRef(null);
  const nextPlayTimeRef = useRef(0);
  const playingRef = useRef([]);

  async function stop() {
    const session = sessionRef.current;
    sessionRef.current = null;
    try { session?.close(); } catch {}
    try { processorRef.current?.disconnect(); } catch {}
    try { sourceRef.current?.disconnect(); } catch {}
    try { silentGainRef.current?.disconnect(); } catch {}
    playingRef.current.forEach(item => { try { item.stop(); } catch {} });
    playingRef.current = [];
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    for (const context of [inputContextRef.current, outputContextRef.current]) {
      try { if (context && context.state !== 'closed') await context.close(); } catch {}
    }
    inputContextRef.current = null;
    outputContextRef.current = null;
    sourceRef.current = null;
    processorRef.current = null;
    silentGainRef.current = null;
    nextPlayTimeRef.current = 0;
    setStatus('idle');
  }

  async function start() {
    if (status === 'connecting' || status === 'active') return;
    setError('');
    setStatus('connecting');
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('المتصفح لا يدعم الميكروفون. افتح ألكسا من Chrome على اتصال آمن.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      streamRef.current = stream;

      const tokenData = await apiFetch('/api/live-token', { method: 'POST' });
      const ai = new GoogleGenAI({
        apiKey: tokenData.token,
        httpOptions: { apiVersion: 'v1alpha' }
      });
      const outputContext = new AudioContext({ sampleRate: 24000 });
      outputContextRef.current = outputContext;

      const session = await ai.live.connect({
        model: tokenData.model,
        config: {
          responseModalities: ['AUDIO'],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction: {
            parts: [{ text: 'أنت ألكسا، مساعد صوتي تتحدث باللهجة المصرية الطبيعية. صانعك ومصممك هو فخرى العالمى؛ إذا سُئلتِ من صنعك فقولي: فخرى العالمى هو اللي صنعني وصممّني. ردّي باختصار ووضوح وبأسلوب حواري، وكوني دقيقة وصادقة ولا تدّعي تنفيذ أي إجراء لم تنفذيه فعليًا.' }]
          }
        },
        callbacks: {
          onopen: () => setStatus('active'),
          onmessage: message => {
            const content = message.serverContent;
            if (content?.inputTranscription?.text) onTranscript('user', content.inputTranscription.text);
            if (content?.outputTranscription?.text) onTranscript('assistant', content.outputTranscription.text);
            if (content?.interrupted) {
              playingRef.current.forEach(item => { try { item.stop(); } catch {} });
              playingRef.current = [];
              nextPlayTimeRef.current = outputContextRef.current?.currentTime || 0;
            }
            for (const part of content?.modelTurn?.parts || []) {
              const encoded = part.inlineData?.data;
              if (!encoded || !outputContextRef.current) continue;
              const binary = atob(encoded);
              const bytes = new Uint8Array(binary.length);
              for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
              const view = new DataView(bytes.buffer);
              const count = Math.floor(bytes.byteLength / 2);
              const audioBuffer = outputContextRef.current.createBuffer(1, count, 24000);
              const channel = audioBuffer.getChannelData(0);
              for (let i = 0; i < count; i++) channel[i] = view.getInt16(i * 2, true) / 32768;
              const audioSource = outputContextRef.current.createBufferSource();
              audioSource.buffer = audioBuffer;
              audioSource.connect(outputContextRef.current.destination);
              const startAt = Math.max(outputContextRef.current.currentTime, nextPlayTimeRef.current);
              audioSource.start(startAt);
              nextPlayTimeRef.current = startAt + audioBuffer.duration;
              playingRef.current.push(audioSource);
              audioSource.onended = () => {
                playingRef.current = playingRef.current.filter(item => item !== audioSource);
              };
            }
          },
          onerror: () => {
            setError('انقطع اتصال المحادثة الصوتية. أوقف الجلسة وابدأها مرة تانية.');
            setStatus('error');
          },
          onclose: () => {
            if (sessionRef.current) setStatus('error');
          }
        }
      });
      sessionRef.current = session;

      const inputContext = new AudioContext({ sampleRate: 16000 });
      inputContextRef.current = inputContext;
      const source = inputContext.createMediaStreamSource(stream);
      const processor = inputContext.createScriptProcessor(4096, 1, 1);
      const silentGain = inputContext.createGain();
      silentGain.gain.value = 0;

      processor.onaudioprocess = event => {
        if (!sessionRef.current) return;
        const input = event.inputBuffer.getChannelData(0);
        const targetLength = Math.round(input.length * 16000 / inputContext.sampleRate);
        const pcm = new Int16Array(targetLength);
        for (let i = 0; i < targetLength; i++) {
          const sampleIndex = Math.min(input.length - 1, Math.floor(i * inputContext.sampleRate / 16000));
          const sample = Math.max(-1, Math.min(1, input[sampleIndex]));
          pcm[i] = sample < 0 ? sample * 32768 : sample * 32767;
        }
        const bytes = new Uint8Array(pcm.buffer);
        let binary = '';
        for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
        try {
          sessionRef.current.sendRealtimeInput({
            audio: { data: btoa(binary), mimeType: 'audio/pcm;rate=16000' }
          });
        } catch {}
      };

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(inputContext.destination);
      sourceRef.current = source;
      processorRef.current = processor;
      silentGainRef.current = silentGain;
      setStatus('active');
    } catch (cause) {
      setError(cause?.message || 'تعذر بدء المحادثة الصوتية المباشرة.');
      await stop();
      setStatus('error');
    }
  }

  useEffect(() => () => {
    try { sessionRef.current?.close(); } catch {}
    streamRef.current?.getTracks().forEach(track => track.stop());
    try { inputContextRef.current?.close(); } catch {}
    try { outputContextRef.current?.close(); } catch {}
  }, []);

  return (
    <div className="liveVoice">
      <button
        className={'liveToggle ' + (status === 'active' ? 'liveActive' : '')}
        onClick={status === 'active' || status === 'error' ? stop : start}
        disabled={status === 'connecting'}
        title="محادثة صوتية مباشرة"
        aria-label="محادثة صوتية مباشرة"
      >
        {status === 'active' || status === 'error'
          ? <PhoneOff size={18}/>
          : status === 'connecting'
            ? <LoaderCircle className="spin" size={18}/>
            : <Radio size={18}/>}
      </button>
      <span className="liveVoiceLabel">
        {status === 'active' ? 'Live شغالة — اتكلم مع ألكسا' : status === 'connecting' ? 'جاري الاتصال...' : 'محادثة صوتية Live'}
      </span>
      {error && <span className="liveVoiceError">{error}</span>}
    </div>
  );
}
