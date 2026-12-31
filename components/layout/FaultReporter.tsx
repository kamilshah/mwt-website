'use client';

import { useEffect } from 'react';
import { watchPage } from '@/lib/telemetry/browser';

/** T-120: reports script errors and blocked content on the trial site only (docs/TELEMETRY.md). Shows nothing. */
export default function FaultReporter() {
  useEffect(() => watchPage(), []);
  return null;
}
