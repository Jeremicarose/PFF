/**
 * CORE TYPE DEFINITIONS — PrivateFreelanceFlow
 *
 * All data structures use Zod for runtime validation. This matters because:
 * - Agent messages come from external sources (A2A protocol) — we can't trust the shape
 * - API endpoints receive user input — must validate before processing
 * - Zod gives us both TypeScript types AND runtime checks from a single definition
 *
 * The types are organized by domain:
 * 1. Job lifecycle (the core business object)
 * 2. AP2 authorization (payment approval flow)
 * 3. Verification (deliverable checking)
 * 4. Receipts (privacy-preserving audit trail)
 * 5. Agent messaging (A2A communication)
 */

import { z } from "zod";

// ============================================================
// JOB LIFECYCLE TYPES
// ============================================================

/**
 * Job status enum — represents the state machine for a freelance job.
 * Each status maps to a specific phase in the AP2 payment flow:
 *
 * OPEN       → Job posted, waiting for freelancer
 * ACCEPTED   → Freelancer accepted, authorization issued
 * SUBMITTED  → Deliverable submitted, awaiting verification
 * VERIFIED   → Verification passed — THIS triggers BITE condition (decryption unlocked)
 * PAID       → Payment settled via x402/CDP — terminal state
 * DISPUTED   → Verification failed or party raised dispute
 * CANCELLED  → Job cancelled before completion — terminal state
 */
export const JobStatus = z.enum([
  "OPEN",
  "ACCEPTED",
  "SUBMITTED",
  "VERIFIED",
  "PAID",
  "DISPUTED",
  "CANCELLED",
]);
export type JobStatus = z.infer<typeof JobStatus>;

/**
 * Public job specifications — visible to everyone including freelancers browsing jobs.
 *
 * Why these fields are public:
 * - title/description: Freelancers need to know what the job is
 * - deliverableType: Determines verification method
 * - requirements: Freelancer must know what to deliver
 * - verificationMethod: Transparency about how work will be judged
 * - deadline: Both parties need to know the timeline
 *
 * What's NOT here: rate, client identity, project details — those are encrypted.
 */
export const JobSpecs = z.object({
  title: z.string().max(100),
  description: z.string().max(1000),
  deliverableType: z.enum(["CODE", "DESIGN", "DOCUMENT", "OTHER"]),
  requirements: z.array(z.string()),
  verificationMethod: z.enum(["GITHUB_TESTS", "HASH_MATCH", "MANUAL"]),
  githubRepo: z.string().url().optional(),
  deadline: z.number(), // Unix timestamp in ms
});
export type JobSpecs = z.infer<typeof JobSpecs>;

/**
 * Encrypted terms — the privacy-preserving wrapper around sensitive job data.
 *
 * ciphertext: AES-256-GCM encrypted blob containing the DecryptedTerms
 * iv: Initialization vector for AES-GCM (unique per encryption, required for decryption)
 * authTag: GCM authentication tag — prevents tampering with ciphertext
 * conditionJobId: The job ID whose status must be VERIFIED for decryption to succeed
 *
 * Design choice: We store iv and authTag separately (not embedded in ciphertext)
 * because it makes the encryption/decryption code clearer and easier to debug.
 */
export const EncryptedTerms = z.object({
  ciphertext: z.string(),      // Base64-encoded AES-256-GCM ciphertext
  iv: z.string(),              // Base64-encoded initialization vector
  authTag: z.string(),         // Base64-encoded GCM auth tag
  conditionJobId: z.string(),  // Job ID — decryption gated on VERIFIED status
});
export type EncryptedTerms = z.infer<typeof EncryptedTerms>;

/**
 * Decrypted terms — the sensitive data that stays hidden until verification passes.
 *
 * This is the core privacy innovation:
 * - rate: The payment amount. Hidden so competitors can't see what freelancers charge.
 * - clientId: Client's business name. Hidden so competitors can't poach clients.
 * - clientWallet: Where payment comes from. Hidden for financial privacy.
 * - projectDetails: NDA-protected info that shouldn't be on-chain.
 */
export const DecryptedTerms = z.object({
  rate: z.number(),                    // Payment amount in USDC (human-readable, e.g. 500)
  clientId: z.string(),                // Client identifier (e.g. "Acme Corp")
  clientWallet: z.string(),            // Client wallet address (0x...)
  projectDetails: z.string().optional(), // Additional context
});
export type DecryptedTerms = z.infer<typeof DecryptedTerms>;

/**
 * The complete Job object — combines public specs with encrypted private terms.
 *
 * This is stored in the JobRegistry. External observers can see:
 * - id, specsHash, specs, status, timestamps (public audit trail)
 *
 * But they CANNOT see:
 * - encryptedTerms contents (rate, client identity, project details)
 */
export const Job = z.object({
  id: z.string(),
  specsHash: z.string(),               // SHA-256 of specs — for integrity verification
  specs: JobSpecs,
  encryptedTerms: EncryptedTerms,
  status: JobStatus,
  clientAddress: z.string(),
  freelancerAddress: z.string().optional(),
  createdAt: z.number(),
  acceptedAt: z.number().optional(),
  submittedAt: z.number().optional(),
  verifiedAt: z.number().optional(),
  paidAt: z.number().optional(),
});
export type Job = z.infer<typeof Job>;

// ============================================================
// AP2 AUTHORIZATION TYPES
// ============================================================

