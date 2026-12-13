import { useEffect, useRef, useState } from 'react';
import { Bot, CheckCircle2, ShieldAlert, User, XCircle } from 'lucide-react';
import { askChatbot, executeChatbotAction, getBranches } from '../services/pharmacyApi';
import { canManageAdmin, getUser } from '../services/authStore';
import { usePreferences } from '../services/preferences';
import { PageHeader } from '../components/ui';
import AiMascotInput, { AiMascotHeader } from '../components/AiMascotInput';

const QUICK_PROMPTS_EN = [
  'What is low stock?',
  'Show expiring batches',
  'Pending recommendations',
  'Data quality summary',
];

const QUICK_PROMPTS_AR = [
  'ما هي الأدوية الناقصة؟',
  'اعرض التشغيلات القريبة من الانتهاء',
  'ما هي التوصيات المعلقة؟',
  'ملخص جودة البيانات',
];

function FormattedMessage({ text }) {
  const lines = String(text || '').split('\n');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={idx} style={{ height: '4px' }} />;
        if (trimmed.startsWith('•') || trimmed.startsWith('- ')) {
          const content = trimmed.replace(/^[•-]\s*/, '');
          return (
            <div key={idx} style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', paddingInlineStart: '4px' }}>
              <span style={{ color: '#a78bfa', fontWeight: 800 }}>•</span>
              <span>{content}</span>
            </div>
          );
        }
        if (trimmed.endsWith(':')) {
          return (
            <div key={idx} style={{ fontWeight: 700, color: '#c4b5fd', marginTop: idx > 0 ? '4px' : 0 }}>
              {trimmed}
            </div>
          );
        }
        return <div key={idx}>{trimmed}</div>;
      })}
    </div>
  );
}

