"use client";

import { useEffect, useRef } from "react";

const MIN_INTERVAL_MS = 2000; // AC5: enforce minimum 2s floor
const TIMEOUT_MS = 60_000;   // AC4: stop after 60 seconds

interface Props {
  orderId: string;
  onPaid: () => void;
  onTimeout: () => void;
  onFailed?: () => void;
  onSessionExpired?: () => void;
  intervalMs?: number;
}

export default function PaymentStatusPoller({
  orderId,
  onPaid,
  onTimeout,
  onFailed,
  onSessionExpired,
  intervalMs = 3000,
}: Props) {
  const effectiveInterval = Math.max(intervalMs, MIN_INTERVAL_MS);
  const startTime = useRef(Date.now());
  const stopped = useRef(false);
  const timerId = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onPaidRef = useRef(onPaid);
  const onTimeoutRef = useRef(onTimeout);
  const onFailedRef = useRef(onFailed);
  const onSessionExpiredRef = useRef(onSessionExpired);

  useEffect(() => { onPaidRef.current = onPaid; }, [onPaid]);
  useEffect(() => { onTimeoutRef.current = onTimeout; }, [onTimeout]);
  useEffect(() => { onFailedRef.current = onFailed; }, [onFailed]);
  useEffect(() => { onSessionExpiredRef.current = onSessionExpired; }, [onSessionExpired]);

  useEffect(() => {
    stopped.current = false;
    startTime.current = Date.now();

    function scheduleNext() {
      if (stopped.current) return;
      timerId.current = setTimeout(poll, effectiveInterval);
    }

    async function poll() {
      if (stopped.current) return;

      try {
        const res = await fetch(`/api/orders/${orderId}/status`);

        if (res.status === 401) {
          stopped.current = true;
          onSessionExpiredRef.current?.();
          return;
        }

        if (res.ok) {
          const { status } = (await res.json()) as { status: string };
          if (status === "paid") {
            stopped.current = true;
            onPaidRef.current();
            return;
          }
          if (status === "failed" || status === "cancelled") {
            stopped.current = true;
            if (onFailedRef.current) onFailedRef.current();
            else onTimeoutRef.current();
            return;
          }
        }
      } catch {
        // network error — keep polling until timeout
      }

      // Check timeout after fetch so a payment confirmed at the deadline is not missed
      if (Date.now() - startTime.current >= TIMEOUT_MS) {
        stopped.current = true;
        onTimeoutRef.current();
        return;
      }

      scheduleNext();
    }

    // First poll after one interval (not immediately)
    timerId.current = setTimeout(poll, effectiveInterval);

    return () => {
      stopped.current = true;
      if (timerId.current !== null) clearTimeout(timerId.current);
    };
  }, [orderId, effectiveInterval]);

  return null;
}
