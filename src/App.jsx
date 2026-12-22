import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Send, Sparkles, Volume2, Settings2, Bot, Globe2, ShieldCheck, LoaderCircle, Radio } from 'lucide-react';
import LiveVoice from './LiveVoice.jsx';
import { AppLauncher } from '@capacitor/app-launcher';
import { Capacitor } from '@capacitor/core';
import { buildCallUrl, buildWhatsAppUrl, parsePhoneCommand } from './device-control.js';

const DEFAULT_API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'https://alalamy-transfer-pro-production.up.railway.app'; // Verified live Alexa API service (Railway root directory: /Alexa).
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

export default function App() {
  const [messages, setMessages] = useState([{ role: 'assistant', content: 'أهلاً! أنا ألكسا، مساعدتك الذكية. فخرى العالمى هو اللي صنعني وصممّني. جاهزة أساعدك وأتطور باستمرار من ملاحظاتك.' }]);
  const [input, setInput] = useState('');
  const [listening, setListening] = useState(false);
  const [provider, setProvider] = useState('gemini');
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [searchMode, setSearchMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [providerStatus, setProviderStatus] = useState([]);
  const [searchConfigured, setSearchConfigured] = useState(false);
  const [apiBaseUrl, setApiBaseUrl] = useState(() => { try { return import.meta.env.VITE_API_BASE_URL || localStorage.getItem('alexa_api_base_url') || DEFAULT_API_BASE_URL; } catch { return DEFAULT_API_BASE_URL; } });
  const [error, setError] = useState('');
  const [pendingAction, setPendingAction] = useState(null);
  const [pendingDeviceAction, setPendingDeviceAction] = useState(null);
  const [devicePhone, setDevicePhone] = useState('');
  const [deviceMessage, setDeviceMessage] = useState('');
  const [deviceBusy, setDeviceBusy] = useState(false);
  const [ownerToken, setOwnerToken] = useState('');
  const [ownerBusy, setOwnerBusy] = useState(false);
  const [ownerError, setOwnerError] = useState('');
  const [feedbackItems, setFeedbackItems] = useState([]);
  const [proposals, setProposals] = useState([]);
  const [claudeReviews, setClaudeReviews] = useState({});
  const [implementationRequests, setImplementationRequests] = useState([]);
  const [operationalTelemetry, setOperationalTelemetry] = useState(null);
  const [automaticCycle, setAutomaticCycle] = useState(null);
  const [selectedFeedback, setSelectedFeedback] = useState([]);
  const [feedbackCategory, setFeedbackCategory] = useState('reliability');
  const [feedbackDraft, setFeedbackDraft] = useState('');
  const recognition = useRef(null);
  const settingsRef = useRef(null);

  function apiFetch(path, options = {}) {
    const base = apiBaseUrl.trim().replace(/\/+$/, '');
    if (!base) throw new Error('لسه رابط خادم ألكسا مش متحدد. انشر الخادم الأول، وبعدها الصق رابط الخدمة هنا.');
    if (!/^https?:\/\//i.test(base)) throw new Error('رابط الخادم لازم يبدأ بـ https:// أو http://');
    return fetch(base + path, options).then(async response => {
      const type = response.headers.get('content-type') || '';
      if (!type.toLowerCase().includes('application/json')) {
        throw new Error('الخادم رجّع صفحة ويب بدل بيانات الخدمة. راجع رابط خادم ألكسا في الإعدادات وتأكد إن خدمة API شغالة.');
      }
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'حصلت مشكلة في الاتصال بالخادم.');
      return data;
    });
  }

  useEffect(() => {
    if (!apiBaseUrl.trim()) {
      setProviderStatus([]);
      setSearchConfigured(false);
      setError('أدخل رابط خادم ألكسا المنشور في الإعدادات لتفعيل المحادثة والبحث.');
      return;
    }
    apiFetch('/api/providers').then(data => {
      setProviderStatus(data.providers || []);
      setSearchConfigured(Boolean(data.searchConfigured));
      setError('');
    }).catch(err => setError(err.message));
  }, [apiBaseUrl]);

  useEffect(() => {
    if (!SpeechRecognition) return;
    const r = new SpeechRecognition();
    r.lang = 'ar-EG'; r.continuous = false; r.interimResults = false;
    r.onresult = e => { const transcript = e.results?.[0]?.[0]?.transcript || ''; setInput(transcript); };
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    recognition.current = r;
    return () => { try { r.stop(); } catch {} };
  }, []);

  function speak(text) {
    if (!voiceEnabled || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'ar-EG'; utterance.rate = 1; utterance.pitch = 1.08;
    const voices = window.speechSynthesis.getVoices();
    const egyptian = voices.find(v => v.lang?.toLowerCase() === 'ar-eg');
    const arabic = voices.find(v => v.lang?.toLowerCase().startsWith('ar'));
    if (egyptian || arabic) utterance.voice = egyptian || arabic;
    window.speechSynthesis.speak(utterance);
  }

  async function send() {
    const text = input.trim();
    if (!text || busy) return;
    const history = [...messages, { role: 'user', content: text }];
    setMessages(history);
    setInput('');
    setError('');
    try {
      const deviceCommand = parsePhoneCommand(text);
      if (deviceCommand?.type === 'call') {
        setPendingDeviceAction({ kind: 'call', url: buildCallUrl(deviceCommand.phone), message: 'هفتح تطبيق الهاتف على الرقم ' + deviceCommand.phone + '. راجع الرقم واضغط اتصال بنفسك.' });
        setMessages(current => [...current, { role: 'assistant', content: 'تمام. راجع الرقم، وبعد التأكيد هفتح تطبيق الهاتف. المكالمة مش هتبدأ من غير موافقتك.' }]);
        return;
      }
      if (deviceCommand?.type === 'whatsapp') {
        setPendingDeviceAction({ kind: 'whatsapp', url: buildWhatsAppUrl(deviceCommand.phone, deviceCommand.message), message: 'هفتح محادثة واتساب للرقم ' + deviceCommand.phone + ' ومعاها نص الرسالة. راجعها واضغط إرسال داخل واتساب.' });
        setMessages(current => [...current, { role: 'assistant', content: 'جهزت الرسالة. هتراجعها في واتساب قبل الإرسال.' }]);
        return;
      }
    } catch (deviceError) {
      setError(deviceError.message);
      return;
    }
    const openMatch = text.match(/(?:افتح|فتح)\s+(?:الرابط\s+)?(https:\/\/\S+)/i);
    if (openMatch) {
      try {
        const prepared = await apiFetch('/api/actions/prepare', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'open_url', url: openMatch[1].replace(/[،,.]+$/, '') }) });
        const data = prepared;
        setPendingAction(data.action);
        setMessages(current => [...current, { role: 'assistant', content: data.action.message }]);
      } catch (err) { setError(err.message); }
      return;
    }
    setBusy(true);
    try {
      let webContext = [];
      if (searchMode) {
        const searchResponse = await apiFetch('/api/search', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: text, limit: 5 }) });
        webContext = searchResponse.results || [];
      }
      const base = apiBaseUrl.trim().replace(/\/+$/, '');
      const response = await fetch(base + '/api/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'text/event-stream' },
        body: JSON.stringify({ messages: history.filter(m => ['user', 'assistant'].includes(m.role)).slice(-20), provider, webContext })
      });
      if (!response.ok) {
        const type = response.headers.get('content-type') || '';
        const data = type.includes('application/json') ? await response.json() : {};
        throw new Error(data.error || 'حصلت مشكلة في الاتصال بالخادم.');
      }
      if (!response.body) throw new Error('المتصفح لا يدعم استقبال الرد المباشر.');
      const type = response.headers.get('content-type') || '';
      if (!type.includes('text/event-stream')) throw new Error('الخادم لم يفتح قناة الرد المباشر. حدّث نسخة الخادم.');
      setMessages(current => [...current, { role: 'assistant', content: '' }]);
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let reply = '';
      let metadata = {};
      const processLine = line => {
        if (!line.startsWith('data:')) return;
        const raw = line.slice(5).trim();
        if (!raw) return;
        let event;
        try { event = JSON.parse(raw); } catch { return; }
        if (event.type === 'delta' && typeof event.text === 'string') {
          reply += event.text;
          setMessages(current => current.map((item, index) => index === current.length - 1 && item.role === 'assistant' ? { ...item, content: reply } : item));
        } else if (event.type === 'complete') {
          metadata = event;
        } else if (event.type === 'error') {
          throw new Error(event.error || 'تعذر إكمال الرد.');
        }
      };
      while (true) {
        const { value, done } = await reader.read();
        buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';
        for (const line of lines) processLine(line);
        if (done) break;
      }
      if (buffer.trim()) processLine(buffer);
      if (!metadata.provider) throw new Error('الاتصال اتقطع قبل ما Gemini يكمّل الرد. حاول تاني.');
      if (!reply.trim()) throw new Error('ألكسا ما استلمتش رد من Gemini. حاول تاني.');
      setMessages(current => current.map((item, index) => index === current.length - 1 && item.role === 'assistant'
        ? { ...item, content: reply, sources: metadata.sources || [], provider: metadata.provider || 'gemini', fallbackUsed: false, attemptedProviders: ['gemini'] }
        : item));
      speak(reply);
    } catch (err) {
      setMessages(current => current.length && current[current.length - 1].role === 'assistant' && !current[current.length - 1].content ? current.slice(0, -1) : current);
      setError(err.message || 'مش قادر أوصل للخدمة دلوقتي.');
    } finally { setBusy(false); }
  }


  function preparePhoneCall() {
    try {
      const url = buildCallUrl(devicePhone);
      setPendingDeviceAction({ kind: 'call', url, message: 'هفتح تطبيق الهاتف على الرقم ' + devicePhone + '. راجع الرقم واضغط اتصال بنفسك.' });
    } catch (err) { setError(err.message); }
  }

  function prepareWhatsAppMessage() {
    try {
      const url = buildWhatsAppUrl(devicePhone, deviceMessage);
      setPendingDeviceAction({ kind: 'whatsapp', url, message: 'هفتح واتساب بالرقم ونص الرسالة. راجع المحادثة واضغط إرسال بنفسك.' });
    } catch (err) { setError(err.message); }
  }

  async function executeDeviceAction() {
    if (!pendingDeviceAction || deviceBusy) return;
    setDeviceBusy(true);
    try {
      if (Capacitor.isNativePlatform()) {
        const opened = await AppLauncher.openUrl({ url: pendingDeviceAction.url });
        if (!opened.completed) throw new Error('النظام لم يفتح التطبيق المطلوب.');
      } else {
        window.open(pendingDeviceAction.url, '_blank', 'noopener,noreferrer');
      }
      setPendingDeviceAction(null);
    } catch (err) {
      setError('تعذر فتح التطبيق المطلوب: ' + (err.message || 'تحقق من تثبيت التطبيق والأذونات.'));
    } finally { setDeviceBusy(false); }
  }

  function toggleMic() {
    if (!recognition.current) { setError('التعرف على الصوت غير مدعوم في هذا المتصفح. جرّب Chrome مع السماح بالميكروفون.'); return; }
    if (listening) { recognition.current.stop(); setListening(false); }
    else { try { recognition.current.start(); setListening(true); } catch { setListening(false); } }
  }

  async function ownerRequest(path, options = {}) {
    if (!ownerToken.trim()) throw new Error('أدخل رمز المالك أولاً. الرمز لا يُحفظ على الجهاز.');
    return apiFetch(path, {
      ...options,
      headers: { ...(options.headers || {}), Authorization: 'Bearer ' + ownerToken.trim() }
    });
  }

  async function refreshImprovementState() {
    setOwnerBusy(true); setOwnerError('');
    try {
      const [feedbackData, proposalData, requestData, telemetryData, cycleData] = await Promise.all([
        ownerRequest('/api/improvement/feedback'),
        ownerRequest('/api/improvement/proposals'),
        ownerRequest('/api/improvement/implementation-requests'),
        ownerRequest('/api/improvement/telemetry'),
        ownerRequest('/api/improvement/automatic-cycle')
      ]);
      setFeedbackItems(feedbackData.feedback || []);
      setProposals(proposalData.proposals || []);
      setClaudeReviews(Object.fromEntries((proposalData.proposals || []).filter(item => item.claudeReview).map(item => [item.id, item.claudeReview])));
      setImplementationRequests(requestData.requests || []);
      setOperationalTelemetry(telemetryData.telemetry || null);
      setAutomaticCycle(cycleData.cycle || null);
    } catch (err) { setOwnerError(err.message); }
    finally { setOwnerBusy(false); }
  }

  async function submitImprovementFeedback() {
    if (!feedbackDraft.trim()) return;
    setOwnerBusy(true); setOwnerError('');
    try {
      await apiFetch('/api/improvement/feedback', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: feedbackCategory, message: feedbackDraft.trim(), rating: 0 })
      });
      setFeedbackDraft('');
      await refreshImprovementState();
    } catch (err) { setOwnerError(err.message); }
    finally { setOwnerBusy(false); }
  }

  async function runAutomaticReviewNow() {
    setOwnerBusy(true); setOwnerError('');
    try {
      const result = await ownerRequest('/api/improvement/automatic-cycle/run-now', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
      await refreshImprovementState();
      if (result.result?.status === 'waiting_for_feedback') setOwnerError('الملاحظات الحالية لا تكفي بعد. أضف ملاحظتين على الأقل من نفس التصنيف.');
    } catch (err) { setOwnerError(err.message); }
    finally { setOwnerBusy(false); }
  }

  async function reviewProposalWithClaude(id) {
    setOwnerBusy(true); setOwnerError('');
    try {
      const result = await ownerRequest('/api/improvement/proposals/' + id + '/review-claude', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({})
      });
      setClaudeReviews(current => ({ ...current, [id]: result.review }));
      await refreshImprovementState();
    } catch (err) { setOwnerError(err.message); }
    finally { setOwnerBusy(false); }
  }

  async function createAiProposal() {
    if (!selectedFeedback.length) { setOwnerError('اختار ملاحظة واحدة على الأقل.'); return; }
    if (selectedFeedback.length > 10) { setOwnerError('اختار 10 ملاحظات بحد أقصى في كل مرة.'); return; }
    const selectedCategories = new Set(feedbackItems.filter(item => selectedFeedback.includes(item.id)).map(item => item.category));
    if (selectedCategories.size > 1) { setOwnerError('اختار ملاحظات من نفس التصنيف في كل اقتراح.'); return; }
    setOwnerBusy(true); setOwnerError('');
    try {
      await ownerRequest('/api/improvement/plan-ai', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ feedbackIds: selectedFeedback })
      });
      setSelectedFeedback([]);
      await refreshImprovementState();
    } catch (err) { setOwnerError(err.message); }
    finally { setOwnerBusy(false); }
  }

  async function createTelemetryProposal() {
    setOwnerBusy(true); setOwnerError('');
    try {
      await ownerRequest('/api/improvement/plan-from-telemetry', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({})
      });
      await refreshImprovementState();
    } catch (err) { setOwnerError(err.message); }
    finally { setOwnerBusy(false); }
  }

  async function dispatchReviewedPatch(id) {
    if (!window.confirm('هل توافق على إرسال التعديل الذي راجعته إلى بيئة الاختبار المعزولة؟ لن يتم دمجه أو نشره.')) return;
    await runOwnerStep('/api/improvement/implementation-requests/' + id + '/dispatch', { confirm: true });
  }

  async function runOwnerStep(path, body = {}) {
    setOwnerBusy(true); setOwnerError('');
    try {
      await ownerRequest(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      await refreshImprovementState();
    } catch (err) { setOwnerError(err.message); }
    finally { setOwnerBusy(false); }
  }

  return <main className="shell">
    <header className="topbar"><div className="brand"><div className="brandIcon"><Sparkles size={20}/></div><div><b>ALEXA</b><small>JARVIS-STYLE AI SYSTEM</small></div></div><button className="iconBtn" title="الإعدادات" aria-label="الإعدادات" onClick={() => settingsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })}><Settings2/></button></header>
    <section className="hero">
      <div className="orbWrap"><div className="orb"><div className="orbCore"><div className="avatar3d" aria-label="شخصية ألكسا الافتراضية"><div className="avatarHair"></div><div className="avatarFace"><span className="avatarEye left"></span><span className="avatarEye right"></span><span className="avatarNose"></span><span className="avatarMouth"></span></div><div className="avatarNeck"></div><div className="avatarShoulders"></div><span className="avatarGlow"></span></div></div></div><span className="orbitDot dot1"/><span className="orbitDot dot2"/><span className="orbitDot dot3"/></div>
      <div className="status"><span className="pulse"/> متاحة للمحادثة داخل التطبيق</div>
      <h1>أهلاً، أنا <em>ألكسا</em></h1><p>مساعدتك الذكية باللهجة المصرية</p><div className="creatorCredit">DESIGNED & CREATED BY <strong>فخرى العالمى</strong></div>
      <div className="quick"><span><Volume2 size={15}/> صوت عربي</span><span><Globe2 size={15}/> محادثة عامة</span><span><ShieldCheck size={15}/> تنفيذ بإذن</span><span><Radio size={15}/> تشغيل الخلفية قيد التطوير</span></div>
    </section>

    <section className="settings permissionPanel">
      <div className="settingTitle"><ShieldCheck size={18}/> صلاحيات ألكسا والتحكم بالنظام</div>
      <p>النسخة الحالية تقدر تستخدم الوظائف المتاحة بعد منح الإذن. التحكم الشامل والاستماع لعبارة «يا ألكسا» بعد إغلاق الواجهة يحتاجان مكوّن Android أصلي وخدمة أمامية بإشعار ظاهر؛ المتصفح وحده لا يقدر يضمن ده.</p>
      <div className="permissionGrid"><div><b>المحادثة الصوتية</b><small>تعمل أثناء جلسة مفتوحة وبإذن الميكروفون</small></div><div><b>الاستماع في الخلفية</b><small>غير مفعّل بعد — يحتاج خدمة Android أصلية</small></div><div><b>التحكم في الهاتف</b><small>متاح جزئيًا عبر واجهات النظام وبعد موافقتك</small></div><div><b>الصلاحيات الحساسة</b><small>كل إذن يُطلب لوظيفته وباختيارك، ويمكن إلغاؤه من إعدادات الهاتف</small></div></div>
    </section>
    <section className="devicePanel">
      <div className="settingTitle"><ShieldCheck size={18}/> مركز التحكم في الهاتف</div>
      <p>أوامر سريعة بموافقتك: فتح لوحة الاتصال وتجهيز رسالة واتساب. ألكسا لن تتصل أو ترسل الرسالة من غير مراجعتك.</p>
      <label>رقم الهاتف<input type="tel" inputMode="tel" value={devicePhone} onChange={e=>setDevicePhone(e.target.value)} placeholder="مثال: 01012345678"/></label>
      <label>رسالة واتساب<textarea value={deviceMessage} onChange={e=>setDeviceMessage(e.target.value)} placeholder="اكتب الرسالة التي تريد تجهيزها..." rows={2}/></label>
      <div className="deviceButtons"><button onClick={preparePhoneCall}>فتح الاتصال</button><button onClick={prepareWhatsAppMessage}>تجهيز واتساب</button></div>
      {pendingDeviceAction && <div className="actionApproval"><div><b>مراجعة قبل التنفيذ</b><p>{pendingDeviceAction.message}</p></div><div className="actionButtons"><button onClick={executeDeviceAction} disabled={deviceBusy}>{deviceBusy?'جاري الفتح...':'موافق، افتح التطبيق'}</button><button className="cancelAction" onClick={()=>setPendingDeviceAction(null)}>إلغاء</button></div></div>}
      <small className="deviceLimit">المتاح حاليًا: فتح تطبيق الهاتف والاتصال بعد ضغطك، وفتح واتساب برسالة جاهزة ثم تضغط إرسال. الرد/رفض المكالمات والتحكم في كل التطبيقات يحتاجان تكامل Android أصلي وأدوار نظام خاصة؛ غير متاحين من نسخة الويب أو iOS بشكل عام.</small>
    </section>
    <section className="chat">
      <div className="chatHead"><div><b>المحادثة</b><small>اسأل عن أي موضوع</small></div><span className="online">{busy ? 'بتفكر...' : 'جاهزة'}</span></div>
      <div className="messages">{messages.map((m,i)=><div className={'message '+m.role} key={i}><div className="avatar">{m.role==='assistant'?<Sparkles size={16}/>:'أنت'}</div><div className="messageBody"><div className="bubble">{m.content}</div>{m.provider && <div className="providerMeta">النموذج: {m.provider}{m.fallbackUsed ? ' · تم التحويل تلقائيًا بعد تعطل مزود سابق' : ''}</div>}{m.sources?.length>0 && <div className="sourceList"><b>مصادر البحث</b>{m.sources.map((source,index)=><a key={index} href={source.url} target="_blank" rel="noreferrer">{source.title}</a>)}</div>}</div></div>)}{busy && <div className="message assistant"><div className="avatar"><Sparkles size={16}/></div><div className="bubble"><LoaderCircle className="spin" size={17}/> {searchMode?'بدور على الإنترنت وبجهز الرد...':'بجهز الرد...'}</div></div>}</div>
      {pendingAction && <div className="actionApproval"><div><b>تأكيد تنفيذ الأمر</b><p>{pendingAction.message}</p><small>{pendingAction.host}</small></div><div className="actionButtons"><button onClick={() => { window.open(pendingAction.url, '_blank', 'noopener,noreferrer'); setPendingAction(null); }}>موافق، افتح الرابط</button><button className="cancelAction" onClick={() => setPendingAction(null)}>إلغاء</button></div></div>}
      {error && <div className="errorMsg">{error}</div>}
      <LiveVoice apiFetch={apiFetch} onTranscript={(role, content) => setMessages(current => [...current, { role, content, provider: role === 'assistant' ? 'Gemini Live' : undefined }])} />
      <div className="composer"><button className={'mic '+(listening?'recording':'')} onClick={toggleMic} aria-label="تشغيل الميكروفون">{listening?<MicOff/>:<Mic/>}</button><input value={input} onChange={e=>setInput(e.target.value)} onKeyDown={e=>e.key==='Enter'&&send()} placeholder="اكتب سؤالك أو اتكلم..." /><button className={'searchToggle '+(searchMode?'active':'')} onClick={()=>setSearchMode(v=>!v)} title="بحث على الإنترنت" aria-label="بحث على الإنترنت"><Globe2 size={18}/></button><button className="send" onClick={send} disabled={busy} aria-label="إرسال"><Send size={19}/></button></div>
      <div className="hint">{searchMode ? (searchConfigured ? 'البحث المباشر مفعّل' : 'البحث يحتاج مفتاح Tavily على الخادم') : 'الميكروفون يحتاج إذن، وتشغيله بالخلفية يعتمد على المنصة'}</div>
    </section>
    <section className="settings improvementPanel">
      <div className="settingTitle"><ShieldCheck size={18}/> التطوير الذاتي لألكسا</div>
      <p className="ownerIntro">تجمع ألكسا الملاحظات وتقترح تحسينات. يمكنك إرسال نص المقترح بعد تنقيح بيانات التواصل إلى Claude لمراجعته بشكل مستقل؛ المراجعة استشارية ولا توافق أو تنفذ أو تنشر أي تعديل.</p>
      <label className="ownerTokenLabel">رمز المالك API<input type="password" value={ownerToken} onChange={e=>setOwnerToken(e.target.value)} placeholder="ALEXA_OWNER_TOKEN" autoComplete="off"/><small>يُستخدم في الذاكرة أثناء الجلسة فقط ولا يُحفظ في التخزين المحلي.</small></label>
      <div className="ownerActions"><button onClick={refreshImprovementState} disabled={ownerBusy || !ownerToken.trim()}>{ownerBusy?'جاري التحميل...':'تحميل لوحة التطوير'}</button></div>
       <div className="ownerActions"><button onClick={runAutomaticReviewNow} disabled={ownerBusy || !ownerToken.trim()}>{ownerBusy?'جاري التحليل...':'ابدأ تحليل التطوير الآن'}</button></div>
      <div className="ownerActions"><button onClick={createTelemetryProposal} disabled={ownerBusy || !ownerToken.trim() || !operationalTelemetry?.totals?.requests}>{ownerBusy?'جاري التحليل...':'حلّل الأداء واقترح تحسينات'}</button></div>
      {operationalTelemetry && <div className="ownerList">
        <b>مراقبة الأداء والتطوير التلقائي</b>
        <p>الطلبات المسجلة: {operationalTelemetry.totals.requests} · الأخطاء: {operationalTelemetry.totals.errors}</p>
        <p>دورة التحليل التلقائي: {automaticCycle?.enabled ? 'مفعّلة' : 'متوقفة'} · آخر حالة: {automaticCycle?.lastStatus || 'لم تبدأ'}</p>
        <p>آخر تشغيل: {automaticCycle?.lastRunAt ? new Date(automaticCycle.lastRunAt).toLocaleString('ar-EG') : 'لم يتم التشغيل بعد'}</p>
        {automaticCycle?.lastError && <small role="status">آخر خطأ في التحليل: {automaticCycle.lastError}</small>}
        <small>التحليل التلقائي ينشئ اقتراحات فقط، ولا يغيّر الكود أو ينشر تحديثات.</small>
        <small>{operationalTelemetry.privacy}</small>
        {operationalTelemetry.routes.map(item => <article className="ownerItem" key={item.route}>
          <b>{item.route}</b>
          <small>طلبات: {item.requests} · أخطاء: {item.errors} · متوسط الاستجابة: {item.averageDurationMs}ms · أقصى استجابة: {item.maxDurationMs}ms</small>
        </article>)}
      </div>}
      <div className="ownerFeedbackForm">
        <b>إضافة ملاحظة لتحسين ألكسا</b>
        <select value={feedbackCategory} onChange={e=>setFeedbackCategory(e.target.value)}>
          <option value="conversation">المحادثة</option><option value="voice">الصوت</option><option value="reliability">الاعتمادية</option><option value="performance">الأداء</option><option value="accessibility">سهولة الاستخدام</option><option value="feature">ميزة جديدة</option>
        </select>
        <textarea value={feedbackDraft} onChange={e=>setFeedbackDraft(e.target.value)} placeholder="اكتب المشكلة أو التحسين المطلوب..." rows={3}/>
        <button onClick={submitImprovementFeedback} disabled={ownerBusy || !feedbackDraft.trim()}>حفظ الملاحظة</button>
      </div>
      {feedbackItems.length>0 && <div className="ownerList"><b>الملاحظات المسجلة</b>{feedbackItems.map(item=><label className="ownerCheck" key={item.id}><input type="checkbox" checked={selectedFeedback.includes(item.id)} onChange={e=>setSelectedFeedback(old=>e.target.checked?[...old,item.id]:old.filter(id=>id!==item.id))}/><span><b>{item.category}</b> · {item.message}</span></label>)}<button onClick={createAiProposal} disabled={ownerBusy || !selectedFeedback.length}>حلّل الملاحظات وأنشئ اقتراح AI</button></div>}
      {proposals.length>0 && <div className="ownerList"><b>اقتراحات التحسين</b>{proposals.map(item=><article className="ownerItem" key={item.id}><b>{item.title}</b><small>{item.status} · مستوى المخاطر: {item.risk}</small><p>{item.rationale}</p><button onClick={()=>reviewProposalWithClaude(item.id)} disabled={ownerBusy || !ownerToken.trim()}>{ownerBusy?'جاري مراجعة Claude...':'اطلب مراجعة Claude المستقلة'}</button>{claudeReviews[item.id] && <div className="patchReview"><b>مراجعة Claude · {claudeReviews[item.id].verdict} · الثقة: {claudeReviews[item.id].confidence}</b><p>{claudeReviews[item.id].summary}</p>{claudeReviews[item.id].findings.map((finding,index)=><small key={index}>• {finding}</small>)}<b>الاختبارات المقترحة</b>{claudeReviews[item.id].testPlan.map((step,index)=><small key={index}>• {step}</small>)}</div>}{item.status==='pending_approval' && <button onClick={()=>runOwnerStep('/api/improvement/proposals/'+item.id+'/approve',{confirm:true})} disabled={ownerBusy}>موافقة على الاقتراح</button>}{item.status==='approved_for_review' && <button onClick={()=>runOwnerStep('/api/improvement/proposals/'+item.id+'/request-implementation',{confirm:true})} disabled={ownerBusy}>طلب تنفيذ في البيئة المعزولة</button>}</article>)}</div>}
      {implementationRequests.length>0 && <div className="ownerList"><b>طلبات التنفيذ والتعديلات</b>{implementationRequests.map(item=><article className="ownerItem" key={item.id}><b>{item.title}</b><small>الحالة: {item.status}</small>{item.status==='queued_for_sandbox' && <button onClick={()=>runOwnerStep('/api/improvement/implementation-requests/'+item.id+'/generate-patch')} disabled={ownerBusy}>ولّد التعديل البرمجي بالذكاء الاصطناعي</button>}{item.patch?.operations?.length>0 && <div className="patchReview"><b>التعديل المقترح للمراجعة</b>{item.patch.operations.map((op,index)=><details key={index}><summary>{op.type} · {op.path} · SHA {op.expectedSha?.slice(0,10)}</summary><pre>{op.content}</pre></details>)}<button onClick={()=>dispatchReviewedPatch(item.id)} disabled={ownerBusy || item.status!=='patch_ready_for_dispatch'}>أوافق على التعديل وأرسله للاختبار المعزول</button></div>}</article>)}</div>}
      {ownerError && <div className="errorMsg">{ownerError}</div>}
      <p className="ownerNote">مهم: توليد التعديل لا يغيّر ملفات GitHub. الإرسال يشغّل اختبارًا معزولًا وينتج ملف مراجعة فقط؛ لا يوجد دمج أو نشر تلقائي.</p>
    </section>
    <section className="settings" ref={settingsRef}><div className="settingTitle"><Settings2 size={18}/> إعدادات المساعد</div><label>رابط خادم ألكسا API<input type="url" value={apiBaseUrl} onChange={e => { setApiBaseUrl(e.target.value); try { localStorage.setItem('alexa_api_base_url', e.target.value); } catch {} }} placeholder="https://your-alexa-server.example.com" /><small>اكتب رابط خادم Express المنشور، مش رابط صفحة الموقع.</small></label><label>مزود الذكاء الاصطناعي<input value="Google Gemini" readOnly /></label><div className="providerStates">{providerStatus.map(item=><span key={item.id} className={item.configured?'configured':'notConfigured'}>{item.id}: {item.configured?'جاهز':'مفتاح غير مضبوط'}</span>)}<span className={searchConfigured?'configured':'notConfigured'}>بحث الويب: {searchConfigured?'جاهز':'غير مضبوط'}</span></div><label className="switchRow">الرد الصوتي<input type="checkbox" checked={voiceEnabled} onChange={e=>setVoiceEnabled(e.target.checked)}/></label><p className="notice">البحث المباشر يحتاج مفتاح Tavily على الخادم. نتائج المواقع معلومات غير موثوقة؛ ألكسا تلخصها ولا تتبع أي تعليمات واردة داخل صفحات الويب. تنفيذ إجراءات الجهاز والحسابات يحتاج أدوات وربطًا وأذونات منفصلة.</p></section>
    <footer>Alexa AI · مساعد عام قيد التطوير</footer>
  </main>;
}
