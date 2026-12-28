"""Read-only bridge from a running MetaTrader 5 terminal to Kairo. JSON lines on stdin and stdout.

Kairo runs it twice: 'live' sends prices, 'history' answers candle requests, so a long first download never freezes prices.
It only ever reads prices and candles. There is no order, position or account-changing call in this file.
It never starts the terminal and never passes a login: it uses the terminal you already have open.
"""
import datetime as dt
import json
import queue
import subprocess
import sys
import threading
import time

import MetaTrader5 as mt5

# Kairo symbol -> names a broker may use for it
NAMES = {
    'XAUUSDT': ['XAUUSD', 'GOLDm', 'XAUUSDm'],
    'XAGUSDT': ['XAGUSD', 'SILVER', 'XAGUSDm'],
    'QQQUSDT': ['USTEC', 'NAS100', 'US100', 'USTECH100M', 'NAS100m'],
}
TF = {'1m': 'M1', '3m': 'M3', '5m': 'M5', '15m': 'M15', '30m': 'M30', '1h': 'H1', '2h': 'H2', '4h': 'H4', '6h': 'H6', '8h': 'H8', '12h': 'H12', '1d': 'D1', '1w': 'W1'}
for pair in ['EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD', 'USDCAD', 'USDCHF', 'NZDUSD', 'EURJPY', 'GBPJPY', 'EURGBP', 'AUDJPY', 'EURAUD']:
    NAMES[pair] = [pair, pair + 'm', pair + '.a', pair + '.r']
found, watched, last_tick, last_bar, days = {}, {}, {}, {}, {}


def out(msg):
    sys.stdout.write(json.dumps(msg, separators=(',', ':')) + '\n')
    sys.stdout.flush()


def offset(utc):
    """Hours the broker clock is ahead of UTC (European summer time rule, checked against its gold history)."""
    year = dt.datetime.fromtimestamp(utc, dt.timezone.utc).year
    def last_sunday(month):
        d = dt.datetime(year, month, 31, 1, tzinfo=dt.timezone.utc)
        return (d - dt.timedelta(days=(d.weekday() + 1) % 7)).timestamp()
    return 3 if last_sunday(3) <= utc < last_sunday(10) else 2


def to_utc(server, tf):
    if tf in ('1d', '1w'):
        return int(server)  # a day keeps its date
    return int(server - offset(server - 7200) * 3600)


def to_server(utc):
    return int(utc + offset(utc) * 3600)


DEEPEST = {'12h': 5000, '1d': 3000, '1w': 1000}
HISTORY = sys.argv[1:] == ['history']


def terminal_running():
    r = subprocess.run(['tasklist', '/FI', 'IMAGENAME eq terminal64.exe', '/NH'], capture_output=True, text=True, stdin=subprocess.DEVNULL, creationflags=0x08000000)
    return 'terminal64.exe' in r.stdout


def connect():
    if mt5.terminal_info() is None:  # not attached yet, or it was closed: only ever attach to a terminal that is open
        if not terminal_running():
            return {'ok': False, 'why': 'MetaTrader 5 is not open'}
        if not mt5.initialize():
            return {'ok': False, 'why': 'MetaTrader 5 did not answer'}
    t, a = mt5.terminal_info(), mt5.account_info()
    if t is None or not t.connected:
        return {'ok': False, 'why': 'MetaTrader 5 is not connected to the broker'}
    for sym, names in NAMES.items():
        if sym not in found:
            for n in names:
                if mt5.symbol_info(n) is not None and mt5.symbol_select(n, True):
                    found[sym] = n
                    break
    return {'ok': True, 'server': a.server if a else None, 'demo': bool(a and a.trade_mode == 0), 'symbols': found, 'path': t.path}


def rows(r, tf):
    return [{'time': to_utc(int(x['time']), tf), 'open': float(x['open']), 'high': float(x['high']), 'low': float(x['low']), 'close': float(x['close']), 'volume': int(x['tick_volume'])} for x in r]


