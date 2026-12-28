# Genie prompt — create all 26 editor voice tools

Paste the prompt below into **Genie** (Voice Agents → open the `Noeur Fitness Assistant` agent →
**Improve with Genie**, or **Ask Genie**). Genie creates the input variables, the API tools, the
shared-secret auth reference and the response mapping in one pass. Credentials are entered in
Genie's masked setup card and never appear in chat.

Before pasting:

1. Generate the shared secret: `openssl rand -hex 32`.
2. Store it as a workspace secret in Voice Agents named `VA_EDITOR_SECRET`.
3. Set the same value on the Worker: `cd worker && npx wrangler secret put VA_EDITOR_SECRET`.
4. Deploy the Worker (`npx wrangler deploy`) so the tool endpoints exist.

The agent's system prompt, greeting, variables and language/voice settings are in
[voice-editor.md](voice-editor.md) §6 and [voice-agents-setup.md](voice-agents-setup.md).

---

```text
Update my "Noeur Fitness Assistant" agent for the Noeur plan-editor voice bridge. Keep the existing greeting, languages, voice and interruption settings. Do the following:

1. Input variables (Variables tab, type String, default empty, sent to LLM on):
   - today_summary — today's totals in general mode, or the live editor context in editor mode.
   - editor_session_id — opaque bridge session id; empty in general mode.
   - editor_kind — "diet" or "workout" in editor mode; empty in general mode.

2. Replace the system prompt with the prompt in docs/voice-editor.md section 6 ("System prompt") from the Noeur repository. It covers general mode (read-only) and editor mode (diet/workout draft editing with tools).

3. Create 26 API tools. For every tool use:
   - Method: POST
   - URL: https://noeur-ai.noeur.workers.dev/v1/voice-agent/tools/<tool_name>
   - Run timing: During conversation (run)
   - Auth: API key header named x-noeur-editor-secret, value from the workspace secret VA_EDITOR_SECRET (use the masked credential field; do not paste the secret in chat)
   - Header: Content-Type: application/json
   - Max wait: 30 seconds
   - If it fails: say "I couldn't reach the editor just now. Nothing was changed."
   - Response template: "Result: {{message}}. ok={{ok}}. If ok is false, tell the user the message and do not claim the change succeeded. If needsConfirmation is true, ask the user to tap Allow in the app, then call confirm_action with confirmationId {{confirmationId}}."
   - Body: JSON object containing "session_id": "{{editor_session_id}}" plus the parameters listed for each tool below. Mark only the listed required parameters as required; all others optional.

Tools and parameters:

1. get_editor_context — no extra parameters.
2. get_plan_summary — day (integer 0-6, optional; Monday=0).
3. navigate_day — day (integer 0-6, required).
4. navigate_meal — slot (string enum Breakfast, Lunch, Snack, Dinner, required).
5. search_food — query (string, required), slot (string enum Breakfast, Lunch, Snack, Dinner, optional).
6. select_food_result — position (integer 1-24, optional), name (string, optional). Use one of them.
7. add_food — name (string, required), slot (optional enum), day (integer 0-6, optional), qty (number 0.01-5000, optional), unit (string enum g, kg, ml, piece, katori, cup, plate, glass, serving, optional).
8. update_food — id (string, optional), name (string, optional), newName (string, optional), qty (number 0.01-5000, optional), unit (optional enum), day (integer 0-6, optional). Provide id or name.
9. remove_food — id (string, optional), name (string, optional), day (integer 0-6, optional). Provide id or name.
10. move_food — id (string, optional), name (string, optional), toSlot (optional enum), toDay (integer 0-6, optional), day (integer 0-6, optional). Provide id or name and at least one destination.
11. copy_meal — fromDay (integer 0-6, required), slot (enum, required), toDay (integer 0-6, required).
12. copy_day — fromDay (integer 0-6, required), toDay (integer 0-6, required).
13. search_exercises — query (string, required).
14. select_exercise_result — position (integer 1-24, optional), name (string, optional). Use one of them.
15. add_exercise — name (string, required), day (integer 0-6, optional), sets (integer 1-20, optional), reps (string, optional: "15" or a range like "8-15" or "30-60 sec"), weight (number 0-500 kg, optional), durationMin (number 1-600, optional), details (string, optional), group (string, optional).
16. update_exercise — id (string, optional), name (string, optional), newName (string, optional), sets (optional), reps (string, optional), weight (optional), durationMin (optional), details (optional), day (integer 0-6, optional). Provide id or name.
17. remove_exercise — id (string, optional), name (string, optional), day (integer 0-6, optional). Provide id or name.
18. reorder_exercise — id (string, optional), name (string, optional), direction (string enum up, down, optional), toIndex (integer 1-50, 1-based, optional), day (integer 0-6, optional). Provide id or name and direction or toIndex.
19. set_workout_rest — rest (boolean, required), day (integer 0-6, optional).
20. rename_workout — title (string, required), day (integer 0-6, optional).
21. copy_workout — fromDay (integer 0-6, required), toDay (integer 0-6, required).
22. undo — no extra parameters.
23. redo — no extra parameters.
24. confirm_action — confirmationId (string, required).
25. clear_search — no extra parameters.
26. save_plan — no extra parameters. Saves the draft the same as the Save button.

4. Do not add any other tools, do not enable call transfer, and do not create phone numbers or campaigns. Report the list of tools created and the variables when done.
```

---

## Manual fallback (if Genie is unavailable)

Add each tool from the table in [voice-editor.md](voice-editor.md) §6 by hand:

1. **Tools → API tool → New**. Name it exactly as in the table (snake_case).
2. **Request**: `POST https://noeur-ai.noeur.workers.dev/v1/voice-agent/tools/<name>`,
   header `Content-Type: application/json`, header `x-noeur-editor-secret` with the
   `VA_EDITOR_SECRET` workspace secret, body JSON with `"session_id": "{{editor_session_id}}"`
   plus the tool's parameters.
3. **Response**: template `{{message}}`; on failure say "I couldn't reach the editor just now.
   Nothing was changed."
4. **Advanced**: max wait 30 s, run timing During conversation.
5. Repeat for all 26 tools, then **Commit** and **Deploy** the agent version.

## Verifying the tools without a live call

With the Worker deployed and `VA_EDITOR_SECRET` set, a tool call without a valid session is
rejected safely:

```bash
curl -s -X POST https://noeur-ai.noeur.workers.dev/v1/voice-agent/tools/get_editor_context \
  -H "content-type: application/json" \
  -H "x-noeur-editor-secret: $VA_EDITOR_SECRET" \
  -d '{"session_id":"test"}'
# → {"ok":false,"message":"unknown or expired editor session"} (404)
```

A wrong or missing secret returns `401`; an unconfigured Worker returns `503`.
