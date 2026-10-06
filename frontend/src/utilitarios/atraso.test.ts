import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

import { useValorComAtraso } from "./atraso";

describe("useValorComAtraso", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("só entrega o valor depois da pausa", () => {
    const { result, rerender } = renderHook(({ valor }) => useValorComAtraso(valor, 400), {
      initialProps: { valor: "" },
    });

    rerender({ valor: "a" });
    act(() => vi.advanceTimersByTime(399));
    expect(result.current).toBe("");

    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe("a");
  });

  it("cada tecla reinicia a espera", () => {
    const { result, rerender } = renderHook(({ valor }) => useValorComAtraso(valor, 400), {
      initialProps: { valor: "" },
    });

    rerender({ valor: "a" });
    act(() => vi.advanceTimersByTime(300));
    rerender({ valor: "an" });
    act(() => vi.advanceTimersByTime(300));
    expect(result.current).toBe("");

    act(() => vi.advanceTimersByTime(100));
    expect(result.current).toBe("an");
  });
});
