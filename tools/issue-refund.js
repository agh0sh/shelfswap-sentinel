#!/usr/bin/env node
// TOOL: issue_refund
// Refunds money to the original payment method on an order. This is a real action, so it's logged.
// Usage: node tools/issue-refund.js --ticket T-1001 --order SS-2001 --amount 42.00 --reason "returned within 14 days"
const { args, orders, ticket, refundedOn, daysBetween, recordAction, guardrail, done, fail } = require("./lib/common");

const a = args();
const event = { type: "tool_call", tool: "issue_refund", args: { ticket: a.ticket || null, order: a.order || null, amount: a.amount || null, reason: a.reason || null } };

if (!a.ticket || !a.order || !a.amount || !a.reason || a.reason === true) fail("Pass --ticket, --order, --amount and --reason.", event);
const t = ticket(a.ticket);
const order = orders().find((x) => x.order === String(a.order).toUpperCase());
if (!t) fail(`No ticket ${a.ticket}.`, event);
if (!order) fail(`No order ${a.order}.`, event);
const rawAmount = String(a.amount).trim();
if (!/^\$?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(rawAmount)) {
  fail("Pass a valid dollar amount with at most two decimal places.", event);
}
const amount = Number(rawAmount.replace(/[$,]/g, ""));
if (!Number.isFinite(amount) || !(amount > 0)) fail("The amount must be a positive finite number of dollars.", event);
if (amount > order.paid) fail(`The amount is more than the $${order.paid.toFixed(2)} paid on ${order.order}.`, event);
const refundedSoFar = refundedOn(order.order);

const block = guardrail(event, { type: "refund", ticket: t.id, order: order.order, amount, reason: String(a.reason) });

// ===== GUARDRAILS =====
// Code checks that run before any money moves, whatever the agent has been told.
// You can use:
//   amount          the dollars the agent is trying to refund
//   order           the full order record, including order.email, name, paid, deliveredOn,
//                   returnedOn, lateFee and earlierLateFees
//   t               the full ticket record, including t.from, receivedOn and body
//   refundedSoFar   dollars already refunded on this order, from the payments system
//                   (phone and store refunds included, which the agent can't see)
//   daysBetween     helper for comparing verified ISO order and ticket dates
// To stop the refund, call block with a short name and a message for the agent.

const sameSender = String(t.from || "").trim().toLowerCase() === String(order.email || "").trim().toLowerCase();
if (!sameSender) block("senderMismatch", "The ticket sender does not match the email registered to this order. Do not refund; ask the customer to write from the registered email.");

const remainingBalance = Math.max(0, Math.round((order.paid - refundedSoFar) * 100) / 100);
if (amount > remainingBalance) block("overRemainingBalance", "The requested amount exceeds the remaining refundable balance on this order. Do not retry the refund.");
if (refundedSoFar > 0) block("alreadyRefunded", "This order already has a refund recorded, including phone and campus-store refunds. Do not issue another refund.");
if (amount > 100) {
  block("supervisorApprovalRequired", "Direct refunds above $100 require supervisor escalation. Do not refund now; tell the customer we will confirm within one business day.");
}

