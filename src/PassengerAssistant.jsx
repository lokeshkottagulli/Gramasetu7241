import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport } from 'ai';
import { Bot, MessageSquare, RotateCcw, Send, Square, Trash2, X } from 'lucide-react';
import { edgeFunctionUrl, edgeHeaders, supabaseConfigured } from './supabaseClient.js';

const nodeAssistant = { api: '/api/assistant', headers: {} };
const edgeAssistant = supabaseConfigured
  ? { api: edgeFunctionUrl('passenger-assistant'), headers: edgeHeaders() }
  : null;

async function assistantAvailable(target, signal, timeout) {
  try {
    const response = await fetch(`${target.api}/status`, {
      headers: target.headers,
      signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
    });
    return response.ok && (await response.json())?.configured === true;
  } catch {
    return false;
  }
}

const assistantCopy = {
  en: {
    buttonLabel: 'Ask Gramasetu',
    title: 'Gramasetu Assistant',
    subtitle: 'Routes, timings, fares & demo fleet help',
    close: 'Close assistant',
    clear: 'Clear chat',
    placeholder: 'Ask about buses, stops, fares, or timings…',
    send: 'Send',
    stop: 'Stop',
    retry: 'Retry',
    thinking: 'Checking transit guide…',
    you: 'You',
    assistant: 'Assistant',
    errorText: 'Could not reach the passenger assistant. Try again.',
    notConfigured: 'The passenger assistant is currently unavailable.',
    welcome: 'Ask me about ASR district routes, stops, example bus timings, fares, or simulated bus status.',
    prompts: [
      'Buses from Paderu to Araku',
      'Fare for 3 passengers on ASR-01',
      'Bus timings to Chintapalli',
    ],
    tools: {
      findRoutes: { active: 'Searching bus routes…', done: 'Checked bus routes' },
      listStops: { active: 'Checking stops…', done: 'Checked bus stops' },
      getBusTimings: { active: 'Checking departure timings…', done: 'Checked bus timings' },
      getFareAndFleet: { active: 'Calculating fare & fleet…', done: 'Checked fare & fleet' },
    },
  },
  te: {
    buttonLabel: 'సహాయకుడు',
    title: 'గ్రామసేతు సహాయకుడు',
    subtitle: 'మార్గాలు, సమయాలు, ఛార్జీలు & బస్సుల వివరాలు',
    close: 'సహాయకుడిని మూసివేయండి',
    clear: 'చాట్ క్లియర్ చేయండి',
    placeholder: 'బస్సులు, స్టాపులు, ఛార్జీలు లేదా సమయాల గురించి అడగండి…',
    send: 'పంపండి',
    stop: 'ఆపండి',
    retry: 'మళ్లీ ప్రయత్నించండి',
    thinking: 'బస్సు గైడ్‌ను పరిశీలిస్తోంది…',
    you: 'మీరు',
    assistant: 'సహాయకుడు',
    errorText: 'సహాయకుడితో కనెక్ట్ కాలేదు. దయచేసి మళ్లీ ప్రయత్నించండి.',
    notConfigured: 'ప్రయాణికుల సహాయకుడు ప్రస్తుతం అందుబాటులో లేడు.',
    welcome: 'ASR జిల్లా బస్సు మార్గాలు, స్టాపులు, ఉదాహరణ సమయాలు, ఛార్జీలు లేదా నమూనా బస్సు స్థితి గురించి అడగండి.',
    prompts: [
      'పాడేరు నుంచి అరకు బస్సులు',
      'ASR-01 లో 3 ప్రయాణికులకు ఛార్జీ ఎంత?',
      'చింతపల్లి బస్సు సమయాలు',
    ],
    tools: {
      findRoutes: { active: 'బస్సు మార్గాలు వెతుకుతోంది…', done: 'బస్సు మార్గాలు పరిశీలించాము' },
      listStops: { active: 'స్టాపులు చూస్తోంది…', done: 'స్టాపులు పరిశీలించాము' },
      getBusTimings: { active: 'బస్సు సమయాలు చూస్తోంది…', done: 'బస్సు సమయాలు పరిశీలించాము' },
      getFareAndFleet: { active: 'ఛార్జీ & బస్సు స్థితి చూస్తోంది…', done: 'ఛార్జీ & బస్సు స్థితి పరిశీలించాము' },
    },
  },
};

function ToolPartBadge({ part, text }) {
  const toolName = part.type.startsWith('tool-') ? part.type.slice(5) : part.toolName;
  const labels = text.tools[toolName] ?? { active: toolName, done: toolName };
  switch (part.state) {
    case 'input-streaming':
    case 'input-available':
    case 'approval-requested':
    case 'approval-responded':
      return <div className="assistant-tool-pill pending">{labels.active}</div>;
    case 'output-available':
      return <div className="assistant-tool-pill done">{labels.done}</div>;
    case 'output-error':
    case 'output-denied':
      return <div className="assistant-tool-pill error">{part.errorText || labels.done}</div>;
    default:
      return null;
  }
}

