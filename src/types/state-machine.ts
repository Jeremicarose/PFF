/**
 * JOB STATE MACHINE — Controls valid status transitions.
 *
 * Why a state machine matters here:
 * The entire privacy system depends on the VERIFIED state triggering decryption.
 * If a job could skip from OPEN to VERIFIED, the encryption is meaningless.
 * This state machine enforces that jobs must go through the proper flow:
 *
 *   OPEN → ACCEPTED → SUBMITTED → VERIFIED → PAID
 *                                     ↑
 *                          (This is the BITE condition trigger)
 *
 * Any state can transition to CANCELLED or DISPUTED as escape hatches.
 * PAID and CANCELLED are terminal — no further transitions allowed.
 */

import type { JobStatus } from "./index.js";

/**
 * Defines which states each status can transition TO.
 *
 * Read as: "From [key], you can go to [values]"
 * Example: From OPEN, you can go to ACCEPTED or CANCELLED (but not PAID)
 */
export const JOB_STATE_TRANSITIONS: Record<JobStatus, JobStatus[]> = {
  OPEN: ["ACCEPTED", "CANCELLED"],
  ACCEPTED: ["SUBMITTED", "CANCELLED", "DISPUTED"],
  SUBMITTED: ["VERIFIED", "DISPUTED"],
  VERIFIED: ["PAID"],
  PAID: [],         // Terminal: job complete, payment settled
  DISPUTED: ["VERIFIED", "CANCELLED"], // Disputes can resolve or cancel
  CANCELLED: [],    // Terminal: job abandoned
};

/**
 * Validates whether a state transition is allowed.
 *
 * Used by JobRegistry before any status update to prevent invalid transitions.
 * For example, prevents a job from going directly from OPEN to PAID
 * (which would bypass verification and break the encryption condition).
 */
export function canTransition(from: JobStatus, to: JobStatus): boolean {
  return JOB_STATE_TRANSITIONS[from]?.includes(to) ?? false;
}
