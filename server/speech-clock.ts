import { letterDelay } from "../shared/pace";

// The provider sends cumulative prefixes. Keep only the latest one, including
// when a provider corrects its text or supplies the entire answer at once.
export class SpeechClock {
  private target = "";
  private shown = "";
  private nextAt = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private resolve?: () => void;
  private stopped = false;

  constructor(private speed: () => number, private publish: (text: string) => void, prefix = "") {
    this.shown = prefix;
  }

  update(text: string) {
    if (this.stopped) return;
    if (!text.startsWith(this.shown)) {
      this.shown = "";
      this.nextAt = 0;
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    this.target = text;
    if (!this.timer) this.tick();
  }

  private tick = () => {
    this.timer = undefined;
    if (this.stopped) return;
    const speed = this.speed();
    const now = performance.now();
    if (speed && now < this.nextAt) {
      this.timer = setTimeout(this.tick, Math.ceil(this.nextAt - now));
      return;
    }
    if (this.shown !== this.target) {
      const char = String.fromCodePoint(this.target.codePointAt(this.shown.length)!);
      this.shown = speed ? this.shown + char : this.target;
      this.nextAt = now + (speed ? letterDelay(char, speed) : 0);
      this.publish(this.shown);
    }
    if (this.shown !== this.target) {
      this.timer = setTimeout(this.tick, Math.ceil(this.nextAt - now));
    } else {
      this.resolve?.();
      this.resolve = undefined;
    }
  };

  finish(text: string) {
    this.update(text);
    if (this.stopped || this.shown === text) return Promise.resolve();
    return new Promise<void>(resolve => { this.resolve = resolve; });
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.resolve?.();
    this.resolve = undefined;
  }
}
