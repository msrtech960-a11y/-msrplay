'use strict';
// Pure Sync Control logic: getevent parsing, gesture reconstruction,
// coordinate scaling, adb input-text escaping. Unit-testable in Node.

// Parse `adb shell getevent -lp` output, find the touchscreen device
// (the one reporting ABS_MT_POSITION_X / ABS_MT_POSITION_Y) and its ranges.
function parseTouchDevice(text) {
  const blocks = String(text || '').split(/^add device \d+:/m).slice(1);
  for (const block of blocks) {
    const devMatch = block.match(/^\s*(\/dev\/input\/event\d+)/m);
    if (!devMatch) continue;
    const xMatch = block.match(/ABS_MT_POSITION_X[^\n]*?min\s+(-?\d+),\s*max\s+(-?\d+)/) || block.match(/ABS_X[^\n]*?min\s+(-?\d+),\s*max\s+(-?\d+)/);
    const yMatch = block.match(/ABS_MT_POSITION_Y[^\n]*?min\s+(-?\d+),\s*max\s+(-?\d+)/) || block.match(/ABS_Y[^\n]*?min\s+(-?\d+),\s*max\s+(-?\d+)/);
    if (xMatch && yMatch) {
      return {
        device: devMatch[1],
        minX: Number(xMatch[1]), maxX: Number(xMatch[2]),
        minY: Number(yMatch[1]), maxY: Number(yMatch[2]),
      };
    }
  }
  return null;
}

// One getevent -lt line, e.g.:
// [  1234.567890] /dev/input/event2: EV_ABS       ABS_MT_POSITION_X    000001f4
// [  1234.567890] /dev/input/event2: EV_KEY       BTN_TOUCH            DOWN
// [  1234.567890] /dev/input/event2: EV_SYN       SYN_REPORT           00000000
function parseEventLine(line) {
  const m = String(line || '').match(
    /\[\s*(\d+(?:\.\d+)?)\]\s+\S+:\s+(EV_\w+)\s+(\S+)\s+(\S+)/);
  if (!m) return null;
  const raw = m[4];
  let value;
  if (raw === 'DOWN') value = 1;
  else if (raw === 'UP') value = 0;
  else value = parseInt(raw, 16); // getevent prints hex; ffffffff = -1 unsigned
  if (Number.isNaN(value)) return null;
  return { time: Number(m[1]), type: m[2], code: m[3], value, raw };
}

function normalize(value, min, max) {
  if (max <= min) return 0;
  return Math.min(1, Math.max(0, (value - min) / (max - min)));
}

function scalePoint(norm, width, height) {
  return {
    x: Math.round(Math.min(1, Math.max(0, norm.x)) * (width - 1)),
    y: Math.round(Math.min(1, Math.max(0, norm.y)) * (height - 1)),
  };
}

const TAP_MAX_MOVE = 0.02;      // normalized distance
const LONG_PRESS_MIN_MS = 500;

// Feed parsed events; returns a gesture object on touch-up, else null.
// Gesture: { kind:'tap'|'longpress'|'swipe', x1,y1,x2,y2 (normalized 0..1), durationMs }
class GestureReconstructor {
  constructor(range) {
    this.range = range || { minX: 0, maxX: 32767, minY: 0, maxY: 32767 };
    this.reset();
  }
  reset() {
    this.active = false;
    this.pendingBegin = false; // DOWN seen, waiting first SYN_REPORT for point
    this.startTime = 0;
    this.start = null;
    this.last = null;
    this.curX = null;
    this.curY = null;
    this.slot = 0;
    this.maxMove = 0;
  }
  point() {
    if (this.curX == null || this.curY == null) return null;
    return {
      x: normalize(this.curX, this.range.minX, this.range.maxX),
      y: normalize(this.curY, this.range.minY, this.range.maxY),
    };
  }
  finish(time) {
    if (!this.active && !this.pendingBegin) { this.reset(); return null; }
    const end = this.last || this.start || this.point();
    const wasActive = this.active;
    const startTime = this.startTime;
    const start = this.start;
    const maxMove = this.maxMove;
    this.reset(); // curX/curY cleared: up-frame SYN_REPORT cannot phantom-begin
    if (!wasActive || !end || !start) return null;
    const durationMs = Math.max(0, Math.round((time - startTime) * 1000));
    if (maxMove <= TAP_MAX_MOVE && durationMs < LONG_PRESS_MIN_MS) {
      return { kind: 'tap', x1: end.x, y1: end.y, x2: end.x, y2: end.y, durationMs };
    }
    if (maxMove <= TAP_MAX_MOVE) {
      return { kind: 'longpress', x1: end.x, y1: end.y, x2: end.x, y2: end.y, durationMs };
    }
    return {
      kind: 'swipe', x1: start.x, y1: start.y, x2: end.x, y2: end.y,
      durationMs: Math.min(2000, Math.max(50, durationMs)),
    };
  }
  feed(ev) {
    if (!ev) return null;
    if (ev.code === 'ABS_MT_SLOT') { this.slot = ev.value; return null; }
    if (this.slot !== 0) return null; // only first finger mirrors
    if (ev.code === 'ABS_MT_POSITION_X' || ev.code === 'ABS_X') this.curX = ev.value;
    else if (ev.code === 'ABS_MT_POSITION_Y' || ev.code === 'ABS_Y') this.curY = ev.value;
    else if (ev.code === 'ABS_MT_TRACKING_ID') {
      if (ev.value === 0xffffffff || ev.value === -1) return this.finish(ev.time);
      if (!this.active && !this.pendingBegin) { this.pendingBegin = true; this.startTime = ev.time; }
      return null;
    } else if (ev.code === 'BTN_TOUCH') {
      if (ev.value === 1 && !this.active && !this.pendingBegin) {
        this.pendingBegin = true; this.startTime = ev.time;
      }
      if (ev.value === 0) return this.finish(ev.time);
      return null;
    } else if (ev.code === 'ABS_MT_PRESSURE' && ev.value === 0 && this.active) {
      return this.finish(ev.time);
    } else if (ev.code === 'SYN_REPORT') {
      // ONLY a real DOWN (tracking id / BTN_TOUCH) may begin a gesture.
      // A bare SYN_REPORT after touch-up must never start a phantom one.
      if (this.pendingBegin) {
        const p = this.point();
        if (p) {
          this.active = true; this.pendingBegin = false;
          this.start = p; this.last = p; this.maxMove = 0;
        }
      } else if (this.active) {
        const p = this.point();
        if (p) {
          this.last = p;
          this.maxMove = Math.max(this.maxMove,
            Math.hypot(p.x - this.start.x, p.y - this.start.y));
        }
      }
      return null;
    }
    return null;
  }
  feedLine(line) { return this.feed(parseEventLine(line)); }
}

// Escape text for `adb shell input text <escaped>` (remote shell parsing).
// Spaces must become %s; shell metacharacters get backslash-escaped.
function escapeInputText(text) {
  return String(text == null ? '' : text)
    .replace(/\\/g, '\\\\')
    .replace(/(['"$`&|;<>(){}\[\]*?~#!^])/g, '\\$1')
    .replace(/ /g, '%s');
}

function isValidPackageName(pkg) {
  return /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(String(pkg || '').trim());
}

module.exports = {
  parseTouchDevice, parseEventLine, normalize, scalePoint,
  GestureReconstructor, escapeInputText, isValidPackageName,
  TAP_MAX_MOVE, LONG_PRESS_MIN_MS,
};
