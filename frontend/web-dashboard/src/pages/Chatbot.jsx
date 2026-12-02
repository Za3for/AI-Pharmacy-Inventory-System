import { useState } from 'react';
import { Send } from 'lucide-react';
import { askChatbot } from '../services/pharmacyApi';
import { Button, Card, PageHeader } from '../components/ui';

const QUICK_PROMPTS = [
  'What is low stock?',
  'Show expiring batches',
  'Pending recommendations',
  'Where is Panadol?',
];

export default function Chatbot() {
  const [messages, setMessages] = useState([
    {
      id: 1,
      sender: 'bot',
      text: 'Hi! Ask me about current branch stock, low-stock items, expiring batches, or pending recommendations.',
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  const sendQuestion = async (text) => {
    const question = text.trim();
    if (!question || sending) return;

    setMessages((prev) => [...prev, { id: Date.now(), sender: 'user', text: question }]);
    setInput('');
    setSending(true);

    try {
      const res = await askChatbot(question);
      setMessages((prev) => [...prev, { id: Date.now() + 1, sender: 'bot', text: res.reply }]);
    } catch (err) {
      setMessages((prev) => [...prev, { id: Date.now() + 1, sender: 'bot', text: `Error: ${err.message}` }]);
    } finally {
      setSending(false);
    }
  };

  return (
    <div>
      <PageHeader title="Assistant" />

      <Card style={{ maxWidth: '760px' }}>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '12px' }}>
          {QUICK_PROMPTS.map((prompt) => (
            <Button
              key={prompt}
              variant="secondary"
              style={{ fontSize: '12px', padding: '6px 12px' }}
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
            border: '1px solid var(--border-soft)',
            borderRadius: '14px',
            padding: '14px',
            backgroundColor: 'var(--bg-muted)',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
            marginBottom: '12px',
          }}
        >
          {messages.map((m) => (
            <div
              key={m.id}
              style={{
                alignSelf: m.sender === 'user' ? 'flex-end' : 'flex-start',
                maxWidth: '80%',
                padding: '10px 14px',
                borderRadius: '14px',
                backgroundColor: m.sender === 'user' ? 'var(--forest)' : 'var(--bg-surface)',
                color: m.sender === 'user' ? 'var(--on-accent)' : 'var(--text-primary)',
                border: m.sender === 'user' ? 'none' : '1px solid var(--border-soft)',
                fontSize: '13.5px',
                lineHeight: 1.5,
              }}
            >
              {m.text}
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
            aria-label="Ask inventory question"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about stock, batches, or branches..."
            className="pill-input"
          />
          <Button type="submit" disabled={sending || !input.trim()}>
            <Send size={15} /> {sending ? '...' : 'Send'}
          </Button>
        </form>
      </Card>
    </div>
  );
}
