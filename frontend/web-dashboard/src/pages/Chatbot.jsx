import { useEffect, useRef, useState } from 'react';
import { Bot, CheckCircle2, MessageSquare, Plus, ShieldAlert, Trash2, User, XCircle } from 'lucide-react';
import { askChatbotStream, executeChatbotAction, getBranches } from '../services/pharmacyApi';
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
  'اعرض الدفعات القريبة من الانتهاء',
  'ما هي التوصيات المعلقة؟',
  'ملخص جودة البيانات',
];

function renderTextWithIsoDates(text, keyPrefix) {
  const tokens = String(text || '').split(/(\b\d{4}-\d{2}-\d{2}\b)/g);
  return tokens.map((tok, j) =>
    /^\d{4}-\d{2}-\d{2}$/.test(tok) ? (
      <bdi key={`${keyPrefix}-d-${j}`} dir="ltr" style={{ unicodeBidi: 'isolate' }}>
        {tok}
      </bdi>
    ) : (
      tok
    ),
  );
}

function renderInlineBold(str) {
  const parts = String(str || '').split(/\*\*(.+?)\*\*/g);
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <strong key={i} style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
        {renderTextWithIsoDates(part, `b-${i}`)}
      </strong>
    ) : (
      <span key={i}>{renderTextWithIsoDates(part, `t-${i}`)}</span>
    ),
  );
}

function FormattedMessage({ text }) {
  const lines = String(text || '').split('\n');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={idx} style={{ height: '4px' }} />;
        if (/^#{1,4}\s+/.test(trimmed)) {
          return (
            <div key={idx} style={{ fontWeight: 800, color: '#c4b5fd', marginTop: idx > 0 ? '6px' : 0 }}>
              {renderInlineBold(trimmed.replace(/^#{1,4}\s+/, ''))}
            </div>
          );
        }
        if (trimmed.startsWith('•') || trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          const content = trimmed.replace(/^[•*-]\s*/, '');
          return (
            <div key={idx} style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', paddingInlineStart: '4px' }}>
              <span style={{ color: '#a78bfa', fontWeight: 800 }}>•</span>
              <span>{renderInlineBold(content)}</span>
            </div>
          );
        }
        if (trimmed.endsWith(':')) {
          return (
            <div key={idx} style={{ fontWeight: 700, color: '#c4b5fd', marginTop: idx > 0 ? '4px' : 0 }}>
              {renderInlineBold(trimmed)}
            </div>
          );
        }
        return <div key={idx}>{renderInlineBold(trimmed)}</div>;
      })}
    </div>
  );
}

