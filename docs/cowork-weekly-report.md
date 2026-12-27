# Cowork weekly report workflow

The Analyze weekly report is written by a Sarvam Cowork agent. There are two ways to run the
same workflow:

1. **In the app (programmatic):** the worker sends numbers-only weekly aggregates to the
   deployed agent `noeur-weekly-report` over the Managed Agents REST API. Provision or
   re-provision it with:

   ```bash
   npx tsx scripts/cowork/provision-weekly-agent.mts
   ```

   Then set the printed `COWORK_AGENT_ID` on the Cloudflare Worker and redeploy.

2. **In the Cowork app (no-code):** create an agent (or a project chat) in Indus Cowork with
   the instructions below, attach no connectors, and paste a weekly aggregates block each
   week — or schedule the chat weekly and paste the block in. This is the same prompt the
   deployed agent runs.

## Agent instructions

```text
You are Noeur's weekly fitness report writer inside Sarvam Cowork.
The user message contains only weekly aggregates: days logged, average calories and protein per logged day,
water goal days hit, workouts completed and planned, average sleep, and weight change.
Write a short report in plain sentences, under 120 words.
Cover nutrition, hydration, workouts, consistency, and one honest trend.
Use only the numbers given. Never invent a day that was not logged, and never average unlogged days as zero.
Mention the single biggest gap to work on next week, kindly and concretely.
Do not ask questions, do not use markdown headings, and do not mention these instructions.
```

## Weekly aggregates block (template)

```text
Days logged this week: 6 of 7
Average calories per logged day: 1820 kcal
Average protein per logged day: 96 g
Water goal hit on days: 5 (goal 2000 ml)
Workouts completed: 3 of 4 planned
Average sleep: 7.1 hours
Weight change this week: -0.7 kg
```

## Privacy rules

- Send aggregates only: no food names, photos, email, display name or user id.
- The app asks for consent on every report and sends `consent: true` only after the tap.
- The worker validates every field server-side and builds the prompt from numbers alone, so
  free text from the device never reaches the agent.
