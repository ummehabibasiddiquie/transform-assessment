"use client";

import { useEffect, useState } from "react";

export function TaskUnlockWait({
  unlockAfterMin,
  remainingMs,
  compact = false,
}: {
  unlockAfterMin: number;
  remainingMs: number;
  compact?: boolean;
}) {
  const [left, setLeft] = useState(remainingMs);

  useEffect(() => {
    setLeft(remainingMs);
    const timer = window.setInterval(() => {
      setLeft((value) => {
        const next = value - 1000;
        if (next <= 0) {
          window.clearInterval(timer);
          window.location.reload();
          return 0;
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [remainingMs]);

  const totalSeconds = Math.max(0, Math.ceil(left / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = String(totalSeconds % 60).padStart(2, "0");

  return (
    <div className={compact ? "" : "mx-auto max-w-3xl px-5 py-16"}>
      {compact ? (
        <p className="text-sm leading-6 text-ink-soft">
          This task opens after minute {unlockAfterMin}. Continue with the earlier tasks until then.
        </p>
      ) : (
        <p className="text-xs uppercase tracking-[0.2em] text-ink-soft">Locked until minute {unlockAfterMin}</p>
      )}
      {compact ? null : (
        <>
          <h1 className="mt-3 font-serif text-3xl tracking-tight">This part is not open yet</h1>
          <p className="mt-4 text-base leading-7 text-ink-soft">
            Same idea as the update card in the assessment pack: this task opens {unlockAfterMin}{" "}
            minutes after you start. Continue the earlier tasks until then.
          </p>
        </>
      )}
      <p className={`font-serif tabular-nums ${compact ? "mt-2 text-xl" : "mt-8 text-4xl"}`}>
        {minutes}:{seconds}
      </p>
    </div>
  );
}