export default function Chatbot() {
  const { lang, t } = usePreferences();
  const user = getUser();
  const isAdminScoped = canManageAdmin(user);
  const bottomRef = useRef(null);

  const historyStorageKey = `pharmacy_chatbot_history_${user?.userId || 'guest'}`;
  const [branches, setBranches] = useState([]);
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [messages, setMessages] = useState(() => {
    try {
      const saved = sessionStorage.getItem(historyStorageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return [
      {
        id: 1,
        sender: 'bot',
        isGreeting: true,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        text: '',
      },
    ];
  });
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    try {
      sessionStorage.setItem(historyStorageKey, JSON.stringify(messages.slice(-20)));
    } catch {
      // ignore storage errors
    }
  }, [messages, historyStorageKey]);

  useEffect(() => {
    if (!isAdminScoped) return;
    getBranches()
      .then((res) => {
        setBranches(res.items || []);
      })
      .catch(() => {});
  }, [isAdminScoped]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const sendQuestion = async (text) => {
    const question = text.trim();
    if (!question || sending) return;

    const history = messages
      .filter((m) => !m.isGreeting && !m.isError && typeof m.text === 'string' && m.text.trim())
      .slice(-10)
      .map((m) => ({ sender: m.sender, text: m.text }));

    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setMessages((prev) => [...prev, { id: Date.now(), sender: 'user', text: question, time: nowTime }]);
    setInput('');
    setSending(true);

    try {
      const res = await askChatbot(question, isAdminScoped ? selectedBranchId : null, history);
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          sender: 'bot',
          text: res.reply,
          actionCard: res.action_card || null,
          actionStatus: res.action_card ? 'pending' : null,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          sender: 'bot',
          text: `${lang === 'ar' ? 'خطأ' : 'Error'}: ${err.message}`,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleActionDecision = async (messageId, actionCard, decision) => {
    if (!actionCard) return;
    if (decision === 'cancel') {
      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, actionStatus: 'cancelled' } : m)),
      );
      return;
    }

    setMessages((prev) =>
      prev.map((m) => (m.id === messageId ? { ...m, actionStatus: 'executing', actionError: null } : m)),
    );
    try {
      await executeChatbotAction(actionCard.action_type, actionCard.payload);
      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, actionStatus: 'confirmed' } : m)),
      );
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId ? { ...m, actionStatus: 'pending', actionError: err.message } : m,
        ),
      );
    }
  };

  const prompts = lang === 'ar' ? QUICK_PROMPTS_AR : QUICK_PROMPTS_EN;

  return (
    <div>
      <PageHeader title={t('assistant')} />

      <div
        style={{
          maxWidth: '960px',
          height: 'calc(100vh - 185px)',
          minHeight: '540px',
          display: 'flex',
          flexDirection: 'column',
          background: 'linear-gradient(145deg, rgba(13, 19, 36, 0.94), rgba(7, 11, 22, 0.98))',
          borderRadius: '22px',
          border: '1px solid rgba(148, 163, 184, 0.16)',
          boxShadow: '0 22px 54px rgba(2, 6, 23, 0.65)',
          overflow: 'hidden',
        }}
      >
        {/* Mascot Header */}
        <div
          style={{
            padding: '16px 22px',
            borderBottom: '1px solid rgba(148, 163, 184, 0.14)',
            backgroundColor: 'rgba(255, 255, 255, 0.02)',
          }}
        >
          <AiMascotHeader
            title={lang === 'ar' ? 'كيف يمكنني مساعدتك اليوم؟' : 'How can I help you today?'}
            subtitle={lang === 'ar' ? 'اكتب سؤالك أو اختر من الاقتراحات للبدء' : 'Type a prompt or query to get started'}
            emotion={sending ? 'thinking' : 'idle'}
            lookOffset={input.length > 0 ? Math.min(4, (input.length % 9) - 4) : 0}
            rightSlot={
              isAdminScoped && branches.length > 0 ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <label htmlFor="chatbot-branch" style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)' }}>
                    {t('selectBranch')}:
                  </label>
                  <select
                    id="chatbot-branch"
                    value={selectedBranchId}
                    onChange={(e) => setSelectedBranchId(e.target.value)}
                    className="field-input"
                    style={{ width: 'auto', padding: '6px 12px', fontSize: '12.5px' }}
                  >
                    <option value="">{lang === 'ar' ? 'كل الفروع' : 'All Branches'}</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null
            }
          />
        </div>

        {/* Messages Thread */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
          }}
        >
          {messages.map((m) => {
            const isUser = m.sender === 'user';
            return (
              <div
                key={m.id}
                style={{
                  display: 'flex',
                  flexDirection: isUser ? 'row-reverse' : 'row',
                  alignItems: 'flex-end',
                  gap: '10px',
                  animation: 'fadeSlideIn 0.25s ease',
                }}
              >
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '999px',
                    background: isUser
                      ? 'linear-gradient(135deg, #3b5bff, #0284c7)'
                      : 'linear-gradient(135deg, rgba(99, 102, 241, 0.26), rgba(168, 85, 247, 0.26))',
                    border: isUser ? 'none' : '1px solid rgba(167, 139, 250, 0.4)',
                    color: isUser ? '#ffffff' : '#c4b5fd',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {isUser ? <User size={15} /> : <Bot size={16} />}
                </div>

                <div
                  dir="auto"
                  style={{
                    maxWidth: '76%',
                    padding: '12px 16px',
                    borderRadius: isUser ? '18px 18px 4px 18px' : '18px 18px 18px 4px',
                    background: isUser ? 'linear-gradient(135deg, #2f4be0, #0284c7)' : 'rgba(99, 102, 241, 0.1)',
                    color: isUser ? '#ffffff' : 'var(--text-primary)',
                    border: isUser ? 'none' : '1px solid rgba(167, 139, 250, 0.28)',
                    fontSize: '13.5px',
                    lineHeight: 1.65,
                    boxShadow: isUser ? '0 6px 18px rgba(14, 165, 233, 0.24)' : 'none',
                  }}
                >
                  {isUser ? (
                    m.text
                  ) : (
                    <>
                      <FormattedMessage
                        text={
                          m.isGreeting
                            ? lang === 'ar'
                              ? 'أهلاً بك! اسألني بالعربي أو الإنجليزي عن المخزون، النواقص، التشغيلات القريبة من الانتهاء، أو جودة البيانات.'
                              : 'Hi! Ask me in English or Arabic about branch stock, low-stock items, expiring batches, or data quality.'
                            : m.text
                        }
                      />
                      {m.actionCard && (
                        <div
                          style={{
                            marginTop: '10px',
                            padding: '12px',
                            borderRadius: '12px',
                            backgroundColor: 'rgba(15, 23, 42, 0.72)',
                            border: '1px solid rgba(167, 139, 250, 0.35)',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700, color: '#e2e8f0', marginBottom: '6px' }}>
                            <ShieldAlert size={15} color="#fbbf24" />
                            <span>{lang === 'ar' ? m.actionCard.title_ar || m.actionCard.title : m.actionCard.title}</span>
                          </div>
                          <div style={{ fontSize: '12px', color: '#cbd5e1', display: 'flex', flexDirection: 'column', gap: '3px', marginBottom: '10px' }}>
                            {Object.entries(m.actionCard.details || {}).map(([k, v]) => (
                              <div key={k}>
                                <span style={{ color: '#94a3b8' }}>{k}: </span>
                                <strong>{String(v)}</strong>
                              </div>
                            ))}
                          </div>
                          {m.actionError && (
                            <div style={{ fontSize: '12px', color: '#f87171', marginBottom: '8px' }}>
                              {m.actionError}
                            </div>
                          )}
                          {m.actionStatus === 'confirmed' ? (
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#34d399', fontWeight: 600, fontSize: '12.5px' }}>
                              <CheckCircle2 size={15} />
                              {lang === 'ar' ? 'تم التنفيذ وتسجيل العملية بنجاح' : 'Executed & logged to Audit Log'}
                            </div>
                          ) : m.actionStatus === 'cancelled' ? (
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#94a3b8', fontWeight: 600, fontSize: '12.5px' }}>
                              <XCircle size={15} />
                              {lang === 'ar' ? 'تم إلغاء الإجراء' : 'Action cancelled'}
                            </div>
                          ) : (
                            <div style={{ display: 'flex', gap: '8px' }}>
                              <button
                                type="button"
                                disabled={m.actionStatus === 'executing'}
                                onClick={() => handleActionDecision(m.id, m.actionCard, 'confirm')}
                                style={{
                                  padding: '6px 14px',
                                  borderRadius: '8px',
                                  border: 'none',
                                  backgroundColor: '#10b981',
                                  color: '#fff',
                                  fontWeight: 600,
                                  fontSize: '12.5px',
                                  cursor: 'pointer',
                                }}
                              >
                                {m.actionStatus === 'executing'
                                  ? (lang === 'ar' ? 'جاري التنفيذ...' : 'Executing...')
                                  : (lang === 'ar' ? 'تأكيد (Confirm)' : 'Confirm')}
                              </button>
                              <button
                                type="button"
                                disabled={m.actionStatus === 'executing'}
                                onClick={() => handleActionDecision(m.id, m.actionCard, 'cancel')}
                                style={{
                                  padding: '6px 14px',
                                  borderRadius: '8px',
                                  border: '1px solid rgba(148, 163, 184, 0.35)',
                                  backgroundColor: 'transparent',
                                  color: '#cbd5e1',
                                  fontWeight: 600,
                                  fontSize: '12.5px',
                                  cursor: 'pointer',
                                }}
                              >
                                {lang === 'ar' ? 'إلغاء (Cancel)' : 'Cancel'}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}
                  <div
                    style={{
                      marginTop: '6px',
                      fontSize: '10.5px',
                      opacity: 0.65,
                      textAlign: 'end',
                    }}
                  >
                    {m.time}
                  </div>
                </div>
              </div>
            );
          })}

          {sending && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '999px',
                  background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.26), rgba(168, 85, 247, 0.26))',
                  border: '1px solid rgba(167, 139, 250, 0.4)',
                  color: '#c4b5fd',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Bot size={16} />
              </div>
              <div
                style={{
                  padding: '10px 16px',
                  borderRadius: '18px 18px 18px 4px',
                  backgroundColor: 'var(--bg-muted)',
                  border: '1px solid var(--border-soft)',
                  color: 'var(--text-secondary)',
                  fontSize: '13px',
                }}
              >
                {t('thinking')}
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Mascot Composer */}
        <div style={{ padding: '12px 18px 18px' }}>
          <AiMascotInput
            value={input}
            onChange={setInput}
            onSubmit={() => sendQuestion(input)}
            isProcessing={sending}
            placeholder={t('askPlaceholder')}
            quickPrompts={prompts}
            onSelectPrompt={(prompt) => sendQuestion(prompt)}
          />
        </div>
      </div>
    </div>
  );
}
