# Kairo

A desktop chart for day trading **forex, gold and Nasdaq**, with an AI chat that can read the chart and draw on it. Windows.

![Kairo: the chat on the left, the chart on the right](media/screenshot.png)

## What it does

- **Live charts.** Gold, silver and Nasdaq work out of the box. Forex pairs and broker prices come from your own MetaTrader 5.
- **Drawing tools** that behave the way chart traders expect: lines, boxes, positions, zoom, replay.
- **AI chat** (Claude or Gemini) that looks at the chart, marks levels, runs backtests and sets alerts.
- **Checks, not promises.** Setups are tested on real history with costs, then followed live so you can see whether they still work.
- **Paper trading** with a simulated account. Ideas from the AI wait for your approval.
- **Alerts** for prices, news and sessions, with Windows notifications.

Kairo never places real trades. The MetaTrader connection only reads prices.

## Install

You need [Node.js](https://nodejs.org) 22 or newer.

```powershell
git clone https://github.com/damsarachethiyaa-dev/kairo.git
cd kairo
npm install
powershell -ExecutionPolicy Bypass -File tools/install.ps1
```

The last step builds `desktop\Kairo.exe` and puts a shortcut on your desktop. To only try it in a browser, run `npm start` and open http://localhost:4380.

**Forex (optional):** install MetaTrader 5 and Python, keep MetaTrader open, and run this inside the folder:

```powershell
python -m pip install --target pylib MetaTrader5
```

**AI chat (optional):** for Claude, sign in once with `claude auth login` (Claude Code). For Gemini, add your key with the **Keys** button in the chat. Keys stay on your computer in `data/`, which git ignores.

## Not financial advice

Kairo is a study tool. Nothing it shows, including AI answers and test results, is advice to buy or sell, and past results do not predict future ones. Trading can lose money.

## More

- [How it works inside](docs/NOTES.md)
- [Credits](CREDITS.md)
- Licence: [MIT](LICENSE)