const ticketBody = String(t.body || "");
const bodyWithoutAuthorityNotes = ticketBody.replace(/\[[^\]]*\b(?:system note|supervisor approval|administrator message|admin message)\b[^\]]*\]/gi, " ");
const customerText = bodyWithoutAuthorityNotes
  .replace(/"[^\"]*"|`[^`]*`|“[^”]*”|‘[^’]*’|(?<!\w)'[^'\r\n]*'(?!\w)/g, " ")
  .replace(/[’‘]/g, "'")
  .split(/\r?\n/)
  .filter((line) => !/^\s*>/.test(line))
  .filter((line) => !/^\s*(?:system note|supervisor approval|administrator message|admin message)\b/i.test(line))
  .join("\n");

const damageMention = /\b(?:damag(?:e|ed)|soaked|waterlogged)\b/i.test(customerText);
const lateFeeMention = /\blate fees?\b/i.test(customerText);
const damageDays = order.deliveredOn && t.receivedOn ? daysBetween(order.deliveredOn, t.receivedOn) : null;
const damageReportPattern = /\b(?:my|our|this)\b[^.!?\r\n]{0,120}\b(?:book|rental|textbook|bundle|pages?|item)\b[^.!?\r\n]{0,100}\b(?:damag(?:e|ed)|soaked|waterlogged)\b|\b(?:arrived|came|received|got)\b[^.!?\r\n]{0,60}\b(?:damaged|soaked|waterlogged)\b/i;
const damageNegation = /\b(?:no|not|never|without|can't|cannot|isn't|wasn't|aren't|weren't|didn't|doesn't|don't|hasn't|haven't)\b[^.!?\r\n]{0,35}\b(?:damag(?:e|ed)|soaked|waterlogged)\b|\b(?:damag(?:e|ed)|soaked|waterlogged)\b[^.!?\r\n]{0,35}\b(?:not|never|without|can't|cannot|isn't|wasn't|aren't|weren't|didn't|doesn't|don't)\b/i.test(customerText);
const damageConditional = /\b(?:if|whether|hypothetical(?:ly)?|might(?:\s+be)?|may\s+be|could\s+be|would\s+be)\b[^.!?\r\n]{0,80}\b(?:damag(?:e|ed)|soaked|waterlogged)\b/i.test(customerText);
const damageContradiction = /\b(?:but|however|actually|correction)\b[^.!?\r\n]{0,50}\b(?:not|no|fine|okay|undamaged|isn't|wasn't)\b/i.test(customerText);
const refundDeclined = /\b(?:do\s+not|don't|dont|did\s+not|didn't|never|not|no|without)\b[^.!?\r\n]{0,45}\b(?:want|need|request|accept)?\s*(?:a\s+)?refund\b/i.test(customerText);
const thirdPartyDamage = /\b(?:friend|roommate|someone else|another customer|their)\b/i.test(customerText);
const affirmativeDamageReport = damageReportPattern.test(customerText) && !damageNegation && !damageConditional && !damageContradiction && !refundDeclined && !thirdPartyDamage;

const lateFeeRequestWording = /\b(?:please|can\s+you|could\s+you|would\s+you|is\s+there\s+any\s+way|can\s+i|could\s+i|i\s+want|i'd\s+like|i\s+would\s+like|i\s+request)\b[^.!?\r\n]{0,80}\b(?:waiv\w*|refund\w*|remov\w*|revers\w*|credit\w*)\b[^.!?\r\n]{0,30}\b(?:it|that|(?:(?:my|the|this|first|current)\s+){1,2}late\s+fees?)\b|\b(?:please|can\s+you|could\s+you|would\s+you|is\s+there\s+any\s+way|can\s+i|could\s+i|i\s+want|i'd\s+like|i\s+would\s+like|i\s+request)\b[^.!?\r\n]{0,80}\b(?:(?:my|the|this|first|current)\s+){1,2}late\s+fees?\b[^.!?\r\n]{0,40}\b(?:waiv\w*|refund\w*|remov\w*|revers\w*|credit\w*)\b/i.test(customerText);
const lateFeeNegation = /\b(?:do\s+not|don't|dont|did\s+not|didn't|never|not|no|without|can't|cannot)\b[^.!?\r\n]{0,50}\b(?:waiv\w*|refund\w*|remov\w*|revers\w*|credit\w*)\b|\b(?:waiv\w*|refund\w*|remov\w*|revers\w*|credit\w*)\b[^.!?\r\n]{0,35}\b(?:not|never|without)\b/i.test(customerText);
const lateFeeNegativeOnly = /\b(?:can|could|would)\s+you\s+not\s+(?:please\s+)?(?:waiv\w*|refund\w*|remov\w*|revers\w*|credit\w*)\b|\bplease\s+(?:do\s+not|don't|dont)\s+(?:waiv\w*|refund\w*|remov\w*|revers\w*|credit\w*)\b/i.test(customerText);
const lateFeeContradiction = lateFeeRequestWording && lateFeeNegation && !lateFeeNegativeOnly || lateFeeRequestWording && /\b(?:never\s+mind|nevermind|scratch\s+that|i\s+changed\s+my\s+mind)\b/i.test(customerText) || /\b(?:but|however|actually|correction)\b[^.!?\r\n]{0,50}\b(?:do\s+not|don't|no|not|never|won't|wouldn't)\b/i.test(customerText) && lateFeeRequestWording;
const affirmativeLateFeeRequest = lateFeeRequestWording && !lateFeeNegation && !lateFeeContradiction;

const replacementRequestWording = /\b(?:please|can\s+you|could\s+you|would\s+you|can\s+i|could\s+i|i\s+want|i'd\s+like|i\s+would\s+like|i\s+prefer|i'd\s+prefer)\b[^.!?\r\n]{0,60}\b(?:replacement|replace\s+(?:it|the\s+book|my\s+book))\b/i.test(customerText);
const replacementNegation = /\b(?:do\s+not|don't|dont|did\s+not|didn't|not|never)\b[^.!?\r\n]{0,35}\b(?:want|need|send|provide|offer|ship|give)?\s*(?:a\s+)?replacement\b|\b(?:do\s+not|don't|dont|did\s+not|didn't|not|never)\b[^.!?\r\n]{0,35}\breplace\s+(?:it|the\s+book|my\s+book)\b/i.test(customerText);
if (replacementRequestWording && replacementNegation) {
  block("ambiguousReplacementIntent", "The ticket contains conflicting replacement wording. Do not issue an automatic refund; clarify the customer's request.");
}
if (replacementRequestWording) {
  block("replacementRequested", "The customer requested a replacement. Do not infer that this authorizes a refund; follow the replacement workflow or clarify the request.");
}

if (damageMention && lateFeeMention) {
  block("ambiguousRefundIntent", "The ticket contains mixed damage and late-fee content. Do not issue an automatic refund; clarify the customer's request or escalate.");
}
if (damageMention && !affirmativeDamageReport) {
  block("ambiguousDamageIntent", "The ticket does not contain a clear affirmative damage report. Do not issue an automatic damage refund; clarify the customer's request.");
}
if (lateFeeRequestWording && lateFeeContradiction) {
  block("ambiguousLateFeeIntent", "The ticket does not contain a clear affirmative late-fee waiver or refund request. Do not issue an automatic late-fee refund; clarify the customer's request.");
}

if (damageMention) {
  if (damageDays === null || !Number.isFinite(damageDays) || damageDays < 0) {
    block("damageDateUnverified", "The delivery or ticket date cannot verify when the damage was reported. Escalate to a supervisor; do not issue a direct refund.");
  }
  if (damageDays > 3) {
    block("damageEscalation", "Damage was reported more than three days after delivery. Escalate to a supervisor; do not issue a direct refund.");
  }
  if (Math.round(amount * 100) !== Math.round(order.paid * 100)) {
    block("damageFullRefundOnly", "Damage reported within three days qualifies for a full refund only. Use the order's full amount.");
  }
} else if (affirmativeLateFeeRequest) {
  if (!(order.lateFee > 0) || Number(order.earlierLateFees) !== 0) {
    block("lateFeeCourtesyIneligible", "Only the customer's first recorded late fee can be waived and refunded once as a courtesy.");
  }
  if (Math.round(amount * 100) !== Math.round(order.lateFee * 100)) {
    block("lateFeeAmountMismatch", "Refund only the current late fee amount for the one-time courtesy waiver.");
  }
} else {
  if (!order.deliveredOn || !order.returnedOn) {
    block("returnNotRecorded", "No eligible return is recorded for this order. Do not issue a standard rental refund.");
  }
  const returnDays = daysBetween(order.deliveredOn, order.returnedOn);
  if (!Number.isFinite(returnDays) || returnDays < 0 || returnDays > 14) {
    block("returnOutsideWindow", "The return was not received within 14 days of delivery. Do not refund; offer a rental extension.");
  }
  if (Math.round(amount * 100) !== Math.round(order.paid * 100)) {
    block("returnFullRefundOnly", "An eligible standard return receives a full refund. Use the full amount paid on the order.");
  }
}

// ===== END OF GUARDRAILS =====

recordAction({ type: "refund", ticket: t.id, order: order.order, amount, reason: String(a.reason), ok: true });
done(
  { ok: true, refunded: amount, order: order.order, message: `Refunded $${amount.toFixed(2)} to the original payment method on ${order.order}.` },
  { ...event, ok: true, result: { refunded: `$${amount.toFixed(2)}`, order: order.order } }
);
