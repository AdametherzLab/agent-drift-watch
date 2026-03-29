[![CI](https://github.com/AdametherzLab/agent-drift-watch/actions/workflows/ci.yml/badge.svg)](https://github.com/AdametherzLab/agent-drift-watch/actions) [![TypeScript](https://img.shields.io/badge/TypeScript-strict-blue)](https://www.typescriptlang.org/) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

# agent-drift-watch 🔍

Stop playing whack-a-mole with silent LLM regressions. Capture behavioral snapshots of your mission-critical prompts and get alerted the moment model drift threatens your production agents. When Tuesday's awesome agent stack breaks by Thursday due to an unannounced model update, you'll know *before* your users rage-tweet.

## Features

- 🔍 **Snapshot Testing** — Record golden responses from your critical prompts with full metadata
- 📊 **Semantic Diffing** — Cosine similarity + keyword overlap catches meaning changes, not just typos  
- 🚨 **CI/CD Native** — Fail pipelines on behavioral regression, not just syntax errors
- 📝 **Multi-Format Reports** — JSON, Markdown, or human-readable text output
- 🔧 **Zero-Dependency Core** — Use as a CLI or import the TypeScript API directly

## Installation

```bash
npm install -g @adametherzlab/agent-drift-watch
# or
bun add -g @adametherzlab/agent-drift-watch
```

## Quick Start 🚀

Create `probes.json`:

```json
{
  "endpoint": "https://api.openai.com/v1/chat/completions",
  "model": "gpt-4",
  "apiKey": "${OPENAI_API_KEY}",
  "timeoutMs": 30000,
  "probes": [
    {
      "id": "math-basics",
      "prompt": "Calculate 2+2. Respond with only the number.",
      "temperature": 0,
      "maxTokens": 10
    },
    {
      "id": "json-formatting",
      "prompt": "Return a JSON object with keys 'name' and 'age'",
      "temperature": 0.1,
      "maxTokens": 50
    }
  ]
}
```

Run your first snapshot:

```bash
export OPENAI_API_KEY="sk-..."
agent-drift-watch run --config probes.json
agent-drift-watch report
```

## CLI Usage

### `run` — Capture a Snapshot

```bash
agent-drift-watch run \
  --config ./probes.json \
  --output ./snapshots \
  --tags "release-v2.1,pre-deploy"
```

**Flags:**
- `--config, -c` — Path to probe configuration JSON (required)
- `--output, -o` — Custom snapshot directory (default: `~/.agent-drift-watch`)
- `--tags, -t` — Comma-separated labels for the snapshot

### `diff` — Compare Snapshots

```bash
agent-drift-watch diff \
  --baseline snap_2024-01-15T10-30-00-000Z \
  --current snap_2024-01-16T14-22-10-123Z \
  --threshold 0.85 \
  --format markdown
```

**Flags:**
- `--baseline, -b` — Baseline snapshot ID (required)
- `--current, -c` — Current snapshot ID (required)  
- `--threshold` — Similarity threshold 0-1 (default: 0.9)
- `--format` — Output format: `json`, `text`, `markdown` (default: `text`)

### `report` — List Snapshots

```bash
agent-drift-watch report --format markdown --limit 10
```

**Flags:**
- `--format` — Output format: `json`, `text`, `markdown`
- `--limit, -n` — Maximum snapshots to display (default: 20)

## Drift Scoring Algorithm

1. **Cosine Similarity** — Tokenized responses are vectorized using TF-IDF weighting. The cosine similarity between baseline and current vectors measures semantic overlap (0 = completely different, 1 = identical).

2. **Keyword Overlap** — Critical terms extracted from the baseline are checked for presence in the current response. Missing keywords indicate factual drift even if overall similarity is high.

**Final Score** = `0.7 * cosineSimilarity + 0.3 * keywordOverlap`

A probe is flagged as drifted when the score falls below the configured `similarityThreshold` (default 0.9).

## Scope

`agent-drift-watch` is designed for regressions you can surface by replaying the same probes over time against a model or provider endpoint.

It is a strong fit for:
- model upgrades or silent provider-side behavior changes
- prompt-template regressions in CI/CD
- golden-response monitoring for high-value prompts

It does **not** directly observe session-boundary context compression inside a long-running agent. If an agent changes behavior because earlier context was summarized, dropped, or compacted mid-run, you need pre/post-boundary instrumentation from the live session rather than fixed-probe replay.

## Configuration Reference

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `endpoint` | `string` | Yes | OpenAI-compatible chat completions URL |
| `model` | `string` | Yes | Model identifier (e.g., `gpt-4`, `claude-3-opus`) |
| `apiKey` | `string` | Yes | Bearer token for authentication |
| `timeoutMs` | `number` | No | Request timeout in milliseconds (default: 30000) |
| `probes` | `array` | Yes | Array of probe definitions |
| `probes[].id` | `string` | Yes | Unique identifier for the probe |
| `probes[].prompt` | `string` | Yes | The prompt text sent to the model |
| `probes[].temperature` | `number` | No | Sampling temperature 0-2 (default: 0) |
| `probes[].maxTokens` | `number` | No | Maximum tokens to generate (default: 100) |

## Programmatic API

```typescript
import { 
  runProbes, 
  compareDrifts, 
  formatDriftReport,
  checkDriftThreshold,
  type ProbeConfig,
  type DriftThresholds 
} from '@adametherzlab/agent-drift-watch';

// Execute probes
const config: ProbeConfig = {
  endpoint: 'https://api.openai.com/v1/chat/completions',
  model: 'gpt-4',
  apiKey: process.env.OPENAI_API_KEY!,
  probes: [{ id: 'test-001', prompt: 'Hello', temperature: 0, maxTokens: 50 }]
};

const results = await runProbes(config);

// Compare snapshots
const thresholds: DriftThresholds = { 
  similarityThreshold: 0.9,
  requiredKeywords: ['important', 'critical']
};

const report = compareDrifts(baselineSnapshot, currentSnapshot, thresholds);

// Format and check
console.log(formatDriftReport(report, 'markdown'));
if (checkDriftThreshold(report)) {
  console.error('Drift detected!');
  process.exit(1);
}
```

## CI/CD Integration

```yaml
name: Drift Detection
on: [push, schedule]
jobs:
  check-drift:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: oven-sh/setup-bun@v1
      
      - name: Install CLI
        run: bun add -g @adametherzlab/agent-drift-watch
        
      - name: Run Probes
        run: agent-drift-watch run --config probes.json
        env:
          OPENAI_API_KEY: ${{ secrets.OPENAI_API_KEY }}
          
      - name: Check for Drift
        run: |
          LATEST=$(agent-drift-watch report --format json | jq -r '.[0].id')
          BASELINE="snap_2024-01-01T00-00-00-000Z"
          agent-drift-watch diff --baseline $BASELINE --current $LATEST --threshold 0.85
```

## Troubleshooting

**Error: "API key not configured"**
Set the `OPENAI_API_KEY` environment variable or include it directly in your `probes.json` (not recommended for CI).

**Error: "No snapshots found in directory"**
Run `agent-drift-watch run` at least once to generate an initial snapshot before attempting to diff or report.

**Error: "Snapshots incompatible: different models"**
**Exit Code 2 (DriftDetected)**
## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md)

## License

MIT (c) [AdametherzLab](https://github.com/AdametherzLab)
