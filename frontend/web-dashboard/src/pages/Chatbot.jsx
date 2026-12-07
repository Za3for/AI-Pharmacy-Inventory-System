import { useEffect, useRef, useState } from 'react';
import { Bot, User } from 'lucide-react';
import { askChatbot, getBranches } from '../services/pharmacyApi';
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
  'ما هو الفائض المتاح؟',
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

  const [branches, setBranches] = useState([]);
  const [selectedBranchId, setSelectedBranchId] = useState('1');
  const [messages, setMessages] = useState(() => [
    {
      id: 1,
      sender: 'bot',
      isGreeting: true,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      text: '',
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!isAdminScoped) return;
    getBranches()
      .then((res) => {
        const list = res.items || [];
        setBranches(list);
        if (list.length > 0) setSelectedBranchId(String(list[0].id));
      })
      .catch(() => {});
  }, [isAdminScoped]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const sendQuestion = async (text) => {
    const question = text.trim();
    if (!question || sending) return;

    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setMessages((prev) => [...prev, { id: Date.now(), sender: 'user', text: question, time: nowTime }]);
    setInput('');
    setSending(true);

    try {
      const res = await askChatbot(question, isAdminScoped ? selectedBranchId : null);
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          sender: 'bot',
          text: res.reply,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          sender: 'bot',
          text: `Error: ${err.message}`,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setSending(false);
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
                      ? 'linear-gradient(135deg, #38bdf8, #0284c7)'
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
                    background: isUser ? 'linear-gradient(135deg, #0ea5e9, #0284c7)' : 'rgba(99, 102, 241, 0.1)',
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
                    <FormattedMessage
                      text={
                        m.isGreeting
                          ? lang === 'ar'
                            ? 'أهلاً بك! اسألني بالعربي أو الإنجليزي عن المخزون، النواقص، التشغيلات القريبة من الانتهاء، أو جودة البيانات.'
                            : 'Hi! Ask me in English or Arabic about branch stock, low-stock items, expiring batches, or data quality.'
                          : m.text
                      }
                    />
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
