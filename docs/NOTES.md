# Kairo — XAUUSD chart with Gemini & Claude built in

A desktop gold charting workstation. You chart and draw. Gemini (Helium, Carbon, Neon, Flash Lite) or Claude (Opus 5.6, Sonnet 5.5, Haiku 5.5) sits in the right-hand chat panel, reads the chart, draws on it, scans timeframes, runs backtests and sets alerts.

- **Desktop app:** `desktop\Kairo.exe` (the desktop and Start Menu shortcuts point to it) is a branded copy of the Electron runtime. Its `resources\app` loads `electron-main.cjs`, which starts the server in-process. In dev, `npm run app` works too. To rebuild the icon, run `electron build/make-icon.cjs`, then rcedit `desktop/Kairo.exe --set-icon build/icon.ico`. For a clean install (new folder, new shortcuts, data untouched) run `tools/install.ps1`. To make a fresh exe with the version from package.json, run `tools/build-exe.ps1` (it swaps the exe in, starts it, and restores the old one if that fails). After an Electron upgrade, recopy `node_modules/electron/dist` into `desktop/` and rename it.
- **Installer:** `npm run dist` (electron-builder, settings in package.json). The installed copy sets `KAIRO_INSTALLED` and `KAIRO_DATA` (AppData) in electron-main.cjs, makes no shortcuts of its own, starts with automatic briefings off, and reaches Claude through `claude-access.mjs` (API key and the computer's Claude Code; the Claude program is not shipped). Build from a fresh clone so nothing local is packed.
- **Dev / browser:** the `kairo` preview config (port 4380), or `npm start`.
- **Prices:** live candles come from the Binance XAUUSDT perpetual (websocket, no key). That contract trades a few dollars above spot, so the server measures the **basis** (perp minus Swissquote spot mid) and subtracts it. Candles then match spot XAU/USD (OANDA/TradingView). The legend shows "spot-matched". When spot is closed (weekends), the basis measured at spot's last close is kept. Set `"priceMode":"perp"` in `data/state.json` to get raw perp prices.
- **In-app chat (Gemini & Claude):** `kairo-tools.mjs` holds the shared model catalog, system prompt, and chart/desk tool definitions so both providers drive Kairo identically.
  - **Gemini (`gemini-agent.mjs`):** runs via the official `@google/genai` SDK (`gemini-helium`, `gemini-4-carbon`, `gemini-4-neon`, `gemini-3.5-flash-lite`) with streaming text, live thinking summaries, native multimodal chart screenshots, and full tool calling. Add a `GEMINI_API_KEY` env var or paste your key via the **Keys** button in the chat header (stored locally in gitignored `data/secrets.json`).
  - **Claude (`agent.mjs`):** runs via the Claude Agent SDK on this computer's Claude Code sign-in (no file or shell access). If the sign-in has expired, run `claude auth login`, or paste a `claude setup-token` / API key in the Keys menu.
  - **Model switching & briefings:** switch models mid-chat (recent conversation context carries over to Gemini), and auto briefings use your selected model. The open chat and model choice are stored in `data/chat.json` and `data/chats/`.
- **Workspace:** grouped drawing tools; chart types (candles, hollow, Heikin Ashi, bars, line, area); indicators; smart-money overlays; undo/redo; bar replay (← → Space); a bar-close countdown; range buttons; go-to-date; log/auto scale; and right-hand panels for Claude, Analysis, Scanner, Alerts and the Object tree.
- **State:** `data/state.json` holds drawings, indicators, toggles and alerts. Screenshots go to `data/shots/`.
- **Chart library:** TradingView Lightweight Charts 5 (Apache-2.0; the attribution logo must stay).

- **Paper trading** (`paper.mjs`): a simulated account (default $10,000, 1 lot = 100 oz) that fills at the live spot-matched price, only while spot gold is open. Stops and targets trigger on live ticks. Claude's orders arrive as **proposals** that you approve or reject, in the chat or in the Trading panel. Log: `data/paper.log`.
- **Backtest panel**: 6 gold intraday setups on up to 20,000 real bars, with costs. Shows stats, an equity curve, a 1,000-run stress test and a clickable trade list; trades can be drawn on the chart.
- **Custom indicators**: JavaScript scripts (written by Claude or by you) run in a sandboxed Web Worker (`public/lib/script-worker.js`, network APIs removed, 2 s timeout). API: candles, open/high/low/close/volume/time, ta.*, plot(), mark().
- **Chat history**: each conversation is a file in `data/chats/`. You can switch, pin, rename and delete them from the chat title menu.

- **MetaTrader package:** `pylib/` holds the MetaTrader5 Python package and mt5.mjs points `PYTHONPATH` at it. Do not install it with pip from inside Claude: that goes to an AppData only Claude sees.
- **Desk engine** (`desk.mjs`): its panel is gone, the work behind it still feeds the chat, alerts and the ticket. Three parts:
  - **When to trade:** live status (prime, ok, quiet, caution, avoid or closed) built from the session, high-impact news windows (±30 min, ForexFactory), the daily close, Friday and Monday, the holiday season and 15m volatility against its 30-day median. Includes a 24-hour timeline in Sri Lanka time and headlines from Google News and FXStreet RSS.
  - **Ideas:** auto briefings run before London (06:45 UTC), before New York (13:00 UTC), 30 min before high-impact USD news, and at the Sunday reopen; there is also a "Brief me now" button. Each one is a separate, read-only Claude run that returns an idea card (verdict, bias, window, trigger, levels, invalidation, confidence). Turn it off with "Automatic briefings" in the notification settings (bell).
  - **Playbook:** Claude searches the web and GitHub (WebSearch/WebFetch, with web content treated as data), re-implements each strategy as sandboxed JavaScript using `signal(i, "long"|"short", stop, target?)` and backtests it on real gold history (`simulate()` in analysis.js). Strategies are ranked by profit factor and labelled Holds up, Marginal or Fails. Stored in `data/playbook.json` and `data/ideas.json`.

- **Alerts** (`notify.mjs`): one hub that stores alerts, pushes them to the app (a bell with a notification center, toasts and a soft chime) and shows them as Windows notifications through Electron. Closing the window hides Kairo to the tray so alerts keep coming; quit from the tray menu, which also has "Start with Windows".
  - **Monitors** run every minute on real data: trade and HOLD window changes, high-impact news at 60 and 15 min and at release, price reaching a briefing's setup zone, invalidation, first target, big 15m moves (over 2× normal), and London breaking the Asia range.
  - **Live playbook signals:** setups with profit factor ≥ 1.15 over 30+ trades, run on each closed candle.
  - **Other sources:** price alerts, watches, paper fills and Claude's proposals.
  - **Preferences:** per alert type, sound, Windows notifications on or off, quiet hours (urgent alerts still get through).
- **Decision engine** (`confluence.mjs`): scores long against short 0–100 from structure on 5 weighted timeframes, range location, sweeps, order blocks and FVGs, RSI stretch and live playbook signals, then scales by tradability. Strong conviction (60+) sends an alert.
- **Automatic decisions:** a prime window opening, a playbook signal, an Asia-range break or strong confluence triggers a Claude briefing (at most 6 a day, 40 min apart). A "trade-ready" decision with levels becomes a paper proposal you approve.

- **Live data:** Binance split its futures streams, so trade and candle streams must use `wss://fstream.binance.com/market/ws/...` (or `/market/stream`). The old `/ws/` address connects but sends nothing. The page streams candles plus every trade (`onTrade`), and the server streams trades for alerts and paper trading.
- **Nasdaq (NAS100):** `marketOf()` in `public/lib/analysis.js` holds everything that differs per market. Nasdaq is Binance `QQQUSDT` trades x `state.nasScale`. `measureNas` (server.mjs) gets that factor by comparing the same minutes of QQQ and Yahoo `NQ=F` (delayed about 10 min, which does not matter), every 5 min. When futures roll to a new contract (quarterly) the factor can jump about 1%, so the chart rescales and old levels/alerts shift. Paper lot = $1 per point. Ideas and proposals store their `symbol`; old ones without it are gold.
- **Looks:** the VS Code look is `public/vscode.js` + `vscode.css`. It moves the existing elements into a VS Code layout, so ids and handlers stay the same. Panels open in the left side bar and chat stays on the right. `localStorage.kairoLook = 'classic'` gives the old look (File menu or gear; the classic look has a button in the bottom bar to come back).
- **Per-chart memory:** `S.charts[symbol]` (state.json `charts`) holds timeframe, type, indicators, overlays, scripts on/off, scale, marks and zoom per timeframe. `remember()` / `recall()` / `applyView()` in app.js. Drawings, alerts and undo are per market too. Never write a chart setting to a place shared by all markets.
- **Chart loading:** `barCache` keeps opened charts in memory; `loadData` shows a cached chart at once and heals the gap, otherwise the old chart fades out (`#chartWrap.cold`) and the new one eases in (`.enter`). Hovering a market or timeframe, and idle time, prefetch. `glideTo` moves the view smoothly. Any async chart work must check `loadGen` before touching `S.full`. Fonts: `--ui` / `--mono` in styles.css and `UI_FONT` / `NUM_FONT` in app.js must match.
- **Processes:** the server runs in its own Electron utility process (`server-host.mjs`, started and restarted by electron-main.cjs), so calculations cannot freeze the window. Do not import server.mjs in the main process. `tools/smoothness.mjs` measures real dragging (start Kairo.exe with `--remote-debugging-port=9333`); `mouseStuck` must stay under 80 ms.
- **Live scoreboard** (`scoreboard.mjs`, `/api/board`, saved in `data/scoreboard.json`): records every signal of a strategy that passed its test, with the backtest's own rules, and compares live with old results after 30 finished signals. The verdict rule was fixed before the first result; do not tune it. Changed strategy code starts a new run.
- **Small setups:** two 5m strategies in the Playbook with `small: true` (gold stretch fade, Nasdaq trend pullback; 2R, out after 2 hours). Tested 42 rule sets per market over 9 months, chosen on the older 60%: none was proven after spread, so they are labelled Not proven and need 100 live results plus a clear profit. The running one is drawn by `drawSmall`.
- **TradingView look (2.7.0, default):** `public/lib/tv.js` + `public/tv.css`: white chart, green/black candles, TradingView-style drawings, more tools (brush, curve, polyline, rotated rectangle, price/date range, arrow marks), floating favourites bar (star a tool in its menu) and a toolbar for the selected drawing. View menu or right-click switches back to the dark chart (`localStorage.kairoChart`). Overlay colours go through `ink()` so dark-theme colours stay readable.
- **Full check (3.10.0):** `alerts.mjs` (price alerts, also finds hits from while Kairo was closed) and `guard.mjs` (who may use the server, size and number checks) are their own files with tests. Closed panels do no work (`paneOn` / `drawPane`). The chart always keeps at least 560 px: `widths()` in vscode.js shrinks the chat and sidebar first. Forex without MetaTrader 5 shows a card with an Open button (`noFeed`), keeps the candles on screen if there are any, and starts again by itself. Today's change comes from one place, `brokerDay` or `exchangeDay` in server.mjs; the page never works out its own.
- **Chat (3.9.0):** each chat answers by itself (`runs` in `agent.mjs`), so you can open another one meanwhile. Stop is instant. After a restart or lost connection the panel reads the chat again (`resumeChat`) and `end` repairs missing pieces. Changing the AI passes on what was said (`missed`). Model menu: `public/models.js`.
- **Antigravity look (3.7.0, default):** `public/agy.css` plus the `AGY` branches in `vscode.js`. Sidebar, chat, then the chart with markets as pill tabs. Colours, shadows and motion are Antigravity's own dark-theme values. Greys in the other stylesheets are `var(--gNN,#hex)` so a look can retint them. Settings (bottom left) switches looks and the dark or white chart.
- **New chat panel (3.6.0):** text types in smoothly, thinking shows live and folds away, steps spin then tick, alerts Kairo sends itself are a small card, and you can queue the next question while one is being answered.
- **Live alerts (3.5.0):** the setups that held up in the test are watched on the broker's closed 15-minute candles. Each alert is reviewed by Claude, then followed on real 1-minute candles to a score; the score is split by what Claude said. Nothing is traded.
- **Day-trading tools (3.4.0):** stop and target in pips with pip value and a news warning on the order ticket; a clock for the four forex sessions; and a setup test that runs every strategy on all pairs and gold, keeping only those that made money in both halves of the history.
- **Tick by tick (3.3.0):** the candle, SELL/BUY and price move with each broker tick as in MetaTrader, with a red ask line.
- **Forex reliability and facts (3.2.0):** two MetaTrader bridges (prices never wait on history), requests queued in Kairo, and a "Pairs now" table (trend on 15m/1h/4h/day, share of the usual daily range already used, news soon).
- **Forex (3.1.0):** 12 pairs live from MetaTrader 5 (5-decimal prices, spread in pips, dollar value per pair), pair flags and forex weekend hours. BTC and ETH left the default watchlist. Forex needs MetaTrader 5 open: there is no other source for it.
- **MetaTrader 5 feed (3.0.0):** `mt5_bridge.py` (read-only, no order calls; needs Python + the MetaTrader5 package) + `mt5.mjs`. While the terminal is open, gold, silver and Nasdaq (USTEC) candles, price and spread come from the user's broker (now a MetaQuotes demo); closed terminal = old feeds. BTC, ETH and big-trade marks stay on Binance. `state.dataSource: "exchange"` turns it off. Broker clock is EET (converted in the bridge).
- **Live candle (2.9.1):** in the TradingView look it jumps straight to each new price (no glide), as TradingView does.
- **Zoom and move (2.9.0):** `public/lib/zoom.js`, as on TradingView: drag or two-click box zoom with a Zoom out button, − + ‹ › reset buttons near the bottom of the chart, a jump-to-latest arrow, wheel keeps the right edge (Ctrl+wheel keeps the candle under the mouse). Keys: Ctrl+↑/↓ zoom, ←/→ one candle, Ctrl+←/→ further, Alt+R reset, Alt+Shift+→ latest. Rectangle moved to Alt+Shift+R. 2.8.0 matched the default drawing styles to the user's own TradingView (`DEF` in `tv.js`).
- **Order flow** (`flow.mjs`, `/api/flow`, saved in `data/flow-*.json`): Binance trades only. Big trades = the 100 largest orders of 24 hours; buy and sell by price (eye menu); Delta indicator. Every trade number is counted once; holes are listed in `gaps` and filled from history, newest first. On 156 past London Breakout trades, delta agreeing or not made no real difference.
- **Evidence engine** (`public/lib/evidence.js`, no AI, tested): `levels()` finds prices from 4 timeframes and counts how often they held; `odds()` compares now with 120 similar past moments and checks itself on unseen data (it says "about even" when there is no edge, which is most of the time); `planTest()` replays the plan rules over 90 days per market; `read()` turns it into one headline. The server refreshes it (`getRead`, event `read`) and the AI starts from it (`market_read`). Never tune these rules until a market looks good: that is fooling the user. A market where the plan loses must show "wait".
- **AI answers:** `show_plan` makes the plan card (levels checked by `checkPlan`) and draws the one current plan (`planDraw`, ids `plan-`). The AI keeps at most 8 other drawings. `effortFor` picks how hard to think.
- **Chart bar:** `HUD` (localStorage `kairoHud`), eye button, key H. Right-side labels go through `tag()` so they never overlap.
- **Trading rules that must stay true** (`npm test` checks them): session times come from `dayTimes()` in analysis.js (London 08:00 London, US cash 09:30 New York; never fixed UTC hours); the trading day of gold and Nasdaq starts 18:00 New York, so Monday's previous day is Friday; paper trades buy at the ask and sell at the bid, and risk above the account limit is refused; ideas are scored only on candles after they were made, and repeats of one trade count once; a gap through a stop fills at the gap.
- **Saving:** `safe-json.mjs` writes a temp file and swaps it in, keeps a `.bak`, and finishes pending saves on exit. Use `saveSoon` / `loadJson` for new data files.
- **Text questions:** use `askText()`. Electron has no `prompt()`.
- **Self-healing data:** gaps in the last 120 candles are found every 10 s and refetched (`findHole`, `healGap`). After sleep, going offline, or an event-stream reconnect, the page refreshes every panel (`wakeUp`, `refreshAllPanels`).
- **Smoothness and cost:** `public/lib/smooth.js` handles in-place panel updates (`morph`), number rolls (shared 30 fps ticker) and the candle glide. The overlay canvas redraws only when `requestOverlay()` is called and its signature changed. Never put colour transitions or infinite CSS animations on ticking elements: each one repaints the whole window at the monitor's refresh rate.
- **Track record:** ideas with an entry, stop and target are replayed on real 5m candles (`evaluateIdeas` in desk.mjs), with the stop assumed first and the spread charged. Results reach the AI through the `track_record` tool.
- **Tools:** `tools/restart.ps1` restarts the desktop app cleanly (it waits for the old process to exit first; otherwise the single-instance lock rejects the new one). `node cli.mjs selftest` runs the full feature test in the open window and restores your setup. Logs: `data/startup.log`, `data/crash.log`, `data/briefing.log`.

## Driving it (for Claude)

```
node cli.mjs <command> [json | key=value ...]
```

Times accept unix seconds or ms, ISO strings, `"last"`, or **relative bars**: `-20` means 20 bars ago and `10` means 10 bars into the future. Points are `{time, price}` or `[time, price]`.

| Command | Args | Notes |
|---|---|---|
| `ping` | | server + page alive |
| `state` | | symbol, tf, price, visible range, drawings, indicators |
| `candles` | `n` | last n candles of the open chart |
| `visible` | | candles in view |
| `analyze` | | bias, structure, last BOS/CHoCH, zones, RSI/ATR/EMAs, key levels |
| `smcData` | `n` | raw events, active OBs, open FVGs, sweeps, EQH/EQL, sessions |
| `analyzeTf` | `symbol tf` | server-side, works without the page |
| `scan` | `symbols[] tfs[]` | multi-timeframe scan; shows in the Scan tab |
| `symbol` / `tf` | `symbol` / `tf` | switch (XAUUSD and GOLD map to XAUUSDT) |
| `draw` | drawing, or `items:[...]` | returns ids |
| `update` / `remove` | `id` (+fields) / `id` or `ids` | |
| `clear` | `by: claude \| you \| all` | |
| `indicator` | `action add\|remove\|clear, name, params` | ema sma vwap bb volume rsi macd atr |
| `smc` | `structure swings ob fvg sweeps eq pd levels sessions all swingLen` | booleans |
| `note` | `title text` | toast on the chart |
| `chartType` | `type` | candles hollow heikin bars line area |
| `replay` | `time` / `action: step n` / `action: exit` | bar replay |
| `panel` | `panel` | chat analysis scan alerts objects |
| `mark` / `clearMarks` | `time dir up\|down text` | candle markers |
| `goto` / `zoom` / `fit` | `time bars` / `from to` or `bars` | |
| `alert` / `alerts` / `removeAlert` | `price cond cross\|above\|below note` | server-side, live trades |
| `screenshot` | `name` | PNG path returned. Read it to see the chart |
| `watchlist` | `set` / `add` | |
| `reload` | | reload page after code edits |

Drawing types: `hline{price}`, `vline{time}`, `trend` / `ray` / `extended` / `arrow` (2 points), `path` (n points, projected move), `rect{top,bottom,from,to, extend:"right"}`, `fib` (2 points: from → to), `text`, `marker{dir}`, `circle`, `measure`, `long` / `short{entry,sl,tp,time,endTime}`.
Common fields: `color, width, style: solid|dashed|dotted, text, id`. Claude's drawings default to gold.