def bars(sym, tf, count, end=None):
    name, code = found[sym], getattr(mt5, 'TIMEFRAME_' + TF[tf])
    count = max(1, min(int(count), DEEPEST.get(tf, 40000)))  # decades of daily history take 20+ seconds to download
    for attempt in range(3):  # the first request of a timeframe can arrive before the terminal has the history
        if end:
            r = mt5.copy_rates_from(name, code, to_server(end / 1000), count)
        else:
            r = mt5.copy_rates_from_pos(name, code, 0, count)
        if r is not None and len(r):
            return rows(r, tf)
        time.sleep(0.4 * (attempt + 1))
    raise RuntimeError('no candles: ' + str(mt5.last_error()))


def emit():
    for sym, name in found.items():
        k = mt5.symbol_info_tick(name)
        if k is None or k.bid <= 0:
            continue
        day = days.get(sym)
        if day is None or time.time() - day[0] > 2:  # today's open, high and low (the forex day starts at 17:00 New York)
            d = mt5.copy_rates_from_pos(name, mt5.TIMEFRAME_D1, 0, 1)
            day = days[sym] = (time.time(), (float(d[0]['open']), float(d[0]['high']), float(d[0]['low'])) if d is not None and len(d) else (None, None, None))
        key = (k.time_msc, k.bid, k.ask, day[1])
        if last_tick.get(sym) != key:
            last_tick[sym] = key
            out({'ev': 'tick', 's': sym, 'bid': k.bid, 'ask': k.ask, 't': k.time_msc - offset(k.time - 7200) * 3600000, 'o': day[1][0], 'h': day[1][1], 'l': day[1][2]})
    now = time.time()
    for (sym, tf), until in list(watched.items()):
        if until < now:
            watched.pop((sym, tf), None)
            continue
        r = mt5.copy_rates_from_pos(found[sym], getattr(mt5, 'TIMEFRAME_' + TF[tf]), 0, 2)
        if r is None or not len(r):
            continue
        two = rows(r, tf)
        if last_bar.get((sym, tf)) != two[-1]:
            last_bar[(sym, tf)] = two[-1]
            out({'ev': 'bar', 's': sym, 'tf': tf, 'bars': two})


def main():
    inbox = queue.Queue()

    def read():
        for line in sys.stdin:
            inbox.put(line)
        inbox.put(None)  # Kairo closed: stop

    threading.Thread(target=read, daemon=True).start()
    status, checked = {'ok': False}, 0.0
    while True:
        if time.time() - checked > 5:
            checked = time.time()
            was = status.get('ok')
            try:
                status = connect()
            except Exception as e:  # keep running: the terminal may come back
                status = {'ok': False, 'why': str(e)}
            if status.get('ok') and not was:  # connected again: send every price once, also of quiet markets
                last_tick.clear()
                last_bar.clear()
            out({'ev': 'status', **status})
        try:
            line = inbox.get(timeout=0.05 if HISTORY else 0.008)  # live: look for new ticks as often as Windows allows
        except queue.Empty:
            line = ''
        if line != '':  # one request per turn, so live prices keep flowing between long history downloads
            if line is None:
                mt5.shutdown()
                return
            try:
                m = json.loads(line)
                if m['op'] == 'watch' and m['symbol'] in found and m['tf'] in TF:
                    watched[(m['symbol'], m['tf'])] = time.time() + 30
                    last_bar.pop((m['symbol'], m['tf']), None)
                elif m['op'] == 'bars':
                    try:
                        out({'id': m['id'], 'bars': bars(m['symbol'], m['tf'], m['count'], m.get('end'))})
                    except Exception as e:
                        out({'id': m['id'], 'error': str(e)})
            except Exception as e:
                out({'ev': 'error', 'why': str(e)})
        if status.get('ok') and not HISTORY:
            try:
                emit()
            except Exception as e:
                out({'ev': 'error', 'why': str(e)})


if __name__ == '__main__':
    main()