/**
 * CartMandate — AP2 protocol artifact sent by freelancer to request authorization.
 *
 * In the real AP2 spec, this is an A2A DataPart with key "ap2.mandates.CartMandate".
 * We implement the core fields here. Note: the freelancer does NOT know the rate —
 * they're requesting authorization for a job, not a specific amount.
 *
 * The Credentials Provider will decrypt the terms to verify rate <= spend cap,
 * but never reveals the actual rate to the freelancer.
 */
export const CartMandate = z.object({
  jobId: z.string(),
  freelancerAddress: z.string(),
  requestedAt: z.number(),
  specsHash: z.string(),
});
export type CartMandate = z.infer<typeof CartMandate>;

/**
 * AuthorizationToken — issued by the Credentials Provider after approving a CartMandate.
 *
 * This proves the Credentials Provider has:
 * 1. Decrypted the terms (it's an authorized party)
 * 2. Verified rate <= spend cap
 * 3. Validated the deadline
 * 4. Locked the funds for escrow
 *
 * The signature makes this tamper-proof — Payment Processor can verify it
 * came from the real Credentials Provider.
 */
export const AuthorizationToken = z.object({
  jobId: z.string(),
  authorizedAmount: z.number(),
  freelancerAddress: z.string(),
  expiry: z.number(),
  nonce: z.string(),
  signature: z.string(),
});
export type AuthorizationToken = z.infer<typeof AuthorizationToken>;

/**
 * AP2Intent — the initial intent mandate capturing what the client wants to buy.
 *
 * In AP2, this is the first step: the client's agent creates an intent
 * that says "I want to pay for this freelance job, up to this amount."
 * The maxAmount is public (spend cap), but the actual rate is encrypted.
 */
export const AP2Intent = z.object({
  type: z.literal("FREELANCE_PAYMENT"),
  jobId: z.string(),
  specsHash: z.string(),
  maxAmount: z.number(), // Public spend cap
  deadline: z.number(),
});
export type AP2Intent = z.infer<typeof AP2Intent>;

// ============================================================
// VERIFICATION TYPES
// ============================================================

/**
 * VerificationResult — output of the Verification Agent checking a deliverable.
 *
 * This is the CRITICAL trigger for the entire privacy system:
 * - passed: true → job status becomes VERIFIED → conditional encryption unlocks
 * - passed: false → job status stays SUBMITTED → terms remain encrypted
 *
 * Evidence array provides an audit trail of HOW verification was done,
 * which judges can inspect to see the system is legit.
 */
export const VerificationResult = z.object({
  jobId: z.string(),
  passed: z.boolean(),
  reason: z.string(),
  evidence: z.array(z.object({
    type: z.string(),
    data: z.any(),
    timestamp: z.number(),
  })),
  verifiedAt: z.number(),
  verifierSignature: z.string(),
});
export type VerificationResult = z.infer<typeof VerificationResult>;

// ============================================================
// RECEIPT TYPES
// ============================================================

/**
 * PublicReceipt — the on-chain audit trail visible to everyone.
 *
 * Key privacy design: amount and client fields are literal "[ENCRYPTED]" strings.
 * Public observers can verify THAT payment happened, but not HOW MUCH or WHO.
 * This is the core value prop of PrivateFreelanceFlow.
 */
export const PublicReceipt = z.object({
  jobId: z.string(),
  specsHash: z.string(),
  verificationResult: z.enum(["PASS", "FAIL"]),
  paymentStatus: z.enum(["PENDING", "EXECUTED", "FAILED", "REFUNDED"]),
  txHash: z.string().optional(),
  timestamp: z.number(),
  amount: z.literal("[ENCRYPTED]"),
  client: z.literal("[ENCRYPTED]"),
  freelancerAddress: z.string(),
});
export type PublicReceipt = z.infer<typeof PublicReceipt>;

/**
 * PrivateReceipt — decryptable only by the client and freelancer.
 *
 * Extends the public receipt with the actual sensitive values.
 * Both parties can verify the full details of their transaction
 * while the rest of the world only sees the public receipt.
 */
export const PrivateReceipt = z.object({
  jobId: z.string(),
  specsHash: z.string(),
  verificationResult: z.enum(["PASS", "FAIL"]),
  paymentStatus: z.enum(["PENDING", "EXECUTED", "FAILED", "REFUNDED"]),
  txHash: z.string().optional(),
  timestamp: z.number(),
  amount: z.string(),              // "500 USDC" — the real amount
  client: z.string(),              // "Acme Corp" — the real client
  freelancerAddress: z.string(),
  projectDetails: z.string().optional(),
});
export type PrivateReceipt = z.infer<typeof PrivateReceipt>;

// ============================================================
// AGENT MESSAGING (A2A PROTOCOL)
// ============================================================

/**
 * AgentMessage — simplified A2A protocol message for inter-agent communication.
 *
 * Real A2A uses JSON-RPC with message/send, but for our demo we use
 * a simplified message format that captures the essential pattern:
 * agents exchange typed, signed messages with payloads.
 *
 * The signature field ensures message integrity — agents can verify
 * messages came from who they claim to be from.
 */
export const AgentMessage = z.object({
  id: z.string(),
  from: z.string(),
  to: z.string(),
  type: z.enum([
    "JOB_CREATED",
    "JOB_ACCEPTED",
    "AUTHORIZATION_REQUEST",
    "AUTHORIZATION_GRANTED",
    "AUTHORIZATION_DENIED",
    "DELIVERABLE_SUBMITTED",
    "VERIFICATION_COMPLETE",
    "PAYMENT_EXECUTED",
    "PAYMENT_FAILED",
    "RECEIPT_GENERATED",
  ]),
  payload: z.any(),
  timestamp: z.number(),
  signature: z.string(),
});
export type AgentMessage = z.infer<typeof AgentMessage>;
