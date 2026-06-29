const Groq = require('groq-sdk');

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
const MODEL = 'llama-3.1-8b-instant';

(async () => {
  try {
    const { data: models } = await groq.models.list();
    console.log('Available Groq models:');
    for (const m of models) console.log(' -', m.id);
  } catch (err) {
    console.error('Could not list models:', err.message);
  }
})();

const ALL_FRAMEWORKS = [
  'SWOT', "Porter's 5 Forces", 'PESTEL', 'VRIO',
  'BCG Matrix', 'Stakeholder Analysis', 'Eisenhower Matrix',
];

async function call(prompt, maxTokens = 2048) {
  const res = await groq.chat.completions.create({
    model: MODEL,
    messages: [{ role: 'user', content: prompt }],
    max_tokens: maxTokens,
  });
  return res.choices[0].message.content;
}

function matchFrameworks(raw) {
  const tokens = raw
    .split(/[\n,]/)
    .map(t => t.replace(/^[-*\d.)]+\s*/, '').trim().toLowerCase())
    .filter(Boolean);

  const matched = [];
  for (const fw of ALL_FRAMEWORKS) {
    const key = fw.toLowerCase();
    if (tokens.some(t => t.includes(key) || key.includes(t))) {
      matched.push(fw);
    }
  }
  // Fallback if Gemini ignored the instruction entirely
  return matched.length >= 2 ? matched : ['SWOT', 'PESTEL', "Porter's 5 Forces"];
}

async function selectFrameworks(idea) {
  const text = await call(
    `Choose frameworks for this business idea. You MUST select exactly 4 frameworks from the list below — no more, no fewer.

Business idea: ${idea}
Available: ${ALL_FRAMEWORKS.join(', ')}

Reply ONLY with exactly 4 framework names separated by commas, nothing else. Example: SWOT,PESTEL,VRIO,BCG Matrix`,
    128,
  );
  console.log('[selectFrameworks] raw response:', text);
  const frameworks = matchFrameworks(text);
  console.log('[selectFrameworks] matched:', frameworks);
  return frameworks;
}

async function analyseFramework(framework, idea, previousResults) {
  const priorContext = previousResults.length
    ? '\n\nPrior analyses for context:\n' +
      previousResults.map(r => `### ${r.framework}\n${r.content}`).join('\n\n')
    : '';

  const text = await call(
    `Analyse this business using the ${framework} framework. Return the analysis directly with no preamble, no introduction, no role-playing. Start immediately with the analysis content.

Business idea: ${idea}${priorContext}

Be specific and actionable — avoid generic observations. Structure the output clearly.`,
  );
  console.log(`[analyseFramework:${framework}] response length: ${text.length}`);
  return text;
}

async function scoreOutput(framework, content, idea) {
  const text = await call(
    `Rate this ${framework} analysis 1–10 for depth, specificity, and actionability.

Business idea: ${idea}

Analysis:
${content}

Reply ONLY with JSON: {"score": <1-10>, "critique": "<one paragraph>"}`,
    300,
  );
  console.log(`[scoreOutput:${framework}] raw response:`, text);
  const stripped = text.replace(/```(?:json)?\s*/gi, '').replace(/```/g, '').trim();
  const match = stripped.match(/\{[\s\S]*\}/);
  if (!match) return { score: 7, critique: '' };
  try {
    return JSON.parse(match[0]);
  } catch (err) {
    console.error(`[scoreOutput:${framework}] JSON.parse failed:`, err.message);
    return { score: 7, critique: '' };
  }
}

async function reanalyseFramework(framework, idea, original, critique, previousResults) {
  const priorContext = previousResults.length
    ? '\n\nPrior analyses for context:\n' +
      previousResults.map(r => `### ${r.framework}\n${r.content}`).join('\n\n')
    : '';

  return call(
    `Improve this ${framework} analysis based on the critique below.

Business idea: ${idea}${priorContext}

Original analysis:
${original}

Critique:
${critique}

Produce a deeper, more specific, and actionable revised ${framework} analysis.`,
  );
}

async function generateSummary(idea, results) {
  const allAnalyses = results
    .map(r => `## ${r.framework}\n${r.content}`)
    .join('\n\n');

  return call(
    `You are a senior strategy consultant. Synthesise all framework analyses into a Strategic Summary.

Business idea: ${idea}

Analyses:
${allAnalyses}

Write a Strategic Summary with:
1. A brief synthesis paragraph
2. Exactly 5 numbered, specific, actionable recommendations — each with: what to do, why, and expected outcome.`,
  );
}

async function runAnalysis(idea, send) {
  send('status', { message: 'Selecting frameworks…' });
  const frameworks = await selectFrameworks(idea);
  send('frameworks_selected', { frameworks });
  console.log(`[runAnalysis] running ${frameworks.length} frameworks sequentially:`, frameworks);

  const results = [];

  for (let i = 0; i < frameworks.length; i++) {
    const framework = frameworks[i];
    console.log(`[runAnalysis] starting framework ${i + 1}/${frameworks.length}: ${framework}`);
    send('framework_start', { framework });

    try {
      let content = await analyseFramework(framework, idea, results);
      send('framework_scoring', { framework });

      const { score, critique } = await scoreOutput(framework, content, idea);

      if (score < 7) {
        send('framework_retry', { framework, score, critique });
        content = await reanalyseFramework(framework, idea, content, critique, results);
      }

      results.push({ framework, content, score });
      send('framework_done', { framework, score, content });
      console.log(`[runAnalysis] completed framework ${i + 1}/${frameworks.length}: ${framework} (score: ${score})`);
    } catch (err) {
      console.error(`[runAnalysis] framework "${framework}" failed:`, err.message);
      send('framework_error', { framework, message: err.message });
      // Continue to next framework — don't abort the whole analysis
    }

    if (i < frameworks.length - 1) {
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
  }

  if (results.length === 0) {
    throw new Error('All framework analyses failed — cannot generate summary.');
  }

  send('summary_start', {});
  const summary = await generateSummary(idea, results);
  send('summary_done', { summary, results });
}

module.exports = { runAnalysis };
