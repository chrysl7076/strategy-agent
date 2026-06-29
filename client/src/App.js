import React, { useState, useRef } from 'react';
import './App.css';

const STATUS_LABELS = {
  pending: 'Pending',
  running: 'Analysing…',
  scoring: 'Scoring…',
  retrying: 'Retrying…',
  done: 'Done',
  error: 'Error',
};

function scoreClass(score) {
  if (score >= 8) return 'high';
  if (score >= 6) return 'mid';
  return 'low';
}

function parseMarkdown(text) {
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inline = s => esc(s)
    .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>');

  const lines = text.split('\n');
  const out = [];
  let inUl = false;
  let inOl = false;

  const closeList = () => {
    if (inUl) { out.push('</ul>'); inUl = false; }
    if (inOl) { out.push('</ol>'); inOl = false; }
  };

  for (const line of lines) {
    if (/^### /.test(line)) {
      closeList();
      out.push(`<h3>${inline(line.slice(4))}</h3>`);
    } else if (/^## /.test(line)) {
      closeList();
      out.push(`<h2>${inline(line.slice(3))}</h2>`);
    } else if (/^# /.test(line)) {
      closeList();
      out.push(`<h1>${inline(line.slice(2))}</h1>`);
    } else if (/^[-*] /.test(line)) {
      if (inOl) { out.push('</ol>'); inOl = false; }
      if (!inUl) { out.push('<ul>'); inUl = true; }
      out.push(`<li>${inline(line.slice(2))}</li>`);
    } else if (/^\d+\. /.test(line)) {
      if (inUl) { out.push('</ul>'); inUl = false; }
      if (!inOl) { out.push('<ol>'); inOl = true; }
      out.push(`<li>${inline(line.replace(/^\d+\.\s*/, ''))}</li>`);
    } else if (line.trim() === '') {
      closeList();
    } else {
      closeList();
      out.push(`<p>${inline(line)}</p>`);
    }
  }

  closeList();
  return out.join('');
}

function Markdown({ text }) {
  return (
    <div
      className="result-content"
      dangerouslySetInnerHTML={{ __html: parseMarkdown(text) }}
    />
  );
}

function StepIcon({ status, score }) {
  if (status === 'done') {
    const sc = scoreClass(score);
    return (
      <div className={`step-icon-wrap step-icon--done-${sc}`}>✓</div>
    );
  }
  if (status === 'error') {
    return <div className="step-icon-wrap step-icon--error">✕</div>;
  }
  if (status === 'running' || status === 'scoring') {
    return (
      <div className="step-icon-wrap step-icon--running">
        <div className="step-spinner" />
      </div>
    );
  }
  if (status === 'retrying') {
    return <div className="step-icon-wrap step-icon--retrying">↻</div>;
  }
  return <div className="step-icon-wrap step-icon--pending" />;
}

