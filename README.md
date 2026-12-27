<p align="center">
  <img src="./assets/brainbyte-logo.png" width="128" height="128" alt="BrainByte logo">
</p>

<h1 align="center">BrainByte</h1>

<p align="center"><strong>Where intelligence meets execution</strong></p>

<p align="center">
  A local, read-only coding agent built from scratch in JavaScript.
</p>

<p align="center">
  <img alt="Node.js 24" src="https://img.shields.io/badge/Node.js-24-28784D?logo=nodedotjs&amp;logoColor=white">
  <img alt="Ollama with Qwen 2.5 7B" src="https://img.shields.io/badge/Ollama-Qwen2.5%207B-3854BD">
  <img alt="Workspace access is read-only" src="https://img.shields.io/badge/Workspace-read--only-116B70">
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#how-the-agent-works">Architecture</a> ·
  <a href="#context-management">Context</a> ·
  <a href="#tests">Tests</a> ·
  <a href="#roadmap">Roadmap</a>
</p>

Ask BrainByte to find a file and explain its code. A local model chooses which tools to request. The JavaScript runtime validates each request, executes permitted operations inside `demo-app/`, and sends the results back to the model.

The current CLI can **list files, read source code, and answer follow-up questions** during a session. It cannot edit files, run shell commands, or restore a session after you exit.

## Quick start

