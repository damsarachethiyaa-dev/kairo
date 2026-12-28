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

**[Download Kairo-Setup.exe](https://github.com/damsarachethiyaa-dev/kairo/releases/latest/download/Kairo-Setup.exe)** (Windows 10 or 11) and run it. The installer is not code-signed, so Windows may show a blue warning: choose **More info**, then **Run anyway**.

Gold, silver and Nasdaq charts work straight away. Your drawings, chats and keys are kept in `%APPDATA%\Kairo\data`, so updating or removing Kairo does not delete them.

**Forex (optional):** install MetaTrader 5 and [Python](https://www.python.org) (tick "Add to PATH"), keep MetaTrader open, and run:

```powershell
python -m pip install MetaTrader5
```

**AI chat (optional):** click the key button in the chat.

- **Gemini:** paste a key from [Google AI Studio](https://aistudio.google.com/apikey).
- **Claude:** paste an API key from [Claude Console](https://console.anthropic.com/settings/keys), and have [Claude Code](https://claude.com/claude-code) installed. API use is billed by Anthropic. The installed app does not use a claude.ai sign-in.

### Run from the code

You need [Node.js](https://nodejs.org) 22 or newer.

```powershell
git clone https://github.com/damsarachethiyaa-dev/kairo.git
cd kairo
npm install
npm start
```

Then open http://localhost:4380. `npm run dist` builds the installer into `dist/`. For forex from the code, install the MetaTrader5 package the same way as above.

## Not financial advice

Kairo is a study tool. Nothing it shows, including AI answers and test results, is advice to buy or sell, and past results do not predict future ones. Trading can lose money.

## More

- [How it works inside](docs/NOTES.md)
- [Credits](CREDITS.md)
- Licence: [MIT](LICENSE)