function ProgressTracker({ frameworks }) {
  return (
    <div className="progress-tracker">
      <div className="progress-tracker-inner">
        {frameworks.map((f, i) => (
          <React.Fragment key={f.name}>
            <div className={`progress-step progress-step--${f.status}`}>
              <StepIcon status={f.status} score={f.score} />
              <div className="step-meta">
                <span className="step-name">{f.name}</span>
                {f.score !== null && f.status === 'done' && (
                  <span className={`step-score-tag score--${scoreClass(f.score)}`}>
                    {f.score}/10
                  </span>
                )}
                {f.status !== 'done' && f.status !== 'pending' && f.status !== 'error' && (
                  <span className="step-status-text">{STATUS_LABELS[f.status]}</span>
                )}
              </div>
            </div>
            {i < frameworks.length - 1 && (
              <div className={`step-connector${f.status !== 'pending' ? ' step-connector--active' : ''}`} />
            )}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}

export default function App() {
  const [idea, setIdea] = useState('');
  const [running, setRunning] = useState(false);
  const [frameworks, setFrameworks] = useState([]);
  const [summary, setSummary] = useState(null);
  const [summaryRunning, setSummaryRunning] = useState(false);
  const [error, setError] = useState(null);
  const resultsRef = useRef(null);
  const esRef = useRef(null);

  const patchFramework = (name, patch) =>
    setFrameworks(prev => prev.map(f => f.name === name ? { ...f, ...patch } : f));

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!idea.trim() || running) return;

    setFrameworks([]);
    setSummary(null);
    setSummaryRunning(false);
    setError(null);
    setRunning(true);

    if (esRef.current) esRef.current.close();
    const es = new EventSource(`/api/analyse?idea=${encodeURIComponent(idea.trim())}`);
    esRef.current = es;

    es.addEventListener('frameworks_selected', (ev) => {
      const { frameworks: names } = JSON.parse(ev.data);
      setFrameworks(names.map(name => ({
        name, status: 'pending', score: null, content: null, critique: null,
      })));
    });

    es.addEventListener('framework_start', (ev) => {
      const { framework } = JSON.parse(ev.data);
      patchFramework(framework, { status: 'running' });
    });

    es.addEventListener('framework_scoring', (ev) => {
      const { framework } = JSON.parse(ev.data);
      patchFramework(framework, { status: 'scoring' });
    });

    es.addEventListener('framework_retry', (ev) => {
      const { framework, score, critique } = JSON.parse(ev.data);
      patchFramework(framework, { status: 'retrying', score, critique });
    });

    es.addEventListener('framework_done', (ev) => {
      const { framework, score, content } = JSON.parse(ev.data);
      patchFramework(framework, { status: 'done', score, content });
    });

    es.addEventListener('framework_error', (ev) => {
      const { framework, message } = JSON.parse(ev.data);
      patchFramework(framework, { status: 'error', errorMsg: message });
    });

    es.addEventListener('summary_start', () => setSummaryRunning(true));

    es.addEventListener('summary_done', (ev) => {
      const { summary: text } = JSON.parse(ev.data);
      setSummary(text);
      setSummaryRunning(false);
      setRunning(false);
      es.close();
    });

    es.addEventListener('error', (ev) => {
      try {
        setError(JSON.parse(ev.data).message);
      } catch {
        setError('An unexpected error occurred.');
      }
      setRunning(false);
      es.close();
    });

    es.onerror = () => { setRunning(false); es.close(); };
  };

  const exportPDF = () => {
    import('html2pdf.js').then(({ default: html2pdf }) => {
      html2pdf()
        .set({
          margin: 12,
          filename: 'strategy-analysis.pdf',
          html2canvas: { scale: 2 },
          jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
        })
        .from(resultsRef.current)
        .save();
    });
  };

  const doneFrameworks = frameworks.filter(f => f.status === 'done');
  const hasResults = doneFrameworks.length > 0 || summaryRunning || summary;

  return (
    <div className="app">
      <header className="app-header">
        <div className="header-inner">
          <h1>Strategy Analyst</h1>
          <p className="subtitle">AI-powered multi-framework business analysis</p>
        </div>
      </header>

      {frameworks.length > 0 && <ProgressTracker frameworks={frameworks} />}

      <main className="app-main">
        <form className="idea-form" onSubmit={handleSubmit}>
          <label className="input-label" htmlFor="idea-input">Business idea or venture</label>
          <textarea
            id="idea-input"
            className="idea-input"
            value={idea}
            onChange={(e) => setIdea(e.target.value)}
            placeholder="Describe your business idea — include the market, target customer, and core value proposition…"
            rows={4}
            disabled={running}
          />
          <div className="form-footer">
            <span className="input-hint">The more specific you are, the sharper the analysis.</span>
            <button className="submit-btn" type="submit" disabled={running || !idea.trim()}>
              {running ? 'Analysing…' : 'Run Analysis'}
            </button>
          </div>
        </form>

        {error && <div className="error-banner">{error}</div>}

        {hasResults && (
          <div ref={resultsRef}>
            {doneFrameworks.map(f => (
              <section key={f.name} className="result-card">
                <div className="result-card-header">
                  <div>
                    <p className="result-card-eyebrow">Framework Analysis</p>
                    <h2 className="result-card-title">{f.name}</h2>
                  </div>
                  <div className={`score-badge score--${scoreClass(f.score)}`}>
                    <span className="score-value">{f.score}</span>
                    <span className="score-denom">/10</span>
                  </div>
                </div>
                <div className="result-card-divider" />
                <Markdown text={f.content} />
              </section>
            ))}

            {(summaryRunning || summary) && (
              <section className="summary-card">
                <div className="result-card-header">
                  <div>
                    <p className="result-card-eyebrow">Synthesis</p>
                    <h2 className="result-card-title">Strategic Summary</h2>
                  </div>
                </div>
                <div className="result-card-divider" />
                {summaryRunning && (
                  <p className="generating">Synthesising insights and generating recommendations…</p>
                )}
                {summary && <Markdown text={summary} />}
              </section>
            )}
          </div>
        )}

        {summary && (
          <button className="export-btn" onClick={exportPDF}>
            ↓ Export PDF
          </button>
        )}
      </main>
    </div>
  );
}