export default function Chatbot() {
  const { lang, t } = usePreferences();
  const user = getUser();
  const isAdminScoped = canManageAdmin(user);
  const bottomRef = useRef(null);

  const makeGreetingMessage = () => ({
    id: 1,
    sender: 'bot',
    isGreeting: true,
    time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    text: '',
  });

  const makeNewThread = () => ({
    id: `chat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: '',
    updatedAt: Date.now(),
    messages: [makeGreetingMessage()],
  });

  const threadsStorageKey = `pharmacy_chatbot_threads_${user?.id || user?.userId || 'guest'}`;
  const [branches, setBranches] = useState([]);
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [threads, setThreads] = useState(() => {
    try {
      const saved = sessionStorage.getItem(threadsStorageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return [makeNewThread()];
  });
  const [activeThreadId, setActiveThreadId] = useState(() => threads[0]?.id);
  const streamAbortRef = useRef(null);
  const activeThread = threads.find((th) => th.id === activeThreadId) || threads[0];
  const messages = activeThread?.messages || [makeGreetingMessage()];

  const updateThreadMessages = (targetThreadId, updater) => {
    setThreads((prevThreads) =>
      prevThreads.map((th) => {
        if (th.id !== targetThreadId) return th;
        const nextMsgs = typeof updater === 'function' ? updater(th.messages) : updater;
        const firstUserMsg = nextMsgs.find((m) => m.sender === 'user' && typeof m.text === 'string' && m.text.trim());
        const nextTitle = firstUserMsg ? firstUserMsg.text.trim().slice(0, 38) : th.title;
        return {
          ...th,
          title: nextTitle,
          updatedAt: Date.now(),
          messages: nextMsgs,
        };
      }),
    );
  };

  const setMessages = (updater) => {
    const targetId = activeThread?.id;
    if (!targetId) return;
    updateThreadMessages(targetId, updater);
  };

  const createNewChat = () => {
    const fresh = makeNewThread();
    setThreads((prev) => [fresh, ...prev].slice(0, 30));
    setActiveThreadId(fresh.id);
    setInput('');
  };

  const deleteThread = (threadId, e) => {
    if (e) e.stopPropagation();
    if (threadId === activeThread?.id && streamAbortRef.current) {
      streamAbortRef.current.abort();
      streamAbortRef.current = null;
    }
    const remaining = threads.filter((th) => th.id !== threadId);
    if (remaining.length === 0) {
      const fresh = makeNewThread();
      setThreads([fresh]);
      setActiveThreadId(fresh.id);
      return;
    }
    setThreads(remaining);
    if (threadId === activeThreadId) {
      setActiveThreadId(remaining[0].id);
    }
  };

  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    return () => {
      if (streamAbortRef.current) {
        streamAbortRef.current.abort();
      }
    };
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem(threadsStorageKey, JSON.stringify(threads.slice(0, 30)));
    } catch {
      // ignore storage errors
    }
  }, [threads, threadsStorageKey]);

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
    const stamp = Date.now();
    const rand = Math.random().toString(36).slice(2, 7);
    const userMsgId = `usr_${stamp}_${rand}`;
    const originThreadId = activeThread?.id;
    if (!originThreadId) return;
    const botMsgId = `bot_${stamp}_${rand}`;
    updateThreadMessages(originThreadId, (prev) => [
      ...prev,
      { id: userMsgId, sender: 'user', text: question, time: nowTime },
      {
        id: botMsgId,
        sender: 'bot',
        text: lang === 'ar' ? 'جاري فحص بيانات المخزون الحية...' : 'Analyzing live inventory data...',
        isStreaming: true,
        time: nowTime,
      },
    ]);
    setInput('');
    setSending(true);
    const controller = new AbortController();
    streamAbortRef.current = controller;

    try {
      const res = await askChatbotStream(
        question,
        isAdminScoped ? selectedBranchId : null,
        history,
        {
          signal: controller.signal,
          onChunk: (partialText) => {
            updateThreadMessages(originThreadId, (prev) =>
              prev.map((m) =>
                m.id === botMsgId && m.sender === 'bot' ? { ...m, text: partialText, isStreaming: true } : m,
              ),
            );
          },
        },
      );
      updateThreadMessages(originThreadId, (prev) =>
        prev.map((m) =>
          m.id === botMsgId && m.sender === 'bot'
            ? {
                ...m,
                text: res.reply,
                isStreaming: false,
                actionCard: res.action_card || null,
                actionStatus: res.action_card ? 'pending' : null,
                time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              }
            : m,
        ),
      );
    } catch (err) {
      if (err?.name !== 'AbortError') {
        updateThreadMessages(originThreadId, (prev) =>
          prev.map((m) =>
            m.id === botMsgId && m.sender === 'bot'
              ? {
                  ...m,
                  isError: true,
                  isStreaming: false,
                  text: `${lang === 'ar' ? 'خطأ' : 'Error'}: ${err.message}`,
                  time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                }
              : m,
          ),
        );
      }
    } finally {
      if (streamAbortRef.current === controller) {
        streamAbortRef.current = null;
      }
      setSending(false);
    }
  };

  const handleActionDecision = async (messageId, actionCard, decision) => {
    if (!actionCard) return;
    const originThreadId = activeThread?.id;
    if (decision === 'cancel') {
      updateThreadMessages(originThreadId, (prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, actionStatus: 'cancelled' } : m)),
      );
      return;
    }

    updateThreadMessages(originThreadId, (prev) =>
      prev.map((m) => (m.id === messageId ? { ...m, actionStatus: 'executing', actionError: null } : m)),
    );
    try {
      await executeChatbotAction(actionCard.action_type, actionCard.payload);
      updateThreadMessages(originThreadId, (prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, actionStatus: 'confirmed' } : m)),
      );
    } catch (err) {
      updateThreadMessages(originThreadId, (prev) =>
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
        className="chatbot-shell"
        style={{
          display: 'flex',
          gap: '16px',
          height: 'calc(100vh - 185px)',
          minHeight: '540px',
          alignItems: 'stretch',
        }}
      >
        {/* ChatGPT/Gemini-style Saved Chats Sidebar */}
        <div
          className="chatbot-sidebar"
          style={{
            width: '250px',
            flexShrink: 0,
            display: 'flex',
            flexDirection: 'column',
            background: 'linear-gradient(145deg, rgba(13, 19, 36, 0.94), rgba(7, 11, 22, 0.98))',
            borderRadius: '20px',
            border: '1px solid rgba(148, 163, 184, 0.16)',
            padding: '14px',
            gap: '10px',
            overflow: 'hidden',
          }}
        >
          <button
            type="button"
            onClick={createNewChat}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              padding: '10px 12px',
              borderRadius: '12px',
              border: '1px solid rgba(167, 139, 250, 0.4)',
              background: 'rgba(99, 102, 241, 0.16)',
              color: '#e2e8f0',
              fontWeight: 600,
              fontSize: '13px',
              cursor: 'pointer',
            }}
          >
            <Plus size={15} />
            {lang === 'ar' ? 'محادثة جديدة' : 'New Chat'}
          </button>

          <div style={{ fontSize: '11px', fontWeight: 700, color: '#94a3b8', paddingInline: '4px', marginTop: '4px' }}>
            {lang === 'ar' ? 'المحادثات السابقة' : 'Recent Chats'}
          </div>

          <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {threads.map((th) => {
              const isActive = th.id === activeThread?.id;
              const label = th.title || (lang === 'ar' ? 'محادثة جديدة' : 'New Chat');
              return (
                <div
                  key={th.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '6px',
                    padding: '6px 8px',
                    borderRadius: '10px',
                    backgroundColor: isActive ? 'rgba(99, 102, 241, 0.24)' : 'rgba(255, 255, 255, 0.02)',
                    border: isActive ? '1px solid rgba(167, 139, 250, 0.45)' : '1px solid transparent',
                    color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                    fontSize: '12.5px',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setActiveThreadId(th.id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '7px',
                      minWidth: 0,
                      flex: 1,
                      background: 'transparent',
                      border: 'none',
                      color: 'inherit',
                      cursor: 'pointer',
                      padding: '3px 2px',
                      textAlign: 'start',
                      fontSize: 'inherit',
                    }}
                  >
                    <MessageSquare size={13} style={{ flexShrink: 0, color: '#a78bfa' }} />
                    <span
                      dir="auto"
                      style={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        unicodeBidi: 'plaintext',
                      }}
                    >
                      {label}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={lang === 'ar' ? 'حذف المحادثة' : 'Delete chat'}
                    title={lang === 'ar' ? 'حذف المحادثة' : 'Delete chat'}
                    onClick={(e) => deleteThread(th.id, e)}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: '#94a3b8',
                      cursor: 'pointer',
                      padding: '3px',
                      display: 'flex',
                      alignItems: 'center',
                      borderRadius: '6px',
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Main Chat Panel */}
        <div
          className="chatbot-main"
          style={{
            flex: 1,
            minWidth: 0,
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
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {isAdminScoped && branches.length > 0 && (
                  <>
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
                  </>
                )}
                <button
                  type="button"
                  title={lang === 'ar' ? 'مسح المحادثة الحالية' : 'Delete current chat'}
                  onClick={() => deleteThread(activeThread?.id)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '6px 10px',
                    borderRadius: '10px',
                    border: '1px solid rgba(239, 68, 68, 0.35)',
                    backgroundColor: 'rgba(239, 68, 68, 0.1)',
                    color: '#fca5a5',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <Trash2 size={14} />
                  {lang === 'ar' ? 'مسح' : 'Clear'}
                </button>
              </div>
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
                              ? 'أهلاً بك! اسألني بالعربي أو الإنجليزي عن المخزون، النواقص، الدفعات القريبة من الانتهاء، أو جودة البيانات.'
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
                    dir="ltr"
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
    </div>
  );
}
