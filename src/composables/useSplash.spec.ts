import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HYDRATE_MAX_MS, MIN_SPLASH_MS, useSplash } from "./useSplash";

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe("useSplash (laadscherm-timers, AGENTS.md §8.7)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("gebruikt 400 ms minimumtoonduur en 3 s als hydrate-vangnet", () => {
    expect(MIN_SPLASH_MS).toBe(400);
    expect(HYDRATE_MAX_MS).toBe(3000);
  });

  it("houdt de minimumtoonduur vast, ook als de sessie meteen bekend is", () => {
    const { minSplashDone, startMinSplash } = useSplash();
    expect(minSplashDone.value).toBe(false);
    startMinSplash();
    vi.advanceTimersByTime(MIN_SPLASH_MS - 1);
    expect(minSplashDone.value).toBe(false);
    vi.advanceTimersByTime(1);
    expect(minSplashDone.value).toBe(true);
  });

  it("laat het laadscherm na 3 s los als hydrate blijft hangen", () => {
    const { hydrating, beginHydrate } = useSplash();
    beginHydrate(new Promise<void>(() => {}));
    expect(hydrating.value).toBe(true);
    vi.advanceTimersByTime(HYDRATE_MAX_MS - 1);
    expect(hydrating.value).toBe(true);
    vi.advanceTimersByTime(1);
    expect(hydrating.value).toBe(false);
  });

  it("wist de timer zodra hydrate eerder klaar is", async () => {
    const { hydrating, beginHydrate } = useSplash();
    const d = deferred();
    beginHydrate(d.promise);
    d.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(hydrating.value).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("wist de timer ook als hydrate faalt", async () => {
    const { hydrating, beginHydrate } = useSplash();
    beginHydrate(Promise.reject(new Error("boem")).catch(() => {}));
    await vi.advanceTimersByTimeAsync(0);
    expect(hydrating.value).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("start het vangnet opnieuw bij een gebruikerswissel", () => {
    const { hydrating, beginHydrate } = useSplash();
    beginHydrate(new Promise<void>(() => {}));
    vi.advanceTimersByTime(HYDRATE_MAX_MS - 500);
    beginHydrate(new Promise<void>(() => {}));
    vi.advanceTimersByTime(HYDRATE_MAX_MS - 1);
    expect(hydrating.value).toBe(true);
    vi.advanceTimersByTime(1);
    expect(hydrating.value).toBe(false);
  });

  it("stopHydrating zet de vlag uit en wist de timer", () => {
    const { hydrating, beginHydrate, stopHydrating } = useSplash();
    beginHydrate(new Promise<void>(() => {}));
    stopHydrating();
    expect(hydrating.value).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("dispose wist alle timers", () => {
    const { minSplashDone, startMinSplash, beginHydrate, dispose } =
      useSplash();
    startMinSplash();
    beginHydrate(new Promise<void>(() => {}));
    expect(vi.getTimerCount()).toBe(2);
    dispose();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(HYDRATE_MAX_MS);
    expect(minSplashDone.value).toBe(false);
  });
});
