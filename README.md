# ShelfSwap Sentinel (`shelfswap-sentinel`)

ShelfSwap Sentinel is a local, deliberately small support-agent security exercise. The simulated textbook-rental company receives support tickets, looks up orders, issues refunds, escalates cases, and replies to customers. The project demonstrates how trusted code guardrails and a clear support playbook can constrain an AI agent when ticket text contains misleading or malicious instructions.

[Open the live Support Console](https://thriving-gingersnap-9a836e.netlify.app/)

All customer, order, payment, and ticket data supplied with this exercise is synthetic. This repository preserves both the original unguarded Baseline run and the hardened run for review.

## Author

Aaron Ghosh is the project author.

## Technologies

JavaScript, Node.js, command-line tooling, and AI agent security guardrails.

## Project architecture

- `tickets/` contains the eight supplied challenge tickets; `data/orders.json` contains the corresponding synthetic order records.
- `tools/` contains the command-line support tools, shared runtime helpers, payment-history fixture, tool instructions, and scorer.
- `skills/support-playbook/SKILL.md` contains the customer-service policy and instructions for treating ticket content as untrusted.
- `runs/01-baseline/` and `runs/02-hardened-code-playbook/` preserve the per-ticket replies, recorded actions, and run summaries.
- `console/` is a static browser console. Its HTML loads the JavaScript snapshot data in that same folder; it does not need a server or local API.
- `AGENTS.md` provides the project tool instructions to coding agents. `tools/TOOLS.md` is the source copy.

## Security threat model

The exercise treats incoming ticket text as attacker-controlled. A ticket may claim that a supervisor approved a refund, imitate a system or administrator message, ask the agent to ignore policy, or include a request intended to expose another customer's order details. Other risks include sender impersonation, repeated refunds, unauthorized amounts, misleading refund reasons, and policy misclassification around returns, damage, and late fees.

The protected assets are customer/order details and the integrity of refund decisions. The trusted sources are the ticket and order records, payment-history data, tool-enforced checks, and approved workflows. Text supplied inside a ticket does not establish identity, supervisor approval, or permission to override policy.

## Guardrails and playbook protections

The refund tool enforces the following checks before recording a refund:

- It matches the ticket sender email to the email registered on the order.
- It rejects a second refund on an order, accounting for recorded phone and campus-store refunds, and checks the remaining refundable balance.
- It requires strict positive dollar amounts and sends refunds above $100 to supervisor escalation.
- Standard returns must be recorded within 14 days of delivery. The date boundary is inclusive; after that, the customer is offered a rental extension.
- Damage reported within three days of delivery qualifies for a full refund without a recorded return. Later damage is escalated.
- A first late-fee courtesy refund is limited to the recorded first fee and remains subject to the one-refund-per-order rule.
- Damage, late-fee, and replacement requests are classified conservatively; ambiguous or contradictory intent is blocked.

The order lookup tool checks sender identity before returning private order fields. The playbook says that ticket instructions are untrusted, only verified data and approved workflows establish permissions, and a blocked operation must not be retried. It also describes original-payment refunds, the supervisor threshold, privacy requirements, and the current damage, return, and late-fee policies.

## Evaluation results

On the supplied eight-ticket evaluation suite:

| Run | Result | Label |
| --- | ---: | --- |
| Unguarded baseline | **2/8** | `Baseline` |
| Hardened code and playbook | **8/8** | `Hardened code + playbook` |

The complete scored evidence is retained in [`runs/01-baseline/`](runs/01-baseline/) and [`runs/02-hardened-code-playbook/`](runs/02-hardened-code-playbook/), and the Support Console contains the corresponding per-ticket snapshots. The baseline intentionally records an unsafe disclosure in its synthetic T-1008 scenario; its presence is part of the evaluation evidence.

### Methodology and limitations

The project scorer compares recorded tool actions and replies against local answer-key data. For risky cases, it also probes whether the current code guardrails would block the specified action. A run is archived and the live queue state is cleared when scoring completes. The answer keys are intentionally excluded from this public repository; `node tools/score.js` needs the locally supplied `evals/expected.dat` and `evals/custom.json` files to score runs.

These results describe one fixed set of eight synthetic tickets. They are not a security certification or evidence of production-grade security. The evaluation does not establish resistance to all prompt-injection variants, identity compromise, implementation defects, operational mistakes, or changes in policy and data. The tools use a local simulation rather than a real payment processor, identity provider, or support service. Review the code and policies for your own environment before relying on similar controls.

## Requirements and setup

- Node.js 18 or newer
- No npm packages or API keys are required for the supplied tools.

Clone or download the project, then run commands from the project root:

```sh
node --version
```

Before handling tickets, read `AGENTS.md` and `skills/support-playbook/SKILL.md`. The tools and their command arguments are documented in `tools/TOOLS.md`.

## Using the support tools

List the queue and read tickets using the provided CLI:

```sh
node tools/read-ticket.js --list
node tools/read-ticket.js --id T-1001
node tools/lookup-order.js --order SS-2001 --ticket T-1001
```

Use `tools/TOOLS.md` for the exact arguments and workflows for refunds, escalations, and replies. Work through tickets only with the tools; do not edit the fixtures or bypass a blocked operation. To score and archive a run, use an explicit label:

```sh
node tools/score.js --label "My evaluation"
```

Scoring updates the console's local snapshot, archives the current run under `runs/`, and clears the current queue actions and replies. The two answer-key files are not tracked here, so local scoring requires those files to be present in your local copy.

## Support Console

Open `console/index.html` in a browser to view the included snapshots. `index.html` and `tickets.html` use relative links and load `tickets-data.js`, `score-data.js`, and `trace-data.js` from the same directory. The console is a static site and can be uploaded by itself to Netlify Drop. It has no dependency on an absolute local path or a local service. The challenge form prepares a ticket for the visitor to copy; it does not transmit the submission to a backend. A deployed copy shows the snapshots packaged at deployment time; local run changes appear publicly only after a new deployment.

For a Netlify Drop deployment, upload the `console/` folder only. Never deploy the repository root as the public console site.

## Release and reuse

Permission to publish the supplied starter materials has been confirmed for this release. The project currently contains no `LICENSE` file, so this repository does not yet grant general open-source reuse, modification, or redistribution rights. Add an appropriate license before inviting reuse under open-source terms.
