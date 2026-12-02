import { useState } from 'react';
import { Bot, Send, Shield } from 'lucide-react';
import { askChatbot } from '../services/pharmacyApi';
import { Button, Card, PageHeader } from '../components/ui';
import { fieldInputStyle } from '../components/uiStyles';

const QUICK_PROMPTS = [
  'What medicines are low stock?',
  'Show expiring batches',
  'Summarize pending AI recommendations',
  'Where is Panadol available?',
  'Branch stock overview',
];

export default function Chatbot() {
  const [messages, setMessages] = useState([
    {
      id: 1,
      sender: 'bot',
      text: 'Hello! I am Agent 3 (Read-only Validation & Communication Assistant). Ask me about branch stock, low-stock alerts, expiring batches, or AI recommendations.',
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  const sendQuestion = async (text) => {
    const question = text.trim();
    if (!question || sending) return;

    const userMsg = { id: Date.now(), sender: 'user', text: question };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setSending(true);

    try {
      const res = await askChatbot(question);
      setMessages((prev) => [
        ...prev,
        { id: Date.now() + 1, sender: 'bot', text: res.reply, sources: res.sources },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { id: Date.now() + 1, sender: 'bot', text: `Error: ${err.message}` },
      ]);
    } finally {
      setSending(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Employee AI Assistant"
        subtitle="Read-only inventory chatbot powered by Agent 3 (cannot modify database records)"
      />

      <Card style={{ maxWidth: '820px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '8px 12px',
            borderRadius: '8px',
            backgroundColor: '#f0f9ff',
            color: '#0369a1',
            fontSize: '13px',
            marginBottom: '14px',
          }}
        >
          <Shield size={16} />
          Read-only access enforced: all transfers and purchases require explicit staff approval.
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '14px' }}>
          {QUICK_PROMPTS.map((prompt) => (
            <Button
              key={prompt}
              variant="secondary"
              style={{ fontSize: '12px', padding: '6px 10px' }}
              onClick={() => sendQuestion(prompt)}
            >
              {prompt}
            </Button>
          ))}
        </div>

        <div
          style={{
            height: '340px',
            overflowY: 'auto',
            border: '1px solid #e2e8f0',
            borderRadius: '10px',
            padding: '14px',
            backgroundColor: '#f8fafc',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
            marginBottom: '14px',
          }}
        >
          {messages.map((m) => (
            <div
              key={m.id}
              style={{
                alignSelf: m.sender === 'user' ? 'flex-end' : 'flex-start',
                maxWidth: '80%',
                padding: '10px 14px',
                borderRadius: '10px',
                backgroundColor: m.sender === 'user' ? '#0ea5e9' : '#ffffff',
                color: m.sender === 'user' ? '#ffffff' : '#0f172a',
                border: m.sender === 'user' ? 'none' : '1px solid #e2e8f0',
                fontSize: '14px',
                lineHeight: 1.5,
              }}
            >
              {m.sender === 'bot' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700, color: '#0ea5e9', marginBottom: '4px' }}>
                  <Bot size={14} /> Agent 3
                </div>
              )}
              <div>{m.text}</div>
            </div>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendQuestion(input);
          }}
          style={{ display: 'flex', gap: '10px' }}
        >
          <input
            aria-label="Ask the pharmacy assistant"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about stock, expiring batches, branches, or recommendations..."
            style={fieldInputStyle}
          />
          <Button type="submit" disabled={sending || !input.trim()}>
            <Send size={16} /> {sending ? 'Thinking...' : 'Ask'}
          </Button>
        </form>
      </Card>
    </div>
  );
}
