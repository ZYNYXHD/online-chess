import React, { useEffect, useRef, useState } from 'react';
import { Send, X, MessageCircle } from 'lucide-react';

const QUICK_CHATS = ['Good luck!', 'Nice move!', 'GG!', 'Rematch?'];

export default function ChatPanel({ messages, myPlayerId, onSend, onClose }) {
  const [text, setText] = useState('');
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  function handleSubmit(e) {
    e.preventDefault();
    const clean = text.trim();
    if (!clean) return;
    onSend(clean);
    setText('');
  }

  return (
    <div className="bg-zinc-900/95 border border-zinc-800 rounded-2xl p-3.5 shadow-xl animate-fade-slide flex flex-col gap-2.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-300">
          <MessageCircle className="w-3.5 h-3.5 text-emerald-400" />
          Match Chat
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Messages */}
      <div className="h-44 overflow-y-auto thin-scroll space-y-2 pr-1">
        {messages.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-zinc-500">
            Say hi to your opponent!
          </div>
        ) : (
          messages.map((m) => {
            const isMe = m.senderId === myPlayerId;
            return (
              <div
                key={m.id}
                className={`flex flex-col ${isMe ? 'items-end' : 'items-start'} animate-fade-slide`}
              >
                <span className="text-[10px] text-zinc-500 px-1 mb-0.5">{m.senderName}</span>
                <div
                  className={`max-w-[85%] px-3 py-1.5 rounded-2xl text-xs break-words ${
                    isMe
                      ? 'bg-emerald-600 text-white rounded-br-xs'
                      : 'bg-zinc-800 text-zinc-100 rounded-bl-xs'
                  }`}
                >
                  {m.text}
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Quick replies */}
      <div className="flex flex-wrap gap-1">
        {QUICK_CHATS.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => onSend(q)}
            className="px-2 py-1 rounded-lg bg-zinc-800/80 hover:bg-zinc-700 text-[11px] text-zinc-300 transition cursor-pointer"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Input */}
      <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
        <input
          type="text"
          maxLength={240}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Type a message..."
          className="flex-1 px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 focus:border-emerald-500 focus:outline-none text-xs text-zinc-100"
        />
        <button
          type="submit"
          className="p-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white transition cursor-pointer"
          title="Send message"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
}
