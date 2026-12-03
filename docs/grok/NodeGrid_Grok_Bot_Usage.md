---
title: "NodeGrid Grok Bot Usage"
status: legacy
last_reviewed: 2026-12-03
tracks: []
---

# NodeGrid Grok Bot — Usage Guide & Examples

## How to Use the Grok Bot

1. Copy the entire contents of `NodeGrid_Grok_Bot_System_Prompt.md`.
2. Paste it as the **system prompt** / custom instructions for a Grok conversation (or use it as the opening message).
3. Then talk to it normally:

```
Create a graph that calculates the sum of numbers from 1 to 100 and prints the result.
```

```
Build a function that takes an array of numbers and returns the average. Then call it with [1,2,3,4,5] and plot the result.
```

```
Here's my graph JSON — fix the type error and make the layout cleaner: { ... }
```

## Example 1: Hello World + Counter

**User:** "Print Hello World, then count from 1 to 5"

**Expected output style:**

```json
{
  "version": 2,
  "activeGraphId": "main",
  "nextNodeId": 8,
  "nextVariableId": 1,
  "nextFunctionId": 1,
  "variables": [],
  "functions": [],
  "mainGraph": {
    "nodes": [
      {"id": 1, "type": "entry", "x": 80, "y": 200},
      {"id": 2, "type": "string_literal", "x": 80, "y": 340, "fields": {"value": "Hello World"}},
      {"id": 3, "type": "print", "x": 380, "y": 200},
      {"id": 4, "type": "forloop", "x": 680, "y": 200, "inputDefaults": {"first": 1, "last": 5}},
      {"id": 5, "type": "print", "x": 980, "y": 200}
    ],
    "connections": [
      {"fromNodeId": 1, "fromPin": 0, "toNodeId": 3, "toPin": 0},
      {"fromNodeId": 2, "fromPin": 0, "toNodeId": 3, "toPin": 1},
      {"fromNodeId": 3, "fromPin": 0, "toNodeId": 4, "toPin": 0},
      {"fromNodeId": 4, "fromPin": 0, "toNodeId": 5, "toPin": 0},
      {"fromNodeId": 4, "fromPin": 1, "toNodeId": 5, "toPin": 1}
    ]
  }
}
```

## Example 2: Fibonacci

**User:** "Fibonacci up to the 10th term, print each one"

The bot will produce a graph using variables (or pure data nodes + loops), `set_variable` / `get_variable`, a for-loop, and print nodes.

## Tips for Best Results

- Be specific about inputs, outputs, and side effects (print vs plot vs return value).
- Ask for user-defined functions when you want reusable pieces.
- After receiving JSON, open it in the real Nodegroid (`File ▸ Open Graph…`) and press ▶ Play to verify.
- Request "also generate the JavaScript" if you want to see the codegen output.

## Files Delivered

| File | Purpose |
|------|---------|
| `NodeGrid_Analysis.md` | Full technical analysis of the repository |
| `NodeGrid_Grok_Bot_System_Prompt.md` | Ready-to-use system prompt for the Grok Bot |
| `NodeGrid_Grok_Bot_Usage.md` | This usage guide + examples |

The Grok Bot is the conversational counterpart of Nodegroid: describe algorithms in plain English and receive importable, runnable graph JSON.