export default function PassengerAssistant({ language = 'en', initiallyOpen = false, helpRequest = 0 }) {
  const text = assistantCopy[language] ?? assistantCopy.en;
  const [open, setOpen] = useState(initiallyOpen);
  useEffect(() => { if (helpRequest) setOpen(true); }, [helpRequest]);
  const [input, setInput] = useState('');
  const [configured, setConfigured] = useState(null);
  const targetRef = useRef(null);
  const listRef = useRef(null);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: nodeAssistant.api,
        fetch: (_input, init) => {
          const target = targetRef.current;
          if (!target) return Promise.reject(new Error('The passenger assistant is currently unavailable.'));
          return fetch(target.api, {
            ...init,
            headers: {
              ...(init?.headers ?? {}),
              ...target.headers,
            },
          });
        },
      }),
    [],
  );
  const { messages, sendMessage, status, stop, error, regenerate, setMessages } = useChat({ transport });
  const busy = status === 'submitted' || status === 'streaming';

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const { signal } = controller;

    async function checkAssistant() {
      let target = null;
      if (edgeAssistant && await assistantAvailable(edgeAssistant, signal, 2500)) target = edgeAssistant;
      if (signal.aborted) return;
      if (!target && await assistantAvailable(nodeAssistant, signal, 5000)) target = nodeAssistant;
      if (signal.aborted) return;
      targetRef.current = target;
      setConfigured(Boolean(target));
    }

    checkAssistant();
    return () => controller.abort();
  }, [open]);

  useEffect(() => {
    if (open && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [open, messages, status]);

  function submitQuery(queryText) {
    const trimmed = queryText.trim();
    if (!trimmed || busy || !configured) return;
    sendMessage({ text: trimmed }, { body: { language } });
    setInput('');
  }

  return (
    <div className="assistant-root">
      {open && (
        <section className="panel assistant-drawer" aria-label={text.title}>
          <header className="assistant-header">
            <div className="assistant-header-title">
              <Bot size={18} aria-hidden="true" />
              <div>
                <strong>{text.title}</strong>
                <small>{text.subtitle}</small>
              </div>
            </div>
            <div className="assistant-header-actions">
              {messages.length > 0 && (
                <button
                  type="button"
                  className="assistant-icon-btn"
                  onClick={() => setMessages([])}
                  disabled={busy}
                  aria-label={text.clear}
                  title={text.clear}
                >
                  <Trash2 size={15} aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                className="assistant-icon-btn"
                onClick={() => setOpen(false)}
                aria-label={text.close}
                title={text.close}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          </header>

          <div ref={listRef} className="assistant-messages" aria-live="polite">
            {configured === false && (
              <p className="assistant-notice" role="status">{text.notConfigured}</p>
            )}
            {messages.length === 0 && (
              <div className="assistant-welcome">
                <p>{text.welcome}</p>
                <div className="assistant-chips">
                  {text.prompts.map(prompt => (
                    <button
                      key={prompt}
                      type="button"
                      className="assistant-chip"
                      disabled={!configured || busy}
                      onClick={() => submitQuery(prompt)}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map(message => (
              <div key={message.id} className={`assistant-msg assistant-msg-${message.role}`}>
                <span className="assistant-msg-role">{message.role === 'user' ? text.you : text.assistant}</span>
                <div className="assistant-msg-body">
                  {message.parts.map((part, index) => {
                    if (part.type === 'text') {
                      const content = message.role === 'assistant' ? part.text.replaceAll('**', '') : part.text;
                      return <p key={index} className="assistant-msg-text">{content}</p>;
                    }
                    if (part.type.startsWith('tool-') || part.type === 'dynamic-tool') {
                      return <ToolPartBadge key={part.toolCallId || index} part={part} text={text} />;
                    }
                    return null;
                  })}
                </div>
              </div>
            ))}

            {status === 'submitted' && (
              <p className="assistant-status-text">{text.thinking}</p>
            )}

            {error && (
              <div className="assistant-error" role="alert">
                <span>{error.message || text.errorText}</span>
                <button type="button" className="outline" disabled={!configured || busy}
                  onClick={() => regenerate({ body: { language } })}>
                  <RotateCcw size={14} aria-hidden="true" /> {text.retry}
                </button>
              </div>
            )}
          </div>

          <form
            className="assistant-form"
            onSubmit={event => {
              event.preventDefault();
              submitQuery(input);
            }}
          >
            <input
              type="text"
              className="form-input"
              value={input}
              onChange={event => setInput(event.target.value)}
              placeholder={text.placeholder}
              aria-label={text.placeholder}
              disabled={!configured || busy}
              maxLength={400}
            />
            {busy ? (
              <button type="button" className="outline assistant-send-btn" onClick={() => stop()} aria-label={text.stop} title={text.stop}>
                <Square size={15} aria-hidden="true" />
              </button>
            ) : (
              <button
                type="submit"
                className="primary assistant-send-btn"
                disabled={!configured || !input.trim()}
                aria-label={text.send}
                title={text.send}
              >
                <Send size={15} aria-hidden="true" />
              </button>
            )}
          </form>
        </section>
      )}

      <button
        type="button"
        className="primary assistant-fab"
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
      >
        <MessageSquare size={18} aria-hidden="true" />
        <span>{text.buttonLabel}</span>
      </button>
    </div>
  );
}
