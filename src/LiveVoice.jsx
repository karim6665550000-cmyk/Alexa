import { useEffect, useRef, useState } from 'react';
import { GoogleGenAI } from '@google/genai';
import { LoaderCircle, PhoneOff, Radio } from 'lucide-react';

function microphoneErrorMessage(error) {
  switch (error?.name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'تم رفض إذن الميكروفون. افتح إعدادات أذونات ألكسا واسمح باستخدام الميكروفون، ثم جرّب مرة أخرى.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'لم يتم العثور على ميكروفون متاح على الجهاز.';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'الميكروفون مستخدم بواسطة تطبيق آخر أو تعذّر تشغيله. أغلق التطبيقات التي تستخدمه وحاول مجددًا.';
    case 'SecurityError':
      return 'المتصفح منع الوصول للميكروفون. استخدم اتصال HTTPS أو افتح التطبيق المثبّت وراجع أذوناته.';
    case 'AbortError':
      return 'تم إيقاف تشغيل الميكروفون قبل بدء المحادثة. حاول مرة أخرى.';
    default:
      return error?.message || 'تعذر الوصول إلى الميكروفون. راجع أذونات التطبيق وحاول مرة أخرى.';
  }
}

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
      // Create and resume audio contexts directly from the user's tap. Creating them
      // only after network requests can leave them suspended by mobile autoplay policy.
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) throw new Error('هذا الجهاز لا يدعم تشغيل الصوت المباشر. حدّث التطبيق أو استخدم Chrome حديثًا.');
      const outputContext = new AudioContextClass({ sampleRate: 24000 });
      const inputContext = new AudioContextClass({ sampleRate: 16000 });
      outputContextRef.current = outputContext;
      inputContextRef.current = inputContext;
      await Promise.all([outputContext.resume(), inputContext.resume()]);

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('المتصفح لا يتيح الميكروفون. افتح ألكسا من تطبيق مثبت أو Chrome عبر اتصال آمن HTTPS.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      streamRef.current = stream;

      const tokenData = await apiFetch('/api/live-token', { method: 'POST' });
      if (!tokenData?.token || !tokenData?.model) {
        throw new Error('الخادم لم يرجع بيانات جلسة Gemini Live كاملة. راجع إعدادات Gemini على الخادم.');
      }
      const ai = new GoogleGenAI({
        apiKey: tokenData.token,
        httpOptions: { apiVersion: 'v1alpha' }
      });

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
            try {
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
                const context = outputContextRef.current;
                if (!encoded || !context || context.state === 'closed') continue;
                const binary = atob(encoded);
                const bytes = new Uint8Array(binary.length);
                for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
                if (bytes.byteLength < 2) continue;
                const view = new DataView(bytes.buffer);
                const count = Math.floor(bytes.byteLength / 2);
                const audioBuffer = context.createBuffer(1, count, 24000);
                const channel = audioBuffer.getChannelData(0);
                for (let i = 0; i < count; i++) channel[i] = view.getInt16(i * 2, true) / 32768;
                const audioSource = context.createBufferSource();
                audioSource.buffer = audioBuffer;
                audioSource.connect(context.destination);
                const startAt = Math.max(context.currentTime, nextPlayTimeRef.current);
                audioSource.start(startAt);
                nextPlayTimeRef.current = startAt + audioBuffer.duration;
                playingRef.current.push(audioSource);
                audioSource.onended = () => {
                  playingRef.current = playingRef.current.filter(item => item !== audioSource);
                };
              }
            } catch (messageError) {
              setError('وصل رد صوتي لكن تعذر تشغيله: ' + (messageError?.message || 'صيغة صوت غير متوقعة.'));
              setStatus('error');
            }
          },
          onerror: event => {
            const detail = event?.message || event?.error?.message;
            setError(detail ? 'خطأ في اتصال Gemini Live: ' + detail : 'انقطع اتصال Gemini Live. افحص اتصال الإنترنت ومفتاح Gemini ثم أعد المحاولة.');
            setStatus('error');
          },
          onclose: event => {
            if (sessionRef.current) {
              const detail = event?.reason || event?.message;
              setError(detail ? 'أُغلقت جلسة Gemini Live: ' + detail : 'أُغلقت جلسة Gemini Live. ابدأ محادثة جديدة.');
              setStatus('error');
            }
          }
        }
      });
      sessionRef.current = session;

      const source = inputContext.createMediaStreamSource(stream);
      const processor = inputContext.createScriptProcessor(4096, 1, 1);
      const silentGain = inputContext.createGain();
      silentGain.gain.value = 0;

      processor.onaudioprocess = event => {
        const activeSession = sessionRef.current;
        if (!activeSession) return;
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
          activeSession.sendRealtimeInput({
            audio: { data: btoa(binary), mimeType: 'audio/pcm;rate=16000' }
          });
        } catch (sendError) {
          setError('تعذر إرسال صوت الميكروفون إلى Gemini: ' + (sendError?.message || 'انقطع الاتصال.'));
          setStatus('error');
        }
      };

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(inputContext.destination);
      sourceRef.current = source;
      processorRef.current = processor;
      silentGainRef.current = silentGain;
      setStatus('active');
    } catch (cause) {
      setError(cause?.name ? microphoneErrorMessage(cause) : (cause?.message || 'تعذر بدء المحادثة الصوتية المباشرة.'));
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