Use [Node.js](https://nodejs.org/) with npm and [Ollama](https://ollama.com/download). The development setup uses Node.js 24.11.0 on macOS and [Qwen2.5 7B](https://ollama.com/library/qwen2.5:7b).

Start the Ollama app. If you run Ollama from a terminal instead, start `ollama serve` in a separate terminal. From the repository root, run the following commands.

```bash
npm ci
ollama pull qwen2.5:7b
node scripts/chat.mjs qwen2.5:7b
```

The first run needs network access to download dependencies, model weights, and the [Qwen tokenizer](https://huggingface.co/Qwen/Qwen2.5-7B-Instruct). The CLI sends chat requests to the local [Ollama chat API](https://docs.ollama.com/api/chat) at `http://localhost:11434/api/chat`.

### Try it

Enter these prompts one at a time.

```text
Find the file that implements arithmetic operations.
Read that file and explain which functions it exports.
Which of those functions would I use to calculate 6 times 7?
/exit
```

In the demo workspace, `calculator.js` exports `add` and `multiply`. Check the tool trace for a successful `read_file` call before trusting an explanation of the file. Model responses can vary.

## How the agent works

```mermaid
flowchart TD
    A[User message] --> B[Conversation history]
    B --> C[Select complete turns within budget]
    C --> D[Call the model]
    D --> E{Valid response?}
    E -->|No| F[Report failure]
    E -->|Yes| G{Tool calls?}
    G -->|No| H[Return the answer]
    G -->|Yes| I[Validate and dispatch tools]
    I --> J[Append tool results to history]
    J --> B
    D -->|Call limit reached| K[Report recorded progress]
    I -->|Tool limit reached| K
```

The caller injects the model client and, for the CLI, a context builder. This lets the regression suite exercise the same agent loop with scripted model responses and real file tools.

### Workspace tools

| Tool | Example arguments | Result |
| --- | --- | --- |
| `list_files` | `{"directory":"."}` | Workspace-relative file paths and a truncation flag |
| `read_file` | `{"filePath":"calculator.js"}` | The relative path and source text |

The dispatcher checks the tool allowlist and validates arguments with AJV before execution. Tools run sequentially, so a later model request can use the results of an earlier one.

The workspace allows `.js`, `.mjs`, `.cjs`, `.ts`, `.jsx`, and `.tsx` files. Reads are capped at 16 KiB. Discovery skips hidden entries, `node_modules`, and symlink entries, with limits on depth, results, and scanned entries.

> **Workspace boundary**  
> These checks operate inside the application. Use a dedicated demo directory without secrets. Treat file contents as untrusted input. The current implementation does not provide OS-level isolation.

### Execution limits

| Control | Behavior per agent run |
| --- | --- |
| Model calls | Up to 6 attempts, including retries |
| Tool execution | Up to 10 attempted dispatches, including failures |
| Transient errors | Up to 3 attempts per request with exponential backoff, subject to the remaining model budget |
| Duplicate requests | Skip repeated tool names with identical serialized arguments within a run |
| Budget exhaustion | Stop and report recorded progress without another model call |

## Why the stopping rule matters

In one experiment, I limited the agent to a single tool call. It used that call to list the workspace. A final model request then described `subtract` and `divide` in `calculator.js`, even though the agent had never read the file.

BrainByte now builds its budget-exhaustion report from recorded tool results. A successful directory listing proves the file exists. It says nothing about which functions the file exports.

**A normal response can still be wrong.** The `COMPLETED` state means the agent accepted a final response. Verifying that every file-specific claim is supported by a successful read remains open work.

## Context management

The CLI keeps the full conversation in memory. Before each model request, the context builder groups messages by user turn and estimates the token count of the formatted prompt, including tool schemas. It drops the oldest complete turns until the request fits. This keeps assistant tool calls together with their results.

System messages and the current turn stay in the request. If those alone exceed the target, context preparation fails before the model call.

| Development setting | Tokens |
| --- | ---: |
| Observed Ollama context window | 4,096 |
| Reserved for output in the budget calculation | 1,024 |
| Target input budget | 3,072 |

### Measurements from local experiments

| Experiment | Observation |
| --- | --- |
| Same prompt with and without tools | The Hugging Face template produced 23 tokens without tools and 298 with both tools. |
| Same request measured by two systems | The local estimate was 298 tokens. Ollama reported 242 through `prompt_eval_count`. |
| Trimming with a 350-token test budget | Six messages totaling 937 estimated tokens became two messages totaling 298. The original history retained all six. |

These are individual runs. The 56-token difference is not a fixed correction factor. Use `ollama ps` while the model is loaded to check the context window on your machine.

## Tests

Run these commands from the repository root.

```bash
# Agent control flow with a mock model and real file tools
node --test scripts/test-agent-engine.mjs

# Workspace access and file discovery
node scripts/test-read-file.mjs
node scripts/test-list-files.mjs

# Local token estimation and sliding-window checks
node scripts/test-context-manager.mjs

# Compare the estimate with a live Ollama response
node scripts/test-token-counter.mjs

# Code quality
npm run lint
```

The engine suite covers tool sequencing, duplicate requests, invalid responses, execution limits, and request failures. It checks orchestration. Evaluating the factual accuracy of generated answers is a separate task.

## Code map

| Entry point | Responsibility |
| --- | --- |
| [`scripts/chat.mjs`](./scripts/chat.mjs) | Interactive CLI, model selection, and session history |
| [`src/agent/run-agent.mjs`](./src/agent/run-agent.mjs) | Agent loop, execution state, budgets, and termination |
| [`src/llm/ollama-client.mjs`](./src/llm/ollama-client.mjs) | Ollama requests, timeouts, and usage metrics |
| [`src/tools/`](./src/tools/) | Tool registry, dispatcher, schemas, and workspace checks |
| [`src/utils/token-counter.mjs`](./src/utils/token-counter.mjs) | Tokenizer caching and chat-template token estimates |
| [`src/utils/context-manager.mjs`](./src/utils/context-manager.mjs) | Turn grouping and context selection |
| [`src/utils/retry.mjs`](./src/utils/retry.mjs) | Bounded retries and backoff |

## Troubleshooting

- **Connection refused** — Start Ollama and run `ollama list` to verify the service is reachable.
- **Model unavailable** — Run `ollama pull qwen2.5:7b`. The CLI currently maps this model to `Qwen/Qwen2.5-7B-Instruct` for token estimation.
- **Context preparation failed** — Check the tokenizer download, the configured model ID, and the token count of the current turn. A large tool result can exceed the budget even after older turns are removed.

## Roadmap

- [ ] Add task summaries, JSONL history, session restoration, and pause/resume.
- [ ] Add code search, controlled edits, test execution, and Git diff review.
- [ ] Integrate the Model Context Protocol (MCP).
- [ ] Build a streaming interface with Next.js and TypeScript.
- [ ] Evaluate task completion and whether answers match the available evidence.

---

Built by **Vinay Garg**.
