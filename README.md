# Logstream 50K (Lite) — Zero-Jank Virtualized Terminal

Vanilla HTML + CSS + JavaScript. No React, no TanStack Virtual, no UI libraries, no build step.
Open `index.html` (or serve the folder statically) and it runs.

**Live site:** _paste your deployed URL here_
**Screenshots / recording:** _add `screenshot.png` or a short screen recording here_

## Features
- 50,000 initial logs + a live stream of 25 logs/second, rendered through a fixed pool of DOM rows.
- `document.querySelectorAll('.log-row').length` never exceeds 60 (pool is capped, see Q1).
- Sticky auto-scroll that pauses the instant you scroll up, with a **Jump to Latest** button (shows how many new logs arrived).
- Level filter (INFO / DEBUG / WARN / ERROR) that applies to both history and incoming logs.
- Live keyword search with highlighted matches, `current / total` counter, **Next / Prev** (buttons, Enter, Shift+Enter).
- Optional regex mode (`.*` button) with invalid-pattern error handling.
- Stats bar: Total Logs, Filtered Count, Active DOM Nodes (a real `querySelectorAll` count), Pause / Resume stream.
- Memory cap: above 200,000 logs the oldest 10,000 are dropped and the scroll position is compensated so the reader doesn't jump.

## Files
| File | Role |
|---|---|
| `index.html` | Semantic terminal-dashboard layout |
| `style.css` | Dark theme, fixed 24px row height, `will-change: transform` on the row container |
| `generator.js` | Log source: `LogGenerator.initial(n)` and `LogGenerator.start(onBatch, rate)` |
| `app.js` | Virtualization, filtering, search, auto-scroll |

> `generator.js` is the only file that knows the log shape `{ id, ts, level, svc, msg }`.
> To use the official starter stream, adapt its output to that shape there.

## README Questions

### Question 01 — How do you update `.log-row` elements on scroll? Reuse a pool or re-render? How do you guarantee ≤ 60 nodes even when zooming out?

I **reuse a fixed pool**. `ensurePool()` creates `.log-row` nodes once with `makeRow()`
(four child `<span>`s each) and never destroys them while scrolling. On every scroll, `render()` does:

1. `start = floor(scrollTop / 24) - 4`, `end = ceil((scrollTop + viewportHeight) / 24) + 4`.
2. Moves the whole row container with one `transform: translateY(start * 24px)`; the full-height `#spacer` keeps the scrollbar accurate.
3. Re-points pool node `i` at `view[start + i]`, writing with `textContent` / text nodes only (no `innerHTML`, so no XSS). Each node remembers the key of what it displays (`row._k`), so unchanged rows aren't touched. Unused nodes get `display: none`.

**The 60-node guarantee has two layers:**
- `ensurePool()` sizes the pool as `Math.min(60, ceil(viewportHeight / 24) + 2*4 + 1)`, so it can never exceed 60.
- The viewport itself is capped in CSS (`.term { max-height: calc(24px * 50 + 40px) }`). Zooming out makes the window larger in CSS pixels, but the viewport stays at most 50 rows tall: 50 + 8 overscan + 1 = **59 nodes**. Zooming in only shrinks the pool. Rows are always a fixed height, so there is no overlap or drift.

### Question 02 — While 25 logs/sec arrive, how does your code tell me scrolling up from your own auto-scroll? How does "Next Match" compute the exact `scrollTop` when a level filter is on?

**Telling user scroll from my own scroll:** a `pinned` flag controls auto-scroll. Whenever code sets `scrollTop` (in `render()`, `gotoMatch()`, `trim()`) it records the resulting value in `progTop`.
- The `wheel` listener unpins immediately when `deltaY < 0`.
- The `scroll` listener checks `atBottom`: if true, it re-pins. Otherwise, if `scrollTop` differs from `progTop`, the move was the user's (scrollbar drag, keyboard, touch), so it unpins. Scroll events caused by my own writes match `progTop` and are ignored.
- While unpinned, incoming logs only grow the spacer and never touch `scrollTop`, so the view stays still. The Jump to Latest button shows `+N` new logs and re-pins on click.

**Next Match with a filter:** matches are stored as indices into `view` (the already level-filtered array), not into all logs. `recomputeView()` rebuilds `view` and `recomputeMatches()` whenever a filter or the query changes, and new incoming logs that pass the filter and match are appended incrementally. `gotoMatch()` then computes:

```
target = matches[matchPos] * 24 - (viewportHeight / 2 - 12)     // center the row
target = clamp(target, 0, view.length * 24 - viewportHeight)
```

Because it uses the filtered `view.length` and indices, the result is exact regardless of how many rows the filter hides.
